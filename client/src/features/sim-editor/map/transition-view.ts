/**
 * @module features/sim-editor/map/transition-view
 * @description What the «Переходы» view of the map draws (decision 126, addendum 2026-12-14; cards 10.31–10.37), apart
 * from how: the transitions the filter keeps, one line per pair of scenes with its directions and dash, the counters of a
 * card «входов N · выходов M» with the ends of the run and the warnings of the checks, the chips of the strip «Скрыто:».
 *
 * The filter (cards 10.35, 10.36) is a list of hidden conditions: `plain` — transitions without a condition, `cond` —
 * under a condition, in «Иначе» or delayed, `stage:<id>` — every line with a scene of that stage. It picks
 * transitions, not pairs, and never touches the counters: a hidden transition does not make a dead end.
 *
 * Pure and framework-free.
 */
import type { Scenario, Variant } from "@shared/sim/contract";
import { isConditional, scenePairs, type DeviceTransitions, type Transition } from "@shared/sim/transitions";

/** The views of the map: never mixed, the toolbar switches one for the other (card 10.31). */
export type MapKind = "routes" | "transitions";

/** The hidden condition of transitions without a condition. */
export const HIDE_PLAIN = "plain";
/** The hidden condition of transitions under a condition, in «Иначе» or delayed. */
export const HIDE_COND = "cond";

/**
 * The hidden condition of a stage.
 *
 * @param stage - The stage id.
 * @returns The key.
 */
export const hideStage = (stage: string) => `stage:${stage}`;

/**
 * The transitions the filter keeps.
 *
 * @param all - The transitions of the device.
 * @param hidden - The hidden conditions.
 * @param v - The device: the stages of its scenes.
 * @returns The kept transitions.
 */
export function filterTransitions(all: Transition[], hidden: readonly string[], v: Variant): Transition[] {
  if (!hidden.length) return all;
  const off = new Set(hidden);
  const stageOf = new Map(v.scenes.map((sc) => [sc.id, sc.stage]));
  const stageHidden = (scene: string) => {
    const st = stageOf.get(scene);
    return st !== undefined && off.has(hideStage(st));
  };
  return all.filter((t) => {
    if (off.has(isConditional(t) ? HIDE_COND : HIDE_PLAIN)) return false;
    if (stageHidden(t.from)) return false;
    return !("scene" in t.to) || !stageHidden(t.to.scene);
  });
}

/** One line of the view: a pair of scenes with the directions it is drawn in. */
export interface TransLine {
  /** The scenes in the order of the device. */
  a: string;
  b: string;
  /** There are transitions a → b; b → a. */
  forward: boolean;
  back: boolean;
  /** Every transition of the pair is under a condition, in «Иначе» or delayed. */
  dashed: boolean;
}

/**
 * The lines of the view: one per pair of scenes joined by «Перейти на сцену» (card 10.31).
 *
 * @param shown - The transitions the filter keeps.
 * @param v - The device.
 * @returns The lines.
 */
export function transitionLines(shown: Transition[], v: Variant): TransLine[] {
  return scenePairs(shown, v.scenes.map((sc) => sc.id)).map((p) => ({
    a: p.a,
    b: p.b,
    forward: p.ab.length > 0,
    back: p.ba.length > 0,
    dashed: [...p.ab, ...p.ba].every(isConditional),
  }));
}

/**
 * The key of a line, the same for both directions.
 *
 * @param a - A scene of the pair.
 * @param b - The other one.
 * @param v - The device: the order of its scenes.
 * @returns The key.
 */
export function lineKey(a: string, b: string, v: Variant): string {
  const order = v.scenes.map((sc) => sc.id);
  return order.indexOf(a) <= order.indexOf(b) ? `${a}>${b}` : `${b}>${a}`;
}

