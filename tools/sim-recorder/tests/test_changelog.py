"""Tests of the recorder's change log script with a stand-in for ``git``.

Module: tests.test_changelog
"""

from __future__ import annotations

import unittest
from typing import Dict, List, Sequence

import changelog


class FakeGit:
    """Answers the few ``git`` calls the script makes."""

    def __init__(self, tag_list: List[str], logs: Dict[str, List[str]], dates: Dict[str, str]) -> None:
        self.tag_list = tag_list
        self.logs = logs
        self.dates = dates
        self.calls: List[Sequence[str]] = []

    def __call__(self, args: Sequence[str]) -> str:
        self.calls.append(list(args))
        if args[0] == "tag":
            return "\n".join(self.tag_list) + "\n"
        if args[:2] == ["log", "-1"]:
            return self.dates[args[-1]] + "\n"
        if args[0] == "log":
            span = args[3]
            return "".join(line + "\n" for line in self.logs.get(span, []))
        raise AssertionError(args)


def line(sha: str, date: str, subject: str) -> str:
    return "%s\t%s\t%s" % (sha * 40, date, subject)


class ChangelogTest(unittest.TestCase):
    def test_subjects(self) -> None:
        self.assertEqual(changelog.parse_subject("fix(sim-recorder): панель у края"),
                         ("fix", "sim-recorder", "панель у края"))
        self.assertEqual(changelog.parse_subject("feat!: новый формат"), ("feat", "", "несовместимо: новый формат"))
        self.assertIsNone(changelog.parse_subject("Merge branch 'sim-recorder'"))

    def test_releases_between_tags_and_the_next_one(self) -> None:
        git = FakeGit(
            ["sim-recorder/v0.10.0", "sim-recorder/v0.2.0", "sim-recorder/vbad", "v2.73.0"],
            {
                "sim-recorder/v0.2.0": [line("a", "2026-12-24", "feat(sim-recorder): Wayland"),
                                        line("b", "2026-12-23", "chore(sim-recorder): журнал")],
                "sim-recorder/v0.2.0..sim-recorder/v0.10.0": [line("c", "2026-12-30", "fix(sim-recorder): Esc")],
                "sim-recorder/v0.10.0..HEAD": [],
            },
            {"sim-recorder/v0.2.0": "2026-12-24", "sim-recorder/v0.10.0": "2026-12-30"},
        )
        items = changelog.releases(git, "0.11.0", today="2027-01-05")
        self.assertEqual([r.version for r in items], ["0.11.0", "0.10.0", "0.2.0"])  # numeric order, newest first
        log_calls = [c for c in git.calls if c[0] == "log" and c[1] != "-1"]
        self.assertIn("tools/sim-recorder", log_calls[0])
        text = changelog.render(items, "https://github.com/o/r")
        self.assertIn("## 0.11.0 (2027-01-05)\n\nИзменений в коде и документах рекордера нет.", text)
        self.assertIn("## 0.10.0 (2026-12-30)\n\n### Fixes\n\n- Esc (2026-12-30) [`cccccccc`](https://github.com/o/r/commit/"
                      + "c" * 40 + ")", text)
        self.assertIn("### Features\n\n- Wayland (2026-12-24)", text)
        self.assertNotIn("журнал (", text)  # chore commits stay out
        self.assertTrue(text.endswith("\n") and not text.endswith("\n\n"))
        notes = changelog.render(items[1:2], None, notes=True)
        self.assertTrue(notes.startswith("### Fixes\n\n- Esc (2026-12-30) `cccccccc`"))
        self.assertNotIn("##  ", notes)
        self.assertNotIn("Журнал", notes)

    def test_repo_url(self) -> None:
        for url in ("https://github.com/o/r.git", "git@github.com:o/r.git", "https://github.com/o/r"):
            self.assertEqual(changelog.repo_url(lambda args, url=url: url + "\n"), "https://github.com/o/r")
        self.assertIsNone(changelog.repo_url(lambda args: "https://example.org/o/r.git\n"))


if __name__ == "__main__":
    unittest.main()
