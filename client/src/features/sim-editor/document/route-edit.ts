/**
 * @module features/sim-editor/document/route-edit
 * @description The milestones of a route as the map edits them (stage Э8, PLAN_sim_e8_map.md, task 1; cards 10.7,
 * 10.14 – 10.17, 10.22, 10.28, 11.6; decisions 57, 59, 62, 63, 98, 116).
 *
 * A route holds milestones, order arrows and traps; it has no list of transitions (decision 116). A line A → B of
 * the map is a milestone on an action of scene A — a zone, a key binding, a menu item — whose reactions go to B: the
 * line is derived ({@link routeLines}), never stored. A new arrow on the map puts such a milestone; Delete on a line
 * removes the milestone with its arrows, the zone and its reaction stay.
 *
 * Every command is a pure function returning a new document, or `null` when it does not apply.
 */
import type { EventRef, Milestone, Reactions, Route, RouteLink, Scenario, Scene, Variant } from "@shared/sim/contract";
import { itemReactionSets, menuDefs, placeMenus } from "@shared/sim/menus";
import type { PathStep } from "@shared/sim/optimum";
import { sameOn } from "@shared/sim/routes";
import { maxSerial } from "./ids";
import { withRoutes } from "./routes";

/** An action of a scene that can carry a transition: a zone, a key binding or a menu item. */
export type ActionRef = { zone: string } | { key: string } | { menu: string; item: string };

/** An action of a scene with where its reactions lead. */
export interface SceneAction {
  on: ActionRef;
  kind: "zone" | "key" | "menu";
  /** «Входящие документы», «Ctrl+N», «Файл › Создать входящий». */
  title: string;
  /** Scenes its reactions go to, each once, in the order of the branches. */
  targets: string[];
}

/** A line of a route on the map: the milestone that makes it and the scenes it joins. */
export interface RouteLine {
  milestone: string;
  from: string;
  to: string;
}

/** One accepted action of a recording: where and on what (decision 59). */
export interface RecordedStep {
  scene: string;
  on: EventRef;
}

/**
 * The scenes reactions go to, each once: every branch and «Иначе» (`goto`, delayed or not).
 *
 * @param r - The reactions.
 * @returns The scene ids.
 */
export function reactionTargets(r: Reactions | undefined): string[] {
  if (!r) return [];
  const out: string[] = [];
  const effects = [...(r.branches ?? []).flatMap((b) => b.effects), ...(r.otherwise ?? [])];
  for (const e of effects) if ("goto" in e && !out.includes(e.goto)) out.push(e.goto);
  return out;
}

/**
 * Every action of a scene that can carry a transition, with where it leads: zones without copy text, key bindings and
 * the items of the menus placed on the scene (an item's reactions on this place: its override, else the description).
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @returns The actions in the order of the scene.
 */
export function sceneActions(s: Scenario, scene: Scene): SceneAction[] {
  const out: SceneAction[] = [];
  for (const z of scene.zones ?? []) {
    if (z.copyText !== undefined) continue;
    out.push({ on: { zone: z.id }, kind: "zone", title: z.title ?? z.id, targets: reactionTargets(z) });
  }
  for (const k of scene.keys ?? []) out.push({ on: { key: k.id }, kind: "key", title: k.title ?? k.keys, targets: reactionTargets(k) });
  const defs = menuDefs(s.menus);
  for (const place of scene.menus ?? []) {
    for (const id of placeMenus(defs, place)) {
      const def = defs.get(id)!;
      for (const item of def.items) {
        if (item.submenu !== undefined) continue;
        out.push({ on: { menu: id, item: item.id }, kind: "menu", title: `${def.title ?? id} › ${item.title}`, targets: itemReactionSets(place, item).flatMap((x) => reactionTargets(x.reactions)) });
      }
    }
  }
  return out;
}

/**
 * The actions of scene `from` that already go to scene `to`: what «Действие для перехода» offers (card 10.22).
 * Actions going elsewhere are not offered: changing their transition changes the scene for every route.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param from - The source scene.
 * @param to - The target scene.
 * @returns The actions.
 */
export function actionsTo(s: Scenario, device: string, from: string, to: string): SceneAction[] {
  const scene = sceneIn(s, device, from);
  return scene ? sceneActions(s, scene).filter((a) => a.targets.includes(to)) : [];
}

