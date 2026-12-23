"""A small TrueType reader and glyph rasterizer for the X11 interface.

The X11 interface draws its own pixels: the core X fonts are bitmap faces without
anti-aliasing, and libXft or cairo are not guaranteed on every machine. This module reads
a TrueType font of the system (``glyf`` outlines, ``cmap`` formats 4 and 12, composite
glyphs) and turns glyphs into anti-aliased coverage masks. Fonts with CFF outlines, font
collections and hinting are out of scope: an unhinted outline at the panel's sizes reads
well, and the faces looked up (:func:`find_faces`) are plain ``.ttf`` files.

Module: skillum_recorder.ttf
"""

from __future__ import annotations

import math
import os
import struct
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

#: A contour flattened to points, in font units, y up.
Contour = List[Tuple[float, float]]
#: A coverage mask: width, height, left and top offsets from the pen at the baseline, bytes 0-255.
Mask = Tuple[int, int, int, int, bytes]

#: Faces looked up on Linux, in order: (regular, bold) file names. DejaVu Sans is a
#: dependency of the boot splash of ALT Workstation K, so it is there on the target system.
#: Its condensed cut comes first: with the x-height matched, its widths are those of the
#: design font (Segoe UI) to a pixel; the normal cut is about 7% wider.
FACE_FILES: Sequence[Tuple[str, str]] = (
    ("DejaVuSansCondensed.ttf", "DejaVuSansCondensed-Bold.ttf"),
    ("DejaVuSans.ttf", "DejaVuSans-Bold.ttf"),
    ("LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf"),
    ("NotoSans-Regular.ttf", "NotoSans-Bold.ttf"),
    ("PTS55F.ttf", "PTS75F.ttf"),
    ("arial.ttf", "arialbd.ttf"),
)

#: Where the system and the user keep fonts.
FONT_DIRS: Sequence[str] = (
    "/usr/share/fonts",
    "/usr/local/share/fonts",
    "~/.local/share/fonts",
    "~/.fonts",
)

#: Subsamples per pixel row; the horizontal coverage is exact.
SUBROWS = 5

_ARG_WORDS, _XY_VALUES, _SCALE, _MORE, _XY_SCALE, _TWO_BY_TWO = 0x1, 0x2, 0x8, 0x20, 0x40, 0x80


class FontError(ValueError):
    """The file is not a TrueType font this reader understands."""


