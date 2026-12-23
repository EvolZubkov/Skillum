/**
 * @module features/sim-editor/gallery/menus
 * @description The menus of the gallery (plan Э3, task 8): the menu of an image tile (card 12.8) and the preview size
 * menu (card 12.6), and the menu of a folder (card 12.23). «Вырезать фрагмент…» opens the cut (card 12.13); «Удалить» of an image
 * some scene uses is disabled with the number of those scenes (decision Э3-16).
 */
import { DIV, item, type MenuDividerEntry, type MenuEntry } from "../window/menus";

/** Preview sizes of the gallery, as the «Вид» of Windows Explorer. */
export type TileSize = "xl" | "l" | "m" | "s";

/** The sizes, the largest first, with their names. */
export const TILE_SIZES: readonly (readonly [TileSize, string])[] = [
  ["xl", "Огромные значки"], ["l", "Крупные значки"], ["m", "Обычные значки"], ["s", "Мелкие значки"],
];

/** The tip of an item of a later stage. */
export const LATER = "Появится на следующих этапах редактора";

/**
 * The tip of «Удалить» for an image in use.
 *
 * @param scenes - The number of scenes that use it.
 * @returns The tip.
 */
export const usedTip = (scenes: number) => `Используется в сценах: ${scenes}`;

/**
 * The menu of an image tile (card 12.8).
 *
 * @param scenes - The number of scenes that use the image.
 * @param tile - The tip of the image being a tile of a panorama: its cut, replacement and deletion are unavailable.
 * @returns The entries.
 */
export function imageMenu(scenes: number, tile?: string): (MenuEntry | MenuDividerEntry)[] {
  // A tile of a panorama (step 10, card 18.9) is renamed and moved, never cut, replaced or deleted alone.
  const off = tile ? { disabled: tile } : {};
  return [
    item("mediaPreview", "Просмотр", "maximize", { shortcut: "Пробел" }),
    item("mediaRename", "Переименовать", "pencil", { shortcut: "F2" }),
    item("mediaMove", "Переместить в папку…", "folder-input"),
    DIV,
    item("mediaFragment", "Вырезать фрагмент…", "crop", off),
    item("mediaReplace", "Заменить файл…", "replace", off),
    item("mediaCopy", "Копировать", "copy", { shortcut: "Ctrl+C" }),
    DIV,
    item("mediaDelete", "Удалить", "trash-2", { shortcut: "Delete", ...(tile ? off : scenes > 0 ? { disabled: usedTip(scenes) } : {}) }),
  ];
}

/**
 * The tip of «Удалить» for a folder with images in use.
 *
 * @param images - The number of such images.
 * @returns The tip.
 */
export const folderUsedTip = (images: number) => `В папке изображения, которые стоят в сценах: ${images}`;

/**
 * The menu of a folder (card 12.23): in the images part of the left panel and on a folder tile of the gallery.
 *
 * @param used - The number of images inside it, at any depth, that some scene uses.
 * @returns The entries.
 */
export function folderMenu(used: number): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("folderOpen", "Открыть в галерее", "layout-grid"),
    DIV,
    item("folderNew", "Новая папка", "folder-plus"),
    item("folderUpload", "Загрузить изображения…", "upload"),
    DIV,
    item("folderRename", "Переименовать", "pencil", { shortcut: "F2" }),
    DIV,
    item("folderDelete", "Удалить", "trash-2", { shortcut: "Delete", ...(used > 0 ? { disabled: folderUsedTip(used) } : {}) }),
  ];
}

/**
 * The preview size menu (card 12.6).
 *
 * @param now - The size shown.
 * @returns The entries.
 */
export function sizeMenu(now: TileSize): MenuEntry[] {
  return TILE_SIZES.map(([k, t]) => item("galleryView", t, undefined, { checked: k === now, radio: true, arg: k }));
}

/**
 * The next preview size by Ctrl + the mouse wheel: up — larger, down — smaller.
 *
 * @param now - The size shown.
 * @param dir - `-1` larger, `1` smaller.
 * @returns The size.
 */
export function stepSize(now: TileSize, dir: -1 | 1): TileSize {
  const i = TILE_SIZES.findIndex(([k]) => k === now);
  return TILE_SIZES[Math.max(0, Math.min(TILE_SIZES.length - 1, i + dir))][0];
}
