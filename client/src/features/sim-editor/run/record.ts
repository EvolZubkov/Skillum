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
 *
 * The protocol of a recording marks its rows by the same rule (finding 8 of the Э8 acceptance, card 11.6): «веха N» on
 * the row that becomes the N-th milestone, «шаг» on the opening and closing of a menu and on a field value typed again
 * later. An ordinary run of a device with one route marks the rows of the milestones of that route it passed, in the
 * order of the route (card 19.50).
 */
import type { Scenario, SimEvent, Variant } from "@shared/sim/contract";
import { sameOn } from "@shared/sim/routes";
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

/** A step of a recording with the index of the protocol event it comes from. */
interface IndexedStep extends RecordedStep {
  index: number;
}

/**
 * The steps of a recording with their events, in the order they become milestones.
 *
 * @param events - The protocol of the run.
 * @param v - The device played.
 * @returns The steps.
 */
function indexedSteps(events: readonly SimEvent[], v: Variant): IndexedStep[] {
  const out: IndexedStep[] = [];
  events.forEach((e, index) => {
    if (e.type === "action") {
      if (e.step === "foul" || e.error !== undefined) return;
      if (e.menu !== undefined) {
        out.push({ scene: e.scene, on: { menu: e.menu, item: e.id }, index });
        return;
      }
      const scene = v.scenes.find((x) => x.id === e.scene);
      if (scene?.zones?.some((z) => z.id === e.id)) out.push({ scene: e.scene, on: { zone: e.id }, index });
      else if (scene?.keys?.some((k) => k.id === e.id)) out.push({ scene: e.scene, on: { key: e.id }, index });
    } else if (e.type === "value") {
      // A value typed again replaces the earlier one: the field is one milestone, at its last commit.
      const at = out.findIndex((x) => x.scene === e.scene && typeof x.on === "object" && "field" in x.on && x.on.field === e.field);
      if (at >= 0) out.splice(at, 1);
      out.push({ scene: e.scene, on: { field: e.field }, index });
    }
  });
  return out;
}

/**
 * The steps of a recording, in the order they were done.
 *
 * @param events - The protocol of the run.
 * @param v - The device played.
 * @returns The steps.
 */
export function recordedSteps(events: readonly SimEvent[], v: Variant): RecordedStep[] {
  return indexedSteps(events, v).map(({ scene, on }) => ({ scene, on }));
}

/** The mark of a protocol row of a recording. */
export interface RecordTag {
  text: string;
  tone: "accent" | "neutral";
}

/**
 * The marks of the protocol rows of a recording (card 11.6): «веха N» on the event of the N-th milestone, «шаг» on the
 * opening and closing of a menu and on a field value replaced by a later one. Other rows keep their own marks.
 *
 * @param events - The protocol of the run, one row per event.
 * @param v - The device played.
 * @returns The marks by event index.
 */
export function recordTags(events: readonly SimEvent[], v: Variant): Map<number, RecordTag> {
  const tags = new Map<number, RecordTag>();
  events.forEach((e, i) => {
    if (e.type === "menu" || e.type === "value") tags.set(i, { text: "шаг", tone: "neutral" });
  });
  indexedSteps(events, v).forEach((st, n) => tags.set(st.index, { text: `веха ${n + 1}`, tone: "accent" }));
  return tags;
}

/** The milestones of a route a run passed (card 19.50): «веха N» by event, how many of how many, all in order. */
export interface RouteMarks {
  tags: Map<number, RecordTag>;
  passed: number;
  total: number;
}

/**
 * The milestones of the one route of a scenario a run passed, in the order of the route (card 19.50, the run of a draft
 * made of a recording): each accepted step of the run that is the next milestone gets «веха N». A step that matches no
 * next milestone passes none; the milestones are walked in order, as «Записанный проход» lays them.
 *
 * @param events - The protocol of the run.
 * @param v - The device played.
 * @returns The marks, or null when the device has not exactly one route.
 */
export function routeMarks(events: readonly SimEvent[], v: Variant): RouteMarks | null {
  const routes = v.routes ?? [];
  if (routes.length !== 1) return null;
  const ms = routes[0].milestones;
  const tags = new Map<number, RecordTag>();
  let next = 0;
  for (const st of indexedSteps(events, v)) {
    const m = ms[next];
    if (!m) break;
    if ((m.scene === undefined || m.scene === st.scene) && sameOn(m.on, st.on)) {
      next += 1;
      tags.set(st.index, { text: `веха ${next}`, tone: "accent" });
    }
  }
  return { tags, passed: next, total: ms.length };
}
