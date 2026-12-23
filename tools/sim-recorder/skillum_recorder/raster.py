"""A pure-Python canvas for the X11 interface: anti-aliased shapes, shadows and text.

The pixels are premultiplied BGRA rows, the layout of a 32-bit X image on a
little-endian machine, so a canvas goes to the screen with one ``XPutImage``. Shapes are
convex outlines (rounded rectangles, rings, a diamond) filled scanline by scanline with
exact horizontal coverage and a few subsample rows; long runs of the same coverage are
blended with ``bytes.translate`` over each colour channel, so the cost is in C, not in a
Python loop per pixel. Text comes from :mod:`skillum_recorder.ttf`, or is handed back to
the caller when no TrueType face is installed (the core X fonts draw it then).

Module: skillum_recorder.raster
"""

from __future__ import annotations

import math
from typing import Callable, Dict, List, Optional, Sequence, Tuple

from . import layout as L
from . import style as S
from .ttf import Face

RectF = Sequence[float]
Spans = List[Tuple[float, float]]
#: A shape: the spans it covers on a horizontal line ``y``.
Shape = Callable[[float], Spans]

#: Subsample rows per pixel row for shapes.
SUBROWS = 4

_tables: Dict[Tuple[int, int], bytes] = {}


def _table(src: int, keep: int) -> bytes:
    """A channel blend: ``v -> src + v * keep / 255`` (premultiplied source over)."""
    key = (src, keep)
    table = _tables.get(key)
    if table is None:
        if len(_tables) > 4096:
            _tables.clear()
        table = bytes(min(255, src + (v * keep + 127) // 255) for v in range(256))
        _tables[key] = table
    return table


def rounded(rect: RectF, radius: float) -> Shape:
    """A rounded rectangle."""
    x, y, w, h = rect
    r = max(0.0, min(radius, w / 2.0, h / 2.0))

    def spans(yy: float) -> Spans:
        if yy < y or yy >= y + h:
            return []
        inset = 0.0
        if r > 0:
            if yy < y + r:
                d = y + r - yy
            elif yy > y + h - r:
                d = yy - (y + h - r)
            else:
                d = 0.0
            if d > 0:
                inset = r - math.sqrt(max(0.0, r * r - d * d))
        return [(x + inset, x + w - inset)] if w - 2 * inset > 0 else []

    return spans


def ring(rect: RectF, radius: float, width: float) -> Shape:
    """The border of a rounded rectangle: ``width`` inside its edge."""
    outer = rounded(rect, radius)
    x, y, w, h = rect
    inner = rounded((x + width, y + width, w - 2 * width, h - 2 * width), max(0.0, radius - width))

    def spans(yy: float) -> Spans:
        out = outer(yy)
        if not out:
            return []
        hole = inner(yy)
        if not hole:
            return out
        (a, b), (c, d) = out[0], hole[0]
        return [(a, c), (d, b)]

    return spans


def diamond(rect: RectF) -> Shape:
    """A square turned by 45 degrees, its corners on the circle around ``rect``."""
    x, y, w, h = rect
    cx, cy, r = x + w / 2.0, y + h / 2.0, w / 2.0 * 1.41421356

    def spans(yy: float) -> Spans:
        half = r - abs(yy - cy)
        return [(cx - half, cx + half)] if half > 0 else []

    return spans


class Canvas:
    """Premultiplied BGRA pixels.

    Args:
        width: Width in pixels.
        height: Height in pixels.
        text: Draws text, or ``None`` to collect text calls in :attr:`deferred`.
    """

    def __init__(self, width: int, height: int, text: Optional["TextEngine"] = None) -> None:
        self.width, self.height = max(1, int(width)), max(1, int(height))
        self.buf = bytearray(self.width * self.height * 4)
        self.text_engine = text
        self.deferred: List[Tuple[RectF, str, str, str, float]] = []
        self._clip: Tuple[int, int, int, int] = (0, 0, self.width, self.height)

    # -- state --------------------------------------------------------------------------------

    def clip(self, rect: Optional[Sequence[int]]) -> None:
        """Limit drawing to a rectangle; ``None`` lifts the limit."""
        if rect is None:
            self._clip = (0, 0, self.width, self.height)
            return
        x, y, w, h = (int(v) for v in rect)
        x0, y0 = max(0, x), max(0, y)
        x1, y1 = min(self.width, x + w), min(self.height, y + h)
        self._clip = (x0, y0, max(x0, x1), max(y0, y1))

    def clear(self, color: str = "#000000", alpha: float = 0.0) -> None:
        """Fill everything (the clip is ignored)."""
        self.buf[:] = self._pixel(color, alpha) * (self.width * self.height)

    def put_rows(self, data: bytes, rect: Sequence[int], stride: int) -> None:
        """Copy a rectangle of BGRA rows in, from a buffer of the same row layout."""
        x, y, w, h = rect
        x0, y0 = max(0, x), max(0, y)
        x1, y1 = min(self.width, x + w), min(self.height, y + h)
        if x1 <= x0 or y1 <= y0:
            return
        n = (x1 - x0) * 4
        for row in range(y0, y1):
            src = (row - y) * stride + (x0 - x) * 4
            dst = (row * self.width + x0) * 4
            self.buf[dst:dst + n] = data[src:src + n]

    @staticmethod
    def _pixel(color: str, alpha: float = 1.0) -> bytes:
        r, g, b = S.rgb(color)
        a = max(0.0, min(1.0, alpha))
        return bytes((int(b * a + 0.5), int(g * a + 0.5), int(r * a + 0.5), int(255 * a + 0.5)))

    # -- blending -----------------------------------------------------------------------------

    def _span(self, y: int, x0: int, x1: int, color: Tuple[int, int, int], alpha: float) -> None:
        """Blend a run of one coverage."""
        if x1 <= x0 or alpha <= 0:
            return
        buf = self.buf
        start = (y * self.width + x0) * 4
        end = start + (x1 - x0) * 4
        a8 = int(alpha * 255 + 0.5)
        if a8 >= 255:
            buf[start:end] = bytes((color[2], color[1], color[0], 255)) * (x1 - x0)
            return
        if a8 <= 0:
            return
        keep = 255 - a8
        for ch, value in enumerate((color[2], color[1], color[0], 255)):
            table = _table((value * a8 + 127) // 255, keep)
            buf[start + ch:end:4] = bytes(buf[start + ch:end:4]).translate(table)

    def _pixel_blend(self, y: int, x: int, color: Tuple[int, int, int], alpha: float) -> None:
        a8 = int(alpha * 255 + 0.5)
        if a8 <= 0:
            return
        buf = self.buf
        i = (y * self.width + x) * 4
        if a8 >= 255:
            buf[i:i + 4] = bytes((color[2], color[1], color[0], 255))
            return
        keep = 255 - a8
        for ch, value in enumerate((color[2], color[1], color[0], 255)):
            buf[i + ch] = min(255, (value * a8 + 127) // 255 + (buf[i + ch] * keep + 127) // 255)

    def fill(self, shape: Shape, color: str, alpha: float = 1.0, bounds: Optional[RectF] = None) -> None:
        """Fill a shape.

        Args:
            shape: The shape.
            color: ``#RRGGBB``.
            alpha: Opacity.
            bounds: A rectangle that holds the shape; rows outside are skipped.
        """
        rgb = S.rgb(color)
        cx0, cy0, cx1, cy1 = self._clip
        if bounds is not None:
            bx, by, bw, bh = bounds
            cy0 = max(cy0, int(math.floor(by)))
            cy1 = min(cy1, int(math.ceil(by + bh)))
        weight = 1.0 / SUBROWS
        for row in range(cy0, cy1):
            partial: Dict[int, float] = {}
            full: List[Tuple[int, int]] = []
            for s in range(SUBROWS):
                for a, b in shape(row + (s + 0.5) * weight):
                    a, b = max(a, float(cx0)), min(b, float(cx1))
                    if b <= a:
                        continue
                    ia, ib = int(a), int(b)
                    if ia == ib:
                        partial[ia] = partial.get(ia, 0.0) + (b - a) * weight
                        continue
                    if a > ia:
                        partial[ia] = partial.get(ia, 0.0) + (ia + 1 - a) * weight
                        ia += 1
                    if b > ib and ib < cx1:
                        partial[ib] = partial.get(ib, 0.0) + (b - ib) * weight
                    if ib > ia:
                        full.append((ia, ib))
            if not partial and not full:
                continue
            self._row(row, partial, full, weight, rgb, alpha)

    def _row(self, row: int, partial: Dict[int, float], full: List[Tuple[int, int]], weight: float,
             rgb: Tuple[int, int, int], alpha: float) -> None:
        """Blend one row from its full runs (each worth ``weight``) and partial pixels."""
        points = sorted({p for run in full for p in run} | set(partial) | {p + 1 for p in partial})
        if not points:
            return
        for i in range(len(points) - 1):
            x0, x1 = points[i], points[i + 1]
            cov = sum(weight for a, b in full if a <= x0 and x1 <= b)
            if x1 - x0 == 1 and x0 in partial:
                cov += partial[x0]
            if cov <= 0:
                continue
            if x1 - x0 == 1:
                self._pixel_blend(row, x0, rgb, alpha * min(1.0, cov))
            else:
                self._span(row, x0, x1, rgb, alpha * min(1.0, cov))

    # -- shapes of the design system ----------------------------------------------------------

    def fill_rect(self, rect: RectF, color: str, alpha: float = 1.0) -> None:
        self.fill(rounded(rect, 0), color, alpha, rect)

    def fill_round(self, rect: RectF, radius: float, color: str, alpha: float = 1.0) -> None:
        self.fill(rounded(rect, radius), color, alpha, rect)

    def stroke_ring(self, rect: RectF, radius: float, color: str, width: float, alpha: float = 1.0) -> None:
        """Draw a border ``width`` inside the edge of ``rect``."""
        self.fill(ring(rect, radius, width), color, alpha, rect)

    def stroke_rect(self, rect: RectF, color: str, width: float, dash: Optional[Sequence[float]] = None) -> None:
        """Stroke an upright rectangle with the pen centred on its edge, solid or dashed."""
        x, y, w, h = rect
        half = width / 2.0
        if not dash:
            self.stroke_ring((x - half, y - half, w + width, h + width), 0, color, width)
            return
        on, off = dash[0], dash[1]
        period = on + off
        # Dashes run around the outline clockwise from the top-left corner, as GDI+ draws them.
        sides = ((x, y, w, True, 1), (x + w, y, h, False, 1), (x + w, y + h, w, True, -1), (x, y + h, h, False, -1))
        walked = 0.0
        for sx, sy, length, horizontal, sign in sides:
            t = 0.0
            while t < length:
                phase = (walked + t) % period
                if phase < on:
                    seg = min(on - phase, length - t)
                    a = t
                    b = t + seg
                    if horizontal:
                        xa, xb = sorted((sx + sign * a, sx + sign * b))
                        self.fill_rect((xa, sy - half, xb - xa, width), color)
                    else:
                        ya, yb = sorted((sy + sign * a, sy + sign * b))
                        self.fill_rect((sx - half, ya, width, yb - ya), color)
                    t += seg
                else:
                    t += period - phase
            walked += length

    def shadow(self, rect: RectF, radius: float, scale: float) -> None:
        """The card shadow, the same layers as on Windows."""
        x, y, rw, rh = rect
        for dy, blur, alpha in S.CARD_SHADOW:
            steps = max(1, int(round(blur * scale)))
            for i in range(steps, 0, -1):
                grow = i / 2.0
                self.fill_round((x - grow, y + dy * scale - grow, rw + 2 * grow, rh + 2 * grow),
                                radius + grow, S.COLORS["backdrop"], alpha / steps)

    def text(self, rect: RectF, text: str, role: str, color: str, scale: float) -> None:
        """Draw a line of text in a layout rectangle, vertically centred in it."""
        if self.text_engine is None:
            self.deferred.append((rect, text, role, color, scale))
            return
        self.text_engine.draw(self, rect, text, role, color, scale)

    def blit_mask(self, mask: Tuple[int, int, int, int, bytes], x: int, y: int, rgb: Tuple[int, int, int]) -> None:
        """Blend a coverage mask in one colour with its top-left corner at ``(x, y)``."""
        mw, mh, _l, _t, data = mask
        cx0, cy0, cx1, cy1 = self._clip
        buf = self.buf
        values = (rgb[2], rgb[1], rgb[0], 255)
        for r in range(mh):
            yy = y + r
            if yy < cy0 or yy >= cy1:
                continue
            base = r * mw
            for c in range(mw):
                cov = data[base + c]
                if not cov:
                    continue
                xx = x + c
                if xx < cx0 or xx >= cx1:
                    continue
                i = (yy * self.width + xx) * 4
                if cov == 255:
                    buf[i] = values[0]
                    buf[i + 1] = values[1]
                    buf[i + 2] = values[2]
                    buf[i + 3] = 255
                    continue
                keep = 255 - cov
                for ch in range(4):
                    buf[i + ch] = min(255, (values[ch] * cov + 127) // 255 + (buf[i + ch] * keep + 127) // 255)

    # -- scenes -------------------------------------------------------------------------------

    def render(self, scene: L.Scene, scale: float, ox: float = 0, oy: float = 0) -> None:
        """Draw a layout scene with its top-left corner at ``(ox, oy)``, the same way as GDI+."""
        for item in scene.items:
            x, y, iw, ih = item.rect
            rect = (ox + x * scale, oy + y * scale, iw * scale, ih * scale)
            if isinstance(item, L.Text):
                self.text(rect, item.text, item.font, item.color, scale)
                continue
            if item.diamond:
                self.fill(diamond(rect), item.fill, 1.0, (rect[0] - rect[2], rect[1] - rect[3], 3 * rect[2], 3 * rect[3]))
                continue
            if item.shadow:
                self.shadow(rect, item.radius * scale, scale)
            if item.fill:
                self.fill_round(rect, item.radius * scale, item.fill)
            if item.border:
                color, bw = item.border
                self.stroke_ring(rect, item.radius * scale, color, bw * scale)


class TextEngine:
    """Text with TrueType faces: the regular face for weight 400, the bold one above.

    Args:
        regular: Weight 400.
        bold: Weights 500 and 600 (the design font draws 500 with its Semibold too).
    """

    def __init__(self, regular: Face, bold: Face) -> None:
        self.regular = regular
        self.bold = bold

    def _face(self, role: str) -> Tuple[Face, float]:
        spec = S.FONTS[role]
        return (self.bold if spec.weight >= 500 else self.regular), spec.size

    def measure(self, text: str, role: str, scale: float = 1.0) -> float:
        """Width of a line in pixels at a scale."""
        face, size = self._face(role)
        return face.measure(text, size * scale)

    def draw(self, canvas: Canvas, rect: RectF, text: str, role: str, color: str, scale: float) -> None:
        face, size = self._face(role)
        px = size * scale
        ascent, descent = face.metrics(px)
        x, y, _w, h = rect
        baseline = int(round(y + (h - (ascent + descent)) / 2.0 + ascent))
        rgb = S.rgb(color)
        pen = x
        font = face.font
        for char, advance in zip(text, face.advances(text, px)):
            if not char.isspace():
                whole = math.floor(pen)
                phase = int((pen - whole) * 4) & 3
                mask = face.mask(font.glyph(char), px, phase)
                if mask is not None:
                    canvas.blit_mask(mask, int(whole) + mask[2], baseline + mask[3], rgb)
            pen += advance

    def measurer(self, scale: float) -> L.Measure:
        """A layout measure function: widths in CSS pixels at a display scale."""

        def measure(text: str, role: str) -> float:
            return self.measure(text, role, scale) / scale if text else 0.0

        return measure
