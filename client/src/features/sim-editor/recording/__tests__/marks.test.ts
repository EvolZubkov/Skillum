/**
 * @module features/sim-editor/recording/__tests__/marks
 * @description Plan of the recording import, stage И2, task Р12: the draft marks of an import — a mark is active while
 * its object is as the import left it, spent once the author changes it, asleep once the object is gone; the warnings
 * of the «Проверки» with their places; the rows of the «Структура» tree with the sign «Заготовка из записи»; what a
 * save keeps, a confirmation takes away and a read lets through; the window state and its unsaved marks.
 */
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../../document/commands";
import { editorReducer, initEditorState, isDirty } from "../../document/editor-state";
import { selectionKey } from "../../document/selection";
import { buildTree, markDrafts, rowOf } from "../../tree/tree-model";
import {
  MARK_TEXT,
  activeMarks,
  confirmMark,
  draftKeys,
  enterPin,
  markIssues,
  markState,
  placePin,
  pruneMarks,
  readMarks,
  stableJson,
  zonePin,
  type ImportMark,
} from "../marks";

const DEVICE = "monitor-wuxga";

/** Two scenes: a zone of a click and a field place on the first, a transition across a pause into the second. */
function imported(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "Т", task: "" }), DEVICE, [
    { title: "Сцена 001", file: "/api/media/f0", w: 1920, h: 1200 },
    { title: "Сцена 002", file: "/api/media/f1", w: 1920, h: 1200 },
  ], {}).scenario;
  const v = s.variants[0];
  const [a, b] = v.scenes;
  a.zones = [{ id: "click-4", title: "Клик 4", x: 152, y: 114, w: 80, h: 28, otherwise: [{ goto: b.id }] }];
  a.fields = [{ field: "field-1", x: 400, y: 200, w: 240, h: 32 }];
  b.onEnter = { otherwise: [{ goto: a.id, delayMs: 1000 }] };
  s.fields = [{ id: "field-1", title: "Поле 1", type: "text" } as never];
  v.routes = [{
    id: "route-1", title: "Записанный проход", rating: 1,
    milestones: [{ id: "m1", scene: a.id, on: { zone: "click-4" } }, { id: "m2", scene: b.id, on: "enter" }],
  }];
  return s;
}

/** The marks the import of {@link imported} leaves. */
function marksOf(s: Scenario): ImportMark[] {
  const [a, b] = s.variants[0].scenes;
  return [
    { kind: "zone", device: DEVICE, scene: a.id, zone: "click-4", pin: zonePin(a.zones![0]) },
    { kind: "field", device: DEVICE, scene: a.id, field: "field-1", pin: placePin(a.fields![0]) },
    { kind: "pause", device: DEVICE, scene: b.id, pin: enterPin(b) },
  ];
}

/** A copy of a document with one change. */
function edited(s: Scenario, change: (x: Scenario) => void): Scenario {
  const x = structuredClone(s);
  change(x);
  return x;
}

