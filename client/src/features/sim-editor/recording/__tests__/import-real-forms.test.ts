/**
 * @module features/sim-editor/recording/__tests__/import-real-forms
 * @description Plan of the recording import, defects of a real recording of a form (the create-user panel of the
 * Skill'Ум stand, Windows, 200 %): a panel over a page dimmed by a tinted backdrop that also blurs it, inside a browser
 * whose tabs and address bar stay the same, is found by the dimming; the place of a text series is the field that kept
 * its background, not the button the typing enabled, and its edges are searched from the field's background, not
 * from a letter of its placeholder.
 */
import { describe, expect, it } from "vitest";
import { keepsBackground, onBackground } from "../actions";
import { fingerprint, type Pixels } from "../compare";
import { dimmedWindow, refineDimmed } from "../roles";

const W = 640;
const H = 400;

function frame(paint: (x: number, y: number) => [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const [r, g, b] = paint(x, y);
      data.set([r, g, b, 255], (y * W + x) * 4);
    }
  }
  return { data, width: W, height: H };
}

/** A page: light rows with dark «text» bars, under a browser strip 40 px high. */
const page = (x: number, y: number): [number, number, number] => {
  if (y < 40) return [40, 44, 52];
  const row = Math.floor((y - 40) / 24);
  const bg = row % 2 ? 180 : 250;
  return (y - 40) % 24 > 8 && (y - 40) % 24 < 16 && x % 120 > 20 && x % 120 < 20 + ((row * 37) % 80)
    ? [30, 30, 30] : [bg, bg, bg - 4];
};

/** The mean of a 5 × 5 square of the page: the blur of the backdrop. */
const blurred = (x: number, y: number): [number, number, number] => {
  const s = [0, 0, 0];
  let n = 0;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const yy = Math.min(H - 1, Math.max(40, y + dy));
      const p = page(Math.min(W - 1, Math.max(0, x + dx)), yy);
      s[0] += p[0]; s[1] += p[1]; s[2] += p[2];
      n++;
    }
  }
  return [s[0] / n, s[1] / n, s[2] / n];
};

const PANEL = { x: 440, y: 40, w: 200, h: 360 };
const inPanel = (x: number, y: number) => x >= PANEL.x && y >= PANEL.y;

describe("форма на настоящей записи", () => {
  it("панель над страницей под цветной размывающей подложкой, вкладки браузера не меняются — фрагмент", () => {
    const scene = frame(page);
    const over = frame((x, y) => {
      if (y < 40) return page(x, y);
      if (inPanel(x, y)) return (y - 40) % 60 < 30 && x > 460 && x < 620 ? [255, 255, 255] : [248, 248, 252];
      const p = blurred(x, y);
      return [p[0] * 0.4 + 50, p[1] * 0.4 + 50, p[2] * 0.4 + 58];
    });
    const found = dimmedWindow(fingerprint(scene), fingerprint(over));
    expect(found).not.toBeNull();
    expect(found!.dim.blur).toBe(true);
    const rect = refineDimmed(scene, over, found!.box, found!.dim);
    expect(Math.abs(rect.x - PANEL.x)).toBeLessThanOrEqual(8);
    expect(rect.x + rect.w).toBe(W);
  });

  it("чёрная подложка без размытия — прежний путь, точный край", () => {
    const scene = frame(page);
    const over = frame((x, y) => {
      if (inPanel(x, y)) return [255, 255, 255];
      const p = page(x, y);
      return [p[0] * 0.5, p[1] * 0.5, p[2] * 0.5];
    });
    const found = dimmedWindow(fingerprint(scene), fingerprint(over))!;
    expect(found.dim.blur).toBe(false);
    expect(refineDimmed(scene, over, found.box, found.dim)).toEqual(PANEL);
  });

  it("ввод сохраняет фон поля, а включённая кнопка меняет заливку", () => {
    const field = { x: 40, y: 100, w: 300, h: 40 };
    const button = { x: 400, y: 300, w: 120, h: 40 };
    const before = frame((x, y) => (x >= button.x && x < button.x + button.w && y >= button.y && y < button.y + 40
      ? [200, 200, 200] : [255, 255, 255]));
    const after = frame((x, y) => {
      if (x >= button.x && x < button.x + button.w && y >= button.y && y < button.y + 40) return [110, 40, 240];
      // Bullets of a password: round dark dots inside the field.
      const dot = y >= 114 && y < 126 && x >= 56 && x < 200 && (x - 56) % 20 < 12;
      return dot ? [20, 20, 20] : [255, 255, 255];
    });
    expect(keepsBackground(before, after, field)).toBe(true);
    expect(keepsBackground(before, after, button)).toBe(false);
    // The middle of the region lands on a glyph (a letter of the placeholder, a bullet); the search starts beside it.
    const typed = { x: 48, y: 104, w: 160, h: 32 };
    const p = onBackground(after, typed);
    const i = (p.y * W + p.x) * 4;
    expect(after.data[i]).toBe(255);
  });
});
