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


def _load(names, open_lib=ctypes.CDLL, find=ctypes.util.find_library) -> Optional[ctypes.CDLL]:
    """Open the first library of ``names`` that loads, else the one the linker cache names.

    The linker cache can name a library that is no longer on disk; that counts as absent,
    so an optional library never stops the recorder from starting.
    """
    for name in names:
        try:
            return open_lib(name)
        except OSError:
            continue
    found = find(names[0].split(".so")[0][3:])
    if not found:
        return None
    try:
        return open_lib(found)
    except OSError:
        return None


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

# -- windows of the interface (stage R5) ------------------------------------------------------

KeyPressMask, ButtonPressMask, ButtonReleaseMask = 1 << 0, 1 << 2, 1 << 3
EnterWindowMask, LeaveWindowMask, PointerMotionMask, ExposureMask = 1 << 4, 1 << 5, 1 << 6, 1 << 15
MotionNotify, EnterNotify, LeaveNotify, Expose = 6, 7, 8, 12
CWBackPixmap, CWBackPixel, CWBorderPixel, CWOverrideRedirect = 1 << 0, 1 << 1, 1 << 3, 1 << 9
CWEventMask, CWColormap, CWCursor = 1 << 11, 1 << 13, 1 << 14
InputOutput, TrueColor, AllocNone, CopyFromParent = 1, 4, 0, 0
GrabSuccess, CurrentTime, RevertToParent = 0, 0, 2
PropModeReplace = 0
XC_crosshair, XC_hand2, XC_left_ptr = 34, 60, 68


class XSetWindowAttributes(ctypes.Structure):
    _fields_ = [
        ("background_pixmap", ctypes.c_ulong), ("background_pixel", ctypes.c_ulong),
        ("border_pixmap", ctypes.c_ulong), ("border_pixel", ctypes.c_ulong), ("bit_gravity", ctypes.c_int),
        ("win_gravity", ctypes.c_int), ("backing_store", ctypes.c_int), ("backing_planes", ctypes.c_ulong),
        ("backing_pixel", ctypes.c_ulong), ("save_under", Bool), ("event_mask", ctypes.c_long),
        ("do_not_propagate_mask", ctypes.c_long), ("override_redirect", Bool), ("colormap", ctypes.c_ulong),
        ("cursor", ctypes.c_ulong),
    ]


class XVisualInfo(ctypes.Structure):
    _fields_ = [
        ("visual", ctypes.c_void_p), ("visualid", ctypes.c_ulong), ("screen", ctypes.c_int), ("depth", ctypes.c_int),
        ("class_", ctypes.c_int), ("red_mask", ctypes.c_ulong), ("green_mask", ctypes.c_ulong),
        ("blue_mask", ctypes.c_ulong), ("colormap_size", ctypes.c_int), ("bits_per_rgb", ctypes.c_int),
    ]


class XButtonEvent(ctypes.Structure):
    """Also the layout of ``XMotionEvent`` and, up to ``state``, of ``XCrossingEvent``."""

    _fields_ = [
        ("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", Bool), ("display", Display_p),
        ("window", Window), ("root", Window), ("subwindow", Window), ("time", ctypes.c_ulong),
        ("x", ctypes.c_int), ("y", ctypes.c_int), ("x_root", ctypes.c_int), ("y_root", ctypes.c_int),
        ("state", ctypes.c_uint), ("button", ctypes.c_uint), ("same_screen", Bool),
    ]


class XExposeEvent(ctypes.Structure):
    _fields_ = [
        ("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", Bool), ("display", Display_p),
        ("window", Window), ("x", ctypes.c_int), ("y", ctypes.c_int), ("width", ctypes.c_int),
        ("height", ctypes.c_int), ("count", ctypes.c_int),
    ]


class XAnyEvent(ctypes.Structure):
    _fields_ = [
        ("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", Bool), ("display", Display_p),
        ("window", Window),
    ]


class XUiEvent(ctypes.Union):
    """``XEvent`` with the members the interface reads."""

    _fields_ = [("type", ctypes.c_int), ("xany", XAnyEvent), ("xkey", XKeyEvent), ("xbutton", XButtonEvent),
                ("xexpose", XExposeEvent), ("pad", ctypes.c_long * 24)]


class XCharStruct(ctypes.Structure):
    _fields_ = [("lbearing", ctypes.c_short), ("rbearing", ctypes.c_short), ("width", ctypes.c_short),
                ("ascent", ctypes.c_short), ("descent", ctypes.c_short), ("attributes", ctypes.c_ushort)]


