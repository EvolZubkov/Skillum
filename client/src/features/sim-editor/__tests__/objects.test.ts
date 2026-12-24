/**
 * @module features/sim-editor/__tests__/objects
 * @description Plan Э3, task 2: the edit commands on zones and elements of a scene (decision Э3-3), the selection
 * of several objects and the clipboard of the window (Э3-4, Э3-5), a drag recorded as one edit, and changing the
 * id of a scene with every reference following it (Э3-11).
 */
import { describe, it, expect } from "vitest";
import type { Scenario, Scene, Zone } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import {
  addElement, addZone, bindZone, boundTo, copyObjects, deleteObjects, duplicateObjects, frameOf, isSceneShot,
  layerMoves, moveLayer, moveObjects, moveZoneInList, nextZoneTitle, objectsInFrame, pasteObjects, renameElement,
  replaceElementMedia, setFrame, setHidden, setShadow, setZonePoints, setZoneProps, setZoneRadius, setZoneShape,
  withSceneOf, type ObjectRef,
} from "../document/objects";
import { renameSceneId, sceneIdError } from "../document/scene-id";
import { editorReducer, initEditorState, selectedObjects, shownDocument } from "../document/editor-state";
import { boxesIntersect } from "../canvas/geometry";

const D = "monitor-wuxga";

/** Two scenes from screenshots, two images more in the gallery: «menu» and «dialog». */
function base(): Scenario {
  const s0 = emptyScenario({ title: "Сценарий", task: "Задание" });
  const s = loadScreenshots(s0, D, [
    { title: "Входящие", file: "/f/1", w: 1920, h: 1200 },
    { title: "Карточка", file: "/f/2", w: 1920, h: 1200 },
  ], {}).scenario;
  return {
    ...s,
    media: [...s.media, { id: "img-menu", title: "menu", file: "/f/m", w: 400, h: 300 }, { id: "img-dlg", title: "dialog", file: "/f/d", w: 700, h: 400 }],
  };
}

const S1 = "scene-1";
const S2 = "scene-2";
const scene = (s: Scenario, id = S1): Scene => s.variants[0].scenes.find((x) => x.id === id)!;
const zone = (s: Scenario, id: string, sc = S1): Zone => scene(s, sc).zones!.find((z) => z.id === id)!;

/** A scene with a dialog element and two zones, one of them bound to the dialog. */
function withDialog(): Scenario {
  let s = base();
  s = addElement(s, D, S1, "img-dlg", [600, 400])!.scenario; // el-1
  s = addZone(s, D, S1, { shape: "rect", x: 29, y: 150, w: 211, h: 60 })!.scenario; // zone-1
  s = addZone(s, D, S1, { shape: "rect", x: 650, y: 700, w: 100, h: 40 })!.scenario; // zone-2
  return bindZone(s, D, S1, "zone-2", "el-1")!;
}

describe("новые объекты", () => {
  it("зона получает «Зона N» и идентификатор zone-N, уникальный в сценарии", () => {
    let s = base();
    const a = addZone(s, D, S1, { shape: "rect", x: 1, y: 2, w: 30, h: 40 })!;
    expect(a.created).toEqual([{ kind: "zone", id: "zone-1" }]);
    s = a.scenario;
    s = addZone(s, D, S2, { shape: "ellipse", x: 1, y: 2, w: 30, h: 40 })!.scenario;
    expect(zone(s, "zone-2", S2)).toMatchObject({ shape: "ellipse", title: "Зона 1" });
    const p = addZone(s, D, S1, { shape: "polygon", points: [[0, 0], [10, 0], [0, 10]] })!;
    expect(zone(p.scenario, "zone-3")).toMatchObject({ shape: "polygon", title: "Зона 2" });
  });

  it("номер в названии пропускает занятые", () => {
    expect(nextZoneTitle({ id: "x", zones: [{ id: "a", title: "Зона 2", x: 0, y: 0, w: 1, h: 1 }] })).toBe("Зона 3");
  });

  it("изображение галереи — верхний элемент в точке; нет изображения — команда не применяется", () => {
    const r = addElement(base(), D, S1, "img-menu", [120.4, 80.6])!;
    expect(r.created).toEqual([{ kind: "element", id: "el-1" }]);
    expect(scene(r.scenario).elements!.at(-1)).toEqual({ id: "el-1", media: "img-menu", x: 120, y: 81 });
    expect(addElement(base(), D, S1, "nope", [0, 0])).toBeNull();
  });

  it("рамка элемента без размера берётся у изображения", () => {
    const s = withDialog();
    expect(frameOf(s, scene(s), { kind: "element", id: "el-1" })).toEqual({ x: 600, y: 400, w: 700, h: 400 });
  });
});

