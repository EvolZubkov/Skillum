"""The recorder with its interface: the picker, the floating panel and the recording frame.

:class:`Controller` joins :class:`skillum_recorder.ui_model.UiModel` (what is shown),
:class:`skillum_recorder.app.Recorder` (what is recorded) and a platform layer. It knows
nothing about windows: a :class:`Surface` draws the views it is given and reports the
author's actions back, so the same controller serves Windows (stage R4) and X11 (R5),
and the tests drive it with a surface that only remembers what it was told.

Module: skillum_recorder.gui
"""

from __future__ import annotations

import dataclasses
import errno
import os
import threading
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import texts
from .app import Recorder, start_recording
from .backends.base import HOTKEY, Backend
from .bundle import BundleInfo, build_bundle
from .session import RecordingSession, SessionOptions
from .ui_model import CLOSED, FAILED, PAUSED, PICK, RECORDING, SAVED, SAVING, Settings, UiModel

Rect = Tuple[int, int, int, int]

#: Windows error "the disk is full".
_ERROR_DISK_FULL = (39, 112)
#: Input this long after the picker closed is still the picker's: the input thread may
#: stamp the Esc or the click that closed it a little later than the picker saw it.
QUIET_GRACE_MS = 250


class Surface:
    """The windows of a platform: the controller calls these, every one must be overridden."""

    def show_picker(self, view: Dict[str, Any]) -> None:
        """Open the picker over a frozen screen (or update its bar when it is open)."""
        raise NotImplementedError

    def hide_picker(self) -> None:
        """Close the picker."""
        raise NotImplementedError

    def show_panel(self, view: Dict[str, Any], near: Optional[Rect]) -> None:
        """Show or update the floating panel.

        Args:
            view: ``UiModel.view`` of states 5-10.
            near: The frame of the recording: the panel goes to the top of its screen.
        """
        raise NotImplementedError

    def hide_panel(self) -> None:
        """Hide the panel."""
        raise NotImplementedError

    def show_frame(self, rect: Rect, screen: bool) -> None:
        """Show or move the dashed recording frame around a rectangle.

        Args:
            rect: The frame of the recording on the screen.
            screen: The target is a whole monitor: the frame is drawn inside its edge.
        """
        raise NotImplementedError

    def hide_frame(self) -> None:
        """Hide the recording frame."""
        raise NotImplementedError

    def own_rects(self) -> List[Rect]:
        """Return the screen rectangles of the recorder's visible windows."""
        raise NotImplementedError

    def crowded(self, rect: Rect, view: Dict[str, Any]) -> bool:
        """Tell whether no free place for the panel is left beside the target.

        Only a platform that cannot hide the panel from capture (X11) answers ``True``; the
        panel then collapses into the strip. The default is ``False``.

        Args:
            rect: The frame of the recording.
            view: The current view of the panel (its size is what must fit).
        """
        return False

    def reveal(self, path: str, select: bool) -> None:
        """Open a folder in the file manager, selecting the file when ``select``."""
        raise NotImplementedError

    def quit(self) -> None:
        """End the interface loop."""
        raise NotImplementedError


def failure_reason(error: OSError, needed: int, folder: str) -> str:
    """Turn a failed bundle build into the reason line of state 10.

    Args:
        error: What ``build_bundle`` raised.
        needed: Bytes the bundle needs (the size of the frames).
        folder: Folder of recordings.

    Returns:
        The reason the panel shows.
    """
    if error.errno == errno.ENOSPC or getattr(error, "winerror", None) in _ERROR_DISK_FULL:
        return texts.no_space_reason(needed)
    if isinstance(error, PermissionError) or error.errno in (errno.EACCES, errno.EPERM):
        return texts.no_access_reason(folder)
    return texts.write_failed_reason(error.strerror or str(error))


def _folder_size(path: str) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for name in files:
            try:
                total += os.path.getsize(os.path.join(root, name))
            except OSError:
                pass
    return total


