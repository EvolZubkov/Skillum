"""Windows rules kept as plain data and pure functions, testable on any platform.

- Virtual-key codes translated into the physical key names of :mod:`skillum_recorder.keys`.
  A virtual-key code of a letter or a digit names the physical key on Windows whatever
  the layout, which is the rule of subsection 5.1 of ``recorder.md``: ``Ctrl+S`` stays
  ``Ctrl+S`` in the Russian layout.
- The kind of a window of the target's family, from its class and styles
  (subsection 4.1), and the window classes that never take part in a frame.

Module: skillum_recorder.backends.winrules
"""

from __future__ import annotations

from typing import Dict, Optional

#: Modifier keys: virtual-key code to the modifier name. Generic, left and right codes.
MODIFIER_VK: Dict[int, str] = {
    0x10: "Shift", 0xA0: "Shift", 0xA1: "Shift",
    0x11: "Ctrl", 0xA2: "Ctrl", 0xA3: "Ctrl",
    0x12: "Alt", 0xA4: "Alt", 0xA5: "Alt",
    0x5B: "Meta", 0x5C: "Meta",
}

_NAMED: Dict[int, str] = {
    0x08: "Backspace", 0x09: "Tab", 0x0D: "Enter", 0x13: "Pause", 0x14: "CapsLock",
    0x1B: "Escape", 0x20: "Space", 0x21: "PageUp", 0x22: "PageDown", 0x23: "End",
    0x24: "Home", 0x25: "ArrowLeft", 0x26: "ArrowUp", 0x27: "ArrowRight", 0x28: "ArrowDown",
    0x2C: "PrintScreen", 0x2D: "Insert", 0x2E: "Delete", 0x5D: "ContextMenu",
    0x6A: "NumpadMultiply", 0x6B: "NumpadAdd", 0x6D: "NumpadSubtract",
    0x6E: "NumpadDecimal", 0x6F: "NumpadDivide", 0x90: "NumLock", 0x91: "ScrollLock",
    0xBA: "Semicolon", 0xBB: "Equal", 0xBC: "Comma", 0xBD: "Minus", 0xBE: "Period",
    0xBF: "Slash", 0xC0: "Backquote", 0xDB: "BracketLeft", 0xDC: "Backslash",
    0xDD: "BracketRight", 0xDE: "Quote", 0xE2: "IntlBackslash",
}

#: Virtual-key codes of the recorder hotkey letters (``Ctrl+Shift+Alt+<letter>``).
HOTKEY_VK: Dict[str, int] = {"S": 0x53, "P": 0x50, "T": 0x54, "D": 0x44}


def key_name(vk: int) -> Optional[str]:
    """Return the physical key name of a virtual-key code.

    Args:
        vk: Virtual-key code from ``KBDLLHOOKSTRUCT.vkCode``.

    Returns:
        A name such as ``KeyA``, ``Digit1``, ``F5``, ``Numpad7``, ``Tab`` or a modifier
        name; ``None`` for keys the recorder does not report (media, browser, IME keys).
    """
    if vk in MODIFIER_VK:
        return MODIFIER_VK[vk]
    if 0x41 <= vk <= 0x5A:
        return "Key" + chr(vk)
    if 0x30 <= vk <= 0x39:
        return "Digit" + chr(vk)
    if 0x60 <= vk <= 0x69:
        return "Numpad%d" % (vk - 0x60)
    if 0x70 <= vk <= 0x87:
        return "F%d" % (vk - 0x6F)
    return _NAMED.get(vk)


WS_POPUP = 0x80000000
WS_CAPTION = 0x00C00000

#: Classes of helper windows that are never drawn as windows of their own.
IGNORED_CLASSES = frozenset({"SysShadow", "IME", "MSCTFIME UI", "Default IME"})

#: Classes of the shell: the taskbar and the desktop belong to ``explorer.exe``, but they
#: are not part of an Explorer window's family.
SHELL_CLASSES = frozenset(
    {"Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Progman", "WorkerW", "NotifyIconOverflowWindow",
     "TopLevelWindowForOverflowXamlIsland"}
)

_POPUP_CLASSES = frozenset({"ComboLBox", "Auto-Suggest Dropdown", "DropDown", "SysDragImage"})


def window_kind(class_name: str, style: int, has_owner: bool) -> str:
    """Return the kind of a family window.

    Args:
        class_name: Window class.
        style: ``GWL_STYLE`` as an unsigned 32-bit value.
        has_owner: The window has an owner window (``GW_OWNER``).

    Returns:
        ``menu``, ``tooltip``, ``dialog``, ``popup`` or ``main``.
    """
    if class_name == "#32768":
        return "menu"
    if class_name == "tooltips_class32" or "tooltip" in class_name.lower():
        return "tooltip"
    if class_name == "#32770":
        return "dialog"
    if class_name in _POPUP_CLASSES:
        return "popup"
    # A window without a caption is a popup: a drop-down list, a completion list, a
    # custom menu. A captioned one is a dialog when it is owned or a popup-style window.
    if style & WS_CAPTION != WS_CAPTION:
        return "popup"
    if style & WS_POPUP or has_owner:
        return "dialog"
    return "main"