/**
 * Every move between two scenes the reactions of a scene make, for the layout of the map: actions, entering the scene
 * and the commits of its fields.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @returns Target scene ids, each once.
 */
export function sceneTargets(s: Scenario, scene: Scene): string[] {
  const out = new Set<string>();
  for (const a of sceneActions(s, scene)) a.targets.forEach((t) => out.add(t));
  reactionTargets(scene.onEnter).forEach((t) => out.add(t));
  for (const f of scene.fields ?? []) reactionTargets(f.onCommit).forEach((t) => out.add(t));
  out.delete(scene.id);
  return [...out];
}

/**
 * The lines of a route on the map (decision 116): each milestone on an action whose reactions go to another scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route.
 * @returns The lines in the order of the milestones.
 */
export function routeLines(s: Scenario, device: string, route: Route): RouteLine[] {
  const v = s.variants.find((x) => x.id === device);
  if (!v) return [];
  const out: RouteLine[] = [];
  for (const m of route.milestones) {
    if (m.scene === undefined || m.on === "enter" || "field" in m.on) continue;
    const scene = v.scenes.find((x) => x.id === m.scene);
    if (!scene) continue;
    const on = m.on;
    const action = sceneActions(s, scene).find((a) => sameOn(a.on, on));
    for (const to of action?.targets ?? []) {
      if (to !== m.scene && v.scenes.some((x) => x.id === to)) out.push({ milestone: m.id, from: m.scene, to });
    }
  }
  return out;
}

/**
 * The name of a milestone for the inspector, the tips and the protocol: the zone, the field, the key, the menu item or
 * «Вход на сцену».
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param m - The milestone.
 * @returns The name.
 */
export function milestoneTitle(s: Scenario, v: Variant, m: Milestone): string {
  const scene = m.scene === undefined ? undefined : v.scenes.find((x) => x.id === m.scene);
  const on = m.on;
  if (on === "enter") return `Вход на сцену «${scene?.title ?? m.scene ?? ""}»`;
  if ("field" in on) return s.fields?.find((f) => f.id === on.field)?.title ?? on.field;
  if ("zone" in on) return scene?.zones?.find((z) => z.id === on.zone)?.title ?? on.zone;
  if ("key" in on) {
    const k = scene?.keys?.find((x) => x.id === on.key);
    return k?.title ?? k?.keys ?? on.key;
  }
  if ("console" in on) {
    const c = s.consoles?.find((x) => x.id === on.console);
    return `${c?.title ?? on.console}: ${on.command}`;
  }
  const def = s.menus?.find((x) => x.id === on.menu);
  return `${def?.title ?? on.menu} › ${def?.items.find((i) => i.id === on.item)?.title ?? on.item}`;
}

/**
 * A scene of a device.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @returns The scene or `undefined`.
 */
function sceneIn(s: Scenario, device: string, scene: string): Scene | undefined {
  return s.variants.find((v) => v.id === device)?.scenes.find((x) => x.id === scene);
}

/**
 * A route of a device.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @returns The route or `undefined`.
 */
export function routeIn(s: Scenario, device: string, route: string): Route | undefined {
  return s.variants.find((v) => v.id === device)?.routes?.find((r) => r.id === route);
}

/** A visit of a scene in «Сцены маршрута» (card 10.29). */
export interface WalkRow {
  scene: string;
  /**
   * What the walk leaves the scene by: the milestone of the transition when the route has one, else the action of the
   * path the checks found; absent — the walk ends here.
   */
  exit?: { milestone?: string; label: string };
  /** Milestones counted in this visit: the exit and the milestones of the scene that no arrow sets into a visit. */
  milestones: number;
}

/**
 * What the participant does at a transition, the way «Сцены маршрута» shows it: «клик «Сохранить»», «клавиши Ctrl+N»,
 * «меню «Файл › Создать входящий»».
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param m - The milestone of the transition.
 * @returns The label.
 */
function exitLabel(s: Scenario, v: Variant, m: Milestone): string {
  const t = milestoneTitle(s, v, m);
  if (m.on === "enter" || "field" in m.on) return t;
  if ("zone" in m.on) return `клик «${t}»`;
  if ("key" in m.on) return `клавиши ${t}`;
  return `меню «${t}»`;
}

/**
 * The action a step of a found path does, as an event of its scene; `null` for a field, a focus step, opening a
 * context menu or closing a scene-double — none of them leaves a scene.
 *
 * @param v - The device.
 * @param step - The step.
 * @returns The event or `null`.
 */
