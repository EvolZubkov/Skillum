/**
 * @module shared/sim/engine
 *
 * The state machine of one scenario run — framework-free and DOM-free, so the web host, the SCORM
 * package, the server's replay and the tests drive the very same logic (the PRD-12 rule: one
 * engine, no per-host copies). Contract version 3, `docs/specs/sim-scenario/exchange-format.md`,
 * section 8.
 *
 * The host translates what the participant does into calls — `click`, `key`, `commitField`,
 * `trigger`, `exit`, `declare`, `timeout` — and redraws from the run's state after each one.
 * Coordinates are STAGE pixels: the host divides pointer coordinates by its scale first.
 *
 * Time. Reactions may be delayed (`delayMs`). The run keeps them in a queue and fires what is due
 * at the start of every call, by its clock (`now`); the host also calls `tick()` when `nextDue()`
 * comes, so a delayed reaction happens while the participant waits. The server's replay injects
 * the protocol's timestamps as the clock, and the same reactions fire at the same moments. Leaving
 * a scene cancels its pending reactions; a delayed reaction is not an action.
 *
 * Rules:
 * - a click is resolved against the visible, active zones of the current scene with their shapes;
 *   on overlap the zone earlier in the array wins; past every zone — a miss: an idle step that
 *   costs a click and is not an error (decision 57);
 * - an event runs the reactions of its first branch whose condition holds; none — `otherwise`,
 *   which for a zone action or a key binding is the fault «отказ системы» (`blocked`);
 * - a field commits on Enter, Tab or leaving it, a choice and a check on choosing; with
 *   «Неверный ввод — сбой» a wrong value is a fault; then its `onCommit` reactions run; a text
 *   field with a `mask` stores the value passed through the mask (`shared/sim/mask`);
 * - `finish` ends the run, judged by the goal checks (a research scenario — its finale); `fail`
 *   fails it at once; a route foul fails it with the route's error;
 * - every action is one step of behaviour — progress, idle, fault, deviation, foul
 *   (v2-design.md, subsection 2.3) — decided by the route tracker (`./routes`); after
 *   `hints.afterStalls` steps without progress in a row the run raises a hint (`./hints`);
 * - element visibility is kept per element id for the whole run (the same id on neighbouring
 *   scenes is one thing); zones and field places — per scene.
 */
import {
  RESULT_FORMAT,
  RESULT_VERSION,
  type Box,
  type CheckResult,
  type Effect,
  type EventRef,
  type FieldDef,
  type FieldPlacement,
  type FieldValue,
  type KeyBinding,
  type Outcome,
  type Reactions,
  type Scene,
  type SimEvent,
  type SimResult,
  type Size,
  type Step,
  type Via,
  type ValueVia,
  type Zone,
} from "./contract";
import { checkField, checkTitle, holds, isBlank, isCorrect, type Commit, type ConditionState } from "./conditions";
import { actionCost, fieldCost, missCost } from "./costs";
import { boundsOf, contains, type ZoneShape } from "./geometry";
import { createRouteTracker, type RouteProgress, type RouteTracker } from "./routes";
import { findHint, type Hint } from "./hints";
import { applyMask } from "./mask";
import type { ScenarioInput } from "./upgrade";
import { playable, type PlayableScenario } from "./variant";

export type { Hint } from "./hints";

/** Default number of steps without progress before a hint shows (`settings.hints.afterStalls`). */
export const DEFAULT_HINT_AFTER = 3;

/** What a call did — the host uses it for feedback (the miss ring, the copy flash). */
export type Reaction =
  | { kind: "none" }
  | { kind: "action"; id: string; step: Step; sceneChanged: boolean }
  | { kind: "blocked"; id: string }
  | { kind: "miss"; x: number; y: number }
  | { kind: "value"; field: string; correct: boolean | null }
  | { kind: "select"; id: string; text: string }
  | { kind: "copy"; text: string }
  | { kind: "done"; outcome: Outcome };