class Controller:
    """Drive one run of the recorder from the first picker to "Закрыть".

    Args:
        backend: The platform layer; it must offer ``select_target`` and ``frame_rect``.
        surface: The windows.
        options: Signals from the command line; the typed-text switch and the timer
            come from ``settings`` (the parameters of the picker).
        out_dir: Folder of recordings.
        settings: Remembered choices; changed in place.
        save_settings: Called after a remembered choice changed.
        name: Name of the first recording, ``None`` for the default.
        strip: The panel collapses into the strip over a whole-screen target or when it
            has no free place (X11, where it cannot be hidden from capture).
    """

    def __init__(
        self,
        backend: Backend,
        surface: Surface,
        options: SessionOptions,
        out_dir: str,
        settings: Settings,
        save_settings: Callable[[Settings], None],
        name: Optional[str] = None,
        strip: bool = False,
    ) -> None:
        self.backend = backend
        self.surface = surface
        self.options = options
        self.out_dir = out_dir
        self.settings = settings
        self._save_settings = save_settings
        self.name = name
        self.model = UiModel(settings, busy_hotkeys=backend.busy_hotkeys(), strip_for_screen=strip,
                             layout_toggle=backend.hotkey_conflict(),
                             no_input=not getattr(backend, "has_input", True))
        self.recorder: Optional[Recorder] = None
        self.bundle: Optional[BundleInfo] = None
        self._build: Optional[threading.Thread] = None
        self._build_result: Any = None
        self._duration = 0
        self.closed = False

    # -- the loop -----------------------------------------------------------------------------

    def start(self) -> None:
        """Open the picker: the first state of every run."""
        self.render()

    def tick(self) -> None:
        """One poll: capture and dispatch while recording, hotkeys otherwise, then redraw."""
        state = self.model.state
        if state in (RECORDING, PAUSED) and self.recorder is not None:
            self.recorder.step()
            del self.recorder.notices[:]
            if self.recorder.target_closed:
                self.recorder.target_closed = False
                self.model.target_closed()
        else:
            for event in self.backend.poll_input():
                if event.kind == HOTKEY:
                    self._hotkey(event.name, event.t)
        self._collect_build()
        if self.recorder is not None and self.model.state in (RECORDING, PAUSED, PICK):
            session = self.recorder.session
            t = self.backend.now()
            self.model.progress(session.recording.frame_count(), session.active_ms(t))
            self.model.update_warnings(t, session.warnings())
        self.render()

    def render(self) -> None:
        """Hand the current view to the surface."""
        state = self.model.state
        view = self.model.view(self.backend.now())
        if state == CLOSED:
            self.surface.hide_picker()
            self.surface.hide_panel()
            self.surface.hide_frame()
            if not self.closed:
                self.closed = True
                self.surface.quit()
            return
        if state == PICK:
            self.surface.hide_panel()
            self.surface.hide_frame()
            self.surface.show_picker(view)
            return
        self.surface.hide_picker()
        rect = self.backend.frame_rect() if self.recorder is not None else None
        if state in (RECORDING, PAUSED) and rect is not None and self.model.strip_for_screen:
            crowded = self.surface.crowded(rect, view)
            if crowded != self.model.crowded:
                self.model.crowded = crowded
                view = self.model.view(self.backend.now())
        if state in (RECORDING, PAUSED) and rect is not None:
            self.surface.show_frame(rect, self.model.target == "screen")
        else:
            self.surface.hide_frame()
        self.surface.show_panel(view, rect)

    # -- the author's actions -----------------------------------------------------------------

    def action(self, hit_id: str) -> None:
        """A button, a mode or a switch was clicked.

        Args:
            hit_id: The id of the hit region (:mod:`skillum_recorder.layout`).
        """
        m = self.model
        t = self.backend.now()
        session = self.recorder.session if self.recorder is not None else None
        if hit_id.startswith("mode:"):
            m.select_mode(hit_id[5:])
            self._remember()
        elif hit_id.startswith("timer:"):
            m.set_timer(int(hit_id[6:]))
            self._remember()
        elif hit_id == "text":
            m.set_text(not self.settings.text)
            self._remember()
        elif hit_id == "params":
            m.toggle_params()
        elif hit_id == "cancel":
            m.cancel()
        elif hit_id == "snap" and session is not None and m.state == RECORDING:
            session.mark(t)
        elif hit_id == "pause" and session is not None:
            session.pause(t)
            m.pause()
        elif hit_id == "resume" and session is not None:
            session.resume(t)
            m.resume()
        elif hit_id == "target":
            m.change_target()
        elif hit_id == "done":
            self._done(t)
        elif hit_id == "strip":
            m.strip_hover(t)
        elif hit_id == "retry":
            m.retry()
            self._start_build()
        elif hit_id == "new":
            m.new_recording()
            self.recorder = None
            self.bundle = None
        elif hit_id == "close":
            m.close()
        elif hit_id == "folder" and self.bundle is not None:
            self.surface.reveal(self.bundle.path, True)
        elif hit_id == "workdir" and self.recorder is not None:
            self.surface.reveal(self.recorder.session.recording.workdir.path, False)
        self.render()

    def key(self, name: str) -> None:
        """A key of the picker or the panel: ``1``, ``2``, ``3`` or ``Escape``."""
        state = self.model.state
        if state == PICK and name in ("1", "2", "3"):
            self.model.select_mode(("window", "region", "screen")[int(name) - 1])
            self._remember()
        elif name == "Escape" and state == PICK:
            self._quiet()
            self.model.escape()
        elif name == "Escape" and state in (SAVED, FAILED):
            self.model.close()
        self.render()

    def dismiss_params(self) -> bool:
        """A click on the frozen screen while the parameters are open only closes them.

        Returns:
            ``True`` when the click was used up this way and must not pick a target.
        """
        if self.model.state == PICK and self.model.params_open:
            self.model.toggle_params()
            self.render()
            return True
        return False

    def picked(self, kind: str, rect: Rect, hwnd: Optional[int]) -> None:
        """The author chose a target on the picker.

        Args:
            kind: ``window``, ``region`` or ``screen``.
            rect: The window, the region or the monitor.
            hwnd: The window chosen, or the window under the region or the click.
        """
        if self.model.state != PICK:
            return
        self.backend.select_target(kind, rect, hwnd)
        t = self.backend.now()
        if self.recorder is None:
            options = dataclasses.replace(self.options, text=self.settings.text, every_ms=self.settings.every_ms)
            recording = start_recording(self.backend, options, self.out_dir, self.name)
            session = RecordingSession(recording, options, start_t=t)
            self.recorder = Recorder(self.backend, session, on_hotkey=self._hotkey, commands=False, ignore=self._on_own)
        else:
            self.recorder.session.change_target(t, kind, self.backend.capture().get("title"))
        self.backend.poll_input()  # the click that chose the target is not part of the walkthrough
        self._quiet()
        self.model.target_chosen(t)
        self.render()

    def drop_input(self) -> None:
        """Forget input that arrived while the picker was open."""
        self.backend.poll_input()

    def _quiet(self) -> None:
        """The picker closes: the input of its last moments is the recorder's, not the IS's.

        The keyboard and the mouse are read by a thread of their own, so the Esc or the click
        that closed the picker may reach the queue after the picker handled it, when the
        recording is on again, and with a stamp a little later than the moment the picker
        handled it (:data:`QUIET_GRACE_MS`).
        """
        if self.recorder is not None:
            self.recorder.quiet_until = self.backend.now() + QUIET_GRACE_MS

    # -- internals ----------------------------------------------------------------------------

    def _on_own(self, x: int, y: int) -> bool:
        for rx, ry, rw, rh in self.surface.own_rects():
            if rx <= x < rx + rw and ry <= y < ry + rh:
                return True
        return False

    def _remember(self) -> None:
        self._save_settings(self.settings)

    def _hotkey(self, letter: str, t: int) -> None:
        m = self.model
        session = self.recorder.session if self.recorder is not None else None
        if letter == "S":
            if m.state == RECORDING and session is not None:
                session.mark(t)
            elif m.state in (SAVED, FAILED):
                m.new_recording()
                self.recorder = None
                self.bundle = None
        elif letter == "P" and session is not None:
            if m.state == RECORDING:
                session.pause(t)
                m.pause()
            elif m.state == PAUSED:
                session.resume(t)
                m.resume()
        elif letter == "T":
            m.change_target()
        elif letter == "D":
            self._done(t)

    def _done(self, t: int) -> None:
        if self.model.state not in (RECORDING, PAUSED) or self.recorder is None:
            return
        self._duration = self.recorder.session.finish(t)
        self.model.done()
        self._start_build()

    def _start_build(self) -> None:
        recorder = self.recorder
        if recorder is None or self._build is not None:
            return
        workdir = recorder.session.recording.workdir.path
        out_path = recorder.bundle_path(self.out_dir)

        def build() -> None:
            try:
                self._build_result = build_bundle(workdir, out_path)
            except OSError as error:
                self._build_result = error

        self._build_result = None
        self._build = threading.Thread(target=build, name="recorder-bundle", daemon=True)
        self._build.start()

    def wait_build(self, timeout: float = 30.0) -> None:
        """Wait for the bundle to be built (tests and the exit path)."""
        if self._build is not None:
            self._build.join(timeout)
        self._collect_build()

    def _collect_build(self) -> None:
        if self._build is None or self._build.is_alive():
            return
        self._build = None
        result = self._build_result
        recorder = self.recorder
        frames = recorder.session.recording.frame_count() if recorder is not None else 0
        if isinstance(result, BundleInfo):
            self.bundle = result
            self.model.saved(os.path.basename(result.path), result.frames, self._duration, result.size)
        elif isinstance(result, OSError) and recorder is not None:
            needed = _folder_size(recorder.session.recording.workdir.path)
            self.model.failed(failure_reason(result, needed, self.out_dir), frames)
