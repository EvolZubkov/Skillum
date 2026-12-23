"""Render every state of the recorder windows with GDI+, for comparison with the wireframe.

The panel states (5-10) are drawn as the panel window draws them; the picker states
(1-4) are drawn by the picker's own composition over a screenshot of the wireframe's
desktop, so the dimming, the highlight and its label are the real code too. Next to
each picture, ``compare/<state>.html`` places the wireframe screenshot of the same state
above ours; a browser screenshot of that page is the comparison picture.

Inputs: the wireframe screenshots ``<wf>/<state>.png`` (1400 x 820, page at scale 1) and
``<wf>/desk.png`` (the same page with the recorder layer hidden), made with any Chromium
in headless mode. Not part of the recorder package.

Usage::

    python acceptance/win_render_states.py WF_DIR OUT_DIR [SCALE]

Module: acceptance.win_render_states
"""

from __future__ import annotations

import ctypes
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

from skillum_recorder.backends import win32 as W  # noqa: E402

W.make_dpi_aware()

from skillum_recorder import layout as L  # noqa: E402
from skillum_recorder import texts  # noqa: E402
from skillum_recorder import ui_model as U  # noqa: E402
from skillum_recorder.backends import gdiplus as G  # noqa: E402
from skillum_recorder.backends import winui  # noqa: E402
from skillum_recorder.png import bgrx_to_rgb, encode_png  # noqa: E402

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


class _Quiet:
    def action(self, hit_id): pass
    def key(self, name): pass
    def dismiss_params(self): return False
    def picked(self, *args): pass


def save(path: str, canvas: G.Canvas) -> None:
    with open(path, "wb") as stream:
        stream.write(encode_png(canvas.width, canvas.height, bgrx_to_rgb(canvas.pixels())))


def main() -> int:
    wf_dir, out_dir = sys.argv[1], sys.argv[2]
    scale = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
    os.makedirs(os.path.join(out_dir, "ours"), exist_ok=True)
    os.makedirs(os.path.join(out_dir, "compare"), exist_ok=True)
    m = G.measurer(scale)
    info = {}
    for name, view in panel_views().items():
        hover = "warning" if name == "rec-warn" else None
        scene = L.panel(m, view, hover)
        canvas = G.Canvas(int(scene.width * scale + 0.999), int(scene.height * scale + 0.999))
        canvas.clear("#E7E8EA", 1.0)
        canvas.render(scene, scale)
        save(os.path.join(out_dir, "ours", name + ".png"), canvas)
        canvas.close()
        info[name] = {"w": scene.width, "h": scene.height, "card": scene.card, "texts": scene.texts()}
    if scale == 1.0:
        W.rect_dpr = lambda rect: 1.0  # the wireframe page is at scale 1
        gp = G.gp
        gp.GdipCreateBitmapFromFile.argtypes = [ctypes.c_wchar_p, G.PP]
        gp.GdipCreateBitmapFromFile.restype = ctypes.c_int
        desk = G.P()
        if gp.GdipCreateBitmapFromFile(os.path.join(wf_dir, "desk.png"), ctypes.byref(desk)) != 0:
            raise OSError("cannot read desk.png")
        sw, sh = STAGE[2], STAGE[3]
        for name, (view, target) in picker_cases().items():
            p = winui.Picker(_Quiet(), 0)
            p.screen = p.bar_monitor = (0, 0, sw, sh)
            p.bar_scale = 1.0
            p.shot, p.back = G.Canvas(sw, sh), G.Canvas(sw, sh)
            gp.GdipDrawImageRectI(p.shot.g, desk, -STAGE[0], -STAGE[1], 1400, 820)
            p.shot.flush()
            p.view = view
            p._layout_bar()
            p.target = target
            p._compose((0, 0, sw, sh))
            save(os.path.join(out_dir, "ours", name + ".png"), p.back)
            p.shot.close()
            p.back.close()
            p.destroy()
    wf_rel = os.path.relpath(wf_dir, os.path.join(out_dir, "compare")).replace(os.sep, "/")
    for name in list(info) + list(picker_cases()):
        panel = name in info
        ours = '<img src="../ours/%s.png" style="position:absolute;left:calc(50%% - %.2fpx);top:4px">' % (
            name, info[name]["w"] / 2) if panel else '<img src="../ours/%s.png">' % name
        page = """<!DOCTYPE html><html><head><meta charset="utf-8"><style>
body{margin:4px}.c{width:1120px;height:%dpx;border:1px solid #ccc;margin-bottom:4px;position:relative;overflow:hidden}
.wf{background:url(%s/%s.png) -140px -94px no-repeat}.o{background:#E7E8EA}
</style></head><body><div class="c wf"></div><div class="c o">%s</div></body></html>""" % (
            250 if panel else 630, wf_rel, name, ours)
        with open(os.path.join(out_dir, "compare", name + ".html"), "w", encoding="utf-8") as stream:
            stream.write(page)
    with open(os.path.join(out_dir, "ours", "scenes.json"), "w", encoding="utf-8") as stream:
        json.dump(info, stream, ensure_ascii=False, indent=1)
    print("rendered %d states at scale %s" % (len(info) + (len(picker_cases()) if scale == 1.0 else 0), scale))
    return 0


if __name__ == "__main__":
    sys.exit(main())
