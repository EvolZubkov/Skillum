"""Running a recording end to end: the terminal mode and the pieces the GUI reuses.

:func:`start_recording` prepares the working folder and the journal; :class:`Recorder`
polls the backend, feeds the session, dispatches input and hotkeys; :func:`run_terminal`
is the terminal mode (``--no-gui``): a status line, recorder hotkeys where the backend has
them, Enter in the terminal to finish.

Module: skillum_recorder.app
"""

from __future__ import annotations

import datetime as _dt
import os
import sys
import threading
from typing import Any, Callable, Dict, List, Optional, TextIO

from . import FORMAT_ID, FORMAT_VERSION, __version__, texts
from .backends.base import CLICK, HOTKEY, KEY_DOWN, KEY_UP, TARGET_CLOSED, WHEEL, Backend
from .bundle import BUNDLE_SUFFIX, WORKDIR_SUFFIX, BundleInfo, WorkDir, build_bundle, default_name, unique_base
from .journal import Recording
from .session import RecordingSession, SessionOptions


#: Terminal-mode line when the target window was closed.
TARGET_CLOSED_NOTICE = (
    "Окно ИС закрыто, запись на паузе. Наведите указатель на другое окно и нажмите Ctrl+Shift+Alt+T "
    "или Enter — закончить."
)
#: Terminal-mode line when "change target" found no window under the pointer.
NO_TARGET_NOTICE = "Под указателем нет окна, которое можно записывать."


def signal_names(options: SessionOptions, hotkeys: bool = True) -> List[str]:
    """Return ``signals`` of ``recording.json`` for the given options.

    Args:
        options: Signals and options.
        hotkeys: The backend has the recorder hotkeys (not on Wayland).
    """
    names = []
    if options.settle_ms:
        names.append("settle")
    if options.every_ms:
        names.append("timer")
    if options.clicks:
        names.append("click")
    if options.keys:
        names.append("key")
    if hotkeys:
        names.append("hotkey")
    return names


def start_recording(backend: Backend, options: SessionOptions, out_dir: str, name: Optional[str] = None) -> Recording:
    """Create the working folder and the journal of a new recording.

    Args:
        backend: The platform layer, for ``platform`` and ``capture``.
        options: Signals and options.
        out_dir: Folder of recordings; created when missing.
        name: Recording name without suffix; ``запись-<date>-<time>`` by default.

    Returns:
        The journal, its working folder already on disk.
    """
    os.makedirs(out_dir, exist_ok=True)
    base = unique_base(out_dir, name or default_name())
    # A missing title (Wayland) is left out; an unknown scale stays as null.
    capture = {k: v for k, v in backend.capture().items() if v is not None or k == "dpr"}
    capture["text"] = options.text
    meta: Dict[str, Any] = {
        "format": FORMAT_ID,
        "version": FORMAT_VERSION,
        "recorder": __version__,
        "createdAt": _dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "name": base,
        "platform": backend.platform(),
        "capture": capture,
        "signals": signal_names(options, getattr(backend, "has_hotkeys", True)),
    }
    return Recording(WorkDir(os.path.join(out_dir, base + WORKDIR_SUFFIX)), meta)


