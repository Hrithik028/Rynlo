"""Video transport tests. Synthetic pixels only; no Windows capture or input."""
import asyncio, os, threading, time, unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
from native_desktop import NativeDesktopWorker, png_from_bgra
from video_desktop import VideoDesktopSession, bounded_ttl, packed_bgra_frame, available


class VideoDesktopTests(unittest.TestCase):
    def test_ttl_bounds_reject_booleans_infinity_and_huge_numbers(self):
        for value in (None,True,0,-1,float('inf'),float('nan'),10**1000,16):
            self.assertFalse(bounded_ttl(value,15))
        self.assertTrue(bounded_ttl(.01,15))
        self.assertTrue(bounded_ttl(15,15))

    def test_bgra_copy_respects_av_stride(self):
        plane=SimpleNamespace(line_size=16,buffer_size=32,update=Mock())
        frame=SimpleNamespace(planes=[plane])
        factory=Mock(return_value=frame)
        pixels=bytes(range(24))
        self.assertIs(packed_bgra_frame(pixels,3,2,factory),frame)
        self.assertEqual(plane.update.call_args.args[0],pixels[:12]+bytes(4)+pixels[12:]+bytes(4))
        factory.assert_called_once_with(3,2,'bgra')

    def test_bad_video_dimensions_fail_before_allocation(self):
        factory=Mock()
        for width,height,pixels in [(1601,1,b''),(1,901,b''),(True,1,b'1234'),(1,1,b'')]:
            with self.assertRaises(ValueError): packed_bgra_frame(pixels,width,height,factory)
        factory.assert_not_called()

    def make_session(self,authorized=lambda:True):
        agent=SimpleNamespace(stopped=threading.Event(),post=Mock())
        return VideoDesktopSession(agent,'test',{'type':'offer','sdp':'synthetic'},[],Mock(),authorized)

    def test_video_never_starts_without_live_lease(self):
        video=self.make_session()
        video.start()
        self.assertIsNone(video.thread)
        video.renew(time.monotonic()+10)
        video.stop()
        video.start()
        self.assertIsNone(video.thread)

    def test_streaming_requires_fresh_capture_connection_and_local_permission(self):
        allowed=[True]
        video=self.make_session(lambda:allowed[0])
        video.renew(time.monotonic()+10)
        video.connected=True
        video.last_frame=time.monotonic()-.1
        self.assertTrue(video.streaming)
        allowed[0]=False
        self.assertFalse(video.streaming)
        allowed[0]=True
        video.last_frame=time.monotonic()-2
        self.assertFalse(video.streaming)
        video.last_frame=time.monotonic()-.1
        video.renew(time.monotonic()-1)
        self.assertFalse(video.streaming)

    def make_worker(self,response):
        agent=SimpleNamespace(stopped=threading.Event(),post=Mock(return_value=response))
        worker=NativeDesktopWorker(agent,enabled=True)
        worker.supported=True
        worker.backend=Mock()
        worker.backend.capture.return_value=(png_from_bgra(b'\0\0\0\0',1,1),1,1)
        return agent,worker

    def test_remaining_ttl_ignores_wall_clock_skew(self):
        response={'session':{'id':'session','ttl':15,'expires':-999,'events':[{'seq':1,'ttl':2,'expires':-999,'event':{'type':'key','key':'Enter'}}]}}
        agent,worker=self.make_worker(response)
        with patch('native_desktop.time.time',return_value=10**12): worker.step()
        worker.backend.apply.assert_called_once()
        self.assertTrue(worker.backend.apply.call_args.args[1]())

    def test_slow_roundtrip_exhausts_input_ttl(self):
        clock=[100.0]
        response={'session':{'id':'session','ttl':15,'events':[{'seq':1,'ttl':2,'event':{'type':'key','key':'Enter'}}]}}
        agent,worker=self.make_worker(response)
        def reply(path,body):
            if path.endswith('remote-poll'): clock[0]=103
            return response
        agent.post.side_effect=reply
        with patch('native_desktop.time.monotonic',side_effect=lambda:clock[0]): worker.step()
        worker.backend.apply.assert_not_called()
        self.assertEqual(worker.sequence,1)

    def test_expired_roundtrip_stops_existing_video(self):
        clock=[100.0]
        agent,worker=self.make_worker({'session':{'id':'session','ttl':1,'events':[]}})
        video=worker.video=Mock()
        def reply(*args):
            clock[0]=102
            return {'session':{'id':'session','ttl':1,'events':[]}}
        agent.post.side_effect=reply
        with patch('native_desktop.time.monotonic',side_effect=lambda:clock[0]): worker.step()
        video.stop.assert_called_once()
        worker.backend.capture.assert_not_called()

    def test_video_offer_started_once_and_stopped_on_loss(self):
        response={'session':{'id':'session','ttl':15,'offer':{'type':'offer','sdp':'fixture'},'ice_servers':[],'events':[]}}
        agent,worker=self.make_worker(response)
        worker.video_supported=True
        with patch('native_desktop.VideoDesktopSession') as factory:
            factory.return_value.streaming=False
            worker.step();worker.step()
            factory.assert_called_once()
            self.assertGreaterEqual(factory.return_value.renew.call_count,2)
            agent.post.side_effect=OSError('network lost')
            with self.assertRaises(OSError): worker.step()
            factory.return_value.stop.assert_called_once()
            agent.post.side_effect=None
            worker.step()
            factory.assert_called_once()  # No speculative video retry after uncertainty.

    def test_no_session_disables_video(self):
        agent,worker=self.make_worker({'session':None})
        video=worker.video=Mock()
        worker.step()
        video.stop.assert_called_once()
        self.assertIsNone(worker.video)


