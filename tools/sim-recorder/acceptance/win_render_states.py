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
from skillum_recorder.backends import gdiplus as G  # noqa: E402
from skillum_recorder.backends import winui  # noqa: E402
from skillum_recorder.png import bgrx_to_rgb, encode_png  # noqa: E402

sys.path.insert(0, HERE)
from render_cases import STAGE, page, panel_views, picker_cases  # noqa: E402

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
    for name in list(info) + list(picker_cases()):
        with open(os.path.join(out_dir, "compare", name + ".html"), "w", encoding="utf-8") as stream:
            stream.write(page(wf_dir, out_dir, name, info[name]["w"] if name in info else None))
    with open(os.path.join(out_dir, "ours", "scenes.json"), "w", encoding="utf-8") as stream:
        json.dump(info, stream, ensure_ascii=False, indent=1)
    print("rendered %d states at scale %s" % (len(info) + (len(picker_cases()) if scale == 1.0 else 0), scale))
    return 0


if __name__ == "__main__":
    sys.exit(main())
