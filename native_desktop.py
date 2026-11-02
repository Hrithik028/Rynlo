"""Opt-in Windows desktop transport using Python and native APIs.

Primary monitor, periodic PNG frames, no audio, clipboard, login-screen control,
UAC bypass, or Windows service. Run as the signed-in interactive user. Frames stay
in memory. Ctrl+Alt+F12 disables desktop until restart. No capture without a lease.
"""
from __future__ import annotations
import base64, ctypes, math, os, struct, threading, time, zlib
from video_desktop import VideoDesktopSession, available as video_available, bounded_ttl

MAX_FRAME_BYTES = 1024 * 1024
KEYS = {'Enter': 0x0D, 'Tab': 0x09, 'Escape': 0x1B, 'Backspace': 0x08,
        'Delete': 0x2E, 'ArrowUp': 0x26, 'ArrowDown': 0x28, 'ArrowLeft': 0x25,
        'ArrowRight': 0x27, 'Home': 0x24, 'End': 0x23, 'PageUp': 0x21,
        'PageDown': 0x22, 'Space': 0x20}
KEYS.update({c: ord(c.upper()) for c in 'abcdefghijklmnopqrstuvwxyz0123456789'})
MODIFIERS = {'ctrl': 0x11, 'alt': 0x12, 'shift': 0x10, 'win': 0x5B}
EXTENDED_KEYS = {0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x27, 0x28, 0x2E, 0x5B}


def validate_event(event):
    """Validate at the computer boundary, even if the hub already checked."""
    if not isinstance(event, dict):
        raise ValueError('Invalid desktop event.')
    kind = event.get('type')
    fields = {'click': {'type', 'x', 'y', 'button'}, 'double_click': {'type', 'x', 'y'},
              'scroll': {'type', 'delta'}, 'key': {'type', 'key', 'modifiers'},
              'text': {'type', 'text'}, 'drag': {'type', 'points'}}
    if not isinstance(kind, str) or kind not in fields or not set(event) <= fields[kind]:
        raise ValueError('Unsupported desktop event.')
    def coordinates(point):
        if not isinstance(point, dict):
            raise ValueError('Invalid pointer position.')
        for axis in ('x', 'y'):
            value = point.get(axis)
            if type(value) not in (int, float) or not 0 <= value <= 1 or not math.isfinite(value):
                raise ValueError('Invalid pointer position.')
    if kind in ('click', 'double_click'):
        coordinates(event)
        if kind == 'click' and event.get('button') not in ('left', 'right'):
            raise ValueError('Invalid pointer button.')
    elif kind == 'drag':
        points = event.get('points')
        if not isinstance(points, list) or not 2 <= len(points) <= 40:
            raise ValueError('Invalid drag path.')
        for point in points:
            if not isinstance(point, dict) or set(point) != {'x', 'y'}:
                raise ValueError('Invalid drag point.')
            coordinates(point)
    elif kind == 'scroll':
        value = event.get('delta')
        if type(value) is not int or not 0 < abs(value) <= 1200:
            raise ValueError('Invalid scroll distance.')
    elif kind == 'key':
        key = event.get('key')
        if not isinstance(key, str) or key not in KEYS:
            raise ValueError('Unsupported desktop key.')
        modifiers = event.get('modifiers', [])
        if (not isinstance(modifiers, list) or len(modifiers) > 4
                or any(not isinstance(k, str) or k not in MODIFIERS for k in modifiers)
                or len(set(modifiers)) != len(modifiers)):
            raise ValueError('Invalid key modifiers.')
    elif kind == 'text':
        value = event.get('text')
        if not isinstance(value, str) or not 1 <= len(value) <= 1000 or '\x00' in value:
            raise ValueError('Invalid desktop text.')
        value.encode('utf-16-le')
    else:
        raise ValueError('Unsupported desktop event.')
    return event


