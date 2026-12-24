"""Drawing the recorder windows on Windows with GDI+ (``gdiplus.dll``, part of every Windows).

A :class:`Canvas` is a 32-bit premultiplied ARGB bitmap in a DIB section: GDI+ draws
antialiased rounded shapes and text into it, and the window code either copies it to a
window or hands it to ``UpdateLayeredWindow`` for a window with soft corners and a
shadow. :func:`measure` gives :mod:`skillum_recorder.layout` the text widths.

Module: skillum_recorder.backends.gdiplus
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
from typing import Any, Dict, Optional, Sequence, Tuple

from .. import layout as L
from .. import style as S
from . import win32api as w

gp = ctypes.WinDLL("gdiplus")

PixelFormat32bppPARGB = 0xE200B
PixelFormat32bppRGB = 0x22009
UnitPixel = 2
SmoothingModeAntiAlias = 4
PixelOffsetModeHalf = 4
TextRenderingHintAntiAliasGridFit = 3
InterpolationModeNearest = 5
DashStyleCustom = 5
StringAlignmentCenter = 1
FLAGS = 0x800 | 0x1000 | 0x4000  # MeasureTrailingSpaces | NoWrap | NoClip

P = ctypes.c_void_p
PP = ctypes.POINTER(ctypes.c_void_p)
F = ctypes.c_float
I = ctypes.c_int


class RectF(ctypes.Structure):
    _fields_ = [("x", F), ("y", F), ("w", F), ("h", F)]


class PointF(ctypes.Structure):
    _fields_ = [("x", F), ("y", F)]


class StartupInput(ctypes.Structure):
    _fields_ = [("version", ctypes.c_uint32), ("callback", P), ("no_thread", wintypes.BOOL), ("no_codecs", wintypes.BOOL)]


def _declare(name: str, *args) -> None:
    fn = getattr(gp, name)
    fn.restype = ctypes.c_int
    fn.argtypes = list(args)


_declare("GdiplusStartup", ctypes.POINTER(ctypes.c_size_t), ctypes.POINTER(StartupInput), P)
_declare("GdipCreateBitmapFromScan0", I, I, I, I, P, PP)
_declare("GdipGetImageGraphicsContext", P, PP)
_declare("GdipDeleteGraphics", P)
_declare("GdipDisposeImage", P)
_declare("GdipSetSmoothingMode", P, I)
_declare("GdipSetPixelOffsetMode", P, I)
_declare("GdipSetTextRenderingHint", P, I)
_declare("GdipSetInterpolationMode", P, I)
_declare("GdipGraphicsClear", P, ctypes.c_uint32)
_declare("GdipCreateSolidFill", ctypes.c_uint32, PP)
_declare("GdipDeleteBrush", P)
_declare("GdipCreatePen1", ctypes.c_uint32, F, I, PP)
_declare("GdipDeletePen", P)
_declare("GdipSetPenDashStyle", P, I)
_declare("GdipSetPenDashArray", P, ctypes.POINTER(F), I)
_declare("GdipCreatePath", I, PP)
_declare("GdipDeletePath", P)
_declare("GdipAddPathArc", P, F, F, F, F, F, F)
_declare("GdipAddPathPolygon", P, ctypes.POINTER(PointF), I)
_declare("GdipClosePathFigure", P)
_declare("GdipFillPath", P, P, P)
_declare("GdipDrawPath", P, P, P)
_declare("GdipFillRectangle", P, P, F, F, F, F)
_declare("GdipDrawRectangle", P, P, F, F, F, F)
_declare("GdipCreateFontFamilyFromName", wintypes.LPCWSTR, P, PP)
_declare("GdipDeleteFontFamily", P)
_declare("GdipCreateFont", P, F, I, I, PP)
_declare("GdipDeleteFont", P)
_declare("GdipStringFormatGetGenericTypographic", PP)
_declare("GdipCloneStringFormat", P, PP)
_declare("GdipSetStringFormatFlags", P, I)
_declare("GdipSetStringFormatLineAlign", P, I)
_declare("GdipDeleteStringFormat", P)
_declare("GdipMeasureString", P, wintypes.LPCWSTR, I, P, ctypes.POINTER(RectF), P, ctypes.POINTER(RectF), ctypes.POINTER(I), ctypes.POINTER(I))
_declare("GdipDrawString", P, wintypes.LPCWSTR, I, P, ctypes.POINTER(RectF), P, P)
_declare("GdipDrawImageRectI", P, P, I, I, I, I)
_declare("GdipSetClipRectI", P, I, I, I, I, I)
_declare("GdipResetClip", P)
_declare("GdipFlush", P, I)

_token = ctypes.c_size_t()
_inp = StartupInput(1, None, False, False)
if gp.GdiplusStartup(ctypes.byref(_token), ctypes.byref(_inp), None) != 0:  # pragma: no cover
    raise OSError("GdiplusStartup failed")


def _check(status: int, what: str) -> None:
    if status != 0:
        raise OSError("%s failed: GDI+ status %d" % (what, status))


def argb(color: str, alpha: float = 1.0) -> int:
    """Turn ``#RRGGBB`` and an opacity into a GDI+ ARGB value."""
    r, g, b = S.rgb(color)
    return (int(round(alpha * 255)) << 24) | (r << 16) | (g << 8) | b


