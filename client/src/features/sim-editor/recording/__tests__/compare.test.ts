/**
 * @module features/sim-editor/recording/__tests__/compare.test
 * @description Task Р5 of the recording import: fingerprints, regions of difference, the quarter-of-the-frame rule of
 * a candidate (decision 4), groups of one difference (card 19.35), the default image of a scene (card 19.21) and the
 * PNG helper of the tests, through every filter the format has.
 */
import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import {
  closestScene,
  defaultImage,
  difference,
  fingerprint,
  groupBySameDifference,
  isCandidate,
  mergeOverlapping,
  sameDifference,
  type Pixels,
} from "../compare";
import { PNG_SIGNATURE, decodePng, encodePng, pngChunk } from "./png";
import { sampleRecording } from "./sample";

/** A screen: a light background with a darker band every 40 rows, like the rows of a list. */
function screen(w = 320, h = 200): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = y % 40 < 20 ? 240 : 220;
      data.set([v, v, v, 255], i);
    }
  }
  return { data, width: w, height: h };
}

/** A copy with a filled rectangle. */
function paint(px: Pixels, x: number, y: number, w: number, h: number, rgb: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(px.data);
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) data.set([...rgb, 255], (yy * px.width + xx) * 4);
  }
  return { data, width: px.width, height: px.height };
}

describe("difference", () => {
  it("одинаковые кадры не отличаются", () => {
    const d = difference(fingerprint(screen()), fingerprint(screen()));
    expect(d).toEqual({ sameSize: true, regions: [], many: false, share: 0, bounds: null });
  });

  it("область отличия — прямоугольник по клеткам 8 px", () => {
    const d = difference(fingerprint(screen()), fingerprint(paint(screen(), 290, 4, 24, 10, [0, 0, 0])));
    expect(d.regions).toEqual([{ x: 288, y: 0, w: 32, h: 16 }]);
    expect(d.share).toBeCloseTo((32 * 16) / (320 * 200));
    expect(isCandidate(d)).toBe(true);
  });

  it("один изменившийся пиксель виден", () => {
    const d = difference(fingerprint(screen()), fingerprint(paint(screen(), 100, 100, 1, 1, [0, 0, 0])));
    expect(d.regions).toEqual([{ x: 96, y: 96, w: 8, h: 8 }]);
  });

  it("пятна через одну пустую клетку — одна область, через две — две", () => {
    const one = paint(paint(screen(), 0, 0, 8, 8, [0, 0, 0]), 16, 0, 8, 8, [0, 0, 0]);
    expect(difference(fingerprint(screen()), fingerprint(one)).regions).toEqual([{ x: 0, y: 0, w: 24, h: 8 }]);
    const two = paint(paint(screen(), 0, 0, 8, 8, [0, 0, 0]), 24, 0, 8, 8, [0, 0, 0]);
    expect(difference(fingerprint(screen()), fingerprint(two)).regions).toHaveLength(2);
  });

  it("окно отличается своей рамкой целиком: доля — по прямоугольнику", () => {
    // A dialog with a border and an empty middle the colour of the background row it covers.
    let px = paint(screen(), 80, 40, 160, 4, [0, 0, 255]);
    px = paint(px, 80, 116, 160, 4, [0, 0, 255]);
    px = paint(px, 80, 40, 4, 80, [0, 0, 255]);
    px = paint(px, 236, 40, 4, 80, [0, 0, 255]);
    const d = difference(fingerprint(screen()), fingerprint(px));
    expect(d.regions).toEqual([{ x: 80, y: 40, w: 160, h: 80 }]);
    expect(d.share).toBeCloseTo(0.2);
  });

  it("больше пяти областей — «во многих местах», рамок нет", () => {
    let px = screen();
    for (let k = 0; k < 6; k++) px = paint(px, k * 48, 100, 8, 8, [0, 0, 0]);
    const d = difference(fingerprint(screen()), fingerprint(px));
    expect(d.many).toBe(true);
    expect(d.regions).toEqual([]);
    expect(d.bounds).toEqual({ x: 0, y: 96, w: 248, h: 16 });
  });

  it("отличие больше четверти кадра — не кандидат; другой размер — тоже", () => {
    const big = difference(fingerprint(screen()), fingerprint(paint(screen(), 0, 0, 200, 100, [0, 0, 0])));
    expect(big.share).toBeGreaterThan(0.25);
    expect(isCandidate(big)).toBe(false);
    const other = difference(fingerprint(screen()), fingerprint(screen(320, 208)));
    expect(other).toEqual({ sameSize: false, regions: [], many: false, share: 1, bounds: null });
    expect(isCandidate(other)).toBe(false);
  });

  it("предел доли обрывает сравнение без областей", () => {
    const d = difference(fingerprint(screen()), fingerprint(paint(screen(), 0, 0, 320, 120, [0, 0, 0])), 0.25);
    expect(d).toEqual({ sameSize: true, regions: [], many: true, share: 1, bounds: null });
  });

  it("край кадра, не кратный клетке, режется по кадру", () => {
    const base = screen(100, 50);
    const d = difference(fingerprint(base), fingerprint(paint(base, 98, 48, 2, 2, [0, 0, 0])));
    expect(d.regions).toEqual([{ x: 96, y: 48, w: 4, h: 2 }]);
  });
});