class XFontStruct(ctypes.Structure):
    _fields_ = [
        ("ext_data", ctypes.c_void_p), ("fid", ctypes.c_ulong), ("direction", ctypes.c_uint),
        ("min_char_or_byte2", ctypes.c_uint), ("max_char_or_byte2", ctypes.c_uint), ("min_byte1", ctypes.c_uint),
        ("max_byte1", ctypes.c_uint), ("all_chars_exist", Bool), ("default_char", ctypes.c_uint),
        ("n_properties", ctypes.c_int), ("properties", ctypes.c_void_p), ("min_bounds", XCharStruct),
        ("max_bounds", XCharStruct), ("per_char", ctypes.c_void_p), ("ascent", ctypes.c_int), ("descent", ctypes.c_int),
    ]


class XChar2b(ctypes.Structure):
    _fields_ = [("byte1", ctypes.c_ubyte), ("byte2", ctypes.c_ubyte)]


class XRectangle(ctypes.Structure):
    _fields_ = [("x", ctypes.c_short), ("y", ctypes.c_short), ("width", ctypes.c_ushort), ("height", ctypes.c_ushort)]


_declare(x11, "XCreateWindow", Window, Display_p, Window, ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint,
         ctypes.c_uint, ctypes.c_int, ctypes.c_uint, ctypes.c_void_p, ctypes.c_ulong, P(XSetWindowAttributes))
_declare(x11, "XDestroyWindow", ctypes.c_int, Display_p, Window)
_declare(x11, "XMapRaised", ctypes.c_int, Display_p, Window)
_declare(x11, "XUnmapWindow", ctypes.c_int, Display_p, Window)
_declare(x11, "XRaiseWindow", ctypes.c_int, Display_p, Window)
_declare(x11, "XMoveResizeWindow", ctypes.c_int, Display_p, Window, ctypes.c_int, ctypes.c_int, ctypes.c_uint,
         ctypes.c_uint)
_declare(x11, "XDefineCursor", ctypes.c_int, Display_p, Window, ctypes.c_ulong)
_declare(x11, "XCreateFontCursor", ctypes.c_ulong, Display_p, ctypes.c_uint)
_declare(x11, "XChangeProperty", ctypes.c_int, Display_p, Window, Atom, Atom, ctypes.c_int, ctypes.c_int,
         ctypes.c_void_p, ctypes.c_int)
_declare(x11, "XMatchVisualInfo", Status, Display_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, P(XVisualInfo))
_declare(x11, "XDefaultVisual", ctypes.c_void_p, Display_p, ctypes.c_int)
_declare(x11, "XDefaultDepth", ctypes.c_int, Display_p, ctypes.c_int)
_declare(x11, "XCreateColormap", ctypes.c_ulong, Display_p, Window, ctypes.c_void_p, ctypes.c_int)
_declare(x11, "XCreateGC", ctypes.c_void_p, Display_p, Window, ctypes.c_ulong, ctypes.c_void_p)
_declare(x11, "XFreeGC", ctypes.c_int, Display_p, ctypes.c_void_p)
_declare(x11, "XSetForeground", ctypes.c_int, Display_p, ctypes.c_void_p, ctypes.c_ulong)
_declare(x11, "XSetClipRectangles", ctypes.c_int, Display_p, ctypes.c_void_p, ctypes.c_int, ctypes.c_int,
         P(XRectangle), ctypes.c_int, ctypes.c_int)
_declare(x11, "XSetClipMask", ctypes.c_int, Display_p, ctypes.c_void_p, ctypes.c_ulong)
_declare(x11, "XCreateImage", P(XImage), Display_p, ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_int,
         ctypes.c_void_p, ctypes.c_uint, ctypes.c_uint, ctypes.c_int, ctypes.c_int)
_declare(x11, "XPutImage", ctypes.c_int, Display_p, Window, ctypes.c_void_p, P(XImage), ctypes.c_int, ctypes.c_int,
         ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint)
_declare(x11, "XGrabKeyboard", ctypes.c_int, Display_p, Window, Bool, ctypes.c_int, ctypes.c_int, ctypes.c_ulong)
_declare(x11, "XUngrabKeyboard", ctypes.c_int, Display_p, ctypes.c_ulong)
_declare(x11, "XSetInputFocus", ctypes.c_int, Display_p, Window, ctypes.c_int, ctypes.c_ulong)
_declare(x11, "XGetSelectionOwner", Window, Display_p, Atom)
_declare(x11, "XLoadQueryFont", P(XFontStruct), Display_p, ctypes.c_char_p)
_declare(x11, "XSetFont", ctypes.c_int, Display_p, ctypes.c_void_p, ctypes.c_ulong)
_declare(x11, "XTextWidth16", ctypes.c_int, P(XFontStruct), P(XChar2b), ctypes.c_int)
_declare(x11, "XDrawString16", ctypes.c_int, Display_p, Window, ctypes.c_void_p, ctypes.c_int, ctypes.c_int,
         P(XChar2b), ctypes.c_int)


def free_image_struct(image) -> None:
    """Free an image made by ``XCreateImage`` over a Python buffer without freeing the buffer."""
    image.contents.data = None
    image.contents.f.destroy_image(image)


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
