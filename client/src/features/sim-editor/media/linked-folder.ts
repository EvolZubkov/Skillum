/**
 * @module features/sim-editor/media/linked-folder
 * @description A folder on the author's disk linked to the gallery (plan Э3, task 10; decision Э3-9; cards 12.10,
 * 12.19, 12.20; subsection 5.2 «Связь с папкой по шагам»). Linking writes the images out, one subfolder per gallery
 * folder; then the folder is read every 1.5 s by file name, time and size. A file changed and left the same for two
 * reads in a row is applied; when the tab comes back into view, at once. A changed file replaces the file of its image,
 * a new file becomes a new image, a deleted file deletes nothing. The handle of the folder and what was written out are
 * kept in `IndexedDB` under the key of the question, so the link outlives a reload. Built-in browser API only (File
 * System Access, `IndexedDB`, `FileSystemObserver` when there is one): no dependency.
 */
import type { Scenario } from "@shared/sim/contract";
import { folderPath } from "../gallery/media-model";

/** What a file of the folder looks like to the reader: its size and the time it was changed. */
export interface FileSig {
  size: number;
  mtime: number;
}

/** One read of the folder: the path of each image file, `/` between folders, and its look. */
export type Scan = Map<string, FileSig>;

/** The minimum of the File System Access API this module uses (not every TS DOM lib has it). */
export interface DirHandle {
  kind: "directory";
  name: string;
  values(): AsyncIterable<DirHandle | FileHandle>;
  getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle>;
  getFileHandle(name: string, o?: { create?: boolean }): Promise<FileHandle>;
  queryPermission?(o: { mode: "read" | "readwrite" }): Promise<PermissionState>;
  requestPermission?(o: { mode: "read" | "readwrite" }): Promise<PermissionState>;
}

/** A file of the folder. */
export interface FileHandle {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
}

/** A link kept between visits. */
export interface LinkRecord {
  handle: DirHandle;
  /** Path of a file → the image it was written from or loaded into. */
  files: Record<string, string>;
  /** Path of a file → how it looked when last applied. */
  base: Record<string, FileSig>;
}

/** How often the folder is read, ms (decision Э3-9). */
export const POLL_MS = 1500;

/** The tip of the unavailable «Связать с папкой…» (card 12.19). */
export const LINK_OFF_TIP = "Связь с папкой работает в Chrome, Edge и Яндекс Браузере. Здесь изображение можно заменить из файла или из буфера обмена";

/** The image files the link reads. */
const IMAGE_EXT = /\.(png|jpe?g|webp)$/i;

/**
 * Whether this browser can link a folder.
 *
 * @returns `true` with the File System Access API.
 */
export function canLinkFolder(): boolean {
  return typeof window !== "undefined" && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function";
}

/**
 * Whether two looks of a file are the same.
 *
 * @param a - One look.
 * @param b - The other.
 * @returns `true` when both are there and equal.
 */
export const sameSig = (a: FileSig | undefined, b: FileSig | undefined): boolean =>
  !!a && !!b && a.size === b.size && a.mtime === b.mtime;

/**
 * The files ready to apply: changed since applied (or new), and the same as at the read before — or at once, when the
 * tab has just come back into view (decision Э3-9: two equal reads, at once on return).
 *
 * @param base - How each file looked when last applied.
 * @param prev - The read before, `null` for the first.
 * @param now - This read.
 * @param atOnce - Apply without waiting for the second read.
 * @returns The paths, in the order of the read.
 */
export function settled(base: Readonly<Record<string, FileSig>>, prev: Scan | null, now: Scan, atOnce: boolean): string[] {
  const out: string[] = [];
  for (const [path, sig] of now) {
    if (sameSig(base[path], sig)) continue;
    if (atOnce || sameSig(prev?.get(path), sig)) out.push(path);
  }
  return out;
}

/**
 * A free file name in a folder: the name itself, else with `_001`, `_002` before the extension.
 *
 * @param name - The wanted name with its extension.
 * @param taken - The names already there, lower case.
 * @returns The name.
 */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 1; ; i += 1) {
    const next = `${stem}_${String(i).padStart(3, "0")}${ext}`;
    if (!taken.has(next.toLowerCase())) return next;
  }
}

/** An image to write out: where it goes and under what name. */
export interface OutFile {
  media: string;
  /** The folders on the way, the titles of the gallery folders. */
  dirs: string[];
  /** The name with the extension of the stored file. */
  name: string;
  file: string;
}

/**
 * The images of the gallery the folder has no file of yet: loaded, pasted or cut out after linking (card 12.10). They
 * are written out at once, under the same rules as linking.
 *
 * @param s - The scenario.
 * @param rec - The link.
 * @returns The files to write.
 */
export function newImagesPlan(s: Scenario, rec: Pick<LinkRecord, "files">): OutFile[] {
  const known = new Set(Object.values(rec.files));
  return exportPlan(s).filter((f) => !known.has(f.media));
}

