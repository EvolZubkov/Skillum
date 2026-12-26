"""End-to-end tests of a recording on the scripted backend: session, journal, bundle, schema.

Module: tests.test_recording
"""

from __future__ import annotations

import json
import os
import shutil
import tempfile
import threading
import unittest
import zipfile
from typing import Any, Dict

from schema_check import errors, load_schema
from skillum_recorder.app import Recorder, run_terminal, start_recording
from skillum_recorder.backends.fake import FakeBackend
from skillum_recorder.bundle import WorkDir, build_bundle, find_unfinished, load_recording, unique_base
from skillum_recorder.frames import FamilyWindow, Frame
from skillum_recorder.journal import Recording
from skillum_recorder.session import RecordingSession, SessionOptions
from test_png import decode_png

WHITE, GREY, BLUE = [255, 255, 255], [230, 230, 230], [0, 0, 255]

SCRIPT: Dict[str, Any] = {
    "size": [40, 20],
    "origin": [100, 50],
    "capture": {"target": "window", "title": "Входящие — СЭД", "dpr": 1.25},
    "screens": [
        {"t": 0, "color": WHITE},
        {"t": 1300, "color": WHITE, "boxes": [{"x": 0, "y": 0, "w": 10, "h": 10, "color": BLUE}],
         "windows": [{"kind": "main", "rect": [0, 0, 40, 20]}, {"kind": "menu", "rect": [0, 0, 10, 10]}]},
        {"t": 3000, "color": GREY, "obscured": [[30, 10, 10, 10]]},
        {"t": 4000, "color": WHITE},
    ],
    "input": [
        {"kind": "click", "t": 1250, "x": 105, "y": 55},
        {"kind": "click", "t": 1260, "x": 10, "y": 10},
        {"kind": "key_down", "t": 2000, "name": "KeyA", "char": "a"},
        {"kind": "key_down", "t": 2100, "name": "KeyB", "char": "b"},
        {"kind": "key_down", "t": 2200, "name": "Tab"},
        {"kind": "wheel", "t": 2300, "x": 120, "y": 60, "dx": 0, "dy": -120},
        {"kind": "hotkey", "t": 2500, "name": "P"},
        {"kind": "click", "t": 2600, "x": 105, "y": 55},
        {"kind": "hotkey", "t": 2700, "name": "P"},
        {"kind": "hotkey", "t": 4800, "name": "S"},
    ],
    "end": 5000,
}


class RecordingTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.mkdtemp()

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def record(self, script=SCRIPT, options=None):
        backend = FakeBackend(script)
        info = run_terminal(backend, options or SessionOptions(), self.dir, "проход", out=open(os.devnull, "w"),
                            stop=threading.Event())
        with zipfile.ZipFile(info.path) as archive:
            recording = json.loads(archive.read("recording.json").decode("utf-8"))
            files = {n: archive.read(n) for n in archive.namelist()}
        return info, recording, files

    def test_bundle_matches_schema(self) -> None:
        _, recording, _ = self.record()
        self.assertEqual(errors(recording, load_schema(), load_schema()), [])

    def test_frames_and_events(self) -> None:
        info, recording, files = self.record()
        frames = recording["frames"]
        # start (white), settle after the menu, settle after grey, white again is a duplicate.
        self.assertEqual([f["trigger"] for f in frames], ["start", "settle", "settle"])
        self.assertEqual(info.frames, 3)
        self.assertEqual(frames[1]["windows"][1], {"kind": "menu", "rect": {"x": 0, "y": 0, "w": 10, "h": 10}})
        self.assertEqual(frames[2]["obscured"], [{"x": 30, "y": 10, "w": 10, "h": 10}])
        for frame in frames:
            width, height, _ = decode_png(files[frame["file"]])
            self.assertEqual((width, height), (40, 20))
        events = recording["events"]
        kinds = [e["type"] for e in events]
        self.assertEqual(kinds, ["click", "click", "text", "key", "wheel", "pause", "resume", "mark"])
        inside, outside = events[0], events[1]
        self.assertEqual((inside["x"], inside["y"], inside["inside"], inside["frame"]), (5, 5, True, 1))
        self.assertEqual((outside["inside"], "frame" in outside), (False, False))
        self.assertEqual(events[2]["length"], 2)
        self.assertNotIn("value", events[2])
        self.assertEqual(events[3]["keys"], "Tab")
        self.assertEqual(events[3]["frame"], 2)  # the screen with the menu
        self.assertEqual(events[4]["frame"], 2)
        self.assertEqual(events[7]["frame"], 1)  # white again: the saved white frame

    def test_frame_title(self) -> None:
        # The title of the target window goes with each frame that has one (decision 16 of the import plan);
        # a repeated image keeps the title of its first capture, a screen without a title gives none.
        script = dict(SCRIPT, screens=[dict(s) for s in SCRIPT["screens"]])
        script["screens"][0]["title"] = "СЭД · Рабочий стол"
        script["screens"][1]["title"] = "СЭД · Входящие документы"
        script["screens"][3]["title"] = "СЭД · Другой заголовок"
        _, recording, _ = self.record(script)
        self.assertEqual(errors(recording, load_schema(), load_schema()), [])
        self.assertEqual([f.get("title") for f in recording["frames"]],
                         ["СЭД · Рабочий стол", "СЭД · Входящие документы", None])

    def test_bundle_extension(self) -> None:
        # The bundle has its own extension (decision 17 of the import plan); inside it is the same ZIP archive.
        info, _, files = self.record()
        self.assertTrue(info.path.endswith("проход.skrec"))
        self.assertIn("recording.json", files)

    def test_meta(self) -> None:
        _, recording, _ = self.record()
        self.assertEqual(recording["name"], "проход")
        self.assertEqual(recording["capture"], {"target": "window", "title": "Входящие — СЭД", "dpr": 1.25,
                                                "mode": "full", "text": False})
        self.assertEqual(recording["signals"], ["settle", "click", "key", "hotkey"])

    def test_text_recorded_on_request(self) -> None:
        _, recording, _ = self.record(options=SessionOptions(text=True))
        text = [e for e in recording["events"] if e["type"] == "text"][0]
        self.assertEqual(text["value"], "ab")
        self.assertTrue(recording["capture"]["text"])

    def test_no_keys_no_clicks(self) -> None:
        _, recording, _ = self.record(options=SessionOptions(keys=False, clicks=False))
        self.assertEqual([e["type"] for e in recording["events"]], ["pause", "resume", "mark"])

    def test_working_folder_removed_after_build(self) -> None:
        self.record()
        self.assertEqual(find_unfinished(self.dir), [])
        self.assertEqual(sorted(os.listdir(self.dir)), ["проход.skrec"])

    def test_recovery_after_crash(self) -> None:
        backend = FakeBackend(SCRIPT)
        recording = start_recording(backend, SessionOptions(), self.dir, "сбой")
        recorder = Recorder(backend, RecordingSession(recording, SessionOptions()))
        while backend.now() < 2400:
            recorder.step()
            backend.wait(200)
        with open(os.path.join(recording.workdir.path, "events.jsonl"), "a", encoding="utf-8") as stream:
            stream.write('{"t": 2400, "type": "cli')  # a line cut by the crash
        unfinished = find_unfinished(self.dir)
        self.assertEqual(unfinished, [recording.workdir.path])
        loaded = load_recording(unfinished[0])
        self.assertEqual(errors(loaded, load_schema(), load_schema()), [])
        info = build_bundle(unfinished[0], os.path.join(self.dir, "сбой.skrec"))
        self.assertEqual(info.frames, 2)

    def test_unique_names(self) -> None:
        open(os.path.join(self.dir, "запись.skrec"), "w").close()
        os.makedirs(os.path.join(self.dir, "запись-2.recording"))
        self.assertEqual(unique_base(self.dir, "запись"), "запись-3")

    def test_warnings_reported(self) -> None:
        backend = FakeBackend(SCRIPT)
        recording = start_recording(backend, SessionOptions(), self.dir, "предупреждения")
        session = RecordingSession(recording, SessionOptions())
        recorder = Recorder(backend, session)
        seen = {}
        while not backend.finished():
            recorder.step()
            seen.update(session.warnings())
            if backend.now() == 3800:
                self.assertEqual(session.warnings(), {"obscured": [3]})
            backend.wait(200)
        self.assertEqual(seen, {"obscured": [3]})
        self.assertEqual(session.warnings(), {})

    def test_active_time_excludes_pause(self) -> None:
        backend = FakeBackend(SCRIPT)
        recording = start_recording(backend, SessionOptions(), self.dir, "время")
        session = RecordingSession(recording, SessionOptions())
        session.pause(1000)
        session.resume(3000)
        self.assertEqual(session.active_ms(4000), 2000)
        self.assertEqual(session.finish(5000), 3000)


if __name__ == "__main__":
    unittest.main()


class RepeatedImageTest(unittest.TestCase):
    """A repeated image keeps one frame, and the frame learns the windows of every capture."""

    def setUp(self) -> None:
        self.dir = tempfile.mkdtemp()

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def test_windows_of_a_repeated_image_are_added(self) -> None:
        # A dialog closes with a fade: the "settled" capture still shows it, but the window
        # is gone by then; the capture before the click on its cross knew the dialog.
        work = os.path.join(self.dir, "work")
        recording = Recording(WorkDir(work), {"format": "skillum.sim-recording"})
        pixels = bytes([200]) * (4 * 3 * 3)
        main = FamilyWindow("main", (0, 0, 4, 3))
        dialog = FamilyWindow("dialog", (1, 1, 2, 1))
        first = recording.save_frame(Frame(t=100, width=4, height=3, pixels=pixels, windows=[main]), "settle")
        again = recording.save_frame(Frame(t=60, width=4, height=3, pixels=pixels, windows=[main, dialog]), "click")
        self.assertEqual(again, first)
        kinds = [w["kind"] for w in recording.frames[0]["windows"]]
        self.assertEqual(kinds, ["main", "dialog"])
        recording.save_frame(Frame(t=200, width=4, height=3, pixels=pixels, windows=[main]), "settle")
        self.assertEqual(len(recording.frames[0]["windows"]), 2)
        assembled = load_recording(work)
        self.assertEqual([f["id"] for f in assembled["frames"]], [first])
        self.assertEqual([w["kind"] for w in assembled["frames"][0]["windows"]], ["main", "dialog"])
        self.assertEqual(assembled["frames"][0]["trigger"], "settle")  # the first save names the frame
