/**
 * @module features/sim-editor/document/reactions
 * @description The edit commands of stage Э4 on the reactions of the events of a scene (plan Э4, decisions Э4-1,
 * Э4-3; decision 28 revised 2026-12-12, decision 31; cards 6.1–6.14).
 *
 * An event of a scene is addressed as in format v3 (`EventRef`): entering the scene, a zone, a key binding, a field
 * place. Its reactions are ordered branches — an optional condition and the reactions — and «Иначе»; a branch without
 * a condition is one at most and the last, and an event with one has no «Иначе» (v2-design.md, «Структура реакции»).
 * The commands keep that order and refuse what breaks it.
 *
 * A menu item is an event too (plan Э7, task 5): `{ menu, item }` — its reactions in the description, the same on every
 * scene; `{ place, item }` — the override of the item on this scene (`scene.menus[].override`); `{ place, item, row }` —
 * its override at one row of the scrolling element the context menu stands on (`scene.menus[].rows`, decision 111).
 *
 * An empty event is not written (decision Э4-3): the first reaction or condition creates `branches` / `otherwise`,
 * and the last one removed takes them away again.
 */
import type { Branch, Effect, MenuPlace, Reactions, ReactionWhen, Scenario, Scene } from "@shared/sim/contract";
import { withSceneOf, sceneOf } from "./objects";
import type { BranchAt } from "./references";

/** An event of a scene the reactions tab edits: entering it, a zone, a key binding, a field place, a menu item. */
export type SceneEvent =
  | "enter" | { zone: string } | { key: string } | { field: string }
  | { menu: string; item: string } | { place: string; item: string; row?: string };

/** The address of an event. */
export interface EventAddr {
  device: string;
  scene: string;
  event: SceneEvent;
}

/**
 * A holder of reactions that is not an event of a scene — a command of a console mode, the branches of a console prompt
 * (stage К2, task 6): `slot` reads its reactions, hands them to the change and writes the result back. The commands of
 * this module take it in place of an event, so both kinds of holders keep one order of branches and one stored form.
 */
export interface ReactionsSlot {
  slot: (s: Scenario, fn: (r: Reactions) => Reactions | null) => Scenario | null;
}

/** An event of a scene or another holder of reactions. */
export type ReactionsAddr = EventAddr | ReactionsSlot;

/**
 * The reactions of an event as the document stores them.
 *
 * @param scene - The scene.
 * @param event - The event.
 * @param s - The scenario: the reactions of a menu item in its description are there.
 * @returns The reactions, `{}` for an event without them, or `undefined` when the scene has no such source.
 */
export function reactionsOfEvent(scene: Scene, event: SceneEvent, s?: Scenario): Reactions | undefined {
  const pick = (r: Reactions | undefined): Reactions => ({
    ...(r?.branches ? { branches: r.branches } : {}),
    ...(r?.otherwise ? { otherwise: r.otherwise } : {}),
  });
  if (event === "enter") return pick(scene.onEnter);
  if ("menu" in event) {
    const it = s?.menus?.find((m) => m.id === event.menu)?.items.find((x) => x.id === event.item);
    return it && pick(it);
  }
  if ("place" in event) {
    const p = scene.menus?.find((x) => x.menu === event.place);
    return p && pick(event.row !== undefined ? p.rows?.[event.row]?.[event.item] : p.override?.[event.item]);
  }
  if ("zone" in event) {
    const z = scene.zones?.find((x) => x.id === event.zone);
    return z && pick(z);
  }
  if ("key" in event) {
    const k = scene.keys?.find((x) => x.id === event.key);
    return k && pick(k);
  }
  const p = scene.fields?.find((x) => x.field === event.field);
  return p && pick(p.onCommit);
}

/**
 * Does the event have reactions — is it written in the document?
 *
 * @param scene - The scene.
 * @param event - The event.
 * @returns `true` when it has branches or «Иначе».
 */
export function hasReactions(scene: Scene, event: SceneEvent, s?: Scenario): boolean {
  const r = reactionsOfEvent(scene, event, s);
  return !!r && (r.branches !== undefined || r.otherwise !== undefined);
}