@unittest.skipUnless(os.getenv('RELAY_TEST_WEBRTC')=='1' and available(), 'Set RELAY_TEST_WEBRTC=1 with aiortc installed for local synthetic RTP test.')
class VideoLoopbackTests(unittest.IsolatedAsyncioTestCase):
    async def test_synthetic_video_reaches_peer_and_stop_ends_capture(self):
        from aiortc import RTCPeerConnection,RTCConfiguration,RTCSessionDescription
        peer=RTCPeerConnection(RTCConfiguration(iceServers=[]))
        peer.addTransceiver('video',direction='recvonly')
        received=asyncio.Future()
        @peer.on('track')
        def on_track(track):
            async def read():
                try:
                    frame=await track.recv()
                    if not received.done():received.set_result(frame)
                except Exception as exc:
                    if not received.done():received.set_exception(exc)
            asyncio.create_task(read())
        await peer.setLocalDescription(await peer.createOffer())
        answer_event=threading.Event();answers=[];captures=[]
        class FixtureBackend:
            def capture_video(self):
                captures.append(time.monotonic())
                return b'\x20\x80\xc0\xff'*(64*48),64,48
        class FixtureAgent:
            stopped=threading.Event()
            def post(self,path,body):
                if path.endswith('remote-answer'):
                    answers.append(body);answer_event.set()
                return {'ok':True}
        video=VideoDesktopSession(FixtureAgent(),'loopback',{'type':'offer','sdp':peer.localDescription.sdp},[],FixtureBackend,lambda:True)
        video.renew(time.monotonic()+12)
        try:
            video.start()
            self.assertTrue(await asyncio.to_thread(answer_event.wait,8),'Video answer did not arrive')
            self.assertNotIn('error',answers[0])
            await peer.setRemoteDescription(RTCSessionDescription(sdp=answers[0]['sdp'],type='answer'))
            frame=await asyncio.wait_for(received,8)
            self.assertEqual((frame.width,frame.height),(64,48))
            self.assertTrue(captures)
            video.stop()
            await asyncio.sleep(.2)
            stopped_count=len(captures)
            await asyncio.sleep(.2)
            self.assertEqual(len(captures),stopped_count)
            self.assertFalse(video.streaming)
        finally:
            video.stop()
            await peer.close()
            if video.thread: await asyncio.to_thread(video.thread.join,2)


if __name__=='__main__': unittest.main(verbosity=2)
