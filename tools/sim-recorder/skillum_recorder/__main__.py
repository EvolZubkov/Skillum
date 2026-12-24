"""Entry point of ``python -m skillum_recorder`` and of ``recorder.pyz``.

Without a console (``pythonw.exe`` from ``record.cmd``, a launcher on Linux) there is no
``sys.stderr``: messages and a crash would vanish. Then both streams go to
``recorder.log`` next to the settings, and a crash is reported in a message box on Windows,
so the author is not left with a recorder that silently did not start.

Module: skillum_recorder.__main__
"""

import os
import sys
import traceback

from skillum_recorder.config import settings_path

#: Shown when the recorder without a console stops on an error; ``%s`` is the log path.
CRASH_MESSAGE = "Рекордер остановился с ошибкой. Подробности записаны в файл:\n%s"


def _log_path() -> str:
    return os.path.join(os.path.dirname(settings_path()), "recorder.log")


def _detach_streams() -> str:
    """Send stdout and stderr to the log file; return its path."""
    path = _log_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    stream = open(path, "w", encoding="utf-8", buffering=1)
    sys.stdout = sys.stderr = stream
    return path


def _report_crash(path: str) -> None:
    if sys.platform != "win32":
        return
    import ctypes

    ctypes.windll.user32.MessageBoxW(None, CRASH_MESSAGE % path, "Skillum Recorder", 0x10)


def run() -> int:
    """Run :func:`skillum_recorder.cli.main`, keeping a crash visible without a console."""
    from skillum_recorder.cli import main

    if sys.stderr is not None:
        return main()
    path = _detach_streams()
    try:
        return main()
    except SystemExit:
        raise
    except BaseException:
        traceback.print_exc()
        _report_crash(path)
        return 1


if __name__ == "__main__":
    sys.exit(run())