/**
 * Brings reactions to the form the document keeps: a branch without a condition and without reactions goes, empty
 * lists are not written; «Иначе» without branches is not written when it is empty.
 *
 * @param r - The reactions.
 * @returns The reactions in the stored form.
 */
export function normalizeReactions(r: Reactions): Reactions {
  const branches = (r.branches ?? []).filter((b) => b.when !== undefined || b.effects.length > 0);
  const out: Reactions = {};
  if (branches.length) out.branches = branches;
  if (r.otherwise !== undefined && (branches.length || r.otherwise.length)) out.otherwise = r.otherwise;
  return out;
}

/**
 * Writes the reactions of an item at a row of a place (decision 111), or takes them away (`null`); a row left without
 * items goes, and so does `rows` left without rows.
 *
 * @param p - The place.
 * @param row - The zone of the row.
 * @param item - The item.
 * @param r - The reactions, or `null`.
 * @returns The new place.
 */
export function withRowReactions(p: MenuPlace, row: string, item: string, r: Reactions | null): MenuPlace {
  const own = { ...(p.rows?.[row] ?? {}) };
  if (r) own[item] = r;
  else delete own[item];
  const rows = { ...(p.rows ?? {}) };
  if (Object.keys(own).length) rows[row] = own;
  else delete rows[row];
  const next = { ...p };
  if (Object.keys(rows).length) next.rows = rows;
  else delete next.rows;
  return next;
}

/** Writes reactions into an object that carries them, removing what is not written. */
function writeInto<T extends Reactions>(obj: T, r: Reactions): T {
  const next = { ...obj } as T;
  delete next.branches;
  delete next.otherwise;
  return { ...next, ...r };
}

/** Is the order of branches one the format accepts: no unconditional branch but the last, none with «Иначе»? */
function orderHolds(r: Reactions): boolean {
  const branches = r.branches ?? [];
  const open = branches.findIndex((b) => b.when === undefined);
  if (open < 0) return true;
  return open === branches.length - 1 && r.otherwise === undefined;
}

/**
 * Applies a change to the reactions of an event and writes them back in the stored form.
 *
 * @param s - The scenario.
 * @param addr - The event, or another holder of reactions.
 * @param fn - Builds the new reactions; `null` — the command does not apply.
 * @returns The new scenario or `null`, also when the result breaks the order of branches.
 */
export function withEvent(s: Scenario, addr: ReactionsAddr, fn: (r: Reactions) => Reactions | null): Scenario | null {
  if ("slot" in addr) {
    return addr.slot(s, (cur) => {
      const changed = fn(cur);
      return changed && orderHolds(changed) ? normalizeReactions(changed) : null;
    });
  }
  const ev0 = addr.event;
  if (ev0 !== "enter" && "menu" in ev0) {
    const sc = sceneOf(s, addr.device, addr.scene);
    const cur = sc && reactionsOfEvent(sc, ev0, s);
    if (!cur) return null;
    const changed = fn(cur);
    if (!changed || !orderHolds(changed)) return null;
    const r = normalizeReactions(changed);
    return {
      ...s,
      menus: s.menus!.map((m) => (m.id !== ev0.menu ? m : { ...m, items: m.items.map((it) => (it.id === ev0.item ? writeInto(it, r) : it)) })),
    };
  }
  return withSceneOf(s, addr.device, addr.scene, (sc) => {
    const cur = reactionsOfEvent(sc, addr.event, s);
    if (!cur) return null;
    const changed = fn(cur);
    if (!changed || !orderHolds(changed)) return null;
    const r = normalizeReactions(changed);
    const ev = addr.event;
    if (ev !== "enter" && "place" in ev) {
      return {
        ...sc,
        menus: sc.menus!.map((p) => {
          if (p.menu !== ev.place) return p;
          if (ev.row !== undefined) return withRowReactions(p, ev.row, ev.item, r.branches || r.otherwise ? r : null);
          const o = { ...(p.override ?? {}) };
          if (r.branches || r.otherwise) o[ev.item] = r;
          else delete o[ev.item];
          const next = { ...p };
          if (Object.keys(o).length) next.override = o;
          else delete next.override;
          return next;
        }),
      };
    }
    if (ev === "enter") {
      const { onEnter: _drop, ...rest } = sc;
      return r.branches || r.otherwise ? { ...rest, onEnter: r } : rest;
    }
    if ("zone" in ev) return { ...sc, zones: sc.zones!.map((z) => (z.id === ev.zone ? writeInto(z, r) : z)) };
    if ("key" in ev) return { ...sc, keys: sc.keys!.map((k) => (k.id === ev.key ? writeInto(k, r) : k)) };
    if (!("field" in ev)) return null;
    return {
      ...sc,
      fields: sc.fields!.map((p) => {
        if (p.field !== ev.field) return p;
        const { onCommit: _drop, ...rest } = p;
        return r.branches || r.otherwise ? { ...rest, onCommit: r } : rest;
      }),
    };
  });
}

