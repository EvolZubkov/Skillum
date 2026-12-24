/**
 * @module features/sim-editor/__tests__/document
 * @description Plan Э2, task 2: the editor's document model — the history of edits (undo, redo, a
 * batch as one edit), the edit commands of stage Э2 on scenes and screenshots, and the window state
 * that tells unsaved edits and keeps one selection for the whole window.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, Scene } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { createHistory, pushHistory, redoHistory, undoHistory, HISTORY_LIMIT } from "../document/history";
import { freeTitle, naturalCompare, nextSceneId, suffixedId } from "../document/ids";
import {
  addScene, deleteScene, duplicateScene, loadScreenshots, moveScene, renameScene, setStartScene,
  type Screenshot,
} from "../document/commands";
import { editorReducer, initEditorState, isDirty } from "../document/editor-state";

const DEVICE = "monitor-wuxga";

/** A new scenario with the named screenshots loaded as scenes. */
function withScenes(...names: string[]): Scenario {
  const s = emptyScenario({ title: "Сценарий", task: "Задание" });
  return loadScreenshots(s, DEVICE, names.map((n, i) => shot(n, i)), {}).scenario;
}

function shot(name: string, i: number): Screenshot {
  return { title: name, file: `/api/media/f${i}`, w: 1920, h: 1200 };
}

const scenes = (s: Scenario): Scene[] => s.variants[0].scenes;
const ids = (s: Scenario): string[] => scenes(s).map((x) => x.id);
const titles = (s: Scenario): (string | undefined)[] => scenes(s).map((x) => x.title);

describe("история правок", () => {
  it("правка, отмена, повтор; новая правка обрезает повтор", () => {
    let h = createHistory("a");
    h = pushHistory(h, "b", "правка 1");
    h = pushHistory(h, "c", "правка 2");
    h = undoHistory(h);
    expect(h.present).toBe("b");
    h = redoHistory(h);
    expect(h.present).toBe("c");
    h = undoHistory(undoHistory(h));
    expect(h.present).toBe("a");
    expect(undoHistory(h)).toBe(h);
    h = pushHistory(h, "d", "правка 3");
    expect(h.future).toEqual([]);
    expect(redoHistory(h)).toBe(h);
  });

  it("глубина ограничена: самые старые правки выпадают", () => {
    let h = createHistory(0);
    for (let i = 1; i <= HISTORY_LIMIT + 5; i += 1) h = pushHistory(h, i, `правка ${i}`);
    expect(h.past).toHaveLength(HISTORY_LIMIT);
    expect(h.past[0].value).toBe(5);
  });
});

describe("идентификаторы и имена", () => {
  it("естественный порядок: 2 раньше 10, без учёта регистра", () => {
    expect(["10 Б", "2 а", "01 В"].sort(naturalCompare)).toEqual(["01 В", "2 а", "10 Б"]);
  });

  it("scene-N: следующий после самого большого номера и после выданного в сеансе (решение 61)", () => {
    const s = withScenes("a", "b", "c");
    expect(nextSceneId(s, 0)).toBe("scene-4");
    expect(nextSceneId(s, 7)).toBe("scene-8");
  });

  it("копия: form → form-2, занятый — form-3", () => {
    expect(suffixedId("form", new Set(["form"]))).toBe("form-2");
    expect(suffixedId("form", new Set(["form", "form-2"]))).toBe("form-3");
  });

  it("повтор имени в папке — _001, _002 (решение 76)", () => {
    expect(freeTitle("Экран", new Set())).toBe("Экран");
    expect(freeTitle("Экран", new Set(["Экран"]))).toBe("Экран_001");
    expect(freeTitle("Экран", new Set(["Экран", "Экран_001"]))).toBe("Экран_002");
  });
});

describe("загрузка скриншотов (карточки 2.1, 2.2; решения 61, 94)", () => {
  it("сцены в естественном порядке имён, у каждой фон из своего изображения; первая — стартовая", () => {
    const s0 = emptyScenario({ title: "Сценарий", task: "Задание" });
    const { scenario, created } = loadScreenshots(s0, DEVICE, [shot("10 Архив", 0), shot("2 Входящие", 1), shot("01 Рабочий стол", 2)], {});
    expect(titles(scenario)).toEqual(["01 Рабочий стол", "2 Входящие", "10 Архив"]);
    expect(ids(scenario)).toEqual(["scene-1", "scene-2", "scene-3"]);
    expect(created).toEqual(["scene-1", "scene-2", "scene-3"]);
    expect(scenario.variants[0].start).toBe("scene-1");
    expect(scenario.media.map((m) => [m.title, m.file])).toEqual([
      ["01 Рабочий стол", "/api/media/f2"], ["2 Входящие", "/api/media/f1"], ["10 Архив", "/api/media/f0"],
    ]);
    expect(scenario.media.every((m) => m.folder === undefined)).toBe(true);
    const first = scenes(scenario)[0];
    expect(first.elements).toEqual([{ id: "bg", media: scenario.media[0].id, x: 0, y: 0 }]);
    expect(s0.variants[0].scenes).toEqual([]);
  });

  it("повтор имени изображения в корне галереи получает _001", () => {
    const s = loadScreenshots(withScenes("Экран"), DEVICE, [shot("Экран", 5)], {}).scenario;
    expect(s.media.map((m) => m.title)).toEqual(["Экран", "Экран_001"]);
    expect(titles(s)).toEqual(["Экран", "Экран"]);
  });

  it("«Выбрать другой файл»: сцена встаёт на место отклонённого", () => {
    const s = withScenes("01", "02", "04");
    const { scenario } = loadScreenshots(s, DEVICE, [shot("03", 9)], { at: 2 });
    expect(titles(scenario)).toEqual(["01", "02", "03", "04"]);
    expect(ids(scenario)).toEqual(["scene-1", "scene-2", "scene-4", "scene-3"]);
  });

  it("старт не трогается, если стартовая сцена уже есть", () => {
    const s = withScenes("01");
    expect(loadScreenshots(s, DEVICE, [shot("00", 3)], {}).scenario.variants[0].start).toBe("scene-1");
  });
});

