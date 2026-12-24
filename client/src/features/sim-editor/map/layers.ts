/**
 * @module features/sim-editor/map/layers
 * @description The route layers of the map (cards 10.12, 10.13): which routes the map draws — the route selected in
 * the tree alone, else every route the layers menu does not hide — and what a check box of that menu hides after it.
 * Pure functions, shared by the toolbar, the map and the second level of a scene.
 */

/**
 * The routes the map draws: the route selected in the tree alone, else every route the layers do not hide.
 *
 * @param routes - The routes of the device.
 * @param single - The route selected in the tree.
 * @param off - The routes the layers hide.
 * @returns The routes shown.
 */
export function shownRoutes<R extends { id: string }>(routes: R[], single: string | null, off: string[]): R[] {
  const one = single ? routes.filter((r) => r.id === single) : [];
  return one.length ? one : routes.filter((r) => !off.includes(r.id));
}

/**
 * A check box of the layers menu: what the layers hide after it. The menu shows what the map draws, so with a route
 * selected in the tree the check boxes start from that route alone. «Все» shows every route, or hides them all when
 * every one is shown.
 *
 * @param routes - The routes of the device.
 * @param single - The route selected in the tree.
 * @param off - The routes the layers hide.
 * @param id - The route of the check box; `null` — «Все».
 * @returns The routes hidden now.
 */
export function toggleLayer(routes: { id: string }[], single: string | null, off: string[], id: string | null): string[] {
  const shown = new Set(shownRoutes(routes, single, off).map((r) => r.id));
  if (id === null) return shown.size === routes.length ? routes.map((r) => r.id) : [];
  if (shown.has(id)) shown.delete(id); else shown.add(id);
  return routes.filter((r) => !shown.has(r.id)).map((r) => r.id);
}