class _Fonts:
    """GDI+ fonts by role and scale.

    Weights 500 and 600 use the Semibold face: Segoe UI has no medium face, and the
    browser draws weight 500 with Semibold too (the widths of the wireframe match it).
    """

    def __init__(self) -> None:
        self._families: Dict[str, Any] = {}
        self._fonts: Dict[Tuple[str, float], Any] = {}
        fmt = P()
        _check(gp.GdipStringFormatGetGenericTypographic(ctypes.byref(fmt)), "GenericTypographic")
        self.format = P()
        _check(gp.GdipCloneStringFormat(fmt, ctypes.byref(self.format)), "CloneStringFormat")
        gp.GdipSetStringFormatFlags(self.format, FLAGS)
        gp.GdipSetStringFormatLineAlign(self.format, StringAlignmentCenter)

    def _family(self, name: str) -> Any:
        if name not in self._families:
            family = P()
            if gp.GdipCreateFontFamilyFromName(name, None, ctypes.byref(family)) != 0:
                _check(gp.GdipCreateFontFamilyFromName(S.FONT_FAMILY, None, ctypes.byref(family)), "FontFamily")
            self._families[name] = family
        return self._families[name]

    def font(self, role: str, scale: float) -> Any:
        key = (role, scale)
        if key not in self._fonts:
            spec = S.FONTS[role]
            name = S.FONT_FAMILY + (" Semibold" if spec.weight >= 500 else "")
            font = P()
            _check(gp.GdipCreateFont(self._family(name), spec.size * scale, 0, UnitPixel, ctypes.byref(font)), "CreateFont")
            self._fonts[key] = font
        return self._fonts[key]


_fonts: Optional[_Fonts] = None


def fonts() -> _Fonts:
    """Return the shared font cache."""
    global _fonts
    if _fonts is None:
        _fonts = _Fonts()
    return _fonts


