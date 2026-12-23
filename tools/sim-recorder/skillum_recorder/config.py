"""Where the recorder keeps its settings and puts recordings.

- Settings (last target mode, typed-text switch, timer): ``%APPDATA%/Skillum Recorder``
  on Windows, ``$XDG_CONFIG_HOME/skillum-recorder`` (``~/.config/...``) on Linux.
- Recordings: the "Documents" folder, subfolder ``Skillum записи``. On Windows the folder
  is asked from the shell (it may be redirected); on Linux it is read from
  ``user-dirs.dirs`` as ``xdg-user-dir`` does.

Module: skillum_recorder.config
"""

from __future__ import annotations

import json
import os
import re
import sys
from dataclasses import asdict
from typing import Optional

from .ui_model import Settings

RECORDINGS_SUBFOLDER = "Skillum записи"


def settings_path() -> str:
    """Return the path of ``settings.json`` for the current user."""
    if sys.platform == "win32":
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
        return os.path.join(base, "Skillum Recorder", "settings.json")
    base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, "skillum-recorder", "settings.json")


def load_settings(path: Optional[str] = None) -> Settings:
    """Read the remembered settings; defaults when the file is missing or broken.

    Args:
        path: File to read; :func:`settings_path` by default.

    Returns:
        The settings.
    """
    path = path or settings_path()
    try:
        with open(path, encoding="utf-8") as stream:
            data = json.load(stream)
    except (OSError, ValueError):
        return Settings()
    defaults = Settings()
    panel = data.get("panel")
    if not (isinstance(panel, list) and len(panel) == 2 and all(isinstance(v, int) for v in panel)):
        panel = None
    return Settings(
        panel=tuple(panel) if panel else None,
        mode=data.get("mode", defaults.mode) if data.get("mode") in ("window", "region", "screen") else defaults.mode,
        text=bool(data.get("text", defaults.text)),
        every_ms=int(data.get("every_ms", defaults.every_ms)) if isinstance(data.get("every_ms"), int) else defaults.every_ms,
    )


def save_settings(settings: Settings, path: Optional[str] = None) -> None:
    """Remember the settings for the next launch. Failures are ignored: it is a convenience.

    Args:
        settings: What to remember.
        path: File to write; :func:`settings_path` by default.
    """
    path = path or settings_path()
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as stream:
            json.dump(asdict(settings), stream)
    except OSError:
        pass


def _windows_documents() -> Optional[str]:
    try:
        import ctypes
        from ctypes import wintypes

        class GUID(ctypes.Structure):
            _fields_ = [("Data1", wintypes.DWORD), ("Data2", wintypes.WORD),
                        ("Data3", wintypes.WORD), ("Data4", ctypes.c_ubyte * 8)]

        # FOLDERID_Documents {FDD39AD0-238F-46AF-ADB4-6C85480369C7}
        folder = GUID(0xFDD39AD0, 0x238F, 0x46AF, (ctypes.c_ubyte * 8)(0xAD, 0xB4, 0x6C, 0x85, 0x48, 0x03, 0x69, 0xC7))
        result = ctypes.c_wchar_p()
        shell32 = ctypes.windll.shell32  # type: ignore[attr-defined]
        if shell32.SHGetKnownFolderPath(ctypes.byref(folder), 0, None, ctypes.byref(result)) != 0:
            return None
        path = result.value
        ctypes.windll.ole32.CoTaskMemFree(result)  # type: ignore[attr-defined]
        return path
    except (OSError, AttributeError, ImportError):
        return None


def _xdg_documents(home: str) -> Optional[str]:
    config = os.environ.get("XDG_CONFIG_HOME") or os.path.join(home, ".config")
    try:
        with open(os.path.join(config, "user-dirs.dirs"), encoding="utf-8") as stream:
            for line in stream:
                match = re.match(r'\s*XDG_DOCUMENTS_DIR\s*=\s*"(.*)"\s*$', line)
                if match:
                    return match.group(1).replace("$HOME", home)
    except OSError:
        return None
    return None


def documents_dir() -> str:
    """Return the user's "Documents" folder, ``~/Documents`` when it cannot be found."""
    home = os.path.expanduser("~")
    found = _windows_documents() if sys.platform == "win32" else _xdg_documents(home)
    return found or os.path.join(home, "Documents")


def recordings_dir() -> str:
    """Return the folder where bundles are saved: ``<Documents>/Skillum записи``."""
    return os.path.join(documents_dir(), RECORDINGS_SUBFOLDER)
