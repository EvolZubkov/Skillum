"""Windows acceptance run of stage R2: a real walkthrough recorded by the real command line.

The driver starts the fixture (``win_fixture.py``) and the recorder in the terminal mode,
chooses the target with the "snap" hotkey, walks through the fixture with ``SendInput``
(text, Tab, a drop-down list, the menu, the "Save as" dialog, a mark, a foreign
notification over the window, a message box, the wheel), ends with the "done" hotkey and
checks the bundle against the plan's acceptance list.

It takes over the mouse and the keyboard for about half a minute. Every keystroke is
sent only while the fixture is in the foreground; otherwise the run stops.

Usage::

    python acceptance/win_walkthrough.py OUT_DIR [RECORDER OPTION ...]

Extra options go to the recorder, for example ``--grow`` or ``--screen``.

Module: acceptance.win_walkthrough
"""

from __future__ import annotations

import ctypes
import json
import os
import subprocess
import sys
import threading
import time
import zipfile
from ctypes import wintypes

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "tests"))

from schema_check import errors, load_schema  # noqa: E402

user32 = ctypes.WinDLL("user32", use_last_error=True)
user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))

INPUT_MOUSE, INPUT_KEYBOARD = 0, 1
KEYEVENTF_KEYUP = 0x2
MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_WHEEL = 0x2, 0x4, 0x800


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class _U(ctypes.Union):
    _fields_ = [("mi", MOUSEINPUT), ("ki", KEYBDINPUT), ("pad", ctypes.c_byte * 32)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("u", _U)]


user32.SendInput.argtypes = [wintypes.UINT, ctypes.POINTER(INPUT), ctypes.c_int]
user32.SetCursorPos.argtypes = [ctypes.c_int, ctypes.c_int]
user32.GetForegroundWindow.restype = wintypes.HWND
user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
user32.GetMenu.argtypes = [wintypes.HWND]
user32.GetMenu.restype = wintypes.HANDLE
user32.GetMenuItemRect.argtypes = [wintypes.HWND, wintypes.HANDLE, wintypes.UINT, ctypes.POINTER(wintypes.RECT)]
user32.MapVirtualKeyW.argtypes = [wintypes.UINT, wintypes.UINT]
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]

VK = {"Tab": 0x09, "Enter": 0x0D, "Escape": 0x1B, "Down": 0x28, "Ctrl": 0xA2, "Shift": 0xA0, "Alt": 0xA4}


class Abort(Exception):
    """The fixture lost the foreground: stop before typing into another program."""


class Driver:
    def __init__(self, fixture_pid: int) -> None:
        self.fixture_pid = fixture_pid

    def _send(self, *inputs: INPUT) -> None:
        array = (INPUT * len(inputs))(*inputs)
        user32.SendInput(len(inputs), array, ctypes.sizeof(INPUT))

    def _key(self, vk: int, up: bool) -> INPUT:
        item = INPUT(type=INPUT_KEYBOARD)
        item.u.ki = KEYBDINPUT(vk, user32.MapVirtualKeyW(vk, 0), KEYEVENTF_KEYUP if up else 0, 0, 0)
        return item

    def foreground_pid(self) -> int:
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(user32.GetForegroundWindow(), ctypes.byref(pid))
        return pid.value

    def guard(self) -> None:
        if self.foreground_pid() != self.fixture_pid:
            raise Abort("в фокусе не стенд, ввод остановлен")

    def press(self, *names: str, guarded: bool = True) -> None:
        if guarded:
            self.guard()
        vks = [VK[n] if n in VK else ord(n) for n in names]
        self._send(*([self._key(v, False) for v in vks] + [self._key(v, True) for v in reversed(vks)]))
        time.sleep(0.15)

    def type_letters(self, letters: str) -> None:
        for letter in letters:
            self.press(letter.upper())

    def click(self, x: int, y: int) -> None:
        user32.SetCursorPos(x, y)
        time.sleep(0.1)
        down, up = INPUT(type=INPUT_MOUSE), INPUT(type=INPUT_MOUSE)
        down.u.mi.dwFlags, up.u.mi.dwFlags = MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP
        self._send(down, up)

    def wheel(self, x: int, y: int, clicks: int) -> None:
        user32.SetCursorPos(x, y)
        item = INPUT(type=INPUT_MOUSE)
        item.u.mi.dwFlags, item.u.mi.mouseData = MOUSEEVENTF_WHEEL, ctypes.c_uint32(-120 * clicks).value
        self._send(item)


def wait_file(path: str, timeout: float = 15.0) -> dict:
    end = time.time() + timeout
    while time.time() < end:
        if os.path.exists(path):
            try:
                with open(path, encoding="utf-8") as stream:
                    return json.load(stream)
            except ValueError:
                pass
        time.sleep(0.1)
    raise TimeoutError(path)


class Lines:
    """Collect the recorder's output in the background and wait for a line."""

    def __init__(self, stream) -> None:
        self.text = ""
        self._lock = threading.Lock()
        threading.Thread(target=self._read, args=(stream,), daemon=True).start()

    def _read(self, stream) -> None:
        while True:
            chunk = stream.read(1)
            if not chunk:
                return
            with self._lock:
                self.text += chunk

    def wait(self, needle: str, timeout: float = 15.0) -> None:
        end = time.time() + timeout
        while time.time() < end:
            with self._lock:
                if needle in self.text:
                    return
            time.sleep(0.05)
        raise TimeoutError("нет строки %r в выводе:\n%s" % (needle, self.text))