/**
 * Adds a branch. A branch with a condition goes after the other conditional ones, before a branch without a
 * condition; a branch without a condition goes last, if there is none yet and no «Иначе».
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param branch - The branch.
 * @returns The new scenario and the index of the branch, or `null`.
 */
export function addBranch(s: Scenario, addr: ReactionsAddr, branch: Branch): { scenario: Scenario; index: number } | null {
  let index = -1;
  const scenario = withEvent(s, addr, (r) => {
    const branches = (r.branches ?? []).slice();
    const open = branches.findIndex((b) => b.when === undefined);
    if (branch.when === undefined) {
      if (open >= 0 || r.otherwise !== undefined) return null;
      index = branches.length;
      branches.push(branch);
    } else {
      index = open >= 0 ? open : branches.length;
      branches.splice(index, 0, branch);
    }
    return { ...r, branches };
  });
  return scenario && { scenario, index };
}

/**
 * Removes a branch.
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param index - The branch.
 * @returns The new scenario or `null`.
 */
export function removeBranch(s: Scenario, addr: ReactionsAddr, index: number): Scenario | null {
  return withEvent(s, addr, (r) => {
    if (!r.branches?.[index]) return null;
    const branches = r.branches.filter((_, i) => i !== index);
    // «Иначе» goes with the last branch: alone it would be the only reaction of the event and is not one (6.2).
    return branches.length ? { ...r, branches } : {};
  });
}

/**
 * Moves a branch: the branches are checked top down. A branch without a condition stays last.
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param from - The current index.
 * @param to - The new index.
 * @returns The new scenario or `null`.
 */
export function moveBranch(s: Scenario, addr: ReactionsAddr, from: number, to: number): Scenario | null {
  return withEvent(s, addr, (r) => {
    const list = r.branches ?? [];
    if (!list[from] || to < 0 || to >= list.length || to === from) return null;
    const branches = list.slice();
    const [b] = branches.splice(from, 1);
    branches.splice(to, 0, b);
    return { ...r, branches };
  });
}

/**
 * Sets the condition of a branch. Without a condition the branch must be the last and the event without «Иначе».
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param index - The branch.
 * @param when - The condition; `undefined` — none.
 * @returns The new scenario or `null`.
 */
export function setBranchWhen(s: Scenario, addr: ReactionsAddr, index: number, when: ReactionWhen | undefined): Scenario | null {
  return withEvent(s, addr, (r) => {
    const b = r.branches?.[index];
    if (!b) return null;
    const branches = r.branches!.slice();
    const next: Branch = { effects: b.effects };
    if (when !== undefined) next.when = when;
    branches[index] = next;
    return { ...r, branches };
  });
}

/**
 * Turns «Иначе» on (empty) or off.
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param on - On or off.
 * @returns The new scenario or `null` when nothing changes or the event has a branch without a condition.
 */
export function setOtherwise(s: Scenario, addr: ReactionsAddr, on: boolean): Scenario | null {
  return withEvent(s, addr, (r) => {
    if (on === (r.otherwise !== undefined)) return null;
    if (!on) {
      const { otherwise: _drop, ...rest } = r;
      return rest;
    }
    return { ...r, otherwise: [] };
  });
}