/** What the card of a scene says in the «Переходы» view. */
export interface CardFacts {
  /** Scenes whose reactions lead here, the scene itself not counted. */
  ins: number;
  /** Scenes the reactions of the scene lead to, itself not counted. */
  outs: number;
  /** The end of the run on the scene. */
  end: "финал" | "провал при входе" | null;
  /** From the start no path leads here (checks of subsection 2.6). */
  unreachable: boolean;
  /** From here neither the finale nor a fail can be reached. */
  deadEnd: boolean;
}

/**
 * The counters of a card (cards 10.31, 10.37). They read every transition of the device, not the filtered ones, and
 * the warnings are those of the checks, not zeros.
 *
 * @param dt - The transitions of the device.
 * @param scene - The scene.
 * @returns The facts.
 */
export function cardFacts(dt: DeviceTransitions, scene: string): CardFacts {
  const from = new Set<string>();
  const to = new Set<string>();
  let failEnter = false;
  let finish = false;
  for (const t of dt.all) {
    if ("scene" in t.to) {
      if (t.to.scene === scene && t.from !== scene) from.add(t.from);
      if (t.from === scene && t.to.scene !== scene) to.add(t.to.scene);
    } else if (t.from === scene) {
      if ("finish" in t.to) finish = true;
      else if (t.source.kind === "enter") failEnter = true;
    }
  }
  return {
    ins: from.size,
    outs: to.size,
    end: failEnter ? "провал при входе" : finish ? "финал" : null,
    unreachable: dt.flow.unreachable.includes(scene),
    deadEnd: dt.flow.deadEnds.includes(scene),
  };
}

/** The tip of an unreachable scene (card 10.37). */
export const UNREACHABLE_TIP = "Недостижима: от старта сюда не ведёт ни один путь";
/** The tip of a dead end (card 10.37). */
export const DEAD_END_TIP = "Тупик: отсюда не дойти ни до финала, ни до провала";

/**
 * The two parts of the counters line: «входов 2» and «выходов 1», «финал», «выходов 1 · финал».
 *
 * @param f - The facts of the card.
 * @returns The texts.
 */
export function cardTexts(f: CardFacts): { ins: string; outs: string } {
  const outs = f.end && !f.outs ? f.end : `выходов ${f.outs}${f.end ? ` · ${f.end}` : ""}`;
  return { ins: `входов ${f.ins}`, outs };
}

/** A chip of the strip «Скрыто:» (card 10.36). */
export interface HiddenChip {
  key: string;
  label: string;
}

/**
 * The chips of the strip «Скрыто:», in the order of the menu: what the map does not show now.
 *
 * @param hidden - The hidden conditions.
 * @param s - The scenario: the titles of the stages.
 * @returns The chips; a stage the scenario no longer has is left out.
 */
export function hiddenChips(hidden: readonly string[], s: Scenario): HiddenChip[] {
  const off = new Set(hidden);
  const out: HiddenChip[] = [];
  if (off.has(HIDE_PLAIN)) out.push({ key: HIDE_PLAIN, label: "переходы без условия" });
  if (off.has(HIDE_COND)) out.push({ key: HIDE_COND, label: "переходы с условием, «иначе», задержкой" });
  for (const st of s.stages ?? []) if (off.has(hideStage(st.id))) out.push({ key: hideStage(st.id), label: `этап «${st.title}»` });
  return out;
}

/**
 * The hidden conditions the scenario still has: a removed stage drops out of a kept filter.
 *
 * @param hidden - The kept conditions.
 * @param s - The scenario.
 * @returns The conditions that still mean something.
 */
export function liveHidden(hidden: readonly string[], s: Scenario): string[] {
  return hiddenChips(hidden, s).map((c) => c.key);
}

/**
 * A check box of the filter menu or the cross of a chip: the condition hides or shows.
 *
 * @param hidden - The hidden conditions.
 * @param key - The condition.
 * @returns The hidden conditions now.
 */
export function toggleHidden(hidden: readonly string[], key: string): string[] {
  return hidden.includes(key) ? hidden.filter((k) => k !== key) : [...hidden, key];
}
