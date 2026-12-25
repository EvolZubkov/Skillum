/**
 * @module features/sim-editor/recording/__tests__/plan.test
 * @description Task Р9 of the recording import: the device by the frame and the DPR, the start and the final by the
 * rule and by the author's mark, actions after the final, the operation and the goal, the route «Записанный проход»
 * with moved rows, transitions by time, the import into a scenario, the summary and the report (decisions 6, 11, 12,
 * 14, 18; cards 19.6, 19.33, 19.34, 19.36, 19.40, 19.42, 19.44).
 */
import { describe, expect, it } from "vitest";
import { draftActions, type Actions } from "../actions";
import { fingerprint, type Pixels, type Rect } from "../compare";
import { NameBook } from "../names";
import {
  buildPlan,
  clock,
  defaultRows,
  durationText,
  freeName,
  plural,
  reportLines,
  screenOf,
  summaryLines,
  type ExistingScenario,
  type ImportPlan,
  type PlanInput,
} from "../plan";
import { assignRoles, type ExistingScene, type Roles } from "../roles";
import type { RecEvent, RecFrame, Recording } from "../schema";
import { passageOf, type Passage } from "../visits";
import { sampleRecording } from "./sample";
import { SCREEN, paint, plain } from "./screens";

type Spec = { id: number; t: number; px: Pixels | null; size?: { w: number; h: number } };

interface Built {
  rec: Recording;
  passage: Passage;
  roles: Roles;
  actions: Actions;
  plan: (more?: Partial<PlanInput>) => ImportPlan;
}

/** Build the analysis of a recording; `plan` makes a plan of it with one book of names. */
async function build(
  specs: Spec[],
  events: RecEvent[],
  o: { dpr?: number; text?: boolean; existing?: ExistingScene[]; signals?: Recording["signals"] } = {},
): Promise<Built> {
  const base = sampleRecording();
  const frames: RecFrame[] = specs.map((s, i) => ({
    ...base.frames[0],
    id: s.id,
    t: s.t,
    file: `frames/${s.id}.png`,
    trigger: i === 0 ? "start" : "click",
    size: s.size ?? { w: SCREEN.w, h: SCREEN.h },
    windows: [],
    obscured: [],
  }));
  const rec: Recording = {
    ...base,
    name: "регистрация-входящего",
    capture: { ...base.capture, text: o.text ?? false },
    signals: o.signals ?? base.signals,
    frames,
    events,
  };
  const map = new Map(specs.map((s) => [s.id, s.px]));
  const pixels = async (id: number) => map.get(id) ?? null;
  const passage = passageOf(rec);
  const roles = await assignRoles({ rec, passage, pixels, existing: o.existing });
  const actions = await draftActions({ rec, passage, roles, pixels, dpr: o.dpr ?? 1 });
  const names = new NameBook();
  const plan = (more: Partial<PlanInput> = {}) =>
    buildPlan({ rec, passage, roles, actions, names, dpr: o.dpr ?? 1, ...more });
  return { rec, passage, roles, actions, plan };
}

const click = (t: number, frame: number, x: number, y: number): RecEvent =>
  ({ t, type: "click", button: "left", double: false, x, y, inside: true, frame }) as RecEvent;
const key = (t: number, frame: number, keys: string): RecEvent => ({ t, type: "key", keys, frame });
const text = (t: number, frame: number, length: number, value?: string): RecEvent =>
  value === undefined
    ? { t, type: "text", end: t + 300, length, frame }
    : { t, type: "text", end: t + 300, length, value, frame };

const FIELD: Rect = { x: 100, y: 100, w: 200, h: 24 };
const desk = plain(60);
const list = plain(120);
const form = paint(paint(plain(236), FIELD, [80, 80, 80]), { x: 101, y: 101, w: 198, h: 22 }, [255, 255, 255]);
const typed = paint(form, { x: 106, y: 108, w: 60, h: 8 }, [10, 10, 10]);
const done = plain(250);