describe("команды сцены", () => {
  it("переименовать: пустое имя не применяется", () => {
    const s = withScenes("a");
    expect(titles(renameScene(s, DEVICE, "scene-1", "Рабочий стол")!)).toEqual(["Рабочий стол"]);
    expect(renameScene(s, DEVICE, "scene-1", "  ")).toBeNull();
    expect(renameScene(s, DEVICE, "nope", "x")).toBeNull();
  });

  it("добавить сцену: после выделенной или в конец; «Новая сцена», scene-N", () => {
    const s = withScenes("a", "b");
    const after = addScene(s, DEVICE, { after: "scene-1", serial: 0 })!;
    expect(ids(after.scenario)).toEqual(["scene-1", "scene-3", "scene-2"]);
    expect(scenes(after.scenario)[1]).toEqual({ id: "scene-3", title: "Новая сцена" });
    expect(after.created).toBe("scene-3");
    expect(ids(addScene(s, DEVICE, { serial: 0 })!.scenario)).toEqual(["scene-1", "scene-2", "scene-3"]);
  });

  it("дублировать: новые идентификаторы сцены, зон и сочетаний; ссылки копии — на её зоны", () => {
    const s = withScenes("form");
    const sc = scenes(s)[0];
    sc.id = "form";
    s.variants[0].start = "form";
    sc.zones = [
      { id: "save", x: 0, y: 0, w: 10, h: 10, branches: [{ effects: [{ show: "zone:ok" }, { goto: "form" }] }] },
      { id: "ok", x: 20, y: 0, w: 10, h: 10, hidden: true, branches: [{ effects: [] }] },
    ] as Scene["zones"];
    sc.keys = [{ id: "k-save", keys: "Ctrl+S", branches: [{ effects: [{ hide: "zone:save" }] }] }] as Scene["keys"];
    const { scenario, created } = duplicateScene(s, DEVICE, "form")!;
    expect(ids(scenario)).toEqual(["form", "form-2"]);
    expect(created).toBe("form-2");
    const copy = scenes(scenario)[1];
    expect(copy.title).toBe("form");
    expect(copy.zones!.map((z) => z.id)).toEqual(["save-2", "ok-2"]);
    expect(copy.keys!.map((k) => k.id)).toEqual(["k-save-2"]);
    expect(copy.zones![0].branches![0].effects).toEqual([{ show: "zone:ok-2" }, { goto: "form" }]);
    expect(copy.keys![0].branches![0].effects).toEqual([{ hide: "zone:save-2" }]);
    expect(scenes(scenario)[0].zones!.map((z) => z.id)).toEqual(["save", "ok"]);
  });

  it("удалить: стартовую сменяет следующая, а у последней — предыдущая (решение 106); ссылки не чистятся", () => {
    const s = withScenes("a", "b", "c");
    expect(deleteScene(s, DEVICE, "scene-1")!.variants[0].start).toBe("scene-2");
    const last = setStartScene(s, DEVICE, "scene-3")!;
    expect(deleteScene(last, DEVICE, "scene-3")!.variants[0].start).toBe("scene-2");
    expect(ids(deleteScene(s, DEVICE, "scene-2")!)).toEqual(["scene-1", "scene-3"]);
    expect(deleteScene(s, DEVICE, "nope")).toBeNull();
  });

  it("сделать стартовой; у стартовой — неприменимо", () => {
    const s = withScenes("a", "b");
    expect(setStartScene(s, DEVICE, "scene-2")!.variants[0].start).toBe("scene-2");
    expect(setStartScene(s, DEVICE, "scene-1")).toBeNull();
  });

  it("вверх и вниз без этапов; у краёв — неприменимо", () => {
    const s = withScenes("a", "b", "c");
    expect(ids(moveScene(s, DEVICE, "scene-2", -1)!)).toEqual(["scene-2", "scene-1", "scene-3"]);
    expect(ids(moveScene(s, DEVICE, "scene-2", 1)!)).toEqual(["scene-1", "scene-3", "scene-2"]);
    expect(moveScene(s, DEVICE, "scene-1", -1)).toBeNull();
    expect(moveScene(s, DEVICE, "scene-3", 1)).toBeNull();
  });

  it("с края этапа — в соседний этап, даже пустой; у краёв первого и последнего этапа — неприменимо (решение 66)", () => {
    const s = withScenes("a", "b", "c");
    s.stages = [{ id: "st-1", title: "1" }, { id: "st-2", title: "2" }, { id: "st-3", title: "3" }];
    const [a, b, c] = scenes(s);
    a.stage = "st-1";
    b.stage = "st-1";
    c.stage = "st-3";
    const down = moveScene(s, DEVICE, "scene-2", 1)!;
    expect(scenes(down).find((x) => x.id === "scene-2")!.stage).toBe("st-2");
    const up = moveScene(s, DEVICE, "scene-3", -1)!;
    expect(scenes(up).find((x) => x.id === "scene-3")!.stage).toBe("st-2");
    expect(moveScene(s, DEVICE, "scene-1", -1)).toBeNull();
    expect(moveScene(s, DEVICE, "scene-3", 1)).toBeNull();
    // Inside a stage it is an ordinary swap.
    expect(ids(moveScene(s, DEVICE, "scene-2", -1)!)).toEqual(["scene-2", "scene-1", "scene-3"]);
  });

  it("команда не меняет исходный документ", () => {
    const s = withScenes("a", "b");
    const before = JSON.stringify(s);
    renameScene(s, DEVICE, "scene-1", "x");
    deleteScene(s, DEVICE, "scene-1");
    moveScene(s, DEVICE, "scene-2", -1);
    duplicateScene(s, DEVICE, "scene-1");
    expect(JSON.stringify(s)).toBe(before);
  });
});

