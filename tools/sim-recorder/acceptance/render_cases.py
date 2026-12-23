"""The states the render scripts draw and the comparison page, shared by Windows and X11.

Module: acceptance.render_cases
"""

from __future__ import annotations

import os
import sys
from typing import Optional

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from skillum_recorder import texts  # noqa: E402
from skillum_recorder import ui_model as U  # noqa: E402

#: The stage of the wireframe page: its desktop, in page pixels.
STAGE = (140, 94, 1120, 630)
TASKBAR = 28


def panel_views():
    def model(**kw):
        return U.UiModel(U.Settings(), **kw)

    out = {}
    u = model(); u.target_chosen(0); u.progress(14, 42000); out["rec"] = u.view(0)
    u = model(); u.target_chosen(0); u.progress(17, 65000); u.update_warnings(0, {"obscured": [15, 16, 17]})
    out["rec-warn"] = u.view(0)
    u = model(); u.target_chosen(0); u.progress(14, 42000); u.pause(); out["pause"] = u.view(0)
    u = model(strip_for_screen=True); u.select_mode("screen"); u.target_chosen(0); u.progress(3, 72000); out["strip"] = u.view(10)
    u = model(); u.target_chosen(0); u.progress(23, 1000); u.done(); out["saving"] = u.view(0)
    u.saved("запись-2026-12-23-1405.recording.zip", 23, 192000, 6710886); out["saved"] = u.view(0)
    u = model(); u.target_chosen(0); u.progress(23, 1000); u.done(); u.failed(texts.no_space_reason(6710886), 23)
    out["failed"] = u.view(0)
    return out


def picker_cases():
    sw, sh = STAGE[2], STAGE[3]
    window = ((140, 132, 760, 420), "Входящие — СЭД · 1303 × 806", None, False, (144, 136))
    out = {}
    u = U.UiModel(U.Settings()); out["pick-window"] = (u.view(0), window)
    u = U.UiModel(U.Settings(), busy_hotkeys=["S", "D"]); out["pick-busy"] = (u.view(0), window)
    u = U.UiModel(U.Settings()); u.select_mode("region")
    out["pick-region"] = (u.view(0), ((180, 172, 520, 340), "892 × 583", None, True, (184, 176)))
    u = U.UiModel(U.Settings()); u.select_mode("screen")
    out["pick-screen"] = (u.view(0), ((2, 2, sw - 4, sh - 4), "Экран 1 · 1920 × 1080", None, False, (10, sh - TASKBAR - 8 - 16)))
    u = U.UiModel(U.Settings()); u.toggle_params(); u.set_text(True); out["params"] = (u.view(0), None)
    return out


def page(wf_dir: str, out_dir: str, name: str, panel_width: Optional[float]) -> str:
    """The comparison page of a state: the wireframe above, ours below."""
    wf_rel = os.path.relpath(wf_dir, os.path.join(out_dir, "compare")).replace(os.sep, "/")
    panel = panel_width is not None
    ours = '<img src="../ours/%s.png" style="position:absolute;left:calc(50%% - %.2fpx);top:4px">' % (
        name, panel_width / 2) if panel else '<img src="../ours/%s.png">' % name
    return """<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{margin:4px}.c{width:1120px;height:%dpx;border:1px solid #ccc;margin-bottom:4px;position:relative;overflow:hidden}
.wf{background:url(%s/%s.png) -140px -94px no-repeat}.o{background:#E7E8EA}
</style></head><body><div class="c wf"></div><div class="c o">%s</div></body></html>""" % (
        250 if panel else 630, wf_rel, name, ours)
