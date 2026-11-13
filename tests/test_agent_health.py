"""Connection health must reflect acknowledgements, independent of project scans."""
import subprocess, tempfile, threading, unittest
from pathlib import Path
from unittest.mock import Mock, patch
from agent import Agent, APIError

class AgentHealthTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        self.agent=Agent('http://127.0.0.1:8787',self.root/'agent.json',[self.root])
        self.agent.desktop.read=Mock(return_value={})
        self.agent.native_desktop.report=Mock(return_value={})
        self.agent.coding.report=Mock(return_value={})

    def test_slow_scan_does_not_delay_heartbeat_or_claim_connection_early(self):
        scanning=threading.Event();release=threading.Event();finished=threading.Event()
        def discover():
            scanning.set();release.wait(3);finished.set();return []
        self.agent.discover=discover;events=[];self.agent.on_connection=lambda *v:events.append(v)
        def post(path,body):
            self.assertTrue(scanning.wait(1));self.assertFalse(finished.is_set())
            self.assertEqual(events,[]);self.agent.stopped.set();return {'ok':True}
        self.agent.post=post
        try:
            thread=threading.Thread(target=self.agent.heartbeat);thread.start();thread.join(2)
            self.assertFalse(thread.is_alive());self.assertEqual(events,[(True,'')])
        finally:release.set();finished.wait(2)

    def test_rejected_heartbeat_never_reports_connected(self):
        self.agent.discover=Mock(return_value=[]);self.agent.post=Mock(side_effect=APIError(401))
        events=[];self.agent.on_connection=lambda *v:events.append(v)
        self.agent.heartbeat()
        self.assertTrue(self.agent.stopped.is_set());self.assertEqual(len(events),1)
        self.assertFalse(events[0][0]);self.assertIn('401',events[0][1])

    def test_git_timeout_keeps_project_in_inventory(self):
        (self.root/'.git').mkdir()
        with patch('agent.shutil.which',return_value='git'),patch('agent.subprocess.run',side_effect=subprocess.TimeoutExpired('git',8)):
            projects=self.agent.discover()
        self.assertEqual(len(projects),1);self.assertIsNone(projects[0]['changed'])

    def test_connection_events_are_emitted_only_on_change(self):
        events=[];self.agent.on_connection=lambda *v:events.append(v)
        self.agent.connection(True);self.agent.connection(True)
        self.agent.connection(False,'Retrying');self.agent.connection(False,'Retrying');self.agent.connection(True)
        self.assertEqual(events,[(True,''),(False,'Retrying'),(True,'')])
