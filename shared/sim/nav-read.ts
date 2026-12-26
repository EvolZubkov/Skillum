/**
 * @module shared/sim/nav-read
 *
 * Step П6 (PLAN_sim_trace_analytics.md, П6-13; analytics-screens.md, card 2.14): the focus path of a run in its replay —
 * the fields and zones the participant went through on the current scene, numbered in the order of their first visit,
 * and the moves between them by the keyboard: Tab and Shift+Tab, the arrow keys.
 *
 * The path is read from the protocol only — its focus steps carry the key and the target, its committed values the
 * field — so a replay by the protocol shows it too. It starts again on every entry into a scene: the numbers go anew.
 *
 * Pure and framework-free.
 */
import type { Scene, SimEvent } from "./contract";
import { boundsOf } from "./geometry";

/** A visited target: `field:<id>`, `zone:<id>`, `console:<id>`. */
export interface FocusVisit {
  target: string;
  /** The order of its first visit on the scene, from 1. */
  n: number;
}

/** A move of focus by the keyboard. */
export interface FocusMove {
  from: string;
  to: string;
  via: "tab" | "arrows";
}

/** The focus path on the current scene up to a moment. */
export interface FocusPath {
  /** The scene; `null` — before the first one. */
  scene: string | null;
  visits: FocusVisit[];
  moves: FocusMove[];
  /** The key of the last focus step, when it is the current event: «Tab», «Shift+Tab», «ArrowDown». */
  key: string | null;
}

/** The kind of a focus key. */
function viaOf(key: string): FocusMove["via"] | null {
  if (key === "Tab" || key === "Shift+Tab") return "tab";
  if (key.startsWith("Arrow")) return "arrows";
  return null;
}

/**
 * The focus path up to an event of the protocol.
 *
 * @param events The protocol.
 * @param upto The last event included; `-1` — none yet.
 * @param start The start scene of the device played: a protocol without `enter` begins there.
 */
export function focusPathAt(events: readonly SimEvent[], upto: number, start: string): FocusPath {
  let scene: string | null = events.some((e) => e.type === "enter") ? null : start;
  let visits: FocusVisit[] = [];
  let moves: FocusMove[] = [];
  let current: string | null = null;
  let key: string | null = null;
  const visit = (target: string) => {
    if (!visits.some((v) => v.target === target)) visits.push({ target, n: visits.length + 1 });
  };
  for (let i = 0; i <= upto && i < events.length; i += 1) {
    const e = events[i];
    key = null;
    if (e.type === "enter") {
      scene = e.scene;
      visits = [];
      moves = [];
      current = null;
      continue;
    }
    if (e.type === "focus" && e.target) {
      const via = viaOf(e.key);
      if (via && current !== null && current !== e.target) moves.push({ from: current, to: e.target, via });
      visit(e.target);
      current = e.target;
      key = e.key;
      continue;
    }
    if (e.type === "value") {
      const target = `field:${e.field}`;
      visit(target);
      current = target;
    }
  }
  return { scene, visits, moves, key };
}

/**
 * Where a focus target stands on a scene, in scene pixels; `null` — not on it.
 *
 * @param scene The scene.
 * @param target `field:<id>`, `zone:<id>` or `console:<id>`.
 */
export function focusTargetBox(scene: Scene, target: string): { x: number; y: number; w: number; h: number } | null {
  const [kind, id] = [target.slice(0, target.indexOf(":")), target.slice(target.indexOf(":") + 1)];
  if (kind === "zone") {
    const z = (scene.zones ?? []).find((x) => x.id === id);
    return z ? boundsOf(z) : null;
  }
  if (kind === "field") {
    const f = (scene.fields ?? []).find((x) => x.field === id);
    return f && f.x !== undefined && f.y !== undefined && f.w !== undefined && f.h !== undefined ? { x: f.x, y: f.y, w: f.w, h: f.h } : null;
  }
  if (kind === "console") {
    const c = (scene.consoles ?? []).find((x) => x.console === id);
    return c ? { x: c.x, y: c.y, w: c.w, h: c.h } : null;
  }
  return null;
}
