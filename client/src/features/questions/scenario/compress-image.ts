/**
 * @module client/features/questions/scenario/compress-image
 *
 * «Сценарий в ИС», этап Э1, задача 15 (решение 51, план Э1-15): подготовка изображения сценария к загрузке.
 *
 * Лимиты — `shared/sim/limits`: файл до 2 МБ, сторона до 3840 px. Тяжёлый PNG пережимается в WebP без потерь
 * средствами браузера (`canvas.toBlob`, без зависимостей); уложился — загружается сжатый файл, не уложился — отказ с
 * причиной. JPEG и WebP уже сжаты с потерями: пережатие без потерь сделало бы их только тяжелее, поэтому тяжёлый
 * JPEG или WebP отклоняется сразу. Изображение шире или выше 3840 px отклоняется без попытки: уменьшение меняло бы
 * координаты зон.
 *
 * Причины — дословно те, что показывают плитка галереи и отчёт загрузки в эскизе (12.5): «Тяжелее 2 МБ и после сжатия
 * без потери качества», «Шире 3840 px».
 *
 * Декодер и кодировщик — порт {@link ImageCodec}: jsdom не умеет ни того, ни другого, и тесты подставляют свой.
 * Без потерь WebP кодирует Chromium при качестве 1; браузер, который не кодирует WebP вовсе, возвращает PNG — тогда
 * сжатия нет, и тяжёлый файл отклоняется.
 *
 * Окно редактора вызывает функцию начиная с этапа Э3.
 */
import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE, megabytes } from "@shared/sim/limits";

/** A decoded image, ready to be drawn. */
export interface DecodedImage {
  width: number;
  height: number;
  source: CanvasImageSource;
  /** Release the decoded bitmap. */
  close?(): void;
}

/** Decoding and encoding of images: the browser's by default, a stand-in in tests. */
export interface ImageCodec {
  /** Decode a file; throws when it is not an image the browser can read. */
  decode(file: Blob): Promise<DecodedImage>;
  /** Encode a decoded image as lossless WebP; `null` — the browser cannot. */
  encodeWebp(image: DecodedImage): Promise<Blob | null>;
}

/** What became of an image. */
export type PreparedImage =
  | {
      ok: true;
      /** The file to upload: the original, or the WebP it was compressed into. */
      file: File;
      width: number;
      height: number;
      /** Sizes before and after compression, bytes; `null` — the file was light enough as it was. */
      compressed: { from: number; to: number } | null;
    }
  | { ok: false; reason: string };

const ACCEPTED = new Set(["image/png", "image/jpeg", "image/webp"]);

/** Why a heavy file was refused: after compression, or as it was (a lossy format is not compressed again). */
export const HEAVY_AFTER_COMPRESSION = `Тяжелее ${megabytes(MAX_IMAGE_BYTES).replace(",0", "")} и после сжатия без потери качества`;
/** Why a heavy JPEG or WebP, or a PNG the browser could not compress, was refused. */
export const HEAVY = `Тяжелее ${megabytes(MAX_IMAGE_BYTES).replace(",0", "")}`;
/** Why a wide image was refused. */
export const TOO_WIDE = `Шире ${MAX_IMAGE_SIDE} px`;
/** Why a tall image was refused. */
export const TOO_TALL = `Выше ${MAX_IMAGE_SIDE} px`;
/** Why a file that is not an image of an accepted format was refused. */
export const NOT_AN_IMAGE = "Не PNG, JPEG или WebP";

/** The browser's codec: `createImageBitmap` and a canvas. */
export const browserCodec: ImageCodec = {
  async decode(file) {
    const bitmap = await createImageBitmap(file);
    return { width: bitmap.width, height: bitmap.height, source: bitmap, close: () => bitmap.close() };
  },
  async encodeWebp(image) {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(image.source, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 1));
    return blob && blob.type === "image/webp" ? blob : null;
  },
};

/** The file name with the extension replaced: `Входящие.png` → `Входящие.webp`. */
function renamed(name: string, ext: string): string {
  const dot = name.lastIndexOf(".");
  return `${dot > 0 ? name.slice(0, dot) : name}${ext}`;
}

/**
 * Prepare an image of a scenario for upload.
 *
 * @param file The file the author chose, dropped or pasted.
 * @param codec Decoder and encoder; the browser's by default.
 * @returns The file to upload, or the reason it is refused.
 */
export async function prepareScenarioImage(file: File, codec: ImageCodec = browserCodec): Promise<PreparedImage> {
  if (!ACCEPTED.has(file.type)) return { ok: false, reason: NOT_AN_IMAGE };
  let image: DecodedImage;
  try {
    image = await codec.decode(file);
  } catch {
    return { ok: false, reason: NOT_AN_IMAGE };
  }
  try {
    const { width, height } = image;
    if (width > MAX_IMAGE_SIDE) return { ok: false, reason: TOO_WIDE };
    if (height > MAX_IMAGE_SIDE) return { ok: false, reason: TOO_TALL };
    if (file.size <= MAX_IMAGE_BYTES) return { ok: true, file, width, height, compressed: null };
    if (file.type !== "image/png") return { ok: false, reason: HEAVY };
    const webp = await codec.encodeWebp(image);
    if (!webp) return { ok: false, reason: HEAVY };
    if (webp.size > MAX_IMAGE_BYTES) return { ok: false, reason: HEAVY_AFTER_COMPRESSION };
    const out = new File([webp], renamed(file.name, ".webp"), { type: "image/webp", lastModified: file.lastModified });
    return { ok: true, file: out, width, height, compressed: { from: file.size, to: webp.size } };
  } finally {
    image.close?.();
  }
}
