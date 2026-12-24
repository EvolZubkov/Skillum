"""Tests of the X11 rules that need no X server: key names, characters, levels, kinds.

Module: tests.test_x11rules
"""

from __future__ import annotations

import unittest

from skillum_recorder.backends.x11rules import (
    first_name, group_of, key_name, keysym_char, layout_toggle, level_for, resource_base, state_modifiers, window_kind,
)


class KeyTest(unittest.TestCase):
    def test_names(self) -> None:
        self.assertEqual(key_name(0x73), "KeyS")
        self.assertEqual(key_name(0x53), "KeyS")
        self.assertEqual(key_name(0x31), "Digit1")
        self.assertEqual(key_name(0xFFBE), "F1")
        self.assertEqual(key_name(0xFFD5), "F24")
        self.assertEqual(key_name(0xFE20), "Tab")  # Shift+Tab arrives as ISO_Left_Tab
        self.assertEqual(key_name(0xFF8D), "Enter")
        self.assertEqual(key_name(0xFFB7), "Numpad7")
        self.assertEqual(key_name(0xFE03), "AltGr")
        self.assertEqual(key_name(0xFFEB), "Meta")
        self.assertIsNone(key_name(0x6CA))  # Cyrillic letter: another group names the key

    def test_physical_name_from_another_group(self) -> None:
        # The Russian group comes first: the key is still KeyS by its Latin group.
        self.assertEqual(first_name([0x6D9, 0x73]), "KeyS")
        self.assertIsNone(first_name([0, 0]))

    def test_characters(self) -> None:
        self.assertEqual(keysym_char(0x61), "a")
        self.assertEqual(keysym_char(0xE9), "é")
        self.assertEqual(keysym_char(0x6C1), "а")
        self.assertEqual(keysym_char(0x6E1), "А")
        self.assertEqual(keysym_char(0x6A3), "ё")
        self.assertEqual(keysym_char(0x10020AC), "€")
        self.assertEqual(keysym_char(0xFFB5), "5")
        self.assertIsNone(keysym_char(0xFF09))

    def test_levels(self) -> None:
        self.assertEqual(level_for(0, 0x61), 0)
        self.assertEqual(level_for(0x1, 0x61), 1)
        self.assertEqual(level_for(0x2, 0x61), 1)  # CapsLock on a letter
        self.assertEqual(level_for(0x2, 0x31), 0)  # CapsLock does not shift digits
        self.assertEqual(level_for(0x10, 0xFF9C), 1)  # NumLock on the keypad
        self.assertEqual(level_for(0x80, 0x61), 2)  # AltGr

    def test_state(self) -> None:
        self.assertEqual(group_of(1 << 13), 1)
        self.assertEqual(state_modifiers(0x4 | 0x8 | 0x10), frozenset({"Ctrl", "Alt"}))
        self.assertEqual(state_modifiers(0x1 | 0x4, own="Shift"), frozenset({"Ctrl"}))


class WindowTest(unittest.TestCase):
    def test_kinds(self) -> None:
        self.assertEqual(window_kind(["_NET_WM_WINDOW_TYPE_POPUP_MENU"], True, False), "menu")
        self.assertEqual(window_kind(["_NET_WM_WINDOW_TYPE_COMBO"], True, False), "popup")
        self.assertEqual(window_kind(["_NET_WM_WINDOW_TYPE_TOOLTIP"], True, False), "tooltip")
        self.assertEqual(window_kind(["_NET_WM_WINDOW_TYPE_DIALOG"], False, True), "dialog")
        self.assertEqual(window_kind([], True, False), "popup")
        self.assertEqual(window_kind(["_NET_WM_WINDOW_TYPE_NORMAL"], False, True), "dialog")
        self.assertEqual(window_kind(["_NET_WM_WINDOW_TYPE_NORMAL"], False, False), "main")

    def test_resource_base(self) -> None:
        self.assertEqual(resource_base(0x4000002), resource_base(0x4000123))
        self.assertNotEqual(resource_base(0x4000002), resource_base(0x4200002))


class LayoutToggleTest(unittest.TestCase):
    def test_pairs_of_hotkey_modifiers_break_the_hotkeys(self) -> None:
        self.assertEqual(layout_toggle("grp:alt_shift_toggle,compose:menu"), "Alt+Shift")
        self.assertEqual(layout_toggle("grp:ctrl_shift_toggle"), "Ctrl+Shift")
        self.assertEqual(layout_toggle("grp:ctrl_alt_toggle"), "Ctrl+Alt")
        self.assertEqual(layout_toggle("grp:lalt_lshift_toggle"), "Alt+Shift")
        self.assertEqual(layout_toggle("grp:ctrl_shift_toggle_bidir"), "Ctrl+Shift")

    def test_other_switches_leave_the_hotkeys_alone(self) -> None:
        self.assertIsNone(layout_toggle(""))
        self.assertIsNone(layout_toggle("compose:menu"))
        self.assertIsNone(layout_toggle("grp:caps_toggle,grp_led:scroll"))
        self.assertIsNone(layout_toggle("grp:win_space_toggle"))
        self.assertIsNone(layout_toggle("grp:rctrl_rshift_toggle"))  # right-hand keys only
        self.assertIsNone(layout_toggle("grp:shifts_toggle"))  # both Shift keys, not a pair of modifiers


if __name__ == "__main__":
    unittest.main()
