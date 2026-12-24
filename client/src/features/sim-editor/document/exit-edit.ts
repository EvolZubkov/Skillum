/**
 * @module features/sim-editor/document/exit-edit
 * @description The edits of a link of the layer «Показывать выходы со сцены» (decision 126; cards 6.17–6.19, step 2 of
 * PLAN_sim_transitions.md). A link is one reaction «Перейти на сцену», «Завершить прогон» or «Провал» of an event of the
 * scene; the edits change that reaction and nothing else:
 *
 * - Delete takes the reaction out of its branch; the other reactions of the branch stay;
 * - the end of a link dropped on another plaque changes the scene of the same «Перейти на сцену»;
 * - the start of a link dropped on another zone or on the place of a field the participant commits moves the reaction
 *   there by the rules of a new link (step 3, owner 2026-12-22; cards 6.20, 6.21);
 * - a new link from a zone, a field place or a key binding adds a reaction: to an event without reactions in a new
 *   branch without a condition, to an event with one branch without a condition at its end, to an event with
 *   conditions in the branch the author picks from «В какую ветку», whose rows say where each branch leads now. Two
 *   transitions in one branch do not happen: a new «Перейти на сцену» replaces the scene of the one the branch has.
 *
 * A zone that copies text and the place of a field the participant does not commit take no link: their reactions
 * never run (owner, 2026-12-22).
 *
 * Each is one edit of the history: the window applies the function once. Pure: the scenario in, a new one or `null`
 * out.
 */
import type { Effect, Reactions, ReactionWhen, Scenario } from "@shared/sim/contract";
import type { Transition } from "@shared/sim/transitions";
import type { BranchAt } from "./references";
import { addBranch, reactionsOfEvent, removeEffect, setEffect, withEvent, type EventAddr, type SceneEvent } from "./reactions";
import { sceneOf } from "./objects";

/** The address of the reaction of a link. */
export interface ExitAddr {
  device: string;
  scene: string;
  event: SceneEvent;
  branch: BranchAt;
  /** The place of the reaction in its list. */
  effect: number;
}

/**
 * The event of a transition as the reactions tab addresses it. Closing a menu has no address there: its link is shown
 * and selected, not edited.
 *
 * @param t - The transition.
 * @returns The event, or `null`.
 */
export function eventOfTransition(t: Transition): SceneEvent | null {
  const src = t.source;
  switch (src.kind) {
    case "enter": return "enter";
    case "zone": return { zone: src.zone };
    case "key": return { key: src.key };
    case "field": return { field: src.field };
    case "menu": return src.override ? { place: src.place, item: src.item, ...(src.row !== undefined ? { row: src.row } : {}) } : { menu: src.menu, item: src.item };
    default: return null;
  }
}

/**
 * The address of the reaction of a transition.
 *
 * @param device - The device.
 * @param t - The transition.
 * @returns The address, or `null` for a link that is not edited.
 */
export function exitAddr(device: string, t: Transition): ExitAddr | null {
  const event = eventOfTransition(t);
  return event === null ? null : { device, scene: t.from, event, branch: t.branch, effect: t.effect };
}

/**
 * The list of reactions of a branch.
 *
 * @param r - The reactions.
 * @param at - The branch or «Иначе».
 * @returns The list, or `undefined`.
 */
function listAt(r: Reactions, at: BranchAt): Effect[] | undefined {
  return at === "otherwise" ? r.otherwise : r.branches?.[at]?.effects;
}

/**
 * Is the reaction one that makes a link?
 *
 * @param e - The reaction.
 * @returns `true` for «Перейти на сцену», «Завершить прогон», «Провал».
 */
const isExit = (e: Effect): boolean => "goto" in e || "finish" in e || "fail" in e;

/**
 * The reaction of a link as the document stores it.
 *
 * @param s - The scenario.
 * @param a - The address.
 * @returns The reaction, or `undefined` when the address no longer names one.
 */
export function exitEffect(s: Scenario, a: ExitAddr): Effect | undefined {
  const sc = sceneOf(s, a.device, a.scene);
  const r = sc && reactionsOfEvent(sc, a.event, s);
  return r ? listAt(r, a.branch)?.[a.effect] : undefined;
}

/**
 * Is the reaction at the address one that makes a link: «Перейти на сцену», «Завершить прогон», «Провал»?
 *
 * @param s - The scenario.
 * @param a - The address.
 * @returns `true` when it is.
 */
