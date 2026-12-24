"""Command line of the recorder (subsection 6.3 of ``recorder.md``).

On Windows (stage R4) and in an X11 session (stage R5) the recorder opens its interface:
the picker over a frozen screen, then the floating panel. ``--no-gui`` uses the terminal
mode: the target window is chosen by pointing at it and pressing Enter in the terminal or
the "snap" hotkey. In a Wayland session the recorder runs in the reduced mode from a
terminal (whole screen through ``spectacle``, no input); launched from the menu there, it
explains that in a system dialog. On a system without a platform layer the command exits
with code 2.
``--fake`` replays a script instead of the screen (tests and demos).

Module: skillum_recorder.cli
"""

from __future__ import annotations

import argparse
import dataclasses
import sys
import threading
from typing import List, Optional, TextIO

from . import __version__, config, texts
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
    parser.add_argument("--shortcut", metavar="ЯРЛЫК", help=argparse.SUPPRESS)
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
    if args.shortcut and sys.argv[0].endswith(".pyz"):
        from .shortcut import remember_folder

        # The launcher remembers where recorder.pyz is, so a copy on the desktop still works.
        remember_folder(args.shortcut, sys.argv[0])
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
    if sys.platform == "win32" and not args.no_gui:
        return run_windows_gui(args, out_dir)
    if sys.platform.startswith("linux") and not args.no_gui and _x11_session():
        return run_x11_gui(args, out_dir)
    if sys.platform.startswith("linux") and _wayland_session():
        return run_wayland(args, out_dir)
    if args.region:
        print(REGION_NEEDS_GUI, file=sys.stderr)
        return 2
    backend = open_backend(args)
    if backend is None:
        return 2
    try:
        if not getattr(backend, "has_input", True):
            print(NO_INPUT_NOTICE)
        toggle = backend.hotkey_conflict()
        if toggle:
            print(texts.layout_notice_terminal(toggle))
        window = choose_window(backend)
        if window is None:
            return 1
        backend.select(window)
        run_terminal(backend, options_from(args), out_dir, args.name, args.poll)
    finally:
        backend.close()
    return 0


#: ``--region`` in the terminal mode: a region is drawn with the mouse on the picker.
REGION_NEEDS_GUI = "Область обводится мышью при выборе цели, в терминальном режиме её нет. Запустите без --no-gui."


def _gui_settings(args: argparse.Namespace):
    """Load the remembered choices; the command-line switches preset the picker."""
    settings = config.load_settings()
    if args.region:
        settings.mode = "region"
    elif args.screen:
        settings.mode = "screen"
    if args.text:
        settings.text = True
    if args.every:
        settings.every_ms = int(args.every * 1000)
    return settings


def run_windows_gui(args: argparse.Namespace, out_dir: str) -> int:
    """Record with the interface on Windows.

    The command-line switches only preset the picker: ``--region`` or ``--screen`` choose
    the mode, ``--text`` and ``--every`` the parameters; the author can still change them.

    Args:
        args: Parsed arguments.
        out_dir: Folder of recordings.

    Returns:
        The exit code.
    """
    from .backends import winui
    from .backends.win32 import Win32Backend
    from .gui import Controller

    settings = _gui_settings(args)
    backend = Win32Backend(grow=args.grow)
    try:
        def factory(surface):
            return Controller(backend, surface, options_from(args), out_dir, settings, config.save_settings, args.name)

        winui.run(factory, settings, config.save_settings, args.poll)
    finally:
        backend.close()
    return 0


def _x11_session() -> bool:
    from .backends.x11 import session_type

    return session_type() == "x11"


def _wayland_session() -> bool:
    from .backends.x11 import session_type

    return session_type() == "wayland"


def _has_terminal() -> bool:
    stdin = sys.stdin
    try:
        return bool(stdin is not None and stdin.isatty())
    except (AttributeError, ValueError):
        return False


def _tell(text: str, terminal: bool) -> None:
    """Print a refusal; without a terminal (a launch from the menu) show it in a dialog too."""
    print(text, file=sys.stderr)
    if not terminal:
        from .backends.wayland import show_message

        show_message(text)


