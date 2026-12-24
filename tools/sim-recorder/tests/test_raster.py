"""Tests of the X11 drawing helpers that need no display: TrueType, the canvas, placement, cover.

The TrueType tests read a font of the machine they run on (Windows fonts, or DejaVu Sans
on Linux) and are skipped when none of the known faces is installed.

Module: tests.test_raster
"""

from __future__ import annotations

import os
import struct
import tempfile
import unittest

from skillum_recorder import layout as L
from skillum_recorder import raster as R
from skillum_recorder import ttf
from skillum_recorder.geometry import cover, free_place
from skillum_recorder.ui_model import Settings, UiModel

_CANDIDATES = [
    ("C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
    ("/usr/share/fonts/ttf/dejavu/DejaVuSans.ttf", "/usr/share/fonts/ttf/dejavu/DejaVuSans-Bold.ttf"),
    ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
]
FONTS = next((pair for pair in _CANDIDATES if all(os.path.exists(p) for p in pair)), None)


def pixel(canvas: R.Canvas, x: int, y: int) -> tuple:
    i = (y * canvas.width + x) * 4
    return tuple(canvas.buf[i:i + 4])


class CanvasTest(unittest.TestCase):
    def test_solid_rectangle_and_soft_edges(self) -> None:
        c = R.Canvas(10, 10)
        c.fill_rect((2, 2, 5.5, 4), "#FF0000")
        self.assertEqual(pixel(c, 3, 3), (0, 0, 255, 255))  # premultiplied BGRA
        self.assertEqual(pixel(c, 0, 0), (0, 0, 0, 0))
        self.assertEqual(pixel(c, 7, 3)[3], 128)  # half of the last column is covered

    def test_translucent_fill_blends_over(self) -> None:
        c = R.Canvas(4, 1)
        c.clear("#FFFFFF", 1.0)
        c.fill_rect((0, 0, 4, 1), "#000000", 0.5)
        self.assertEqual(pixel(c, 1, 0), (127, 127, 127, 255))

    def test_rounded_corner_is_cut(self) -> None:
        c = R.Canvas(20, 20)
        c.fill_round((0, 0, 20, 20), 8, "#000000")
        self.assertEqual(pixel(c, 0, 0)[3], 0)
        self.assertEqual(pixel(c, 10, 10)[3], 255)
        self.assertEqual(pixel(c, 10, 0)[3], 255)

    def test_ring_keeps_the_inside(self) -> None:
        c = R.Canvas(10, 10)
        c.stroke_ring((0, 0, 10, 10), 0, "#000000", 1)
        self.assertEqual(pixel(c, 0, 5)[3], 255)
        self.assertEqual(pixel(c, 5, 5)[3], 0)

    def test_dashes(self) -> None:
        c = R.Canvas(40, 6)
        c.stroke_rect((1, 2, 36, 2), "#FF0000", 2, (6, 6))
        row = [pixel(c, x, 1)[3] for x in range(0, 38)]
        self.assertEqual(row[2], 255)
        self.assertEqual(row[9], 0)
        self.assertEqual(row[14], 255)

    def test_clip(self) -> None:
        c = R.Canvas(10, 10)
        c.clip((0, 0, 5, 10))
        c.fill_rect((0, 0, 10, 10), "#000000")
        self.assertEqual(pixel(c, 4, 4)[3], 255)
        self.assertEqual(pixel(c, 6, 4)[3], 0)

    def test_text_without_engine_is_deferred(self) -> None:
        c = R.Canvas(10, 10)
        c.text((0, 0, 10, 10), "Окно", "body-s", "#000000", 1.0)
        self.assertEqual(c.deferred[0][1], "Окно")


@unittest.skipIf(FONTS is None, "no known TrueType font on this machine")
class TrueTypeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.regular, self.bold = ttf.load_faces(*FONTS)

    def test_cyrillic_and_widths(self) -> None:
        self.assertTrue(self.regular.font.has("Запись ×·—"))
        narrow, wide = self.regular.measure("i", 12), self.regular.measure("Ш", 12)
        self.assertGreater(wide, narrow * 2)
        self.assertGreater(self.bold.measure("Готово", 13), self.regular.measure("Готово", 13))

    def test_glyph_mask(self) -> None:
        mask = self.regular.mask(self.regular.font.glyph("Ж"), 20, 0)
        assert mask is not None
        width, height, _left, top, data = mask
        self.assertTrue(10 <= width <= 24 and 10 <= height <= 20)
        self.assertLess(top, 0)  # above the baseline
        self.assertIn(255, data)
        self.assertTrue(any(0 < v < 255 for v in data))  # anti-aliased edges
        self.assertIsNone(self.regular.mask(self.regular.font.glyph(" "), 20, 0))

    def test_composite_glyph(self) -> None:
        # "Й" is a composite of "И" and the breve in many fonts: it must not come out empty.
        mask = self.regular.mask(self.regular.font.glyph("Й"), 20, 0)
        self.assertIsNotNone(mask)

    def test_panel_renders(self) -> None:
        engine = R.TextEngine(self.regular, self.bold)
        u = UiModel(Settings())
        u.target_chosen(0)
        u.progress(14, 42000)
        scene = L.panel(engine.measurer(1.0), u.view(0))
        c = R.Canvas(int(scene.width) + 1, int(scene.height) + 1, engine)
        c.render(scene, 1.0)
        accent = sum(1 for i in range(0, len(c.buf), 4) if c.buf[i:i + 3] == bytes((0xFF, 0x00, 0x77)))
        self.assertGreater(accent, 500)  # the "Готово" button

    def test_find_faces_in_a_folder(self) -> None:
        folder = tempfile.mkdtemp()
        try:
            for name, src in zip(("arial.ttf", "arialbd.ttf"), FONTS):
                with open(src, "rb") as a, open(os.path.join(folder, name), "wb") as b:
                    b.write(a.read())
            faces = ttf.find_faces([folder])
            self.assertIsNotNone(faces)
            self.assertIsNone(ttf.find_faces([os.path.join(folder, "нет")]))
        finally:
            for name in os.listdir(folder):
                os.remove(os.path.join(folder, name))
            os.rmdir(folder)


class FontFileTest(unittest.TestCase):
    def test_not_a_font(self) -> None:
        handle, path = tempfile.mkstemp(suffix=".ttf")
        os.write(handle, b"OTTO" + struct.pack(">H", 0) + b"\0" * 20)
        os.close(handle)
        try:
            with self.assertRaises(ttf.FontError):
                ttf.Font(path)
        finally:
            os.remove(path)

    def test_spans_by_winding(self) -> None:
        square = [(0, 0, 10, 0), (10, 0, 10, 10), (10, 10, 0, 10), (0, 10, 0, 0)]
        self.assertEqual(ttf.crossings(square, 5), [(0, 10)])
        hole = [(3, 3, 3, 7), (3, 7, 7, 7), (7, 7, 7, 3), (7, 3, 3, 3)]  # the other way round
        self.assertEqual(ttf.crossings(square + hole, 5), [(0, 3), (7, 10)])


class PlacementTest(unittest.TestCase):
    WORK = (0, 0, 1920, 1040)

    def test_top_centre_when_free(self) -> None:
        self.assertEqual(free_place((600, 60), (400, 300, 800, 500), self.WORK, 8, 6), (960, 8))

    def test_bottom_when_the_target_touches_the_top(self) -> None:
        self.assertEqual(free_place((600, 60), (400, 0, 800, 700), self.WORK, 8, 6), (960, 1040 - 8 - 60))

    def test_beside_a_tall_target(self) -> None:
        place = free_place((600, 60), (0, 0, 900, 1040), self.WORK, 8, 6)
        assert place is not None
        self.assertGreater(place[0] - 300, 900)

    def test_none_for_a_maximized_window(self) -> None:
        self.assertIsNone(free_place((600, 60), self.WORK, self.WORK, 8, 6))


class CoverTest(unittest.TestCase):
    def test_holes_take_the_previous_picture(self) -> None:
        frame = bytes([1, 1, 1]) * 16  # 4 x 4 at (10, 10)
        prev = ((10, 10, 4, 4), bytes([9, 9, 9]) * 16)
        out = cover(frame, (10, 10, 4, 4), [(12, 12, 10, 10)], [prev])
        self.assertEqual(out[0:3], b"\x01\x01\x01")
        self.assertEqual(out[(2 * 4 + 2) * 3:(2 * 4 + 3) * 3], b"\x09\x09\x09")
        self.assertIs(cover(frame, (10, 10, 4, 4), [(0, 0, 5, 5)], [prev]), frame)

    def test_no_source_fills(self) -> None:
        frame = bytes([1, 1, 1]) * 4
        out = cover(frame, (0, 0, 2, 2), [(0, 0, 1, 1)], [((5, 5, 2, 2), b"\0" * 12)], fill=(7, 7, 7))
        self.assertEqual(out[0:3], b"\x07\x07\x07")


if __name__ == "__main__":
    unittest.main()