/** The pass of the wireframes in small: desk → list → form, typing, Enter → done, a click on done. */
const MAIN: [Spec[], RecEvent[]] = [
  [
    { id: 1, t: 0, px: desk },
    { id: 2, t: 1000, px: list },
    { id: 3, t: 2000, px: form },
    { id: 4, t: 3000, px: typed },
    { id: 5, t: 4500, px: done },
  ],
  [
    click(500, 1, 20, 20),
    click(1500, 2, 20, 20),
    click(2200, 3, 150, 112),
    text(2500, 3, 4, "Вх-1"),
    key(4000, 4, "Enter"),
    click(5000, 5, 20, 20),
  ],
];

describe("новый сценарий", () => {
  it("старт, финал по правилу, операция и цель, маршрут, клик на финальной сцене — в отчёт", async () => {
    const b = await build(...MAIN, { text: true });
    const plan = b.plan();
    expect(plan.start).toEqual({ kind: "new", index: 0 });
    expect(plan.final).toEqual({ scene: { kind: "new", index: 3 }, visit: 4, source: "rule", of: null });
    expect(plan.scenes.map((s) => s.name)).toEqual(["Сцена 001", "Сцена 002", "Сцена 003", "Сцена 004"]);
    expect(plan.operation).toEqual({ name: "Сцена 004" });
    expect(plan.goal).toEqual([
      { kind: "operation", operation: "Сцена 004" },
      { kind: "field", field: 0, name: "Поле 1", value: "Вх-1", critical: false, weight: 1 },
    ]);
    expect(plan.route?.name).toBe("Записанный проход");
    expect(plan.route?.steps.map((s) => s.kind)).toEqual(["zone", "zone", "field", "key"]);
    expect(plan.counts).toEqual({
      devices: 1, scenes: 4, zones: 2, fields: 1, layers: 0, elementCandidates: [], keys: 1, scrolls: 0, milestones: 4,
      times: 0,
      addedZones: 0, addedFields: 0,
    });
    expect(plan.notes).toEqual([{ kind: "after-final", actions: 1, clicks: 1, onFinal: true }]);
    expect(summaryLines(plan, b.rec.name)).toEqual([
      "Будет создано: сцен 4, зон 2, полей 1, слоёв 0, сочетаний 1 · кадры лягут в папку галереи " +
        "„регистрация-входящего“",
      "Старт «Сцена 001» · финал «Сцена 004» · цель: операция «Сцена 004» выполнена · маршрут «Записанный проход», " +
        "вех 4 · на финальной сцене 1 клик — в отчёт",
    ]);
    expect(reportLines({ ...b, plan })).toEqual(["После финала: 1 клик"]);
  });

  it("возврат после финала: финал по правилу, всё после него — в отчёт", async () => {
    const [specs, events] = MAIN;
    const b = await build(specs, [...events.slice(0, 5), click(5000, 5, 20, 20), click(6000, 2, 30, 30)]);
    const plan = b.plan();
    expect(plan.final?.visit).toBe(4);
    expect(plan.notes).toEqual([{ kind: "after-final", actions: 2, clicks: 2, onFinal: false }]);
    expect(summaryLines(plan, "r")[1]).toBe(
      "Старт «Сцена 001» · финал «Сцена 004» по правилу — последняя новая сцена · цель: операция «Сцена 004» " +
        "выполнена · маршрут «Записанный проход», вех 4 · на финальной сцене и после неё 2 клика — в отчёт",
    );
  });

  it("«Сделать финалом» у возврата: своя сцена, следующий номер, маршрут до неё", async () => {
    const [specs, events] = MAIN;
    // After Enter the participant is back in the list (frame 2), then clicks there.
    const b = await build(specs.slice(0, 4), [...events.slice(0, 4), key(4000, 4, "Enter"), click(5000, 2, 30, 30)]);
    expect(b.passage.visits.map((v) => [v.frame, v.first])).toEqual([
      [1, true], [2, true], [3, true], [4, true], [2, false],
    ]);
    const rule = b.plan();
    expect(rule.final?.scene).toEqual({ kind: "new", index: 2 });
    const plan = b.plan({ finalMark: { kind: "visit", visit: 4 } });
    expect(plan.final).toEqual({
      scene: { kind: "new", index: 3 }, visit: 4, source: "author", of: { kind: "new", index: 1 },
    });
    expect(plan.scenes.map((s) => [s.name, s.image])).toEqual([
      ["Сцена 001", 1], ["Сцена 002", 2], ["Сцена 003", 3], ["Сцена 004", 2],
    ]);
    expect(plan.route?.steps.map((s) => s.kind)).toEqual(["zone", "zone", "field", "key"]);
    expect(summaryLines(plan, "r")[1]).toBe(
      "Старт «Сцена 001» · финал «Сцена 004» — возврат на «Сцена 002», отмечен автором · цель: операция «Сцена 004» " +
        "выполнена · маршрут «Записанный проход», вех 4 · на финальной сцене 1 клик — в отчёт",
    );
    // The number of the mark is kept when the author takes it back and gives it again.
    expect(b.plan().scenes).toHaveLength(3);
    expect(b.plan({ finalMark: { kind: "visit", visit: 4 } }).scenes[3].name).toBe("Сцена 004");
  });

  it("«Сделать финальной» у сцены: финал на её первом посещении, сцены после него не создаются", async () => {
    const b = await build(...MAIN);
    const plan = b.plan({ finalMark: { kind: "scene", index: 1 } });
    expect(plan.final).toEqual({ scene: { kind: "new", index: 1 }, visit: 1, source: "author", of: null });
    expect(plan.scenes.map((s) => s.name)).toEqual(["Сцена 001", "Сцена 002"]);
    expect(plan.counts).toMatchObject({ scenes: 2, zones: 1, fields: 0, keys: 0, milestones: 1 });
    expect(plan.notes).toEqual([{ kind: "after-final", actions: 4, clicks: 2, onFinal: false }]);
    expect(reportLines({ ...b, plan })).toEqual(["После финала: 4 действия"]);
    // A mark on the first visit of a scene is the mark of the scene.
    expect(b.plan({ finalMark: { kind: "visit", visit: 2 } }).final).toMatchObject({ visit: 2, of: null });
  });

  it("запись из одного кадра: старт без финала, операции и маршрута", async () => {
    const b = await build([{ id: 1, t: 0, px: desk }], [click(500, 1, 20, 20)]);
    const plan = b.plan();
    expect([plan.start, plan.final, plan.operation, plan.route]).toEqual([{ kind: "new", index: 0 }, null, null, null]);
    expect(plan.goal).toEqual([]);
    expect(summaryLines(plan, "r")[1]).toBe("Старт «Сцена 001» · Переходов в записи нет");
  });

  it("названия автора идут в сводку и в операцию", async () => {
    const b = await build(...MAIN);
    const plan = b.plan({ own: new Map([["scene:3", "Документ зарегистрирован"]]) });
    expect(plan.operation).toEqual({ name: "Документ зарегистрирован" });
    expect(plan.scenes[3].name).toBe("Документ зарегистрирован");
  });
});