describe("перенос и рамка", () => {
  it("элемент тянет привязанные зоны; выделенная зона не сдвигается дважды", () => {
    const s = withDialog();
    const a = moveObjects(s, D, S1, [{ kind: "element", id: "el-1" }], 10, -5)!;
    expect(zone(a, "zone-2")).toMatchObject({ x: 660, y: 695 });
    expect(zone(a, "zone-1")).toMatchObject({ x: 29, y: 150 });
    const b = moveObjects(s, D, S1, [{ kind: "element", id: "el-1" }, { kind: "zone", id: "zone-2" }], 10, 0)!;
    expect(zone(b, "zone-2").x).toBe(660);
  });

  it("многоугольник сдвигается вершинами; нулевой сдвиг не правка", () => {
    const s = addZone(base(), D, S1, { shape: "polygon", points: [[0, 0], [10, 0], [0, 10]] })!.scenario;
    expect((zone(moveObjects(s, D, S1, [{ kind: "zone", id: "zone-1" }], 1, 1)!, "zone-1") as { points: unknown }).points)
      .toEqual([[1, 1], [11, 1], [1, 11]]);
    expect(moveObjects(s, D, S1, [{ kind: "zone", id: "zone-1" }], 0, 0)).toBeNull();
  });

  it("рамка зоны и элемента; у многоугольника рамки нет", () => {
    const s = withDialog();
    expect(zone(setFrame(s, D, S1, { kind: "zone", id: "zone-1" }, { x: 1, y: 2, w: 3, h: 4 })!, "zone-1")).toMatchObject({ x: 1, y: 2, w: 3, h: 4 });
    expect(scene(setFrame(s, D, S1, { kind: "element", id: "el-1" }, { x: 0, y: 0, w: 350, h: 200 })!).elements![1]).toMatchObject({ w: 350, h: 200 });
    const p = addZone(s, D, S1, { shape: "polygon", points: [[0, 0], [10, 0], [0, 10]] })!.scenario;
    expect(setFrame(p, D, S1, { kind: "zone", id: "zone-3" }, { x: 1, y: 2, w: 3, h: 4 })).toBeNull();
  });
});