function listOf(r: Reactions, at: BranchAt): Effect[] | undefined {
  return at === "otherwise" ? r.otherwise : r.branches?.[at]?.effects;
}

function withList(r: Reactions, at: BranchAt, list: Effect[]): Reactions {
  if (at === "otherwise") return { ...r, otherwise: list };
  const branches = r.branches!.slice();
  branches[at] = { ...branches[at], effects: list };
  return { ...r, branches };
}

/**
 * Adds a reaction. To an event without reactions «Добавить реакцию» adds a branch without a condition
 * ({@link addBranch}); here the list exists: a branch or «Иначе».
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param at - The branch or «Иначе».
 * @param effect - The reaction.
 * @param index - Where; at the end by default.
 * @returns The new scenario or `null`.
 */
export function addEffect(s: Scenario, addr: ReactionsAddr, at: BranchAt, effect: Effect, index?: number): Scenario | null {
  return withEvent(s, addr, (r) => {
    const list = listOf(r, at);
    if (!list) return null;
    const next = list.slice();
    next.splice(index ?? next.length, 0, effect);
    return withList(r, at, next);
  });
}

/**
 * Adds a reaction to «Иначе», creating it: «Добавить реакцию» under «иначе» of an event whose «Иначе» is not written
 * yet (for a zone or a key binding it is the refusal of the system all the same, card 6.2).
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param effect - The reaction.
 * @returns The new scenario or `null` when the event has a branch without a condition or no branches.
 */
export function addToOtherwise(s: Scenario, addr: ReactionsAddr, effect: Effect): Scenario | null {
  return withEvent(s, addr, (r) => {
    if (!(r.branches ?? []).length) return null;
    return { ...r, otherwise: [...(r.otherwise ?? []), effect] };
  });
}

/**
 * Replaces a reaction (the reaction popover, card 6.4).
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param at - The branch or «Иначе».
 * @param index - The reaction.
 * @param effect - The new reaction.
 * @returns The new scenario or `null`.
 */
export function setEffect(s: Scenario, addr: ReactionsAddr, at: BranchAt, index: number, effect: Effect): Scenario | null {
  return withEvent(s, addr, (r) => {
    const list = listOf(r, at);
    if (!list?.[index]) return null;
    const next = list.slice();
    next[index] = effect;
    return withList(r, at, next);
  });
}

/**
 * Removes a reaction; a branch without a condition left without reactions goes with it.
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param at - The branch or «Иначе».
 * @param index - The reaction.
 * @returns The new scenario or `null`.
 */
export function removeEffect(s: Scenario, addr: ReactionsAddr, at: BranchAt, index: number): Scenario | null {
  return withEvent(s, addr, (r) => {
    const list = listOf(r, at);
    if (!list?.[index]) return null;
    return withList(r, at, list.filter((_, i) => i !== index));
  });
}

/**
 * Moves a reaction within its list: the reactions run in order.
 *
 * @param s - The scenario.
 * @param addr - The event.
 * @param at - The branch or «Иначе».
 * @param from - The current index.
 * @param to - The new index.
 * @returns The new scenario or `null`.
 */
export function moveEffect(s: Scenario, addr: ReactionsAddr, at: BranchAt, from: number, to: number): Scenario | null {
  return withEvent(s, addr, (r) => {
    const list = listOf(r, at);
    if (!list?.[from] || to < 0 || to >= list.length || to === from) return null;
    const next = list.slice();
    const [e] = next.splice(from, 1);
    next.splice(to, 0, e);
    return withList(r, at, next);
  });
}

/**
 * The events of a scene in the order of the reactions tab (decision 28 revised 2026-12-12): entering the scene, the
 * zones, the key bindings, the field places.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @returns The events, or `[]` for no such scene.
 */
export function eventsOfScene(s: Scenario, device: string, scene: string): SceneEvent[] {
  const sc = sceneOf(s, device, scene);
  if (!sc) return [];
  return [
    "enter",
    ...(sc.zones ?? []).filter((z) => z.copyText === undefined).map((z) => ({ zone: z.id })),
    ...(sc.keys ?? []).map((k) => ({ key: k.id })),
    ...(sc.fields ?? []).map((p) => ({ field: p.field })),
  ];
}

