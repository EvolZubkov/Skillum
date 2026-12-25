/**
 * @module tests/sim-scorm-runtime
 * @description «Сценарий в ИС» в рантайме пакета (этап Э4): компактная ячейка прогона в
 * `cmi.suspend_data` (кодек `TBRunState`), оценка ES5-двойником через общий `simulationRatio`
 * (тот же счёт, что у веба) и взаимодействие `performance` в отчёте LMS.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { scoreAnswer } from "@shared/scoring/engine";
import { simulationRatio } from "@shared/sim/scoring";
import { simulationScore } from "@shared/sim/grade";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
const qType = read("server/scorm/template/app/utils/qtype.js");

// eslint-disable-next-line @typescript-eslint/no-implied-eval
const TBRunState = new Function(`${read("server/scorm/template/app/utils/scorm/runState.js")}\nreturn TBRunState;`)() as {
  encodeAnswers: (answers: unknown[], questions: Array<{ type: string }>) => string;
  decodeAnswers: (row: string, questions: Array<{ type: string }>) => unknown[];
};
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const ScoringEngine = new Function("TBTemplate", `${qType}\n${read("server/scorm/template/app/scoring/engine.js")}\n;return ScoringEngine;`)({
  simulationRatio,
  simulationScore,
}) as { scoreAnswer: (input: unknown) => { score: number; sMax: number; ratio: number } };
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const lms = new Function("TBTemplate", `${qType}\n${read("server/scorm/template/app/render/resultsPage.js")}\nreturn { mapScormType, formatResponse, correctPatternFor };`)({}) as {
  mapScormType: (q: unknown) => string;
  formatResponse: (q: unknown, a: unknown) => string;
  correctPatternFor: (q: unknown) => string;
};

const run = {
  outcome: "success",
  goal: { share: 1 },
  counts: { misses: 1, blocked: 0, wrongValues: 0, detours: 1, traps: 0, hints: 0 },
  durationMs: 242000,
};
const sim = { type: "simulation" };

describe("ячейка прогона в suspend_data", () => {
  it("компактна и читается обратно тем, что нужно оценке", () => {
    const row = TBRunState.encodeAnswers([run, 2], [sim, { type: "single" }]);
    expect(row).toBe("s2s.1.0.0.1.0.0.6q,2");
    const [back, other] = TBRunState.decodeAnswers(row, [sim, { type: "single" }]);
    expect(back).toEqual(run);
    expect(other).toBe(2);
    expect(simulationRatio(back)).toBe(simulationRatio(run));
  });

  it("частичный исход хранит долю цели; незнакомый исход — пустая ячейка", () => {
    const partial = { ...run, outcome: "partial", goal: { share: 0.67 } };
    const [back] = TBRunState.decodeAnswers(TBRunState.encodeAnswers([partial], [sim]), [sim]);
    expect(back).toMatchObject({ outcome: "partial", goal: { share: 0.67 } });
    expect(TBRunState.encodeAnswers([{ outcome: "?" }], [sim])).toBe("");
  });
});

describe("оценка прогона в пакете", () => {
  it("совпадает с общим движком веба", () => {
    for (const answer of [run, { ...run, outcome: "fail" }, { ...run, outcome: "partial", goal: { share: 0.5 } }, undefined]) {
      expect(ScoringEngine.scoreAnswer({ type: "simulation", answer })).toEqual(scoreAnswer({ type: "simulation", correct: {}, answer } as never));
    }
  });
});

describe("взаимодействие сценария в отчёте LMS", () => {
  it("тип performance, ответ шагами, эталона нет", () => {
    expect(lms.mapScormType(sim)).toBe("performance");
    expect(lms.formatResponse(sim, run)).toBe(
      "outcome[.]success[,]goal[.]100[,]misses[.]1[,]blocked[.]0[,]wrong[.]0[,]detours[.]1[,]traps[.]0[,]hints[.]0",
    );
    expect(lms.correctPatternFor(sim)).toBe("");
  });
});

describe("оценка по осям в пакете (шаг П4)", () => {
  const graded = {
    ...run,
    route: { id: "toolbar", title: "Кнопка «Создать»" },
    optimum: 8.5,
    axes: { result: 1, efficiency: 0.9, accuracy: 0.95, time: 0.9318 },
  };
  const AXES = { kind: "simulation", model: "axes", countPartial: true, penalties: {}, axes: { efficiency: true, time: true }, minEfficiency: 0.7 };

  it("оси переживают ячейку suspend_data, балл после перезагрузки тот же", () => {
    const row = TBRunState.encodeAnswers([graded], [sim]);
    expect(row).toBe("s2s.1.0.0.1.0.0.6q:7ps.6y0.7bw.76u");
    const [back] = TBRunState.decodeAnswers(row, [sim]) as Array<Record<string, unknown>>;
    expect(back.axes).toEqual(graded.axes);
    expect(ScoringEngine.scoreAnswer({ type: "simulation", answer: back, scoring: AXES }).ratio)
      .toBe(ScoringEngine.scoreAnswer({ type: "simulation", answer: graded, scoring: AXES }).ratio);
  });

  it("ячейка с осями длиннее не больше чем на 16 символов; без осей — прежняя, байт в байт", () => {
    const plain = TBRunState.encodeAnswers([run], [sim]);
    expect(plain).toBe("s2s.1.0.0.1.0.0.6q");
    expect(TBRunState.encodeAnswers([graded], [sim]).length - plain.length).toBeLessThanOrEqual(16);
    expect(TBRunState.encodeAnswers([{ ...graded, axes: undefined }], [sim])).toBe(plain);
  });

  it("испорченные оси — ячейка без осей, исход и счётчики целы", () => {
    const [back] = TBRunState.decodeAnswers("s2s.1.0.0.1.0.0.6q:7ps.zz", [sim]) as Array<Record<string, unknown>>;
    expect(back.axes).toBeUndefined();
    expect(back).toMatchObject({ outcome: "success", counts: { misses: 1, detours: 1 } });
  });

  it("пакет считает по осям так же, как веб", () => {
    expect(ScoringEngine.scoreAnswer({ type: "simulation", answer: graded, scoring: AXES }))
      .toEqual(scoreAnswer({ type: "simulation", correct: {}, answer: graded, scoring: AXES } as never));
    expect(simulationScore(graded, AXES as never)).toBeCloseTo(1 * 0.9 * 0.95 * 0.9318, 10);
  });

  it("шаги performance получают маршрут последним шагом; без маршрута — прежние", () => {
    expect(lms.formatResponse(sim, graded)).toBe(
      "outcome[.]success[,]goal[.]100[,]misses[.]1[,]blocked[.]0[,]wrong[.]0[,]detours[.]1[,]traps[.]0[,]hints[.]0[,]route[.]toolbar",
    );
    expect(lms.formatResponse(sim, { ...graded, route: null })).toBe(
      "outcome[.]success[,]goal[.]100[,]misses[.]1[,]blocked[.]0[,]wrong[.]0[,]detours[.]1[,]traps[.]0[,]hints[.]0",
    );
  });
});