describe("форма и вершины", () => {
  it("вершины многоугольника; меньше трёх — не применяется", () => {
    const s = addZone(base(), D, S1, { shape: "polygon", points: [[0, 0], [10, 0], [0, 10]] })!.scenario;
    const p = setZonePoints(s, D, S1, "zone-1", [[0, 0], [10, 0], [10, 10], [0, 10]])!;
    expect((zone(p, "zone-1") as { points: unknown[] }).points).toHaveLength(4);
    expect(setZonePoints(s, D, S1, "zone-1", [[0, 0], [10, 0]])).toBeNull();
  });

  it("прямоугольник ↔ эллипс держат рамку; многоугольник — углы рамки и обратно её границы", () => {
    const s = addZone(base(), D, S1, { shape: "rect", x: 10, y: 20, w: 30, h: 40 })!.scenario;
    const r = setZoneRadius(s, D, S1, "zone-1", 6)!;
    expect(zone(r, "zone-1").radius).toBe(6);
    const e = setZoneShape(r, D, S1, "zone-1", "ellipse")!;
    expect(zone(e, "zone-1")).toMatchObject({ shape: "ellipse", x: 10, y: 20, w: 30, h: 40, title: "Зона 1" });
    expect(zone(e, "zone-1").radius).toBeUndefined();
    const p = setZoneShape(e, D, S1, "zone-1", "polygon")!;
    expect(zone(p, "zone-1")).toMatchObject({ shape: "polygon", points: [[10, 20], [40, 20], [40, 60], [10, 60]] });
    const back = setZoneShape(p, D, S1, "zone-1", "rect")!;
    expect(zone(back, "zone-1")).toMatchObject({ x: 10, y: 20, w: 30, h: 40 });
    expect(zone(back, "zone-1").shape).toBeUndefined();
    expect(setZoneShape(back, D, S1, "zone-1", "rect")).toBeNull();
  });

  it("свойства зоны: «Клик» не хранится, пустая подсказка убирается", () => {
    const s = addZone(base(), D, S1, { shape: "rect", x: 0, y: 0, w: 1, h: 1 })!.scenario;
    const a = setZoneProps(s, D, S1, "zone-1", { title: "+ Создать", action: "dblclick", hint: "Нажмите" })!;
    expect(zone(a, "zone-1")).toMatchObject({ title: "+ Создать", action: "dblclick", hint: "Нажмите" });
    const b = setZoneProps(a, D, S1, "zone-1", { action: "click", hint: " " })!;
    expect(zone(b, "zone-1").action).toBeUndefined();
    expect(zone(b, "zone-1").hint).toBeUndefined();
    expect(setZoneProps(b, D, S1, "zone-1", { title: "+ Создать" })).toBeNull();
  });
});

describe("видимость, тень, изображение", () => {
  it("«Скрыто» у зон и элементов, «Тень» у элемента", () => {
    const s = withDialog();
    const h = setHidden(s, D, S1, [{ kind: "zone", id: "zone-1" }, { kind: "element", id: "el-1" }], true)!;
    expect(zone(h, "zone-1").hidden).toBe(true);
    expect(scene(h).elements![1].hidden).toBe(true);
    expect(setHidden(h, D, S1, [{ kind: "zone", id: "zone-1" }], true)).toBeNull();
    expect(zone(setHidden(h, D, S1, [{ kind: "zone", id: "zone-1" }], false)!, "zone-1").hidden).toBeUndefined();
    expect(scene(setShadow(s, D, S1, "el-1", true)!).elements![1].shadow).toBe(true);
  });

  it("замена изображения: размер следует за изображением, а вписывание задаёт рамку", () => {
    let s = withDialog();
    s = setFrame(s, D, S1, { kind: "element", id: "el-1" }, { x: 600, y: 400, w: 350, h: 200 })!;
    const a = replaceElementMedia(s, D, S1, "el-1", "img-menu")!;
    expect(scene(a).elements![1]).toEqual({ id: "el-1", media: "img-menu", x: 600, y: 400 });
    const b = replaceElementMedia(s, D, S1, "bg", "img-menu", { x: 0, y: 60, w: 1920, h: 1080 })!;
    expect(scene(b).elements![0]).toEqual({ id: "bg", media: "img-menu", x: 0, y: 60, w: 1920, h: 1080 });
  });

  it("одно изображение вместо панорамы делает элемент обычным (шаг 10)", () => {
    const s = withDialog();
    scene(s).elements![1] = { id: "el-1", scroll: "y", tiles: ["img-menu", "img-dlg"], start: 40, x: 600, y: 400, w: 350, h: 200 };
    const a = replaceElementMedia(s, D, S1, "el-1", "img-menu")!;
    expect(scene(a).elements![1]).toEqual({ id: "el-1", media: "img-menu", x: 600, y: 400 });
  });
});

