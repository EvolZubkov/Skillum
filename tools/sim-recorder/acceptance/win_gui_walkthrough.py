"""Windows acceptance run of stage R4: the recorder's own windows, driven like an author.

Three recordings with the real command line and its interface, each over the fixture
(``win_fixture.py``) only:

1. **window**: the fixture stands at the top of the screen, right under the panel. The
   driver points at it on the picker, walks through it, clicks "Снять", "Пауза",
   "Продолжить" on the panel, opens "Сменить цель" with the hotkey and cancels it with Esc,
   opens it again and picks the fixture, clicks "Готово" and closes with Esc;
2. **region**: modes by clicking "Область" and by the keys 1 and 2, a region drawn with
   the mouse inside the fixture, "Снять" and "Готово" by hotkeys, "Закрыть" on the panel;
3. **screen**: the fixture covers its monitor, so the recording of the whole screen
   shows nothing else; the panel and the recording frame lie inside the captured area.

Checks: the panel and the frame are on the screen while recording and absent from every
frame (no pixel of the accent colour of "Готово" or the red of the frame), clicks on the
panel are not in the journal, the panel does not take the focus from the fixture, the
target, the frame size and the events match what was done.

The run takes over the mouse and the keyboard for about a minute. Keys are sent only
while the fixture or the recorder is in the foreground; otherwise the run stops. The
picker shows the frozen screen of this machine, but nothing of it is saved: frames show
the fixture only, and the bundles are removed after the checks unless ``--keep``.

Usage::

    python acceptance/win_gui_walkthrough.py OUT_DIR [--keep]

Module: acceptance.win_gui_walkthrough
"""

from __future__ import annotations

import ctypes
import os
import shutil
import subprocess
import sys
import time
import zlib
from ctypes import wintypes
from typing import Dict, List, Optional, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)

from bundle_check import load, report, wait_file  # noqa: E402
from win_walkthrough import INPUT, INPUT_MOUSE, MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, Abort, Driver, user32  # noqa: E402

from skillum_recorder import layout as L  # noqa: E402
from skillum_recorder import style as S  # noqa: E402
from skillum_recorder.backends import gdiplus as G  # noqa: E402
from skillum_recorder.backends import win32 as W  # noqa: E402
from skillum_recorder.ui_model import Settings, UiModel  # noqa: E402

Rect = Tuple[int, int, int, int]
ACCENT = bytes(S.rgb(S.COLORS["accent"]))
RED = bytes(S.rgb(S.COLORS["error"]))

user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
user32.IsWindowVisible.argtypes = [wintypes.HWND]
user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
EnumProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)


# -- the recorder's windows -------------------------------------------------------------------


def recorder_windows(pid: int) -> Dict[str, Rect]:
    """Return the visible windows of the recorder by role: ``picker``, ``panel``, ``frame``."""
    found: Dict[str, Rect] = {}

    def visit(hwnd: int, _: int) -> bool:
        owner = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
        if owner.value != pid or not user32.IsWindowVisible(hwnd):
            return True
        name = ctypes.create_unicode_buffer(64)
        user32.GetClassNameW(hwnd, name, 64)
        if name.value != "SkillumRecorderWindow":
            return True
        ex = user32.GetWindowLongW(hwnd, -20) & 0xFFFFFFFF
        role = "frame" if ex & 0x20 else "panel" if ex & 0x80000 else "picker"
        r = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(r))
        found[role] = (r.left, r.top, r.right - r.left, r.bottom - r.top)
        return True

    user32.EnumWindows(EnumProc(visit), 0)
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
    """Screen point of a panel button: buttons are counted from the right edge of the card,
    which does not move when the counter or the timer change their width."""
    rect = recorder_windows(pid)["panel"]
    scale = W.rect_dpr(rect)
    scene = L.panel(G.measurer(scale), view)
    hit = scene.find(hit_id)
    assert hit is not None, hit_id
    hx, hy, hw, hh = hit.rect
    x = int(rect[0] + rect[2] - (scene.width - (hx + hw / 2)) * scale)
    y = int(rect[1] + (hy + hh / 2) * scale)
    return x, y


