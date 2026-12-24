"""The Windows layer: screen capture by GDI, the window family, low-level input hooks, hotkeys.

What it does (subsections 4.1, 5 and 6.3 of ``recorder.md``):

- the process is made Per-Monitor DPI aware (v2), so every coordinate is in physical
  pixels and ``capture.dpr`` is the monitor DPI / 96;
- a frame is the SCREEN inside the target rectangle (``BitBlt`` from the screen DC), so
  menus, drop-down lists and dialogs, which are separate windows, are in the picture;
- the window stack is read in Z order on every poll: windows of the target's process,
  windows owned by them and system menus are its family, foreign windows above the
  target mark the frame ``obscured``;
- mouse and keyboard come from ``WH_MOUSE_LL`` and ``WH_KEYBOARD_LL`` hooks on a thread of
  their own; the recorder hotkeys are ``RegisterHotKey`` combinations on the same thread,
  so the information system never receives them.

Module: skillum_recorder.backends.win32
"""

from __future__ import annotations

import ctypes
import os
import platform as _platform
import threading
import time
from collections import deque
from ctypes import wintypes
from typing import Any, Deque, Dict, List, Optional, Set, Tuple

from ..frames import Frame, Rect
from ..geometry import Layout, StackWindow, compose, intersect
from ..png import bgrx_to_rgb
from . import win32api as w
from .base import CLICK, HOTKEY, KEY_DOWN, KEY_UP, TARGET_CLOSED, WHEEL, Backend, InputEvent
from .winrules import HOTKEY_VK, IGNORED_CLASSES, MODIFIER_VK, SHELL_CLASSES, key_name, window_kind

_HOTKEY_MODS = frozenset({"Ctrl", "Shift", "Alt"})
_HOTKEY_LETTERS = {vk: letter for letter, vk in HOTKEY_VK.items()}
#: Input older than this on arrival is stamped with the arrival time.
_MAX_LAG_MS = 5000


def make_dpi_aware() -> None:
    """Switch the process to Per-Monitor DPI awareness v2, or the best older mode."""
    if w.HAS_DPI_CONTEXT and w.user32.SetProcessDpiAwarenessContext(w.DPI_PER_MONITOR_V2):
        return
    try:
        ctypes.WinDLL("shcore").SetProcessDpiAwareness(2)
    except (OSError, AttributeError):
        w.user32.SetProcessDPIAware()


# -- windows ----------------------------------------------------------------------------------


def _class_name(hwnd: int) -> str:
    buf = ctypes.create_unicode_buffer(256)
    w.user32.GetClassNameW(hwnd, buf, 256)
    return buf.value


def window_title(hwnd: int) -> str:
    """Return the title of a window."""
    n = w.user32.GetWindowTextLengthW(hwnd)
    buf = ctypes.create_unicode_buffer(n + 1)
    w.user32.GetWindowTextW(hwnd, buf, n + 1)
    return buf.value


def window_pid(hwnd: int) -> int:
    """Return the id of the process that created a window."""
    pid = wintypes.DWORD()
    w.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def window_rect(hwnd: int) -> Rect:
    """Return the visible bounds of a window: without the invisible resize border of Windows 10+."""
    rect = wintypes.RECT()
    if w.dwmapi.DwmGetWindowAttribute(hwnd, w.DWMWA_EXTENDED_FRAME_BOUNDS, ctypes.byref(rect), ctypes.sizeof(rect)) != 0:
        w.user32.GetWindowRect(hwnd, ctypes.byref(rect))
    return (rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top)


def _cloaked(hwnd: int) -> bool:
    value = wintypes.DWORD()
    return w.dwmapi.DwmGetWindowAttribute(hwnd, w.DWMWA_CLOAKED, ctypes.byref(value), ctypes.sizeof(value)) == 0 and bool(value.value)


def _invisible_layer(hwnd: int, exstyle: int) -> bool:
    """Tell a layered window that draws nothing: fully transparent, or click-through."""
    if not exstyle & w.WS_EX_LAYERED:
        return False
    if exstyle & w.WS_EX_TRANSPARENT:
        return True
    alpha = ctypes.c_ubyte()
    flags = wintypes.DWORD()
    if w.user32.GetLayeredWindowAttributes(hwnd, None, ctypes.byref(alpha), ctypes.byref(flags)):
        return bool(flags.value & w.LWA_ALPHA) and alpha.value == 0
    return False


