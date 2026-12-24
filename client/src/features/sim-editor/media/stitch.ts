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
 * - The order of a series is found by its content (card 18.15), not by the names of its files: the shift of a pair is
 *   searched both ways, the frames stand by the position found, top to bottom. A frame without a place keeps the place
 *   the author gave it. A frame taken while the list was repainting is told by its seams: the shift is measured apart in
 *   vertical bands of the area, and bands that disagree beyond the tolerance of JPEG mean a torn frame.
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
    /** The seams between neighbouring frames in the order given, `frames.length − 1` of them. */
    seams: Seam[];
    /** The order the content gives and the torn frames. */
    order: SeriesOrder;
  };

/** Where a frame lies along the axis: the run of frames joined by their overlaps, and the position within it. */
export interface FramePlace {
  run: number;
  at: number;
}

/** A band of a torn frame: where it lies across the axis, screen pixels, and its shift from the reference frame. */
export interface TornBand {
  at: number;
  size: number;
  shift: number;
}

/** A frame taken while the list was repainting: its bands moved by different shifts. */
export interface TornFrame {
  /** The frame, by index. */
  frame: number;
  /** The frame the shifts are measured from. */
  ref: number;
  /** The bands that said something, across the axis in order. */
  bands: TornBand[];
}

/** The order a series takes by its content (card 18.15). */
export interface SeriesOrder {
  /** The indices of the frames in the order of the panorama. */
  order: number[];
  /** The place of every frame, by index; `null` — none was found, the frame keeps the place the author gave it. */
  places: (FramePlace | null)[];
  /** The torn frames, by index. */
  torn: TornFrame[];
}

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
/**
 * A shift short of {@link FIT} still places a pair for the search of the area when it reaches this share and no other
 * shift comes near it: the box of changes takes in the system's scroll bar next to the list, and the rows its thumb
 * crosses fail the overlap, since the thumb moves a few pixels while the rows move a step.
 */
const LONE_FIT = 0.5;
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
/** The least width of a band the shift of a torn frame is measured in; an area has 2..4 of them. */
const TORN_BAND = 48;
/** Bands whose shifts differ by more than this disagree: the frame is torn. */
const TORN_TOL = 3;
/** Neighbours this far apart in the given order are compared at first; runs that stay apart are compared further. */
const ORDER_REACH = 2;
/**
 * Frames that match at no shift by this share show the same rows: the list had not repainted yet, or the wheel moved
 * nothing. Such a pair joins at the shift 0, before any other shift that fits a list of repeating rows.
 */
const SAME = 0.98;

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
  /** The rows that carry something and match no other row of the frame further than {@link UNIQ_GAP}; lazy. */
  uniq?: Uint8Array;
}

/** Rows of a frame closer than this are parts of one line of text or one picture, not a repeat. */
const UNIQ_GAP = 16;

/** The rows of a frame no other row of it repeats: a grid of equal icons repeats its pictures, not its names. */
function uniqOf(p: Prints): Uint8Array {
  if (p.uniq) return p.uniq;
  const u = p.inf.slice();
  const rows = byMean(p, p.inf);
  for (let i = 0; i < rows.length; i += 1) {
    const y = rows[i];
    for (let j = i + 1; j < rows.length && p.mean[rows[j]] - p.mean[y] <= BIN_TOL; j += 1) {
      const z = rows[j];
      if (Math.abs(z - y) >= UNIQ_GAP && rowsMatch(p, y, p, z)) { u[y] = 0; u[z] = 0; }
    }
  }
  p.uniq = u;
  return u;
}

/** The rows of a frame — all, or those a mask marks — sorted by their mean, for the search of rows that may match. */
function byMean(p: Prints, mask?: Uint8Array): number[] {
  const out: number[] = [];
  for (let y = 0; y < p.mean.length; y += 1) if (!mask || mask[y]) out.push(y);
  return out.sort((x, y) => p.mean[x] - p.mean[y]);
}

/**
 * The rows that say something about a shift of two frames: those no other row of its frame repeats, when both frames
 * have enough of them, else every row that carries something. On a grid of equal icons the pictures match at every
 * shift by a whole row of the grid, and only the names tell the true one; a list with no repeats keeps all its rows.
 */
