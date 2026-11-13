"""Integration and authorization tests. No external provider requests are made."""
import hashlib, json, os, shutil, subprocess, sys, tempfile, threading, time, unittest
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from hub import Hub, Server, Problem
from agent import Agent

ROOT=Path(__file__).resolve().parents[1]
class RelayTests(unittest.TestCase):
    def setUp(self):
        self.env=patch.dict(os.environ,{'RELAY_PUBLIC_URL':'','RELAY_DESKTOP_URL':'','OPENAI_API_KEY':'',
                                      'ANTHROPIC_API_KEY':'','GEMINI_API_KEY':'','GITHUB_TOKEN':'','RENDER_API_KEY':''})
        self.env.start()
        (ROOT/'work').mkdir(exist_ok=True)
        self.temp=tempfile.TemporaryDirectory(dir=ROOT/'work')
        self.token='test-owner-token-not-a-real-secret'
        self.hub=Hub(Path(self.temp.name)/'hub',self.token)
        self.server=Server(('127.0.0.1',0),self.hub)
        self.origin=f'http://127.0.0.1:{self.server.server_address[1]}'
        self.thread=threading.Thread(target=self.server.serve_forever,daemon=True)
        self.thread.start()
        self.cookie=''
        self.agent_threads=[]
        self.agents=[]

    def tearDown(self):
        for agent in self.agents: agent.stopped.set()
        for thread in self.agent_threads: thread.join(timeout=10)
        self.server.shutdown()
        self.server.server_close()
        self.hub.db.close()
        self.env.stop()
        self.temp.cleanup()

    def request(self,path,body=None,cookie=True,headers=None):
        h={'Content-Type':'application/json','X-Relay-Request':'1'}
        if cookie and self.cookie: h['Cookie']=self.cookie
        h.update(headers or {})
        request=Request(self.origin+path,data=json.dumps(body).encode() if body is not None else None,headers=h)
        try:
            with urlopen(request,timeout=10) as response:
                return response.status,json.load(response),response.headers
        except HTTPError as exc:
            return exc.code,json.load(exc),exc.headers

    def login(self):
        code,_,headers=self.request('/api/login',{'token':self.token})
        self.assertEqual(code,200)
        self.cookie=headers['Set-Cookie'].split(';')[0]
        return headers

    def paired(self):
        code=self.hub.pair_code()['code']
        result=self.hub.pair(dict(code=code,name='Test computer',platform='Windows'))
        device=self.hub.agent('Bearer '+result['token'])
        self.hub.heartbeat(device,dict(shell_enabled=True,roots=[self.temp.name],
            projects=[dict(name='Test project',path=self.temp.name,branch='main',changed=0)]))
        return device,result

    def task(self):
        self.paired()
        project=next(iter(self.hub.state['projects']))
        return self.hub.create_task(dict(kind='shell',project_id=project,command="Write-Output 'relay-test-ok'"))

    @unittest.skipUnless(os.name=='nt' and shutil.which('git'), 'Windows Git runtime integration')
    def test_runtime_discovers_git_project_while_control_pipe_remains_open(self):
        project=Path(self.temp.name)/'project';project.mkdir()
        subprocess.run(['git','init',str(project)],stdin=subprocess.DEVNULL,capture_output=True,check=True,timeout=10)
        state=Path(self.temp.name)/'runtime';state.mkdir()
        paired=self.hub.pair(dict(code=self.hub.pair_code()['code'],name='Runtime test',platform='Windows'))
        paired['hub']=self.origin
        identity=hashlib.sha256(self.origin.encode()).hexdigest()[:24]
        (state/('agent-'+identity+'.json')).write_text(json.dumps(paired))
        cfg=dict(state=str(state),origin=self.origin,local=False,root=str(project),coding=False,desktop=False,shell=False,pair='')
        env=dict(os.environ,PYTHONPATH=str(ROOT))
        with tempfile.TemporaryFile() as output:
            process=subprocess.Popen([sys.executable,str(ROOT/'apps/runtime/relay_runtime.py')],stdin=subprocess.PIPE,stdout=output,stderr=output,env=env,creationflags=subprocess.CREATE_NO_WINDOW)
            try:
                process.stdin.write((json.dumps(cfg)+'\n').encode());process.stdin.flush()
                deadline=time.monotonic()+15
                while time.monotonic()<deadline:
                    if any(p['path']==str(project) for p in self.hub.state['projects'].values()):break
                    self.assertIsNone(process.poll(),'Runtime exited before reporting its project')
                    time.sleep(.1)
                self.assertTrue(any(p['path']==str(project) for p in self.hub.state['projects'].values()),'Project discovery stalled with an open control pipe')
            finally:
                if process.poll() is None:
                    process.stdin.write(b'\n');process.stdin.flush()
                    try:process.wait(timeout=15)
                    except subprocess.TimeoutExpired:process.kill();process.wait()
                process.stdin.close()
            self.assertEqual(process.returncode,0)

    def wait_for(self,predicate,seconds=20):
        deadline=time.monotonic()+seconds
        while time.monotonic()<deadline:
            if predicate(): return
            time.sleep(.1)
        self.fail('Condition not reached before timeout')

    def test_authentication_cookie_logout_and_secret_redaction(self):
        self.assertEqual(self.request('/api/state')[0],401)
        self.assertEqual(self.request('/api/login',{'token':'wrong'})[0],401)
        headers=self.login()
        self.assertIn('HttpOnly',headers['Set-Cookie'])
        self.assertIn('SameSite=Strict',headers['Set-Cookie'])
        self.paired()
        code,state,_=self.request('/api/state')
        self.assertEqual(code,200)
        self.assertNotIn('token_hash',json.dumps(state))
        self.assertNotIn(self.token,json.dumps(state))
        self.assertEqual(self.request('/api/logout',{})[0],200)
        self.assertEqual(self.request('/api/state')[0],401)

    def test_pairing_single_use_expiry_and_revocation(self):
        code=self.hub.pair_code()['code']
        pair=self.hub.pair(dict(code=code))
        with self.assertRaises(Problem): self.hub.pair(dict(code=code))
        code=self.hub.pair_code()['code']
        from hub import digest
        self.hub.state['pairs'][digest(code)]=time.time()-1
        with self.assertRaises(Problem): self.hub.pair(dict(code=code))
        self.hub.revoke(pair['id'])
        with self.assertRaises(Problem): self.hub.agent('Bearer '+pair['token'])

    def test_origin_host_and_csrf_protection(self):
        self.login()
        self.assertEqual(self.request('/api/pair-code',{},headers={'Origin':'https://attacker.example'})[0],403)
        self.assertEqual(self.request('/api/state',headers={'Host':'attacker.example'})[0],403)
        self.assertEqual(self.request('/api/pair-code',{},headers={'X-Relay-Request':''})[0],403)
        self.assertEqual(self.request('/api/state',cookie=False)[0],401)

    def test_approval_exactly_one_claim_and_device_isolation(self):
        task=self.task()
        first=next(iter(self.hub.state['devices'].values()))
        self.assertIsNone(self.hub.claim(first)['task'])
        self.hub.decide(task['id'],'approve')
        claimed=self.hub.claim(first)['task']
        self.assertEqual(claimed['id'],task['id'])
        self.assertIsNone(self.hub.claim(first)['task'])
        other,_=self.paired()
        with self.assertRaises(Problem):
            self.hub.progress(other,dict(id=task['id'],lease=claimed['lease'],output='forged',done=True,exit_code=0))
        with self.assertRaises(Problem): self.hub.decide(task['id'],'approve')
        self.hub.progress(first,dict(id=task['id'],lease=claimed['lease'],output='done',done=True,exit_code=0))
        self.assertEqual(task['status'],'succeeded')
        with self.assertRaises(Problem):
            self.hub.progress(first,dict(id=task['id'],lease=claimed['lease'],output='replayed'))

    def test_expired_and_rejected_tasks_do_not_run(self):
        task=self.task()
        task['expires']=time.time()-1
        with self.assertRaises(Problem): self.hub.decide(task['id'],'approve')
        self.hub.snapshot()
        self.assertEqual(task['status'],'expired')
        task=self.task()
        self.hub.decide(task['id'],'reject')
        self.assertEqual(task['status'],'rejected')
        with self.assertRaises(Problem): self.hub.decide(task['id'],'approve')

    def test_provider_adapter_payloads_and_output(self):
        for provider,key,body in [
            ('openai','OPENAI_API_KEY',{'output':[{'content':[{'type':'output_text','text':'OpenAI result'}]}]}),
            ('anthropic','ANTHROPIC_API_KEY',{'content':[{'type':'text','text':'Claude result'}]}),
            ('gemini','GEMINI_API_KEY',{'candidates':[{'content':{'parts':[{'text':'Gemini result'}]}}]})]:
            with self.subTest(provider=provider),patch.dict(os.environ,{key:'test-only'}):
                captured=[]
                def fake(url,env,method,body,extra=None):
                    captured.append((url,env,body))
                    return {'openai':{'output':[{'content':[{'type':'output_text','text':'OpenAI result'}]}]},
                            'anthropic':{'content':[{'type':'text','text':'Claude result'}]},
                            'gemini':{'candidates':[{'content':{'parts':[{'text':'Gemini result'}]}}]}}[provider]
                task=self.hub.create_task(dict(kind='ai',provider=provider,model='chosen-model',prompt='Hello'))
                task['status']='queued'
                with patch.object(self.hub,'upstream',side_effect=fake):
                    self.hub.execute_provider(task['id'])
                self.assertEqual(task['status'],'succeeded')
                self.assertIn('result',task['output'])
                self.assertEqual(captured[0][1],key)
                self.assertIn('chosen-model',captured[0][0]+json.dumps(captured[0][2]))

    def test_provider_configuration_and_deployment_approval(self):
        with self.assertRaises(Problem): self.hub.create_task(dict(kind='ai',provider='openai',model='m',prompt='p'))
        with patch.dict(os.environ,{'RENDER_API_KEY':'test-only'}):
            with patch.object(self.hub,'upstream',return_value=[{'service':dict(id='srv-test123',name='Test service',type='web_service')}]):
                self.hub.refresh('render')
            task=self.hub.create_task(dict(kind='deploy',service_id='srv-test123'))
            self.assertEqual(task['status'],'pending')
            with patch.object(self.hub,'upstream',return_value={'id':'dep-test'}) as request:
                self.hub.decide(task['id'],'approve')
                self.wait_for(lambda:task['status']=='succeeded')
                request.assert_called_once()
            with self.assertRaises(Problem): self.hub.create_task(dict(kind='deploy',service_id='srv-unknown'))

    def test_agent_rejects_insecure_hubs_and_outside_paths(self):
        with self.assertRaises(ValueError): Agent('http://example.com',Path(self.temp.name)/'a.json',[self.temp.name],True)
        agent=Agent(self.origin,Path(self.temp.name)/'a.json',[self.temp.name],True)
        task=dict(id='t',lease='l',payload=dict(command='echo nope',cwd=str(ROOT.parent),timeout=10))
        result=agent.run_task(task)
        self.assertEqual(result['exit_code'],-1)
        self.assertIn('refused',result['output'])

    def test_actual_agent_heartbeat_command_output_and_cancellation(self):
        agent=Agent(self.origin,Path(self.temp.name)/'agent.json',[self.temp.name],True)
        # Make the explicitly chosen folder discoverable.
        (Path(self.temp.name)/'requirements.txt').write_text('',encoding='utf-8')
        agent.pair(self.hub.pair_code()['code'],'Integration computer')
        thread=threading.Thread(target=agent.run,daemon=True)
        self.agents.append(agent);self.agent_threads.append(thread);thread.start()
        self.wait_for(lambda:bool(self.hub.state['projects']))
        project=next(iter(self.hub.state['projects']))
        command="Write-Output 'relay-smoke-ok'" if os.name=='nt' else "printf 'relay-smoke-ok'"
        task=self.hub.create_task(dict(kind='shell',project_id=project,command=command))
        self.hub.decide(task['id'],'approve')
        self.wait_for(lambda:task['status']=='succeeded')
        self.assertIn('relay-smoke-ok',task['output'])
        command="Start-Sleep -Seconds 30" if os.name=='nt' else 'sleep 30'
        task=self.hub.create_task(dict(kind='shell',project_id=project,command=command))
        self.hub.decide(task['id'],'approve')
        self.wait_for(lambda:task['status']=='running')
        self.hub.decide(task['id'],'cancel')
        self.wait_for(lambda:task['status']=='cancelled')
        self.assertNotEqual(task['exit_code'],0)

    def test_agent_lost_claim_acknowledges_unknown_without_reexecution(self):
        task=self.task()
        device=next(iter(self.hub.state['devices'].values()))
        self.hub.decide(task['id'],'approve')
        claimed=self.hub.claim(device)['task']
        recovery=self.hub.claim(device)
        self.assertIsNone(recovery['task'])
        self.assertEqual(recovery['active']['id'],task['id'])
        self.hub.progress(device,dict(id=task['id'],lease=recovery['active']['lease'],
                          done=True,exit_code=-1,output='Outcome unknown; not replayed.'))
        self.assertEqual(task['status'],'failed')

    def test_only_one_agent_per_state_file(self):
        a=Agent(self.origin,Path(self.temp.name)/'a.json',[self.temp.name])
        b=Agent(self.origin,Path(self.temp.name)/'a.json',[self.temp.name])
        with a.instance_lock():
            with self.assertRaises(ValueError):
                with b.instance_lock():
                    self.fail('Duplicate agent lock was accepted')

    def test_desktop_authentication_configuration_and_handoff(self):
        device,pair=self.paired()
        path='/api/devices/'+device['id']+'/desktop'
        data=dict(provider='rustdesk',enabled=True,peer_id='123456789')
        self.assertEqual(self.request(path,data)[0],401)
        self.assertEqual(self.request(path,data,headers={'Authorization':'Bearer '+pair['token']})[0],401)
        self.login()
        self.assertEqual(self.request(path,data)[0],200)
        code,result,_=self.request(path+'/connect',{})
        self.assertEqual(code,200)
        self.assertEqual(result['url'],'rustdesk://connection/new/123456789')
        self.assertNotIn('password',result['url'])
        code,result,_=self.request('/api/state')
        self.assertEqual(result['devices'][0]['desktop']['peer_id'],'123456789')
        data['enabled']=False
        self.assertEqual(self.request(path,data)[0],200)
        self.assertEqual(self.request(path+'/connect',{})[0],409)

    def test_desktop_rejects_passwords_malformed_ids_and_credential_urls(self):
        device,_=self.paired()
        self.login()
        path='/api/devices/'+device['id']+'/desktop'
        for data in [
            dict(provider='rustdesk',enabled=True,peer_id='123456789',password='never-store-this'),
            dict(provider='rustdesk',enabled=True,peer_id='123?password=secret'),
            dict(provider='rustdesk',enabled=True,peer_id='<script>'),
            dict(provider='gateway',enabled=True,gateway_url='http://example.com'),
            dict(provider='gateway',enabled=True,gateway_url='https://user:secret@example.com'),
            dict(provider='gateway',enabled=True,gateway_url='https://example.com/?token=secret'),
            dict(provider='gateway',enabled=True,gateway_url='javascript:alert(1)'),
            dict(provider='gateway',enabled=True,gateway_url='https://[broken')]:
            with self.subTest(data=data):
                self.assertEqual(self.request(path,data)[0],400)
        self.assertNotIn('never-store-this',json.dumps(self.hub.state))

    def test_desktop_agent_report_filters_secrets_and_does_not_enable_access(self):
        device,_=self.paired()
        self.hub.heartbeat(device,dict(desktop=dict(installed=True,running=True,peer_id='123456789',password='private')))
        result=self.hub.snapshot()['devices'][0]['desktop']
        self.assertFalse(result['enabled'])
        self.assertFalse(result['configured'])
        self.assertEqual(result['peer_id'],'123456789')
        self.assertNotIn('private',json.dumps(self.hub.state))
        self.hub.configure_desktop(device['id'],dict(provider='rustdesk',enabled=True))
        result=self.hub.snapshot()['devices'][0]['desktop']
        self.assertTrue(result['client_running'])
        self.assertFalse(result['network_verified'])
        device['seen']=time.time()-100
        self.assertFalse(self.hub.snapshot()['devices'][0]['desktop']['client_running'])

    def test_desktop_connections_are_per_device_and_survive_restart(self):
        first,_=self.paired()
        second,_=self.paired()
        self.hub.configure_desktop(first['id'],dict(provider='rustdesk',enabled=True,peer_id='123456789'))
        self.hub.configure_desktop(second['id'],dict(provider='gateway',enabled=True,gateway_url='https://desktop.example.com/guacamole/'))
        self.assertEqual(self.hub.desktop_connection(first['id'])['url'],'rustdesk://connection/new/123456789')
        self.assertEqual(self.hub.desktop_connection(second['id'])['url'],'https://desktop.example.com/guacamole/')
        resumed=Hub(Path(self.temp.name)/'hub',self.token)
        try:
            self.assertEqual(resumed.desktop_connection(first['id'])['url'],'rustdesk://connection/new/123456789')
        finally:
            resumed.db.close()
        self.hub.revoke(first['id'])
        with self.assertRaises(Problem):self.hub.desktop_connection(first['id'])

    def test_desktop_probe_never_requests_a_password(self):
        from desktop import DesktopProbe
        from unittest.mock import patch
        probe=DesktopProbe()
        captured=[]
        def run(args):
            captured.append(args)
            if args[0]=='tasklist': return 0, '"rustdesk.exe","1234","Console","1","100 K"'
            if args[0]=='sc.exe': return 0,'STATE : 4 RUNNING'
            if args[-1]=='--get-id': return 0,'123456789'
            return 0,''
        with patch.object(probe,'executable',return_value=Path(self.temp.name)/'rustdesk.exe'),patch.object(probe,'run',side_effect=run):
            result=probe.read(force=True)
        self.assertEqual(result['peer_id'],'123456789')
        self.assertEqual(result['service_running'],os.name=='nt')
        self.assertFalse(any('--password' in arg for args in captured for arg in args))

    def test_persistence_and_restart_does_not_replay_provider_requests(self):
        task=self.task()
        task.update(kind='ai',status='running')
        self.hub.save()
        second=Hub(Path(self.temp.name)/'hub',self.token)
        try: self.assertEqual(second.state['tasks'][task['id']]['status'],'interrupted')
        finally: second.db.close()

if __name__=='__main__': unittest.main(verbosity=2)
