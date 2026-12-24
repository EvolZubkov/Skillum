/**
 * @module features/sim-editor/__tests__/stitch.test
 * @description The stitching core of step 10 (cards 18.7, 18.8) on synthetic screenshot series: a list with a fixed
 * header, the system's own scroll bar right of it and a clock that ticks outside it. The area is found by the shift of
 * the rows, the shift by the share of matching rows, a skipped position is a gap, a repeating list is ambiguous, a spot
 * in an overlap is taken from the clean frame, the screenshot of the scene is the majority of the frames. The order of a
 * series is found by its content (card 18.15): shuffled and reversed files stand where the list was, a frame taken
 * while the list was repainting — its columns shifted differently — is told apart and kept out.
 */
import { describe, expect, it } from "vitest";
import {
  analyseSeries, arrangeSeries, fitSeams, fitShift, matchAt, sceneShot, stitchSeries, transposePixels, type Pixels, type Rect,
} from "../media/stitch";

/** A seeded random number generator, so the series are the same on every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Grey pixels of a size, filled with one value. */
function blank(w: number, h: number, v = 250): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) {
    data[i * 4] = v; data[i * 4 + 1] = v; data[i * 4 + 2] = v; data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

function fill(p: Pixels, r: Rect, v: number, rgb?: [number, number, number]): void {
  for (let y = Math.max(0, r.y); y < Math.min(p.height, r.y + r.h); y += 1) {
    for (let x = Math.max(0, r.x); x < Math.min(p.width, r.x + r.w); x += 1) {
      const i = (y * p.width + x) * 4;
      p.data[i] = rgb?.[0] ?? v; p.data[i + 1] = rgb?.[1] ?? v; p.data[i + 2] = rgb?.[2] ?? v;
    }
  }
}

/** A long list: a row every 25 px with dark blocks of random width, like text. */
function listOf(w: number, h: number, seed: number, period?: number): Pixels {
  const p = blank(w, h);
  const r = rng(seed);
  const rows = Math.ceil(h / 25);
  const words: Array<Array<[number, number]>> = [];
  for (let k = 0; k < rows; k += 1) {
    if (period && k >= period) { words.push(words[k % period]); continue; }
    const line: Array<[number, number]> = [];
    let x = 6 + Math.floor(r() * 20);
    while (x < w - 30) {
      const len = 8 + Math.floor(r() * 50);
      line.push([x, Math.min(len, w - 10 - x)]);
      x += len + 6 + Math.floor(r() * 30);
    }
    words.push(line);
  }
  words.forEach((line, k) => { for (const [x, len] of line) fill(p, { x, y: k * 25 + 8, w: len, h: 10 }, 40); });
  return p;
}

const SCREEN = { w: 400, h: 300 };
const AREA: Rect = { x: 20, y: 60, w: 340, h: 200 };

/** One screenshot: the header, the list scrolled to `pos`, the scroll bar, the clock and optional noise. */
function screenshot(list: Pixels, pos: number, o: { tick?: number; noise?: () => number; spot?: Rect; tear?: { x: number; pos: number } } = {}): Pixels {
  const p = blank(SCREEN.w, SCREEN.h, 236);
  // A fixed header of the table right above the list.
  fill(p, { x: AREA.x, y: 30, w: AREA.w, h: 30 }, 220);
  fill(p, { x: AREA.x + 10, y: 40, w: 80, h: 10 }, 60);
  fill(p, { x: AREA.x + 200, y: 40, w: 60, h: 10 }, 60);
  for (let y = 0; y < AREA.h; y += 1) {
    const src = (pos + y) * list.width * 4;
    p.data.set(list.data.subarray(src, src + AREA.w * 4), ((AREA.y + y) * SCREEN.w + AREA.x) * 4);
    // A frame taken mid-repaint: the columns from `tear.x` of the list still show another position.
    if (o.tear) {
      const t = (o.tear.pos + y) * list.width * 4;
      p.data.set(list.data.subarray(t + o.tear.x * 4, t + AREA.w * 4), ((AREA.y + y) * SCREEN.w + AREA.x + o.tear.x) * 4);
    }
  }
  // The system's scroll bar: the track and a thumb that moves with the list.
  fill(p, { x: 364, y: AREA.y, w: 12, h: AREA.h }, 238);
  const thumb = Math.round((AREA.h * AREA.h) / list.h);
  fill(p, { x: 365, y: AREA.y + Math.round((pos * AREA.h) / list.h), w: 10, h: thumb }, 150);
  // A clock in the corner ticks from frame to frame.
  fill(p, { x: 380, y: 4, w: 14, h: 8 }, 30 + ((o.tick ?? 0) % 5) * 30);
  if (o.spot) fill(p, o.spot, 0, [230, 40, 40]);
  if (o.noise) {
    for (let i = 0; i < p.data.length; i += 4) {
      const n = Math.round((o.noise() - 0.5) * 12);
      p.data[i] += n; p.data[i + 1] += n; p.data[i + 2] += n;
    }
  }
  return p;
}

function seriesOf(list: Pixels, positions: number[], o: { noise?: boolean; spots?: Record<number, Rect> } = {}): Pixels[] {
  const noise = o.noise ? rng(7) : undefined;
  return positions.map((pos, i) => screenshot(list, pos, { tick: i, noise, spot: o.spots?.[i] }));
}

/** The largest difference of a channel between two pixel sets of one size. */
function maxDiff(a: Pixels, b: Pixels, r: Rect = { x: 0, y: 0, w: a.width, h: a.height }): number {
  let m = 0;
  for (let y = r.y; y < r.y + r.h; y += 1) {
    for (let x = r.x; x < r.x + r.w; x += 1) {
      const i = (y * a.width + x) * 4;
      const j = (y * b.width + x) * 4;
      for (let c = 0; c < 3; c += 1) m = Math.max(m, Math.abs(a.data[i + c] - b.data[j + c]));
    }
  }
  return m;
}

function cropOf(p: Pixels, r: Rect): Pixels {
  const out = blank(r.w, r.h);
  for (let y = 0; y < r.h; y += 1) out.data.set(p.data.subarray(((r.y + y) * p.width + r.x) * 4, ((r.y + y) * p.width + r.x + r.w) * 4), y * r.w * 4);
  return out;
}

const LIST = listOf(AREA.w, 1000, 11);
const POS = [0, 150, 300, 450, 600, 750, 800];

describe("analyseSeries", () => {
  it("finds the scrolled area by the shift of the rows, without the scroll bar, the header and the clock", () => {
    const a = analyseSeries(seriesOf(LIST, POS));
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(a.axis).toBe("y");
    expect(Math.abs(a.area.x - AREA.x)).toBeLessThanOrEqual(6);
    expect(Math.abs(a.area.x + a.area.w - (AREA.x + AREA.w))).toBeLessThanOrEqual(6);
    expect(Math.abs(a.area.y - AREA.y)).toBeLessThanOrEqual(8);
    expect(Math.abs(a.area.y + a.area.h - (AREA.y + AREA.h))).toBeLessThanOrEqual(8);
    expect(a.area.x + a.area.w).toBeLessThanOrEqual(364);
    expect(a.changing.some((r) => r.x >= 360)).toBe(true);
    expect(a.fixed).toEqual([{ x: a.area.x, y: 30, w: a.area.w, h: a.area.y - 30 }]);
    expect(a.minor).toBe(true);
    expect(a.seams.map((s) => s.shift)).toEqual([150, 150, 150, 150, 150, 50]);
    expect(a.seams.every((s) => !s.gap && !s.ambiguous)).toBe(true);
  });

  it("tells identical frames apart from a series", () => {
    const shot = screenshot(LIST, 0);
    expect(analyseSeries([shot, screenshot(LIST, 0)]).kind).toBe("same");
  });

  it("finds the shift through the noise of JPEG", () => {
    const a = analyseSeries(seriesOf(LIST, POS, { noise: true }));
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(a.seams.map((s) => s.shift)).toEqual([150, 150, 150, 150, 150, 50]);
  });

  it("marks a skipped position as a gap with the length not shot", () => {
    const a = analyseSeries(seriesOf(LIST, [0, 150, 300, 600, 750]));
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    const gap = a.seams[2];
    expect(gap.gap).toBe(true);
    expect(a.seams.filter((s) => s.gap)).toHaveLength(1);
    // Two regular shifts of 150 over the area found: the list moved by 300 and the area showed its height of it. The
    // blank rows at the edges of the list do not move visibly, so the area may be a little shorter than the list.
    expect(gap.missing).toBe(300 - a.area.h);
    expect(Math.abs(gap.missing - 100)).toBeLessThanOrEqual(16);
  });

  it("marks a seam that two shifts fit almost equally as ambiguous", () => {
    // The rows repeat every 100 px: a shift of 150 and of 50 fit the same.
    const list = listOf(AREA.w, 1000, 5, 4);
    const a = analyseSeries(seriesOf(list, [0, 150, 300]));
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(a.seams[0].ambiguous).toBe(true);
    expect(a.seams[0].candidates.length).toBeGreaterThan(1);
    expect(a.seams[0].candidates.map((c) => c.shift)).toContain(150);
  });

  it("keeps the area whole when its edge row is half covered and the step is longer than half of it", () => {
    // A screenshot at 150 %: the bottom edge of the list falls in the middle of a pixel row, so the last row of the area
    // is the list blended with the window. With a step of 120 over 200 px the middle rows have no partner, and the row
    // right at that gap is compared with the blended one — it must not cut the area in two.
    const frames = seriesOf(LIST, [0, 120, 240, 360, 480]);
    const y = AREA.y + AREA.h - 1;
    for (const f of frames) {
      for (let x = AREA.x; x < AREA.x + AREA.w; x += 1) {
        const i = (y * f.width + x) * 4;
        for (let c = 0; c < 3; c += 1) f.data[i + c] = Math.round((f.data[i + c] + 236) / 2);
      }
    }
    const a = analyseSeries(frames);
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(Math.abs(a.area.y - AREA.y)).toBeLessThanOrEqual(8);
    expect(Math.abs(a.area.y + a.area.h - (AREA.y + AREA.h))).toBeLessThanOrEqual(8);
    expect(a.seams.map((s) => s.shift)).toEqual([120, 120, 120, 120]);
  });

  it("takes in the blank margin of the list up to its edge, when a short last column leaves it far from the box", () => {
    // The rows carry text only in the left 290 px; the right 50 px of the list are its blank background up to the window,
    // more than the old reach of 24 px.
    const list = listOf(AREA.w, 1000, 11);
    fill(list, { x: 290, y: 0, w: AREA.w - 290, h: 1000 }, 250);
    const frames = seriesOf(list, POS);
    // No scroll bar and no clock: the box of changes ends where the text ends, 50 px short of the list's edge.
    for (const f of frames) { fill(f, { x: AREA.x + AREA.w, y: AREA.y, w: SCREEN.w - AREA.x - AREA.w, h: AREA.h }, 236); fill(f, { x: 380, y: 4, w: 14, h: 8 }, 236); }
    const a = analyseSeries(frames);
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(Math.abs(a.area.x + a.area.w - (AREA.x + AREA.w))).toBeLessThanOrEqual(6);
  });

  it("keeps the old reach over a margin that runs into no edge: the list on a background of its own colour", () => {
    const list = listOf(AREA.w, 1000, 11);
    fill(list, { x: 290, y: 0, w: AREA.w - 290, h: 1000 }, 250);
    const frames = seriesOf(list, POS);
    // The window right of the list has the list's colour and no scroll bar: nothing tells where the list ends.
    for (const f of frames) { fill(f, { x: AREA.x + AREA.w, y: AREA.y, w: SCREEN.w - AREA.x - AREA.w, h: AREA.h }, 250); fill(f, { x: 380, y: 4, w: 14, h: 8 }, 236); }
    const a = analyseSeries(frames);
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(a.area.x + a.area.w).toBeLessThanOrEqual(AREA.x + 290 + 24 + 4);
  });

  it("finds the area when the thumb of the scroll bar keeps a third of the rows from matching (steps 240 and 300 of a 600 px list)", () => {
    // A table of 72 px rows with a name and a line under it, in a 884 × 600 window; the thumb right of it is shaded, so
    // its rows are as telling as the rows of words and fail the overlap: the thumb moves 33 px while the rows move 240.
    const LW = 884;
    const LH = 4320;
    const AH = 600;
    const list = blank(LW, LH, 255);
    const r = rng(5);
    for (let y = 0; y < LH; y += 72) {
      fill(list, { x: 0, y: y + 71, w: LW, h: 1 }, 230);
      for (const [x0, x1] of [[14, 500], [620, 800]]) {
        for (let x = x0, k = 0; k < 40 && x < x1; k += 1) {
          const w = 4 + Math.floor(r() * 9);
          fill(list, { x, y: y + 16, w, h: 14 }, 60);
          if (r() < 0.6) fill(list, { x, y: y + 40, w: Math.max(2, w - 2), h: 10 }, 120);
          x += w + 2 + Math.floor(r() * 4);
        }
      }
    }
    const window: Rect = { x: 60, y: 120, w: LW, h: AH };
    const frame = (q: number): Pixels => {
      const f = blank(1040, 800, 233);
      fill(f, { x: window.x, y: window.y - 56, w: LW, h: 56 }, 221);
      fill(f, { x: window.x + 20, y: window.y - 34, w: 140, h: 14 }, 50);
      for (let y = 0; y < AH; y += 1) f.data.set(list.data.subarray((q + y) * LW * 4, (q + y + 1) * LW * 4), ((window.y + y) * f.width + window.x) * 4);
      fill(f, { x: window.x + LW + 6, y: window.y, w: 14, h: AH }, 238);
      const top = window.y + Math.round((q * AH) / LH);
      const th = Math.round((AH * AH) / LH);
      for (let t = 0; t < th; t += 1) fill(f, { x: window.x + LW + 8, y: top + t, w: 10, h: 1 }, 110 + Math.round((t * 100) / th));
      return f;
    };
    for (const step of [240, 300]) {
      const pos: number[] = [];
      for (let p = 0; ; p += step) { const q = Math.min(p, LH - AH); pos.push(q); if (q === LH - AH) break; }
      const a = analyseSeries(pos.map(frame));
      expect(a.kind, `step ${step}`).toBe("ok");
      if (a.kind !== "ok") return;
      // The area is the list without the scroll bar; every seam is the step, the last one what is left.
      expect(a.area.x + a.area.w, `step ${step}`).toBeLessThanOrEqual(window.x + LW + 6);
      expect(a.seams.slice(0, -1).map((s) => s.shift), `step ${step}`).toEqual(pos.slice(1, -1).map(() => step));
      expect(a.seams.some((s) => s.gap), `step ${step}`).toBe(false);
    }
  });

  it("takes in the blank top of the list the thumb of the scroll bar runs along, when every frame starts at a blank stretch (steps 120 to 480 of 72 px rows)", () => {
    // Each 72 px row is blank above its words. A step of 360 starts every frame at a row, the last frame at 48 px of a
    // row: the top 29 px of the window never change and never vote. The thumb of the scroll bar right of the list runs
    // the whole window, and the area reaches as far; the header above the list is not taken.
    const LW = 884;
    const LH = 4320;
    const AH = 600;
    const list = blank(LW, LH, 255);
    const r = rng(9);
    for (let y = 0; y < LH; y += 72) {
      fill(list, { x: 0, y: y + 71, w: LW, h: 1 }, 230);
      const n = 5 + Math.floor(r() * 50);
      for (const [x0, x1] of [[14 + Math.floor(r() * 60), 500], [620, 800]]) {
        for (let x = x0, k = 0; k < n && x < x1; k += 1) {
          const w = 4 + Math.floor(r() * 9);
          fill(list, { x, y: y + 29, w, h: 14 }, 60);
          x += w + 2 + Math.floor(r() * 4);
        }
      }
    }
    const window: Rect = { x: 78, y: 144, w: LW, h: AH };
    const frame = (q: number): Pixels => {
      const f = blank(1080, 800, 235);
      fill(f, { x: 40, y: 20, w: 960, h: 770 }, 255);
      fill(f, { x: window.x, y: window.y - 56, w: LW, h: 56 }, 226);
      fill(f, { x: window.x + 20, y: window.y - 34, w: 140, h: 14 }, 50);
      for (let y = 0; y < AH; y += 1) f.data.set(list.data.subarray((q + y) * LW * 4, (q + y + 1) * LW * 4), ((window.y + y) * f.width + window.x) * 4);
      fill(f, { x: window.x + LW + 6, y: window.y, w: 14, h: AH }, 240);
      fill(f, { x: window.x + LW + 8, y: window.y + Math.round((q * AH) / LH), w: 10, h: Math.round((AH * AH) / LH) }, 168);
      return f;
    };
    for (const step of [120, 360, 480]) {
      const pos: number[] = [];
      for (let p = 0; ; p += step) {
        const q = Math.min(p, LH - AH);
        pos.push(q);
        if (q === LH - AH) break;
      }
      const frames = pos.map(frame);
      const a = analyseSeries(frames);
      expect(a.kind, `step ${step}`).toBe("ok");
      if (a.kind !== "ok") return;
      expect(a.area.y, `step ${step}`).toBe(window.y);
      expect(a.area.h, `step ${step}`).toBe(AH);
      const st = stitchSeries(frames, a.area, a.axis, a.seams.map((s) => s.shift));
      expect(st.pixels.height, `step ${step}`).toBe(LH);
    }
  });

  it("finds a horizontal series by its axis", () => {
    const frames = seriesOf(LIST, POS).map(transposePixels);
    const a = analyseSeries(frames);
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(a.axis).toBe("x");
    expect(Math.abs(a.area.y - AREA.x)).toBeLessThanOrEqual(6);
    expect(a.seams.map((s) => s.shift)).toEqual([150, 150, 150, 150, 150, 50]);
  });
});

describe("fitShift", () => {
  it("rates the true shift by the share of matching rows", () => {
    const frames = seriesOf(LIST, [0, 150]);
    const fit = fitShift(frames[0], frames[1], AREA, "y");
    expect(fit.candidates[0].shift).toBe(150);
    expect(fit.candidates[0].match).toBeGreaterThan(0.95);
  });
});

describe("fitSeams and matchAt", () => {
  it("fits the seams within an area the author set, and rates a shift typed by hand", () => {
    const frames = seriesOf(LIST, POS);
    expect(fitSeams(frames, AREA, "y").map((s) => s.shift)).toEqual([150, 150, 150, 150, 150, 50]);
    expect(matchAt(frames[0], frames[1], AREA, "y", 150)).toBe(1);
    expect(matchAt(frames[0], frames[1], AREA, "y", 140)).toBeLessThan(0.5);
  });

  it("keeps the axis the author chose", () => {
    const a = analyseSeries(seriesOf(LIST, POS), "x");
    expect(a.kind === "ok" ? a.axis : a.kind).not.toBe("y");
  });
});

describe("stitchSeries", () => {
  it("lays the new rows of every frame into the panorama of the list", () => {
    const frames = seriesOf(LIST, POS);
    const st = stitchSeries(frames, AREA, "y", [150, 150, 150, 150, 150, 50]);
    expect(st.pixels.width).toBe(AREA.w);
    expect(st.pixels.height).toBe(1000);
    expect(maxDiff(st.pixels, LIST)).toBe(0);
    expect(st.seams).toEqual([200, 350, 500, 650, 800, 950]);
    expect(st.spots).toEqual([]);
  });

  it("takes the rows of an overlap from the frame without a spot", () => {
    // The spot on frame 1 lies in the rows frame 2 shows too, away from the edges of the overlap; it covers a word.
    const spot = { x: AREA.x + 100, y: AREA.y + 160, w: 12, h: 12 };
    const frames = seriesOf(LIST, POS, { spots: { 1: spot } });
    const st = stitchSeries(frames, AREA, "y", [150, 150, 150, 150, 150, 50]);
    expect(maxDiff(st.pixels, LIST)).toBe(0);
    expect(st.spots).toEqual([]);
  });

  it("warns of a spot that reaches out of the overlap: it has no other version there", () => {
    // Frame 2 overlaps frame 1 in its rows 0..49; the spot crosses row 50.
    const spot = { x: AREA.x + 100, y: AREA.y + 40, w: 16, h: 20 };
    const frames = seriesOf(LIST, POS, { spots: { 2: spot } });
    const st = stitchSeries(frames, AREA, "y", [150, 150, 150, 150, 150, 50]);
    expect(st.spots).toHaveLength(1);
    expect(st.spots[0].frame).toBe(2);
    expect(st.spots[0].rect.y).toBeLessThanOrEqual(300 + 40);
  });

  it("leaves the gap empty and says where it is", () => {
    const frames = seriesOf(LIST, [0, 150, 300, 600, 750]);
    const st = stitchSeries(frames, AREA, "y", [150, 150, 300, 150]);
    expect(st.gaps).toEqual([{ after: 2, from: 500, length: 100 }]);
    expect(st.pixels.height).toBe(950);
    expect(st.pixels.data[(550 * AREA.w + 10) * 4 + 3]).toBe(0);
  });

  it("stitches a horizontal series along its axis", () => {
    const frames = seriesOf(LIST, POS).map(transposePixels);
    const area = { x: AREA.y, y: AREA.x, w: AREA.h, h: AREA.w };
    const st = stitchSeries(frames, area, "x", [150, 150, 150, 150, 150, 50]);
    expect(st.pixels.width).toBe(1000);
    expect(st.pixels.height).toBe(AREA.w);
    expect(maxDiff(st.pixels, transposePixels(LIST))).toBe(0);
  });
});

describe("sceneShot", () => {
  it("keeps what most frames show outside the area and the first frame inside it", () => {
    const frames = seriesOf(LIST, POS, { spots: { 3: { x: 4, y: 270, w: 20, h: 20 } } });
    const shot = sceneShot(frames, AREA);
    expect(maxDiff(shot, frames[0], AREA)).toBe(0);
    // The spot of one frame below the list is not in the shot.
    expect(maxDiff(shot, frames[0], { x: 0, y: 265, w: 30, h: 30 })).toBe(0);
    expect(cropOf(shot, { x: 0, y: 0, w: 10, h: 10 }).data[0]).toBe(236);
  });
});

describe("arrangeSeries", () => {
  const ORDERED = [0, 50, 100, 150, 200, 250, 300, 350, 400];

  it("puts shuffled files where their content stands in the list", () => {
    // The names say 0, 2, 1, 3, …: the second and the third file were taken the other way round, and so were the last two.
    const given = [0, 2, 1, 3, 4, 5, 6, 8, 7];
    const frames = given.map((k, i) => screenshot(LIST, ORDERED[k], { tick: i }));
    const r = arrangeSeries(frames, AREA, "y");
    expect(r.order.map((i) => given[i])).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.torn).toEqual([]);
    expect(r.places.every((p) => p !== null)).toBe(true);
  });

  it("reads a series taken from the end of the list backwards", () => {
    const frames = ORDERED.slice().reverse().map((pos, i) => screenshot(LIST, pos, { tick: i }));
    const a = analyseSeries(frames);
    expect(a.kind).toBe("ok");
    if (a.kind !== "ok") return;
    expect(a.order.order).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0]);
  });

  it("orders frames whose step is longer than half of the area: a swapped pair does not overlap its far neighbour", () => {
    const given = [0, 150, 450, 300, 600, 750];
    const frames = given.map((pos, i) => screenshot(LIST, pos, { tick: i }));
    const r = arrangeSeries(frames, AREA, "y");
    expect(r.order).toEqual([0, 1, 3, 2, 4, 5]);
  });

  it("tells a frame taken mid-repaint by the columns that moved differently and keeps it at its place", () => {
    // Frame 3 shows position 150 in the left columns and 130 from x = 220 of the list on.
    const frames = ORDERED.map((pos, i) => screenshot(LIST, pos, { tick: i, tear: i === 3 ? { x: 220, pos: 130 } : undefined }));
    const r = arrangeSeries(frames, AREA, "y");
    expect(r.torn.map((t) => t.frame)).toEqual([3]);
    const t = r.torn[0];
    expect([2, 4]).toContain(t.ref);
    const shifts = t.bands.map((b) => Math.abs(b.shift));
    expect(Math.max(...shifts) - Math.min(...shifts)).toBe(20);
    expect(t.bands[0].at).toBeLessThan(t.bands[t.bands.length - 1].at);
    expect(r.order).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.places[3]).not.toBeNull();
  });

  it("stitches the series without the torn frame and without a gap", () => {
    const frames = ORDERED.map((pos, i) => screenshot(LIST, pos, { tick: i, tear: i === 3 ? { x: 220, pos: 130 } : undefined }));
    const clean = frames.filter((_, i) => i !== 3);
    const seams = fitSeams(clean, AREA, "y");
    expect(seams.map((x) => x.shift)).toEqual([50, 50, 100, 50, 50, 50, 50]);
    expect(seams.every((x) => !x.gap)).toBe(true);
  });

  it("joins a torn frame the author kept by its place, not as a gap", () => {
    const frames = ORDERED.map((pos, i) => screenshot(LIST, pos, { tick: i, tear: i === 3 ? { x: 220, pos: 130 } : undefined }));
    const r = arrangeSeries(frames, AREA, "y");
    const seams = fitSeams(frames, AREA, "y", r.places);
    expect(seams.every((x) => !x.gap)).toBe(true);
    expect(seams[2].shift + seams[3].shift).toBe(100);
  });

  it("bridges two runs by a torn frame the author kept, when only it overlaps both neighbours", () => {
    // Steps of 120 over an area of 200: without frame 2 its neighbours do not overlap.
    const pos = [0, 120, 240, 360, 480];
    const frames = pos.map((p, i) => screenshot(LIST, p, { tick: i, tear: i === 2 ? { x: 220, pos: 220 } : undefined }));
    const r = arrangeSeries(frames, AREA, "y");
    expect(r.torn.map((t) => t.frame)).toEqual([2]);
    expect(new Set(r.places.map((p) => p?.run)).size).toBe(1);
    expect(r.order).toEqual([0, 1, 2, 3, 4]);
    const seams = fitSeams(frames, AREA, "y", r.places);
    expect(seams.every((x) => !x.gap)).toBe(true);
    expect(seams[1].shift + seams[2].shift).toBe(240);
    // The rows of a torn frame disagree with its neighbours by design: that is not a spot of a neighbour.
    const torn = new Set(r.torn.map((t) => t.frame));
    const st = stitchSeries(frames, AREA, "y", seams.map((x) => x.shift), torn);
    expect(st.spots).toEqual([]);
    expect(st.gaps).toEqual([]);
    // Without it, the gap is real: the rows between are on the torn frame only.
    const clean = frames.filter((_, i) => i !== 2);
    expect(fitSeams(clean, AREA, "y").filter((x) => x.gap)).toHaveLength(1);
  });

  it("leaves a frame without a place where the author put it", () => {
    const other = listOf(AREA.w, 1000, 99);
    const frames = [0, 50, 100, 150].map((pos, i) => screenshot(LIST, pos, { tick: i }));
    frames.splice(2, 0, screenshot(other, 400, { tick: 9 }));
    const r = arrangeSeries(frames, AREA, "y");
    expect(r.places[2]).toBeNull();
    expect(r.torn).toEqual([]);
    expect(r.order.indexOf(2)).toBeGreaterThan(r.order.indexOf(1));
  });

  it("joins a frame that shows the same rows as its neighbour at the shift 0", () => {
    // The wheel moved, but the list had not repainted yet: two files show one position.
    const frames = [0, 50, 50, 100].map((pos, i) => screenshot(LIST, pos, { tick: i }));
    const r = arrangeSeries(frames, AREA, "y");
    expect(r.order).toEqual([0, 1, 2, 3]);
    const seams = fitSeams(frames, AREA, "y", r.places);
    expect(seams.map((x) => x.shift)).toEqual([50, 0, 50]);
    expect(seams.every((x) => !x.gap)).toBe(true);
  });

  it("follows the wheel back and forth: a frame joins the one it overlaps, however far apart they were taken", () => {
    const given = [0, 50, 100, 300, 350, 150, 200, 250];
    const frames = given.map((pos, i) => screenshot(LIST, pos, { tick: i }));
    const r = arrangeSeries(frames, AREA, "y");
    expect(r.order.map((i) => given[i])).toEqual([0, 50, 100, 150, 200, 250, 300, 350]);
    expect(new Set(r.places.map((p) => p?.run)).size).toBe(1);
  });

  it("tells the shift of a grid of equal icons by the names under them", () => {
    // Every 60 px the same picture, 48 px high, then a name of its own: the pictures alone fit a shift by any whole
    // number of lines, only the names tell the true one.
    const grid = blank(AREA.w, 1000);
    const r = rng(3);
    for (let k = 0; k * 60 < 1000; k += 1) {
      for (let c = 0; c < 3; c += 1) {
        for (let y = 0; y < 48; y += 1) fill(grid, { x: 20 + c * 110, y: k * 60 + y, w: 60, h: 1 }, 60 + ((y * 7) % 90));
        fill(grid, { x: 20 + c * 110 + Math.floor(r() * 20), y: k * 60 + 50, w: 15 + Math.floor(r() * 40), h: 8 }, 30);
      }
    }
    const frames = [0, 90, 180].map((pos, i) => screenshot(grid, pos, { tick: i }));
    const seams = fitSeams(frames, AREA, "y");
    expect(seams.map((x) => x.shift)).toEqual([90, 90]);
    expect(seams.every((x) => !x.ambiguous)).toBe(true);
  });

  it("orders a horizontal series by its axis", () => {
    const given = [0, 2, 1, 3, 4];
    const frames = given.map((k, i) => transposePixels(screenshot(LIST, ORDERED[k], { tick: i })));
    const r = arrangeSeries(frames, { x: AREA.y, y: AREA.x, w: AREA.h, h: AREA.w }, "x");
    expect(r.order.map((i) => given[i])).toEqual([0, 1, 2, 3, 4]);
  });
});
