"""Offline tests: never capture or inject input into the actual user desktop."""
import base64
import ctypes
import struct
import threading
import time
import unittest
import zlib
from types import SimpleNamespace
from unittest.mock import Mock, patch

from native_desktop import (NativeDesktopWorker, WindowsDesktop, Input, BitmapHeader,
                            MAX_FRAME_BYTES, png_from_bgra, validate_event)


class NativeDesktopTests(unittest.TestCase):
    def make_worker(self, response=None):
        agent = SimpleNamespace(stopped=threading.Event(), post=Mock(return_value=response or {'session': None}))
        worker = NativeDesktopWorker(agent, enabled=True)
        worker.supported = True
        worker.backend = Mock()
        worker.backend.capture.return_value = (png_from_bgra(b'\x00\x00\xff\x00', 1, 1), 1, 1)
        return agent, worker

    def session(self, events=None):
        for item in events or []:
            item.setdefault('expires', time.time() + 1.9)
        return {'session': {'id': 'fixture-session', 'expires': time.time() + 30, 'events': events or []}}

    def test_png_preserves_rgb_order_top_down_and_crc(self):
        png = png_from_bgra(bytes([0, 0, 255, 0, 0, 255, 0, 0, 255, 0, 0, 0, 255, 255, 255, 0]), 2, 2)
        self.assertEqual(png[:8], b'\x89PNG\r\n\x1a\n')
        offset, chunks = 8, {}
        while offset < len(png):
            length = struct.unpack('!I', png[offset:offset + 4])[0]
            kind = png[offset + 4:offset + 8]
            value = png[offset + 8:offset + 8 + length]
            crc = struct.unpack('!I', png[offset + 8 + length:offset + 12 + length])[0]
            self.assertEqual(crc, zlib.crc32(kind + value))
            chunks[kind] = value
            offset += 12 + length
        self.assertEqual(struct.unpack('!IIBBBBB', chunks[b'IHDR']), (2, 2, 8, 2, 0, 0, 0))
        self.assertEqual(zlib.decompress(chunks[b'IDAT']), bytes([0, 255, 0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 255]))
        with self.assertRaises(ValueError):
            png_from_bgra(b'', 1281, 1)

    def test_invalid_inputs_rejected_before_injection(self):
        invalid = [None, {}, {'type': 'click', 'x': float('nan'), 'y': .5},
                   {'type': 'click', 'x': True, 'y': .5}, {'type': 'click', 'x': 1.1, 'y': 0},
                   {'type': 'scroll', 'delta': 1201}, {'type': 'scroll', 'delta': 1.5},
                   {'type': 'key', 'key': 'F12'}, {'type': 'key', 'key': []},
                   {'type': 'key', 'key': 'a', 'modifiers': ['ctrl', 'ctrl']},
                   {'type': 'key', 'key': 'a', 'modifiers': [[]]},
                   {'type': 'text', 'text': '\x00'}, {'type': 'text', 'text': 'x' * 1001},
                   {'type': 'text', 'text': '\ud800'}, {'type': 'drag', 'points': [{'x': 0, 'y': 0}]}]
        for event in invalid:
            with self.subTest(event=repr(event)), self.assertRaises((ValueError, UnicodeError)):
                validate_event(event)
        for event in [{'type': 'click', 'x': 0, 'y': 1, 'button': 'right'},
                      {'type': 'key', 'key': 'a', 'modifiers': ['ctrl']},
                      {'type': 'text', 'text': 'Hello 🖥'}, {'type': 'scroll', 'delta': -120},
                      {'type': 'drag', 'points': [{'x': 0, 'y': 0}, {'x': 1, 'y': 1}]}]:
            self.assertEqual(validate_event(event), event)

    def test_no_capture_without_live_session_or_local_enable(self):
        agent, worker = self.make_worker()
        worker.step()
        worker.backend.capture.assert_not_called()
        expired = self.session()
        expired['session']['expires'] = time.time() - 1
        agent.post.return_value = expired
        worker.step()
        worker.backend.capture.assert_not_called()
        worker.enabled = False
        agent.post.reset_mock()
        worker.step()
        agent.post.assert_not_called()

    def test_frame_stays_in_memory_and_matches_protocol(self):
        agent, worker = self.make_worker(self.session())
        worker.step()
        calls = agent.post.call_args_list
        self.assertEqual(calls[0].args[0], '/api/agent/remote-poll')
        self.assertEqual(calls[1].args[0], '/api/agent/remote-frame')
        data = calls[1].args[1]
        self.assertEqual(data['session_id'], 'fixture-session')
        self.assertEqual((data['width'], data['height']), (1, 1))
        self.assertTrue(base64.b64decode(data['frame']).startswith(b'\x89PNG'))
        worker.step()
        self.assertEqual(worker.backend.capture.call_count, 1)

    def test_sequence_prevents_duplicate_and_failed_input_replay(self):
        event = {'seq': 7, 'event': {'type': 'key', 'key': 'Enter'}}
        agent, worker = self.make_worker(self.session([event, event]))
        worker.step()
        worker.step()
        self.assertEqual(worker.backend.apply.call_count, 1)
        worker.backend.apply.side_effect = OSError('Windows refused')
        event['seq'] = 8
        worker.step()
        worker.step()
        self.assertEqual(worker.backend.apply.call_count, 2)

    def test_local_stop_during_poll_blocks_returned_input_and_capture(self):
        agent, worker = self.make_worker()
        def stop_before_reply(*_):
            worker.enabled = False
            return self.session([{'seq': 1, 'event': {'type': 'key', 'key': 'Enter'}}])
        agent.post.side_effect = stop_before_reply
        worker.step()
        worker.backend.apply.assert_not_called()
        worker.backend.capture.assert_not_called()

    def test_network_failure_does_not_use_previous_events(self):
        agent, worker = self.make_worker(self.session([{'seq': 1, 'event': {'type': 'key', 'key': 'Enter'}}]))
        worker.step()
        worker.backend.reset_mock()
        agent.post.side_effect = OSError('No route')
        with self.assertRaises(OSError):
            worker.step()
        worker.backend.apply.assert_not_called()
        worker.backend.capture.assert_not_called()

    def test_capture_error_and_oversized_frame_do_not_upload_pixels(self):
        for failure in (OSError('Sensitive OS message'), None):
            agent, worker = self.make_worker(self.session())
            worker.backend.capture.side_effect = failure
            worker.backend.capture.return_value = (b'x' * (MAX_FRAME_BYTES + 1), 1280, 800)
            worker.step()
            data = agent.post.call_args_list[-1].args[1]
            self.assertIn('error', data)
            self.assertNotIn('frame', data)
            self.assertNotIn('Sensitive', data['error'])

    def desktop_fixture(self):
        desktop = WindowsDesktop.__new__(WindowsDesktop)
        desktop.user = Mock()
        desktop.user.GetAsyncKeyState.return_value = 0
        desktop.available = Mock(return_value=True)
        desktop._mouse = Mock()
        desktop._key = Mock()
        desktop._move = Mock()
        return desktop

    def test_key_release_attempted_for_every_modifier_on_failure(self):
        desktop = self.desktop_fixture()
        def key(vk, up=False):
            if vk == ord('A'):
                raise OSError('Target disappeared')
        desktop._key.side_effect = key
        with self.assertRaises(OSError):
            desktop.apply({'type': 'key', 'key': 'a', 'modifiers': ['ctrl', 'shift']})
        self.assertEqual(desktop._key.call_args_list[-2].args, (0x10,))
        self.assertEqual(desktop._key.call_args_list[-2].kwargs, {'up': True})
        self.assertEqual(desktop._key.call_args_list[-1].args, (0x11,))
        self.assertEqual(desktop._key.call_args_list[-1].kwargs, {'up': True})

    def test_drag_button_released_when_move_fails(self):
        desktop = self.desktop_fixture()
        desktop._move.side_effect = [None, OSError('Screen changed')]
        with self.assertRaises(OSError):
            desktop.apply({'type': 'drag', 'points': [{'x': 0, 'y': 0}, {'x': 1, 'y': 1}]})
        self.assertEqual([c.args[0] for c in desktop._mouse.call_args_list], [2, 4])

    def test_locked_desktop_and_physical_modifier_block_input(self):
        desktop = self.desktop_fixture()
        desktop.available.return_value = False
        with self.assertRaises(OSError):
            desktop.apply({'type': 'text', 'text': 'hello'})
        desktop.available.return_value = True
        desktop.user.GetAsyncKeyState.return_value = 0x8000
        with self.assertRaises(OSError):
            desktop.apply({'type': 'key', 'key': 'Enter'})
        desktop._key.assert_not_called()
        desktop._mouse.assert_not_called()

    def test_unicode_uses_utf16_surrogate_pairs_and_releases(self):
        desktop = self.desktop_fixture()
        desktop.apply({'type': 'text', 'text': '😀'})
        self.assertEqual([c.args[0] for c in desktop._key.call_args_list], [0xD83D, 0xD83D, 0xDE00, 0xDE00])
        self.assertTrue(desktop._key.call_args_list[-1].kwargs['up'])

    def test_bitmap_handles_cleaned_and_deselected_before_read(self):
        desktop = WindowsDesktop.__new__(WindowsDesktop)
        desktop.user, desktop.gdi = Mock(), Mock()
        desktop.user.GetSystemMetrics.side_effect = [1920, 1080]
        desktop.user.GetDC.return_value = 101
        desktop.gdi.CreateCompatibleDC.return_value = 102
        desktop.gdi.CreateCompatibleBitmap.return_value = 103
        desktop.gdi.SelectObject.return_value = 104
        desktop.gdi.StretchBlt.return_value = 1
        desktop.gdi.GetDIBits.return_value = 720
        pixels, width, height = desktop._bitmap(1280, 800)
        self.assertEqual((width, height, len(pixels)), (1280, 720, 1280 * 720 * 4))
        desktop.gdi.DeleteObject.assert_called_once_with(103)
        desktop.gdi.DeleteDC.assert_called_once_with(102)
        desktop.user.ReleaseDC.assert_called_once_with(None, 101)
        names = [c[0] for c in desktop.gdi.mock_calls]
        self.assertLess(max(i for i, n in enumerate(names) if n == 'SelectObject'), names.index('GetDIBits'))
        desktop.gdi.reset_mock()
        desktop.user.GetSystemMetrics.side_effect = [1920, 1080]
        desktop.gdi.StretchBlt.return_value = 0
        with self.assertRaises(OSError):
            desktop._bitmap(1280, 800)
        desktop.gdi.DeleteObject.assert_called_once_with(103)
        desktop.gdi.DeleteDC.assert_called_once_with(102)

    def test_stale_missing_and_malformed_event_deadlines_are_consumed(self):
        for deadline in (None, True, float('inf'), 10 ** 1000, time.time() - 1):
            event = {'seq': 1, 'expires': deadline, 'event': {'type': 'key', 'key': 'Enter'}}
            agent, worker = self.make_worker(self.session([event]))
            worker.step()
            worker.backend.apply.assert_not_called()
            self.assertEqual(worker.sequence, 1)

    def test_input_deadline_is_checked_during_delivery(self):
        event = {'seq': 1, 'expires': time.time() + .01, 'event': {'type': 'text', 'text': 'hello'}}
        agent, worker = self.make_worker(self.session([event]))
        checks = []
        def deliver(value, authorized):
            checks.append(authorized())
            event['expires'] = 0  # The closure retains the deadline supplied by the hub.
            time.sleep(.02)
            checks.append(authorized())
        worker.backend.apply.side_effect = deliver
        worker.step()
        self.assertEqual(checks, [True, False])

    def test_long_text_and_drag_stop_on_lease_expiry(self):
        desktop = self.desktop_fixture()
        checks = iter([True, True, False])
        desktop.apply({'type': 'text', 'text': 'hello'}, lambda: next(checks, False))
        self.assertEqual(desktop._key.call_count, 2)
        self.assertTrue(desktop._key.call_args_list[-1].kwargs['up'])
        checks = iter([True, True, False])
        desktop.apply({'type': 'drag', 'points': [{'x': 0, 'y': 0}, {'x': .5, 'y': .5}, {'x': 1, 'y': 1}]}, lambda: next(checks, False))
        self.assertEqual(desktop._move.call_count, 2)
        self.assertEqual(desktop._mouse.call_args_list[-1].args, (4,))

    def test_giant_coordinates_extra_fields_and_bad_leases_rejected(self):
        for event in ({'type': 'click', 'x': 10 ** 1000, 'y': 0, 'button': 'left'},
                      {'type': 'text', 'text': 'hello', 'arbitrary': True},
                      {'type': 'double_click', 'x': 0, 'y': 0, 'button': 'right'},
                      {'type': 'drag', 'points': [{'x': 0, 'y': 0, 'extra': 1}, {'x': 1, 'y': 1}]}):
            with self.assertRaises(ValueError):
                validate_event(event)
        for expiry in (True, float('inf'), 10 ** 1000, time.time() + 1201):
            reply = self.session()
            reply['session']['expires'] = expiry
            agent, worker = self.make_worker(reply)
            worker.step()
            worker.backend.capture.assert_not_called()

    def test_struct_sizes_match_windows_abi(self):
        self.assertEqual(ctypes.sizeof(BitmapHeader), 40)
        self.assertEqual(ctypes.sizeof(Input), 40 if ctypes.sizeof(ctypes.c_void_p) == 8 else 28)


if __name__ == '__main__':
    unittest.main()
