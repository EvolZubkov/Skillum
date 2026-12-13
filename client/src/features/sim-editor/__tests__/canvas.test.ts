/**
 * @module features/sim-editor/__tests__/canvas
 * @description Plan Э3, tasks 3–6: what lies under a point of the canvas, how a drag turns into one edit, the line over
 * the canvas, the context menus of the canvas and of the tree rows, the rows inside a scene in the tree, the caption
 * under the canvas and the selection of one scene.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, Scene } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addElement, addZone, bindZone, sceneOf } from "../document/objects";
import { closesDraft, dragDocument, hitAt, statusLine, type CanvasSelection } from "../canvas/gesture";
import {
  counted, edgeMenu, elementDeleteText, elementRowMenu, emptyMenu, objectMenu, quotedList, vertexMenu, zoneRowMenu,
  BOTTOM_TIP, SHOT_TIP, TOP_TIP,
} from "../canvas/menus";
import { canvasSelection, sceneCaption, sceneSize, scaleLabel } from "../canvas/scene-canvas";
import { buildTree, openByDefault, type TreeItem } from "../tree/tree-model";
import type { MenuDividerEntry, MenuEntry } from "../window/menus";
import { hasIcon } from "../window/icons";

const D = "monitor-wuxga";
const S1 = "scene-1";

/** A scene: screenshot, a dialog element over it, a free rectangle zone, a zone of the dialog, a polygon. */
function doc(): Scenario {
  let s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [{ title: "Входящие", file: "/f/1", w: 1920, h: 1200 }], {}).scenario;
  s = { ...s, media: [...s.media, { id: "img-dlg", title: "dialog", file: "/f/d", w: 700, h: 400 }] };
  s = addElement(s, D, S1, "img-dlg", [600, 400])!.scenario; // el-1: 600..1300 × 400..800
  s = addZone(s, D, S1, { shape: "rect", x: 29, y: 150, w: 211, h: 60 })!.scenario; // zone-1
  s = addZone(s, D, S1, { shape: "rect", x: 650, y: 700, w: 100, h: 40 })!.scenario; // zone-2
  s = bindZone(s, D, S1, "zone-2", "el-1")!;
  s = addZone(s, D, S1, { shape: "polygon", points: [[100, 900], [300, 900], [300, 1100], [100, 1100]] })!.scenario; // zone-3
  return s;
}
const scene = (s: Scenario): Scene => sceneOf(s, D, S1)!;
const none: CanvasSelection = { objects: [], single: null };
const only = (kind: "zone" | "element", id: string): CanvasSelection => ({ objects: [{ kind, id }], single: { kind, id } });
const items = (e: (MenuEntry | MenuDividerEntry)[]) => e.map((x) => (x.kind === "divider" ? "—" : x.label));
const find = (e: (MenuEntry | MenuDividerEntry)[], label: string) => e.find((x): x is MenuEntry => x.kind === "item" && x.label === label)!;

describe("что под указателем", () => {
  it("зоны лежат над элементами, элемент — над скриншотом, скриншот — пустое место", () => {
    const s = doc();
    expect(hitAt(s, scene(s), [700, 720], 4, none)).toEqual({ kind: "object", ref: { kind: "zone", id: "zone-2" } });
    expect(hitAt(s, scene(s), [1000, 500], 4, none)).toEqual({ kind: "object", ref: { kind: "element", id: "el-1" } });
    expect(hitAt(s, scene(s), [1700, 100], 4, none)).toEqual({ kind: "empty" });
    expect(hitAt(s, scene(s), [200, 1000], 4, none)).toEqual({ kind: "object", ref: { kind: "zone", id: "zone-3" } });
  });

  it("у выделенной рамки — маркеры, у выделенного многоугольника — вершины, середины и стороны", () => {
    const s = doc();
    expect(hitAt(s, scene(s), [241, 211], 4, only("zone", "zone-1"))).toMatchObject({ kind: "handle", handle: "se" });
    expect(hitAt(s, scene(s), [301, 899], 4, only("zone", "zone-3"))).toEqual({ kind: "vertex", zone: "zone-3", index: 1 });
    expect(hitAt(s, scene(s), [200, 902], 4, only("zone", "zone-3"))).toEqual({ kind: "mid", zone: "zone-3", edge: 0 });
    expect(hitAt(s, scene(s), [150, 901], 4, only("zone", "zone-3"))).toEqual({ kind: "edge", zone: "zone-3", edge: 0, point: [150, 900] });
  });

  it("скрытый элемент не ловится, пока не выделен", () => {
    let s = doc();
    s = { ...s, variants: s.variants.map((v) => ({ ...v, scenes: v.scenes.map((x) => ({ ...x, elements: x.elements!.map((e) => (e.id === "el-1" ? { ...e, hidden: true } : e)) })) })) };
    expect(hitAt(s, scene(s), [1000, 500], 4, none)).toEqual({ kind: "empty" });
    expect(hitAt(s, scene(s), [1000, 500], 4, { objects: [{ kind: "element", id: "el-1" }], single: null }).kind).toBe("object");
  });
});

