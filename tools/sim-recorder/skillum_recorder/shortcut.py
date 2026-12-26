"""The Linux launcher ``skillum-recorder.desktop`` and how it remembers its folder.

The launcher of the delivery does not know where it will be unpacked: it looks for
``recorder.pyz`` beside itself and passes its own path to the recorder (``--shortcut``).
On that first run the recorder writes the absolute path of ``recorder.pyz`` into the
launcher, so a copy put on the desktop afterwards still starts it. Without the file the
launcher says so in a ``kdialog`` window instead of failing silently.

The ``Exec`` value is built in two layers (Desktop Entry Specification, "The Exec key"):
the shell script is one quoted argument, where ``"``, `````, ``$`` and ``\\`` are escaped
with a backslash, and then every backslash of the value is doubled as for any string
value of the file; a literal ``%`` becomes ``%%``.

Module: skillum_recorder.shortcut
"""

from __future__ import annotations

import os
import shlex
from typing import Optional

#: File name of the launcher in the delivery.
DESKTOP_NAME = "skillum-recorder.desktop"
#: The recorder beside the launcher, as the shell script finds it.
BESIDE = '"$(dirname "$1")/recorder.pyz"'
#: Shown when the launcher finds no ``recorder.pyz``.
MISSING = (
    "Не найден файл recorder.pyz, который запускает этот ярлык. Положите ярлык и recorder.pyz в одну папку "
    "и откройте ярлык оттуда: после первого запуска ярлык помнит папку, и его можно копировать куда угодно."
)

_HEAD = """[Desktop Entry]
Type=Application
Name=Skillum Recorder
Name[ru]=Рекордер прохода Skillum
Comment=Record a pass through an information system for a Skillum scenario
Comment[ru]=Записать проход задания в окне информационной системы
"""
_TAIL = """Icon=camera-photo
Terminal=false
Categories=Utility;
"""


def _quote_arg(text: str) -> str:
    """Quote one argument of ``Exec`` and escape it as a string value of the file."""
    quoted = '"' + "".join("\\" + c if c in '"`$\\' else c for c in text) + '"'
    return quoted.replace("\\", "\\\\").replace("%", "%%")


def exec_line(pyz: str = BESIDE) -> str:
    """Return the ``Exec=`` line of the launcher.

    Args:
        pyz: Shell expression of the ``recorder.pyz`` path: the file beside the launcher,
            or an absolute path quoted for the shell.

    Returns:
        The line without the line break.
    """
    script = (
        'f=%s; if [ -f "$f" ]; then exec python3 "$f" --shortcut "$1"; fi; '
        'kdialog --title "Рекордер Skill\'Ум" --sorry %s' % (pyz, shlex.quote(MISSING))
    )
    return "Exec=sh -c " + _quote_arg(script) + " sh %k"


def desktop_text(pyz: str = BESIDE) -> str:
    """Return the whole launcher file."""
    return _HEAD + exec_line(pyz) + "\n" + _TAIL


def remember_folder(launcher: str, pyz: str) -> Optional[str]:
    """Write the absolute path of ``recorder.pyz`` into the launcher it was started from.

    The file is rewritten in place, so its permissions, and with them the trust KDE gave
    it, stay. A launcher that already names this path, or that cannot be written, is left.

    Args:
        launcher: Path of the ``.desktop`` file (``%k``).
        pyz: Path of the running ``recorder.pyz``.

    Returns:
        The new ``Exec=`` line, or ``None`` when nothing was written.
    """
    line = exec_line(shlex.quote(os.path.abspath(pyz)))
    try:
        with open(launcher, encoding="utf-8") as stream:
            lines = stream.read().splitlines()
    except (OSError, UnicodeDecodeError):
        return None
    if line in lines or not any(x.startswith("Exec=") for x in lines):
        return None
    text = "\n".join(line if x.startswith("Exec=") else x for x in lines) + "\n"
    try:
        with open(launcher, "w", encoding="utf-8", newline="\n") as stream:
            stream.write(text)
    except OSError:
        return None
    return line
