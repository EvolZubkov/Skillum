/**
 * @module features/sim-editor/media/stitch
 * @description The stitching core of step 10 (subsection 1.4 «Сборка длинного изображения в редакторе — без
 * нейромоделей», cards 18.7 and 18.8): pure functions over RGBA pixel arrays, so they run in node as in the browser.
 *
 * - The scrolled area is found by the shift of the rows, not by any difference of the frames: a coarse box of the
 *   strong changes, then the columns and rows whose pixels move by the shift of the series. A scroll bar that changes
 *   but does not move with the list, a fixed header and small spots outside the list (a clock, a cursor, a notification)
 *   do not widen it. Blank margins of the list's own background are taken in up to its edge.
 * - The shift between two frames is searched by fingerprints of the rows (averages of 8-px bins): the share of rows that
 *   match within a tolerance for JPEG and fractional scrolling. A spot in the overlap does not throw the shift off,
 *   because a few mismatched rows lower the share only a little. Two shifts that fit almost equally make a seam
 *   ambiguous; no shift that fits makes a gap, and the length not shot is estimated from the regular shift.
 * - The panorama takes every frame's new rows. Where two frames disagree inside an overlap, the version whose colours
 *   are common in the list wins (a cursor or a notification brings colours the list does not have); a spot that reaches
 *   out of the overlap has no other version there and is reported, never painted over.
 * - The screenshot of the scene is the median of the frames outside the area — what most frames show — and the first
 *   frame inside it.
 *
 * A horizontal series runs the same code on transposed pixels. No dependencies.
 */
import type { ScrollAxis } from "@shared/sim/contract";
import type { Pixels } from "../fragment/cut";

export type { Pixels };

/** A rectangle in pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A shift that fits a seam: how far the second frame is scrolled, and the share of the overlap's rows that match. */
export interface ShiftFit {
  shift: number;
  match: number;
}

/** A seam between two neighbouring frames of a series. */
export interface Seam {
  /** The shift the seam uses now. */
  shift: number;
  /** The shift the search found; «Вернуть найденный сдвиг» brings it back. */
  found: number;
  /** The share of matching rows at the found shift, 0..1. */
  match: number;
  /** The shifts that fit, best first. */
  candidates: ShiftFit[];
  /** Two shifts fit almost equally. */
  ambiguous: boolean;
  /** No shift fits: the frames do not overlap. */
  gap: boolean;
  /** For a gap: the estimated length not shot, px; 0 when it cannot be estimated. */
  missing: number;
}

/** What the analysis of a series says. */
export type SeriesAnalysis =
  | { kind: "few" }
  | { kind: "size"; odd: number[] }
  | { kind: "same" }
  | {
    kind: "ok";
    axis: ScrollAxis;
    /** The scrolled area in screen pixels: it becomes the frame of the element. */
    area: Rect;
    /** Changing strips next to the area that do not move with it (a scroll bar, a counter). */
    changing: Rect[];
    /** Fixed bands right next to the area (a table header). */
    fixed: Rect[];
    /** Small changes outside the area were left out (a clock, a cursor, a notification). */
    minor: boolean;
    /** The seams between neighbouring frames, `frames.length − 1` of them. */
    seams: Seam[];
  };

/** A spot of one frame that reaches out of an overlap: there is no other version of those rows. */
export interface StitchSpot {
  /** The frame with the spot, from 0. */
  frame: number;
  /** Where it is, in panorama pixels. */
  rect: Rect;
}

/** A gap of a series: the rows nobody shot. */
export interface StitchGap {
  /** The frame before the gap, from 0. */
  after: number;
  /** Where the gap starts along the axis, panorama pixels. */
  from: number;
  length: number;
}

/** A stitched panorama. */
export interface Stitched {
  pixels: Pixels;
  /** Where the new rows of frames 1.. begin along the axis, panorama pixels. */
  seams: number[];
  /** Where every frame begins along the axis. */
  offsets: number[];
  gaps: StitchGap[];
  spots: StitchSpot[];
}

/** The width of a bin of a row fingerprint. */
const BIN = 8;
/** Bins of two rows that differ by no more than this are the same (JPEG, fractional scrolling). */
const BIN_TOL = 10;
/** A row matches when this share of its bins that carry something does. */
const ROW_SHARE = 0.95;
/** A shift fits when this share of the overlap's rows matches. */
const FIT = 0.85;
/** Shifts within this share of the best one make a seam ambiguous. */
const NEAR = 0.03;
/** The least overlap the search tries. */
const MIN_OVERLAP = 8;
/** Pixels that differ by more than this in luminance changed. */
const PX_TOL = 20;
/** A pixel this far from the list's background carries ink. */
const INK = 30;
/** Columns and rows this close to the background are the list's blank margin. */
const MARGIN_TOL = 8;
/**
 * The margin of the list is taken in no further than this beyond the box of changes, unless it runs into an edge (see
 * {@link MARGIN_FAR}).
 */
