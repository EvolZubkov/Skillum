/**
 * @module features/sim-editor/__tests__/media-model
 * @description Plan Э3, task 8: the library of images as a file manager — folders and paths, names with `_001`
 * (decision 76), moving into a folder, an upload batch as one edit, deleting only an unused image (Э3-16), a scene
 * made of an image dropped on the tree.
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { editorReducer, initEditorState } from "../document/editor-state";
import {
  addFolder, addMedia, childFolders, confirmsName, deleteFolder, folderContents, deleteMedia, folderLabel, folderNameError, folderPath, folderTotal,
  imagesIn, mediaNameError, mediaUses, moveMedia, renameFolder, renameMedia, sceneFromMedia,
} from "../gallery/media-model";
import { folderMenu, folderUsedTip } from "../gallery/menus";
import { folderDeleteText } from "../gallery/folder-delete-dialog";

const D = "monitor-wuxga";

/** Two scenes from screenshots; folders «Экраны» and «Меню и окна › Справочник»; two images in «Экраны». */
function base(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "Сценарий", task: "Задание" }), D, [
    { title: "Входящие", file: "/f/1", w: 1920, h: 1200 },
    { title: "Карточка", file: "/f/2", w: 1920, h: 1200 },
  ], {}).scenario;
  return {
    ...s,
    mediaFolders: [{ id: "screens", title: "Экраны" }, { id: "dialogs", title: "Меню и окна" }, { id: "dir", title: "Справочник", parent: "dialogs" }],
    media: [
      ...s.media,
      { id: "img-10", title: "Меню", folder: "screens", file: "/f/m", w: 400, h: 300 },
      { id: "img-11", title: "Окно", folder: "screens", file: "/f/o", w: 700, h: 400 },
      { id: "img-12", title: "Справочник", folder: "dir", file: "/f/d", w: 700, h: 400 },
    ],
  };
}

describe("папки", () => {
  it("путь, подпись пути и число изображений с вложенными папками", () => {
    const s = base();
    expect(folderPath(s, "dir").map((f) => f.title)).toEqual(["Меню и окна", "Справочник"]);
    expect(folderPath(s, undefined)).toEqual([]);
    expect(folderLabel(s, "dir")).toBe("Меню и окна › Справочник");
    expect(folderLabel(s, undefined)).toBe("Без папки");
    expect(childFolders(s, undefined).map((f) => f.id)).toEqual(["screens", "dialogs"]);
    expect(imagesIn(s, undefined).map((m) => m.title)).toEqual(["Входящие", "Карточка"]);
    expect(folderTotal(s, "dialogs")).toBe(1);
    expect(folderTotal(s, "screens")).toBe(2);
  });

  it("новая папка — «Новая папка», повтор с _001; пустая папка удаляется", () => {
    let s = base();
    const a = addFolder(s, "screens")!;
    expect(a.created).toBe("folder-1");
    s = a.scenario;
    s = addFolder(s, "screens")!.scenario;
    expect(childFolders(s, "screens").map((f) => f.title)).toEqual(["Новая папка", "Новая папка_001"]);
    expect(addFolder(s, "nope")).toBeNull();
    expect(childFolders(deleteFolder(s, "folder-1")!, "screens").map((f) => f.id)).toEqual(["folder-2"]);
  });

  it("непустая папка удаляется со всем содержимым; с изображением из сцены — нет (12.23, 12.25)", () => {
    const s = base();
    expect(folderContents(s, "dialogs")).toEqual({ images: 1, folders: 1, used: 0 });
    const d = deleteFolder(s, "dialogs")!;
    expect(d.mediaFolders!.map((f) => f.id)).toEqual(["screens"]);
    expect(d.media.some((m) => m.id === "img-12")).toBe(false);
    const used = s.media.find((m) => m.folder === undefined)!.id;
    const withUsed: Scenario = { ...s, media: s.media.map((m) => (m.id === used ? { ...m, folder: "dir" } : m)) };
    expect(folderContents(withUsed, "dialogs").used).toBe(1);
    expect(deleteFolder(withUsed, "dialogs")).toBeNull();
    expect(confirmsName("Меню и окна", "  меню И окна ")).toBe(true);
    expect(confirmsName("Меню и окна", "Меню")).toBe(false);
  });

  it("имена сравниваются без учёта регистра", () => {
    const s = base();
    expect(folderNameError(s, "screens", "меню И ОКНА")).toBe("taken");
    expect(mediaNameError(s, "img-10", "окно")).toBe("taken");
  });

  it("переименование папки: пустое, запрещённые символы, повтор у соседей", () => {
    const s = base();
    expect(folderNameError(s, "screens", " ")).toBe("empty");
    expect(folderNameError(s, "screens", "a/b")).toBe("chars");
    expect(folderNameError(s, "screens", "Меню и окна")).toBe("taken");
    expect(folderNameError(s, "dir", "Экраны")).toBeNull();
    expect(renameFolder(s, "screens", "Окна")!.mediaFolders![0].title).toBe("Окна");
    expect(renameFolder(s, "screens", "Экраны")).toBeNull();
  });
});

