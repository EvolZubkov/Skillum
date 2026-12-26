"""Frame model and frame selection: which polled frames go into the recording.

The recorder polls the target every ``poll`` milliseconds. :class:`FrameSelector` sees
every polled frame and picks the ones that the signals of the specification select
(section 5 of ``recorder.md``): the start frame, a frame after the screen settled, a timer
frame. It also keeps a short ring buffer so that a click or a key can be paired with the
last frame captured BEFORE it, which is what the user was looking at. Frames of a wheel
scroll series (trigger ``scroll``) are saved by the session, not by the selector.

"Screen settled" means that no NEW image appeared for ``settle_ms``. An image seen during
the last :data:`REPEAT_MS` is not new: a blinking text cursor, a looping spinner or a
hover glow flip between a few images forever, and a rule "unchanged for 600 ms" would never
fire while one of them is on the screen (the cursor of Windows blinks every 530 ms). A
scroll, an opened menu or a loaded page produce images not seen before.

Duplicates are not this module's concern: :class:`skillum_recorder.journal.Recording`
drops a picked frame whose pixels were already saved.

Module: skillum_recorder.frames
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from typing import Deque, Dict, List, Optional, Tuple

#: Trigger names written into ``frames[].trigger``.
TRIGGER_START = "start"
TRIGGER_SETTLE = "settle"
TRIGGER_TIMER = "timer"
TRIGGER_CLICK = "click"
TRIGGER_HOTKEY = "hotkey"
TRIGGER_KEY = "key"
TRIGGER_SCROLL = "scroll"

Rect = Tuple[int, int, int, int]
"""A rectangle ``(x, y, w, h)`` in physical pixels."""

#: An image seen again within this time is a repeat (blinking, looping), not a change.
REPEAT_MS = 2000


@dataclass
class FamilyWindow:
    """A window of the target's family visible in a frame.

    Attributes:
        kind: ``main``, ``dialog``, ``menu``, ``popup`` or ``tooltip``.
        rect: Rectangle in frame coordinates.
    """

    kind: str
    rect: Rect


@dataclass
class Frame:
    """One captured image of the target together with what the platform knew about it.

    Attributes:
        t: Capture time, milliseconds since the start of the recording (monotonic).
        width: Width in physical pixels.
        height: Height in physical pixels.
        pixels: Packed RGB, ``width * height * 3`` bytes, rows top to bottom.
        origin: Screen position of the frame's top-left corner, used to turn screen
            coordinates of clicks into frame coordinates.
        windows: Family windows visible in the frame.
        overflow: A family window extends beyond the frame.
        obscured: Rectangles of foreign windows lying over the frame.
        title: Title of the target window when the frame was taken; ``None`` when the
            target is a region or the whole screen, or the platform does not tell it.
    """

    t: int
    width: int
    height: int
    pixels: bytes
    origin: Tuple[int, int] = (0, 0)
    windows: List[FamilyWindow] = field(default_factory=list)
    overflow: bool = False
    obscured: List[Rect] = field(default_factory=list)
    title: Optional[str] = None

    def same_image(self, other: Optional["Frame"]) -> bool:
        """Tell whether another frame has exactly the same pixels and size.

        Args:
            other: The frame to compare with, or ``None``.

        Returns:
            ``True`` when both frames hold the same image.
        """
        return (
            other is not None
            and self.width == other.width
            and self.height == other.height
            and self.pixels == other.pixels
        )

    def is_black(self) -> bool:
        """Tell whether every pixel is black, the symptom of a window GDI cannot capture.

        Returns:
            ``True`` for an all-black frame.
        """
        return not self.pixels.strip(b"\x00")


@dataclass
class Pick:
    """A frame selected by a signal.

    Attributes:
        frame: The selected frame.
        trigger: The signal that selected it.
    """

    frame: Frame
    trigger: str


class FrameSelector:
    """Pick frames from the polled stream by the start, settle and timer signals.

    Args:
        settle_ms: How long no new image must appear after a change before the frame is
            picked; ``0`` disables the signal. Repeats within :data:`REPEAT_MS` are not new.
        every_ms: Timer interval; ``0`` disables the timer.
        ring_ms: How far back the ring buffer reaches for :meth:`frame_before`.
    """

    def __init__(self, settle_ms: int = 600, every_ms: int = 0, ring_ms: int = 2000) -> None:
        self.settle_ms = settle_ms
        self.every_ms = every_ms
        self.ring_ms = ring_ms
        self._ring: Deque[Frame] = deque()
        self._last: Optional[Frame] = None
        self._dirty = False
        self._changed_at = 0
        self._timer_at = 0
        #: Image key -> when it was last seen, for images of the last REPEAT_MS.
        self._seen: Dict[Tuple[int, int, int], int] = {}

    def reset(self) -> None:
        """Forget everything, as after a change of target: the next frame is a start frame."""
        self._ring.clear()
        self._last = None
        self._dirty = False
        self._seen.clear()

    def observe(self, frame: Frame) -> List[Pick]:
        """Take one polled frame and return the picks it causes.

        Args:
            frame: The frame just captured; its ``t`` must not go back in time.

        Returns:
            Zero or more picks, in the order the signals fired.
        """
        picks: List[Pick] = []
        if self._last is None:
            picks.append(Pick(frame, TRIGGER_START))
            self._timer_at = frame.t
            self._remember(frame)
        elif not frame.same_image(self._last):
            if self._remember(frame):
                self._dirty = True
                self._changed_at = frame.t
        if self._dirty and self.settle_ms and frame.t - self._changed_at >= self.settle_ms:
            picks.append(Pick(frame, TRIGGER_SETTLE))
            self._dirty = False
        if self.every_ms and self._last is not None and frame.t - self._timer_at >= self.every_ms:
            picks.append(Pick(frame, TRIGGER_TIMER))
            self._timer_at = frame.t
        self._last = frame
        self._ring.append(frame)
        while len(self._ring) > 1 and frame.t - self._ring[0].t > self.ring_ms:
            self._ring.popleft()
        return picks

    def _remember(self, frame: Frame) -> bool:
        """Note an image as seen now; return whether it was not seen in the last REPEAT_MS."""
        for key in [k for k, seen in self._seen.items() if frame.t - seen > REPEAT_MS]:
            del self._seen[key]
        # hash() of bytes is cached on the object and far cheaper than a digest; a collision
        # would only make a change look like a repeat for a moment.
        key = (frame.width, frame.height, hash(frame.pixels))
        new = key not in self._seen
        self._seen[key] = frame.t
        return new

    def frame_before(self, t: int) -> Optional[Frame]:
        """Return the last frame captured strictly before a moment.

        Args:
            t: The moment of an input event, same clock as frames.

        Returns:
            The frame, the oldest one in the buffer if all are later, or ``None`` when
            nothing has been captured yet.
        """
        best: Optional[Frame] = None
        for frame in self._ring:
            if frame.t < t:
                best = frame
            else:
                break
        if best is None and self._ring:
            return self._ring[0]
        return best

    def latest(self) -> Optional[Frame]:
        """Return the most recent frame, or ``None`` before the first one."""
        return self._last