def walk(out_dir: str, extra: list) -> str:
    os.makedirs(out_dir, exist_ok=True)
    report = os.path.join(out_dir, "fixture.json")
    toast_report = os.path.join(out_dir, "toast.json")
    for path in (report, toast_report):
        if os.path.exists(path):
            os.remove(path)
    fixture = subprocess.Popen([sys.executable, os.path.join(HERE, "win_fixture.py"), "--report", report])
    info = wait_file(report)
    hwnd, ctl = info["hwnd"], info["controls"]
    driver = Driver(fixture.pid)
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    recorder = subprocess.Popen(
        [sys.executable, "-m", "skillum_recorder", "--no-gui", "--out", out_dir, "--name", "приёмка-р2"] + extra,
        cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        env=env, text=True, encoding="utf-8",
    )
    lines = Lines(recorder.stdout)
    toast = None
    try:
        lines.wait("Наведите указатель")
        driver.click(*ctl["entry"])  # bring the fixture to the front and focus the field
        time.sleep(0.5)
        driver.press("Ctrl", "Shift", "Alt", "S")
        lines.wait("Цель:")
        time.sleep(1.0)
        driver.click(*ctl["entry"])
        time.sleep(0.5)
        driver.type_letters("ivanov")
        time.sleep(0.5)
        driver.press("Tab")
        time.sleep(1.0)
        driver.click(*ctl["combo"])
        time.sleep(1.2)
        driver.press("Down")
        driver.press("Enter")
        time.sleep(1.0)
        rect = wintypes.RECT()
        user32.GetMenuItemRect(hwnd, user32.GetMenu(hwnd), 0, ctypes.byref(rect))
        driver.click((rect.left + rect.right) // 2, (rect.top + rect.bottom) // 2)
        time.sleep(1.2)
        driver.press("Down")
        driver.press("Down")
        time.sleep(0.8)
        driver.press("Enter")
        time.sleep(3.0)  # the "Save as" dialog takes a while to open
        driver.press("Escape")
        time.sleep(1.0)
        driver.press("Ctrl", "Shift", "Alt", "S", guarded=False)
        time.sleep(1.0)
        wrect = wintypes.RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(wrect))
        toast = subprocess.Popen([sys.executable, os.path.join(HERE, "win_fixture.py"), "--toast", "--report", toast_report,
                                  "--x", str(wrect.right - 300), "--y", str(wrect.bottom - 200)])
        wait_file(toast_report)
        time.sleep(1.5)
        toast.terminate()
        toast.wait(5)
        toast = None
        time.sleep(1.0)
        driver.click(*ctl["button"])
        time.sleep(1.5)
        driver.press("Enter")
        time.sleep(1.0)
        driver.wheel(*ctl["entry"], clicks=1)
        time.sleep(1.0)
        driver.press("Ctrl", "Shift", "Alt", "D", guarded=False)
        lines.wait("Сохранено:", timeout=30)
        recorder.wait(10)
    finally:
        if toast is not None:
            toast.terminate()
        if recorder.poll() is None:
            recorder.terminate()
        fixture.terminate()
    print(lines.text)
    return os.path.join(out_dir, "приёмка-р2.recording.zip")


def check(bundle: str) -> list:
    with zipfile.ZipFile(bundle) as archive:
        data = json.loads(archive.read("recording.json").decode("utf-8"))
        names = set(archive.namelist())
    schema = load_schema()
    problems = errors(data, schema, schema)
    frames, events = data["frames"], data["events"]
    kinds = {w["kind"] for f in frames for w in f["windows"]}
    keys = [e["keys"] for e in events if e["type"] == "key"]
    types = {e["type"] for e in events}
    by_id = {f["id"]: f for f in frames}
    enters = [e for e in events if e["type"] == "key" and e["keys"] == "Enter"]
    box = by_id.get(enters[-1].get("frame")) if enters else None
    expect = [
        ("message box: in the frame or flagged overflow",
         box is not None and (box["overflow"] or any(w["kind"] == "dialog" for w in box["windows"]))),
        ("menu among family windows", "menu" in kinds),
        ("dialog among family windows", "dialog" in kinds),
        ("popup among family windows", "popup" in kinds),
        ("an obscured frame", any(f["obscured"] for f in frames)),
        ("Tab, ArrowDown, Enter, Escape keys", {"Tab", "ArrowDown", "Enter", "Escape"} <= set(keys)),
        ("no recorder hotkey in the journal", not any("Ctrl+Alt+Shift" in k for k in keys)),
        ("text, click, wheel, mark events", {"text", "click", "wheel", "mark"} <= types),
        ("every frame file present", all(f["file"] in names for f in frames)),
        ("clicks inside have a frame", all(e.get("frame") for e in events if e["type"] == "click" and e["inside"])),
        ("dpr known", isinstance(data["capture"]["dpr"], (int, float))),
    ]
    print("frames: %d, events: %d, dpr: %s" % (len(frames), len(events), data["capture"]["dpr"]))
    print("keys:", keys)
    print("window kinds:", sorted(kinds))
    for label, ok in expect:
        print("  [%s] %s" % ("ok" if ok else "FAIL", label))
        if not ok:
            problems.append(label)
    return problems


def main() -> int:
    out_dir = sys.argv[1]
    try:
        bundle = walk(out_dir, sys.argv[2:])
    except Abort as error:
        print("Прогон остановлен:", error)
        return 3
    problems = check(bundle)
    for problem in problems:
        print("PROBLEM:", problem)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