def _root(hwnd: Optional[int]) -> Optional[int]:
    if not hwnd:
        return None
    return w.user32.GetAncestor(hwnd, w.GA_ROOT) or hwnd


def window_under_cursor() -> Optional[int]:
    """Return the top-level window under the mouse pointer, or ``None`` over the shell."""
    pt = wintypes.POINT()
    w.user32.GetCursorPos(ctypes.byref(pt))
    hwnd = _root(w.user32.WindowFromPoint(pt))
    if not hwnd or _class_name(hwnd) in SHELL_CLASSES:
        return None
    return hwnd


def virtual_screen() -> Rect:
    """Return the bounds of all monitors together."""
    m = w.user32.GetSystemMetrics
    return (m(w.SM_XVIRTUALSCREEN), m(w.SM_YVIRTUALSCREEN), m(w.SM_CXVIRTUALSCREEN), m(w.SM_CYVIRTUALSCREEN))


def monitor_rect(hwnd: int) -> Rect:
    """Return the bounds of the monitor showing most of a window."""
    info = w.MONITORINFO()
    info.cbSize = ctypes.sizeof(info)
    w.user32.GetMonitorInfoW(w.user32.MonitorFromWindow(hwnd, w.MONITOR_DEFAULTTONEAREST), ctypes.byref(info))
    r = info.rcMonitor
    return (r.left, r.top, r.right - r.left, r.bottom - r.top)


def _monitor_info(handle: Any) -> Any:
    info = w.MONITORINFO()
    info.cbSize = ctypes.sizeof(info)
    w.user32.GetMonitorInfoW(handle, ctypes.byref(info))
    return info


def monitors() -> List[Rect]:
    """Return the bounds of every monitor: the primary one first, then left to right."""
    found: List[Tuple[bool, Rect]] = []

    def visit(handle: Any, _dc: Any, _rect: Any, _data: int) -> bool:
        info = _monitor_info(handle)
        r = info.rcMonitor
        found.append((bool(info.dwFlags & w.MONITORINFOF_PRIMARY), (r.left, r.top, r.right - r.left, r.bottom - r.top)))
        return True

    w.user32.EnumDisplayMonitors(None, None, w.MONITORENUMPROC(visit), 0)
    found.sort(key=lambda item: (not item[0], item[1][0], item[1][1]))
    return [rect for _, rect in found]


def monitor_at(x: int, y: int) -> Rect:
    """Return the bounds of the monitor at a point, or the nearest one."""
    r = _monitor_info(w.user32.MonitorFromPoint(wintypes.POINT(x, y), w.MONITOR_DEFAULTTONEAREST)).rcMonitor
    return (r.left, r.top, r.right - r.left, r.bottom - r.top)


def work_area_at(x: int, y: int) -> Rect:
    """Return the work area (the monitor without the taskbar) at a point."""
    r = _monitor_info(w.user32.MonitorFromPoint(wintypes.POINT(x, y), w.MONITOR_DEFAULTTONEAREST)).rcWork
    return (r.left, r.top, r.right - r.left, r.bottom - r.top)


def rect_dpr(rect: Rect) -> float:
    """Return the scale of the monitor showing most of a rectangle: its DPI / 96."""
    r = wintypes.RECT(rect[0], rect[1], rect[0] + rect[2], rect[1] + rect[3])
    handle = w.user32.MonitorFromRect(ctypes.byref(r), w.MONITOR_DEFAULTTONEAREST)
    if w.shcore is not None:
        dx, dy = wintypes.UINT(), wintypes.UINT()
        if w.shcore.GetDpiForMonitor(handle, w.MDT_EFFECTIVE_DPI, ctypes.byref(dx), ctypes.byref(dy)) == 0 and dx.value:
            return round(dx.value / 96.0, 4)
    return window_dpr(0) or 1.0


def cursor_pos() -> Tuple[int, int]:
    """Return the pointer position on the screen."""
    pt = wintypes.POINT()
    w.user32.GetCursorPos(ctypes.byref(pt))
    return pt.x, pt.y


