"""The recorder windows on Windows: the picker, the floating panel and the recording frame.

Three kinds of windows implement :class:`skillum_recorder.gui.Surface`:

- the **picker** (states 1-4) is one ordinary window over all monitors. It shows the
  screen frozen at the moment it opened, dimmed with the backdrop colour of the design
  system, except the window, region or monitor under the pointer. The bar of modes is
  drawn into the same window, so there is one input path and no order of windows to keep.
  The window under the pointer comes from the list of windows read when the picker
  opened (subsection 6.1 of ``recorder.md``): the live screen has the picker on top;
- the **panel** (states 5-10) and the **recording frame** are layered windows drawn with
  ``UpdateLayeredWindow``: soft corners and the card shadow need per-pixel alpha. Both are
  marked ``WDA_EXCLUDEFROMCAPTURE``, so no frame of the recording contains them; the
  frame is also click-through. The panel never takes the focus from the information
  system (``WS_EX_NOACTIVATE``) and can be dragged by its empty space; the place is kept
  in the settings. Only in states 9 and 10, when nothing is recorded any more, it takes
  the keyboard focus once, so that Esc means "Закрыть".

All windows live on the main thread with one message loop; a timer drives
:meth:`skillum_recorder.gui.Controller.tick`. Shapes come from
:mod:`skillum_recorder.layout`, pixels from :mod:`skillum_recorder.backends.gdiplus`.

Module: skillum_recorder.backends.winui
"""

from __future__ import annotations

import ctypes
import math
import os
import subprocess
import sys
import time
import traceback
from ctypes import wintypes
from typing import Any, Callable, Dict, List, Optional, Tuple

from .. import layout as L
from .. import style as S
from ..geometry import Trail, intersect, keep_on, union
from ..gui import Controller, Surface
from ..ui_model import Settings
from . import gdiplus as G
from . import win32 as W
from . import win32api as w

Rect = Tuple[int, int, int, int]
#: A highlighted target: its rectangle, the label, the window, a dashed outline (a region
#: being drawn) and where the label's top-left corner goes, all in screen pixels.
_Target = Tuple[Rect, str, Optional[int], bool, Tuple[float, float]]

_CLASS = "SkillumRecorderWindow"
_windows: Dict[int, "_Window"] = {}
_errors: List[str] = []


def _wndproc(hwnd: int, msg: int, wparam: int, lparam: int) -> int:
    window = _windows.get(hwnd)
    if window is not None:
        try:
            result = window.on_message(msg, wparam, lparam)
        except Exception:  # noqa: BLE001 - an exception must not cross the window procedure
            _errors.append(traceback.format_exc())
            sys.stderr.write(_errors[-1])
            result = None
        if result is not None:
            return result
    return w.user32.DefWindowProcW(hwnd, msg, wparam, lparam)


_PROC = w.WNDPROC(_wndproc)
_registered = False


def _register() -> None:
    global _registered
    if _registered:
        return
    wc = w.WNDCLASSEXW()
    wc.cbSize = ctypes.sizeof(wc)
    wc.lpfnWndProc = _PROC
    wc.hInstance = w.kernel32.GetModuleHandleW(None)
    wc.hCursor = w.user32.LoadCursorW(None, ctypes.c_void_p(w.IDC_ARROW))
    wc.lpszClassName = _CLASS
    if not w.user32.RegisterClassExW(ctypes.byref(wc)):
        raise OSError("RegisterClassExW failed: %d" % ctypes.get_last_error())
    _registered = True


def _cursor(kind: int) -> Any:
    return w.user32.LoadCursorW(None, ctypes.c_void_p(kind))


def _xy(lparam: int) -> Tuple[int, int]:
    return ctypes.c_short(lparam & 0xFFFF).value, ctypes.c_short((lparam >> 16) & 0xFFFF).value


def _ceil(v: float) -> int:
    return int(math.ceil(v - 1e-6))


def _grow(rect: Rect, by: int) -> Rect:
    return (rect[0] - by, rect[1] - by, rect[2] + 2 * by, rect[3] + 2 * by)


