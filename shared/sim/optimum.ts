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
 * the route in the order its arrows allow and ends with every goal check passed (a scenario
 * without a goal — at a target finale). The search is Dijkstra over run STATES: the scene, the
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
 * - a delayed reaction happens at once, without an action and without cost;
 * - focus is part of the state (stage Э6): Tab and Shift+Tab move it at the cost of a focus step,
 *   Enter or Space on a focused zone does it from the keyboard, Enter in a field does the default zone,
 *   Space and the arrows commit a check box or a choice at the `fieldKey` cost — so a mouse click and
 *   «Tab, Tab, Enter» are compared by themselves. The Tab presses are no moves of their own: a keyboard
 *   move carries the cheapest run of Tab or Shift+Tab to its object, and focus changes only with an
 *   action — otherwise every focus position of every state would be a state, and a route that cannot
 *   reach the finale would run into the state limit before the search knew it;
 * - so are the open menu levels: a bar item, a level item or a context menu opens by a click (a right
 *   click) or from the keyboard by its access key or Shift+F10; an item is done by a click or its
 *   access key; a scene-double closes by Esc and runs its `close`. Walking a menu with arrows is left
 *   out: with an access key it is never cheaper, and items without one are reached by the mouse;
 * - a console (stage К1, decision 130) counts only lines: a command available in the console's mode, or the answer
 *   to its open prompt, is one move at the `command` cost; ↑↓, Tab, Ctrl+C and the click into the window cost
 *   nothing and are no moves (cancelling a prompt is left out). The search does not know the text, so the atoms the
 *   participant settles by typing — a flag, an argument, the line, `matches`, `valid` and `blank` of an answer —
 *   take both truths, each set of them a move of its own (each atom by itself: two checks of one argument are not
 *   tied); a field written from the line — a capture, an answer, a `set` with `{{…}}` — is «typed». The mode and
 *   the open prompt of every console are part of the state; a line that does not parse or a command unavailable in
 *   the mode is never a move.
 * - scrolling (step 10, decision 7 of PLAN_sim_scroll.md): the position of every scrolling element that has zones in
 *   it is part of the state, as the engine keeps it — by element id for the whole run. A zone in a scrolling element
 *   is active only while it is seen in the frame. A scroll is one move straight to a position that shows a zone not
 *   seen now whole (`revealPos`, the nearest such position), at the cost of a series: `scroll` and half of it per
 *   screen of the distance. So the positions the search tries are a few per state, not every pixel, and a jump through
 *   a position on the way is never cheaper than the jump itself. A run of Tab scrolls every hidden zone it
 *   lands on into view for the price of one series (`tabScrollCost`), as in the engine.
 *
 * The search stops after {@link MAX_STATES} expanded states and says so: `C(r)` is then unknown,
 * not guessed, and the route takes no part in choosing the optimum.
 *
 * Pure and framework-free.
 */
import type {
  AskDef, Condition, ConditionAtom, ConsoleCommand, ConsoleDef, Effect, EventRef, FieldDef, FieldValue, KeyBinding, MenuPlace,
  Reactions, Route, Scene, Zone,
} from "./contract";
import { atomsOf, fieldsOf, holds, isCorrect, isTypedAtom, type Commit, type ConditionState } from "./conditions";
import { modeCommand, modeOf } from "./console/session";
import { actionCost, fieldCost, kindCost } from "./costs";
import { focusOrder, keyboardZone, nextFocus, nextOption } from "./focus";
import { isDouble, itemOf, itemReactions, levelOf, menuDefs, menuOnScene } from "./menus";
import { routeStart, sameOn, stepRoute, type RouteState } from "./routes";
import { shapeOf } from "./engine";
import { frameLength, isScrolling, maxScroll, panoramaOf, revealPos, scrollCost, sideOf, tabScrollCost, clampScroll, type ScrollingElement } from "./scroll";
import type { PlayableScenario } from "./variant";

/** Prefix of a step that scrolls an element: `scroll:<element>`, the position in `to`. */
export const SCROLL_STEP = "scroll:";

/** Most states a search expands before giving up (subsection 2.2). */
export const MAX_STATES = 100_000;

/** Prefix of a step that commits a field: `field:<id>`. */
export const FIELD_STEP = "field:";

/** Prefix of a step that runs a console line: `console:<console>/<command address>`. */
export const CONSOLE_STEP = "console:";

/** Prefix of a step that answers the open prompt of a console: `answer:<console>`. */
export const ANSWER_STEP = "answer:";

/** Most typed atoms one console move tries both truths of; the rest are taken as true. */
const MAX_FREE_ATOMS = 10;

/** The committed value of a «typed» text field: not blank, and `typed` makes it pass every check. */
const TYPED = "\u0000typed";

/**
 * One move of a walk: an action of a scene (a zone or key binding id), `field:<id>` — committing that
 * field, `menu:<menu>/<item>` — opening or doing a menu item, `focus:<key>` — a focus step,
 * `context:<menu>` — opening a context menu (`context:<menu>@<zone>` — at a row with reactions of its own), `close:<menu>` — closing a scene-double, `console:<console>/<command>` —
 * a console line, `answer:<console>` — the answer to its open prompt, `scroll:<element>` — a series of scrolling to `to`.
 */
