/**
 * @module features/sim-editor/__tests__/linked-folder.test
 * @description The linked folder (plan Э3, task 10; decision Э3-9) on a replaced File System Access API: writing the
 * images out, the reads every 1.5 s, the rule of two equal reads, at once on return to the tab, a new file, a deleted
 * file, the link kept between visits.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import {
  exportPlan, folderForPath, freeName, scanFolder, settled, titleOfPath, type DirHandle, type FileHandle, type FileSig,
} from "../media/linked-folder";
import { useLinkedFolder } from "../media/use-linked-folder";

const store = vi.hoisted(() => new Map<string, unknown>());
vi.mock("../media/linked-folder", async (orig) => ({
  ...(await orig<typeof import("../media/linked-folder")>()),
  saveLink: vi.fn(async (k: string, r: unknown) => { store.set(k, r); }),
  loadLink: vi.fn(async (k: string) => store.get(k)),
  dropLink: vi.fn(async (k: string) => { store.delete(k); }),
}));

/** The clock of the fake disk: every write moves it on. */
let clock = 1000;

/** A file of the fake disk. */
function fakeFile(name: string, text: string): FileHandle & { put(text: string): void } {
  let bytes = text;
  let mtime = clock;
  return {
    kind: "file",
    name,
    getFile: async () => new File([bytes], name, { lastModified: mtime }),
    createWritable: async () => ({
      write: async (b: Blob) => { bytes = await b.text(); mtime = ++clock; },
      close: async () => undefined,
    }),
    put(t: string) { bytes = t; mtime = ++clock; },
  };
}

/** A folder of the fake disk. */
function fakeDir(name: string): DirHandle & { items: Map<string, DirHandle | FileHandle> } {
  const items = new Map<string, DirHandle | FileHandle>();
  const d: DirHandle & { items: typeof items } = {
    kind: "directory",
    name,
    items,
    values: () => ({
      async *[Symbol.asyncIterator]() { for (const v of [...items.values()]) yield v; },
    }),
    getDirectoryHandle: async (n, o) => {
      const h = items.get(n);
      if (h?.kind === "directory") return h;
      if (!o?.create) throw new DOMException("no", "NotFoundError");
      const nd = fakeDir(n);
      items.set(n, nd);
      return nd;
    },
    getFileHandle: async (n, o) => {
      const h = items.get(n);
      if (h?.kind === "file") return h;
      if (!o?.create) throw new DOMException("no", "NotFoundError");
      const f = fakeFile(n, "");
      items.set(n, f);
      return f;
    },
    queryPermission: async () => "granted",
  };
  return d;
}

/** Two images, one of them in the folder «Экраны». */
function doc(): Scenario {
  return {
    ...emptyScenario({ title: "С", task: "З" }),
    mediaFolders: [{ id: "screens", title: "Экраны" }],
    media: [
      { id: "a", title: "Входящие", folder: "screens", file: "/u/a.png", w: 10, h: 10 },
      { id: "b", title: "Карточка", file: "/u/b.png", w: 10, h: 10 },
    ],
  };
}

