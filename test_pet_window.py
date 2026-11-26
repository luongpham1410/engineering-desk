"""Windows regression: run in the desktop build environment, without sending mouse input."""
import base64
import ctypes
from ctypes import wintypes
import threading
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import clr
clr.AddReference('System.Windows.Forms')
from System.Windows.Forms import Application, Form
from desktop import app


def sample(hwnd):
    gdi = ctypes.windll.gdi32
    gdi.CreateRectRgn.restype = wintypes.HANDLE
    region = wintypes.HANDLE(gdi.CreateRectRgn(0, 0, 0, 0))
    try:
        kind = ctypes.windll.user32.GetWindowRgn(wintypes.HWND(hwnd), region)
        _, top, _, bottom = app.window_rect(hwnd)
        return kind, bool(gdi.PtInRegion(region, 90, bottom-top-55)), bool(gdi.PtInRegion(region, 2, 2))
    finally:
        gdi.DeleteObject(region)


class NativePetTest(unittest.TestCase):
    def test_fractional_pixel_ratio_sizes_window_and_clip_together(self):
        shell = app.Shell(dict(app.DEFAULTS))
        form = Form()
        self.addCleanup(form.Dispose)
        shell.pet = SimpleNamespace(native=form)
        hwnd = form.Handle.ToInt64()
        with patch.object(shell, '_later', side_effect=lambda fn, delay=0: fn()), \
             patch.object(shell, '_save_pet_pos'), patch.object(app, 'set_pet_region') as clip:
            for ratio in (1.25, 1.5):
                box = {'w': 156, 'h': 168, 'bottom': 10, 'cx': .5}
                meta = {'pixelRatio': ratio, 'mask': '', 'pet': box, 'bubble': {'h': 48, 'bottom': 192},
                        'badge': {'w': 28, 'h': 28, 'bottom': 150, 'cx': .75}}
                shell.fit_pet(232, 240, meta)
                l,t,r,b = app.window_rect(hwnd)
                self.assertEqual((r-l,b-t), (round(232*ratio), round(240*ratio)))
                target, width, height, shapes, _ = clip.call_args.args
                self.assertEqual((target, width, height), (hwnd, r-l, b-t))
                for part in ('pet', 'badge', 'bubble'):
                    for key,value in meta[part].items():
                        self.assertEqual(shapes[part][key], value if key == 'cx' else round(value*ratio))
                self.assertEqual(clip.call_args.kwargs['radius'], round(24*ratio))

    def test_hidden_pet_stays_hidden_and_tray_quit_allows_close(self):
        shell = app.Shell(dict(app.DEFAULTS))
        form = Form()
        self.addCleanup(form.Dispose)
        def destroy():
            if shell.on_pet_closing(shell.pet):
                form.Dispose()
        shell.pet = SimpleNamespace(native=form, hide=form.Hide, show=form.Show, destroy=destroy)
        shell.main = object()
        form.Show()
        hwnd = shell.pet_hwnd()
        with patch.object(app, 'write_settings'), patch.object(shell, '_later') as later:
            shell._schedule_pet_show(.6)
            shell.toggle_pet()
            later.call_args.args[0]()
            self.assertTrue(app.place_window(hwnd, 130, 130, 186, 155))
            self.assertFalse(ctypes.windll.user32.IsWindowVisible(wintypes.HWND(hwnd)))
            self.assertFalse(shell.on_pet_closing(shell.pet))
            self.assertTrue(shell.on_pet_closing(object()))
            self.assertTrue(shell.on_main_closing(object()))
            with patch.object(app.webview, 'windows', [shell.pet]), patch.object(app.threading, 'Timer'):
                shell.tray_quit()
            self.assertTrue(shell.on_main_closing(shell.main))
            self.assertTrue(form.IsDisposed)

    def test_duplicate_title_clip_drag_and_save(self):
        shell = app.Shell(dict(app.DEFAULTS, pet_scale=.8))
        pet, other = Form(), Form()
        self.addCleanup(pet.Dispose)
        self.addCleanup(other.Dispose)
        pet.Text = other.Text = 'Isolated desk test'
        hwnd, decoy = pet.Handle.ToInt64(), other.Handle.ToInt64()
        shell.pet = SimpleNamespace(native=pet, evaluate_js=lambda s: None)
        bridge = shell._pet_bridge = app.Bridge(shell)
        other_rect = app.window_rect(decoy)
        strips = b''.join(bytes([y, 28, 164]) for y in range(20, 195))
        meta = {'k': .8, 'pet': {'w': 140, 'h': 142, 'cx': .5, 'bottom': 0},
                'mask': base64.b64encode(strips).decode()}

        def pump(check):
            start = time.monotonic()
            while not check():
                self.assertLess(time.monotonic() - start, 4, 'native operation timed out')
                Application.DoEvents()
                time.sleep(.005)

        with patch.object(app, 'find_window', side_effect=AssertionError('global title lookup')), \
             patch.object(app, 'write_settings') as saved, \
             patch.object(shell, '_later', side_effect=lambda fn, delay=0: fn()):
            for height in (155, 230):
                if height > 155:
                    meta['bubble'] = {'h': 52, 'bottom': height-52}
                self.assertTrue(bridge.pet_size(186, height, meta)['ok'])
                bridge.pet_frame(meta)
                self.assertNotEqual(sample(hwnd)[0], 0)
                self.assertTrue(sample(hwnd)[1])
                self.assertFalse(sample(hwnd)[2])
                before = app.window_rect(hwnd)
                self.assertEqual((before[2]-before[0], before[3]-before[1]), (186, height))
                finished = threading.Event()
                with patch.object(app, 'cursor_pos', side_effect=[(100, 100), (137, 119)]), \
                     patch.object(app, 'left_button_down', side_effect=[True, False]), \
                     patch.object(shell, 'sync_pet_status', side_effect=finished.set):
                    self.assertTrue(bridge.start_drag()['ok'])
                    pump(finished.is_set)
                after = app.window_rect(hwnd)
                self.assertEqual(after, tuple(a + b for a, b in zip(before, (37, 19, 37, 19))))
                self.assertEqual((shell.cfg['pet_x'], shell.cfg['pet_base']), (after[0], after[3]))
                self.assertTrue(saved.called)
                self.assertEqual((app.window_rect(decoy), sample(decoy)[0]), (other_rect, 0))
            pet.Dispose()
            self.assertEqual(shell.pet_hwnd(), 0)
            self.assertFalse(bridge.start_drag()['ok'])
            shell.pet = None
            self.assertEqual(shell.pet_hwnd(), 0)


if __name__ == '__main__':
    unittest.main()