/**
 * «Сделать финальной» (card 4.1, decision 101): puts «Завершить прогон» on entering the scene — an ordinary reaction
 * the author may move to another event of the same scene later. It joins the branch without a condition, else
 * «Иначе», else a new branch without a condition. The caller offers it only to a device without a finale: a device
 * finishes on one scene (decision 86).
 *
 * @param s - The scenario.
 * @param device - The device.
 * @param scene - The scene.
 * @returns The new scenario or `null`.
 */
export function makeFinale(s: Scenario, device: string, scene: string): Scenario | null {
  const finish: Effect = { finish: {} };
  return withEvent(s, { device, scene, event: "enter" }, (r) => {
    const branches = (r.branches ?? []).slice();
    const open = branches.findIndex((b) => b.when === undefined);
    if (open >= 0) {
      branches[open] = { ...branches[open], effects: [...branches[open].effects, finish] };
      return { ...r, branches };
    }
    if (r.otherwise !== undefined) return { ...r, otherwise: [...r.otherwise, finish] };
    return { ...r, branches: [...branches, { effects: [finish] }] };
  });
}

/**
 * Rewrites one list of reactions — a branch or «Иначе», creating «Иначе» when it is not written — in one change: the
 * list of the properties panel edits through it.
 *
 * @param s - The scenario.
 * @param addr - The event or another holder.
 * @param at - The branch or «Иначе».
 * @param fn - Builds the new list; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
export function editList(s: Scenario, addr: ReactionsAddr, at: BranchAt, fn: (list: Effect[]) => Effect[] | null): Scenario | null {
  return withEvent(s, addr, (r) => {
    const cur = listOf(r, at);
    if (!cur && at !== "otherwise") return null;
    if (!cur && !(r.branches ?? []).length) return null;
    const next = fn((cur ?? []).slice());
    return next && withList(r, at, next);
  });
}

/** A holder of one list of reactions: reads the list, hands it to the change and writes the result back. */
export type ListSlot = (s: Scenario, fn: (list: Effect[]) => Effect[] | null) => Scenario | null;

/**
 * The list of a branch or «Иначе» of a holder of reactions.
 *
 * @param addr - The holder.
 * @param at - The branch or «Иначе».
 * @returns The list holder.
 */
export const listSlot = (addr: ReactionsAddr, at: BranchAt): ListSlot => (s, fn) => editList(s, addr, at, fn);

/**
 * The holder of the answer branches of a console prompt (card 17.13): the reaction `ask` at `index` of a list. Its
 * branches and «иначе» are edited by the same commands as the reactions of an event.
 *
 * @param list - The list the reaction `ask` stands in.
 * @param index - Its place in the list.
 * @returns The holder.
 */
export function askSlot(list: ListSlot, index: number): ReactionsSlot {
  return {
    slot: (s, fn) => list(s, (l) => {
      const e = l[index];
      if (!e || !("ask" in e)) return null;
      const changed = fn({
        ...(e.ask.branches ? { branches: e.ask.branches } : {}),
        ...(e.ask.otherwise ? { otherwise: e.ask.otherwise } : {}),
      });
      if (!changed || !orderHolds(changed)) return null;
      const { branches: _b, otherwise: _o, ...rest } = e.ask;
      l[index] = { ...e, ask: { ...rest, ...normalizeReactions(changed) } };
      return l;
    }),
  };
}

/**
 * The list Ctrl+C runs in a console prompt (card 17.13, `cancel`): the reaction `ask` at `index` of a list.
 *
 * @param list - The list the reaction `ask` stands in.
 * @param index - Its place in the list.
 * @returns The list holder; an emptied list is not written.
 */
export function cancelSlot(list: ListSlot, index: number): ListSlot {
  return (s, fn) => list(s, (l) => {
    const e = l[index];
    if (!e || !("ask" in e)) return null;
    const next = fn((e.ask.cancel ?? []).slice());
    if (!next) return null;
    const { cancel: _c, ...rest } = e.ask;
    l[index] = { ...e, ask: next.length ? { ...rest, cancel: next } : rest };
    return l;
  });
}