export interface PathStep {
  scene: string;
  action: string;
  /** The position a scroll ends at, panorama pixels. */
  to?: number;
  /** How: `pointer` / `keyboard` for actions, `type` / `paste` / `key` for fields. */
  via?: "pointer" | "keyboard" | "type" | "paste" | "key";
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

/**
 * A search state. Its fields are replaced while a move is applied to its copy, but the maps and sets in them are
 * never changed in place: a copy shares them with its source, and a write puts a new collection (see {@link withKey}
 * and its neighbours). So a move copies only what it changes, and a collection is written out for the state key only
 * once ({@link PartIds}).
 */
interface State {
  scene: string;
  /** Element visibility by id; zones and field places by `<scene>/<target>` — as the engine keeps it. */
  visible: ReadonlyMap<string, boolean>;
  values: ReadonlyMap<string, FieldValue>;
  /** Keyboard text fields holding a correct value the search «typed». */
  typed: ReadonlySet<string>;
  /** Operations marked (only those some condition reads). */
  done: ReadonlySet<string>;
  route: RouteState;
  /** The focused object of the scene, `zone:<id>` / `field:<field>`. */
  focus: string | null;
  /**
   * The open menu: the place's index on the scene and the items whose levels are open; `row` — the zone of the row a
   * context menu of a scrolling element was opened at, when the row has reactions of its own; `null` — none.
   */
  menu: { place: number; levels: string[]; row?: string } | null;
  /** The mode of every console. */
  modes: ReadonlyMap<string, string>;
  /** The open prompt of a console, by console. */
  asks: ReadonlyMap<string, AskDef>;
  /** Scroll positions of the scrolling elements zones lie in, by element id; absent — the element's `start`. */
  scroll: ReadonlyMap<string, number>;
}

/** A stable number of a prompt description for state keys. */
const askIds = new WeakMap<AskDef, number>();
let askSeq = 0;
const askId = (a: AskDef): number => {
  let id = askIds.get(a);
  if (id === undefined) { id = (askSeq += 1); askIds.set(a, id); }
  return id;
};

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

/** The map with a key written; the same map when the value is there already. */
const withKey = <V>(m: ReadonlyMap<string, V>, key: string, value: V): ReadonlyMap<string, V> =>
  (m.has(key) && m.get(key) === value ? m : new Map(m).set(key, value));

/** The map without a key; the same map when it has none. */
const withoutKey = <V>(m: ReadonlyMap<string, V>, key: string): ReadonlyMap<string, V> => {
  if (!m.has(key)) return m;
  const out = new Map(m);
  out.delete(key);
  return out;
};

/** The set with an item; the same set when it is there already. */
const withItem = (set: ReadonlySet<string>, item: string): ReadonlySet<string> => (set.has(item) ? set : new Set(set).add(item));

/** The set without an item; the same set when it has none. */
const withoutItem = (set: ReadonlySet<string>, item: string): ReadonlySet<string> => {
  if (!set.has(item)) return set;
  const out = new Set(set);
  out.delete(item);
  return out;
};

/**
 * Numbers of the collections of a search for its state keys: equal contents — one number. A collection of a state
 * never changes, so its content is written out once; the key itself stays short, and comparing keys is cheap.
 */
class PartIds {
  private known = new WeakMap<object, number>();
  private byText = new Map<string, number>();