class Font:
    """A TrueType font file.

    Args:
        path: The ``.ttf`` file.

    Raises:
        FontError: When the file is not a ``glyf`` TrueType font.
        OSError: When the file cannot be read.
    """

    def __init__(self, path: str) -> None:
        with open(path, "rb") as stream:
            self.data = data = stream.read()
        self.path = path
        if len(data) < 12 or data[:4] not in (b"\x00\x01\x00\x00", b"true"):
            raise FontError("not a TrueType font: %s" % path)
        (count,) = struct.unpack_from(">H", data, 4)
        self.tables: Dict[bytes, Tuple[int, int]] = {}
        for i in range(count):
            tag, _sum, offset, length = struct.unpack_from(">4sIII", data, 12 + 16 * i)
            self.tables[tag] = (offset, length)
        for tag in (b"head", b"hhea", b"hmtx", b"maxp", b"cmap", b"loca", b"glyf"):
            if tag not in self.tables:
                raise FontError("table %s is missing: %s" % (tag.decode(), path))
        head = self.tables[b"head"][0]
        self.units = struct.unpack_from(">H", data, head + 18)[0]
        self._long_loca = struct.unpack_from(">h", data, head + 50)[0] == 1
        hhea = self.tables[b"hhea"][0]
        self.ascent, self.descent, self.line_gap = struct.unpack_from(">hhh", data, hhea + 4)
        self._metrics = struct.unpack_from(">H", data, hhea + 34)[0]
        self.glyph_count = struct.unpack_from(">H", data, self.tables[b"maxp"][0] + 4)[0]
        self.x_height = 0
        if b"OS/2" in self.tables:
            os2, length = self.tables[b"OS/2"]
            version = struct.unpack_from(">H", data, os2)[0]
            if version >= 2 and length >= 88:
                self.x_height = struct.unpack_from(">h", data, os2 + 86)[0]
        self._cmap = self._read_cmap()
        self._outlines: Dict[int, List[Contour]] = {}
        if not self.x_height:
            # Older OS/2 tables (DejaVu) have no sxHeight: take the top of the glyph "x".
            start, end = self._glyph_range(self.glyph("x"))
            if end - start >= 10:
                self.x_height = struct.unpack_from(">h", data, start + 8)[0]

    # -- tables -------------------------------------------------------------------------------

    def _read_cmap(self) -> Dict[int, int]:
        data = self.data
        base = self.tables[b"cmap"][0]
        count = struct.unpack_from(">H", data, base + 2)[0]
        best: Optional[Tuple[int, int]] = None
        for i in range(count):
            platform, encoding, offset = struct.unpack_from(">HHI", data, base + 4 + 8 * i)
            fmt = struct.unpack_from(">H", data, base + offset)[0]
            rank = {(3, 10, 12): 0, (0, 4, 12): 1, (3, 1, 4): 2, (0, 3, 4): 3}.get((platform, encoding, fmt))
            if rank is None and platform == 0 and fmt in (4, 12):
                rank = 4
            if rank is not None and (best is None or rank < best[0]):
                best = (rank, base + offset)
        if best is None:
            raise FontError("no Unicode cmap: %s" % self.path)
        at = best[1]
        fmt = struct.unpack_from(">H", data, at)[0]
        table: Dict[int, int] = {}
        if fmt == 12:
            groups = struct.unpack_from(">I", data, at + 12)[0]
            for g in range(groups):
                first, last, glyph = struct.unpack_from(">III", data, at + 16 + 12 * g)
                if last - first > 0x30000:
                    continue
                for c in range(first, last + 1):
                    table[c] = glyph + c - first
            return table
        segs = struct.unpack_from(">H", data, at + 6)[0] // 2
        ends = struct.unpack_from(">%dH" % segs, data, at + 14)
        starts = struct.unpack_from(">%dH" % segs, data, at + 16 + 2 * segs)
        deltas = struct.unpack_from(">%dh" % segs, data, at + 16 + 4 * segs)
        range_at = at + 16 + 6 * segs
        offsets = struct.unpack_from(">%dH" % segs, data, range_at)
        for s in range(segs):
            start, end, delta, offset = starts[s], ends[s], deltas[s], offsets[s]
            if start == 0xFFFF:
                continue
            for c in range(start, end + 1):
                if offset == 0:
                    glyph = (c + delta) & 0xFFFF
                else:
                    where = range_at + 2 * s + offset + 2 * (c - start)
                    glyph = struct.unpack_from(">H", data, where)[0]
                    if glyph:
                        glyph = (glyph + delta) & 0xFFFF
                if glyph:
                    table[c] = glyph
        return table

    def glyph(self, char: str) -> int:
        """Return the glyph index of a character, 0 (the missing glyph) when there is none."""
        return self._cmap.get(ord(char), 0)

    def has(self, chars: Iterable[str]) -> bool:
        """Tell whether the font has a glyph for every character."""
        return all(ord(c) in self._cmap for c in chars)

    def advance(self, glyph: int) -> int:
        """Return the advance width of a glyph, in font units."""
        base = self.tables[b"hmtx"][0]
        index = glyph if glyph < self._metrics else self._metrics - 1
        return struct.unpack_from(">H", self.data, base + 4 * index)[0]

    def _glyph_range(self, glyph: int) -> Tuple[int, int]:
        loca = self.tables[b"loca"][0]
        if self._long_loca:
            start, end = struct.unpack_from(">II", self.data, loca + 4 * glyph)
        else:
            start, end = (2 * v for v in struct.unpack_from(">HH", self.data, loca + 2 * glyph))
        base = self.tables[b"glyf"][0]
        return base + start, base + end

    # -- outlines -----------------------------------------------------------------------------

    def outline(self, glyph: int, depth: int = 0) -> List[Contour]:
        """Return the contours of a glyph, flattened to points, in font units with y up."""
        if glyph in self._outlines:
            return self._outlines[glyph]
        contours: List[Contour] = []
        if 0 <= glyph < self.glyph_count and depth < 8:
            start, end = self._glyph_range(glyph)
            if end > start:
                (n,) = struct.unpack_from(">h", self.data, start)
                contours = self._simple(start, n) if n >= 0 else self._composite(start, depth)
        self._outlines[glyph] = contours
        return contours

    def _simple(self, at: int, n: int) -> List[Contour]:
        data = self.data
        p = at + 10
        ends = struct.unpack_from(">%dH" % n, data, p) if n else ()
        p += 2 * n
        (ins,) = struct.unpack_from(">H", data, p)
        p += 2 + ins
        total = ends[-1] + 1 if ends else 0
        flags: List[int] = []
        while len(flags) < total:
            flag = data[p]
            p += 1
            flags.append(flag)
            if flag & 8:
                flags.extend([flag] * data[p])
                p += 1
        coords = []
        for short_bit, same_bit in ((0x02, 0x10), (0x04, 0x20)):
            value, values = 0, []
            for flag in flags[:total]:
                if flag & short_bit:
                    d = data[p]
                    p += 1
                    value += d if flag & same_bit else -d
                elif not flag & same_bit:
                    value += struct.unpack_from(">h", data, p)[0]
                    p += 2
                values.append(value)
            coords.append(values)
        xs, ys = coords
        contours: List[Contour] = []
        first = 0
        for last in ends:
            pts = [(xs[i], ys[i], bool(flags[i] & 1)) for i in range(first, last + 1)]
            first = last + 1
            if len(pts) >= 2:
                contours.append(_flatten(pts))
        return contours

    def _composite(self, at: int, depth: int) -> List[Contour]:
        data = self.data
        p = at + 10
        contours: List[Contour] = []
        while True:
            flags, glyph = struct.unpack_from(">HH", data, p)
            p += 4
            if flags & _ARG_WORDS:
                a, b = struct.unpack_from(">hh", data, p)
                p += 4
            else:
                a, b = struct.unpack_from(">bb", data, p)
                p += 2
            if not flags & _XY_VALUES:
                a = b = 0  # point matching is not used by the faces looked up
            xx, xy, yx, yy = 1.0, 0.0, 0.0, 1.0
            if flags & _SCALE:
                xx = yy = struct.unpack_from(">h", data, p)[0] / 16384.0
                p += 2
            elif flags & _XY_SCALE:
                xx, yy = (v / 16384.0 for v in struct.unpack_from(">hh", data, p))
                p += 4
            elif flags & _TWO_BY_TWO:
                xx, xy, yx, yy = (v / 16384.0 for v in struct.unpack_from(">hhhh", data, p))
                p += 8
            for contour in self.outline(glyph, depth + 1):
                contours.append([(x * xx + y * yx + a, x * xy + y * yy + b) for x, y in contour])
            if not flags & _MORE:
                break
        return contours


