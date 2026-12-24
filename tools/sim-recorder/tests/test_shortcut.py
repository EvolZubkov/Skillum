"""Tests of the Linux launcher: its ``Exec`` value as a desktop reads it, and the folder it remembers.

Module: tests.test_shortcut
"""

from __future__ import annotations

import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from typing import List

from skillum_recorder import shortcut


def parse_exec(line: str, launcher: str) -> List[str]:
    """Split an ``Exec=`` line the way the Desktop Entry Specification reads it."""
    value = line[len("Exec="):]
    # The string-value layer: a doubled backslash is one.
    text, i = "", 0
    while i < len(value):
        if value[i] == "\\" and i + 1 < len(value):
            text += {"\\": "\\", "s": " ", "n": "\n", "t": "\t", "r": "\r"}.get(value[i + 1], "\\" + value[i + 1])
            i += 2
        else:
            text += value[i]
            i += 1
    args, current, quoted, has, i = [], "", False, False, 0
    while i < len(text):
        c = text[i]
        if quoted:
            if c == "\\" and i + 1 < len(text) and text[i + 1] in '"`$\\':
                current += text[i + 1]
                i += 2
                continue
            if c == '"':
                quoted = False
            else:
                current += c
        elif c == '"':
            quoted, has = True, True
        elif c == " ":
            if current or has:
                args.append(current)
            current, has = "", False
        else:
            current += c
        i += 1
    if current or has:
        args.append(current)
    return [launcher if a == "%k" else a.replace("%%", "%") for a in args]


class ExecTest(unittest.TestCase):
    def test_the_script_survives_both_layers(self) -> None:
        args = parse_exec(shortcut.exec_line(), "/home/a/x.desktop")
        self.assertEqual(args[:2], ["sh", "-c"])
        self.assertEqual(args[3:], ["sh", "/home/a/x.desktop"])
        self.assertIn('f="$(dirname "$1")/recorder.pyz";', args[2])
        self.assertIn('exec python3 "$f" --shortcut "$1"', args[2])

    def test_an_absolute_path_with_awkward_characters(self) -> None:
        line = shortcut.exec_line("'/home/a/Мои $файлы \"x\" 100%/recorder.pyz'")
        args = parse_exec(line, "/k")
        self.assertIn("f='/home/a/Мои $файлы \"x\" 100%/recorder.pyz';", args[2])


@unittest.skipUnless(sys.platform.startswith("linux") and shutil.which("sh"), "the launcher runs under sh")
class LauncherRunTest(unittest.TestCase):
    """Run the launcher's command with a stand-in ``recorder.pyz`` that writes its arguments."""

    def setUp(self) -> None:
        self.dir = tempfile.mkdtemp()
        self.folder = os.path.join(self.dir, "поставка с пробелом")
        os.makedirs(self.folder)
        self.pyz = os.path.join(self.folder, "recorder.pyz")
        self.log = os.path.join(self.dir, "argv.txt")
        with open(self.pyz, "w", encoding="utf-8") as stream:
            stream.write("import sys\nopen(%r, 'w').write(' | '.join(sys.argv))\n" % self.log)
        self.launcher = os.path.join(self.folder, shortcut.DESKTOP_NAME)
        with open(self.launcher, "w", encoding="utf-8") as stream:
            stream.write(shortcut.desktop_text())
        os.chmod(self.launcher, 0o755)

    def tearDown(self) -> None:
        shutil.rmtree(self.dir, ignore_errors=True)

    def launch(self, launcher: str) -> None:
        with open(launcher, encoding="utf-8") as stream:
            line = [x for x in stream.read().splitlines() if x.startswith("Exec=")][0]
        env = dict(os.environ, PATH="/usr/bin:/bin")  # no kdialog in the test image either
        subprocess.run(parse_exec(line, launcher), env=env, check=False, timeout=30,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def test_beside_then_remembered_then_copied(self) -> None:
        self.launch(self.launcher)
        with open(self.log, encoding="utf-8") as stream:
            self.assertEqual(stream.read(), "%s | --shortcut | %s" % (self.pyz, self.launcher))
        # The stand-in does not run the recorder: remember the folder as the recorder would.
        self.assertIsNotNone(shortcut.remember_folder(self.launcher, self.pyz))
        self.assertIsNone(shortcut.remember_folder(self.launcher, self.pyz))  # already there
        self.assertTrue(os.stat(self.launcher).st_mode & stat.S_IXUSR)
        desktop = os.path.join(self.dir, "Рабочий стол")
        os.makedirs(desktop)
        copy = shutil.copy(self.launcher, desktop)
        os.remove(self.log)
        self.launch(copy)
        with open(self.log, encoding="utf-8") as stream:
            self.assertEqual(stream.read(), "%s | --shortcut | %s" % (self.pyz, copy))

    def test_a_copy_without_the_pyz_does_not_run_python(self) -> None:
        desktop = os.path.join(self.dir, "Рабочий стол")
        os.makedirs(desktop)
        self.launch(shutil.copy(self.launcher, desktop))
        self.assertFalse(os.path.exists(self.log))


class RememberTest(unittest.TestCase):
    def test_a_launcher_that_cannot_be_read(self) -> None:
        self.assertIsNone(shortcut.remember_folder(os.path.join(tempfile.gettempdir(), "нет-такого.desktop"), "/r.pyz"))


if __name__ == "__main__":
    unittest.main()
