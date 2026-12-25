"""A scripted backend: synthetic frames and input from a JSON script, on virtual time.

Used by the tests and by the terminal mode (``--fake <script.json>``) until the real
layers exist. Time does not pass by itself: :meth:`FakeBackend.wait` advances it, so a
script of minutes runs in milliseconds.

Script format::

    {
      "size": [320, 200],
      "platform": {"os": "test", "session": "fake"},
      "capture": {"target": "window", "title": "Test", "dpr": 1},
      "screens": [
        {"t": 0, "color": [255, 255, 255], "title": "Test · Start", "boxes": [{"x": 10, "y": 10, "w": 50, "h": 20, "color": [0, 0, 255]}]},
        {"t": 1500, "color": [240, 240, 240], "obscured": [[0, 0, 10, 10]]}
      ],
      "input": [{"kind": "click", "t": 1400, "x": 30, "y": 20}],
      "end": 4000
    }

A screen lasts from its ``t`` until the next screen's ``t``. ``title`` is the title of the target window while the
screen lasts; a screen without it gives frames without a title.

Module: skillum_recorder.backends.fake
"""

from __future__ import annotations

import json
import platform as _platform
from typing import Any, Dict, List, Optional

from ..frames import FamilyWindow, Frame
from .base import Backend, InputEvent


def _paint(width: int, height: int, screen: Dict[str, Any]) -> bytes:
    pixels = bytearray(bytes(screen.get("color", [255, 255, 255])) * (width * height))
    for box in screen.get("boxes", []):
        row = bytes(box["color"]) * box["w"]
        for y in range(box["y"], min(height, box["y"] + box["h"])):
            start = (y * width + box["x"]) * 3
            pixels[start:start + len(row)] = row
    return bytes(pixels)


class FakeBackend(Backend):
    """Play a script as if a window were recorded.

    Args:
        script: The script object (see the module description).
        poll_ms: Virtual time added by every :meth:`wait`.
    """

    def __init__(self, script: Dict[str, Any], poll_ms: int = 200) -> None:
        self.script = script
        self.width, self.height = script.get("size", [320, 200])
        self.origin = tuple(script.get("origin", [0, 0]))
        self.poll_ms = poll_ms
        self._t = 0
        self._screens = sorted(script.get("screens", []), key=lambda s: s["t"])
        self._input = sorted(
            (InputEvent(**{k: (frozenset(v) if k == "modifiers" else v) for k, v in e.items()}) for e in script.get("input", [])),
            key=lambda e: e.t,
        )
        self._painted: Dict[int, bytes] = {}
        self._end = script.get("end", self._screens[-1]["t"] + 1000 if self._screens else 0)
        self.selected: Optional[str] = None

    @classmethod
    def from_file(cls, path: str, poll_ms: int = 200) -> "FakeBackend":
        """Load a script from a JSON file."""
        with open(path, encoding="utf-8") as stream:
            return cls(json.load(stream), poll_ms)

    def platform(self) -> Dict[str, Any]:
        info = {"os": "test", "session": "fake"}
        info.update(self.script.get("platform", {}))
        info["python"] = _platform.python_version()
        return info

    def capture(self) -> Dict[str, Any]:
        info = {"target": "window", "title": "Test", "dpr": 1, "mode": "full"}
        info.update(self.script.get("capture", {}))
        if self.selected is not None:
            info["target"] = self.selected
        return info

    def select_target(self, kind: str, rect: Any, hwnd: Optional[int]) -> None:
        """Take the target the picker chose (the interface tests); the script plays on."""
        self.selected = kind

    def frame_rect(self) -> Any:
        """Return the rectangle of the frames: the script's origin and size."""
        return (self.origin[0], self.origin[1], self.width, self.height)

    def busy_hotkeys(self) -> List[str]:
        return list(self.script.get("busy", []))

    def hotkey_conflict(self) -> Optional[str]:
        return self.script.get("toggle")

    def now(self) -> int:
        return self._t

    def _screen_index(self) -> Optional[int]:
        index = None
        for i, screen in enumerate(self._screens):
            if screen["t"] <= self._t:
                index = i
        return index

    def grab(self) -> Optional[Frame]:
        index = self._screen_index()
        if index is None:
            return None
        screen = self._screens[index]
        if index not in self._painted:
            self._painted[index] = _paint(self.width, self.height, screen)
        return Frame(
            t=self._t,
            width=self.width,
            height=self.height,
            pixels=self._painted[index],
            origin=self.origin,  # type: ignore[arg-type]
            windows=[FamilyWindow(w["kind"], tuple(w["rect"])) for w in screen.get("windows", [])],  # type: ignore[arg-type]
            overflow=bool(screen.get("overflow")),
            obscured=[tuple(r) for r in screen.get("obscured", [])],  # type: ignore[misc]
            title=screen.get("title"),  # type: ignore[arg-type]
        )

    def poll_input(self) -> List[InputEvent]:
        ready = [e for e in self._input if e.t <= self._t]
        self._input = [e for e in self._input if e.t > self._t]
        return ready

    def wait(self, ms: int) -> None:
        self._t += ms

    def finished(self) -> bool:
        return self._t >= self._end