const MARGIN_REACH = 24;
/**
 * A margin that ends in an edge — a column off the list's background: its border, the window — is taken in up to this
 * share of the area's width beyond the box: a short last column of a table leaves the list's edge far from its text.
 */
const MARGIN_FAR = 0.25;

/** A luminance plane. */
interface Lum {
  w: number;
  h: number;
  v: Uint8Array;
}

function lumOf(p: Pixels): Lum {
  const v = new Uint8Array(p.width * p.height);
  for (let i = 0, j = 0; i < v.length; i += 1, j += 4) {
    v[i] = (p.data[j] * 77 + p.data[j + 1] * 150 + p.data[j + 2] * 29) >> 8;
  }
  return { w: p.width, h: p.height, v };
}

/**
 * The pixels mirrored over the diagonal: a horizontal series becomes a vertical one.
 *
 * @param p - The pixels.
 * @returns New pixels, `height × width`.
 */
export function transposePixels(p: Pixels): Pixels {
  const data = new Uint8ClampedArray(p.data.length);
  for (let y = 0; y < p.height; y += 1) {
    for (let x = 0; x < p.width; x += 1) {
      const s = (y * p.width + x) * 4;
      const d = (x * p.height + y) * 4;
      data[d] = p.data[s]; data[d + 1] = p.data[s + 1]; data[d + 2] = p.data[s + 2]; data[d + 3] = p.data[s + 3];
    }
  }
  return { width: p.height, height: p.width, data };
}

const flip = (r: Rect): Rect => ({ x: r.y, y: r.x, w: r.h, h: r.w });

function crop(p: Pixels, r: Rect): Pixels {
  const data = new Uint8ClampedArray(r.w * r.h * 4);
  for (let y = 0; y < r.h; y += 1) {
    const from = ((r.y + y) * p.width + r.x) * 4;
    data.set(p.data.subarray(from, from + r.w * 4), y * r.w * 4);
  }
  return { width: r.w, height: r.h, data };
}

/** The most frequent luminance of a rectangle: the background of the list. */
function backgroundOf(l: Lum, r: Rect): number {
  const hist = new Uint32Array(256);
  for (let y = r.y; y < r.y + r.h; y += 1) for (let x = r.x; x < r.x + r.w; x += 1) hist[l.v[y * l.w + x]] += 1;
  let best = 0;
  for (let i = 1; i < 256; i += 1) if (hist[i] > hist[best]) best = i;
  return best;
}

/** The box of the strong changes between neighbouring frames, or `null` when nothing changes. */
function changeBox(ls: Lum[]): { box: Rect; minor: boolean } | null {
  const { w, h } = ls[0];
  const col = new Uint32Array(w);
  const row = new Uint32Array(h);
  for (let k = 1; k < ls.length; k += 1) {
    const a = ls[k - 1].v;
    const b = ls[k].v;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = y * w + x;
        if (Math.abs(a[i] - b[i]) > PX_TOL) { col[x] += 1; row[y] += 1; }
      }
    }
  }
  const span = (c: Uint32Array): [number, number] | null => {
    let max = 0;
    for (const n of c) max = Math.max(max, n);
    if (max === 0) return null;
    const lim = max * 0.15;
    let lo = -1;
    let hi = -1;
    for (let i = 0; i < c.length; i += 1) if (c[i] >= lim) { if (lo < 0) lo = i; hi = i; }
    return [lo, hi + 1];
  };
  const xs = span(col);
  const ys = span(row);
  if (!xs || !ys) return null;
  const box = { x: xs[0], y: ys[0], w: xs[1] - xs[0], h: ys[1] - ys[0] };
  let minor = false;
  for (let x = 0; x < w && !minor; x += 1) if (col[x] > 0 && (x < box.x || x >= box.x + box.w)) minor = true;
  for (let y = 0; y < h && !minor; y += 1) if (row[y] > 0 && (y < box.y || y >= box.y + box.h)) minor = true;
  return { box, minor };
}

/**
 * Row fingerprints of a rectangle: bins of averaged luminance, the mean, the background of the row (its median bin) and
 * whether the row carries anything.
 */
interface Prints {
  bins: number;
  f: Float32Array;
  mean: Float32Array;
  bg: Float32Array;
  inf: Uint8Array;
}

