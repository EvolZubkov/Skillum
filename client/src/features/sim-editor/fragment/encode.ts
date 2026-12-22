/**
 * @module features/sim-editor/fragment/encode
 * @description The browser side of a cut (plan Э9, decision Э9-6): the source image is read into RGBA pixels through a
 * `canvas`, and the pixels of the fragment become a PNG file with its alpha channel. The file then goes the way of a
 * file from the disk — the limits and the lossless compression of the upload (decision Э9-7). No dependencies (Р-6).
 */
import type { Pixels } from "./cut";

/**
 * Reads an image of the library into pixels.
 *
 * @param src - The address of the file.
 * @returns The pixels, or `null` when the image does not load or the browser gives no 2D context.
 */
export function loadPixels(src: string): Promise<Pixels | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx || !canvas.width || !canvas.height) { resolve(null); return; }
      ctx.drawImage(img, 0, 0);
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
      resolve({ data: d.data, width: d.width, height: d.height });
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Draws pixels into a canvas of their size.
 *
 * @param px - The pixels.
 * @param canvas - The canvas; a new one by default.
 * @returns The canvas, or `null` without a 2D context or for an empty fragment.
 */
export function pixelsCanvas(px: Pixels, canvas: HTMLCanvasElement = document.createElement("canvas")): HTMLCanvasElement | null {
  if (!px.width || !px.height) return null;
  canvas.width = px.width;
  canvas.height = px.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(px.data), px.width, px.height), 0, 0);
  return canvas;
}

/**
 * The pixels as a PNG file.
 *
 * @param px - The pixels of the fragment.
 * @param name - The name of the file without extension.
 * @returns The file, or `null` when the browser does not encode it.
 */
export async function pngFile(px: Pixels, name: string): Promise<File | null> {
  const canvas = pixelsCanvas(px);
  if (!canvas) return null;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  return blob ? new File([blob], `${name.replace(/[\\/:*?"<>|]/g, "_")}.png`, { type: "image/png" }) : null;
}

/**
 * The weight of a PNG as the line under the preview gives it: «около 96 КБ».
 *
 * @param bytes - The size of the file.
 * @returns The words.
 */
export function aboutSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `около ${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} МБ`;
  return `около ${Math.max(1, Math.round(bytes / 1024))} КБ`;
}