def pick_list(own_pid: int) -> List[Tuple[int, Rect, str, bool]]:
    """Read the visible top-level windows for the picker, topmost first.

    Args:
        own_pid: The recorder's process id; its windows are left out.

    Returns:
        ``(window, rect, title, selectable)``: the taskbar and the desktop are in the list,
        so that they cover what lies below them, but cannot be selected. A menu, a list
        or a tooltip selects the window that owns it.
    """
    out: List[Tuple[int, Rect, str, bool]] = []

    def visit(hwnd: int, _: int) -> bool:
        if not w.user32.IsWindowVisible(hwnd) or w.user32.IsIconic(hwnd) or window_pid(hwnd) == own_pid:
            return True
        cls = _class_name(hwnd)
        exstyle = w.user32.GetWindowLongW(hwnd, w.GWL_EXSTYLE) & 0xFFFFFFFF
        if cls in IGNORED_CLASSES or _cloaked(hwnd) or _invisible_layer(hwnd, exstyle):
            return True
        rect = window_rect(hwnd)
        if rect[2] <= 0 or rect[3] <= 0:
            return True
        if cls in SHELL_CLASSES:
            out.append((hwnd, rect, "", False))
            return True
        style = w.user32.GetWindowLongW(hwnd, w.GWL_STYLE) & 0xFFFFFFFF
        owner = w.user32.GetWindow(hwnd, w.GW_OWNER) or 0
        chosen = hwnd
        if window_kind(cls, style, bool(owner)) not in ("main", "dialog") and owner:
            chosen = w.user32.GetAncestor(hwnd, w.GA_ROOTOWNER) or hwnd
        out.append((chosen, rect, window_title(chosen), True))
        return True

    w.user32.EnumWindows(w.WNDENUMPROC(visit), 0)
    return out


def window_dpr(hwnd: int) -> Optional[float]:
    """Return the scale of the monitor a window is on: its DPI / 96."""
    if hwnd and w.HAS_DPI_FOR_WINDOW:
        dpi = w.user32.GetDpiForWindow(hwnd)
        if dpi:
            return round(dpi / 96.0, 4)
    dc = w.user32.GetDC(None)
    try:
        dpi = w.gdi32.GetDeviceCaps(dc, w.LOGPIXELSX)
    finally:
        w.user32.ReleaseDC(None, dc)
    return round(dpi / 96.0, 4) if dpi else None


def window_stack(target: int, own_pid: int) -> List[StackWindow]:
    """Read the visible top-level windows, topmost first, and mark the target's family.

    The family is the target's process, windows owned by a family window and the system
    menus while the target's process is in the foreground. Windows of the recorder
    itself are left out: its panel is excluded from capture.

    Args:
        target: The target window.
        own_pid: The recorder's process id.

    Returns:
        The stack for :func:`skillum_recorder.geometry.compose`.
    """
    target_pid = window_pid(target)
    fg = w.user32.GetForegroundWindow()
    fg_pid = window_pid(fg) if fg else 0
    raw: List[Tuple[int, int, str, int, int, Rect]] = []

    def visit(hwnd: int, _: int) -> bool:
        if not w.user32.IsWindowVisible(hwnd) or w.user32.IsIconic(hwnd):
            return True
        cls = _class_name(hwnd)
        exstyle = w.user32.GetWindowLongW(hwnd, w.GWL_EXSTYLE) & 0xFFFFFFFF
        if cls in IGNORED_CLASSES or _cloaked(hwnd) or (hwnd != target and _invisible_layer(hwnd, exstyle)):
            return True
        rect = window_rect(hwnd)
        if rect[2] <= 0 or rect[3] <= 0:
            return True
        pid = window_pid(hwnd)
        if pid == own_pid:
            return True
        style = w.user32.GetWindowLongW(hwnd, w.GWL_STYLE) & 0xFFFFFFFF
        owner = w.user32.GetWindow(hwnd, w.GW_OWNER) or 0
        raw.append((hwnd, pid, cls, style, owner, rect))
        return True

    proc = w.WNDENUMPROC(visit)
    w.user32.EnumWindows(proc, 0)
    family: Set[int] = {target}
    for hwnd, pid, cls, _style, _owner, _rect in raw:
        if cls in SHELL_CLASSES:
            continue
        if pid == target_pid or (cls == "#32768" and fg_pid == target_pid):
            family.add(hwnd)
    stack: List[StackWindow] = []
    for hwnd, _pid, cls, style, owner, rect in raw:
        is_family = hwnd in family
        if not is_family and cls not in SHELL_CLASSES:
            hop, seen = owner, 0
            while hop and seen < 16:
                if hop in family:
                    is_family = True
                    family.add(hwnd)
                    break
                hop = w.user32.GetWindow(hop, w.GW_OWNER) or 0
                seen += 1
        kind = window_kind(cls, style, bool(owner)) if is_family else "main"
        stack.append(StackWindow(hwnd, rect, is_family, kind))
    return stack


