/**
 * @module features/sim-editor/run/record
 * @description «Записать маршрут» (stage Э8, PLAN_sim_e8_map.md, task 5; card 11.6; decisions 57, 59, 62, Э8-9): the
 * protocol of the author's run turned into the steps that become milestones of the route.
 *
 * Every accepted action is a step: a zone, a key binding, a menu item, a committed field value. A miss is not one
 * (decision 57); opening and closing a menu level are steps of the run, not milestones (decision 62); a refused action
 * is not accepted; the action that failed the run is left out (owner, 2026-12-22).
 *
 * The run of a recording plays the device WITHOUT its routes: otherwise the arrows of the routes already there could
 * fail the run while the author lays a new way.
 */
import type { Scenario, SimEvent, Variant } from "@shared/sim/contract";
import type { ValidationIssue } from "@shared/sim/validate";
import type { RecordedStep } from "../document/route-edit";

/**
 * The scenario a recording plays: the device's routes taken away, so no route can foul the run.
 *
 * @param s - The scenario.
 * @param device - The device recorded on.
 * @returns The scenario to play.
 */
export function recordingScenario(s: Scenario, device: string): Scenario {
  return { ...s, variants: s.variants.map((v) => (v.id === device ? { ...v, routes: [] } : v)) };
}

/** Why a recording cannot start: the device has nothing to play. */
export const RECORD_NO_SCENES = "В устройстве нет сцен";
/** Why a recording cannot start: an error outside the routes breaks the run itself. */
export const RECORD_FIX_ERRORS = "Исправьте ошибки, чтобы записать маршрут";

/**
 * Why a recording of a route cannot start, or `null` when it can (owner, 2026-12-22, finding 2 of the Э8 acceptance).
 *
 * Only what breaks the run itself blocks it: a device without scenes, an error outside the routes. An error of a
 * route — of the recorded one or of another — does not: the recording plays the device without its routes
 * ({@link recordingScenario}), and recording is how a broken route gets laid anew.
 *
 * @param s - The scenario.
 * @param issues - The problems the checks found in it.
 * @param device - The device recorded on.
 * @returns The reason, worded for the disabled button, or `null`.
 */
export function recordBlocker(s: Scenario, issues: readonly ValidationIssue[], device: string): string | null {
  const v = s.variants.find((x) => x.id === device);
  if (!v || v.scenes.length === 0) return RECORD_NO_SCENES;
  return issues.some((x) => x.level === "error" && x.where.kind !== "route") ? RECORD_FIX_ERRORS : null;
}

/**
 * The steps of a recording, in the order they were done.
 *
 * @param events - The protocol of the run.
 * @param v - The device played.
 * @returns The steps.
 */
export function recordedSteps(events: readonly SimEvent[], v: Variant): RecordedStep[] {
  const out: RecordedStep[] = [];
  for (const e of events) {
    if (e.type === "action") {
      if (e.step === "foul" || e.error !== undefined) continue;
      if (e.menu !== undefined) {
        out.push({ scene: e.scene, on: { menu: e.menu, item: e.id } });
        continue;
      }
      const scene = v.scenes.find((x) => x.id === e.scene);
      if (scene?.zones?.some((z) => z.id === e.id)) out.push({ scene: e.scene, on: { zone: e.id } });
      else if (scene?.keys?.some((k) => k.id === e.id)) out.push({ scene: e.scene, on: { key: e.id } });
    } else if (e.type === "value") {
      // A value typed again replaces the earlier one: the field is one milestone, at its last commit.
      const at = out.findIndex((x) => x.scene === e.scene && typeof x.on === "object" && "field" in x.on && x.on.field === e.field);
      if (at >= 0) out.splice(at, 1);
      out.push({ scene: e.scene, on: { field: e.field } });
    }
  }
  return out;
}