describe("слои элементов (решение 120)", () => {
  it("скриншот — нижний слой, ниже него никто; у верхнего погашены «вперёд»", () => {
    let s = withDialog();
    s = addElement(s, D, S1, "img-menu", [0, 0])!.scenario; // el-2 на самом верху
    const sc = scene(s);
    expect(isSceneShot(sc, "bg")).toBe(true);
    expect(layerMoves(sc, "bg")).toEqual({ front: false, forward: false, backward: false, back: false });
    expect(layerMoves(sc, "el-2")).toEqual({ front: false, forward: false, backward: true, back: true });
    expect(layerMoves(sc, "el-1")).toEqual({ front: true, forward: true, backward: false, back: false });
    expect(scene(moveLayer(s, D, S1, "el-2", "back")!).elements!.map((e) => e.id)).toEqual(["bg", "el-2", "el-1"]);
    expect(scene(moveLayer(s, D, S1, "el-1", "forward")!).elements!.map((e) => e.id)).toEqual(["bg", "el-2", "el-1"]);
    expect(moveLayer(s, D, S1, "el-2", "front")).toBeNull();
  });

  it("единственный элемент над скриншотом не переставляется", () => {
    expect(layerMoves(scene(withDialog()), "el-1")).toEqual({ front: false, forward: false, backward: false, back: false });
  });

  it("зона двигается в списке зон; на краю — нет", () => {
    const s = withDialog();
    expect(scene(moveZoneInList(s, D, S1, "zone-2", -1)!).zones!.map((z) => z.id)).toEqual(["zone-2", "zone-1"]);
    expect(moveZoneInList(s, D, S1, "zone-1", -1)).toBeNull();
  });
});

describe("привязка и удаление (4.6, 4.11)", () => {
  it("привязка к элементу своей сцены и обратно «Сцене»; место зоны не меняется", () => {
    const s = withDialog();
    expect(zone(s, "zone-2")).toMatchObject({ element: "el-1", x: 650, y: 700 });
    expect(zone(bindZone(s, D, S1, "zone-2", undefined)!, "zone-2").element).toBeUndefined();
    expect(bindZone(s, D, S1, "zone-1", "nope")).toBeNull();
  });

  it("элемент уходит вместе с привязанными зонами и местами полей; диалог считает их", () => {
    let s = withDialog();
    s = withSceneOf(s, D, S1, (x) => ({ ...x, fields: [{ field: "num", x: 700, y: 450, element: "el-1" }, { field: "date", x: 1, y: 1 }] }))!;
    expect(boundTo(scene(s), "el-1")).toMatchObject({ zones: [{ id: "zone-2" }], fields: [{ field: "num" }] });
    const d = deleteObjects(s, D, S1, [{ kind: "element", id: "el-1" }])!;
    expect(scene(d).elements!.map((e) => e.id)).toEqual(["bg"]);
    expect(scene(d).zones!.map((z) => z.id)).toEqual(["zone-1"]);
    expect(scene(d).fields!.map((p) => p.field)).toEqual(["date"]);
    expect(deleteObjects(s, D, S1, [{ kind: "zone", id: "nope" }])).toBeNull();
  });

  it("переименование элемента переписывает привязки и ссылки сцены", () => {
    let s = withDialog();
    s = withSceneOf(s, D, S1, (x) => ({
      ...x,
      zones: x.zones!.map((z) => (z.id === "zone-1" ? { ...z, branches: [{ when: { visible: "el-1" }, effects: [{ hide: "el-1" }, { show: "zone:zone-2" }] }] } : z)),
    }))!;
    const r = renameElement(s, D, S1, "el-1", "dialog")!;
    expect(scene(r).elements![1].id).toBe("dialog");
    expect(zone(r, "zone-2").element).toBe("dialog");
    expect(zone(r, "zone-1").branches).toEqual([{ when: { visible: "dialog" }, effects: [{ hide: "dialog" }, { show: "zone:zone-2" }] }]);
    expect(renameElement(s, D, S1, "el-1", "bg")).toBeNull();
    expect(renameElement(s, D, S1, "el-1", "окно")).toBeNull();
  });
});

