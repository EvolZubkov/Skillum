"""Build the recorder's delivery into ``out/sim-recorder/``.

What is built (spec ``docs/specs/sim-scenario/recorder.md``, section 3):

- ``recorder.pyz`` — a ``zipapp`` of ``skillum_recorder`` sources, runs on any Python 3.9+;
- ``skillum-recorder.desktop`` — the Linux launcher, put next to ``recorder.pyz``;
- ``skillum-recorder-win-X.Y.Z.zip`` — the Windows delivery without an installed Python:
  the official embeddable Python (amd64), trimmed, plus ``recorder.pyz`` and ``record.cmd``.
  Only this file carries the recorder's version in its name: the Linux launcher looks for
  ``recorder.pyz`` by that exact name;
- ``manifest.json`` — what the platform hands out (plan of the recording import, decision 9): the
  recorder's version, the recording format it writes and, for every file built, its kind, size and
  SHA-256. At a release the files and the manifest go to ``server/assets/sim-recorder/`` as they are:
  ``--publish`` copies them there and removes the files of the previous release.

The embeddable runtime comes from the Python Install Manager (``py install --target``),
which checks the signature of the python.org index; it is cached in
``out/sim-recorder/cache/``. ``--embed <folder>`` takes an already extracted one instead.

Trimming keeps what the recorder imports, not a hand-written list. The runtime itself
imports every module of the package and every module the package names in an import
statement, lazy ones inside functions included, and reports ``sys.modules``. A static walk
of the standard library (``modulefinder``) is not used: it follows imports under
``if __name__ == "__main__"`` and drags in doctest, pdb and asyncio. Whole top-level
packages are kept when any module of them is needed, ``encodings`` always, because codecs
are looked up by name at run time. DLLs stay when a kept binary imports them (PE import
tables). ``SPEC_DROP`` are modules the spec removes although the standard library imports
them when present (``hashlib`` falls back to the built-in SHA-256 without OpenSSL).

After trimming the runtime imports every module of the recorder again, from the trimmed
files, and the build fails if any import fails.

Usage::

    python tools/sim-recorder/build.py            # npm run sim:recorder:build
    python tools/sim-recorder/build.py --no-win   # recorder.pyz and the launcher only
    python tools/sim-recorder/build.py --publish  # and put the release into server/assets/sim-recorder/

Module: build
"""

from __future__ import annotations

import argparse
import ast
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import zipapp
import zipfile
from typing import Dict, Iterable, List, Optional, Set, Tuple

from skillum_recorder import FORMAT_ID, FORMAT_VERSION, __version__
from skillum_recorder.shortcut import desktop_text

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
PACKAGE = "skillum_recorder"
OUT = os.path.join(REPO, "out", "sim-recorder")

#: Where the platform serves the recorder from (``server/services/sim-recorder.ts``).
ASSETS = os.path.join(REPO, "server", "assets", "sim-recorder")

#: The manifest of a build, written last: the platform reads it to list the files.
MANIFEST = "manifest.json"

#: The runtime tag of the Python Install Manager: the latest stable embeddable, amd64.
EMBED_TAG = "PythonEmbed\\3.15-64"

#: Packages kept whole whatever the imports say: codecs are found by name at run time.
ALWAYS_PACKAGES = {"encodings"}

#: Removed although present in ``sys.modules`` (spec, section 3): optional for the stdlib.
SPEC_DROP = {"_hashlib", "_ssl", "_sqlite3", "_decimal", "_lzma", "_bz2", "_msi", "_zstd"}

#: Recorder modules that only load on Linux: not imported by the Windows runtime.
LINUX_ONLY = ("x11", "x11ui", "x11rules", "xlib")