class Recorder:
    """Poll a backend into a session; the GUI and the terminal mode both drive it.

    Args:
        backend: The platform layer.
        session: The session to feed.
        on_hotkey: Called with the hotkey letter and its time after the recorder handled it.
        commands: Carry out the hotkeys here (the terminal mode). The interface passes
            ``False`` and carries them out itself through ``on_hotkey``: there "change
            target" opens the picker and "done" shows the saving state.
        ignore: Tells whether a screen point lies on a window of the recorder itself;
            clicks and scrolling there are not part of the walkthrough.
    """

    def __init__(
        self,
        backend: Backend,
        session: RecordingSession,
        on_hotkey: Optional[Callable[[str, int], None]] = None,
        commands: bool = True,
        ignore: Optional[Callable[[int, int], bool]] = None,
    ) -> None:
        self.backend = backend
        self.session = session
        self.on_hotkey = on_hotkey
        self.commands = commands
        self.ignore = ignore
        self.done = False
        self.target_closed = False
        #: Input up to this time belongs to the recorder's picker, not to the walkthrough.
        self.quiet_until = -1
        #: Lines for the terminal mode about what just happened, oldest first.
        self.notices: List[str] = []

    def step(self) -> None:
        """Capture one frame and dispatch the input that arrived meanwhile."""
        frame = self.backend.grab()
        if frame is not None:
            self.session.observe(frame)
        for event in self.backend.poll_input():
            self.dispatch(event)

    def dispatch(self, event: Any) -> None:
        """Route one input event to the session or to a recorder command."""
        s = self.session
        if event.kind in (CLICK, WHEEL) and self.ignore is not None and self.ignore(event.x, event.y):
            return
        if event.kind in (CLICK, WHEEL, KEY_DOWN, KEY_UP) and event.t <= self.quiet_until:
            return
        if event.kind == CLICK:
            s.click(event.t, event.x, event.y, event.button, event.double)
        elif event.kind == WHEEL:
            s.wheel(event.t, event.x, event.y, event.dx, event.dy)
        elif event.kind == KEY_DOWN:
            s.key_down(event.t, event.name, event.modifiers, event.char)
        elif event.kind == KEY_UP:
            s.key_up(event.t, event.name)
        elif event.kind == TARGET_CLOSED:
            s.pause(event.t)
            self.target_closed = True
            self.notices.append(TARGET_CLOSED_NOTICE)
        elif event.kind == HOTKEY and not self.commands:
            if self.on_hotkey:
                self.on_hotkey(event.name, event.t)
        elif event.kind == HOTKEY:
            if event.name == "S":
                s.mark(event.t)
            elif event.name == "P":
                (s.resume if s.paused else s.pause)(event.t)
            elif event.name == "D":
                self.done = True
            elif event.name == "T":
                self._retarget(event.t)
            if self.on_hotkey:
                self.on_hotkey(event.name, event.t)

    def _retarget(self, t: int) -> None:
        info = self.backend.retarget()
        if info is None:
            self.notices.append(NO_TARGET_NOTICE)
            return
        self.session.change_target(t, info["target"], info.get("title"))
        if self.target_closed:
            self.target_closed = False
            self.session.resume(t)
        self.notices.append("Новая цель: %s" % (info.get("title") or "без заголовка"))

    def bundle_path(self, out_dir: str) -> str:
        """Return the path the bundle of this recording is built at."""
        return os.path.join(out_dir, self.session.recording.meta["name"] + BUNDLE_SUFFIX)

    def finish(self, out_dir: str) -> BundleInfo:
        """End the session and build the bundle next to the working folder.

        Args:
            out_dir: Folder of recordings.

        Returns:
            Facts about the bundle.

        Raises:
            OSError: When the bundle cannot be written; the working folder stays.
        """
        self.session.finish(self.backend.now())
        return build_bundle(self.session.recording.workdir.path, self.bundle_path(out_dir))


def _stdin_waiter() -> threading.Event:
    pressed = threading.Event()

    def wait() -> None:
        try:
            sys.stdin.readline()
        except (OSError, ValueError):
            return
        pressed.set()

    threading.Thread(target=wait, daemon=True).start()
    return pressed


def run_terminal(
    backend: Backend,
    options: SessionOptions,
    out_dir: str,
    name: Optional[str] = None,
    poll_ms: int = 200,
    out: Optional[TextIO] = None,
    stop: Optional[threading.Event] = None,
) -> BundleInfo:
    """Record in the terminal mode until Enter, the "done" hotkey or the end of a script.

    Args:
        backend: The platform layer.
        options: Signals and options.
        out_dir: Folder of recordings.
        name: Recording name; the default name when ``None``.
        poll_ms: Polling period.
        out: Where the status line goes; the current ``sys.stdout`` by default.
        stop: Event that ends the recording; Enter on stdin by default.

    Returns:
        Facts about the built bundle.
    """
    out = out or sys.stdout
    recording = start_recording(backend, options, out_dir, name)
    session = RecordingSession(recording, options)
    recorder = Recorder(backend, session)
    stop = stop or _stdin_waiter()
    busy = backend.busy_hotkeys()
    if busy and not backend.hotkey_conflict():
        banner = texts.busy_banner(busy)
        out.write(banner["title"] + ". " + banner["desc"] + "\n")
    out.write("Идёт запись. Enter — закончить.\n")
    try:
        _loop(backend, recorder, session, recording, stop, poll_ms, out)
    except KeyboardInterrupt:
        pass  # Ctrl+C ends the recording like Enter; the frames are kept.
    out.write("\n" + texts.saving_line(recording.frame_count()) + "\n")
    info = recorder.finish(out_dir)
    out.write("Сохранено: %s\n" % info.path)
    return info


def _loop(backend: Backend, recorder: Recorder, session: RecordingSession, recording: Recording,
          stop: threading.Event, poll_ms: int, out: TextIO) -> None:
    shown = ""
    warned: List[str] = []
    while not (stop.is_set() or recorder.done or backend.finished()):
        recorder.step()
        # A warning is printed when its kind becomes active, not on every new affected frame.
        active = session.warnings()
        fresh = texts.warning_lines({k: v for k, v in active.items() if k not in warned})
        warned = list(active)
        for line in recorder.notices + fresh:
            out.write("\n" + line + "\n")
            shown = ""
        del recorder.notices[:]
        if getattr(backend, "films_terminal", False):
            # The terminal is in the frames: a ticking status line would be a change of the
            # screen, its frame a new count, and so on every couple of seconds.
            backend.wait(poll_ms)
            continue
        t = backend.now()
        status = "%s%s · %s" % (
            "Пауза " if session.paused else "Запись ",
            texts.clock(session.active_ms(t)),
            texts.frames_count(recording.frame_count()),
        )
        if status != shown:
            out.write("\r" + status)
            out.flush()
            shown = status
        backend.wait(poll_ms)
