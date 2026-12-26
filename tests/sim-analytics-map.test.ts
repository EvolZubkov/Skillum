/**
 * @module tests/sim-analytics-map
 * @description Step П6, task 4 (П6-2, П6-13, П6-14, П6-18, П6-20, П6-21; wireframe states 2.2 — 2.10): the «Карта» tab
 * of a scenario question — `server/services/analytics/simulation-map` and `simulation-map-console`. Protocols come from
 * the real engine on the reference example; traces are written by hand, as the recorder would, with the scene state on
 * every event as `readTrace` gives it.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, SimEvent, SimResult } from "@shared/sim/contract";
import type { TraceKindName } from "@shared/sim/trace-codec";
import type { ReadTrace, TraceReadEvent } from "@shared/sim/trace-read";
import { buildSimulationMap, HEAT_CELL, type MapFact } from "../server/services/analytics/simulation-map";
import { consoleView } from "../server/services/analytics/simulation-map-console";
import { exampleE1 } from "./helpers/sim-example";
import { clickZone, fillCard, saveAndConfirm, startRun } from "./helpers/sim-drive";
import { DIR_SCENE, FRAME, ROWS, withScrollList } from "./helpers/sim-scroll";
import { router } from "./helpers/sim-console";

type Ev = Partial<TraceReadEvent> & { t: number; kind: TraceKindName };

/** A trace as `readTrace` gives it. */
function trace(run: string, events: Ev[]): ReadTrace {
  const full = events.map((e) => ({ x: 0, y: 0, a: null, b: null, c: 0, outside: false, scene: null, state: null, ...e }));
  return { run, head: null, events: full, gaps: [], final: true, complete: true, truncated: false, truncatedAt: null, end: Math.max(0, ...full.map((e) => e.t)) };
}

const fact = (answer: unknown, t: ReadTrace | null, extra: Partial<MapFact> = {}): MapFact => ({
  answer, earnedPoints: null, possiblePoints: null, latencyMs: null, trace: t, ...extra,
});

/** To the card with the clock moving: «Входящие» at 1 s, the card at 2 s. */
function toCard(s: Scenario) {
  const { run, clock } = startRun(s);
  clock.advance(1000);
  clickZone(run, "home-inbox");
  clock.advance(1000);
  clickZone(run, "list-create");
  return { run, clock };
}

const scenario = exampleE1();
const device = scenario.variants[0].id;
const FORM = `${device}|form|bg`;
const num = { x: 422 + 240, y: 348 + 36 };
const topic = { x: 422 + 300, y: 564 + 36 };
const on = (state = "bg", scene = "form") => ({ scene, state });