def run_wayland(args: argparse.Namespace, out_dir: str) -> int:
    """Record the whole screen in the reduced mode of a Wayland session.

    Only from a terminal: there is no interface and no hotkeys, Enter or Ctrl+C in the
    terminal ends the recording. Launched from the menu, the recorder says so in a dialog.

    Args:
        args: Parsed arguments; ``--region`` and the input switches have no effect here.
        out_dir: Folder of recordings.

    Returns:
        The exit code: 0 after a recording, 2 when it cannot be made here.
    """
    from .backends.wayland import WaylandBackend, find_spectacle

    terminal = _has_terminal()
    tool = find_spectacle()
    if tool is None:
        _tell(WAYLAND_NOTICE, terminal)
        return 2
    if not terminal:
        _tell(WAYLAND_TERMINAL_NOTICE, terminal)
        return 2
    backend = WaylandBackend(tool)
    try:
        if backend.grab() is None:
            print("Не удалось снять экран: %s. %s" % (backend.error, WAYLAND_NOTICE), file=sys.stderr)
            return 2
        print(WAYLAND_REDUCED_NOTICE)
        if args.region:
            print("На Wayland область не выбрать, записывается весь экран.")
        options = dataclasses.replace(options_from(args), clicks=False, keys=False, text=False)
        run_terminal(backend, options, out_dir, args.name, args.poll)
    finally:
        backend.close()
    return 0


def run_x11_gui(args: argparse.Namespace, out_dir: str) -> int:
    """Record with the interface in an X11 session; the switches preset the picker.

    Args:
        args: Parsed arguments.
        out_dir: Folder of recordings.

    Returns:
        The exit code.
    """
    from .gui import Controller

    try:
        from .backends import x11ui
        from .backends.x11 import X11Backend

        backend = X11Backend(grow=args.grow)
    except (OSError, ImportError) as error:
        print("Не удалось подключиться к X11: %s" % error, file=sys.stderr)
        return 2
    settings = _gui_settings(args)
    try:
        if not backend.has_input:
            print(NO_INPUT_NOTICE)

        def factory(surface):
            return Controller(backend, surface, options_from(args), out_dir, settings, config.save_settings, args.name,
                              strip=True)

        x11ui.run(factory, settings, config.save_settings, args.poll, backend)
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
        print("Не найден графический сеанс: нет переменной DISPLAY.", file=sys.stderr)
        return None
    print("Съёмка на этой системе не поддерживается. Доступен только сценарий: --fake.", file=sys.stderr)
    return None


#: Wayland without ``spectacle``: nothing to capture the screen with.
WAYLAND_NOTICE = (
    "Сеанс Wayland: окна других программ и ввод недоступны. Выйдите из системы и выберите на экране входа "
    "сеанс «Plasma» (X11)."
)
#: Wayland, launched from the menu: the reduced mode needs a terminal to be ended from.
WAYLAND_TERMINAL_NOTICE = (
    "Сеанс Wayland: окна других программ и ввод недоступны. Для полной записи выйдите из системы и выберите "
    "на экране входа сеанс «Plasma» (X11). Урезанная запись (весь экран, без мыши и клавиатуры) запускается "
    "из терминала: python3 recorder.pyz"
)
#: Wayland, the reduced mode has started.
WAYLAND_REDUCED_NOTICE = (
    "Сеанс Wayland, урезанный режим: снимается весь экран примерно дважды в секунду, мышь и клавиатура "
    "не записываются, кадры берутся по сигналам «Экран успокоился» и «Таймер». Терминал тоже попадает в кадры, "
    "поэтому время и число кадров здесь не обновляются. Для полной записи выйдите из системы и выберите сеанс "
    "«Plasma» (X11)."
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
            if enter.is_set():
                # Wait for the next Enter only after a failed pick: a waiter left behind after a
                # good one would swallow the Enter that ends the recording.
                enter = _stdin_waiter()
    except KeyboardInterrupt:
        return None
