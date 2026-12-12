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

/** Image formats a scenario accepts, detected from the bytes. */
export type ImageFormat = "png" | "jpeg" | "webp";

/** Font formats a scenario accepts, detected from the bytes. */
export type FontFormat = "woff2" | "woff" | "ttf" | "otf";

/**
 * A size in megabytes as the author reads it: one decimal, comma separator — `1,7 МБ`.
 *
 * @param bytes Size in bytes.
 */
export function megabytes(bytes: number): string {
  return `${(bytes / MB).toFixed(1).replace(".", ",")} МБ`;
}
