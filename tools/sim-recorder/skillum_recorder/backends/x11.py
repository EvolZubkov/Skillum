"""The Linux X11 layer: root-window capture, the EWMH window family, XRecord input, XGrabKey.

What it does (sections 4, 4.1, 5 and 6.3 of ``recorder.md``):

- a frame is the SCREEN inside the target rectangle (``XGetImage`` of the root window),
  so menus and dialogs, which are windows of their own, are in the picture; under KWin
  compositing the root window gives what is on the screen;
- the target rectangle is the client window with the window manager's frame
  (``_NET_FRAME_EXTENTS``), or without the invisible shadow of a client-side decorated
  window (``_GTK_FRAME_EXTENTS``);
- the stack comes from ``XQueryTree`` of the root window, which holds window manager
  frames and override-redirect windows (menus, tooltips) in Z order; the family is the
  same ``_NET_WM_PID``, the same X connection (resource id base) and ``WM_TRANSIENT_FOR``;
- mouse and keyboard come from XRecord (``libXtst``) on a thread with displays of its
  own; the recorder hotkeys are passive grabs (``XGrabKey``), so the information system
  never receives them;
- ``capture.dpr`` is ``Xft.dpi`` / 96, or 1 when the resource is not set;
- the recorder's own panel cannot be hidden from ``XGetImage``, so the interface keeps it
  outside the target; where it still lies over the frame (the strip of a whole-screen
  target, a panel dragged over the target) its place is painted, frame after frame, with
  the same place of the previous frame (:func:`skillum_recorder.geometry.cover`), back to the screen frozen by the
  picker.

Module: skillum_recorder.backends.x11
"""

from __future__ import annotations

import ctypes
import os
import platform as _platform
import select
import struct
import threading
import time
from collections import deque
from typing import Any, Deque, Dict, FrozenSet, List, Optional, Tuple

from ..frames import Frame, Rect
from ..geometry import Layout, StackWindow, compose, cover, intersect
from ..keys import MODIFIERS
from ..png import bgrx_to_rgb
from . import xlib as X
from .base import CLICK, HOTKEY, KEY_DOWN, KEY_UP, TARGET_CLOSED, WHEEL, Backend, InputEvent
from .x11rules import (
    SHELL_TYPES, first_name, group_of, keysym_char, layout_toggle, level_for, resource_base, state_modifiers, window_kind,
)

X.x11.XInitThreads()

_errors: Dict[int, int] = {}


def _on_error(display: int, event: Any) -> int:
    # The default handler exits the process: a window that vanished between two calls
    # must only make the second call fail.
    _errors[display or 0] = event.contents.error_code
    return 0


_ERROR_HANDLER = X.ERROR_HANDLER(_on_error)
X.x11.XSetErrorHandler(_ERROR_HANDLER)

_HOTKEY_MODS = frozenset({"Ctrl", "Shift", "Alt"})
_HOTKEY_KEYSYMS = {"S": 0x73, "P": 0x70, "T": 0x74, "D": 0x64}
_BUTTONS = {1: "left", 2: "middle", 3: "right"}
_WHEEL = {4: (0, -120), 5: (0, 120), 6: (-120, 0), 7: (120, 0)}
_MAX_LAG_MS = 5000


def session_type() -> str:
    """Return the graphical session: ``x11``, ``wayland`` or ``unknown``."""
    kind = os.environ.get("XDG_SESSION_TYPE", "").lower()
    if kind in ("x11", "wayland"):
        return kind
    if os.environ.get("WAYLAND_DISPLAY"):
        return "wayland"
    return "x11" if os.environ.get("DISPLAY") else "unknown"


