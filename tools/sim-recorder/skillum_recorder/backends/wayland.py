"""The reduced mode of a Wayland session: the whole screen through the system screenshot tool.

Wayland does not give one program the windows or the input of another on purpose, and
ALT Workstation K 10.4 ships no screenshot portal. What it does ship with KDE is
``spectacle``, which may capture the screen without a window and without a notification
(``-b -n -f -o <file>``). Every frame is one run of it, about half a second, so frames
come at that pace; clicks and keys are not seen, the frames are taken by the "screen
settled" and "timer" signals only (subsection 6.1 of ``recorder.md``).

The tool is asked for PPM, which costs nothing to read; a tool that writes PNG instead is
read too (:func:`skillum_recorder.png.decode_image`).

Module: skillum_recorder.backends.wayland
"""

from __future__ import annotations

import os
import platform as _platform
import shutil
import subprocess
import tempfile
import time
from typing import Any, Callable, Dict, List, Optional, Sequence

from ..frames import Frame
from ..png import decode_image
from .base import Backend, InputEvent

#: Where KDE keeps ``spectacle`` when the folder is not on ``PATH``.
SPECTACLE_PLACES = ("/usr/lib/kf5/bin/spectacle", "/usr/lib/kf6/bin/spectacle", "/usr/bin/spectacle")
#: One run of the tool may take this long before the frame is given up.
SHOT_TIMEOUT_S = 10.0

Runner = Callable[..., Any]


def find_spectacle() -> Optional[str]:
    """Return the path of ``spectacle``, or ``None`` when the system has none."""
    found = shutil.which("spectacle")
    if found:
        return found
    for place in SPECTACLE_PLACES:
        if os.access(place, os.X_OK):
            return place
    return None


def find_kdialog() -> Optional[str]:
    """Return the path of ``kdialog``, or ``None``."""
    return shutil.which("kdialog")


def show_message(text: str, title: str = "Рекордер Skill'Ум", run: Runner = subprocess.run) -> bool:
    """Show a message in a system dialog; for a launch from the menu, where no terminal is seen.

    Args:
        text: The message.
        title: The dialog title.
        run: ``subprocess.run`` or its stand-in in the tests.

    Returns:
        ``True`` when the dialog was shown.
    """
    tool = find_kdialog()
    if tool is None:
        return False
    try:
        run([tool, "--title", title, "--sorry", text], check=False)
    except OSError:
        return False
    return True


class WaylandBackend(Backend):
    """Whole-screen frames from ``spectacle``; no input, no hotkeys, no family windows.

    Args:
        tool: Path of ``spectacle``.
        run: ``subprocess.run`` or its stand-in in the tests.
        clock: Monotonic seconds; ``time.monotonic`` by default.
        sleep: ``time.sleep`` or its stand-in.
    """

    #: Mouse and keyboard are not recorded.
    has_input = False
    #: No recorder hotkeys either: Wayland does not let a program listen to keys globally.
    has_hotkeys = False
    #: The whole screen is filmed, the terminal too: its status line must stand still.
    films_terminal = True

    def __init__(self, tool: str, run: Runner = subprocess.run, clock: Callable[[], float] = time.monotonic,
                 sleep: Callable[[float], None] = time.sleep) -> None:
        self.tool = tool
        self._run = run
        self._clock = clock
        self._sleep = sleep
        self._t0 = clock()
        self._dir = tempfile.mkdtemp(prefix="skillum-shot-")
        self._suffixes: List[str] = ["ppm", "png"]
        #: Why the last frame could not be taken, for the terminal; ``None`` after a good one.
        self.error: Optional[str] = None
        self._last_wait = clock()

    def _command(self, path: str) -> Sequence[str]:
        return [self.tool, "-b", "-n", "-f", "-o", path]

    def _shot(self, suffix: str) -> Optional[bytes]:
        path = os.path.join(self._dir, "shot." + suffix)
        try:
            os.remove(path)
        except OSError:
            pass
        try:
            self._run(self._command(path), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                      timeout=SHOT_TIMEOUT_S, check=False)
        except (OSError, subprocess.SubprocessError) as error:
            self.error = "spectacle не запустился: %s" % error
            return None
        try:
            with open(path, "rb") as stream:
                return stream.read()
        except OSError:
            self.error = "spectacle не сохранил снимок экрана"
            return None

    # -- Backend -----------------------------------------------------------------------------

    def platform(self) -> Dict[str, Any]:
        return {"os": "linux", "session": "wayland", "python": _platform.python_version()}

    def capture(self) -> Dict[str, Any]:
        return {"target": "screen", "title": None, "dpr": None, "mode": "reduced"}

    def busy_hotkeys(self) -> List[str]:
        return []

    def now(self) -> int:
        return int((self._clock() - self._t0) * 1000)

    def grab(self) -> Optional[Frame]:
        t = self.now()
        # The first format the tool both writes and the decoder reads stays for the recording.
        for suffix in list(self._suffixes):
            data = self._shot(suffix)
            if data is None:
                continue
            try:
                width, height, pixels = decode_image(data)
            except ValueError as error:
                self.error = "снимок экрана не прочитан: %s" % error
                continue
            self._suffixes = [suffix]
            self.error = None
            return Frame(t=t, width=width, height=height, pixels=pixels)
        return None

    def poll_input(self) -> List[InputEvent]:
        return []

    def wait(self, ms: int) -> None:
        # A shot already took its share of the period: frames come as often as the tool allows.
        spent = self._clock() - self._last_wait
        rest = ms / 1000.0 - spent
        if rest > 0:
            self._sleep(rest)
        self._last_wait = self._clock()

    def close(self) -> None:
        shutil.rmtree(self._dir, ignore_errors=True)
