/**
 * @module tests/sim-grade
 * @description Step П4 «Оценка по осям» (PLAN_sim_axes_scoring.md, task 3): `shared/sim/grade` on the
 * reference example (`exampleFull`: `C*` = 8,5 by «Ctrl+N»; «Кнопка «Создать»» 1 · 9, «Меню «Файл»»
 * 0,8 · 9; threshold of the scenario 0,7; norm 2:30). `gradeSimRun` writes the route, the optimum and,
 * under the axes model, the four axes into the result; `simulationScore` reads the share of the price
 * from the result alone — by axes, or by penalties exactly as before П4.
 */
import { describe, it, expect } from "vitest";
import { bakeOptimum, gradeSimRun, isSimAxes, simulationScore } from "@shared/sim/grade";
import { resolveSimScoring, simulationRatio } from "@shared/sim/scoring";
import type { Scenario } from "@shared/sim/contract";
import { playResearchRun, playRun, REFERENCE_SCENARIO, researchScenario } from "./helpers/sim-runs";

const S = REFERENCE_SCENARIO;
const AXES = resolveSimScoring({ model: "axes" }, null, S.settings);
const PENALTIES = resolveSimScoring(null, null, S.settings);
const BAKED = bakeOptimum(S);

describe("оптимум запекается по устройствам", () => {
  it("каждое устройство — свои C* и C(r)", () => {
    const device = S.variants[0].id;
    expect(Object.keys(BAKED)).toEqual(S.variants.map((v) => v.id));
    expect(BAKED[device]).toMatchObject({ best: 8.5, routes: { toolbar: 9, keys: 8.5, menu: 9 } });
  });
});

describe("оценка по осям на примере", () => {
  it("успех кнопкой «Создать»: 10 шагов при C(r) = 9 — Э = 0,9, балл 0,9", () => {
    const graded = gradeSimRun(S, playRun("success"), AXES, BAKED);
    expect(graded.route).toEqual({ id: "toolbar", title: "Кнопка «Создать»" });
    expect(graded.optimum).toBe(8.5);
    expect(graded.axes).toEqual({ result: 1, efficiency: 0.9, accuracy: 1, time: 1 });
    expect(simulationScore(graded, AXES)).toBe(0.9);
  });

  it("с клавиатуры: 13 шагов — Э = 0,6923 ниже порога 0,7, балл 0, исход прогона прежний", () => {
    const graded = gradeSimRun(S, playRun("keyboard"), AXES, BAKED);
    expect(graded.outcome).toBe("success");
    expect(graded.axes).toMatchObject({ result: 0, efficiency: 0.6923 });
    expect(simulationScore(graded, AXES)).toBe(0);
  });

  it("частично и вне маршрутов: Э по оптимуму 8,5/10, неверное значение снижает точность", () => {
    const graded = gradeSimRun(S, playRun("partial"), AXES, BAKED);
    expect(graded.route).toBeNull();
    expect(graded.axes).toMatchObject({ efficiency: 0.85, accuracy: 0.95 });
    expect(simulationScore(graded, AXES)).toBeCloseTo(0.6729, 4);
  });

  it("цель не достигнута — балл 0", () => {
    const graded = gradeSimRun(S, playRun("fail"), AXES, BAKED);
    expect(graded.axes?.result).toBe(0);
    expect(simulationScore(graded, AXES)).toBe(0);
  });

  it("порог снят у вопроса — путь с клавиатуры засчитан", () => {
    const noThreshold = resolveSimScoring({ model: "axes" }, { minEfficiency: null }, S.settings);
    const graded = gradeSimRun(S, playRun("keyboard"), noThreshold, BAKED);
    expect(graded.axes).toMatchObject({ result: 1, efficiency: 0.6923 });
  });

  it("выключенная ось эффективности равна 1, и порог по ней не действует", () => {
    const off = resolveSimScoring({ model: "axes", axes: { efficiency: false } }, null, S.settings);
    expect(gradeSimRun(S, playRun("keyboard"), off, BAKED).axes).toMatchObject({ efficiency: 1, result: 1 });
  });

  it("ось времени: прогон короче нормы — 1; без нормы — 1", () => {
    const timed = resolveSimScoring({ model: "axes", axes: { time: true } }, null, S.settings);
    expect(gradeSimRun(S, playRun("success"), timed, BAKED).axes?.time).toBe(1);
    const noNorm: Scenario = { ...S, settings: { ...S.settings, normSeconds: undefined } };
    expect(gradeSimRun(noNorm, { ...playRun("success"), durationMs: 900_000 }, timed).axes?.time).toBe(1);
    expect(gradeSimRun(S, { ...playRun("success"), durationMs: 300_000 }, timed, BAKED).axes?.time).toBe(0.5);
  });

  it("маршрутов нет — Э = 1 и порог не действует", () => {
    const noRoutes: Scenario = { ...S, variants: S.variants.map((v) => ({ ...v, routes: [] })) };
    const graded = gradeSimRun(noRoutes, playRun("keyboard", noRoutes), AXES);
    expect(graded).toMatchObject({ route: null, optimum: null });
    expect(graded.axes).toMatchObject({ result: 1, efficiency: 1 });
  });

  it("без запечённого оптимума — тот же результат поиском", () => {
    const run = playRun("menu");
    expect(gradeSimRun(S, run, AXES)).toEqual(gradeSimRun(S, run, AXES, BAKED));
  });

  it("присланные оси отбрасываются и считаются заново", () => {
    const forged = { ...playRun("keyboard"), axes: { result: 1, efficiency: 1, accuracy: 1, time: 1 } };
    expect(gradeSimRun(S, forged, AXES, BAKED).axes).toMatchObject({ result: 0 });
    expect(gradeSimRun(S, forged, PENALTIES, BAKED).axes).toBeUndefined();
  });
});

