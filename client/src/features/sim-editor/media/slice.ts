/**
 * @module features/sim-editor/media/slice
 * @description The browser side of a long image (step 10, card 18.1): its size is read before the upload, and an image
 * longer than the image limit along the scroll axis is cut into tiles on a `canvas`, each a PNG file that then goes the
 * way of a file from the disk — the limits and the lossless compression of the upload. No dependencies.
 */
import type { ScrollAxis } from "@shared/sim/contract";
import { tileSpans } from "../document/scroll-objects";

/** A file read as an image. */
export interface LoadedImage {
  img: HTMLImageElement;
  /** The object address of the file; the caller revokes it. */
  src: string;
  w: number;
  h: number;
}

/**
 * Reads a file as an image.
 *
 * @param file - The file.
 * @returns The image and its size, or `null` when the browser does not decode it.
 */
export function loadImageFile(file: File): Promise<LoadedImage | null> {
  return new Promise((resolve) => {
    if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") { resolve(null); return; }
    const src = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth && img.naturalHeight ? { img, src, w: img.naturalWidth, h: img.naturalHeight } : null);
    img.onerror = () => { URL.revokeObjectURL(src); resolve(null); };
    img.src = src;
  });
}

/** What {@link sliceImage} cuts: a loaded image, or a canvas a stitched panorama was drawn into. */
export interface SliceSource {
  img: CanvasImageSource;
  w: number;
  h: number;
}

/**
 * Cuts an image into tiles along an axis, each a PNG named «<name> · N».
 *
 * @param image - The loaded image or the canvas of a panorama.
 * @param axis - The scroll axis.
 * @param limit - The longest tile.
 * @param name - The name of the image without extension.
 * @returns The files in order, or `null` when the browser gives no canvas or does not encode a tile.
 */
export async function sliceImage(image: SliceSource, axis: ScrollAxis, limit: number, name: string): Promise<File[] | null> {
  const spans = tileSpans(axis === "y" ? image.h : image.w, limit);
  const out: File[] = [];
  for (const [i, span] of spans.entries()) {
    const canvas = document.createElement("canvas");
    canvas.width = axis === "y" ? image.w : span.length;
    canvas.height = axis === "y" ? span.length : image.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    if (axis === "y") ctx.drawImage(image.img, 0, span.from, image.w, span.length, 0, 0, image.w, span.length);
    else ctx.drawImage(image.img, span.from, 0, span.length, image.h, 0, 0, span.length, image.h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return null;
    out.push(new File([blob], `${tileName(name, i)}.png`, { type: "image/png" }));
  }
  return out;
}

/**
 * The name of a tile of a pasted long image (card 18.1): the name of the image and the number.
 *
 * @param name - The name of the image without extension.
 * @param index - The tile, from 0.
 * @returns The name.
 */
export function tileName(name: string, index: number): string {
  return `${name.replace(/[\\/:*?"<>|]/g, "_")} · ${index + 1}`;
}
