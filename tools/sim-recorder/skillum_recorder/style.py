"""Design-system values of the recorder windows, written out of the DS tokens in one place.

The recorder draws its windows with the means of the operating system, so the DS cannot
style them directly. These are the computed values of the components the approved
wireframe uses (``docs/wireframes/approved/sim-recorder.html``, light theme, normal
density), measured in the browser from ``vendor/ui-kit/css/skillum-ds.css``: sizes in
CSS pixels (multiplied by the display scale when drawn), colours as sRGB hex with the
token they come from. ``oklab`` and ``color-mix`` values are converted to sRGB.

The DS font is Roboto; it is not part of Windows, and the browser draws the wireframe
with the system font Segoe UI, so the recorder uses Segoe UI too.

Module: skillum_recorder.style
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Tuple

#: Font family used to draw text on Windows (``system-ui`` of the DS font stack).
FONT_FAMILY = "Segoe UI"


@dataclass(frozen=True)
class Font:
    """A text role: size and line height in CSS pixels, weight as in CSS."""

    size: float
    weight: int
    line: float


FONTS: Dict[str, Font] = {
    "tag": Font(10, 600, 16),          # Tag size s
    "button": Font(13, 600, 13),       # Button size s
    "seg": Font(13, 500, 20),          # SegmentedControl size s
    "body-s": Font(12, 400, 16),       # Text body-s
    "body-s-medium": Font(12, 500, 16),
    "body-xs": Font(11, 400, 15),      # Text body-xs
    "body-m": Font(14, 400, 20),       # SwitchField label
    "banner-title": Font(12, 600, 16),
    "banner-desc": Font(11, 400, 15),
    "tip": Font(11, 500, 14.85),       # Tooltip bubble
}

#: Colours, ``#RRGGBB``.
COLORS: Dict[str, str] = {
    "fg-default": "#1D2533",          # --ou-fg-default
    "fg-muted": "#5D6371",            # --ou-fg-muted
    "card-bg": "#FFFFFF",             # Card background
    "accent": "#7700FF",              # --ou-accent-default
    "accent-hover": "#5D00CA",        # --ou-accent-hover
    "accent-container": "#DFD9FF",    # --ou-accent-container (secondary button hover)
    "on-accent": "#FFFFFF",
    "secondary-bg": "#F2F0FF",        # Button secondary
    "secondary-fg": "#440098",
    "ghost-hover": "#F1F2F3",         # --ou-bg-hover over the card
    "disabled-bg": "#D0D2D7",         # Button disabled
    "disabled-fg": "#828795",
    "seg-bg": "#F4F4F5",              # SegmentedControl track
    "seg-border": "#E7E8EA",
    "seg-active-bg": "#FFFFFF",
    "error": "#FF2626",               # --ou-error-default (recording frame)
    "backdrop": "#11151E",            # --ou-bg-backdrop, alpha below
    "tip-bg": "#1D2533",
    "tip-fg": "#FFFFFF",
    "banner-bg": "#FFF8ED",           # Banner warning subtle
    "banner-border": "#FFE4A8",       # warning border at 30% over the banner
    "banner-title": "#9E6F03",
    "switch-off": "#AEB2BB",          # --ou-border-default (switch track off)
    "thumb": "#FFFFFF",
}

#: ``--ou-bg-backdrop`` opacity.
BACKDROP_ALPHA = 0.48

#: Tag tones: background and text colour.
TAG_TONES: Dict[str, Tuple[str, str]] = {
    "error": ("#FFEDEA", "#9E1313"),
    "neutral": ("#E7E8EA", "#2F3543"),
    "success": ("#EDFAEF", "#047D35"),
    "warning": ("#FFF8ED", "#9E6F03"),
    "accent-solid": ("#7700FF", "#FFFFFF"),
}

#: Buttons size s: background, text colour, hover background.
BUTTONS: Dict[str, Tuple[str, str, str]] = {
    "primary": ("#7700FF", "#FFFFFF", "#5D00CA"),
    "secondary": ("#F2F0FF", "#440098", "#DFD9FF"),
    "ghost": ("", "#1D2533", "#F1F2F3"),
}

# -- metrics, CSS pixels ----------------------------------------------------------------------

CARD_PAD = 16            # Card size sm, body padding
CARD_GAP = 16            # gap between the groups of a card row
CARD_RADIUS = 8
CARD_BORDER = 1          # transparent border around the body
#: Card shadow layers: (y offset, blur, alpha) of --ou-fg shadows.
CARD_SHADOW = ((1, 2, 0.06), (1, 3, 0.08))
GROUP_GAP = 4            # ou-stack gap-1
STACK_GAP = 4

TAG_H = 16
TAG_PAD = 6
TAG_RADIUS = 6
TAG_DOT = 6
TAG_GAP = 6

BUTTON_H = 32
BUTTON_PAD = 12
BUTTON_BORDER = 1        # transparent, part of the width
BUTTON_RADIUS = 8

SEG_PAD = 3
SEG_BORDER = 1
SEG_GAP = 2
SEG_ITEM_H = 28
SEG_ITEM_PAD = 10
SEG_RADIUS = 8
SEG_ITEM_RADIUS = 5

BANNER_PAD_X = 12
BANNER_PAD_Y = 8
BANNER_RADIUS = 8
BANNER_GAP = 4

SWITCH_W = 36
SWITCH_H = 20
SWITCH_THUMB = 16
SWITCH_GAP = 12
SWITCH_TEXT_GAP = 4
PARAMS_WIDTH = 362        # outer width of the parameters card, border included
TIMER_GAP = 4

TIP_PAD_X = 10
TIP_PAD_Y = 6
TIP_RADIUS = 6
TIP_MAX_W = 240
TIP_OFFSET = 4           # 100% + 8px, moved up by the 4px transform
TIP_ARROW = 8            # the ::after square, turned 45 degrees

#: The highlighted target: outline width and the inset of its label.
HIGHLIGHT_WIDTH = 2
HIGHLIGHT_LABEL_INSET = 4
SCREEN_LABEL_GAP = 8      # a screen's label: from its left edge and above the taskbar
#: The recording frame: dashed outline width and offset outside the target.
FRAME_WIDTH = 2
FRAME_OFFSET = 2
FRAME_DASH = (6, 6)
#: Distance of the panels from the top edge of the screen.
TOP_OFFSET = 8
#: The busy-hotkeys banner column width.
BANNER_COLUMN = 520


def rgb(color: str) -> Tuple[int, int, int]:
    """Turn ``#RRGGBB`` into a tuple."""
    return int(color[1:3], 16), int(color[3:5], 16), int(color[5:7], 16)
