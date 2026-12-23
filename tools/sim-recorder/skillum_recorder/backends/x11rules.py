"""X11 rules kept as plain data and pure functions, testable on any platform.

- Keysyms translated into the physical key names of :mod:`skillum_recorder.keys`. The
  physical name of a key is taken from the first keyboard group where the key has a Latin
  or a named keysym, so ``Ctrl+S`` stays ``Ctrl+S`` when the Russian group is active
  (subsection 5.1 of ``recorder.md``).
- The character a keysym produces, for text runs.
- Modifier names from the core event state.
- The kind of a window of the target's family from ``_NET_WM_WINDOW_TYPE``
  (subsection 4.1).
- A keyboard-layout switch on a pair of the hotkey modifiers (``grp:alt_shift_toggle``),
  which makes the Ctrl+Shift+Alt hotkeys impossible to press (subsection 6.3).

Module: skillum_recorder.backends.x11rules
"""

from __future__ import annotations

from typing import FrozenSet, Iterable, Optional

#: Core state bits and the modifier names they stand for, as KDE maps them.
STATE_MODIFIERS = ((0x1, "Shift"), (0x4, "Ctrl"), (0x8, "Alt"), (0x40, "Meta"), (0x80, "AltGr"))
SHIFT_MASK, LOCK_MASK, NUMLOCK_MASK, LEVEL3_MASK = 0x1, 0x2, 0x10, 0x80

_MODIFIER_KEYSYMS = {
    0xFFE1: "Shift", 0xFFE2: "Shift", 0xFFE3: "Ctrl", 0xFFE4: "Ctrl",
    0xFFE7: "Meta", 0xFFE8: "Meta", 0xFFE9: "Alt", 0xFFEA: "Alt",
    0xFFEB: "Meta", 0xFFEC: "Meta", 0xFE03: "AltGr",
}

_NAMED = {
    0xFF08: "Backspace", 0xFF09: "Tab", 0xFE20: "Tab", 0xFF0D: "Enter", 0xFF8D: "Enter",
    0xFF13: "Pause", 0xFF14: "ScrollLock", 0xFF1B: "Escape", 0x20: "Space", 0xFFFF: "Delete",
    0xFF63: "Insert", 0xFF50: "Home", 0xFF51: "ArrowLeft", 0xFF52: "ArrowUp", 0xFF53: "ArrowRight",
    0xFF54: "ArrowDown", 0xFF55: "PageUp", 0xFF56: "PageDown", 0xFF57: "End", 0xFF67: "ContextMenu",
    0xFF61: "PrintScreen", 0xFFE5: "CapsLock", 0xFF7F: "NumLock",
    0xFF95: "Home", 0xFF96: "ArrowLeft", 0xFF97: "ArrowUp", 0xFF98: "ArrowRight", 0xFF99: "ArrowDown",
    0xFF9A: "PageUp", 0xFF9B: "PageDown", 0xFF9C: "End", 0xFF9E: "Insert", 0xFF9F: "Delete",
    0xFFAA: "NumpadMultiply", 0xFFAB: "NumpadAdd", 0xFFAD: "NumpadSubtract", 0xFFAE: "NumpadDecimal",
    0xFFAF: "NumpadDivide",
    0x2D: "Minus", 0x3D: "Equal", 0x5B: "BracketLeft", 0x5D: "BracketRight", 0x5C: "Backslash",
    0x3B: "Semicolon", 0x27: "Quote", 0x60: "Backquote", 0x2C: "Comma", 0x2E: "Period", 0x2F: "Slash",
    0x3C: "IntlBackslash",
}

#: Keypad keys that give a digit or a separator with NumLock on.
_KEYPAD_NAV = frozenset(range(0xFF95, 0xFFA0))

