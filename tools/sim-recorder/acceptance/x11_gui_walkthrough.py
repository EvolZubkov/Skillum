"""X11 acceptance run of stage R5: the recorder's own windows, driven like an author.

Runs inside the test desktop (``test-desktop/``: ALT p10, KDE Plasma 5 on X11). Three
recordings with the real command line and its interface over the fixture
(``x11_fixture.py``), driven with ``xdotool``:

1. **window**: the driver points at the fixture on the picker and clicks it, walks
   through it, clicks "Снять", "Пауза", "Продолжить" on the panel, drags the panel,
   opens "Сменить цель" with the hotkey and cancels it with Esc, opens it again and picks
   the fixture, clicks "Готово" and closes with Esc;
2. **region**: "Область" on the bar, the keys 1 and 2, a region too small, then a region
   drawn inside the fixture, "Снять" and "Готово" by hotkeys, "Закрыть" on the panel;
3. **screen**: the whole screen; the panel collapses into the strip, a click expands it,
   after 3 s it collapses again.

Checks: the panel stands outside the target and never takes the focus from the fixture,
the recording frame lies outside the target, no frame of any recording contains a pixel
of the panel ("Готово" accent) or of the frame (its red), the place of the strip is
painted over in every frame, clicks on the panel are not in the journal, the target and
the frame size match what was done.

Usage, from the repository root on the host::

    docker exec simrec-kde python3 /w/tools/sim-recorder/acceptance/x11_gui_walkthrough.py /tmp/r5

``--dist <path>/recorder.pyz`` runs the built ``recorder.pyz`` instead of the sources: the
smoke run of stage R6.

Module: acceptance.x11_gui_walkthrough
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from typing import Dict, List, Optional, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)

from bundle_check import count_color, frame_pixels, load, recorder_command, report, wait_file  # noqa: E402

from skillum_recorder import layout as L  # noqa: E402
from skillum_recorder import style as S  # noqa: E402
from skillum_recorder.backends import xlib as X  # noqa: E402
from skillum_recorder.backends.x11 import Connection  # noqa: E402
from skillum_recorder.backends.x11ui import Display  # noqa: E402
from skillum_recorder.geometry import intersect  # noqa: E402
from skillum_recorder.ui_model import Settings, UiModel  # noqa: E402

Rect = Tuple[int, int, int, int]
ACCENT = bytes(S.rgb(S.COLORS["accent"]))
RED = bytes(S.rgb(S.COLORS["error"]))

ui = Display()
conn = Connection()
SCALE = ui.scale


def xdo(*args: str) -> None:
    subprocess.run(["xdotool"] + list(args), check=True)


def click(x: int, y: int) -> None:
    xdo("mousemove", str(x), str(y))
    time.sleep(0.15)
    xdo("click", "1")


def key(*names: str) -> None:
    xdo("key", "+".join(names))


def drag(start: Tuple[int, int], end: Tuple[int, int]) -> None:
    xdo("mousemove", str(start[0]), str(start[1]))
    time.sleep(0.15)
    xdo("mousedown", "1")
    for i in range(1, 11):
        xdo("mousemove", str(start[0] + (end[0] - start[0]) * i // 10), str(start[1] + (end[1] - start[1]) * i // 10))
        time.sleep(0.03)
    time.sleep(0.15)
    xdo("mouseup", "1")


# -- the recorder's windows -------------------------------------------------------------------


def recorder_windows(pid: int) -> Dict[str, Rect]:
    """The visible windows of the recorder by role: ``picker``, ``panel``, ``tip``, ``frame``."""
    found: Dict[str, Rect] = {}
    sides: List[Rect] = []
    others: List[Rect] = []
    for child in conn.children(conn.root):
        attrs = conn.attributes(child)
        if attrs is None or attrs.map_state != X.IsViewable or not attrs.override_redirect or conn.pid(child) != pid:
            continue
        rect = (attrs.x, attrs.y, attrs.width, attrs.height)
        if rect[2] >= conn.width and rect[3] >= conn.height:
            found["picker"] = rect
        elif min(rect[2], rect[3]) <= 8 and max(rect[2], rect[3]) > 40:
            sides.append(rect)
        else:
            others.append(rect)
    if sides:
        xs = [r[0] for r in sides] + [r[0] + r[2] for r in sides]
        ys = [r[1] for r in sides] + [r[1] + r[3] for r in sides]
        found["frame"] = (min(xs), min(ys), max(xs) - min(xs), max(ys) - min(ys))
    others.sort(key=lambda r: r[2] * r[3], reverse=True)
    if others:
        found["panel"] = others[0]
    if len(others) > 1:
        found["tip"] = others[1]
    return found


def wait_window(pid: int, role: str, present: bool = True, timeout: float = 10.0) -> Optional[Rect]:
    end = time.time() + timeout
    while time.time() < end:
        rect = recorder_windows(pid).get(role)
        if (rect is not None) == present:
            return rect
        time.sleep(0.1)
    raise TimeoutError("окно рекордера %s %s" % (role, "не появилось" if present else "не закрылось"))


def panel_point(pid: int, view: dict, hit_id: str) -> Tuple[int, int]:
    """Screen point of a panel button, counted from the right edge of the card."""
    rect = recorder_windows(pid)["panel"]
    scene = L.panel(ui.measurer(SCALE), view)
    hit = scene.find(hit_id)
    assert hit is not None, hit_id
    full = abs(rect[2] - scene.width * SCALE) <= 2
    right = scene.width if full else scene.anchor[0] + scene.card[0]
    top = 0 if full else scene.anchor[1]
    hx, hy, hw, hh = hit.rect
    return int(rect[0] + rect[2] - (right - (hx + hw / 2)) * SCALE), int(rect[1] + (hy - top + hh / 2) * SCALE)


def bar_point(view: dict, hit_id: str) -> Tuple[int, int]:
    """Screen point of a control of the picker bar (the monitor under the pointer)."""
    mon = conn.monitors()[0]
    scene = L.pick_bar(ui.measurer(SCALE), view)
    hit = scene.find(hit_id)
    assert hit is not None, hit_id
    left = mon[0] + mon[2] / 2.0 - scene.card[0] * SCALE / 2 - scene.anchor[0] * SCALE
    top = mon[1] + S.TOP_OFFSET * SCALE - scene.anchor[1] * SCALE
    hx, hy, hw, hh = hit.rect
    return int(left + (hx + hw / 2) * SCALE), int(top + (hy + hh / 2) * SCALE)


def views() -> Dict[str, dict]:
    out = {}
    m = UiModel(Settings())
    out["pick"] = m.view(0)
    m.target_chosen(0)
    m.progress(3, 1000)
    out["recording"] = m.view(0)
    m.pause()
    out["paused"] = m.view(0)
    m.resume()
    m.done()
    m.saved("x.recording.zip", 3, 1000, 1000)
    out["saved"] = m.view(0)
    return out


# -- the fixture and the recorder -------------------------------------------------------------


def start_fixture(out_dir: str, name: str, x: int, y: int) -> Tuple[subprocess.Popen, dict]:
    path = os.path.join(out_dir, name + ".json")
    if os.path.exists(path):
        os.remove(path)
    proc = subprocess.Popen([sys.executable, os.path.join(HERE, "x11_fixture.py"), "--report", path,
                             "--x", str(x), "--y", str(y)])
    wait_file(path)
    time.sleep(1.0)  # let the window manager settle the position
    return proc, wait_file(path)


def fixture_rect(window: int) -> Rect:
    attrs = conn.attributes(window)
    assert attrs is not None
    return conn.client_rect(window, attrs)


COMMAND, COMMAND_ENV = recorder_command(sys.argv)

#: Recorder processes of this run, to show their output when a step times out.
LAUNCHED: List[subprocess.Popen] = []


def launch(out_dir: str, name: str) -> subprocess.Popen:
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1",
               XDG_CONFIG_HOME=os.path.join(out_dir, "config"))
    env.update(COMMAND_ENV)
    env = {k: v for k, v in env.items() if v != "" or k == "PATH"}
    proc = subprocess.Popen(COMMAND + ["--out", out_dir, "--name", name],
                            cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                            encoding="utf-8")
    LAUNCHED.append(proc)
    return proc


def finish(proc: subprocess.Popen) -> str:
    try:
        output, _ = proc.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        proc.terminate()
        output, _ = proc.communicate()
    return output or ""


def wait_bundle(path: str, timeout: float = 20) -> None:
    end = time.time() + timeout
    while not os.path.exists(path) and time.time() < end:
        time.sleep(0.2)
    time.sleep(1.0)


def no_ui_in_frames(bundle: str, frames: list) -> Tuple[bool, str]:
    hits = 0
    for f in frames:
        w, h, rgb = frame_pixels(bundle, f["file"])
        hits += count_color(w, h, rgb, ACCENT) + count_color(w, h, rgb, RED)
    return hits == 0, "%d pixels of the panel or the frame in %d frames" % (hits, len(frames))


def outside(a: Optional[Rect], b: Rect) -> bool:
    return a is not None and intersect(a, b) is None


def encloses(outer: Optional[Rect], inner: Rect) -> bool:
    return (outer is not None and outer[0] < inner[0] and outer[1] < inner[1]
            and outer[0] + outer[2] > inner[0] + inner[2] and outer[1] + outer[3] > inner[1] + inner[3])


# -- the three runs ---------------------------------------------------------------------------


def run_window(out_dir: str, v: Dict[str, dict]) -> List[str]:
    fixture, info = start_fixture(out_dir, "fixture-window", 500, 300)
    window, ctl = info["window"], info["controls"]
    r = fixture_rect(window)
    proc = launch(out_dir, "приёмка-р5-окно")
    notes: List[Tuple[str, bool]] = []
    empty = (r[0] + r[2] // 2, r[1] + r[3] - 40)
    try:
        xdo("mousemove", str(empty[0]), str(empty[1]))
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        click(*empty)
        panel = wait_window(proc.pid, "panel")
        wait_window(proc.pid, "picker", present=False)
        time.sleep(0.5)
        found = recorder_windows(proc.pid)
        notes.append(("the panel stands outside the target", outside(found.get("panel"), r)))
        notes.append(("the recording frame lies around the target", encloses(found.get("frame"), r)))
        time.sleep(0.8)
        click(*ctl["field"])
        time.sleep(0.5)
        xdo("type", "--delay", "100", "ivanov")
        key("Tab")
        time.sleep(0.8)
        click(*panel_point(proc.pid, v["recording"], "snap"))
        time.sleep(0.8)
        notes.append(("a click on the panel keeps the focus in the IS", conn.active_window() == window))
        before = recorder_windows(proc.pid)["panel"]
        grip = (before[0] + int((L.SHADOW_MARGIN + 6) * SCALE), before[1] + before[3] // 2)
        drag(grip, (grip[0] + 240, grip[1]))
        time.sleep(0.8)
        after = recorder_windows(proc.pid)["panel"]
        moved = (after[0] + after[2] / 2) - (before[0] + before[2] / 2)
        print("panel dragged by %.0f px" % moved)
        notes.append(("the panel is dragged by its empty space", abs(moved - 240) <= 2 and after[1] == before[1]))
        notes.append(("a drag keeps the focus in the IS", conn.active_window() == window))
        click(*ctl["combo"])
        time.sleep(1.0)
        key("Down")
        key("Return")
        time.sleep(0.8)
        click(*panel_point(proc.pid, v["recording"], "pause"))
        time.sleep(1.0)
        click(*panel_point(proc.pid, v["paused"], "resume"))
        time.sleep(1.0)
        key("ctrl", "shift", "alt", "t")
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        key("Escape")
        wait_window(proc.pid, "panel")
        notes.append(("Esc on the picker returns to the recording", "picker" not in recorder_windows(proc.pid)))
        time.sleep(0.8)
        key("ctrl", "shift", "alt", "t")
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        click(*empty)
        wait_window(proc.pid, "panel")
        time.sleep(1.0)
        click(*ctl["field"])
        time.sleep(1.0)
        panel = recorder_windows(proc.pid)["panel"]
        click(*panel_point(proc.pid, v["recording"], "done"))
        bundle = os.path.join(out_dir, "приёмка-р5-окно.recording.zip")
        wait_bundle(bundle)
        key("Escape")
        notes.append(("Esc on the saved panel closes the recorder", proc.wait(10) == 0))
    finally:
        output = finish(proc)
        fixture.terminate()
    if output.strip():
        print(output)
    data, _names = load(bundle)
    frames, events = data["frames"], data["events"]
    ox, oy = r[0], r[1]
    on_panel = [e for e in events if e["type"] == "click" and panel[0] <= e["x"] + ox < panel[0] + panel[2]
                and panel[1] <= e["y"] + oy < panel[1] + panel[3]]
    ok, detail = no_ui_in_frames(bundle, frames)
    print("window run:", detail)
    types = [e["type"] for e in events]
    checks = notes + [
        ("target window", data["capture"]["target"] == "window"),
        ("no click on the panel in the journal", not on_panel),
        ("neither the panel nor the frame in any frame", ok),
        ("mark, pause, resume from the panel", {"mark", "pause", "resume"} <= set(types)),
        ("one target event (the cancelled change leaves none)", types.count("target") == 1),
        ("frames of one size", len({(f["size"]["w"], f["size"]["h"]) for f in frames}) == 1),
    ]
    return report(data, checks)


def run_region(out_dir: str, v: Dict[str, dict]) -> List[str]:
    fixture, info = start_fixture(out_dir, "fixture-region", 400, 360)
    window, ctl = info["window"], info["controls"]
    r = fixture_rect(window)
    settings = os.path.join(out_dir, "config", "skillum-recorder", "settings.json")
    remembered = wait_file(settings).get("panel")
    proc = launch(out_dir, "приёмка-р5-область")
    notes: List[Tuple[str, bool]] = [("the dragged place is remembered", bool(remembered))]
    start = (r[0] + 40, r[1] + 60)
    end_pt = (r[0] + r[2] - 40, r[1] + r[3] - 40)
    try:
        xdo("mousemove", str(r[0] + 10), str(r[1] + 10))
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        click(*bar_point(v["pick"], "mode:region"))
        time.sleep(0.4)
        key("1")
        time.sleep(0.3)
        key("2")
        time.sleep(0.3)
        drag((r[0] + 60, r[1] + 80), (r[0] + 70, r[1] + 90))
        time.sleep(0.5)
        notes.append(("a region under 32 x 32 is not accepted", "picker" in recorder_windows(proc.pid)))
        drag(start, end_pt)
        wait_window(proc.pid, "panel")
        time.sleep(1.0)
        found = recorder_windows(proc.pid)
        panel = found["panel"]
        region = (start[0], start[1], end_pt[0] - start[0], end_pt[1] - start[1])
        notes.append(("the next run puts the panel at the remembered place",
                      bool(remembered) and abs(panel[0] + panel[2] / 2 - remembered[0]) <= 3))
        notes.append(("the panel stands outside the region", outside(panel, region)))
        notes.append(("the recording frame lies around the region", encloses(found.get("frame"), region)))
        click(*ctl["field"])
        time.sleep(0.5)
        xdo("type", "--delay", "100", "petrov")
        time.sleep(0.8)
        key("ctrl", "shift", "alt", "s")
        time.sleep(0.8)
        key("ctrl", "shift", "alt", "d")
        bundle = os.path.join(out_dir, "приёмка-р5-область.recording.zip")
        wait_bundle(bundle)
        click(*panel_point(proc.pid, v["saved"], "close"))
        notes.append(("«Закрыть» closes the recorder", proc.wait(10) == 0))
    finally:
        output = finish(proc)
        fixture.terminate()
    if output.strip():
        print(output)
    data, _names = load(bundle)
    frames, events = data["frames"], data["events"]
    size = (end_pt[0] - start[0], end_pt[1] - start[1])
    ok, detail = no_ui_in_frames(bundle, frames)
    print("region run:", detail)
    checks = notes + [
        ("target region", data["capture"]["target"] == "region"),
        ("frame is the drawn region %dx%d" % size, all((f["size"]["w"], f["size"]["h"]) == size for f in frames)),
        ("mark by the hotkey", any(e["type"] == "mark" for e in events)),
        ("neither the panel nor the frame in any frame", ok),
    ]
    return report(data, checks)


def run_screen(out_dir: str, v: Dict[str, dict]) -> List[str]:
    fixture, info = start_fixture(out_dir, "fixture-screen", 500, 300)
    window, ctl = info["window"], info["controls"]
    mon = conn.monitors()[0]
    proc = launch(out_dir, "приёмка-р5-экран")
    notes: List[Tuple[str, bool]] = []
    try:
        xdo("mousemove", str(mon[0] + mon[2] // 2), str(mon[1] + mon[3] // 2))
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        click(*bar_point(v["pick"], "mode:screen"))
        time.sleep(0.4)
        click(mon[0] + mon[2] // 2, mon[1] + mon[3] - 60)
        strip = wait_window(proc.pid, "panel")
        time.sleep(0.8)
        found = recorder_windows(proc.pid)
        strip = found["panel"]
        notes.append(("a whole screen: the strip at the top edge", strip[3] <= 24 * SCALE and strip[1] <= mon[1] + 4))
        notes.append(("a whole screen has no recording frame", "frame" not in found))
        click(*ctl["field"])
        time.sleep(0.5)
        xdo("type", "--delay", "100", "sidorov")
        time.sleep(1.0)
        click(strip[0] + strip[2] // 2, strip[1] + strip[3] // 2)
        time.sleep(0.6)
        expanded = recorder_windows(proc.pid)["panel"]
        notes.append(("a click expands the strip into the panel", expanded[3] > 40 * SCALE))
        xdo("mousemove", str(mon[0] + mon[2] // 2), str(mon[1] + mon[3] - 60))
        click(*ctl["combo"])
        time.sleep(1.0)
        key("Escape")
        time.sleep(3.5)
        notes.append(("the panel collapses again after 3 s", recorder_windows(proc.pid)["panel"][3] <= 24 * SCALE))
        key("ctrl", "shift", "alt", "s")
        time.sleep(1.0)
        key("ctrl", "shift", "alt", "d")
        bundle = os.path.join(out_dir, "приёмка-р5-экран.recording.zip")
        wait_bundle(bundle, 30)
        key("Escape")
        proc.wait(10)
    finally:
        output = finish(proc)
        fixture.terminate()
    if output.strip():
        print(output)
    data, _names = load(bundle)
    frames = data["frames"]
    ok, detail = no_ui_in_frames(bundle, frames)
    print("screen run:", detail)
    same = True
    first: Optional[bytes] = None
    for f in frames:
        w, _h, rgb = frame_pixels(bundle, f["file"])
        part = b"".join(rgb[((y - mon[1]) * w + expanded[0] - mon[0]) * 3:((y - mon[1]) * w + expanded[0] - mon[0]
                                                                        + expanded[2]) * 3]
                        for y in range(expanded[1], expanded[1] + expanded[3]))
        first = part if first is None else first
        same = same and part == first
    checks = notes + [
        ("target screen", data["capture"]["target"] == "screen"),
        ("frame is the monitor %dx%d" % (mon[2], mon[3]),
         all((f["size"]["w"], f["size"]["h"]) == (mon[2], mon[3]) for f in frames)),
        ("neither the panel nor the strip in any frame", ok),
        ("the place of the panel holds the frozen screen in every frame", same and len(frames) > 1),
    ]
    return report(data, checks)


def main() -> int:
    out_dir = os.path.abspath(sys.argv[1])
    keep = "--keep" in sys.argv[2:]
    if os.path.isdir(out_dir):
        shutil.rmtree(out_dir)
    os.makedirs(out_dir)
    print("text:", "TrueType " + os.path.basename(ui.text.regular.font.path) if ui.text else "core X fonts",
          "| compositor:", ui.composited(), "| scale:", SCALE)
    v = views()
    problems: List[str] = []
    try:
        for run in (run_window, run_region, run_screen):
            print("==", run.__name__)
            problems += run(out_dir, v)
    except TimeoutError as error:
        print("Прогон остановлен:", error)
        for proc in LAUNCHED:
            print("-- recorder output:\n" + finish(proc))
        return 3
    finally:
        if not keep:
            for name in os.listdir(out_dir):
                if name.endswith((".recording.zip", ".recording")):
                    path = os.path.join(out_dir, name)
                    (shutil.rmtree if os.path.isdir(path) else os.remove)(path)
    for problem in problems:
        print("PROBLEM:", problem)
    print(json.dumps({"problems": len(problems)}))
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
