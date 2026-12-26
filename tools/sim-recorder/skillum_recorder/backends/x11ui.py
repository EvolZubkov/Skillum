"""The recorder windows on Linux X11: the picker, the floating panel and the recording frame.

The same states as on Windows (:mod:`skillum_recorder.backends.winui`), drawn by the
pure-Python canvas of :mod:`skillum_recorder.raster` and shown with ``XPutImage``:

- the **picker** is one override-redirect window over the whole X screen with the screen
  frozen at the moment it opened, dimmed, the highlight and the bar of modes; it takes
  the keyboard while it is open (Esc, 1, 2, 3);
- the **panel** and the **recording frame** are override-redirect windows too, so the
  window manager neither decorates them nor gives them the focus. With a compositing
  manager they use a 32-bit visual: soft corners, the card shadow and the gaps of the
  dashed frame are transparent. Without one the panel is the card itself, square, and
  the frame is a solid line.

X11 has no way to hide a window from ``XGetImage`` (section 6.2 of ``recorder.md``), so:

- the panel stands at a free place outside the target, at the top of the screen, else at
  its bottom, else next to the target. When no place is free, and for a whole-screen
  target, it collapses into the strip at the top edge (state 7);
- the recording frame is drawn outside the target, never inside it; a whole-screen
  target has no frame;
- wherever a window of the recorder still lies over the frame, the capture paints its
  place with the previous frame (:func:`skillum_recorder.backends.x11.cover`).

Text uses a TrueType face of the system (DejaVu Sans on ALT Workstation K), found by
:func:`skillum_recorder.ttf.find_faces`; without one it falls back to the core X fonts,
which are bitmap faces without anti-aliasing.

Module: skillum_recorder.backends.x11ui
"""

from __future__ import annotations

import ctypes
import math
import os
import select
import subprocess
import sys
import time
import traceback
from typing import Any, Callable, Dict, List, Optional, Tuple

from .. import layout as L
from .. import raster as R
from .. import style as S
from .. import ttf
from ..geometry import Trail, crop, free_place, grow as _grow, intersect, keep_on, union, wait_for_image
from ..gui import Controller, Surface
from ..png import bgrx_to_rgb
from ..ui_model import Settings
from . import xlib as X
from .x11 import Connection, X11Backend, pick_list

Rect = Tuple[int, int, int, int]
#: A highlighted target: rectangle, label, window, dashed outline, label corner.
_Target = Tuple[Rect, str, Optional[int], bool, Tuple[float, float]]

#: How long the compositor gets to repaint after a window of the recorder was hidden,
#: before the screen is captured.
SETTLE_S = 0.08
#: How long the picker waits for KWin to fade it out before the first frame is captured.
PICKER_GONE_S = 0.6
#: How often the panel and the frame are raised over windows the user brought up.
RAISE_MS = 1000
#: The pointer over the panel expanded from the strip keeps it open; at most this often.
HOLD_MS = 500

_KEY_ESCAPE = 0xFF1B
_KEY_DIGITS = {0x31: "1", 0x32: "2", 0x33: "3", 0xFFB1: "1", 0xFFB2: "2", 0xFFB3: "3"}


def _ceil(v: float) -> int:
    return int(math.ceil(v - 1e-6))


# -- the display ------------------------------------------------------------------------------


class CoreText:
    """Text with the core X fonts: the fallback when no TrueType face is installed.

    Args:
        dpy: The display.
    """

    _PATTERN = "-misc-fixed-%s-r-%s--%d-*-*-*-*-*-iso10646-1"

    def __init__(self, dpy: Any) -> None:
        self.dpy = dpy
        self._fonts: Dict[Tuple[str, float], Any] = {}

    def font(self, role: str, scale: float) -> Any:
        key = (role, scale)
        if key not in self._fonts:
            spec = S.FONTS[role]
            px = int(round(spec.size * scale))
            weight = "bold" if spec.weight >= 500 else "medium"
            found = None
            for size in (px, px + 1, px - 1, px + 2, px - 2, px + 3):
                for width in ("semicondensed", "normal"):
                    found = X.x11.XLoadQueryFont(self.dpy, (self._PATTERN % (weight, width, size)).encode())
                    if found:
                        break
                if found:
                    break
            if not found:
                found = X.x11.XLoadQueryFont(self.dpy, b"fixed")
            self._fonts[key] = found
        return self._fonts[key]

    @staticmethod
    def chars(text: str) -> Any:
        arr = (X.XChar2b * max(1, len(text)))()
        for i, ch in enumerate(text):
            code = ord(ch) if ord(ch) < 0x10000 else 0x3F
            arr[i].byte1, arr[i].byte2 = code >> 8, code & 0xFF
        return arr

    def measurer(self, scale: float) -> L.Measure:
        def measure(text: str, role: str) -> float:
            font = self.font(role, scale)
            if not text or not font:
                return 0.0
            return X.x11.XTextWidth16(font, self.chars(text), len(text)) / scale

        return measure

    def draw(self, window: int, gc: Any, texts: List[Tuple[Any, str, str, str, float]], ox: int, oy: int,
             depth: int, clip: Optional[Rect] = None) -> None:
        """Draw deferred text calls of a canvas onto a window."""
        if clip is not None:
            r = X.XRectangle(clip[0], clip[1], clip[2], clip[3])
            X.x11.XSetClipRectangles(self.dpy, gc, 0, 0, ctypes.byref(r), 1, 0)
        for rect, text, role, color, scale in texts:
            font = self.font(role, scale)
            if not font or not text:
                continue
            fs = font.contents
            x, y, _w, h = rect
            base = int(round(y + (h - (fs.ascent + fs.descent)) / 2.0 + fs.ascent))
            r, g, b = S.rgb(color)
            pixel = (r << 16) | (g << 8) | b
            if depth == 32:
                pixel |= 0xFF000000
            X.x11.XSetFont(self.dpy, gc, fs.fid)
            X.x11.XSetForeground(self.dpy, gc, pixel)
            X.x11.XDrawString16(self.dpy, window, gc, int(round(x)) - ox, base - oy, self.chars(text), len(text))
        if clip is not None:
            X.x11.XSetClipMask(self.dpy, gc, 0)