#: Run by the embeddable itself: argv = package folder, then module names to import.
#: Python 3.15 defers ``lazy import`` statements (PEP 810) until a name is used; the probe
#: resolves every one of them (``sys.lazy_modules``) until no new module appears, so a
#: deferred import that the recorder reaches later is kept too.
PROBE = """import sys
sys.path.insert(0, sys.argv[1])
failed = []
for name in sys.argv[2:]:
    try:
        __import__(name)
    except Exception as error:
        failed.append('%s: %s' % (name, error))
tried = set()
while True:
    pending = set(getattr(sys, 'lazy_modules', ())) - tried
    if not pending:
        break
    for name in pending:
        tried.add(name)
        for module in (name, name.rpartition('.')[0]):
            try:
                __import__(module)
                break
            except Exception:
                pass
print(' '.join(sorted(sys.modules)))
print('|'.join(failed))
"""

#: Top-level files of the embeddable that always stay (besides DLLs their binaries need).
KEEP_FILES = ("python.exe", "pythonw.exe", "LICENSE.txt")

PYZ_MAIN = """import sys
from skillum_recorder.__main__ import run
sys.exit(run())
"""

#: ``start`` returns at once, so the console window of ``cmd`` closes before recording.
RECORD_CMD = '@start "" "%~dp0pythonw.exe" "%~dp0recorder.pyz" %*\r\n'

#: ``%k`` is the path of the launcher itself: ``recorder.pyz`` is looked up beside it, and
#: the first run writes its absolute path into the launcher (``skillum_recorder.shortcut``).
DESKTOP = desktop_text()


# -- recorder.pyz ------------------------------------------------------------------------------


def package_files() -> List[Tuple[str, str]]:
    """Return ``(source path, archive name)`` of every source file of the package."""
    found = []
    root = os.path.join(HERE, PACKAGE)
    for folder, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if d != "__pycache__")
        for name in sorted(files):
            if name.endswith(".py"):
                path = os.path.join(folder, name)
                found.append((path, os.path.relpath(path, HERE).replace(os.sep, "/")))
    return found


def build_pyz(out_dir: str) -> str:
    """Write ``recorder.pyz``; return its path."""
    stage = os.path.join(out_dir, "stage-pyz")
    shutil.rmtree(stage, ignore_errors=True)
    for path, name in package_files():
        target = os.path.join(stage, *name.split("/"))
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copyfile(path, target)
    with open(os.path.join(stage, "__main__.py"), "w", encoding="utf-8", newline="\n") as stream:
        stream.write(PYZ_MAIN)
    pyz = os.path.join(out_dir, "recorder.pyz")
    zipapp.create_archive(stage, pyz, interpreter="/usr/bin/env python3", compressed=True)
    shutil.rmtree(stage)
    return pyz


def write_desktop(out_dir: str) -> str:
    """Write the Linux launcher; return its path."""
    path = os.path.join(out_dir, "skillum-recorder.desktop")
    with open(path, "w", encoding="utf-8", newline="\n") as stream:
        stream.write(DESKTOP)
    os.chmod(path, 0o755)
    return path


# -- the embeddable runtime -------------------------------------------------------------------


def fetch_embed(cache: str) -> str:
    """Extract the embeddable runtime into the cache once; return its folder."""
    target = os.path.join(cache, "embed-amd64")
    if os.path.isfile(os.path.join(target, "python.exe")):
        return target
    py = shutil.which("py")
    if not py:
        raise SystemExit("Нет Python Install Manager (py): укажите распакованный embeddable через --embed.")
    shutil.rmtree(target, ignore_errors=True)
    subprocess.run([py, "install", "--yes", "--target=" + target, EMBED_TAG], check=True)
    return target


def embed_version(embed: str) -> Tuple[int, int]:
    """Return the ``(major, minor)`` of an embeddable from its ``pythonXY.zip``."""
    for name in os.listdir(embed):
        match = re.fullmatch(r"python(\d)(\d+)\.zip", name)
        if match:
            return int(match.group(1)), int(match.group(2))
    raise SystemExit("В %s нет pythonXY.zip: это не embeddable Python." % embed)


