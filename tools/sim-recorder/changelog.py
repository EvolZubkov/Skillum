"""Write the recorder's own change log, ``tools/sim-recorder/CHANGELOG.md``.

The recorder has its own version (``skillum_recorder.__version__``) and its own tags
``sim-recorder/vX.Y.Z``; the product's change log generator takes only ``vX.Y.Z`` tags and
cannot filter by path, so it never sees them. This script reads ``git log`` between the
recorder's tags, keeps the commits that touch the recorder's paths and groups them by the
type of a Conventional Commits subject: ``feat`` into Features, ``fix`` into Fixes,
``docs`` into Documentation. Other types (``chore``, ``test``, ``refactor``) are left out,
so the commit that records the log itself does not get into the next release.

The whole file is written anew from the tags on every run. The first tag takes the whole
history of the recorder's paths. ``--next X.Y.Z`` adds the commits after the last tag as
that version, dated today, to preview a release before tagging it. ``--notes X.Y.Z`` prints
only the section of one version, without the heading, for the text of a GitHub release.

Only the standard library and ``git`` are used.

Usage::

    python tools/sim-recorder/changelog.py            # write CHANGELOG.md
    python tools/sim-recorder/changelog.py --next 0.3.0 --print
    python tools/sim-recorder/changelog.py --notes 0.2.0 > notes.md

Module: changelog
"""

from __future__ import annotations

import argparse
import datetime
import os
import re
import subprocess
import sys
from typing import Callable, Dict, Iterable, List, NamedTuple, Optional, Sequence, Tuple

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
TARGET = os.path.join(HERE, "CHANGELOG.md")

#: The tags of the recorder's releases.
TAG_PREFIX = "sim-recorder/v"

#: Paths of the recorder: its code and its documents.
PATHS = (
    "tools/sim-recorder",
    "docs/specs/sim-scenario/recorder.md",
    "docs/specs/sim-scenario/recorder-screens.md",
    "docs/specs/sim-scenario/recording.schema.json",
    "docs/guides/sim-recorder-guide.md",
    "docs/plans/PLAN_sim_recorder.md",
    "docs/reports/sim-recorder-*",
    "docs/wireframes/approved/sim-recorder.html",
)

#: Commit types that get into the log, in the order of the groups.
GROUPS = (("feat", "Features"), ("fix", "Fixes"), ("docs", "Documentation"))

_SUBJECT = re.compile(r"^(?P<type>[a-z]+)(?:\((?P<scope>[^)]*)\))?(?P<bang>!)?:\s*(?P<text>.+)$")


class Commit(NamedTuple):
    """One commit of the log."""

    sha: str
    date: str
    subject: str


class Release(NamedTuple):
    """One version of the log and its commits, newest first."""

    version: str
    date: str
    commits: List[Commit]


def parse_subject(subject: str) -> Optional[Tuple[str, str, str]]:
    """Split ``type(scope): text`` into its parts; ``None`` when it is not of that form."""
    match = _SUBJECT.match(subject.strip())
    if match is None:
        return None
    text = match.group("text")
    if match.group("bang"):
        text = "несовместимо: " + text
    return match.group("type"), match.group("scope") or "", text


def version_key(version: str) -> Tuple[int, ...]:
    """Sort key of ``X.Y.Z``."""
    return tuple(int(part) for part in version.split("."))


Git = Callable[[Sequence[str]], str]


def run_git(args: Sequence[str]) -> str:
    """Run ``git`` in the repository root and return its output."""
    return subprocess.run(["git", "-C", ROOT] + list(args), check=True, stdout=subprocess.PIPE,
                          universal_newlines=True, encoding="utf-8").stdout


def tags(git: Git) -> List[str]:
    """The recorder's release versions, oldest first."""
    found = []
    for line in git(["tag", "--list", TAG_PREFIX + "*"]).splitlines():
        version = line.strip()[len(TAG_PREFIX):]
        if re.fullmatch(r"\d+\.\d+\.\d+", version):
            found.append(version)
    return sorted(found, key=version_key)