describe("пометки заготовок импорта", () => {
  it("устойчивая запись: порядок ключей не важен, undefined пропускается", () => {
    expect(stableJson({ b: 1, a: { d: 2, c: undefined } })).toBe(stableJson({ a: { d: 2 }, b: 1 }));
    expect(stableJson(undefined)).toBe("null");
  });

  it("пометка действует, пока объект как после импорта; правка гасит, Ctrl+Z возвращает", () => {
    const s = imported();
    const marks = marksOf(s);
    expect(marks.map((m) => markState(s, m))).toEqual(["active", "active", "active"]);
    const moved = edited(s, (x) => { x.variants[0].scenes[0].zones![0].w = 120; });
    expect(markState(moved, marks[0])).toBe("changed");
    // Other properties of the zone are not its bounds.
    const renamed = edited(s, (x) => { x.variants[0].scenes[0].zones![0].title = "Кнопка"; });
    expect(markState(renamed, marks[0])).toBe("active");
    // The undo returns the very document: the mark wakes.
    expect(markState(s, marks[0])).toBe("active");
    const rewired = edited(s, (x) => { x.variants[0].scenes[1].onEnter = { otherwise: [] }; });
    expect(markState(rewired, marks[2])).toBe("changed");
  });

  it("нет объекта — нет пометки: удалённая зона, сцена, поле", () => {
    const s = imported();
    const marks = marksOf(s);
    expect(markState(edited(s, (x) => { x.variants[0].scenes[0].zones = []; }), marks[0])).toBe("gone");
    expect(markState(edited(s, (x) => { x.variants[0].scenes.splice(1, 1); }), marks[2])).toBe("gone");
    expect(markState(edited(s, (x) => { x.fields = []; }), marks[1])).toBe("gone");
  });

  it("поле: место и значение; место подтверждено или сдвинуто — значение; значение задано — место", () => {
    const s = imported();
    const [, field] = marksOf(s);
    const text = (doc: Scenario, m: ImportMark) => markIssues(doc, [m]).map((x) => x.message);
    expect(text(s, field)).toEqual([MARK_TEXT.field]);
    expect(text(s, { ...field, pin: null })).toEqual([MARK_TEXT.fieldValue]);
    const moved = edited(s, (x) => { x.variants[0].scenes[0].fields![0].x = 410; });
    expect(text(moved, field)).toEqual([MARK_TEXT.fieldValue]);
    const valued = edited(s, (x) => { x.fields![0].correct = "Иванов"; });
    expect(text(valued, field)).toEqual([MARK_TEXT.fieldPlace]);
    const both = edited(moved, (x) => { x.fields![0].correct = "Иванов"; });
    expect(markState(both, field)).toBe("changed");
    expect(text(both, field)).toEqual([]);
  });

  it("предупреждения «Проверок» с местом: зона, место поля, вход на сцену, сцена", () => {
    const s = imported();
    const [a, b] = s.variants[0].scenes;
    const noTime: ImportMark = { kind: "no-time", device: DEVICE, scene: a.id, seconds: 2, pin: enterPin(a) };
    expect(markIssues(s, [...marksOf(s), noTime])).toEqual([
      {
        level: "warning", message: MARK_TEXT.zone,
        where: { kind: "zone", device: DEVICE, scene: a.id, zone: "click-4" },
      },
      {
        level: "warning", message: MARK_TEXT.field,
        where: { kind: "fieldPlace", device: DEVICE, scene: a.id, field: "field-1" },
      },
      {
        level: "warning", message: MARK_TEXT.pause,
        where: { kind: "event", device: DEVICE, scene: b.id, event: "enter" },
      },
      {
        level: "warning", message: "Сцена сменилась сама через 2 с: в сценарии перехода нет",
        where: { kind: "scene", device: DEVICE, scene: a.id },
      },
    ]);
  });

  it("знак в дереве: зона, место поля, поле, сцена с переходом-заготовкой, маршрут с вехой на заготовке", () => {
    const s = imported();
    const [a, b] = s.variants[0].scenes;
    const root = markDrafts(buildTree(s), draftKeys(s, marksOf(s)));
    const drafted = (sel: Parameters<typeof rowOf>[1]) => rowOf(root, sel)?.draft === true;
    expect(drafted({ kind: "zone", device: DEVICE, scene: a.id, zone: "click-4" })).toBe(true);
    expect(drafted({ kind: "fieldPlace", device: DEVICE, scene: a.id, field: "field-1" })).toBe(true);
    expect(drafted({ kind: "field", field: "field-1" })).toBe(true);
    expect(drafted({ kind: "scene", device: DEVICE, scene: b.id })).toBe(true);
    expect(drafted({ kind: "scene", device: DEVICE, scene: a.id })).toBe(false);
    expect(drafted({ kind: "route", device: DEVICE, route: "route-1" })).toBe(true);
    // The zone checked: the route loses the sign with it.
    const confirmed = confirmMark(marksOf(s), marksOf(s)[0]);
    const keys = draftKeys(s, confirmed.filter((m) => m.kind !== "field"));
    expect(keys.has(selectionKey({ kind: "route", device: DEVICE, route: "route-1" }))).toBe(false);
    // Nothing marked: the very tree.
    const plain = buildTree(s);
    expect(markDrafts(plain, new Set())).toBe(plain);
  });

  it("подтверждение: зона и переход уходят, место поля оставляет «задайте верное значение»", () => {
    const s = imported();
    const marks = marksOf(s);
    expect(confirmMark(marks, marks[0]).map((m) => m.kind)).toEqual(["field", "pause"]);
    const placed = confirmMark(marks, marks[1]);
    expect(placed[1]).toMatchObject({ kind: "field", pin: null });
    expect(confirmMark(marks, { ...marks[0], zone: "other" })).toBe(marks);
  });

  it("сохранение берёт только действующие; чтение пропускает не пометки", () => {
    const s = imported();
    const marks = marksOf(s);
    const moved = edited(s, (x) => { x.variants[0].scenes[0].zones![0].x = 0; });
    expect(pruneMarks(moved, marks).map((m) => m.kind)).toEqual(["field", "pause"]);
    expect(activeMarks(s, marks)).toEqual(marks);
    expect(readMarks(null)).toEqual([]);
    expect(readMarks([...marks, { kind: "zone", device: DEVICE }, 5, { kind: "other", device: "d", scene: "s" }]))
      .toEqual(marks);
  });

  it("окно: пометки не в истории, их правка — несохранённое изменение; сохранение и загрузка ставят базу", () => {
    const s = imported();
    const marks = marksOf(s);
    let st = initEditorState(s, { marks });
    expect(isDirty(st)).toBe(false);
    st = editorReducer(st, { type: "marks", marks: confirmMark(st.marks, marks[0]) });
    expect(isDirty(st)).toBe(true);
    expect(st.history.past).toHaveLength(0);
    st = editorReducer(st, { type: "saved", scenario: st.history.present, marks: st.marks });
    expect(isDirty(st)).toBe(false);
    st = editorReducer(st, { type: "marks", marks: [], saved: true });
    expect(isDirty(st)).toBe(false);
    expect(st.marks).toEqual([]);
    expect(initEditorState(s).marks).toEqual([]);
  });
});
