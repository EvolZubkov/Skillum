/**
 * @module shared/sim/compact
 *
 * «Сценарий в ИС», step П4в (П4в-7): what the compact cell of a run in `cmi.suspend_data` keeps beyond the
 * grade, so that the results of the package after a reload print the same card as the web.
 *
 * The cell (`TBRunState`, PRD-36 budget) has room for numbers, not for names: an id of a route or of a
 * device is longer than the whole cell. So the run's facts travel as POSITIONS in the scenario the package
 * baked, and the names are taken back from it:
 *
 * - `device` — the index of the device played in `scenario.variants`;
 * - `route` — the index of the route recognised in that device's `routes`, plus one; 0 — none;
 * - `finale` — the index of the finale reached in {@link finaleList}, plus one; 0 — none.
 *
 * The cost of the run is a number and travels as it is (`run.cost`), so it is not here.
 *
 * Pure — no DOM, no Node. The package reaches it through `TBTemplate`.
 */
import type { SimResult } from "./contract";
import type { ScenarioInput } from "./upgrade";
import { playable, type PlayableScenario } from "./variant";

/** The positions of a run's facts in the baked scenario. */
export interface SimCompactFacts {
  /** Index of the device in `scenario.variants`. */
  device?: number;
  /** Index of the route in the device's `routes`, plus one; 0 — none. */
  route?: number;
  /** Index of the finale in {@link finaleList}, plus one; 0 — none. */
  finale?: number;
}

/** One finale a run can reach: its name and whether it is the target one. */
export interface FinaleEntry {
  title: string;
  target: boolean;
}

/** The variants of a scenario, or `[]` when it is a device view or unreadable. */
function variantsOf(scenario: ScenarioInput | PlayableScenario): Array<{ id: string }> {
  const variants = (scenario as { variants?: unknown }).variants;
  return Array.isArray(variants) ? (variants as Array<{ id: string }>) : [];
}

/**
 * Every finale a device view can reach, in the order they are written: each distinct pair of a name and
 * the target mark of a `finish` effect, wherever the effect sits — an action, a branch, a menu, a console.
 *
 * @param play The device view.
 */
export function finaleList(play: PlayableScenario): FinaleEntry[] {
  const out: FinaleEntry[] = [];
  const seen = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const rec = node as Record<string, unknown>;
    const finish = rec.finish;
    if (typeof finish === "object" && finish !== null) {
      const f = finish as { finale?: unknown; target?: unknown };
      const title = typeof f.finale === "string" ? f.finale : "";
      const target = f.target === true;
      const key = `${target ? 1 : 0}|${title}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ title, target });
      }
    }
    for (const key of Object.keys(rec)) if (key !== "finish") walk(rec[key]);
  };
  walk(play.scenes);
  walk(play.menus);
  walk(play.consoles);
  walk(play.stages);
  return out;
}

/**
 * The positions of a finished run's facts in its scenario — what the package writes into the cell.
 *
 * @param scenario The scenario of the question, as baked.
 * @param run The finished run: its device, route and finale.
 * @returns `null` when the scenario cannot be read.
 */
export function simCompactFacts(
  scenario: ScenarioInput | PlayableScenario | null | undefined,
  run: Pick<SimResult, "device" | "route" | "finale">,
): SimCompactFacts | null {
  if (!scenario) return null;
  let play: PlayableScenario;
  try {
    play = playable(scenario, run.device);
  } catch {
    return null;
  }
  const facts: SimCompactFacts = {};
  const device = variantsOf(scenario).findIndex((v) => v.id === play.deviceId);
  if (device > 0) facts.device = device;
  const route = run.route ? play.routes.findIndex((r) => r.id === run.route!.id) : -1;
  facts.route = route + 1;
  const finale = run.finale
    ? finaleList(play).findIndex((f) => f.title === run.finale!.title && f.target === run.finale!.target)
    : -1;
  facts.finale = finale + 1;
  return facts;
}

/**
 * Take a run read back from the cell and put its names back from the scenario: the device id, the route
 * and the finale. A run that already carries them (the web, the run of the current session) is returned as
 * it is, and so is a run without facts (a cell written before step П4в).
 *
 * @param scenario The scenario of the question, as baked.
 * @param run The run, possibly with `facts`.
 */
export function restoreCompactRun<T extends Partial<SimResult> & { facts?: SimCompactFacts }>(
  scenario: ScenarioInput | PlayableScenario | null | undefined,
  run: T,
): T {
  const facts = run.facts;
  if (!facts || !scenario) return run;
  const out: T = { ...run };
  const variants = variantsOf(scenario);
  if (out.device === undefined && typeof facts.device === "number" && variants[facts.device]) {
    out.device = variants[facts.device].id;
  }
  let play: PlayableScenario;
  try {
    play = playable(scenario, out.device);
  } catch {
    return out;
  }
  if (out.route === undefined && typeof facts.route === "number") {
    const route = facts.route > 0 ? play.routes[facts.route - 1] : undefined;
    out.route = route ? { id: route.id, title: route.title } : null;
  }
  if (out.finale === undefined && typeof facts.finale === "number") {
    const finale = facts.finale > 0 ? finaleList(play)[facts.finale - 1] : undefined;
    out.finale = finale ? { scene: "", title: finale.title, target: finale.target } : null;
  }
  return out;
}
