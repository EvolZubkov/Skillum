/**
 * @module features/sim-editor/recording/__tests__/png
 * @description PNG for the tests of the recording import, on `node:zlib` only (task Р5): the browser reads a frame's
 * pixels through a canvas, the tests decode the frames of a recording themselves. Reads what the recorder writes —
 * 8-bit RGB or RGBA, any of the five filters, not interlaced — and writes RGBA with filter None.
 */
import { deflateSync, inflateSync } from "node:zlib";
import type { Pixels } from "../compare";

/** The eight bytes a PNG starts with. */
export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** CRC-32 of the PNG chunks. */
function crc32(bytes: Uint8Array): number {
  let c = ~0;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c >>> 0;
}

/**
 * One chunk: length, type, data, CRC.
 *
 * @param type - The four-letter type.
 * @param data - The data.
 * @returns The chunk.
 */
export function pngChunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/**
 * Encode pixels as an RGBA PNG.
 *
 * @param px - The pixels.
 * @returns The file.
 */
export function encodePng(px: Pixels): Uint8Array {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(px.width, 0);
  header.writeUInt32BE(px.height, 4);
  header[8] = 8;
  header[9] = 6;
  const raw = Buffer.alloc((px.width * 4 + 1) * px.height);
  for (let y = 0; y < px.height; y++) {
    Buffer.from(px.data.buffer, px.data.byteOffset + y * px.width * 4, px.width * 4).copy(raw, y * (px.width * 4 + 1) + 1);
  }
  return new Uint8Array(
    Buffer.concat([
      PNG_SIGNATURE,
      pngChunk("IHDR", header),
      pngChunk("IDAT", deflateSync(raw)),
      pngChunk("IEND", new Uint8Array()),
    ]),
  );
}

/** The Paeth predictor. */
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * Decode a PNG into RGBA pixels.
 *
 * @param bytes - The file.
 * @returns The pixels.
 * @throws When the file is not an 8-bit RGB or RGBA PNG without interlace.
 */
export function decodePng(bytes: Uint8Array): Pixels {
  const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error("not a PNG");
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat: Buffer[] = [];
  for (let at = 8; at < buf.length; ) {
    const len = buf.readUInt32BE(at);
    const type = buf.toString("latin1", at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + len);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0 || (data[9] !== 2 && data[9] !== 6)) throw new Error("unsupported PNG");
      channels = data[9] === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      idat.push(data);
    } else if (type === "IEND") {
      break;
    }
    at += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const out = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? rows[out + i - channels] : 0;
      const b = y > 0 ? rows[out - stride + i] : 0;
      const c = y > 0 && i >= channels ? rows[out - stride + i - channels] : 0;
      const x = raw[src + i];
      if (filter > 4) throw new Error(`PNG filter ${filter} is unknown`);
      const pred = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c);
      const v = x + pred;
      rows[out + i] = v & 0xff;
    }
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) {
    data[p * 4] = rows[p * channels];
    data[p * 4 + 1] = rows[p * channels + 1];
    data[p * 4 + 2] = rows[p * channels + 2];
    data[p * 4 + 3] = channels === 4 ? rows[p * channels + 3] : 255;
  }
  return { data, width, height };
}
