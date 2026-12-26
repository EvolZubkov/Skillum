/**
 * @module tests/sim-replay-timeline
 * @description Step П6, task 6 (П6-9, П6-13, П6-19; cards 2.13 - 2.17): the time axis of a replay
 * (`shared/sim/replay-timeline`), the focus path (`shared/sim/nav-read`) and the point a run left its route
 * (`shared/sim/analysis.offRoute`). The order of the two layers, «Пропускать паузы», the steps and the current row, the
 * overlay at a moment and a cut trace; the focus path that starts again on a new scene; the first mismatch, a skipped
 * milestone, a return to the route and an early stop without a mark. Runs are made by the real engine on the reference
 * example.
 */
import { describe, it, expect } from "vitest";
import type { SimEvent, SimResult } from "@shared/sim/contract";
import { ChunkBuilder, TRACE_MOD, type TraceEvent } from "@shared/sim/trace-codec";
import { readTrace } from "@shared/sim/trace-read";
import {
  buildTimeline, mergeLayers, nextStep, overlayAt, pauseSkip, prevStep, rowAt, PAUSE_SHOWN_MS,
} from "@shared/sim/replay-timeline";
import { focusPathAt } from "@shared/sim/nav-read";
import { offRoute } from "@shared/sim/analysis";
import { exampleE1 } from "./helpers/sim-example";
import { clickZone, fillCard, saveAndConfirm, startRun, toCardByButton } from "./helpers/sim-drive";

const RUN = "2026-12-24T11:05:00.000Z";

function trace(events: TraceEvent[], truncatedAfter?: number) {
  const b = new ChunkBuilder(RUN, 0);
  for (const e of events) b.add(e);
  const chunk = b.build(true, truncatedAfter !== undefined);
  return readTrace(RUN, [chunk]);
}

const protocol: SimEvent[] = [
  { t: 0, type: "enter", scene: "home" },
  { t: 1000, type: "action", scene: "home", id: "home-inbox", via: "pointer", step: "progress" },
  { t: 1000, type: "enter", scene: "list" },
  { t: 2000, type: "miss", scene: "list", x: 5, y: 5 },
  { t: 9000, type: "action", scene: "list", id: "list-create", via: "pointer", step: "progress" },
  { t: 9500, type: "hint", scene: "list", target: "x" },
];

describe("полоса времени", () => {
  it("два слоя на одной оси: по времени, в один момент — сначала след", () => {
    const tr = trace([{ t: 1000, kind: "click", x: 10, y: 10 }, { t: 1500, kind: "move", x: 12, y: 12 }]);
    const merged = mergeLayers(protocol, tr).map((m) => `${m.layer}:${m.t}`);
    expect(merged.slice(0, 4)).toEqual(["protocol:0", "trace:1000", "protocol:1000", "protocol:1000"]);
    expect(merged[4]).toBe("trace:1500");
  });

  it("метки: действия, промах, подсказка, уход со вкладки, сход с маршрута; шаги — по вводам протокола", () => {
    const tr = trace([{ t: 3000, kind: "hidden" }, { t: 5000, kind: "visible" }]);
    const tl = buildTimeline(protocol, tr, 10_000, { t: 9000, index: 4 });
    expect(tl.marks.map((m) => `${m.kind}:${m.t}`)).toEqual(["act:1000", "miss:2000", "away:3000", "act:9000", "off:9000", "hint:9500"]);
    expect(tl.away).toEqual([{ from: 3000, to: 5000 }]);
    expect(tl.steps).toEqual([1000, 2000, 9000]);
    expect(nextStep(tl, 1000)).toBe(2000);
    expect(prevStep(tl, 9000)).toBe(2000);
    expect(nextStep(tl, 9000)).toBeNull();
    expect(rowAt(protocol, 1500)).toBe(2);
    expect(rowAt(protocol, -1)).toBe(-1);
  });

  it("«Пропускать паузы»: простой длиннее 3 секунд показан секундой, отображение монотонно в обе стороны", () => {
    const tl = buildTimeline(protocol, null, 10_000);
    expect(tl.pauses).toEqual([{ from: 2000, to: 9000 }]);
    const skip = pauseSkip(tl, true);
    expect(skip.shownMs).toBe(10_000 - (7000 - PAUSE_SHOWN_MS));
    expect(skip.toShown(2000)).toBe(2000);
    expect(skip.toShown(9000)).toBe(2000 + PAUSE_SHOWN_MS);
    expect(skip.toShown(5500)).toBeCloseTo(2500);
    expect(skip.toReal(skip.toShown(5500))).toBeCloseTo(5500);
    expect(skip.toReal(2000 + PAUSE_SHOWN_MS + 500)).toBe(9500);
    const plain = pauseSkip(tl, false);
    expect(plain.shownMs).toBe(10_000);
    expect(plain.toShown(5500)).toBe(5500);
  });
});