# Cyrillic keysyms 0x6c0-0x6ff are in KOI8 order.
_CYRILLIC_LOWER = "юабцдефгхийклмнопярстужвьызшэщчъ"
_CYRILLIC_UPPER = "ЮАБЦДЕФГХИЙКЛМНОПЯРСТУЖВЬЫЗШЭЩЧЪ"
_CYRILLIC_EXTRA = {0x6A3: "ё", 0x6B3: "Ё", 0x6A4: "є", 0x6B4: "Є", 0x6A6: "і", 0x6B6: "І",
                   0x6A7: "ї", 0x6B7: "Ї", 0x6AD: "ґ", 0x6BD: "Ґ", 0x6AE: "ў", 0x6BE: "Ў"}


def key_name(keysym: int) -> Optional[str]:
    """Return the physical key name of a keysym taken at level 0 of a group.

    Args:
        keysym: The keysym.

    Returns:
        A name such as ``KeyA``, ``Digit1``, ``F5``, ``Numpad7``, ``Tab`` or a modifier
        name; ``None`` when the keysym does not name a key the recorder reports (a
        Cyrillic letter: then another group names it).
    """
    if keysym in _MODIFIER_KEYSYMS:
        return _MODIFIER_KEYSYMS[keysym]
    if 0x61 <= keysym <= 0x7A:
        return "Key" + chr(keysym - 0x20)
    if 0x41 <= keysym <= 0x5A:
        return "Key" + chr(keysym)
    if 0x30 <= keysym <= 0x39:
        return "Digit" + chr(keysym)
    if 0xFFB0 <= keysym <= 0xFFB9:
        return "Numpad%d" % (keysym - 0xFFB0)
    if 0xFFBE <= keysym <= 0xFFD5:
        return "F%d" % (keysym - 0xFFBD)
    return _NAMED.get(keysym)


def first_name(keysyms: Iterable[int]) -> Optional[str]:
    """Return the physical name from the level-0 keysyms of the groups, in group order."""
    for keysym in keysyms:
        name = key_name(keysym) if keysym else None
        if name is not None:
            return name
    return None


def keysym_char(keysym: int) -> Optional[str]:
    """Return the character a keysym types, or ``None`` for function keysyms.

    Args:
        keysym: The keysym at the level the press used.

    Returns:
        One character, or ``None``.
    """
    if 0x20 <= keysym <= 0x7E or 0xA0 <= keysym <= 0xFF:
        return chr(keysym)
    if 0x1000100 <= keysym <= 0x110FFFF:
        return chr(keysym - 0x1000000)
    if 0x6C0 <= keysym <= 0x6DF:
        return _CYRILLIC_LOWER[keysym - 0x6C0]
    if 0x6E0 <= keysym <= 0x6FF:
        return _CYRILLIC_UPPER[keysym - 0x6E0]
    if keysym in _CYRILLIC_EXTRA:
        return _CYRILLIC_EXTRA[keysym]
    if 0xFFB0 <= keysym <= 0xFFB9:
        return chr(0x30 + keysym - 0xFFB0)
    if keysym in (0xFFAA, 0xFFAB, 0xFFAD, 0xFFAE, 0xFFAF):
        return {0xFFAA: "*", 0xFFAB: "+", 0xFFAD: "-", 0xFFAE: ".", 0xFFAF: "/"}[keysym]
    return None


def is_alphabetic(keysym: int) -> bool:
    """Tell whether CapsLock changes the case of a keysym."""
    char = keysym_char(keysym)
    return bool(char) and char.isalpha()


def level_for(state: int, base_keysym: int) -> int:
    """Return the shift level a press uses: Shift, CapsLock on letters, NumLock on the keypad, AltGr.

    Args:
        state: Core state of the event.
        base_keysym: The keysym at level 0 in the active group.

    Returns:
        0 to 3.
    """
    shifted = bool(state & SHIFT_MASK)
    if base_keysym in _KEYPAD_NAV and state & NUMLOCK_MASK:
        shifted = not shifted
    elif state & LOCK_MASK and is_alphabetic(base_keysym):
        shifted = not shifted
    return (2 if state & LEVEL3_MASK else 0) + (1 if shifted else 0)


