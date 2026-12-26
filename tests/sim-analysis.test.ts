/**
 * @module tests/sim-analysis
 * @description What a run of contract version 3 says beyond its outcome (`shared/sim/analysis`;
 * v2-design.md, subsections 2.4, 2.5 and 4.2): the route taken, efficiency against `C(r)` and the
 * optimum, Smith's lostness, the four axes and the efficiency threshold `minEfficiency` (plan
 * Э1-16). Numbers on the reference example are counted by hand: `C(«Кнопка «Создать»») = 10`,
 * `C(«Ctrl+N») = 9,5` = `C*`; the example's threshold is 0,7.
 */
import { describe, it, expect } from "vitest";
import { actionLabel, analyzeRun, axesOf, axesRatio, efficiency, firstActionDelays, lostness, mainPathScenes, optimumOfView, timeAxis, viewOfOptimum } from "@shared/sim/analysis";
import { playable } from "@shared/sim/variant";
import { DEFAULT_SIM_PENALTIES } from "@shared/sim/scoring";
import type { Scenario, SimEvent, SimResult } from "@shared/sim/contract";
import type { SimRun } from "@shared/sim/engine";
import { exampleE1 } from "./helpers/sim-example";
import { clickZone, fillCard, saveAndConfirm, startRun, toCardByButton } from "./helpers/sim-drive";

const AXES = { countPartial: true, penalties: DEFAULT_SIM_PENALTIES, efficiency: true, time: false };

function play(s: Scenario, walk: (run: SimRun) => void): SimResult {
  const { run } = startRun(s);
  walk(run);
  return run.result();
}

/** The toolbar route with `misses` clicks past every zone on the start scene. */
const toolbar = (misses = 0) => (run: SimRun) => {
  for (let i = 0; i < misses; i += 1) run.click(5, 1195);
  toCardByButton(run);
  fillCard(run);
  saveAndConfirm(run);
};

describe("эффективность: формулы подраздела 2.4", () => {
  it("маршрут: оценка × чистота прохождения", () => {
    expect(efficiency(10, 6, { rating: 0.8, cost: 8 }, undefined)).toBeCloseTo(0.64);
    expect(efficiency(8, 6, { rating: 0.8, cost: 8 }, undefined)).toBeCloseTo(0.8);
  });
  it("без маршрута — по оптимуму; с «прочими путями» — их оценка × оптимум", () => {
    expect(efficiency(12, 6, null, undefined)).toBeCloseTo(0.5);
    expect(efficiency(12, 6, null, 0.5)).toBeCloseTo(0.25);
  });
  it("оптимум неизвестен и маршрута нет — ось не участвует", () => {
    expect(efficiency(12, null, null, undefined)).toBeNull();
  });
  it("оптимум неизвестен и маршрута нет — ось не участвует и при оценке «прочих путей» (П4-5, таблица 2.4)", () => {
    expect(efficiency(12, null, null, 0.8)).toBeNull();
  });
});

