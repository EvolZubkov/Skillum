/**
 * @module features/sim-editor/media/use-linked-folder
 * @description The linked folder of the editor window (plan Э3, task 10; decision Э3-9; cards 12.10, 12.19, 12.20):
 * links the gallery to a folder on the disk, reads it every 1.5 s while the tab is in view and at once when it comes
 * back, applies the files that settled, and keeps the link in `IndexedDB` under the question. An image the gallery
 * gains after linking is written into the folder at the next read. A link kept from an earlier visit whose folder the
 * browser no longer allows without asking is paused, not dropped (card 12.26): «Возобновить» asks for access,
 * «Завершить» forgets the folder. What a changed or a new file does to the document is the window's business: the hook
 * only calls it.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Scenario } from "@shared/sim/contract";
import {
  canLinkFolder, dropLink, exportPlan, folderForPath, loadLink, newImagesPlan, POLL_MS, saveLink, scanFolder, settled,
  titleOfPath, writeOut, type DirHandle, type LinkRecord, type Scan,
} from "./linked-folder";

/** What the window does with the files of the folder. */
export interface LinkedFolderDeps {
  /** The question: the key of the link. */
  questionId: string;
  /** The document now. */
  scenario: () => Scenario;
  /** A changed file of an image: replace its file. */
  onChanged: (media: string, file: File) => Promise<void>;
  /** A new file: a new image in a gallery folder; gives its id, `null` when refused. */
  onAdded: (folder: string | undefined, file: File, title: string) => Promise<string | null>;
  /** The link broke or could not be made. */
  onError: (title: string) => void;
}

/** The state and the commands of the link. */
export interface LinkedFolder {
  /** The browser can link a folder. */
  supported: boolean;
  /** The name of the linked folder, `null` without a link. */
  name: string | null;
  /** The name of the folder whose link waits for access (card 12.26), `null` otherwise. */
  paused: string | null;
  /** How many files of the folder stand for images. */
  count: number;
  /** Writing the images out. */
  busy: boolean;
  link: () => Promise<void>;
  /** Asks the browser for access to the paused folder again. */
  resume: () => Promise<void>;
  finish: () => void;
}

/**
 * Reads a stored image for writing it out.
 *
 * @param url - The address of the stored file.
 * @returns The file.
 */
async function readStored(url: string): Promise<Blob> {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(String(res.status));
  return res.blob();
}

/** `FileSystemObserver` where the browser has it. */
type ObserverCtor = new (cb: () => void) => { observe(h: DirHandle, o: { recursive: boolean }): Promise<void>; disconnect(): void };

/**
 * The linked folder of a window.
 *
 * @param deps - The question and what to do with the files.
 * @returns The state and the commands.
 */
