/**
 * @module features/sim-editor/map/map-layout
 * @description Where the cards of the map stand (stage Э8, PLAN_sim_e8_map.md, decision Э8-3; card 10.5; owner
 * remark 2026-10-17 «как схема процесса»): the main path is one row left to right from the start scene, loops — the
 * scenes leading back into it — stand above it, branches below it, scenes nothing leads to — in the last row.
 *
 * The main path is the shortest way by the reactions «Перейти» from the start to the nearest scene that finishes the
 * run; without such a scene — to the farthest scene reached. The places are computed from the scenario every time and
 * never stored: the format does not change, and the map is there as soon as the screenshots are loaded.
 *
 * Pure and framework-free.
 */
import type { Reactions, Scenario, Scene, Variant } from "@shared/sim/contract";
import { itemReactionSets, menuDefs, placeMenus } from "@shared/sim/menus";
import { sceneTargets } from "../document/route-edit";

/** A place of a card on the grid of the map. */
export interface GridPlace {
  col: number;
  row: number;
}

/** The layout of a device's map. */
export interface MapLayout {
  places: Map<string, GridPlace>;
  cols: number;
  rows: number;
  /** The scenes of the main path in order. */
  main: string[];
}

/**
 * Do reactions finish the run?
 *
 * @param r - The reactions.
 * @returns Whether some branch or «Иначе» holds «Завершить прогон».
 */
function finishes(r: Reactions | undefined): boolean {
  if (!r) return false;
  return [...(r.branches ?? []).flatMap((b) => b.effects), ...(r.otherwise ?? [])].some((e) => "finish" in e);
}

/**
 * Does something on the scene finish the run: entering it, a zone, a key, a field commit or a menu item (the corner
 * mark «конец» of a card, decision 87)?
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @returns Whether it does.
 */
export function sceneFinishes(s: Scenario, scene: Scene): boolean {
  if (finishes(scene.onEnter)) return true;
  if ((scene.zones ?? []).some((z) => finishes(z)) || (scene.keys ?? []).some((k) => finishes(k))) return true;
  if ((scene.fields ?? []).some((f) => finishes(f.onCommit))) return true;
  const defs = menuDefs(s.menus);
  return (scene.menus ?? []).some((place) => placeMenus(defs, place)
    .some((id) => defs.get(id)!.items.some((item) => itemReactionSets(place, item).some((x) => finishes(x.reactions)))));
}

/**
 * The layout of a device's map.
 *
 * @param s - The scenario.
 * @param v - The device.
 * @returns The places of the cards.
 */
export function layoutMap(s: Scenario, v: Variant): MapLayout {
  const ids = v.scenes.map((x) => x.id);
  const known = new Set(ids);
  const next = new Map(v.scenes.map((x) => [x.id, sceneTargets(s, x).filter((t) => known.has(t))]));
  const start = known.has(v.start) ? v.start : ids[0];
  const places = new Map<string, GridPlace>();
  if (start === undefined) return { places, cols: 0, rows: 0, main: [] };

  // Breadth first from the start: the distance and the parent of every scene reached.
  const parent = new Map<string, string | null>([[start, null]]);
  const order: string[] = [start];
  for (let i = 0; i < order.length; i += 1) {
    for (const t of next.get(order[i]) ?? []) {
      if (parent.has(t)) continue;
      parent.set(t, order[i]);
      order.push(t);
    }
  }
  const finishing = order.find((id) => sceneFinishes(s, v.scenes.find((x) => x.id === id)!));
  const end = finishing ?? order[order.length - 1];
  const main: string[] = [];
  for (let at: string | null | undefined = end; at; at = parent.get(at)) main.unshift(at);
  main.forEach((id, col) => places.set(id, { col, row: 0 }));
  const onMain = new Set(main);

  const taken = new Set(main.map((_, col) => `${col}:0`));
  const put = (id: string, col: number, dir: 1 | -1) => {
    let row = dir;
    while (taken.has(`${col}:${row}`)) row += dir;
    taken.add(`${col}:${row}`);
    places.set(id, { col, row });
  };
  for (const id of order) {
    if (places.has(id)) continue;
    const from = places.get(parent.get(id) ?? "") ?? { col: 0, row: 0 };
    // A loop leads back into the main path and stands above it; a branch goes away below it.
    const loop = (next.get(id) ?? []).some((t) => onMain.has(t));
    put(id, from.col + 1, loop ? -1 : 1);
  }
  let low = 0;
  let high = 0;
  for (const p of places.values()) { low = Math.min(low, p.row); high = Math.max(high, p.row); }
  // Scenes nothing leads to: the last row, in the order of the scenes.
  let col = 0;
  for (const id of ids) {
    if (places.has(id)) continue;
    places.set(id, { col, row: high + 1 });
    col += 1;
  }
  if ([...places.values()].some((p) => p.row > high)) high += 1;
  let cols = 0;
  for (const [id, p] of places) {
    places.set(id, { col: p.col, row: p.row - low });
    cols = Math.max(cols, p.col + 1);
  }
  return { places, cols, rows: high - low + 1, main };
}