/** The mouse actions the host reports by clicks. */
export type ClickKind = "click" | "dblclick" | "rightclick";

/** Options of a run. */
export interface RunOptions {
  /** Clock, injectable for tests and the replay. */
  now?: () => number;
  /** The device to play (`variants[].id`); the first one by default. */
  device?: string;
  /**
   * The scene the run enters first instead of the scenario's start — the author's test run «from
   * the selected scene». Fields start with their initial values; an unknown id falls back to the start.
   */
  startScene?: string;
}

/** The counters the participant may see (decision 121). */
export interface ParticipantCounters {
  /** Accepted actions. */
  actions: number;
  /** Faults: system refusals and wrong values. */
  errors: number;
  /** Steps without progress: misses, actions without a milestone, a passed milestone again. */
  idle: number;
}

/** One live run of a scenario. */
export interface SimRun {
  readonly scenario: PlayableScenario;
  /** The current scene. */
  scene(): Scene;
  /** Stage size of the current scene. */
  stage(): Size;
  /** Is an object of the current scene shown: an element `<id>`, `zone:<id>`, `field:<field>`? */
  isVisible(target: string): boolean;
  /** Is a zone of the current scene active now: shown, and its element (if any) shown? */
  isActive(zone: Zone): boolean;
  /** The current value of a field as a string: text; `true` / `false`; an option's value; '' when empty. */
  value(fieldId: string): string;
  /** The current value of a field as stored. */
  fieldValue(fieldId: string): FieldValue | undefined;
  /** Did the last committed value of the field fail its correct value? */
  isWrong(fieldId: string): boolean;
  /** Was the operation marked? */
  isDone(operationId: string): boolean;
  /** The selected copyable zone, if any. */
  selection(): string | null;
  /** The active hint, if any. */
  hint(): Hint | null;
  /** The counters the participant may see. */
  counters(): ParticipantCounters;
  /** The declared routes with their progress: candidates, passed milestones, the dropped ones. */
  routes(): RouteProgress[];
  /** Has the run ended? */
  done(): boolean;
  /** Run time (ms) at which the next delayed reaction is due; `null` — none pending. */
  nextDue(): number | null;
  /** Fire the delayed reactions that are due; `true` when something changed. */
  tick(): boolean;
  click(x: number, y: number, kind?: ClickKind): Reaction;
  key(combo: string): Reaction;
  /**
   * Commit a field of the current scene: text — typed or pasted; a check — `true` / `false`; a
   * choice — an option's value.
   */
  commitField(fieldId: string, value: FieldValue, via?: ValueVia): Reaction;
  /**
   * Perform the zone or key binding `id` of the CURRENT scene as the participant did — hover and
   * drag from the host, every action from the replay. `null` when the current scene has no such
   * active action: a protocol that names one is not a protocol of this scenario.
   */
  trigger(id: string, via?: Via): Reaction | null;
  /** Replay: a click past every zone at stage point `(x, y)`. */
  missAt(x: number, y: number): Reaction;
  exit(): Reaction;
  /** «Я закончил» of a research scenario; does nothing in a control one or when switched off. */
  declare(): Reaction;
  timeout(): Reaction;
  result(): SimResult;
}

/** Does the zone take this kind of click? A copyable zone is selected by a double or right click. */
function accepts(z: Zone, kind: ClickKind): boolean {
  if (z.copyText !== undefined) return kind === "dblclick" || kind === "rightclick";
  return (z.action ?? "click") === kind;
}

/** The geometry part of a zone. */
export function shapeOf(z: Zone): ZoneShape {
  if (z.shape === "polygon") return { shape: "polygon", points: z.points.map((p) => [p[0], p[1]]) };
  if (z.shape === "ellipse") return { shape: "ellipse", x: z.x, y: z.y, w: z.w, h: z.h };
  return z.radius ? { x: z.x, y: z.y, w: z.w, h: z.h, radius: z.radius } : { x: z.x, y: z.y, w: z.w, h: z.h };
}