describe("буфер, вставка, дублирование (Э3-5)", () => {
  it("копия зоны без её элемента теряет привязку; с элементом — привязана к копии", () => {
    const s = withDialog();
    const onlyZone = copyObjects(scene(s), [{ kind: "zone", id: "zone-2" }])!;
    expect(onlyZone.zones[0].element).toBeUndefined();
    const both = copyObjects(scene(s), [{ kind: "element", id: "el-1" }, { kind: "zone", id: "zone-2" }])!;
    const p = pasteObjects(s, D, S1, both)!;
    expect(p.created).toEqual([{ kind: "element", id: "el-1-2" }, { kind: "zone", id: "zone-3" }]);
    expect(zone(p.scenario, "zone-3")).toMatchObject({ element: "el-1-2", x: 660, y: 710, title: "Зона 2" });
  });

  it("вставка в другую сцену: идентификатор элемента свободен — сохраняется, ссылки копий следуют за ними", () => {
    let s = withDialog();
    s = withSceneOf(s, D, S1, (x) => ({ ...x, zones: x.zones!.map((z) => (z.id === "zone-1" ? { ...z, otherwise: [{ hide: "zone:zone-2" }] } : z)) }))!;
    const clip = copyObjects(scene(s), [{ kind: "zone", id: "zone-1" }, { kind: "zone", id: "zone-2" }])!;
    const p = pasteObjects(s, D, S2, clip, 0)!;
    expect(scene(p.scenario, S2).zones!.map((z) => z.id)).toEqual(["zone-3", "zone-4"]);
    expect(scene(p.scenario, S2).zones![0].otherwise).toEqual([{ hide: "zone:zone-4" }]);
  });

  it("дублировать — копия рядом со сдвигом на 10 px", () => {
    const d = duplicateObjects(withDialog(), D, S1, [{ kind: "zone", id: "zone-1" }])!;
    expect(zone(d.scenario, "zone-3")).toMatchObject({ x: 39, y: 160, w: 211, h: 60 });
  });

  it("рамка выделения берёт объекты, которых касается, кроме скриншота", () => {
    const s = withDialog();
    const got = objectsInFrame(s, scene(s), { x: 0, y: 0, w: 640, h: 420 }, boxesIntersect);
    expect(got).toEqual([{ kind: "element", id: "el-1" }, { kind: "zone", id: "zone-1" }]);
  });
});

describe("идентификатор сцены (решения 72, 78)", () => {
  it("смена переписывает старт, переходы, вехи, ловушки и стрелки маршрутов и меню", () => {
    let s = withDialog();
    s = withSceneOf(s, D, S2, (x) => ({ ...x, onEnter: { otherwise: [{ goto: S1 }] } }))!;
    s = {
      ...s,
      menus: [{ id: "m", kind: "bar", items: [{ id: "i", title: "Пункт", otherwise: [{ goto: S1 }] }] }],
      variants: s.variants.map((v) => ({
        ...v,
        routes: [{
          id: "r", title: "Маршрут", rating: 1,
          milestones: [{ id: "m1", scene: S1, on: "enter" }],
          links: [{ from: `in:${S1}`, to: "m1" }, { from: "m1", to: `out:${S1}` }],
          traps: [{ scene: S1, on: { zone: "zone-1" }, error: "Ошибка" }],
        }],
      })),
    };
    const r = renameSceneId(s, D, S1, "inbox")!;
    expect(r.count).toBe(7);
    const v = r.scenario.variants[0];
    expect(v.start).toBe("inbox");
    expect(v.scenes[0].id).toBe("inbox");
    expect(v.scenes[1].onEnter).toEqual({ otherwise: [{ goto: "inbox" }] });
    expect(v.routes![0].milestones[0].scene).toBe("inbox");
    expect(v.routes![0].links).toEqual([{ from: "in:inbox", to: "m1" }, { from: "m1", to: "out:inbox" }]);
    expect(v.routes![0].traps![0].scene).toBe("inbox");
    expect(r.scenario.menus![0].items[0].otherwise).toEqual([{ goto: "inbox" }]);
  });

  it("пустой, занятый и не по шаблону — отказ с причиной", () => {
    const s = base();
    expect(sceneIdError(s, S1, " ")).toBe("empty");
    expect(sceneIdError(s, S1, S2)).toBe("taken");
    expect(sceneIdError(s, S1, "входящие")).toBe("format");
    expect(sceneIdError(s, S1, S1)).toBeNull();
    expect(renameSceneId(s, D, S1, S2)).toBeNull();
  });
});

