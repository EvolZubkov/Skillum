/**
 * @module features/sim-editor/document/exit-edit
 * @description The edits of a link of the layer «Показывать выходы со сцены» (decision 126; cards 6.17–6.19, step 2 of
 * PLAN_sim_transitions.md). A link is one reaction «Перейти на сцену», «Завершить прогон» or «Провал» of an event of the
 * scene; the edits change that reaction and nothing else:
 *
 * - Delete takes the reaction out of its branch; the other reactions of the branch stay;
 * - the end of a link dropped on another plaque changes the scene of the same «Перейти на сцену»;
 * - the start of a link dropped on another zone moves the reaction into the branch without a condition of that zone;
 * - a new link from a zone or a key binding adds a reaction: to an event without reactions in a new branch without a
 *   condition, to an event with one branch without a condition at its end, to an event with conditions in the branch
 *   the author picks from «В какую ветку». Two transitions in one branch do not happen: a new «Перейти на сцену»
 *   replaces the scene of the one the branch has.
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
    case "menu": return src.override ? { place: src.place, item: src.item } : { menu: src.menu, item: src.item };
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
  return !!e && ("goto" in e || "finish" in e || "fail" in e);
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

/** Where a new reaction of an event goes: at once, or the author picks the branch (card 6.18). */
export type ExitBranch =
  /** No reactions — a new branch without a condition; one branch without a condition — its end. */
  | { ask: false; at: BranchAt | "new" }
  /** Conditions: «В какую ветку» lists the branches and «Иначе». */
  | { ask: true; branches: { at: BranchAt; when: ReactionWhen | undefined }[] };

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
      ...branches.map((b, i) => ({ at: i as BranchAt, when: b.when })),
      // «Иначе» is offered when the event may have it: no branch without a condition.
      ...(open ? [] : [{ at: "otherwise" as BranchAt, when: undefined }]),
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

/**
 * The start of a link dropped on another zone: the reaction leaves its branch and joins the branch without a
 * condition of that zone — its end, else «Иначе» when the zone has conditions and «Иначе», else a new branch without
 * a condition (card 6.17).
 *
 * @param s - The scenario.
 * @param a - The address.
 * @param zone - The zone.
 * @returns The new scenario, or `null`.
 */
export function moveExitSource(s: Scenario, a: ExitAddr, zone: string): Scenario | null {
  if (a.event !== "enter" && "zone" in a.event && a.event.zone === zone) return null;
  const effect = exitEffect(s, a);
  if (!effect || !isExitEffect(s, a)) return null;
  const sc = sceneOf(s, a.device, a.scene);
  if (!sc?.zones?.some((z) => z.id === zone)) return null;
  const without = removeEffect(s, a, a.branch, a.effect);
  if (!without) return null;
  const to: EventAddr = { device: a.device, scene: a.scene, event: { zone } };
  const r = reactionsOfEvent(sceneOf(without, a.device, a.scene)!, to.event, without) ?? {};
  const branches = r.branches ?? [];
  const open = branches.findIndex((b) => b.when === undefined);
  const at: BranchAt | "new" = open >= 0 ? open : r.otherwise !== undefined ? "otherwise" : "new";
  if (at === "new") return addBranch(without, to, { effects: [effect] })?.scenario ?? null;
  return addExit(without, to, effect, at);
}