describe("рейл и слой «Клики»", () => {
  const a = toCard(scenario);
  a.clock.advance(1000);
  a.run.exit();
  const b = toCard(scenario);
  b.clock.advance(1000);
  b.run.exit();
  const view = buildSimulationMap(scenario, [
    fact(a.run.result(), trace("ra", [
      { t: 2100, kind: "click", ...num, ...on() },
      { t: 2300, kind: "click", x: num.x + 4, y: num.y + 2, ...on() },
      { t: 2500, kind: "click", x: num.x + 2, y: num.y, ...on() },
      { t: 2600, kind: "click", x: 100, y: 1100, ...on() },
      { t: 2700, kind: "click", x: 5, y: 5, outside: true, ...on() },
      { t: 2800, kind: "click", ...topic, ...on("bg,save-error") },
    ]), { run: "ra", who: "Иванов Пётр" }),
    fact(b.run.result(), trace("rb", [
      { t: 2100, kind: "click", ...topic, ...on() },
      { t: 2200, kind: "click", ...topic, ...on() },
      { t: 2200, kind: "dblclick", ...topic, ...on() },
    ])),
  ], { state: FORM });

  it("состояние — сцена с видимыми элементами; у сцены — прогоны со следом, другое состояние подписано", () => {
    const form = view.states.find((s) => s.key === FORM)!;
    expect(form.runs).toBe(2);
    expect(form.group).toBe("Заполнить карточку");
    const error = view.states.find((s) => s.key === `${device}|form|bg,save-error`)!;
    expect(error.runs).toBe(1);
    expect(error.stateLabel).toMatch(/^\+ «/);
  });

  it("два элемента одного изображения — разные состояния с номером элемента, а не одна подпись дважды", () => {
    const c = toCard(scenario);
    c.run.exit();
    const dir = buildSimulationMap(scenario, [fact(c.run.result(), trace("rc", [
      { t: 2100, kind: "click", x: 600, y: 480, ...on("bg,dialog,row-sel-0", "form-dir") },
      { t: 2200, kind: "click", x: 600, y: 550, ...on("bg,dialog,row-sel-1", "form-dir") },
    ]))]);
    const labels = dir.states.filter((s) => s.sceneId === "form-dir" && s.stateLabel !== null).map((s) => s.stateLabel).sort();
    expect(labels).toEqual(["+ «row-selected 1»", "+ «row-selected 2»"]);
  });

  it("клики — сеткой по 8 пикселей; клик вне сцены на карту не ложится; доля по зонам и полям", () => {
    const d = view.detail!;
    expect(d.key).toBe(FORM);
    expect(d.clicks.total).toBe(6);
    expect(d.clicks.onTargets).toBeCloseTo(5 / 6);
    expect(d.clicks.grid.cell).toBe(HEAT_CELL);
    expect(d.clicks.grid.cells).toContainEqual([Math.floor((num.x + 4) / 8), Math.floor(num.y / 8), 2]);
    const field = d.targets.find((t) => t.id === "field:num")!;
    expect(field).toMatchObject({ clicks: 3, runs: 1, kind: "field" });
  });

  it("серия — три клика в круге 16 пикселей с паузами меньше секунды; двойной клик серией не считается", () => {
    expect(view.detail!.clicks.seriesTotal).toBe(1);
    expect(view.detail!.clicks.series).toEqual([{ x: num.x, y: num.y, runs: 1 }]);
  });
});

describe("прогоны без следа и предел", () => {
  it("из выгрузки LMS, из пакета до записи следа, удалённые по сроку; прочитано против записанного", () => {
    const r = toCard(scenario).run.result();
    const view = buildSimulationMap(scenario, [
      fact("outcome[.]success", null),
      fact(r, null),
      fact(r, null, { traceState: "expired" }),
      fact(r, null, { traceState: "none", run: "a:att:2026-12-25T10:00:00.000Z" }),
      fact(r, trace("x", [{ t: 2100, kind: "click", ...num, ...on() }])),
    ], { tracedTotal: 640 });
    expect(view.noTrace).toEqual({ fromPackage: 1, fromLms: 1, expired: 1, notRecorded: 1 });
    expect(view.read).toBe(1);
    expect(view.traced).toBe(640);
  });

  it("без состояния в адресе открыта сцена, где больше всего прогонов с промахами", () => {
    const { run, clock } = toCard(scenario);
    clock.advance(500);
    run.click(20, 1150);
    const view = buildSimulationMap(scenario, [fact(run.result(), trace("x", [{ t: 2100, kind: "click", ...num, ...on() }]))]);
    expect(view.detail!.key).toBe(FORM);
  });
});

