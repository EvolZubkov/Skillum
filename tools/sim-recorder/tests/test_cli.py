"""Tests of the command line on the scripted backend.

Module: tests.test_cli
"""

from __future__ import annotations

import contextlib
import io
import os
import shutil
import tempfile
import unittest
from unittest import mock

import threading

from skillum_recorder import cli
from skillum_recorder.cli import main

EXAMPLE = os.path.join(os.path.dirname(__file__), "..", "examples", "fake-walkthrough.json")


class CliTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.mkdtemp()

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def run_main(self, *args: str) -> int:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return main(list(args))

    def test_fake_walkthrough(self) -> None:
        self.assertEqual(self.run_main("--fake", EXAMPLE, "--out", self.dir, "--name", "демо", "--no-gui"), 0)
        self.assertEqual(os.listdir(self.dir), ["демо.recording.zip"])

    def test_without_capture_layer(self) -> None:
        with mock.patch("sys.platform", "sunos5"):
            self.assertEqual(self.run_main("--out", self.dir), 2)

    def test_region_needs_the_picker(self) -> None:
        with mock.patch("sys.platform", "win32"):
            self.assertEqual(self.run_main("--region", "--no-gui", "--out", self.dir), 2)

    def test_recover(self) -> None:
        os.makedirs(os.path.join(self.dir, "старая.recording", "frames"))
        with open(os.path.join(self.dir, "старая.recording", "meta.json"), "w", encoding="utf-8") as stream:
            stream.write('{"format": "skillum.sim-recording", "version": 1}')
        self.assertEqual(self.run_main("--recover", "--out", self.dir), 0)
        self.assertEqual(os.listdir(self.dir), ["старая.recording.zip"])


class _PickBackend:
    """Just what :func:`cli.choose_window` asks: the pointer is over ``windows`` in turn."""

    def __init__(self, windows) -> None:
        self.windows = list(windows)

    def foreground_root(self) -> int:
        return 1  # the terminal

    def pick_under_cursor(self):
        return self.windows.pop(0)

    def poll_input(self):
        return []

    def wait(self, ms: int) -> None:
        pass

    def window_title(self, window: int) -> str:
        return "ИС"


class ChooseWindowTest(unittest.TestCase):
    def choose(self, windows):
        waiters = []

        def waiter() -> threading.Event:
            event = threading.Event()
            event.set()  # Enter is already typed
            waiters.append(event)
            return event

        with mock.patch.object(cli, "_stdin_waiter", waiter):
            chosen = cli.choose_window(_PickBackend(windows), out=io.StringIO())
        return chosen, len(waiters)

    def test_a_good_pick_leaves_no_stdin_reader_behind(self) -> None:
        # A reader left behind would swallow the Enter that ends the recording.
        self.assertEqual(self.choose([7]), (7, 1))

    def test_a_failed_pick_waits_for_the_next_enter(self) -> None:
        self.assertEqual(self.choose([1, None, 7]), (7, 3))  # the terminal, the desktop, the IS


if __name__ == "__main__":
    unittest.main()