class _Window:
    """A top-level window of the recorder's class.

    Args:
        exstyle: Extended style.
        style: Style.
        parent: ``HWND_MESSAGE`` for a window that only receives messages.
    """

    def __init__(self, exstyle: int, style: int = w.WS_POPUP, parent: Any = None) -> None:
        _register()
        self.hwnd = w.user32.CreateWindowExW(exstyle, _CLASS, "Skillum Recorder", style, 0, 0, 1, 1, parent, None,
                                             w.kernel32.GetModuleHandleW(None), None)
        if not self.hwnd:
            raise OSError("CreateWindowExW failed: %d" % ctypes.get_last_error())
        _windows[self.hwnd] = self
        self.visible = False
        self.excluded = False

    def exclude_from_capture(self) -> bool:
        """Hide the window from every way of capturing the screen (Windows 10 2004+)."""
        if w.HAS_DISPLAY_AFFINITY:
            self.excluded = bool(w.user32.SetWindowDisplayAffinity(self.hwnd, w.WDA_EXCLUDEFROMCAPTURE))
        return self.excluded

    def on_message(self, msg: int, wparam: int, lparam: int) -> Optional[int]:
        """Handle a message; ``None`` passes it to ``DefWindowProcW``."""
        if msg == w.WM_DPICHANGED:
            return 0  # the windows place and size themselves in physical pixels
        return None

    def hide(self) -> None:
        if self.visible:
            w.user32.ShowWindow(self.hwnd, w.SW_HIDE)
            self.visible = False

    def rect(self) -> Optional[Rect]:
        """Return the window's screen rectangle while it is visible."""
        if not self.visible:
            return None
        r = wintypes.RECT()
        w.user32.GetWindowRect(self.hwnd, ctypes.byref(r))
        return (r.left, r.top, r.right - r.left, r.bottom - r.top)

    def destroy(self) -> None:
        _windows.pop(self.hwnd, None)
        w.user32.DestroyWindow(self.hwnd)


class _Layered(_Window):
    """A window that shows a canvas with per-pixel alpha."""

    def present(self, canvas: G.Canvas, x: int, y: int) -> None:
        canvas.flush()
        blend = w.BLENDFUNCTION(w.AC_SRC_OVER, 0, 255, w.AC_SRC_ALPHA)
        w.user32.UpdateLayeredWindow(self.hwnd, None, ctypes.byref(wintypes.POINT(x, y)),
                                     ctypes.byref(wintypes.SIZE(canvas.width, canvas.height)), canvas.dc,
                                     ctypes.byref(wintypes.POINT(0, 0)), 0, ctypes.byref(blend), w.ULW_ALPHA)
        if not self.visible:
            w.user32.ShowWindow(self.hwnd, w.SW_SHOWNA)
            self.visible = True
        w.user32.SetWindowPos(self.hwnd, w.HWND_TOPMOST, 0, 0, 0, 0, w.SWP_NOMOVE | w.SWP_NOSIZE | w.SWP_NOACTIVATE)


# -- the recording frame ----------------------------------------------------------------------


class RecordingFrame(_Layered):
    """The dashed frame around the target; click-through and hidden from capture."""

    def __init__(self) -> None:
        super().__init__(w.WS_EX_LAYERED | w.WS_EX_TRANSPARENT | w.WS_EX_TOOLWINDOW | w.WS_EX_TOPMOST | w.WS_EX_NOACTIVATE)
        self.exclude_from_capture()
        self._key: Any = None
        self._canvas: Optional[G.Canvas] = None

    def show(self, rect: Rect, screen: bool) -> None:
        """Draw the frame around a target rectangle (inside the edge of a whole screen)."""
        key = (rect, screen)
        if key == self._key and self.visible:
            return
        scale = W.rect_dpr(rect)
        width = S.FRAME_WIDTH * scale
        if screen:
            # The wireframe: the outline runs along the edge of the screen, just inside it.
            outer = rect
            line = (S.FRAME_OFFSET * scale + width / 2, S.FRAME_OFFSET * scale + width / 2,
                    rect[2] - 2 * (S.FRAME_OFFSET * scale) - width, rect[3] - 2 * (S.FRAME_OFFSET * scale) - width)
        else:
            margin = _ceil((S.FRAME_OFFSET + S.FRAME_WIDTH) * scale)
            outer = _grow(rect, margin)
            off = S.FRAME_OFFSET * scale + width / 2
            line = (margin - off, margin - off, rect[2] + 2 * off, rect[3] + 2 * off)
        size = (outer[2], outer[3])
        if self._canvas is None or (self._canvas.width, self._canvas.height) != size or self._key is None or self._key[1] != screen:
            if self._canvas is not None:
                self._canvas.close()
            self._canvas = G.Canvas(size[0], size[1])
            self._canvas.clear()
            dash = [d * scale for d in S.FRAME_DASH]
            self._canvas.stroke_round(line, 0, S.COLORS["error"], width, dash)
        self._key = key
        self.present(self._canvas, outer[0], outer[1])

    def hide(self) -> None:
        super().hide()
        self._key = None