function printsOf(l: Lum, r: Rect): Prints {
  const bins = Math.max(1, Math.ceil(r.w / BIN));
  const f = new Float32Array(r.h * bins);
  const mean = new Float32Array(r.h);
  const bg = new Float32Array(r.h);
  const inf = new Uint8Array(r.h);
  for (let y = 0; y < r.h; y += 1) {
    let lo = 255;
    let hi = 0;
    let sum = 0;
    for (let b = 0; b < bins; b += 1) {
      const x0 = r.x + b * BIN;
      const x1 = Math.min(r.x + r.w, x0 + BIN);
      let s = 0;
      for (let x = x0; x < x1; x += 1) s += l.v[(r.y + y) * l.w + x];
      const m = s / (x1 - x0);
      f[y * bins + b] = m;
      sum += m;
      lo = Math.min(lo, m);
      hi = Math.max(hi, m);
    }
    mean[y] = sum / bins;
    inf[y] = hi - lo > 24 ? 1 : 0;
    bg[y] = f.slice(y * bins, (y + 1) * bins).sort()[bins >> 1];
  }
  return { bins, f, mean, bg, inf };
}

/**
 * Does row `ya` of `a` match row `yb` of `b`? Only the bins that carry something in either row count: a sparse row —
 * a short name in a wide list — is mostly background, and the background of two different rows always agrees.
 */
function rowsMatch(a: Prints, ya: number, b: Prints, yb: number): boolean {
  if (Math.abs(a.mean[ya] - b.mean[yb]) > BIN_TOL) return false;
  const n = a.bins;
  let inked = 0;
  let bad = 0;
  for (let k = 0; k < n; k += 1) {
    const va = a.f[ya * n + k];
    const vb = b.f[yb * n + k];
    if (Math.abs(va - a.bg[ya]) <= BIN_TOL && Math.abs(vb - b.bg[yb]) <= BIN_TOL) continue;
    inked += 1;
    if (Math.abs(va - vb) > BIN_TOL) bad += 1;
  }
  return bad <= inked * (1 - ROW_SHARE);
}

/** The shifts that fit two vertical frames within a rectangle, best first, and whether any fits. */
function fitPrints(a: Prints, b: Prints, h: number): ShiftFit[] {
  const rank = new Float32Array(h);
  const raw = new Float32Array(h);
  const rows = new Uint32Array(h);
  for (let d = 1; d <= h - MIN_OVERLAP; d += 1) {
    let inf = 0;
    let ok = 0;
    for (let y = 0; y + d < h; y += 1) {
      if (!a.inf[y + d] && !b.inf[y]) continue;
      inf += 1;
      if (rowsMatch(a, y + d, b, y)) ok += 1;
    }
    if (inf < 3) continue;
    rows[d] = inf;
    raw[d] = ok / inf;
    rank[d] = ok / (inf + 2);
  }
  let best = 0;
  for (let d = 1; d < h; d += 1) if (rank[d] > rank[best]) best = d;
  if (best === 0) return [];
  const out: ShiftFit[] = [];
  for (let d = 1; d < h; d += 1) {
    // A rival shift needs an overlap that says something: a few rows at the edge match by chance.
    if (raw[d] < FIT || raw[d] < raw[best] - NEAR || (d !== best && rows[d] < Math.max(6, rows[best] / 4))) continue;
    if (rank[d] < rank[d - 1] || (d + 1 < h && rank[d] < rank[d + 1])) continue;
    if (out.some((o) => Math.abs(o.shift - d) < 4)) continue;
    out.push({ shift: d, match: raw[d] });
  }
  if (!out.length) out.push({ shift: best, match: raw[best] });
  return out.sort((x, y) => rank[y.shift] - rank[x.shift]);
}

/**
 * The shifts that fit two neighbouring frames of a series within the scrolled area.
 *
 * @param a - The earlier frame.
 * @param b - The later frame.
 * @param area - The scrolled area, screen pixels.
 * @param axis - The axis of the series.
 * @returns The shifts, best first; the first one fits when its `match` reaches 0.85.
 */
export function fitShift(a: Pixels, b: Pixels, area: Rect, axis: ScrollAxis): { candidates: ShiftFit[] } {
  const ta = axis === "y" ? a : transposePixels(a);
  const tb = axis === "y" ? b : transposePixels(b);
  const r = axis === "y" ? area : flip(area);
  return { candidates: fitPrints(printsOf(lumOf(ta), r), printsOf(lumOf(tb), r), r.h) };
}

