"""Tests of the frame geometry shared by the platform layers.

Module: tests.test_geometry
"""

from __future__ import annotations

import unittest

from skillum_recorder.geometry import StackWindow, compose, contains, crop, intersect, union, wait_for_image

MAIN = StackWindow(1, (100, 100, 800, 600), True)


class RectTest(unittest.TestCase):
    def test_intersect(self) -> None:
        self.assertEqual(intersect((0, 0, 10, 10), (5, 5, 10, 10)), (5, 5, 5, 5))
        self.assertIsNone(intersect((0, 0, 10, 10), (10, 0, 5, 5)))

    def test_union_and_contains(self) -> None:
        self.assertEqual(union([(0, 0, 10, 10), (20, -5, 5, 5)]), (0, -5, 25, 15))
        self.assertTrue(contains((0, 0, 10, 10), (2, 2, 8, 8)))
        self.assertFalse(contains((0, 0, 10, 10), (2, 2, 9, 8)))


class ComposeTest(unittest.TestCase):
    def test_target_alone(self) -> None:
        layout = compose([MAIN], 1, MAIN.rect)
        self.assertEqual(layout.rect, MAIN.rect)
        self.assertEqual([(w.kind, w.rect) for w in layout.windows], [("main", (0, 0, 800, 600))])
        self.assertFalse(layout.overflow)
        self.assertEqual(layout.obscured, [])

    def test_missing_target(self) -> None:
        self.assertIsNone(compose([MAIN], 2, MAIN.rect))

    def test_menu_inside_and_outside(self) -> None:
        menu = StackWindow(2, (150, 130, 200, 300), True, "menu")
        layout = compose([menu, MAIN], 1, MAIN.rect)
        self.assertEqual([w.kind for w in layout.windows], ["main", "menu"])
        self.assertEqual(layout.windows[1].rect, (50, 30, 200, 300))
        self.assertFalse(layout.overflow)
        edge = StackWindow(2, (800, 130, 200, 300), True, "menu")
        self.assertTrue(compose([edge, MAIN], 1, MAIN.rect).overflow)

    def test_dialog_entirely_outside_is_overflow(self) -> None:
        dialog = StackWindow(2, (2000, 100, 300, 200), True, "dialog")
        layout = compose([dialog, MAIN], 1, MAIN.rect)
        self.assertTrue(layout.overflow)
        self.assertEqual([w.kind for w in layout.windows], ["main"])

    def test_other_main_window_outside_is_not_overflow(self) -> None:
        other = StackWindow(2, (2000, 100, 300, 200), True, "main")
        self.assertFalse(compose([other, MAIN], 1, MAIN.rect).overflow)

    def test_family_below_target_is_hidden(self) -> None:
        below = StackWindow(2, (150, 130, 200, 300), True, "dialog")
        layout = compose([MAIN, below], 1, MAIN.rect)
        self.assertEqual([w.kind for w in layout.windows], ["main"])

    def test_foreign_window_above_obscures(self) -> None:
        toast = StackWindow(3, (700, 500, 400, 200), False)
        layout = compose([toast, MAIN], 1, MAIN.rect)
        self.assertEqual(layout.obscured, [(600, 400, 200, 200)])
        self.assertEqual(compose([MAIN, toast], 1, MAIN.rect).obscured, [])

    def test_screen_frame_counts_only_the_target_area(self) -> None:
        screen = (0, 0, 1920, 1080)
        far = StackWindow(3, (1500, 900, 300, 100), False)
        layout = compose([far, MAIN], 1, screen)
        self.assertEqual(layout.obscured, [])
        self.assertEqual(layout.windows[0].rect, (100, 100, 800, 600))

    def test_grow_and_bounds(self) -> None:
        menu = StackWindow(2, (850, 150, 200, 300), True, "menu")
        grown = compose([menu, MAIN], 1, MAIN.rect, grow=True)
        self.assertEqual(grown.rect, (100, 100, 950, 600))
        self.assertFalse(grown.overflow)
        clipped = compose([MAIN], 1, MAIN.rect, bounds=(0, 0, 500, 2000))
        self.assertEqual(clipped.rect, (100, 100, 400, 600))
        self.assertTrue(clipped.overflow)
        self.assertIsNone(compose([MAIN], 1, MAIN.rect, bounds=(2000, 0, 10, 10)))



class PickerGoneTest(unittest.TestCase):
    def test_crop(self) -> None:
        image = bytes(range(4 * 3 * 3))  # 4 x 3 pixels, RGB
        self.assertEqual(crop(image, 4, (1, 1, 2, 2)), image[15:21] + image[27:33])
        self.assertEqual(crop(image, 3, (0, 0, 1, 1), bpp=4), image[:4])

    def test_waits_for_the_fade_to_end(self) -> None:
        clock = [0.0]
        shots = [b"bar", b"dim", b"clean", b"clean"]
        got = wait_for_image(lambda: shots.pop(0), b"clean", 0.6, lambda: clock[0],
                             lambda s: clock.__setitem__(0, clock[0] + s))
        self.assertTrue(got)
        self.assertEqual(shots, [b"clean"])

    def test_gives_up_after_the_timeout(self) -> None:
        clock = [0.0]
        got = wait_for_image(lambda: b"changed", b"frozen", 0.1, lambda: clock[0],
                             lambda s: clock.__setitem__(0, clock[0] + s))
        self.assertFalse(got)
        self.assertLessEqual(clock[0], 0.12)
        self.assertFalse(wait_for_image(lambda: None, b"x", 1, lambda: 0.0, lambda s: None))

if __name__ == "__main__":
    unittest.main()
