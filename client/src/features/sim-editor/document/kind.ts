/**
 * @module features/sim-editor/document/kind
 * @description Changing the kind of a scenario, «Контрольный» ↔ «Исследовательский» (decisions Э4-18, Э7-4; card
 * 8.21). Format v3 gives a research scenario no goal and no operations, and a control scenario no finale names: the
 * change removes what the new kind cannot hold, as one edit. `kindLosses` names it for the confirmation; with nothing
 * to lose the window changes the kind at once.
 */
import type { Effect, Scenario, ScenarioKind } from "@shared/sim/contract";

/** What a change of kind removes. */
export interface KindLosses {
  /** Goal checks (to research). */
  checks: number;
  /** Operations (to research). */
  operations: number;
  /** «Отметить операцию» reactions (to research). */
  operationEffects: number;
  /** Distinct finale names (to control). */
  finales: string[];
  /** «Целевой финал» marks (to control). */
  targets: number;
  /** `settings.finishButton` is set (to control). */
  finishButton: boolean;
}

/** The keys whose arrays hold reactions, wherever they stand in the document. */
const EFFECT_LISTS = new Set(["effects", "otherwise"]);

/**
 * Rebuilds every reaction list of a value: `fn` returns the reaction to keep (maybe changed) or `null` to drop it.
 *
 * @param value - A part of the document.
 * @param fn - The rule.
 * @returns The part, shared where nothing changed.
 */
function mapEffects(value: unknown, fn: (e: Effect) => Effect | null): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((x) => {
      const y = mapEffects(x, fn);
      if (y !== x) changed = true;
      return y;
    });
    return changed ? out : value;
  }
  if (!value || typeof value !== "object") return value;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    let next: unknown;
    if (EFFECT_LISTS.has(k) && Array.isArray(v) && v.every((e) => e && typeof e === "object" && !Array.isArray(e))) {
      const list: Effect[] = [];
      let touched = false;
      for (const e of v as Effect[]) {
        const r = fn(e);
        if (r !== e) touched = true;
        if (r) list.push(r);
      }
      next = touched ? list : v;
    } else {
      next = mapEffects(v, fn);
    }
    if (next !== v) changed = true;
    out[k] = next;
  }
  return changed ? out : value;
}

/**
 * Every reaction of the document, read only.
 *
 * @param s - The scenario.
 * @returns The reactions.
 */
function allEffects(s: Scenario): Effect[] {
  const out: Effect[] = [];
  mapEffects({ variants: s.variants, menus: s.menus }, (e) => {
    out.push(e);
    return e;
  });
  return out;
}

/**
 * What changing the kind to `to` removes. The same kind loses nothing.
 *
 * @param s - The scenario.
 * @param to - The new kind.
 * @returns The losses.
 */
export function kindLosses(s: Scenario, to: ScenarioKind): KindLosses {
  const none: KindLosses = { checks: 0, operations: 0, operationEffects: 0, finales: [], targets: 0, finishButton: false };
  if (s.kind === to) return none;
  const effects = allEffects(s);
  if (to === "research") {
    return {
      ...none,
      checks: s.goal?.checks.length ?? 0,
      operations: s.operations?.length ?? 0,
      operationEffects: effects.filter((e) => "operation" in e).length,
    };
  }
  const finishes = effects.flatMap((e) => ("finish" in e ? [e.finish] : []));
  return {
    ...none,
    finales: [...new Set(finishes.map((f) => f.finale?.trim()).filter((x): x is string => !!x))],
    targets: finishes.filter((f) => f.target !== undefined).length,
    finishButton: s.settings?.finishButton !== undefined,
  };
}

/**
 * Whether a change of kind removes anything: then the window asks first (card 8.21).
 *
 * @param l - The losses.
 * @returns `true` when something goes.
 */
export function losesAnything(l: KindLosses): boolean {
  return l.checks + l.operations + l.operationEffects + l.finales.length + l.targets > 0 || l.finishButton;
}

/**
 * Changes the kind of the scenario (decision Э7-4). To research: the goal, the operations and the «Отметить
 * операцию» reactions go. To control: finale names, «Целевой» marks and `settings.finishButton` go; a control
 * scenario needs a goal, so an empty one is set and the checks report it. The same kind does not apply.
 *
 * @param s - The scenario.
 * @param to - The new kind.
 * @returns The new scenario or `null`.
 */
export function setKind(s: Scenario, to: ScenarioKind): Scenario | null {
  if (s.kind === to) return null;
  if (to === "research") {
    const stripped = mapEffects(s, (e) => ("operation" in e ? null : e)) as Scenario;
    const next: Scenario = { ...stripped, kind: "research" };
    delete next.goal;
    delete next.operations;
    return next;
  }
  const stripped = mapEffects(s, (e) => {
    if (!("finish" in e) || (e.finish.finale === undefined && e.finish.target === undefined)) return e;
    const { finale: _f, target: _t, ...finish } = e.finish;
    return { ...e, finish };
  }) as Scenario;
  const next: Scenario = { ...stripped, kind: "control", goal: s.goal ?? { checks: [] } };
  if (next.settings?.finishButton !== undefined) {
    const { finishButton: _b, ...settings } = next.settings;
    next.settings = settings;
  }
  return next;
}

/**
 * The finale names of a research scenario, in the order they first appear: the list of «Финал» of a «Завершить
 * прогон» reaction (card 8.20). There is no list of its own — a name lives in the reactions that use it.
 *
 * @param s - The scenario.
 * @returns The names.
 */
export function finaleNames(s: Scenario): string[] {
  const out: string[] = [];
  for (const e of allEffects(s)) {
    const name = "finish" in e ? e.finish.finale?.trim() : undefined;
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}
