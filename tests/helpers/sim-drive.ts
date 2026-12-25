/**
 * @module tests/helpers/sim-drive
 * @description Driving a scenario run in tests by names instead of coordinates: a manual clock,
 * a click at the middle of a zone, and the walks of the reference example's routes (Э1 cut).
 */
import { createRun, type RunOptions, type SimRun } from "@shared/sim/engine";
import { boundsOf } from "@shared/sim/geometry";
import type { Scenario } from "@shared/sim/contract";

/** A clock the test moves by hand. */
export interface Clock {
  now: () => number;
  advance(ms: number): void;
}

/** A manual clock starting at 1000 ms. */
export function manualClock(): Clock {
  let at = 1000;
  return { now: () => at, advance: (ms) => { at += ms; } };
}

/** A run with a manual clock; `options` — the test's decisions of step П4б (`judged`, `checks`). */
export function startRun(s: Scenario, options: Omit<RunOptions, "now"> = {}): { run: SimRun; clock: Clock } {
  const clock = manualClock();
  return { run: createRun(s, { ...options, now: clock.now }), clock };
}

/** Click the middle of a zone of the current scene. */
export function clickZone(run: SimRun, id: string, kind: "click" | "dblclick" | "rightclick" = "click") {
  const z = (run.scene().zones ?? []).find((x) => x.id === id);
  if (!z) throw new Error(`no zone ${id} on scene ${run.scene().id}`);
  const b = boundsOf(z);
  return run.click(b.x + b.w / 2, b.y + b.h / 2, kind);
}

/** From the start to the card by the button «+ Создать». */
export function toCardByButton(run: SimRun): void {
  clickZone(run, "home-inbox");
  clickZone(run, "list-create");
}

/** Fill the card correctly, the correspondent from the directory. */
export function fillCard(run: SimRun): void {
  run.commitField("num", "ВХ-1183");
  run.commitField("topic", "Запрос коммерческого предложения");
  clickZone(run, "form-corr");
  clickZone(run, "dir-row-2");
  clickZone(run, "dir-choose");
  run.commitField("exec", "petrova");
}

/** Save and confirm the registration. */
export function saveAndConfirm(run: SimRun): void {
  clickZone(run, "form-save-close");
  clickZone(run, "confirm-ok");
}