describe("модель связанной папки", () => {
  it("применяется файл, не менявшийся две проверки подряд; при возврате во вкладку — сразу", () => {
    const sig = (size: number, mtime: number): FileSig => ({ size, mtime });
    const base = { "x.png": sig(1, 1) };
    const r1 = new Map([["x.png", sig(2, 2)]]);
    expect(settled(base, null, r1, false)).toEqual([]);
    expect(settled(base, r1, new Map([["x.png", sig(3, 3)]]), false)).toEqual([]);
    expect(settled(base, new Map([["x.png", sig(3, 3)]]), new Map([["x.png", sig(3, 3)]]), false)).toEqual(["x.png"]);
    expect(settled(base, null, r1, true)).toEqual(["x.png"]);
    expect(settled(base, null, new Map([["x.png", sig(1, 1)]]), true)).toEqual([]);
  });

  it("выкладка: подпапки по папкам галереи, повтор имени — _001", () => {
    const s = { ...doc(), media: [...doc().media, { id: "c", title: "Карточка", file: "/u/c.webp", w: 1, h: 1 }, { id: "d", title: "Карточка", file: "/u/d.png", w: 1, h: 1 }] };
    expect(exportPlan(s).map((f) => [...f.dirs, f.name].join("/"))).toEqual(["Экраны/Входящие.png", "Карточка.png", "Карточка.webp", "Карточка_001.png"]);
    expect(freeName("a.png", new Set(["a.png", "a_001.png"]))).toBe("a_002.png");
    expect(folderForPath(s, "Экраны/Новый.png")).toBe("screens");
    expect(folderForPath(s, "Чужая/Новый.png")).toBeUndefined();
    expect(titleOfPath("Экраны/Новый.png")).toBe("Новый");
  });

  it("чтение папки берёт только изображения, с подпапками", async () => {
    const root = fakeDir("R");
    root.items.set("a.png", fakeFile("a.png", "aa"));
    root.items.set("notes.txt", fakeFile("notes.txt", "t"));
    const sub = await root.getDirectoryHandle("Экраны", { create: true });
    (sub as ReturnType<typeof fakeDir>).items.set("b.jpg", fakeFile("b.jpg", "bbb"));
    const { scan } = await scanFolder(root);
    expect([...scan.keys()]).toEqual(["a.png", "Экраны/b.jpg"]);
    expect(scan.get("Экраны/b.jpg")?.size).toBe(3);
  });
});