export function useLinkedFolder(deps: LinkedFolderDeps): LinkedFolder {
  const supported = canLinkFolder();
  const d = useRef(deps);
  d.current = deps;
  const rec = useRef<LinkRecord | null>(null);
  const prev = useRef<Scan | null>(null);
  const busyRef = useRef(false);
  const [name, setName] = useState<string | null>(null);
  const pausedRec = useRef<LinkRecord | null>(null);
  const [paused, setPaused] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const stop = useCallback(() => {
    rec.current = null;
    prev.current = null;
    setName(null);
    setCount(0);
  }, []);

  const tick = useCallback(async (atOnce: boolean) => {
    const r = rec.current;
    if (!r || busyRef.current) return;
    busyRef.current = true;
    try {
      const { scan, files } = await scanFolder(r.handle);
      const ready = settled(r.base, prev.current, scan, atOnce);
      prev.current = scan;
      for (const path of ready) {
        const h = files.get(path);
        const sig = scan.get(path);
        if (!h || !sig || rec.current !== r) continue;
        const file = await h.getFile();
        const doc = d.current.scenario();
        const media = r.files[path];
        if (media && doc.media.some((m) => m.id === media)) await d.current.onChanged(media, file);
        else {
          const id = await d.current.onAdded(folderForPath(doc, path), file, titleOfPath(path));
          if (id) r.files[path] = id;
        }
        // Applied or refused, this look of the file is done: a refused file waits for its next change.
        r.base[path] = sig;
      }
      // New images of the gallery go into the folder at once, nothing there overwritten (card 12.10).
      const fresh = rec.current === r ? newImagesPlan(d.current.scenario(), r) : [];
      if (fresh.length) {
        const out = await writeOut(r.handle, fresh, readStored);
        Object.assign(r.files, out.files);
        Object.assign(r.base, out.base);
      }
      if ((ready.length || fresh.length) && rec.current === r) {
        setCount(Object.keys(r.files).length);
        await saveLink(d.current.questionId, r);
      }
    } catch {
      if (rec.current === r) {
        stop();
        void dropLink(d.current.questionId).catch(() => undefined);
        d.current.onError("Связь с папкой прервана: папка недоступна");
      }
    } finally {
      busyRef.current = false;
    }
  }, [stop]);

  const start = useCallback((r: LinkRecord) => {
    rec.current = r;
    prev.current = null;
    setName(r.handle.name);
    setCount(Object.keys(r.files).length);
  }, []);

  // The link kept from an earlier visit comes back when the browser still allows the folder without asking; otherwise it
  // waits paused for «Возобновить» (card 12.26).
  useEffect(() => {
    if (!supported) return;
    let live = true;
    void (async () => {
      try {
        const r = await loadLink(deps.questionId);
        if (!r || !live) return;
        const perm = await r.handle.queryPermission?.({ mode: "readwrite" });
        if (perm === "granted") start(r);
        else {
          pausedRec.current = r;
          setPaused(r.handle.name);
        }
      } catch { /* no link */ }
    })();
    return () => { live = false; };
  }, [deps.questionId, supported, start]);

  // Reading: every 1.5 s while the tab is in view, at once when it comes back; on every change the observer reports.
  useEffect(() => {
    if (!name) return;
    const timer = window.setInterval(() => { if (!document.hidden) void tick(false); }, POLL_MS);
    const onVisible = () => { if (!document.hidden) void tick(true); };
    document.addEventListener("visibilitychange", onVisible);
    const Observer = (window as unknown as { FileSystemObserver?: ObserverCtor }).FileSystemObserver;
    const obs = Observer && rec.current ? new Observer(() => { void tick(false); }) : null;
    if (obs && rec.current) obs.observe(rec.current.handle, { recursive: true }).catch(() => undefined);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      obs?.disconnect();
    };
  }, [name, tick]);

  const link = useCallback(async () => {
    const pick = (window as unknown as { showDirectoryPicker?: (o: { mode: "readwrite"; id?: string }) => Promise<DirHandle> }).showDirectoryPicker;
    if (!pick) return;
    let handle: DirHandle;
    try {
      handle = await pick({ mode: "readwrite", id: "tb-sim-media" });
    } catch {
      return; // the author closed the system window
    }
    setBusy(true);
    try {
      const out = await writeOut(handle, exportPlan(d.current.scenario()), readStored);
      const r: LinkRecord = { handle, ...out };
      await saveLink(d.current.questionId, r);
      start(r);
    } catch {
      d.current.onError(`Изображения не выложены в папку «${handle.name}»`);
    } finally {
      setBusy(false);
    }
  }, [start]);

  const resume = useCallback(async () => {
    const r = pausedRec.current;
    if (!r) return;
    let perm: PermissionState = "denied";
    try {
      perm = (await r.handle.requestPermission?.({ mode: "readwrite" })) ?? "denied";
    } catch { /* the browser refused to ask */ }
    if (perm !== "granted" || pausedRec.current !== r) return; // refused: the link stays paused
    pausedRec.current = null;
    setPaused(null);
    try {
      await scanFolder(r.handle);
    } catch {
      void dropLink(d.current.questionId).catch(() => undefined);
      d.current.onError(`Папка «${r.handle.name}» недоступна`);
      return;
    }
    start(r);
    // What changed during the pause comes at once, as messages of card 12.20.
    void tick(true);
  }, [start, tick]);

  const finish = useCallback(() => {
    stop();
    pausedRec.current = null;
    setPaused(null);
    void dropLink(d.current.questionId).catch(() => undefined);
  }, [stop]);

  return { supported, name, paused, count, busy, link, resume, finish };
}
