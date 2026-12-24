"""Layout of the recorder windows: the view of :class:`skillum_recorder.ui_model.UiModel` as shapes.

The platform layers draw what this module returns and route clicks through its hit
regions, so the composition of the approved wireframe is written once for Windows and
X11. Everything is in CSS pixels; a renderer multiplies by the display scale. Text widths
come from the renderer's measure function, the only thing that depends on the system.

A :class:`Scene` holds boxes, texts and hit regions. Its ``anchor`` is the top-left
corner of the card (or tag) the scene is built around and ``card`` is that card's size:
a window placed so that the anchor stays at the same point does not jump when a tooltip
extends the scene.

Module: skillum_recorder.layout
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

from . import style as S

Measure = Callable[[str, str], float]
"""``measure(text, font_role)`` returns the advance width of a text in CSS pixels."""

RectF = Tuple[float, float, float, float]

#: Room around a card for its shadow.
SHADOW_MARGIN = 4


@dataclass
class Box:
    """A filled rounded rectangle.

    Attributes:
        rect: ``(x, y, w, h)``.
        fill: Fill colour; empty for none.
        radius: Corner radius.
        border: Border colour and width, or ``None``.
        shadow: Draw the card shadow under it.
        diamond: Draw a square turned 45 degrees inside ``rect`` instead (tooltip arrow).
    """

    rect: RectF
    fill: str
    radius: float = 0
    border: Optional[Tuple[str, float]] = None
    shadow: bool = False
    diamond: bool = False


@dataclass
class Text:
    """A line of text, vertically centred in its rectangle."""

    rect: RectF
    text: str
    font: str
    color: str


@dataclass
class Hit:
    """A clickable region: ``id`` names the action of :mod:`skillum_recorder.ui_model`."""

    id: str
    rect: RectF
    enabled: bool = True


@dataclass
class Scene:
    """What one recorder window shows."""

    width: float = 0
    height: float = 0
    items: List[Any] = field(default_factory=list)
    hits: List[Hit] = field(default_factory=list)
    anchor: Tuple[float, float] = (0, 0)
    card: Tuple[float, float] = (0, 0)

    def hit(self, x: float, y: float) -> Optional[Hit]:
        """Return the enabled hit region under a point, or ``None``."""
        for h in self.hits:
            hx, hy, hw, hh = h.rect
            if h.enabled and hx <= x < hx + hw and hy <= y < hy + hh:
                return h
        return None

    def find(self, hit_id: str) -> Optional[Hit]:
        """Return the hit region with an id, enabled or not."""
        return next((h for h in self.hits if h.id == hit_id), None)

    def texts(self) -> List[str]:
        """Return every text of the scene, in drawing order (tests compare them with the wireframe)."""
        return [i.text for i in self.items if isinstance(i, Text)]


class _Block:
    """A positioned piece: items relative to its own top-left corner."""

    def __init__(self, w: float, h: float) -> None:
        self.w, self.h = w, h
        self.items: List[Any] = []
        self.hits: List[Hit] = []

    def put(self, other: "_Block", x: float, y: float) -> None:
        for item in other.items:
            self.items.append(_moved(item, x, y))
        for h in other.hits:
            self.hits.append(Hit(h.id, _shift(h.rect, x, y), h.enabled))


def _shift(rect: RectF, dx: float, dy: float) -> RectF:
    return (rect[0] + dx, rect[1] + dy, rect[2], rect[3])


def _moved(item: Any, dx: float, dy: float) -> Any:
    if isinstance(item, Box):
        return Box(_shift(item.rect, dx, dy), item.fill, item.radius, item.border, item.shadow, item.diamond)
    return Text(_shift(item.rect, dx, dy), item.text, item.font, item.color)


def _row(blocks: Sequence[_Block], gap: float) -> _Block:
    """Lay blocks out left to right, centred vertically."""
    h = max(b.h for b in blocks)
    w = sum(b.w for b in blocks) + gap * (len(blocks) - 1)
    row = _Block(w, h)
    x = 0.0
    for b in blocks:
        row.put(b, x, (h - b.h) / 2)
        x += b.w + gap
    return row


def _column(blocks: Sequence[_Block], gap: float, align: str = "start") -> _Block:
    """Lay blocks out top to bottom, aligned to the start or centred horizontally."""
    w = max(b.w for b in blocks)
    h = sum(b.h for b in blocks) + gap * (len(blocks) - 1)
    col = _Block(w, h)
    y = 0.0
    for b in blocks:
        col.put(b, (w - b.w) / 2 if align == "center" else 0, y)
        y += b.h + gap
    return col


# -- components -------------------------------------------------------------------------------


def text_block(m: Measure, text: str, font: str, color: str) -> _Block:
    """A line of text as tall as its line height."""
    b = _Block(m(text, font), S.FONTS[font].line)
    b.items.append(Text((0, 0, b.w, b.h), text, font, color))
    return b


def wrap(m: Measure, text: str, font: str, width: float) -> List[str]:
    """Break a text into lines no wider than ``width`` at spaces."""
    lines: List[str] = []
    for paragraph in text.split("\n"):
        line = ""
        for word in paragraph.split(" "):
            candidate = word if not line else line + " " + word
            if line and m(candidate, font) > width:
                lines.append(line)
                line = word
            else:
                line = candidate
        lines.append(line)
    return lines


def paragraph(m: Measure, text: str, font: str, color: str, width: float) -> _Block:
    """A wrapped text of a fixed width."""
    lines = wrap(m, text, font, width)
    line_h = S.FONTS[font].line
    b = _Block(width, line_h * len(lines))
    for i, line in enumerate(lines):
        b.items.append(Text((0, i * line_h, width, line_h), line, font, color))
    return b


def tag(m: Measure, text: str, tone: str, dot: bool = False, hit_id: Optional[str] = None) -> _Block:
    """``Tag`` size s, optionally with the dot of the recording time."""
    bg, fg = S.TAG_TONES[tone]
    tw = m(text, "tag")
    inner = tw + (S.TAG_DOT + S.TAG_GAP if dot else 0)
    b = _Block(inner + 2 * S.TAG_PAD, S.TAG_H)
    b.items.append(Box((0, 0, b.w, b.h), bg, S.TAG_RADIUS))
    x = S.TAG_PAD
    if dot:
        b.items.append(Box((x, (S.TAG_H - S.TAG_DOT) / 2, S.TAG_DOT, S.TAG_DOT), fg, S.TAG_DOT / 2))
        x += S.TAG_DOT + S.TAG_GAP
    b.items.append(Text((x, 0, tw, S.TAG_H), text, "tag", fg))
    if hit_id:
        b.hits.append(Hit(hit_id, (0, 0, b.w, b.h)))
    return b


def button(m: Measure, hit_id: str, text: str, kind: str, enabled: bool = True, hover: Optional[str] = None) -> _Block:
    """``Button`` size s: primary, secondary or ghost."""
    bg, fg, hover_bg = S.BUTTONS[kind]
    if not enabled:
        bg, fg = S.COLORS["disabled-bg"], S.COLORS["disabled-fg"]
    elif hover == hit_id:
        bg = hover_bg
    tw = m(text, "button")
    b = _Block(tw + 2 * (S.BUTTON_PAD + S.BUTTON_BORDER), S.BUTTON_H)
    if bg:
        b.items.append(Box((0, 0, b.w, b.h), bg, S.BUTTON_RADIUS))
    b.items.append(Text((S.BUTTON_PAD + S.BUTTON_BORDER, 0, tw, S.BUTTON_H), text, "button", fg))
    b.hits.append(Hit(hit_id, (0, 0, b.w, b.h), enabled))
    return b


def segmented(m: Measure, items: Sequence[Tuple[str, str, bool]], hover: Optional[str] = None,
              width: Optional[float] = None) -> _Block:
    """``SegmentedControl`` size s.

    Args:
        m: Measure function.
        items: ``(hit id, label, active)``.
        hover: Hit id under the pointer.
        width: Stretch the track to this width (items keep their widths).
    """
    widths = [m(label, "seg") + 2 * S.SEG_ITEM_PAD for _, label, _ in items]
    natural = sum(widths) + S.SEG_GAP * (len(items) - 1) + 2 * (S.SEG_PAD + S.SEG_BORDER)
    b = _Block(width or natural, S.SEG_ITEM_H + 2 * (S.SEG_PAD + S.SEG_BORDER))
    b.items.append(Box((0, 0, b.w, b.h), S.COLORS["seg-bg"], S.SEG_RADIUS, (S.COLORS["seg-border"], S.SEG_BORDER)))
    x = S.SEG_PAD + S.SEG_BORDER
    y = S.SEG_PAD + S.SEG_BORDER
    for (hit_id, label, active), w in zip(items, widths):
        if active:
            b.items.append(Box((x, y, w, S.SEG_ITEM_H), S.COLORS["seg-active-bg"], S.SEG_ITEM_RADIUS, shadow=True))
        color = S.COLORS["fg-default"] if active or hover == hit_id else S.COLORS["fg-muted"]
        b.items.append(Text((x + S.SEG_ITEM_PAD, y, w - 2 * S.SEG_ITEM_PAD, S.SEG_ITEM_H), label, "seg", color))
        b.hits.append(Hit(hit_id, (x, y, w, S.SEG_ITEM_H)))
        x += w + S.SEG_GAP
    return b


def card(content: _Block, width: Optional[float] = None) -> _Block:
    """``Card size="sm"``: the body padding, a transparent border, the radius and the shadow."""
    edge = S.CARD_PAD + S.CARD_BORDER
    b = _Block(width or content.w + 2 * edge, content.h + 2 * edge)
    b.items.append(Box((0, 0, b.w, b.h), S.COLORS["card-bg"], S.CARD_RADIUS, shadow=True))
    b.put(content, edge, edge)
    return b


def banner(m: Measure, title: str, desc: str, max_width: float) -> _Block:
    """``Banner tone="warning"`` subtle, size sm."""
    inner = max_width - 2 * (S.BANNER_PAD_X + 1)
    tw = min(inner, max(m(title, "banner-title"), m(desc, "banner-desc")))
    body = _column([paragraph(m, title, "banner-title", S.COLORS["banner-title"], tw),
                    paragraph(m, desc, "banner-desc", S.COLORS["fg-muted"], tw)], S.BANNER_GAP)
    b = _Block(body.w + 2 * (S.BANNER_PAD_X + 1), body.h + 2 * (S.BANNER_PAD_Y + 1))
    b.items.append(Box((0, 0, b.w, b.h), S.COLORS["banner-bg"], S.BANNER_RADIUS, (S.COLORS["banner-border"], 1)))
    b.put(body, S.BANNER_PAD_X + 1, S.BANNER_PAD_Y + 1)
    return b


def switch_field(m: Measure, hit_id: str, label: str, on: bool, desc: Optional[str], width: float) -> _Block:
    """``SwitchField`` with a description shown only when the switch is on."""
    text_w = width - S.SWITCH_W - S.SWITCH_GAP
    parts = [text_block(m, label, "body-m", S.COLORS["fg-default"])]
    if desc:
        parts.append(paragraph(m, desc, "body-s", S.COLORS["fg-muted"], text_w))
    text = _column(parts, S.SWITCH_TEXT_GAP)
    b = _Block(width, max(S.SWITCH_H, text.h + 1))
    b.items.append(Box((0, 0, S.SWITCH_W, S.SWITCH_H), S.COLORS["accent"] if on else S.COLORS["switch-off"], S.SWITCH_H / 2))
    inset = (S.SWITCH_H - S.SWITCH_THUMB) / 2
    thumb_x = S.SWITCH_W - inset - S.SWITCH_THUMB if on else inset
    b.items.append(Box((thumb_x, inset, S.SWITCH_THUMB, S.SWITCH_THUMB), S.COLORS["thumb"], S.SWITCH_THUMB / 2, shadow=True))
    b.put(text, S.SWITCH_W + S.SWITCH_GAP, 1)
    b.hits.append(Hit(hit_id, (0, 0, b.w, b.h)))
    return b


def tooltip(m: Measure, lines: Sequence[str]) -> _Block:
    """``Tooltip`` bubble, wrapping (``ou-tip__bubble--wrap``), with its arrow on top."""
    inner = min(S.TIP_MAX_W - 2 * S.TIP_PAD_X, max(m(line, "tip") for line in lines))
    body = _column([paragraph(m, line, "tip", S.COLORS["tip-fg"], inner) for line in lines], 0)
    b = _Block(body.w + 2 * S.TIP_PAD_X, body.h + 2 * S.TIP_PAD_Y)
    half = S.TIP_ARROW / 2
    b.items.append(Box((b.w / 2 - half, -half, S.TIP_ARROW, S.TIP_ARROW), S.COLORS["tip-bg"], diamond=True))
    b.items.append(Box((0, 0, b.w, b.h), S.COLORS["tip-bg"], S.TIP_RADIUS))
    b.put(body, S.TIP_PAD_X, S.TIP_PAD_Y)
    return b


def _scene(block: _Block, anchor_block: Tuple[float, float] = (0, 0), margin: float = SHADOW_MARGIN,
           card_size: Optional[Tuple[float, float]] = None) -> Scene:
    """Turn a block into a scene with a margin, normalising negative coordinates."""
    xs = [0.0] + [i.rect[0] for i in block.items]
    ys = [0.0] + [i.rect[1] for i in block.items]
    x2 = [block.w] + [i.rect[0] + i.rect[2] for i in block.items]
    y2 = [block.h] + [i.rect[1] + i.rect[3] for i in block.items]
    dx, dy = margin - min(xs), margin - min(ys)
    scene = Scene(max(x2) - min(xs) + 2 * margin, max(y2) - min(ys) + 2 * margin)
    scene.items = [_moved(i, dx, dy) for i in block.items]
    scene.hits = [Hit(h.id, _shift(h.rect, dx, dy), h.enabled) for h in block.hits]
    scene.anchor = (anchor_block[0] + dx, anchor_block[1] + dy)
    scene.card = card_size or (block.w, block.h)
    return scene


# -- windows ----------------------------------------------------------------------------------


def panel(m: Measure, view: Dict[str, Any], hover: Optional[str] = None) -> Scene:
    """The floating panel of states 5-10, or the strip of state 7.

    Args:
        m: Measure function.
        view: ``UiModel.view`` of a recording, paused, saving, saved or failed state.
        hover: Hit id under the pointer; ``"warning"`` shows the tooltip.

    Returns:
        The scene; its anchor is the card's top-left corner.
    """
    state = view["state"]
    if state in ("recording", "paused") and view.get("strip"):
        strip = tag(m, view["strip_label"], "error", dot=True, hit_id="strip")
        return _scene(strip, margin=0)
    kinds = {"snap": "secondary", "done": "primary"}
    tip: Optional[_Block] = None
    if state in ("recording", "paused"):
        left = [tag(m, view["tag"], view["tag_tone"], dot=True),
                text_block(m, view["frames"], "body-s", S.COLORS["fg-muted"])]
        warning = view.get("warning")
        if warning:
            left.append(tag(m, warning["tag"], "warning", hit_id="warning"))
            if hover == "warning":
                tip = tooltip(m, warning["lines"])
        buttons = [button(m, bid, label, kinds.get(bid, "ghost"), enabled, hover) for bid, label, enabled in view["buttons"]]
        body = _row([_row(left, S.GROUP_GAP), _row(buttons, S.GROUP_GAP)], S.CARD_GAP)
    elif state == "saving":
        body = text_block(m, view["line"], "body-s", S.COLORS["fg-default"])
    else:
        tone = "success" if state == "saved" else "error"
        first = view["file"] if state == "saved" else view["reason"]
        col = _column([tag(m, view["tag"], tone),
                       text_block(m, first, "body-s", S.COLORS["fg-default"]),
                       text_block(m, view["line"], "body-xs", S.COLORS["fg-muted"])], S.STACK_GAP)
        buttons = [button(m, bid, label, "primary" if i == 0 else "ghost", True, hover)
                   for i, (bid, label) in enumerate(view["buttons"])]
        body = _row([col, _row(buttons, S.GROUP_GAP)], S.CARD_GAP)
    root = card(body)
    if tip is not None:
        warn = next(h for h in root.hits if h.id == "warning")
        wx, wy, ww, wh = warn.rect
        root.put(tip, wx + ww / 2 - tip.w / 2, wy + wh + S.TIP_OFFSET)
    return _scene(root)


def pick_bar(m: Measure, view: Dict[str, Any], hover: Optional[str] = None) -> Scene:
    """The column at the top of the picker: modes, then the parameters, the banner or the hint.

    Args:
        m: Measure function.
        view: ``UiModel.view`` of the pick state.
        hover: Hit id under the pointer.

    Returns:
        The scene; its anchor is the top-left corner of the modes card.
    """
    modes = segmented(m, [("mode:" + mode, label, mode == view["mode"]) for mode, label in view["modes"]], hover)
    actions = _row([button(m, "params", "Параметры", "ghost", True, hover),
                    button(m, "cancel", "Отмена", "ghost", True, hover)], S.GROUP_GAP)
    parts = [card(_row([modes, actions], S.CARD_GAP))]
    if view.get("params_open"):
        p = view["params"]
        inner = S.PARAMS_WIDTH - 2 * (S.CARD_PAD + S.CARD_BORDER)
        switch = switch_field(m, "text", p["text_label"], p["text_on"], p["text_desc"], inner)
        timer = _column([text_block(m, p["timer_label"], "body-s-medium", S.COLORS["fg-default"]),
                         segmented(m, [("timer:%d" % ms, label, on) for ms, label, on in p["timer"]], hover, inner)],
                        S.TIMER_GAP)
        parts.append(card(_column([switch, timer], S.CARD_GAP), S.PARAMS_WIDTH))
    elif view.get("banner"):
        parts.append(banner(m, view["banner"]["title"], view["banner"]["desc"], S.BANNER_COLUMN))
    else:
        parts.append(tag(m, view["hint"], "neutral"))
    col = _column(parts, S.STACK_GAP, "center")
    return _scene(col, ((col.w - parts[0].w) / 2, 0), card_size=(parts[0].w, parts[0].h))


def target_label(m: Measure, text: str) -> Scene:
    """The accent tag that names the highlighted target."""
    return _scene(tag(m, text, "accent-solid"), margin=0)


def window_label(title: str, width: int, height: int) -> str:
    """Return the label of a highlighted window: ``Входящие — СЭД · 1303 × 806``."""
    size = "%d × %d" % (width, height)
    return "%s · %s" % (title, size) if title else size


def region_label(width: int, height: int) -> str:
    """Return the label of a region being drawn: ``892 × 583``."""
    return "%d × %d" % (width, height)


def screen_label(number: int, width: int, height: int) -> str:
    """Return the label of a highlighted monitor: ``Экран 1 · 1920 × 1080``."""
    return "Экран %d · %d × %d" % (number, width, height)