/** The seam of two frames from the shifts that fit. */
function seamOf(c: ShiftFit[], h: number): Seam {
  const best = c[0];
  const gap = !best || best.match < FIT;
  const near = gap ? [] : c.filter((x) => x.match >= FIT);
  return {
    shift: gap ? h : best.shift,
    found: gap ? h : best.shift,
    match: best?.match ?? 0,
    candidates: near,
    ambiguous: near.length > 1,
    gap,
    missing: 0,
  };
}

/** Class of a column or row of the area: it moves with the list, it does not, or it says nothing. */
type Vote = 1 | -1 | 0;

/** The longest «does not move» stretch {@link runOf} reads as noise when it sits between lines that do not object. */
const LONE_STILL = 2;

/**
 * The longest run without a «does not move» vote, trimmed to the votes that move; `within`, when given, lets the run
 * keep its silent ends inside that span — blank lines of the list say nothing, yet they belong to it. A stretch of at
 * most {@link LONE_STILL} such votes inside the run says nothing either: at a fractional scale of the screen the edge of
 * the list falls in the middle of a pixel line, the line is the list blended with the window, and the line its partner
 * is compared with objects. A fixed header or footer is tens of lines and still cuts the run.
 */
function runOf(raw: Vote[], within?: [number, number]): [number, number] | null {
  const votes = raw.slice();
  for (let i = 0; i < votes.length;) {
    if (votes[i] >= 0) { i += 1; continue; }
    let j = i;
    while (j < votes.length && votes[j] < 0) j += 1;
    if (i > 0 && j < votes.length && j - i <= LONE_STILL) votes.fill(0, i, j);
    i = j;
  }
  let best: [number, number] | null = null;
  let whole: [number, number] = [0, 0];
  let bestGood = 0;
  let i = 0;
  while (i < votes.length) {
    if (votes[i] < 0) { i += 1; continue; }
    let j = i;
    let good = 0;
    let first = -1;
    let last = -1;
    while (j < votes.length && votes[j] >= 0) {
      if (votes[j] > 0) { good += 1; if (first < 0) first = j; last = j; }
      j += 1;
    }
    if (good > bestGood) { bestGood = good; best = [first, last + 1]; whole = [i, j]; }
    i = j;
  }
  if (!best || !within) return best;
  return [Math.min(best[0], Math.max(whole[0], within[0])), Math.max(best[1], Math.min(whole[1], within[1]))];
}

/** Pairs of frames with their shifts, for the votes. */
interface Pair {
  a: Lum;
  b: Lum;
  d: number;
}

/** Columns of a box: does a column move by the shift of its pair? */
function columnVotes(pairs: Pair[], box: Rect, bg: number): Vote[] {
  const votes: Vote[] = [];
  for (let x = box.x; x < box.x + box.w; x += 1) {
    let n = 0;
    let m = 0;
    for (const { a, b, d } of pairs) {
      for (let y = box.y; y + d < box.y + box.h; y += 1) {
        const va = a.v[(y + d) * a.w + x];
        const vb = b.v[y * b.w + x];
        if (Math.abs(va - bg) <= INK && Math.abs(vb - bg) <= INK) continue;
        n += 1;
        if (Math.abs(va - vb) <= PX_TOL) m += 1;
      }
    }
    votes.push(n < 3 ? 0 : m / n >= 0.8 ? 1 : m / n < 0.5 ? -1 : 0);
  }
  return votes;
}

/**
 * Rows of a span: does a row move by the shift of its pair? A row is compared forward — with the row the earlier frame
 * shows it at — and back, and the better way decides: an edge row of the list has its partner only one way, the other
 * one falls out of the list. A partner is taken only inside `known`, the area found so far: the span reaches past it,
 * and a partner out there may be the window around the list, which says nothing about the row.
 */
function rowVotes(pairs: Pair[], box: Rect, known: Rect, bg: number): Vote[] {
  const votes: Vote[] = [];
  for (let y = box.y; y < box.y + box.h; y += 1) {
    const n = [0, 0];
    const m = [0, 0];
    for (const { a, b, d } of pairs) {
      const ways: Array<[Lum, number, Lum, number]> = [[a, y + d, b, y], [b, y - d, a, y]];
      ways.forEach(([la, ya, lb, yb], k) => {
        if (ya < known.y || ya >= known.y + known.h) return;
        for (let x = box.x; x < box.x + box.w; x += 1) {
          const va = la.v[ya * la.w + x];
          const vb = lb.v[yb * lb.w + x];
          if (Math.abs(va - bg) <= INK && Math.abs(vb - bg) <= INK) continue;
          n[k] += 1;
          if (Math.abs(va - vb) <= PX_TOL) m[k] += 1;
        }
      });
    }
    const share = Math.max(n[0] >= 3 ? m[0] / n[0] : -1, n[1] >= 3 ? m[1] / n[1] : -1);
    votes.push(share < 0 ? 0 : share >= 0.8 ? 1 : share < 0.5 ? -1 : 0);
  }
  return votes;
}

