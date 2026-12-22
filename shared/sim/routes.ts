/**
 * @module shared/sim/routes
 *
 * Recognition of declared routes (`docs/specs/sim-scenario/v2-design.md`, subsection 2.3;
 * exchange-format.md, section 9; decisions 45, 98, 116).
 *
 * A route is milestones, order arrows and traps. At the start of a run every route of the device
 * is a CANDIDATE. On every event each candidate is asked:
 * - does the event spring one of its traps — the route drops out;
 * - does it pass an unpassed milestone the arrows allow now — the milestone is counted (once;
 *   of two milestones on one event without an arrow, the first declared one);
 * - does it hit an unpassed milestone the arrows do not allow now — an arrow is broken, the route
 *   drops out;
 * - otherwise nothing happens to it.
 *
 * The event's STEP follows: progress — a survivor counted a milestone; deviation — some routes
 * dropped out, others remain; foul — the last candidates dropped out by an arrow or a trap (the
 * run fails with the error of the best of them); idle — anything else. Without routes there is no
 * progress: every action is idle.
 *
 * Arrows: from a milestone with arrows the next counted milestone of the route must be one of
 * their targets; a milestone with incoming arrows may only follow one of their sources;
 * `in:<scene>` names what must be first on a visit to the scene; `<milestone> → out:<scene>` ends
 * the scene after that milestone for the rest of the visit.
 *
 * One route's step is a pure function of its state ({@link stepRoute}): the live tracker of a run
 * and the optimum search (`./optimum`) both use it, so they cannot disagree.
 *
 * The device finale is the implicit last milestone of every route (decision 86): a route counts
 * as walked when all its milestones were passed by the end of a finished run.
 *
 * Pure and framework-free.
 */
import type { EventRef, FieldDef, Milestone, Route, RouteLink, Step } from "./contract";
import { holds, isCorrect, type ConditionState } from "./conditions";
import type { PlayableScenario } from "./variant";

/** An event as routes see it. */
export interface RouteEvent {
  scene: string;
  on: EventRef;
  /** `pointer` / `keyboard` for actions, `type` / `paste` for field commits. */
  via?: string;
  /** The state the event happened in: before its reactions; the committed value of a field. */
  state: ConditionState;
}

/** What an event means for the routes. */
export interface RouteVerdict {
  step: Step;
  /** A foul: the name of the error and the message to the participant. */
  error?: string;
  message?: string;
  /** A foul: what fouled — `undefined` means the event itself. */
  source?: string;
}

/** Where one route stands. Immutable: a step returns a new one. */
export interface RouteState {
  /** Milestones counted, in order. */
  passed: string[];
  /** The scene of the current visit and what was counted on it. */
  visit: { scene: string; passed: string[]; closed: boolean };
  /** Dropped out: by which arrow or trap. */
  out: { error?: string; message?: string } | null;
}

/** The progress of one route. */
export interface RouteProgress {
  route: Route;
  passed: string[];
  out: { error?: string; message?: string } | null;
}

/** The live recogniser of one run. */
export interface RouteTracker {
  observe(e: RouteEvent): RouteVerdict;
  /** Every route with its progress. */
  progress(): RouteProgress[];
  /** Routes still in play. */
  candidates(): RouteProgress[];
  /** Unpassed milestones of a route the arrows allow right now. */
  allowedNext(routeId: string): Milestone[];
}

/**
 * Two events are one: compared field by field, because a scenario stored in `jsonb` comes back with its
 * keys sorted (`{ item, menu }`), so their text order says nothing.
 */
export function sameOn(a: EventRef, b: EventRef): boolean {
  if (a === "enter" || b === "enter") return a === b;
  // A console event without a mode is the command in any mode where it is available (section 9).
  if ("console" in a || "console" in b) {
    if (!("console" in a) || !("console" in b)) return false;
    return a.console === b.console && a.command === b.command && (a.mode === undefined || b.mode === undefined || a.mode === b.mode);
  }
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && (a as Record<string, string>)[k] === (b as Record<string, string>)[k]);
}
const links = (r: Route): RouteLink[] => r.links ?? [];

/** The state of a route at the start of a run. */
export function routeStart(start: string): RouteState {
  return { passed: [], visit: { scene: start, passed: [], closed: false }, out: null };
}

/** The arrow that forbids the milestone now, or `null` when it is allowed. */
export function blockedBy(route: Route, st: RouteState, m: Milestone, scene: string): RouteLink | null {
  const last = st.passed[st.passed.length - 1];
  if (last !== undefined) {
    const next = links(route).filter((l) => l.from === last && !l.to.includes(":"));
    if (next.length && !next.some((l) => l.to === m.id)) return next.find((l) => l.error) ?? next[0];
  }
  const into = links(route).filter((l) => l.to === m.id && !l.from.includes(":"));
  if (into.length && !into.some((l) => l.from === last)) return into.find((l) => l.error) ?? into[0];
  const visit = st.visit.scene === scene ? st.visit : { scene, passed: [], closed: false };
  if (visit.closed) {
    const closer = links(route).find((l) => l.to === `out:${scene}` && visit.passed.includes(l.from));
    if (closer) return closer;
  }
  if (visit.passed.length === 0) {
    const first = links(route).filter((l) => l.from === `in:${scene}`);
    if (first.length && !first.some((l) => l.to === m.id)) return first.find((l) => l.error) ?? first[0];
  }
  return null;
}