def _flatten(points: List[Tuple[int, int, bool]]) -> Contour:
    """Turn a closed TrueType contour of on- and off-curve points into a polygon."""
    n = len(points)
    start = next((i for i, pt in enumerate(points) if pt[2]), None)
    if start is None:
        # Only off-curve points: the first implied on-curve point is the middle of the first two.
        x0, y0, _ = points[0]
        x1, y1, _ = points[1]
        points = [((x0 + x1) / 2.0, (y0 + y1) / 2.0, True)] + points[1:] + points[:1]
        n, start = len(points), 0
    seq = points[start:] + points[:start] + [points[start]]
    out: Contour = [(float(seq[0][0]), float(seq[0][1]))]
    control: Optional[Tuple[float, float]] = None
    for x, y, on in seq[1:]:
        if on:
            if control is None:
                out.append((float(x), float(y)))
            else:
                _quad(out, control, (float(x), float(y)))
                control = None
        else:
            if control is not None:
                mid = ((control[0] + x) / 2.0, (control[1] + y) / 2.0)
                _quad(out, control, mid)
            control = (float(x), float(y))
    if control is not None:
        _quad(out, control, out[0])
    return out


def _quad(out: Contour, c: Tuple[float, float], end: Tuple[float, float]) -> None:
    sx, sy = out[-1]
    size = abs(sx - c[0]) + abs(sy - c[1]) + abs(c[0] - end[0]) + abs(c[1] - end[1])
    steps = max(2, min(12, int(size / 60) + 2))
    for i in range(1, steps + 1):
        t = i / float(steps)
        u = 1 - t
        out.append((u * u * sx + 2 * u * t * c[0] + t * t * end[0], u * u * sy + 2 * u * t * c[1] + t * t * end[1]))