# -- the floating panel -----------------------------------------------------------------------


class Panel(_Layered):
    """The floating panel of states 5-10.

    Args:
        settings: Where the dragged position is remembered.
        save: Called after the author dropped the panel at a new place.
        action: Called with the hit id of a clicked button.
        key: Called with ``Escape`` when the panel has the focus.
    """

    def __init__(self, settings: Settings, save: Callable[[Settings], None], action: Callable[[str], None],
                 key: Callable[[str], None]) -> None:
        super().__init__(w.WS_EX_LAYERED | w.WS_EX_TOOLWINDOW | w.WS_EX_TOPMOST | w.WS_EX_NOACTIVATE)
        self.exclude_from_capture()
        self.settings = settings
        self._save = save
        self._action = action
        self._keyed = key
        self._focused = False
        self.view: Optional[Dict[str, Any]] = None
        self.near: Optional[Rect] = None
        self.hover: Optional[str] = None
        self.pressed: Optional[str] = None
        self.scene: Optional[L.Scene] = None
        self.scale = 1.0
        self.origin = (0, 0)
        self._place: Optional[Tuple[int, int]] = None
        self._drag: Optional[Tuple[int, int, int, int]] = None
        self.trail = Trail(time.monotonic)
        self._key: Any = None
        self._tracking = False

    def _default_place(self) -> Tuple[int, int]:
        if self.near is not None:
            cx, cy = self.near[0] + self.near[2] // 2, self.near[1] + self.near[3] // 2
        else:
            cx, cy = W.cursor_pos()
        mon = W.monitor_at(cx, cy)
        return mon[0] + mon[2] // 2, mon[1] + int(round(S.TOP_OFFSET * W.rect_dpr(mon)))

    def place(self) -> Tuple[int, int]:
        """Return where the card goes: the centre of its top edge, in screen pixels."""
        if self._place is None:
            saved = self.settings.panel
            if saved and any(m[0] <= saved[0] < m[0] + m[2] and m[1] <= saved[1] < m[1] + m[3] for m in W.monitors()):
                self._place = (int(saved[0]), int(saved[1]))
            else:
                self._place = self._default_place()
        return self._place

    def show(self, view: Dict[str, Any], near: Optional[Rect]) -> None:
        """Draw a view of the model; nothing happens when it did not change."""
        self.view, self.near = view, near
        self.render()
        finished = view.get("state") in ("saved", "failed")
        if finished and not self._focused:
            w.user32.SetForegroundWindow(self.hwnd)
        self._focused = finished

    def render(self, force: bool = False) -> None:
        if self.view is None:
            return
        cx, top = self.place()
        scale = W.rect_dpr((cx, top, 1, 1))
        key = (repr(self.view), self.hover, scale, cx, top)
        if key == self._key and self.visible and not force:
            return
        self._key = key
        scene = L.panel(G.measurer(scale), self.view, self.hover)
        canvas = G.Canvas(_ceil(scene.width * scale), _ceil(scene.height * scale))
        try:
            canvas.clear()
            canvas.render(scene, scale)
            x = int(round(cx - scene.card[0] * scale / 2 - scene.anchor[0] * scale))
            y = int(round(top - scene.anchor[1] * scale))
            self.scene, self.scale, self.origin = scene, scale, (x, y)
            self.present(canvas, x, y)
        finally:
            canvas.close()

    def hide(self) -> None:
        super().hide()
        self._key = None
        self.hover = None
        self._focused = False

    def _hit(self, lparam: int) -> Optional[L.Hit]:
        if self.scene is None:
            return None
        x, y = _xy(lparam)
        return self.scene.hit(x / self.scale, y / self.scale)

    def _follow(self) -> None:
        """Move the panel with the pointer while it is dragged."""
        assert self._drag is not None
        sx, sy = W.cursor_pos()
        px, py, cx, top = self._drag
        place = (cx + sx - px, top + sy - py)
        if self.scene is not None:
            card = self.scene.card
            place = keep_on(place[0], place[1], card[0] * self.scale, card[1] * self.scale, W.work_area_at(sx, sy))
        self._place = place
        self.render()

    def on_message(self, msg: int, wparam: int, lparam: int) -> Optional[int]:
        if msg == w.WM_MOUSEACTIVATE:
            return w.MA_NOACTIVATE
        if msg == w.WM_SETCURSOR:
            clickable = self.hover not in (None, "warning")
            w.user32.SetCursor(_cursor(w.IDC_HAND if clickable else w.IDC_ARROW))
            return 1
        if msg == w.WM_MOUSEMOVE:
            if self._drag is not None:
                self._follow()
                return 0
            if not self._tracking:
                tme = w.TRACKMOUSEEVENT(ctypes.sizeof(w.TRACKMOUSEEVENT), w.TME_LEAVE, self.hwnd, 0)
                w.user32.TrackMouseEvent(ctypes.byref(tme))
                self._tracking = True
            hit = self._hit(lparam)
            hover = hit.id if hit is not None else None
            if hover != self.hover:
                self.hover = hover
                self.render()
            return 0
        if msg == w.WM_MOUSELEAVE:
            self._tracking = False
            if self.hover is not None and self._drag is None:
                self.hover = None
                self.render()
            return 0
        if msg == w.WM_LBUTTONDOWN:
            hit = self._hit(lparam)
            if hit is not None and hit.id != "warning":
                self.pressed = hit.id
            else:
                # Where the button went down, not where the pointer is now: the press can be
                # handled after the first move of the drag.
                x, y = _xy(lparam)
                cx, top = self.place()
                self._drag = (self.origin[0] + x, self.origin[1] + y, cx, top)
                start = self.rect()
                self.trail.start([start] if start is not None else [])
                w.user32.SetCapture(self.hwnd)
            return 0
        if msg == w.WM_LBUTTONUP:
            if self._drag is not None:
                self._follow()  # the last move may come after the release
                self._drag = None
                self.trail.end()
                w.user32.ReleaseCapture()
                self.settings.panel = self.place()
                self._save(self.settings)
                return 0
            hit = self._hit(lparam)
            pressed, self.pressed = self.pressed, None
            if pressed is not None and hit is not None and hit.id == pressed:
                self._action(pressed)
            return 0
        if msg == w.WM_CAPTURECHANGED:
            self._drag = None
            self.trail.end()
            return 0
        if msg == w.WM_KEYDOWN and wparam == w.VK_ESCAPE:
            self._keyed("Escape")
            return 0
        return super().on_message(msg, wparam, lparam)