def commits(git: Git, start: Optional[str], end: str) -> List[Commit]:
    """Commits after ``start`` up to ``end`` that touch the recorder's paths, newest first."""
    span = end if start is None else "%s..%s" % (start, end)
    out = git(["log", "--no-merges", "--format=%H%x09%as%x09%s", span, "--"] + list(PATHS))
    found = []
    for line in out.splitlines():
        if line.strip():
            sha, date, subject = line.split("\t", 2)
            found.append(Commit(sha, date, subject))
    return found


def releases(git: Git, next_version: Optional[str] = None, today: Optional[str] = None) -> List[Release]:
    """Every tagged release, plus ``next_version`` from the commits after the last tag; newest first."""
    out = []
    previous: Optional[str] = None
    for version in tags(git):
        tag = TAG_PREFIX + version
        date = git(["log", "-1", "--format=%as", tag]).strip()
        out.append(Release(version, date, commits(git, previous, tag)))
        previous = tag
    if next_version:
        out.append(Release(next_version, today or datetime.date.today().isoformat(), commits(git, previous, "HEAD")))
    return list(reversed(out))


def render(items: Iterable[Release], repo_url: Optional[str] = None, notes: bool = False) -> str:
    """The change log as Markdown; with ``notes`` only the groups, for a release text."""
    lines = [] if notes else [
        "# Журнал изменений рекордера",
        "",
        "Версии рекордера прохода ведутся отдельно от продукта: теги `sim-recorder/vX.Y.Z`. Файл пишет",
        "`changelog.py`, руками его не правят.",
    ]
    for release in items:
        if not notes:
            lines += ["", "## %s (%s)" % (release.version, release.date)]
        grouped: Dict[str, List[str]] = {kind: [] for kind, _ in GROUPS}
        for commit in release.commits:
            parsed = parse_subject(commit.subject)
            if parsed is None or parsed[0] not in grouped:
                continue
            short = commit.sha[:8]
            ref = "[`%s`](%s/commit/%s)" % (short, repo_url, commit.sha) if repo_url else "`%s`" % short
            grouped[parsed[0]].append("- %s (%s) %s" % (parsed[2], commit.date, ref))
        if not any(grouped.values()):
            lines += ["", "Изменений в коде и документах рекордера нет."]
        for kind, title in GROUPS:
            if grouped[kind]:
                lines += ["", "### " + title, ""] + grouped[kind]
    return "\n".join(lines[1:] if notes else lines) + "\n"


def repo_url(git: Git) -> Optional[str]:
    """The GitHub address of ``origin`` for commit links, or ``None``."""
    try:
        url = git(["remote", "get-url", "origin"]).strip()
    except subprocess.CalledProcessError:
        return None
    match = re.match(r"^(?:https://github\.com/|git@github\.com:)(?P<path>[^/]+/[^/]+?)(?:\.git)?/?$", url)
    return "https://github.com/" + match.group("path") if match else None


def main(argv: Optional[Iterable[str]] = None) -> int:
    """Write the change log, or print it."""
    parser = argparse.ArgumentParser(description="Журнал изменений рекордера прохода")
    parser.add_argument("--next", help="версия X.Y.Z из коммитов после последнего тега, для предпросмотра")
    parser.add_argument("--print", action="store_true", help="вывести журнал, а не записать в CHANGELOG.md")
    parser.add_argument("--notes", help="вывести только раздел версии X.Y.Z, для текста релиза")
    args = parser.parse_args(None if argv is None else list(argv))
    for value in (args.next, args.notes):
        if value and not re.fullmatch(r"\d+\.\d+\.\d+", value):
            parser.error("версия должна быть вида X.Y.Z")
    items = releases(run_git, args.next)
    if args.notes:
        chosen = [r for r in items if r.version == args.notes]
        if not chosen:
            parser.error("нет тега %s%s" % (TAG_PREFIX, args.notes))
        sys.stdout.write(render(chosen, repo_url(run_git), notes=True))
        return 0
    text = render(items, repo_url(run_git))
    if args.print:
        sys.stdout.write(text)
        return 0
    with open(TARGET, "w", encoding="utf-8", newline="\n") as stream:
        stream.write(text)
    print(TARGET)
    return 0


if __name__ == "__main__":
    sys.exit(main())