# -- rasterizing ------------------------------------------------------------------------------


def crossings(edges: Sequence[Tuple[float, float, float, float]], y: float) -> List[Tuple[float, float]]:
    """Return the spans of a polygon on a horizontal line, by the nonzero winding rule.

    Args:
        edges: ``(x0, y0, x1, y1)`` edges, y down.
        y: The line.

    Returns:
        Sorted ``(x_from, x_to)`` spans inside the polygon.
    """
    hits = []
    for x0, y0, x1, y1 in edges:
        if y0 == y1:
            continue
        if y0 < y1:
            if y0 <= y < y1:
                hits.append((x0 + (y - y0) * (x1 - x0) / (y1 - y0), 1))
        elif y1 <= y < y0:
            hits.append((x0 + (y - y0) * (x1 - x0) / (y1 - y0), -1))
    hits.sort()
    spans = []
    winding = 0
    start = 0.0
    for x, d in hits:
        before = winding
        winding += d
        if before == 0 and winding != 0:
            start = x
        elif before != 0 and winding == 0 and x > start:
            spans.append((start, x))
    return spans


def accumulate(row: List[float], spans: Sequence[Tuple[float, float]], weight: float, offset: float = 0.0) -> None:
    """Add the exact horizontal coverage of spans to a row of pixels.

    Args:
        row: Coverage per pixel, changed in place.
        spans: ``(x_from, x_to)`` spans; parts outside the row are dropped.
        weight: The share of one subsample row.
        offset: Subtracted from every x (the left edge of the row).
    """
    width = len(row)
    for a, b in spans:
        a, b = max(a - offset, 0.0), min(b - offset, float(width))
        if b <= a:
            continue
        ia, ib = int(a), int(b)
        if ia == ib:
            row[ia] += (b - a) * weight
            continue
        row[ia] += (ia + 1 - a) * weight
        for i in range(ia + 1, ib):
            row[i] += weight
        if ib < width:
            row[ib] += (b - ib) * weight


def rasterize(contours: Sequence[Contour], scale: float, phase: float = 0.0) -> Optional[Mask]:
    """Turn the contours of a glyph into a coverage mask.

    Args:
        contours: Font-unit contours, y up.
        scale: Pixels per font unit.
        phase: Horizontal offset of the pen within its pixel, 0 to 1.

    Returns:
        The mask, or ``None`` for an empty glyph (a space).
    """
    edges = []
    for contour in contours:
        pts = [(x * scale + phase, -y * scale) for x, y in contour]
        for i in range(len(pts)):
            x0, y0 = pts[i - 1]
            x1, y1 = pts[i]
            edges.append((x0, y0, x1, y1))
    if not edges:
        return None
    left = int(math.floor(min(min(e[0], e[2]) for e in edges)))
    right = int(math.ceil(max(max(e[0], e[2]) for e in edges)))
    top = int(math.floor(min(min(e[1], e[3]) for e in edges)))
    bottom = int(math.ceil(max(max(e[1], e[3]) for e in edges)))
    width, height = right - left, bottom - top
    if width <= 0 or height <= 0:
        return None
    out = bytearray(width * height)
    weight = 1.0 / SUBROWS
    for r in range(height):
        row = [0.0] * width
        for s in range(SUBROWS):
            accumulate(row, crossings(edges, top + r + (s + 0.5) * weight), weight, left)
        base = r * width
        for i, v in enumerate(row):
            if v > 0:
                out[base + i] = 255 if v >= 1 else int(v * 255 + 0.5)
    return width, height, left, top, bytes(out)


