"""ctypes declarations of libX11, libXtst (XRecord) and libXrandr the X11 layer calls.

``libX11`` is required; ``libXtst`` and ``libXrandr`` are optional: without the first
the recorder works without mouse and keyboard, without the second the "screen" target is
the whole X screen. They are system libraries of the graphical desktop, not pip packages.

Module: skillum_recorder.backends.xlib
"""

from __future__ import annotations

import ctypes
import ctypes.util
from typing import Optional


def _load(names) -> Optional[ctypes.CDLL]:
    for name in names:
        try:
            return ctypes.CDLL(name)
        except OSError:
            continue
    found = ctypes.util.find_library(names[0].split(".so")[0][3:])
    return ctypes.CDLL(found) if found else None


x11 = _load(["libX11.so.6", "libX11.so"])
if x11 is None:
    raise ImportError("libX11 is not available")
xtst = _load(["libXtst.so.6", "libXtst.so"])
xrandr = _load(["libXrandr.so.2", "libXrandr.so"])

Display_p = ctypes.c_void_p
Window = ctypes.c_ulong
Atom = ctypes.c_ulong
KeySym = ctypes.c_ulong
Bool = ctypes.c_int
Status = ctypes.c_int

# -- constants ------------------------------------------------------------------------------

ZPixmap = 2
AllPlanes = 0xFFFFFFFFFFFFFFFF if ctypes.sizeof(ctypes.c_ulong) == 8 else 0xFFFFFFFF
IsViewable = 2
InputOnly = 2
KeyPress, KeyRelease, ButtonPress, ButtonRelease = 2, 3, 4, 5
GrabModeAsync = 1
ShiftMask, LockMask, ControlMask, Mod1Mask, Mod2Mask = 0x1, 0x2, 0x4, 0x8, 0x10
XA_CARDINAL, XA_WINDOW, XA_ATOM, XA_STRING = 6, 33, 4, 31
AnyPropertyType = 0
BadAccess = 10
XRecordFromServer = 0
XRecordAllClients = 3

# -- structures -----------------------------------------------------------------------------


class XErrorEvent(ctypes.Structure):
    _fields_ = [
        ("type", ctypes.c_int), ("display", Display_p), ("resourceid", ctypes.c_ulong),
        ("serial", ctypes.c_ulong), ("error_code", ctypes.c_ubyte), ("request_code", ctypes.c_ubyte),
        ("minor_code", ctypes.c_ubyte),
    ]


class XWindowAttributes(ctypes.Structure):
    _fields_ = [
        ("x", ctypes.c_int), ("y", ctypes.c_int), ("width", ctypes.c_int), ("height", ctypes.c_int),
        ("border_width", ctypes.c_int), ("depth", ctypes.c_int), ("visual", ctypes.c_void_p),
        ("root", Window), ("class_", ctypes.c_int), ("bit_gravity", ctypes.c_int),
        ("win_gravity", ctypes.c_int), ("backing_store", ctypes.c_int), ("backing_planes", ctypes.c_ulong),
        ("backing_pixel", ctypes.c_ulong), ("save_under", Bool), ("colormap", ctypes.c_ulong),
        ("map_installed", Bool), ("map_state", ctypes.c_int), ("all_event_masks", ctypes.c_long),
        ("your_event_mask", ctypes.c_long), ("do_not_propagate_mask", ctypes.c_long),
        ("override_redirect", Bool), ("screen", ctypes.c_void_p),
    ]


class XImage(ctypes.Structure):
    pass


_DESTROY = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.POINTER(XImage))


class _ImageFuncs(ctypes.Structure):
    _fields_ = [
        ("create_image", ctypes.c_void_p), ("destroy_image", _DESTROY), ("get_pixel", ctypes.c_void_p),
        ("put_pixel", ctypes.c_void_p), ("sub_image", ctypes.c_void_p), ("add_pixel", ctypes.c_void_p),
    ]


