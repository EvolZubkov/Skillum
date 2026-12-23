"""Tests of key classification (subsection 5.1 of ``recorder.md``).

Module: tests.test_keys
"""

from __future__ import annotations

import unittest

from skillum_recorder.keys import KeyClassifier, combination

CTRL = frozenset({"Ctrl"})
SHIFT = frozenset({"Shift"})


class KeyClassifierTest(unittest.TestCase):
    def test_combination_notation(self) -> None:
        self.assertEqual(combination("KeyS", frozenset({"Shift", "Ctrl"})), "Ctrl+Shift+S")
        self.assertEqual(combination("Tab", SHIFT), "Shift+Tab")
        self.assertEqual(combination("Digit1", frozenset({"Alt"})), "Alt+1")

    def test_control_keys(self) -> None:
        k = KeyClassifier()
        self.assertEqual(k.key_down(10, "Tab", frame=3), [{"t": 10, "type": "key", "keys": "Tab", "frame": 3}])
        self.assertEqual(k.key_down(20, "Tab", SHIFT, frame=3)[0]["keys"], "Shift+Tab")
        self.assertEqual(k.key_down(30, "KeyS", CTRL, frame=4)[0]["keys"], "Ctrl+S")
        self.assertEqual(k.key_down(40, "F10", SHIFT)[0]["keys"], "Shift+F10")

    def test_text_run_keeps_only_length(self) -> None:
        k = KeyClassifier()
        for i, ch in enumerate("Иванов"):
            self.assertEqual(k.key_down(100 + i, "KeyX", SHIFT if i == 0 else frozenset(), ch, frame=7), [])
        events = k.key_down(200, "Tab", frame=8)
        self.assertEqual(events[0], {"t": 100, "type": "text", "end": 105, "length": 6, "frame": 7})
        self.assertEqual(events[1]["keys"], "Tab")

    def test_text_value_when_asked(self) -> None:
        k = KeyClassifier(record_text=True)
        for i, ch in enumerate("ls -la"):
            k.key_down(i, "Space" if ch == " " else "KeyX", char=ch)
        self.assertEqual(k.flush(10)[0]["value"], "ls -la")

    def test_backspace_inside_run(self) -> None:
        k = KeyClassifier(record_text=True)
        for ch in "abc":
            k.key_down(0, "KeyX", char=ch)
        self.assertEqual(k.key_down(1, "Backspace"), [])
        event = k.flush(2)[0]
        self.assertEqual((event["length"], event["value"]), (2, "ab"))

    def test_backspace_and_space_alone_are_control(self) -> None:
        k = KeyClassifier()
        self.assertEqual(k.key_down(0, "Backspace")[0]["keys"], "Backspace")
        self.assertEqual(k.key_down(1, "Space", char=" ")[0]["keys"], "Space")

    def test_altgr_char_is_text(self) -> None:
        k = KeyClassifier(record_text=True)
        self.assertEqual(k.key_down(0, "KeyQ", frozenset({"Ctrl", "Alt"}), "@"), [])
        self.assertEqual(k.flush(1)[0]["value"], "@")
        self.assertEqual(k.key_down(2, "KeyQ", frozenset({"Ctrl", "Alt"}))[0]["keys"], "Ctrl+Alt+Q")

    def test_lone_alt(self) -> None:
        k = KeyClassifier()
        self.assertEqual(k.key_down(0, "Alt"), [])
        self.assertEqual(k.key_up(50, "Alt", frame=2), [{"t": 50, "type": "key", "keys": "Alt", "frame": 2}])
        k.key_down(60, "Alt")
        self.assertEqual(k.key_down(70, "F4", frozenset({"Alt"}))[0]["keys"], "Alt+F4")
        self.assertEqual(k.key_up(80, "Alt"), [])

    def test_modifiers_alone_are_silent(self) -> None:
        k = KeyClassifier()
        self.assertEqual(k.key_down(0, "Shift"), [])
        self.assertEqual(k.key_up(1, "Shift"), [])
        self.assertEqual(k.key_down(2, "CapsLock"), [])

    def test_silence_ends_run(self) -> None:
        k = KeyClassifier()
        k.key_down(0, "KeyA", char="a")
        self.assertEqual(k.tick(1500), [])
        self.assertEqual(k.tick(2500)[0]["length"], 1)

    def test_frame_resolved_lazily(self) -> None:
        calls = []

        def provider():
            calls.append(1)
            return 9

        k = KeyClassifier()
        k.key_down(0, "KeyA", char="a", frame=provider)
        k.key_down(1, "KeyB", char="b", frame=provider)
        self.assertEqual(len(calls), 1)  # only the first character of the run
        self.assertEqual(k.key_down(2, "Enter", frame=provider)[1]["frame"], 9)


if __name__ == "__main__":
    unittest.main()
