"""Check real composited badge pixels on a controlled WinForms background (Windows)."""
import ctypes
import math
import time
import unittest
from ctypes import wintypes

import clr
from PIL import ImageGrab
clr.AddReference('System.Windows.Forms')
from System.Drawing import Color
from System.Threading import ApartmentState, Thread, ThreadStart
from System.Windows.Forms import Application, Form, FormBorderStyle, FormStartPosition
from desktop.badge_overlay import BadgeOverlay


def settle():
    until = time.monotonic() + .3
    while time.monotonic() < until:
        Application.DoEvents()
        time.sleep(.01)
    ctypes.windll.dwmapi.DwmFlush()


def bounds(hwnd):
    r = wintypes.RECT()
    ctypes.windll.user32.GetWindowRect(hwnd, ctypes.byref(r))
    return (r.left, r.top, r.right, r.bottom)


class BadgeTest(unittest.TestCase):
    def test_composited_edge(self):
        errors = []
        def run():
            form = Form()
            try:
                form.FormBorderStyle = getattr(FormBorderStyle, 'None')
                form.StartPosition = FormStartPosition.Manual
                form.SetBounds(140, 160, 160, 140)
                form.TopMost = True
                form.Show()
                badge = BadgeOverlay(form)
                for size, label in ((22, '1'), (28, '12'), (35, '99+'), (42, '2')):
                    badge.update((30, 30, size, label))
                    images = []
                    for gray in (22, 238):
                        form.BackColor = Color.FromArgb(gray, gray, gray)
                        settle()
                        box = bounds(badge.hwnd)
                        self.assertEqual((box[2]-box[0],box[3]-box[1]), (size,size))
                        images.append(ImageGrab.grab(box, include_layered_windows=True, all_screens=True).convert('RGB'))
                    dark, light = images
                    radius = size/2
                    mixed = 0
                    for y in range(size):
                        for x in range(size):
                            if abs(math.hypot(x+.5-radius,y+.5-radius)-radius)>1.8:
                                continue
                            a,b = dark.getpixel((x,y)),light.getpixel((x,y))
                            # Interior is invariant; the background changes by 216. Only blended edges are in between.
                            alpha = 1-(b[1]-a[1])/216
                            if .04 < alpha < .96:
                                self.assertLess(abs(a[0] - (22*(1-alpha)+190*alpha)), 12)
                                mixed += 1
                    self.assertGreater(mixed,size, f'{size}px hard edge; colors: {dark.getcolors()}')
                    self.assertGreater(sum(1 for r,g,b in dark.getdata() if min(r,g,b)>170), 3)
                    print(f'{size}px {label}: {mixed} desktop-blended rim pixels')
                before = bounds(badge.hwnd)
                form.Left += 34
                settle()
                self.assertEqual(bounds(badge.hwnd)[0], before[0]+34)
                user = ctypes.windll.user32
                form.Hide()
                self.assertFalse(user.IsWindowVisible(badge.hwnd))
                form.Show()
                self.assertTrue(user.IsWindowVisible(badge.hwnd))
                badge.update(None)
                self.assertFalse(user.IsWindowVisible(badge.hwnd))
                handle = badge.hwnd
                form.Dispose()
                self.assertFalse(user.IsWindow(handle))
            except BaseException as exc:
                errors.append(exc)
            finally:
                form.Dispose()
        thread = Thread(ThreadStart(run))
        thread.SetApartmentState(ApartmentState.STA)
        thread.Start()
        thread.Join()
        if errors:
            raise errors[0]


if __name__ == '__main__':
    ctypes.windll.shcore.SetProcessDpiAwareness(1)
    unittest.main()