export function isExitEffect(s: Scenario, a: ExitAddr): boolean {
  const e = exitEffect(s, a);
  return !!e && isExit(e);
}

/**
 * Delete on a link: the reaction goes out of its branch; the other reactions of the branch stay. A branch without a
 * condition left empty goes with it — the document does not keep one (decision Э4-3); a branch with a condition stays
 * empty.
 *
 * @param s - The scenario.
 * @param a - The address.
 * @returns The new scenario, or `null`.
 */
export function removeExit(s: Scenario, a: ExitAddr): Scenario | null {
  if (!isExitEffect(s, a)) return null;
  return removeEffect(s, a, a.branch, a.effect);
}

/**
 * The end of a link dropped on another plaque: the same «Перейти на сцену» leads to another scene of the device; its
 * delay stays. «Завершить прогон» and «Провал» are other reactions and are not retargeted (card 6.17).
 *
 * @param s - The scenario.
 * @param a - The address.
 * @param scene - The new scene.
 * @returns The new scenario, or `null` when nothing changes.
 */
export function retargetExit(s: Scenario, a: ExitAddr, scene: string): Scenario | null {
  const e = exitEffect(s, a);
  if (!e || !("goto" in e) || e.goto === scene) return null;
  if (!s.variants.find((v) => v.id === a.device)?.scenes.some((x) => x.id === scene)) return null;
  return setEffect(s, a, a.branch, a.effect, { ...e, goto: scene });
}

/** A row of «В какую ветку»: the branch, its condition and the reaction that makes its link now, if any (card 6.21). */
export interface ExitBranchRow {
  at: BranchAt;
  when: ReactionWhen | undefined;
  /** The first «Перейти на сцену», «Завершить прогон» or «Провал» of the branch: what a new link may replace. */
  exit?: Effect;
}

/** Where a new reaction of an event goes: at once, or the author picks the branch (card 6.18). */
export type ExitBranch =
  /** No reactions — a new branch without a condition; one branch without a condition — its end. */
  | { ask: false; at: BranchAt | "new" }
  /** Conditions: «В какую ветку» lists the branches and «Иначе». */
  | { ask: true; branches: ExitBranchRow[] };

/**
 * Can an event take a link: a zone that does not copy text, the place of a field the participant commits, a key
 * binding; the scene must have it. Entering the scene and menu items take links only through the reactions tab.
 *
 * @param s - The scenario.
 * @param device - The device.
 * @param scene - The scene.
 * @param event - The event.
 * @returns `true` when a link may start there.
 */
export function takesExit(s: Scenario, device: string, scene: string, event: SceneEvent): boolean {
  const sc = sceneOf(s, device, scene);
  if (!sc || event === "enter") return false;
  if ("zone" in event) return (sc.zones ?? []).some((z) => z.id === event.zone && z.copyText === undefined);
  if ("field" in event) return (sc.fields ?? []).some((p) => p.field === event.field && p.editable !== false);
  if ("key" in event) return (sc.keys ?? []).some((k) => k.id === event.key);
  return false;
}

/**
 * Where a new reaction of an event goes (card 6.18).
 *
 * @param s - The scenario.
 * @param device - The device.
 * @param scene - The scene.
 * @param event - The event.
 * @returns The place, or `null` when the scene has no such event.
 */
export function exitBranch(s: Scenario, device: string, scene: string, event: SceneEvent): ExitBranch | null {
  const sc = sceneOf(s, device, scene);
  const r = sc && reactionsOfEvent(sc, event, s);
  if (!r) return null;
  const branches = r.branches ?? [];
  if (!branches.length) return { ask: false, at: "new" };
  if (branches.length === 1 && branches[0].when === undefined) return { ask: false, at: 0 };
  const open = branches.some((b) => b.when === undefined);
  return {
    ask: true,
    branches: [
      ...branches.map((b, i): ExitBranchRow => ({ at: i, when: b.when, exit: b.effects.find(isExit) })),
      // «Иначе» is offered when the event may have it: no branch without a condition.
      ...(open ? [] : [{ at: "otherwise" as BranchAt, when: undefined, exit: (r.otherwise ?? []).find(isExit) }]),
    ],
  };
}

/**
 * Puts a reaction into a list by the rule of one transition per branch: a «Перейти на сцену» replaces the scene of the
 * one the list has; the same reaction twice is not added.
 *
 * @param list - The list.
 * @param effect - The reaction.
 * @returns The new list, or `null` when nothing changes.
 */