XImage._fields_ = [
    ("width", ctypes.c_int), ("height", ctypes.c_int), ("xoffset", ctypes.c_int), ("format", ctypes.c_int),
    ("data", ctypes.c_void_p), ("byte_order", ctypes.c_int), ("bitmap_unit", ctypes.c_int),
    ("bitmap_bit_order", ctypes.c_int), ("bitmap_pad", ctypes.c_int), ("depth", ctypes.c_int),
    ("bytes_per_line", ctypes.c_int), ("bits_per_pixel", ctypes.c_int), ("red_mask", ctypes.c_ulong),
    ("green_mask", ctypes.c_ulong), ("blue_mask", ctypes.c_ulong), ("obdata", ctypes.c_void_p),
    ("f", _ImageFuncs),
]


def destroy_image(image) -> None:
    """Free an image returned by ``XGetImage`` (the ``XDestroyImage`` macro)."""
    image.contents.f.destroy_image(image)


class XKeyEvent(ctypes.Structure):
    _fields_ = [
        ("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", Bool), ("display", Display_p),
        ("window", Window), ("root", Window), ("subwindow", Window), ("time", ctypes.c_ulong),
        ("x", ctypes.c_int), ("y", ctypes.c_int), ("x_root", ctypes.c_int), ("y_root", ctypes.c_int),
        ("state", ctypes.c_uint), ("keycode", ctypes.c_uint), ("same_screen", Bool),
    ]


class XEvent(ctypes.Union):
    _fields_ = [("type", ctypes.c_int), ("xkey", XKeyEvent), ("pad", ctypes.c_long * 24)]


class XRecordRange8(ctypes.Structure):
    _fields_ = [("first", ctypes.c_ubyte), ("last", ctypes.c_ubyte)]


class XRecordRange16(ctypes.Structure):
    _fields_ = [("first", ctypes.c_ushort), ("last", ctypes.c_ushort)]


class XRecordExtRange(ctypes.Structure):
    _fields_ = [("ext_major", XRecordRange8), ("ext_minor", XRecordRange16)]


class XRecordRange(ctypes.Structure):
    _fields_ = [
        ("core_requests", XRecordRange8), ("core_replies", XRecordRange8),
        ("ext_requests", XRecordExtRange), ("ext_replies", XRecordExtRange),
        ("delivered_events", XRecordRange8), ("device_events", XRecordRange8),
        ("errors", XRecordRange8), ("client_started", Bool), ("client_died", Bool),
    ]


class XRecordInterceptData(ctypes.Structure):
    _fields_ = [
        ("id_base", ctypes.c_ulong), ("server_time", ctypes.c_ulong), ("client_seq", ctypes.c_ulong),
        ("category", ctypes.c_int), ("client_swapped", Bool), ("data", ctypes.POINTER(ctypes.c_ubyte)),
        ("data_len", ctypes.c_ulong),
    ]


class XRRMonitorInfo(ctypes.Structure):
    _fields_ = [
        ("name", Atom), ("primary", Bool), ("automatic", Bool), ("noutput", ctypes.c_int),
        ("x", ctypes.c_int), ("y", ctypes.c_int), ("width", ctypes.c_int), ("height", ctypes.c_int),
        ("mwidth", ctypes.c_int), ("mheight", ctypes.c_int), ("outputs", ctypes.c_void_p),
    ]


ERROR_HANDLER = ctypes.CFUNCTYPE(ctypes.c_int, Display_p, ctypes.POINTER(XErrorEvent))
RECORD_CALLBACK = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.POINTER(XRecordInterceptData))


def _declare(lib, name: str, restype, *argtypes) -> None:
    fn = getattr(lib, name)
    fn.restype = restype
    fn.argtypes = list(argtypes)