def png_from_bgra(pixels, width, height):
    """Encode a top-down packed Windows bitmap without disk IO."""
    if not 1 <= width <= 1280 or not 1 <= height <= 800 or len(pixels) != width * height * 4:
        raise ValueError('Invalid bitmap dimensions.')
    raw = bytearray(height * (width * 3 + 1))
    for y in range(height):
        row = pixels[y * width * 4:(y + 1) * width * 4]
        start = y * (width * 3 + 1) + 1
        raw[start:start + width * 3:3] = row[2::4]
        raw[start + 1:start + width * 3:3] = row[1::4]
        raw[start + 2:start + width * 3:3] = row[0::4]
    def chunk(name, payload):
        return struct.pack('!I', len(payload)) + name + payload + struct.pack('!I', zlib.crc32(name + payload))
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('!IIBBBBB', width, height, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 3)) + chunk(b'IEND', b''))


U32, I32, U16, HANDLE = ctypes.c_uint32, ctypes.c_int32, ctypes.c_uint16, ctypes.c_void_p
class BitmapHeader(ctypes.Structure):
    _fields_ = [('size', U32), ('width', I32), ('height', I32), ('planes', U16),
                ('bit_count', U16), ('compression', U32), ('image_size', U32),
                ('x_ppm', I32), ('y_ppm', I32), ('colors_used', U32), ('colors_important', U32)]
class BitmapInfo(ctypes.Structure):
    _fields_ = [('header', BitmapHeader), ('colors', U32 * 1)]
class MouseInput(ctypes.Structure):
    _fields_ = [('dx', I32), ('dy', I32), ('mouseData', U32), ('flags', U32),
                ('time', U32), ('extra', ctypes.c_size_t)]
class KeyboardInput(ctypes.Structure):
    _fields_ = [('vk', U16), ('scan', U16), ('flags', U32), ('time', U32), ('extra', ctypes.c_size_t)]
class HardwareInput(ctypes.Structure):
    _fields_ = [('message', U32), ('low', U16), ('high', U16)]
class InputUnion(ctypes.Union):
    _fields_ = [('mouse', MouseInput), ('keyboard', KeyboardInput), ('hardware', HardwareInput)]
class Input(ctypes.Structure):
    _fields_ = [('type', U32), ('value', InputUnion)]


