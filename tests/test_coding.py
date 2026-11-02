"""Coding authorization, lifecycle and protocol tests. No model calls."""
import json, os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from hub import Hub, Problem
from agent import Agent
from coding import CodingWorker, allowed_cwd

class CodingTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name).resolve()
        self.hub=Hub(self.root/'hub','owner-test')
        self.creds=self.hub.pair({'code':self.hub.pair_code()['code'],'name':'PC'})
        self.device=self.hub.agent('Bearer '+self.creds['token'])
        self.hub.heartbeat(self.device,{'coding_tools':{'codex':True,'claude':True},'projects':[{'path':str(self.root),'name':'Test'}]})
        self.project=next(iter(self.hub.state['projects']))
    def tearDown(self):self.hub.db.close();self.temp.cleanup()
    def task(self,**kwargs):
        return self.hub.create_task(dict(kind='coding',provider='codex',project_id=self.project,operation='run',prompt='Review only',**kwargs))
    def running(self):
        t=self.task();self.hub.decide(t['id'],'approve');return self.hub.claim(self.device)['task']
    def test_requires_opt_in(self):
        self.device['coding_tools']={}
        with self.assertRaises(Problem):self.task()
    def test_rejects_gemini(self):
        with self.assertRaises(Problem):self.hub.create_task(dict(kind='coding',provider='gemini',project_id=self.project,operation='list'))
    def test_no_execution_before_review(self):
        t=self.task();self.assertIsNone(self.hub.claim(self.device)['task']);self.hub.decide(t['id'],'approve')
        self.assertEqual(self.hub.claim(self.device)['task']['id'],t['id'])
        self.assertIsNone(self.hub.claim(self.device)['task'])
    def test_read_queue_does_not_need_shell_or_provider(self):
        t=self.hub.create_task(dict(kind='coding',provider='claude',project_id=self.project,operation='list'))
        self.assertEqual(t['status'],'queued');self.assertEqual(self.hub.claim(self.device)['task']['id'],t['id'])
    def test_offline_refused(self):
        self.device['seen']=0
        with self.assertRaises(Problem):self.task()
    def test_disabling_capability_does_not_block_queue(self):
        t=self.task();self.hub.decide(t['id'],'approve');self.device['coding_tools']={}
        self.assertIsNone(self.hub.claim(self.device)['task']);self.assertEqual(t['status'],'failed')
    def test_invalid_session(self):
        with self.assertRaises(Problem):self.task(session_id='../../secret')
    def test_scope_and_disabled_agent(self):
        with self.assertRaises(ValueError):allowed_cwd(self.root.parent,[self.root])
        a=Agent('http://127.0.0.1:8787',self.root/'agent.json',[self.root])
        with self.assertRaises(ValueError):a.coding.run(self.task())
    def test_approval_exactly_once_and_not_cross_task(self):
        t=self.running();body=dict(id=t['id'],lease=t['lease'],output='Review',coding_approval={'id':'request-a','method':'claude/canUseTool','details':{'tool':'Write','input':{'file_path':'test.txt','content':'hello'}}})
        self.hub.progress(self.device,body)
        with self.assertRaises(Problem):self.hub.answer_coding(t['id'],{'request_id':'wrong','decision':'accept'})
        with self.assertRaises(Problem):self.hub.answer_coding(t['id'],{'request_id':'request-a','decision':'acceptForSession'})
        self.hub.answer_coding(t['id'],{'request_id':'request-a','decision':'decline'})
        with self.assertRaises(Problem):self.hub.answer_coding(t['id'],{'request_id':'request-a','decision':'accept'})
        self.assertEqual(self.hub.progress(self.device,body)['coding_answer']['decision'],'decline')
        self.hub.progress(self.device,dict(id=t['id'],lease=t['lease'],output='',coding_approval=None))
        self.assertIsNone(t.get('coding_answer'))
    def test_progress_lease_and_device_isolation(self):
        t=self.running()
        with self.assertRaises(Problem):self.hub.progress({'id':'other'},dict(id=t['id'],lease=t['lease']))
        with self.assertRaises(Problem):self.hub.progress(self.device,dict(id=t['id'],lease='wrong'))
    def test_cancel_stops_approval_and_finished_clears_it(self):
        t=self.running();self.hub.progress(self.device,dict(id=t['id'],lease=t['lease'],coding_approval={'id':'r','method':'item/fileChange/requestApproval','details':{}}))
        self.hub.decide(t['id'],'cancel')
        with self.assertRaises(Problem):self.hub.answer_coding(t['id'],{'request_id':'r','decision':'accept'})
        self.assertTrue(self.hub.progress(self.device,dict(id=t['id'],lease=t['lease']))['cancel'])
        self.hub.progress(self.device,dict(id=t['id'],lease=t['lease'],done=True,exit_code=-1))
        self.assertEqual(t['status'],'cancelled');self.assertNotIn('coding_approval',t)
    def test_oversized_approval_fails_closed(self):
        t=self.running()
        with self.assertRaises(Problem):self.hub.progress(self.device,dict(id=t['id'],lease=t['lease'],coding_approval={'id':'r','method':'item/fileChange/requestApproval','details':{'diff':'x'*50000}}))
    def test_restart_preserves_running_coding_and_no_replay(self):
        t=self.running();h=Hub(self.root/'hub','owner-test')
        try:self.assertEqual(h.state['tasks'][t['id']]['status'],'running');self.assertIsNone(h.claim(h.agent('Bearer '+self.creds['token']))['task'])
        finally:h.db.close()