describe("слой над сценой", () => {
  it("указатель, след на текущей сцене, клик и нажатые клавиши", () => {
    const tr = trace([
      { t: 0, kind: "state", a: "home", b: "" },
      { t: 100, kind: "move", x: 10, y: 10 },
      { t: 200, kind: "state", a: "list", b: "" },
      { t: 300, kind: "move", x: 20, y: 20 },
      { t: 400, kind: "click", x: 30, y: 30 },
      { t: 500, kind: "keydown", a: "KeyV", b: "v", c: TRACE_MOD.ctrl },
      { t: 550, kind: "keyup", a: "KeyV", b: "v", c: TRACE_MOD.ctrl },
    ]);
    const o = overlayAt(tr, 600);
    expect(o.pointer).toEqual({ x: 30, y: 30, down: false });
    expect(o.trail).toEqual([{ x: 20, y: 20 }, { x: 30, y: 30 }]);
    expect(o.clicks).toHaveLength(1);
    expect(o.keys).toEqual(["Ctrl", "V"]);
    expect(overlayAt(tr, 2000).keys).toEqual([]);
    expect(overlayAt(tr, 2000).clicks).toEqual([]);
  });

  it("след обрезан: после места обрезки указателя нет, клики остаются; ушёл со вкладки — указателя нет", () => {
    const tr = trace([
      { t: 100, kind: "move", x: 10, y: 10 },
      { t: 300, kind: "click", x: 40, y: 40 },
    ], 100);
    expect(tr.truncatedAt).not.toBeNull();
    const o = overlayAt(tr, 400);
    expect(o.pointer).toBeNull();
    expect(o.clicks).toHaveLength(1);
    const away = trace([{ t: 100, kind: "move", x: 1, y: 1 }, { t: 200, kind: "hidden" }]);
    expect(overlayAt(away, 300)).toMatchObject({ pointer: null, away: true });
  });
});

describe("путь фокуса", () => {
  it("номера посещённых полей и переходы клавиатурой; на новой сцене — заново", () => {
    const events: SimEvent[] = [
      { t: 0, type: "enter", scene: "form" },
      { t: 10, type: "focus", scene: "form", key: "Tab", target: "field:num" },
      { t: 20, type: "value", scene: "form", field: "num", value: "1", correct: true },
      { t: 30, type: "focus", scene: "form", key: "Tab", target: "field:topic" },
      { t: 40, type: "focus", scene: "form", key: "ArrowDown", target: "field:exec" },
      { t: 50, type: "enter", scene: "form-dir" },
      { t: 60, type: "focus", scene: "form-dir", key: "Tab", target: "zone:dir-choose" },
    ];
    const onForm = focusPathAt(events, 4, "home");
    expect(onForm.scene).toBe("form");
    expect(onForm.visits).toEqual([{ target: "field:num", n: 1 }, { target: "field:topic", n: 2 }, { target: "field:exec", n: 3 }]);
    expect(onForm.moves).toEqual([
      { from: "field:num", to: "field:topic", via: "tab" },
      { from: "field:topic", to: "field:exec", via: "arrows" },
    ]);
    expect(onForm.key).toBe("ArrowDown");
    const next = focusPathAt(events, 6, "home");
    expect(next.scene).toBe("form-dir");
    expect(next.visits).toEqual([{ target: "zone:dir-choose", n: 1 }]);
    expect(next.moves).toEqual([]);
  });
});

describe("сход с маршрута", () => {
  const scenario = exampleE1();

  it("первое несовпадение после последней вехи маршрута, по которому шёл", () => {
    const { run, clock } = startRun(scenario);
    toCardByButton(run);
    clock.advance(1000);
    clickZone(run, "form-cancel");
    run.exit();
    const result = run.result();
    const off = offRoute(scenario, result);
    expect(off?.route.title).toBe("Кнопка «Создать»");
    expect(result.events[off!.index]).toMatchObject({ type: "action", id: "form-cancel" });
  });

  it("вернулся на маршрут и дошёл до финала — метки нет; остановился, не сойдя с маршрута (после вехи или до первой) — тоже нет", () => {
    const back = (() => {
      const { run } = startRun(scenario);
      clickZone(run, "home-inbox");
      clickZone(run, "list-create");
      fillCard(run);
      clickZone(run, "form-corr");
      clickZone(run, "dir-cancel");
      expect(run.scene().id).toBe("form");
      saveAndConfirm(run);
      return run.result();
    })();
    expect(back.outcome).toBe("success");
    expect(offRoute(scenario, back)).toBeNull();
    const stopped = (() => {
      const { run } = startRun(scenario);
      toCardByButton(run);
      run.exit();
      return run.result();
    })();
    expect(offRoute(scenario, stopped)).toBeNull();
    const early = (() => {
      const { run } = startRun(scenario);
      clickZone(run, "home-inbox");
      run.exit();
      return run.result();
    })();
    expect(offRoute(scenario, early)).toBeNull();
  });

  it("дошёл до финала, пропустив веху, — сход на первом действии после последней вехи без пропуска", () => {
    const { run } = startRun(scenario);
    clickZone(run, "home-inbox");
    clickZone(run, "list-create");
    run.commitField("num", "ВХ-1183");
    run.commitField("topic", "Запрос коммерческого предложения");
    clickZone(run, "form-corr");
    clickZone(run, "dir-row-2");
    clickZone(run, "dir-pick", "dblclick");
    run.commitField("exec", "petrova");
    saveAndConfirm(run);
    const result = run.result();
    expect(result.goal?.end).toBe("final");
    const off = offRoute(scenario, result);
    expect(off?.route.title).toBe("Кнопка «Создать»");
    expect(result.events[off!.index]).toMatchObject({ type: "action", id: "form-corr" });
  });

  it("у сценария без маршрутов метки нет", () => {
    const bare = exampleE1();
    for (const v of bare.variants) v.routes = [];
    const { run } = startRun(bare);
    toCardByButton(run);
    clickZone(run, "form-cancel");
    run.exit();
    expect(offRoute(bare, run.result() as SimResult)).toBeNull();
  });
});
