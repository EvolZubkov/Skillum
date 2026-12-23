"""Command line of the recorder (subsection 6.3 of ``recorder.md``).

Stage R1 has no platform layers yet: the only source is a script (``--fake``), and the
only interface is the terminal mode. Without ``--fake`` the command reports that capture
on this system is not ready and exits with code 2.

Module: skillum_recorder.cli
"""

from __future__ import annotations

import argparse
import sys
from typing import List, Optional

from . import __version__, config
from .app import run_terminal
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
    if not args.fake:
        print("Съёмка на этой системе появится на этапах Р2 и Р3. Сейчас доступен только сценарий: --fake.", file=sys.stderr)
        return 2
    from .backends.fake import FakeBackend

    backend = FakeBackend.from_file(args.fake, poll_ms=args.poll)
    import threading

    run_terminal(backend, options_from(args), out_dir, args.name, args.poll, stop=threading.Event())
    return 0
