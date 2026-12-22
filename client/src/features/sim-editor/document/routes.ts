/**
 * @module features/sim-editor/document/routes
 * @description Edit commands on the routes of a device (step Р2; cards 3.16, 10.1 – 10.3, 10.27; decisions 103, 113,
 * Э7-1). A route is a declared way to the goal with the author's rating; until the map of stage Э8 a new route stays
 * empty, and routes of a loaded archive or copied from another device are edited as a whole: renamed, rated,
 * duplicated, moved in the list, deleted. Every command is a pure function that returns a new document, or `null` when
 * it does not apply.
 */
import type { Route, Scenario, Variant } from "@shared/sim/contract";
import { maxSerial, suffixedId } from "./ids";
import { numberedTitle } from "./stages";

/** The name base of a new route: «Маршрут 4». */
export const NEW_ROUTE_TITLE = "Маршрут";

/** What the summary of a route edits (card 10.3). */
export interface RoutePatch {
  title?: string;
  /** In (0; 1]. */
  rating?: number;
}

/**
 * Every route id of the scenario: ids are unique over every device.
 *
 * @param s - The scenario.
 * @returns The ids.
 */
function routeIds(s: Scenario): Set<string> {
  return new Set(s.variants.flatMap((v) => (v.routes ?? []).map((r) => r.id)));
}

/**
 * Applies a change to the routes of one device.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param fn - Builds the new list; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
export function withRoutes(s: Scenario, device: string, fn: (routes: Route[], v: Variant) => Route[] | null): Scenario | null {
  const i = s.variants.findIndex((v) => v.id === device);
  if (i < 0) return null;
  const next = fn(s.variants[i].routes ?? [], s.variants[i]);
  if (!next) return null;
  const variants = s.variants.slice();
  variants[i] = { ...variants[i], routes: next };
  return { ...s, variants };
}

/**
 * Is a rating a share in (0; 1]?
 *
 * @param n - The value.
 * @returns Whether it is.
 */
export function isRating(n: number): boolean {
  return Number.isFinite(n) && n > 0 && n <= 1;
}

/**
 * Adds an empty route «Маршрут N» with rating 1 at the end of a device's routes (card 10.2).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @returns The new scenario and the route id, or `null` for an unknown device.
 */
export function addRoute(s: Scenario, device: string): { scenario: Scenario; id: string } | null {
  const ids = routeIds(s);
  const id = `route-${maxSerial(ids, "route-") + 1}`;
  const titles = new Set(s.variants.find((v) => v.id === device)?.routes?.map((r) => r.title) ?? []);
  // «Маршрут 4» for the fourth route: the number follows the list, as in the wireframe.
  let n = (s.variants.find((v) => v.id === device)?.routes?.length ?? 0) + 1;
  while (titles.has(`${NEW_ROUTE_TITLE} ${n}`)) n += 1;
  const route: Route = { id, title: `${NEW_ROUTE_TITLE} ${n}`, rating: 1, milestones: [], links: [], traps: [] };
  const scenario = withRoutes(s, device, (list) => [...list, route]);
  return scenario ? { scenario, id } : null;
}

/**
 * Changes the name or the rating of a route (card 10.3). An empty name and a rating outside (0; 1] are refused.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param patch - The change.
 * @returns The new scenario or `null`.
 */
export function setRouteProps(s: Scenario, device: string, route: string, patch: RoutePatch): Scenario | null {
  if (patch.title !== undefined && !patch.title.trim()) return null;
  if (patch.rating !== undefined && !isRating(patch.rating)) return null;
  return withRoutes(s, device, (list) => {
    const i = list.findIndex((r) => r.id === route);
    if (i < 0) return null;
    const next = { ...list[i], ...(patch.title !== undefined ? { title: patch.title.trim() } : {}), ...(patch.rating !== undefined ? { rating: patch.rating } : {}) };
    if (next.title === list[i].title && next.rating === list[i].rating) return null;
    const out = list.slice();
    out[i] = next;
    return out;
  });
}

/**
 * Duplicates a route right after it, with its milestones, arrows and traps (card 3.16): a new id, the name with a
 * number.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @returns The new scenario and the copy's id, or `null`.
 */
export function duplicateRoute(s: Scenario, device: string, route: string): { scenario: Scenario; id: string } | null {
  const id = suffixedId(route, routeIds(s));
  const scenario = withRoutes(s, device, (list) => {
    const i = list.findIndex((r) => r.id === route);
    if (i < 0) return null;
    const copy: Route = { ...structuredClone(list[i]), id, title: numberedTitle(list[i].title, new Set(list.map((r) => r.title))) };
    const out = list.slice();
    out.splice(i + 1, 0, copy);
    return out;
  });
  return scenario ? { scenario, id } : null;
}

/**
 * Moves a route one place up or down in its device's list (card 3.16). The order does not change the score.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param dir - `-1` up, `1` down.
 * @returns The new scenario or `null` at the ends.
 */
export function moveRoute(s: Scenario, device: string, route: string, dir: -1 | 1): Scenario | null {
  return withRoutes(s, device, (list) => {
    const i = list.findIndex((r) => r.id === route);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return null;
    const out = list.slice();
    [out[i], out[j]] = [out[j], out[i]];
    return out;
  });
}

/**
 * Deletes a route (card 3.16).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @returns The new scenario or `null`.
 */
export function deleteRoute(s: Scenario, device: string, route: string): Scenario | null {
  return withRoutes(s, device, (list) => (list.some((r) => r.id === route) ? list.filter((r) => r.id !== route) : null));
}

/**
 * The scenes a route passes, in the order of its milestones, with how many milestones stand on each (card 10.3).
 *
 * @param r - The route.
 * @returns The scenes.
 */
export function routeScenes(r: Route): { scene: string; milestones: number }[] {
  const out: { scene: string; milestones: number }[] = [];
  for (const m of r.milestones) {
    if (m.scene === undefined) continue;
    const last = out[out.length - 1];
    if (last?.scene === m.scene) last.milestones += 1;
    else out.push({ scene: m.scene, milestones: 1 });
  }
  return out;
}