def bar_point(view: dict, hit_id: str, monitor: Rect) -> Tuple[int, int]:
    """Screen point of a control of the picker bar on a monitor."""
    scale = W.rect_dpr(monitor)
    scene = L.pick_bar(G.measurer(scale), view)
    hit = scene.find(hit_id)
    assert hit is not None, hit_id
    cx = monitor[0] + monitor[2] / 2.0
    left = cx - scene.card[0] * scale / 2 - scene.anchor[0] * scale
    top = monitor[1] + S.TOP_OFFSET * scale - scene.anchor[1] * scale
    hx, hy, hw, hh = hit.rect
    return int(left + (hx + hw / 2) * scale), int(top + (hy + hh / 2) * scale)


def views() -> Dict[str, dict]:
    """Model views the driver needs to find buttons (the counter does not matter)."""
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


# -- the fixture ------------------------------------------------------------------------------


def start_fixture(out_dir: str, name: str, extra: List[str]) -> Tuple[subprocess.Popen, dict]:
    report_path = os.path.join(out_dir, name + ".json")
    if os.path.exists(report_path):
        os.remove(report_path)
    proc = subprocess.Popen([sys.executable, os.path.join(HERE, "win_fixture.py"), "--report", report_path] + extra)
    return proc, wait_file(report_path)


def fixture_rect(hwnd: int) -> Rect:
    return W.window_rect(hwnd)


class Gui(Driver):
    """The R2 driver plus the recorder's windows."""

    def __init__(self, fixture_pid: int) -> None:
        super().__init__(fixture_pid)
        self.recorder_pid = 0

    def guard_recorder(self) -> None:
        if self.foreground_pid() != self.recorder_pid:
            raise Abort("в фокусе не рекордер, ввод остановлен")

    def key_to_recorder(self, *names: str) -> None:
        self.guard_recorder()
        self.press(*names, guarded=False)

    def drag(self, start: Tuple[int, int], end: Tuple[int, int]) -> None:
        user32.SetCursorPos(*start)
        time.sleep(0.15)
        down = INPUT(type=INPUT_MOUSE)
        down.u.mi.dwFlags = MOUSEEVENTF_LEFTDOWN
        self._send(down)
        for i in range(1, 11):
            user32.SetCursorPos(start[0] + (end[0] - start[0]) * i // 10, start[1] + (end[1] - start[1]) * i // 10)
            time.sleep(0.03)
        time.sleep(0.15)
        up = INPUT(type=INPUT_MOUSE)
        up.u.mi.dwFlags = MOUSEEVENTF_LEFTUP
        self._send(up)


def launch(out_dir: str, name: str) -> subprocess.Popen:
    env = dict(os.environ, PYTHONIOENCODING="utf-8", APPDATA=os.path.join(out_dir, "appdata"))
    return subprocess.Popen([sys.executable, "-m", "skillum_recorder", "--out", out_dir, "--name", name],
                            cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8")


def finish(proc: subprocess.Popen) -> str:
    try:
        output, _ = proc.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        proc.terminate()
        output, _ = proc.communicate()
    return output or ""


# -- frames -----------------------------------------------------------------------------------


def frame_pixels(bundle: str, name: str) -> Tuple[int, int, bytes]:
    """Decode a frame of the bundle (the recorder writes filter 0 rows only)."""
    import struct
    import zipfile

    with zipfile.ZipFile(bundle) as archive:
        data = archive.read(name)
    width, height = struct.unpack(">II", data[16:24])
    pos, idat = 8, b""
    while pos < len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        if kind == b"IDAT":
            idat += data[pos + 8:pos + 8 + length]
        pos += 12 + length
    raw = zlib.decompress(idat)
    stride = width * 3
    rows = b"".join(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)] for y in range(height))
    return width, height, rows


def count_color(width: int, height: int, rgb: bytes, color: bytes, area: Optional[Rect] = None) -> int:
    x0, y0, aw, ah = area or (0, 0, width, height)
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(width, x0 + aw), min(height, y0 + ah)
    n = 0
    for y in range(y0, y1):
        row = rgb[(y * width + x0) * 3:(y * width + x1) * 3]
        i = row.find(color)
        while i >= 0:
            if i % 3 == 0:
                n += 1
            i = row.find(color, i + 1)
    return n