function telling(a: Prints, b: Prints): [Uint8Array, Uint8Array] {
  const ua = uniqOf(a);
  const ub = uniqOf(b);
  const enough = (u: Uint8Array, inf: Uint8Array) => {
    let n = 0;
    let m = 0;
    for (let i = 0; i < u.length; i += 1) { n += u[i]; m += inf[i]; }
    return n >= Math.max(6, u.length / 20) && n < m;
  };
  return enough(ua, a.inf) && enough(ub, b.inf) ? [ua, ub] : [a.inf, b.inf];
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
  // More bad bins than this fail the row whatever the rest: the search stops there.
  const most = n * (1 - ROW_SHARE);
  let inked = 0;
  let bad = 0;
  for (let k = 0; k < n; k += 1) {
    const va = a.f[ya * n + k];
    const vb = b.f[yb * n + k];
    if (Math.abs(va - a.bg[ya]) <= BIN_TOL && Math.abs(vb - b.bg[yb]) <= BIN_TOL) continue;
    inked += 1;
    if (Math.abs(va - vb) > BIN_TOL && (bad += 1) > most) return false;
  }
  return bad <= inked * (1 - ROW_SHARE);
}

/**
 * The matching rows of two frames at every shift both ways, index `d + h`: `ok` rows that match, `rows` rows that say
 * something. A row matches only rows of the same mean, so the rows are paired through their means sorted, not at every
 * shift: the search over all the pairs of a series stays quick.
 */
interface Scores {
  ok: Uint32Array;
  rows: Uint32Array;
}

const scoreCache = new WeakMap<Prints, WeakMap<Prints, Scores>>();

function scoresOf(a: Prints, b: Prints, h: number): Scores {
  const hit = scoreCache.get(a)?.get(b);
  if (hit) return hit;
  const [ra, rb] = telling(a, b);
  const size = 2 * h + 1;
  const ok = new Uint32Array(size);
  const rows = new Uint32Array(size);
  // Rows that say something at a shift d = ya − yb: those of a, those of b, less those counted twice.
  const ta: number[] = [];
  const tb: number[] = [];
  for (let y = 0; y < h; y += 1) { if (ra[y]) ta.push(y); if (rb[y]) tb.push(y); }
  const preA = new Uint32Array(h + 1);
  const preB = new Uint32Array(h + 1);
  for (let y = 0; y < h; y += 1) { preA[y + 1] = preA[y] + ra[y]; preB[y + 1] = preB[y] + rb[y]; }
  for (let d = -(h - 1); d < h; d += 1) {
    // The overlap: rows yb of b in [max(0, −d), min(h, h − d)), rows ya = yb + d of a.
    const lo = Math.max(0, -d);
    const hi = Math.min(h, h - d);
    rows[d + h] = preB[hi] - preB[lo] + preA[hi + d] - preA[lo + d];
  }
  for (const ya of ta) for (const yb of tb) rows[ya - yb + h] -= 1;
  const sortedB = byMean(b);
  const tellingB = byMean(b, rb);
  const scan = (list: number[], ya: number) => {
    const m = a.mean[ya];
    let lo = 0;
    let hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (b.mean[list[mid]] < m - BIN_TOL) lo = mid + 1; else hi = mid; }
    for (let i = lo; i < list.length && b.mean[list[i]] <= m + BIN_TOL; i += 1) {
      const yb = list[i];
      if (ra[ya] || rb[yb]) { if (rowsMatch(a, ya, b, yb)) ok[ya - yb + h] += 1; }
    }
  };
  for (let ya = 0; ya < h; ya += 1) scan(ra[ya] ? sortedB : tellingB, ya);
  const out = { ok, rows };
  if (!scoreCache.has(a)) scoreCache.set(a, new WeakMap());
  scoreCache.get(a)!.set(b, out);
  return out;
}