describe("разбор прогона примера", () => {
  it("чистый прогон по кнопке «Создать»: маршрут распознан, Э = 1, потерянность 1/7", () => {
    const s = exampleE1();
    const a = analyzeRun(s, play(s, toolbar()));
    expect(a).toMatchObject({
      cost: 10,
      optimum: 9.5,
      route: { id: "toolbar", title: "Кнопка «Создать»", rating: 1, cost: 10 },
      efficiency: 1,
      belowThreshold: false,
    });
    // S = 7 входов, N = 6 разных сцен, R = 6 сцен оптимального пути: √((6/7 − 1)² + 0²).
    expect(a.lostness).toBeCloseTo(1 / 7);
  });

  it("по Ctrl+N: оценка маршрута 0,9 — Э = 0,9", () => {
    const s = exampleE1();
    const a = analyzeRun(s, play(s, (run) => {
      clickZone(run, "home-inbox");
      run.key("Ctrl+N");
      fillCard(run);
      saveAndConfirm(run);
    }));
    expect(a).toMatchObject({ cost: 9.5, route: { id: "keys", cost: 9.5 }, belowThreshold: false });
    expect(a.efficiency).toBeCloseTo(0.9);
  });

  it("крюк через «Исходящие» удорожает путь: Э = 10/11", () => {
    const s = exampleE1();
    const a = analyzeRun(s, play(s, (run) => {
      clickZone(run, "home-outgoing");
      clickZone(run, "out-inbox");
      clickZone(run, "list-create");
      fillCard(run);
      saveAndConfirm(run);
    }));
    expect(a).toMatchObject({ cost: 11, route: { id: "toolbar" } });
    expect(a.efficiency).toBeCloseTo(10 / 11);
  });

  it("порог 0,7: четыре промаха — Э = 10/14, засчитано; пять — Э = 10/15, Р = 0", () => {
    const s = exampleE1();
    const four = play(s, toolbar(4));
    const a4 = analyzeRun(s, four);
    expect(a4.efficiency).toBeCloseTo(10 / 14);
    expect(a4.belowThreshold).toBe(false);
    expect(axesOf(four, a4, AXES).result).toBe(1);

    const five = play(s, toolbar(5));
    const a5 = analyzeRun(s, five);
    expect(a5.efficiency).toBeCloseTo(10 / 15);
    expect(a5.belowThreshold).toBe(true);
    // Протокол и исход прогона не меняются — меняется только оценка.
    expect(five.outcome).toBe("success");
    expect(axesOf(five, a5, AXES)).toMatchObject({ result: 0 });
    expect(axesRatio(axesOf(five, a5, AXES))).toBe(0);
  });

  it("прогон не дошёл до финала — маршрута нет, судится по оптимуму", () => {
    const s = exampleE1();
    const a = analyzeRun(s, play(s, (run) => { toCardByButton(run); run.exit(); }));
    expect(a.route).toBeNull();
    expect(a.efficiency).toBe(1);
  });

  it("маршрутов нет — оптимума нет, ось и порог не участвуют", () => {
    const s = exampleE1();
    s.variants[0].routes = [];
    const result = play(s, toolbar(9));
    const a = analyzeRun(s, result);
    expect(a).toMatchObject({ optimum: null, route: null, efficiency: null, lostness: null, belowThreshold: false });
    expect(axesOf(result, a, AXES)).toMatchObject({ result: 1, efficiency: 1 });
  });
});

describe("порог и оптимум от вызывающего (П4)", () => {
  it("разрешённый порог заменяет порог сценария; null — порога нет", () => {
    const s = exampleE1();
    const four = play(s, toolbar(4));
    expect(analyzeRun(s, four, { threshold: 0.75 }).belowThreshold).toBe(true);
    const five = play(s, toolbar(5));
    expect(analyzeRun(s, five, { threshold: null }).belowThreshold).toBe(false);
    expect(analyzeRun(s, five).belowThreshold).toBe(true);
  });

  it("прогон ровно на пороге засчитан: 0,6 × 10/15 — это 0,4, а не 0,39999999999999997", () => {
    const s = exampleE1();
    s.variants[0].routes!.find((r) => r.id === "toolbar")!.rating = 0.6;
    const five = play(s, toolbar(5));
    const at = analyzeRun(s, five, { threshold: 0.4 });
    expect(at.efficiency).toBeLessThan(0.4);
    expect(at.belowThreshold).toBe(false);
    expect(axesOf(five, at, AXES).result).toBe(1);
    expect(analyzeRun(s, play(s, toolbar(6)), { threshold: 0.4 }).belowThreshold).toBe(true);
  });

  it("запечённый оптимум даёт тот же разбор, что поиск", () => {
    const s = exampleE1();
    const result = play(s, toolbar(2));
    const baked = viewOfOptimum(optimumOfView(playable(s)));
    expect(baked).toMatchObject({ best: 9.5, routes: { toolbar: 10, keys: 9.5 } });
    expect(analyzeRun(s, result, { optimum: baked })).toEqual(analyzeRun(s, result));
  });

  it("разбор читает запечённый оптимум, а не ищет", () => {
    const s = exampleE1();
    const result = play(s, toolbar());
    const a = analyzeRun(s, result, { optimum: { best: 5, bestScenes: 3, routes: { toolbar: 8 } } });
    expect(a).toMatchObject({ optimum: 5, route: { id: "toolbar", cost: 8 } });
    expect(a.efficiency).toBeCloseTo(0.8);
  });

  it("оси округлены до 0,0001", () => {
    const s = exampleE1();
    const result = play(s, toolbar(1));
    const axes = axesOf(result, analyzeRun(s, result), AXES);
    expect(axes.efficiency).toBe(0.9091);
    for (const v of Object.values(axes)) expect(Math.round(v * 10_000)).toBe(v * 10_000);
  });
});