function stepOn(v: Variant, step: PathStep): EventRef | null {
  const a = step.action;
  if (a.startsWith("menu:")) {
    const [menu, item] = a.slice(5).split("/");
    return menu && item ? { menu, item } : null;
  }
  if (a.includes(":")) return null;
  const scene = v.scenes.find((x) => x.id === step.scene);
  if (scene?.zones?.some((z) => z.id === a)) return { zone: a };
  if (scene?.keys?.some((k) => k.id === a)) return { key: a };
  return null;
}

/**
 * The scenes of a route in the order of its walk, one row per visit (card 10.29; owner, 2026-12-22, finding 3 of the
 * Э8 acceptance).
 *
 * The walk is the path the checks found through the route when there is one; otherwise it is laid from the
 * transitions of the route, from the start scene of the device or from where the first transition begins. A scene
 * entered again gets a row again. A milestone of a scene that is not a transition — a field, a zone without a
 * transition, the entering — belongs to the first visit of its scene; a scene the walk never enters gets one row of
 * its own at the end.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route.
 * @param path - The scenes of the path the checks found, in order; absent — none found.
 * @returns The rows.
 */
export function routeWalk(s: Scenario, device: string, route: Route, path?: { scenes: readonly string[]; steps: readonly PathStep[] }): WalkRow[] {
  const v = s.variants.find((x) => x.id === device);
  if (!v) return [];
  const lines = routeLines(s, device, route);
  const used = new Set<RouteLine>();
  const take = (from: string, to?: string): RouteLine | undefined =>
    lines.find((l) => !used.has(l) && l.from === from && (to === undefined || l.to === to));
  const rows: WalkRow[] = [];
  const visit = (scene: string, line: RouteLine | undefined, step?: PathStep) => {
    if (line) used.add(line);
    const m = line && route.milestones.find((x) => x.id === line.milestone);
    let exit: WalkRow["exit"];
    if (m) exit = { milestone: m.id, label: exitLabel(s, v, m) };
    else if (step) {
      const on = stepOn(v, step);
      if (on) exit = { label: exitLabel(s, v, { id: "", scene, on }) };
    }
    rows.push({ scene, exit, milestones: m ? 1 : 0 });
  };
  if (path && path.scenes.length) {
    // The steps grouped by the scene they are done in follow the visits; the last action of a group leaves it.
    const leaving: (PathStep | undefined)[] = [];
    let at = 0;
    for (const step of path.steps) {
      while (at < path.scenes.length - 1 && step.scene !== path.scenes[at] && step.scene === path.scenes[at + 1]) at += 1;
      if (step.scene === path.scenes[at] && stepOn(v, step)) leaving[at] = step;
    }
    path.scenes.forEach((scene, i) => {
      const last = i + 1 >= path.scenes.length;
      visit(scene, last ? undefined : take(scene, path.scenes[i + 1]), last ? undefined : leaving[i]);
    });
  } else {
    // Laid from the transitions: every chain of them, the one from the start scene first.
    const begin = (): string | undefined => {
      const left = lines.filter((l) => !used.has(l));
      if (!left.length) return undefined;
      if (!rows.length && left.some((l) => l.from === v.start)) return v.start;
      return (left.find((l) => !left.some((o) => o.to === l.from)) ?? left[0]).from;
    };
    for (let from = begin(); from !== undefined; from = begin()) {
      let at: string | undefined = from;
      // Each line is taken once, so the walk ends even on a loop.
      while (at !== undefined) {
        const line = take(at);
        visit(at, line);
        at = line?.to;
        if (line && !take(line.to)) { visit(line.to, undefined); at = undefined; }
      }
    }
  }
  const transitions = new Set(lines.map((l) => l.milestone));
  for (const m of route.milestones) {
    if (m.scene === undefined || transitions.has(m.id)) continue;
    const row = rows.find((r) => r.scene === m.scene);
    if (row) row.milestones += 1;
    else rows.push({ scene: m.scene, milestones: 1 });
  }
  return rows;
}

/**
 * Applies a change to one route of a device.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param fn - Builds the new route; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
function withRoute(s: Scenario, device: string, route: string, fn: (r: Route) => Route | null): Scenario | null {
  return withRoutes(s, device, (list) => {
    const i = list.findIndex((r) => r.id === route);
    if (i < 0) return null;
    const next = fn(list[i]);
    if (!next) return null;
    const out = list.slice();
    out[i] = next;
    return out;
  });
}

/**
 * A free milestone id of a route: `m1`, `m2`…
 *
 * @param r - The route.
 * @param taken - Ids already given in the same command.
 * @returns The id.
 */
