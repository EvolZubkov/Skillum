/**
 * @module tests/sim-test-decides-unchanged
 * @description Step П4б «Оценка сценария решается тестом» (PLAN_sim_test_decides.md, task 1): the baseline of
 * behaviour, taken on the code BEFORE the step and kept in `__snapshots__/sim-test-decides-baseline.json`.
 *
 * П4б moves the decision «is this run graded» from the scenario file (`kind`) to the test. Stored files keep their
 * `kind` and must keep their behaviour (П4б-3, П4б-16): a stored control file is graded as before, a stored research
 * file is observed as before. This test plays both kinds through every way a run can end and records what a host
 * shows or counts from it:
 *
 * - the engine result (without `startedAt`, the wall clock of the run);
 * - the graded result and the share of the price on the web (the full result) and in the package (the compact cell
 *   the package keeps — mirrored here from `compact` of `server/scorm/template/app/render/simulation.js`), under the
 *   penalties model and under the axes model with the threshold of the scenario;
 * - whether the question counts as measurement-only (`isMeasurementOnly`);
 * - the rules window and the rows of the result window (`gradeView`) with and without details.
 *
 * Three differences are expected after П4б and are removed before comparing: the new `judged` field of the result,
 * the operations a research run now records (they are facts of the run, П4б-5), and the line about «Я закончил» the
 * rules of a run that is not graded now carry (П4б-7, wireframe 3.8 of sim-scenario-learner.html). Anything else
 * that moves is a regression. The snapshot is written once on the unchanged code; it must not be rewritten during
 * the step.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, SimResult } from "@shared/sim/contract";
import { bakeOptimum, gradeSimRun, simulationScore, type SimScoringInput } from "@shared/sim/grade";
import { gradeView } from "@shared/sim/grade-view";
import { resolveSimScoring, type ResolvedSimScoring } from "@shared/sim/scoring";
import { simRules } from "@shared/sim/cover";

/** П4б-7: the rules line a run that is not graded gains; absent from the baseline taken before the step. */
const DECLARE_LINE = "Когда закончите, нажмите «Я закончил» на панели.";
const withoutDeclare = (items: string[]) => items.filter((line) => line !== DECLARE_LINE);
import { playable } from "@shared/sim/variant";
import { isMeasurementOnly } from "@shared/questions/question-type";
import {
  playResearchRun,
  playRun,
  REFERENCE_SCENARIO,
  researchScenario,
  type ResearchRunKind,
  type SimRunKind,
} from "./helpers/sim-runs";

const CONTROL: Scenario = REFERENCE_SCENARIO;
const RESEARCH: Scenario = researchScenario();

/** The two models a test grades by; the axes model with the threshold the scenario sets. */
const scorings = (s: Scenario): Record<string, ResolvedSimScoring & SimScoringInput> => ({
  penalties: resolveSimScoring(null, null, s.settings),
  axes: resolveSimScoring({ model: "axes" }, null, s.settings),
});

/** The compact cell the package keeps of a run: what its grading reads (mirror of `compact` in simulation.js). */
function compact(result: SimResult): Record<string, unknown> {
  const c = (result.counts ?? {}) as Record<string, number | undefined>;
  const out: Record<string, unknown> = {
    outcome: result.outcome,
    goal: result.goal ? { share: result.goal.share } : null,
    counts: {
      misses: c.misses || 0,
      blocked: c.blocked || 0,
      wrongValues: c.wrongValues || 0,
      detours: c.detours || 0,
      traps: c.traps || 0,
      hints: c.hints || 0,
    },
    durationMs: result.durationMs || 0,
  };
  if (result.axes) out.axes = result.axes;
  if (result.route) out.route = { id: result.route.id, title: result.route.title };
  return out;
}

/** The result as compared: without the wall clock and without what П4б adds on purpose. */
function normalized(result: SimResult, research: boolean): Record<string, unknown> {
  const { startedAt: _clock, ...rest } = result as SimResult & { judged?: unknown };
  delete (rest as { judged?: unknown }).judged;
  if (research) delete (rest as { operations?: unknown }).operations;
  return rest;
}

/** Everything a host shows or counts from one run of one scenario. */
function fingerprint(scenario: Scenario, result: SimResult, research: boolean): Record<string, unknown> {
  const play = playable(scenario, result.device);
  const optimum = bakeOptimum(scenario);
  const byModel: Record<string, unknown> = {};
  for (const [name, scoring] of Object.entries(scorings(scenario))) {
    const graded = gradeSimRun(scenario, result, scoring, optimum);
    byModel[name] = {
      graded: normalized(graded, research),
      webShare: simulationScore(graded, scoring),
      packageShare: simulationScore(compact(graded), scoring),
      view: gradeView(play, graded, scoring, optimum[play.deviceId] ?? null, true),
      viewBrief: gradeView(play, graded, scoring, optimum[play.deviceId] ?? null, false),
    };
  }
  return { result: normalized(result, research), byModel };
}

/** What does not depend on a run: whether the question is graded, and the rules window. */
function staticPart(scenario: Scenario): Record<string, unknown> {
  const rules: Record<string, unknown> = {};
  for (const [name, scoring] of Object.entries(scorings(scenario))) {
    rules[name] = withoutDeclare(simRules(scenario, scoring.penalties, scoring).items);
    rules[`${name}-recorded`] = withoutDeclare(simRules(scenario, scoring.penalties, scoring, { recorded: true }).items);
  }
  return {
    measurementOnly: isMeasurementOnly({ type: "simulation", dataJson: { scenario } }),
    rules,
  };
}

/** The whole baseline, in a stable key order. */
function baseline(): Record<string, unknown> {
  const controlRuns: SimRunKind[] = ["success", "partial", "fail", "exited", "timeout", "keyboard", "menu"];
  const researchRuns: ResearchRunKind[] = ["finale", "finale-wrong", "trap", "declared", "exited", "timeout"];
  const control: Record<string, unknown> = {};
  for (const kind of controlRuns) control[kind] = fingerprint(CONTROL, playRun(kind, CONTROL), false);
  control.trap = fingerprint(CONTROL, playResearchRun("trap", CONTROL), false);
  const research: Record<string, unknown> = {};
  for (const kind of researchRuns) research[kind] = fingerprint(RESEARCH, playResearchRun(kind, RESEARCH), true);
  return {
    control: { ...staticPart(CONTROL), runs: control },
    research: { ...staticPart(RESEARCH), runs: research },
  };
}

describe("П4б: хранимые сценарии с kind ведут себя, как до шага", () => {
  it("прогоны, доли веба и пакета, правила и окна совпадают с эталоном", async () => {
    await expect(`${JSON.stringify(baseline(), null, 2)}\n`).toMatchFileSnapshot("./__snapshots__/sim-test-decides-baseline.json");
  });
});