describe("изображения", () => {
  it("имя: запрещённые символы и повтор в папке — ошибка, в другой папке можно", () => {
    const s = base();
    expect(mediaNameError(s, "img-10", "a:b")).toBe("chars");
    expect(mediaNameError(s, "img-10", "Окно")).toBe("taken");
    expect(mediaNameError(s, "img-10", "Справочник")).toBeNull();
    expect(renameMedia(s, "img-10", "Окно")).toBeNull();
    expect(renameMedia(s, "img-10", "  Главное меню ")!.media.find((m) => m.id === "img-10")!.title).toBe("Главное меню");
  });

  it("перенос в папку: занятое имя получает _001, в корень — без папки", () => {
    let s = base();
    s = moveMedia(s, "img-12", "screens")!;
    expect(imagesIn(s, "screens").map((m) => m.title)).toEqual(["Меню", "Окно", "Справочник"]);
    s = renameMedia(s, "img-11", "Входящие")!;
    s = moveMedia(s, "img-11", undefined)!;
    const moved = s.media.find((m) => m.id === "img-11")!;
    expect(moved.title).toBe("Входящие_001");
    expect("folder" in moved).toBe(false);
    expect(moveMedia(s, "img-11", undefined)).toBeNull();
    expect(moveMedia(s, "img-10", "nope")).toBeNull();
  });

  it("пачка — одна правка: имена с _001, сцены не создаются", () => {
    const s = base();
    const r = addMedia(s, "screens", [
      { title: "Меню", file: "/u/1", w: 10, h: 10 },
      { title: "Меню", file: "/u/2", w: 10, h: 10 },
      { title: "Отчёт", file: "/u/3", w: 10, h: 10 },
    ]);
    expect(imagesIn(r.scenario, "screens").map((m) => m.title)).toEqual(["Меню", "Окно", "Меню_001", "Меню_002", "Отчёт"]);
    expect(r.created).toHaveLength(3);
    expect(r.scenario.variants).toBe(s.variants);
    let st = initEditorState(s);
    st = editorReducer(st, { type: "apply", label: "Загрузить изображения", run: () => r.scenario });
    expect(st.history.past).toHaveLength(1);
    st = editorReducer(st, { type: "undo" });
    expect(st.history.present).toBe(s);
  });

  it("используемое изображение не удаляется, неиспользуемое — удаляется", () => {
    const s = base();
    const used = s.media[0].id;
    expect(mediaUses(s, used).map((u) => u.title)).toEqual(["Входящие"]);
    expect(deleteMedia(s, used)).toBeNull();
    expect(deleteMedia(s, "img-10")!.media.some((m) => m.id === "img-10")).toBe(false);
  });

  it("плитка панорамы — используемое изображение (шаг 10)", () => {
    const s = base();
    const sc = s.variants[0].scenes[1];
    sc.elements = [...(sc.elements ?? []), { id: "rows", scroll: "y", tiles: ["img-10", "img-11"], x: 0, y: 0, w: 960, h: 400 }];
    expect(mediaUses(s, "img-11").map((u) => u.title)).toEqual(["Карточка"]);
    expect(deleteMedia(s, "img-11")).toBeNull();
  });

  it("изображение на сцене в дереве — новая сцена после неё со скриншотом", () => {
    const s = base();
    const r = sceneFromMedia(s, D, "scene-1", "img-11", 2)!;
    const scenes = r.scenario.variants[0].scenes;
    expect(scenes.map((x) => x.id)).toEqual(["scene-1", "scene-3", "scene-2"]);
    expect(scenes[1]).toMatchObject({ title: "Окно", elements: [{ id: "bg", media: "img-11", x: 0, y: 0 }] });
    expect(sceneFromMedia(s, D, "scene-1", "nope", 2)).toBeNull();
  });
});

describe("меню папки и подтверждение удаления (12.23, 12.25)", () => {
  it("меню: открыть, новая папка, загрузить, переименовать, удалить; «Удалить» гаснет с подсказкой", () => {
    const items = (used: number) => folderMenu(used).filter((e) => e.kind === "item");
    expect(items(0).map((e) => e.kind === "item" && e.label)).toEqual(["Открыть в галерее", "Новая папка", "Загрузить изображения…", "Переименовать", "Удалить"]);
    expect(items(0).find((e) => e.kind === "item" && e.command === "folderDelete")).not.toHaveProperty("disabled");
    expect(items(6).find((e) => e.kind === "item" && e.command === "folderDelete")).toMatchObject({ disabled: "В папке изображения, которые стоят в сценах: 6" });
    expect(folderUsedTip(1)).toBe("В папке изображения, которые стоят в сценах: 1");
  });

  it("пояснение окна говорит, что уйдёт вместе с папкой", () => {
    expect(folderDeleteText(4, 0)).toBe("В папке 4 изображения, ни одно не стоит в сценах. Они удалятся вместе с папкой.");
    expect(folderDeleteText(2, 2)).toBe("В папке 2 изображения и 2 папки, ни одно изображение не стоит в сценах. Они удалятся вместе с папкой.");
    expect(folderDeleteText(1, 2)).toBe("В папке 1 изображение и 2 папки, изображение не стоит в сценах. Они удалятся вместе с папкой.");
    expect(folderDeleteText(1, 0)).toBe("В папке 1 изображение, оно не стоит в сценах. Оно удалится вместе с папкой.");
    expect(folderDeleteText(0, 1)).toBe("В папке 1 папка, изображений нет. Она удалится вместе с папкой.");
    expect(folderDeleteText(0, 3)).toBe("В папке 3 папки, изображений нет. Они удалятся вместе с папкой.");
  });
});