def recorder_modules() -> List[str]:
    """Return the dotted names of the package modules the Windows runtime loads."""
    names = []
    for _, name in package_files():
        module = name[: -len(".py")].replace("/", ".")
        module = module[: -len(".__init__")] if module.endswith(".__init__") else module
        if module.rsplit(".", 1)[-1] not in LINUX_ONLY:
            names.append(module)
    return names


def named_imports() -> Set[str]:
    """Return every absolute module name the package's import statements name, lazy ones too."""
    names: Set[str] = set()
    for path, _ in package_files():
        if os.path.basename(path)[:-3] in LINUX_ONLY:
            continue
        with open(path, encoding="utf-8") as stream:
            tree = ast.parse(stream.read(), path)
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names.update(alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                names.add(node.module)
                names.update("%s.%s" % (node.module, alias.name) for alias in node.names)
    return {n for n in names if not n.startswith(PACKAGE) and n != "__future__"}


def probe(embed: str, package_dir: str, names: Iterable[str]) -> Tuple[Set[str], List[str]]:
    """Import ``names`` with the runtime in ``embed``; return ``sys.modules`` and failures."""
    result = subprocess.run([os.path.join(embed, "python.exe"), "-c", PROBE, package_dir] + sorted(names),
                            capture_output=True, text=True, check=True)
    lines = result.stdout.splitlines() + ["", ""]
    return set(lines[0].split()), [f for f in lines[1].split("|") if f]


def needed_modules(embed: str) -> Set[str]:
    """Return the standard-library modules the recorder loads on the runtime in ``embed``."""
    modules, _ = probe(embed, HERE, recorder_modules() + sorted(named_imports()))
    return {n for n in modules if not n.startswith(PACKAGE)} - SPEC_DROP


def pe_imports(path: str) -> List[str]:
    """Return the DLL names a PE file imports, normal and delay-loaded."""
    with open(path, "rb") as stream:
        data = stream.read()
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    if data[pe : pe + 4] != b"PE\0\0":
        return []
    sections, optional_size = struct.unpack_from("<2xH12xH", data, pe + 4)
    optional = pe + 24
    magic = struct.unpack_from("<H", data, optional)[0]
    directories = optional + (112 if magic == 0x20B else 96)
    table = optional + optional_size
    spans = [struct.unpack_from("<8xIIII", data, table + 40 * i) for i in range(sections)]

    def offset(rva: int) -> Optional[int]:
        for size, address, raw_size, raw in spans:
            if address <= rva < address + max(size, raw_size):
                return raw + rva - address
        return None

    def name_at(rva: int) -> str:
        start = offset(rva)
        if start is None:
            return ""
        return data[start : data.index(b"\0", start)].decode("ascii", "replace")

    names = []
    for index, entry_size, name_field in ((1, 20, 12), (13, 32, 4)):
        rva = struct.unpack_from("<I", data, directories + 8 * index)[0]
        start = offset(rva) if rva else None
        while start is not None and start + entry_size <= len(data):
            name_rva = struct.unpack_from("<I", data, start + name_field)[0]
            if not name_rva:
                break
            names.append(name_at(name_rva))
            start += entry_size
    return names


def module_of(entry: str) -> Optional[str]:
    """Return the module an entry of ``pythonXY.zip`` holds, or None for data files."""
    if not entry.endswith((".pyc", ".py")):
        return None
    module = entry.rsplit(".", 1)[0].replace("/", ".")
    return module[: -len(".__init__")] if module.endswith(".__init__") else module


def trim_stdlib(source: str, target: str, keep: Set[str]) -> Tuple[int, int]:
    """Copy the entries of ``pythonXY.zip`` whose top-level package is kept; return counts."""
    tops = ({name.split(".")[0] for name in keep} | ALWAYS_PACKAGES) - SPEC_DROP
    kept = total = 0
    with zipfile.ZipFile(source) as src, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as dst:
        for info in src.infolist():
            total += 1
            top = info.filename.split("/")[0]
            module = module_of(info.filename)
            top = module.split(".")[0] if module else top
            if top in tops:
                dst.writestr(info, src.read(info))
                kept += 1
    return kept, total


def build_runtime(embed: str, out_dir: str, keep: Set[str]) -> Dict[str, object]:
    """Copy the trimmed runtime into ``out_dir``; return what was kept and dropped."""
    major, minor = embed_version(embed)
    stem = "python%d%d" % (major, minor)
    os.makedirs(out_dir, exist_ok=True)
    files = set(os.listdir(embed))
    pyds = {name for name in files if name.endswith(".pyd") and name[:-4] in keep - SPEC_DROP}
    binaries = set(KEEP_FILES) | {stem + ".dll", stem + "._pth"} | pyds
    queue = [name for name in binaries if name.endswith((".exe", ".dll", ".pyd"))]
    lowered = {name.lower(): name for name in files}
    while queue:
        for dll in pe_imports(os.path.join(embed, queue.pop())):
            local = lowered.get(dll.lower())
            if local and local not in binaries:
                binaries.add(local)
                queue.append(local)
    for name in sorted(binaries):
        shutil.copyfile(os.path.join(embed, name), os.path.join(out_dir, name))
    kept, total = trim_stdlib(os.path.join(embed, stem + ".zip"), os.path.join(out_dir, stem + ".zip"), keep)
    dropped = sorted(files - binaries - {stem + ".zip"})
    return {"version": "%d.%d" % (major, minor), "files": sorted(binaries), "dropped": dropped,
            "stdlib": (kept, total)}


def write_win_zip(folder: str, path: str) -> None:
    """Pack the delivery folder under ``skillum-recorder/`` in the archive."""
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name in sorted(os.listdir(folder)):
            archive.write(os.path.join(folder, name), "skillum-recorder/" + name)


def folder_size(folder: str) -> int:
    return sum(os.path.getsize(os.path.join(folder, n)) for n in os.listdir(folder))


def kb(size: int) -> str:
    return "%.0f КБ" % (size / 1024.0) if size < 1024 * 1024 else "%.2f МБ" % (size / 1048576.0)


# -- main -------------------------------------------------------------------------------------


def win_zip_name(version: str = __version__) -> str:
    """The file name of the Windows delivery: ``skillum-recorder-win-X.Y.Z.zip``."""
    return "skillum-recorder-win-%s.zip" % version


#: The kinds of the delivered files, in the order the platform lists them.
FILE_KINDS = ("windows", "pyz", "desktop")


def file_kind(name: str) -> Optional[str]:
    """The kind of a delivered file by its name, or ``None`` for anything else in the build folder."""
    if re.fullmatch(r"skillum-recorder-win-\d+\.\d+\.\d+\.zip", name):
        return "windows"
    return {"recorder.pyz": "pyz", "skillum-recorder.desktop": "desktop"}.get(name)


def sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as stream:
        for chunk in iter(lambda: stream.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_manifest(out_dir: str, version: str = __version__) -> str:
    """Describe the delivered files of ``out_dir`` in ``manifest.json``; return its path."""
    files = []
    for name in os.listdir(out_dir):
        kind = file_kind(name)
        path = os.path.join(out_dir, name)
        if kind and os.path.isfile(path):
            files.append({"name": name, "kind": kind, "size": os.path.getsize(path), "sha256": sha256(path)})
    files.sort(key=lambda f: (FILE_KINDS.index(f["kind"]), f["name"]))
    manifest = {"recorder": version, "format": {"id": FORMAT_ID, "version": FORMAT_VERSION}, "files": files}
    path = os.path.join(out_dir, MANIFEST)
    with open(path, "w", encoding="utf-8", newline="\n") as stream:
        json.dump(manifest, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
    return path


def publish(out_dir: str, target: str = ASSETS) -> List[str]:
    """Put the release described by the manifest of ``out_dir`` into ``target``; return the copied names.

    Every delivered file and the manifest of an earlier release are removed from ``target`` first, so the
    platform never lists an archive of another version; anything else there (``.gitkeep``) stays. The
    manifest is copied last: a server that reads the folder meanwhile sees either no manifest or a full one.
    """
    with open(os.path.join(out_dir, MANIFEST), encoding="utf-8") as stream:
        names = [f["name"] for f in json.load(stream)["files"]]
    missing = [n for n in names if not os.path.isfile(os.path.join(out_dir, n))]
    if missing:
        raise SystemExit("В %s нет файлов из манифеста: %s" % (out_dir, ", ".join(missing)))
    os.makedirs(target, exist_ok=True)
    for old in os.listdir(target):
        if file_kind(old) or old == MANIFEST:
            os.remove(os.path.join(target, old))
    for name in names + [MANIFEST]:
        shutil.copyfile(os.path.join(out_dir, name), os.path.join(target, name))
    return names + [MANIFEST]


def main(argv: Optional[Iterable[str]] = None) -> int:
    """Build the delivery and print what was built and how large it is."""
    parser = argparse.ArgumentParser(description="Сборка поставки рекордера прохода")
    parser.add_argument("--out", default=OUT, help="папка сборки (по умолчанию out/sim-recorder)")
    parser.add_argument("--embed", help="распакованный embeddable Python вместо скачивания")
    parser.add_argument("--no-win", action="store_true", help="без поставки для Windows")
    parser.add_argument("--publish", action="store_true",
                        help="положить выпуск в server/assets/sim-recorder/, убрав файлы прежнего")
    args = parser.parse_args(None if argv is None else list(argv))
    os.makedirs(args.out, exist_ok=True)
    pyz = build_pyz(args.out)
    desktop = write_desktop(args.out)
    print("%s  %s" % (pyz, kb(os.path.getsize(pyz))))
    print(desktop)
    if args.no_win:
        for old in os.listdir(args.out):  # a manifest must not name an archive of an earlier build
            if file_kind(old) == "windows":
                os.remove(os.path.join(args.out, old))
        print(write_manifest(args.out))
        return finish(args)
    embed = args.embed or fetch_embed(os.path.join(args.out, "cache"))
    keep = needed_modules(embed)
    runtime = os.path.join(args.out, "skillum-recorder-win")
    shutil.rmtree(runtime, ignore_errors=True)
    report = build_runtime(embed, runtime, keep)
    shutil.copyfile(pyz, os.path.join(runtime, "recorder.pyz"))
    with open(os.path.join(runtime, "record.cmd"), "w", encoding="ascii", newline="") as stream:
        stream.write(RECORD_CMD)
    for old in os.listdir(args.out):  # an archive of another version must not be uploaded by mistake
        if re.fullmatch(r"skillum-recorder-win(-\d+\.\d+\.\d+)?\.zip", old):
            os.remove(os.path.join(args.out, old))
    archive = os.path.join(args.out, win_zip_name())
    _, failed = probe(runtime, HERE, recorder_modules())
    if failed:
        raise SystemExit("Урезанная среда не импортирует модули рекордера:\n" + "\n".join(failed))
    write_win_zip(runtime, archive)
    kept, total = report["stdlib"]
    print("Python %s embeddable: %s" % (report["version"], embed))
    print("  оставлено: %s" % ", ".join(report["files"]))
    print("  удалено: %s" % ", ".join(report["dropped"]))
    print("  стандартная библиотека: %d из %d файлов" % (kept, total))
    print("  без урезания: %s" % kb(folder_size(embed)))
    print("%s  %s, после распаковки %s" % (archive, kb(os.path.getsize(archive)), kb(folder_size(runtime))))
    print(write_manifest(args.out))
    return finish(args)


def finish(args: argparse.Namespace) -> int:
    """Publish the build when asked to; return the exit code."""
    if args.publish:
        if args.no_win:
            raise SystemExit("Выпуск без поставки для Windows не публикуется: уберите --no-win.")
        for name in publish(args.out):
            print("-> %s" % os.path.join(ASSETS, name))
    return 0


if __name__ == "__main__":
    sys.exit(main())
