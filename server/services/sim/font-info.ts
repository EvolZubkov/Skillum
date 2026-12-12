/**
 * @module server/services/sim/font-info
 *
 * Format of a font file read from its own bytes — as with images, the extension in an uploaded
 * archive says what the author named the file, not what it is
 * (`docs/specs/sim-scenario/exchange-format.md`, section 1).
 *
 * Only the four formats a scenario accepts are recognised (WOFF2, WOFF, TTF, OTF), by their
 * four-byte signature; anything else is `null`.
 */
import type { FontFormat } from "@shared/sim/limits";

/** What {@link readFontInfo} found. */
export interface FontInfo {
  format: FontFormat | null;
  mimeType: string | null;
  /** The file extension the format asks for, with the leading dot; `null` for an unknown file. */
  extension: string | null;
}

const KNOWN: Record<FontFormat, { mimeType: string; extension: string }> = {
  woff2: { mimeType: "font/woff2", extension: ".woff2" },
  woff: { mimeType: "font/woff", extension: ".woff" },
  ttf: { mimeType: "font/ttf", extension: ".ttf" },
  otf: { mimeType: "font/otf", extension: ".otf" },
};

/**
 * Read the format of a font.
 *
 * @param bytes The whole file.
 * @returns The format, its media type and extension; all `null` when it is not a font we accept.
 */
export function readFontInfo(bytes: Uint8Array): FontInfo {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let format: FontFormat | null = null;
  if (b.length >= 4) {
    const tag = b.toString("latin1", 0, 4);
    if (tag === "wOF2") format = "woff2";
    else if (tag === "wOFF") format = "woff";
    else if (tag === "OTTO") format = "otf";
    // TrueType: sfnt version 1.0, or the legacy Apple tag.
    else if (b.readUInt32BE(0) === 0x00010000 || tag === "true") format = "ttf";
  }
  if (!format) return { format: null, mimeType: null, extension: null };
  return { format, ...KNOWN[format] };
}

/** The extension of a stored font by its media type; `.woff2` when the type is unknown. */
export function fontExtensionOf(mimeType: string | null | undefined): string {
  const found = Object.values(KNOWN).find((k) => k.mimeType === (mimeType ?? "").split(";")[0].trim().toLowerCase());
  return found?.extension ?? ".woff2";
}
