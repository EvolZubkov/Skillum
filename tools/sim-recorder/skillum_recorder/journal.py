"""The journal of one recording: saved frames without duplicates, and events.

:class:`Recording` gives frames their ids, drops a frame whose image is already saved (the
event then points at the saved one, so a screen the user returns to stays one scene), and
writes everything through :class:`skillum_recorder.bundle.WorkDir` as it happens.

Module: skillum_recorder.journal
"""

from __future__ import annotations

import hashlib
import struct
from typing import Any, Dict, List, Optional

from .bundle import WorkDir
from .frames import Frame
from .png import encode_png


def image_digest(frame: Frame) -> bytes:
    """Return the SHA-256 of a frame's size and pixels.

    Args:
        frame: The frame.

    Returns:
        The digest; equal digests mean equal images.
    """
    digest = hashlib.sha256(struct.pack(">II", frame.width, frame.height))
    digest.update(frame.pixels)
    return digest.digest()


class Recording:
    """Frames and events of one recording, written to a working folder as they come.

    Args:
        workdir: The working folder.
        meta: Top-level fields of ``recording.json`` (format, platform, capture, signals).
        png_level: ``zlib`` level for frame files.
    """

    def __init__(self, workdir: WorkDir, meta: Dict[str, Any], png_level: int = 6) -> None:
        self.workdir = workdir
        self.meta = meta
        self.png_level = png_level
        self.frames: List[Dict[str, Any]] = []
        self.events: List[Dict[str, Any]] = []
        self._by_digest: Dict[bytes, int] = {}
        self.workdir.write_meta(self.meta)

    def update_meta(self, **fields: Any) -> None:
        """Change top-level fields and rewrite ``meta.json``.

        Args:
            **fields: Fields to set.
        """
        self.meta.update(fields)
        self.workdir.write_meta(self.meta)

    def save_frame(self, frame: Frame, trigger: str) -> int:
        """Save a frame unless the same image is already saved.

        Args:
            frame: The frame.
            trigger: The signal that selected it.

        Returns:
            The id of the saved frame, new or existing.
        """
        digest = image_digest(frame)
        existing = self._by_digest.get(digest)
        if existing is not None:
            self._add_windows(existing, frame)
            return existing
        frame_id = len(self.frames) + 1
        name = "%04d.png" % frame_id
        self.workdir.write_frame(name, encode_png(frame.width, frame.height, frame.pixels, self.png_level))
        entry: Dict[str, Any] = {
            "id": frame_id,
            "file": "frames/" + name,
            "t": frame.t,
            "trigger": trigger,
            "size": {"w": frame.width, "h": frame.height},
            "windows": [
                {"kind": w.kind, "rect": {"x": w.rect[0], "y": w.rect[1], "w": w.rect[2], "h": w.rect[3]}}
                for w in frame.windows
            ],
            "overflow": frame.overflow,
            "obscured": [{"x": r[0], "y": r[1], "w": r[2], "h": r[3]} for r in frame.obscured],
        }
        if frame.title:
            # A hint for the name of the scene in the editor (decision 16 of the import plan).
            entry["title"] = frame.title
        self.frames.append(entry)
        self._by_digest[digest] = frame_id
        self.workdir.append("frames", entry)
        return frame_id

    def _add_windows(self, frame_id: int, frame: Frame) -> None:
        """Add to a saved frame the windows another capture of the same image knew of.

        The list of windows is read with each capture, and the screen can lag behind it: a
        dialog fading out after its close button is still in the image while its window is
        gone. The capture before the click knew the dialog; it must not be lost because the
        later capture of the same image was saved first. The entry is written again, and
        :func:`skillum_recorder.bundle.load_recording` keeps the last copy of an id.
        """
        entry = self.frames[frame_id - 1]
        known = {(w["kind"], w["rect"]["x"], w["rect"]["y"], w["rect"]["w"], w["rect"]["h"]) for w in entry["windows"]}
        added = False
        for w in frame.windows:
            key = (w.kind,) + tuple(w.rect)
            if key not in known:
                known.add(key)
                entry["windows"].append(
                    {"kind": w.kind, "rect": {"x": w.rect[0], "y": w.rect[1], "w": w.rect[2], "h": w.rect[3]}})
                added = True
        if added:
            self.workdir.append("frames", entry)

    def find(self, frame: Frame) -> Optional[int]:
        """Return the id of a saved frame with the same image, without saving anything.

        Args:
            frame: The frame to look up.

        Returns:
            The id, or ``None`` when the image is not saved.
        """
        return self._by_digest.get(image_digest(frame))

    def add_event(self, event: Dict[str, Any]) -> None:
        """Write one event. Keys whose value is ``None`` are left out.

        Args:
            event: The event, with at least ``t`` and ``type``.
        """
        clean = {k: v for k, v in event.items() if v is not None}
        self.events.append(clean)
        self.workdir.append("events", clean)

    def frame_count(self) -> int:
        """Return the number of saved frames."""
        return len(self.frames)

    def last_frame_id(self) -> Optional[int]:
        """Return the id of the last saved frame, or ``None``."""
        return self.frames[-1]["id"] if self.frames else None