/**
 * Widens a span across the axis over the margin of the list: lines mostly of its background in every frame. Inside the
 * box of changes it goes as far as such lines go — up to the scroll bar next to the list — and beyond the box no further
 * than {@link MARGIN_REACH}, so a list on a background of its own colour does not swallow the window, unless the margin
 * ends in an edge of the list within {@link MARGIN_FAR} (the caller decides by the limits it gives). Along the axis
 * the area is not widened: a still blank row there cannot be told from the window below the list, and rows that do not
 * move would spoil every overlap.
 */
function widen(ls: Lum[], lo: number, hi: number, min: number, max: number, bg: number, line: (l: Lum, i: number) => Uint8Array | number[]): [number, number] {
  const blank = (i: number) => ls.every((l) => {
    const v = line(l, i);
    let ok = 0;
    for (const x of v) if (Math.abs(x - bg) <= MARGIN_TOL) ok += 1;
    return ok >= v.length * 0.6;
  });
  while (lo > min && blank(lo - 1)) lo -= 1;
  while (hi < max && blank(hi)) hi += 1;
  return [lo, hi];
}

/** The area of a vertical series in luminance planes, from the box of changes. */
function areaOf(ls: Lum[], box: Rect): { area: Rect; changing: Rect[]; fixed: Rect[] } | null {
  const first = fitPrints(printsOf(ls[0], box), printsOf(ls[1], box), box.h)[0];
  const bg = backgroundOf(ls[0], box);
  const pairs: Pair[] = [];
  for (let k = 1; k < ls.length && pairs.length < 10; k += 1) {
    const c = k === 1 ? first : fitPrints(printsOf(ls[k - 1], box), printsOf(ls[k], box), box.h)[0];
    if (c && c.match >= FIT) pairs.push({ a: ls[k - 1], b: ls[k], d: c.shift });
  }
  if (!pairs.length) return null;
  let area = { ...box };
  for (let pass = 0; pass < 2; pass += 1) {
    const cols = runOf(columnVotes(pairs, area, bg));
    if (!cols) return null;
    area = { ...area, x: area.x + cols[0], w: cols[1] - cols[0] };
    // The rows are voted on a span longer than the box of changes: the edge rows of a list change less often than its
    // middle and fall under the threshold of the box, though they move with the list all the same.
    const ext = pass === 0 ? Math.round(area.h / 4) : 0;
    const top = Math.max(0, area.y - ext);
    const span = { ...area, y: top, h: Math.min(ls[0].h, area.y + area.h + ext) - top };
    const rows = runOf(rowVotes(pairs, span, area, bg), [box.y - span.y, box.y + box.h - span.y]);
    if (!rows) return null;
    area = { ...area, y: span.y + rows[0], h: rows[1] - rows[0] };
  }
  const { w } = ls[0];
  const colLine = (l: Lum, x: number) => { const out: number[] = []; for (let y = area.y; y < area.y + area.h; y += 1) out.push(l.v[y * l.w + x]); return out; };
  // The margin is taken in up to the far limit, and kept past the old reach only when it stopped at an edge before the
  // far limit: a margin that runs on to it may be a window of the list's own colour.
  const left = Math.min(box.x, area.x);
  const right = Math.max(box.x + box.w, area.x + area.w);
  const far = Math.max(MARGIN_REACH, Math.round(area.w * MARGIN_FAR));
  const farMin = Math.max(0, left - far);
  const farMax = Math.min(w, right + far);
  let [x0, x1] = widen(ls, area.x, area.x + area.w, farMin, farMax, bg, colLine);
  if (x0 <= farMin) x0 = Math.max(x0, left - MARGIN_REACH);
  if (x1 >= farMax) x1 = Math.min(x1, right + MARGIN_REACH);
  area = { ...area, x: x0, w: x1 - x0 };
  if (area.h < MIN_OVERLAP * 2 || area.w < BIN) return null;
  const changing: Rect[] = [];
  if (box.x + box.w > area.x + area.w) changing.push({ x: area.x + area.w, y: box.y, w: box.x + box.w - area.x - area.w, h: box.h });
  if (box.x < area.x) changing.push({ x: box.x, y: box.y, w: area.x - box.x, h: box.h });
  if (box.y < area.y) changing.push({ x: area.x, y: box.y, w: area.w, h: area.y - box.y });
  if (box.y + box.h > area.y + area.h) changing.push({ x: area.x, y: area.y + area.h, w: area.w, h: box.y + box.h - area.y - area.h });
  return { area, changing, fixed: fixedBands(ls, area, bg) };
}

