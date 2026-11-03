import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import queue
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import relay_anywhere as relay

class AnywhereTests(unittest.TestCase):
    def setUp(self):
        self.temporary=tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root=Path(self.temporary.name)

    def process(self):
        result=MagicMock();result.poll.return_value=None
        return result

    def test_only_expected_cloudflare_hostname_is_extracted(self):
        self.assertEqual(relay.tunnel_url('2026 INF | https://four-words-here.trycloudflare.com |'),'https://four-words-here.trycloudflare.com')
        for value in ('https://test.trycloudflare.com.evil.test','http://test.trycloudflare.com',
                      'https://test.trycloudflare.com:443','https://test.trycloudflare.com-evil',
                      'https://evil.example.com','https://trycloudflare.com'):
            self.assertIsNone(relay.tunnel_url(value),value)

    def test_binary_checksum_is_enforced(self):
        executable=self.root/'cloudflared.exe';executable.write_bytes(b'fixture')
        (self.root/'verified-release.json').write_text(json.dumps({'sha256':hashlib.sha256(b'fixture').hexdigest()}))
        self.assertEqual(relay.verified_binary(executable),executable.resolve())
        executable.write_bytes(b'changed')
        with self.assertRaisesRegex(RuntimeError,'checksum changed'):relay.verified_binary(executable)

    def test_duplicate_state_lock_refuses_and_releases(self):
        with relay.state_lock(self.root):
            with self.assertRaisesRegex(RuntimeError,'already running'):
                with relay.state_lock(self.root):self.fail('Duplicate acquired lock')
        with relay.state_lock(self.root):pass

    def test_lock_is_held_before_starting_hub_work(self):
        state=self.root/'state';state.mkdir()
        def run(*args):
            with self.assertRaisesRegex(RuntimeError,'already running'):
                with relay.state_lock(state):self.fail('State not locked')
        args=['relay_anywhere.py','--root',str(self.root),'--state',str(state)]
        with patch.object(sys,'argv',args),patch.object(relay,'verified_binary'),patch.object(relay,'protect_state'),patch.object(relay,'run',side_effect=run) as called:
            relay.main();called.assert_called_once()

    def test_private_acl_failure_prevents_hub_or_tunnel_start(self):
        args=['relay_anywhere.py','--root',str(self.root),'--state',str(self.root/'state')]
        with patch.object(sys,'argv',args),patch.object(relay,'verified_binary'),patch.object(relay,'protect_state',side_effect=RuntimeError('ACL failed')),patch.object(relay,'run') as run:
            with self.assertRaisesRegex(RuntimeError,'ACL failed'):relay.main()
            run.assert_not_called()

    @unittest.skipUnless(os.name=='nt','Windows ACL guard')
    def test_windows_acl_failure_is_reported_without_secret_or_stderr(self):
        with patch.object(relay.shutil,'which',return_value='powershell.exe'),patch.object(relay.subprocess,'run',return_value=MagicMock(returncode=1,stderr='private fixture secret')):
            with self.assertRaisesRegex(RuntimeError,'private Windows permissions') as caught:relay.protect_state(self.root)
            self.assertNotIn('fixture secret',str(caught.exception))

    def test_stop_interrupts_waiting_for_tunnel_url(self):
        stop=self.root/'stop.request';stop.write_text('stop')
        with self.assertRaises(relay.StopRequested):relay.wait_url(queue.Queue(),stop,self.process(),timeout=90)

    def test_dead_tunnel_during_startup_is_not_ready(self):
        tunnel=self.process();tunnel.poll.return_value=1
        with self.assertRaisesRegex(RuntimeError,'tunnel ended'):relay.wait_url(queue.Queue(),self.root/'stop',tunnel)

    def test_cleanup_continues_when_desktop_stop_raises(self):
        agent=MagicMock();agent.native_desktop.stop_video.side_effect=RuntimeError('backend failure')
        tunnel=self.process();server=MagicMock();hub=MagicMock();worker=MagicMock();job=(MagicMock(),42)
        with contextlib.redirect_stderr(io.StringIO()):failures=relay.cleanup(agent,tunnel,job,worker,server,hub)
        self.assertEqual(failures,['desktop stop']);agent.stopped.set.assert_called_once()
        job[0].CloseHandle.assert_called_once_with(42);tunnel.terminate.assert_called_once()
        server.shutdown.assert_called_once();server.server_close.assert_called_once();hub.db.close.assert_called_once()

    def test_readiness_requires_a_heartbeat_not_just_pairing(self):
        hub=MagicMock();hub.lock=threading.RLock();hub.state={'devices':{'fixture':{'seen':time.time()}}}
        agent=MagicMock();agent.credentials={'id':'fixture'};agent.stopped.is_set.return_value=False
        with patch.object(relay,'urlopen') as health,patch.object(relay.time,'sleep'):
            with self.assertRaisesRegex(RuntimeError,'not ready'):relay.wait_ready(hub,agent,'https://example.trycloudflare.com',self.root/'stop',self.process(),0,timeout=.002)
            health.assert_not_called()

    def test_readiness_requires_public_health(self):
        hub=MagicMock();hub.lock=threading.RLock();hub.state={'devices':{'fixture':{'seen':time.time(),'roots':['D:\\Project'],'coding_tools':{}}}}
        agent=MagicMock();agent.credentials={'id':'fixture'};agent.stopped.is_set.return_value=False
        response=MagicMock();response.status=200;response.read.return_value=b'{"ok":true}'
        response.__enter__.return_value=response
        with patch.object(relay,'urlopen',return_value=response) as health:
            relay.wait_ready(hub,agent,'https://example.trycloudflare.com',self.root/'stop',self.process(),0,timeout=1)
            health.assert_called_once_with('https://example.trycloudflare.com/health',timeout=3)

    def test_cleanup_closes_hub_if_binding_fails(self):
        args=MagicMock();args.port=8790;hub=MagicMock()
        with patch.object(relay,'Hub',return_value=hub),patch.object(relay,'Server',side_effect=OSError('port busy')),patch.object(relay.subprocess,'Popen') as process:
            with self.assertRaisesRegex(OSError,'port busy'):relay.run(args,[str(self.root)],self.root/'exe',self.root)
            process.assert_not_called();hub.db.close.assert_called_once()
        self.assertEqual(json.loads((self.root/'status.json').read_text())['status'],'failed')

if __name__=='__main__':unittest.main()
