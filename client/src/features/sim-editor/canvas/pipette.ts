/**
 * @module features/sim-editor/canvas/pipette
 * @description The pipette of the canvas (card 8.8, decision Э4-9): the scene is drawn once into a `canvas` of the
 * browser from the files of the library it already loaded — the visible elements in their order, at their frames —
 * and a click reads one pixel of it. The lens shows the pixels around the pointer enlarged, so the author can hit the
 * middle of a stroke rather than its smoothed edge. No dependencies (Р-6).
 */
import type { Box } from "@shared/sim/contract";
import { CANVAS_BACKGROUND } from "@shared/sim/field-look";

/** An image of the scene and where it stands, stage pixels. */
export interface PickLayer {
  src: string;
  box: Box;
  /** The frame that cuts the image: a tile of a panorama (step 10). */
  clip?: Box;
}

/** Pixels the lens shows on a side: an odd number, the picked one in the middle. */
export const LENS_PIXELS = 11;

/** How many screen pixels one pixel of the scene takes in the lens. */
export const LENS_ZOOM = 10;

/**
 * A colour as `#RRGGBB`.
 *
 * @param r - Red, 0–255.
 * @param g - Green.
 * @param b - Blue.
 * @returns The hex.
 */
export function hexOf(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/**
 * Loads an image of the library.
 *
 * @param src - The address.
 * @returns The image, or `null` when it does not load.
 */
function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Draws the scene into a canvas of its size: the layers bottom first.
 *
 * @param w - The width of the scene.
 * @param h - The height of the scene.
 * @param layers - The images, bottom first.
 * @returns The canvas, or `null` where the browser gives no 2D context.
 */
export async function composeScene(w: number, h: number, layers: readonly PickLayer[]): Promise<HTMLCanvasElement | null> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = CANVAS_BACKGROUND;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const images = await Promise.all(layers.map((l) => loadImage(l.src)));
  images.forEach((img, i) => {
    const { box: b, clip } = layers[i];
    if (!img) return;
    if (!clip) { ctx.drawImage(img, b.x, b.y, b.w, b.h); return; }
    ctx.save();
    ctx.beginPath();
    ctx.rect(clip.x, clip.y, clip.w, clip.h);
    ctx.clip();
    ctx.drawImage(img, b.x, b.y, b.w, b.h);
    ctx.restore();
  });
  return canvas;
}

/**
 * The colour of one pixel of the composed scene.
 *
 * @param canvas - The composed scene.
 * @param x - Stage x.
 * @param y - Stage y.
 * @returns The hex, or `null` outside the scene.
 */
export function pixelAt(canvas: HTMLCanvasElement, x: number, y: number): string | null {
  const px = Math.floor(x);
  const py = Math.floor(y);
  if (px < 0 || py < 0 || px >= canvas.width || py >= canvas.height) return null;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const d = ctx.getImageData(px, py, 1, 1).data;
  return hexOf(d[0], d[1], d[2]);
}

/**
 * Draws the lens: the pixels around a point, enlarged without smoothing, the middle one framed.
 *
 * @param lens - The canvas of the lens, `LENS_PIXELS × LENS_ZOOM` on a side.
 * @param scene - The composed scene.
 * @param x - Stage x.
 * @param y - Stage y.
 */
export function drawLens(lens: HTMLCanvasElement, scene: HTMLCanvasElement, x: number, y: number): void {
  const ctx = lens.getContext("2d");
  if (!ctx) return;
  const half = Math.floor(LENS_PIXELS / 2);
  const side = LENS_PIXELS * LENS_ZOOM;
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = CANVAS_BACKGROUND;
  ctx.fillRect(0, 0, side, side);
  ctx.drawImage(scene, Math.floor(x) - half, Math.floor(y) - half, LENS_PIXELS, LENS_PIXELS, 0, 0, side, side);
  // The frame of the picked pixel is the editor's own mark: the accent token, read from the lens.
  ctx.strokeStyle = getComputedStyle(lens).getPropertyValue("--ou-accent-default").trim() || ctx.strokeStyle;
  ctx.lineWidth = 2;
  ctx.strokeRect(half * LENS_ZOOM, half * LENS_ZOOM, LENS_ZOOM, LENS_ZOOM);
}
