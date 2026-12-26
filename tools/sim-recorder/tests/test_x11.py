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


HAS_X11 = False
if sys.platform.startswith("linux"):
    try:
        from skillum_recorder.backends import xlib
        HAS_X11 = True
    except ImportError:
        pass


@unittest.skipUnless(HAS_X11, "needs libX11")
class LoadTest(unittest.TestCase):
    def test_a_library_the_linker_cache_names_but_the_disk_lacks_is_absent(self) -> None:
        def open_lib(name: str):
            raise OSError("%s: cannot open shared object file" % name)

        self.assertIsNone(xlib._load(["libXtst.so.6", "libXtst.so"], open_lib, lambda short: "libXtst.so.6"))
        self.assertIsNone(xlib._load(["libXtst.so.6"], open_lib, lambda short: None))

    def test_the_cached_name_is_opened_when_the_plain_names_fail(self) -> None:
        opened = []

        def open_lib(name: str):
            if name != "/lib/libXtst.so.6.1":
                raise OSError(name)
            opened.append(name)
            return name

        self.assertEqual(xlib._load(["libXtst.so.6"], open_lib, lambda short: "/lib/libXtst.so.6.1"), "/lib/libXtst.so.6.1")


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
