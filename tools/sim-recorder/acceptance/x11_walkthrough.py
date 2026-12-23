"""X11 acceptance run of stage R3: a walkthrough recorded by the real command line.

Runs inside the test desktop (``test-desktop/``: ALT p10, KDE Plasma 5 on X11). The
driver starts the fixture (``x11_fixture.py``) and the recorder in the terminal mode,
chooses the target with the "snap" hotkey, walks through the fixture with ``xdotool``
(text, Tab, the drop-down list, the menu, the dialog, a mark, a foreign notification, the
wheel), ends with the "done" hotkey and checks the bundle.

Usage, from the repository root on the host::

    docker exec simrec-kde python3 /w/tools/sim-recorder/acceptance/x11_walkthrough.py /tmp/r3

Module: acceptance.x11_walkthrough
"""

from __future__ import annotations

import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

from bundle_check import Lines, common, load, report, wait_file  # noqa: E402


def xdo(*args: str) -> None:
    subprocess.run(["xdotool"] + list(args), check=True)
    time.sleep(0.15)


def click(point) -> None:
    xdo("mousemove", str(point[0]), str(point[1]), "click", "1")


def walk(out_dir: str, extra: list) -> str:
    os.makedirs(out_dir, exist_ok=True)
    rep, toast_rep = os.path.join(out_dir, "fixture.json"), os.path.join(out_dir, "toast.json")
    for path in (rep, toast_rep):
        if os.path.exists(path):
            os.remove(path)
    fixture = subprocess.Popen([sys.executable, os.path.join(HERE, "x11_fixture.py"), "--report", rep])
    wait_file(rep)
    time.sleep(1.0)  # let the window manager settle the position
    info = wait_file(rep)
    ctl = info["controls"]
    env = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
    recorder = subprocess.Popen(
        [sys.executable, "-m", "skillum_recorder", "--no-gui", "--out", out_dir, "--name", "приёмка-р3"] + extra,
        cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        env=env, text=True, encoding="utf-8",
    )
    lines = Lines(recorder.stdout)
    toast = None
    try:
        lines.wait("Наведите указатель")
        click(ctl["field"])
        time.sleep(0.5)
        xdo("key", "ctrl+shift+alt+s")
        lines.wait("Цель:")
        time.sleep(1.0)
        click(ctl["field"])
        time.sleep(0.5)
        xdo("type", "--delay", "120", "ivanov")
        time.sleep(0.5)
        xdo("key", "Tab")
        time.sleep(1.0)
        click(ctl["combo"])
        time.sleep(1.2)
        click([ctl["combo"][0], ctl["combo"][1] + 60])  # pick the second item
        time.sleep(1.0)
        click(ctl["menu"])
        time.sleep(1.2)
        xdo("key", "Down")
        xdo("key", "Down")
        time.sleep(0.8)
        xdo("key", "Return")
        time.sleep(1.5)
        xdo("key", "Escape")
        time.sleep(1.0)
        xdo("key", "ctrl+shift+alt+s")
        time.sleep(1.0)
        ox, oy = info["origin"]
        toast = subprocess.Popen([sys.executable, os.path.join(HERE, "x11_fixture.py"), "--toast", "--report", toast_rep,
                                  "--x", str(ox + 420), "--y", str(oy + 300)])
        wait_file(toast_rep)
        time.sleep(1.5)
        toast.terminate()
        toast.wait(5)
        toast = None
        time.sleep(1.0)
        click(ctl["dialog"])
        time.sleep(1.5)
        xdo("key", "Return")
        time.sleep(1.0)
        xdo("mousemove", str(ctl["field"][0]), str(ctl["field"][1]), "click", "5")
        time.sleep(1.0)
        xdo("key", "ctrl+shift+alt+d")
        lines.wait("Сохранено:", timeout=30)
        recorder.wait(10)
    finally:
        if toast is not None:
            toast.terminate()
        if recorder.poll() is None:
            recorder.terminate()
        fixture.terminate()
    print(lines.text)
    return os.path.join(out_dir, "приёмка-р3.recording.zip")


def main() -> int:
    bundle = walk(sys.argv[1], sys.argv[2:])
    data, names = load(bundle)
    problems = report(data, common(data, names, {"menu", "dialog", "popup"}))
    for problem in problems:
        print("PROBLEM:", problem)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