class Display:
    """The interface's own connection, visuals, cursors and text.

    Raises:
        OSError: When the display cannot be opened or its pixels are not 32-bit TrueColor.
    """

    def __init__(self) -> None:
        self.conn = Connection()
        self.dpy = self.conn.dpy
        self.root = self.conn.root
        self.screen = X.x11.XDefaultScreen(self.dpy)
        self.depth = X.x11.XDefaultDepth(self.dpy, self.screen)
        self.visual = X.x11.XDefaultVisual(self.dpy, self.screen)
        if self.depth not in (24, 32):
            raise OSError("the X screen has %d-bit colour; the interface needs 24 or 32" % self.depth)
        info = X.XVisualInfo()
        self.argb_visual = None
        self.argb_colormap = 0
        if X.x11.XMatchVisualInfo(self.dpy, self.screen, 32, X.TrueColor, ctypes.byref(info)):
            self.argb_visual = info.visual
            self.argb_colormap = X.x11.XCreateColormap(self.dpy, self.root, info.visual, X.AllocNone)
        self.scale = self.conn.dpr() or 1.0
        faces = ttf.find_faces()
        self.text: Optional[R.TextEngine] = R.TextEngine(*faces) if faces else None
        self.core = CoreText(self.dpy)
        self._cursors: Dict[int, int] = {}
        self._cm = self.conn.atom("_NET_WM_CM_S%d" % self.screen)

    def composited(self) -> bool:
        """Tell whether a compositing manager runs (transparent windows are possible)."""
        return self.argb_visual is not None and bool(X.x11.XGetSelectionOwner(self.dpy, self._cm))

    def measurer(self, scale: float) -> L.Measure:
        return self.text.measurer(scale) if self.text is not None else self.core.measurer(scale)

    def canvas(self, width: int, height: int) -> R.Canvas:
        return R.Canvas(width, height, self.text)

    def cursor(self, shape: int) -> int:
        if shape not in self._cursors:
            self._cursors[shape] = X.x11.XCreateFontCursor(self.dpy, shape)
        return self._cursors[shape]

    def pointer(self) -> Tuple[int, int]:
        root, child = X.Window(), X.Window()
        rx, ry, wx, wy, mask = ctypes.c_int(), ctypes.c_int(), ctypes.c_int(), ctypes.c_int(), ctypes.c_uint()
        X.x11.XQueryPointer(self.dpy, self.root, ctypes.byref(root), ctypes.byref(child), ctypes.byref(rx),
                            ctypes.byref(ry), ctypes.byref(wx), ctypes.byref(wy), ctypes.byref(mask))
        return rx.value, ry.value

    def monitor_at(self, x: int, y: int) -> Rect:
        mons = self.conn.monitors()
        for m in mons:
            if m[0] <= x < m[0] + m[2] and m[1] <= y < m[1] + m[3]:
                return m
        return mons[0]

    def settle(self) -> None:
        """Let the server and the compositor show what was just changed."""
        X.x11.XSync(self.dpy, False)
        time.sleep(SETTLE_S)


_windows: Dict[int, "_XWindow"] = {}
_errors: List[str] = []


class _XWindow:
    """An override-redirect window that shows a canvas.

    Args:
        ui: The display.
        argb: Use the 32-bit visual (transparent pixels; needs a compositor).
        events: Event mask.
    """

    def __init__(self, ui: Display, argb: bool, events: int) -> None:
        self.ui = ui
        self.argb = argb and ui.argb_visual is not None
        attrs = X.XSetWindowAttributes()
        attrs.override_redirect = 1
        attrs.event_mask = events
        attrs.border_pixel = 0
        attrs.background_pixmap = 0
        mask = X.CWOverrideRedirect | X.CWEventMask | X.CWBorderPixel | X.CWBackPixmap
        if self.argb:
            attrs.colormap = ui.argb_colormap
            mask |= X.CWColormap
            depth, visual = 32, ui.argb_visual
        else:
            depth, visual = ui.depth, ui.visual
        self.depth = depth
        self.visual = visual
        self.win = X.x11.XCreateWindow(ui.dpy, ui.root, 0, 0, 1, 1, 0, depth, X.InputOutput, visual, mask,
                                       ctypes.byref(attrs))
        if not self.win:
            raise OSError("XCreateWindow failed")
        pid = (ctypes.c_long * 1)(os.getpid())
        X.x11.XChangeProperty(ui.dpy, self.win, ui.conn.atom("_NET_WM_PID"), X.XA_CARDINAL, 32, X.PropModeReplace,
                              pid, 1)
        name = b"Skillum Recorder"
        X.x11.XChangeProperty(ui.dpy, self.win, ui.conn.atom("WM_NAME"), X.XA_STRING, 8, X.PropModeReplace, name,
                              len(name))
        self.gc = X.x11.XCreateGC(ui.dpy, self.win, 0, None)
        self.geometry: Optional[Rect] = None
        self.visible = False
        self.canvas: Optional[R.Canvas] = None
        self._image: Any = None
        self._image_of: Optional[R.Canvas] = None
        self._raised = 0.0
        self.src = (0, 0)
        _windows[self.win] = self

    def on_event(self, ev: Any) -> None:
        """Handle an event of this window."""
        if ev.type == X.Expose and self.visible:
            e = ev.xexpose
            self.put((e.x, e.y, e.width, e.height))

    def _ximage(self, canvas: R.Canvas) -> Any:
        if self._image_of is not canvas:
            if self._image is not None:
                X.free_image_struct(self._image)
            data = (ctypes.c_char * len(canvas.buf)).from_buffer(canvas.buf)
            self._image = X.x11.XCreateImage(self.ui.dpy, self.visual, self.depth, X.ZPixmap, 0,
                                             ctypes.addressof(data), canvas.width, canvas.height, 32, canvas.width * 4)
            self._keep = data
            self._image_of = canvas
        return self._image

    def show(self, canvas: R.Canvas, rect: Rect, src: Tuple[int, int] = (0, 0)) -> None:
        """Show part of a canvas: ``rect`` on the screen, from ``src`` in the canvas."""
        ui = self.ui
        self.canvas = canvas
        self.src = src
        if rect != self.geometry:
            X.x11.XMoveResizeWindow(ui.dpy, self.win, rect[0], rect[1], max(1, rect[2]), max(1, rect[3]))
            self.geometry = rect
        if not self.visible:
            X.x11.XMapRaised(ui.dpy, self.win)
            self.visible = True
            self._raised = time.monotonic()
        self.put((0, 0, rect[2], rect[3]))

    def put(self, dirty: Rect) -> None:
        """Send a rectangle of the window (window coordinates) to the server."""
        canvas = self.canvas
        if canvas is None or dirty[2] <= 0 or dirty[3] <= 0:
            return
        sx, sy = self.src
        x0, y0 = max(0, dirty[0] + sx), max(0, dirty[1] + sy)
        x1, y1 = min(canvas.width, dirty[0] + dirty[2] + sx), min(canvas.height, dirty[1] + dirty[3] + sy)
        if x1 <= x0 or y1 <= y0:
            return
        X.x11.XPutImage(self.ui.dpy, self.win, self.gc, self._ximage(canvas), x0, y0, x0 - sx, y0 - sy,
                        x1 - x0, y1 - y0)
        if canvas.deferred:
            self.ui.core.draw(self.win, self.gc, canvas.deferred, sx, sy, self.depth, (x0 - sx, y0 - sy, x1 - x0, y1 - y0))

    def raise_now(self, force: bool = False) -> None:
        now = time.monotonic()
        if self.visible and (force or (now - self._raised) * 1000 >= RAISE_MS):
            X.x11.XRaiseWindow(self.ui.dpy, self.win)
            self._raised = now

    def hide(self) -> None:
        if self.visible:
            X.x11.XUnmapWindow(self.ui.dpy, self.win)
            self.visible = False
            self.geometry = None

    def rect(self) -> Optional[Rect]:
        return self.geometry if self.visible else None

    def destroy(self) -> None:
        _windows.pop(self.win, None)
        if self._image is not None:
            X.free_image_struct(self._image)
            self._image = None
        X.x11.XFreeGC(self.ui.dpy, self.gc)
        X.x11.XDestroyWindow(self.ui.dpy, self.win)