function nextMilestoneId(r: Route, taken: readonly string[] = []): string {
  return `m${maxSerial([...r.milestones.map((m) => m.id), ...taken], "m") + 1}`;
}

/**
 * The milestone of a route on an event of a scene, if there is one (the first declared).
 *
 * @param r - The route.
 * @param scene - The scene id.
 * @param on - The event.
 * @returns The milestone or `undefined`.
 */
export function milestoneOn(r: Route, scene: string, on: EventRef): Milestone | undefined {
  return r.milestones.find((m) => m.scene === scene && sameOn(m.on, on));
}

/**
 * Puts a milestone on an event of a scene (cards 10.14, 10.16, 10.22, 10.28). A milestone already standing on that
 * event is kept: the command then returns the same document and its id.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param scene - The scene id.
 * @param on - The event.
 * @returns The new scenario and the milestone id, or `null`.
 */
export function addMilestone(s: Scenario, device: string, route: string, scene: string, on: EventRef): { scenario: Scenario; id: string } | null {
  const r = routeIn(s, device, route);
  if (!r || !sceneIn(s, device, scene)) return null;
  const has = milestoneOn(r, scene, on);
  if (has) return { scenario: s, id: has.id };
  const id = nextMilestoneId(r);
  const scenario = withRoute(s, device, route, (x) => ({ ...x, milestones: [...x.milestones, { id, scene, on }] }));
  return scenario ? { scenario, id } : null;
}

/**
 * How many milestones of a route stand on entering a scene.
 *
 * @param r - The route.
 * @param scene - The scene id.
 * @returns The count.
 */
export function entryCount(r: Route, scene: string): number {
  return r.milestones.filter((m) => m.scene === scene && m.on === "enter").length;
}

/**
 * «Ещё веха входа» (decision 98, card 10.16, discrepancy 2 of the Э8 plan): one more milestone on entering the scene, for
 * a route that comes back to it; each entry milestone is counted once, in the order of the entries.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param scene - The scene id.
 * @returns The new scenario and the milestone put, or `null`.
 */
export function addEntryMilestone(s: Scenario, device: string, route: string, scene: string): { scenario: Scenario; id: string } | null {
  const r = routeIn(s, device, route);
  if (!r || !sceneIn(s, device, scene)) return null;
  const id = nextMilestoneId(r);
  const scenario = withRoute(s, device, route, (x) => ({ ...x, milestones: [...x.milestones, { id, scene, on: "enter" }] }));
  return scenario ? { scenario, id } : null;
}

/**
 * A click on the second level of the map (card 10.14): puts a milestone on the event, or removes the one standing
 * there with its arrows.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param scene - The scene id.
 * @param on - The event.
 * @returns The new scenario and the milestone put (`null` id when one was removed), or `null`.
 */
export function toggleMilestone(s: Scenario, device: string, route: string, scene: string, on: EventRef): { scenario: Scenario; id: string | null } | null {
  const r = routeIn(s, device, route);
  if (!r) return null;
  // Two or more milestones on entering the scene (decision 98): the circle cannot tell which to take, each goes by its flag.
  if (on === "enter" && entryCount(r, scene) > 1) return null;
  const has = milestoneOn(r, scene, on);
  if (has) {
    const scenario = removeMilestone(s, device, route, has.id);
    return scenario ? { scenario, id: null } : null;
  }
  return addMilestone(s, device, route, scene, on);
}

/**
 * Removes a milestone and every order arrow from or to it (cards 10.7, 10.17; decision 116): the zone and its
 * reactions stay.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param milestone - The milestone id.
 * @returns The new scenario or `null`.
 */
export function removeMilestone(s: Scenario, device: string, route: string, milestone: string): Scenario | null {
  return withRoute(s, device, route, (r) => {
    if (!r.milestones.some((m) => m.id === milestone)) return null;
    return {
      ...r,
      milestones: r.milestones.filter((m) => m.id !== milestone),
      links: (r.links ?? []).filter((l) => l.from !== milestone && l.to !== milestone),
    };
  });
}

