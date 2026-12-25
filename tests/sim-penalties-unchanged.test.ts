/**
 * @module tests/sim-penalties-unchanged
 * @description Step П4 «Оценка по осям» (PLAN_sim_axes_scoring.md, task 1): tests whose scenarios are already
 * graded keep grading by penalties, to the digit. The golden `tests/fixtures/sim-penalties-golden.json` was
 * taken on the code BEFORE П4; every case is graded again now — without the `model` field and with an explicit
 * `model: "penalties"` on either level — and must give the same web share, the same package share and the same
 * compact `cmi.suspend_data` cell, byte for byte.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import type { Question } from "@shared/schema";
import { buildTestScoringContext } from "../server/services/effective-scoring";
import { simPenaltiesCases, type SimPenaltiesCase, type SimPenaltiesGrade } from "./helpers/sim-penalties-cases";
import { gradeSimPenaltiesCase } from "./helpers/sim-penalties-grade";

const GOLDEN = JSON.parse(
  readFileSync(resolve(process.cwd(), "tests/fixtures/sim-penalties-golden.json"), "utf8"),
) as Record<string, SimPenaltiesGrade>;

const CASES = simPenaltiesCases();

/** The same case with `model: "penalties"` written on the level that is present (the test level when none is). */
function withExplicitModel(c: SimPenaltiesCase): SimPenaltiesCase {
  const model = { model: "penalties" } as Record<string, unknown>;
  return c.questionLevel
    ? { ...c, questionLevel: { ...c.questionLevel, ...model } }
    : { ...c, testLevel: { ...(c.testLevel ?? {}), ...model } };
}

describe("оценка штрафами не изменилась (задача 1 П4)", () => {
  it("эталон покрывает каждый случай", () => {
    expect(Object.keys(GOLDEN).sort()).toEqual(CASES.map((c) => c.name).sort());
  });

  it.each(CASES.map((c) => [c.name, c] as const))("%s — без поля model", (name, c) => {
    expect(gradeSimPenaltiesCase(c)).toEqual(GOLDEN[name]);
  });

  it.each(CASES.map((c) => [c.name, c] as const))("%s — с model: penalties", (name, c) => {
    expect(gradeSimPenaltiesCase(withExplicitModel(c))).toEqual(GOLDEN[name]);
  });

  it("тест без настроек сценариев разрешается в модель штрафами", () => {
    const question = { id: "q", topicId: "t", type: "simulation", contentHash: null } as unknown as Question;
    const ctx = buildTestScoringContext({ defaultQuestionPoints: null, simScoringJson: null }, [], []);
    expect(ctx.resolve(question).scoring).toMatchObject({ kind: "simulation", model: "penalties" });
  });
});