P = ctypes.POINTER
_declare(x11, "XInitThreads", Status)
_declare(x11, "XOpenDisplay", Display_p, ctypes.c_char_p)
_declare(x11, "XCloseDisplay", ctypes.c_int, Display_p)
_declare(x11, "XDefaultRootWindow", Window, Display_p)
_declare(x11, "XDefaultScreen", ctypes.c_int, Display_p)
_declare(x11, "XDisplayWidth", ctypes.c_int, Display_p, ctypes.c_int)
_declare(x11, "XDisplayHeight", ctypes.c_int, Display_p, ctypes.c_int)
_declare(x11, "XSetErrorHandler", ctypes.c_void_p, ERROR_HANDLER)
_declare(x11, "XInternAtom", Atom, Display_p, ctypes.c_char_p, Bool)
_declare(x11, "XGetAtomName", ctypes.c_void_p, Display_p, Atom)
_declare(x11, "XGetWindowProperty", ctypes.c_int, Display_p, Window, Atom, ctypes.c_long, ctypes.c_long, Bool, Atom,
         P(Atom), P(ctypes.c_int), P(ctypes.c_ulong), P(ctypes.c_ulong), P(ctypes.c_void_p))
_declare(x11, "XFree", ctypes.c_int, ctypes.c_void_p)
_declare(x11, "XQueryTree", Status, Display_p, Window, P(Window), P(Window), P(ctypes.c_void_p), P(ctypes.c_uint))
_declare(x11, "XGetWindowAttributes", Status, Display_p, Window, P(XWindowAttributes))
_declare(x11, "XTranslateCoordinates", Bool, Display_p, Window, Window, ctypes.c_int, ctypes.c_int,
         P(ctypes.c_int), P(ctypes.c_int), P(Window))
_declare(x11, "XGetImage", P(XImage), Display_p, Window, ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint,
         ctypes.c_ulong, ctypes.c_int)
_declare(x11, "XQueryPointer", Bool, Display_p, Window, P(Window), P(Window), P(ctypes.c_int), P(ctypes.c_int),
         P(ctypes.c_int), P(ctypes.c_int), P(ctypes.c_uint))
_declare(x11, "XKeysymToKeycode", ctypes.c_ubyte, Display_p, KeySym)
_declare(x11, "XkbKeycodeToKeysym", KeySym, Display_p, ctypes.c_ubyte, ctypes.c_int, ctypes.c_int)
_declare(x11, "XGrabKey", ctypes.c_int, Display_p, ctypes.c_int, ctypes.c_uint, Window, Bool, ctypes.c_int, ctypes.c_int)
_declare(x11, "XUngrabKey", ctypes.c_int, Display_p, ctypes.c_int, ctypes.c_uint, Window)
_declare(x11, "XSync", ctypes.c_int, Display_p, Bool)
_declare(x11, "XFlush", ctypes.c_int, Display_p)
_declare(x11, "XPending", ctypes.c_int, Display_p)
_declare(x11, "XNextEvent", ctypes.c_int, Display_p, P(XEvent))
_declare(x11, "XConnectionNumber", ctypes.c_int, Display_p)
_declare(x11, "XResourceManagerString", ctypes.c_char_p, Display_p)

if xtst is not None:
    _declare(xtst, "XRecordQueryVersion", Status, Display_p, P(ctypes.c_int), P(ctypes.c_int))
    _declare(xtst, "XRecordAllocRange", P(XRecordRange))
    _declare(xtst, "XRecordCreateContext", ctypes.c_ulong, Display_p, ctypes.c_int, P(ctypes.c_ulong), ctypes.c_int,
             P(P(XRecordRange)), ctypes.c_int)
    _declare(xtst, "XRecordEnableContextAsync", Status, Display_p, ctypes.c_ulong, RECORD_CALLBACK, ctypes.c_void_p)
    _declare(xtst, "XRecordProcessReplies", None, Display_p)
    _declare(xtst, "XRecordDisableContext", Status, Display_p, ctypes.c_ulong)
    _declare(xtst, "XRecordFreeContext", Status, Display_p, ctypes.c_ulong)
    _declare(xtst, "XRecordFreeData", None, P(XRecordInterceptData))

if xrandr is not None:
    try:
        _declare(xrandr, "XRRGetMonitors", P(XRRMonitorInfo), Display_p, Window, Bool, P(ctypes.c_int))
        _declare(xrandr, "XRRFreeMonitors", None, P(XRRMonitorInfo))
    except AttributeError:  # pragma: no cover - libXrandr older than 1.5
        xrandr = None
