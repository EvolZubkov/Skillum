/**
 * @module tests/helpers/sim-runs
 * @description Played runs of the reference scenario (`docs/specs/sim-scenario/example`, the full
 * example with menus and focus since stage Э6), produced by the REAL engine (`createRun` + clicks on
 * zones, keys), one per outcome, plus the successful runs from the keyboard only and through the menu
 * «Файл» (PLAN_sim_e6_model.md, task 11).
 *
 * A hand-made `SimResult` is not a run: the web `/finish` replays the protocol (`shared/sim/replay`)
 * and grades what the protocol leads to, so a forged object would be graded differently on the two
 * hosts — through the test's fault, not theirs.
 */
import { createRun, type SimRun } from "@shared/sim/engine";
import type { Scenario, SimResult } from "@shared/sim/contract";
import { exampleFull } from "./sim-example";
import { clickZone } from "./sim-drive";

/** The reference scenario the runs are played on. */
export const REFERENCE_SCENARIO: Scenario = exampleFull();

/** The outcomes a passage can ask for; `keyboard` and `menu` are successes walked another way. */
export type SimRunKind = "success" | "partial" | "fail" | "exited" | "timeout" | "keyboard" | "menu";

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

/** Press Tab until focus is on the target. */
function tabTo(run: SimRun, target: string): void {
  for (let i = 0; i < 20 && run.focused() !== target; i += 1) run.key("Tab");
  if (run.focused() !== target) throw new Error(`sim-runs: Tab never reached ${target}`);
}

/** The card filled from the keyboard and saved by Enter (focus.initial is the number field). */
function cardByKeyboard(run: SimRun, tick: () => void): void {
  run.commitField("num", "ВХ-1183");
  run.key("Tab");
  run.commitField("topic", "Запрос коммерческого предложения");
  run.key("Tab");
  run.key("ArrowDown");
  tabTo(run, "zone:form-corr");
  run.key("Enter");
  tabTo(run, "zone:dir-row-2");
  run.key("Space");
  tabTo(run, "zone:dir-choose");
  run.key("Enter");
  run.key("Enter");
  tick();
  run.key("Enter");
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
  else if (kind === "keyboard") {
    run.key("Tab");
    run.key("Enter");
    tick();
    tabTo(run, "zone:list-create");
    run.key("Enter");
    cardByKeyboard(run, tick);
  } else if (kind === "menu") {
    clickZone(run, "home-inbox");
    tick();
    run.key("Alt+A", "ф");
    run.key("Enter");
    cardByKeyboard(run, tick);
  } else {
    clickZone(run, "home-inbox");
    tick();
    if (kind === "exited") run.exit();
    else run.timeout();
  }
  const result = run.result();
  const expected = kind === "keyboard" || kind === "menu" ? "success" : kind;
  if (result.outcome !== expected) throw new Error(`sim-runs: asked for ${kind}, the run gave ${result.outcome}`);
  return result;
}
