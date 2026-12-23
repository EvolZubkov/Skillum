"""Frame geometry: what the window stack means for one frame (subsection 4.1 of ``recorder.md``).

Platform layers enumerate the top-level windows in Z order and say which of them belong to
the target's family. :func:`compose` turns that stack into the frame rectangle and its
metadata: the family windows visible in the frame, the ``overflow`` flag and the
``obscured`` rectangles. The rules are written once here, so Windows and X11 agree.

All rectangles are ``(x, y, w, h)`` in physical screen pixels unless said otherwise.

Module: skillum_recorder.geometry
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional, Sequence, Tuple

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