# -- the picker -------------------------------------------------------------------------------


class Picker(_Window):
    """States 1-4: the frozen, dimmed screen with the bar of modes.

    Args:
        controller: Gets the clicks of the bar, the keys and the chosen target.
        own_pid: The recorder's process; its windows are not targets.
    """

    def __init__(self, controller: Controller, own_pid: int) -> None:
        super().__init__(w.WS_EX_TOPMOST | w.WS_EX_TOOLWINDOW)
        self.exclude_from_capture()
        self.controller = controller
        self.own_pid = own_pid
        self.view: Optional[Dict[str, Any]] = None
        self.screen: Rect = (0, 0, 1, 1)
        self.shot: Optional[G.Canvas] = None
        self.back: Optional[G.Canvas] = None
        self.windows: List[Tuple[int, Rect, str, bool]] = []
        self.monitors: List[Rect] = []
        self.bar: Optional[L.Scene] = None
        self.bar_scale = 1.0
        self.bar_origin = (0, 0)
        self.bar_monitor: Rect = (0, 0, 1, 1)
        self.hover: Optional[str] = None
        self.pressed: Optional[str] = None
        self.swallow = False
        #: The highlighted target: rectangle, label, window, dashed outline.
        self.target: Optional[_Target] = None
        self.drag: Optional[Tuple[int, int, Rect]] = None
        self._previous = None
        self._painted: List[Rect] = []

    # -- opening and closing ----------------------------------------------------------------

    def open(self, view: Dict[str, Any]) -> None:
        """Freeze the screen and show the picker over every monitor."""
        self._previous = w.user32.GetForegroundWindow()
        self.screen = W.virtual_screen()
        vx, vy, vw, vh = self.screen
        self.shot = G.Canvas(vw, vh)
        self.back = G.Canvas(vw, vh)
        screen_dc = w.user32.GetDC(None)
        try:
            w.gdi32.BitBlt(self.shot.dc, 0, 0, vw, vh, screen_dc, vx, vy, w.SRCCOPY | w.CAPTUREBLT)
        finally:
            w.user32.ReleaseDC(None, screen_dc)
        w.gdi32.GdiFlush()
        self.windows = W.pick_list(self.own_pid)
        self.monitors = W.monitors()
        cx, cy = W.cursor_pos()
        self.bar_monitor = W.monitor_at(cx, cy)
        self.bar_scale = W.rect_dpr(self.bar_monitor)
        self.view = None
        self.target = None
        self.drag = None
        self.hover = self.pressed = None
        self.swallow = False
        self.update(view)
        self._track(cx, cy)
        w.user32.SetWindowPos(self.hwnd, w.HWND_TOPMOST, vx, vy, vw, vh, w.SWP_SHOWWINDOW)
        self.visible = True
        w.user32.SetForegroundWindow(self.hwnd)
        w.user32.UpdateWindow(self.hwnd)

    def close(self) -> None:
        """Hide the picker and give the focus back."""
        if not self.visible:
            return
        self.hide()
        if self.drag is not None:
            w.user32.ReleaseCapture()
            self.drag = None
        for canvas in (self.shot, self.back):
            if canvas is not None:
                canvas.close()
        self.shot = self.back = None
        if self._previous and w.user32.IsWindow(self._previous):
            w.user32.SetForegroundWindow(self._previous)

    # -- what is drawn ----------------------------------------------------------------------

    def update(self, view: Dict[str, Any]) -> None:
        """Take a new view of the picker: redraw the bar, and the highlight if the mode changed."""
        mode_changed = (self.view is None or self.view.get("mode") != view.get("mode")
                        or self.view.get("params_open") != view.get("params_open"))
        if self.view is not None and repr(self.view) == repr(view):
            return
        old_bar = self._bar_rect()
        self.view = view
        self._layout_bar()
        self._invalidate(union([r for r in (old_bar, self._bar_rect()) if r is not None]))
        if mode_changed and self.shot is not None:
            self._set_target(None)
            cx, cy = W.cursor_pos()
            self._track(cx, cy)

    def _layout_bar(self) -> None:
        assert self.view is not None
        scale = self.bar_scale
        self.bar = L.pick_bar(G.measurer(scale), self.view, self.hover)
        mon = self.bar_monitor
        cx = mon[0] + mon[2] / 2.0
        top = mon[1] + S.TOP_OFFSET * scale
        x = cx - self.bar.card[0] * scale / 2 - self.bar.anchor[0] * scale
        y = top - self.bar.anchor[1] * scale
        self.bar_origin = (int(round(x)) - self.screen[0], int(round(y)) - self.screen[1])

    def _bar_rect(self) -> Optional[Rect]:
        if self.bar is None:
            return None
        return (self.bar_origin[0], self.bar_origin[1], _ceil(self.bar.width * self.bar_scale) + 1,
                _ceil(self.bar.height * self.bar_scale) + 1)

    def _target_rect(self, target: Optional[_Target]) -> Optional[Rect]:
        """Everything a highlight paints, in picker coordinates."""
        if target is None:
            return None
        rect, label, _hwnd, _dashed, (lx, ly) = target
        scale = W.rect_dpr(rect)
        local = (rect[0] - self.screen[0], rect[1] - self.screen[1], rect[2], rect[3])
        label_rect = (int(lx) - self.screen[0] - 2, int(ly) - self.screen[1] - 2,
                      _ceil(rect[2]) + 4, _ceil((S.TAG_H + 2) * scale) + 4)
        return union([_grow(local, _ceil(S.HIGHLIGHT_WIDTH * scale) + 2), label_rect])

    def _set_target(self, target: Optional[_Target]) -> None:
        if target == self.target:
            return
        rects = [r for r in (self._target_rect(self.target), self._target_rect(target)) if r is not None]
        self.target = target
        if rects:
            self._invalidate(union(rects))

    def _invalidate(self, rect: Optional[Rect]) -> None:
        if rect is None:
            return
        r = wintypes.RECT(rect[0], rect[1], rect[0] + rect[2], rect[1] + rect[3])
        w.user32.InvalidateRect(self.hwnd, ctypes.byref(r), False)

    def _paint(self) -> None:
        ps = w.PAINTSTRUCT()
        dc = w.user32.BeginPaint(self.hwnd, ctypes.byref(ps))
        try:
            p = ps.rcPaint
            dirty = (p.left, p.top, p.right - p.left, p.bottom - p.top)
            if self.shot is not None and self.back is not None and dirty[2] > 0 and dirty[3] > 0:
                self._compose(dirty)
                w.gdi32.BitBlt(dc, dirty[0], dirty[1], dirty[2], dirty[3], self.back.dc, dirty[0], dirty[1], w.SRCCOPY)
        finally:
            w.user32.EndPaint(self.hwnd, ctypes.byref(ps))

    def _compose(self, dirty: Rect) -> None:
        shot, back = self.shot, self.back
        assert shot is not None and back is not None
        x, y, dw, dh = dirty
        w.gdi32.BitBlt(back.dc, x, y, dw, dh, shot.dc, x, y, w.SRCCOPY)
        w.gdi32.GdiFlush()
        back.clip(dirty)
        back.fill_rect(dirty, S.COLORS["backdrop"], S.BACKDROP_ALPHA)
        back.flush()
        target = self.target
        if target is not None:
            rect, label, _hwnd, dashed, (lx, ly) = target
            local = (rect[0] - self.screen[0], rect[1] - self.screen[1], rect[2], rect[3])
            clear = intersect(local, dirty)
            if clear is not None:
                w.gdi32.BitBlt(back.dc, clear[0], clear[1], clear[2], clear[3], shot.dc, clear[0], clear[1], w.SRCCOPY)
                w.gdi32.GdiFlush()
            scale = W.rect_dpr(rect)
            lw = S.HIGHLIGHT_WIDTH * scale
            line = (local[0] - lw / 2, local[1] - lw / 2, local[2] + lw, local[3] + lw)
            back.stroke_round(line, 0, S.COLORS["accent"], lw, [d * scale for d in S.FRAME_DASH] if dashed else None)
            tag = L.target_label(G.measurer(scale), label)
            back.render(tag, scale, lx - self.screen[0], ly - self.screen[1])
        if self.bar is not None:
            back.render(self.bar, self.bar_scale, self.bar_origin[0], self.bar_origin[1])
        back.unclip()
        back.flush()

    # -- pointing ---------------------------------------------------------------------------

    def _on_bar(self, sx: int, sy: int) -> Tuple[bool, Optional[L.Hit]]:
        """Tell whether a screen point is on the bar, and which hit region is under it."""
        if self.bar is None:
            return False, None
        s = self.bar_scale
        bx = (sx - self.screen[0] - self.bar_origin[0]) / s
        by = (sy - self.screen[1] - self.bar_origin[1]) / s
        inside = any(isinstance(i, L.Box) and i.rect[0] <= bx < i.rect[0] + i.rect[2] and i.rect[1] <= by < i.rect[1] + i.rect[3]
                     for i in self.bar.items)
        return inside, self.bar.hit(bx, by) if inside else None

    def _window_at(self, sx: int, sy: int) -> Optional[Tuple[int, Rect, str]]:
        for hwnd, rect, title, selectable in self.windows:
            if rect[0] <= sx < rect[0] + rect[2] and rect[1] <= sy < rect[1] + rect[3]:
                return (hwnd, rect, title) if selectable else None
        return None

    def _monitor_at(self, sx: int, sy: int) -> Optional[Tuple[int, Rect]]:
        for n, rect in enumerate(self.monitors, start=1):
            if rect[0] <= sx < rect[0] + rect[2] and rect[1] <= sy < rect[1] + rect[3]:
                return n, rect
        return None

    def _track(self, sx: int, sy: int) -> None:
        """Highlight what is under the pointer in the current mode."""
        mode = self.view["mode"] if self.view else "window"
        if self.drag is not None:
            x0, y0, mon = self.drag
            x1 = min(max(sx, mon[0]), mon[0] + mon[2])
            y1 = min(max(sy, mon[1]), mon[1] + mon[3])
            rect = (min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0))
            self._set_target((rect, L.region_label(rect[2], rect[3]), None, True, self._inside(rect))
                             if rect[2] and rect[3] else None)
            return
        if self.view and self.view.get("params_open"):
            # State 4: the pointer works on the parameters, nothing is highlighted.
            self._set_target(None)
            return
        if mode == "window":
            found = self._window_at(sx, sy)
            if found is None:
                self._set_target(None)
                return
            hwnd, rect, title = found
            visible = intersect(rect, self.screen) or rect
            self._set_target((visible, L.window_label(title, visible[2], visible[3]), hwnd, False, self._inside(visible)))
        elif mode == "screen":
            found_mon = self._monitor_at(sx, sy)
            if found_mon is None:
                self._set_target(None)
                return
            n, mon = found_mon
            scale = W.rect_dpr(mon)
            inset = _ceil(S.HIGHLIGHT_WIDTH * scale)
            rect = (mon[0] + inset, mon[1] + inset, mon[2] - 2 * inset, mon[3] - 2 * inset)
            # The wireframe puts the label of a screen at its bottom-left corner, above the taskbar.
            work = W.work_area_at(mon[0] + mon[2] // 2, mon[1] + mon[3] // 2)
            gap = S.SCREEN_LABEL_GAP * scale
            label_xy = (rect[0] + gap, work[1] + work[3] - gap - S.TAG_H * scale)
            self._set_target((rect, L.screen_label(n, mon[2], mon[3]), None, False, label_xy))
        else:
            self._set_target(None)

    @staticmethod
    def _inside(rect: Rect) -> Tuple[float, float]:
        """The label of a window or a region: inside its top-left corner."""
        inset = S.HIGHLIGHT_LABEL_INSET * W.rect_dpr(rect)
        return rect[0] + inset, rect[1] + inset

    def _set_hover(self, hover: Optional[str]) -> None:
        if hover != self.hover:
            self.hover = hover
            old = self._bar_rect()
            self._layout_bar()
            self._invalidate(union([r for r in (old, self._bar_rect()) if r is not None]))

    def _release(self, sx: int, sy: int) -> None:
        mode = self.view["mode"] if self.view else "window"
        if self.drag is not None:
            x0, y0, _mon = self.drag
            self.drag = None
            w.user32.ReleaseCapture()
            target = self.target
            if target is not None and target[0][2] >= 32 and target[0][3] >= 32:
                found = self._window_at(x0, y0)
                self.controller.picked("region", target[0], found[0] if found else None)
            else:
                self._set_target(None)
            return
        if mode == "window":
            found = self._window_at(sx, sy)
            if found is not None:
                self.controller.picked("window", found[1], found[0])
        elif mode == "screen":
            found_mon = self._monitor_at(sx, sy)
            if found_mon is not None:
                found = self._window_at(sx, sy)
                self.controller.picked("screen", found_mon[1], found[0] if found else None)

    def _at(self, lparam: int) -> Tuple[int, int]:
        """The screen point of a mouse message: where the event happened, not where the
        pointer is now (a release can be handled before the last move)."""
        x, y = _xy(lparam)
        return x + self.screen[0], y + self.screen[1]

    def on_message(self, msg: int, wparam: int, lparam: int) -> Optional[int]:
        if msg == w.WM_PAINT:
            self._paint()
            return 0
        if msg == w.WM_ERASEBKGND:
            return 1
        if msg == w.WM_SETCURSOR:
            sx, sy = W.cursor_pos()
            on_bar, hit = self._on_bar(sx, sy)
            if on_bar:
                kind = w.IDC_HAND if hit is not None else w.IDC_ARROW
            else:
                kind = w.IDC_CROSS if self.view and self.view["mode"] == "region" else w.IDC_ARROW
            w.user32.SetCursor(_cursor(kind))
            return 1
        if msg == w.WM_MOUSEMOVE:
            sx, sy = self._at(lparam)
            on_bar, hit = self._on_bar(sx, sy)
            self._set_hover(hit.id if hit is not None else None)
            if self.drag is not None or not on_bar:
                self._track(sx, sy)
            return 0
        if msg == w.WM_LBUTTONDOWN:
            sx, sy = self._at(lparam)
            on_bar, hit = self._on_bar(sx, sy)
            if on_bar:
                self.pressed = hit.id if hit is not None else None
                return 0
            if self.controller.dismiss_params():
                self.swallow = True
                return 0
            if self.view and self.view["mode"] == "region":
                mon = W.monitor_at(sx, sy)
                self.drag = (sx, sy, mon)
                w.user32.SetCapture(self.hwnd)
                self._track(sx, sy)
            return 0
        if msg == w.WM_LBUTTONUP:
            sx, sy = self._at(lparam)
            if self.pressed is not None:
                pressed, self.pressed = self.pressed, None
                _on, hit = self._on_bar(sx, sy)
                if hit is not None and hit.id == pressed:
                    self.controller.action(pressed)
                return 0
            if self.swallow:
                self.swallow = False
                return 0
            on_bar, _hit = self._on_bar(sx, sy)
            if self.drag is not None:
                self._track(sx, sy)
            if self.drag is not None or not on_bar:
                self._release(sx, sy)
            return 0
        if msg == w.WM_KEYDOWN:
            if wparam == w.VK_ESCAPE and self.drag is not None:
                self.drag = None
                w.user32.ReleaseCapture()
                self._set_target(None)
                return 0
            if wparam == w.VK_ESCAPE:
                self.controller.key("Escape")
            elif 0x31 <= wparam <= 0x33 or 0x61 <= wparam <= 0x63:
                self.controller.key(str((wparam & 0x0F) if wparam < 0x60 else wparam - 0x60))
            return 0
        if msg == w.WM_CLOSE:
            self.controller.key("Escape")
            return 0
        return super().on_message(msg, wparam, lparam)


# -- the surface ------------------------------------------------------------------------------


class _Clock(_Window):
    """A message-only window whose timer polls the controller."""

    def __init__(self, tick: Callable[[], None], ms: int) -> None:
        super().__init__(0, 0, w.HWND_MESSAGE)
        self._tick = tick
        w.user32.SetTimer(self.hwnd, 1, ms, None)

    def on_message(self, msg: int, wparam: int, lparam: int) -> Optional[int]:
        if msg == w.WM_TIMER:
            self._tick()
            return 0
        return None


class WinSurface(Surface):
    """The Windows implementation of :class:`skillum_recorder.gui.Surface`.

    Args:
        settings: Remembered choices (the panel position is kept there).
        save: Writes the settings.
        own_pid: The recorder's process id.
    """

    def __init__(self, settings: Settings, save: Callable[[Settings], None], own_pid: int) -> None:
        self.settings = settings
        self.save = save
        self.own_pid = own_pid
        self.controller: Optional[Controller] = None
        self.picker: Optional[Picker] = None
        self.panel: Optional[Panel] = None
        self.frame = RecordingFrame()

    def attach(self, controller: Controller) -> None:
        """Connect the controller the windows report to."""
        self.controller = controller
        self.picker = Picker(controller, self.own_pid)
        self.panel = Panel(self.settings, self.save, controller.action, controller.key)

    def capture_safe(self) -> bool:
        """Tell whether the panel and the frame are hidden from capture on this system."""
        return bool(self.panel and self.panel.excluded and self.frame.excluded)

    def show_picker(self, view: Dict[str, Any]) -> None:
        assert self.picker is not None
        if self.picker.visible:
            self.picker.update(view)
        else:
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
        rects = []
        for window in (self.panel, self.picker):
            r = window.rect() if window is not None else None
            if r is not None:
                rects.append(r)
        if self.panel is not None:
            rects += self.panel.trail.rects()
        return rects

    def reveal(self, path: str, select: bool) -> None:
        if select:
            subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
        else:
            subprocess.Popen(["explorer", os.path.normpath(path)])

    def quit(self) -> None:
        w.user32.PostQuitMessage(0)


def run(controller_factory: Callable[[Surface], Controller], settings: Settings, save: Callable[[Settings], None],
        poll_ms: int) -> Controller:
    """Run the interface until "Закрыть" or "Отмена".

    Args:
        controller_factory: Builds the controller for the surface.
        settings: Remembered choices.
        save: Writes the settings.
        poll_ms: Period of the poll timer.

    Returns:
        The controller, for its result.
    """
    surface = WinSurface(settings, save, os.getpid())
    controller = controller_factory(surface)
    surface.attach(controller)
    controller.start()
    clock = _Clock(controller.tick, poll_ms)
    msg = wintypes.MSG()
    try:
        while w.user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            w.user32.TranslateMessage(ctypes.byref(msg))
            w.user32.DispatchMessageW(ctypes.byref(msg))
    finally:
        controller.wait_build()
        w.user32.KillTimer(clock.hwnd, 1)
        surface.hide_picker()
        for window in list(_windows.values()):
            window.destroy()
    return controller