describe("порядок строк", () => {
  it("по умолчанию — порядок прохода", async () => {
    const b = await build(...MAIN);
    expect(defaultRows(b.passage, b.roles)).toEqual(["scene:0", "scene:1", "scene:2", "frame:4", "scene:3"]);
    expect(b.plan().reordered).toBe(false);
  });

  it("перенос строк: старт, финал и вехи — по строкам, переходы — как в записи, расхождение — в сводку", async () => {
    const b = await build(...MAIN);
    const plan = b.plan({ rows: ["scene:1", "scene:0", "scene:2", "frame:4", "scene:3"] });
    expect(plan.reordered).toBe(true);
    expect(plan.start).toEqual({ kind: "new", index: 1 });
    expect(plan.scenes.map((s) => s.name)).toEqual(["Сцена 002", "Сцена 001", "Сцена 003", "Сцена 004"]);
    // Milestones: the click on «Сцена 002» first, then the one on «Сцена 001».
    expect(plan.route?.steps.map((s) => s.event)).toEqual([1, 0, 3, 4]);
    expect(plan.notes).toContainEqual({ kind: "route-mismatch", after: 1, row: 2 });
    expect(plan.notes).toContainEqual({ kind: "route-mismatch", after: 2, row: 3 });
    expect(summaryLines(plan, "r").slice(2)).toEqual([
      "Маршрут: после вехи 1 переход ведёт не на сцену строки 2",
      "Маршрут: после вехи 2 переход ведёт не на сцену строки 3",
    ]);
  });

  it("финал по правилу — последняя новая сцена строк", async () => {
    const b = await build(...MAIN);
    const plan = b.plan({ rows: ["scene:0", "scene:1", "scene:3", "scene:2", "frame:4"] });
    expect(plan.final).toMatchObject({ scene: { kind: "new", index: 2 }, visit: 2, source: "rule" });
  });
});