/** A field value as the result stores it. */
export function valueText(value: FieldValue | undefined): string {
  return value === undefined ? "" : String(value);
}

/** A delayed reaction waiting for its time. */
interface Pending {
  due: number;
  seq: number;
  effect: Effect;
  /** The scene whose event scheduled it: leaving the scene cancels it. */
  scene: string;
  /** The event it belongs to, for the protocol of a delayed `fail`. */
  source: string;
}

/** How the run ended. */
interface Finished {
  outcome: Outcome;
  at: number;
  goal: SimResult["goal"];
  finale: NonNullable<SimResult["finale"]> | null;
}

/**
 * Start a run of a scenario.
 *
 * @param input A scenario that passed the checks, or its flattened view.
 * @param options Clock and device.
 * @returns The live run.
 */
export function createRun(input: ScenarioInput | PlayableScenario, options: RunOptions = {}): SimRun {
  const scenario = playable(input, options.device);
  const now = options.now ?? (() => Date.now());
  const t0 = now();
  const startedAt = new Date().toISOString();
  const scenes = new Map(scenario.scenes.map((s) => [s.id, s]));
  const fieldDefs = new Map<string, FieldDef>(scenario.fields.map((f) => [f.id, f]));
  const costs = scenario.settings.costs;
  const hintsOn = scenario.settings.hints?.enabled !== false;
  const hintAfter = scenario.settings.hints?.afterStalls ?? DEFAULT_HINT_AFTER;

  let current = (options.startScene !== undefined ? scenes.get(options.startScene) : undefined) ?? (scenes.get(scenario.start) as Scene);
  const values = new Map<string, FieldValue>();
  const wrong = new Set<string>();
  for (const f of fieldDefs.values()) {
    if (f.initial !== undefined) values.set(f.id, f.initial);
    else if (f.kind === "check") values.set(f.id, false);
  }
  /** Element visibility by id for the whole run; zones and field places by `<scene>/<target>`. */
  const visibility = new Map<string, boolean>();
  const operations: { id: string; t: number }[] = [];
  const events: SimEvent[] = [];
  const counts = { actions: 0, misses: 0, blocked: 0, wrongValues: 0, detours: 0, traps: 0, hints: 0 };
  const traps: SimResult["traps"] = [];
  let idleSteps = 0;
  let cost = 0;
  let stalls = 0;
  let hintOn: Hint | null = null;
  let selected: string | null = null;
  let finished: Finished | null = null;
  let pending: Pending[] = [];
  let seq = 0;

  const t = () => Math.max(0, Math.round(now() - t0));
  const key = (scene: string, target: string) => `${scene}/${target}`;

  function initiallyHidden(scene: Scene, target: string): boolean {
    if (target.startsWith("zone:")) return (scene.zones ?? []).find((z) => z.id === target.slice(5))?.hidden === true;
    if (target.startsWith("field:")) return (scene.fields ?? []).find((p) => p.field === target.slice(6))?.hidden === true;
    return (scene.elements ?? []).find((e) => e.id === target)?.hidden === true;
  }

  function visibleOn(scene: Scene, target: string): boolean {
    const own = target.startsWith("zone:") || target.startsWith("field:")
      ? visibility.get(key(scene.id, target))
      : visibility.get(target);
    return own ?? !initiallyHidden(scene, target);
  }

  function setVisible(target: string, on: boolean): void {
    if (target.startsWith("zone:") || target.startsWith("field:")) visibility.set(key(current.id, target), on);
    else visibility.set(target, on);
  }

  const isVisible = (target: string) => visibleOn(current, target);
  const isActive = (z: Zone) => isVisible(`zone:${z.id}`) && (z.element === undefined || isVisible(z.element));
  const placeActive = (p: FieldPlacement) =>
    isVisible(`field:${p.field}`) && (p.element === undefined || isVisible(p.element));

  function state(commit?: Commit): ConditionState {
    return {
      value: (f) => values.get(f),
      visible: isVisible,
      done: (op) => operations.some((o) => o.id === op),
      commit,
    };
  }

  const tracker: RouteTracker = createRouteTracker(scenario);

  // ── Ending ──

  function finish(f: Omit<Finished, "at">): void {
    if (finished) return;
    finished = { ...f, at: t() };
    hintOn = null;
    pending = [];
  }

  function judgeGoal(message: string | undefined): void {
    const checks: CheckResult[] = (scenario.goal?.checks ?? []).map((c, index) => ({
      index,
      title: checkTitle(c, scenario.fields, scenario.operations),
      field: checkField(c),
      passed: holds(c.when, state()),
      critical: c.critical !== false,
      weight: c.weight ?? 1,
    }));
    const total = checks.reduce((s, c) => s + c.weight, 0);
    const got = checks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0);
    const outcome: Outcome = checks.every((c) => c.passed)
      ? "success"
      : checks.some((c) => c.critical && !c.passed) ? "fail" : "partial";
    events.push({ t: t(), type: "goal", scene: current.id, outcome, end: "final" });
    finish({
      outcome,
      goal: { scene: current.id, ...(message ? { message } : {}), checks, share: total ? got / total : 1, end: "final" },
      finale: null,
    });
  }

  /** Fail the run at once: a «Провал» reaction or a route foul. */
  function abort(source: string, error: string | undefined, message: string | undefined): void {
    counts.traps += 1;
    const name = error ?? "";
    traps.push({ id: source, error: name, t: t() });
    events.push({ t: t(), type: "goal", scene: current.id, outcome: "fail", end: "abort", ...(name ? { error: name } : {}) });
    finish({
      outcome: "fail",
      goal: {
        scene: current.id, ...(message ? { message } : {}), checks: [], share: 0, end: "abort", ...(name ? { error: name } : {}),
      },
      finale: null,
    });
  }

  // ── Reactions ──

  /** The effects of the first branch that holds, or `otherwise`; `refused` — no branch held. */
  function choose(r: Reactions, commit?: Commit): { effects: Effect[]; refused: boolean } {
    const branches = r.branches ?? [];
    const s = state(commit);
    for (const b of branches) if (b.when === undefined || holds(b.when, s)) return { effects: b.effects, refused: false };
    if (branches.length === 0 && r.otherwise === undefined) return { effects: [], refused: false };
    return { effects: r.otherwise ?? [], refused: true };
  }

  /** Run effects in order: immediate ones now, delayed ones queued; stop after an end. */
  function apply(effects: Effect[], source: string): boolean {
    let moved = false;
    for (const e of effects) {
      if (finished) break;
      if (e.delayMs && e.delayMs > 0) {
        pending.push({ due: t() + e.delayMs, seq: seq++, effect: e, scene: current.id, source });
        continue;
      }
      if (perform(e, source)) moved = true;
    }
    return moved;
  }

  /** One effect; answers whether the scene changed. */
  function perform(e: Effect, source: string): boolean {
    if ("goto" in e) { enter(e.goto); return true; }
    if ("show" in e) setVisible(e.show, true);
    else if ("hide" in e) setVisible(e.hide, false);
    else if ("toggle" in e) setVisible(e.toggle, !isVisible(e.toggle));
    else if ("set" in e) {
      values.set(e.set, e.value);
      if (isCorrect(fieldDefs.get(e.set), e.value) === false) wrong.add(e.set);
      else wrong.delete(e.set);
    } else if ("clear" in e) {
      const def = fieldDefs.get(e.clear);
      if (def?.kind === "check") values.set(e.clear, false);
      else values.delete(e.clear);
      wrong.delete(e.clear);
    } else if ("operation" in e) {
      if (!operations.some((o) => o.id === e.operation)) {
        operations.push({ id: e.operation, t: t() });
        events.push({ t: t(), type: "op", scene: current.id, id: e.operation });
      }
    } else if ("finish" in e) {
      if (scenario.kind === "research") {
        const title = e.finish.finale ?? "";
        events.push({ t: t(), type: "goal", scene: current.id, outcome: "finale", finale: title, end: "final" });
        finish({ outcome: "finale", goal: null, finale: { scene: current.id, title, target: e.finish.target === true } });
      } else {
        judgeGoal(e.finish.message);
      }
    } else if ("fail" in e) {
      abort(source, e.fail.error, e.fail.message);
    }
    return false;
  }

  function enter(id: string): void {
    const next = scenes.get(id);
    if (!next || finished) return;
    const left = current.id;
    pending = pending.filter((p) => p.scene !== left);
    current = next;
    selected = null;
    events.push({ t: t(), type: "enter", scene: id });
    if (observe({ scene: id, on: "enter" }) === "progress") { stalls = 0; hintOn = null; }
    if (finished) return;
    if (next.onEnter) apply(choose(next.onEnter).effects, `enter:${id}`);
  }

  /** Fire what is due by the clock, in order of time and scheduling. */
  function settle(): boolean {
    let changed = false;
    for (;;) {
      if (finished) return changed;
      const at = t();
      const due = pending.filter((p) => p.due <= at).sort((a, b) => a.due - b.due || a.seq - b.seq)[0];
      if (!due) return changed;
      pending = pending.filter((p) => p !== due);
      perform(due.effect, due.source);
      changed = true;
    }
  }

  // ── Steps and hints ──

  /** Ask the route tracker what an event means; a foul fails the run. */
  function observe(e: { scene: string; on: EventRef; via?: string; commit?: Commit }): Step {
    const verdict = tracker.observe({ scene: e.scene, on: e.on, via: e.via, state: state(e.commit) });
    if (verdict.step === "deviation") counts.detours += 1;
    return verdict.step === "foul" ? (abort(verdict.source ?? sourceOf(e.on, e.scene), verdict.error, verdict.message), "foul") : verdict.step;
  }

  function sourceOf(on: EventRef, scene: string): string {
    if (on === "enter") return `enter:${scene}`;
    if ("zone" in on) return on.zone;
    if ("key" in on) return on.key;
    if ("field" in on) return on.field;
    return `${on.menu}/${on.item}`;
  }

  /** Count a step: progress resets the stall counter, every other step adds to it. */
  function stepped(step: Step | "fault" | "miss"): void {
    if (step === "progress") {
      stalls = 0;
      hintOn = null;
      return;
    }
    if (step === "idle" || step === "miss") idleSteps += 1;
    if (step === "foul") return;
    stalls += 1;
    if (hintsOn && !hintOn && !finished && stalls >= hintAfter) {
      hintOn = findHint({ scenario, scene: current, tracker, values, wrong, isVisible, isActive, placeActive });
      if (hintOn) {
        counts.hints += 1;
        events.push({ t: t(), type: "hint", scene: current.id, target: hintOn.target });
      }
    }
  }

  // ── Actions ──

  function act(a: Zone | KeyBinding, via: Via): Reaction {
    const isKey = "keys" in a;
    const on: EventRef = isKey ? { key: a.id } : { zone: a.id };
    const scene = current.id;
    const { effects, refused } = choose(a);
    if (refused) {
      counts.blocked += 1;
      events.push({ t: t(), type: "blocked", scene, id: a.id, ...(via === "keyboard" ? { via } : {}) });
      apply(effects, a.id);
      stepped("fault");
      return finished ? { kind: "done", outcome: (finished as Finished).outcome } : { kind: "blocked", id: a.id };
    }
    counts.actions += 1;
    cost += actionCost(a, costs, via);
    const index = events.length;
    events.push({ t: t(), type: "action", scene, id: a.id, ...(via === "keyboard" ? { via } : {}) });
    const step = observe({ scene, on, via });
    const ends = effects.find((e) => !e.delayMs && "fail" in e);
    const finalStep: Step = finished || ends ? "foul" : step;
    const error = finished ? traps[traps.length - 1]?.error : ends && "fail" in ends ? ends.fail.error : undefined;
    events[index] = withStep(events[index], finalStep, error);
    if (!finished) {
      const moved = apply(effects, a.id);
      stepped(finalStep);
      if (finished) return { kind: "done", outcome: (finished as Finished).outcome };
      return { kind: "action", id: a.id, step: finalStep, sceneChanged: moved };
    }
    return { kind: "done", outcome: (finished as Finished).outcome };
  }

  function miss(x: number, y: number): Reaction {
    counts.misses += 1;
    cost += missCost(costs);
    events.push({ t: t(), type: "miss", scene: current.id, x: Math.round(x), y: Math.round(y) });
    selected = null;
    stepped("miss");
    return { kind: "miss", x, y };
  }

  const run: SimRun = {
    scenario,
    scene: () => current,
    stage: () => scenario.stage,
    isVisible,
    isActive,
    value: (id) => valueText(values.get(id)),
    fieldValue: (id) => values.get(id),
    isWrong: (id) => wrong.has(id),
    isDone: (id) => operations.some((o) => o.id === id),
    selection: () => selected,
    hint: () => hintOn,
    counters: () => ({ actions: counts.actions, errors: counts.blocked + counts.wrongValues, idle: idleSteps }),
    routes: () => tracker.progress(),
    done: () => !!finished,
    nextDue: () => (finished || !pending.length ? null : Math.min(...pending.map((p) => p.due))),
    tick: () => settle(),

    click(x, y, kind = "click") {
      settle();
      if (finished) return { kind: "none" };
      // Overlap is resolved among the zones that take this kind of click: a single click over a
      // double-click zone still reaches the click zone beneath it.
      const under = (current.zones ?? []).filter((z) => isActive(z) && contains(z, x, y));
      const zone = under.find((z) => accepts(z, kind));
      if (zone) {
        if (zone.copyText !== undefined) {
          selected = zone.id;
          return { kind: "select", id: zone.id, text: zone.copyText };
        }
        return act(zone, "pointer");
      }
      // The two clicks of a double click were already judged one by one; a click on a zone that
      // waits for another action (double click, hover, drag) is not a miss either.
      if (kind === "dblclick" || under.length) return { kind: "none" };
      return miss(x, y);
    },

    key(combo) {
      settle();
      if (finished) return { kind: "none" };
      const binding = (current.keys ?? []).find((k) => k.keys === combo);
      if (binding) return act(binding, "keyboard");
      if ((combo === "Ctrl+C" || combo === "Meta+C") && selected) {
        const zone = (current.zones ?? []).find((z) => z.id === selected);
        if (zone?.copyText !== undefined) {
          events.push({ t: t(), type: "copy", scene: current.id, id: zone.id });
          return { kind: "copy", text: zone.copyText };
        }
      }
      // An undescribed combination does nothing: it may have been pressed out of habit.
      return { kind: "none" };
    },

    commitField(fieldId, value, via) {
      settle();
      if (finished) return { kind: "none" };
      const place = (current.fields ?? []).find((p) => p.field === fieldId);
      const def = fieldDefs.get(fieldId);
      if (!place || !def || place.editable === false || !placeActive(place)) return { kind: "none" };
      if (def.kind === "text" && (typeof value !== "string" || def.fill === "effect")) return { kind: "none" };
      if (def.kind === "check" && typeof value !== "boolean") return { kind: "none" };
      if (def.kind === "choice" && !(typeof value === "string" && (def.options ?? []).some((o) => o.value === value))) return { kind: "none" };
      if (via === "paste" && !def.allowPaste) return { kind: "none" };
      // A masked text field stores its value with the constants; the checks judge that form.
      if (def.kind === "text" && def.mask && typeof value === "string") value = applyMask(def.mask, value);
      counts.actions += 1;
      cost += fieldCost(costs);
      values.set(fieldId, value);
      const blankText = def.kind === "text" && isBlank(value);
      const correct = blankText ? null : isCorrect(def, value);
      if (correct === false) wrong.add(fieldId);
      else wrong.delete(fieldId);
      events.push({
        t: t(), type: "value", scene: current.id, field: fieldId, value: valueText(value), correct,
        ...(via === "paste" ? { via } : {}),
      });
      const commit: Commit = { field: fieldId, value, correct };
      const fault = def.inputFault === true && correct === false;
      if (fault) counts.wrongValues += 1;
      const step = observe({ scene: current.id, on: { field: fieldId }, via: via ?? "type", commit });
      if (finished) return { kind: "done", outcome: (finished as Finished).outcome };
      if (place.onCommit) apply(choose(place.onCommit, commit).effects, fieldId);
      stepped(fault ? "fault" : step);
      if (hintOn?.target === `field:${fieldId}` && correct !== false) hintOn = null;
      if (finished) return { kind: "done", outcome: (finished as Finished).outcome };
      return { kind: "value", field: fieldId, correct };
    },

    trigger(id, via = "pointer") {
      settle();
      if (finished) return null;
      const zone = (current.zones ?? []).find((z) => z.id === id);
      if (zone) return zone.copyText === undefined && isActive(zone) ? act(zone, via) : null;
      const binding = (current.keys ?? []).find((k) => k.id === id);
      return binding ? act(binding, "keyboard") : null;
    },

    missAt(x, y) {
      settle();
      if (finished) return { kind: "none" };
      return miss(x, y);
    },

    exit() {
      settle();
      if (finished) return { kind: "none" };
      events.push({ t: t(), type: "exit" });
      finish({ outcome: "exited", goal: null, finale: null });
      return { kind: "done", outcome: "exited" };
    },

    declare() {
      settle();
      if (finished || scenario.kind !== "research" || scenario.settings.finishButton === false) return { kind: "none" };
      events.push({ t: t(), type: "declare" });
      finish({ outcome: "declared", goal: null, finale: null });
      return { kind: "done", outcome: "declared" };
    },

    timeout() {
      if (finished) return { kind: "none" };
      events.push({ t: t(), type: "timeout" });
      finish({ outcome: "timeout", goal: null, finale: null });
      return { kind: "done", outcome: "timeout" };
    },

    result() {
      const fields: Record<string, string> = {};
      for (const [id, v] of values) if (!(typeof v === "string" && v === "")) fields[id] = valueText(v);
      return {
        format: RESULT_FORMAT,
        version: RESULT_VERSION,
        scenario: { title: scenario.meta.title },
        variant: scenario.device,
        device: scenario.deviceId,
        startedAt,
        durationMs: finished ? finished.at : t(),
        outcome: finished?.outcome ?? "exited",
        goal: finished?.goal ?? null,
        finale: finished?.finale ?? null,
        counts: { ...counts },
        cost,
        traps: traps.slice(),
        ...(scenario.kind === "control" ? { operations: operations.slice() } : {}),
        fields,
        events: events.slice(),
      };
    },
  };

  events.push({ t: 0, type: "enter", scene: current.id });
  if (observe({ scene: current.id, on: "enter" }) === "progress") stalls = 0;
  if (!finished && current.onEnter) apply(choose(current.onEnter).effects, `enter:${current.id}`);
  return run;
}

/** An action event with its step and the legacy role (result-format.md, section 4.1). */
function withStep(event: SimEvent, step: Step, error: string | undefined): SimEvent {
  if (event.type !== "action") return event;
  const role = step === "progress" ? "path" : step === "deviation" ? "detour" : step === "foul" ? "trap" : undefined;
  return { ...event, step, ...(role ? { role } : {}), ...(step === "foul" && error ? { error } : {}) };
}

export { boundsOf };
export { placeBox } from "./hints";