function putInto(list: Effect[], effect: Effect): Effect[] | null {
  if ("goto" in effect) {
    const at = list.findIndex((e) => "goto" in e);
    if (at >= 0) {
      const cur = list[at] as Extract<Effect, { goto: string }>;
      if (cur.goto === effect.goto) return null;
      const next = list.slice();
      next[at] = { ...cur, goto: effect.goto };
      return next;
    }
  } else if (list.some((e) => JSON.stringify(e) === JSON.stringify(effect))) return null;
  return [...list, effect];
}

/**
 * A new link from an event: adds the reaction where {@link exitBranch} says, or into the branch the author picked.
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param effect - «Перейти на сцену», «Завершить прогон» or «Провал».
 * @param at - The branch the author picked from «В какую ветку»; absent — the branch {@link exitBranch} gives.
 * @returns The new scenario, or `null`.
 */
export function addExit(s: Scenario, addr: EventAddr, effect: Effect, at?: BranchAt): Scenario | null {
  if (!takesExit(s, addr.device, addr.scene, addr.event)) return null;
  const place = exitBranch(s, addr.device, addr.scene, addr.event);
  if (!place) return null;
  const where: BranchAt | "new" | undefined = at ?? (place.ask ? undefined : place.at);
  if (where === undefined) return null;
  if (where === "new") return addBranch(s, addr, { effects: [effect] })?.scenario ?? null;
  return withEvent(s, addr, (r) => {
    if (where === "otherwise") {
      if ((r.branches ?? []).some((b) => b.when === undefined) || !(r.branches ?? []).length) return null;
      const list = putInto(r.otherwise ?? [], effect);
      return list && { ...r, otherwise: list };
    }
    const b = r.branches?.[where];
    if (!b) return null;
    const list = putInto(b.effects, effect);
    if (!list) return null;
    const branches = r.branches!.slice();
    branches[where] = { ...b, effects: list };
    return { ...r, branches };
  });
}

/** Where the start of a link may go: a zone or the place of a field (card 6.20). */
export type ExitSource = { zone: string } | { field: string };

/**
 * The reaction of a link without it, and the event it goes to: the common part of the questions and the edit of a
 * moved start.
 *
 * @param s - The scenario.
 * @param a - The address.
 * @param to - The zone or field place.
 * @returns The scenario without the reaction, the reaction and the event, or `null` when the start may not go there.
 */
function lift(s: Scenario, a: ExitAddr, to: ExitSource): { without: Scenario; effect: Effect; addr: EventAddr } | null {
  if (a.event !== "enter" && "zone" in to && "zone" in a.event && a.event.zone === to.zone) return null;
  if (a.event !== "enter" && "field" in to && "field" in a.event && a.event.field === to.field) return null;
  const from = a.event;
  // Only links from a zone or a field place move their start (card 6.17).
  if (from === "enter" || !("zone" in from || "field" in from)) return null;
  if (!takesExit(s, a.device, a.scene, to)) return null;
  const effect = exitEffect(s, a);
  if (!effect || !isExit(effect)) return null;
  const without = removeEffect(s, a, a.branch, a.effect);
  if (!without) return null;
  return { without, effect, addr: { device: a.device, scene: a.scene, event: to } };
}

/**
 * Where the start of a link dropped on a zone or a field place puts its reaction: the rules of a new link (6.18), on
 * the scenario without the reaction (card 6.21).
 *
 * @param s - The scenario.
 * @param a - The address.
 * @param to - The zone or field place.
 * @returns The place, or `null` when the start may not go there.
 */
export function moveExitBranch(s: Scenario, a: ExitAddr, to: ExitSource): ExitBranch | null {
  const l = lift(s, a, to);
  return l && exitBranch(l.without, l.addr.device, l.addr.scene, l.addr.event);
}

/**
 * The start of a link dropped on another zone or field place: the reaction leaves its branch, whose condition stays,
 * and joins the event by the rules of a new link (cards 6.20, 6.21).
 *
 * @param s - The scenario.
 * @param a - The address.
 * @param to - The zone or field place.
 * @param at - The branch the author picked from «В какую ветку»; absent — the branch {@link moveExitBranch} gives.
 * @returns The new scenario, or `null` (also when the event asks for a branch and none is given).
 */
export function moveExitSource(s: Scenario, a: ExitAddr, to: ExitSource, at?: BranchAt): Scenario | null {
  const l = lift(s, a, to);
  return l && addExit(l.without, l.addr, l.effect, at);
}