/** Bands right above and below the area that never change and carry something: a table header, a footer. */
function fixedBands(ls: Lum[], area: Rect, bg: number): Rect[] {
  const { h } = ls[0];
  const reach = Math.round(h / 4);
  const still = (y: number) => {
    for (let x = area.x; x < area.x + area.w; x += 1) {
      const v0 = ls[0].v[y * ls[0].w + x];
      for (let k = 1; k < ls.length; k += 1) if (Math.abs(ls[k].v[y * ls[k].w + x] - v0) > PX_TOL) return false;
    }
    return true;
  };
  const inked = (y: number) => {
    for (let x = area.x; x < area.x + area.w; x += 1) if (Math.abs(ls[0].v[y * ls[0].w + x] - bg) > INK / 2) return true;
    return false;
  };
  const scan = (from: number, step: 1 | -1): number | null => {
    let edge: number | null = null;
    let quiet = 0;
    for (let i = 0, y = from; i < reach && y >= 0 && y < h; i += 1, y += step) {
      if (!still(y)) break;
      if (inked(y)) { edge = y; quiet = 0; } else if ((quiet += 1) >= 24) break;
    }
    return edge;
  };
  const out: Rect[] = [];
  const top = scan(area.y - 1, -1);
  if (top !== null) out.push({ x: area.x, y: top, w: area.w, h: area.y - top });
  const bottom = scan(area.y + area.h, 1);
  if (bottom !== null) out.push({ x: area.x, y: area.y + area.h, w: area.w, h: bottom + 1 - area.y - area.h });
  return out;
}

/** The median of the shifts that fit, for the length of a gap. */
function regularShift(seams: Seam[]): number | null {
  const s = seams.filter((x) => !x.gap).map((x) => x.shift).sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null;
}

/** The seams of vertical luminance planes within an area; a gap gets the length the regular shift says is missing. */
function seamsIn(ls: Lum[], area: Rect): Seam[] {
  const seams = ls.slice(1).map((l, k) => seamOf(fitPrints(printsOf(ls[k], area), printsOf(l, area), area.h), area.h));
  const regular = regularShift(seams);
  for (const s of seams) {
    if (!s.gap || regular === null) continue;
    s.missing = Math.max(0, regular * 2 - area.h);
    s.shift = s.found = area.h + s.missing;
  }
  return seams;
}

/** Luminance planes of frames, transposed for a horizontal series. */
const planesOf = (frames: readonly Pixels[], axis: ScrollAxis): Lum[] => frames.map((f) => lumOf(axis === "y" ? f : transposePixels(f)));

/**
 * Analyses a series of screenshots: the axis, the scrolled area, what is left out, and the seams.
 *
 * @param frames - The screenshots in order.
 * @param axis - The axis the author chose; found from the frames when absent.
 * @returns The analysis: `few` under two frames, `size` when sizes differ (the odd frames by index), `same` when the
 * frames do not scroll, else the area and the seams.
 */
export function analyseSeries(frames: readonly Pixels[], axis?: ScrollAxis): SeriesAnalysis {
  if (frames.length < 2) return { kind: "few" };
  const sizes = new Map<string, number>();
  for (const f of frames) sizes.set(`${f.width}x${f.height}`, (sizes.get(`${f.width}x${f.height}`) ?? 0) + 1);
  if (sizes.size > 1) {
    const main = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0][0];
    return { kind: "size", odd: frames.flatMap((f, i) => (`${f.width}x${f.height}` === main ? [] : [i])) };
  }
  const ly = frames.map(lumOf);
  const change = changeBox(ly);
  if (!change) return { kind: "same" };
  const lx = ly.map((l) => lumOf(transposePixels({ width: l.w, height: l.h, data: grey(l) })));
  let along = axis;
  if (!along) {
    const fy = fitPrints(printsOf(ly[0], change.box), printsOf(ly[1], change.box), change.box.h)[0];
    const fx = fitPrints(printsOf(lx[0], flip(change.box)), printsOf(lx[1], flip(change.box)), change.box.w)[0];
    along = (fx?.match ?? 0) > (fy?.match ?? 0) ? "x" : "y";
  }
  const ls = along === "y" ? ly : lx;
  const found = areaOf(ls, along === "y" ? change.box : flip(change.box));
  if (!found) return { kind: "same" };
  const seams = seamsIn(ls, found.area);
  if (seams.every((s) => s.gap)) return { kind: "same" };
  const back = (r: Rect) => (along === "y" ? r : flip(r));
  return {
    kind: "ok",
    axis: along,
    area: back(found.area),
    changing: found.changing.map(back),
    fixed: found.fixed.map(back),
    minor: change.minor,
    seams,
  };
}