class Connection:
    """One display connection with helpers for properties and window geometry.

    Args:
        name: Display name; ``$DISPLAY`` by default.

    Raises:
        OSError: When the display cannot be opened.
    """

    def __init__(self, name: Optional[str] = None) -> None:
        self.dpy = X.x11.XOpenDisplay(name.encode() if name else None)
        if not self.dpy:
            raise OSError("cannot open the X display %r" % (name or os.environ.get("DISPLAY", "")))
        self.root = X.x11.XDefaultRootWindow(self.dpy)
        screen = X.x11.XDefaultScreen(self.dpy)
        self.width = X.x11.XDisplayWidth(self.dpy, screen)
        self.height = X.x11.XDisplayHeight(self.dpy, screen)
        self._atoms: Dict[str, int] = {}
        self._names: Dict[int, str] = {}

    def close(self) -> None:
        """Close the connection."""
        if self.dpy:
            X.x11.XCloseDisplay(self.dpy)
            self.dpy = None

    def atom(self, name: str) -> int:
        """Return the atom of a name, interned on first use."""
        if name not in self._atoms:
            self._atoms[name] = X.x11.XInternAtom(self.dpy, name.encode(), False)
        return self._atoms[name]

    def atom_name(self, atom: int) -> str:
        """Return the name of an atom."""
        if atom not in self._names:
            ptr = X.x11.XGetAtomName(self.dpy, atom)
            self._names[atom] = ctypes.string_at(ptr).decode("utf-8", "replace") if ptr else ""
            if ptr:
                X.x11.XFree(ptr)
        return self._names[atom]

    def prop(self, window: int, name: str, max_items: int = 1024) -> Tuple[int, int, Any]:
        """Read a window property.

        Args:
            window: The window.
            name: Property name.
            max_items: How many 32-bit units to read at most.

        Returns:
            ``(type, format, value)``: ``value`` is ``bytes`` for format 8 and a list of
            integers for formats 16 and 32; ``(0, 0, None)`` when the property is missing.
        """
        actual, fmt = X.Atom(), ctypes.c_int()
        count, after, data = ctypes.c_ulong(), ctypes.c_ulong(), ctypes.c_void_p()
        status = X.x11.XGetWindowProperty(
            self.dpy, window, self.atom(name), 0, max_items, False, X.AnyPropertyType,
            ctypes.byref(actual), ctypes.byref(fmt), ctypes.byref(count), ctypes.byref(after), ctypes.byref(data),
        )
        if status != 0 or not data.value:
            return 0, 0, None
        try:
            n = count.value
            if fmt.value == 8:
                value: Any = ctypes.string_at(data.value, n)
            elif fmt.value == 16:
                value = list((ctypes.c_ushort * n).from_address(data.value))
            elif fmt.value == 32:
                # Format 32 comes as C longs, 8 bytes each on 64-bit systems.
                value = list((ctypes.c_ulong * n).from_address(data.value))
            else:
                value = None
            return actual.value, fmt.value, value
        finally:
            X.x11.XFree(data)

    def xkb_options(self) -> str:
        """Return the XKB options of the server (``_XKB_RULES_NAMES`` of the root window)."""
        _, fmt, value = self.prop(self.root, "_XKB_RULES_NAMES")
        if fmt != 8 or not value:
            return ""
        fields = value.split(b"\0")  # rules, model, layout, variant, options
        return fields[4].decode("ascii", "replace") if len(fields) > 4 else ""

    def cardinals(self, window: int, name: str) -> List[int]:
        """Read a list of 32-bit values (``CARDINAL``, ``WINDOW``, ``ATOM``)."""
        _, fmt, value = self.prop(window, name)
        return list(value) if fmt == 32 and value else []

    def text(self, window: int) -> str:
        """Return a window title: ``_NET_WM_NAME``, else ``WM_NAME``."""
        for name in ("_NET_WM_NAME", "WM_NAME"):
            _, fmt, value = self.prop(window, name)
            if fmt == 8 and value:
                return value.decode("utf-8", "replace")
        return ""

    def attributes(self, window: int) -> Optional[Any]:
        """Return ``XWindowAttributes`` of a window, or ``None`` when it is gone."""
        attrs = X.XWindowAttributes()
        if not X.x11.XGetWindowAttributes(self.dpy, window, ctypes.byref(attrs)):
            return None
        return attrs

    def children(self, window: int) -> List[int]:
        """Return the children of a window, bottom to top."""
        root, parent, kids, n = X.Window(), X.Window(), ctypes.c_void_p(), ctypes.c_uint()
        if not X.x11.XQueryTree(self.dpy, window, ctypes.byref(root), ctypes.byref(parent), ctypes.byref(kids), ctypes.byref(n)):
            return []
        try:
            return list((X.Window * n.value).from_address(kids.value)) if kids.value and n.value else []
        finally:
            if kids.value:
                X.x11.XFree(kids)

    def parent(self, window: int) -> int:
        """Return the parent of a window, 0 when it is gone."""
        root, parent, kids, n = X.Window(), X.Window(), ctypes.c_void_p(), ctypes.c_uint()
        if not X.x11.XQueryTree(self.dpy, window, ctypes.byref(root), ctypes.byref(parent), ctypes.byref(kids), ctypes.byref(n)):
            return 0
        if kids.value:
            X.x11.XFree(kids)
        return parent.value

    def origin(self, window: int) -> Tuple[int, int]:
        """Return the position of a window's top-left corner on the root window."""
        x, y, child = ctypes.c_int(), ctypes.c_int(), X.Window()
        X.x11.XTranslateCoordinates(self.dpy, window, self.root, 0, 0, ctypes.byref(x), ctypes.byref(y), ctypes.byref(child))
        return x.value, y.value

    def pid(self, window: int) -> int:
        """Return ``_NET_WM_PID`` of a window, 0 when it is not set."""
        values = self.cardinals(window, "_NET_WM_PID")
        return values[0] if values else 0

    def active_window(self) -> int:
        """Return ``_NET_ACTIVE_WINDOW``, 0 when there is none."""
        values = self.cardinals(self.root, "_NET_ACTIVE_WINDOW")
        return values[0] if values else 0

    def client_rect(self, client: int, attrs: Any) -> Rect:
        """Return what the user sees of a managed window: with the frame, without shadows."""
        x, y = self.origin(client)
        width, height = attrs.width, attrs.height
        gtk = self.cardinals(client, "_GTK_FRAME_EXTENTS")
        if len(gtk) == 4:
            left, right, top, bottom = gtk
            return (x + left, y + top, width - left - right, height - top - bottom)
        ext = self.cardinals(client, "_NET_FRAME_EXTENTS")
        if len(ext) == 4:
            left, right, top, bottom = ext
            return (x - left, y - top, width + left + right, height + top + bottom)
        return (x, y, width, height)

    def dpr(self) -> Optional[float]:
        """Return ``Xft.dpi`` / 96, or 1 when the resource is not set."""
        resources = X.x11.XResourceManagerString(self.dpy)
        for line in (resources or b"").decode("utf-8", "replace").splitlines():
            key, _, value = line.partition(":")
            if key.strip() == "Xft.dpi":
                try:
                    return round(float(value.strip()) / 96.0, 4)
                except ValueError:
                    break
        return 1.0

    def monitor_rect(self, rect: Rect) -> Rect:
        """Return the monitor that holds the centre of a rectangle, or the whole X screen."""
        screen = (0, 0, self.width, self.height)
        if X.xrandr is None:
            return screen
        count = ctypes.c_int()
        monitors = X.xrandr.XRRGetMonitors(self.dpy, self.root, True, ctypes.byref(count))
        if not monitors:
            return screen
        try:
            cx, cy = rect[0] + rect[2] // 2, rect[1] + rect[3] // 2
            for i in range(count.value):
                m = monitors[i]
                if m.x <= cx < m.x + m.width and m.y <= cy < m.y + m.height:
                    return (m.x, m.y, m.width, m.height)
            return screen
        finally:
            X.xrandr.XRRFreeMonitors(monitors)

    def monitors(self) -> List[Rect]:
        """Return the monitors (XRandR 1.5), or the whole X screen as one."""
        screen = (0, 0, self.width, self.height)
        if X.xrandr is None:
            return [screen]
        count = ctypes.c_int()
        monitors = X.xrandr.XRRGetMonitors(self.dpy, self.root, True, ctypes.byref(count))
        if not monitors:
            return [screen]
        try:
            found = [(monitors[i].x, monitors[i].y, monitors[i].width, monitors[i].height) for i in range(count.value)]
        finally:
            X.xrandr.XRRFreeMonitors(monitors)
        return found or [screen]

    def work_area(self, monitor: Rect) -> Rect:
        """Return the part of a monitor without the panels of the desktop (``_NET_WORKAREA``)."""
        area = self.cardinals(self.root, "_NET_WORKAREA")
        if len(area) >= 4:
            found = intersect(monitor, tuple(int(v) for v in area[:4]))  # type: ignore[arg-type]
            if found is not None:
                return found
        return monitor

    def grab_bgrx(self, rect: Rect) -> bytes:
        """Return the pixels of a rectangle of the root window as BGRX rows.

        Raises:
            OSError: When the server refuses or the pixel format is not 32-bit.
        """
        x, y, width, height = rect
        image = X.x11.XGetImage(self.dpy, self.root, x, y, width, height, X.AllPlanes, X.ZPixmap)
        if not image:
            raise OSError("XGetImage failed for %r" % (rect,))
        try:
            img = image.contents
            if img.bits_per_pixel != 32:
                raise OSError("unsupported pixel format: %d bits" % img.bits_per_pixel)
            row = width * 4
            if img.bytes_per_line == row:
                raw = ctypes.string_at(img.data, row * height)
            else:
                raw = b"".join(ctypes.string_at(img.data + r * img.bytes_per_line, row) for r in range(height))
            if img.byte_order == 0:
                return raw
            out = bytearray(len(raw))  # MSBFirst: X R G B in memory
            out[0::4], out[1::4], out[2::4], out[3::4] = raw[3::4], raw[2::4], raw[1::4], raw[0::4]
            return bytes(out)
        finally:
            X.destroy_image(image)

    def grab(self, rect: Rect) -> bytes:
        """Return the RGB pixels of a rectangle of the root window.

        Args:
            rect: The rectangle, inside the root window.

        Returns:
            ``w * h * 3`` bytes, rows top to bottom.

        Raises:
            OSError: When the server refuses or the pixel format is not 32-bit.
        """
        x, y, width, height = rect
        image = X.x11.XGetImage(self.dpy, self.root, x, y, width, height, X.AllPlanes, X.ZPixmap)
        if not image:
            raise OSError("XGetImage failed for %r" % (rect,))
        try:
            img = image.contents
            if img.bits_per_pixel != 32:
                raise OSError("unsupported pixel format: %d bits" % img.bits_per_pixel)
            row = width * 4
            if img.bytes_per_line == row:
                raw = ctypes.string_at(img.data, row * height)
            else:
                raw = b"".join(ctypes.string_at(img.data + r * img.bytes_per_line, row) for r in range(height))
            if img.byte_order == 0:  # LSBFirst: B G R X in memory
                return bgrx_to_rgb(raw)
            rgb = bytearray(width * height * 3)
            rgb[0::3], rgb[1::3], rgb[2::3] = raw[1::4], raw[2::4], raw[3::4]
            return bytes(rgb)
        finally:
            X.destroy_image(image)