describe("слой «Ввод»", () => {
  const pasteable = exampleE1();
  pasteable.fields!.find((f) => f.id === "topic")!.allowPaste = true;
  const wrong = toCard(pasteable);
  wrong.clock.advance(500);
  wrong.run.commitField("num", "abc");
  wrong.run.commitField("topic", "Запрос", "paste");
  wrong.clock.advance(500);
  wrong.run.exit();
  const right = toCard(pasteable);
  right.clock.advance(500);
  fillCard(right.run);
  saveAndConfirm(right.run);
  const view = buildSimulationMap(pasteable, [fact(wrong.run.result(), null), fact(right.run.result(), null)], { state: FORM });

  it("доля прогонов, ушедших со сцены с неверным значением, и частое неверное значение — по протоколу, без следа", () => {
    const field = view.detail!.input.fields.find((f) => f.id === "num")!;
    expect(field).toMatchObject({ checked: true, runs: 2, wrongRuns: 1, topWrong: "abc" });
  });

  it("значение держится между заходами на сцену: неверное до справочника остаётся неверным, исправленное — нет; выбор — подписью", () => {
    const viaDirectory = (run: ReturnType<typeof toCard>["run"]) => {
      clickZone(run, "form-corr");
      clickZone(run, "dir-row-2");
      clickZone(run, "dir-choose");
    };
    const kept = toCard(exampleE1());
    kept.run.commitField("num", "abc");
    kept.run.commitField("exec", "sidorov");
    viaDirectory(kept.run);
    kept.run.exit();
    const fixed = toCard(exampleE1());
    fixed.run.commitField("num", "abc");
    viaDirectory(fixed.run);
    fixed.run.commitField("num", "ВХ-1183");
    fixed.run.exit();
    const fields = buildSimulationMap(exampleE1(), [fact(kept.run.result(), null), fact(fixed.run.result(), null)], { state: FORM }).detail!.input.fields;
    expect(fields.find((f) => f.id === "num")).toMatchObject({ runs: 2, wrongRuns: 1, topWrong: "abc" });
    expect(fields.find((f) => f.id === "exec")).toMatchObject({ wrongRuns: 1, topWrong: "Сидоров П. П." });
  });

  it("как вводили: набор, вставка, выбор; непроверяемое поле помечено", () => {
    const fields = view.detail!.input.fields;
    expect(fields.find((f) => f.id === "topic")!.via).toEqual({ typed: 0.5, pasted: 0.5, chosen: 0 });
    expect(fields.find((f) => f.id === "exec")!.via?.chosen).toBe(1);
    expect(fields.find((f) => f.id === "urgent")!.checked).toBe(false);
  });
});

describe("слой «Навигация»", () => {
  const ordered = exampleE1();
  ordered.variants[0].scenes.find((s) => s.id === "form")!.focus = { order: ["field:corr", "field:num", "field:topic"] };
  const { run, clock } = toCard(ordered);
  clock.advance(1000);
  run.exit();
  const view = buildSimulationMap(ordered, [fact(run.result(), trace("r", [
    { t: 2100, kind: "down", ...num, ...on() },
    { t: 2150, kind: "focus", a: "num", ...on() },
    { t: 2400, kind: "down", ...topic, ...on() },
    { t: 2450, kind: "focus", a: "topic", ...on() },
    { t: 2500, kind: "keydown", a: "KeyS", b: "s", c: 2, ...on() },
    { t: 2600, kind: "keydown", a: "Enter", b: "Enter", ...on() },
  ]))], { state: FORM });

  it("переход указателем — `focus` следа сразу после нажатия кнопки", () => {
    const t = view.detail!.nav.transitions;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ from: "field:num", to: "field:topic", via: "pointer", runs: 1 });
    expect(view.detail!.nav.keyboardShare).toBe(0);
  });

  it("поле порядка фокуса, обойдённое указателем не меньше чем в 20 % прогонов, — расхождение", () => {
    expect(view.detail!.nav.order.scenario.map((o) => o.id)).toEqual(["field:corr", "field:num", "field:topic"]);
    expect(view.detail!.nav.order.majority.map((o) => o.id)).toEqual(["field:num", "field:topic"]);
    expect(view.detail!.nav.order.mismatch).toMatchObject({ bypassShare: 1, idleShare: 0 });
  });

  it("клавиши сцены: Ctrl+S до заполнения полей, Enter без действия", () => {
    const keys = view.detail!.nav.keys;
    expect(keys.find((k) => k.keys === "Ctrl+S")).toMatchObject({ runs: 1, earlyRuns: 1 });
    expect(keys.find((k) => k.keys === "Enter")).toMatchObject({ runs: 1, idleRuns: 1 });
  });

  it("траектория прогона — с участником, исходом и моментом входа", () => {
    const moved = buildSimulationMap(ordered, [fact(run.result(), trace("r", [
      { t: 2100, kind: "move", x: 10, y: 10, ...on() },
      { t: 2200, kind: "move", x: 20, y: 30, ...on() },
    ]), { who: "Участник 7f3a", run: "r" })], { state: FORM });
    expect(moved.detail!.nav.tracks).toEqual([expect.objectContaining({ run: "r", who: "Участник 7f3a", outcome: "exited", at: 2100, points: [[10, 10], [20, 30]] })]);
    expect(moved.detail!.move).toMatchObject({ runs: 1, medianMs: 100 });
  });
});