describe("состояние окна: выделение, буфер, перетаскивание", () => {
  const z = (id: string) => ({ kind: "zone" as const, device: D, scene: S1, zone: id });

  it("несколько объектов: рамка, Shift-клик добавляет и убирает; одиночный выбор сбрасывает группу", () => {
    let st = initEditorState(withDialog());
    st = editorReducer(st, { type: "selectMany", items: [z("zone-1"), z("zone-2")] });
    expect(selectedObjects(st)).toHaveLength(2);
    expect(st.selection).toEqual(z("zone-2"));
    st = editorReducer(st, { type: "toggleSelect", where: z("zone-2") });
    expect(st.group).toEqual([]);
    expect(st.selection).toEqual(z("zone-1"));
    st = editorReducer(st, { type: "toggleSelect", where: z("zone-2") });
    expect(selectedObjects(st)).toEqual([z("zone-1"), z("zone-2")]);
    st = editorReducer(st, { type: "select", where: z("zone-1") });
    expect(st.group).toEqual([]);
  });

  it("удалённый объект выпадает из группы, отмена его не возвращает в выделение", () => {
    let st = initEditorState(withDialog());
    st = editorReducer(st, { type: "selectMany", items: [z("zone-1"), z("zone-2")] });
    st = editorReducer(st, { type: "apply", label: "Удалить", run: (s) => deleteObjects(s, D, S1, [{ kind: "zone", id: "zone-2" }]) });
    expect(selectedObjects(st)).toEqual([z("zone-1")]);
  });

  it("вершина выделяется только у многоугольника и в пределах вершин", () => {
    let st = initEditorState(addZone(base(), D, S1, { shape: "polygon", points: [[0, 0], [10, 0], [0, 10]] })!.scenario);
    st = editorReducer(st, { type: "select", where: z("zone-1") });
    st = editorReducer(st, { type: "selectVertex", index: 2 });
    expect(st.vertex).toBe(2);
    st = editorReducer(st, { type: "selectVertex", index: 5 });
    expect(st.vertex).toBeNull();
  });

  it("перетаскивание: кадры показываются, но в историю попадает одна правка", () => {
    let st = initEditorState(withDialog());
    const refs: ObjectRef[] = [{ kind: "zone", id: "zone-1" }];
    for (const dx of [3, 7, 12]) st = editorReducer(st, { type: "preview", run: (s) => moveObjects(s, D, S1, refs, dx, 0) });
    expect(zone(shownDocument(st), "zone-1").x).toBe(41);
    expect(st.history.past).toHaveLength(0);
    st = editorReducer(st, { type: "apply", label: "Переместить", run: (s) => moveObjects(s, D, S1, refs, 12, 0) });
    expect(st.preview).toBeNull();
    expect(st.history.past).toHaveLength(1);
    st = editorReducer(st, { type: "undo" });
    expect(zone(shownDocument(st), "zone-1").x).toBe(29);
  });

  it("Esc отменяет перетаскивание; буфер переживает загрузку документа", () => {
    let st = initEditorState(withDialog());
    st = editorReducer(st, { type: "preview", run: (s) => moveObjects(s, D, S1, [{ kind: "zone", id: "zone-1" }], 5, 0) });
    st = editorReducer(st, { type: "endPreview" });
    expect(shownDocument(st)).toBe(st.history.present);
    const clip = copyObjects(scene(st.history.present), [{ kind: "zone", id: "zone-1" }]);
    st = editorReducer(st, { type: "setClipboard", clip });
    st = editorReducer(st, { type: "load", scenario: base() });
    expect(st.clipboard).toBe(clip);
  });
});