def _frames_to_clients(conn: Connection) -> Tuple[Dict[int, int], List[int]]:
    clients = conn.cardinals(conn.root, "_NET_CLIENT_LIST")
    frames: Dict[int, int] = {}
    for client in clients:
        window, hops = client, 0
        while hops < 16:
            parent = conn.parent(window)
            if not parent or parent == conn.root:
                break
            window, hops = parent, hops + 1
        frames[window] = client
    return frames, clients


def top_client(conn: Connection, window: int) -> int:
    """Return the managed client of a top-level window (a frame), or the window itself."""
    frames, _ = _frames_to_clients(conn)
    return frames.get(window, window)


def window_stack(conn: Connection, target: int, own_pid: int) -> List[StackWindow]:
    """Read the visible top-level windows, topmost first, and mark the target's family.

    Args:
        conn: The display connection.
        target: The target client window.
        own_pid: The recorder's process id; its windows are left out.

    Returns:
        The stack for :func:`skillum_recorder.geometry.compose`.
    """
    frames, clients = _frames_to_clients(conn)
    client_set = set(clients)
    hidden = conn.atom("_NET_WM_STATE_HIDDEN")
    entries = []
    for child in conn.children(conn.root):
        attrs = conn.attributes(child)
        if attrs is None or attrs.class_ == X.InputOnly or attrs.map_state != X.IsViewable:
            continue
        if attrs.override_redirect:
            handle = child
            rect: Rect = (attrs.x, attrs.y, attrs.width + 2 * attrs.border_width, attrs.height + 2 * attrs.border_width)
        else:
            handle = frames.get(child) or (child if child in client_set else 0)
            if not handle:
                continue
            if hidden in conn.cardinals(handle, "_NET_WM_STATE"):
                continue
            client_attrs = conn.attributes(handle)
            if client_attrs is None:
                continue
            rect = conn.client_rect(handle, client_attrs)
        if rect[2] <= 0 or rect[3] <= 0:
            continue
        pid = conn.pid(handle)
        if pid and pid == own_pid:
            continue
        types = [conn.atom_name(a) for a in conn.cardinals(handle, "_NET_WM_WINDOW_TYPE")]
        transient = conn.cardinals(handle, "WM_TRANSIENT_FOR")
        entries.append((handle, rect, pid, types, transient[0] if transient else 0, bool(attrs.override_redirect)))
    target_pid = conn.pid(target)
    target_base = resource_base(target)
    family = {target}
    for handle, _rect, pid, types, _tr, _or in entries:
        if SHELL_TYPES.intersection(types):
            continue
        if (pid and pid == target_pid) or resource_base(handle) == target_base:
            family.add(handle)
    changed = True
    while changed:
        changed = False
        for handle, _rect, _pid, types, transient, _or in entries:
            if handle not in family and transient in family and not SHELL_TYPES.intersection(types):
                family.add(handle)
                changed = True
    stack = []
    for handle, rect, _pid, types, transient, override in reversed(entries):
        is_family = handle in family
        kind = window_kind(types, override, bool(transient)) if is_family else "main"
        stack.append(StackWindow(handle, rect, is_family, kind))
    return stack