class WindowsDesktop:
    def __init__(self):
        if os.name != 'nt':
            raise OSError('Desktop sharing currently requires Windows.')
        self.user = ctypes.WinDLL('user32', use_last_error=True)
        self.gdi = ctypes.WinDLL('gdi32', use_last_error=True)
        def bind(lib, name, args, result):
            fn = getattr(lib, name)
            fn.argtypes, fn.restype = args, result
            return fn
        bind(self.user, 'GetDC', [HANDLE], HANDLE)
        bind(self.user, 'ReleaseDC', [HANDLE, HANDLE], ctypes.c_int)
        bind(self.user, 'GetSystemMetrics', [ctypes.c_int], ctypes.c_int)
        bind(self.user, 'GetAsyncKeyState', [ctypes.c_int], ctypes.c_short)
        bind(self.user, 'OpenInputDesktop', [U32, ctypes.c_int, U32], HANDLE)
        bind(self.user, 'CloseDesktop', [HANDLE], ctypes.c_int)
        bind(self.user, 'GetUserObjectInformationW', [HANDLE, ctypes.c_int, HANDLE, U32, ctypes.POINTER(U32)], ctypes.c_int)
        bind(self.user, 'SendInput', [U32, ctypes.POINTER(Input), ctypes.c_int], U32)
        bind(self.gdi, 'CreateCompatibleDC', [HANDLE], HANDLE)
        bind(self.gdi, 'CreateCompatibleBitmap', [HANDLE, ctypes.c_int, ctypes.c_int], HANDLE)
        bind(self.gdi, 'SelectObject', [HANDLE, HANDLE], HANDLE)
        bind(self.gdi, 'DeleteObject', [HANDLE], ctypes.c_int)
        bind(self.gdi, 'DeleteDC', [HANDLE], ctypes.c_int)
        bind(self.gdi, 'StretchBlt', [HANDLE, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                   HANDLE, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, U32], ctypes.c_int)
        bind(self.gdi, 'SetStretchBltMode', [HANDLE, ctypes.c_int], ctypes.c_int)
        bind(self.gdi, 'SetBrushOrgEx', [HANDLE, ctypes.c_int, ctypes.c_int, HANDLE], ctypes.c_int)
        bind(self.gdi, 'GetDIBits', [HANDLE, HANDLE, U32, U32, HANDLE, ctypes.POINTER(BitmapInfo), U32], ctypes.c_int)
        if hasattr(self.user, 'SetThreadDpiAwarenessContext'):
            bind(self.user, 'SetThreadDpiAwarenessContext', [HANDLE], HANDLE)(ctypes.c_void_p(-4))

    def emergency_stop(self):
        return all(self.user.GetAsyncKeyState(key) & 0x8000 for key in (0x11, 0x12, 0x7B))

    def available(self):
        desktop = self.user.OpenInputDesktop(0, False, 1)
        if not desktop:
            return False
        try:
            name, required = ctypes.create_unicode_buffer(256), U32()
            ok = self.user.GetUserObjectInformationW(desktop, 2, name, ctypes.sizeof(name), ctypes.byref(required))
            return bool(ok and name.value.lower() == 'default')
        finally:
            self.user.CloseDesktop(desktop)

    def capture(self):
        if not self.available():
            raise OSError('The interactive desktop is unavailable.')
        for max_width, max_height in ((1280, 800), (960, 600), (640, 400)):
            pixels, width, height = self._bitmap(max_width, max_height)
            frame = png_from_bgra(pixels, width, height)
            if len(frame) <= MAX_FRAME_BYTES:
                return frame, width, height
        raise OSError('Screen frame exceeds the size limit.')

    def capture_video(self):
        if not self.available():
            raise OSError('The interactive desktop is unavailable.')
        return self._bitmap(1600, 900)

    def _bitmap(self, max_width, max_height):
        source_width, source_height = self.user.GetSystemMetrics(0), self.user.GetSystemMetrics(1)
        if source_width <= 0 or source_height <= 0:
            raise OSError('Primary monitor is unavailable.')
        ratio = min(1, max_width / source_width, max_height / source_height)
        width, height = max(1, round(source_width * ratio)), max(1, round(source_height * ratio))
        screen = self.user.GetDC(None)
        if not screen:
            raise OSError('Cannot read the interactive desktop.')
        memory = bitmap = previous = None
        try:
            memory = self.gdi.CreateCompatibleDC(screen)
            bitmap = self.gdi.CreateCompatibleBitmap(screen, width, height)
            if not memory or not bitmap:
                raise OSError('Cannot allocate a desktop frame.')
            previous = self.gdi.SelectObject(memory, bitmap)
            if not previous or previous == ctypes.c_void_p(-1).value:
                previous = None
                raise OSError('Cannot select a desktop bitmap.')
            self.gdi.SetStretchBltMode(memory, 4)
            self.gdi.SetBrushOrgEx(memory, 0, 0, None)
            if not self.gdi.StretchBlt(memory, 0, 0, width, height, screen, 0, 0, source_width, source_height, 0x40CC0020):
                raise OSError('Cannot capture the interactive desktop.')
            self.gdi.SelectObject(memory, previous)
            previous = None
            info = BitmapInfo()
            info.header = BitmapHeader(ctypes.sizeof(BitmapHeader), width, -height, 1, 32, 0, width * height * 4, 0, 0, 0, 0)
            pixels = ctypes.create_string_buffer(width * height * 4)
            if self.gdi.GetDIBits(screen, bitmap, 0, height, pixels, ctypes.byref(info), 0) != height:
                raise OSError('Cannot read a desktop frame.')
            return pixels.raw, width, height
        finally:
            if previous and memory:
                self.gdi.SelectObject(memory, previous)
            if bitmap:
                self.gdi.DeleteObject(bitmap)
            if memory:
                self.gdi.DeleteDC(memory)
            self.user.ReleaseDC(None, screen)

    def _send(self, value):
        if self.user.SendInput(1, ctypes.byref(value), ctypes.sizeof(Input)) != 1:
            raise OSError('Windows refused desktop input.')

    def _mouse(self, flags, x=0, y=0, data=0):
        self._send(Input(0, InputUnion(mouse=MouseInput(x, y, data & 0xFFFFFFFF, flags, 0, 0))))

    def _move(self, point):
        self._mouse(0x8001, round(point['x'] * 65535), round(point['y'] * 65535))

    def _key(self, key, up=False, unicode=False):
        flags = (2 if up else 0) | (4 if unicode else (1 if key in EXTENDED_KEYS else 0))
        self._send(Input(1, InputUnion(keyboard=KeyboardInput(0 if unicode else key, key if unicode else 0, flags, 0, 0))))

    def apply(self, event, authorized=lambda: True):
        validate_event(event)
        if not authorized() or not self.available():
            raise OSError('The interactive desktop is unavailable.')
        if any(self.user.GetAsyncKeyState(key) & 0x8000 for key in (*MODIFIERS.values(), 0x5C)):
            raise OSError('Release local modifier keys before using remote input.')
        kind = event['type']
        if kind in ('click', 'double_click'):
            self._move(event)
            down, up = (8, 16) if event.get('button') == 'right' else (2, 4)
            for _ in range(2 if kind == 'double_click' else 1):
                if not authorized():
                    break
                try:
                    self._mouse(down)
                finally:
                    self._mouse(up)
        elif kind == 'drag':
            self._move(event['points'][0])
            try:
                self._mouse(2)
                for point in event['points'][1:]:
                    if not authorized():
                        break
                    self._move(point)
                    time.sleep(0.01)
            finally:
                self._mouse(4)
        elif kind == 'scroll':
            self._mouse(0x0800, data=event['delta'])
        elif kind == 'key':
            pressed = []
            try:
                for key in [MODIFIERS[k] for k in event.get('modifiers', [])] + [KEYS[event['key']]]:
                    if not authorized():
                        break
                    pressed.append(key)
                    self._key(key)
            finally:
                first_error = None
                for key in reversed(pressed):
                    try:
                        self._key(key, up=True)
                    except OSError as exc:
                        first_error = exc
                if first_error:
                    raise first_error
        elif kind == 'text':
            encoded = event['text'].encode('utf-16-le')
            for offset in range(0, len(encoded), 2):
                if not authorized():
                    break
                unit = int.from_bytes(encoded[offset:offset + 2], 'little')
                try:
                    self._key(unit, unicode=True)
                finally:
                    self._key(unit, up=True, unicode=True)