describe("mergeOverlapping", () => {
  it("сливает пересекающиеся, цепочкой, и сортирует", () => {
    const r = mergeOverlapping([
      { x: 100, y: 100, w: 10, h: 10 },
      { x: 0, y: 0, w: 10, h: 10 },
      { x: 5, y: 5, w: 10, h: 10 },
      { x: 12, y: 12, w: 10, h: 10 },
    ]);
    expect(r).toEqual([{ x: 0, y: 0, w: 22, h: 22 }, { x: 100, y: 100, w: 10, h: 10 }]);
  });
});

describe("closestScene", () => {
  const list = screen();
  const form = paint(screen(), 0, 0, 320, 200, [250, 250, 250]);

  it("кадр с часами в углу — кандидат сцены; другой экран — новая сцена", () => {
    const scenes = [
      { key: "list", prints: [fingerprint(list)] },
      { key: "form", prints: [fingerprint(form)] },
    ];
    const clock = paint(list, 296, 188, 24, 12, [10, 10, 10]);
    expect(closestScene(fingerprint(clock), scenes)).toMatchObject({ key: "list", frame: 0 });
    const other = paint(screen(), 0, 60, 320, 140, [30, 60, 90]);
    expect(closestScene(fingerprint(other), scenes)).toBeNull();
  });

  it("берёт ближайший кадр сцены", () => {
    const a = paint(list, 0, 0, 60, 40, [0, 0, 0]);
    const b = paint(list, 0, 0, 60, 48, [0, 0, 0]);
    const r = closestScene(fingerprint(b), [{ key: 1, prints: [fingerprint(list), fingerprint(a)] }]);
    expect(r).toMatchObject({ key: 1, frame: 1 });
  });
});

describe("groupBySameDifference", () => {
  it("кадры с отличием в одном месте — вместе: «Кадры 4, 6, 7 … только одним: часы в углу»", () => {
    const first = fingerprint(screen());
    const clock = (v: number) => paint(screen(), 290, 186, 26, 12, [v, v, v]);
    const toast = paint(screen(), 100, 60, 120, 40, [255, 255, 200]);
    const diffs = [
      { key: 4, difference: difference(first, fingerprint(clock(0))) },
      { key: 5, difference: difference(first, fingerprint(toast)) },
      { key: 6, difference: difference(first, fingerprint(paint(screen(), 292, 186, 22, 12, [40, 40, 40]))) },
      { key: 7, difference: difference(first, fingerprint(clock(80))) },
    ];
    expect(groupBySameDifference(diffs)).toEqual([[4, 6, 7], [5]]);
    expect(sameDifference(diffs[0].difference, diffs[1].difference)).toBe(false);
  });

  it("без отличия и «во многих местах» — не группа", () => {
    const none = difference(fingerprint(screen()), fingerprint(screen()));
    expect(sameDifference(none, none)).toBe(false);
  });
});

describe("defaultImage", () => {
  it("первый кадр без чужого окна и подсказки", () => {
    const [a, b, c] = sampleRecording().frames;
    expect(defaultImage([a, b, c])).toBe(1);
    const tip = { ...a, windows: [...a.windows, { kind: "tooltip" as const, rect: { x: 1, y: 1, w: 5, h: 5 } }] };
    expect(defaultImage([tip, b, c])).toBe(3);
    expect(defaultImage([b])).toBe(2);
  });
});

describe("PNG помощника тестов", () => {
  it("кодирует и читает обратно", () => {
    const px = paint(screen(30, 20), 3, 4, 5, 6, [10, 200, 30]);
    const back = decodePng(encodePng(px));
    expect(back.width).toBe(30);
    expect(Array.from(back.data)).toEqual(Array.from(px.data));
  });

  it("читает RGB со всеми фильтрами строк", () => {
    const w = 5;
    const h = 5;
    const rgb = Array.from({ length: w * h * 3 }, (_, i) => (i * 37 + 11) % 256);
    const at = (x: number, y: number, k: number) => (x < 0 || y < 0 ? 0 : rgb[(y * w + x) * 3 + k]);
    const paeth = (a: number, b: number, c: number) => {
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    const raw: number[] = [];
    for (let y = 0; y < h; y++) {
      raw.push(y);
      for (let x = 0; x < w; x++) {
        for (let k = 0; k < 3; k++) {
          const v = at(x, y, k);
          const a = at(x - 1, y, k);
          const b = at(x, y - 1, k);
          const c = at(x - 1, y - 1, k);
          const pred = [0, a, b, (a + b) >> 1, paeth(a, b, c)][y];
          raw.push((v - pred + 256) % 256);
        }
      }
    }
    const header = Buffer.alloc(13);
    header.writeUInt32BE(w, 0);
    header.writeUInt32BE(h, 4);
    header[8] = 8;
    header[9] = 2;
    const file = Buffer.concat([
      PNG_SIGNATURE,
      pngChunk("IHDR", header),
      pngChunk("IDAT", deflateSync(Buffer.from(raw))),
      pngChunk("IEND", new Uint8Array()),
    ]);
    const px = decodePng(new Uint8Array(file));
    for (let p = 0; p < w * h; p++) {
      expect([px.data[p * 4], px.data[p * 4 + 1], px.data[p * 4 + 2], px.data[p * 4 + 3]]).toEqual([
        rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2], 255,
      ]);
    }
  });
});
