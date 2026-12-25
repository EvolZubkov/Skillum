"""Helpers and bundle checks shared by the Windows and the X11 walkthroughs.

Module: acceptance.bundle_check
"""

from __future__ import annotations

import json
import struct
import zlib
import os
import sys
import threading
import time
import zipfile
from typing import Any, Dict, List, Optional, Tuple

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))

from schema_check import errors, load_schema  # noqa: E402

Rect = Tuple[int, int, int, int]

#: ``--dist <path>`` of a walkthrough: the built delivery to run instead of the sources.
DIST_FLAG = "--dist"


def recorder_command(argv: List[str]) -> Tuple[List[str], Dict[str, str]]:
    """Return the command prefix that starts the recorder and the environment changes.

    Without ``--dist`` the sources run with this interpreter. ``--dist <folder>`` runs the
    unpacked Windows delivery (``pythonw.exe recorder.pyz``) with no trace of an installed
    Python in the environment; ``--dist <file>.pyz`` runs ``recorder.pyz`` with ``python3``.
    """
    if DIST_FLAG not in argv:
        return [sys.executable, "-m", "skillum_recorder"], {}
    dist = os.path.abspath(argv[argv.index(DIST_FLAG) + 1])
    if dist.endswith(".pyz"):
        return ["python3", dist], {}
    path = os.pathsep.join(p for p in os.environ.get("PATH", "").split(os.pathsep)
                           if p and "python" not in p.lower())
    env = {name: "" for name in os.environ if name.upper().startswith("PYTHON") and name.upper() != "PYTHONIOENCODING"}
    env["PATH"] = path
    return [os.path.join(dist, "pythonw.exe"), os.path.join(dist, "recorder.pyz")], env


def wait_file(path: str, timeout: float = 15.0) -> dict:
    """Wait until a JSON file appears and parses; return its content."""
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


def frame_pixels(bundle: str, name: str) -> Tuple[int, int, bytes]:
    """Decode a frame of the bundle (the recorder writes filter 0 rows only)."""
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


def load(bundle: str) -> Tuple[Dict[str, Any], set]:
    """Return ``recording.json`` and the file names of a bundle."""
    with zipfile.ZipFile(bundle) as archive:
        return json.loads(archive.read("recording.json").decode("utf-8")), set(archive.namelist())


def common(data: Dict[str, Any], names: set, kinds: set, mark: bool = True) -> List[Tuple[str, bool]]:
    """Return the checks every walkthrough must pass.

    Args:
        data: ``recording.json``.
        names: Files of the bundle.
        kinds: Window kinds the walkthrough must have produced.
        mark: The walkthrough made a mark (no hotkeys in the terminal mode, no mark).

    Returns:
        ``(label, passed)`` pairs.
    """
    frames, events = data["frames"], data["events"]
    seen = {w["kind"] for f in frames for w in f["windows"]}
    keys = [e["keys"] for e in events if e["type"] == "key"]
    types = {e["type"] for e in events}
    return [("%s among family windows" % kind, kind in seen) for kind in sorted(kinds)] + [
        ("an obscured frame", any(f["obscured"] for f in frames)),
        ("Tab, ArrowDown, Enter, Escape keys", {"Tab", "ArrowDown", "Enter", "Escape"} <= set(keys)),
        ("no recorder hotkey in the journal", not any("Ctrl+Alt+Shift" in k for k in keys)),
        ("text, click, wheel%s events" % (", mark" if mark else ""),
         {"text", "click", "wheel"} | ({"mark"} if mark else set()) <= types),
        ("every frame file present", all(f["file"] in names for f in frames)),
        ("clicks inside have a frame", all(e.get("frame") for e in events if e["type"] == "click" and e["inside"])),
        ("dpr known", isinstance(data["capture"]["dpr"], (int, float))),
        # Decision 16 of the import plan: the title goes with every frame of a window target, never with a
        # region or the whole screen.
        ("frame titles follow the target (%s)" % data["capture"]["target"],
         all(f.get("title") for f in frames) if data["capture"]["target"] == "window"
         else not any("title" in f for f in frames)),
    ]


def report(data: Dict[str, Any], checks: List[Tuple[str, bool]]) -> List[str]:
    """Print the summary and the checks; return the problems, schema errors included."""
    schema = load_schema()
    problems = errors(data, schema, schema)
    frames, events = data["frames"], data["events"]
    print("frames: %d, events: %d, dpr: %s" % (len(frames), len(events), data["capture"]["dpr"]))
    print("keys:", [e["keys"] for e in events if e["type"] == "key"])
    print("window kinds:", sorted({w["kind"] for f in frames for w in f["windows"]}))
    for label, ok in checks:
        print("  [%s] %s" % ("ok" if ok else "FAIL", label))
        if not ok:
            problems.append(label)
    return problems