describe("оценка штрафами и без оценки", () => {
  it("штрафами: маршрут и оптимум пишутся, осей нет, балл — simulationRatio", () => {
    const run = playRun("partial");
    const graded = gradeSimRun(S, run, PENALTIES, BAKED);
    expect(graded).toMatchObject({ route: null, optimum: 8.5 });
    expect(graded.axes).toBeUndefined();
    expect(simulationScore(graded, PENALTIES)).toBe(simulationRatio(run, PENALTIES.penalties, true));
  });

  it("без разрешённой оценки — системные умолчания, штрафами", () => {
    const run = playRun("partial");
    expect(gradeSimRun(S, run, null).axes).toBeUndefined();
    expect(simulationScore(run, null)).toBe(simulationRatio(run));
    expect(simulationScore(run)).toBe(simulationRatio(run));
  });

  it("по осям, но осей в ответе нет — счёт штрафами, а не ноль", () => {
    const run = playRun("partial");
    expect(simulationScore(run, AXES)).toBe(simulationRatio(run, AXES.penalties, true));
  });

  it("нет ответа — 0 при любой модели", () => {
    expect(simulationScore(undefined, AXES)).toBe(0);
    expect(simulationScore(null, PENALTIES)).toBe(0);
  });

  it("прогон без суда цели осей не получает (шаг П4б): сценарий без цели и симуляция", () => {
    expect(gradeSimRun(researchScenario(), playResearchRun("finale"), AXES).axes).toBeUndefined();
    const simulated = playRun("success");
    expect(gradeSimRun(S, { ...simulated, judged: false, outcome: "finale" }, AXES).axes).toBeUndefined();
    // A stored result without `judged` is read by its outcome: a finale was not judged.
    const { judged: _absent, ...old } = playResearchRun("finale");
    expect(gradeSimRun(researchScenario(), old, AXES).axes).toBeUndefined();
  });

  it("непрочитанный сценарий оставляет результат как есть", () => {
    const run = playRun("success");
    expect(gradeSimRun({ version: 1 } as never, run, AXES)).toEqual(run);
  });
});

describe("признак осей", () => {
  it("четыре конечных числа в [0; 1]", () => {
    expect(isSimAxes({ result: 1, efficiency: 0.9, accuracy: 1, time: 1 })).toBe(true);
    expect(isSimAxes({ result: 1, efficiency: 0.9, accuracy: 1 })).toBe(false);
    expect(isSimAxes({ result: 1.2, efficiency: 0.9, accuracy: 1, time: 1 })).toBe(false);
    expect(isSimAxes(null)).toBe(false);
  });
});
