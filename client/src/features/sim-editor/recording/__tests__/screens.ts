/**
 * @module features/sim-editor/recording/__tests__/screens
 * @description Small synthetic screens for the tests of the recording import: plain screens of different backgrounds,
 * rectangles painted on them, a page dimmed around a window and a list scrolled inside an area — enough for the
 * comparison, the roles and the stitching core to see what real frames show.
 */
import type { Pixels, Rect } from "../compare";

/** The size of a test screen. */
export const SCREEN = { w: 400, h: 300 } as const;

/** A seeded random number generator, so the screens are the same on every run. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * A plain screen of one grey.
 *
 * @param v - The grey level.
 * @param w - The width.
 * @param h - The height.
 * @returns The pixels.
 */
export function plain(v: number, w: number = SCREEN.w, h: number = SCREEN.h): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([v, v, v, 255], i * 4);
  return { data, width: w, height: h };
}

/**
 * A copy of a screen with a filled rectangle.
 *
 * @param px - The screen.
 * @param r - The rectangle; cut at the edge of the screen.
 * @param rgb - The colour.
 * @returns The new screen.
 */
export function paint(px: Pixels, r: Rect, rgb: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(px.data);
  for (let y = Math.max(0, r.y); y < Math.min(px.height, r.y + r.h); y++) {
    for (let x = Math.max(0, r.x); x < Math.min(px.width, r.x + r.w); x++) {
      data.set([...rgb, 255], (y * px.width + x) * 4);
    }
  }
  return { data, width: px.width, height: px.height };
}

/**
 * A page dimmed around a window drawn inside it: outside the window every channel is multiplied by `k`, inside the
 * window is white with a dark border and a dark line of text.
 *
 * @param page - The page.
 * @param win - The window.
 * @param k - The share of brightness left.
 * @returns The new screen.
 */
export function dimmedWith(page: Pixels, win: Rect, k: number): Pixels {
  const data = new Uint8ClampedArray(page.data);
  for (let i = 0; i < data.length; i += 4) {
    for (let ch = 0; ch < 3; ch++) data[i + ch] = Math.round(page.data[i + ch] * k);
  }
  let px: Pixels = { data, width: page.width, height: page.height };
  px = paint(px, win, [60, 60, 60]);
  px = paint(px, { x: win.x + 2, y: win.y + 2, w: win.w - 4, h: win.h - 4 }, [255, 255, 255]);
  return paint(px, { x: win.x + 12, y: win.y + 20, w: Math.round(win.w / 2), h: 8 }, [30, 30, 30]);
}

/** A long list: a row every 25 px with dark blocks of random width, like text. */
export function longList(w: number, h: number, seed: number): Pixels {
  let p = plain(250, w, h);
  const r = rng(seed);
  for (let k = 0; k * 25 < h; k++) {
    let x = 6 + Math.floor(r() * 20);
    while (x < w - 30) {
      const len = 8 + Math.floor(r() * 50);
      p = paintInPlace(p, { x, y: k * 25 + 8, w: Math.min(len, w - 10 - x), h: 10 }, 40);
      x += len + 6 + Math.floor(r() * 30);
    }
  }
  return p;
}

/** Fill a rectangle in place with a grey; returns the same pixels. */
function paintInPlace(p: Pixels, r: Rect, v: number): Pixels {
  for (let y = r.y; y < Math.min(p.height, r.y + r.h); y++) {
    for (let x = r.x; x < Math.min(p.width, r.x + r.w); x++) p.data.set([v, v, v], (y * p.width + x) * 4);
  }
  return p;
}

/** The area a {@link listScreen} shows its list in. */
export const LIST_AREA: Rect = { x: 20, y: 60, w: 340, h: 200 };

/**
 * A screen with a list scrolled to a position inside {@link LIST_AREA}, a fixed header above it and a clock in the
 * corner that ticks.
 *
 * @param list - The long list.
 * @param pos - The scroll position, px.
 * @param tick - The state of the clock.
 * @returns The screen.
 */
export function listScreen(list: Pixels, pos: number, tick = 0): Pixels {
  let p = plain(236);
  p = paint(p, { x: LIST_AREA.x, y: 30, w: LIST_AREA.w, h: 30 }, [220, 220, 220]);
  for (let y = 0; y < LIST_AREA.h; y++) {
    const src = (pos + y) * list.width * 4;
    p.data.set(list.data.subarray(src, src + LIST_AREA.w * 4), ((LIST_AREA.y + y) * p.width + LIST_AREA.x) * 4);
  }
  const v = 30 + (tick % 5) * 30;
  return paint(p, { x: 380, y: 4, w: 14, h: 8 }, [v, v, v]);
}