describe("опрос связанной папки", () => {
  let root: ReturnType<typeof fakeDir>;
  const onChanged = vi.fn(async (_media: string, _file: File): Promise<void> => undefined);
  const onAdded = vi.fn(async (_folder: string | undefined, _file: File, _title: string): Promise<string | null> => "new-1");
  const onError = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    store.clear();
    onChanged.mockClear();
    onAdded.mockClear();
    onError.mockClear();
    root = fakeDir("Регистрация письма");
    (window as unknown as { showDirectoryPicker: () => Promise<DirHandle> }).showDirectoryPicker = async () => root;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(`img:${url}`)));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    delete (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker;
  });

  const mount = async () => {
    const h = renderHook(() => useLinkedFolder({ questionId: "q1", scenario: doc, onChanged, onAdded, onError }));
    await act(async () => { await h.result.current.link(); });
    return h;
  };
  const read = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(1500); }); };
  const fileAt = async (path: string) => {
    const parts = path.split("/");
    let d: DirHandle = root;
    for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p);
    return (await d.getFileHandle(parts[parts.length - 1])) as ReturnType<typeof fakeFile>;
  };

  it("связывание выкладывает изображения и показывает папку", async () => {
    const h = await mount();
    expect(h.result.current.name).toBe("Регистрация письма");
    expect(h.result.current.count).toBe(2);
    expect(await (await (await fileAt("Экраны/Входящие.png")).getFile()).text()).toBe("img:/u/a.png");
    expect(store.has("q1")).toBe(true);
  });

  it("изменённый файл применяется после двух одинаковых проверок, один раз", async () => {
    await mount();
    (await fileAt("Карточка.png")).put("edited");
    await read();
    expect(onChanged).not.toHaveBeenCalled();
    await read();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onChanged.mock.calls[0][0]).toBe("b");
    await read();
    await read();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("файл, который ещё пишется, ждёт; при возврате во вкладку — сразу", async () => {
    await mount();
    const f = await fileAt("Экраны/Входящие.png");
    f.put("v1");
    await read();
    f.put("v2");
    await read();
    expect(onChanged).not.toHaveBeenCalled();
    f.put("v3");
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); await vi.advanceTimersByTimeAsync(0); });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onChanged.mock.calls[0][0]).toBe("a");
  });

  it("новый файл — в галерею, в папку своей подпапки; удалённый ничего не удаляет", async () => {
    const h = await mount();
    const sub = (await root.getDirectoryHandle("Экраны")) as ReturnType<typeof fakeDir>;
    sub.items.set("Новый.png", fakeFile("Новый.png", "n"));
    root.items.delete("Карточка.png");
    await read();
    await read();
    expect(onAdded).toHaveBeenCalledTimes(1);
    expect(onAdded.mock.calls[0][0]).toBe("screens");
    expect(onAdded.mock.calls[0][2]).toBe("Новый");
    expect(onChanged).not.toHaveBeenCalled();
    expect(h.result.current.count).toBe(3);
  });

  it("«Завершить» снимает связь и забывает её", async () => {
    const h = await mount();
    act(() => { h.result.current.finish(); });
    expect(h.result.current.name).toBeNull();
    (await fileAt("Карточка.png")).put("x");
    await read();
    await read();
    expect(onChanged).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(store.has("q1")).toBe(false);
  });

  it("связь прошлого визита возвращается, когда браузер разрешает папку без вопроса", async () => {
    await mount();
    const h2 = renderHook(() => useLinkedFolder({ questionId: "q1", scenario: doc, onChanged, onAdded, onError }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(h2.result.current.name).toBe("Регистрация письма");
  });

  it("новое изображение галереи сразу ложится в папку, занятое имя — с _001 (12.10)", async () => {
    let s = doc();
    const h = renderHook(() => useLinkedFolder({ questionId: "q1", scenario: () => s, onChanged, onAdded, onError }));
    await act(async () => { await h.result.current.link(); });
    s = { ...s, media: [...s.media, { id: "c", title: "Карточка", file: "/u/c.png", w: 10, h: 10 }] };
    await read();
    expect(await (await (await fileAt("Карточка_001.png")).getFile()).text()).toBe("img:/u/c.png");
    expect(h.result.current.count).toBe(3);
    await read();
    await read();
    expect(onAdded).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  /** A link of an earlier visit whose folder the browser asks about again. */
  const pausedVisit = async (answer: PermissionState) => {
    (await mount()).unmount();
    root.queryPermission = async () => "prompt";
    root.requestPermission = async () => answer;
    const h = renderHook(() => useLinkedFolder({ questionId: "q1", scenario: doc, onChanged, onAdded, onError }));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    return h;
  };

  it("без разрешения связь прошлого визита приостановлена, не забыта; «Возобновить» приносит правки перерыва (12.26)", async () => {
    const h = await pausedVisit("granted");
    expect(h.result.current.name).toBeNull();
    expect(h.result.current.paused).toBe("Регистрация письма");
    expect(store.has("q1")).toBe(true);
    (await fileAt("Карточка.png")).put("edited");
    onChanged.mockClear();
    await act(async () => { await h.result.current.resume(); await vi.advanceTimersByTimeAsync(0); });
    expect(h.result.current.paused).toBeNull();
    expect(h.result.current.name).toBe("Регистрация письма");
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(onChanged.mock.calls[0][0]).toBe("b");
  });

  it("отказ в разрешении оставляет связь приостановленной; «Завершить» её забывает", async () => {
    const h = await pausedVisit("denied");
    await act(async () => { await h.result.current.resume(); });
    expect(h.result.current.paused).toBe("Регистрация письма");
    expect(h.result.current.name).toBeNull();
    act(() => { h.result.current.finish(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(h.result.current.paused).toBeNull();
    expect(store.has("q1")).toBe(false);
  });

  it("папки больше нет — «Папка … недоступна», связь снята", async () => {
    const h = await pausedVisit("granted");
    root.values = () => { throw new DOMException("gone", "NotFoundError"); };
    await act(async () => { await h.result.current.resume(); await vi.advanceTimersByTimeAsync(0); });
    expect(onError).toHaveBeenCalledWith("Папка «Регистрация письма» недоступна");
    expect(h.result.current.paused).toBeNull();
    expect(h.result.current.name).toBeNull();
    expect(store.has("q1")).toBe(false);
  });
});
