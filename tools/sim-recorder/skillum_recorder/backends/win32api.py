"""ctypes declarations of the Win32, GDI and DWM functions the Windows layer calls.

Every function gets ``argtypes`` and ``restype``: on 64-bit Windows a handle or an
``LPARAM`` passed without them is truncated to 32 bits, which crashes hooks and GDI calls
at random. Importing this module on another system raises ``ImportError``.

Module: skillum_recorder.backends.win32api
"""

from __future__ import annotations

import ctypes
import sys
from ctypes import wintypes

if sys.platform != "win32":  # pragma: no cover - guarded by the caller
    raise ImportError("win32api is available on Windows only")

user32 = ctypes.WinDLL("user32", use_last_error=True)
gdi32 = ctypes.WinDLL("gdi32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
dwmapi = ctypes.WinDLL("dwmapi")

LRESULT = wintypes.LPARAM
HOOKPROC = ctypes.WINFUNCTYPE(LRESULT, ctypes.c_int, wintypes.WPARAM, wintypes.LPARAM)
WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

# -- constants ------------------------------------------------------------------------------

WH_KEYBOARD_LL = 13
WH_MOUSE_LL = 14
WM_QUIT = 0x0012
WM_HOTKEY = 0x0312
WM_KEYDOWN = 0x0100
WM_KEYUP = 0x0101
WM_SYSKEYDOWN = 0x0104
WM_SYSKEYUP = 0x0105
WM_LBUTTONDOWN = 0x0201
WM_RBUTTONDOWN = 0x0204
WM_MBUTTONDOWN = 0x0207
WM_MOUSEWHEEL = 0x020A
WM_MOUSEHWHEEL = 0x020E
MOD_ALT = 0x0001
MOD_CONTROL = 0x0002
MOD_SHIFT = 0x0004
MOD_NOREPEAT = 0x4000
GA_ROOT = 2
GW_OWNER = 4
GWL_STYLE = -16
GWL_EXSTYLE = -20
WS_POPUP = 0x80000000
WS_CAPTION = 0x00C00000
WS_CHILD = 0x40000000
WS_EX_TOOLWINDOW = 0x00000080
WS_EX_LAYERED = 0x00080000
WS_EX_TRANSPARENT = 0x00000020
DWMWA_EXTENDED_FRAME_BOUNDS = 9
DWMWA_CLOAKED = 14
MONITOR_DEFAULTTONEAREST = 2
SM_XVIRTUALSCREEN = 76
SM_YVIRTUALSCREEN = 77
SM_CXVIRTUALSCREEN = 78
SM_CYVIRTUALSCREEN = 79
SM_CXDOUBLECLK = 36
SM_CYDOUBLECLK = 37
SRCCOPY = 0x00CC0020
CAPTUREBLT = 0x40000000
DIB_RGB_COLORS = 0
BI_RGB = 0
LOGPIXELSX = 88
VK_CAPITAL = 0x14
LWA_ALPHA = 0x2
#: ``DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2``.
DPI_PER_MONITOR_V2 = ctypes.c_void_p(-4)

# -- structures -----------------------------------------------------------------------------


class MSLLHOOKSTRUCT(ctypes.Structure):
    """Low-level mouse hook data."""

    _fields_ = [
        ("pt", wintypes.POINT),
        ("mouseData", wintypes.DWORD),
        ("flags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ctypes.c_size_t),
    ]


class KBDLLHOOKSTRUCT(ctypes.Structure):
    """Low-level keyboard hook data."""

    _fields_ = [
        ("vkCode", wintypes.DWORD),
        ("scanCode", wintypes.DWORD),
        ("flags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ctypes.c_size_t),
    ]


class BITMAPINFOHEADER(ctypes.Structure):
    """Header of a device-independent bitmap."""

    _fields_ = [
        ("biSize", wintypes.DWORD),
        ("biWidth", wintypes.LONG),
        ("biHeight", wintypes.LONG),
        ("biPlanes", wintypes.WORD),
        ("biBitCount", wintypes.WORD),
        ("biCompression", wintypes.DWORD),
        ("biSizeImage", wintypes.DWORD),
        ("biXPelsPerMeter", wintypes.LONG),
        ("biYPelsPerMeter", wintypes.LONG),
        ("biClrUsed", wintypes.DWORD),
        ("biClrImportant", wintypes.DWORD),
    ]


class BITMAPINFO(ctypes.Structure):
    """A bitmap header with an (unused) colour table."""

    _fields_ = [("bmiHeader", BITMAPINFOHEADER), ("bmiColors", wintypes.DWORD * 3)]


class MONITORINFO(ctypes.Structure):
    """Monitor bounds and work area."""

    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("rcMonitor", wintypes.RECT),
        ("rcWork", wintypes.RECT),
        ("dwFlags", wintypes.DWORD),
    ]


def _declare(lib: ctypes.WinDLL, name: str, restype, *argtypes) -> None:
    fn = getattr(lib, name)
    fn.restype = restype
    fn.argtypes = list(argtypes)


H = wintypes.HANDLE
HWND = wintypes.HWND
HDC = wintypes.HDC
UINT = wintypes.UINT
DWORD = wintypes.DWORD
BOOL = wintypes.BOOL
INT = ctypes.c_int

try:
    _declare(user32, "SetProcessDpiAwarenessContext", BOOL, ctypes.c_void_p)
    HAS_DPI_CONTEXT = True
except AttributeError:  # pragma: no cover - Windows before 10 1703
    HAS_DPI_CONTEXT = False
_declare(user32, "SetProcessDPIAware", BOOL)
_declare(user32, "GetDC", HDC, HWND)
_declare(user32, "ReleaseDC", INT, HWND, HDC)
_declare(user32, "GetCursorPos", BOOL, ctypes.POINTER(wintypes.POINT))
_declare(user32, "WindowFromPoint", HWND, wintypes.POINT)
_declare(user32, "GetAncestor", HWND, HWND, UINT)
_declare(user32, "GetWindowRect", BOOL, HWND, ctypes.POINTER(wintypes.RECT))
_declare(user32, "IsWindow", BOOL, HWND)
_declare(user32, "IsWindowVisible", BOOL, HWND)
_declare(user32, "IsIconic", BOOL, HWND)
_declare(user32, "GetWindowThreadProcessId", DWORD, HWND, ctypes.POINTER(DWORD))
_declare(user32, "GetWindow", HWND, HWND, UINT)
_declare(user32, "GetClassNameW", INT, HWND, wintypes.LPWSTR, INT)
_declare(user32, "GetWindowTextW", INT, HWND, wintypes.LPWSTR, INT)
_declare(user32, "GetWindowTextLengthW", INT, HWND)
_declare(user32, "GetWindowLongW", wintypes.LONG, HWND, INT)
_declare(user32, "GetLayeredWindowAttributes", BOOL, HWND, ctypes.POINTER(DWORD), ctypes.POINTER(ctypes.c_ubyte), ctypes.POINTER(DWORD))
_declare(user32, "EnumWindows", BOOL, WNDENUMPROC, wintypes.LPARAM)
_declare(user32, "GetForegroundWindow", HWND)
_declare(user32, "MonitorFromWindow", H, HWND, DWORD)
_declare(user32, "GetMonitorInfoW", BOOL, H, ctypes.POINTER(MONITORINFO))
_declare(user32, "GetSystemMetrics", INT, INT)
_declare(user32, "GetDoubleClickTime", UINT)
_declare(user32, "SetWindowsHookExW", H, INT, HOOKPROC, H, DWORD)
_declare(user32, "UnhookWindowsHookEx", BOOL, H)
_declare(user32, "CallNextHookEx", LRESULT, H, INT, wintypes.WPARAM, wintypes.LPARAM)
_declare(user32, "GetMessageW", BOOL, ctypes.POINTER(wintypes.MSG), HWND, UINT, UINT)
_declare(user32, "RegisterHotKey", BOOL, HWND, INT, UINT, UINT)
_declare(user32, "UnregisterHotKey", BOOL, HWND, INT)
_declare(user32, "PostThreadMessageW", BOOL, DWORD, UINT, wintypes.WPARAM, wintypes.LPARAM)
_declare(user32, "ToUnicodeEx", INT, UINT, UINT, ctypes.POINTER(ctypes.c_ubyte), wintypes.LPWSTR, INT, UINT, H)
_declare(user32, "GetKeyboardLayout", H, DWORD)
_declare(user32, "GetKeyState", ctypes.c_short, INT)
_declare(gdi32, "CreateCompatibleDC", HDC, HDC)
_declare(gdi32, "CreateDIBSection", H, HDC, ctypes.POINTER(BITMAPINFO), UINT, ctypes.POINTER(ctypes.c_void_p), H, DWORD)
_declare(gdi32, "SelectObject", H, HDC, H)
_declare(gdi32, "BitBlt", BOOL, HDC, INT, INT, INT, INT, HDC, INT, INT, DWORD)
_declare(gdi32, "DeleteObject", BOOL, H)
_declare(gdi32, "DeleteDC", BOOL, HDC)
_declare(gdi32, "GdiFlush", BOOL)
_declare(gdi32, "GetDeviceCaps", INT, HDC, INT)
_declare(kernel32, "GetModuleHandleW", H, wintypes.LPCWSTR)
_declare(kernel32, "GetCurrentThreadId", DWORD)
_declare(kernel32, "GetTickCount", DWORD)
_declare(dwmapi, "DwmGetWindowAttribute", ctypes.c_long, HWND, DWORD, ctypes.c_void_p, DWORD)

try:
    _declare(user32, "GetDpiForWindow", UINT, HWND)
    HAS_DPI_FOR_WINDOW = True
except AttributeError:  # pragma: no cover - Windows before 10 1607
    HAS_DPI_FOR_WINDOW = False