describe("перетаскивание — одна правка", () => {
  it("перенос тянет привязанные зоны, Shift держит ось", () => {
    const s = doc();
    const moved = dragDocument({ kind: "move", refs: [{ kind: "element", id: "el-1" }], start: [700, 500] }, s, D, S1, [730, 505], true)!;
    expect(scene(moved).elements![1]).toMatchObject({ x: 630, y: 400 });
    expect(scene(moved).zones!.find((z) => z.id === "zone-2")).toMatchObject({ x: 680, y: 700 });
  });

  it("маркер растягивает рамку, не меньше 4 px", () => {
    const s = doc();
    const r = dragDocument({ kind: "resize", ref: { kind: "zone", id: "zone-1" }, handle: "se", frame: { x: 29, y: 150, w: 211, h: 60 }, start: [240, 210] }, s, D, S1, [0, 0], false)!;
    expect(scene(r).zones![0]).toMatchObject({ x: 29, y: 150, w: 4, h: 4 });
  });

  it("вершина и середина стороны", () => {
    const s = doc();
    const pts = [[100, 900], [300, 900], [300, 1100], [100, 1100]] as [number, number][];
    const v = dragDocument({ kind: "vertex", zone: "zone-3", index: 1, points: pts, start: [300, 900] }, s, D, S1, [320, 880], false)!;
    expect(scene(v).zones![2]).toMatchObject({ points: [[100, 900], [320, 880], [300, 1100], [100, 1100]] });
    const m = dragDocument({ kind: "mid", zone: "zone-3", edge: 0, points: pts, start: [200, 900] }, s, D, S1, [200, 900], false)!;
    expect((scene(m).zones![2] as { points: unknown[] }).points).toEqual([[100, 900], [200, 900], [300, 900], [300, 1100], [100, 1100]]);
  });

  it("рисование: рамка меньше 4 px — не зона; иначе «Зона N»", () => {
    const s = doc();
    expect(dragDocument({ kind: "draw", shape: "rect", start: [10, 10] }, s, D, S1, [12, 30], false)).toBeNull();
    const d = dragDocument({ kind: "draw", shape: "ellipse", start: [50, 60] }, s, D, S1, [10, 20], false)!;
    expect(scene(d).zones!.at(-1)).toMatchObject({ shape: "ellipse", x: 10, y: 20, w: 40, h: 40, title: "Зона 4" });
  });

  it("замыкание кликом по первой вершине — от трёх вершин", () => {
    expect(closesDraft([[0, 0], [10, 0]], [0, 0], 4)).toBe(false);
    expect(closesDraft([[0, 0], [10, 0], [10, 10]], [2, 1], 4)).toBe(true);
  });
});

describe("строка над холстом — слова эскиза", () => {
  it("рисование, правка, вершина, три вершины, меню", () => {
    expect(statusLine({ kind: "drawing", vertices: 4 })).toBe("Вершин 4 · чтобы замкнуть: двойной клик, Enter или клик по первой вершине · Esc — отменить");
    expect(statusLine({ kind: "vertex", index: 3, at: [1260, 724] })).toBe("Вершина 4 · 1260, 724 · с Shift — строго по горизонтали или вертикали · стрелки — на 1 px, с Shift — на 10 px");
    expect(statusLine({ kind: "vertexMin" })).toBe("Вершин 3 · убрать вершину нельзя: у зоны не может быть меньше трёх вершин");
    expect(statusLine({ kind: "vertexMenu", index: 4 })).toBe("Вершина 5 · правый клик — меню вершины · Esc — закрыть меню");
    expect(statusLine({ kind: "edgeMenu", edge: 0, vertices: 5 })).toBe("Сторона 1–2 · правый клик — меню контура · Esc — закрыть меню");
    expect(statusLine({ kind: "edgeMenu", edge: 4, vertices: 5 })).toBe("Сторона 5–1 · правый клик — меню контура · Esc — закрыть меню");
    expect(statusLine({ kind: "objectMenu", label: "Зона «+ Создать»" })).toBe("Зона «+ Создать» · правый клик — меню объекта · Esc — закрыть меню");
    expect(statusLine({ kind: "emptyMenu", scene: "Входящие" })).toBe("Сцена «Входящие» · правый клик по пустому месту · Esc — закрыть меню");
  });

  it("рамка выделения (4.16): что выделится, или что рамка ничего не задевает", () => {
    expect(statusLine({ kind: "marquee", zones: 2, elements: 1 })).toBe("Выделится: 2 зоны, 1 элемент · Shift — добавить к выделению · Esc — отменить");
    expect(statusLine({ kind: "marquee", zones: 5, elements: 0 })).toBe("Выделится: 5 зон · Shift — добавить к выделению · Esc — отменить");
    expect(statusLine({ kind: "marquee", zones: 0, elements: 0 })).toBe("Рамка ничего не задевает · Esc — отменить");
  });
});

