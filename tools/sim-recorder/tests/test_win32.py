"""Smoke tests of the Windows layer on a real desktop; skipped elsewhere.

They read the screen and the window list but install no hooks and send no input.

Module: tests.test_win32
"""

from __future__ import annotations

import os
import sys
import unittest

if sys.platform == "win32":
    from skillum_recorder.backends import win32


@unittest.skipUnless(sys.platform == "win32", "Windows only")
class Win32SmokeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        win32.make_dpi_aware()

    def test_screen_grab(self) -> None:
        grabber = win32.ScreenGrabber()
        try:
            x, y, _, _ = win32.virtual_screen()
            self.assertEqual(len(grabber.grab((x, y, 31, 17))), 31 * 17 * 4)
            self.assertEqual(len(grabber.grab((x, y, 8, 8))), 8 * 8 * 4)
        finally:
            grabber.close()

    def test_window_stack(self) -> None:
        stack = win32.window_stack(0, os.getpid())
        self.assertTrue(all(w.rect[2] > 0 and w.rect[3] > 0 for w in stack))

    def test_virtual_screen(self) -> None:
        _, _, width, height = win32.virtual_screen()
        self.assertGreater(width, 0)
        self.assertGreater(height, 0)


if __name__ == "__main__":
    unittest.main()