/** The shifts of one way that fit, best first: `sign` 1 — the second frame further on, −1 — the other way. */
function fitsOf(sc: Scores, h: number, sign: 1 | -1): ShiftFit[] {
  const rank = new Float32Array(h);
  const raw = new Float32Array(h);
  const rows = new Uint32Array(h);
  for (let d = 1; d <= h - MIN_OVERLAP; d += 1) {
    const inf = sc.rows[sign * d + h];
    if (inf < 3) continue;
    const ok = sc.ok[sign * d + h];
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

/** The shifts that fit two vertical frames within a rectangle, best first, and whether any fits. */
function fitPrints(a: Prints, b: Prints, h: number): ShiftFit[] {
  return fitsOf(scoresOf(a, b, h), h, 1);
}

/**
 * The best shift of two frames searched both ways: positive — the second frame shows the list further on. Forward wins a
 * tie: the order given is the first guess.
 */
function fitSigned(a: Prints, b: Prints, h: number): ShiftFit | null {
  const sc = scoresOf(a, b, h);
  const f = fitsOf(sc, h, 1)[0];
  const r = fitsOf(sc, h, -1)[0];
  if (!r) return f ?? null;
  const back = { shift: -r.shift, match: r.match };
  if (!f) return back;
  return r.match > f.match + NEAR ? back : f;
}

/**
 * The shift of two frames for the search of the area: the best one both ways when it fits, or when it reaches
 * {@link LONE_FIT} and every other shift with an overlap that says something matches less than half as well — a shift
 * by less than a line of text ({@link UNIQ_GAP}) is the same fit seen off by a few rows, not a rival. The seams
 * are fitted afterwards inside the area found, at {@link FIT}: a shift taken here only places the pair for the votes.
 */
function pairShift(a: Prints, b: Prints, h: number): number | null {
  const best = fitSigned(a, b, h);
  if (!best) return null;
  if (best.match >= FIT) return best.shift;
  if (best.match < LONE_FIT) return null;
  const sc = scoresOf(a, b, h);
  const rowsAt = sc.rows[best.shift + h];
  for (let d = -(h - MIN_OVERLAP); d <= h - MIN_OVERLAP; d += 1) {
    const inf = sc.rows[d + h];
    if (d === 0 || Math.abs(d - best.shift) < UNIQ_GAP || inf < Math.max(6, rowsAt / 4)) continue;
    if (sc.ok[d + h] / inf > best.match / 2) return null;
  }
  return best.shift;
}

/** The share of matching rows of two frames at a signed shift, and how many rows said something. */
function shareAt(a: Prints, b: Prints, h: number, shift: number): { share: number; rows: number } {
  const [p, q, d] = shift < 0 ? [b, a, -shift] : [a, b, shift];
  const [rp, rq] = telling(p, q);
  let inf = 0;
  let ok = 0;
  for (let y = 0; y + d < h; y += 1) {
    if (!rp[y + d] && !rq[y]) continue;
    inf += 1;
    if (rowsMatch(p, y + d, q, y)) ok += 1;
  }
  return { share: inf ? ok / inf : 0, rows: inf };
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
 * the area is not widened here: a still blank row there cannot be told from the window below the list, and rows that do
 * not move would spoil every overlap; only the scroll bar tells such rows apart (see {@link alongBar}).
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

/**
 * Stretches a span along the axis to the reach of the scroll bar next to the area. The bar is a band of at most
 * {@link MARGIN_REACH} columns right beside the area: it changes, yet does not move with the list, and its thumb runs
 * the whole height of the list's window. A short step moves the thumb along few rows, so the bar may fall under the
 * threshold of the box of changes; it is looked for beside the area, not in the box. When every frame starts the list at a blank stretch — a step that is a multiple of the row height —
 * those rows never change and never vote, so the row votes stop short of the window; the bar still reaches its edge.
 * The span is stretched only when every row between it and the bar's reach is blank in every frame (of the list's
 * background over the whole width of the area): a header or a footer carries something and is never taken. Without a
 * bar beside the area the span stays as it is.
 *
 * @param ls - Luminance planes of the frames.
 * @param area - The area found so far.
 * @param bg - Background luminance of the list.
 * @returns The rows of the area, `[top, bottom)`.
 */
function alongBar(ls: Lum[], area: Rect, bg: number): [number, number] {
  const { w, h } = ls[0];
  const bands: Array<[number, number]> = [
    [area.x + area.w, Math.min(w, area.x + area.w + MARGIN_REACH)],
    [Math.max(0, area.x - MARGIN_REACH), area.x],
  ];
  let lo = area.y;
  let hi = area.y + area.h;
  let reachLo = lo;
  let reachHi = hi;
  for (const [x0, x1] of bands) {
    const moved = (y: number) => {
      for (let k = 1; k < ls.length; k += 1) {
        const a = ls[k - 1];
        const b = ls[k];
        for (let x = x0; x < x1; x += 1) if (Math.abs(a.v[y * a.w + x] - b.v[y * b.w + x]) > PX_TOL) return true;
      }
      return false;
    };
    let y0 = -1;
    let y1 = -1;
    for (let y = 0; y < h; y += 1) if (moved(y)) { if (y0 < 0) y0 = y; y1 = y + 1; }
    if (y0 < 0 || x1 <= x0) continue;
    reachLo = Math.min(reachLo, y0);
    reachHi = Math.max(reachHi, y1);
  }
  const blank = (y: number) => ls.every((l) => {
    for (let x = area.x; x < area.x + area.w; x += 1) if (Math.abs(l.v[y * l.w + x] - bg) > MARGIN_TOL) return false;
    return true;
  });
  const clear = (from: number, to: number) => {
    for (let y = from; y < to; y += 1) if (!blank(y)) return false;
    return true;
  };
  if (reachLo < lo && clear(reachLo, lo)) lo = reachLo;
  if (reachHi > hi && clear(hi, reachHi)) hi = reachHi;
  return [lo, hi];
}

/** The area of a vertical series in luminance planes, from the box of changes. */
function areaOf(ls: Lum[], box: Rect): { area: Rect; changing: Rect[]; fixed: Rect[] } | null {
  const bg = backgroundOf(ls[0], box);
  const pairs: Pair[] = [];
  for (let k = 1; k < ls.length && pairs.length < 10; k += 1) {
    // The files may stand in any order (card 18.15): a pair scrolled back is a pair the other way round.
    const d = pairShift(printsOf(ls[k - 1], box), printsOf(ls[k], box), box.h);
    if (d !== null) pairs.push(d > 0 ? { a: ls[k - 1], b: ls[k], d } : { a: ls[k], b: ls[k - 1], d: -d });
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
  const [y0, y1] = alongBar(ls, area, bg);
  area = { ...area, y: y0, h: y1 - y0 };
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

/**
 * The seams of vertical luminance planes within an area; a gap gets the length the regular shift says is missing. With
 * the places of the frames, a seam that fits no shift but joins two frames of one run takes the difference of their
 * places: a torn frame the author kept joins its neighbours by its place.
 */
function seamsIn(ls: Lum[], area: Rect, places?: readonly (FramePlace | null)[]): Seam[] {
  const prints = ls.map((l) => printsOf(l, area));
  const seams = ls.slice(1).map((_, k) => {
    const same = shareAt(prints[k], prints[k + 1], area.h, 0).share;
    if (same >= SAME) return { shift: 0, found: 0, match: same, candidates: [], ambiguous: false, gap: false, missing: 0 };
    const s = seamOf(fitPrints(prints[k], prints[k + 1], area.h), area.h);
    if (s.gap && same >= FIT) return { ...s, shift: 0, found: 0, match: same, gap: false };
    const a = places?.[k];
    const b = places?.[k + 1];
    if (!s.gap || !a || !b || a.run !== b.run) return s;
    const d = b.at - a.at;
    if (d < 0 || d >= area.h) return s;
    return { ...s, shift: d, found: d, match: shareAt(prints[k], prints[k + 1], area.h, d).share, candidates: [], gap: false };
  });
  const regular = regularShift(seams);
  for (const s of seams) {
    if (!s.gap || regular === null) continue;
    s.missing = Math.max(0, regular * 2 - area.h);
    s.shift = s.found = area.h + s.missing;
  }
  return seams;
}

/** How two frames relate: they overlap at a shift, or their bands disagree (one of them is torn). */
type Relation = { kind: "fit"; shift: number } | { kind: "torn"; shift: number; bands: TornBand[] };

/** The bands of an area across the axis the shift of a torn frame is measured in; none for a narrow area. */
function bandsOf(area: Rect): Rect[] {
  const n = Math.min(4, Math.floor(area.w / TORN_BAND));
  if (n < 2) return [];
  return [...Array(n).keys()].map((k) => {
    const x0 = area.x + Math.round((k * area.w) / n);
    return { x: x0, y: area.y, w: area.x + Math.round(((k + 1) * area.w) / n) - x0, h: area.h };
  });
}

/**
 * How much of a pair {@link relate} looks at: `fit` — only the shift, for far pairs that join runs; `near` — and the
 * bands at that shift; `torn` — and, where no shift fits the whole rows, the own shift of every band.
 */
type Depth = "fit" | "near" | "torn";

/**
 * How frame `b` relates to frame `a`: the shift they overlap at, or the bands that moved differently. Where the whole
 * rows fit, a band that does not fit at that shift but fits at its own makes the pair torn; where no shift fits the whole
 * rows, bands that fit at different shifts do.
 */
function relate(pa: Prints, pb: Prints, ba: Prints[], bb: Prints[], bands: Rect[], h: number, depth: Depth): Relation | null {
  const same = shareAt(pa, pb, h, 0).share;
  const signed = same >= SAME ? null : fitSigned(pa, pb, h);
  const best = signed && signed.match >= FIT ? signed : same >= FIT ? { shift: 0, match: same } : signed;
  const band = (k: number, shift: number): TornBand => ({ at: bands[k].x, size: bands[k].w, shift });
  if (depth === "fit") return best && best.match >= FIT ? { kind: "fit", shift: best.shift } : null;
  if (best && best.match >= FIT) {
    let ok = 0;
    let off = 0;
    const out: TornBand[] = [];
    bands.forEach((_, k) => {
      const m = shareAt(ba[k], bb[k], h, best.shift);
      if (m.rows < 3) return;
      if (m.share >= FIT) { ok += 1; out.push(band(k, best.shift)); return; }
      if (m.share >= 0.5) return;
      const own = fitSigned(ba[k], bb[k], h);
      if (own && own.match >= FIT && Math.abs(own.shift - best.shift) > TORN_TOL) { off += 1; out.push(band(k, own.shift)); }
    });
    return ok && off ? { kind: "torn", shift: best.shift, bands: out } : { kind: "fit", shift: best.shift };
  }
  if (depth !== "torn") return null;
  const own: TornBand[] = [];
  bands.forEach((_, k) => {
    const f = fitSigned(ba[k], bb[k], h);
    if (f && f.match >= FIT) own.push(band(k, f.shift));
  });
  if (own.length < 2) return null;
  const shifts = own.map((x) => x.shift);
  if (Math.max(...shifts) - Math.min(...shifts) <= TORN_TOL) return null;
  return { kind: "torn", shift: own[0].shift, bands: own };
}

/** The order of vertical luminance planes within an area, and whether any two frames were joined. */
function arrangeIn(ls: Lum[], area: Rect): SeriesOrder & { linked: boolean } {
  const n = ls.length;
  const h = area.h;
  const bands = bandsOf(area);
  const prints = ls.map((l) => printsOf(l, area));
  const bandPrints = ls.map((l) => bands.map((r) => printsOf(l, r)));
  const rel = new Map<number, Relation | null>();
  const get = (i: number, j: number, depth: Depth = "near"): Relation | null => {
    const key = i * n + j;
    if (!rel.has(key)) rel.set(key, relate(prints[i], prints[j], bandPrints[i], bandPrints[j], bands, h, depth));
    return rel.get(key) ?? null;
  };
  const isFit = (i: number, j: number) => get(Math.min(i, j), Math.max(i, j))?.kind === "fit";
  for (let i = 0; i + 1 < n; i += 1) get(i, i + 1);
  for (let reach = 2; reach <= ORDER_REACH; reach += 1) {
    for (let i = 0; i + reach < n; i += 1) {
      if (!isFit(i, i + 1) || !isFit(i + reach - 1, i + reach)) get(i, i + reach);
    }
  }
  const edgesOf = (i: number) => [...rel.entries()].flatMap(([key, r]) => {
    const a = Math.floor(key / n);
    const b = key % n;
    if (!r || (a !== i && b !== i)) return [];
    return [{ other: a === i ? b : a, r, sign: a === i ? 1 : -1 }];
  });
  const fits = (i: number) => edgesOf(i).filter((e) => e.r.kind === "fit");
  // A frame its neighbours do not fit may be torn: only then its bands are searched each at its own shift.
  for (let i = 0; i < n; i += 1) {
    if (fits(i).length) continue;
    for (let j = Math.max(0, i - ORDER_REACH); j <= Math.min(n - 1, i + ORDER_REACH); j += 1) {
      if (j === i) continue;
      const key = Math.min(i, j) * n + Math.max(i, j);
      if (rel.get(key) === null) rel.delete(key);
      get(Math.min(i, j), Math.max(i, j), "torn");
    }
  }
  const tornSet = new Set<number>();
  for (let i = 0; i < n; i += 1) if (!fits(i).length && edgesOf(i).some((e) => e.r.kind === "torn")) tornSet.add(i);
  // Runs that stay apart are compared frame by frame, the nearest in the given order first: the wheel goes back and
  // forth, and a frame overlaps one taken long before it. A pair joins two runs once.
  const root = [...Array(n).keys()];
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i])));
  for (let i = 0; i < n; i += 1) for (const e of fits(i)) root[find(e.other)] = find(i);
  for (let dist = 2; dist < n; dist += 1) {
    for (let i = 0; i + dist < n; i += 1) {
      const j = i + dist;
      if (tornSet.has(i) || tornSet.has(j) || find(i) === find(j) || rel.has(i * n + j)) continue;
      // Far pairs only join runs: a torn frame is told by its neighbours.
      if (get(i, j, "fit")?.kind === "fit") root[find(j)] = find(i);
    }
  }
  const places: (FramePlace | null)[] = Array(n).fill(null);
  let runs = 0;
  let linked = false;
  for (let i = 0; i < n; i += 1) {
    if (places[i] || tornSet.has(i) || !fits(i).length) continue;
    const run = runs;
    runs += 1;
    places[i] = { run, at: 0 };
    const queue = [i];
    while (queue.length) {
      const c = queue.shift()!;
      for (const e of fits(c)) {
        if (places[e.other] || tornSet.has(e.other)) continue;
        places[e.other] = { run, at: places[c]!.at + e.sign * e.r.shift };
        linked = true;
        queue.push(e.other);
      }
    }
  }
  const torn: TornFrame[] = [];
  for (const i of tornSet) {
    const edge = edgesOf(i)
      .filter((e) => e.r.kind === "torn" && places[e.other] && !tornSet.has(e.other))
      .sort((x, y) => Math.abs(x.other - i) - Math.abs(y.other - i) || x.other - y.other)[0];
    if (!edge || edge.r.kind !== "torn") { torn.push({ frame: i, ref: -1, bands: [] }); continue; }
    const from = places[edge.other]!;
    const at = from.at - edge.sign * edge.r.shift;
    places[i] = { run: from.run, at };
    torn.push({ frame: i, ref: edge.other, bands: edge.r.bands.map((x) => ({ ...x, shift: -edge.sign * x.shift })) });
    // A torn frame that overlaps a frame of another run bridges the two: its neighbours may overlap only it, and the
    // author who checks it back gets one panorama. The run is moved by the shift the torn frame found.
    for (const e of edgesOf(i)) {
      const other = places[e.other];
      if (e.r.kind !== "torn" || !other || other.run === from.run || tornSet.has(e.other)) continue;
      const { run } = other;
      const move = at + e.sign * e.r.shift - other.at;
      places.forEach((pl, k) => { if (pl && pl.run === run) places[k] = { run: from.run, at: pl.at + move }; });
    }
  }
  // A run stands where the earliest of its frames was given; within it the frames stand by their places.
  const runKey = new Map<number, number>();
  places.forEach((p, i) => { if (p && !runKey.has(p.run)) runKey.set(p.run, i); });
  const key = (i: number) => (places[i] ? runKey.get(places[i]!.run)! : i);
  const order = [...Array(n).keys()].sort((a, b) => key(a) - key(b) || (places[a]?.at ?? 0) - (places[b]?.at ?? 0) || a - b);
  return { order, places, torn: torn.sort((a, b) => a.frame - b.frame), linked };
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
    const fy = fitSigned(printsOf(ly[0], change.box), printsOf(ly[1], change.box), change.box.h);
    const fx = fitSigned(printsOf(lx[0], flip(change.box)), printsOf(lx[1], flip(change.box)), change.box.w);
    along = (fx?.match ?? 0) > (fy?.match ?? 0) ? "x" : "y";
  }
  const ls = along === "y" ? ly : lx;
  const found = areaOf(ls, along === "y" ? change.box : flip(change.box));
  if (!found) return { kind: "same" };
  const seams = seamsIn(ls, found.area);
  const { linked, ...order } = arrangeIn(ls, found.area);
  if (!linked) return { kind: "same" };
  const back = (r: Rect) => (along === "y" ? r : flip(r));
  return {
    kind: "ok",
    axis: along,
    area: back(found.area),
    changing: found.changing.map(back),
    fixed: found.fixed.map(back),
    minor: change.minor,
    seams,
    order,
  };
}

