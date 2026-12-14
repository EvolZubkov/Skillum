/**
 * @module shared/sim/optimum
 *
 * The cost of a declared route `C(r)` and the optimum `C*` efficiency is measured against
 * (`docs/specs/sim-scenario/v2-design.md`, subsections 2.1, 2.2 and 2.3; decisions 82 and 86).
 *
 * `C*` is the smallest `C(r)` among the routes of a device: the system does not know every way
 * through the scenes, so it chooses from what the author declared. No routes — no optimum.
 *
 * `C(r)` is the cheapest walk from the start to the device finale that passes every milestone of
 * the route in the order its arrows allow and ends with every goal check passed (a research
 * scenario — at a target finale). The search is Dijkstra over run STATES: the scene, the
 * visibility of elements, zones and field places, the values of fields, the operations marked and
 * where the route stands (`stepRoute` of `./routes` — the very function the live recogniser
 * uses, so the search and the run cannot disagree). So conditions of branches are honoured
 * («Сохранить» saves only with filled fields), and so are the route's traps and arrows: a move
 * that springs one or breaks one is not a move of the walk. Assumptions:
 * - a keyboard text field is filled correctly by one commit (its cost): the search does not know
 *   the text, it marks the field «typed», which passes every check on it; a field filled by
 *   effects gets only the values effects write;
 * - a check box commits its other state, a choice — each of its other options; a commit that is a
 *   fault («Неверный ввод — сбой») is never a move;
 * - a refused action and a miss are never moves; a «Провал» reaction is a dead end;
 * - a delayed reaction happens at once, without an action and without cost.
 *
 * The search stops after {@link MAX_STATES} expanded states and says so: `C(r)` is then unknown,
 * not guessed, and the route takes no part in choosing the optimum.
 *
 * Pure and framework-free.
 */
import type { Condition, Effect, EventRef, FieldDef, FieldValue, KeyBinding, Reactions, Route, Scene, Zone } from "./contract";
import { atomsOf, fieldsOf, holds, isCorrect, type Commit, type ConditionState } from "./conditions";
import { actionCost, fieldCost } from "./costs";
import { routeStart, stepRoute, type RouteState } from "./routes";
import type { PlayableScenario } from "./variant";

/** Most states a search expands before giving up (subsection 2.2). */
export const MAX_STATES = 100_000;

/** Prefix of a step that commits a field: `field:<id>`. */
export const FIELD_STEP = "field:";

/** The committed value of a «typed» text field: not blank, and `typed` makes it pass every check. */
const TYPED = "\u0000typed";

/** One move of a walk: an action of a scene, or `field:<id>` — committing that field. */
export interface PathStep {
  scene: string;
  action: string;
  /** How: `pointer` / `keyboard` for actions, `type` / `paste` for text fields. */
  via?: "pointer" | "keyboard" | "type" | "paste";
  /** The committed value of a check box or a choice; a text field is «typed» and has none. */
  value?: FieldValue;
}

/** What a search found. */
export type PathSearch =
  | { status: "found"; cost: number; steps: PathStep[]; scenes: string[] }
  | { status: "none" }
  | { status: "limit" };

/** Options of a search. */
export interface PathOptions {
  /** Most states to expand; default {@link MAX_STATES}. */
  maxStates?: number;
}

/** `C(r)` of one route. */
export interface RouteCost {
  route: string;
  search: PathSearch;
}

/** The optimum of a device: every `C(r)` and the cheapest route. */
export interface Optimum {
  routes: RouteCost[];
  /** The cheapest route; `null` — no routes, or none could be walked. */
  best: { route: string; cost: number; steps: PathStep[]; scenes: string[] } | null;
}

/** A search state. Mutable while a move is applied to its copy. */
interface State {
  scene: string;
  /** Element visibility by id; zones and field places by `<scene>/<target>` — as the engine keeps it. */
  visible: Map<string, boolean>;
  values: Map<string, FieldValue>;
  /** Keyboard text fields holding a correct value the search «typed». */
  typed: Set<string>;
  /** Operations marked (only those some condition reads). */
  done: Set<string>;
  route: RouteState;
}

/** How applying a move ended. */
type Verdict = "target" | "dead" | null;

/** A binary min-heap; equal costs leave in insertion order, so results are deterministic. */
class Heap<T> {
  private items: { cost: number; seq: number; value: T }[] = [];
  private seq = 0;