describe("состояние окна", () => {
  const base = () => initEditorState(withScenes("a", "b"));

  it("правка даёт несохранённые изменения; отмена до сохранённого — снова сохранено", () => {
    let st = base();
    expect(isDirty(st)).toBe(false);
    st = editorReducer(st, { type: "apply", label: "Переименовать сцену", run: (s) => renameScene(s, DEVICE, "scene-1", "x") });
    expect(isDirty(st)).toBe(true);
    st = editorReducer(st, { type: "undo" });
    expect(isDirty(st)).toBe(false);
    st = editorReducer(st, { type: "redo" });
    st = editorReducer(st, { type: "saved", scenario: st.history.present });
    expect(isDirty(st)).toBe(false);
  });

  it("неприменимая команда историю не трогает", () => {
    const st = base();
    expect(editorReducer(st, { type: "apply", label: "x", run: () => null })).toBe(st);
  });

  it("выделение — не правка; после отмены выделение исчезнувшего объекта снимается", () => {
    let st = base();
    st = editorReducer(st, { type: "apply", label: "Добавить сцену", run: (s) => addScene(s, DEVICE, { serial: st.sceneSerial })?.scenario ?? null });
    st = editorReducer(st, { type: "select", where: { kind: "scene", device: DEVICE, scene: "scene-3" } });
    expect(st.history.past).toHaveLength(1);
    st = editorReducer(st, { type: "undo" });
    expect(st.selection).toBeNull();
  });

  it("номер сцены не выдаётся повторно в сеансе: удалённая scene-3 не возвращается", () => {
    let st = base();
    const add = () => editorReducer(st, {
      type: "apply", label: "Добавить сцену",
      run: (s) => addScene(s, DEVICE, { serial: st.sceneSerial })?.scenario ?? null,
    });
    st = add();
    st = editorReducer(st, { type: "apply", label: "Удалить сцену", run: (s) => deleteScene(s, DEVICE, "scene-3") });
    st = add();
    expect(ids(st.history.present)).toEqual(["scene-1", "scene-2", "scene-4"]);
  });

  it("замена документа (файл, возврат версии) — одна правка, Ctrl+Z возвращает прежний", () => {
    let st = base();
    const other = withScenes("z");
    st = editorReducer(st, { type: "apply", label: "Вернуть опубликованную версию", run: () => other });
    expect(st.history.present).toBe(other);
    st = editorReducer(st, { type: "undo" });
    expect(titles(st.history.present)).toEqual(["a", "b"]);
  });

  it("загрузка документа с сервера начинает историю заново", () => {
    let st = base();
    st = editorReducer(st, { type: "apply", label: "x", run: (s) => renameScene(s, DEVICE, "scene-1", "x") });
    const fresh = withScenes("q");
    st = editorReducer(st, { type: "load", scenario: fresh });
    expect(st.history.past).toEqual([]);
    expect(isDirty(st)).toBe(false);
  });
});