# -- capture ----------------------------------------------------------------------------------


class ScreenGrabber:
    """Copy rectangles of the screen into a reusable 32-bit DIB section."""

    def __init__(self) -> None:
        self._screen = w.user32.GetDC(None)
        self._mem = w.gdi32.CreateCompatibleDC(self._screen)
        self._bitmap = None
        self._old = None
        self._bits = ctypes.c_void_p()
        self._size = (0, 0)

    def _allocate(self, width: int, height: int) -> None:
        self._release_bitmap()
        info = w.BITMAPINFO()
        h = info.bmiHeader
        h.biSize = ctypes.sizeof(w.BITMAPINFOHEADER)
        h.biWidth, h.biHeight = width, -height  # negative height: rows top to bottom
        h.biPlanes, h.biBitCount, h.biCompression = 1, 32, w.BI_RGB
        self._bitmap = w.gdi32.CreateDIBSection(self._mem, ctypes.byref(info), w.DIB_RGB_COLORS, ctypes.byref(self._bits), None, 0)
        if not self._bitmap:
            raise OSError("CreateDIBSection failed for %dx%d" % (width, height))
        self._old = w.gdi32.SelectObject(self._mem, self._bitmap)
        self._size = (width, height)

    def grab(self, rect: Rect) -> bytes:
        """Return the BGRX pixels of a screen rectangle, rows top to bottom.

        Args:
            rect: The rectangle in physical screen pixels.

        Returns:
            ``w * h * 4`` bytes.
        """
        x, y, width, height = rect
        if (width, height) != self._size:
            self._allocate(width, height)
        w.gdi32.BitBlt(self._mem, 0, 0, width, height, self._screen, x, y, w.SRCCOPY | w.CAPTUREBLT)
        w.gdi32.GdiFlush()
        return ctypes.string_at(self._bits, width * height * 4)

    def _release_bitmap(self) -> None:
        if self._bitmap:
            w.gdi32.SelectObject(self._mem, self._old)
            w.gdi32.DeleteObject(self._bitmap)
            self._bitmap = None

    def close(self) -> None:
        """Release the device contexts and the bitmap."""
        self._release_bitmap()
        if self._mem:
            w.gdi32.DeleteDC(self._mem)
            self._mem = None
        if self._screen:
            w.user32.ReleaseDC(None, self._screen)
            self._screen = None


# -- input ------------------------------------------------------------------------------------


