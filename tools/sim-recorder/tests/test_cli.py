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


if __name__ == "__main__":
    unittest.main()