describe("меню холста и строк дерева", () => {
  const st = { canPaste: false };

  it("меню зоны (4.12): состав и порядок; «Вставить» погашен при пустом буфере; «Реакции…» — Э4", () => {
    const s = doc();
    const m = objectMenu(scene(s), [{ kind: "zone", id: "zone-1" }], st);
    expect(items(m)).toEqual(["Вырезать", "Копировать", "Вставить", "Дублировать", "—", "Скрыто", "Привязать к элементу", "—", "Реакции…", "—", "Удалить"]);
    expect(find(m, "Вставить").disabled).toBe(true);
    expect(find(m, "Удалить")).toMatchObject({ danger: true, shortcut: "Delete" });
    expect(find(m, "Привязать к элементу").children!.map((e) => (e.kind === "item" ? [e.label, e.checked] : "—"))).toEqual([["Сцене", true], ["el-1", false]]);
  });

  it("меню элемента (4.15): порядок слоёв с подсказками погашенных, «Заменить изображение ▸»", () => {
    let s = doc();
    s = addElement(s, D, S1, "img-dlg", [0, 0])!.scenario; // el-2 сверху
    const top = objectMenu(scene(s), [{ kind: "element", id: "el-2" }], st);
    expect(items(top)).toEqual(["Вырезать", "Копировать", "Вставить", "Дублировать", "—", "На передний план", "Переместить вперёд", "Переместить назад", "На задний план", "—", "Скрыто", "Заменить изображение", "—", "Удалить"]);
    expect(find(top, "На передний план")).toMatchObject({ disabled: TOP_TIP, shortcut: "Ctrl+Shift+]" });
    expect(find(top, "Переместить назад").disabled).toBe(false);
    const low = objectMenu(scene(s), [{ kind: "element", id: "el-1" }], st);
    expect(find(low, "На задний план").disabled).toBe(BOTTOM_TIP);
  });

  it("несколько объектов — только общее", () => {
    const s = doc();
    const m = objectMenu(scene(s), [{ kind: "zone", id: "zone-1" }, { kind: "element", id: "el-1" }], { canPaste: true });
    expect(items(m)).toEqual(["Вырезать", "Копировать", "Вставить", "Дублировать", "—", "Скрыто", "—", "Удалить"]);
  });

  it("меню пустого места (4.13), контура (4.14), вершины (4.10)", () => {
    const s = doc();
    expect(items(emptyMenu(st))).toEqual(["Вставить", "Вставка", "—", "Выделить всё на сцене", "—", "Тестовый прогон с этой сцены", "Вписать в окно"]);
    expect(find(emptyMenu(st), "Вставка").children!.map((e) => (e.kind === "item" ? e.label : "—"))).toEqual(["Элемент", "Зона", "Поле на сцене…", "Сочетание клавиш", "Меню"]);
    expect(items(edgeMenu(scene(s), "zone-3", st)).slice(0, 3)).toEqual(["Добавить вершину", "—", "Вырезать"]);
    expect(vertexMenu(5)[0]).toMatchObject({ label: "Удалить вершину", disabled: false, shortcut: "Delete" });
    expect((vertexMenu(3)[0] as MenuEntry).disabled).toBe("У зоны не может быть меньше трёх вершин");
  });

  it("строки дерева (3.13, 3.14): зона с «Переместить вверх/вниз», скриншот нельзя поднять и удалить", () => {
    const s = doc();
    const z = zoneRowMenu(scene(s), "zone-1", st);
    expect(items(z)).toEqual(["Вырезать", "Копировать", "Вставить", "Дублировать", "Переименовать", "—", "Переместить вверх", "Переместить вниз", "—", "Скрыто", "Привязать к элементу", "—", "Реакции…", "—", "Удалить"]);
    expect(find(z, "Переместить вверх").disabled).toBe(true);
    expect(find(z, "Переименовать").shortcut).toBe("F2");
    const bg = elementRowMenu(scene(s), "bg", st);
    expect(items(bg)).toContain("Тень");
    expect(find(bg, "На передний план").disabled).toBe(SHOT_TIP);
    expect(find(bg, "Удалить").disabled).toBe(SHOT_TIP);
  });

  it("текст диалога удаления элемента (4.11)", () => {
    expect(elementDeleteText(["Да", "Нет"], [])).toBe("Вместе с элементом удалятся привязанные к нему 2 зоны: «Да» и «Нет». Мест полей у элемента нет. Действие отменяется Ctrl+Z.");
    expect(elementDeleteText(["Да"], ["Номер"])).toBe("Вместе с элементом удалятся привязанные к нему 1 зона: «Да», и 1 место поля: «Номер». Действие отменяется Ctrl+Z.");
    expect(elementDeleteText([], ["А", "Б", "В"])).toBe("Вместе с элементом удалятся привязанные к нему 3 места полей: «А», «Б» и «В». Зон у элемента нет. Действие отменяется Ctrl+Z.");
    expect([counted(11, ["зона", "зоны", "зон"]), counted(22, ["зона", "зоны", "зон"]), counted(5, ["зона", "зоны", "зон"])]).toEqual(["11 зон", "22 зоны", "5 зон"]);
    expect(quotedList(["А"])).toBe("«А»");
  });
  it("у каждого пункта со значком значок есть в таблице окна", () => {
    const s = doc();
    const icons = (e: (MenuEntry | MenuDividerEntry)[]): string[] =>
      e.flatMap((x) => (x.kind === "item" ? [...(x.icon ? [x.icon] : []), ...icons(x.children ?? [])] : []));
    const all = [
      objectMenu(scene(s), [{ kind: "element", id: "el-1" }], st), objectMenu(scene(s), [{ kind: "zone", id: "zone-1" }], st),
      emptyMenu(st), edgeMenu(scene(s), "zone-3", st), vertexMenu(5), zoneRowMenu(scene(s), "zone-1", st), elementRowMenu(scene(s), "bg", st),
    ].flatMap(icons);
    const tree = (t: TreeItem): string[] => [...(t.icon ? [t.icon] : []), ...(t.children ?? []).flatMap(tree)];
    expect([...all, ...tree(buildTree(s)), "lock", "eye", "eye-off"].filter((n) => !hasIcon(n))).toEqual([]);
  });
});

