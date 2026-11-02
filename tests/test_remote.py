"""Remote desktop security tests: synthetic frames only; never sends OS input."""
import base64, json, os, struct, sys, tempfile, threading, time, unittest, zlib
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from hub import Hub, Server, digest
ROOT = Path(__file__).resolve().parents[1]

def png(width=2, height=2):
    def chunk(name, data):
        return struct.pack('!I', len(data)) + name + data + struct.pack('!I', zlib.crc32(name + data))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('!IIBBBBB', width, height, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress((b'\0' + b'\x20\x70\xa0' * width) * height)) + chunk(b'IEND', b''))

class RemoteTests(unittest.TestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {'RELAY_PUBLIC_URL': '', 'RELAY_DESKTOP_URL': ''})
        self.env.start()
        (ROOT / 'work').mkdir(exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(dir=ROOT / 'work')
        self.token = 'remote-tests-only-owner-secret'
        self.hub = Hub(Path(self.temp.name) / 'hub', self.token)
        self.server = Server(('127.0.0.1', 0), self.hub)
        self.origin = f'http://127.0.0.1:{self.server.server_address[1]}'
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.cookie = ''
    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.hub.db.close()
        self.env.stop(); self.temp.cleanup()
    def request(self, path, body=None, *, cookie=None, agent=None, headers=None):
        h = {'Content-Type': 'application/json', 'X-Relay-Request': '1'}
        selected = self.cookie if cookie is None else cookie
        if selected: h['Cookie'] = selected
        if agent: h['Authorization'] = 'Bearer ' + agent['token']
        h.update(headers or {})
        request = Request(self.origin + path, data=json.dumps(body).encode() if body is not None else None, headers=h)
        try:
            with urlopen(request, timeout=10) as response: return response.status, json.load(response), response.headers
        except HTTPError as exc: return exc.code, json.load(exc), exc.headers
    def login(self):
        code, _, headers = self.request('/api/login', {'token': self.token}, cookie='')
        self.assertEqual(code, 200)
        self.cookie = headers['Set-Cookie'].split(';')[0]
        return self.cookie
    def paired(self, enabled=True):
        pair = self.hub.pair({'code': self.hub.pair_code()['code'], 'name': 'Fixture PC', 'platform': 'Windows'})
        self.report(pair, enabled=enabled)
        return pair
    def report(self, pair, enabled=True, supported=True):
        return self.request('/api/agent/heartbeat', {'native_desktop': {'enabled': enabled, 'supported': supported, 'error': ''}}, agent=pair, cookie='')
    def start(self, pair):
        code, body, _ = self.request('/api/remote/start', {'device_id': pair['id']})
        self.assertEqual(code, 201, body)
        return body['id']
    def frame(self, pair, session, **kwargs):
        payload = {'session_id': session, 'frame': base64.b64encode(png()).decode(), 'width': 2, 'height': 2}
        payload.update(kwargs)
        return self.request('/api/agent/remote-frame', payload, agent=pair, cookie='')
    def input(self, session, event):
        return self.request('/api/remote/' + session + '/input', {'event': event})

    def test_owner_and_agent_authentication_and_csrf(self):
        pair = self.paired(); body = {'device_id': pair['id']}
        self.assertEqual(self.request('/api/remote/start', body)[0], 401)
        self.assertEqual(self.request('/api/remote/start', body, agent=pair)[0], 401)
        self.login()
        self.assertEqual(self.request('/api/remote/start', body, headers={'Origin': 'https://attacker.example'})[0], 403)
        self.assertEqual(self.request('/api/remote/start', body, headers={'X-Relay-Request': ''})[0], 403)
        session = self.start(pair)
        self.assertEqual(self.request('/api/agent/remote-poll', {})[0], 401)
        self.assertEqual(self.request('/api/agent/remote-frame', {'session_id': session})[0], 401)
        self.assertEqual(self.request('/api/remote/' + session + '/poll', {}, cookie='')[0], 401)
        self.assertEqual(self.request('/api/remote/' + session + '/input', {'event': {'type': 'click', 'x': .5, 'y': .5}}, headers={'X-Relay-Request': ''})[0], 403)
        self.assertEqual(self.request('/api/remote/' + session + '/stop', {}, headers={'Origin': 'https://attacker.example'})[0], 403)

    def test_session_bound_to_browser_and_device(self):
        first_cookie = self.login(); first, second = self.paired(), self.paired()
        session = self.start(first)
        code, body, _ = self.request('/api/agent/remote-poll', {}, agent=second, cookie='')
        self.assertEqual(code, 200); self.assertIsNone(body['session'])
        self.assertIn(self.frame(second, session)[0], (403, 404, 409))
        self.login()
        for operation, payload in [('poll', {}), ('stop', {}), ('input', {'event': {'type': 'key', 'key': 'Enter'}})]:
            self.assertIn(self.request('/api/remote/' + session + '/' + operation, payload)[0], (403, 404))
        self.assertEqual(self.request('/api/remote/start', {'device_id': first['id']})[0], 409)
        self.cookie = first_cookie
        self.assertEqual(self.request('/api/remote/' + session + '/stop', {})[0], 200)
        self.assertIsNone(self.request('/api/agent/remote-poll', {}, agent=first, cookie='')[1]['session'])

    def test_opt_in_online_and_disable_requirements(self):
        self.login(); pair = self.paired(enabled=False)
        self.assertEqual(self.request('/api/remote/start', {'device_id': pair['id']})[0], 409)
        self.report(pair, supported=False)
        self.assertEqual(self.request('/api/remote/start', {'device_id': pair['id']})[0], 409)
        self.report(pair); self.hub.state['devices'][pair['id']]['seen'] = time.time() - 60
        self.assertEqual(self.request('/api/remote/start', {'device_id': pair['id']})[0], 409)
        self.report(pair); session = self.start(pair); self.report(pair, enabled=False)
        self.assertIsNone(self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')[1]['session'])
        self.assertIn(self.frame(pair, session)[0], (403, 404, 409))

    def test_frame_bounds_and_metadata_validation(self):
        self.login(); pair = self.paired(); session = self.start(pair)
        for kwargs in [
            {'frame': 'not valid base64!'}, {'frame': base64.b64encode(b'not a PNG').decode()},
            {'width': 3}, {'width': True}, {'height': 801},
            {'frame': base64.b64encode(b'x' * (1024 * 1024 + 1)).decode()},
            {'frame': base64.b64encode(png(1281, 2)).decode(), 'width': 1281},
        ]:
            with self.subTest(kwargs={k: (v[:30] if isinstance(v, str) else v) for k, v in kwargs.items()}):
                self.assertIn(self.frame(pair, session, **kwargs)[0], (400, 413))
        self.assertEqual(self.frame(pair, session)[0], 200)
        code, result, headers = self.request('/api/remote/' + session + '/poll', {})
        self.assertEqual(code, 200)
        self.assertEqual(result['frame']['data'], base64.b64encode(png()).decode())
        self.assertEqual(headers['Cache-Control'], 'no-store')
        self.assertNotIn(result['frame']['data'], json.dumps(self.hub.state))

    def test_inputs_need_fresh_frame_and_validate_coordinates_and_limits(self):
        self.login(); pair = self.paired(); session = self.start(pair)
        self.assertEqual(self.input(session, {'type': 'click', 'x': .5, 'y': .5})[0], 409)
        self.assertEqual(self.frame(pair, session)[0], 200)
        invalid = [
            {'type': 'click', 'x': True, 'y': .5}, {'type': 'click', 'x': float('nan'), 'y': .5},
            {'type': 'click', 'x': float('inf'), 'y': .5}, {'type': 'click', 'x': 10**1000, 'y': .5}, {'type': 'click', 'x': -1, 'y': .5},
            {'type': 'click', 'x': .5, 'y': 1.1}, {'type': 'click', 'x': .5, 'y': .5, 'button': 'middle'},
            {'type': 'key', 'key': 'F24'}, {'type': 'key', 'key': 'Enter', 'modifiers': ['command']}, {'type': 'key', 'key': 'Enter', 'modifiers': [[]]},
            {'type': 'key', 'key': 'Enter', 'modifiers': ['ctrl'] * 5},
            {'type': 'key', 'key': 'Enter', 'command': 'unexpected'}, {'type': 'scroll', 'delta': 99999},
            {'type': 'text', 'text': 'x' * 1001}, {'type': 'drag', 'points': [{'x': .5, 'y': .5}]}, {'type': 'drag', 'points': [{}, {}]},
            {'type': 'drag', 'points': [{'x': .5, 'y': .5}] * 41}, {'type': 'shell', 'command': 'echo forbidden'},
        ]
        for event in invalid:
            with self.subTest(event=event): self.assertEqual(self.input(session, event)[0], 400)

    def test_queue_drained_once_and_expired_inputs_are_dropped(self):
        self.login(); pair = self.paired(); session = self.start(pair)
        self.assertEqual(self.frame(pair, session)[0], 200)
        click = {'type': 'click', 'x': .25, 'y': .75, 'button': 'left'}
        self.assertEqual(self.input(session, click)[0], 200)
        code, first, _ = self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')
        self.assertEqual(code, 200); self.assertEqual(first['session']['events'][0]['event'], click)
        self.assertEqual(self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')[1]['session']['events'], [])
        self.assertEqual(self.input(session, {'type': 'key', 'key': 'Enter'})[0], 200)
        with patch('remote.time.time', return_value=time.time() + 3):
            result = self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')[1]
            self.assertEqual(result['session']['events'], [])
            self.assertEqual(self.input(session, click)[0], 409)

    def test_queue_backpressure_is_bounded(self):
        self.login(); pair = self.paired(); session = self.start(pair)
        self.assertEqual(self.frame(pair, session)[0], 200)
        codes = [self.input(session, {'type': 'key', 'key': 'Enter'})[0] for _ in range(34)]
        self.assertIn(429, codes); self.assertLessEqual(codes.count(200), 32)

    def test_logout_owner_expiry_revocation_and_inactivity_end_sessions(self):
        self.login(); pair = self.paired(); self.start(pair)
        self.assertEqual(self.request('/api/logout', {})[0], 200)
        self.assertIsNone(self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')[1]['session'])
        self.login(); self.start(pair)
        self.hub.sessions[digest(self.cookie.split('=', 1)[1])] = time.time() - 1
        self.assertIsNone(self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')[1]['session'])
        self.login(); self.start(pair)
        with patch('remote.time.time', return_value=time.time() + 16):
            self.assertIsNone(self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')[1]['session'])
        session = self.start(pair)
        self.assertEqual(self.request('/api/devices/' + pair['id'] + '/revoke', {})[0], 200)
        self.assertEqual(self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')[0], 401)
        self.assertIn(self.request('/api/remote/' + session + '/poll', {})[0], (403, 404, 409))

    def test_absolute_lifetime_is_not_extended_by_polling(self):
        self.login(); pair = self.paired()
        with patch('remote.RemoteSessions.LIFETIME', 1):
            session = self.start(pair)
        now = time.time()
        with patch('remote.time.time', return_value=now + .5):
            self.assertEqual(self.request('/api/remote/' + session + '/poll', {})[0], 200)
        with patch('remote.time.time', return_value=now + 1.1):
            self.assertIsNone(self.request('/api/agent/remote-poll', {}, agent=pair, cookie='')[1]['session'])
    def test_hub_restart_never_persists_remote_frames_or_input(self):
        self.login(); pair = self.paired(); session = self.start(pair)
        self.assertEqual(self.frame(pair, session)[0], 200)
        self.assertEqual(self.input(session, {'type': 'text', 'text': 'UNIQUE_PRIVATE_INPUT'})[0], 200)
        self.hub.save()
        stored = self.hub.db.execute('SELECT data FROM state WHERE id=1').fetchone()[0]
        self.assertNotIn('UNIQUE_PRIVATE_INPUT', stored); self.assertNotIn(base64.b64encode(png()).decode(), stored)
        resumed = Hub(Path(self.temp.name) / 'hub', self.token)
        try: self.assertNotIn(session, json.dumps(resumed.state))
        finally: resumed.db.close()

if __name__ == '__main__': unittest.main(verbosity=2)