  /** The number of a collection; `write` — its content as a text. */
  of<T extends object>(part: T, write: (part: T) => string): number {
    let id = this.known.get(part);
    if (id === undefined) {
      const text = write(part);
      id = this.byText.get(text);
      if (id === undefined) {
        id = this.byText.size;
        this.byText.set(text, id);
      }
      this.known.set(part, id);
    }
    return id;
  }
}

const visibleText = (m: ReadonlyMap<string, boolean>) => byKey(m).map(([k, v]) => `${k}=${v ? 1 : 0}`).join(",");
const valuesText = (m: ReadonlyMap<string, FieldValue>) => byKey(m).map(([k, v]) => `${k}=${encodeURIComponent(JSON.stringify(v))}`).join(",");
const scrollText = (m: ReadonlyMap<string, number>) => byKey(m).map(([el, pos]) => `${el}=${pos}`).join(",");
const itemsText = (set: ReadonlySet<string>) => [...set].sort().join(",");

const byKey = <V>(m: ReadonlyMap<string, V>): [string, V][] => [...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * The identity of a state: two states with one key behave alike from here on.
 *
 * @param s The state.
 * @param ordering Milestones some arrow leaves from: only when the last passed one is of them does
 *   the order of the past matter (`blockedBy` of `./routes` reads the last milestone for arrows).
 * @param ids The numbers of the collections of this search.
 */
function keyOf(s: State, ordering: Set<string>, ids: PartIds): string {
  const vis = ids.of(s.visible, visibleText);
  const val = ids.of(s.values, valuesText);
  const r = s.route;
  const last = r.passed[r.passed.length - 1];
  // The visit matters by two facts: did anything pass on it (an `in:` arrow) and is it closed (`out:`).
  const route = [
    [...r.passed].sort().join(","),
    last !== undefined && ordering.has(last) ? last : "",
    r.visit.passed.length ? 1 : 0,
    r.visit.closed ? 1 : 0,
  ].join(";");
  const menu = s.menu ? `${s.menu.place}:${s.menu.levels.join("/")}${s.menu.row !== undefined ? `@${s.menu.row}` : ""}` : "";
  const consoles = byKey(s.modes).map(([c, m]) => {
    const ask = s.asks.get(c);
    return `${c}=${m}${ask ? `?${askId(ask)}` : ""}`;
  }).join(",");
  const scroll = ids.of(s.scroll, scrollText);
  return `${s.scene}|${vis}|${val}|${ids.of(s.typed, itemsText)}|${ids.of(s.done, itemsText)}|${route}|${s.focus ?? ""}|${menu}|${consoles}|${scroll}`;
}

const clone = (s: State): State => ({
  scene: s.scene,
  visible: s.visible,
  values: s.values,
  typed: s.typed,
  done: s.done,
  route: s.route,
  focus: s.focus,
  menu: s.menu ? { place: s.menu.place, levels: s.menu.levels.slice(), ...(s.menu.row !== undefined ? { row: s.menu.row } : {}) } : null,
  modes: s.modes,
  asks: s.asks,
  scroll: s.scroll,
});

/** What the device ever reads: only these parts of a run enter the search state. */
interface Reads {
  operations: Set<string>;
  /** Fields read by a condition, a milestone, a trap or a commit reaction. */
  fields: Set<string>;
  /** Visibility targets read by a condition or gating a zone or a field place. */
  visibility: Set<string>;
  /** Consoles whose mode a condition reads. */
  modes: Set<string>;
}

/**
 * Collect what the device reads. A part nobody reads cannot change what happens next, so keeping
 * it in the state would only multiply equal states (a shown-and-hidden error message, a check box
 * no check looks at).
 */
function readsOf(play: PlayableScenario, skipConsole?: string): Reads {
  const out: Reads = { operations: new Set(), fields: new Set(), visibility: new Set(), modes: new Set() };
  const visit = (when: Condition | undefined) => {
    if (when === undefined) return;
    for (const a of atomsOf(when)) {
      if ("operation" in a) out.operations.add(a.operation);
      else if ("visible" in a) out.visibility.add(a.visible);
      else if ("hidden" in a) out.visibility.add(a.hidden);
      else if ("mode" in a) out.modes.add(a.console);
    }
    for (const f of fieldsOf(when)) out.fields.add(f);
  };
  const onField = (on: EventRef) => { if (typeof on === "object" && "field" in on) out.fields.add(on.field); };
  // Prompts read their answer in their own branches: a prompt opened by any reaction is visited too.
  const asks = (effects: Effect[] | undefined) => { for (const e of effects ?? []) if ("ask" in e) reactions(e.ask); };
  function reactions(r: Reactions | undefined): void {
    for (const b of r?.branches ?? []) {
      visit(b.when as Condition | undefined);
      asks(b.effects);
    }
    asks(r?.otherwise);
  }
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
    for (const p of sc.consoles ?? []) {
      out.visibility.add(`console:${p.console}`);
      if (p.element !== undefined) out.visibility.add(p.element);
    }
  }
  for (const c of play.consoles) {
    if (c.id === skipConsole) continue;
    for (const m of c.modes) for (const e of m.commands ?? []) reactions(e);
    for (const e of c.everywhere ?? []) reactions(e);
  }
  for (const sc of play.scenes) {
    for (const place of sc.menus ?? []) {
      for (const r of Object.values(place.override ?? {})) reactions(r);
      for (const own of Object.values(place.rows ?? {})) for (const r of Object.values(own)) reactions(r);
      reactions(place.close);
    }
  }
  for (const m of play.menus) for (const i of m.items) reactions(i);
  for (const r of play.routes) {
    for (const m of r.milestones) { visit(m.when as Condition | undefined); onField(m.on); }
    for (const t of r.traps ?? []) { visit(t.when as Condition | undefined); onField(t.on); }
  }
  return out;
}

/**
 * Can a console change anything the route, the goal or the rest of the device reads? A console that cannot — no
 * milestone or trap of the route on it, no condition outside its own commands reading its mode, and no effect of its
 * commands writing what is read outside them, moving the scene or ending the run — is left out of the search with its
 * mode and prompt: its lines would only multiply equal states.
 */
function consoleMatters(play: PlayableScenario, route: Route, def: ConsoleDef): boolean {
  const onIt = (on: EventRef) => typeof on === "object" && "console" in on && on.console === def.id;
  if (route.milestones.some((m) => onIt(m.on)) || (route.traps ?? []).some((tr) => onIt(tr.on))) return true;
  const outside = readsOf(play, def.id);
  if (outside.modes.has(def.id)) return true;
  const writes = (effects: Effect[] | undefined): boolean => (effects ?? []).some((e) => {
    if ("goto" in e || "finish" in e || "fail" in e) return true;
    if ("operation" in e) return outside.operations.has(e.operation);
    if ("show" in e) return outside.visibility.has(e.show);
    if ("hide" in e) return outside.visibility.has(e.hide);
    if ("toggle" in e) return outside.visibility.has(e.toggle);
    if ("set" in e) return outside.fields.has(e.set);
    if ("clear" in e) return outside.fields.has(e.clear);
    if ("mode" in e) return e.console !== undefined && e.console !== def.id;
    if ("ask" in e) {
      if (e.console !== undefined && e.console !== def.id) return true;
      if (e.ask.field !== undefined && outside.fields.has(e.ask.field)) return true;
      return reacts(e.ask) || writes(e.ask.cancel);
    }
    return false;
  });
  const reacts = (r: Reactions): boolean => (r.branches ?? []).some((b) => writes(b.effects)) || writes(r.otherwise);
  const entries = [...def.modes.flatMap((m) => m.commands ?? []), ...(def.everywhere ?? [])];
  if (entries.some(reacts)) return true;
  return addressesOf(def).some(({ node }) => capturesOf(node).some((f) => outside.fields.has(f)));
}

/** Can the event of a milestone happen at all: its scene has it; a menu item without a scene — some scene? */
function possible(play: PlayableScenario, on: EventRef, sceneId: string | undefined): boolean {
  if (typeof on === "object" && "menu" in on) {
    const defs = menuDefs(play.menus);
    if (!itemOf(defs, on.menu, on.item)) return false;
    const where = sceneId === undefined ? play.scenes : play.scenes.filter((x) => x.id === sceneId);
    return where.some((sc) => menuOnScene(sc, defs, on.menu));
  }
  if (typeof on === "object" && "console" in on) {
    // A console command happens wherever the console stands; without a scene — on any scene with it.
    const where = sceneId === undefined ? play.scenes : play.scenes.filter((x) => x.id === sceneId);
    return where.some((sc) => (sc.consoles ?? []).some((p) => p.console === on.console && p.editable !== false));
  }
  const sc = play.scenes.find((x) => x.id === sceneId);
  if (!sc) return false;
  if (on === "enter") return true;
  if ("zone" in on) return (sc.zones ?? []).some((z) => z.id === on.zone && z.copyText === undefined);
  if ("key" in on) return (sc.keys ?? []).some((k) => k.id === on.key);
  return (sc.fields ?? []).some((p) => p.field === on.field && p.editable !== false);
}

/**
 * The cheapest single move of the device that may pass a milestone: the A* estimate counts one per
 * milestone still ahead. A focus step passes none and is left out; a key and a commit by key are in.
 */
function cheapestMove(play: PlayableScenario): number {
  const costs = play.settings.costs;
  let min = Math.min(fieldCost(costs), fieldCost(costs, true), kindCost("key", costs), kindCost("click", costs), kindCost("rightclick", costs));
  for (const sc of play.scenes) {
    for (const z of sc.zones ?? []) min = Math.min(min, actionCost(z, costs, "pointer"));
    for (const k of sc.keys ?? []) min = Math.min(min, actionCost(k, costs, "keyboard"));
  }
  if (play.consoles.length) min = Math.min(min, kindCost("command", costs));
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
  // Without focus every keyboard move is open at once: a superset of the real walks in a much smaller
  // space. When even it cannot reach the finale, neither can the route — said at once, without
  // exhausting the focus positions of every state; when it can, the real search is goal-directed.
  const loose = search(play, route, options, true);
  return loose.status === "found" ? search(play, route, options, false) : loose;
}

/**
 * The search behind {@link routeCost}.
 *
 * @param play The scenario as one device plays it.
 * @param route A route of that device.
 * @param options The state limit.
 * @param loose Focus is ignored: every usable object of the Tab order takes a keyboard move with no
 * Tab before it, and no state remembers focus.
 * @returns The walk, «none» or «limit».
 */
function search(play: PlayableScenario, route: Route, options: PathOptions, loose: boolean): PathSearch {
  const scenes = new Map(play.scenes.map((s) => [s.id, s]));
  const defs = new Map<string, FieldDef>(play.fields.map((f) => [f.id, f]));
  const menus = menuDefs(play.menus);
  const costs = play.settings.costs;
  // Only the consoles that matter to this route take part (see {@link consoleMatters}).
  const consoles = new Map<string, ConsoleDef>(play.consoles.filter((c) => consoleMatters(play, route, c)).map((c) => [c.id, c]));
  /** The commands of a console available in a mode, with their entries: the same for every state in that mode. */
  const available = new Map<string, { address: string; node: ConsoleCommand; entry: Reactions }[]>();
  const commandsIn = (def: ConsoleDef, mode: string) => {
    const key = `${def.id}\u0000${mode}`;
    let list = available.get(key);
    if (!list) {
      list = addressesOf(def).flatMap(({ address, node }) => {
        const entry = modeCommand(def, mode, address);
        return entry ? [{ address, node, entry }] : [];
      });
      available.set(key, list);
    }
    return list;
  };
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
    if (target.startsWith("console:")) return (scene.consoles ?? []).find((p) => p.console === target.slice(8))?.hidden === true;
    return (scene.elements ?? []).find((e) => e.id === target)?.hidden === true;
  };
  const perScene = (target: string) => target.startsWith("zone:") || target.startsWith("field:") || target.startsWith("console:");
  const isVisible = (s: State, target: string): boolean => {
    const own = s.visible.get(perScene(target) ? `${s.scene}/${target}` : target);
    return own ?? !hiddenAtFirst(scenes.get(s.scene), target);
  };
  const setVisible = (s: State, target: string, on: boolean) => {
    if (!reads.visibility.has(target)) return;
    s.visible = withKey(s.visible, perScene(target) ? `${s.scene}/${target}` : target, on);
  };
  /** Scrolling elements by scene and id, with their last position; only those some zone lies in. */
  const scrollers = new Map<string, { el: ScrollingElement; max: number }>();
  const holders = new Set(play.scenes.flatMap((sc) => (sc.zones ?? []).flatMap((z) => (z.in !== undefined ? [z.in] : []))));
  for (const sc of play.scenes) {
    for (const el of sc.elements ?? []) {
      if (!isScrolling(el) || !holders.has(el.id)) continue;
      const pano = panoramaOf(el, new Map(play.media.map((m) => [m.id, m])));
      if (pano) scrollers.set(`${sc.id}/${el.id}`, { el, max: maxScroll(el, pano) });
    }
  }
  const scrollerOf = (s: State, id: string) => scrollers.get(`${s.scene}/${id}`);
  const posOf = (s: State, id: string): number => {
    const sc = scrollerOf(s, id);
    return sc ? clampScroll(s.scroll.get(id) ?? sc.el.start ?? 0, sc.max) : 0;
  };
  /** Shown with its element, wherever the scrolling stands: the zones Tab may reach. */
  const isLive = (s: State, z: Zone) =>
    isVisible(s, `zone:${z.id}`) && (z.element === undefined || isVisible(s, z.element)) && (z.in === undefined || isVisible(s, z.in));
  const seen = (s: State, z: Zone) => {
    if (z.in === undefined) return true;
    const sc = scrollerOf(s, z.in);
    return !!sc && sideOf(shapeOf(z), sc.el, posOf(s, z.in)) === "seen";
  };
  const isActive = (s: State, z: Zone) => isLive(s, z) && seen(s, z);
  /** Where Tab onto a zone scrolls its element from a position, as the engine does; `null` — not a zone of a scroll. */
  const revealOf = (s: State, target: string, scene: Scene, at: ReadonlyMap<string, number>) => {
    if (!target.startsWith("zone:")) return null;
    const z = (scene.zones ?? []).find((x) => x.id === target.slice(5));
    const sc = z?.in !== undefined ? scrollerOf(s, z.in) : undefined;
    if (!z || !sc) return null;
    const from = at.get(sc.el.id) ?? posOf(s, sc.el.id);
    return { el: sc.el, from, to: revealPos(shapeOf(z), sc.el, from, sc.max), seen: sideOf(shapeOf(z), sc.el, from) === "seen" };
  };