class NativeDesktopWorker:
    def __init__(self, agent, enabled=False, backend_factory=WindowsDesktop):
        self.agent, self.enabled = agent, bool(enabled)
        self.supported = os.name == 'nt'
        self.error = '' if self.supported else 'Relay desktop currently requires Windows.'
        self.backend_factory, self.backend = backend_factory, None
        self.session_id, self.sequence, self.last_frame = None, 0, 0.0
        self.stop_watcher = threading.Event()
        self.video = None
        self.video_attempted = None
        self.last_video_report = 0.0
        self.lease_deadline = 0.0
        self.video_supported = video_available()

    def report(self):
        return {'enabled': self.enabled and self.supported, 'supported': self.supported, 'error': self.error, 'video_supported': self.video_supported}

    def disable(self, reason):
        self.enabled, self.error = False, reason
        self.stop_video()
        print('Relay desktop disabled: ' + reason, flush=True)

    def stop_video(self):
        if self.video is not None:
            self.video.stop()
            self.video = None

    def _watch(self):
        while not self.stop_watcher.wait(0.05) and not self.agent.stopped.is_set() and self.enabled:
            try:
                if self.backend.emergency_stop():
                    self.disable('Stopped locally with Ctrl+Alt+F12. Restart the agent to enable again.')
                    return
            except Exception:
                self.disable('Local desktop stop shortcut became unavailable.')
                return

    def step(self):
        """One authenticated request cycle. Failed events are not replayed."""
        if not self.enabled or not self.supported or self.agent.stopped.is_set():
            return
        request_started = time.monotonic()
        try:
            result = self.agent.post('/api/agent/remote-poll', {})
        except Exception:
            self.stop_video()
            raise
        session = result.get('session')
        if not session:
            if self.session_id:
                print('Relay desktop session ended.', flush=True)
            self.stop_video()
            self.session_id, self.sequence, self.error = None, 0, ''
            self.video_attempted = None
            return
        # New hubs send remaining TTLs. Subtract the entire request round trip
        # conservatively, so wall-clock skew cannot extend a session/input lease.
        if 'ttl' in session:
            ttl = session['ttl']
            if not bounded_ttl(ttl, 15):
                self.stop_video()
                return
            lease = request_started + ttl
        else:
            expiry = session.get('expires', 0)
            now = time.time()
            if type(expiry) not in (int, float) or not now < expiry <= now + 1200 or not math.isfinite(expiry):
                self.stop_video()
                return
            lease = time.monotonic() + expiry - now
        self.lease_deadline = lease
        def authorized():
            return self.enabled and not self.agent.stopped.is_set() and time.monotonic() < lease
        if not authorized():
            self.stop_video()
            return
        session_id = session.get('id')
        if not isinstance(session_id, str) or not session_id or len(session_id) > 128:
            raise ValueError('Invalid desktop session.')
        if session_id != self.session_id:
            self.stop_video()
            self.video_attempted = None
            self.session_id, self.sequence, self.last_frame = session_id, 0, 0
            print('Relay desktop session active. Press Ctrl+Alt+F12 here to stop.', flush=True)
        if self.video is not None:
            self.video.renew(lease)
        elif session.get('offer') and self.video_supported and self.video_attempted != session_id:
            self.video_attempted = session_id
            self.video = VideoDesktopSession(self.agent, session_id, session['offer'], session.get('ice_servers', []),
                self.backend_factory, lambda: self.enabled and not self.agent.stopped.is_set() and self.session_id == session_id)
            self.video.renew(lease)
            self.video.start()
        if self.video is not None and time.monotonic() - self.last_video_report >= .5:
            self.last_video_report = time.monotonic()
            self.agent.post('/api/agent/remote-video', {'session_id': session_id, 'streaming': bool(self.video.streaming)})
        for item in session.get('events', [])[:64]:
            if not authorized():
                return
            if not isinstance(item, dict):
                continue
            sequence = item.get('seq')
            if type(sequence) is not int or sequence <= self.sequence:
                continue
            self.sequence = sequence
            if 'ttl' in session:
                ttl = item.get('ttl')
                if not bounded_ttl(ttl, 2): continue
                deadline = request_started + ttl
            else:
                expires = item.get('expires')
                now = time.time()
                if type(expires) not in (int, float) or not now < expires <= now + 2 or not math.isfinite(expires): continue
                deadline = time.monotonic() + expires - now
            def input_authorized():
                return authorized() and time.monotonic() < deadline
            if not input_authorized(): continue
            try:
                self.backend.apply(item.get('event'), input_authorized)
            except (OSError, ValueError, TypeError):
                self.error = 'Desktop input was refused. Check the PC is unlocked and the target app is not elevated.'
                self.agent.post('/api/agent/remote-frame', {'session_id': session_id, 'error': self.error})
                return
        interval = 3.0 if self.video is not None and self.video.streaming else .5
        if authorized() and time.monotonic() - self.last_frame >= interval:
            self.last_frame = time.monotonic()
            try:
                frame, width, height = self.backend.capture()
                if len(frame) > MAX_FRAME_BYTES:
                    raise OSError('Frame too large.')
                if not authorized():
                    return
                self.agent.post('/api/agent/remote-frame', {'session_id': session_id,
                    'frame': base64.b64encode(frame).decode('ascii'), 'width': width, 'height': height})
                self.error = ''
            except OSError:
                self.error = 'Screen capture unavailable. Keep the PC unlocked in its interactive Windows session.'
                self.agent.post('/api/agent/remote-frame', {'session_id': session_id, 'error': self.error})

    def run(self):
        if not self.enabled or not self.supported:
            return
        try:
            self.backend = self.backend_factory()
        except (OSError, AttributeError):
            self.disable('Windows desktop APIs are unavailable in this session.')
            return
        print('Relay desktop mode enabled. Ctrl+Alt+F12 disables it locally.', flush=True)
        watcher = threading.Thread(target=self._watch, daemon=True, name='relay-desktop-stop')
        watcher.start()
        try:
            while self.enabled and not self.agent.stopped.is_set():
                try:
                    self.step()
                except Exception as exc:
                    self.stop_video()
                    code = getattr(exc, 'code', None)
                    if code == 401:
                        self.disable('Device credentials were revoked or expired.')
                        self.agent.stopped.set()
                        break
                    if code == 404:
                        self.session_id, self.sequence = None, 0
                    self.error = 'Desktop connection interrupted; waiting for an authenticated hub response.'
                    self.agent.stopped.wait(1)
                self.agent.stopped.wait(0.15)
        finally:
            self.stop_video()
            self.stop_watcher.set()
            watcher.join(timeout=1)
