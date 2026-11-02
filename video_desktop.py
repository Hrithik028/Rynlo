"""Optional live desktop video. No audio, recording, data channel, or implicit STUN."""
from __future__ import annotations
import asyncio, importlib.util, math, threading, time
from fractions import Fraction


def available():
    return all(importlib.util.find_spec(name) is not None for name in ('aiortc', 'av'))


def bounded_ttl(value, maximum):
    return type(value) in (int, float) and 0 < value <= maximum and math.isfinite(value)


def packed_bgra_frame(pixels, width, height, frame_class):
    """Copy packed capture bytes into AV's possibly padded plane."""
    if (type(width) is not int or type(height) is not int or not 1 <= width <= 1600
            or not 1 <= height <= 900 or len(pixels) != width * height * 4):
        raise ValueError('Invalid live video frame.')
    frame = frame_class(width, height, 'bgra')
    plane = frame.planes[0]
    row_bytes = width * 4
    if plane.line_size == row_bytes:
        plane.update(pixels)
    else:
        padded = bytearray(plane.buffer_size)
        for y in range(height):
            padded[y * plane.line_size:y * plane.line_size + row_bytes] = pixels[y * row_bytes:(y + 1) * row_bytes]
        plane.update(padded)
    return frame


class VideoDesktopSession:
    """One non-trickle offer/answer stream, restricted by a renewable lease."""
    def __init__(self, agent, session_id, offer, ice_servers, backend_factory, authorized):
        self.agent, self.session_id = agent, session_id
        self.offer, self.ice_servers = offer, ice_servers
        self.backend_factory, self.owner_authorized = backend_factory, authorized
        self.deadline, self.last_frame = 0.0, 0.0
        self.stopped = threading.Event()
        self.connected = False
        self.thread = self.loop = self.peer = None
        self.failed = False
        self.cancelled = False

    def renew(self, deadline):
        if type(deadline) in (int, float) and math.isfinite(deadline): self.deadline = deadline

    def authorized(self):
        return (not self.stopped.is_set() and not self.agent.stopped.is_set()
                and self.owner_authorized() and time.monotonic() < self.deadline)

    @property
    def streaming(self):
        return self.authorized() and self.connected and 0 < time.monotonic() - self.last_frame < 1.5

    def start(self):
        if self.thread is None and self.authorized():
            self.thread = threading.Thread(target=self._thread, daemon=True, name='relay-live-video')
            self.thread.start()

    def stop(self):
        self.cancelled = True
        self.stopped.set()
        self.connected = False
        # The watchdog closes on its own asyncio thread. The guard blocks frames.

    def _thread(self):
        try:
            asyncio.run(self._run())
        except Exception:
            self.failed = True
            # Never log SDP/IP addresses or Windows exception details.
            if (not self.cancelled and not self.agent.stopped.is_set() and self.owner_authorized()
                    and time.monotonic() < self.deadline):
                try: self.agent.post('/api/agent/remote-answer', {'session_id': self.session_id, 'error': True})
                except Exception: pass
        finally:
            self.connected = False
            self.stopped.set()

    async def _run(self):
        from aiortc import RTCConfiguration, RTCIceServer, RTCPeerConnection, RTCSessionDescription, VideoStreamTrack
        from aiortc.mediastreams import MediaStreamError
        from av import VideoFrame
        if not self.authorized(): return
        self.loop = asyncio.get_running_loop()
        backend = self.backend_factory()  # DPI context belongs to capture thread.
        outer = self
        class DesktopTrack(VideoStreamTrack):
            def __init__(self):
                super().__init__()
                self.started, self.number = None, 0
            async def recv(self):
                if not outer.authorized():
                    self.stop()
                    raise MediaStreamError
                now = time.monotonic()
                if self.started is None: self.started = now
                due = self.started + self.number / 15
                if due > now: await asyncio.sleep(due - now)
                if not outer.authorized():
                    self.stop()
                    raise MediaStreamError
                pixels, width, height = backend.capture_video()
                if not outer.authorized():
                    self.stop()
                    raise MediaStreamError
                frame = packed_bgra_frame(pixels, width, height, VideoFrame)
                frame.pts = round((time.monotonic() - self.started) * 90000)
                frame.time_base = Fraction(1, 90000)
                self.number = max(self.number + 1, int((time.monotonic() - self.started) * 15))
                outer.last_frame = time.monotonic()
                return frame
        servers = [RTCIceServer(urls=v['urls'], username=v.get('username'), credential=v.get('credential'))
                   for v in self.ice_servers]
        self.peer = RTCPeerConnection(RTCConfiguration(iceServers=servers))
        peer, track = self.peer, DesktopTrack()
        @peer.on('connectionstatechange')
        async def state_changed():
            self.connected = peer.connectionState == 'connected'
            if peer.connectionState in ('failed', 'closed'): self.stopped.set()
        async def watchdog():
            while self.authorized() and peer.connectionState not in ('closed', 'failed'):
                await asyncio.sleep(.1)
            track.stop()
            await peer.close()
        watcher = asyncio.create_task(watchdog())
        try:
            if not isinstance(self.offer, dict) or self.offer.get('type') != 'offer':
                raise ValueError('Video offer required.')
            sdp = self.offer.get('sdp')
            if not isinstance(sdp, str) or len(sdp) > 131072:
                raise ValueError('Invalid video offer.')
            await peer.setRemoteDescription(RTCSessionDescription(sdp=sdp, type='offer'))
            peer.addTrack(track)
            answer = await peer.createAnswer()
            await peer.setLocalDescription(answer)
            if not self.authorized(): return
            await asyncio.to_thread(self.agent.post, '/api/agent/remote-answer',
                                    {'session_id': self.session_id, 'type': 'answer', 'sdp': peer.localDescription.sdp})
            while self.authorized() and peer.connectionState not in ('closed', 'failed'):
                await asyncio.sleep(.1)
        finally:
            watcher.cancel()
            try: await watcher
            except asyncio.CancelledError: pass
            track.stop()
            await peer.close()
            self.connected = False