  get size(): number {
    return this.items.length;
  }

  push(cost: number, value: T): void {
    const items = this.items;
    items.push({ cost, seq: this.seq++, value });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      [items[i], items[parent]] = [items[parent], items[i]];
      i = parent;
    }
  }

  pop(): { cost: number; value: T } | undefined {
    const items = this.items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && this.less(l, m)) m = l;
        if (r < items.length && this.less(r, m)) m = r;
        if (m === i) break;
        [items[i], items[m]] = [items[m], items[i]];
        i = m;
      }
    }
    return { cost: top.cost, value: top.value };
  }

  private less(a: number, b: number): boolean {
    const x = this.items[a];
    const y = this.items[b];
    return x.cost < y.cost || (x.cost === y.cost && x.seq < y.seq);
  }
}

const byKey = <V>(m: Map<string, V>): [string, V][] => [...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * The identity of a state: two states with one key behave alike from here on.
 *
 * @param s The state.
 * @param ordering Milestones some arrow leaves from: only when the last passed one is of them does
 *   the order of the past matter (`blockedBy` of `./routes` reads the last milestone for arrows).
 */
function keyOf(s: State, ordering: Set<string>): string {
  const vis = byKey(s.visible).map(([k, v]) => `${k}=${v ? 1 : 0}`).join(",");
  const val = byKey(s.values).map(([k, v]) => `${k}=${encodeURIComponent(JSON.stringify(v))}`).join(",");
  const r = s.route;
  const last = r.passed[r.passed.length - 1];
  // The visit matters by two facts: did anything pass on it (an `in:` arrow) and is it closed (`out:`).
  const route = [
    [...r.passed].sort().join(","),
    last !== undefined && ordering.has(last) ? last : "",
    r.visit.passed.length ? 1 : 0,
    r.visit.closed ? 1 : 0,
  ].join(";");
  return `${s.scene}|${vis}|${val}|${[...s.typed].sort().join(",")}|${[...s.done].sort().join(",")}|${route}`;
}

const clone = (s: State): State => ({
  scene: s.scene,
  visible: new Map(s.visible),
  values: new Map(s.values),
  typed: new Set(s.typed),
  done: new Set(s.done),
  route: s.route,
});

/** What the device ever reads: only these parts of a run enter the search state. */
interface Reads {
  operations: Set<string>;
  /** Fields read by a condition, a milestone, a trap or a commit reaction. */
  fields: Set<string>;
  /** Visibility targets read by a condition or gating a zone or a field place. */
  visibility: Set<string>;
}

/**
 * Collect what the device reads. A part nobody reads cannot change what happens next, so keeping
 * it in the state would only multiply equal states (a shown-and-hidden error message, a check box
 * no check looks at).
 */
function readsOf(play: PlayableScenario): Reads {
  const out: Reads = { operations: new Set(), fields: new Set(), visibility: new Set() };
  const visit = (when: Condition | undefined) => {
    if (when === undefined) return;
    for (const a of atomsOf(when)) {
      if ("operation" in a) out.operations.add(a.operation);
      else if ("visible" in a) out.visibility.add(a.visible);
      else if ("hidden" in a) out.visibility.add(a.hidden);
    }
    for (const f of fieldsOf(when)) out.fields.add(f);
  };
  const onField = (on: EventRef) => { if (typeof on === "object" && "field" in on) out.fields.add(on.field); };
  const reactions = (r: Reactions | undefined) => { for (const b of r?.branches ?? []) visit(b.when as Condition | undefined); };
  for (const c of play.goal?.checks ?? []) visit(c.when);
  for (const sc of play.scenes) {
    reactions(sc.onEnter);
    for (const z of sc.zones ?? []) {
      reactions(z);
      out.visibility.add(`zone:${z.id}`);
      if (z.element !== undefined) out.visibility.add(z.element);
    }
    for (const k of sc.keys ?? []) reactions(k);
    for (const p of sc.fields ?? []) {
      reactions(p.onCommit);
      if (p.onCommit) out.fields.add(p.field);
      out.visibility.add(`field:${p.field}`);
      if (p.element !== undefined) out.visibility.add(p.element);
    }
  }
  for (const r of play.routes) {
    for (const m of r.milestones) { visit(m.when as Condition | undefined); onField(m.on); }
    for (const t of r.traps ?? []) { visit(t.when as Condition | undefined); onField(t.on); }
  }
  return out;
}

/** Can the event of a milestone happen at all in this stage: its scene has it? Menus come in Э6. */
function possible(play: PlayableScenario, on: EventRef, sceneId: string | undefined): boolean {
  const sc = play.scenes.find((x) => x.id === sceneId);
  if (!sc) return false;
  if (on === "enter") return true;
  if ("zone" in on) return (sc.zones ?? []).some((z) => z.id === on.zone && z.copyText === undefined);
  if ("key" in on) return (sc.keys ?? []).some((k) => k.id === on.key);
  if ("field" in on) return (sc.fields ?? []).some((p) => p.field === on.field && p.editable !== false);
  return false;
}

/** The cheapest single move of the device: the A* estimate counts one per milestone still ahead. */
function cheapestMove(play: PlayableScenario): number {
  const costs = play.settings.costs;
  let min = fieldCost(costs);
  for (const sc of play.scenes) {
    for (const z of sc.zones ?? []) min = Math.min(min, actionCost(z, costs, "pointer"));
    for (const k of sc.keys ?? []) min = Math.min(min, actionCost(k, costs, "keyboard"));
  }
  return min;
}

/**
 * `C(r)`: the cheapest walk of a route from the start to the finale with every goal check passed.
 *
 * @param play The scenario as one device plays it.
 * @param route A route of that device.
 * @param options The state limit.
 * @returns The walk, «none» when the route cannot reach the finale, «limit» when the search gave up.
 */
export function routeCost(play: PlayableScenario, route: Route, options: PathOptions = {}): PathSearch {
  const scenes = new Map(play.scenes.map((s) => [s.id, s]));
  const defs = new Map<string, FieldDef>(play.fields.map((f) => [f.id, f]));
  const costs = play.settings.costs;
  const limit = options.maxStates ?? MAX_STATES;
  const reads = readsOf(play);
  if (!route.milestones.every((m) => possible(play, m.on, m.scene))) return { status: "none" };
  // A* estimate: every milestone still ahead, except a scene entry, takes an action of its own
  // (one event counts one milestone), so it is never more than what is left — the search stays exact.
  const unit = cheapestMove(play);
  const ordering = new Set((route.links ?? []).map((l) => l.from).filter((id) => !id.includes(":")));
  const actionMilestones = route.milestones.filter((m) => m.on !== "enter").map((m) => m.id);
  const estimate = (s: State) => unit * actionMilestones.filter((id) => !s.route.passed.includes(id)).length;

  const hiddenAtFirst = (scene: Scene | undefined, target: string): boolean => {
    if (!scene) return false;
    if (target.startsWith("zone:")) return (scene.zones ?? []).find((z) => z.id === target.slice(5))?.hidden === true;
    if (target.startsWith("field:")) return (scene.fields ?? []).find((p) => p.field === target.slice(6))?.hidden === true;
    return (scene.elements ?? []).find((e) => e.id === target)?.hidden === true;
  };
  const perScene = (target: string) => target.startsWith("zone:") || target.startsWith("field:");
  const isVisible = (s: State, target: string): boolean => {
    const own = s.visible.get(perScene(target) ? `${s.scene}/${target}` : target);
    return own ?? !hiddenAtFirst(scenes.get(s.scene), target);
  };
  const setVisible = (s: State, target: string, on: boolean) => {
    if (!reads.visibility.has(target)) return;
    s.visible.set(perScene(target) ? `${s.scene}/${target}` : target, on);
  };
  const isActive = (s: State, z: Zone) => isVisible(s, `zone:${z.id}`) && (z.element === undefined || isVisible(s, z.element));

  const cond = (s: State, commit?: Commit): ConditionState => ({
    value: (f) => s.values.get(f),
    visible: (t) => isVisible(s, t),
    done: (op) => s.done.has(op),
    commit,
    typed: (f) => s.typed.has(f),
  });

  /** The effects of the first branch that holds; `null` — refused (only `otherwise` would run). */
  const choose = (r: Reactions | undefined, s: State, commit?: Commit): Effect[] | null => {
    if (!r) return [];
    const branches = r.branches ?? [];
    const st = cond(s, commit);
    for (const b of branches) if (b.when === undefined || holds(b.when, st)) return b.effects;
    if (branches.length === 0 && r.otherwise === undefined) return [];
    return null;
  };

  /** One event for the route; `false` — the route dropped out (a trap or an arrow). */
  const observe = (s: State, on: EventRef, via?: string, commit?: Commit): boolean => {
    const r = stepRoute(route, s.route, { scene: s.scene, on, via, state: cond(s, commit) }, defs);
    s.route = r.state;
    return r.kind !== "out";
  };

  /** The finale: every milestone passed, and every goal check (research — a target finale). */
  const finale = (s: State, target: boolean | undefined): Verdict => {
    if (!route.milestones.every((m) => s.route.passed.includes(m.id))) return "dead";
    if (play.kind === "research") return target === true ? "target" : "dead";
    const st = cond(s);
    return (play.goal?.checks ?? []).every((c) => holds(c.when, st)) ? "target" : "dead";
  };

  /** Run effects like the engine, delays at once; answers how the walk ended, if it did. */
  const apply = (effects: Effect[], s: State): Verdict => {
    for (const e of effects) {
      if ("goto" in e) {
        const v = enter(s, e.goto);
        if (v) return v;
      } else if ("show" in e) setVisible(s, e.show, true);
      else if ("hide" in e) setVisible(s, e.hide, false);
      else if ("toggle" in e) setVisible(s, e.toggle, !isVisible(s, e.toggle));
      else if ("set" in e) {
        s.values.set(e.set, e.value);
        s.typed.delete(e.set);
      } else if ("clear" in e) {
        if (defs.get(e.clear)?.kind === "check") s.values.set(e.clear, false);
        else s.values.delete(e.clear);
        s.typed.delete(e.clear);
      } else if ("operation" in e) {
        if (reads.operations.has(e.operation)) s.done.add(e.operation);
      } else if ("finish" in e) return finale(s, e.finish.target);
      else if ("fail" in e) return "dead";
    }
    return null;
  };

  /** Enter a scene: the route sees the entry, then the scene's `onEnter` runs. */
  const enter = (s: State, id: string): Verdict => {
    const scene = scenes.get(id);
    if (!scene) return "dead";
    s.scene = id;
    if (!observe(s, "enter")) return "dead";
    const effects = choose(scene.onEnter, s);
    return effects ? apply(effects, s) : null;
  };

  // The start: the run enters its first scene.
  const initial: State = {
    scene: play.start,
    visible: new Map(),
    values: new Map(),
    typed: new Set(),
    done: new Set(),
    route: routeStart(play.start),
  };
  for (const f of play.fields) {
    if (f.initial !== undefined) initial.values.set(f.id, f.initial);
    else if (f.kind === "check") initial.values.set(f.id, false);
  }
  const startVerdict = enter(initial, play.start);
  if (startVerdict === "target") return { status: "found", cost: 0, steps: [], scenes: [play.start] };
  if (startVerdict === "dead") return { status: "none" };

  const best = new Map<string, number>();
  const parent = new Map<string, { prev: string; step: PathStep; scene: string } | null>();
  const targets = new Set<string>();
  const heap = new Heap<{ key: string; state: State; cost: number }>();
  const startKey = keyOf(initial, ordering);
  best.set(startKey, 0);
  parent.set(startKey, null);
  heap.push(estimate(initial), { key: startKey, state: initial, cost: 0 });
  let expanded = 0;

  const relax = (from: string, cost: number, step: PathStep, next: State, verdict: Verdict): void => {
    if (verdict === "dead") return;
    const key = verdict === "target" ? `target|${keyOf(next, ordering)}` : keyOf(next, ordering);
    const known = best.get(key);
    if (known !== undefined && known <= cost) return;
    best.set(key, cost);
    parent.set(key, { prev: from, step, scene: next.scene });
    if (verdict === "target") targets.add(key);
    heap.push(cost + (verdict === "target" ? 0 : estimate(next)), { key, state: next, cost });
  };

  while (heap.size > 0) {
    const { value } = heap.pop()!;
    const cost = best.get(value.key)!;
    if (value.cost > cost) continue;
    if (targets.has(value.key)) return { status: "found", cost, ...trace(value.key, parent, play.start) };
    if (++expanded > limit) return { status: "limit" };
    const state = value.state;
    const scene = scenes.get(state.scene);
    if (!scene) continue;

    // Actions: zones by pointer (a zone from the keyboard needs focus — stage Э6), key bindings.
    const actions: { a: Zone | KeyBinding; via: "pointer" | "keyboard" }[] = [
      ...(scene.zones ?? []).filter((z) => z.copyText === undefined && isActive(state, z)).map((a) => ({ a, via: "pointer" as const })),
      ...(scene.keys ?? []).map((a) => ({ a, via: "keyboard" as const })),
    ];
    for (const { a, via } of actions) {
      const effects = choose(a, state);
      if (!effects) continue;
      const next = clone(state);
      const on: EventRef = "keys" in a ? { key: a.id } : { zone: a.id };
      if (!observe(next, on, via)) continue;
      relax(value.key, cost + actionCost(a, costs, via), { scene: state.scene, action: a.id, via }, next, apply(effects, next));
    }

    // Field commits.
    for (const p of scene.fields ?? []) {
      const def = defs.get(p.field);
      if (!def || p.editable === false || !reads.fields.has(p.field)) continue;
      if (!isVisible(state, `field:${p.field}`) || (p.element !== undefined && !isVisible(state, p.element))) continue;
      const commits: { value: FieldValue | null; via?: "type" | "paste" }[] = [];
      if (def.kind === "text") {
        if (def.fill === "effect") continue;
        commits.push({ value: null, via: "type" });
        if (def.allowPaste) commits.push({ value: null, via: "paste" });
      } else if (def.kind === "check") {
        commits.push({ value: state.values.get(p.field) !== true });
      } else {
        for (const o of def.options ?? []) if (state.values.get(p.field) !== o.value) commits.push({ value: o.value });
      }
      for (const c of commits) {
        const next = clone(state);
        let commit: Commit;
        if (c.value === null) {
          next.values.delete(p.field);
          next.typed.add(p.field);
          commit = { field: p.field, value: TYPED, correct: def.correct === undefined ? null : true };
        } else {
          const correct = isCorrect(def, c.value);
          if (def.inputFault === true && correct === false) continue;
          next.values.set(p.field, c.value);
          next.typed.delete(p.field);
          commit = { field: p.field, value: c.value, correct };
        }
        if (!observe(next, { field: p.field }, c.via ?? "type", commit)) continue;
        const effects = choose(p.onCommit, next, commit);
        const verdict = effects ? apply(effects, next) : null;
        const step: PathStep = {
          scene: state.scene,
          action: `${FIELD_STEP}${p.field}`,
          ...(c.via ? { via: c.via } : {}),
          ...(c.value !== null ? { value: c.value } : {}),
        };
        relax(value.key, cost + fieldCost(costs), step, next, verdict);
      }
    }
  }
  return { status: "none" };
}

/**
 * The optimum of a device: `C(r)` of every route and the cheapest one (decision 82). Of two
 * equally cheap routes the one with the higher rating wins, then the one declared first.
 *
 * @param play The scenario as one device plays it.
 * @param options The state limit of each route.
 */
export function optimumOf(play: PlayableScenario, options: PathOptions = {}): Optimum {
  const routes = play.routes.map((r) => ({ route: r.id, search: routeCost(play, r, options) }));
  let best: Optimum["best"] = null;
  let bestRating = -Infinity;
  for (const [i, { route, search }] of routes.entries()) {
    if (search.status !== "found") continue;
    const rating = play.routes[i].rating;
    if (!best || search.cost < best.cost || (search.cost === best.cost && rating > bestRating)) {
      best = { route, cost: search.cost, steps: search.steps, scenes: search.scenes };
      bestRating = rating;
    }
  }
  return { routes, best };
}

/** Steps and visited scenes from the start to a target, read back through the parent links. */
function trace(
  key: string,
  parent: Map<string, { prev: string; step: PathStep; scene: string } | null>,
  start: string,
): { steps: PathStep[]; scenes: string[] } {
  const steps: PathStep[] = [];
  const entered: string[] = [];
  let at: string | undefined = key;
  while (at !== undefined) {
    const link = parent.get(at);
    if (!link) break;
    steps.push(link.step);
    entered.push(link.scene);
    at = link.prev;
  }
  steps.reverse();
  entered.reverse();
  const scenes = [start];
  for (const s of entered) if (scenes[scenes.length - 1] !== s) scenes.push(s);
  return { steps, scenes };
}
