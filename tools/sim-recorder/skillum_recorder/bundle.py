"""Working folder of a recording and the ``.skrec`` bundle built from it.

While recording, everything goes to a working folder ``<name>.recording/`` next to the
future bundle: frames as PNG files, frame and event entries appended line by line to
``frames.jsonl`` and ``events.jsonl``, and ``meta.json``. Appending line by line means a
crash loses at most the last line, and the next start can still build the bundle
(:func:`find_unfinished`). A successful build removes the working folder.

Bundle layout and ``recording.json`` fields: section 7 of ``recorder.md``.

Module: skillum_recorder.bundle
"""

from __future__ import annotations

import datetime as _dt
import json
import os
import shutil
import zipfile
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

WORKDIR_SUFFIX = ".recording"
#: The bundle is a ZIP archive with its own extension (decision 17 of the import plan): a
#: double ``.zip`` extension made it look like a common archive.
BUNDLE_SUFFIX = ".skrec"


@dataclass
class BundleInfo:
    """What the "Saved" state of the panel shows about a built bundle.

    Attributes:
        path: Absolute path of the bundle.
        frames: Number of frames inside.
        size: Size of the file in bytes.
    """

    path: str
    frames: int
    size: int


class WorkDir:
    """The working folder of one recording.

    Args:
        path: Folder path; created when missing.
    """

    def __init__(self, path: str) -> None:
        self.path = path
        os.makedirs(os.path.join(path, "frames"), exist_ok=True)

    def write_meta(self, meta: Dict[str, Any]) -> None:
        """Write ``meta.json`` atomically.

        Args:
            meta: Top-level fields of ``recording.json`` except ``frames`` and ``events``.
        """
        target = os.path.join(self.path, "meta.json")
        temp = target + ".tmp"
        with open(temp, "w", encoding="utf-8") as stream:
            json.dump(meta, stream, ensure_ascii=False)
        os.replace(temp, target)

    def write_frame(self, name: str, data: bytes) -> None:
        """Write one frame file under ``frames/``.

        Args:
            name: File name, for example ``0001.png``.
            data: PNG bytes.
        """
        with open(os.path.join(self.path, "frames", name), "wb") as stream:
            stream.write(data)

    def append(self, kind: str, entry: Dict[str, Any]) -> None:
        """Append one entry to ``frames.jsonl`` or ``events.jsonl``.

        Args:
            kind: ``frames`` or ``events``.
            entry: The entry, a JSON object.
        """
        with open(os.path.join(self.path, kind + ".jsonl"), "a", encoding="utf-8") as stream:
            stream.write(json.dumps(entry, ensure_ascii=False) + "\n")
            stream.flush()


def _read_lines(path: str) -> List[Dict[str, Any]]:
    entries: List[Dict[str, Any]] = []
    if not os.path.exists(path):
        return entries
    with open(path, encoding="utf-8") as stream:
        for line in stream:
            line = line.strip()
            if not line:
                continue
            try:
                entries.append(json.loads(line))
            except ValueError:
                break  # a line cut short by a crash ends the readable part
    return entries


def load_recording(workdir: str) -> Dict[str, Any]:
    """Assemble ``recording.json`` from a working folder.

    Frame entries whose file is missing are dropped, and so are events that point at them.
    A frame written more than once (it learned more windows) keeps its last copy, in the place
    of its first.

    Args:
        workdir: Path of the working folder.

    Returns:
        The ``recording.json`` object.

    Raises:
        FileNotFoundError: If the folder has no ``meta.json``.
    """
    with open(os.path.join(workdir, "meta.json"), encoding="utf-8") as stream:
        recording: Dict[str, Any] = json.load(stream)
    by_id: Dict[int, Dict[str, Any]] = {}
    for entry in _read_lines(os.path.join(workdir, "frames.jsonl")):
        by_id[entry["id"]] = entry  # a frame written again (more windows) replaces its first copy
    frames = [f for f in by_id.values() if os.path.exists(os.path.join(workdir, f["file"]))]
    known = {f["id"] for f in frames}
    events = [
        e for e in _read_lines(os.path.join(workdir, "events.jsonl"))
        if e.get("frame") is None or e["frame"] in known
    ]
    recording["frames"] = frames
    recording["events"] = events
    return recording


def build_bundle(workdir: str, out_path: str, remove_workdir: bool = True) -> BundleInfo:
    """Pack a working folder into a ``.skrec`` bundle.

    The bundle is written under a temporary name and renamed when complete, so a failed
    build never leaves a half-written bundle under the final name.

    Args:
        workdir: Path of the working folder.
        out_path: Path of the bundle to create.
        remove_workdir: Remove the working folder after a successful build.

    Returns:
        Facts about the built bundle.

    Raises:
        OSError: When the bundle cannot be written (no space, no access).
    """
    recording = load_recording(workdir)
    temp = out_path + ".part"
    try:
        with zipfile.ZipFile(temp, "w") as archive:
            archive.writestr(
                zipfile.ZipInfo("recording.json", date_time=_zip_time()),
                json.dumps(recording, ensure_ascii=False, indent=2),
                compress_type=zipfile.ZIP_DEFLATED,
            )
            for frame in recording["frames"]:
                archive.write(os.path.join(workdir, frame["file"]), frame["file"], zipfile.ZIP_STORED)
        os.replace(temp, out_path)
    except BaseException:
        if os.path.exists(temp):
            os.remove(temp)
        raise
    if remove_workdir:
        shutil.rmtree(workdir, ignore_errors=True)
    return BundleInfo(os.path.abspath(out_path), len(recording["frames"]), os.path.getsize(out_path))


def _zip_time() -> tuple:
    now = _dt.datetime.now()
    return (now.year, now.month, now.day, now.hour, now.minute, now.second)


def find_unfinished(folder: str) -> List[str]:
    """List working folders that were never packed into a bundle.

    Args:
        folder: The folder where recordings are saved.

    Returns:
        Paths of working folders that hold a ``meta.json``, oldest name first.
    """
    if not os.path.isdir(folder):
        return []
    found = []
    for name in sorted(os.listdir(folder)):
        path = os.path.join(folder, name)
        if name.endswith(WORKDIR_SUFFIX) and os.path.exists(os.path.join(path, "meta.json")):
            found.append(path)
    return found


def default_name(now: Optional[_dt.datetime] = None) -> str:
    """Return the default recording name ``запись-<date>-<time>``.

    Args:
        now: The moment to name after; the current local time by default.

    Returns:
        For example ``запись-2026-12-23-1405``.
    """
    now = now or _dt.datetime.now()
    return "запись-" + now.strftime("%Y-%m-%d-%H%M")


def unique_base(folder: str, name: str) -> str:
    """Return a name not taken by a bundle or a working folder: ``name``, ``name-2``, ...

    Args:
        folder: The folder of recordings.
        name: The wanted name without suffix.

    Returns:
        A free name without suffix.
    """
    candidate, n = name, 1
    while os.path.exists(os.path.join(folder, candidate + BUNDLE_SUFFIX)) or os.path.exists(
        os.path.join(folder, candidate + WORKDIR_SUFFIX)
    ):
        n += 1
        candidate = "%s-%d" % (name, n)
    return candidate