class InputThread(threading.Thread):
    """Low-level hooks and hotkeys on a thread with its own message loop.

    The hook procedures do as little as possible: a slow hook delays every mouse move of
    the whole system, and Windows silently removes a hook that times out.

    Args:
        clock: The backend clock, milliseconds since the start.
        accept_keys: Called with no arguments on every key press; keys are kept only
            while it returns ``True`` (the target's process is in the foreground).
    """

    def __init__(self, clock, accept_keys) -> None:
        super().__init__(name="recorder-input", daemon=True)
        self._clock = clock
        self._accept_keys = accept_keys
        self.events: Deque[InputEvent] = deque()
        self.busy: List[str] = []
        self.ready = threading.Event()
        self.error: Optional[str] = None
        self._tid = 0
        self._held: Set[int] = set()
        self._swallowed: Set[int] = set()
        self._caps = bool(w.user32.GetKeyState(w.VK_CAPITAL) & 1)
        self._last_t = 0
        self._last_click: Optional[Tuple[str, int, int, int]] = None
        self._dbl_ms = w.user32.GetDoubleClickTime()
        self._dbl_dx = max(1, w.user32.GetSystemMetrics(w.SM_CXDOUBLECLK) // 2)
        self._dbl_dy = max(1, w.user32.GetSystemMetrics(w.SM_CYDOUBLECLK) // 2)
        self._mouse_proc = w.HOOKPROC(self._on_mouse)
        self._key_proc = w.HOOKPROC(self._on_key)

    # The time of an input event comes from the event itself (GetTickCount based), so that
    # a click is paired with the frame captured before it even when the hook ran late.
    def _stamp(self, tick: int) -> int:
        now = self._clock()
        lag = (w.kernel32.GetTickCount() - tick) & 0xFFFFFFFF
        t = now - lag if lag <= _MAX_LAG_MS else now
        t = max(t, self._last_t, 0)
        self._last_t = t
        return t

    def _on_mouse(self, code: int, wparam: int, lparam: int) -> int:
        if code >= 0 and wparam in (w.WM_LBUTTONDOWN, w.WM_RBUTTONDOWN, w.WM_MBUTTONDOWN, w.WM_MOUSEWHEEL, w.WM_MOUSEHWHEEL):
            try:
                info = w.MSLLHOOKSTRUCT.from_address(lparam)
                t = self._stamp(info.time)
                x, y = info.pt.x, info.pt.y
                if wparam in (w.WM_MOUSEWHEEL, w.WM_MOUSEHWHEEL):
                    delta = ctypes.c_short((info.mouseData >> 16) & 0xFFFF).value
                    # dy follows the browser's deltaY: positive scrolls the content down.
                    dx, dy = (delta, 0) if wparam == w.WM_MOUSEHWHEEL else (0, -delta)
                    self.events.append(InputEvent(WHEEL, t, x=x, y=y, dx=dx, dy=dy))
                else:
                    button = {w.WM_LBUTTONDOWN: "left", w.WM_RBUTTONDOWN: "right"}.get(wparam, "middle")
                    self.events.append(InputEvent(CLICK, t, x=x, y=y, button=button, double=self._is_double(button, t, x, y)))
            except Exception:  # noqa: BLE001 - a hook must never fail the input of the system
                pass
        return w.user32.CallNextHookEx(None, code, wparam, lparam)

    def _is_double(self, button: str, t: int, x: int, y: int) -> bool:
        last = self._last_click
        if last and last[0] == button and t - last[1] <= self._dbl_ms and abs(x - last[2]) <= self._dbl_dx and abs(y - last[3]) <= self._dbl_dy:
            self._last_click = None
            return True
        self._last_click = (button, t, x, y)
        return False

    def _on_key(self, code: int, wparam: int, lparam: int) -> int:
        if code >= 0:
            try:
                self._key(wparam, w.KBDLLHOOKSTRUCT.from_address(lparam))
            except Exception:  # noqa: BLE001 - a hook must never fail the input of the system
                pass
        return w.user32.CallNextHookEx(None, code, wparam, lparam)

    def _key(self, wparam: int, info: Any) -> None:
        vk = info.vkCode
        down = wparam in (w.WM_KEYDOWN, w.WM_SYSKEYDOWN)
        if vk == w.VK_CAPITAL and down and vk not in self._held:
            self._caps = not self._caps
        held_mods = frozenset(MODIFIER_VK[v] for v in self._held if v in MODIFIER_VK and v != vk)
        if down:
            self._held.add(vk)
        else:
            self._held.discard(vk)
        if vk in _HOTKEY_LETTERS and down and held_mods == _HOTKEY_MODS:
            self._swallowed.add(vk)
            return
        if not down and vk in self._swallowed:
            self._swallowed.discard(vk)
            return
        name = key_name(vk)
        if name is None or not self._accept_keys():
            return
        t = self._stamp(info.time)
        if not down:
            self.events.append(InputEvent(KEY_UP, t, name=name))
            return
        char = None if vk in MODIFIER_VK else self._char(vk, info.scanCode)
        self.events.append(InputEvent(KEY_DOWN, t, name=name, modifiers=held_mods, char=char))

    def _char(self, vk: int, scan: int) -> Optional[str]:
        state = (ctypes.c_ubyte * 256)()
        for v in self._held:
            state[v] = 0x80
            generic = {0xA0: 0x10, 0xA1: 0x10, 0xA2: 0x11, 0xA3: 0x11, 0xA4: 0x12, 0xA5: 0x12}.get(v)
            if generic:
                state[generic] = 0x80
        if self._caps:
            state[w.VK_CAPITAL] = 0x01
        fg = w.user32.GetForegroundWindow()
        layout = w.user32.GetKeyboardLayout(w.user32.GetWindowThreadProcessId(fg, None) if fg else 0)
        buf = ctypes.create_unicode_buffer(8)
        # Flag 4: do not change the keyboard state, so dead keys keep working in the IS.
        n = w.user32.ToUnicodeEx(vk, scan, state, buf, 8, 4, layout)
        if n == 0:
            return None
        char = buf.value[:1] if n < 0 else buf.value[:n][:1]
        return char if char and ord(char) >= 0x20 else None

    def run(self) -> None:
        self._tid = w.kernel32.GetCurrentThreadId()
        module = w.kernel32.GetModuleHandleW(None)
        hooks = [
            w.user32.SetWindowsHookExW(w.WH_MOUSE_LL, self._mouse_proc, module, 0),
            w.user32.SetWindowsHookExW(w.WH_KEYBOARD_LL, self._key_proc, module, 0),
        ]
        if not all(hooks):
            self.error = "SetWindowsHookExW failed: %d" % ctypes.get_last_error()
        mods = w.MOD_CONTROL | w.MOD_SHIFT | w.MOD_ALT | w.MOD_NOREPEAT
        ids: Dict[int, str] = {}
        for n, (letter, vk) in enumerate(sorted(HOTKEY_VK.items()), start=1):
            if w.user32.RegisterHotKey(None, n, mods, vk):
                ids[n] = letter
            else:
                self.busy.append(letter)
        self.ready.set()
        msg = wintypes.MSG()
        while w.user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            if msg.message == w.WM_HOTKEY and msg.wParam in ids:
                self.events.append(InputEvent(HOTKEY, self._clock(), name=ids[msg.wParam]))
        for n in ids:
            w.user32.UnregisterHotKey(None, n)
        for hook in hooks:
            if hook:
                w.user32.UnhookWindowsHookEx(hook)

    def stop(self) -> None:
        """End the message loop and wait for the hooks to be removed."""
        if self._tid:
            w.user32.PostThreadMessageW(self._tid, w.WM_QUIT, 0, 0)
        self.join(2.0)


# -- backend ----------------------------------------------------------------------------------


class Win32Backend(Backend):
    """Capture and input on Windows.

    The input thread starts at once, so the hotkeys work while the target is being
    chosen; a target is set with :meth:`select` (terminal mode) or :meth:`select_target`
    (the picker) before recording.

    Args:
        screen: The frame is the monitor of the target window (``--screen``).
        grow: Extend frames to the family windows that cross the border (``--grow``).
    """

    def __init__(self, screen: bool = False, grow: bool = False) -> None:
        make_dpi_aware()
        self.screen = screen
        self.grow = grow
        self.target: Optional[int] = None
        self.title: Optional[str] = None
        #: ``window``, ``region`` or ``screen``.
        self.kind = "screen" if screen else "window"
        #: The fixed frame of a region or screen target.
        self.area: Optional[Rect] = None
        self._last_rect: Optional[Rect] = None
        self._target_pid = 0
        self._own_pid = os.getpid()
        self._closed_reported = False
        self._t0 = time.monotonic()
        self._grabber = ScreenGrabber()
        self._input = InputThread(self.now, self._keys_to_target)
        self._input.start()
        self._input.ready.wait(5.0)
        if self._input.error:
            raise OSError(self._input.error)

    # -- target ------------------------------------------------------------------------------

    def _keys_to_target(self) -> bool:
        fg = w.user32.GetForegroundWindow()
        return bool(self.target and fg and window_pid(fg) == self._target_pid)

    def select(self, hwnd: int) -> None:
        """Make a window the target.

        Args:
            hwnd: A top-level window.
        """
        self.target = hwnd
        self.title = window_title(hwnd)
        self._target_pid = window_pid(hwnd)
        self._closed_reported = False
        self.kind = "screen" if self.screen else "window"
        self.area = None
        self._last_rect = None

    def select_target(self, kind: str, rect: Rect, hwnd: Optional[int]) -> None:
        """Make a target of the picker the target.

        Args:
            kind: ``window``, ``region`` or ``screen``.
            rect: The region or the monitor; ignored for a window.
            hwnd: The window; for a region or a screen, the window of the information
                system it was chosen over (its family is tracked), or ``None``.
        """
        if kind == "window" and hwnd:
            self.screen = False
            self.select(hwnd)
            return
        self.target = hwnd or None
        self.title = window_title(hwnd) if hwnd else None
        self._target_pid = window_pid(hwnd) if hwnd else 0
        self._closed_reported = True  # a region outlives its window: nothing to report
        self.kind = kind
        self.area = rect
        self._last_rect = None

    def frame_rect(self) -> Optional[Rect]:
        """Return the rectangle of the last frame (the recording frame goes around it)."""
        if self._last_rect is not None:
            return self._last_rect
        if self.area is not None:
            return self.area
        if self.target and w.user32.IsWindow(self.target):
            return window_rect(self.target)
        return None

    def window_title(self, hwnd: int) -> str:
        """Return the title of a window."""
        return window_title(hwnd)

    def pick_under_cursor(self) -> Optional[int]:
        """Return the window under the pointer if it can be a target, else ``None``."""
        hwnd = window_under_cursor()
        if hwnd is None or window_pid(hwnd) == self._own_pid:
            return None
        return hwnd

    def foreground_root(self) -> Optional[int]:
        """Return the top-level window in the foreground (the terminal when Enter was typed)."""
        return _root(w.user32.GetForegroundWindow())

    def retarget(self) -> Optional[Dict[str, Any]]:
        """Switch to the window under the pointer (the "change target" hotkey)."""
        hwnd = self.pick_under_cursor()
        if hwnd is None:
            return None
        self.select(hwnd)
        return {"target": "screen" if self.screen else "window", "title": self.title}

    # -- Backend -----------------------------------------------------------------------------

    def platform(self) -> Dict[str, Any]:
        return {"os": "windows", "session": "win32", "python": _platform.python_version()}

    def capture(self) -> Dict[str, Any]:
        if self.area is not None:
            dpr: Optional[float] = rect_dpr(self.area)
        else:
            dpr = window_dpr(self.target) if self.target else None
        return {"target": self.kind, "title": self.title, "dpr": dpr, "mode": "full"}

    def busy_hotkeys(self) -> List[str]:
        return list(self._input.busy)

    def now(self) -> int:
        return int((time.monotonic() - self._t0) * 1000)

    def grab(self) -> Optional[Frame]:
        if self.area is not None:
            layout = self._area_layout()
            return self._frame(layout) if layout is not None else None
        target = self.target
        if not target:
            return None
        if not w.user32.IsWindow(target):
            if not self._closed_reported:
                self._closed_reported = True
                self._input.events.append(InputEvent(TARGET_CLOSED, self.now()))
            return None
        if w.user32.IsIconic(target) or not w.user32.IsWindowVisible(target):
            return None
        frame_rect = monitor_rect(target) if self.screen else window_rect(target)
        layout = compose(window_stack(target, self._own_pid), target, frame_rect, self.grow, virtual_screen())
        if layout is None:
            return None
        # The title names the screen of the system only when the target is the window itself.
        return self._frame(layout, None if self.screen else window_title(target))

    def _area_layout(self) -> Optional[Layout]:
        """A region or a screen: the frame stays put; the family is tracked while its window lives."""
        area = self.area
        target = self.target
        if target and w.user32.IsWindow(target) and w.user32.IsWindowVisible(target) and not w.user32.IsIconic(target):
            layout = compose(window_stack(target, self._own_pid), target, area, False, virtual_screen())
            if layout is not None:
                return layout
        rect = intersect(area, virtual_screen())
        return Layout(rect, [], False, []) if rect is not None else None

    def _frame(self, layout: Layout, title: Optional[str] = None) -> Frame:
        self._last_rect = layout.rect
        bgrx = self._grabber.grab(layout.rect)
        x, y, width, height = layout.rect
        return Frame(
            t=self.now(), width=width, height=height, pixels=bgrx_to_rgb(bgrx), origin=(x, y),
            windows=layout.windows, overflow=layout.overflow, obscured=layout.obscured, title=title or None,
        )

    def poll_input(self) -> List[InputEvent]:
        events = []
        queue = self._input.events
        while queue:
            events.append(queue.popleft())
        events.sort(key=lambda e: e.t)
        return events

    def wait(self, ms: int) -> None:
        time.sleep(ms / 1000.0)

    def close(self) -> None:
        self._input.stop()
        self._grabber.close()