  const cond = (s: State, commit?: Commit, free?: ConditionState["free"]): ConditionState => ({
    value: (f) => s.values.get(f),
    visible: (t) => isVisible(s, t),
    done: (op) => s.done.has(op),
    commit,
    typed: (f) => s.typed.has(f),
    mode: (c) => s.modes.get(c),
    ...(free ? { free } : {}),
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
  const observe = (s: State, on: EventRef, via?: string, commit?: Commit, free?: ConditionState["free"]): boolean => {
    const r = stepRoute(route, s.route, { scene: s.scene, on, via, state: cond(s, commit, free) }, defs);
    s.route = r.state;
    return r.kind !== "out";
  };

  /**
   * The finale: every milestone passed, and every goal check; a scenario without a goal — a target
   * finale (step П4б: the optimum follows the goal, not the stored kind).
   */
  const finale = (s: State, target: boolean | undefined): Verdict => {
    if (!route.milestones.every((m) => s.route.passed.includes(m.id))) return "dead";
    if (!play.hasGoal) return target === true ? "target" : "dead";
    const st = cond(s);
    return (play.goal?.checks ?? []).every((c) => holds(c.when, st)) ? "target" : "dead";
  };

  /** A field the search cannot know the value of: written from what the participant typed. */
  const markTyped = (s: State, field: string) => {
    s.values = withoutKey(s.values, field);
    if (reads.fields.has(field)) s.typed = withItem(s.typed, field);
  };

  /**
   * Run effects like the engine, delays at once; answers how the walk ended, if it did.
   *
   * @param con The console whose command or prompt runs them: `ask` and `mode` without `console` mean it.
   */
  const apply = (effects: Effect[], s: State, con?: string): Verdict => {
    for (const e of effects) {
      if ("goto" in e) {
        const v = enter(s, e.goto);
        if (v) return v;
      } else if ("show" in e) setVisible(s, e.show, true);
      else if ("hide" in e) setVisible(s, e.hide, false);
      else if ("toggle" in e) setVisible(s, e.toggle, !isVisible(s, e.toggle));
      else if ("set" in e) {
        if (typeof e.value === "string" && e.value.includes("{{")) markTyped(s, e.set);
        else {
          s.values = withKey(s.values, e.set, e.value);
          s.typed = withoutItem(s.typed, e.set);
        }
      } else if ("ask" in e) {
        const id = e.console ?? con;
        if (id !== undefined && consoles.has(id)) s.asks = withKey(s.asks, id, e.ask);
      } else if ("mode" in e) {
        const def = consoles.get(e.console ?? con ?? "");
        if (def && modeOf(def, e.mode)) s.modes = withKey(s.modes, def.id, e.mode);
      } else if ("clear" in e && e.clear.startsWith("console:")) {
        // The screen of a console is not part of the state.
      } else if ("clear" in e) {
        if (defs.get(e.clear)?.kind === "check") s.values = withKey(s.values, e.clear, false);
        else s.values = withoutKey(s.values, e.clear);
        s.typed = withoutItem(s.typed, e.clear);
      } else if ("operation" in e) {
        if (reads.operations.has(e.operation)) s.done = withItem(s.done, e.operation);
      } else if ("finish" in e) return finale(s, e.finish.target);
      else if ("fail" in e) return "dead";
    }
    return null;
  };

  /** The menu a scene shows open by itself: its scene-double. */
  const sceneMenu = (scene: Scene): State["menu"] => {
    const at = (scene.menus ?? []).findIndex((p) => isDouble(menus.get(p.menu), p));
    return at >= 0 ? { place: at, levels: [] } : null;
  };

  /** Enter a scene: the route sees the entry, then the scene's `onEnter` runs. */
  const enter = (s: State, id: string): Verdict => {
    const scene = scenes.get(id);
    if (!scene) return "dead";
    s.scene = id;
    s.focus = scene.focus?.initial ?? null;
    s.menu = sceneMenu(scene);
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
    focus: null,
    menu: null,
    modes: new Map([...consoles.values()].map((c) => [c.id, (c.modes.find((m) => m.start) ?? c.modes[0])?.id ?? ""])),
    asks: new Map(),
    scroll: new Map(),
  };
  for (const f of play.fields) {
    if (f.initial !== undefined) initial.values = withKey(initial.values, f.id, f.initial);
    else if (f.kind === "check") initial.values = withKey(initial.values, f.id, false);
  }
  const startVerdict = enter(initial, play.start);
  if (startVerdict === "target") return { status: "found", cost: 0, steps: [], scenes: [play.start] };
  if (startVerdict === "dead") return { status: "none" };
  if (loose) initial.focus = null;

  const ids = new PartIds();
  const best = new Map<string, number>();
  const parent = new Map<string, { prev: string; steps: PathStep[]; scene: string } | null>();
  const targets = new Set<string>();
  const heap = new Heap<{ key: string; state: State; cost: number }>();
  const startKey = keyOf(initial, ordering, ids);
  best.set(startKey, 0);
  parent.set(startKey, null);
  heap.push(estimate(initial), { key: startKey, state: initial, cost: 0 });
  let expanded = 0;

  const relax = (from: string, cost: number, step: PathStep | PathStep[], next: State, verdict: Verdict): void => {
    if (verdict === "dead") return;
    if (loose) next.focus = null;
    const key = verdict === "target" ? `target|${keyOf(next, ordering, ids)}` : keyOf(next, ordering, ids);
    const known = best.get(key);
    if (known !== undefined && known <= cost) return;
    best.set(key, cost);
    parent.set(key, { prev: from, steps: Array.isArray(step) ? step : [step], scene: next.scene });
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

    const from = value.key;

    /**
     * One move that runs reactions: the route sees the event first, then its effects run. A refused
     * action is never a move. `prepare` changes the copy before the event (focus, closing menus).
     */
    const react = (
      r: Reactions | undefined, on: EventRef, via: string, moveCost: number, step: PathStep | PathStep[],
      prepare?: (next: State) => void, commit?: Commit,
    ): void => {
      const pre = clone(state);
      prepare?.(pre);
      const effects = choose(r, pre, commit);
      if (!effects) return;
      if (!observe(pre, on, via, commit)) return;
      relax(from, cost + moveCost, step, pre, apply(effects, pre));
    };

    /**
     * A move the caller plays on a copy: a focus step, opening a level, closing a scene-double. `change`
     * answers how the walk ended (`null` — it goes on) or `false` — not a move.
     */
    const quiet = (moveCost: number, step: PathStep | PathStep[], change: (next: State) => Verdict | false): void => {
      const next = clone(state);
      const verdict = change(next);
      if (verdict === false) return;
      relax(from, cost + moveCost, step, next, verdict);
    };

    // Key bindings are stronger than focus and menus (subsection 1.1).
    for (const k of scene.keys ?? []) {
      react(k, { key: k.id }, "keyboard", actionCost(k, costs, "keyboard"), { scene: state.scene, action: k.id, via: "keyboard" });
    }

    if (state.menu) {
      menuMoves(state, scene, react, quiet);
      continue;
    }

    // Zones by pointer: focus follows a click on a zone of the order.
    const order = focusOrder(scene);
    for (const z of (scene.zones ?? []).filter((x) => x.copyText === undefined && isActive(state, x))) {
      const takesFocus = keyboardZone(z) && order.includes(`zone:${z.id}`);
      react(z, { zone: z.id }, "pointer", actionCost(z, costs, "pointer"), { scene: state.scene, action: z.id, via: "pointer" },
        takesFocus ? (n) => { n.focus = `zone:${z.id}`; } : undefined);
    }

    // Focus: Tab and Shift+Tab; Enter or Space on a focused zone; Enter in a field does the default zone.
    const canTakeFocus = (target: string): boolean => {
      if (target.startsWith("zone:")) {
        const z = (scene.zones ?? []).find((x) => x.id === target.slice(5));
        return !!z && keyboardZone(z) && isLive(state, z);
      }
      const p = (scene.fields ?? []).find((x) => x.field === target.slice(6));
      return !!p && p.editable !== false && isVisible(state, `field:${p.field}`) && (p.element === undefined || isVisible(state, p.element));
    };
    // Asked on every press of every run of Tab, while the state stands still.
    const live = new Set(order.filter(canTakeFocus));
    const usable = (target: string): boolean => live.has(target);
    // Every object focus can reach, with the cheapest run of Tab or Shift+Tab to it (forward wins a tie): its
    // presses, its cost and where it leaves the scrolling.
    const fc = kindCost("focus", costs);
    const none: ReadonlyMap<string, number> = new Map();
    const reach = new Map<string, { keys: string[]; cost: number; scroll: ReadonlyMap<string, number> }>();
    if (loose) {
      for (const t of order) {
        if (!usable(t)) continue;
        const r = revealOf(state, t, scene, none);
        reach.set(t, { keys: [], cost: 0, scroll: r ? new Map([[r.el.id, r.to]]) : none });
      }
    }
    // A focused zone scrolled out of the frame does not answer Enter until Tab brings it back.
    if (state.focus !== null && canTakeFocus(state.focus) && revealOf(state, state.focus, scene, none)?.seen !== false) {
      reach.set(state.focus, { keys: [], cost: 0, scroll: none });
    }
    for (const back of loose ? [] : [false, true]) {
      let at = state.focus;
      let spent = 0;
      const keys: string[] = [];
      const scroll = new Map<string, number>();
      const paid = new Set<string>();
      for (let i = 0; i < order.length; i++) {
        const to = nextFocus(order, at, back, usable);
        if (to === null) break;
        const r = revealOf(state, to, scene, scroll);
        if (to === at && r?.seen !== false) break;
        keys.push(back ? "Shift+Tab" : "Tab");
        spent += fc;
        if (r && r.to !== r.from) {
          spent += tabScrollCost(costs, Math.abs(r.to - r.from) / frameLength(r.el), paid.has(r.el.id));
          paid.add(r.el.id);
          scroll.set(r.el.id, r.to);
        }
        const known = reach.get(to);
        if (!known || known.cost > spent) reach.set(to, { keys: [...keys], cost: spent, scroll: new Map(scroll) });
        at = to;
      }
    }
    /** Focus stands on the target, and the scrolling where the run of Tab left it. */
    const land = (n: State, target: string): void => {
      n.focus = target;
      for (const [id, pos] of reach.get(target)?.scroll ?? none) n.scroll = withKey(n.scroll, id, pos);
    };
    const tabs = (keys: string[], step: PathStep): PathStep[] => [...keys.map((k) => ({ scene: state.scene, action: `focus:${k}` })), step];
    /** The state after the run of Tab alone. */
    const landed = (target: string): State => {
      const n = clone(state);
      land(n, target);
      return n;
    };
    const defaultZone = scene.focus?.default !== undefined ? (scene.zones ?? []).find((x) => x.id === scene.focus!.default) : undefined;
    for (const [target, { keys, cost: tabCost, scroll }] of reach) {
      const to = (n: State): void => land(n, target);
      if (target.startsWith("zone:")) {
        const z = (scene.zones ?? []).find((x) => x.id === target.slice(5))!;
        react(z, { zone: z.id }, "keyboard", actionCost(z, costs, "keyboard") + tabCost, tabs(keys, { scene: state.scene, action: z.id, via: "keyboard" }), to);
      } else if (defaultZone && isActive(scroll.size ? landed(target) : state, defaultZone)) {
        react(defaultZone, { zone: defaultZone.id }, "keyboard", actionCost(defaultZone, costs, "keyboard") + tabCost,
          tabs(keys, { scene: state.scene, action: defaultZone.id, via: "keyboard" }), to);
      }
    }

    // Menus: a bar item by a click or Alt+access key; a context menu by a right click or Shift+F10.
    (scene.menus ?? []).forEach((place, index) => {
      const def = menus.get(place.menu);
      if (def?.kind === "bar") {
        for (const item of def.items) {
          if (!(place.items ?? []).some((f) => f.item === item.id)) continue;
          for (const via of item.key !== undefined ? ["pointer", "keyboard"] as const : ["pointer"] as const) {
            doItem(state, scene, index, place.menu, item.id, via, react, quiet);
          }
        }
      } else if (def?.kind === "context" && levelOf(place, def.id)) {
        const shown = (o: string): boolean => {
          if (o === "scene") return true;
          if (o.startsWith("zone:")) return (scene.zones ?? []).some((z) => z.id === o.slice(5) && isActive(state, z));
          return isVisible(state, o.startsWith("field:") ? o : o.slice(8));
        };
        const objects = (place.on ?? []).filter(shown);
        if (!objects.length) return;
        const open = (n: State): Verdict => { n.menu = { place: index, levels: [def.id] }; return null; };
        quiet(kindCost("rightclick", costs), { scene: state.scene, action: `context:${def.id}`, via: "pointer" }, open);
        const step: PathStep = { scene: state.scene, action: `context:${def.id}`, via: "keyboard" };
        if (objects.includes("scene")) quiet(kindCost("key", costs), step, open);
        else {
          for (const o of objects) {
            const run = reach.get(o);
            if (run) quiet(kindCost("key", costs) + run.cost, tabs(run.keys, step), (n) => { land(n, o); return open(n); });
          }
        }
        // A row with reactions of its own opens the menu of its element only while it is seen in the frame (decision 111).
        for (const row of Object.keys(place.rows ?? {})) {
          const z = (scene.zones ?? []).find((x) => x.id === row);
          if (!z || z.in === undefined || !objects.includes(`element:${z.in}`) || !isActive(state, z)) continue;
          const atRow = (n: State): Verdict => { n.menu = { place: index, levels: [def.id], row }; return null; };
          quiet(kindCost("rightclick", costs), { scene: state.scene, action: `context:${def.id}@${row}`, via: "pointer" }, atRow);
          const run = reach.get(`zone:${row}`);
          if (run) quiet(kindCost("key", costs) + run.cost, tabs(run.keys, { ...step, action: `context:${def.id}@${row}` }), (n) => { land(n, `zone:${row}`); return atRow(n); });
        }
      }
    });

    // Scrolling: one series straight to a position that shows a hidden zone whole (step 10).
    const reveals = new Map<string, Set<number>>();
    for (const z of scene.zones ?? []) {
      if (z.in === undefined || z.copyText !== undefined || !isLive(state, z) || seen(state, z)) continue;
      const sc = scrollerOf(state, z.in);
      if (!sc) continue;
      const at = reveals.get(z.in) ?? new Set<number>();
      at.add(revealPos(shapeOf(z), sc.el, posOf(state, z.in), sc.max));
      reveals.set(z.in, at);
    }
    for (const [id, positions] of reveals) {
      const sc = scrollerOf(state, id)!;
      const now = posOf(state, id);
      for (const pos of positions) {
        if (pos === now) continue;
        quiet(scrollCost(costs, Math.abs(pos - now) / frameLength(sc.el)), { scene: state.scene, action: `${SCROLL_STEP}${id}`, to: pos }, (n) => {
          n.scroll = withKey(n.scroll, id, pos);
          return null;
        });
      }
    }

    // Field commits.
    for (const p of scene.fields ?? []) {
      const def = defs.get(p.field);
      if (!def || p.editable === false || !reads.fields.has(p.field)) continue;
      if (!isVisible(state, `field:${p.field}`) || (p.element !== undefined && !isVisible(state, p.element))) continue;
      const commits: { value: FieldValue | null; via?: "type" | "paste" | "key" }[] = [];
      const tabbed = reach.get(`field:${p.field}`);
      const focused = tabbed !== undefined;
      if (def.kind === "text") {
        if (def.fill === "effect") continue;
        commits.push({ value: null, via: "type" });
        if (def.allowPaste) commits.push({ value: null, via: "paste" });
      } else if (def.kind === "check") {
        commits.push({ value: state.values.get(p.field) !== true });
        if (focused) commits.push({ value: state.values.get(p.field) !== true, via: "key" });
      } else {
        for (const o of def.options ?? []) if (state.values.get(p.field) !== o.value) commits.push({ value: o.value });
        if (focused) {
          const now = state.values.get(p.field);
          const keyed = new Set<string>();
          if (now === undefined && def.options?.length) keyed.add(def.options[0].value);
          for (const back of [false, true]) { const v = nextOption(def, now, back); if (v !== null && v !== now) keyed.add(v); }
          for (const v of keyed) commits.push({ value: v, via: "key" });
        }
      }
      for (const c of commits) {
        const next = clone(state);
        next.focus = `field:${p.field}`;
        if (c.via === "key") land(next, `field:${p.field}`);
        let commit: Commit;
        if (c.value === null) {
          next.values = withoutKey(next.values, p.field);
          next.typed = withItem(next.typed, p.field);
          commit = { field: p.field, value: TYPED, correct: def.correct === undefined ? null : true };
        } else {
          const correct = isCorrect(def, c.value);
          if (def.inputFault === true && correct === false) continue;
          next.values = withKey(next.values, p.field, c.value);
          next.typed = withoutItem(next.typed, p.field);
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
        const keyed = c.via === "key" ? tabbed! : null;
        relax(from, cost + fieldCost(costs, c.via === "key") + (keyed?.cost ?? 0), tabs(keyed?.keys ?? [], step), next, verdict);
      }
    }

    // Console lines and answers (stage К1).
    for (const p of scene.consoles ?? []) {
      const def = consoles.get(p.console);
      if (!def || p.editable === false) continue;
      if (!isVisible(state, `console:${p.console}`) || (p.element !== undefined && !isVisible(state, p.element))) continue;
      const ask = state.asks.get(def.id);
      if (ask) {
        answerMoves(state, def, ask, from, cost);
        continue;
      }
      const mode = state.modes.get(def.id) ?? "";
      for (const { address, node, entry } of commandsIn(def, mode)) commandMoves(state, def, mode, address, node, entry, from, cost);
    }
  }
  return { status: "none" };

  /** Conditions of the route's milestones and traps on an event: their typed atoms are settled with the branch's. */
  function routeWhens(on: EventRef): (Condition | undefined)[] {
    return [
      ...route.milestones.filter((m) => sameOn(m.on, on)).map((m) => m.when as Condition | undefined),
      ...(route.traps ?? []).filter((tr) => sameOn(tr.on, on)).map((tr) => tr.when as Condition | undefined),
    ];
  }

  /** Every line of a console command: a branch, or `otherwise`, under each truth of its typed atoms. */
  function commandMoves(
    state: State, def: ConsoleDef, mode: string, address: string, node: ConsoleCommand,
    entry: Reactions, from: string, cost: number,
  ): void {
    const on: EventRef = { console: def.id, command: address, mode };
    const branches = entry.branches ?? [];
    const step: PathStep = { scene: state.scene, action: `${CONSOLE_STEP}${def.id}/${address}` };
    const captured = capturesOf(node);
    // Truths that take one branch and do one thing to the route lead to one state: it is built once.
    const seen = new Set<string>();
    for (const free of truths([...branches.map((b) => b.when as Condition | undefined), ...routeWhens(on)])) {
      const base = cond(state, undefined, free);
      // The captures are written before the branches are chosen, as in the engine.
      const st: ConditionState = captured.length
        ? { ...base, value: (f) => (captured.includes(f) ? undefined : base.value(f)), typed: (f) => captured.includes(f) || base.typed!(f) }
        : base;
      const hit = branches.findIndex((b) => b.when === undefined || holds(b.when as Condition, st));
      const r = stepRoute(route, state.route, { scene: state.scene, on, state: st }, defs);
      if (r.kind === "out") continue;
      const sig = `${hit}|${r.kind === "progress" ? r.milestone : ""}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      const next = clone(state);
      next.focus = `console:${def.id}`;
      for (const f of captured) markTyped(next, f);
      next.route = r.state;
      const effects = hit >= 0 ? branches[hit].effects : entry.otherwise ?? [];
      relax(from, cost + kindCost("command", costs), step, next, apply(effects, next, def.id));
    }
  }

  /** Every answer to the open prompt: a branch, or `otherwise`, under each truth of its typed atoms. */
  function answerMoves(state: State, def: ConsoleDef, ask: AskDef, from: string, cost: number): void {
    const branches = ask.branches ?? [];
    const step: PathStep = { scene: state.scene, action: `${ANSWER_STEP}${def.id}` };
    const seen = new Set<number>();
    for (const free of truths(branches.map((b) => b.when as Condition | undefined))) {
      const next = clone(state);
      next.focus = `console:${def.id}`;
      next.asks = withoutKey(next.asks, def.id);
      if (ask.field !== undefined && !ask.secret) markTyped(next, ask.field);
      const st = cond(next, { field: ask.field ?? "", value: TYPED, correct: null }, free);
      const hit = branches.findIndex((b) => b.when === undefined || holds(b.when as Condition, st));
      if (seen.has(hit)) continue;
      seen.add(hit);
      relax(from, cost + kindCost("command", costs), step, next, apply(hit >= 0 ? branches[hit].effects : ask.otherwise ?? [], next, def.id));
    }
  }

  /** The moves of an open menu: items of the top row by a click or an access key; Esc on a scene-double. */
  function menuMoves(state: State, scene: Scene, react: ReactFn, quiet: QuietFn): void {
    const open = state.menu!;
    const place = (scene.menus ?? [])[open.place];
    const def = place ? menus.get(place.menu) : undefined;
    if (!place || !def) return;
    // The menu of the top row: the last open level, else the place's own row (bar, scene-double).
    const top = open.levels[open.levels.length - 1];
    const rowMenu = top === undefined ? def.id : top === def.id ? def.id : levelMenu(place, open.levels);
    if (rowMenu !== undefined) {
      for (const item of menus.get(rowMenu)?.items ?? []) {
        for (const via of item.key !== undefined ? ["pointer", "keyboard"] as const : ["pointer"] as const) {
          doItem(state, scene, open.place, rowMenu, item.id, via, react, quiet);
        }
      }
    }
    if (isDouble(def, place) && !open.levels.length) {
      quiet(kindCost("focus", costs), { scene: state.scene, action: `close:${def.id}`, via: "keyboard" }, (n) => {
        n.menu = null;
        const effects = choose(place.close, n);
        return effects ? apply(effects, n) : false;
      });
    }
  }

  /** The menu shown by the deepest open level. */
  function levelMenu(place: MenuPlace, levels: string[]): string | undefined {
    let at: string = place.menu;
    for (const opener of levels) {
      if (opener === place.menu) continue;
      const sub = itemOf(menus, at, opener)?.submenu;
      if (sub === undefined) return undefined;
      at = sub;
    }
    return at;
  }

  /** Open an item's level, or do the item: the route sees `{ menu, item }` either way. */
  function doItem(state: State, scene: Scene, placeIndex: number, menuId: string, itemId: string, via: "pointer" | "keyboard", react: ReactFn, quiet: QuietFn): void {
    const place = (scene.menus ?? [])[placeIndex];
    const item = itemOf(menus, menuId, itemId);
    if (!place || !item) return;
    const moveCost = kindCost(via === "keyboard" ? "key" : "click", costs);
    const step: PathStep = { scene: state.scene, action: `menu:${menuId}/${itemId}`, via };
    if (item.submenu !== undefined) {
      if (!levelOf(place, itemId)) return;
      quiet(moveCost, step, (n) => {
        const levels = n.menu && n.menu.place === placeIndex ? n.menu.levels : [];
        const row = n.menu && n.menu.place === placeIndex ? n.menu.row : undefined;
        n.menu = { place: placeIndex, levels: [...levels, itemId], ...(row !== undefined ? { row } : {}) };
        return observe(n, { menu: menuId, item: itemId }, via) ? null : false;
      });
      return;
    }
    const row = state.menu && state.menu.place === placeIndex ? state.menu.row : undefined;
    react(itemReactions(place, item, row), { menu: menuId, item: itemId }, via, moveCost, step, (n) => { n.menu = sceneMenu(scene); });
  }
}

/** Every command and subcommand of a console's dictionary with its address `<command>/<subcommand>`. */
function addressesOf(def: ConsoleDef): { address: string; node: ConsoleCommand }[] {
  const out: { address: string; node: ConsoleCommand }[] = [];
  const walk = (list: ConsoleCommand[] | undefined, prefix: string) => {
    for (const c of list ?? []) {
      const address = prefix ? `${prefix}/${c.id}` : c.id;
      out.push({ address, node: c });
      walk(c.sub, address);
    }
  };
  walk(def.commands, "");
  return out;
}

/** The fields a command writes from its line: the groups of `pattern` and the arguments' `capture`. */
function capturesOf(node: ConsoleCommand): string[] {
  return [...Object.values(node.capture ?? {}), ...(node.args ?? []).flatMap((a) => (a.capture !== undefined ? [a.capture] : []))];
}

/**
 * Every truth of the typed atoms of some conditions (see {@link ConditionState.free}): one assignment per
 * combination, at most {@link MAX_FREE_ATOMS} atoms tried both ways, the rest true.
 */
function truths(conds: (Condition | undefined)[]): NonNullable<ConditionState["free"]>[] {
  const keys: string[] = [];
  for (const c of conds) {
    if (c === undefined) continue;
    for (const a of atomsOf(c)) {
      const k = JSON.stringify(a);
      if (isTypedAtom(a) && !keys.includes(k)) keys.push(k);
    }
  }
  const tried = keys.slice(0, MAX_FREE_ATOMS);
  const out: NonNullable<ConditionState["free"]>[] = [];
  for (let mask = 0; mask < 1 << tried.length; mask += 1) {
    const truth = new Map(tried.map((k, i) => [k, (mask & (1 << i)) !== 0]));
    out.push((a: ConditionAtom) => (isTypedAtom(a) ? truth.get(JSON.stringify(a)) ?? true : undefined));
  }
  return out;
}

/** A move that runs reactions (see `react` inside {@link routeCost}). */
type ReactFn = (
  r: Reactions | undefined, on: EventRef, via: string, moveCost: number, step: PathStep | PathStep[],
  prepare?: (next: State) => void, commit?: Commit,
) => void;

/** A move without reactions (see `quiet` inside {@link routeCost}). */
type QuietFn = (moveCost: number, step: PathStep | PathStep[], change: (next: State) => Verdict | false) => void;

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
  parent: Map<string, { prev: string; steps: PathStep[]; scene: string } | null>,
  start: string,
): { steps: PathStep[]; scenes: string[] } {
  const steps: PathStep[] = [];
  const entered: string[] = [];
  let at: string | undefined = key;
  while (at !== undefined) {
    const link = parent.get(at);
    if (!link) break;
    for (let i = link.steps.length - 1; i >= 0; i--) steps.push(link.steps[i]);
    entered.push(link.scene);
    at = link.prev;
  }
  steps.reverse();
  entered.reverse();
  const scenes = [start];
  for (const s of entered) if (scenes[scenes.length - 1] !== s) scenes.push(s);
  return { steps, scenes };
}
