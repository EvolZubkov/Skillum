/**
 * @module features/sim-editor/gallery/media-model
 * @description The image library of a scenario as a file manager (plan Э3, task 8; decisions 16, 76, Э3-8, Э3-16):
 * folders of `mediaFolders` nest as in Explorer, an image lies in `media[].folder` or at the root «Все изображения».
 * The name of an image (`media[].title`) is also its file name in the archive, so it has no `\ / : * ? " < > |`, and
 * two images of one folder never share it: an image added or moved into a folder where its name is taken gets
 * `_001`, `_002` (decision 76). An image some scene uses is never deleted (Э3-16). Pure functions over the
 * document: each returns a new scenario, or `null` when the command does not apply, and the window records it as
 * one edit — a whole upload batch included.
 */
import type { MediaFolder, MediaItem, Scenario } from "@shared/sim/contract";
import { elementUses } from "@shared/sim/scroll";
import { addScene, BACKGROUND_ELEMENT_ID, type Created, type Screenshot } from "../document/commands";
import { freeTitle, maxSerial, nextMediaId } from "../document/ids";
import { withSceneOf } from "../document/objects";

/** The characters a name of an image or a folder cannot have: it is a file or folder name on disk. */
export const FORBIDDEN_NAME = /[\\/:*?"<>|]/;

/** The title of the gallery root, the first breadcrumb. */
export const ROOT_TITLE = "Все изображения";

/** The title a new folder gets. */
export const NEW_FOLDER_TITLE = "Новая папка";

/** What is wrong with a name the author typed. */
export type NameError = "empty" | "chars" | "taken";

/** The texts of {@link NameError} under the field. */
export const NAME_ERRORS: Record<NameError, string> = {
  empty: "Введите имя",
  chars: "В имени нельзя: \\ / : * ? \" < > |",
  taken: "В папке уже есть изображение с таким именем",
};

/** The texts of {@link NameError} of a folder name. */
export const FOLDER_NAME_ERRORS: Record<NameError, string> = {
  ...NAME_ERRORS,
  taken: "Здесь уже есть папка с таким именем",
};

/** A scene that uses an image. */
export interface MediaUse {
  device: string;
  scene: string;
  title: string;
}

/**
 * The folder of an image or a folder id as the document keeps it: `undefined` is the root.
 *
 * @param s - The scenario.
 * @param id - A folder id.
 * @returns The folder, or `undefined` for the root or an unknown id.
 */
export function folderOf(s: Scenario, id: string | undefined): MediaFolder | undefined {
  return id === undefined ? undefined : (s.mediaFolders ?? []).find((f) => f.id === id);
}

/**
 * The path of a folder from the top: the folders the breadcrumbs show after «Все изображения».
 *
 * @param s - The scenario.
 * @param id - The folder id; `undefined` — the root, an empty path.
 * @returns The folders, the top one first.
 */
export function folderPath(s: Scenario, id: string | undefined): MediaFolder[] {
  const out: MediaFolder[] = [];
  const seen = new Set<string>();
  for (let f = folderOf(s, id); f && !seen.has(f.id); f = folderOf(s, f.parent)) {
    seen.add(f.id);
    out.unshift(f);
  }
  return out;
}

/**
 * The path of a folder as one line: «Меню и окна › Справочник»; the root is «Без папки».
 *
 * @param s - The scenario.
 * @param id - The folder id.
 * @returns The line.
 */
export function folderLabel(s: Scenario, id: string | undefined): string {
  const path = folderPath(s, id);
  return path.length ? path.map((f) => f.title).join(" › ") : "Без папки";
}

/**
 * The folders right inside a folder.
 *
 * @param s - The scenario.
 * @param parent - The folder; `undefined` — the root.
 * @returns The folders in the document order.
 */
export function childFolders(s: Scenario, parent: string | undefined): MediaFolder[] {
  return (s.mediaFolders ?? []).filter((f) => f.parent === parent);
}

/**
 * The images right inside a folder.
 *
 * @param s - The scenario.
 * @param folder - The folder; `undefined` — the root.
 * @returns The images in the document order.
 */
export function imagesIn(s: Scenario, folder: string | undefined): MediaItem[] {
  return s.media.filter((m) => m.folder === folder);
}

/**
 * The number of images in a folder and every folder inside it.
 *
 * @param s - The scenario.
 * @param folder - The folder.
 * @returns The number.
 */
export function folderTotal(s: Scenario, folder: string): number {
  const inside = new Set<string>([folder]);
  for (let grew = true; grew;) {
    grew = false;
    for (const f of s.mediaFolders ?? []) {
      if (f.parent !== undefined && inside.has(f.parent) && !inside.has(f.id)) { inside.add(f.id); grew = true; }
    }
  }
  return s.media.filter((m) => m.folder !== undefined && inside.has(m.folder)).length;
}

/**
 * The scenes that put an image on screen as an element, in the order of devices and scenes.
 *
 * @param s - The scenario.
 * @param media - The image id.
 * @returns The scenes.
 */
export function mediaUses(s: Scenario, media: string): MediaUse[] {
  const out: MediaUse[] = [];
  for (const v of s.variants) {
    for (const sc of v.scenes) {
      if ((sc.elements ?? []).some((e) => elementUses(e, media))) out.push({ device: v.id, scene: sc.id, title: sc.title ?? sc.id });
    }
  }
  return out;
}

/** Where an image is a tile of a panorama (step 10, card 18.9). */
export interface TileUse {
  device: string;
  scene: string;
  /** The title of the scene. */
  title: string;
  element: string;
  /** The place of the tile in the panorama, from 0. */
  index: number;
  /** The number of tiles of the panorama. */
  count: number;
}

/** Why a tile is not cut, replaced or deleted alone (card 18.9). */
export const TILE_TIP = "Плитка панорамы: панорама меняется целиком в свойствах элемента, плитки удаляются вместе с элементом";

/**
 * The panoramas an image is a tile of, in the order of devices and scenes.
 *
 * @param s - The scenario.
 * @param media - The image id.
 * @returns The places.
 */
export function tileUses(s: Scenario, media: string): TileUse[] {
  const out: TileUse[] = [];
  for (const v of s.variants) {
    for (const sc of v.scenes) {
      for (const e of sc.elements ?? []) {
        const index = e.tiles?.indexOf(media) ?? -1;
        if (index >= 0) out.push({ device: v.id, scene: sc.id, title: sc.title ?? sc.id, element: e.id, index, count: e.tiles!.length });
      }
    }
  }
  return out;
}

/**
 * The names of the images of a folder, but one.
 *
 * @param s - The scenario.
 * @param folder - The folder.
 * @param except - The image left out.
 * @returns The names.
 */
function titlesIn(s: Scenario, folder: string | undefined, except?: string): Set<string> {
  return new Set(imagesIn(s, folder).filter((m) => m.id !== except).map((m) => m.title));
}

/**
 * Whether a name is among the names, the case of the letters aside (card 12.21: «Экраны» and «экраны» are one name).
 *
 * @param names - The names.
 * @param name - The name.
 * @returns `true` when the name is taken.
 */
function hasName(names: ReadonlySet<string>, name: string): boolean {
  const low = name.toLowerCase();
  for (const n of names) if (n.toLowerCase() === low) return true;
  return false;
}

/**
 * What is wrong with a name of an image in its folder.
 *
 * @param s - The scenario.
 * @param media - The image id.
 * @param name - The name typed.
 * @returns The error, or `null` when the name fits.
 */
export function mediaNameError(s: Scenario, media: string, name: string): NameError | null {
  const title = name.trim();
  if (!title) return "empty";
  if (FORBIDDEN_NAME.test(title)) return "chars";
  const m = s.media.find((x) => x.id === media);
  return m && hasName(titlesIn(s, m.folder, media), title) ? "taken" : null;
}

/**
 * Renames an image. Scenes refer to its id, so nothing else changes.
 *
 * @param s - The scenario.
 * @param media - The image id.
 * @param name - The new name.
 * @returns The new scenario, or `null` when the name does not fit or is the same.
 */
export function renameMedia(s: Scenario, media: string, name: string): Scenario | null {
  const title = name.trim();
  const m = s.media.find((x) => x.id === media);
  if (!m || m.title === title || mediaNameError(s, media, title)) return null;
  return { ...s, media: s.media.map((x) => (x.id === media ? { ...x, title } : x)) };
}

/**
 * Moves an image into a folder; a name taken there gets `_001`, `_002` (decision 76).
 *
 * @param s - The scenario.
 * @param media - The image id.
 * @param folder - The folder; `undefined` — the root.
 * @returns The new scenario, or `null` when the image is already there or the folder is unknown.
 */
export function moveMedia(s: Scenario, media: string, folder: string | undefined): Scenario | null {
  const m = s.media.find((x) => x.id === media);
  if (!m || m.folder === folder || (folder !== undefined && !folderOf(s, folder))) return null;
  const title = freeTitle(m.title, titlesIn(s, folder));
  return {
    ...s,
    media: s.media.map((x) => {
      if (x.id !== media) return x;
      const next: MediaItem = { ...x, title };
      if (folder === undefined) delete next.folder;
      else next.folder = folder;
      return next;
    }),
  };
}

/**
 * Deletes an image no scene uses (decision Э3-16).
 *
 * @param s - The scenario.
 * @param media - The image id.
 * @returns The new scenario, or `null` when the image is used or unknown.
 */
export function deleteMedia(s: Scenario, media: string): Scenario | null {
  if (!s.media.some((m) => m.id === media) || mediaUses(s, media).length > 0) return null;
  return { ...s, media: s.media.filter((m) => m.id !== media) };
}

/**
 * Adds stored files to a folder as images, a whole batch as one change (decision 94). The name is the file name
 * without the extension, `_001` on a repeat in the folder; no scene is made — scenes come from dragging an image
 * onto the tree.
 *
 * @param s - The scenario.
 * @param folder - The folder; `undefined` — the root.
 * @param shots - The stored files.
 * @returns The new scenario and the new image ids, in the order of the files.
 */
export function addMedia(s: Scenario, folder: string | undefined, shots: readonly Screenshot[]): Created<string[]> {
  if (!shots.length || (folder !== undefined && !folderOf(s, folder))) return { scenario: s, created: [] };
  const taken = titlesIn(s, folder);
  const media = s.media.slice();
  const created: string[] = [];
  for (const shot of shots) {
    const id = nextMediaId(s, created);
    const title = freeTitle(shot.title, taken);
    taken.add(title);
    media.push({ id, title, ...(folder !== undefined ? { folder } : {}), file: shot.file, w: shot.w, h: shot.h });
    created.push(id);
  }
  return { scenario: { ...s, media }, created };
}

/**
 * The names of the folders right inside a folder, but one.
 *
 * @param s - The scenario.
 * @param parent - The folder.
 * @param except - The folder left out.
 * @returns The names.
 */
function folderTitlesIn(s: Scenario, parent: string | undefined, except?: string): Set<string> {
  return new Set(childFolders(s, parent).filter((f) => f.id !== except).map((f) => f.title));
}

/**
 * Makes a folder «Новая папка» inside a folder; a name taken there gets `_001`.
 *
 * @param s - The scenario.
 * @param parent - The folder; `undefined` — the root.
 * @returns The new scenario and the new folder id, or `null` for an unknown parent.
 */
export function addFolder(s: Scenario, parent: string | undefined): Created | null {
  if (parent !== undefined && !folderOf(s, parent)) return null;
  const folders = s.mediaFolders ?? [];
  const id = `folder-${maxSerial(folders.map((f) => f.id), "folder-") + 1}`;
  const title = freeTitle(NEW_FOLDER_TITLE, folderTitlesIn(s, parent));
  const folder: MediaFolder = { id, title, ...(parent !== undefined ? { parent } : {}) };
  return { scenario: { ...s, mediaFolders: [...folders, folder] }, created: id };
}

/**
 * What is wrong with a name of a folder among its neighbours.
 *
 * @param s - The scenario.
 * @param folder - The folder id.
 * @param name - The name typed.
 * @returns The error, or `null` when the name fits.
 */
export function folderNameError(s: Scenario, folder: string, name: string): NameError | null {
  const title = name.trim();
  if (!title) return "empty";
  if (FORBIDDEN_NAME.test(title)) return "chars";
  const f = folderOf(s, folder);
  return f && hasName(folderTitlesIn(s, f.parent, folder), title) ? "taken" : null;
}

/**
 * Renames a folder.
 *
 * @param s - The scenario.
 * @param folder - The folder id.
 * @param name - The new name.
 * @returns The new scenario, or `null` when the name does not fit or is the same.
 */
export function renameFolder(s: Scenario, folder: string, name: string): Scenario | null {
  const title = name.trim();
  const f = folderOf(s, folder);
  if (!f || f.title === title || folderNameError(s, folder, title)) return null;
  return { ...s, mediaFolders: (s.mediaFolders ?? []).map((x) => (x.id === folder ? { ...x, title } : x)) };
}

/**
 * A folder with every folder inside it, at any depth.
 *
 * @param s - The scenario.
 * @param folder - The folder id.
 * @returns The ids, the folder first.
 */
function folderBranch(s: Scenario, folder: string): string[] {
  const out = [folder];
  for (let i = 0; i < out.length; i++) out.push(...childFolders(s, out[i]).map((f) => f.id));
  return out;
}

/** What a folder holds, at any depth (cards 12.23, 12.25). */
export interface FolderContents {
  /** Images inside it and inside its folders. */
  images: number;
  /** Folders inside it, at any depth. */
  folders: number;
  /** Images of those that some scene uses: while there is one, the folder is not deleted (decision Э3-16). */
  used: number;
}

/**
 * What a folder holds.
 *
 * @param s - The scenario.
 * @param folder - The folder id.
 * @returns The counts.
 */
export function folderContents(s: Scenario, folder: string): FolderContents {
  const branch = new Set(folderBranch(s, folder));
  const images = s.media.filter((m) => m.folder !== undefined && branch.has(m.folder));
  return { images: images.length, folders: branch.size - 1, used: images.filter((m) => mediaUses(s, m.id).length > 0).length };
}

/**
 * Deletes a folder with everything in it: its folders and their images (owner, 2026-12-13). A folder where some image
 * stands in a scene is not deleted (decision Э3-16).
 *
 * @param s - The scenario.
 * @param folder - The folder id.
 * @returns The new scenario, or `null` when an image inside is used or the folder is unknown.
 */
export function deleteFolder(s: Scenario, folder: string): Scenario | null {
  if (!folderOf(s, folder) || folderContents(s, folder).used > 0) return null;
  const branch = new Set(folderBranch(s, folder));
  const mediaFolders = (s.mediaFolders ?? []).filter((f) => !branch.has(f.id));
  const next: Scenario = { ...s, mediaFolders, media: s.media.filter((m) => m.folder === undefined || !branch.has(m.folder)) };
  if (!mediaFolders.length) delete next.mediaFolders;
  return next;
}

/**
 * Whether the name typed to confirm a deletion is the folder's: the case and the spaces at the ends aside (card 12.25).
 *
 * @param title - The folder's name.
 * @param typed - What was typed.
 * @returns `true` when they match.
 */
export function confirmsName(title: string, typed: string): boolean {
  return typed.trim().toLowerCase() === title.trim().toLowerCase();
}

/**
 * Makes a scene of an image dropped on a scene of the tree (card 12.1): a new scene after it, named after the image,
 * the image its screenshot.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param after - The scene the image was dropped on.
 * @param media - The image id.
 * @param serial - The largest scene number issued in the session.
 * @returns The new scenario and the new scene id, or `null` for an unknown device, scene or image.
 */
export function sceneFromMedia(s: Scenario, device: string, after: string, media: string, serial: number): Created | null {
  const m = s.media.find((x) => x.id === media);
  if (!m) return null;
  const r = addScene(s, device, { after, serial });
  if (!r) return null;
  const scenario = withSceneOf(r.scenario, device, r.created, (x) => ({
    ...x, title: m.title, elements: [{ id: BACKGROUND_ELEMENT_ID, media, x: 0, y: 0 }],
  }));
  return scenario ? { scenario, created: r.created } : null;
}