describe("потерянность и время", () => {
  it("индекс потерянности Смита: идеальный прогон — 0", () => {
    const run = { events: [{ t: 0, type: "enter", scene: "a" }, { t: 1, type: "enter", scene: "b" }] } as Pick<SimResult, "events">;
    expect(lostness(run, 2)).toBe(0);
  });
  it("ось времени — норма к факту, не больше 1", () => {
    expect(timeAxis(120_000, 60)).toBeCloseTo(0.5);
    expect(timeAxis(30_000, 60)).toBe(1);
    expect(timeAxis(30_000, undefined)).toBe(1);
  });
});

describe("оси и их произведение", () => {
  it("промахи удорожают путь, но не снижают точность; отказ снижает точность", () => {
    const s = exampleE1();
    const result = play(s, (run) => {
      run.click(5, 1195);
      run.click(5, 1195);
      toCardByButton(run);
      clickZone(run, "form-save-close");
      fillCard(run);
      saveAndConfirm(run);
    });
    const a = analyzeRun(s, result);
    expect(a.efficiency).toBeCloseTo(10 / 12);
    const axes = axesOf(result, a, AXES);
    expect(axes.result).toBe(1);
    expect(axes.efficiency).toBeCloseTo(10 / 12);
    // Отказ — 0,02; подсказка после трёх шагов без продвижения — 0,05.
    expect(result.counts).toMatchObject({ misses: 2, blocked: 1, hints: 1 });
    expect(axes.accuracy).toBeCloseTo(1 - 0.02 - 0.05);
    expect(axesRatio(axes)).toBeCloseTo((10 / 12) * 0.93);
  });
});

describe("чтения сценария для аналитики вопроса (Э1-8)", () => {
  it("основной путь — сцены лучшего маршрута по порядку, без повторов", () => {
    expect(mainPathScenes(playable(exampleE1()))).toEqual(["home", "list", "form", "form-dir", "form-confirm", "done"]);
  });

  it("без маршрутов — сцены, достижимые от старта, в ширину", () => {
    const s = exampleE1();
    s.variants[0].routes = [];
    const order = mainPathScenes(playable(s));
    expect(order.slice(0, 3)).toEqual(["home", "list", "outgoing"]);
    expect(order).toContain("done");
  });

  it("название действия и куда оно ведёт", () => {
    const play = playable(exampleE1());
    expect(actionLabel(play, "form", "form-corr")).toEqual({ title: "Справочник корреспондентов", goto: "form-dir" });
    expect(actionLabel(play, "form", "form-ctrl-s")).toEqual({ title: "Ctrl+S", goto: "form-confirm" });
    expect(actionLabel(play, "form", "nope")).toBeNull();
  });
});

describe("до первого действия (шаг П6, П6-18)", () => {
  it("от первого входа до первого действия; подсказка действием не считается; повторный вход не перезаписывает", () => {
    const events: SimEvent[] = [
      { t: 0, type: "enter", scene: "home" },
      { t: 400, type: "hint", scene: "home", target: "x" },
      { t: 900, type: "action", scene: "home", id: "go" },
      { t: 900, type: "enter", scene: "card" },
      { t: 5_900, type: "value", scene: "card", field: "num", value: "1", correct: false },
      { t: 6_000, type: "action", scene: "card", id: "back" },
      { t: 6_000, type: "enter", scene: "home" },
      { t: 6_100, type: "miss", scene: "home", x: 1, y: 1 },
      { t: 7_000, type: "enter", scene: "empty" },
      { t: 9_000, type: "exit" },
    ];
    expect(Object.fromEntries(firstActionDelays(events, "home"))).toEqual({ home: 900, card: 5_000 });
  });

  it("протокол без входов начинается со стартовой сцены в 0", () => {
    expect(Object.fromEntries(firstActionDelays([{ t: 300, type: "miss", scene: "home", x: 1, y: 1 }], "home"))).toEqual({ home: 300 });
  });
});