/**
 * The seams of a series within an area the author set (card 18.7: the area is corrected on the first frame).
 *
 * @param frames - The screenshots in order.
 * @param area - The scrolled area, screen pixels.
 * @param axis - The axis of the series.
 * @returns The seams, `frames.length − 1` of them.
 */
export function fitSeams(frames: readonly Pixels[], area: Rect, axis: ScrollAxis): Seam[] {
  return seamsIn(planesOf(frames, axis), axis === "y" ? area : flip(area));
}

/**
 * The share of matching rows of two frames at a shift the author typed or dragged a seam to.
 *
 * @param a - The earlier frame.
 * @param b - The later frame.
 * @param area - The scrolled area, screen pixels.
 * @param axis - The axis of the series.
 * @param shift - The shift.
 * @returns The share 0..1; 0 without an overlap or without rows that carry anything.
 */
export function matchAt(a: Pixels, b: Pixels, area: Rect, axis: ScrollAxis, shift: number): number {
  const [la, lb] = planesOf([a, b], axis);
  const r = axis === "y" ? area : flip(area);
  const pa = printsOf(la, r);
  const pb = printsOf(lb, r);
  let inf = 0;
  let ok = 0;
  for (let y = 0; y + shift < r.h; y += 1) {
    if (shift < 0 || (!pa.inf[y + shift] && !pb.inf[y])) continue;
    inf += 1;
    if (rowsMatch(pa, y + shift, pb, y)) ok += 1;
  }
  return inf ? ok / inf : 0;
}

/** A luminance plane as grey RGBA, to transpose it with {@link transposePixels}. */
function grey(l: Lum): Uint8ClampedArray {
  const d = new Uint8ClampedArray(l.v.length * 4);
  for (let i = 0; i < l.v.length; i += 1) { d[i * 4] = l.v[i]; d[i * 4 + 1] = l.v[i]; d[i * 4 + 2] = l.v[i]; d[i * 4 + 3] = 255; }
  return d;
}

/** How common the colours of a frame are: a histogram of colours quantized to 4 bits a channel. */
function paletteOf(ps: Pixels[]): Uint32Array {
  const hist = new Uint32Array(4096);
  for (const p of ps) for (let i = 0; i < p.data.length; i += 4) hist[((p.data[i] >> 4) << 8) | ((p.data[i + 1] >> 4) << 4) | (p.data[i + 2] >> 4)] += 1;
  return hist;
}

const colourKey = (d: Uint8ClampedArray, i: number) => ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);

/** Cells of 4 px flagged where two versions disagree, joined into blobs. */
function blobsOf(mask: Uint8Array, w: number, h: number): Rect[] {
  const C = 4;
  const cw = Math.ceil(w / C);
  const ch = Math.ceil(h / C);
  const cell = new Uint8Array(cw * ch);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (mask[y * w + x]) cell[Math.floor(y / C) * cw + Math.floor(x / C)] = 1;
  const seen = new Uint8Array(cw * ch);
  const out: Rect[] = [];
  for (let i = 0; i < cell.length; i += 1) {
    if (!cell[i] || seen[i]) continue;
    let x0 = cw;
    let y0 = ch;
    let x1 = -1;
    let y1 = -1;
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      const cx = c % cw;
      const cy = Math.floor(c / cw);
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
          const n = ny * cw + nx;
          if (cell[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
        }
      }
    }
    const x = x0 * C;
    const y = y0 * C;
    out.push({ x, y, w: Math.min(w, (x1 + 1) * C) - x, h: Math.min(h, (y1 + 1) * C) - y });
  }
  return out;
}