class Canvas:
    """A premultiplied ARGB bitmap GDI+ draws into.

    Args:
        width: Width in physical pixels.
        height: Height in physical pixels.
    """

    def __init__(self, width: int, height: int) -> None:
        self.width, self.height = max(1, width), max(1, height)
        self.screen = w.user32.GetDC(None)
        self.dc = w.gdi32.CreateCompatibleDC(self.screen)
        info = w.BITMAPINFO()
        h = info.bmiHeader
        h.biSize = ctypes.sizeof(w.BITMAPINFOHEADER)
        h.biWidth, h.biHeight = self.width, -self.height
        h.biPlanes, h.biBitCount, h.biCompression = 1, 32, w.BI_RGB
        self.bits = ctypes.c_void_p()
        self.bitmap = w.gdi32.CreateDIBSection(self.dc, ctypes.byref(info), w.DIB_RGB_COLORS, ctypes.byref(self.bits), None, 0)
        if not self.bitmap:
            raise OSError("CreateDIBSection failed for %dx%d" % (self.width, self.height))
        self._old = w.gdi32.SelectObject(self.dc, self.bitmap)
        self.image = P()
        _check(gp.GdipCreateBitmapFromScan0(self.width, self.height, self.width * 4, PixelFormat32bppPARGB,
                                            self.bits, ctypes.byref(self.image)), "CreateBitmapFromScan0")
        self.g = P()
        _check(gp.GdipGetImageGraphicsContext(self.image, ctypes.byref(self.g)), "GetImageGraphicsContext")
        gp.GdipSetSmoothingMode(self.g, SmoothingModeAntiAlias)
        gp.GdipSetPixelOffsetMode(self.g, PixelOffsetModeHalf)
        gp.GdipSetTextRenderingHint(self.g, TextRenderingHintAntiAliasGridFit)
        gp.GdipSetInterpolationMode(self.g, InterpolationModeNearest)

    def close(self) -> None:
        """Release GDI+ and GDI objects."""
        if self.g:
            gp.GdipDeleteGraphics(self.g)
            self.g = None
        if self.image:
            gp.GdipDisposeImage(self.image)
            self.image = None
        if self.bitmap:
            w.gdi32.SelectObject(self.dc, self._old)
            w.gdi32.DeleteObject(self.bitmap)
            self.bitmap = None
        if self.dc:
            w.gdi32.DeleteDC(self.dc)
            self.dc = None
        if self.screen:
            w.user32.ReleaseDC(None, self.screen)
            self.screen = None

    def clip(self, rect: Sequence[int]) -> None:
        """Limit drawing to a rectangle until :meth:`unclip`."""
        gp.GdipSetClipRectI(self.g, int(rect[0]), int(rect[1]), int(rect[2]), int(rect[3]), 0)

    def unclip(self) -> None:
        """Draw on the whole canvas again."""
        gp.GdipResetClip(self.g)

    def flush(self) -> None:
        """Finish GDI+ drawing before GDI reads or writes the same bitmap."""
        gp.GdipFlush(self.g, 1)

    def pixels(self) -> bytes:
        """Return the BGRA pixels, rows top to bottom (for tests and comparison pictures)."""
        return ctypes.string_at(self.bits, self.width * self.height * 4)

    # -- primitives -------------------------------------------------------------------------

    def clear(self, color: str = "#000000", alpha: float = 0.0) -> None:
        gp.GdipGraphicsClear(self.g, argb(color, alpha))

    def image_bgrx(self, data: bytes, width: int, height: int, x: int = 0, y: int = 0) -> None:
        """Draw a captured screen image (BGRX rows) at a position."""
        buf = ctypes.create_string_buffer(data, len(data))
        img = P()
        _check(gp.GdipCreateBitmapFromScan0(width, height, width * 4, PixelFormat32bppRGB, buf, ctypes.byref(img)), "screen bitmap")
        try:
            gp.GdipDrawImageRectI(self.g, img, x, y, width, height)
        finally:
            gp.GdipDisposeImage(img)

    def fill_rect(self, rect: Sequence[float], color: str, alpha: float = 1.0) -> None:
        brush = P()
        gp.GdipCreateSolidFill(argb(color, alpha), ctypes.byref(brush))
        try:
            gp.GdipFillRectangle(self.g, brush, *[F(v) for v in rect])
        finally:
            gp.GdipDeleteBrush(brush)

    def _rounded(self, rect: Sequence[float], radius: float) -> Any:
        x, y, rw, rh = rect
        r = min(radius, rw / 2, rh / 2)
        path = P()
        gp.GdipCreatePath(0, ctypes.byref(path))
        if r <= 0:
            pts = (PointF * 4)(PointF(x, y), PointF(x + rw, y), PointF(x + rw, y + rh), PointF(x, y + rh))
            gp.GdipAddPathPolygon(path, pts, 4)
        else:
            d = 2 * r
            gp.GdipAddPathArc(path, x, y, d, d, 180, 90)
            gp.GdipAddPathArc(path, x + rw - d, y, d, d, 270, 90)
            gp.GdipAddPathArc(path, x + rw - d, y + rh - d, d, d, 0, 90)
            gp.GdipAddPathArc(path, x, y + rh - d, d, d, 90, 90)
            gp.GdipClosePathFigure(path)
        return path

    def fill_round(self, rect: Sequence[float], radius: float, color: str, alpha: float = 1.0) -> None:
        path = self._rounded(rect, radius)
        brush = P()
        gp.GdipCreateSolidFill(argb(color, alpha), ctypes.byref(brush))
        try:
            gp.GdipFillPath(self.g, brush, path)
        finally:
            gp.GdipDeleteBrush(brush)
            gp.GdipDeletePath(path)

    def stroke_round(self, rect: Sequence[float], radius: float, color: str, width: float,
                     dash: Optional[Sequence[float]] = None) -> None:
        """Stroke a rectangle; the pen is centred on the rectangle's edge."""
        path = self._rounded(rect, radius)
        pen = P()
        gp.GdipCreatePen1(argb(color), F(width), UnitPixel, ctypes.byref(pen))
        try:
            if dash:
                gp.GdipSetPenDashStyle(pen, DashStyleCustom)
                arr = (F * len(dash))(*[d / width for d in dash])
                gp.GdipSetPenDashArray(pen, arr, len(dash))
            gp.GdipDrawPath(self.g, pen, path)
        finally:
            gp.GdipDeletePen(pen)
            gp.GdipDeletePath(path)

    def diamond(self, rect: Sequence[float], color: str) -> None:
        x, y, rw, rh = rect
        cx, cy, r = x + rw / 2, y + rh / 2, rw / 2 * 1.41421356
        pts = (PointF * 4)(PointF(cx, cy - r), PointF(cx + r, cy), PointF(cx, cy + r), PointF(cx - r, cy))
        path = P()
        gp.GdipCreatePath(0, ctypes.byref(path))
        gp.GdipAddPathPolygon(path, pts, 4)
        brush = P()
        gp.GdipCreateSolidFill(argb(color), ctypes.byref(brush))
        try:
            gp.GdipFillPath(self.g, brush, path)
        finally:
            gp.GdipDeleteBrush(brush)
            gp.GdipDeletePath(path)

    def text(self, rect: Sequence[float], text: str, role: str, color: str, scale: float) -> None:
        brush = P()
        gp.GdipCreateSolidFill(argb(color), ctypes.byref(brush))
        x, y, tw, th = rect
        box = RectF(x, y, tw + 4 * scale, th)
        try:
            gp.GdipDrawString(self.g, text, len(text), fonts().font(role, scale), ctypes.byref(box), fonts().format, brush)
        finally:
            gp.GdipDeleteBrush(brush)

    # -- scenes -----------------------------------------------------------------------------

    def shadow(self, rect: Sequence[float], radius: float, scale: float) -> None:
        """The card shadow: each layer is a few widening rounded rectangles of low opacity."""
        x, y, rw, rh = rect
        for dy, blur, alpha in S.CARD_SHADOW:
            steps = max(1, int(round(blur * scale)))
            for i in range(steps, 0, -1):
                grow = i / 2.0
                self.fill_round((x - grow, y + dy * scale - grow, rw + 2 * grow, rh + 2 * grow),
                                radius + grow, S.COLORS["backdrop"], alpha / steps)

    def render(self, scene: L.Scene, scale: float, ox: float = 0, oy: float = 0) -> None:
        """Draw a layout scene with its top-left corner at ``(ox, oy)`` physical pixels."""
        for item in scene.items:
            x, y, iw, ih = item.rect
            rect = (ox + x * scale, oy + y * scale, iw * scale, ih * scale)
            if isinstance(item, L.Text):
                self.text(rect, item.text, item.font, item.color, scale)
                continue
            if item.diamond:
                self.diamond(rect, item.fill)
                continue
            if item.shadow:
                self.shadow(rect, item.radius * scale, scale)
            if item.fill:
                self.fill_round(rect, item.radius * scale, item.fill)
            if item.border:
                color, bw = item.border
                half = bw * scale / 2
                inner = (rect[0] + half, rect[1] + half, rect[2] - 2 * half, rect[3] - 2 * half)
                self.stroke_round(inner, item.radius * scale - half, color, bw * scale)


_measure_canvas: Optional[Canvas] = None


def measurer(scale: float) -> L.Measure:
    """Return a measure function for a display scale: widths in CSS pixels."""

    def measure(text: str, role: str) -> float:
        global _measure_canvas
        if _measure_canvas is None:
            _measure_canvas = Canvas(1, 1)
        if not text:
            return 0.0
        box, layout = RectF(), RectF(0, 0, 100000, 1000)
        chars, lines = I(), I()
        gp.GdipMeasureString(_measure_canvas.g, text, len(text), fonts().font(role, scale), ctypes.byref(layout),
                             fonts().format, ctypes.byref(box), ctypes.byref(chars), ctypes.byref(lines))
        return box.w / scale

    return measure
