/**
 * @module features/sim-editor/media/clipboard
 * @description The system clipboard for images (subsection 5.2): «Копировать» of an image writes its picture there, so
 * it can be edited in any program and pasted back. Browsers take only PNG into the clipboard, so a JPEG or WebP file is
 * redrawn as PNG on a `canvas` first. «Из буфера обмена» and Ctrl+V read an image back (plan Э3, task 9). Built-in
 * browser API only.
 */

/**
 * A picture as PNG: the file itself when it is PNG, else redrawn.
 *
 * @param blob - The file.
 * @returns The PNG.
 */
async function asPng(blob: Blob): Promise<Blob> {
  if (blob.type === "image/png") return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("png"))), "image/png"));
}

/**
 * Writes the picture of a stored image into the system clipboard.
 *
 * @param url - The address of the file.
 * @returns `true` when the clipboard took it.
 */
export async function copyImageToClipboard(url: string): Promise<boolean> {
  try {
    if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return false;
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) return false;
    const png = await asPng(await res.blob());
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
    return true;
  } catch {
    return false;
  }
}

/** What the system clipboard gave: an image file, no image in it, or no access to it. */
export type ClipboardImage = { file: File } | { none: true } | { denied: true };

/**
 * Reads an image from the system clipboard: «Из буфера обмена» of the menus. The browser may ask the author for access.
 *
 * @returns The image as a file named `clipboard.<ext>`, `none` when the clipboard holds no image, `denied` without access.
 */
export async function readClipboardImage(): Promise<ClipboardImage> {
  if (!navigator.clipboard?.read) return { denied: true };
  try {
    const items = await navigator.clipboard.read();
    for (const it of items) {
      const type = it.types.find((t) => t.startsWith("image/"));
      if (!type) continue;
      const blob = await it.getType(type);
      return { file: new File([blob], `clipboard.${type.slice(6).replace("+xml", "")}`, { type }) };
    }
    return { none: true };
  } catch (e) {
    return e instanceof DOMException && e.name === "NotAllowedError" ? { denied: true } : { none: true };
  }
}

/** «Вставить» found nothing to paste (card 4.13). */
export const PASTE_NONE = "В буфере обмена нет изображения";
/** «Вставить» got no access to the clipboard: Ctrl+V still brings it, without asking (card 4.13). */
export const PASTE_DENIED = "Браузер не дал доступ к буферу: нажмите Ctrl+V";

/**
 * Why «Вставить» pastes nothing (card 4.13): the item stays available, since the browser does not show the system
 * clipboard beforehand.
 *
 * @param r - What the system clipboard gave.
 * @param hasObjects - The editor's own clipboard holds zones or elements.
 * @returns The message, or `null` when there is something to paste.
 */
export function pasteRefusal(r: ClipboardImage, hasObjects: boolean): string | null {
  if ("file" in r || hasObjects) return null;
  return "denied" in r ? PASTE_DENIED : PASTE_NONE;
}

/**
 * The image file among pasted or dropped data, if any.
 *
 * @param data - The data of a `paste` or `drop` event.
 * @returns The first image file, or `null`.
 */
export function imageFileOf(data: DataTransfer | null): File | null {
  if (!data) return null;
  return Array.from(data.files).find((f) => f.type.startsWith("image/")) ?? null;
}
