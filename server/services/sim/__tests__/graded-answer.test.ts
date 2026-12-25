/**
 * @module server/services/sim/__tests__/graded-answer
 * @description Step П4 (П4-9): the server replays a posted scenario answer and grades the REPLAYED run by the
 * resolved scoring of the question — forged axes are dropped, the route, the optimum and the axes are the
 * server's own; by penalties the answer carries no axes; a question without a readable scenario keeps the
 * posted answer.
 */
import { afterEach, describe, it, expect } from "vitest";
import { resolveSimScoring } from "@shared/sim/scoring";
import { scoreAnswer } from "@shared/scoring/engine";
import type { SimResult } from "@shared/sim/contract";
import { gradedSimAnswer } from "../graded-answer";
import { resetOptimumCache } from "../optimum-cache";
import { playRun, REFERENCE_SCENARIO } from "../../../../tests/helpers/sim-runs";

const question = { id: "s1", dataJson: { scenario: REFERENCE_SCENARIO } };
const AXES = resolveSimScoring({ model: "axes" }, null, REFERENCE_SCENARIO.settings);

afterEach(() => resetOptimumCache());

describe("ответ сценария, оцененный сервером", () => {
  it("по осям: маршрут, оптимум и оси считает сервер, балл — их произведение", () => {
    const { answer, consistent } = gradedSimAnswer(question, playRun("success"), AXES);
    expect(consistent).toBe(true);
    const run = answer as SimResult;
    expect(run).toMatchObject({ route: { id: "toolbar" }, optimum: 8.5, axes: { efficiency: 0.9 } });
    expect(scoreAnswer({ type: "simulation", correct: {}, answer: run as never, scoring: AXES }).ratio).toBe(0.9);
  });

  it("присланные оси отбрасываются: путь с клавиатуры ниже порога — 0", () => {
    const forged = { ...playRun("keyboard"), axes: { result: 1, efficiency: 1, accuracy: 1, time: 1 } };
    const run = gradedSimAnswer(question, forged, AXES).answer as SimResult;
    expect(run.axes).toMatchObject({ result: 0 });
    expect(scoreAnswer({ type: "simulation", correct: {}, answer: run as never, scoring: AXES }).ratio).toBe(0);
  });

  it("штрафами: осей нет, маршрут и оптимум есть", () => {
    const run = gradedSimAnswer(question, playRun("menu"), resolveSimScoring(null, null)).answer as SimResult;
    expect(run.axes).toBeUndefined();
    expect(run).toMatchObject({ route: { id: "menu" }, optimum: 8.5 });
  });

  it("П4б: суд цели решает тест, а не присланный `judged`", () => {
    const posted = playRun("success");
    // A forged «not judged» does not turn a graded run into an observed one.
    const forged = gradedSimAnswer(question, { ...posted, judged: false }, AXES);
    expect(forged.answer).toMatchObject({ outcome: "success", judged: true });
    expect(forged.consistent).toBe(true);
    // The test uses the scenario as a simulation: the same protocol replays without a verdict, no axes.
    const simulation = resolveSimScoring({ model: "axes", graded: false }, null, REFERENCE_SCENARIO.settings);
    const observed = gradedSimAnswer(question, posted, simulation);
    expect(observed.answer).toMatchObject({ judged: false });
    expect((observed.answer as SimResult).axes).toBeUndefined();
    expect(observed.consistent).toBe(false);
  });

  it("П4б: переопределение критичности проверки из оценки вопроса — сервер судит с ним", () => {
    const strict = resolveSimScoring(null, { checks: { "check-4": { critical: true } } });
    const run = gradedSimAnswer(question, playRun("partial"), strict);
    expect(run.answer).toMatchObject({ outcome: "fail" });
  });

  it("вопрос без сценария — присланный ответ без изменений", () => {
    const posted = playRun("success");
    expect(gradedSimAnswer({ id: "x", dataJson: {} }, posted, AXES)).toEqual({ answer: posted, consistent: true });
  });
});
