/**
 * @module scripts/dev/demo-analytics/sim-runs
 * @description Synthetic runs of a «Сценарий в ИС» question for a synthetic LMS report export (PRD-54 format), for
 * ANY scenario whose routes are walked by the pointer, keys and fields — not tied to one demo.
 *
 * A run is PLAYED, not drawn: the import replays the protocol (`shared/sim/replay`) and grades what it leads to,
 * so a forged result would be graded differently. The way through comes from the scenario itself: `routeCost` of
 * `shared/sim/optimum` — the search the editor's optimum uses — finds the walk of each declared route once, and
 * every run repeats that walk in the real engine (`createRun`), with what a participant of ability `theta` adds to
 * it:
 * - misses: clicks on spots of the scene that hold no zone, near the zone the step needs — more for the weaker;
 * - wrong values: a text field first committed with a wrong value, then corrected (never on a field whose wrong
 *   value is a fault);
 * - giving up: the weaker sometimes leave the run before its last step;
 * - the route: of several declared routes the stronger more often take the better rated one.
 *
 * What a walk may contain: zone actions (click, double click, right click), key bindings, focus steps and field
 * commits. A zone the walk does from the keyboard (Tab, Enter) is clicked instead, and its focus steps are skipped:
 * a participant may take the mouse where the cheapest walk takes the keyboard. The value of a typed text field comes from the scenario — a literal rule of the field's own check or of a
 * goal check on it — or from the caller (`textValue`). A route whose walk needs anything else (menus, focus steps,
 * consoles, hover, drag) is left out with the reason; a scenario without a walkable route is refused by
 * {@link planScenario}.
 *
 * The cells follow what the package writes: the `performance` interaction with the share of the price in
 * «Результат» and the counters in «Полученный ответ», and the protocol in `sim_<question>_<n>` blocks.
 *
 * Deterministic: all randomness comes from the `rand` the caller passes.
 */
import { createRun, type ClickKind, type SimRun } from "../../../shared/sim/engine";
import { boundsOf, contains } from "../../../shared/sim/geometry";
import { routeCost, FIELD_STEP, type PathStep } from "../../../shared/sim/optimum";
import { playable, type PlayableScenario } from "../../../shared/sim/variant";
import { encodeProtocol, protocolChunks, SIM_PROTOCOL_PREFIX } from "../../../shared/sim/protocol-codec";
import { simulationRatio } from "../../../shared/sim/scoring";
import type { ConditionAtom, FieldDef, FieldValue, SimResult, When } from "../../../shared/sim/contract";
import type { AnswerRuleSet } from "../../../shared/answer-check/rules";
import type { ScenarioInput } from "../../../shared/sim/upgrade";

/** One interaction of an export row: type, seconds, outcome, answer — the four sub-columns of a block. */
export interface ExportCell {
  type: string;
  seconds: number | null;
  result: string;
  answer: string;
}

/** The walk of one declared route, found once and repeated by every run. */
export interface RoutePlan {
  route: string;
  /** The author's rating of the route, in (0; 1]. */
  rating: number;
  steps: PathStep[];
}

/** What a scenario is played by: the walkable routes and the values typed into text fields. */
export interface ScenarioPlan {
  play: PlayableScenario;
  routes: RoutePlan[];
  /** Correct value of every typed text field a walk commits. */
  texts: Map<string, string>;
  /** Routes left out, with the reason. */
  skipped: Array<{ route: string; reason: string }>;
}

/** Options of {@link planScenario}. */
export interface PlanOptions {
  /** Device id; default — the first device. */
  device?: string;
  /** Value of a typed text field the scenario does not spell out; `undefined` — not known. */
  textValue?: (fieldId: string) => string | undefined;
}

/** Thrown when no route of the scenario can be walked; the message names why for each route. */
export class ScenarioPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScenarioPlanError";
  }
}

// ─── Planning ────────────────────────────────────────────────────────────────

/** Prefix of a focus step of a walk (`focus:Tab`): a run clicks instead, so such a step is skipped. */
const FOCUS_STEP = "focus:";