# -- the recording frame ----------------------------------------------------------------------


class RecordingFrame:
    """The dashed frame around the target, as four thin windows outside it."""

    def __init__(self, ui: Display) -> None:
        self.ui = ui
        self.sides: List[_XWindow] = []
        self._key: Any = None

    def show(self, rect: Rect, screen: bool) -> None:
        """Draw the frame outside a target rectangle; a whole screen has none (no room outside)."""
        if screen:
            self.hide()
            return
        argb = self.ui.composited()
        key = (rect, argb)
        if key == self._key:
            for side in self.sides:
                side.raise_now()
            return
        if not self.sides or self.sides[0].argb != argb:
            for side in self.sides:
                side.destroy()
            self.sides = [_XWindow(self.ui, argb, X.ExposureMask) for _ in range(4)]
        self._key = key
        scale = self.ui.scale
        width = S.FRAME_WIDTH * scale
        margin = _ceil((S.FRAME_OFFSET + S.FRAME_WIDTH) * scale)
        x, y, w, h = rect
        off = S.FRAME_OFFSET * scale + width / 2.0
        line = (x - off, y - off, w + 2 * off, h + 2 * off)
        parts = [(x - margin, y - margin, w + 2 * margin, margin), (x - margin, y + h, w + 2 * margin, margin),
                 (x - margin, y, margin, h), (x + w, y, margin, h)]
        dash = [d * scale for d in S.FRAME_DASH] if argb else None
        for side, part in zip(self.sides, parts):
            canvas = self.ui.canvas(part[2], part[3])
            canvas.stroke_rect((line[0] - part[0], line[1] - part[1], line[2], line[3]), S.COLORS["error"], width, dash)
            side.show(canvas, part)

    def hide(self) -> None:
        for side in self.sides:
            side.hide()
        self._key = None

    def rects(self) -> List[Rect]:
        return [r for r in (s.rect() for s in self.sides) if r is not None]


# -- the floating panel -----------------------------------------------------------------------


