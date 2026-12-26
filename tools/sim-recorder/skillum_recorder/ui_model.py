"""State machine of the recorder interface: the 11 states of the approved wireframe.

The native layers (Win32 and GDI, Xlib) only draw :meth:`UiModel.view` and forward user
actions to the model; every decision about what comes next lives here, so it is tested
once for both systems. States and transitions: ``docs/specs/sim-scenario/recorder-screens.md``.

Module: skillum_recorder.ui_model
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from . import texts
from .texts import MODE_REGION, MODE_SCREEN, MODE_WINDOW

PICK = "pick"
RECORDING = "recording"
PAUSED = "paused"
SAVING = "saving"
SAVED = "saved"
FAILED = "failed"
CLOSED = "closed"

#: A warning stays on the panel this long after its cause disappeared.
WARNING_HOLD_MS = 5000
#: The expanded strip collapses again after this long without the pointer over it.
STRIP_HOLD_MS = 3000


@dataclass
class Settings:
    """Choices remembered between launches.

    Attributes:
        mode: Last target mode.
        text: Record typed text.
        every_ms: Timer interval, ``0`` = off.
        panel: Where the author dragged the panel: the centre of its card and its top
            edge, in screen pixels; ``None`` = top centre of the target's screen.
    """

    mode: str = MODE_WINDOW
    text: bool = False
    every_ms: int = 0
    panel: Optional[Tuple[int, int]] = None


@dataclass
class _Warning:
    seen: int
    frames: List[int] = field(default_factory=list)


class UiModel:
    """The recorder interface as data.

    Args:
        settings: Remembered choices; the model changes them in place.
        busy_hotkeys: Letters of hotkeys the system refused (state 1a).
        layout_toggle: The layout switch that makes every hotkey impossible to press
            (state 1a with its own text), from :meth:`Backend.hotkey_conflict`.
        no_input: The system gives no mouse and keyboard (state 1a with its own text); it
            wins over the other variants, as it changes what gets into the recording.
        strip_for_screen: Collapse the panel into a strip when the target is a whole
            screen, or when no free place is left beside the target (Linux X11, where the
            panel cannot be hidden from capture).
    """

    def __init__(self, settings: Settings, busy_hotkeys: Optional[List[str]] = None, strip_for_screen: bool = False,
                 layout_toggle: Optional[str] = None, no_input: bool = False) -> None:
        self.settings = settings
        self.no_input = no_input
        self.busy_hotkeys = list(busy_hotkeys or [])
        self.layout_toggle = layout_toggle
        self.strip_for_screen = strip_for_screen
        self.state = PICK
        self.params_open = False
        self.return_to: Optional[str] = None
        self.target: Optional[str] = None
        self.frames = 0
        self.elapsed_ms = 0
        self.result: Dict[str, Any] = {}
        self._warnings: Dict[str, _Warning] = {}
        self._strip_until = -1
        #: No free place for the panel beside the target (set by the platform layer).
        self.crowded = False

    # -- target picking ---------------------------------------------------------------------

    def select_mode(self, mode: str) -> None:
        """Switch the target mode (buttons and keys 1, 2, 3)."""
        if self.state == PICK and mode in (MODE_WINDOW, MODE_REGION, MODE_SCREEN):
            self.settings.mode = mode

    def toggle_params(self) -> None:
        """Open or close the parameters list (state 4)."""
        if self.state == PICK:
            self.params_open = not self.params_open

    def set_text(self, on: bool) -> None:
        """Turn recording of typed text on or off."""
        self.settings.text = on

    def set_timer(self, every_ms: int) -> None:
        """Choose the timer interval from :data:`skillum_recorder.texts.TIMER_CHOICES`."""
        if every_ms in dict(texts.TIMER_CHOICES):
            self.settings.every_ms = every_ms

    def escape(self) -> None:
        """Esc on the picker: close the parameters first, then cancel."""
        if self.state == PICK and self.params_open:
            self.params_open = False
        else:
            self.cancel()

    def cancel(self) -> None:
        """"Отмена": leave the picker; back to the recording when changing target."""
        if self.state != PICK:
            return
        self.params_open = False
        self.state = self.return_to or CLOSED
        self.return_to = None

    def target_chosen(self, t: int) -> None:
        """A target was clicked or drawn: recording starts or goes on with the new target.

        Args:
            t: Current time, for the strip of a whole-screen target.
        """
        if self.state != PICK:
            return
        self.params_open = False
        self.target = self.settings.mode
        self.state = PAUSED if self.return_to == PAUSED else RECORDING
        self.return_to = None
        self._warnings.clear()
        self._strip_until = -1

    # -- recording --------------------------------------------------------------------------

    def pause(self) -> None:
        """"Пауза"."""
        if self.state == RECORDING:
            self.state = PAUSED

    def resume(self) -> None:
        """"Продолжить"."""
        if self.state == PAUSED:
            self.state = RECORDING

    def change_target(self) -> None:
        """"Сменить цель": the picker opens, the recording waits behind it."""
        if self.state in (RECORDING, PAUSED):
            self.return_to = self.state
            self.state = PICK

    def target_closed(self) -> None:
        """The target window disappeared: the recording pauses and the picker opens."""
        if self.state in (RECORDING, PAUSED):
            self.return_to = PAUSED
            self.state = PICK

    def progress(self, frames: int, elapsed_ms: int) -> None:
        """Update the counter and the timer of the panel."""
        self.frames = frames
        self.elapsed_ms = elapsed_ms

    def update_warnings(self, t: int, active: Dict[str, List[int]]) -> None:
        """Take the active warnings of the session.

        Args:
            t: Current time.
            active: Kind -> affected frame ids, as ``RecordingSession.warnings`` returns.
        """
        for kind, ids in active.items():
            warning = self._warnings.setdefault(kind, _Warning(t))
            warning.seen = t
            for frame_id in ids:
                if frame_id not in warning.frames:
                    warning.frames.append(frame_id)
        for kind in list(self._warnings):
            if kind not in active and t - self._warnings[kind].seen > WARNING_HOLD_MS:
                del self._warnings[kind]

    def strip_hover(self, t: int) -> None:
        """A click on the strip or the pointer over the expanded panel keeps it open."""
        self._strip_until = t + STRIP_HOLD_MS

    def done(self) -> None:
        """"Готово": the bundle is being built."""
        if self.state in (RECORDING, PAUSED):
            self.state = SAVING

    def saved(self, file_name: str, frames: int, duration_ms: int, size: int) -> None:
        """The bundle is built (state 9)."""
        if self.state == SAVING:
            self.state = SAVED
            self.result = {"file": file_name, "frames": frames, "duration": duration_ms, "size": size}

    def failed(self, reason: str, frames: int) -> None:
        """The bundle could not be built (state 10)."""
        if self.state == SAVING:
            self.state = FAILED
            self.result = {"reason": reason, "frames": frames}

    def retry(self) -> None:
        """"Повторить"."""
        if self.state == FAILED:
            self.state = SAVING

    def new_recording(self) -> None:
        """"Новая запись", or the snap hotkey while nothing is recorded."""
        if self.state in (SAVED, FAILED):
            self.state = PICK
            self.return_to = None
            self.frames = 0
            self.elapsed_ms = 0
            self.result = {}

    def close(self) -> None:
        """"Закрыть"."""
        if self.state in (SAVED, FAILED):
            self.state = CLOSED

    # -- view -------------------------------------------------------------------------------

    def strippable(self) -> bool:
        """Tell whether the panel of this recording collapses into the strip at all."""
        return self.strip_for_screen and (self.target == MODE_SCREEN or self.crowded)

    def is_strip(self, t: int) -> bool:
        """Tell whether the panel is collapsed into the strip (state 7)."""
        return self.strippable() and self.state in (RECORDING, PAUSED) and t > self._strip_until

    def view(self, t: int) -> Dict[str, Any]:
        """Return what to draw now.

        Args:
            t: Current time.

        Returns:
            A dictionary with ``state`` and the strings and switches of that state.
        """
        if self.state == PICK:
            view: Dict[str, Any] = {
                "state": PICK,
                "mode": self.settings.mode,
                "modes": [(m, texts.MODE_LABELS[m]) for m in (MODE_WINDOW, MODE_REGION, MODE_SCREEN)],
                "hint": texts.PICK_HINTS[self.settings.mode],
                "params_open": self.params_open,
            }
            if self.no_input:
                view["banner"] = dict(texts.NO_INPUT_BANNER)
            elif self.layout_toggle:
                view["banner"] = texts.layout_banner(self.layout_toggle)
            elif self.busy_hotkeys:
                view["banner"] = texts.busy_banner(self.busy_hotkeys)
            if self.params_open:
                view["params"] = {
                    "text_label": texts.TEXT_SWITCH,
                    "text_on": self.settings.text,
                    "text_desc": texts.TEXT_SWITCH_DESC if self.settings.text else None,
                    "timer_label": texts.TIMER_LABEL,
                    "timer": [(ms, label, ms == self.settings.every_ms) for ms, label in texts.TIMER_CHOICES],
                }
            return view
        if self.state in (RECORDING, PAUSED):
            paused = self.state == PAUSED
            active = {k: w.frames for k, w in self._warnings.items()}
            view = {
                "state": self.state,
                "strip": self.is_strip(t),
                "strippable": self.strippable(),
                "tag": ("Пауза " if paused else "Запись ") + texts.clock(self.elapsed_ms),
                "tag_tone": "neutral" if paused else "error",
                "strip_label": texts.clock(self.elapsed_ms),
                "frames": texts.frames_count(self.frames),
                "buttons": [
                    ("snap", "Снять", not paused),
                    ("resume" if paused else "pause", "Продолжить" if paused else "Пауза", True),
                    ("target", "Сменить цель", True),
                    ("done", "Готово", True),
                ],
            }
            if active:
                first = next(iter(active))
                view["warning"] = {"tag": texts.WARNING_TAGS[first], "lines": texts.warning_lines(active)}
            return view
        if self.state == SAVING:
            return {"state": SAVING, "line": texts.saving_line(self.frames)}
        if self.state == SAVED:
            r = self.result
            return {
                "state": SAVED,
                "tag": "Сохранено",
                "file": r["file"],
                "line": texts.saved_line(r["frames"], r["duration"], r["size"]),
                "buttons": [("folder", "Показать в папке"), ("new", "Новая запись"), ("close", "Закрыть")],
            }
        if self.state == FAILED:
            r = self.result
            return {
                "state": FAILED,
                "tag": "Не сохранено",
                "reason": r["reason"],
                "line": texts.kept_line(r["frames"]),
                "buttons": [("retry", "Повторить"), ("workdir", "Показать папку записи"), ("close", "Закрыть")],
            }
        return {"state": CLOSED}