def pick_list(conn: Connection, own_pid: int) -> List[Tuple[int, Rect, str, bool]]:
    """Read the windows the picker can highlight, topmost first.

    Args:
        conn: The display connection.
        own_pid: The recorder's process; its windows are left out.

    Returns:
        ``(client, rect, title, selectable)``: menus, the desktop and the panels of the
        desktop are in the list, so that what lies under them is not highlighted, but they
        cannot be chosen.
    """
    frames, clients = _frames_to_clients(conn)
    client_set = set(clients)
    hidden = conn.atom("_NET_WM_STATE_HIDDEN")
    found = []
    for child in reversed(conn.children(conn.root)):
        attrs = conn.attributes(child)
        if attrs is None or attrs.class_ == X.InputOnly or attrs.map_state != X.IsViewable:
            continue
        if attrs.override_redirect:
            if conn.pid(child) == own_pid:
                continue
            found.append((child, (attrs.x, attrs.y, attrs.width, attrs.height), "", False))
            continue
        handle = frames.get(child) or (child if child in client_set else 0)
        if not handle or hidden in conn.cardinals(handle, "_NET_WM_STATE"):
            continue
        client_attrs = conn.attributes(handle)
        if client_attrs is None:
            continue
        pid = conn.pid(handle)
        if pid and pid == own_pid:
            continue
        types = {conn.atom_name(a) for a in conn.cardinals(handle, "_NET_WM_WINDOW_TYPE")}
        rect = conn.client_rect(handle, client_attrs)
        if rect[2] > 0 and rect[3] > 0:
            found.append((handle, rect, conn.text(handle), not SHELL_TYPES & types))
    return found