describe("прокручиваемая сцена", () => {
  const s = withScrollList();
  const dev = s.variants[0].id;
  const { run, clock } = toCard(s);
  clock.advance(1000);
  clickZone(run, "form-corr");
  clock.advance(1000);
  run.scroll(ROWS, 2160, "wheel");
  // The series is written when the scrolling pauses or another input comes.
  clock.advance(1000);
  run.click(FRAME.x + 100, FRAME.y + 100);
  const visible = "bg,dialog,dir-rows";
  const key = `${dev}|${DIR_SCENE}|${visible}`;
  const view = buildSimulationMap(s, [fact(run.result(), trace("r", [
    { t: 3100, kind: "scroll", a: ROWS, b: 2160, ...on(visible, DIR_SCENE) },
    { t: 3200, kind: "click", x: FRAME.x + 100, y: FRAME.y + 100, ...on(visible, DIR_SCENE) },
  ]))], { state: key });

  it("клик внутри области — в координатах развёртки: строка одна при любой прокрутке", () => {
    const pano = view.detail!.scroll[0];
    expect(pano.id).toBe(ROWS);
    expect(pano.totalClicks).toBe(1);
    expect(pano.targets[0]).toMatchObject({ id: "zone:dir-romashka", clicks: 1 });
    expect(pano.clicks.cells).toEqual([[Math.floor(100 / 8), Math.floor((100 + 2160) / 8), 1]]);
    expect(view.detail!.clicks.grid.cells).toEqual([]);
  });

  it("«докрутили до» — глубина каждого прогона; способ прокрутки — по протоколу", () => {
    const pano = view.detail!.scroll[0];
    expect(pano.depths).toEqual([2160 + FRAME.h]);
    expect(pano.scrolledRuns).toBe(1);
    expect(pano.via.wheel).toBe(1);
    expect(pano.rowsBelow).toBe(0);
  });
});

describe("консоль сцены", () => {
  const cmd = (t: number, line: string, extra: Partial<Extract<SimEvent, { type: "command" }>>): SimEvent =>
    ({ t, type: "command", scene: "home", console: "router", mode: "exec", line, ...extra }) as SimEvent;
  const view = consoleView(router(), { x: 10, y: 10, w: 600, h: 300 }, "home", [
    {
      events: [cmd(1000, "interface", { command: "interface", error: "missingArg" }), cmd(3000, "interface eth0", { command: "interface", branch: 0, step: "progress" }), cmd(4000, "enable", { command: "enable", branch: 0 })],
      trace: trace("a", [{ t: 2000, kind: "keydown", ...on("bg", "home") }, { t: 2500, kind: "keydown", ...on("bg", "home") }]),
    },
    { events: [cmd(1000, "interface eth1", { command: "interface", branch: 0 })], trace: null },
    { events: [cmd(1000, "enabel", { error: "unknown" }), { t: 1500, type: "answer", scene: "home", console: "router", line: "s3cret", branch: 0 }], trace: null },
  ], (address) => address);

  it("команда — шаблоном, значение в угловых скобках; ошибки разбора и исправившие; время на команду по следу", () => {
    const row = view.commands.find((c) => c.address === "interface")!;
    expect(row).toMatchObject({ template: "interface <имя>", runs: 2, errorRuns: 1, fixedRuns: 1, typingMs: 1000, idle: false });
    expect(view.commands.find((c) => c.address === "enable")).toMatchObject({ runs: 1, idle: true });
    expect(view.runs).toBe(3);
  });

  it("порядок команд — цепочками, неразобранная строка в него не входит", () => {
    expect(view.orders.orders.map((o) => [o.steps.map((s) => s.title).join(" → "), o.runs])).toEqual([["interface → enable", 1], ["interface", 1]]);
    expect(view.orders.others).toBeNull();
  });

  it("сценарий без маршрутов: шагов к цели движок не отличает — «к цели не ведёт» не ставится", () => {
    const unjudged = consoleView(router(), { x: 10, y: 10, w: 600, h: 300 }, "home", [
      { events: [cmd(1000, "enable", { command: "enable", branch: 0, step: "idle" })], trace: null },
    ], (address) => address, false);
    expect(unjudged.commands.find((c) => c.address === "enable")).toMatchObject({ runs: 1, idle: false });
  });

  it("ответ на запрос консоли не выводится нигде", () => {
    expect(JSON.stringify(view)).not.toContain("s3cret");
  });
});
