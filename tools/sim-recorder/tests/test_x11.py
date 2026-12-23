"""Smoke tests of the X11 layer on a live display; skipped without one.

They read the screen and the window list but start no input thread.

Module: tests.test_x11
"""

from __future__ import annotations

import os
import sys
import unittest

LIVE = sys.platform.startswith("linux") and bool(os.environ.get("DISPLAY"))
if LIVE:
    try:
        from skillum_recorder.backends import x11
        x11.Connection().close()
    except (ImportError, OSError):
        LIVE = False


@unittest.skipUnless(LIVE, "needs a live X display")
class X11SmokeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.conn = x11.Connection()

    def tearDown(self) -> None:
        self.conn.close()

    def test_grab(self) -> None:
        self.assertEqual(len(self.conn.grab((0, 0, 31, 17))), 31 * 17 * 3)

    def test_stack_and_scale(self) -> None:
        stack = x11.window_stack(self.conn, self.conn.root, os.getpid())
        self.assertTrue(all(w.rect[2] > 0 and w.rect[3] > 0 for w in stack))
        self.assertIsInstance(self.conn.dpr(), float)

    def test_missing_window_does_not_kill_the_process(self) -> None:
        self.assertIsNone(self.conn.attributes(0x7FFFFF))


if __name__ == "__main__":
    unittest.main()
