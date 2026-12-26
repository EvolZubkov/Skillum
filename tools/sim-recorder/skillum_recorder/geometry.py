"""Frame geometry: what the window stack means for one frame (subsection 4.1 of ``recorder.md``).

Platform layers enumerate the top-level windows in Z order and say which of them belong to
the target's family. :func:`compose` turns that stack into the frame rectangle and its
metadata: the family windows visible in the frame, the ``overflow`` flag and the
``obscured`` rectangles. The rules are written once here, so Windows and X11 agree.

Two helpers serve X11, where the recorder's own windows cannot be hidden from capture:
:func:`free_place` finds a place for the panel outside the target, and :func:`cover`
paints the places of the recorder's windows in a frame with an earlier picture.
:func:`keep_on` keeps a dragged panel on its monitor, and :class:`Trail` keeps the place the
drag started from among the recorder's own until shortly after it ends. :func:`crop` and :func:`wait_for_image` let the picker make sure the compositor took it
off the screen before the first frame: KWin fades a hidden window out.

All rectangles are ``(x, y, w, h)`` in physical screen pixels unless said otherwise.

Module: skillum_recorder.geometry
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable, List, Optional, Sequence, Tuple

from .frames import FamilyWindow, Rect


def intersect(a: Rect, b: Rect) -> Optional[Rect]:
    """Return the intersection of two rectangles, or ``None`` when it is empty.

    Args:
        a: The first rectangle.
        b: The second rectangle.

    Returns:
        The common part, or ``None``.
    """
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[0] + a[2], b[0] + b[2]), min(a[1] + a[3], b[1] + b[3])
    if x2 <= x1 or y2 <= y1:
        return None
    return (x1, y1, x2 - x1, y2 - y1)


def union(rects: Sequence[Rect]) -> Rect:
    """Return the bounding rectangle of several rectangles.

    Args:
        rects: At least one rectangle.

    Returns:
        The smallest rectangle containing all of them.
    """
    x1 = min(r[0] for r in rects)
    y1 = min(r[1] for r in rects)
    x2 = max(r[0] + r[2] for r in rects)
    y2 = max(r[1] + r[3] for r in rects)
    return (x1, y1, x2 - x1, y2 - y1)


def contains(outer: Rect, inner: Rect) -> bool:
    """Tell whether one rectangle lies entirely inside another.

    Args:
        outer: The enclosing rectangle.
        inner: The rectangle to test.

    Returns:
        ``True`` when ``inner`` does not cross the border of ``outer``.
    """
    return (
        inner[0] >= outer[0]
        and inner[1] >= outer[1]
        and inner[0] + inner[2] <= outer[0] + outer[2]
        and inner[1] + inner[3] <= outer[1] + outer[3]
    )


def shift(rect: Rect, origin: Tuple[int, int]) -> Rect:
    """Move a screen rectangle into the coordinates of a frame with the given origin."""
    return (rect[0] - origin[0], rect[1] - origin[1], rect[2], rect[3])


@dataclass
class StackWindow:
    """A visible top-level window as a platform layer reports it.

    Attributes:
        handle: Platform handle, used only to find the target in the stack.
        rect: Visible bounds on the screen.
        family: The window belongs to the target's family.
        kind: Kind of a family window: ``main``, ``dialog``, ``menu``, ``popup`` or
            ``tooltip``; ignored for foreign windows.
    """

    handle: int
    rect: Rect
    family: bool
    kind: str = "main"


@dataclass
class Layout:
    """The frame of one poll.

    Attributes:
        rect: Frame rectangle on the screen.
        windows: Family windows visible in the frame, bottom to top, in frame coordinates.
        overflow: A visible family window crosses the frame border, or a family window
            other than a main one lies entirely outside the frame.
        obscured: Parts of foreign windows lying over the target, in frame coordinates.
    """

    rect: Rect
    windows: List[FamilyWindow]
    overflow: bool
    obscured: List[Rect]


def compose(
    stack: Sequence[StackWindow],
    target: int,
    frame: Rect,
    grow: bool = False,
    bounds: Optional[Rect] = None,
) -> Optional[Layout]:
    """Work out the frame of one poll from the window stack.

    Only windows above the target count: a family window below it is hidden by the
    target, a foreign window below it does not cover anything. The target itself is the
    first family window of the frame.

    Args:
        stack: Visible top-level windows, topmost first.
        target: Handle of the target window (for the screen and region targets, the
            window of the information system they were chosen with).
        frame: The frame before growing: the target's bounds, the region or the monitor.
        grow: Extend the frame to the family windows that cross its border (``--grow``).
        bounds: The whole screen area; a frame is clipped to it.

    Returns:
        The layout, or ``None`` when the target is not in the stack or the frame is
        empty after clipping.
    """
    index = next((i for i, w in enumerate(stack) if w.handle == target), None)
    if index is None:
        return None
    main = stack[index]
    family = [main] + [w for w in reversed(stack[:index]) if w.family]
    rect: Optional[Rect] = frame
    if grow:
        touching = [w.rect for w in family if intersect(w.rect, frame)]
        rect = union([frame] + touching)
    if bounds is not None:
        rect = intersect(rect, bounds)
    if rect is None:
        return None
    origin = (rect[0], rect[1])
    windows: List[FamilyWindow] = []
    overflow = False
    for w in family:
        kind = "main" if w is main else w.kind
        if intersect(w.rect, rect) is None:
            # A dialog or a menu that opened entirely outside the frame is still part of
            # the walkthrough: the frame misses it. Another main window elsewhere is not.
            if kind != "main":
                overflow = True
            continue
        windows.append(FamilyWindow(kind, shift(w.rect, origin)))
        if not contains(rect, w.rect):
            overflow = True
    obscured: List[Rect] = []
    covered = intersect(main.rect, rect)
    if covered is not None:
        for w in stack[:index]:
            if w.family:
                continue
            part = intersect(w.rect, covered)
            if part is not None:
                obscured.append(shift(part, origin))
    return Layout(rect, windows, overflow, obscured)


def grow(rect: Rect, by: int) -> Rect:
    """Return a rectangle grown by ``by`` pixels on every side."""
    return (rect[0] - by, rect[1] - by, rect[2] + 2 * by, rect[3] + 2 * by)


def free_place(card: Tuple[float, float], target: Optional[Rect], work: Rect, gap: float,
               margin: float) -> Optional[Tuple[int, int]]:
    """Find where the panel can stand without covering the target.

    The candidates, in order: the top centre of the work area (as on Windows), its bottom
    centre, then right above, below, left of and right of the target.

    Args:
        card: Width and height of the panel's card, in pixels.
        target: The frame of the recording, or ``None``.
        work: The work area of the monitor.
        gap: Distance from an edge.
        margin: Room kept around the target (its recording frame).

    Returns:
        The centre of the card's top edge, or ``None`` when no candidate is free.
    """
    cw, ch = card
    wx, wy, ww, wh = work
    centre = wx + ww / 2.0
    candidates = [(centre, wy + gap), (centre, wy + wh - gap - ch)]
    if target is not None:
        tx, ty, tw, th = target
        tc = tx + tw / 2.0
        candidates += [
            (tc, ty - margin - gap - ch),
            (tc, ty + th + margin + gap),
            (tx - margin - gap - cw / 2.0, ty + th / 2.0 - ch / 2.0),
            (tx + tw + margin + gap + cw / 2.0, ty + th / 2.0 - ch / 2.0),
        ]
    keep = grow(target, int(math.ceil(margin - 1e-6))) if target is not None else None
    for cx, top in candidates:
        x = min(max(cx - cw / 2.0, wx), wx + ww - cw)
        y = min(max(top, wy), wy + wh - ch)
        rect = (int(round(x)), int(round(y)), int(math.ceil(cw - 1e-6)), int(math.ceil(ch - 1e-6)))
        if rect[0] < wx or rect[1] < wy or rect[0] + rect[2] > wx + ww or rect[1] + rect[3] > wy + wh:
            continue
        if keep is not None and intersect(rect, keep) is not None:
            continue
        return int(round(x + cw / 2.0)), rect[1]
    return None


def cover(pixels: bytes, rect: Rect, holes: List[Rect], sources: List[Tuple[Rect, bytes]],
          fill: Tuple[int, int, int] = (231, 232, 234)) -> bytes:
    """Paint the places of the recorder's windows in a frame with an earlier picture.

    Args:
        pixels: The frame, RGB rows.
        rect: Where the frame lies on the screen.
        holes: Screen rectangles of the recorder's windows.
        sources: Earlier RGB pictures with their screen rectangles, the best first: the
            previous frame, then the screen frozen by the picker.
        fill: The colour of a place no source holds.

    Returns:
        The frame with the holes painted over; ``pixels`` itself when no hole crosses it.
    """
    fx, fy, fw, _fh = rect
    out: Optional[bytearray] = None
    for hole in holes:
        part = intersect(hole, rect)
        if part is None:
            continue
        if out is None:
            out = bytearray(pixels)
        hx, hy, hw, hh = part
        source = next((s for s in sources if intersect(s[0], part) == part), None)
        n = hw * 3
        for row in range(hy, hy + hh):
            dst = ((row - fy) * fw + hx - fx) * 3
            if source is None:
                out[dst:dst + n] = bytes(fill) * hw
                continue
            (sx, sy, sw, _sh), data = source
            src = ((row - sy) * sw + hx - sx) * 3
            out[dst:dst + n] = data[src:src + n]
    return bytes(out) if out is not None else pixels


def keep_on(cx: float, top: float, width: float, height: float, area: Rect) -> Tuple[int, int]:
    """Keep a card, given by the centre of its top edge, inside an area of the screen.

    The panel is dragged by the pointer; without this it could be left beyond the edge of
    the monitor, where neither its buttons nor its keys can be reached.

    Args:
        cx: Centre of the card's top edge.
        top: Top edge.
        width: Card width.
        height: Card height.
        area: The work area of the monitor under the pointer.

    Returns:
        The place moved the least to fit; a card larger than the area keeps its left and top
        edges on the area's.
    """
    ax, ay, aw, ah = area
    left = min(max(cx - width / 2.0, ax), ax + aw - width)
    top = min(max(top, ay), ay + ah - height)
    left, top = max(left, ax), max(top, ay)
    return int(round(left + width / 2.0)), int(round(top))


class Trail:
    """The places a dragged window stood at when the drag started.

    The input layer sees the press that starts a drag of the panel, and the click is checked
    against the recorder's own windows only when it is dispatched, after the panel has moved
    away from it. While the drag lasts and ``linger_s`` after it ends, the start places count
    as the recorder's own, so that press never gets into the pass as a click on the system.
    """

    def __init__(self, clock: Callable[[], float], linger_s: float = 1.0) -> None:
        self._clock = clock
        self._linger_s = linger_s
        self._rects: List[Rect] = []
        self._until: Optional[float] = None

    def start(self, rects: Sequence[Rect]) -> None:
        """A drag starts from these places; they count until :meth:`end` and ``linger_s`` after."""
        self._rects, self._until = list(rects), None

    def end(self) -> None:
        """The drag ended: the start places count ``linger_s`` more."""
        if self._rects:
            self._until = self._clock() + self._linger_s

    def rects(self) -> List[Rect]:
        """The start places that still count, empty when none."""
        if self._until is not None and self._clock() >= self._until:
            self._rects, self._until = [], None
        return list(self._rects)


def crop(pixels: bytes, width: int, rect: Rect, bpp: int = 3) -> bytes:
    """Return the rows of a rectangle cut out of a packed image.

    Args:
        pixels: The image, ``bpp`` bytes per pixel, rows top to bottom.
        width: Image width in pixels.
        rect: The rectangle in image coordinates, inside the image.
        bpp: Bytes per pixel.

    Returns:
        ``rect`` packed the same way.
    """
    x, y, w, h = rect
    stride = width * bpp
    return b"".join(pixels[(y + row) * stride + x * bpp:(y + row) * stride + (x + w) * bpp] for row in range(h))


def wait_for_image(grab: Callable[[], Optional[bytes]], want: bytes, timeout_s: float,
                   clock: Callable[[], float], sleep: Callable[[float], None], step_s: float = 0.02) -> bool:
    """Capture a place of the screen until it shows the expected picture, at most ``timeout_s``.

    Args:
        grab: Captures the place; ``None`` when it cannot.
        want: The picture the place must show.
        timeout_s: The longest wait.
        clock: Monotonic seconds.
        sleep: Waits that many seconds.
        step_s: Pause between captures.

    Returns:
        ``True`` when the picture appeared, ``False`` after the timeout or a failed capture.
    """
    end = clock() + timeout_s
    while True:
        got = grab()
        if got is None:
            return False
        if got == want:
            return True
        if clock() >= end:
            return False
        sleep(step_s)
