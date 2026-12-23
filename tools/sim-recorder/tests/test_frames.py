"""Tests of frame selection: start, settle, timer, ring buffer.

Module: tests.test_frames
"""

from __future__ import annotations

import unittest

from skillum_recorder.frames import Frame, FrameSelector


def frame(t: int, value: int = 0) -> Frame:
    return Frame(t=t, width=2, height=1, pixels=bytes([value]) * 6)


class FrameSelectorTest(unittest.TestCase):
    def test_first_frame_is_start(self) -> None:
        picks = FrameSelector().observe(frame(0))
        self.assertEqual([p.trigger for p in picks], ["start"])

    def test_unchanged_screen_picks_nothing(self) -> None:
        selector = FrameSelector(settle_ms=600)
        selector.observe(frame(0))
        for t in range(200, 3000, 200):
            self.assertEqual(selector.observe(frame(t)), [])

    def test_settle_after_change(self) -> None:
        selector = FrameSelector(settle_ms=600)
        selector.observe(frame(0, 1))
        self.assertEqual(selector.observe(frame(200, 2)), [])  # changed
        self.assertEqual(selector.observe(frame(400, 2)), [])
        self.assertEqual(selector.observe(frame(600, 2)), [])
        picks = selector.observe(frame(800, 2))
        self.assertEqual([(p.trigger, p.frame.t) for p in picks], [("settle", 800)])
        self.assertEqual(selector.observe(frame(1000, 2)), [])  # once per change

    def test_animation_never_settles(self) -> None:
        selector = FrameSelector(settle_ms=600)
        selector.observe(frame(0, 0))
        for i, t in enumerate(range(200, 3000, 200)):
            self.assertEqual(selector.observe(frame(t, i + 1)), [])

    def test_timer(self) -> None:
        selector = FrameSelector(settle_ms=0, every_ms=1000)
        triggers = []
        for t in range(0, 3001, 200):
            triggers += [(p.trigger, t) for p in selector.observe(frame(t))]
        self.assertEqual(triggers, [("start", 0), ("timer", 1000), ("timer", 2000), ("timer", 3000)])

    def test_frame_before(self) -> None:
        selector = FrameSelector(ring_ms=1000)
        self.assertIsNone(selector.frame_before(10))
        for t in range(0, 2001, 200):
            selector.observe(frame(t, t // 200))
        self.assertEqual(selector.frame_before(1500).t, 1400)
        self.assertEqual(selector.frame_before(1400).t, 1200)  # strictly before
        self.assertEqual(selector.frame_before(0).t, 1000)  # older than the ring: the oldest kept

    def test_reset_restarts(self) -> None:
        selector = FrameSelector()
        selector.observe(frame(0))
        selector.reset()
        self.assertEqual([p.trigger for p in selector.observe(frame(200))], ["start"])

    def test_black_frame(self) -> None:
        self.assertTrue(frame(0, 0).is_black())
        self.assertFalse(frame(0, 5).is_black())


if __name__ == "__main__":
    unittest.main()