describe("дерево сцены и подпись холста", () => {
  it("«Элементы» — верхний слой первым, скриншот с замком, зоны элемента под ним; «Действия › Зоны» — свободные", () => {
    const s = doc();
    const sceneRow = buildTree(s).children!.at(-1)!.children![0].children![0];
    const [els, acts] = sceneRow.children!;
    expect([els.label, els.meta]).toEqual(["Элементы", "2"]);
    expect(els.children!.map((r) => [r.label, r.meta ?? "", !!r.locked, r.hidden])).toEqual([["el-1", "зон 1", false, false], ["bg", "", true, undefined]]);
    expect(els.children![0].children!.map((r) => r.label)).toEqual(["Зона 2"]);
    expect([acts.label, acts.meta]).toEqual(["Действия", "3"]);
    const zones: TreeItem = acts.children![0];
    expect(zones.children!.map((r) => r.label)).toEqual(["Зона 1", "Зона 3"]);
    expect(openByDefault(buildTree(s))).toEqual(expect.arrayContaining([els.key, acts.key, zones.key, els.children![0].key]));
  });

  it("подпись под холстом и выделение сцены", () => {
    const s = doc();
    expect(sceneCaption(scene(s), sceneSize(s, D), 1)).toEqual({ title: "Входящие", id: "scene-1", rest: " · 1920 × 1200 · зон 4 · полей 0 · сочетаний 0" });
    expect(canvasSelection([{ kind: "zone", device: D, scene: S1, zone: "zone-1" }, { kind: "scene", device: D, scene: S1 }, { kind: "zone", device: D, scene: "other", zone: "z" }], D, S1))
      .toEqual({ objects: [{ kind: "zone", id: "zone-1" }], single: { kind: "zone", id: "zone-1" } });
    expect(scaleLabel(0.6249)).toBe("62 %");
  });
});