/** Vertical stitching of frames cropped to the area. */
function stitchVertical(cut: Pixels[], shifts: readonly number[]): Stitched {
  const { width: w, height: h } = cut[0];
  const offsets = [0];
  for (const s of shifts) offsets.push(offsets[offsets.length - 1] + s);
  const total = offsets[offsets.length - 1] + h;
  const data = new Uint8ClampedArray(w * total * 4);
  const seams: number[] = [];
  const gaps: StitchGap[] = [];
  const spots: StitchSpot[] = [];
  const palette = paletteOf(cut);
  data.set(cut[0].data, 0);
  for (let i = 1; i < cut.length; i += 1) {
    const shift = shifts[i - 1];
    const o = offsets[i];
    const overlap = Math.max(0, h - shift);
    seams.push(o + overlap);
    if (overlap === 0) gaps.push({ after: i - 1, from: offsets[i - 1] + h, length: shift - h });
    data.set(cut[i].data.subarray(overlap * w * 4), (o + overlap) * w * 4);
    if (overlap === 0) continue;
    const older = cut[i - 1];
    const newer = cut[i];
    const mask = new Uint8Array(w * overlap);
    let bad = 0;
    for (let r = 0; r < overlap; r += 1) {
      for (let x = 0; x < w; x += 1) {
        const a = ((shift + r) * w + x) * 4;
        const b = (r * w + x) * 4;
        const diff = Math.abs(older.data[a] - newer.data[b]) + Math.abs(older.data[a + 1] - newer.data[b + 1]) + Math.abs(older.data[a + 2] - newer.data[b + 2]);
        if (diff > PX_TOL * 3) { mask[r * w + x] = 1; bad += 1; }
      }
    }
    // A shift that is off makes the whole overlap disagree: that is the seam to fix, not a spot.
    if (bad === 0 || bad > w * overlap * 0.05) continue;
    for (const blob of blobsOf(mask, w, overlap)) {
      let common = 0;
      let n = 0;
      for (let r = blob.y; r < blob.y + blob.h; r += 1) {
        for (let x = blob.x; x < blob.x + blob.w; x += 1) {
          if (!mask[r * w + x]) continue;
          n += 1;
          common += Math.log1p(palette[colourKey(older.data, ((shift + r) * w + x) * 4)]) - Math.log1p(palette[colourKey(newer.data, (r * w + x) * 4)]);
        }
      }
      const dirty = n && common < 0 ? i - 1 : i;
      if (dirty === i - 1) {
        // The older frame carries the spot: its rows of the blob give way to the newer frame's.
        for (let r = blob.y; r < blob.y + blob.h; r += 1) {
          const src = (r * w + blob.x) * 4;
          data.set(newer.data.subarray(src, src + blob.w * 4), ((o + r) * w + blob.x) * 4);
        }
      }
      const reaches = dirty === i ? blob.y + blob.h >= overlap : blob.y === 0;
      if (reaches) spots.push({ frame: dirty, rect: { x: blob.x, y: o + blob.y, w: blob.w, h: blob.h } });
    }
  }
  return { pixels: { width: w, height: total, data }, seams, offsets, gaps, spots };
}

/**
 * Stitches a series into a panorama with the shifts the author accepted.
 *
 * @param frames - The screenshots in order.
 * @param area - The scrolled area, screen pixels.
 * @param axis - The axis of the series.
 * @param shifts - The shift of every seam, `frames.length − 1` of them; a shift not shorter than the area is a gap.
 * @returns The panorama — `area.w` wide for a vertical series, `area.h` high for a horizontal one — with its seams,
 * gaps and spots along the axis.
 */
export function stitchSeries(frames: readonly Pixels[], area: Rect, axis: ScrollAxis, shifts: readonly number[]): Stitched {
  if (axis === "y") return stitchVertical(frames.map((f) => crop(f, area)), shifts);
  const r = flip(area);
  const st = stitchVertical(frames.map((f) => crop(transposePixels(f), r)), shifts);
  return { ...st, pixels: transposePixels(st.pixels), spots: st.spots.map((s) => ({ ...s, rect: flip(s.rect) })) };
}

/**
 * The screenshot of the scene a series gives (card 18.7, a panorama inserted on a scene without a screenshot): outside
 * the area every pixel takes the median of the frames — what most of them show, so a cursor or a notification on one or
 * two frames is not there — and the first frame inside it.
 *
 * @param frames - The screenshots in order, of one size.
 * @param area - The scrolled area.
 * @returns The screenshot.
 */
export function sceneShot(frames: readonly Pixels[], area: Rect): Pixels {
  const { width: w, height: h } = frames[0];
  const data = new Uint8ClampedArray(w * h * 4);
  const vals = new Uint8Array(frames.length);
  const mid = Math.floor((frames.length - 1) / 2);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = (y * w + x) * 4;
      const inside = x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h;
      for (let c = 0; c < 3; c += 1) {
        if (inside) { data[i + c] = frames[0].data[i + c]; continue; }
        for (let k = 0; k < frames.length; k += 1) vals[k] = frames[k].data[i + c];
        vals.sort();
        data[i + c] = vals[mid];
      }
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}
