"""Command line of the recorder (subsection 6.3 of ``recorder.md``).

Windows (stage R2) and Linux X11 (stage R3) have platform layers; the floating panel comes
in stage R4, so for now the interface is the terminal mode everywhere. The target window is chosen by pointing
at it and pressing Enter in the terminal or the "snap" hotkey. On a system without a
platform layer the command exits with code 2. ``--fake`` replays a script instead of the
screen (tests and demos).

Module: skillum_recorder.cli
"""

from __future__ import annotations

import argparse
import sys
import threading
from typing import List, Optional, TextIO

from . import __version__, config
from .app import _stdin_waiter, run_terminal
from .backends.base import HOTKEY
from .bundle import build_bundle, find_unfinished, BUNDLE_SUFFIX, WORKDIR_SUFFIX
from .session import SessionOptions


def build_parser() -> argparse.ArgumentParser:
    """Return the argument parser."""
    parser = argparse.ArgumentParser(prog="recorder", description="Запись прохода для «Сценария в ИС».")
    parser.add_argument("--version", action="version", version="%(prog)s " + __version__)
    parser.add_argument("--out", help="папка записей (по умолчанию «Документы/Skillum записи»)")
    parser.add_argument("--name", help="имя записи без расширения")
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--region", action="store_true", help="цель — область экрана")
    target.add_argument("--screen", action="store_true", help="цель — весь экран")
    parser.add_argument("--grow", action="store_true", help="расширять кадр под всплывающие окна")
    parser.add_argument("--poll", type=int, default=200, metavar="МС", help="период опроса, мс")
    parser.add_argument("--settle", type=int, default=600, metavar="МС", help="«экран успокоился», мс; 0 — выключить")
    parser.add_argument("--every", type=float, default=0, metavar="С", help="снимок по таймеру, с; 0 — выключен")
    parser.add_argument("--no-clicks", action="store_true", help="не записывать мышь")
    parser.add_argument("--no-keys", action="store_true", help="не записывать клавиатуру")
    parser.add_argument("--text", action="store_true", help="записывать набранный текст")
    parser.add_argument("--no-gui", action="store_true", help="терминальный режим")
    parser.add_argument("--recover", action="store_true", help="собрать бандлы из незавершённых записей и выйти")
    parser.add_argument("--fake", metavar="СЦЕНАРИЙ", help=argparse.SUPPRESS)
    return parser


def options_from(args: argparse.Namespace) -> SessionOptions:
    """Turn parsed arguments into session options."""
    return SessionOptions(
        settle_ms=max(0, args.settle),
        every_ms=max(0, int(args.every * 1000)),
        clicks=not args.no_clicks,
        keys=not args.no_keys,
        text=args.text,
    )


def main(argv: Optional[List[str]] = None) -> int:
    """Run the recorder.

    Args:
        argv: Arguments without the program name; ``sys.argv[1:]`` by default.

    Returns:
        The exit code.
    """
    args = build_parser().parse_args(argv)
    out_dir = args.out or config.recordings_dir()
    if args.recover:
        for workdir in find_unfinished(out_dir):
            bundle = workdir[: -len(WORKDIR_SUFFIX)] + BUNDLE_SUFFIX
            info = build_bundle(workdir, bundle)
            print("Собрано: %s" % info.path)
        return 0
    if args.fake:
        from .backends.fake import FakeBackend

        backend = FakeBackend.from_file(args.fake, poll_ms=args.poll)
        run_terminal(backend, options_from(args), out_dir, args.name, args.poll, stop=threading.Event())
        return 0
    if args.region:
        print("Цель «Область» появится вместе с панелью записи (этап Р4). Сейчас: окно или --screen.", file=sys.stderr)
        return 2
    backend = open_backend(args)
    if backend is None:
        return 2
    try:
        if not getattr(backend, "has_input", True):
            print(NO_INPUT_NOTICE)
        window = choose_window(backend)
        if window is None:
            return 1
        backend.select(window)
        run_terminal(backend, options_from(args), out_dir, args.name, args.poll)
    finally:
        backend.close()
    return 0


#: Shown when the X server or the system has no XRecord: frames only.
NO_INPUT_NOTICE = (
    "Мышь и клавиатура не записываются: в системе нет расширения XRecord (библиотека libXtst). "
    "Кадры снимаются по сигналам «Экран успокоился» и «Таймер»."
)


def open_backend(args: argparse.Namespace):
    """Open the platform layer of this system, or report why there is none.

    Args:
        args: Parsed arguments (``--screen``, ``--grow``).

    Returns:
        The backend, or ``None`` after printing the reason.
    """
    if sys.platform == "win32":
        from .backends.win32 import Win32Backend

        return Win32Backend(screen=args.screen, grow=args.grow)
    if sys.platform.startswith("linux"):
        from .backends.x11 import session_type

        session = session_type()
        if session == "x11":
            from .backends.x11 import X11Backend

            try:
                return X11Backend(screen=args.screen, grow=args.grow)
            except (OSError, ImportError) as error:
                print("Не удалось подключиться к X11: %s" % error, file=sys.stderr)
                return None
        if session == "wayland":
            print(WAYLAND_NOTICE, file=sys.stderr)
            return None
        print("Не найден графический сеанс: нет переменной DISPLAY.", file=sys.stderr)
        return None
    print("Съёмка на этой системе не поддерживается. Доступен только сценарий: --fake.", file=sys.stderr)
    return None


#: Wayland until the reduced mode is ready.
WAYLAND_NOTICE = (
    "Сеанс Wayland: окна других программ и ввод недоступны. Выйдите из системы и выберите на экране входа "
    "сеанс «Plasma» (X11)."
)


#: Prompt of the target choice in the terminal mode.
PICK_PROMPT = "Наведите указатель на окно ИС и нажмите Enter здесь или Ctrl+Shift+Alt+S. Ctrl+C — выйти."


def choose_window(backend, out: Optional[TextIO] = None, poll_ms: int = 100) -> Optional[int]:
    """Wait until the author points at the window of the information system.

    Enter in the terminal takes the window under the pointer, except the terminal itself,
    which is in the foreground at that moment; the "snap" hotkey takes it from anywhere.

    Args:
        backend: A backend with ``pick_under_cursor`` and ``foreground_root``.
        out: Where the prompt goes; ``sys.stdout`` by default.
        poll_ms: How often to look at the hotkeys.

    Returns:
        The chosen window, or ``None`` when the author pressed Ctrl+C.
    """
    out = out or sys.stdout
    out.write(PICK_PROMPT + "\n")
    out.flush()
    enter = _stdin_waiter()
    try:
        while True:
            hwnd = None
            terminal = None
            if enter.is_set():
                terminal = backend.foreground_root()
                hwnd = backend.pick_under_cursor()
                enter = _stdin_waiter()
            elif any(e.kind == HOTKEY and e.name == "S" for e in backend.poll_input()):
                hwnd = backend.pick_under_cursor()
            else:
                backend.wait(poll_ms)
                continue
            if hwnd is not None and hwnd != terminal:
                backend.poll_input()  # input of the choice itself is not part of the walkthrough
                out.write("Цель: %s\n" % (backend.window_title(hwnd) or "окно без заголовка"))
                return hwnd
            out.write("Под указателем нет окна ИС: указатель над терминалом или рабочим столом.\n")
            out.flush()
    except KeyboardInterrupt:
        return None