class InputThread(threading.Thread):
    """XRecord input and hotkey grabs on a thread with two display connections of its own.

    Args:
        clock: The backend clock, milliseconds since the start.
        accept_keys: Called with the control connection on every key event; keys are kept
            only while it returns ``True`` (the target's application is active).
        dpr: Display scale, for the double-click distance.
    """

    def __init__(self, clock, accept_keys, dpr: float = 1.0) -> None:
        super().__init__(name="recorder-input", daemon=True)
        self._clock = clock
        self._accept_keys = accept_keys
        self.events: Deque[InputEvent] = deque()
        self.busy: List[str] = []
        self.has_input = X.xtst is not None
        self.ready = threading.Event()
        self.error: Optional[str] = None
        self._halt = threading.Event()
        self._offset: Optional[int] = None
        self._last_t = 0
        self._last_click: Optional[Tuple[str, int, int, int]] = None
        self._dbl_px = max(4, int(4 * dpr))
        self._swallowed: set = set()
        self._hotkey_codes: Dict[int, str] = {}
        self._callback = X.RECORD_CALLBACK(self._on_record)
        self.ctrl: Optional[Connection] = None

    def _stamp(self, server_time: int) -> int:
        # arrival - server time = clock offset + delivery delay; the smallest seen is the offset.
        now = self._clock()
        seen = now - server_time
        if self._offset is None or seen < self._offset:
            self._offset = seen
        t = server_time + self._offset
        if now - t > _MAX_LAG_MS:
            t = now
        t = max(t, self._last_t, 0)
        self._last_t = t
        return t

    def _on_record(self, _closure: int, data_p: Any) -> None:
        try:
            data = data_p.contents
            if data.category == X.XRecordFromServer and data.data_len * 4 >= 32:
                raw = ctypes.string_at(data.data, 32)
                kind, detail, _seq, server_time = struct.unpack_from("=BBHI", raw, 0)
                root_x, root_y = struct.unpack_from("=hh", raw, 20)
                (state,) = struct.unpack_from("=H", raw, 28)
                kind &= 0x7F
                if kind == X.ButtonPress:
                    self._button(self._stamp(server_time), detail, root_x, root_y)
                elif kind in (X.KeyPress, X.KeyRelease):
                    self._key(server_time, detail, state, kind == X.KeyPress)
        except Exception:  # noqa: BLE001 - a broken event must not stop the recording
            pass
        finally:
            X.xtst.XRecordFreeData(data_p)

    def _button(self, t: int, button: int, x: int, y: int) -> None:
        if button in _WHEEL:
            dx, dy = _WHEEL[button]
            self.events.append(InputEvent(WHEEL, t, x=x, y=y, dx=dx, dy=dy))
            return
        name = _BUTTONS.get(button)
        if name is None:
            return
        last = self._last_click
        double = bool(last and last[0] == name and t - last[1] <= 400
                      and abs(x - last[2]) <= self._dbl_px and abs(y - last[3]) <= self._dbl_px)
        self._last_click = None if double else (name, t, x, y)
        self.events.append(InputEvent(CLICK, t, x=x, y=y, button=name, double=double))

    def _keysym(self, keycode: int, group: int, level: int) -> int:
        return X.x11.XkbKeycodeToKeysym(self.ctrl.dpy, keycode, group, level)

    def _key(self, server_time: int, keycode: int, state: int, down: bool) -> None:
        name = first_name(self._keysym(keycode, g, 0) for g in range(4))
        own = name if name in MODIFIERS else None
        mods = state_modifiers(state, own)
        if keycode in self._hotkey_codes and down and mods == _HOTKEY_MODS:
            self._swallowed.add(keycode)
            return
        if not down and keycode in self._swallowed:
            self._swallowed.discard(keycode)
            return
        if name is None or not self._accept_keys(self.ctrl):
            return
        t = self._stamp(server_time)
        if not down:
            self.events.append(InputEvent(KEY_UP, t, name=name))
            return
        char = None
        if own is None:
            group = group_of(state)
            base = self._keysym(keycode, group, 0) or self._keysym(keycode, 0, 0)
            level = level_for(state, base)
            keysym = self._keysym(keycode, group, level) or self._keysym(keycode, group, level & 1) or base
            char = keysym_char(keysym)
        self.events.append(InputEvent(KEY_DOWN, t, name=name, modifiers=mods, char=char))

    def _grab_hotkeys(self) -> None:
        conn = self.ctrl
        base = X.ControlMask | X.ShiftMask | X.Mod1Mask
        for letter, keysym in sorted(_HOTKEY_KEYSYMS.items()):
            code = X.x11.XKeysymToKeycode(conn.dpy, keysym)
            if not code:
                self.busy.append(letter)
                continue
            _errors.pop(conn.dpy, None)
            # Grab with every combination of CapsLock and NumLock, or the hotkey dies when one is on.
            for extra in (0, X.LockMask, X.Mod2Mask, X.LockMask | X.Mod2Mask):
                X.x11.XGrabKey(conn.dpy, code, base | extra, conn.root, False, X.GrabModeAsync, X.GrabModeAsync)
            X.x11.XSync(conn.dpy, False)
            if _errors.pop(conn.dpy, None) == X.BadAccess:
                self.busy.append(letter)
                for extra in (0, X.LockMask, X.Mod2Mask, X.LockMask | X.Mod2Mask):
                    X.x11.XUngrabKey(conn.dpy, code, base | extra, conn.root)
            else:
                self._hotkey_codes[code] = letter

    def run(self) -> None:
        try:
            self.ctrl = Connection()
            data = Connection() if self.has_input else None
        except OSError as error:
            self.error = str(error)
            self.ready.set()
            return
        self._grab_hotkeys()
        context = 0
        if data is not None:
            major, minor = ctypes.c_int(), ctypes.c_int()
            if not X.xtst.XRecordQueryVersion(self.ctrl.dpy, ctypes.byref(major), ctypes.byref(minor)):
                self.has_input = False
            else:
                rng = X.xtst.XRecordAllocRange()
                rng.contents.device_events.first = X.KeyPress
                rng.contents.device_events.last = X.ButtonPress
                clients = ctypes.c_ulong(X.XRecordAllClients)
                ranges = (ctypes.POINTER(X.XRecordRange) * 1)(rng)
                context = X.xtst.XRecordCreateContext(self.ctrl.dpy, 0, ctypes.byref(clients), 1, ranges, 1)
                X.x11.XFree(rng)
                X.x11.XSync(self.ctrl.dpy, False)
                if not context or not X.xtst.XRecordEnableContextAsync(data.dpy, context, self._callback, None):
                    self.has_input = False
                    context = 0
        self.ready.set()
        fds = [X.x11.XConnectionNumber(self.ctrl.dpy)]
        if context:
            fds.append(X.x11.XConnectionNumber(data.dpy))
        event = X.XEvent()
        while not self._halt.is_set():
            if context:
                X.xtst.XRecordProcessReplies(data.dpy)
            while X.x11.XPending(self.ctrl.dpy):
                X.x11.XNextEvent(self.ctrl.dpy, ctypes.byref(event))
                if event.type == X.KeyPress and event.xkey.keycode in self._hotkey_codes:
                    self.events.append(InputEvent(HOTKEY, self._clock(), name=self._hotkey_codes[event.xkey.keycode]))
            select.select(fds, [], [], 0.05)
        if context:
            X.xtst.XRecordDisableContext(self.ctrl.dpy, context)
            X.x11.XSync(self.ctrl.dpy, False)
            X.xtst.XRecordFreeContext(self.ctrl.dpy, context)
        if data is not None:
            data.close()
        self.ctrl.close()

    def stop(self) -> None:
        """End the loop and release the grabs and the record context."""
        self._halt.set()
        self.join(2.0)


