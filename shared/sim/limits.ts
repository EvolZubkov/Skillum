/**
 * @module shared/sim/limits
 *
 * The size limits of a scenario (`docs/specs/sim-scenario/exchange-format.md`, section 1;
 * PLAN_sim_e1_model.md, Э1-14): one place for the import checks, the archive reader, the editor's
 * uploader and the WebP recompression.
 *
 * They are a property of the scenario, not of the media library: the library's own upload limit
 * stays as it is. The web server limits of the stands are raised by the owner separately.
 *
 * Pure constants and helpers, framework-free.
 */

const MB = 1024 * 1024;

/** Largest single image, bytes: 2 MB. A heavier PNG is recompressed losslessly before refusal. */
export const MAX_IMAGE_BYTES = 2 * MB;

/** Longest side of an image, pixels. */
export const MAX_IMAGE_SIDE = 3840;

/** Largest single font file, bytes: 1 MB. */
export const MAX_FONT_BYTES = MB;

/** Largest total of a scenario's fonts, bytes: 4 MB. */
export const MAX_FONTS_BYTES = 4 * MB;

/** Largest exchange archive, bytes: 40 MB. */
export const MAX_ARCHIVE_BYTES = 40 * MB;

/** Lines a console screen keeps; older ones are dropped (PLAN_sim_console_k1.md, decision 4 of section 1). */
export const MAX_CONSOLE_LINES = 2000;

/** Image formats a scenario accepts, detected from the bytes. */
export type ImageFormat = "png" | "jpeg" | "webp";

/** Font formats a scenario accepts, detected from the bytes. */
export type FontFormat = "woff2" | "woff" | "ttf" | "otf";

/**
 * The format of a font by its first four bytes: `wOF2`, `wOFF`, `OTTO`, TrueType 1.0 or `true`; `null` for any other
 * file. One rule for the archive reader, the media upload and the editor's uploader.
 *
 * @param bytes At least the first four bytes of the file.
 * @returns The format, or `null`.
 */
export function fontFormatOf(bytes: Uint8Array): FontFormat | null {
  if (bytes.length < 4) return null;
  const tag = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (tag === "wOF2") return "woff2";
  if (tag === "wOFF") return "woff";
  if (tag === "OTTO") return "otf";
  if ((bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0) || tag === "true") return "ttf";
  return null;
}

/**
 * A size in megabytes as the author reads it: one decimal, comma separator — `1,7 МБ`.
 *
 * @param bytes Size in bytes.
 */
export function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(1).replace(".", ",")} МБ`;
}
