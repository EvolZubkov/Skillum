"""Build the sample recordings of the recording import tests (stage И1, task Р10).

Each sample is a scripted pass of the recorder's fake backend (``--fake``): flat boxes on 480 x 300 frames, a
quarter of the 1920 x 1200 screens of the wireframes. The recorder itself writes the ``.skrec`` files, so the
tests read what a real recorder writes; the scripts are kept next to them (``*.fake.json``) for the record.

Samples:

- ``main.skrec`` -- the main recording of section 19 of ``editor-screens.md`` in small: desk, inbox with three
  notches of the wheel and the «Файл» menu, the form with a field and «Сохранить и закрыть», the confirmation as a
  dimmed page, a return to the form, Enter, «Документ зарегистрирован», a notification over it and back to the desk.
- ``many.skrec`` -- the participant goes between the desk and the inbox five times (``rec-many``).
- ``self-pause.skrec`` -- a screen that changes by itself and a change across a pause of the recording.
- ``wayland.skrec`` -- the main pass in the reduced mode: no clicks, no scale (``rec-wayland``).
- ``scroll.skrec`` -- desk, inbox, two notches of the wheel and a click on a row the wheel brought into view, which
  opens the form (stage И4, task Р28): the zone of that click lies in the scrolled list, below its first view.
- ``missing-frame.skrec`` -- the main pass with the file of frame 10 taken out of the archive.
- ``tab.skrec`` -- a form of three fields filled from the keyboard (stage И5, task Р29): a click into the first field
  draws its focus ring, Tab moves the ring to the next field and at last to «Сохранить», Enter saves. Every press
  only redraws the ring, so the frames before and after it differ in the field it left and the one it reached.

Run from the repository root, with the Python the recorder supports (3.9 and later)::

    python client/src/features/sim-editor/recording/__tests__/fixtures/make_fixtures.py

Module: make_fixtures
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
import zipfile
from typing import Any, Dict, List, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", "..", "..", "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "tools", "sim-recorder"))

from skillum_recorder.cli import main  # noqa: E402

W, H = 480, 300
Color = List[int]
Box = Dict[str, Any]


def box(x: int, y: int, w: int, h: int, color: Color) -> Box:
    """A flat box of a screen."""
    return {"x": x, "y": y, "w": w, "h": h, "color": color}


def button(x: int, y: int, w: int, h: int, fill: Color = [220, 224, 232]) -> List[Box]:
    """A button: a dark border, a fill and a line of text on it."""
    return [
        box(x, y, w, h, [60, 60, 60]),
        box(x + 1, y + 1, w - 2, h - 2, fill),
        box(x + 8, y + h // 2 - 2, w - 16, 4, [20, 20, 20]),
    ]


def dim(color: Color, k: float = 0.5) -> Color:
    """A colour of the page darkened by the dimming of a dialog."""
    return [round(c * k) for c in color]


def screen(t: int, color: Color, boxes: List[Box], title: str, **more: Any) -> Dict[str, Any]:
    """A screen of the script."""
    return {"t": t, "color": color, "boxes": boxes, "title": title, **more}


def dimmed(s: Dict[str, Any], t: int, dialog: List[Box]) -> Dict[str, Any]:
    """The screen ``s`` darkened, with a dialog over it (the confirmation drawn by the page, not a window)."""
    boxes = [{**b, "color": dim(b["color"])} for b in s["boxes"]] + dialog
    return {**s, "t": t, "color": dim(s["color"]), "boxes": boxes}


# -- screens of the main pass ----------------------------------------------------------------------------------------

DESK_BG = [40, 90, 140]
DESK = screen(0, DESK_BG, button(20, 40, 100, 24) + [box(440, 285, 30, 10, [200, 200, 80])], "СЭД · Рабочий стол")
DESK_LATER = {**DESK, "boxes": button(20, 40, 100, 24) + [box(440, 285, 30, 10, [210, 120, 80])]}

LIST = (20, 60, 440, 220)
ROW = 20


def inbox(t: int, offset: int, menu: bool = False) -> Dict[str, Any]:
    """The inbox: a toolbar with «Файл» and a list of rows scrolled by ``offset`` px."""
    boxes = [box(0, 0, W, 40, [230, 232, 236])] + button(10, 8, 60, 24)
    x0, y0, lw, lh = LIST
    boxes.append(box(x0, y0, lw, lh, [255, 255, 255]))
    for i in range(30):
        y = y0 + i * ROW - offset
        if y + ROW <= y0 or y >= y0 + lh:
            continue
        top, bottom = max(y, y0), min(y + ROW, y0 + lh)
        shade = [250 - (i * 37) % 120, 240 - (i * 53) % 110, 235 - (i * 29) % 100]
        boxes.append(box(x0, top, lw, bottom - top, shade))
        mark_y = y + 6
        if y0 <= mark_y and mark_y + 8 <= y0 + lh:
            boxes.append(box(x0 + 10 + (i * 47) % 300, mark_y, 60 + (i * 13) % 80, 8, [30, 30, 30]))
    windows: List[Dict[str, Any]] = [{"kind": "main", "rect": [0, 0, W, H]}]
    if menu:
        # Larger than three typical buttons a side, as the 402 x 276 menu of the wireframes: a click on an item
        # without a border finds no boundary and gets a typical button.
        boxes += [box(10, 32, 260, 100, [60, 60, 60]), box(11, 33, 258, 98, [250, 250, 250])]
        for k in range(4):
            boxes.append(box(20, 42 + k * 22, 120, 6, [40, 40, 40]))
        windows.append({"kind": "menu", "rect": [10, 32, 260, 100]})
    return screen(t, [236, 236, 236], boxes, "СЭД · Входящие документы", windows=windows)


FORM_BG = [236, 236, 236]
FORM_BOXES = (
    [box(0, 0, W, 40, [200, 210, 225]), box(100, 100, 200, 24, [80, 80, 80]), box(101, 101, 198, 22, [255, 255, 255])]
    + button(300, 250, 140, 28)
)
FORM = screen(0, FORM_BG, FORM_BOXES, "СЭД · Входящий документ (новый)")
TYPED = {**FORM, "boxes": FORM_BOXES + [box(106, 108, 120, 8, [10, 10, 10])]}
DIALOG = [
    box(140, 90, 200, 120, [90, 90, 90]),
    box(141, 91, 198, 118, [252, 252, 252]),
    box(160, 110, 150, 6, [40, 40, 40]),
]
DIALOG += button(170, 170, 64, 24) + button(250, 170, 74, 24)
DONE = screen(0, [250, 250, 250], [box(40, 60, 400, 50, [60, 160, 90])] + button(20, 250, 120, 24),
              "СЭД · Документ зарегистрирован")
NOTICE = {**DONE, "boxes": DONE["boxes"] + [box(330, 10, 140, 50, [40, 40, 40])], "obscured": [[330, 10, 140, 50]]}


def at(s: Dict[str, Any], t: int) -> Dict[str, Any]:
    """A screen of the script from ``t``."""
    return {**s, "t": t}


def click(t: int, x: int, y: int) -> Dict[str, Any]:
    return {"kind": "click", "t": t, "x": x, "y": y}


def key(t: int, name: str, char: str = "") -> Dict[str, Any]:
    e: Dict[str, Any] = {"kind": "key_down", "t": t, "name": name}
    if char:
        e["char"] = char
    return e


def wheel(t: int, x: int, y: int) -> Dict[str, Any]:
    return {"kind": "wheel", "t": t, "x": x, "y": y, "dx": 0, "dy": -120}


def typing(t: int, text: str, step: int = 80) -> List[Dict[str, Any]]:
    return [key(t + i * step, "Key" + c.upper() if c.isalpha() else "Digit", c) for i, c in enumerate(text)]


def main_script() -> Dict[str, Any]:
    """The main recording of section 19, in small."""
    confirm = dimmed(TYPED, 0, DIALOG)
    screens = [
        at(DESK, 0),
        inbox(1100, 0),
        inbox(2550, 20),
        inbox(2850, 40),
        inbox(4100, 40, menu=True),
        at(FORM, 5100),
        at(TYPED, 6300),
        at(confirm, 8100),
        at(TYPED, 9100),
        at(confirm, 10100),
        at(DONE, 11100),
        at(NOTICE, 12500),
        at(DESK_LATER, 13600),
    ]
    events = [
        click(1000, 70, 52),
        wheel(2500, 200, 150),
        wheel(2800, 200, 150),
        wheel(3100, 200, 150),
        click(4000, 40, 20),
        click(5000, 40, 45),
        click(6000, 150, 112),
        *typing(6200, "korrespondnt"),
        click(7600, -50, -50),
        click(8000, 370, 264),
        click(9000, 202, 182),
        click(10000, 370, 264),
        key(11000, "Enter"),
        click(13500, 80, 262),
    ]
    return {
        "size": [W, H],
        "origin": [0, 0],
        "platform": {"os": "Windows 11", "session": "win32"},
        "capture": {"target": "window", "title": "СЭД · Рабочий стол", "dpr": 1},
        "screens": screens,
        "input": events,
        "end": 15000,
    }


def many_script() -> Dict[str, Any]:
    """Desk and inbox five times over, then the form."""
    screens = [at(DESK, 0)]
    events = []
    t = 1000
    for _ in range(5):
        events.append(click(t, 70, 52))
        screens.append(inbox(t + 100, 0))
        events.append(click(t + 1000, 40, 20))
        screens.append(at(DESK, t + 1100))
        t += 2000
    events.append(click(t, 70, 52))
    screens.append(inbox(t + 100, 0))
    events.append(click(t + 1000, 40, 20))
    screens.append(at(FORM, t + 1100))
    return {**main_script(), "screens": screens, "input": events, "end": t + 3000}


def self_pause_script() -> Dict[str, Any]:
    """Desk, a click, «Сохранение…» that turns into the inbox by itself, a pause, the form behind it."""
    saving = screen(0, [200, 200, 200], [box(140, 120, 200, 60, [90, 90, 160])], "СЭД · Сохранение")
    screens = [at(DESK, 0), at(saving, 1100), inbox(3100, 0), at(FORM, 6000)]
    events = [
        click(1000, 70, 52),
        {"kind": "hotkey", "t": 4500, "name": "P"},
        {"kind": "hotkey", "t": 7000, "name": "P"},
        click(8000, 370, 264),
    ]
    return {**main_script(), "screens": screens, "input": events, "end": 9500}


def wayland_script() -> Dict[str, Any]:
    """The main pass recorded in a Wayland session: no clicks are known and no scale."""
    s = main_script()
    return {
        **s,
        "platform": {"os": "ALT Workstation 11", "session": "wayland"},
        "capture": {"target": "screen", "dpr": None, "mode": "reduced"},
        "screens": [{k: v for k, v in x.items() if k != "title"} for x in s["screens"]],
    }


def scroll_script() -> Dict[str, Any]:
    """Desk, inbox, two notches of the wheel, a click on a row below the first view of the list, the form."""
    screens = [at(DESK, 0), inbox(1100, 0), inbox(2550, 20), inbox(2850, 40), at(FORM, 4100)]
    events = [
        click(1000, 70, 52),
        wheel(2500, 200, 150),
        wheel(2800, 200, 150),
        click(4000, 200, 250),
    ]
    return {**main_script(), "screens": screens, "input": events, "end": 5500}


TAB_FIELDS = [(100, 70), (100, 120), (100, 170)]
TAB_RING = [30, 110, 230]


def tab_form(t: int, focus: int, typed: int) -> Dict[str, Any]:
    """The form of ``tab.skrec``: ``typed`` fields filled, the ring on field ``focus`` (3 -- on «Сохранить»)."""
    boxes = [box(0, 0, W, 40, [200, 210, 225])]
    for k, (x, y) in enumerate(TAB_FIELDS):
        if k == focus:
            boxes += [box(x - 1, y - 1, 202, 26, TAB_RING), box(x + 1, y + 1, 198, 22, [255, 255, 255])]
        else:
            boxes += [box(x, y, 200, 24, [80, 80, 80]), box(x + 1, y + 1, 198, 22, [255, 255, 255])]
        if k < typed:
            boxes.append(box(x + 6, y + 8, 40 + 20 * k, 8, [10, 10, 10]))
    if focus == 3:
        boxes.append(box(297, 247, 146, 34, TAB_RING))
    boxes += button(300, 250, 140, 28)
    return screen(t, FORM_BG, boxes, "СЭД · Карточка корреспондента")


def tab_script() -> Dict[str, Any]:
    """A click into the first field, then Tab from field to field and onto «Сохранить», Enter."""
    screens = [
        tab_form(0, -1, 0),
        tab_form(1100, 0, 0),
        tab_form(1400, 0, 1),
        tab_form(2300, 1, 1),
        tab_form(2600, 1, 2),
        tab_form(3500, 2, 2),
        tab_form(3800, 2, 3),
        tab_form(4700, 3, 3),
        at(DONE, 5600),
    ]
    events = [
        click(1000, 150, 82),
        *typing(1300, "ivan"),
        key(2200, "Tab"),
        *typing(2500, "petr"),
        key(3400, "Tab"),
        *typing(3700, "otdel"),
        key(4600, "Tab"),
        key(5500, "Enter"),
    ]
    return {**main_script(), "screens": screens, "input": events, "end": 7000}


def record(name: str, script: Dict[str, Any], *flags: str) -> str:
    """Write the script next to the samples and let the recorder record it."""
    path = os.path.join(HERE, f"{name}.fake.json")
    with open(path, "w", encoding="utf-8", newline="\n") as stream:
        json.dump(script, stream, ensure_ascii=False, indent=1)
        stream.write("\n")
    out = tempfile.mkdtemp()
    try:
        code = main(["--fake", path, "--out", out, "--name", name, "--no-gui", *flags])
        if code != 0:
            raise SystemExit(f"{name}: the recorder exited with {code}")
        target = os.path.join(HERE, f"{name}.skrec")
        shutil.copyfile(os.path.join(out, f"{name}.skrec"), target)
        return target
    finally:
        shutil.rmtree(out, ignore_errors=True)


def without(source: str, target: str, member: str) -> None:
    """Copy an archive without one member."""
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as dst:
        for info in src.infolist():
            if info.filename != member:
                dst.writestr(info, src.read(info.filename))


def build() -> List[Tuple[str, str]]:
    """Build every sample."""
    main_path = record("main", main_script())
    record("many", many_script())
    record("self-pause", self_pause_script())
    record("wayland", wayland_script(), "--no-clicks")
    record("scroll", scroll_script())
    record("tab", tab_script())
    without(main_path, os.path.join(HERE, "missing-frame.skrec"), "frames/0010.png")
    return [(n, os.path.getsize(os.path.join(HERE, n))) for n in sorted(os.listdir(HERE)) if n.endswith(".skrec")]


if __name__ == "__main__":
    for file, size in build():
        print(f"{file}: {size} B")