/**
 * The order of a series within an area the author set (card 18.15).
 *
 * @param frames - The screenshots, in the order given.
 * @param area - The scrolled area, screen pixels.
 * @param axis - The axis of the series.
 * @returns The order of the panorama, the places of the frames and the torn frames; the bands of a torn frame lie
 * across the axis, in screen pixels.
 */
export function arrangeSeries(frames: readonly Pixels[], area: Rect, axis: ScrollAxis): SeriesOrder {
  const { linked: _linked, ...order } = arrangeIn(planesOf(frames, axis), axis === "y" ? area : flip(area));
  return order;
}

/**
 * The seams of a series within an area (card 18.7: the area is corrected on the first frame).
 *
 * @param frames - The screenshots in order.
 * @param area - The scrolled area, screen pixels.
 * @param axis - The axis of the series.
 * @param places - The places of the frames, from {@link arrangeSeries} over these frames: a seam no shift fits joins
 * two frames of one run by their places.
 * @returns The seams, `frames.length − 1` of them.
 */
export function fitSeams(frames: readonly Pixels[], area: Rect, axis: ScrollAxis, places?: readonly (FramePlace | null)[]): Seam[] {
  return seamsIn(planesOf(frames, axis), axis === "y" ? area : flip(area), places);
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
  return shift < 0 ? 0 : shareAt(printsOf(la, r), printsOf(lb, r), r.h, shift).share;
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
function stitchVertical(cut: Pixels[], shifts: readonly number[], torn?: ReadonlySet<number>): Stitched {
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
    // The rows of a torn frame disagree with its neighbours by design: no spot is looked for there (card 18.15).
    if (overlap === 0 || torn?.has(i) || torn?.has(i - 1)) continue;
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
 * @param torn - The frames taken mid-repaint the author kept, by index: their overlaps are not searched for spots.
 * @returns The panorama — `area.w` wide for a vertical series, `area.h` high for a horizontal one — with its seams,
 * gaps and spots along the axis.
 */
export function stitchSeries(frames: readonly Pixels[], area: Rect, axis: ScrollAxis, shifts: readonly number[], torn?: ReadonlySet<number>): Stitched {
  if (axis === "y") return stitchVertical(frames.map((f) => crop(f, area)), shifts, torn);
  const r = flip(area);
  const st = stitchVertical(frames.map((f) => crop(transposePixels(f), r)), shifts, torn);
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
