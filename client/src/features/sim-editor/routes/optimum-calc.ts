/**
 * @module features/sim-editor/routes/optimum-calc
 * @description The numbers of the routes of one device for the editor window (cards 10.1, 10.3, 11.4; decision Э7-8):
 * the cost `C(r)` of every route, its action count and walk, and the best path to the goal — the cheapest route. The
 * search is `routeCost` / `optimumOf` of `shared/sim`; this module only shapes the answer so that it can cross the
 * boundary of the Web Worker as plain data.
 */
import type { Scenario } from "@shared/sim/contract";
import { MAX_STATES, optimumOf, type PathStep } from "@shared/sim/optimum";
import { playable } from "@shared/sim/variant";

/** One route in the answer. */
export interface RouteNumbers {
  route: string;
  /** «found» — walked; «none» — the goal cannot be reached through its milestones; «limit» — the search gave up. */
  status: "found" | "none" | "limit";
  cost?: number;
  /** Moves of the walk. */
  actions?: number;
  /** Scenes the walk enters, in order. */
  scenes?: string[];
  /** The moves of the walk: «Сцены маршрута» names by them how the walk leaves a scene. */
  steps?: PathStep[];
}

/** The numbers of a device's routes. */
export interface DeviceOptimum {
  device: string;
  routes: RouteNumbers[];
  /** The best path: the cheapest route walked; `null` — none. */
  best: { route: string; cost: number; actions: number; scenes: string[] } | null;
}

/**
 * Computes the numbers of a device's routes.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param maxStates - The state limit of each search.
 * @returns The numbers.
 */
export function deviceOptimum(s: Scenario, device: string, maxStates: number = MAX_STATES): DeviceOptimum {
  const play = playable(s, device);
  const opt = optimumOf(play, { maxStates });
  return {
    device,
    routes: opt.routes.map(({ route, search }) => (search.status === "found"
      ? { route, status: "found", cost: search.cost, actions: search.steps.length, scenes: search.scenes, steps: search.steps }
      : { route, status: search.status })),
    best: opt.best ? { route: opt.best.route, cost: opt.best.cost, actions: opt.best.steps.length, scenes: opt.best.scenes } : null,
  };
}
