"""One recording session: polled frames and input events in, journal entries out.

:class:`RecordingSession` is the platform-free heart of the recorder. Platform layers call
it with frames from the capture backend and with input events in SCREEN coordinates; the
session turns coordinates into frame coordinates, pairs clicks and keys with the frame
captured before them, honours pause, and reports the warnings the panel shows
(``obscured``, ``overflow``, black frame).

A wheel scroll inside the target is material for a panorama (step 10 of the scenario
track), so its frames must overlap: every wheel event saves the frame before it, and while a
series lasts (less than :data:`SCROLL_SERIES_MS` since the last notch) every polled frame
with an image not saved yet is saved too, with the trigger ``scroll``. The "screen settled"
signal still picks the frame after the series.

All times are milliseconds on one monotonic clock that starts at the beginning of the
recording; the caller owns the clock, which keeps the session testable.

Module: skillum_recorder.session
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, FrozenSet, List, Optional

from .frames import (
    TRIGGER_CLICK,
    TRIGGER_HOTKEY,
    TRIGGER_KEY,
    TRIGGER_SCROLL,
    Frame,
    FrameSelector,
)
from .journal import Recording
from .keys import KeyClassifier

#: Warning kinds the panel shows, in the order of the tooltip list.
WARNING_KINDS = ("obscured", "overflow", "black")

#: A wheel scroll series lasts while notches come closer than this; its frames are saved.
SCROLL_SERIES_MS = 600


@dataclass
class SessionOptions:
    """Signals and options of a recording (section 5 of ``recorder.md``).

    Attributes:
        settle_ms: "Screen settled" delay; ``0`` disables the signal.
        every_ms: Timer interval; ``0`` disables the timer.
        ring_ms: Ring buffer depth for frames before input.
        clicks: Record mouse clicks and scrolling.
        keys: Record control keys and text runs.
        text: Keep typed characters.
    """

    settle_ms: int = 600
    every_ms: int = 0
    ring_ms: int = 2000
    clicks: bool = True
    keys: bool = True
    text: bool = False


class RecordingSession:
    """Drive a :class:`Recording` from polled frames and input events.

    Args:
        recording: The journal to write to.
        options: Signals and options.
        start_t: Backend time the recording starts at: the panel timer counts from it.
    """

    def __init__(self, recording: Recording, options: SessionOptions, start_t: int = 0) -> None:
        self.recording = recording
        self.options = options
        self.selector = FrameSelector(options.settle_ms, options.every_ms, options.ring_ms)
        self.classifier = KeyClassifier(record_text=options.text)
        self.paused = False
        self._active_ms = 0
        self._resumed_at: Optional[int] = start_t
        self._warnings: Dict[str, List[int]] = {}
        #: Time of the last wheel notch inside the target while a scroll series lasts.
        self._last_wheel: Optional[int] = None

    # -- frames ---------------------------------------------------------------------------

    def observe(self, frame: Frame) -> None:
        """Take one polled frame: save the picks and update the warnings.

        Args:
            frame: The frame just captured.
        """
        if self.paused:
            return
        for pick in self.selector.observe(frame):
            frame_id = self.recording.save_frame(pick.frame, pick.trigger)
            self._note_warnings(pick.frame, frame_id)
        if self._last_wheel is not None:
            if frame.t - self._last_wheel < SCROLL_SERIES_MS:
                # An image already saved keeps its frame: the journal drops repeats.
                self._note_warnings(frame, self.recording.save_frame(frame, TRIGGER_SCROLL))
            else:
                self._last_wheel = None
        self._close_text(self.classifier.tick(frame.t))
        self._refresh_warnings(frame)

    def _note_warnings(self, frame: Frame, frame_id: int) -> None:
        for kind, active in (("obscured", bool(frame.obscured)), ("overflow", frame.overflow), ("black", frame.is_black())):
            if active:
                ids = self._warnings.setdefault(kind, [])
                if frame_id not in ids:
                    ids.append(frame_id)

    def _refresh_warnings(self, frame: Frame) -> None:
        if not frame.obscured:
            self._warnings.pop("obscured", None)
        if not frame.overflow:
            self._warnings.pop("overflow", None)
        if not frame.is_black():
            self._warnings.pop("black", None)

    def warnings(self) -> Dict[str, List[int]]:
        """Return the active warnings with the ids of the saved frames they affect.

        Returns:
            A mapping from a kind of :data:`WARNING_KINDS` to frame ids, kinds in order.
            A kind is active while the latest frame still has the problem; the panel
            keeps showing it for five more seconds (the UI model's job).
        """
        return {k: list(self._warnings[k]) for k in WARNING_KINDS if k in self._warnings}

    def _save_before(self, t: int, trigger: str) -> Optional[int]:
        frame = self.selector.frame_before(t)
        if frame is None:
            return None
        frame_id = self.recording.save_frame(frame, trigger)
        self._note_warnings(frame, frame_id)
        return frame_id

    # -- input ----------------------------------------------------------------------------

    def _local(self, t: int, sx: int, sy: int):
        frame = self.selector.frame_before(t)
        if frame is None:
            return None, 0, 0, False
        x, y = sx - frame.origin[0], sy - frame.origin[1]
        return frame, x, y, 0 <= x < frame.width and 0 <= y < frame.height

    def click(self, t: int, sx: int, sy: int, button: str = "left", double: bool = False) -> None:
        """Record a mouse button press.

        A click inside the target saves the frame before it; a click outside is logged with
        ``inside: false`` and no frame. Either closes an open text run.

        Args:
            t: Time of the press.
            sx: Screen X of the pointer.
            sy: Screen Y of the pointer.
            button: ``left``, ``right`` or ``middle``.
            double: The press completed a double click.
        """
        if self.paused or not self.options.clicks:
            return
        frame, x, y, inside = self._local(t, sx, sy)
        if frame is None:
            return
        self._close_text(self.classifier.flush(t))
        frame_id = self._save_before(t, TRIGGER_CLICK) if inside else None
        self.recording.add_event({
            "t": t, "type": "click", "button": button, "double": double,
            "x": x, "y": y, "inside": inside, "frame": frame_id,
        })

    def wheel(self, t: int, sx: int, sy: int, dx: int, dy: int) -> None:
        """Record a scroll of the mouse wheel.

        A scroll inside the target saves the frame before it, as a click does, and starts or
        continues a scroll series: until :data:`SCROLL_SERIES_MS` pass without a notch,
        :meth:`observe` saves every new image, so the frames of the series overlap. The event
        points at the frame before it; a scroll outside the target has no frame.

        Args:
            t: Time of the scroll.
            sx: Screen X of the pointer.
            sy: Screen Y of the pointer.
            dx: Horizontal wheel delta.
            dy: Vertical wheel delta.
        """
        if self.paused or not self.options.clicks:
            return
        frame, x, y, inside = self._local(t, sx, sy)
        if frame is None:
            return
        frame_id = None
        if inside:
            frame_id = self._save_before(t, TRIGGER_SCROLL)
            self._last_wheel = t
        self.recording.add_event({
            "t": t, "type": "wheel", "dx": dx, "dy": dy, "x": x, "y": y,
            "inside": inside, "frame": frame_id,
        })

    def key_down(self, t: int, name: str, modifiers: FrozenSet[str] = frozenset(), char: Optional[str] = None) -> None:
        """Record a key press (recorder hotkeys must not come here).

        Args:
            t: Time of the press.
            name: Physical key name.
            modifiers: Modifiers held.
            char: Character produced in the current layout, if any.
        """
        if self.paused or not self.options.keys:
            return
        events = self.classifier.key_down(t, name, modifiers, char, lambda: self._save_before(t, TRIGGER_KEY))
        self._write(events)

    def key_up(self, t: int, name: str) -> None:
        """Record a key release (matters only for a lone Alt).

        Args:
            t: Time of the release.
            name: Physical key name.
        """
        if self.paused or not self.options.keys:
            return
        self._write(self.classifier.key_up(t, name, lambda: self._save_before(t, TRIGGER_KEY)))

    def _close_text(self, events: List[Dict[str, Any]]) -> None:
        self._write(events)

    def _write(self, events: List[Dict[str, Any]]) -> None:
        for event in events:
            self.recording.add_event(event)

    # -- commands -------------------------------------------------------------------------

    def mark(self, t: int) -> Optional[int]:
        """Save the current frame now (the "Снять" button and hotkey).

        Args:
            t: Time of the command.

        Returns:
            The id of the saved frame, or ``None`` on pause or before the first frame.
        """
        if self.paused:
            return None
        frame = self.selector.latest()
        if frame is None:
            return None
        frame_id = self.recording.save_frame(frame, TRIGGER_HOTKEY)
        self._note_warnings(frame, frame_id)
        self.recording.add_event({"t": t, "type": "mark", "frame": frame_id})
        return frame_id

    def pause(self, t: int) -> None:
        """Pause: frames, clicks and keys are not recorded until :meth:`resume`.

        Args:
            t: Time of the command.
        """
        if self.paused:
            return
        self._close_text(self.classifier.flush(t))
        self.paused = True
        self._last_wheel = None
        if self._resumed_at is not None:
            self._active_ms += t - self._resumed_at
        self._resumed_at = None
        self._warnings.clear()
        self.recording.add_event({"t": t, "type": "pause"})

    def resume(self, t: int) -> None:
        """Continue after :meth:`pause`.

        Args:
            t: Time of the command.
        """
        if not self.paused:
            return
        self.paused = False
        self._resumed_at = t
        self.recording.add_event({"t": t, "type": "resume"})

    def change_target(self, t: int, target: str, title: Optional[str] = None) -> None:
        """Switch to another target in the same recording.

        Args:
            t: Time of the change.
            target: ``window``, ``region`` or ``screen``.
            title: Title of the new target window, if any.
        """
        self._close_text(self.classifier.flush(t))
        self.selector.reset()
        self._last_wheel = None
        self._warnings.clear()
        self.recording.add_event({"t": t, "type": "target", "target": target, "title": title})

    def active_ms(self, t: int) -> int:
        """Return the recording time without pauses, as the panel timer shows it.

        Args:
            t: Current time.

        Returns:
            Milliseconds recorded so far.
        """
        running = t - self._resumed_at if self._resumed_at is not None else 0
        return self._active_ms + running

    def finish(self, t: int) -> int:
        """End the session: close an open text run.

        Args:
            t: Time of the command.

        Returns:
            The recording time without pauses.
        """
        self._close_text(self.classifier.flush(t))
        total = self.active_ms(t)
        self.paused = True
        self._active_ms, self._resumed_at = total, None
        return total
