"""Tests of the Windows rules that need no Windows: key names and window kinds.

Module: tests.test_winrules
"""

from __future__ import annotations

import unittest

from skillum_recorder.backends.winrules import HOTKEY_VK, key_name, window_kind
from skillum_recorder.keys import CONTROL_KEYS, MODIFIERS

WS_POPUP, WS_CAPTION, WS_OVERLAPPEDWINDOW = 0x80000000, 0x00C00000, 0x00CF0000


class KeyNameTest(unittest.TestCase):
    def test_physical_names(self) -> None:
        self.assertEqual(key_name(0x53), "KeyS")
        self.assertEqual(key_name(0x31), "Digit1")
        self.assertEqual(key_name(0x70), "F1")
        self.assertEqual(key_name(0x87), "F24")
        self.assertEqual(key_name(0x67), "Numpad7")
        self.assertEqual(key_name(0xA3), "Ctrl")
        self.assertEqual(key_name(0x5B), "Meta")
        self.assertIsNone(key_name(0xAD))  # volume mute

    def test_names_known_to_the_classifier(self) -> None:
        for vk in range(256):
            name = key_name(vk)
            if name in MODIFIERS:
                continue
            if name in {"Tab", "Enter", "Escape", "ArrowDown", "F10", "ContextMenu"}:
                self.assertIn(name, CONTROL_KEYS)

    def test_hotkey_letters(self) -> None:
        self.assertEqual({key_name(vk) for vk in HOTKEY_VK.values()}, {"KeyS", "KeyP", "KeyT", "KeyD"})


class WindowKindTest(unittest.TestCase):
    def test_by_class(self) -> None:
        self.assertEqual(window_kind("#32768", WS_POPUP, False), "menu")
        self.assertEqual(window_kind("#32770", WS_POPUP | WS_CAPTION, True), "dialog")
        self.assertEqual(window_kind("tooltips_class32", WS_POPUP, False), "tooltip")
        self.assertEqual(window_kind("ComboLBox", WS_POPUP | WS_CAPTION, False), "popup")

    def test_by_style(self) -> None:
        self.assertEqual(window_kind("Notepad", WS_OVERLAPPEDWINDOW, False), "main")
        self.assertEqual(window_kind("TkTopLevel", WS_OVERLAPPEDWINDOW, True), "dialog")
        self.assertEqual(window_kind("TkTopLevel", WS_POPUP | WS_CAPTION, False), "dialog")
        self.assertEqual(window_kind("TkTopLevel", 0, False), "popup")


if __name__ == "__main__":
    unittest.main()
