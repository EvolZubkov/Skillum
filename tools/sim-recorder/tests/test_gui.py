"""Tests of the interface controller on the scripted backend and a surface that only remembers.

Module: tests.test_gui
"""

from __future__ import annotations

import errno
import os
import shutil
import tempfile
import unittest
from typing import Any, Dict, List, Optional

from skillum_recorder import texts
from skillum_recorder.backends.base import HOTKEY, InputEvent
from skillum_recorder.backends.fake import FakeBackend
from skillum_recorder.gui import Controller, Surface, failure_reason
from skillum_recorder.session import SessionOptions
from skillum_recorder.ui_model import CLOSED, FAILED, PAUSED, PICK, RECORDING, SAVED, Settings

WHITE, BLUE = [255, 255, 255], [0, 0, 255]


def script(**extra: Any) -> Dict[str, Any]:
    base: Dict[str, Any] = {
        "size": [40, 20],
        "origin": [100, 50],
        "screens": [
            {"t": 0, "color": WHITE},
            {"t": 2000, "color": WHITE, "boxes": [{"x": 0, "y": 0, "w": 10, "h": 10, "color": BLUE}]},
        ],
        "end": 60000,
    }
    base.update(extra)
    return base


class Recorded(Surface):
    """A surface that keeps the last call of every kind."""

    def __init__(self) -> None:
        self.picker: Optional[Dict[str, Any]] = None
        self.panel: Optional[Dict[str, Any]] = None
        self.frame: Optional[tuple] = None
        self.revealed: List[tuple] = []
        self.quitted = False
        self.own: List[tuple] = []
        self.no_room = False

    def show_picker(self, view: Dict[str, Any]) -> None:
        self.picker = view

    def hide_picker(self) -> None:
        self.picker = None

    def show_panel(self, view: Dict[str, Any], near: Optional[tuple]) -> None:
        self.panel = view

    def hide_panel(self) -> None:
        self.panel = None

    def show_frame(self, rect: tuple, screen: bool) -> None:
        self.frame = (rect, screen)

    def hide_frame(self) -> None:
        self.frame = None

    def own_rects(self) -> List[tuple]:
        return self.own

    def crowded(self, rect: tuple, view: Dict[str, Any]) -> bool:
        return self.no_room

    def reveal(self, path: str, select: bool) -> None:
        self.revealed.append((path, select))

    def quit(self) -> None:
        self.quitted = True


class ControllerTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.mkdtemp()
        self.saved: List[Settings] = []

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def make(self, strip: bool = False, **extra: Any) -> Controller:
        self.backend = FakeBackend(script(**extra))
        self.surface = Recorded()
        self.settings = Settings()
        c = Controller(self.backend, self.surface, SessionOptions(), self.dir, self.settings, self.saved.append, "тест",
                       strip=strip)
        c.start()
        return c

    def run_for(self, c: Controller, ms: int) -> None:
        for _ in range(ms // 200):
            self.backend.wait(200)
            c.tick()

    def finish(self, c: Controller) -> None:
        c.action("done")
        c.wait_build()
        c.tick()

    def test_starts_on_the_picker(self) -> None:
        c = self.make()
        self.assertEqual(self.surface.picker["state"], PICK)
        self.assertIsNone(self.surface.panel)

    def test_the_picker_warns_when_the_system_gives_no_input(self) -> None:
        self.backend = FakeBackend(script())
        self.backend.has_input = False
        self.surface = Recorded()
        Controller(self.backend, self.surface, SessionOptions(), self.dir, Settings(), self.saved.append, "тест").start()
        self.assertEqual(self.surface.picker["banner"]["title"], "Мышь и клавиатура не записываются")
        self.make()  # a system with input: no banner
        self.assertNotIn("banner", self.surface.picker)

    def test_cancel_on_the_first_picker_quits(self) -> None:
        c = self.make()
        c.key("Escape")
        self.assertEqual(c.model.state, CLOSED)
        self.assertTrue(self.surface.quitted)

    def test_modes_and_parameters_are_remembered(self) -> None:
        c = self.make()
        c.key("2")
        c.action("params")
        c.action("text")
        c.action("timer:2000")
        self.assertEqual((self.settings.mode, self.settings.text, self.settings.every_ms), ("region", True, 2000))
        self.assertTrue(self.saved)
        self.assertTrue(self.surface.picker["params_open"])
        self.assertTrue(c.dismiss_params())
        self.assertFalse(self.surface.picker["params_open"])
        self.assertFalse(c.dismiss_params())

    def test_a_walkthrough_from_pick_to_saved(self) -> None:
        c = self.make()
        self.backend.wait(1000)
        c.picked("window", (100, 50, 40, 20), 1)
        self.assertIsNone(self.surface.picker)
        self.assertEqual(self.surface.panel["state"], RECORDING)
        self.assertEqual(self.surface.frame, ((100, 50, 40, 20), False))
        self.run_for(c, 3000)
        self.assertEqual(self.surface.panel["tag"], "Запись 00:03")  # the timer starts at the pick
        c.action("snap")
        c.action("pause")
        self.assertEqual(self.surface.panel["state"], PAUSED)
        c.action("resume")
        self.finish(c)
        self.assertEqual(self.surface.panel["state"], SAVED)
        self.assertIsNone(self.surface.frame)
        self.assertTrue(self.surface.panel["file"].endswith(".recording.zip"))
        c.action("folder")
        self.assertTrue(self.surface.revealed[0][1])
        c.key("Escape")
        self.assertTrue(self.surface.quitted)

    def test_strip_over_a_screen_and_when_crowded(self) -> None:
        c = self.make(strip=True)
        c.key("3")
        c.picked("screen", (100, 50, 40, 20), None)
        self.assertTrue(self.surface.panel["strip"])
        c.action("strip")
        self.assertFalse(self.surface.panel["strip"])
        self.assertTrue(self.surface.panel["strippable"])
        self.run_for(c, 3400)
        self.assertTrue(self.surface.panel["strip"])  # collapsed again after 3 s

        c = self.make(strip=True)
        c.picked("window", (100, 50, 40, 20), 1)
        self.assertFalse(self.surface.panel["strip"])
        self.surface.no_room = True
        c.tick()
        self.assertTrue(self.surface.panel["strip"])
        self.surface.no_room = False
        c.tick()
        self.assertFalse(self.surface.panel["strip"])

    def test_no_strip_on_windows(self) -> None:
        c = self.make()
        c.key("3")
        c.picked("screen", (100, 50, 40, 20), None)
        self.surface.no_room = True
        c.tick()
        self.assertFalse(self.surface.panel["strip"])

    def test_hotkeys_drive_the_panel(self) -> None:
        c = self.make()
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 1000)
        for letter in ("S", "P"):
            self.backend._input.append(InputEvent(HOTKEY, self.backend.now() + 100, name=letter))
            self.run_for(c, 200)
        self.assertEqual(c.model.state, PAUSED)
        self.backend._input.append(InputEvent(HOTKEY, self.backend.now() + 100, name="T"))
        self.run_for(c, 200)
        self.assertEqual(self.surface.picker["state"], PICK)
        c.key("Escape")
        self.assertEqual(c.model.state, PAUSED)  # back to what the change interrupted
        self.backend._input.append(InputEvent(HOTKEY, self.backend.now() + 100, name="D"))
        self.run_for(c, 200)
        c.wait_build()
        c.tick()
        self.assertEqual(c.model.state, SAVED)
        types = [e["type"] for e in self.journal_bundle(c)["events"]]
        self.assertIn("mark", types)
        self.assertIn("pause", types)
        self.assertNotIn("target", types)

    def journal_bundle(self, c: Controller) -> Dict[str, Any]:
        import json
        import zipfile

        with zipfile.ZipFile(c.bundle.path) as archive:
            return json.loads(archive.read("recording.json").decode("utf-8"))

    def test_change_of_target_is_one_recording(self) -> None:
        c = self.make()
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 1000)
        c.action("target")
        self.assertEqual(self.surface.picker["state"], PICK)
        c.picked("region", (0, 0, 40, 20), None)
        self.assertEqual(c.model.state, RECORDING)
        self.finish(c)
        events = self.journal_bundle(c)["events"]
        self.assertEqual([e["target"] for e in events if e["type"] == "target"], ["region"])

    def test_clicks_on_the_panel_are_not_recorded(self) -> None:
        c = self.make(input=[{"kind": "click", "t": 1500, "x": 105, "y": 55},
                             {"kind": "click", "t": 1600, "x": 130, "y": 60}])
        self.surface.own = [(125, 50, 20, 20)]
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 2000)
        self.finish(c)
        clicks = [e for e in self.journal_bundle(c)["events"] if e["type"] == "click"]
        self.assertEqual([(e["x"], e["y"]) for e in clicks], [(5, 5)])

    def test_input_of_the_picker_is_dropped(self) -> None:
        c = self.make(input=[{"kind": "click", "t": 100, "x": 105, "y": 55}])
        self.run_for(c, 400)
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 400)
        self.finish(c)
        self.assertFalse([e for e in self.journal_bundle(c)["events"] if e["type"] == "click"])

    def test_keys_of_a_change_of_target_are_not_the_walkthrough(self) -> None:
        # Esc closes the picker of "Сменить цель" before the next poll takes it from the
        # input queue: the recording is on again by then, and the key used to land in it.
        c = self.make(input=[{"kind": "key_down", "t": 1050, "name": "Escape"},
                             {"kind": "key_up", "t": 1150, "name": "Escape"},
                             {"kind": "key_down", "t": 1700, "name": "Tab"}])
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 1000)
        c.action("target")
        self.assertEqual(self.surface.picker is not None, True)
        self.backend.wait(100)
        c.key("Escape")
        self.assertEqual(self.surface.panel["state"], RECORDING)
        self.run_for(c, 1000)
        self.finish(c)
        keys = [e["keys"] for e in self.journal_bundle(c)["events"] if e["type"] == "key"]
        self.assertEqual(keys, ["Tab"])

    def test_an_esc_stamped_just_after_the_picker_closed_is_the_pickers(self) -> None:
        # Seen on two monitors: the input thread stamped the Esc a moment after the picker
        # had handled it. A key a human presses later is the walkthrough again.
        c = self.make(input=[{"kind": "key_down", "t": 1180, "name": "Escape"},
                             {"kind": "key_up", "t": 1230, "name": "Escape"},
                             {"kind": "key_down", "t": 1500, "name": "Tab"}])
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 1000)
        c.action("target")
        self.backend.wait(100)
        c.key("Escape")
        self.run_for(c, 1000)
        self.finish(c)
        keys = [e["keys"] for e in self.journal_bundle(c)["events"] if e["type"] == "key"]
        self.assertEqual(keys, ["Tab"])

    def test_target_closed_opens_the_picker_paused(self) -> None:
        c = self.make(input=[{"kind": "target_closed", "t": 1000}])
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 1400)
        self.assertEqual(self.surface.picker["state"], PICK)
        c.picked("window", (100, 50, 40, 20), 2)
        self.assertEqual(c.model.state, PAUSED)

    def test_failed_build_and_retry(self) -> None:
        c = self.make()
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 1000)
        os.makedirs(os.path.join(self.dir, "тест.recording.zip"))  # the bundle cannot be written
        self.finish(c)
        self.assertEqual(c.model.state, FAILED)
        self.assertEqual(self.surface.panel["line"], texts.kept_line(c.recorder.session.recording.frame_count()))
        c.action("workdir")
        self.assertFalse(self.surface.revealed[-1][1])
        os.rmdir(os.path.join(self.dir, "тест.recording.zip"))
        c.action("retry")
        c.wait_build()
        c.tick()
        self.assertEqual(c.model.state, SAVED)

    def test_new_recording_after_saved(self) -> None:
        c = self.make()
        c.picked("window", (100, 50, 40, 20), 1)
        self.run_for(c, 1000)
        self.finish(c)
        c.action("new")
        self.assertEqual(self.surface.picker["state"], PICK)
        c.picked("window", (100, 50, 40, 20), 1)
        self.assertEqual(c.model.frames, 0)
        self.finish(c)
        self.assertEqual(sorted(os.listdir(self.dir)), ["тест-2.recording.zip", "тест.recording.zip"])


class FailureReasonTest(unittest.TestCase):
    def test_reasons(self) -> None:
        self.assertEqual(failure_reason(OSError(errno.ENOSPC, "full"), 6710886, "D"), texts.no_space_reason(6710886))
        self.assertEqual(failure_reason(PermissionError(errno.EACCES, "denied"), 1, "D"), texts.no_access_reason("D"))
        self.assertEqual(failure_reason(OSError(errno.EIO, "I/O"), 1, "D"), texts.write_failed_reason("I/O"))


if __name__ == "__main__":
    unittest.main()
