"""Tests of the Wayland reduced mode on a stand-in for ``spectacle``.

Module: tests.test_wayland
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import shutil
import subprocess
import tempfile
import threading
import unittest
import zipfile
from unittest import mock

from schema_check import errors, load_schema
from skillum_recorder import cli
from skillum_recorder.app import run_terminal
from skillum_recorder.backends import wayland
from skillum_recorder.backends.wayland import WaylandBackend
from skillum_recorder.png import encode_png
from skillum_recorder.session import SessionOptions


def _ppm(width: int, height: int, value: int) -> bytes:
    return b"P6\n%d %d\n255\n" % (width, height) + bytes([value]) * (width * height * 3)


class FakeTool:
    """``subprocess.run`` of ``spectacle``: writes the next screen to the file after ``-o``."""

    def __init__(self, screens, png_only: bool = False) -> None:
        self.screens = list(screens)
        self.png_only = png_only
        self.calls = []

    def __call__(self, command, **kwargs):
        self.calls.append(list(command))
        path = command[command.index("-o") + 1]
        value = self.screens.pop(0) if len(self.screens) > 1 else self.screens[0]
        if value is None:
            return subprocess.CompletedProcess(command, 1)
        if path.endswith(".ppm") and self.png_only:
            return subprocess.CompletedProcess(command, 1)
        data = _ppm(8, 4, value) if path.endswith(".ppm") else encode_png(8, 4, bytes([value]) * 96)
        with open(path, "wb") as stream:
            stream.write(data)
        return subprocess.CompletedProcess(command, 0)


class Clock:
    """Virtual time: a shot takes 0.5 s, a sleep takes what it is asked."""

    def __init__(self) -> None:
        self.t = 100.0

    def __call__(self) -> float:
        return self.t

    def sleep(self, seconds: float) -> None:
        self.t += seconds


def backend_of(tool: FakeTool, clock: Clock) -> WaylandBackend:
    def run(command, **kwargs):
        clock.t += 0.5
        return tool(command, **kwargs)

    return WaylandBackend("/usr/bin/spectacle", run=run, clock=clock, sleep=clock.sleep)


class WaylandBackendTest(unittest.TestCase):
    def test_frames_from_ppm(self) -> None:
        clock = Clock()
        backend = backend_of(FakeTool([10, 20]), clock)
        try:
            first = backend.grab()
            self.assertIsNotNone(first)
            assert first is not None
            self.assertEqual((first.width, first.height, first.pixels[:3], first.windows), (8, 4, b"\x0a\x0a\x0a", []))
            self.assertEqual(backend.grab().pixels[:1], b"\x14")  # type: ignore[union-attr]
        finally:
            backend.close()
        self.assertEqual(backend.capture(), {"target": "screen", "title": None, "dpr": None, "mode": "reduced"})
        self.assertEqual(backend.platform()["session"], "wayland")
        self.assertEqual(backend.poll_input(), [])

    def test_the_command_runs_without_window_and_notification(self) -> None:
        tool = FakeTool([10])
        backend = backend_of(tool, Clock())
        backend.grab()
        backend.close()
        self.assertEqual(tool.calls[0][:5], ["/usr/bin/spectacle", "-b", "-n", "-f", "-o"])
        self.assertTrue(tool.calls[0][5].endswith(".ppm"))

    def test_png_when_the_tool_writes_no_ppm(self) -> None:
        tool = FakeTool([30], png_only=True)
        backend = backend_of(tool, Clock())
        frame = backend.grab()
        backend.grab()
        backend.close()
        self.assertEqual(frame.pixels[:1], b"\x1e")  # type: ignore[union-attr]
        # PPM is asked once; then PNG stays for the recording.
        self.assertEqual([c[5].rsplit(".", 1)[1] for c in tool.calls], ["ppm", "png", "png"])

    def test_a_failed_shot_is_no_frame(self) -> None:
        backend = backend_of(FakeTool([None]), Clock())
        self.assertIsNone(backend.grab())
        self.assertIn("spectacle", backend.error or "")
        backend.close()

    def test_wait_counts_the_shot(self) -> None:
        clock = Clock()
        backend = backend_of(FakeTool([10]), clock)
        start = clock.t
        backend.grab()  # 0.5 s
        backend.wait(200)  # already over: no sleep
        self.assertAlmostEqual(clock.t - start, 0.5)
        backend.wait(200)
        self.assertAlmostEqual(clock.t - start, 0.7)
        backend.close()


class WaylandRecordingTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.mkdtemp()

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_recording_matches_schema(self) -> None:
        clock = Clock()
        backend = backend_of(FakeTool([10, 10, 10, 40, 40, 40, 40]), clock)
        stop = threading.Event()
        calls = []
        grab = backend.grab

        def counted():
            calls.append(1)
            if len(calls) >= 7:
                stop.set()
            return grab()

        backend.grab = counted  # type: ignore[assignment]
        options = SessionOptions(clicks=False, keys=False)
        out = io.StringIO()
        info = run_terminal(backend, options, self.dir, "wl", out=out, stop=stop)
        backend.close()
        # The terminal is in the frames: no ticking status line while recording.
        self.assertNotIn("Запись 00:", out.getvalue())
        with zipfile.ZipFile(info.path) as archive:
            recording = json.loads(archive.read("recording.json").decode("utf-8"))
        self.assertEqual(errors(recording, load_schema(), load_schema()), [])
        self.assertEqual(recording["platform"]["session"], "wayland")
        self.assertEqual(recording["capture"], {"target": "screen", "dpr": None, "mode": "reduced", "text": False})
        self.assertEqual(recording["signals"], ["settle"])
        self.assertEqual([f["trigger"] for f in recording["frames"]], ["start", "settle"])
        self.assertEqual(recording["frames"][1]["windows"], [])


class WaylandCliTest(unittest.TestCase):
    def run_main(self, *args: str, terminal: bool, tool) -> tuple:
        shown = []
        err = io.StringIO()
        with mock.patch("sys.platform", "linux"), \
                mock.patch.object(cli, "_x11_session", lambda: False), \
                mock.patch.object(cli, "_wayland_session", lambda: True), \
                mock.patch.object(cli, "_has_terminal", lambda: terminal), \
                mock.patch.object(wayland, "find_spectacle", lambda: tool), \
                mock.patch.object(wayland, "show_message", lambda text: shown.append(text) or True), \
                contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
            code = cli.main(list(args))
        return code, shown, err.getvalue()

    def test_from_the_menu_the_dialog_sends_to_the_terminal(self) -> None:
        code, shown, _ = self.run_main(terminal=False, tool="/usr/bin/spectacle")
        self.assertEqual(code, 2)
        self.assertEqual(shown, [cli.WAYLAND_TERMINAL_NOTICE])

    def test_without_spectacle(self) -> None:
        code, shown, err = self.run_main(terminal=True, tool=None)
        self.assertEqual((code, shown), (2, []))
        self.assertIn("«Plasma»", err)
        code, shown, _ = self.run_main(terminal=False, tool=None)
        self.assertEqual((code, shown), (2, [cli.WAYLAND_NOTICE]))

    def test_a_screen_that_cannot_be_taken(self) -> None:
        with mock.patch.object(wayland.WaylandBackend, "grab", lambda self: None):
            code, _, err = self.run_main(terminal=True, tool="/usr/bin/spectacle")
        self.assertEqual(code, 2)
        self.assertIn("Не удалось снять экран", err)

    def test_records_from_the_terminal(self) -> None:
        recorded = []

        def fake_run(backend, options, out_dir, name, poll_ms):
            recorded.append((type(backend).__name__, options.clicks, options.keys, options.text))

        with mock.patch.object(wayland.WaylandBackend, "grab", lambda self: object()), \
                mock.patch.object(cli, "run_terminal", fake_run):
            code, _, _ = self.run_main("--text", terminal=True, tool="/usr/bin/spectacle")
        self.assertEqual(code, 0)
        self.assertEqual(recorded, [("WaylandBackend", False, False, False)])


class ShowMessageTest(unittest.TestCase):
    def test_kdialog(self) -> None:
        calls = []
        with mock.patch.object(wayland, "find_kdialog", lambda: "/usr/bin/kdialog"):
            self.assertTrue(wayland.show_message("текст", run=lambda c, **k: calls.append(c)))
        self.assertEqual(calls, [["/usr/bin/kdialog", "--title", "Рекордер Skill'Ум", "--sorry", "текст"]])
        with mock.patch.object(wayland, "find_kdialog", lambda: None):
            self.assertFalse(wayland.show_message("текст"))


if __name__ == "__main__":
    unittest.main()