describe("переходы по времени", () => {
  const specs: Spec[] = [
    { id: 1, t: 0, px: desk },
    { id: 2, t: 2000, px: list },
    { id: 3, t: 90_000, px: form },
    { id: 4, t: 100_000, px: done },
  ];

  it("экран сменился сам: реакция на входе предыдущей сцены, больше 60 с — 60 с и строка отчёта", async () => {
    const b = await build(specs, [click(95_000, 3, 20, 20)]);
    const plan = b.plan();
    expect(plan.times).toEqual([
      { from: { kind: "new", index: 0 }, to: { kind: "new", index: 1 }, visit: 1, delayMs: 2000, draft: false },
      { from: { kind: "new", index: 1 }, to: { kind: "new", index: 2 }, visit: 2, delayMs: 60_000, draft: false },
    ]);
    expect(plan.counts.times).toBe(2);
    expect(reportLines({ ...b, plan })).toEqual(["Экран сменился сам через 1:28: задержка сокращена до 60 с"]);
  });

  it("через паузу — заготовка; без кликов и клавиш в записи — переходов нет", async () => {
    const paused = await build(specs.slice(0, 2), [
      { t: 500, type: "pause" },
      { t: 1800, type: "resume" },
    ]);
    expect(paused.plan().times).toEqual([
      { from: { kind: "new", index: 0 }, to: { kind: "new", index: 1 }, visit: 1, delayMs: 1000, draft: true },
    ]);
    const reduced = await build(specs.slice(0, 2), [], { signals: ["settle", "timer"] });
    expect(reduced.plan().times).toEqual([]);
  });
});

