"""Tests of a wheel scroll series: the frame before each notch and every new image of the series are saved.

The frames of a series are material for a panorama (step 10 of the scenario track), so neighbours must overlap: a
series of a dozen notches yields a frame for every position the list passed, not just the start and the settled end.

Module: tests.test_scroll
"""

from __future__ import annotations

import os
import shutil
import tempfile
import unittest
from typing import Any, Dict, List

from skillum_recorder.bundle import WorkDir
from skillum_recorder.frames import Frame
from skillum_recorder.journal import Recording
from skillum_recorder.session import SCROLL_SERIES_MS, RecordingSession, SessionOptions

#: The poll period of the recorder, milliseconds.
POLL = 200


def frame(t: int, image: int) -> Frame:
    """A 4 x 4 frame whose whole image is one value: one value per list position."""
    return Frame(t=t, width=4, height=4, pixels=bytes([image]) * 48)


class ScrollSeriesTest(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.mkdtemp()
        self.recording = Recording(WorkDir(os.path.join(self.dir, "work")), {})
        self.session = RecordingSession(self.recording, SessionOptions())

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def still(self, t: int, image: int, ms: int) -> int:
        """Poll an unchanged screen for ``ms``; return the time after it."""
        for _ in range(ms // POLL):
            self.session.observe(frame(t, image))
            t += POLL
        return t

    def scroll(self, t: int, image: int, notches: int, x: int = 1) -> tuple:
        """Turn the wheel once per poll; the list moves to the next image each time."""
        for _ in range(notches):
            self.session.wheel(t + 10, x, 1, 0, -120)
            image += 1
            t += POLL
            self.session.observe(frame(t, image))
        return t, image

    def saved(self) -> List[Dict[str, Any]]:
        return self.recording.frames

    def image_of(self, frame_id: int) -> int:
        """The image value of a saved frame, read back from the journal's digest map."""
        return next(v for v in range(256) if self.recording.find(frame(0, v)) == frame_id)

    def test_every_position_of_the_series_is_saved(self) -> None:
        t = self.still(0, 1, 1000)
        t, last = self.scroll(t, 1, 12)
        self.still(t, last, 1400)
        images = sorted(self.image_of(f["id"]) for f in self.saved())
        self.assertEqual(images, list(range(1, last + 1)))
        self.assertEqual(self.saved()[0]["trigger"], "start")
        self.assertEqual({f["trigger"] for f in self.saved()[1:]}, {"scroll"})

    def test_each_wheel_event_points_at_the_frame_before_its_notch(self) -> None:
        t = self.still(0, 1, 1000)
        self.scroll(t, 1, 5)
        wheels = [e for e in self.recording.events if e["type"] == "wheel"]
        self.assertEqual([self.image_of(e["frame"]) for e in wheels], [1, 2, 3, 4, 5])

    def test_the_series_ends_after_a_pause_of_the_wheel(self) -> None:
        t = self.still(0, 1, 1000)
        t, last = self.scroll(t, 1, 3)
        t = self.still(t, last, SCROLL_SERIES_MS + POLL)
        count = len(self.saved())
        # The screen changes on its own after the series: only "screen settled" may save it, later.
        self.session.observe(frame(t, 50))
        self.assertEqual(len(self.saved()), count)
        self.still(t + POLL, 50, 800)
        self.assertEqual(self.saved()[-1]["trigger"], "settle")

    def test_a_scroll_outside_the_target_saves_nothing_and_starts_no_series(self) -> None:
        t = self.still(0, 1, 1000)
        t, _ = self.scroll(t, 1, 3, x=100)
        self.assertEqual([f["trigger"] for f in self.saved()], ["start"])
        self.assertEqual([e.get("frame") for e in self.recording.events if e["type"] == "wheel"], [None, None, None])

    def test_pause_breaks_the_series(self) -> None:
        t = self.still(0, 1, 1000)
        t, last = self.scroll(t, 1, 2)
        self.session.pause(t)
        self.session.resume(t + 10)
        count = len(self.saved())
        self.session.observe(frame(t + POLL, 60))
        self.assertEqual(len(self.saved()), count)


if __name__ == "__main__":
    unittest.main()