/**
 * The way a milestone is counted (card 10.17): `undefined` — any way.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param milestone - The milestone id.
 * @param via - The way.
 * @returns The new scenario or `null`.
 */
export function setMilestoneVia(s: Scenario, device: string, route: string, milestone: string, via: Milestone["via"]): Scenario | null {
  return withRoute(s, device, route, (r) => {
    const i = r.milestones.findIndex((m) => m.id === milestone);
    if (i < 0) return null;
    const { via: _old, ...rest } = r.milestones[i];
    const milestones = r.milestones.slice();
    milestones[i] = via === undefined ? rest : { ...rest, via };
    return { ...r, milestones };
  });
}

/**
 * The end of a line dragged to another card (card 10.7): the milestone moves to the action chosen for the new pair;
 * the reactions do not change, the arrows of the milestone stay.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param milestone - The milestone id.
 * @param on - The action chosen.
 * @returns The new scenario or `null`.
 */
export function moveMilestone(s: Scenario, device: string, route: string, milestone: string, on: EventRef): Scenario | null {
  return withRoute(s, device, route, (r) => {
    const i = r.milestones.findIndex((m) => m.id === milestone);
    if (i < 0) return null;
    const m = r.milestones[i];
    if (m.scene !== undefined && r.milestones.some((x) => x.id !== milestone && x.scene === m.scene && sameOn(x.on, on))) return null;
    const { via: _via, ...rest } = m;
    const milestones = r.milestones.slice();
    milestones[i] = { ...rest, on };
    return { ...r, milestones };
  });
}

/**
 * An order arrow (card 10.15): from a milestone to the milestone that must come next, or to `out:<scene>` — the end of
 * the scene. An arrow from or to itself, one already there, and one whose ends are missing are refused.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param from - The milestone the arrow starts at, or `in:<scene>`.
 * @param to - The milestone it ends at, or `out:<scene>`.
 * @returns The new scenario or `null`.
 */
export function addRouteLink(s: Scenario, device: string, route: string, from: string, to: string): Scenario | null {
  return withRoute(s, device, route, (r) => {
    if (from === to) return null;
    const known = (id: string) => id.includes(":") || r.milestones.some((m) => m.id === id);
    if (!known(from) || !known(to)) return null;
    if ((r.links ?? []).some((l) => l.from === from && l.to === to)) return null;
    const link: RouteLink = { from, to };
    return { ...r, links: [...(r.links ?? []), link] };
  });
}

/**
 * Removes an order arrow.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param from - Its start.
 * @param to - Its end.
 * @returns The new scenario or `null`.
 */
export function removeRouteLink(s: Scenario, device: string, route: string, from: string, to: string): Scenario | null {
  return withRoute(s, device, route, (r) => {
    const links = (r.links ?? []).filter((l) => !(l.from === from && l.to === to));
    return links.length === (r.links ?? []).length ? null : { ...r, links };
  });
}

/**
 * The steps of a recording joined to a route (card 11.6; decisions 59, 63): each step becomes a milestone, or reuses
 * the route's milestone already on that event; consecutive milestones are joined by order arrows. Milestones and
 * arrows the route had stay.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param route - The route id.
 * @param steps - The steps in the order they were done.
 * @returns The new scenario and how many milestones were added, or `null` when nothing was recorded.
 */
export function mergeRecorded(s: Scenario, device: string, route: string, steps: readonly RecordedStep[]): { scenario: Scenario; added: number } | null {
  if (!steps.length) return null;
  let added = 0;
  const scenario = withRoute(s, device, route, (r) => {
    const milestones = r.milestones.slice();
    const links = (r.links ?? []).slice();
    const given: string[] = [];
    const seen = new Set<string>();
    let prev: string | null = null;
    for (const st of steps) {
      let m = milestones.find((x) => x.scene === st.scene && sameOn(x.on, st.on));
      // A milestone is counted once (decision 98): an event done again in the same recording adds no arrow back.
      if (m && seen.has(m.id)) continue;
      if (!m) {
        m = { id: nextMilestoneId(r, given), scene: st.scene, on: st.on };
        given.push(m.id);
        milestones.push(m);
        added += 1;
      }
      if (prev !== null && prev !== m.id && !links.some((l) => l.from === prev && l.to === m!.id)) links.push({ from: prev, to: m.id });
      seen.add(m.id);
      prev = m.id;
    }
    return { ...r, milestones, links };
  });
  return scenario ? { scenario, added } : null;
}
