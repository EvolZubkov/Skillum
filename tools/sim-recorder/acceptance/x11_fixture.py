"""A small information system for the X11 acceptance run, on bare Xlib through ctypes.

The test desktop has no toolkit for Python, so the fixture draws coloured blocks itself.
What matters to the recorder is the window structure of a real application:

- the main window, managed by KWin, ``_NET_WM_PID`` set;
- a menu and a drop-down list as override-redirect windows of the same connection
  (``_NET_WM_WINDOW_TYPE_POPUP_MENU`` and ``_COMBO``), as Qt and GTK make them;
- a dialog with ``WM_TRANSIENT_FOR`` and ``_NET_WM_WINDOW_TYPE_DIALOG``;
- with ``--toast``, a foreign notification of another process over the window.

Controls: the red block opens the menu (Down moves, Enter opens the dialog), the white
field takes typing, the second white field opens the drop-down list (a click on it picks),
the blue block opens the dialog, Escape or Enter closes the dialog.

The fixture writes the positions of its controls on the root window into a JSON file.

Not part of the recorder package.

Module: acceptance.x11_fixture
"""

from __future__ import annotations

import argparse
import ctypes
import json
import os

x11 = ctypes.CDLL("libX11.so.6")
W = ctypes.c_ulong
P = ctypes.c_void_p


def decl(name, restype, *args):
    fn = getattr(x11, name)
    fn.restype, fn.argtypes = restype, list(args)


decl("XOpenDisplay", P, ctypes.c_char_p)
decl("XDefaultRootWindow", W, P)
decl("XCreateSimpleWindow", W, P, W, ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint, ctypes.c_uint, ctypes.c_ulong, ctypes.c_ulong)
decl("XMapRaised", ctypes.c_int, P, W)
decl("XUnmapWindow", ctypes.c_int, P, W)
decl("XSelectInput", ctypes.c_int, P, W, ctypes.c_long)
decl("XInternAtom", W, P, ctypes.c_char_p, ctypes.c_int)
decl("XChangeProperty", ctypes.c_int, P, W, W, W, ctypes.c_int, ctypes.c_int, ctypes.c_void_p, ctypes.c_int)
decl("XSetTransientForHint", ctypes.c_int, P, W, W)
decl("XCreateGC", P, P, W, ctypes.c_ulong, P)
decl("XSetForeground", ctypes.c_int, P, P, ctypes.c_ulong)
decl("XFillRectangle", ctypes.c_int, P, W, P, ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint)
decl("XNextEvent", ctypes.c_int, P, P)
decl("XFlush", ctypes.c_int, P)
decl("XSync", ctypes.c_int, P, ctypes.c_int)
decl("XMoveWindow", ctypes.c_int, P, W, ctypes.c_int, ctypes.c_int)
decl("XTranslateCoordinates", ctypes.c_int, P, W, W, ctypes.c_int, ctypes.c_int, P, P, P)
decl("XLookupKeysym", ctypes.c_ulong, P, ctypes.c_int)
decl("XChangeWindowAttributes", ctypes.c_int, P, W, ctypes.c_ulong, P)


class XSetWindowAttributes(ctypes.Structure):
    _fields_ = [
        ("background_pixmap", W), ("background_pixel", ctypes.c_ulong), ("border_pixmap", W),
        ("border_pixel", ctypes.c_ulong), ("bit_gravity", ctypes.c_int), ("win_gravity", ctypes.c_int),
        ("backing_store", ctypes.c_int), ("backing_planes", ctypes.c_ulong), ("backing_pixel", ctypes.c_ulong),
        ("save_under", ctypes.c_int), ("event_mask", ctypes.c_long), ("do_not_propagate_mask", ctypes.c_long),
        ("override_redirect", ctypes.c_int), ("colormap", W), ("cursor", W),
    ]


class XAnyEvent(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", ctypes.c_int),
                ("display", P), ("window", W)]


class XButtonEvent(ctypes.Structure):
    _fields_ = XAnyEvent._fields_ + [
        ("root", W), ("subwindow", W), ("time", ctypes.c_ulong), ("x", ctypes.c_int), ("y", ctypes.c_int),
        ("x_root", ctypes.c_int), ("y_root", ctypes.c_int), ("state", ctypes.c_uint), ("button", ctypes.c_uint),
    ]