describe("импорт в существующий сценарий", () => {
  const scenario = (more: Partial<ExistingScenario> = {}): ExistingScenario => ({
    devices: [{ id: "d1", name: "Монитор WUXGA", scene: { w: 400, h: 300 } }],
    finals: ["s-done"],
    routes: ["Записанный проход"],
    sceneNames: new Map([["s-desk", "Рабочий стол"], ["s-done", "Готово"]]),
    fieldCount: 2,
    ...more,
  });
  const existing: ExistingScene[] = [
    { key: "s-desk", print: fingerprint(desk), pixels: async () => desk },
    { key: "s-done", print: fingerprint(done), pixels: async () => done },
  ];

  it("старт и финал сценария, маршрут со свободным именем, без операции; новые поля — после его полей", async () => {
    const b = await build(...MAIN, { text: true, existing });
    const plan = b.plan({ existing: scenario() });
    expect(plan.start).toBeNull();
    expect(plan.routeStart).toEqual({ kind: "existing", key: "s-desk" });
    expect(plan.final).toEqual({ scene: { kind: "existing", key: "s-done" }, visit: 4, source: "scenario", of: null });
    expect([plan.operation, plan.goal]).toEqual([null, []]);
    expect(plan.route?.name).toBe("Записанный проход 2");
    expect(plan.fields).toEqual([{ index: 0, name: "Поле 3" }]);
    expect(plan.devices).toEqual([{
      key: "d1", screen: { w: 400, h: 300 }, parts: [0], existing: "d1", name: "Монитор WUXGA", fit: [],
    }]);
    expect(plan.counts).toMatchObject({ devices: 0, scenes: 2, milestones: 4 });
    expect(summaryLines(plan, "r")).toEqual([
      "Будет создано: сцен 2, зон 2, полей 1, слоёв 0, сочетаний 1 · кадры лягут в папку галереи „r“",
      "Маршрут «Записанный проход 2», вех 4 · на финальной сцене 1 клик — в отчёт",
    ]);
  });

  it("сцена сценария сменилась сама: перехода нет, строка отчёта; отметка автора не действует", async () => {
    const b = await build([{ id: 1, t: 0, px: desk }, { id: 2, t: 3000, px: list }], [], { existing });
    const plan = b.plan({ existing: scenario(), finalMark: { kind: "scene", index: 0 } });
    expect(plan.times).toEqual([]);
    expect(plan.final).toBeNull();
    expect(reportLines({ ...b, plan })).toEqual([
      "Сцена «Рабочий стол» сменилась сама через 3 с: в сценарии перехода нет",
    ]);
  });

  it("кадры другого размера: новое устройство по экрану кадра", async () => {
    const big = plain(60, 500, 375);
    const b = await build([{ id: 1, t: 0, px: big, size: { w: 500, h: 375 } }], [], { dpr: 1.25, existing: [] });
    const plan = b.plan({ existing: scenario() });
    expect(plan.devices).toEqual([{
      key: "d1", screen: { w: 400, h: 300 }, parts: [0], existing: "d1", name: "Монитор WUXGA", fit: [],
    }]);
    const other = b.plan({ existing: scenario({ devices: [] }), dpr: 1 });
    expect(other.devices).toEqual([
      { key: "new:0", screen: { w: 500, h: 375 }, parts: [0], existing: null, name: "Экран 500 × 375", fit: [] },
    ]);
    expect(summaryLines(other, "r")[0]).toBe(
      "Будет создано: устройство 1, сцен 1, зон 0, полей 0, слоёв 0, сочетаний 0 · кадры лягут в папку галереи „r“",
    );
  });

  it("две части разного размера: вторая, ни к чему не подходящая, вписана в устройство первой", async () => {
    const b = await build(
      [{ id: 1, t: 0, px: desk }, { id: 2, t: 2000, px: plain(120, 500, 375), size: { w: 500, h: 375 } }],
      [click(500, 1, 20, 20)],
      { existing: [] },
    );
    expect(b.passage.parts).toHaveLength(2);
    const plan = b.plan({ existing: scenario() });
    expect(plan.devices.map((d) => [d.parts, d.existing, d.name, d.fit])).toEqual([
      [[0, 1], "d1", "Монитор WUXGA", [{ part: 1, how: "pad" }]],
    ]);
    expect(plan.parts[1]).toMatchObject({ choice: { kind: "fit", device: "d1", how: "pad" }, own: false });
    expect(plan.counts.devices).toBe(0);
  });
});

describe("отчёт", () => {
  it("факты разбора, действий и плана — строками", async () => {
    const b = await build(
      [{ id: 1, t: 0, px: desk }, { id: 2, t: 1000, px: null }, { id: 3, t: 2000, px: done }],
      [
        click(500, 1, 20, 20),
        { t: 700, type: "click", button: "left", double: false, x: -5, y: -5, inside: false },
        key(1500, 2, "Enter"),
        key(2500, 3, "Tab"),
        key(2600, 3, "Tab"),
      ],
    );
    const plan = b.plan({ finalMark: null });
    expect(reportLines({ ...b, plan })).toEqual([
      "Кадр 2 пропущен: файла нет или он не PNG",
      "Клик в 0:00 вне окна системы",
      "Клавиши Enter на пропущенном кадре 2: не импортируется",
    ]);
    // Tab on the final scene orders nothing: the run ends on entry to it (task Р30).
    expect(plan.focus).toEqual([]);
  });
});

describe("вспомогательные", () => {
  it("экран, свободное имя, число, время", () => {
    expect(screenOf({ w: 1920, h: 1080 }, 1.25)).toEqual({ w: 1536, h: 864 });
    expect(screenOf({ w: 1920, h: 1200 }, 0)).toEqual({ w: 1920, h: 1200 });
    expect(freeName("Записанный проход", [])).toBe("Записанный проход");
    expect(freeName("Записанный проход", ["Записанный проход", "Записанный проход 2"])).toBe("Записанный проход 3");
    const f = ["клик", "клика", "кликов"] as const;
    expect([1, 2, 5, 11, 21, 22, 112].map((n) => plural(n, f))).toEqual([
      "клик", "клика", "кликов", "кликов", "клик", "клика", "кликов",
    ]);
    expect([durationText(2000), durationText(80_000), clock(4000), clock(750_000)]).toEqual([
      "2 с", "1:20", "0:04", "12:30",
    ]);
  });
});