/**
 * What linking writes out: every image of the gallery, in the subfolders of its gallery folders, named by its title
 * with the extension of its stored file; repeated names in one folder get `_001`.
 *
 * @param s - The scenario.
 * @returns The files.
 */
export function exportPlan(s: Scenario): OutFile[] {
  const taken = new Map<string, Set<string>>();
  return s.media.map((m) => {
    const dirs = folderPath(s, m.folder).map((f) => f.title);
    const key = dirs.join("/");
    const set = taken.get(key) ?? new Set<string>();
    taken.set(key, set);
    const ext = /\.[a-z0-9]+$/i.exec(m.file.split("?")[0])?.[0] ?? ".png";
    const name = freeName(`${m.title}${ext}`, set);
    set.add(name.toLowerCase());
    return { media: m.id, dirs, name, file: m.file };
  });
}

/**
 * The gallery folder a path of the linked folder lies in, by the titles of its subfolders; the root when there is none.
 *
 * @param s - The scenario.
 * @param path - The path of the file.
 * @returns The folder id, or `undefined` for the root.
 */
export function folderForPath(s: Scenario, path: string): string | undefined {
  const dirs = path.split("/").slice(0, -1);
  let parent: string | undefined;
  for (const d of dirs) {
    const f = (s.mediaFolders ?? []).find((x) => x.parent === parent && x.title.toLowerCase() === d.toLowerCase());
    if (!f) return parent;
    parent = f.id;
  }
  return parent;
}

/**
 * The title of an image from the name of its file.
 *
 * @param path - The path of the file.
 * @returns The name without folders and extension.
 */
export const titleOfPath = (path: string): string => (path.split("/").pop() ?? path).replace(/\.[^.]+$/, "");

/**
 * Reads the image files of a folder and of its subfolders.
 *
 * @param dir - The folder.
 * @param prefix - The path of the folder, for the recursion.
 * @param out - The read, for the recursion.
 * @returns The read and the handles of the files.
 */
export async function scanFolder(dir: DirHandle, prefix = "", out: { scan: Scan; files: Map<string, FileHandle> } = { scan: new Map(), files: new Map() }) {
  for await (const h of dir.values()) {
    const path = prefix ? `${prefix}/${h.name}` : h.name;
    if (h.kind === "directory") await scanFolder(h, path, out);
    else if (IMAGE_EXT.test(h.name)) {
      const f = await h.getFile();
      out.scan.set(path, { size: f.size, mtime: f.lastModified });
      out.files.set(path, h);
    }
  }
  return out;
}

/**
 * Writes the images out into the folder; a name already taken on the disk gets `_001`, nothing there is overwritten.
 *
 * @param dir - The folder.
 * @param plan - The files.
 * @param read - Reads a stored file.
 * @returns Path → image, and how each written file looks.
 */
export async function writeOut(dir: DirHandle, plan: readonly OutFile[], read: (url: string) => Promise<Blob>): Promise<Pick<LinkRecord, "files" | "base">> {
  const files: Record<string, string> = {};
  const base: Record<string, FileSig> = {};
  const names = new Map<DirHandle, Set<string>>();
  const namesOf = async (d: DirHandle) => {
    let set = names.get(d);
    if (!set) {
      set = new Set<string>();
      for await (const h of d.values()) set.add(h.name.toLowerCase());
      names.set(d, set);
    }
    return set;
  };
  for (const f of plan) {
    let d = dir;
    for (const name of f.dirs) d = await d.getDirectoryHandle(name, { create: true });
    const taken = await namesOf(d);
    const name = freeName(f.name, taken);
    taken.add(name.toLowerCase());
    const h = await d.getFileHandle(name, { create: true });
    const w = await h.createWritable();
    await w.write(await read(f.file));
    await w.close();
    const written = await h.getFile();
    const path = [...f.dirs, name].join("/");
    files[path] = f.media;
    base[path] = { size: written.size, mtime: written.lastModified };
  }
  return { files, base };
}

const DB = "tb-sim-editor";
const STORE = "linked-folders";

/**
 * Opens the database of the links.
 *
 * @returns The database.
 */
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore(STORE); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

/**
 * Runs one request over the store of the links.
 *
 * @param mode - Reading or writing.
 * @param run - The request.
 * @returns Its result.
 */
async function withStore<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = run(db.transaction(STORE, mode).objectStore(STORE));
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Keeps the link of a question.
 *
 * @param key - The question id.
 * @param rec - The link.
 */
export async function saveLink(key: string, rec: LinkRecord): Promise<void> {
  await withStore("readwrite", (s) => s.put(rec, key));
}

/**
 * Reads the link of a question.
 *
 * @param key - The question id.
 * @returns The link, or `undefined`.
 */
export async function loadLink(key: string): Promise<LinkRecord | undefined> {
  return withStore<LinkRecord | undefined>("readonly", (s) => s.get(key) as IDBRequest<LinkRecord | undefined>);
}

/**
 * Forgets the link of a question.
 *
 * @param key - The question id.
 */
export async function dropLink(key: string): Promise<void> {
  await withStore("readwrite", (s) => s.delete(key));
}
