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
    def test_all_local_chat_scope_requires_separate_capability_and_is_read_only(self):
        body=dict(kind='coding',provider='codex',project_id=self.project,operation='list',scope='all')
        with self.assertRaises(Problem):self.hub.create_task(body)
        self.device['coding_tools']['codex_all_chats']=True
        task=self.hub.create_task(dict(body,cursor='next-page',archived=True))
        self.assertEqual(task['payload']['cursor'],'next-page');self.assertTrue(task['payload']['archived'])
        for extra in ({'operation':'run','prompt':'test'},{'provider':'claude'},{'cursor':{}},{'archived':'false'}):
            with self.assertRaises(Problem):self.hub.create_task(dict(body,**extra))
        self.device['coding_tools']['codex_all_chats']=False
        self.assertIsNone(self.hub.claim(self.device)['task']);self.assertEqual(task['status'],'failed')
    def test_rejects_gemini(self):
        with self.assertRaises(Problem):self.hub.create_task(dict(kind='coding',provider='gemini',project_id=self.project,operation='list'))
    def test_resume_requires_updated_agent_and_is_rechecked_at_claim(self):
        body=dict(kind='coding',provider='codex',project_id=self.project,operation='run',session_id='saved-chat',prompt='Continue',continuation='resume')
        with self.assertRaises(Problem):self.hub.create_task(body)
        self.device['coding_tools']['codex_resume']=True
        for extra in ({'provider':'claude'},{'operation':'read'},{'session_id':''},{'continuation':'bad'},{'session_cwd':{}},{'session_cwd':'bad\x00path'}):
            with self.assertRaises(Problem):self.hub.create_task(dict(body,**extra))
        task=self.hub.create_task(dict(body,session_cwd=str(self.root/'original')));self.assertEqual(task['payload']['continuation'],'resume')
        self.assertEqual(task['payload']['cwd'],str(self.root/'original'))
        self.assertEqual(task['status'],'pending');self.assertIsNone(self.hub.claim(self.device)['task'])
        self.hub.decide(task['id'],'approve');self.device['coding_tools']['codex_resume']=False
        self.assertIsNone(self.hub.claim(self.device)['task']);self.assertEqual(task['status'],'failed')
    def test_local_chat_continuation_requires_capability_review_and_claim_recheck(self):
        body=dict(kind='coding',provider='codex',project_id=self.project,operation='run',session_id='saved-chat',prompt='Continue',fork_local_chat='true')
        with self.assertRaises(Problem):self.hub.create_task(body)
        self.device['coding_tools']['codex_all_chats']=True
        for extra in ({'provider':'claude'},{'operation':'read'},{'session_id':''},{'scope':'all'}):
            with self.assertRaises(Problem):self.hub.create_task(dict(body,**extra))
        task=self.hub.create_task(body)
        self.assertTrue(task['payload']['fork_local_chat']);self.assertEqual(task['status'],'pending')
        self.assertIsNone(self.hub.claim(self.device)['task']);self.hub.decide(task['id'],'approve')
        self.device['coding_tools']['codex_all_chats']=False
        self.assertIsNone(self.hub.claim(self.device)['task']);self.assertEqual(task['status'],'failed')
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
        if method=='thread/resume':return {'thread':{'id':params['threadId'],'status':{'type':'idle'}}}
        if method=='turn/start':return {'turn':{'id':'turn'}}
        return {}
    def send(self,msg):self.sent.append(msg)
    def receive(self,*a):return self.messages.pop(0) if self.messages else None
