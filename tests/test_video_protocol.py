"""Live-video signalling authorization. Synthetic SDP; no OS capture/input."""
import json, os, sys, time, unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
sys.path.insert(0,str(Path(__file__).resolve().parent))
import test_remote as helpers
OFFER='v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\ns=Relay fixture\r\nt=0 0\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=recvonly\r\n'
ANSWER=OFFER.replace('a=recvonly','a=sendonly')
class VideoProtocolTests(unittest.TestCase):
    request=helpers.RemoteTests.request
    login=helpers.RemoteTests.login
    start=helpers.RemoteTests.start
    frame=helpers.RemoteTests.frame
    input=helpers.RemoteTests.input
    def setUp(self):
        self.ice_env=patch.dict(os.environ,{'RELAY_ICE_SERVERS':''});self.ice_env.start()
        helpers.RemoteTests.setUp(self)
    def tearDown(self):
        helpers.RemoteTests.tearDown(self);self.ice_env.stop()
    def paired(self,video=True):
        pair=self.hub.pair(dict(code=self.hub.pair_code()['code'],name='Video fixture PC',platform='Windows'))
        self.request('/api/agent/heartbeat',{'native_desktop':{'enabled':True,'supported':True,'video_supported':video}},agent=pair,cookie='')
        return pair
    def signal(self,session,**kwargs):
        body={'type':'offer','sdp':OFFER};body.update(kwargs)
        return self.request('/api/remote/'+session+'/signal',body)
    def answer(self,pair,session,**kwargs):
        body={'session_id':session,'type':'answer','sdp':ANSWER};body.update(kwargs)
        return self.request('/api/agent/remote-answer',body,agent=pair,cookie='')
    def video(self,pair,session,streaming=True):
        return self.request('/api/agent/remote-video',{'session_id':session,'streaming':streaming},agent=pair,cookie='')
    def poll(self,session):return self.request('/api/remote/'+session+'/poll',{})
    def connected(self):
        self.login();pair=self.paired();session=self.start(pair)
        self.assertEqual(self.signal(session)[0],200);self.assertEqual(self.answer(pair,session)[0],200)
        return pair,session
    def test_signalling_requires_owner_csrf_and_video_capability(self):
        self.login();pair=self.paired(False);session=self.start(pair)
        self.assertEqual(self.signal(session)[0],409)
        self.request('/api/remote/'+session+'/stop',{})
        pair=self.paired();session=self.start(pair);path='/api/remote/'+session+'/signal';body={'type':'offer','sdp':OFFER}
        self.assertEqual(self.request(path,body,cookie='')[0],401)
        self.assertEqual(self.request(path,body,headers={'X-Relay-Request':''})[0],403)
        self.assertEqual(self.request(path,body,headers={'Origin':'https://attacker.example'})[0],403)
        self.assertEqual(self.request('/api/agent/remote-answer',{'session_id':session,'type':'answer','sdp':ANSWER})[0],401)
        self.assertEqual(self.request('/api/agent/remote-video',{'session_id':session,'streaming':True})[0],401)
    def test_offers_and_answers_are_bounded_and_immutable(self):
        self.login();pair=self.paired();session=self.start(pair)
        for payload in [{'type':'answer'},{'sdp':1},{'sdp':'not SDP'},{'sdp':'v=0\r\nm=audio 9 RTP/AVP 0\r\n'},{'sdp':OFFER+'x'*131073}]:
            with self.subTest(payload=str(payload)[:60]):self.assertIn(self.signal(session,**payload)[0],(400,413))
        self.assertEqual(self.signal(session)[0],200);self.assertEqual(self.signal(session)[0],200)
        self.assertEqual(self.signal(session,sdp=OFFER.replace('1 1','2 2'))[0],409)
        self.assertEqual(self.answer(pair,session,type='offer')[0],400)
        self.assertEqual(self.answer(pair,session)[0],200);self.assertEqual(self.answer(pair,session)[0],200)
        self.assertEqual(self.answer(pair,session,sdp=ANSWER.replace('1 1','3 3'))[0],409)
        self.assertEqual(self.poll(session)[1]['answer'],{'type':'answer','sdp':ANSWER})
    def test_signalling_and_video_bound_to_browser_and_pc(self):
        original=self.login();first,second=self.paired(),self.paired();session=self.start(first)
        self.assertEqual(self.signal(session)[0],200)
        self.assertIn(self.answer(second,session)[0],(403,404));self.assertIn(self.video(second,session)[0],(403,404))
        self.assertIsNone(self.request('/api/agent/remote-poll',{},agent=second,cookie='')[1]['session'])
        self.login();self.assertIn(self.signal(session)[0],(403,404));self.assertIn(self.poll(session)[0],(403,404))
        self.cookie=original;self.assertEqual(self.answer(first,session)[0],200);self.assertEqual(self.video(first,session)[0],200)
    def test_only_fresh_negotiated_video_authorizes_input(self):
        self.login();pair=self.paired();session=self.start(pair)
        self.assertEqual(self.video(pair,session)[0],409);self.assertEqual(self.signal(session)[0],200)
        self.assertEqual(self.video(pair,session)[0],409);self.assertEqual(self.answer(pair,session)[0],200)
        for value in [1,'true',None,[],{}]:self.assertEqual(self.video(pair,session,value)[0],400)
        self.assertEqual(self.video(pair,session)[0],200)
        self.assertEqual(self.input(session,{'type':'key','key':'Enter'})[0],200)
        age=self.poll(session)[1]['video_age'];self.assertIsInstance(age,(int,float));self.assertGreaterEqual(age,0);self.assertLess(age,3)
        with patch('remote.time.time',return_value=time.time()+3.1):self.assertEqual(self.input(session,{'type':'key','key':'Enter'})[0],409)
        self.assertEqual(self.video(pair,session,False)[0],200);self.assertEqual(self.input(session,{'type':'key','key':'Enter'})[0],409)
    def test_video_failure_keeps_screenshot_fallback(self):
        pair,session=self.connected();self.assertEqual(self.video(pair,session)[0],200)
        self.assertEqual(self.request('/api/agent/remote-answer',{'session_id':session,'error':True},agent=pair,cookie='')[0],200)
        result=self.poll(session)[1];self.assertTrue(result['video_error']);self.assertIsNone(result['video_age'])
        self.assertEqual(self.video(pair,session)[0],409)
        self.assertEqual(self.frame(pair,session)[0],200);self.assertEqual(self.input(session,{'type':'text','text':'fallback'})[0],200)
    def test_agent_poll_supplies_bounded_relative_ttls(self):
        pair,session=self.connected();self.video(pair,session);self.input(session,{'type':'key','key':'Enter'})
        data=self.request('/api/agent/remote-poll',{},agent=pair,cookie='')[1]['session']
        self.assertEqual(data['offer'],{'type':'offer','sdp':OFFER});self.assertEqual(data['ice_servers'],[])
        self.assertGreater(data['ttl'],0);self.assertLessEqual(data['ttl'],15);self.assertGreater(data['server_time'],0)
        self.assertEqual(len(data['events']),1);self.assertGreater(data['events'][0]['ttl'],0);self.assertLessEqual(data['events'][0]['ttl'],2)
        self.assertEqual(self.request('/api/agent/remote-poll',{},agent=pair,cookie='')[1]['session']['events'],[])
    def test_turn_credentials_and_sdp_are_session_only(self):
        ice=[{'urls':['turn:turn.example.com:3478?transport=udp'],'username':'fixture-user','credential':'UNIQUE_TURN_SECRET'}]
        with patch.dict(os.environ,{'RELAY_ICE_SERVERS':json.dumps(ice)}):
            self.login();pair=self.paired();code,started,_=self.request('/api/remote/start',{'device_id':pair['id']})
            self.assertEqual(code,201);self.assertTrue(started['video_supported']);self.assertEqual(started['ice_servers'],ice)
            session=started['id'];self.signal(session);self.answer(pair,session)
            self.assertEqual(self.request('/api/agent/remote-poll',{},agent=pair,cookie='')[1]['session']['ice_servers'],ice)
            snapshot=json.dumps(self.request('/api/state')[1]);self.assertNotIn('UNIQUE_TURN_SECRET',snapshot);self.assertNotIn(OFFER,snapshot)
            self.hub.save();stored=self.hub.db.execute('SELECT data FROM state WHERE id=1').fetchone()[0]
            self.assertNotIn('UNIQUE_TURN_SECRET',stored);self.assertNotIn('Relay fixture',stored)
    def test_malformed_ice_config_disables_video_only(self):
        invalid=['not json','{}','[1]',json.dumps([{'urls':'https://example.com'}]),json.dumps([{'urls':'turn:example.com'}])]
        for value in invalid:
            with self.subTest(value=value),patch.dict(os.environ,{'RELAY_ICE_SERVERS':value}):
                self.login();pair=self.paired();code,started,_=self.request('/api/remote/start',{'device_id':pair['id']})
                self.assertEqual(code,201);self.assertFalse(started['video_supported']);self.assertEqual(started['ice_servers'],[])
                self.assertTrue(started['video_error']);session=started['id'];self.assertEqual(self.signal(session)[0],409)
                self.assertEqual(self.frame(pair,session)[0],200);self.assertEqual(self.input(session,{'type':'key','key':'Enter'})[0],200)
                self.request('/api/remote/'+session+'/stop',{})
    def test_stop_and_revoke_reject_late_signals(self):
        pair,session=self.connected();self.assertEqual(self.request('/api/remote/'+session+'/stop',{})[0],200)
        self.assertIn(self.answer(pair,session)[0],(403,404));self.assertIn(self.video(pair,session)[0],(403,404))
        session=self.start(pair);self.signal(session);self.request('/api/devices/'+pair['id']+'/revoke',{})
        self.assertEqual(self.answer(pair,session)[0],401);self.assertIn(self.poll(session)[0],(403,404))
if __name__=='__main__':unittest.main(verbosity=2)


