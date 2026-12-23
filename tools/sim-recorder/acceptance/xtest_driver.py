"""Mouse and keyboard driver of the X11 acceptance runs, on the XTest extension.

The runs act like an author: move the pointer, click, turn the wheel, press shortcuts and
type. This was ``xdotool``; the target machine must not need any package that the
recorder itself does not need, so the driver talks to ``libXtst`` through ``ctypes``, the
same library the recorder uses for XRecord.

:func:`xdo` takes the subset of ``xdotool`` commands the runs use, so a call site reads
the same: ``mousemove X Y``, ``click N`` (4 and 5 are the wheel), ``mousedown N``,
``mouseup N``, ``key A+B`` and ``type [--delay MS] TEXT``. Several commands may follow
one another in one call.

Module: acceptance.xtest_driver
"""

from __future__ import annotations

import ctypes
import time
from typing import List, Optional

from skillum_recorder.backends import xlib as X

#: ``xdotool`` modifier names and their keysyms.
ALIASES = {"ctrl": "Control_L", "control": "Control_L", "shift": "Shift_L", "alt": "Alt_L", "super": "Super_L"}

#: Pause between a press and a release, as a hand would make it.
PRESS_S = 0.02

_display: Optional[int] = None


def _declare() -> None:
    if X.xtst is None:
        raise OSError("libXtst is not available: the XTest extension is needed to drive the run")
    X.x11.XStringToKeysym.restype = X.KeySym
    X.x11.XStringToKeysym.argtypes = [ctypes.c_char_p]
    X.xtst.XTestFakeMotionEvent.restype = ctypes.c_int
    X.xtst.XTestFakeMotionEvent.argtypes = [X.Display_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
    X.xtst.XTestFakeButtonEvent.restype = ctypes.c_int
    X.xtst.XTestFakeButtonEvent.argtypes = [X.Display_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
    X.xtst.XTestFakeKeyEvent.restype = ctypes.c_int
    X.xtst.XTestFakeKeyEvent.argtypes = [X.Display_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]


def display() -> int:
    """Open the display of ``$DISPLAY`` once and return it."""
    global _display
    if _display is None:
        _declare()
        _display = X.x11.XOpenDisplay(None)
        if not _display:
            raise OSError("cannot open the X display")
    return _display


def _sync() -> None:
    X.x11.XSync(display(), 0)


def keycode(name: str) -> int:
    """Return the keycode of a key named like ``xdotool`` names it (``Return``, ``ctrl``, ``a``)."""
    keysym = X.x11.XStringToKeysym(ALIASES.get(name.lower(), name).encode("ascii"))
    code = X.x11.XKeysymToKeycode(display(), keysym) if keysym else 0
    if not code:
        raise ValueError("no key for %r" % name)
    return code


def move(x: int, y: int) -> None:
    """Move the pointer to a screen point."""
    X.xtst.XTestFakeMotionEvent(display(), -1, x, y, 0)
    _sync()


def button(number: int, press: bool) -> None:
    """Press or release a mouse button (1 left, 3 right, 4 and 5 the wheel)."""
    X.xtst.XTestFakeButtonEvent(display(), number, 1 if press else 0, 0)
    _sync()


def click(number: int) -> None:
    """Press and release a mouse button."""
    button(number, True)
    time.sleep(PRESS_S)
    button(number, False)


def combo(keys: List[str]) -> None:
    """Press keys in order and release them in reverse, like ``xdotool key ctrl+s``."""
    codes = [keycode(k) for k in keys]
    for code in codes:
        X.xtst.XTestFakeKeyEvent(display(), code, 1, 0)
        _sync()
    time.sleep(PRESS_S)
    for code in reversed(codes):
        X.xtst.XTestFakeKeyEvent(display(), code, 0, 0)
        _sync()


def type_text(text: str, delay_ms: int = 12) -> None:
    """Type Latin letters and digits, one key per character (upper case with Shift)."""
    for char in text:
        combo(["shift", char.lower()] if char.isupper() else [char])
        time.sleep(delay_ms / 1000.0)


def xdo(*args: str) -> None:
    """Run ``xdotool``-like commands; see the module description for the subset."""
    rest = list(args)
    while rest:
        command = rest.pop(0)
        if command == "mousemove":
            move(int(rest.pop(0)), int(rest.pop(0)))
        elif command == "click":
            click(int(rest.pop(0)))
        elif command in ("mousedown", "mouseup"):
            button(int(rest.pop(0)), command == "mousedown")
        elif command == "key":
            combo(rest.pop(0).split("+"))
        elif command == "type":
            delay = 12
            if rest and rest[0] == "--delay":
                rest.pop(0)
                delay = int(rest.pop(0))
            type_text(rest.pop(0), delay)
        else:
            raise ValueError("unknown command %r" % command)