class FakeRPC:
    calls=[];messages=[];sent=[];thread_cwd=''
    def __init__(self,*args):
        self.process=type('Process',(),{'relay_job':None})()
    def __enter__(self):return self
    def __exit__(self,*a):pass
    def call(self,method,params,timeout=30):
        self.calls.append((method,params))
        if method=='thread/read':return {'thread':{'id':'old','cwd':self.thread_cwd,'status':{'type':'idle'}}}
        if method in ('thread/start','thread/fork'):return {'thread':{'id':'fork'}}
        if method=='turn/start':return {'turn':{'id':'turn'}}
        return {}
    def send(self,msg):self.sent.append(msg)
    def receive(self,*a):return self.messages.pop(0) if self.messages else None
class ProtocolTests(unittest.TestCase):
    def test_codex_waits_for_explicit_decision_and_forks(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();FakeRPC.calls=[];FakeRPC.sent=[];FakeRPC.thread_cwd=str(root)
            FakeRPC.messages=[{'id':9,'method':'item/commandExecution/requestApproval','params':{'threadId':'fork','command':'echo hello'}},{'method':'turn/completed','params':{'threadId':'fork','turn':{'id':'turn','status':'completed'}}}]
            a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True)
            t={'id':'test','lease':'lease','payload':{'provider':'codex','operation':'run','cwd':str(root),'session_id':'old','prompt':'test','timeout':60}}
            def reply(task,output,approval=None):return {'request_id':approval['id'],'decision':'decline'} if approval else None
            with patch('coding.RPC',FakeRPC),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'),patch.object(a.coding,'progress',side_effect=reply):
                output,result,code=a.coding.codex(t,['codex'],root)
            self.assertEqual(code,0);self.assertEqual(result['session_id'],'fork')
            self.assertIn(('thread/fork',{'threadId':'old','cwd':str(root),'sandbox':'workspace-write','approvalPolicy':'on-request'}),FakeRPC.calls)
            self.assertIn({'id':9,'result':{'decision':'decline'}},FakeRPC.sent)
    def test_codex_refuses_cross_project_history(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();FakeRPC.thread_cwd=str(root.parent)
            a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True)
            with patch('coding.RPC',FakeRPC),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'):
                with self.assertRaises(ValueError):a.coding.codex({'payload':{'operation':'read','session_id':'wrong'}},['codex'],root)

class ClaudeProtocolTests(unittest.TestCase):
    def test_claude_permission_callback_round_trip(self):
        import sys
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve()
            (root/'claude_agent_sdk.py').write_text('''
class ClaudeAgentOptions:
 def __init__(self,**kw):
  assert kw['permission_mode']=='default';assert kw['allowed_tools'] if 'allowed_tools' in kw else True
  self.callback=kw['can_use_tool']
class PermissionResultAllow:
 def __init__(self,**kw):self.behavior='allow'
class PermissionResultDeny:
 def __init__(self,**kw):self.behavior='deny'
class AssistantMessage:pass
class TextBlock:pass
class SystemMessage:pass
class ResultMessage:
 session_id='fixture-session';is_error=False;result='Permission round trip verified'
class ClaudeSDKClient:
 def __init__(self,options):self.options=options
 async def __aenter__(self):return self
 async def __aexit__(self,*a):pass
 async def query(self,prompt):pass
 async def receive_response(self):
  decision=await self.options.callback('Write',{'file_path':'fixture.txt','content':'test'},None)
  assert decision.behavior=='deny'
  yield ResultMessage()
''',encoding='utf-8')
            a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True)
            task={'id':'t','lease':'l','payload':{'provider':'claude','operation':'run','cwd':str(root),'prompt':'fixture only','timeout':30}}
            seen=[]
            def reply(t,output,approval=None):
                if approval:seen.append(approval);return {'request_id':approval['id'],'decision':'decline'}
            with patch.dict(os.environ,{'PYTHONPATH':str(root)}),patch.object(a.coding,'progress',side_effect=reply):
                out,result,code=a.coding.claude(task,[sys.executable,str(Path(__file__).resolve().parents[1]/'coding_claude.py')],root)
            self.assertEqual(code,0);self.assertEqual(result['session_id'],'fixture-session');self.assertTrue(seen)
            self.assertEqual(seen[0]['details']['input']['content'],'test')
    def test_rpc_preserves_completion_before_start_response(self):
        import sys
        from coding import RPC
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);script=root/'peer.py'
            script.write_text("import sys,json\nm=json.loads(sys.stdin.readline())\nprint(json.dumps({'method':'turn/completed','params':{'turn':{'id':'t','status':'completed'}}}),flush=True)\nprint(json.dumps({'id':m['id'],'result':{'turn':{'id':'t'}}}),flush=True)\nsys.stdin.readline()\n",encoding='utf-8')
            with RPC([sys.executable,str(script)],root) as rpc:
                result=rpc.call('turn/start',{})
                self.assertEqual(result['turn']['id'],'t');self.assertEqual(rpc.receive()['method'],'turn/completed')

if __name__=='__main__':unittest.main()