class ProtocolTests(unittest.TestCase):
    def test_resume_appends_to_same_id_without_forking(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();FakeRPC.thread_cwd=str(root);FakeRPC.calls=[]
            a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True)
            task={'id':'test','lease':'lease','payload':{'provider':'codex','operation':'run','cwd':str(root),'session_id':'old','continuation':'resume','prompt':'Continue','timeout':60}}
            with patch('coding.RPC',FakeRPC),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'),patch.object(a.coding,'progress',return_value=None):
                for _ in range(2):
                    FakeRPC.messages=[{'method':'turn/completed','params':{'threadId':'old','turn':{'id':'turn','status':'completed'}}}]
                    _,result,code=a.coding.codex(task,['codex'],root)
                    self.assertEqual(result['session_id'],'old');self.assertEqual(code,0)
            self.assertNotIn('thread/fork',[method for method,_ in FakeRPC.calls])
            self.assertEqual(sum(method=='thread/resume' for method,_ in FakeRPC.calls),2)
            self.assertIn(('thread/resume',{'threadId':'old','cwd':str(root),'sandbox':'workspace-write','approvalPolicy':'on-request','excludeTurns':True}),FakeRPC.calls)
    def test_resume_refuses_active_chat_or_unexpected_identity_before_sending(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True)
            for scenario in ('active-before','active-after','different-id'):
                calls=[]
                def call(peer,method,params,timeout=30):
                    calls.append(method)
                    if method=='thread/read':return {'thread':{'id':'old','cwd':str(root),'status':{'type':'active' if scenario=='active-before' else 'idle'}}}
                    if method=='thread/resume':return {'thread':{'id':'wrong' if scenario=='different-id' else 'old','status':{'type':'active' if scenario=='active-after' else 'idle'}}}
                    return {}
                with patch('coding.RPC',FakeRPC),patch.object(FakeRPC,'call',call),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'):
                    with self.assertRaises(ValueError):a.coding.codex({'payload':{'operation':'run','session_id':'old','continuation':'resume'}},['codex'],root)
                self.assertNotIn('turn/start',calls);self.assertNotIn('thread/fork',calls)
    def test_explicit_local_fork_preserves_source_and_requires_allowed_destination(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();FakeRPC.thread_cwd=str(root.parent);FakeRPC.calls=[]
            FakeRPC.messages=[{'method':'turn/completed','params':{'threadId':'fork','turn':{'id':'turn','status':'completed'}}}]
            a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True,allow_all_codex_chats=True)
            task={'id':'test','lease':'lease','payload':{'provider':'codex','operation':'run','cwd':str(root),'session_id':'old','fork_local_chat':True,'prompt':'Continue','timeout':60}}
            with patch('coding.RPC',FakeRPC),patch('coding.executable',return_value=['codex']),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'),patch.object(a.coding,'progress',return_value=None):
                result=a.coding.run(task)
                self.assertEqual(result['coding_result']['session_id'],'fork')
                self.assertIn(('thread/fork',{'threadId':'old','cwd':str(root),'sandbox':'workspace-write','approvalPolicy':'on-request'}),FakeRPC.calls)
                self.assertNotIn('thread/resume',[method for method,_ in FakeRPC.calls])
                task['payload']['continuation']='resume'
                with self.assertRaisesRegex(ValueError,'original project'):a.coding.run(task)
                original=root/'original';original.mkdir();FakeRPC.thread_cwd=str(original);task['payload']['cwd']=str(original)
                FakeRPC.messages=[{'method':'turn/completed','params':{'threadId':'old','turn':{'id':'turn','status':'completed'}}}]
                resumed=a.coding.run(task)
                self.assertEqual(resumed['coding_result']['session_id'],'old')
                self.assertIn(('thread/resume',{'threadId':'old','cwd':str(original),'sandbox':'workspace-write','approvalPolicy':'on-request','excludeTurns':True}),FakeRPC.calls)
                task['payload']['cwd']=str(root.parent)
                with self.assertRaises(ValueError):a.coding.run(task)
                a.coding.all_codex_chats=False;task['payload']['cwd']=str(root)
                with self.assertRaises(ValueError):a.coding.run(task)
    def test_large_project_labels_reduce_page_size_without_losing_cursor(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True,allow_all_codex_chats=True)
            limits=[]
            def call(peer,method,params,timeout=30):
                if method!='thread/list':return {}
                limits.append(params['limit']);self.assertEqual(params['cursor'],'start')
                return {'data':[{'id':str(i),'cwd':'x'*1000,'name':'x'*200} for i in range(params['limit'])],'nextCursor':str(params['limit'])}
            with patch('coding.RPC',FakeRPC),patch.object(FakeRPC,'call',call),patch('coding.chat_project',return_value={'id':'x'*1000,'name':'x'*200,'path':'x'*1000}),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'):
                _,result,_=a.coding.codex({'payload':{'operation':'list','scope':'all','cursor':'start'}},['codex'],root)
            self.assertEqual(limits,[25,12]);self.assertEqual(len(result['sessions']),12);self.assertEqual(result['next_cursor'],'12')
    def test_history_is_paged_by_items_and_carries_older_cursor(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True)
            def call(peer,method,params,timeout=30):
                if method=='thread/read':return {'thread':{'cwd':str(root)}}
                if method=='thread/items/list':
                    self.assertEqual(params,{'threadId':'chat','limit':20,'sortDirection':'desc','cursor':'older'})
                    return {'data':[{'item':{'type':'agentMessage','text':'Answer'}},{'item':{'type':'commandExecution','aggregatedOutput':'not chat text'}},{'item':{'type':'userMessage','content':[{'type':'text','text':'Question'}]}}],'nextCursor':'next'}
                self.assertNotEqual(method,'thread/turns/list');return {}
            with patch('coding.RPC',FakeRPC),patch.object(FakeRPC,'call',call),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'):
                output,result,code=a.coding.codex({'payload':{'operation':'read','session_id':'chat','cursor':'older'}},['codex'],root)
            self.assertLess(output.index('Question'),output.index('Answer'));self.assertNotIn('not chat text',output);self.assertEqual(result['next_cursor'],'next');self.assertEqual(code,0)
            self.assertEqual([m['role'] for m in result['messages']],['user','assistant'])
            self.assertEqual([m['text'] for m in result['messages']],['Question','Answer'])
    def test_chat_bubbles_bound_large_unicode_messages(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True)
            def call(peer,method,params,timeout=30):
                if method=='thread/read':return {'thread':{'cwd':str(root)}}
                if method=='thread/items/list':return {'data':[{'item':{'id':'message','type':'agentMessage','text':'\U0001f600'*100000}}]}
                return {}
            with patch('coding.RPC',FakeRPC),patch.object(FakeRPC,'call',call),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'):
                _,result,_=a.coding.codex({'payload':{'operation':'read','session_id':'chat'}},['codex'],root)
            self.assertLess(len(json.dumps(result)),60000);self.assertTrue(result['messages'][0]['truncated']);self.assertEqual(result['messages'][0]['id'],'message')
    def test_all_local_lists_cross_project_chats_and_forwards_pagination(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True,allow_all_codex_chats=True)
            def call(peer,method,params,timeout=30):
                if method=='thread/list':
                    self.assertNotIn('cwd',params);self.assertEqual(params['cursor'],'cursor-1');self.assertTrue(params['archived']);self.assertEqual(params['modelProviders'],[]);self.assertIn('appServer',params['sourceKinds'])
                    return {'data':[{'id':'outside','cwd':str(root.parent),'name':'Other project'}],'nextCursor':'cursor-2'}
                return {}
            with patch('coding.RPC',FakeRPC),patch.object(FakeRPC,'call',call),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'):
                _,result,code=a.coding.codex({'payload':{'operation':'list','scope':'all','cursor':'cursor-1','archived':True}},['codex'],root)
            self.assertEqual(result['sessions'][0]['cwd'],str(root.parent));self.assertEqual(result['next_cursor'],'cursor-2');self.assertEqual(code,0)
    def test_all_local_reads_do_not_grant_cross_project_execution(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory).resolve();FakeRPC.thread_cwd=str(root.parent)
            a=Agent('http://127.0.0.1:8787',root/'agent.json',[root],allow_coding=True,allow_all_codex_chats=True)
            with patch('coding.RPC',FakeRPC),patch.object(a,'attach_job',return_value=None),patch.object(a,'kill_tree'):
                _,_,code=a.coding.codex({'payload':{'operation':'read','scope':'all','session_id':'other'}},['codex'],root);self.assertEqual(code,0)
                with self.assertRaises(ValueError):a.coding.codex({'payload':{'operation':'run','scope':'all','session_id':'other'}},['codex'],root)
                with self.assertRaises(ValueError):a.coding.codex({'payload':{'operation':'run','scope':'project','session_id':'other'}},['codex'],root)
                a.coding.all_codex_chats=False
                with self.assertRaises(ValueError):a.coding.codex({'payload':{'operation':'read','scope':'all','session_id':'other'}},['codex'],root)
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