class X11Backend(Backend):
    """Capture and input in an X11 session.

    Args:
        screen: The frame is the monitor of the target window (``--screen``).
        grow: Extend frames to the family windows that cross the border (``--grow``).

    Raises:
        OSError: When the X display cannot be opened.
    """

    def __init__(self, screen: bool = False, grow: bool = False) -> None:
        self.screen = screen
        self.grow = grow
        self.conn = Connection()
        self.target: Optional[int] = None
        self.title: Optional[str] = None
        #: ``window``, ``region`` or ``screen``: what the picker chose.
        self.kind = "screen" if screen else "window"
        #: The fixed rectangle of a region or a screen target.
        self.area: Optional[Rect] = None
        #: Screen rectangles of the recorder's windows to paint over in frames.
        self.holes: Optional[Any] = None
        #: The screen frozen by the picker, RGB: the first source for :func:`cover`.
        self.backdrop: Optional[Tuple[Rect, bytes]] = None
        self._prev: Optional[Tuple[Rect, bytes]] = None
        self._last_rect: Optional[Rect] = None
        self._target_pid = 0
        self._own_pid = os.getpid()
        self._closed_reported = False
        self._t0 = time.monotonic()
        self._dpr = self.conn.dpr()
        self._input = InputThread(self.now, self._keys_to_target, self._dpr or 1.0)
        self._input.start()
        self._input.ready.wait(5.0)
        if self._input.error:
            raise OSError(self._input.error)

    @property
    def has_input(self) -> bool:
        """Mouse and keyboard are recorded (XRecord is available)."""
        return self._input.has_input

    def _belongs(self, conn: Connection, window: int) -> bool:
        if not self.target or not window:
            return False
        client = top_client(conn, window)
        pid = conn.pid(client)
        return client == self.target or (bool(pid) and pid == self._target_pid) or resource_base(client) == resource_base(self.target)

    def _keys_to_target(self, conn: Connection) -> bool:
        return self._belongs(conn, conn.active_window())

    # -- target ------------------------------------------------------------------------------

    def select(self, window: int) -> None:
        """Make a client window the target."""
        self.target = window
        self.title = self.conn.text(window)
        self._target_pid = self.conn.pid(window)
        self._closed_reported = False
        self._last_rect = None

    def select_target(self, kind: str, rect: Rect, window: Optional[int]) -> None:
        """Make a target of the picker the target.

        Args:
            kind: ``window``, ``region`` or ``screen``.
            rect: The region or the monitor; ignored for a window.
            window: The client window; for a region or a screen, the window of the
                information system it was chosen over (its family is tracked), or ``None``.
        """
        self.kind = kind
        self._prev = None
        if kind == "window" and window:
            self.screen = False
            self.area = None
            self.select(window)
            return
        self.target = window or None
        self.title = self.conn.text(window) if window else None
        self._target_pid = self.conn.pid(window) if window else 0
        self._closed_reported = True  # a region outlives its window: nothing to report
        self.area = rect
        self._last_rect = None

    def frame_rect(self) -> Optional[Rect]:
        """Return the rectangle of the last frame (the recording frame goes around it)."""
        if self._last_rect is not None:
            return self._last_rect
        if self.area is not None:
            return self.area
        if self.target:
            attrs = self.conn.attributes(self.target)
            if attrs is not None:
                return self.conn.client_rect(self.target, attrs)
        return None

    def window_title(self, window: int) -> str:
        """Return the title of a window."""
        return self.conn.text(window)

    def pick_under_cursor(self) -> Optional[int]:
        """Return the client window under the pointer if it can be a target, else ``None``."""
        conn = self.conn
        root, child = X.Window(), X.Window()
        rx, ry, wx, wy, mask = ctypes.c_int(), ctypes.c_int(), ctypes.c_int(), ctypes.c_int(), ctypes.c_uint()
        X.x11.XQueryPointer(conn.dpy, conn.root, ctypes.byref(root), ctypes.byref(child), ctypes.byref(rx),
                            ctypes.byref(ry), ctypes.byref(wx), ctypes.byref(wy), ctypes.byref(mask))
        if not child.value:
            return None
        client = top_client(conn, child.value)
        attrs = conn.attributes(client)
        if attrs is None or attrs.override_redirect:
            return None
        types = {conn.atom_name(a) for a in conn.cardinals(client, "_NET_WM_WINDOW_TYPE")}
        if SHELL_TYPES & types or (conn.pid(client) == self._own_pid):
            return None
        return client

    def foreground_root(self) -> Optional[int]:
        """Return the active client window (the terminal when Enter was typed)."""
        return self.conn.active_window() or None

    def retarget(self) -> Optional[Dict[str, Any]]:
        """Switch to the window under the pointer (the "change target" hotkey)."""
        window = self.pick_under_cursor()
        if window is None:
            return None
        self.select(window)
        return {"target": "screen" if self.screen else "window", "title": self.title}

    # -- Backend -----------------------------------------------------------------------------

    def platform(self) -> Dict[str, Any]:
        return {"os": "linux", "session": "x11", "python": _platform.python_version()}

    def capture(self) -> Dict[str, Any]:
        kind = self.kind if self.area is not None else ("screen" if self.screen else "window")
        return {"target": kind, "title": self.title, "dpr": self._dpr, "mode": "full"}

    def busy_hotkeys(self) -> List[str]:
        return list(self._input.busy)

    def hotkey_conflict(self) -> Optional[str]:
        return layout_toggle(self.conn.xkb_options())

    def now(self) -> int:
        return int((time.monotonic() - self._t0) * 1000)

    def _area_layout(self) -> Optional[Layout]:
        """A region or a screen: the frame stays put; the family is tracked while its window lives."""
        area = self.area
        assert area is not None
        bounds = (0, 0, self.conn.width, self.conn.height)
        target = self.target
        if target:
            attrs = self.conn.attributes(target)
            if attrs is not None and attrs.map_state == X.IsViewable:
                layout = compose(window_stack(self.conn, target, self._own_pid), target, area, False, bounds)
                if layout is not None:
                    return layout
        rect = intersect(area, bounds)
        return Layout(rect, [], False, []) if rect is not None else None

    def _frame(self, layout: Layout, title: Optional[str] = None) -> Optional[Frame]:
        try:
            pixels = self.conn.grab(layout.rect)
        except OSError:
            return None
        holes = self.holes() if self.holes is not None else []
        if holes:
            sources = [s for s in (self._prev, self.backdrop) if s is not None]
            pixels = cover(pixels, layout.rect, holes, sources)
        self._prev = (layout.rect, pixels)
        self._last_rect = layout.rect
        x, y, width, height = layout.rect
        return Frame(
            t=self.now(), width=width, height=height, pixels=pixels, origin=(x, y),
            windows=layout.windows, overflow=layout.overflow, obscured=layout.obscured, title=title or None,
        )

    def grab(self) -> Optional[Frame]:
        if self.area is not None:
            layout_area = self._area_layout()
            return self._frame(layout_area) if layout_area is not None else None
        target = self.target
        if not target:
            return None
        attrs = self.conn.attributes(target)
        if attrs is None:
            if not self._closed_reported:
                self._closed_reported = True
                self._input.events.append(InputEvent(TARGET_CLOSED, self.now()))
            return None
        if attrs.map_state != X.IsViewable:
            return None
        window_rect = self.conn.client_rect(target, attrs)
        frame_rect = self.conn.monitor_rect(window_rect) if self.screen else window_rect
        bounds = (0, 0, self.conn.width, self.conn.height)
        layout = compose(window_stack(self.conn, target, self._own_pid), target, frame_rect, self.grow, bounds)
        if layout is None or intersect(layout.rect, bounds) is None:
            return None
        # The title names the screen of the system only when the target is the window itself.
        return self._frame(layout, None if self.screen else self.conn.text(target))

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
        self.conn.close()
