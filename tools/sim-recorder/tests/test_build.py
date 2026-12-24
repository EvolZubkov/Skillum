"""Tests of the delivery build (``build.py``) that need no network and no embeddable.

Module: tests.test_build
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
import zipfile

import build


class NameTest(unittest.TestCase):
    def test_only_the_windows_archive_carries_the_version(self) -> None:
        self.assertEqual(build.win_zip_name("0.2.0"), "skillum-recorder-win-0.2.0.zip")
        self.assertRegex(build.win_zip_name(), r"^skillum-recorder-win-\d+\.\d+\.\d+\.zip$")


class PyzTest(unittest.TestCase):
    def test_pyz_holds_sources_only_and_runs(self) -> None:
        with tempfile.TemporaryDirectory() as out:
            pyz = build.build_pyz(out)
            with open(pyz, "rb") as stream:
                self.assertTrue(stream.read(64).startswith(b"#!/usr/bin/env python3\n"))
            names = zipfile.ZipFile(pyz).namelist()
            self.assertIn("__main__.py", names)
            self.assertIn("skillum_recorder/cli.py", names)
            self.assertIn("skillum_recorder/backends/x11ui.py", names)
            files = [n for n in names if not n.endswith("/")]
            self.assertFalse([n for n in files if "__pycache__" in n or not n.endswith(".py")])
            self.assertEqual(os.listdir(out), ["recorder.pyz"])
            env = dict(os.environ, PYTHONIOENCODING="utf-8")
            result = subprocess.run([sys.executable, pyz, "--help"], capture_output=True, text=True, encoding="utf-8",
                                    env=env)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn("--no-gui", result.stdout)

    def test_desktop_launcher_finds_the_pyz_beside_itself(self) -> None:
        with tempfile.TemporaryDirectory() as out:
            with open(build.write_desktop(out), encoding="utf-8") as stream:
                text = stream.read()
        exec_line = [line for line in text.splitlines() if line.startswith("Exec=")][0]
        self.assertTrue(exec_line.endswith(" sh %k"))
        self.assertIn("recorder.pyz", exec_line)
        self.assertIn("Terminal=false", text)


class TrimTest(unittest.TestCase):
    def test_module_of_entries(self) -> None:
        self.assertEqual(build.module_of("os.pyc"), "os")
        self.assertEqual(build.module_of("json/__init__.pyc"), "json")
        self.assertEqual(build.module_of("json/decoder.pyc"), "json.decoder")
        self.assertIsNone(build.module_of("pydoc_data/topics.txt"))

    def test_trim_keeps_packages_of_needed_modules_and_encodings(self) -> None:
        with tempfile.TemporaryDirectory() as work:
            source, target = os.path.join(work, "src.zip"), os.path.join(work, "dst.zip")
            with zipfile.ZipFile(source, "w") as archive:
                for name in ("os.pyc", "json/__init__.pyc", "json/tool.pyc", "email/__init__.pyc",
                             "encodings/cp1251.pyc", "_hashlib.pyc", "asyncio/base.pyc"):
                    archive.writestr(name, b"x")
            kept, total = build.trim_stdlib(source, target, {"os", "json.decoder", "_hashlib"})
            names = sorted(zipfile.ZipFile(target).namelist())
        self.assertEqual((kept, total), (4, 7))
        self.assertEqual(names, ["encodings/cp1251.pyc", "json/__init__.pyc", "json/tool.pyc", "os.pyc"])

    def test_named_imports_are_stdlib_names_and_include_lazy_ones(self) -> None:
        names = build.named_imports()
        self.assertIn("ctypes", names)
        self.assertIn("zlib", names)
        self.assertFalse([n for n in names if n.startswith(build.PACKAGE)])
        self.assertNotIn("__future__", names)

    def test_linux_modules_are_not_imported_by_the_windows_runtime(self) -> None:
        modules = build.recorder_modules()
        self.assertIn("skillum_recorder.backends.win32", modules)
        self.assertNotIn("skillum_recorder.backends.x11ui", modules)

    @unittest.skipUnless(sys.platform == "win32", "PE files are read on Windows")
    def test_pe_imports_of_python(self) -> None:
        names = [n.lower() for n in build.pe_imports(sys.executable)]
        self.assertIn("python%d%d.dll" % sys.version_info[:2], names)


if __name__ == "__main__":
    unittest.main()
