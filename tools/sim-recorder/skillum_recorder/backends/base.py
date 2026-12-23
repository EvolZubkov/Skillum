"""The contract between the recorder core and a platform layer.

A backend owns the clock, captures frames of the chosen target and reports input in
screen coordinates. The core never imports ``ctypes``; only backends do.

Module: skillum_recorder.backends.base
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, FrozenSet, List, Optional

from ..frames import Frame

#: Input event kinds a backend reports.
CLICK = "click"
WHEEL = "wheel"
KEY_DOWN = "key_down"
KEY_UP = "key_up"
HOTKEY = "hotkey"
TARGET_CLOSED = "target_closed"


@dataclass
class InputEvent:
    """One input event in screen coordinates.

    Attributes:
        kind: One of the kinds above.
        t: Time on the backend clock, milliseconds since the start.
        x: Screen X of the pointer (mouse events).
        y: Screen Y of the pointer (mouse events).
        button: ``left``, ``right`` or ``middle`` (clicks).
        double: The click completed a double click.
        dx: Horizontal wheel delta.
        dy: Vertical wheel delta.
        name: Physical key name (key events) or hotkey letter (``hotkey``).
        modifiers: Modifiers held (key events).
        char: Character the key produced in the current layout.
    """

    kind: str
    t: int
    x: int = 0
    y: int = 0
    button: str = "left"
    double: bool = False
    dx: int = 0
    dy: int = 0
    name: str = ""
    modifiers: FrozenSet[str] = field(default_factory=frozenset)
    char: Optional[str] = None


class Backend:
    """Base class of platform layers; every method must be overridden."""

    def platform(self) -> Dict[str, Any]:
        """Return ``platform`` of ``recording.json``: ``os``, ``session``, ``python``."""
        raise NotImplementedError

    def capture(self) -> Dict[str, Any]:
        """Return ``capture`` of ``recording.json``: ``target``, ``title``, ``dpr``, ``mode``."""
        raise NotImplementedError

    def busy_hotkeys(self) -> List[str]:
        """Return letters of recorder hotkeys the system refused to register."""
        raise NotImplementedError

    def hotkey_conflict(self) -> Optional[str]:
        """Return the layout switch that makes the hotkeys impossible to press, if any.

        ``Alt+Shift``, ``Ctrl+Shift`` or ``Ctrl+Alt`` on X11 when the keyboard layout is
        switched by that pair; ``None`` where the hotkeys can be pressed (Windows switches
        the layout only after the keys are released).
        """
        return None

    def now(self) -> int:
        """Return the current time on the backend clock in milliseconds."""
        raise NotImplementedError

    def grab(self) -> Optional[Frame]:
        """Capture the target now; ``None`` when it cannot be captured at the moment."""
        raise NotImplementedError

    def poll_input(self) -> List[InputEvent]:
        """Return input events that arrived since the previous call, oldest first."""
        raise NotImplementedError

    def wait(self, ms: int) -> None:
        """Wait until the next poll."""
        raise NotImplementedError

    def retarget(self) -> Optional[Dict[str, Any]]:
        """Switch to the window under the pointer (the "change target" hotkey).

        Returns:
            ``{"target": ..., "title": ...}`` of the new target, or ``None`` when there is
            no suitable window there or the backend cannot change targets.
        """
        return None

    def finished(self) -> bool:
        """Tell whether the source has nothing more to give (scripted sources only)."""
        return False

    def close(self) -> None:
        """Release hooks, hotkeys and system handles."""
