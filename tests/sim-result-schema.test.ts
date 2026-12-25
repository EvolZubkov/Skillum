/**
 * @module tests/sim-result-schema
 * @description Step П4 (PLAN_sim_axes_scoring.md, task 4): `result.schema.json` describes the fields grading
 * writes into a run result — `route`, `optimum` and the four `axes` — and a graded run of the reference example
 * fits it, by both models. A result graded before П4 (without the fields) fits too.
 */
import { describe, it, expect } from "vitest";
import { checkSchema, type SchemaDoc } from "@shared/sim/schema-check";
import { gradeSimRun } from "@shared/sim/grade";
import { resolveSimScoring } from "@shared/sim/scoring";
import schema from "../docs/specs/sim-scenario/result.schema.json";
import { playRun, REFERENCE_SCENARIO } from "./helpers/sim-runs";

const S = REFERENCE_SCENARIO;
const check = (value: unknown) => checkSchema(value, schema as SchemaDoc);

describe("схема результата и оценка по осям", () => {
  it("прогон до П4, штрафами и по осям — по схеме", () => {
    const run = playRun("success");
    expect(check(run)).toEqual([]);
    expect(check(gradeSimRun(S, run, resolveSimScoring(null, null)))).toEqual([]);
    const graded = gradeSimRun(S, playRun("partial"), resolveSimScoring({ model: "axes" }, null, S.settings));
    expect(graded.axes).toBeDefined();
    expect(check(graded)).toEqual([]);
  });

  it("ось вне [0; 1], неполные оси и маршрут без названия — ошибки схемы", () => {
    const graded = gradeSimRun(S, playRun("success"), resolveSimScoring({ model: "axes" }, null, S.settings));
    expect(check({ ...graded, axes: { ...graded.axes, efficiency: 1.2 } })).not.toEqual([]);
    expect(check({ ...graded, axes: { result: 1 } })).not.toEqual([]);
    expect(check({ ...graded, route: { id: "toolbar" } })).not.toEqual([]);
    expect(check({ ...graded, optimum: -1 })).not.toEqual([]);
  });
});
