/**
 * @module client/features/questions/__tests__/compress-image
 *
 * «Сценарий в ИС», этап Э1, задача 15: подготовка изображения сценария к загрузке
 * (`scenario/compress-image.ts`). Декодер и кодировщик подменены — jsdom не кодирует изображения.
 */
import { describe, expect, it, vi } from "vitest";
import {
  HEAVY, HEAVY_AFTER_COMPRESSION, NOT_AN_IMAGE, TOO_TALL, TOO_WIDE, prepareScenarioImage, type ImageCodec,
} from "../scenario/compress-image";

const MB = 1024 * 1024;

/** A file of `size` bytes. */
const fileOf = (name: string, type: string, size: number) => new File([new Uint8Array(size)], name, { type });

/** A codec that reports `w × h` and encodes into `webpSize` bytes (`null` — cannot encode). */
function codec(w = 1920, h = 1200, webpSize: number | null = MB) {
  const close = vi.fn();
  const encodeWebp = vi.fn(async () => (webpSize === null ? null : new Blob([new Uint8Array(webpSize)], { type: "image/webp" })));
  const c: ImageCodec = { decode: async () => ({ width: w, height: h, source: {} as CanvasImageSource, close }), encodeWebp };
  return { c, close, encodeWebp };
}

describe("prepareScenarioImage", () => {
  it("лёгкий файл уходит как есть, без сжатия", async () => {
    const { c, encodeWebp, close } = codec();
    const file = fileOf("Входящие.png", "image/png", 500_000);
    const r = await prepareScenarioImage(file, c);
    expect(r).toEqual({ ok: true, file, width: 1920, height: 1200, compressed: null });
    expect(encodeWebp).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalled();
  });

  it("тяжёлый PNG сжимается в WebP; имя то же, расширение .webp", async () => {
    const { c } = codec(1920, 1200, Math.round(1.7 * MB));
    const r = await prepareScenarioImage(fileOf("journal.png", "image/png", Math.round(3.4 * MB)), c);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.name).toBe("journal.webp");
    expect(r.file.type).toBe("image/webp");
    expect(r.compressed).toEqual({ from: Math.round(3.4 * MB), to: Math.round(1.7 * MB) });
  });

  it("не уложился и после сжатия — отказ с причиной", async () => {
    const { c } = codec(1920, 1200, Math.round(2.6 * MB));
    const r = await prepareScenarioImage(fileOf("archive-full.png", "image/png", 4 * MB), c);
    expect(r).toEqual({ ok: false, reason: HEAVY_AFTER_COMPRESSION });
    expect(HEAVY_AFTER_COMPRESSION).toBe("Тяжелее 2 МБ и после сжатия без потери качества");
  });

  it("браузер не кодирует WebP — тяжёлый PNG отклоняется", async () => {
    const { c } = codec(1920, 1200, null);
    expect(await prepareScenarioImage(fileOf("a.png", "image/png", 3 * MB), c)).toEqual({ ok: false, reason: HEAVY });
    expect(HEAVY).toBe("Тяжелее 2 МБ");
  });

  it("тяжёлый JPEG и WebP не пережимаются — отказ сразу", async () => {
    for (const type of ["image/jpeg", "image/webp"]) {
      const { c, encodeWebp } = codec();
      expect(await prepareScenarioImage(fileOf("a", type, 3 * MB), c)).toEqual({ ok: false, reason: HEAVY });
      expect(encodeWebp).not.toHaveBeenCalled();
    }
  });

  it("шире или выше 3840 px — отказ без попытки сжатия", async () => {
    const wide = codec(4000, 1000);
    expect(await prepareScenarioImage(fileOf("wide-report.png", "image/png", 820_000), wide.c)).toEqual({ ok: false, reason: TOO_WIDE });
    expect(TOO_WIDE).toBe("Шире 3840 px");
    const tall = codec(1000, 4000);
    expect(await prepareScenarioImage(fileOf("tall.png", "image/png", 5 * MB), tall.c)).toEqual({ ok: false, reason: TOO_TALL });
    expect(tall.encodeWebp).not.toHaveBeenCalled();
  });

  it("не изображение и нечитаемый файл — отказ", async () => {
    const { c } = codec();
    expect(await prepareScenarioImage(fileOf("a.gif", "image/gif", 10), c)).toEqual({ ok: false, reason: NOT_AN_IMAGE });
    const broken: ImageCodec = { decode: async () => { throw new Error("bad"); }, encodeWebp: async () => null };
    expect(await prepareScenarioImage(fileOf("a.png", "image/png", 10), broken)).toEqual({ ok: false, reason: NOT_AN_IMAGE });
  });

  it("ровно 2 МБ — проходит без сжатия", async () => {
    const { c } = codec();
    const r = await prepareScenarioImage(fileOf("a.png", "image/png", 2 * MB), c);
    expect(r).toMatchObject({ ok: true, compressed: null });
  });
});