class XEvent(ctypes.Union):
    _fields_ = [("type", ctypes.c_int), ("any", XAnyEvent), ("button", XButtonEvent), ("pad", ctypes.c_long * 24)]


EXPOSE, BUTTON_PRESS, KEY_PRESS = 12, 4, 2
MASKS = (1 << 15) | (1 << 2) | (1 << 0)  # Exposure | ButtonPress | KeyPress
CW_OVERRIDE_REDIRECT = 1 << 9
CONTROLS = {"menu": (10, 10, 120, 30), "field": (150, 60, 300, 30), "combo": (150, 110, 300, 30), "dialog": (450, 350, 120, 40)}


class Fixture:
    def __init__(self) -> None:
        self.d = x11.XOpenDisplay(None)
        self.root = x11.XDefaultRootWindow(self.d)
        self.gc = x11.XCreateGC(self.d, self.root, 0, None)
        self.typed = 0
        self.windows = {}

    def atom(self, name: str) -> int:
        return x11.XInternAtom(self.d, name.encode(), 0)

    def make(self, x, y, w, h, colour, title, kind, override=False, transient=0, place=False) -> int:
        win = x11.XCreateSimpleWindow(self.d, self.root, x, y, w, h, 0, 0, colour)
        if place:
            # WM_NORMAL_HINTS with USPosition | PPosition: the window manager keeps x, y instead
            # of placing the window itself (18 longs of XSizeHints, the rest zero).
            hints = (ctypes.c_long * 18)(1 | 4, x, y, w, h)
            x11.XChangeProperty(self.d, win, 40, 41, 32, 0, hints, 18)  # WM_NORMAL_HINTS, WM_SIZE_HINTS
        if override:
            attrs = XSetWindowAttributes(override_redirect=1)
            x11.XChangeWindowAttributes(self.d, win, CW_OVERRIDE_REDIRECT, ctypes.byref(attrs))
        name = title.encode("utf-8")
        x11.XChangeProperty(self.d, win, self.atom("_NET_WM_NAME"), self.atom("UTF8_STRING"), 8, 0, name, len(name))
        pid = ctypes.c_long(os.getpid())
        x11.XChangeProperty(self.d, win, self.atom("_NET_WM_PID"), 6, 32, 0, ctypes.byref(pid), 1)
        wtype = ctypes.c_long(self.atom("_NET_WM_WINDOW_TYPE_" + kind))
        x11.XChangeProperty(self.d, win, self.atom("_NET_WM_WINDOW_TYPE"), 4, 32, 0, ctypes.byref(wtype), 1)
        if transient:
            x11.XSetTransientForHint(self.d, win, transient)
        x11.XSelectInput(self.d, win, MASKS)
        return win

    def fill(self, win, rect, colour) -> None:
        x11.XSetForeground(self.d, self.gc, colour)
        x11.XFillRectangle(self.d, win, self.gc, *rect)

    def origin(self, win):
        x, y, child = ctypes.c_int(), ctypes.c_int(), W()
        x11.XTranslateCoordinates(self.d, win, self.root, 0, 0, ctypes.byref(x), ctypes.byref(y), ctypes.byref(child))
        return x.value, y.value

    def draw_main(self) -> None:
        main = self.windows["main"]
        self.fill(main, CONTROLS["menu"], 0xCC3333)
        self.fill(main, CONTROLS["field"], 0xFFFFFF)
        self.fill(main, CONTROLS["combo"], 0xFFFFFF)
        self.fill(main, (420, 110, 30, 30), 0x555555)
        self.fill(main, CONTROLS["dialog"], 0x3355CC)
        for i in range(self.typed):
            self.fill(main, (156 + i * 14, 66, 10, 18), 0x222222)

    def toast(self, x: int, y: int, report: str) -> None:
        win = self.make(x, y, 300, 100, 0x223344, "Уведомление", "NOTIFICATION", override=True)
        x11.XMapRaised(self.d, win)
        x11.XSync(self.d, 0)
        with open(report, "w", encoding="utf-8") as stream:
            json.dump({"toast": win}, stream)
        event = XEvent()
        while True:
            x11.XNextEvent(self.d, ctypes.byref(event))

    def run(self, x: int, y: int, report: str, place: bool = False, width: int = 600) -> None:
        main = self.make(x, y, width, 420, 0xDDDDDD, "Стенд рекордера", "NORMAL", place=place)
        self.windows["main"] = main
        x11.XMapRaised(self.d, main)
        x11.XSync(self.d, 0)
        mx, my = 0, 0
        menu = combo = dialog = None
        menu_item = 0
        event = XEvent()
        while True:
            x11.XNextEvent(self.d, ctypes.byref(event))
            win = event.any.window
            if event.type == EXPOSE and win == main:
                self.draw_main()
                # The window manager reparents and places the window after the first map:
                # the position is reported once it is known, and again if it changes.
                pos = self.origin(main)
                if pos != (0, 0) and pos != (mx, my):
                    mx, my = pos
                    centres = {k: [mx + r[0] + r[2] // 2, my + r[1] + r[3] // 2] for k, r in CONTROLS.items()}
                    with open(report + ".part", "w", encoding="utf-8") as stream:
                        json.dump({"window": main, "controls": centres, "origin": [mx, my]}, stream)
                    os.replace(report + ".part", report)
            elif event.type == EXPOSE and win == menu:
                for i in range(3):
                    self.fill(menu, (4, 4 + i * 38, 192, 34), 0x3377DD if i == menu_item else 0xFFFFFF)
            elif event.type == EXPOSE and win == combo:
                for i in range(3):
                    self.fill(combo, (2, 2 + i * 29, 296, 27), 0xEEEEEE if i % 2 else 0xFFFFFF)
            elif event.type == EXPOSE and win == dialog:
                self.fill(dialog, (240, 160, 100, 36), 0x3355CC)
            elif event.type == BUTTON_PRESS:
                bx, by = event.button.x, event.button.y
                if win == combo:
                    x11.XUnmapWindow(self.d, combo)
                    combo = None
                    self.fill(main, (156, 116, 120, 18), 0x33AA33)
                    continue
                if menu is not None:
                    x11.XUnmapWindow(self.d, menu)
                    menu = None
                if win != main:
                    continue
                if self._inside(bx, by, "menu"):
                    menu_item = 0
                    menu = self.make(mx + 10, my + 42, 200, 120, 0xFFFFFF, "", "POPUP_MENU", override=True)
                    x11.XMapRaised(self.d, menu)
                elif self._inside(bx, by, "combo"):
                    combo = self.make(mx + 150, my + 142, 300, 90, 0xFFFFFF, "", "COMBO", override=True)
                    x11.XMapRaised(self.d, combo)
                elif self._inside(bx, by, "dialog"):
                    dialog = self.open_dialog(main, mx, my)
            elif event.type == KEY_PRESS:
                keysym = x11.XLookupKeysym(ctypes.byref(event), 0)
                if dialog is not None and keysym in (0xFF1B, 0xFF0D):
                    x11.XUnmapWindow(self.d, dialog)
                    dialog = None
                elif menu is not None and keysym == 0xFF54:
                    menu_item = min(2, menu_item + 1)
                    for i in range(3):
                        self.fill(menu, (4, 4 + i * 38, 192, 34), 0x3377DD if i == menu_item else 0xFFFFFF)
                elif menu is not None and keysym == 0xFF0D:
                    x11.XUnmapWindow(self.d, menu)
                    menu = None
                    dialog = self.open_dialog(main, mx, my)
                elif win == main and (0x20 <= keysym <= 0x7E or 0x6C0 <= keysym <= 0x6FF):
                    self.typed += 1
                    self.draw_main()
            x11.XFlush(self.d)

    def open_dialog(self, main: int, mx: int, my: int) -> int:
        dialog = self.make(mx + 120, my + 100, 360, 220, 0xF4F4F4, "Сохранить как", "DIALOG", transient=main)
        x11.XMapRaised(self.d, dialog)
        return dialog

    @staticmethod
    def _inside(x: int, y: int, name: str) -> bool:
        rx, ry, rw, rh = CONTROLS[name]
        return rx <= x < rx + rw and ry <= y < ry + rh


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--report", required=True)
    parser.add_argument("--toast", action="store_true")
    parser.add_argument("--x", type=int, default=200)
    parser.add_argument("--y", type=int, default=150)
    parser.add_argument("--place", action="store_true", help="ask the window manager to keep --x and --y")
    parser.add_argument("--width", type=int, default=600, help="a narrower window clips the controls on the right")
    args = parser.parse_args()
    fixture = Fixture()
    if args.toast:
        fixture.toast(args.x, args.y, args.report)
    else:
        fixture.run(args.x, args.y, args.report, args.place, args.width)


if __name__ == "__main__":
    main()