class Face:
    """A font at work: glyph masks and advances at pixel sizes, cached.

    Args:
        font: The font file.
        size_adjust: Multiplies every size so that the x-height matches the design font.
    """

    def __init__(self, font: Font, size_adjust: float = 1.0) -> None:
        self.font = font
        self.size_adjust = size_adjust
        self._masks: Dict[Tuple[int, float, int], Optional[Mask]] = {}

    def scale(self, px: float) -> float:
        """Pixels per font unit at a nominal size in pixels."""
        return px * self.size_adjust / self.font.units

    def advances(self, text: str, px: float) -> List[float]:
        """Return the advance of every character, in pixels."""
        k = self.scale(px)
        font = self.font
        return [font.advance(font.glyph(c)) * k for c in text]

    def measure(self, text: str, px: float) -> float:
        """Return the width of a line of text, in pixels."""
        return sum(self.advances(text, px))

    def metrics(self, px: float) -> Tuple[float, float]:
        """Return ``(ascent, descent)`` in pixels, both positive."""
        k = self.scale(px)
        return self.font.ascent * k, -self.font.descent * k

    def mask(self, glyph: int, px: float, phase: int) -> Optional[Mask]:
        """Return the mask of a glyph at a size and a quarter-pixel pen phase (0-3)."""
        key = (glyph, px, phase)
        if key not in self._masks:
            self._masks[key] = rasterize(self.font.outline(glyph), self.scale(px), phase / 4.0)
        return self._masks[key]


def _walk(dirs: Sequence[str]) -> Dict[str, str]:
    found: Dict[str, str] = {}
    wanted = {name.lower() for pair in FACE_FILES for name in pair}
    for top in dirs:
        top = os.path.expanduser(top)
        if not os.path.isdir(top):
            continue
        for root, _dirs, files in os.walk(top):
            for name in files:
                low = name.lower()
                if low in wanted and low not in found:
                    found[low] = os.path.join(root, name)
    return found


#: The design font's x-height share of the em (Segoe UI), matched by the size adjustment.
DESIGN_X_HEIGHT = 0.5


def load_faces(regular: str, bold: str) -> Tuple[Face, Face]:
    """Open a regular and a bold font and match their x-height to the design font."""
    faces = []
    for path in (regular, bold):
        font = Font(path)
        share = font.x_height / float(font.units) if font.x_height else DESIGN_X_HEIGHT
        faces.append(Face(font, min(1.0, max(0.85, DESIGN_X_HEIGHT / share))))
    return faces[0], faces[1]


def find_faces(dirs: Sequence[str] = FONT_DIRS) -> Optional[Tuple[Face, Face]]:
    """Find a regular and a bold face with Cyrillic among the system fonts.

    Args:
        dirs: Folders to look in.

    Returns:
        ``(regular, bold)``, or ``None`` when no known face is installed: the interface
        then draws its text with the core X fonts.
    """
    found = _walk(dirs)
    for regular, bold in FACE_FILES:
        r, b = found.get(regular.lower()), found.get(bold.lower())
        if not r:
            continue
        try:
            faces = load_faces(r, b or r)
        except (OSError, FontError, struct.error):
            continue
        if faces[0].font.has("АЯаяЁё×·—") and faces[1].font.has("АЯаяЁё"):
            return faces
    return None
