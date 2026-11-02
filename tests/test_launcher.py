import contextlib,io,sys,threading,unittest
from pathlib import Path
from unittest.mock import MagicMock,patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import desktop_launcher as launch
class LauncherTests(unittest.TestCase):
    def fake_agent(self,hub='http://127.0.0.1:8787',paired=True):
        agent=MagicMock();agent.hub=hub;agent.credentials={'token':'fixture'} if paired else {};agent.stopped=threading.Event();return agent
    def run_main(self,args,agent,request,popen):
        with patch.object(sys,'argv',['desktop_launcher.py',*args]),patch.object(launch,'Agent',return_value=agent),patch.object(launch,'request',side_effect=request),patch.object(launch.subprocess,'Popen',popen),contextlib.redirect_stdout(io.StringIO()):launch.main()
    def test_existing_hub_is_not_terminated(self):
        agent=self.fake_agent();agent.run.side_effect=KeyboardInterrupt;process=MagicMock()
        self.run_main([],agent,lambda *a:({'ok':True},{}),process)
        process.assert_not_called();self.assertTrue(agent.stopped.is_set())
    def test_owned_hub_is_stopped_even_if_agent_refuses_duplicate(self):
        agent=self.fake_agent();agent.run.side_effect=ValueError('Agent already running')
        process=MagicMock();child=process.return_value;child.poll.return_value=None
        requests=[OSError('offline'),({'ok':True},{})]
        with self.assertRaises(ValueError):self.run_main([],agent,requests,process)
        child.terminate.assert_called_once();child.wait.assert_called_once();self.assertTrue(agent.stopped.is_set())
    def test_remote_hub_requires_pair_without_spawning_local_server(self):
        agent=self.fake_agent('https://relay.example.com',False);process=MagicMock()
        with self.assertRaisesRegex(RuntimeError,'Pair this PC'):self.run_main(['--hub',agent.hub],agent,lambda *a:({},{}),process)
        process.assert_not_called();agent.pair.assert_not_called()
    def test_local_auto_pair_logs_out_temporary_owner_session(self):
        agent=self.fake_agent(paired=False);calls=[];process=MagicMock()
        def request(origin,path,body=None,cookie=''):
            calls.append((path,body,cookie))
            if path=='/api/login':return {},{'Set-Cookie':'relay_session=fixture-cookie; HttpOnly'}
            if path=='/api/pair-code':return {'code':'fixture-code'},{}
            return {'ok':True},{}
        with patch.dict(launch.os.environ,{'RELAY_OWNER_TOKEN':'fixture-owner-token'}):self.run_main([],agent,request,process)
        agent.pair.assert_called_once();self.assertEqual(calls[-1],('/api/logout',{},'relay_session=fixture-cookie'))
if __name__=='__main__':unittest.main()