/** Does the event fit the milestone: scene, event, way, condition? */
export function fitsMilestone(m: Milestone, e: RouteEvent, fields: Map<string, FieldDef>): boolean {
  if (m.scene !== undefined && m.scene !== e.scene) return false;
  if (!sameOn(m.on, e.on)) return false;
  if (m.via !== undefined && m.via !== e.via) return false;
  if (m.when !== undefined) return holds(m.when, e.state);
  if (typeof m.on === "object" && "field" in m.on) {
    // A field milestone means «the value is correct», or «any value» without a correct one (decision 99).
    const def = fields.get(m.on.field);
    if (def?.correct === undefined) return true;
    const commit = e.state.commit;
    if (commit) return commit.correct === true;
    return e.state.typed?.(m.on.field) === true || isCorrect(def, e.state.value(m.on.field)) === true;
  }
  return true;
}

/** What one event did to one route. */
export type RouteStepResult =
  | { kind: "progress"; state: RouteState; milestone: string }
  | { kind: "idle"; state: RouteState }
  | { kind: "out"; state: RouteState; error?: string; message?: string };

/**
 * One event for one route that is still in play.
 *
 * @param route The route.
 * @param st Its state before the event.
 * @param e The event.
 * @param fields Field descriptions by id.
 */
export function stepRoute(route: Route, st: RouteState, e: RouteEvent, fields: Map<string, FieldDef>): RouteStepResult {
  let state = st;
  // Entering a scene starts a new visit.
  if (e.on === "enter") state = { ...state, visit: { scene: e.scene, passed: [], closed: false } };
  const trap = (route.traps ?? []).find((tr) => tr.scene === e.scene && sameOn(tr.on, e.on)
    && (tr.when === undefined || holds(tr.when, e.state)));
  if (trap) return { kind: "out", state: { ...state, out: { error: trap.error, message: trap.message } }, error: trap.error, message: trap.message };
  const matching = route.milestones.filter((m) => !state.passed.includes(m.id) && fitsMilestone(m, e, fields));
  if (!matching.length) return { kind: "idle", state };
  const allowed = matching.find((m) => blockedBy(route, state, m, e.scene) === null);
  if (!allowed) {
    const link = blockedBy(route, state, matching[0], e.scene)!;
    return { kind: "out", state: { ...state, out: { error: link.error, message: link.message } }, error: link.error, message: link.message };
  }
  const visit = state.visit.scene === e.scene ? state.visit : { scene: e.scene, passed: [], closed: false };
  const closes = links(route).some((l) => l.from === allowed.id && l.to === `out:${e.scene}`);
  return {
    kind: "progress",
    milestone: allowed.id,
    state: {
      ...state,
      passed: [...state.passed, allowed.id],
      visit: { scene: e.scene, passed: [...visit.passed, allowed.id], closed: visit.closed || closes },
    },
  };
}

/**
 * Start recognising the routes of a device.
 *
 * @param scenario The device's view.
 */
export function createRouteTracker(scenario: PlayableScenario): RouteTracker {
  const fields = new Map(scenario.fields.map((f) => [f.id, f]));
  const states = scenario.routes.map((route) => ({ route, state: routeStart(scenario.start) }));
  const view = ({ route, state }: (typeof states)[number]): RouteProgress => ({ route, passed: state.passed.slice(), out: state.out });

  return {
    observe(e) {
      const live = states.filter((x) => !x.state.out);
      if (!live.length) return { step: "idle" };
      let progressed = false;
      const dropped: (typeof states)[number][] = [];
      for (const x of live) {
        const r = stepRoute(x.route, x.state, e, fields);
        x.state = r.state;
        if (r.kind === "progress") progressed = true;
        if (r.kind === "out") dropped.push(x);
      }
      const survivors = states.filter((x) => !x.state.out);
      if (dropped.length && !survivors.length) {
        const best = [...dropped].sort((a, b) => b.route.rating - a.route.rating)[0];
        return { step: "foul", error: best.state.out?.error, message: best.state.out?.message };
      }
      if (progressed) return { step: "progress" };
      return { step: dropped.length ? "deviation" : "idle" };
    },

    progress: () => states.map(view),
    candidates: () => states.filter((x) => !x.state.out).map(view),

    allowedNext(routeId) {
      const x = states.find((s) => s.route.id === routeId);
      if (!x || x.state.out) return [];
      return x.route.milestones.filter((m) => !x.state.passed.includes(m.id)
        && blockedBy(x.route, x.state, m, m.scene ?? x.state.visit.scene) === null);
    },
  };
}

/** Routes walked by a finished run: every milestone passed, best first (higher rating). */
export function walkedRoutes(progress: RouteProgress[]): RouteProgress[] {
  return progress
    .filter((p) => !p.out && p.route.milestones.every((m) => p.passed.includes(m.id)))
    .sort((a, b) => b.route.rating - a.route.rating);
}
