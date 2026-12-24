"""Render every state of the recorder windows the way X11 draws them, for comparison with the wireframe.

The X11 counterpart of ``win_render_states.py``. The panel states (5-10) are drawn by the
pure-Python canvas exactly as the panel window draws them; the picker states (1-4) are
composed by the picker's own code over a screenshot of the wireframe's desktop, so the
dimming, the highlight and its label are the real code too. ``compare/<state>.html``
places the wireframe screenshot of the same state above ours.

Runs inside the test desktop (the text faces and the display come from there). The text
is drawn with the TrueType face the recorder would find, or with the core X fonts.

Inputs: the wireframe screenshots ``<wf>/<state>.png`` (1400 x 820, page at scale 1) and
``<wf>/desk.png`` (the same page with the recorder layer hidden). Not part of the
recorder package.

Usage::

    python3 acceptance/x11_render_states.py WF_DIR OUT_DIR

Module: acceptance.x11_render_states
"""

from __future__ import annotations

import os
import struct
import sys
import zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
sys.path.insert(0, HERE)

from render_cases import STAGE, page, panel_views, picker_cases  # noqa: E402

from skillum_recorder import layout as L  # noqa: E402
from skillum_recorder.backends import x11ui  # noqa: E402
from skillum_recorder.png import bgrx_to_rgb, encode_png  # noqa: E402


def read_png(path: str):
    """Decode an 8-bit RGB or RGBA PNG (every row filter) into BGRX rows."""
    with open(path, "rb") as stream:
        data = stream.read()
    pos, idat = 8, b""
    width = height = channels = 0
    while pos < len(data):
        (length,) = struct.unpack(">I", data[pos:pos + 4])
        kind = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + length]
        if kind == b"IHDR":
            width, height, depth, color = struct.unpack(">IIBB", body[:10])
            if depth != 8 or color not in (2, 6):
                raise ValueError("unsupported PNG: depth %d, colour type %d" % (depth, color))
            channels = 3 if color == 2 else 4
        elif kind == b"IDAT":
            idat += body
        pos += 12 + length
    raw = zlib.decompress(idat)
    stride = width * channels
    prev = bytearray(stride)
    out = bytearray(width * height * 4)
    for y in range(height):
        f = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        if f == 1:
            for i in range(channels, stride):
                line[i] = (line[i] + line[i - channels]) & 255
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                left = line[i - channels] if i >= channels else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - channels] if i >= channels else 0
                b = prev[i]
                c = prev[i - channels] if i >= channels else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        base = y * width * 4
        out[base + 2:base + width * 4:4] = line[0::channels]
        out[base + 1:base + width * 4:4] = line[1::channels]
        out[base + 0:base + width * 4:4] = line[2::channels]
        out[base + 3:base + width * 4:4] = b"\xff" * width
        prev = line
    return width, height, bytes(out)


class _Quiet:
    def action(self, hit_id): pass
    def key(self, name): pass
    def dismiss_params(self): return False
    def picked(self, *args): pass


def save(path: str, width: int, height: int, bgra: bytes) -> None:
    with open(path, "wb") as stream:
        stream.write(encode_png(width, height, bgrx_to_rgb(bgra)))


def main() -> int:
    wf_dir, out_dir = sys.argv[1], sys.argv[2]
    os.makedirs(os.path.join(out_dir, "ours"), exist_ok=True)
    os.makedirs(os.path.join(out_dir, "compare"), exist_ok=True)
    ui = x11ui.Display()
    ui.scale = 1.0  # the wireframe page is at scale 1
    m = ui.measurer(1.0)
    print("text:", "TrueType " + os.path.basename(ui.text.regular.font.path) if ui.text else "core X fonts")
    info = {}
    for name, view in panel_views().items():
        hover = "warning" if name == "rec-warn" else None
        scene = L.panel(m, view, hover)
        canvas = ui.canvas(int(scene.width + 0.999), int(scene.height + 0.999))
        canvas.clear("#E7E8EA", 1.0)
        canvas.render(scene, 1.0)
        if canvas.deferred:
            raise SystemExit("core X fonts draw onto a window only: run with a TrueType face installed")
        save(os.path.join(out_dir, "ours", name + ".png"), canvas.width, canvas.height, bytes(canvas.buf))
        info[name] = scene.width
    width, height, desk = read_png(os.path.join(wf_dir, "desk.png"))
    sx, sy, sw, sh = STAGE
    shot = b"".join(desk[((sy + y) * width + sx) * 4:((sy + y) * width + sx + sw) * 4] for y in range(sh))
    for name, (view, target) in picker_cases().items():
        p = x11ui.Picker(ui, _Quiet(), None, 0)
        p.screen = p.bar_monitor = (0, 0, sw, sh)
        p.shot = shot
        backdrop = x11ui.S.rgb(x11ui.S.COLORS["backdrop"])
        dimmed = bytearray(shot)
        for ch, value in enumerate((backdrop[2], backdrop[1], backdrop[0])):
            dimmed[ch::4] = shot[ch::4].translate(x11ui.dim_table(value, x11ui.S.BACKDROP_ALPHA))
        p.dimmed = bytes(dimmed)
        p.back = ui.canvas(sw, sh)
        p.view = view
        p._layout_bar()
        p.target = target
        p._compose(p.screen)
        save(os.path.join(out_dir, "ours", name + ".png"), sw, sh, bytes(p.back.buf))
        p.window.destroy()
    for name in list(info) + list(picker_cases()):
        with open(os.path.join(out_dir, "compare", name + ".html"), "w", encoding="utf-8") as stream:
            stream.write(page(wf_dir, out_dir, name, info.get(name)))
    print("rendered %d states" % (len(info) + len(picker_cases())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
