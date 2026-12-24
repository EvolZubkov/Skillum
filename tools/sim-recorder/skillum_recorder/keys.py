"""Key classification: control keys become ``key`` events, typing becomes ``text`` runs.

Platform layers translate virtual-key codes (Windows) and keysyms (X11) into the physical
key names used here, so the rules are written once (subsection 5.1 of ``recorder.md``):

- control keys (Tab, arrows, Enter, Esc, F-keys, ...) and any key held with Ctrl, Alt or
  Meta produce a ``key`` event with a combination in the scenario format notation, for
  example ``Shift+Tab`` or ``Ctrl+S``; a letter is the physical key, whatever the layout;
- printable characters, also with Shift or AltGr, form a ``text`` run that keeps only the
  number of characters unless recording the text was asked for;
- modifiers alone are not written, except a lone Alt press, which opens a menu bar.

Recorder hotkeys must be filtered out by the caller before they reach the classifier.

Module: skillum_recorder.keys
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable, Dict, FrozenSet, List, Optional, Union

FrameRef = Union[int, None, Callable[[], Optional[int]]]
"""A frame id, or a callable that saves the frame before the press and returns its id.

A callable lets the caller save a frame only for presses that need one: a control key
or the first character of a text run, not every typed character.
"""


def _resolve(frame: FrameRef) -> Optional[int]:
    return frame() if callable(frame) else frame

#: Modifier key names as platform layers report them.
MODIFIERS = frozenset({"Ctrl", "Alt", "Shift", "Meta", "AltGr"})

#: Order of modifiers inside a combination, as in the scenario format.
MODIFIER_ORDER = ("Ctrl", "Alt", "Shift", "Meta")

#: Keys that are control keys on their own, without modifiers.
CONTROL_KEYS = frozenset(
    {"Tab", "Enter", "Escape", "Space", "Backspace", "Delete", "Insert", "Home", "End",
     "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
     "ContextMenu", "PrintScreen", "Pause"}
    | {"F%d" % n for n in range(1, 25)}
)

#: A text run ends after this much silence.
TEXT_GAP_MS = 2000


def key_label(name: str) -> str:
    """Turn a physical key name into its label inside a combination.

    ``KeyS`` becomes ``S`` and ``Digit1`` becomes ``1``; other names stay as they are.

    Args:
        name: Physical key name.

    Returns:
        The label.
    """
    if name.startswith("Key") and len(name) == 4:
        return name[3]
    if name.startswith("Digit") and len(name) == 6:
        return name[5]
    return name


def combination(name: str, modifiers: FrozenSet[str]) -> str:
    """Build a combination string such as ``Ctrl+Shift+S``.

    Args:
        name: Physical key name of the main key.
        modifiers: Modifiers held; ``AltGr`` is not part of a combination.

    Returns:
        The combination in the scenario format notation.
    """
    parts = [m for m in MODIFIER_ORDER if m in modifiers]
    parts.append(key_label(name))
    return "+".join(parts)


@dataclass
class _TextRun:
    t: int
    last: int
    frame: Optional[int]
    length: int = 0
    value: List[str] = field(default_factory=list)


class KeyClassifier:
    """Turn key presses into journal events.

    Args:
        record_text: Keep the typed characters (the ``--text`` option); otherwise a text
            run keeps only its length.
    """

    def __init__(self, record_text: bool = False) -> None:
        self.record_text = record_text
        self._run: Optional[_TextRun] = None
        self._lone: Optional[str] = None

    def key_down(
        self,
        t: int,
        name: str,
        modifiers: FrozenSet[str] = frozenset(),
        char: Optional[str] = None,
        frame: FrameRef = None,
    ) -> List[Dict[str, object]]:
        """Classify one key press.

        Args:
            t: Time of the press, milliseconds since the start.
            name: Physical key name (``KeyS``, ``Tab``, ``Ctrl`` ...).
            modifiers: Modifiers held at the moment of the press, the key itself excluded.
            char: The character the press produced in the current layout, if any.
            frame: The frame captured before the press, see :data:`FrameRef`.

        Returns:
            Events finished by this press: a closed text run and, for a control key, its
            ``key`` event.
        """
        events: List[Dict[str, object]] = self._close_if_silent(t)
        if name in MODIFIERS:
            self._lone = name if not modifiers else None
            return events
        self._lone = None
        # On Windows AltGr arrives as Ctrl+Alt: a printable character produced with both is text.
        produces_text = char is not None and char.isprintable() and (
            "AltGr" in modifiers
            or not (modifiers & {"Ctrl", "Alt", "Meta"})
            or ({"Ctrl", "Alt"} <= modifiers and "Meta" not in modifiers)
        )
        if name == "Space" and not (modifiers - {"Shift"}):
            produces_text = self._run is not None
        if name == "Backspace" and self._run is not None and not modifiers:
            self._run.length = max(0, self._run.length - 1)
            if self._run.value:
                self._run.value.pop()
            self._run.last = t
            return events
        if produces_text:
            if self._run is None:
                self._run = _TextRun(t=t, last=t, frame=_resolve(frame))
            self._run.length += 1
            self._run.last = t
            if self.record_text:
                self._run.value.append(" " if name == "Space" else str(char))
            return events
        if name in CONTROL_KEYS or modifiers & {"Ctrl", "Alt", "Meta"}:
            events.extend(self.flush(t))
            events.append({"t": t, "type": "key", "keys": combination(name, modifiers), "frame": _resolve(frame)})
        return events

    def key_up(self, t: int, name: str, frame: FrameRef = None) -> List[Dict[str, object]]:
        """Report a key release; a lone Alt press and release is a control key.

        Args:
            t: Time of the release.
            name: Physical key name.
            frame: The frame captured before the press of the lone Alt, see :data:`FrameRef`.

        Returns:
            The ``key`` event of a lone Alt, or nothing.
        """
        if name == "Alt" and self._lone == "Alt":
            self._lone = None
            events = self.flush(t)
            events.append({"t": t, "type": "key", "keys": "Alt", "frame": _resolve(frame)})
            return events
        if name == self._lone:
            self._lone = None
        return []

    def flush(self, t: int) -> List[Dict[str, object]]:
        """Close the open text run, as a click or a control key does.

        Args:
            t: The moment of the event that ends the run.

        Returns:
            The closed ``text`` event, or nothing when no run is open.
        """
        run, self._run = self._run, None
        if run is None:
            return []
        event: Dict[str, object] = {
            "t": run.t, "type": "text", "end": run.last, "length": run.length, "frame": run.frame,
        }
        if self.record_text:
            event["value"] = "".join(run.value)
        return [event]

    def tick(self, t: int) -> List[Dict[str, object]]:
        """Close a text run that has been silent longer than :data:`TEXT_GAP_MS`.

        Args:
            t: Current time.

        Returns:
            The closed ``text`` event, or nothing.
        """
        return self._close_if_silent(t)

    def _close_if_silent(self, t: int) -> List[Dict[str, object]]:
        if self._run is not None and t - self._run.last > TEXT_GAP_MS:
            return self.flush(t)
        return []