#: Modifier names in XKB ``grp:`` options and how the recorder writes them.
_TOGGLE_KEYS = {"ctrl": "Ctrl", "lctrl": "Ctrl", "shift": "Shift", "lshift": "Shift", "alt": "Alt", "lalt": "Alt"}
#: Words of a ``grp:`` option that are not keys.
_TOGGLE_WORDS = {"toggle", "bidir", "switch"}


def layout_toggle(options: str) -> Optional[str]:
    """Return the modifier pair that switches the keyboard layout, if it breaks the hotkeys.

    With ``grp:alt_shift_toggle`` the left Alt and Shift pressed together switch the layout
    and the one pressed second is no modifier any more, so Ctrl+Shift+Alt+S reaches the
    system as Ctrl+Shift+S or Ctrl+Alt+S. The same holds for a Ctrl+Shift or Ctrl+Alt
    switch. Switches on right-hand keys only (``rctrl_rshift_toggle``) leave the left keys
    alone and are not reported.

    Args:
        options: The XKB options, comma-separated (``grp:alt_shift_toggle,compose:menu``).

    Returns:
        ``Alt+Shift``, ``Ctrl+Shift`` or ``Ctrl+Alt``, or ``None``.
    """
    for option in options.split(","):
        name, _, value = option.strip().partition(":")
        if name != "grp" or not value:
            continue
        words = [w for w in value.split("_") if w not in _TOGGLE_WORDS]
        if len(words) != 2 or not all(w in _TOGGLE_KEYS for w in words):
            continue
        pair = {_TOGGLE_KEYS[w] for w in words}
        if len(pair) == 2:
            return "+".join(k for k in ("Ctrl", "Alt", "Shift") if k in pair)
    return None


def group_of(state: int) -> int:
    """Return the keyboard group of an XKB core state."""
    return (state >> 13) & 0x3


def state_modifiers(state: int, own: Optional[str] = None) -> FrozenSet[str]:
    """Return the modifiers held, from the core state, without the pressed key's own one.

    Args:
        state: Core state of the event.
        own: Modifier name of the pressed key when it is a modifier.

    Returns:
        Modifier names.
    """
    return frozenset(name for bit, name in STATE_MODIFIERS if state & bit and name != own)


_KIND_BY_TYPE = (
    ("_NET_WM_WINDOW_TYPE_TOOLTIP", "tooltip"),
    ("_NET_WM_WINDOW_TYPE_DROPDOWN_MENU", "menu"),
    ("_NET_WM_WINDOW_TYPE_POPUP_MENU", "menu"),
    ("_NET_WM_WINDOW_TYPE_MENU", "menu"),
    ("_NET_WM_WINDOW_TYPE_COMBO", "popup"),
    ("_NET_WM_WINDOW_TYPE_DND", "popup"),
    ("_NET_WM_WINDOW_TYPE_DIALOG", "dialog"),
    ("_NET_WM_WINDOW_TYPE_UTILITY", "popup"),
    ("_NET_WM_WINDOW_TYPE_TOOLBAR", "popup"),
    ("_NET_WM_WINDOW_TYPE_SPLASH", "popup"),
)

#: Window types of the shell, never part of a family: the desktop and the panels.
SHELL_TYPES = frozenset({"_NET_WM_WINDOW_TYPE_DESKTOP", "_NET_WM_WINDOW_TYPE_DOCK"})


def window_kind(types: Iterable[str], override_redirect: bool, transient: bool) -> str:
    """Return the kind of a family window.

    Args:
        types: Atom names of ``_NET_WM_WINDOW_TYPE``, most preferred first.
        override_redirect: The window bypasses the window manager (menus, tooltips).
        transient: The window has ``WM_TRANSIENT_FOR``.

    Returns:
        ``menu``, ``tooltip``, ``dialog``, ``popup`` or ``main``.
    """
    names = list(types)
    for name in names:
        for atom, kind in _KIND_BY_TYPE:
            if name == atom:
                return kind
    if override_redirect:
        return "popup"
    if transient:
        return "dialog"
    return "main"


def resource_base(xid: int) -> int:
    """Return the client part of a resource id: windows of one X connection share it."""
    return xid >> 21