class Panel:
    """The floating panel of states 5-10, or the strip of state 7.

    Args:
        ui: The display.
        settings: Where the dragged position is remembered.
        save: Called after the author dropped the panel at a new place.
        action: Called with the hit id of a clicked button.
        key: Called with ``Escape`` when the panel has the focus.
    """

    _EVENTS = (X.ExposureMask | X.ButtonPressMask | X.ButtonReleaseMask | X.PointerMotionMask
               | X.LeaveWindowMask | X.KeyPressMask)

    def __init__(self, ui: Display, settings: Settings, save: Callable[[Settings], None],
                 action: Callable[[str], None], key: Callable[[str], None]) -> None:
        self.ui = ui
        self.settings = settings
        self._save = save
        self._action = action
        self._keyed = key
        self.window: Optional[_XWindow] = None
        self.tip: Optional[_XWindow] = None
        self.view: Optional[Dict[str, Any]] = None
        self.near: Optional[Rect] = None
        self.hover: Optional[str] = None
        self.pressed: Optional[str] = None
        self.scene: Optional[L.Scene] = None
        self.origin = (0, 0)
        self.crop = (0, 0)
        self._place: Optional[Tuple[int, int]] = None
        self._kept: Optional[Tuple[int, int]] = None
        self._kept_near: Optional[Rect] = None
        self._drag: Optional[Tuple[int, int, int, int]] = None
        self.trail = Trail(time.monotonic)
        self._key: Any = None
        self._focused = False
        self._held = 0.0

    # -- where it stands ----------------------------------------------------------------------

    def _work(self) -> Rect:
        if self.near is not None:
            cx, cy = self.near[0] + self.near[2] // 2, self.near[1] + self.near[3] // 2
        else:
            cx, cy = self.ui.pointer()
        return self.ui.conn.work_area(self.ui.monitor_at(cx, cy))

    def _margin(self) -> float:
        return (S.FRAME_OFFSET + S.FRAME_WIDTH) * self.ui.scale + 2

    def find_place(self, view: Dict[str, Any], near: Optional[Rect]) -> Optional[Tuple[int, int]]:
        """Where the full panel of a view stands beside a target, or ``None`` when nowhere."""
        scale = self.ui.scale
        full = dict(view, strip=False)
        scene = L.panel(self.ui.measurer(scale), full)
        self.near = near
        return free_place((scene.card[0] * scale, scene.card[1] * scale), near, self._work(),
                          S.TOP_OFFSET * scale, self._margin())

    def place(self, scene: L.Scene) -> Tuple[int, int]:
        """Return the centre of the card's top edge on the screen."""
        scale = self.ui.scale
        work = self._work()
        if self.view is not None and self.view.get("strip"):
            return work[0] + work[2] // 2, work[1]
        if self._place is not None:
            return self._place
        card = (scene.card[0] * scale, scene.card[1] * scale)
        if self._kept is not None and self._kept_near == self.near:
            # The content changed (Pause became "Продолжить", a warning came): the panel
            # stays where it stood; a wider card only steps aside along the same row.
            kept = self._beside(self._kept, card, work)
            if kept is not None:
                return kept
        found = self._search(card, work)
        self._kept, self._kept_near = found, self.near
        return found

    def _beside(self, at: Tuple[int, int], card: Tuple[float, float], work: Rect) -> Optional[Tuple[int, int]]:
        """The kept place for a card of a new width, moved sideways off the target if need be."""
        cw, ch = _ceil(card[0]), _ceil(card[1])
        top = at[1]
        keep = _grow(self.near, _ceil(self._margin())) if self.near is not None else None
        options = [at[0]]
        if keep is not None:
            options += sorted((keep[0] + keep[2] + cw // 2 + 1, keep[0] - (cw - cw // 2) - 1),
                              key=lambda cx: abs(cx - at[0]))
        for cx in options:
            rect = (cx - cw // 2, top, cw, ch)
            if rect[0] < work[0] or rect[1] < work[1] or rect[0] + cw > work[0] + work[2] \
                    or rect[1] + ch > work[1] + work[3]:
                continue
            if keep is None or intersect(rect, keep) is None:
                return cx, top
        return None

    def _search(self, card: Tuple[float, float], work: Rect) -> Tuple[int, int]:
        """A new place: the remembered one if it is free, else the first free candidate."""
        scale = self.ui.scale
        saved = self.settings.panel
        if saved:
            rect = (int(saved[0] - card[0] / 2), int(saved[1]), _ceil(card[0]), _ceil(card[1]))
            inside = any(intersect(rect, m) == rect for m in self.ui.conn.monitors())
            keep = _grow(self.near, _ceil(self._margin())) if self.near is not None else None
            if inside and (keep is None or intersect(rect, keep) is None):
                return int(saved[0]), int(saved[1])
        found = free_place(card, self.near, work, S.TOP_OFFSET * scale, self._margin())
        if found is not None:
            return found
        return work[0] + work[2] // 2, work[1] + int(round(S.TOP_OFFSET * scale))

    # -- drawing ------------------------------------------------------------------------------

    def show(self, view: Dict[str, Any], near: Optional[Rect]) -> None:
        self.view, self.near = view, near
        self.render()
        finished = view.get("state") in ("saved", "failed")
        if finished and not self._focused and self.window is not None and self.window.visible:
            X.x11.XSetInputFocus(self.ui.dpy, self.window.win, X.RevertToParent, X.CurrentTime)
        self._focused = finished
        for window in (self.window, self.tip):
            if window is not None:
                window.raise_now()

    def render(self, force: bool = False) -> None:
        if self.view is None:
            return
        ui = self.ui
        scale = ui.scale
        argb = ui.composited()
        scene = L.panel(ui.measurer(scale), self.view, self.hover)
        cx, top = self.place(scene)
        key = (repr(self.view), self.hover, cx, top, argb)
        if key == self._key and self.window is not None and self.window.visible and not force:
            return
        self._key = key
        if self.window is None or self.window.argb != argb:
            for window in (self.window, self.tip):
                if window is not None:
                    window.destroy()
            self.window = _XWindow(ui, argb, self._EVENTS)
            self.tip = None if argb else _XWindow(ui, False, X.ExposureMask)
        canvas = ui.canvas(_ceil(scene.width * scale), _ceil(scene.height * scale))
        if not argb:
            canvas.clear(S.COLORS["card-bg"], 1.0)
        canvas.render(scene, scale)
        x = int(round(cx - scene.card[0] * scale / 2 - scene.anchor[0] * scale))
        y = int(round(top - scene.anchor[1] * scale))
        self.scene, self.origin = scene, (x, y)
        if argb:
            self.crop = (0, 0)
            self.window.show(canvas, (x, y, canvas.width, canvas.height))
            return
        # No compositor: the window is the card itself, square, with a thin border instead
        # of the shadow; the tooltip gets a window of its own.
        ax, ay = int(round(scene.anchor[0] * scale)), int(round(scene.anchor[1] * scale))
        cw, ch = _ceil(scene.card[0] * scale), _ceil(scene.card[1] * scale)
        self.crop = (ax, ay)
        if not self.view.get("strip"):
            canvas.stroke_ring((ax, ay, cw, ch), 0, S.COLORS["disabled-bg"], max(1.0, scale))
        self.window.show(canvas, (x + ax, y + ay, cw, ch), (ax, ay))
        tip = self._tip_rect(scene, scale)
        if tip is not None and self.tip is not None:
            self.tip.show(canvas, (x + tip[0], y + tip[1], tip[2], tip[3]), (tip[0], tip[1]))
        elif self.tip is not None:
            self.tip.hide()

    @staticmethod
    def _tip_rect(scene: L.Scene, scale: float) -> Optional[Rect]:
        boxes = [i for i in scene.items if isinstance(i, L.Box) and i.fill == S.COLORS["tip-bg"]]
        if not boxes:
            return None
        rects = [(int(math.floor(b.rect[0] * scale)), int(math.floor(b.rect[1] * scale)) - _ceil(S.TIP_ARROW * scale),
                  _ceil(b.rect[2] * scale) + 2, _ceil(b.rect[3] * scale) + _ceil(S.TIP_ARROW * scale) + 2)
                 for b in boxes]
        return union(rects)

    def hide(self) -> None:
        for window in (self.window, self.tip):
            if window is not None:
                window.hide()
        self._key = None
        self.hover = None
        self._focused = False
        self._kept = None

    def rects(self) -> List[Rect]:
        return [r for r in (w.rect() if w is not None else None for w in (self.window, self.tip)) if r is not None]

    # -- the pointer --------------------------------------------------------------------------

    def _hit(self, x: int, y: int) -> Optional[L.Hit]:
        if self.scene is None:
            return None
        s = self.ui.scale
        return self.scene.hit((x + self.crop[0]) / s, (y + self.crop[1]) / s)

    def _follow(self, sx: int, sy: int) -> None:
        assert self._drag is not None
        px, py, cx, top = self._drag
        place = (cx + sx - px, top + sy - py)
        if self.scene is not None:
            s = self.ui.scale
            area = self.ui.conn.work_area(self.ui.monitor_at(sx, sy))
            place = keep_on(place[0], place[1], self.scene.card[0] * s, self.scene.card[1] * s, area)
        self._place = place
        self.render()

    def _cursor(self) -> None:
        if self.window is not None:
            clickable = self.hover not in (None, "warning")
            X.x11.XDefineCursor(self.ui.dpy, self.window.win, self.ui.cursor(X.XC_hand2 if clickable else X.XC_left_ptr))

    def on_event(self, ev: Any) -> None:
        kind = ev.type
        if kind == X.Expose:
            assert self.window is not None
            self.window.on_event(ev)
            return
        if kind == X.MotionNotify:
            b = ev.xbutton
            if self._drag is not None:
                self._follow(b.x_root, b.y_root)
                return
            hit = self._hit(b.x, b.y)
            hover = hit.id if hit is not None else None
            if self.view is not None and self.view.get("strippable") and not self.view.get("strip"):
                now = time.monotonic()
                if (now - self._held) * 1000 >= HOLD_MS:
                    self._held = now
                    self._action("strip")
            if hover != self.hover:
                self.hover = hover
                self._cursor()
                self.render()
            return
        if kind == X.LeaveNotify:
            if self.hover is not None and self._drag is None:
                self.hover = None
                self._cursor()
                self.render()
            return
        if kind == X.ButtonPress and ev.xbutton.button == 1:
            b = ev.xbutton
            hit = self._hit(b.x, b.y)
            if hit is not None and hit.id != "warning":
                self.pressed = hit.id
            elif self.view is not None and not self.view.get("strip") and self.scene is not None:
                cx, top = self.place(self.scene)
                self._drag = (b.x_root, b.y_root, cx, top)
                self.trail.start(self.rects())
            return
        if kind == X.ButtonRelease and ev.xbutton.button == 1:
            b = ev.xbutton
            if self._drag is not None:
                self._follow(b.x_root, b.y_root)
                self._drag = None
                self.trail.end()
                self.settings.panel = self._place
                self._save(self.settings)
                return
            hit = self._hit(b.x, b.y)
            pressed, self.pressed = self.pressed, None
            if pressed is not None and hit is not None and hit.id == pressed:
                self._action(pressed)
            return
        if kind == X.KeyPress:
            if X.x11.XkbKeycodeToKeysym(self.ui.dpy, ev.xkey.keycode, 0, 0) == _KEY_ESCAPE:
                self._keyed("Escape")


# -- the picker -------------------------------------------------------------------------------


def dim_table(channel: int, alpha: float) -> bytes:
    """A channel of the backdrop over the frozen screen: ``v -> v * (1 - a) + c * a``."""
    return bytes(int(v * (1 - alpha) + channel * alpha + 0.5) for v in range(256))


class Picker:
    """States 1-4: the frozen, dimmed screen with the bar of modes.

    Args:
        ui: The display.
        controller: Gets the clicks of the bar, the keys and the chosen target.
        backend: Gets the frozen screen, the first source for painting over the panel.
        own_pid: The recorder's process; its windows are not targets.
    """

    _EVENTS = X.ExposureMask | X.ButtonPressMask | X.ButtonReleaseMask | X.PointerMotionMask | X.KeyPressMask

    def __init__(self, ui: Display, controller: Controller, backend: Optional[X11Backend], own_pid: int) -> None:
        self.ui = ui
        self.controller = controller
        self.backend = backend
        self.own_pid = own_pid
        self.window = _XWindow(ui, False, self._EVENTS)
        self.view: Optional[Dict[str, Any]] = None
        self.screen: Rect = (0, 0, 1, 1)
        self.shot = b""
        self.dimmed = b""
        self.back: Optional[R.Canvas] = None
        self.windows: List[Tuple[int, Rect, str, bool]] = []
        self.monitors: List[Rect] = []
        self.bar: Optional[L.Scene] = None
        self.bar_origin = (0, 0)
        self.bar_monitor: Rect = (0, 0, 1, 1)
        self.hover: Optional[str] = None
        self.pressed: Optional[str] = None
        self.swallow = False
        self.target: Optional[_Target] = None
        self.drag: Optional[Tuple[int, int, Rect]] = None
        self._cursor_shape = 0
        self.grabbed = False

    @property
    def visible(self) -> bool:
        return self.window.visible

    # -- opening and closing ------------------------------------------------------------------

    def open(self, view: Dict[str, Any]) -> None:
        """Freeze the screen and show the picker over it."""
        ui = self.ui
        conn = ui.conn
        self.screen = (0, 0, conn.width, conn.height)
        self.shot = conn.grab_bgrx(self.screen)
        if self.backend is not None:
            self.backend.backdrop = (self.screen, bgrx_to_rgb(self.shot))
        backdrop = S.rgb(S.COLORS["backdrop"])
        dimmed = bytearray(self.shot)
        for ch, value in enumerate((backdrop[2], backdrop[1], backdrop[0])):
            dimmed[ch::4] = self.shot[ch::4].translate(dim_table(value, S.BACKDROP_ALPHA))
        self.dimmed = bytes(dimmed)
        self.back = ui.canvas(conn.width, conn.height)
        self.back.buf[:] = self.dimmed
        self.windows = pick_list(conn, self.own_pid)
        self.monitors = conn.monitors()
        cx, cy = ui.pointer()
        self.bar_monitor = ui.monitor_at(cx, cy)
        self.view = None
        self.target = None
        self.drag = None
        self.hover = self.pressed = None
        self.swallow = False
        self.update(view, paint=False)
        self._track(cx, cy, paint=False)
        self._compose(self.screen)
        self.window.show(self.back, self.screen)
        self.grabbed = False
        for _ in range(50):
            if self.keep_keyboard():
                break
            time.sleep(0.01)
        self._set_cursor()

    def keep_keyboard(self) -> bool:
        """Take the keyboard for Esc and the mode digits; ``True`` once it is held.

        Another program may hold the keyboard when the picker opens: KDE keeps it for a
        moment after its "trust this launcher?" question. The grab is therefore tried again
        on every turn of the loop while the picker is up, and until it succeeds the picker
        takes the input focus, which brings the keys to it as soon as that grab ends.
        """
        if self.grabbed or not self.visible:
            return self.grabbed
        ui = self.ui
        if X.x11.XGrabKeyboard(ui.dpy, self.window.win, True, X.GrabModeAsync, X.GrabModeAsync,
                               X.CurrentTime) == X.GrabSuccess:
            self.grabbed = True
        else:
            X.x11.XSetInputFocus(ui.dpy, self.window.win, X.RevertToParent, X.CurrentTime)
        return self.grabbed

    def close(self) -> None:
        """Hide the picker and let the compositor repaint before the next capture."""
        if not self.visible:
            return
        bar = self._bar_rect()
        X.x11.XUngrabKeyboard(self.ui.dpy, X.CurrentTime)
        self.grabbed = False
        self.window.hide()
        self.drag = None
        self.back = None
        self.window.canvas = None
        self.ui.settle()
        if bar is not None:
            self._wait_gone(bar)

    def _wait_gone(self, bar: Rect) -> None:
        """Wait until the place of the bar shows the frozen screen again.

        KWin fades a hidden window out, and on a slow machine the fade outlasts
        :data:`SETTLE_S`: the first frame caught the bar and the dimming. The place of the
        bar is the first to tell, as the whole picker is one window.
        """
        rect = intersect(bar, self.screen)
        if rect is None or len(self.shot) != self.screen[2] * self.screen[3] * 4:
            return
        want = bgrx_to_rgb(crop(self.shot, self.screen[2], rect, 4))
        conn = self.ui.conn

        def grab() -> Optional[bytes]:
            try:
                return bgrx_to_rgb(conn.grab_bgrx(rect))
            except OSError:
                return None

        wait_for_image(grab, want, PICKER_GONE_S, time.monotonic, time.sleep)

    # -- what is drawn ------------------------------------------------------------------------

    def update(self, view: Dict[str, Any], paint: bool = True) -> None:
        """Take a new view of the picker: redraw the bar, and the highlight if the mode changed."""
        mode_changed = (self.view is None or self.view.get("mode") != view.get("mode")
                        or self.view.get("params_open") != view.get("params_open"))
        if self.view is not None and repr(self.view) == repr(view):
            return
        old_bar = self._bar_rect()
        self.view = view
        self._layout_bar()
        self._invalidate(union([r for r in (old_bar, self._bar_rect()) if r is not None]), paint)
        if mode_changed and self.back is not None:
            self._set_target(None, paint)
            cx, cy = self.ui.pointer()
            self._track(cx, cy, paint)
            self._set_cursor()

    def _layout_bar(self) -> None:
        assert self.view is not None
        scale = self.ui.scale
        self.bar = L.pick_bar(self.ui.measurer(scale), self.view, self.hover)
        mon = self.bar_monitor
        x = mon[0] + mon[2] / 2.0 - self.bar.card[0] * scale / 2 - self.bar.anchor[0] * scale
        y = mon[1] + S.TOP_OFFSET * scale - self.bar.anchor[1] * scale
        self.bar_origin = (int(round(x)), int(round(y)))

    def _bar_rect(self) -> Optional[Rect]:
        if self.bar is None:
            return None
        s = self.ui.scale
        return (self.bar_origin[0], self.bar_origin[1], _ceil(self.bar.width * s) + 1, _ceil(self.bar.height * s) + 1)

    def _target_rect(self, target: Optional[_Target]) -> Optional[Rect]:
        if target is None:
            return None
        rect, _label, _w, _dashed, (lx, ly) = target
        s = self.ui.scale
        label = (int(lx) - 2, int(ly) - 2, _ceil(rect[2]) + 4, _ceil((S.TAG_H + 2) * s) + 4)
        return union([_grow(rect, _ceil(S.HIGHLIGHT_WIDTH * s) + 2), label])

    def _set_target(self, target: Optional[_Target], paint: bool = True) -> None:
        if target == self.target:
            return
        rects = [r for r in (self._target_rect(self.target), self._target_rect(target)) if r is not None]
        self.target = target
        if rects:
            self._invalidate(union(rects), paint)

    def _invalidate(self, rect: Optional[Rect], paint: bool = True) -> None:
        if rect is None or not paint or self.back is None:
            return
        dirty = intersect(rect, self.screen)
        if dirty is None:
            return
        self._compose(dirty)
        self.window.put(dirty)

    def _compose(self, dirty: Rect) -> None:
        back = self.back
        assert back is not None
        self._copy(self.dimmed, dirty)
        back.deferred = []
        back.clip(dirty)
        s = self.ui.scale
        target = self.target
        if target is not None:
            rect, label, _w, dashed, (lx, ly) = target
            clear = intersect(rect, dirty)
            if clear is not None:
                self._copy(self.shot, clear)
            lw = S.HIGHLIGHT_WIDTH * s
            line = (rect[0] - lw / 2, rect[1] - lw / 2, rect[2] + lw, rect[3] + lw)
            back.stroke_rect(line, S.COLORS["accent"], lw, [d * s for d in S.FRAME_DASH] if dashed else None)
            back.render(L.target_label(self.ui.measurer(s), label), s, lx, ly)
        if self.bar is not None:
            back.render(self.bar, s, self.bar_origin[0], self.bar_origin[1])
        back.clip(None)

    def _copy(self, source: bytes, rect: Rect) -> None:
        """Copy a rectangle of a whole-screen picture (the frozen or the dimmed screen) back."""
        back = self.back
        assert back is not None
        x, y, w, h = rect
        stride = self.screen[2] * 4
        if x == 0 and w == self.screen[2]:
            back.buf[y * stride:(y + h) * stride] = source[y * stride:(y + h) * stride]
            return
        n = w * 4
        for row in range(y, y + h):
            start = row * stride + x * 4
            back.buf[start:start + n] = source[start:start + n]

    # -- pointing -----------------------------------------------------------------------------

    def _on_bar(self, sx: int, sy: int) -> Tuple[bool, Optional[L.Hit]]:
        if self.bar is None:
            return False, None
        s = self.ui.scale
        bx, by = (sx - self.bar_origin[0]) / s, (sy - self.bar_origin[1]) / s
        inside = any(isinstance(i, L.Box) and i.rect[0] <= bx < i.rect[0] + i.rect[2]
                     and i.rect[1] <= by < i.rect[1] + i.rect[3] for i in self.bar.items)
        return inside, self.bar.hit(bx, by) if inside else None

    def _window_at(self, sx: int, sy: int) -> Optional[Tuple[int, Rect, str]]:
        for handle, rect, title, selectable in self.windows:
            if rect[0] <= sx < rect[0] + rect[2] and rect[1] <= sy < rect[1] + rect[3]:
                return (handle, rect, title) if selectable else None
        return None

    def _monitor_at(self, sx: int, sy: int) -> Optional[Tuple[int, Rect]]:
        for n, rect in enumerate(self.monitors, start=1):
            if rect[0] <= sx < rect[0] + rect[2] and rect[1] <= sy < rect[1] + rect[3]:
                return n, rect
        return None

    def _inside(self, rect: Rect) -> Tuple[float, float]:
        inset = S.HIGHLIGHT_LABEL_INSET * self.ui.scale
        return rect[0] + inset, rect[1] + inset

    def _track(self, sx: int, sy: int, paint: bool = True) -> None:
        mode = self.view["mode"] if self.view else "window"
        s = self.ui.scale
        if self.drag is not None:
            x0, y0, mon = self.drag
            x1 = min(max(sx, mon[0]), mon[0] + mon[2])
            y1 = min(max(sy, mon[1]), mon[1] + mon[3])
            rect = (min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0))
            self._set_target((rect, L.region_label(rect[2], rect[3]), None, True, self._inside(rect))
                             if rect[2] and rect[3] else None, paint)
            return
        if self.view and self.view.get("params_open"):
            self._set_target(None, paint)
            return
        if mode == "window":
            found = self._window_at(sx, sy)
            if found is None:
                self._set_target(None, paint)
                return
            handle, rect, title = found
            visible = intersect(rect, self.screen) or rect
            self._set_target((visible, L.window_label(title, visible[2], visible[3]), handle, False,
                              self._inside(visible)), paint)
        elif mode == "screen":
            found_mon = self._monitor_at(sx, sy)
            if found_mon is None:
                self._set_target(None, paint)
                return
            n, mon = found_mon
            inset = _ceil(S.HIGHLIGHT_WIDTH * s)
            rect = (mon[0] + inset, mon[1] + inset, mon[2] - 2 * inset, mon[3] - 2 * inset)
            work = self.ui.conn.work_area(mon)
            gap = S.SCREEN_LABEL_GAP * s
            self._set_target((rect, L.screen_label(n, mon[2], mon[3]), None, False,
                              (rect[0] + gap, work[1] + work[3] - gap - S.TAG_H * s)), paint)
        else:
            self._set_target(None, paint)

    def _set_hover(self, hover: Optional[str]) -> None:
        if hover != self.hover:
            self.hover = hover
            old = self._bar_rect()
            self._layout_bar()
            self._invalidate(union([r for r in (old, self._bar_rect()) if r is not None]))

    def _set_cursor(self, on_bar_hit: bool = False) -> None:
        if on_bar_hit:
            shape = X.XC_hand2
        elif self.view and self.view["mode"] == "region":
            shape = X.XC_crosshair
        else:
            shape = X.XC_left_ptr
        if shape != self._cursor_shape:
            self._cursor_shape = shape
            X.x11.XDefineCursor(self.ui.dpy, self.window.win, self.ui.cursor(shape))

    def _pick(self, kind: str, rect: Rect, window: Optional[int]) -> None:
        # The picker must be off the screen before the first frame is captured.
        self.close()
        self.controller.picked(kind, rect, window)

    def _release(self, sx: int, sy: int) -> None:
        mode = self.view["mode"] if self.view else "window"
        if self.drag is not None:
            x0, y0, _mon = self.drag
            self.drag = None
            target = self.target
            if target is not None and target[0][2] >= 32 and target[0][3] >= 32:
                found = self._window_at(x0, y0)
                self._pick("region", target[0], found[0] if found else None)
            else:
                self._set_target(None)
            return
        if mode == "window":
            found = self._window_at(sx, sy)
            if found is not None:
                self._pick("window", found[1], found[0])
        elif mode == "screen":
            found_mon = self._monitor_at(sx, sy)
            if found_mon is not None:
                found = self._window_at(sx, sy)
                self._pick("screen", found_mon[1], found[0] if found else None)

    def on_event(self, ev: Any) -> None:
        kind = ev.type
        if kind == X.Expose:
            self.window.on_event(ev)
            return
        if kind == X.MotionNotify:
            b = ev.xbutton
            on_bar, hit = self._on_bar(b.x_root, b.y_root)
            self._set_hover(hit.id if hit is not None else None)
            self._set_cursor(hit is not None)
            if self.drag is not None or not on_bar:
                self._track(b.x_root, b.y_root)
            return
        if kind == X.ButtonPress and ev.xbutton.button == 1:
            b = ev.xbutton
            on_bar, hit = self._on_bar(b.x_root, b.y_root)
            if on_bar:
                self.pressed = hit.id if hit is not None else None
                return
            if self.controller.dismiss_params():
                self.swallow = True
                return
            if self.view and self.view["mode"] == "region":
                self.drag = (b.x_root, b.y_root, self.ui.monitor_at(b.x_root, b.y_root))
                self._track(b.x_root, b.y_root)
            return
        if kind == X.ButtonRelease and ev.xbutton.button == 1:
            b = ev.xbutton
            if self.pressed is not None:
                pressed, self.pressed = self.pressed, None
                _on, hit = self._on_bar(b.x_root, b.y_root)
                if hit is not None and hit.id == pressed:
                    self.controller.action(pressed)
                return
            if self.swallow:
                self.swallow = False
                return
            on_bar, _hit = self._on_bar(b.x_root, b.y_root)
            if self.drag is not None:
                self._track(b.x_root, b.y_root)
            if self.drag is not None or not on_bar:
                self._release(b.x_root, b.y_root)
            return
        if kind == X.KeyPress:
            code = ev.xkey.keycode
            syms = [X.x11.XkbKeycodeToKeysym(self.ui.dpy, code, 0, level) for level in (0, 1)]
            if _KEY_ESCAPE in syms:
                if self.drag is not None:
                    self.drag = None
                    self._set_target(None)
                    return
                self.controller.key("Escape")
                return
            for sym in syms:
                if sym in _KEY_DIGITS:
                    self.controller.key(_KEY_DIGITS[sym])
                    return


# -- the surface ------------------------------------------------------------------------------


class X11Surface(Surface):
    """The X11 implementation of :class:`skillum_recorder.gui.Surface`.

    Args:
        ui: The display.
        settings: Remembered choices (the panel position is kept there).
        save: Writes the settings.
        backend: The capture layer: it gets the frozen screen and the places to paint over.
        own_pid: The recorder's process id.
    """

    def __init__(self, ui: Display, settings: Settings, save: Callable[[Settings], None],
                 backend: Optional[X11Backend], own_pid: int) -> None:
        self.ui = ui
        self.settings = settings
        self.save = save
        self.backend = backend
        self.own_pid = own_pid
        self.controller: Optional[Controller] = None
        self.picker: Optional[Picker] = None
        self.panel: Optional[Panel] = None
        self.frame = RecordingFrame(ui)
        self.running = True
        if backend is not None:
            backend.holes = self.holes

    def attach(self, controller: Controller) -> None:
        self.controller = controller
        self.picker = Picker(self.ui, controller, self.backend, self.own_pid)
        self.panel = Panel(self.ui, self.settings, self.save, controller.action, controller.key)

    def holes(self) -> List[Rect]:
        """The places the capture paints over: every visible window of the recorder."""
        rects = self.frame.rects()
        if self.panel is not None:
            rects += self.panel.rects()
        return rects

    def show_picker(self, view: Dict[str, Any]) -> None:
        assert self.picker is not None
        if self.picker.visible:
            self.picker.update(view)
            return
        if self.holes():
            # The panel and the frame were just hidden: they must not be in the frozen screen.
            self.panel.hide() if self.panel is not None else None
            self.frame.hide()
            self.ui.settle()
        self.picker.open(view)

    def hide_picker(self) -> None:
        if self.picker is not None and self.picker.visible:
            self.picker.close()

    def show_panel(self, view: Dict[str, Any], near: Optional[Rect]) -> None:
        assert self.panel is not None
        self.panel.show(view, near)

    def hide_panel(self) -> None:
        if self.panel is not None:
            self.panel.hide()

    def show_frame(self, rect: Rect, screen: bool) -> None:
        self.frame.show(rect, screen)

    def hide_frame(self) -> None:
        self.frame.hide()

    def own_rects(self) -> List[Rect]:
        rects = self.holes()
        if self.panel is not None:
            rects += self.panel.trail.rects()
        if self.picker is not None and self.picker.visible:
            rects.append(self.picker.screen)
        return rects

    def crowded(self, rect: Rect, view: Dict[str, Any]) -> bool:
        assert self.panel is not None
        return self.panel.find_place(view, rect) is None

    def reveal(self, path: str, select: bool) -> None:
        target = os.path.abspath(path)
        try:
            if select:
                result = subprocess.run(
                    ["dbus-send", "--session", "--dest=org.freedesktop.FileManager1", "--type=method_call",
                     "/org/freedesktop/FileManager1", "org.freedesktop.FileManager1.ShowItems",
                     "array:string:file://" + target, "string:"],
                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5)
                if result.returncode == 0:
                    return
                target = os.path.dirname(target)
            subprocess.Popen(["xdg-open", target], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (OSError, subprocess.SubprocessError):
            pass

    def quit(self) -> None:
        self.running = False


def _dispatch(ev: Any) -> None:
    window = ev.xany.window
    target = _owners.get(window)
    if target is None:
        own = _windows.get(window)
        if own is not None:
            own.on_event(ev)
        return
    try:
        target.on_event(ev)
    except Exception:  # noqa: BLE001 - one broken event must not end the recording
        _errors.append(traceback.format_exc())
        sys.stderr.write(_errors[-1])


#: Window id -> the object whose ``on_event`` handles its input.
_owners: Dict[int, Any] = {}


def _route(surface: X11Surface) -> None:
    _owners.clear()
    if surface.picker is not None:
        _owners[surface.picker.window.win] = surface.picker
    if surface.panel is not None and surface.panel.window is not None:
        _owners[surface.panel.window.win] = surface.panel


def run(controller_factory: Callable[[Surface], Controller], settings: Settings, save: Callable[[Settings], None],
        poll_ms: int, backend: Optional[X11Backend] = None) -> Controller:
    """Run the interface until "Закрыть" or "Отмена".

    Args:
        controller_factory: Builds the controller for the surface.
        settings: Remembered choices.
        save: Writes the settings.
        poll_ms: Period of the poll.
        backend: The capture layer (it paints the recorder's windows over in frames).

    Returns:
        The controller, for its result.
    """
    ui = Display()
    surface = X11Surface(ui, settings, save, backend, os.getpid())
    controller = controller_factory(surface)
    surface.attach(controller)
    controller.start()
    fd = X.x11.XConnectionNumber(ui.dpy)
    raw = X.XEvent()
    ev = X.XUiEvent.from_buffer(raw)
    next_tick = time.monotonic() + poll_ms / 1000.0
    try:
        while surface.running:
            X.x11.XFlush(ui.dpy)
            timeout = max(0.0, next_tick - time.monotonic())
            if not X.x11.XPending(ui.dpy):
                select.select([fd], [], [], timeout)
            batch = []
            while X.x11.XPending(ui.dpy):
                X.x11.XNextEvent(ui.dpy, ctypes.byref(raw))
                batch.append(X.XUiEvent.from_buffer_copy(ev))
            _route(surface)
            for i, item in enumerate(batch):
                nxt = batch[i + 1] if i + 1 < len(batch) else None
                if (item.type == X.MotionNotify and nxt is not None and nxt.type == X.MotionNotify
                        and nxt.xany.window == item.xany.window):
                    continue  # only the last of a run of moves matters
                _dispatch(item)
                _route(surface)
                if not surface.running:
                    break
            if surface.running and time.monotonic() >= next_tick:
                next_tick = time.monotonic() + poll_ms / 1000.0
                if surface.picker is not None:
                    surface.picker.keep_keyboard()
                try:
                    controller.tick()
                except Exception:  # noqa: BLE001 - report and go on, as on Windows
                    _errors.append(traceback.format_exc())
                    sys.stderr.write(_errors[-1])
    finally:
        controller.wait_build()
        surface.hide_picker()
        for window in list(_windows.values()):
            window.destroy()
        X.x11.XSync(ui.dpy, False)
        ui.conn.close()
    return controller
