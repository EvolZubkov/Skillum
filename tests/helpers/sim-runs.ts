/**
 * @module tests/helpers/sim-runs
 * @description Played runs of the reference scenario (`docs/specs/sim-scenario/example`, the cut of
 * stage Э1), produced by the REAL engine (`createRun` + clicks on zones), one per outcome.
 *
 * A hand-made `SimResult` is not a run: the web `/finish` replays the protocol (`shared/sim/replay`)
 * and grades what the protocol leads to, so a forged object would be graded differently on the two
 * hosts — through the test's fault, not theirs.
 */
import { createRun, type SimRun } from "@shared/sim/engine";
import type { Scenario, SimResult } from "@shared/sim/contract";
import { exampleE1 } from "./sim-example";
import { clickZone } from "./sim-drive";

/** The reference scenario the runs are played on. */
export const REFERENCE_SCENARIO: Scenario = exampleE1();

/** The outcomes a passage can ask for. */
export type SimRunKind = "success" | "partial" | "fail" | "exited" | "timeout";

/**
 * The route «Кнопка «Создать»» of the scenario. `topic` is a NON-critical goal check (a wrong value
 * gives `partial`), `num` a critical one (a wrong value gives `fail`).
 */
function mainPath(run: SimRun, values: { num: string; topic: string }, tick: () => void) {
  clickZone(run, "home-inbox");
  tick();
  clickZone(run, "list-create");
  clickZone(run, "form-corr");
  clickZone(run, "dir-row-2");
  clickZone(run, "dir-choose");
  run.commitField("num", values.num);
  run.commitField("topic", values.topic);
  run.commitField("exec", "petrova");
  clickZone(run, "form-save-close");
  tick();
  clickZone(run, "confirm-ok");
}

/** A finished run of `kind`, deterministic: the clock is the test's. */
export function playRun(kind: SimRunKind, scenario: Scenario = REFERENCE_SCENARIO): SimResult {
  let now = 1000;
  const tick = () => {
    now += 5000;
  };
  const run = createRun(scenario, { now: () => now });
  const right = { num: "ВХ-1183", topic: "Запрос коммерческого предложения" };
  if (kind === "success") mainPath(run, right, tick);
  else if (kind === "partial") mainPath(run, { ...right, topic: "Не та тема" }, tick);
  else if (kind === "fail") mainPath(run, { ...right, num: "1183" }, tick);
  else {
    clickZone(run, "home-inbox");
    tick();
    if (kind === "exited") run.exit();
    else run.timeout();
  }
  const result = run.result();
  if (result.outcome !== kind) throw new Error(`sim-runs: asked for ${kind}, the run gave ${result.outcome}`);
  return result;
}