/**
 * A literal value that passes a rule set: the first wildcard rule without wildcards, or an `eq` number.
 * @param set The rule set.
 * @returns The value, or `undefined` when no rule spells one out.
 */
function literalOf(set: AnswerRuleSet | undefined): string | undefined {
  if (!set || !Array.isArray(set.rules)) return undefined;
  for (const rule of set.rules) {
    if (rule.kind === "text" && rule.match === "wildcard" && !/[*?]/.test(rule.value)) return rule.value;
    if (rule.kind === "number" && rule.op === "eq") return String(rule.value);
  }
  return undefined;
}

/**
 * The atoms of a condition, flattened.
 * @param when The condition.
 * @returns Its atoms.
 */
function atomsIn(when: When): ConditionAtom[] {
  if ("all" in when && Array.isArray(when.all)) return when.all;
  if ("any" in when && Array.isArray(when.any)) return when.any;
  return [when as ConditionAtom];
}

/**
 * The correct value of a typed text field, as the scenario spells it out.
 * @param play The scenario.
 * @param def The field.
 * @returns The value; `""` when nothing checks the field (any text passes); `undefined` when a check exists but
 *   names no literal value.
 */
function scenarioText(play: PlayableScenario, def: FieldDef): string | undefined {
  const goalSets = (play.goal?.checks ?? [])
    .flatMap((c) => atomsIn(c.when))
    .filter((a): a is { field: string; check: AnswerRuleSet } => "field" in a && "check" in a && a.field === def.id)
    .map((a) => a.check);
  const own = def.correct && typeof def.correct === "object" ? (def.correct as AnswerRuleSet) : undefined;
  const sets = [...goalSets, ...(own ? [own] : [])];
  if (!sets.length) return "";
  for (const set of sets) {
    const value = literalOf(set);
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * Why a step cannot be repeated by this module, if it cannot.
 * @param play The scenario.
 * @param step The step.
 * @returns The reason, or `null` when the step is playable.
 */
function unplayable(play: PlayableScenario, step: PathStep): string | null {
  const scene = play.scenes.find((s) => s.id === step.scene);
  if (!scene) return `нет сцены ${step.scene}`;
  if (step.action.startsWith(FIELD_STEP) || step.action.startsWith(FOCUS_STEP)) return null;
  const zone = (scene.zones ?? []).find((z) => z.id === step.action);
  if (zone) {
    const action = zone.action ?? "click";
    return action === "hover" || action === "drag" ? `зона «${zone.id}»: действие ${action}` : null;
  }
  if ((scene.keys ?? []).some((k) => k.id === step.action)) return null;
  return `шаг «${step.action}» на сцене ${step.scene}`;
}

/**
 * Find the walk of every declared route of the scenario once.
 * @param input The stored scenario of the question.
 * @param options Device and the caller's text values.
 * @returns The plan.
 * @throws {ScenarioPlanError} When no route can be walked.
 */
export function planScenario(input: ScenarioInput, options: PlanOptions = {}): ScenarioPlan {
  const play = playable(input, options.device);
  const fields = new Map(play.fields.map((f) => [f.id, f]));
  const routes: RoutePlan[] = [];
  const skipped: ScenarioPlan["skipped"] = [];
  const texts = new Map<string, string>();
  if (!play.routes.length) throw new ScenarioPlanError("У сценария нет объявленных маршрутов: пройти его не по чему");
  for (const route of play.routes) {
    const search = routeCost(play, route);
    if (search.status !== "found") {
      skipped.push({ route: route.id, reason: search.status === "limit" ? "поиск упёрся в предел состояний" : "маршрут не доходит до финала" });
      continue;
    }
    let reason: string | null = null;
    const own = new Map<string, string>();
    for (const step of search.steps) {
      reason = unplayable(play, step);
      if (reason) break;
      if (!step.action.startsWith(FIELD_STEP) || step.value !== undefined) continue;
      const id = step.action.slice(FIELD_STEP.length);
      const def = fields.get(id);
      const value = options.textValue?.(id) ?? (def ? scenarioText(play, def) : undefined);
      if (value === undefined) {
        reason = `не известно, что вводить в поле «${id}»`;
        break;
      }
      own.set(id, value === "" ? "Текст" : value);
    }
    if (reason) {
      skipped.push({ route: route.id, reason });
      continue;
    }
    for (const [id, value] of own) texts.set(id, value);
    routes.push({ route: route.id, rating: route.rating, steps: search.steps });
  }
  if (!routes.length) {
    throw new ScenarioPlanError(`Ни один маршрут не проигрывается: ${skipped.map((s) => `«${s.route}» — ${s.reason}`).join("; ")}`);
  }
  return { play, routes, texts, skipped };
}

// ─── Playing ─────────────────────────────────────────────────────────────────

/** Randomness of a run, all of it from the caller's generator. */
interface Dice {
  rand: () => number;
  chance(p: number): boolean;
  normal(): number;
  /** Whole seconds, log-normal around the median, at least one. */
  seconds(median: number): number;
}

/**
 * The dice over a generator.
 * @param rand A generator of numbers in [0, 1).
 * @returns The dice.
 */
function dice(rand: () => number): Dice {
  const normal = (): number => {
    const u = Math.max(rand(), 1e-9);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
  };
  return {
    rand,
    chance: (p) => rand() < p,
    normal,
    seconds: (median) => Math.max(1, Math.round(median * Math.exp(0.35 * normal()))),
  };
}

const logistic = (x: number): number => 1 / (1 + Math.exp(-x));

/**
 * A spot of the current scene that holds no zone, near the given box: where a participant who looks for the
 * right control clicks first.
 * @param run The run.
 * @param near The box the step needs, or `null` — anywhere on the stage.
 * @param d The dice.
 * @returns The spot, or `null` when ten tries found only zones.
 */
function missSpot(run: SimRun, near: { x: number; y: number; w: number; h: number } | null, d: Dice): [number, number] | null {
  const stage = run.stage();
  const zones = run.scene().zones ?? [];
  for (let i = 0; i < 10; i += 1) {
    const cx = near ? near.x + near.w / 2 : d.rand() * stage.w;
    const cy = near ? near.y + near.h / 2 : d.rand() * stage.h;
    const spread = near ? Math.max(60, near.w) : 0;
    const x = Math.round(Math.min(stage.w - 1, Math.max(0, cx + spread * d.normal())));
    const y = Math.round(Math.min(stage.h - 1, Math.max(0, cy + spread * 0.6 * d.normal())));
    if (!zones.some((z) => contains(z, x, y))) return [x, y];
  }
  return null;
}

/**
 * A wrong text for a field: the right one spoiled the way a hurried participant spoils it.
 * @param right The right value.
 * @param d The dice.
 * @returns A different value.
 */
function spoiled(right: string, d: Dice): string {
  if (/^\d+$/.test(right)) return String(Number(right) + 1 + Math.floor(d.rand() * 9));
  if (right.length > 3 && d.chance(0.5)) return right.slice(0, -1);
  return `${right}${right.length ? right[right.length - 1] : "x"}`;
}

/**
 * Pick the route of one run: of several, the stronger more often take the better rated one.
 * @param plan The plan.
 * @param theta Ability.
 * @param d The dice.
 * @returns The route's walk.
 */
function pickRoute(plan: ScenarioPlan, theta: number, d: Dice): RoutePlan {
  const weights = plan.routes.map((r) => r.rating ** (1 + 3 * Math.max(0, theta)));
  let r = d.rand() * weights.reduce((s, w) => s + w, 0);
  for (let i = 0; i < weights.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return plan.routes[i];
  }
  return plan.routes[plan.routes.length - 1];
}

/**
 * Play one run of the scenario the way a participant of ability `theta` would.
 * @param plan The plan from {@link planScenario}.
 * @param theta Ability on the logistic scale: 0 — average, +1 — strong, −1 — weak.
 * @param rand A generator of numbers in [0, 1); the run draws all its randomness from it.
 * @returns The engine's result.
 */
export function playRun(plan: ScenarioPlan, theta: number, rand: () => number): SimResult {
  const d = dice(rand);
  let now = 0;
  const run = createRun(plan.play, { now: () => now });
  const route = pickRoute(plan, theta, d);
  const missRate = Math.min(0.6, Math.max(0.04, 0.5 - 0.3 * theta));
  const wrongRate = Math.min(0.4, Math.max(0.03, 0.3 - 0.2 * theta));
  const quitRate = 0.25 * logistic(-1.6 * (theta + 0.5));
  const fields = new Map(plan.play.fields.map((f) => [f.id, f]));
  const last = route.steps.length - 1;

  route.steps.forEach((step, i) => {
    if (run.done() || run.scene().id !== step.scene || step.action.startsWith(FOCUS_STEP)) return;
    if (i === last && d.chance(quitRate)) {
      now += d.seconds(8) * 1000;
      run.exit();
      return;
    }
    if (step.action.startsWith(FIELD_STEP)) {
      const id = step.action.slice(FIELD_STEP.length);
      const def = fields.get(id);
      const via = step.via === "paste" ? "paste" : step.via === "key" ? "key" : "type";
      let value: FieldValue | undefined = step.value;
      if (value === undefined) {
        const right = plan.texts.get(id) ?? "Текст";
        if (!def?.inputFault && d.chance(wrongRate)) {
          now += d.seconds(10) * 1000;
          run.commitField(id, spoiled(right, d), via);
        }
        value = right;
      }
      now += d.seconds(def?.kind === "text" ? 10 : 4) * 1000;
      run.commitField(id, value, via);
      return;
    }
    const zone = (run.scene().zones ?? []).find((z) => z.id === step.action);
    if (!zone) {
      const key = (run.scene().keys ?? []).find((k) => k.id === step.action);
      if (key) {
        now += d.seconds(4) * 1000;
        run.key(key.keys);
      }
      return;
    }
    const box = boundsOf(zone);
    // Misses before the right click: more for the weaker, a run of them stops at random.
    while (d.chance(missRate)) {
      const spot = missSpot(run, d.chance(0.7) ? box : null, d);
      if (!spot) break;
      now += d.seconds(5) * 1000;
      run.click(spot[0], spot[1]);
      if (d.chance(0.3)) break;
    }
    now += d.seconds(7) * 1000;
    const kind = (zone.action ?? "click") as ClickKind;
    run.click(Math.round(box.x + box.w / 2 + 0.2 * box.w * (d.rand() - 0.5)), Math.round(box.y + box.h / 2), kind);
  });
  if (!run.done()) {
    now += 3000;
    run.exit();
  }
  return run.result();
}

// ─── Export cells ────────────────────────────────────────────────────────────

/**
 * The run's `performance` steps, as the package writes them into «Полученный ответ».
 * @param result The run.
 * @returns The steps string.
 */
export function simSteps(result: SimResult): string {
  const c = result.counts;
  const share = result.goal && typeof result.goal.share === "number" ? Math.round(result.goal.share * 100) : 0;
  return [
    `outcome[.]${result.outcome}`,
    `goal[.]${share}`,
    `misses[.]${c.misses ?? 0}`,
    `blocked[.]${c.blocked ?? 0}`,
    `wrong[.]${c.wrongValues ?? 0}`,
    `detours[.]${c.detours ?? 0}`,
    `traps[.]${c.traps ?? 0}`,
    `hints[.]${c.hints ?? 0}`,
  ].join("[,]");
}

/**
 * The export blocks of one run: the question's `performance` interaction and its protocol blocks.
 * @param questionId Id of the «Сценарий» question.
 * @param result The run.
 * @returns The share of the price earned (0..1) and the cells by block id, in column order.
 */
export function simCells(questionId: string, result: SimResult): { ratio: number; cells: Array<[string, ExportCell]> } {
  const ratio = simulationRatio(result);
  const cells: Array<[string, ExportCell]> = [
    [`q_${questionId}`, { type: "performance", seconds: Math.round(result.durationMs / 1000), result: String(Math.round(ratio * 10000) / 10000), answer: simSteps(result) }],
  ];
  protocolChunks(encodeProtocol(result.events, result.durationMs)).forEach((chunk, i) => {
    cells.push([`${SIM_PROTOCOL_PREFIX}${questionId}_${i + 1}`, { type: "other", seconds: null, result: "neutral", answer: chunk }]);
  });
  return { ratio, cells };
}
