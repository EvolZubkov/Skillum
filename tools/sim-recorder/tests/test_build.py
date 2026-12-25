"""Tests of the delivery build (``build.py``) that need no network and no embeddable.

Module: tests.test_build
"""

from __future__ import annotations

import hashlib
import json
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


class ManifestTest(unittest.TestCase):
    def test_manifest_names_the_delivered_files_with_size_and_digest(self) -> None:
        with tempfile.TemporaryDirectory() as out:
            build.build_pyz(out)
            build.write_desktop(out)
            with open(os.path.join(out, build.win_zip_name("0.3.0")), "wb") as stream:
                stream.write(b"zip")
            os.makedirs(os.path.join(out, "cache"))
            with open(os.path.join(out, "notes.txt"), "w", encoding="utf-8") as stream:
                stream.write("not delivered")
            with open(build.write_manifest(out, "0.3.0"), encoding="utf-8") as stream:
                manifest = json.load(stream)
        self.assertEqual(manifest["recorder"], "0.3.0")
        self.assertEqual(manifest["format"], {"id": "skillum.sim-recording", "version": 1})
        self.assertEqual([(f["name"], f["kind"]) for f in manifest["files"]], [
            ("skillum-recorder-win-0.3.0.zip", "windows"),
            ("recorder.pyz", "pyz"),
            ("skillum-recorder.desktop", "desktop"),
        ])
        win = manifest["files"][0]
        self.assertEqual((win["size"], win["sha256"]), (3, hashlib.sha256(b"zip").hexdigest()))

    def test_publish_replaces_the_previous_release(self) -> None:
        with tempfile.TemporaryDirectory() as out, tempfile.TemporaryDirectory() as target:
            build.write_desktop(out)
            with open(os.path.join(out, build.win_zip_name("1.0.0")), "wb") as stream:
                stream.write(b"new")
            build.write_manifest(out, "1.0.0")
            for name in (build.win_zip_name("0.2.0"), "recorder.pyz", build.MANIFEST, ".gitkeep"):
                with open(os.path.join(target, name), "wb") as stream:
                    stream.write(b"old")
            copied = build.publish(out, target)
            self.assertEqual(copied, ["skillum-recorder-win-1.0.0.zip", "skillum-recorder.desktop", "manifest.json"])
            self.assertEqual(sorted(os.listdir(target)), sorted(copied + [".gitkeep"]))
            with open(os.path.join(target, build.MANIFEST), encoding="utf-8") as stream:
                self.assertEqual(json.load(stream)["recorder"], "1.0.0")

    def test_publish_refuses_a_manifest_without_its_files(self) -> None:
        with tempfile.TemporaryDirectory() as out, tempfile.TemporaryDirectory() as target:
            with open(os.path.join(out, build.win_zip_name("1.0.0")), "wb") as stream:
                stream.write(b"zip")
            build.write_manifest(out, "1.0.0")
            os.remove(os.path.join(out, build.win_zip_name("1.0.0")))
            with self.assertRaises(SystemExit):
                build.publish(out, target)
            self.assertEqual(os.listdir(target), [])

    def test_file_kinds(self) -> None:
        self.assertEqual(build.file_kind("skillum-recorder-win-1.0.0.zip"), "windows")
        self.assertIsNone(build.file_kind("skillum-recorder-win.zip"))
        self.assertIsNone(build.file_kind("manifest.json"))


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