def no_ui_in_frames(bundle: str, frames: list, area: Optional[Rect]) -> Tuple[bool, str]:
    hits = 0
    for f in frames:
        w, h, rgb = frame_pixels(bundle, f["file"])
        hits += count_color(w, h, rgb, ACCENT, area) + count_color(w, h, rgb, RED, area)
    return hits == 0, "%d pixels of the panel or the frame in %d frames" % (hits, len(frames))


# -- the three runs ---------------------------------------------------------------------------


def run_window(out_dir: str, v: Dict[str, dict]) -> List[str]:
    fixture, info = start_fixture(out_dir, "fixture-window", [])
    hwnd, ctl = info["hwnd"], info["controls"]
    mon = W.monitors()[0]
    r = fixture_rect(hwnd)
    # Top centre of the primary screen: the panel covers the title and the menu of the
    # fixture, the controls stay below it (a click on the panel goes to the panel).
    scale = W.rect_dpr(mon)
    panel_bottom = mon[1] + int((S.TOP_OFFSET + 66 + 8) * scale)
    top = max(mon[1], panel_bottom + int(24 * scale) - (ctl["entry"][1] - r[1]))
    user32.SetWindowPos(hwnd, None, mon[0] + (mon[2] - r[2]) // 2, top, 0, 0, 0x0001 | 0x0004)
    time.sleep(0.8)
    moved = fixture_rect(hwnd)
    dx, dy = moved[0] - r[0], moved[1] - r[1]
    ctl = {k: [p[0] + dx, p[1] + dy] for k, p in ctl.items()}
    r = moved
    gui = Gui(fixture.pid)
    proc = launch(out_dir, "приёмка-р4-окно")
    gui.recorder_pid = proc.pid
    notes: List[Tuple[str, bool]] = []
    try:
        user32.SetCursorPos(r[0] + r[2] // 2, r[1] + r[3] - 40)
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        gui.click(r[0] + r[2] // 2, r[1] + r[3] - 40)  # an empty place of the fixture
        panel = wait_window(proc.pid, "panel")
        wait_window(proc.pid, "picker", present=False)
        frame = recorder_windows(proc.pid).get("frame")
        notes.append(("panel and frame on the screen while recording", panel is not None and frame is not None))
        notes.append(("frame around the target", frame is not None and frame[0] < r[0] and frame[1] < r[1]
                      and frame[0] + frame[2] > r[0] + r[2] and frame[1] + frame[3] > r[1] + r[3]))
        notes.append(("panel overlaps the target (the hardest case)", panel is not None and W.intersect(panel, r) is not None))
        time.sleep(1.0)
        gui.click(*ctl["entry"])
        time.sleep(0.5)
        gui.type_letters("ivanov")
        gui.press("Tab")
        time.sleep(0.8)
        gui.click(*panel_point(proc.pid, v["recording"], "snap"))
        time.sleep(0.8)
        notes.append(("a click on the panel keeps the focus in the IS", gui.foreground_pid() == fixture.pid))
        # Drag the panel by its empty left padding, 240 px to the right.
        before = recorder_windows(proc.pid)["panel"]
        scale = W.rect_dpr(before)
        grip = (before[0] + int((L.SHADOW_MARGIN + 6) * scale), before[1] + before[3] // 2)
        gui.drag(grip, (grip[0] + 240, grip[1]))
        time.sleep(0.8)
        after = recorder_windows(proc.pid)["panel"]
        moved = (after[0] + after[2] / 2) - (before[0] + before[2] / 2)  # the width follows the counter
        print("panel dragged by %.0f px" % moved)
        notes.append(("the panel is dragged by its empty space", abs(moved - 240) <= 2 and after[1] == before[1]))
        notes.append(("a drag keeps the focus in the IS", gui.foreground_pid() == fixture.pid))
        gui.click(*ctl["combo"])
        time.sleep(1.0)
        gui.press("Down")
        gui.press("Enter")
        time.sleep(0.8)
        gui.click(*panel_point(proc.pid, v["recording"], "pause"))
        time.sleep(1.0)
        gui.click(*panel_point(proc.pid, v["paused"], "resume"))
        time.sleep(1.0)
        gui.press("Ctrl", "Shift", "Alt", "T", guarded=False)
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        gui.click(*bar_point(v["pick"], "mode:window", mon))  # the bar takes the focus with the click
        time.sleep(0.3)
        gui.key_to_recorder("Escape")
        wait_window(proc.pid, "panel")
        notes.append(("Esc on the picker returns to the recording", "picker" not in recorder_windows(proc.pid)))
        time.sleep(0.8)
        gui.press("Ctrl", "Shift", "Alt", "T", guarded=False)
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        gui.click(r[0] + r[2] // 2, r[1] + r[3] - 40)
        wait_window(proc.pid, "panel")
        time.sleep(1.0)
        gui.click(*ctl["entry"])
        time.sleep(1.0)
        panel = recorder_windows(proc.pid)["panel"]
        gui.click(*panel_point(proc.pid, v["recording"], "done"))
        bundle = os.path.join(out_dir, "приёмка-р4-окно.recording.zip")
        end = time.time() + 20
        while not os.path.exists(bundle) and time.time() < end:
            time.sleep(0.2)
        time.sleep(1.0)
        notes.append(("the saved panel takes the focus for Esc", gui.foreground_pid() == proc.pid))
        gui.key_to_recorder("Escape")
        notes.append(("Esc closes the recorder", proc.wait(10) == 0))
    finally:
        output = finish(proc)
        fixture.terminate()
    if output.strip():
        print(output)
    data, names = load(bundle)
    frames, events = data["frames"], data["events"]
    local = (panel[0] - r[0], panel[1] - r[1], panel[2], panel[3])
    inside_panel = [e for e in events if e["type"] == "click" and local[0] <= e["x"] < local[0] + local[2]
                    and local[1] <= e["y"] < local[1] + local[3]]
    ok, detail = no_ui_in_frames(bundle, frames, local)
    print("window run:", detail)
    types = [e["type"] for e in events]
    checks = notes + [
        ("target window", data["capture"]["target"] == "window"),
        ("no click on the panel in the journal", not inside_panel),
        ("the panel is absent from the frames under it", ok),
        ("mark, pause, resume from the panel", {"mark", "pause", "resume"} <= set(types)),
        ("one target event (the cancelled change leaves none)", types.count("target") == 1),
        ("frames of one size", len({(f["size"]["w"], f["size"]["h"]) for f in frames}) == 1),
    ]
    return report(data, checks)


def run_region(out_dir: str, v: Dict[str, dict]) -> List[str]:
    fixture, info = start_fixture(out_dir, "fixture-region", ["--x", "300", "--y", "300"])
    hwnd, ctl = info["hwnd"], info["controls"]
    r = fixture_rect(hwnd)
    mon = W.monitor_at(r[0], r[1])
    gui = Gui(fixture.pid)
    remembered = wait_file(os.path.join(out_dir, "appdata", "Skillum Recorder", "settings.json")).get("panel")
    proc = launch(out_dir, "приёмка-р4-область")
    gui.recorder_pid = proc.pid
    notes: List[Tuple[str, bool]] = [("the dragged place is remembered", bool(remembered))]
    start = (r[0] + 40, r[1] + 60)
    end_pt = (r[0] + r[2] - 40, r[1] + r[3] - 40)
    try:
        user32.SetCursorPos(r[0] + 10, r[1] + 10)
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        gui.click(*bar_point(v["pick"], "mode:region", mon))
        time.sleep(0.4)
        gui.key_to_recorder("1")
        time.sleep(0.3)
        gui.key_to_recorder("2")
        time.sleep(0.3)
        gui.drag((r[0] + 60, r[1] + 80), (r[0] + 70, r[1] + 90))  # too small: not accepted
        time.sleep(0.5)
        notes.append(("a region under 32 x 32 is not accepted", "picker" in recorder_windows(proc.pid)))
        gui.drag(start, end_pt)
        panel = wait_window(proc.pid, "panel")
        time.sleep(1.0)
        panel = recorder_windows(proc.pid)["panel"]
        notes.append(("the next run puts the panel at the remembered place",
                      bool(remembered) and abs(panel[0] + panel[2] / 2 - remembered[0]) <= 3))
        gui.click(*ctl["entry"])
        time.sleep(0.5)
        gui.type_letters("petrov")
        time.sleep(0.8)
        gui.press("Ctrl", "Shift", "Alt", "S", guarded=False)
        time.sleep(0.8)
        gui.press("Ctrl", "Shift", "Alt", "D", guarded=False)
        bundle = os.path.join(out_dir, "приёмка-р4-область.recording.zip")
        end = time.time() + 20
        while not os.path.exists(bundle) and time.time() < end:
            time.sleep(0.2)
        time.sleep(1.0)
        gui.click(*panel_point(proc.pid, v["saved"], "close"))
        notes.append(("«Закрыть» closes the recorder", proc.wait(10) == 0))
    finally:
        output = finish(proc)
        fixture.terminate()
    if output.strip():
        print(output)
    data, _names = load(bundle)
    frames, events = data["frames"], data["events"]
    size = (end_pt[0] - start[0], end_pt[1] - start[1])
    checks = notes + [
        ("target region", data["capture"]["target"] == "region"),
        ("frame is the drawn region %dx%d" % size, all((f["size"]["w"], f["size"]["h"]) == size for f in frames)),
        ("mark by the hotkey", any(e["type"] == "mark" for e in events)),
    ]
    return report(data, checks)


def run_screen(out_dir: str, v: Dict[str, dict]) -> List[str]:
    fixture, info = start_fixture(out_dir, "fixture-screen", ["--fullscreen"])
    time.sleep(1.0)
    info = wait_file(os.path.join(out_dir, "fixture-screen.json"))
    hwnd, ctl = info["hwnd"], info["controls"]
    mon = W.monitor_at(*ctl["entry"])
    gui = Gui(fixture.pid)
    proc = launch(out_dir, "приёмка-р4-экран")
    gui.recorder_pid = proc.pid
    notes: List[Tuple[str, bool]] = []
    try:
        user32.SetCursorPos(mon[0] + mon[2] // 2, mon[1] + mon[3] // 2)
        wait_window(proc.pid, "picker")
        time.sleep(0.8)
        gui.click(*bar_point(v["pick"], "mode:screen", mon))
        time.sleep(0.4)
        gui.click(mon[0] + mon[2] // 2, mon[1] + mon[3] // 2)
        panel = wait_window(proc.pid, "panel")
        frame = recorder_windows(proc.pid).get("frame")
        notes.append(("panel and frame inside the captured screen", panel is not None and frame == mon))
        time.sleep(1.0)
        gui.click(*ctl["entry"])
        time.sleep(0.5)
        gui.type_letters("sidorov")
        time.sleep(1.0)
        gui.press("Ctrl", "Shift", "Alt", "S", guarded=False)
        time.sleep(1.0)
        gui.click(*panel_point(proc.pid, v["recording"], "done"))
        bundle = os.path.join(out_dir, "приёмка-р4-экран.recording.zip")
        end = time.time() + 30
        while not os.path.exists(bundle) and time.time() < end:
            time.sleep(0.2)
        time.sleep(1.0)
        gui.key_to_recorder("Escape")
        proc.wait(10)
    finally:
        output = finish(proc)
        fixture.terminate()
    if output.strip():
        print(output)
    data, _names = load(bundle)
    frames = data["frames"]
    ok, detail = no_ui_in_frames(bundle, frames, None)
    print("screen run:", detail)
    checks = notes + [
        ("target screen", data["capture"]["target"] == "screen"),
        ("frame is the monitor %dx%d" % (mon[2], mon[3]), all((f["size"]["w"], f["size"]["h"]) == (mon[2], mon[3]) for f in frames)),
        ("neither the panel nor the frame in any frame", ok),
    ]
    return report(data, checks)


def main() -> int:
    W.make_dpi_aware()
    out_dir = os.path.abspath(sys.argv[1])
    keep = "--keep" in sys.argv[2:]
    os.makedirs(out_dir, exist_ok=True)
    v = views()
    problems: List[str] = []
    try:
        for run in (run_window, run_region, run_screen):
            print("==", run.__name__)
            problems += run(out_dir, v)
    except Abort as error:
        print("Прогон остановлен:", error)
        return 3
    finally:
        if not keep:
            for name in os.listdir(out_dir):
                if name.endswith((".recording.zip", ".recording")):
                    path = os.path.join(out_dir, name)
                    (shutil.rmtree if os.path.isdir(path) else os.remove)(path)
    for problem in problems:
        print("PROBLEM:", problem)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
