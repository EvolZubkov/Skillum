/**
 * @module features/sim-editor/document/consoles
 * @description The edit commands of consoles (stage К2, PLAN_sim_console_k2.md, task 1; cards 17.1–17.15;
 * exchange-format.md, sections 3.5, 3.9, 5.6). Like the other commands every one is a pure function: it takes the
 * document and returns a new one, or `null` when it does not apply; undo is the editor's history of documents.
 *
 * A console is described once for the scenario (`consoles[]`): its look, its DICTIONARY (how commands are written:
 * names, subcommands, flags, arguments, a regular expression as the fallback) and its MODES — the session graph. A
 * mode holds the commands available in it, `{ command, branches, otherwise }`: a branch with the reaction `{ mode }`
 * is an arrow of the graph, a command without one is a command «на месте». `everywhere` holds the commands of every
 * mode. The graph and the view «Словарь» (cards 17.6, 17.7) edit the same mode commands through these functions, so
 * the two views cannot part.
 *
 * Deleting takes along what can no longer stand: a deleted dictionary command leaves every mode with its arrows and
 * commands on the spot (card 17.7); a deleted mode takes the reactions that lead into it and the conditions on it; a
 * deleted console leaves the scenes with its places and every reaction and condition naming it. Milestones and route
 * traps on a deleted command, mode or console stay: the checks report them and the author decides, as for the other
 * deletions of the editor.
 *
 * A system attribute is a field with no place on any scene (card 17.11): the module only tells the two apart, the
 * field commands of `fields` edit both.
 */
import type {
  Box, ConsoleArg, ConsoleCommand, ConsoleDef, ConsoleFlag, ConsoleMode, ConsoleModeCommand, ConsolePlacement,
  Effect, FieldDef, Reactions, Scenario, Scene,
} from "@shared/sim/contract";
import { trimMilestoneWhen, trimReactionWhen, trimWhen, type ConditionDrop } from "./conditions";
import type { ReactionsSlot } from "./reactions";
import { maxSerial } from "./ids";
import { withSceneOf } from "./objects";
import { numberedTitle } from "./stages";

/** The prefixes of new ids. */
const CONSOLE_PREFIX = "console-";
const MODE_PREFIX = "mode-";
const COMMAND_PREFIX = "cmd-";
const FLAG_PREFIX = "flag-";
const ARG_PREFIX = "arg-";

/** The title of a new console and of its first mode (card 17.1). */
export const NEW_CONSOLE_TITLE = "Консоль";
export const NEW_MODE_TITLE = "Режим";
/** The name of a new dictionary command; numbered without a space, as commands are written. */
const NEW_COMMAND_NAME = "command";

/**
 * Where a mode command sits: a mode of the console, or `everywhere` — the commands of every mode (decision 140).
 */
export type ScopeAt = string | { everywhere: true };

/** The properties of a console description the inspector edits; `undefined` removes a property. */
export type ConsolePatch = Partial<Pick<ConsoleDef,
  "title" | "prompt" | "banner" | "caseSensitive" | "parseFault" | "completion" | "look" | "unavailable">>;

/** The properties of a mode the inspector and the graph edit; `undefined` removes a property. */
export type ModePatch = Partial<Pick<ConsoleMode, "title" | "prompt" | "at" | "unavailable">>;

/** The properties of a dictionary command the inspector edits; `undefined` removes a property. */
export type CommandPatch = Partial<Pick<ConsoleCommand, "name" | "aliases" | "summary" | "conflicts" | "pattern" | "capture">>;

/** The properties of a flag; `undefined` removes a property. */
export type FlagPatch = Partial<Omit<ConsoleFlag, "id">>;

/** The properties of an argument; `undefined` removes a property. */
export type ArgPatch = Partial<Omit<ConsoleArg, "id">>;

/** Copies an object with a patch; a key with `undefined` is removed. */
function patched<T extends object>(obj: T, patch: object): T {
  const next = { ...obj } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  return next as T;
}

// ── Lookup ──────────────────────────────────────────────────────────────────

/**
 * A console of the scenario.
 *
 * @param s - The scenario.
 * @param id - The console id.
 * @returns The description, if any.
 */
export const consoleOf = (s: Scenario, id: string): ConsoleDef | undefined => s.consoles?.find((c) => c.id === id);

/**
 * A mode of a console.
 *
 * @param c - The console.
 * @param id - The mode id.
 * @returns The mode, if any.
 */
export const modeOf = (c: ConsoleDef, id: string): ConsoleMode | undefined => c.modes.find((m) => m.id === id);

/**
 * A dictionary command by its address: `<command>` or `<command>/<subcommand>`.
 *
 * @param c - The console.
 * @param path - The address.
 * @returns The command, if any.
 */
export function commandAt(c: ConsoleDef, path: string): ConsoleCommand | undefined {
  const [top, sub] = path.split("/");
  const cmd = c.commands?.find((x) => x.id === top);
  return sub === undefined ? cmd : cmd?.sub?.find((x) => x.id === sub);
}

/**
 * A dictionary command as it is typed: its name, for a subcommand the name of its command first.
 *
 * @param c - The console.
 * @param path - The address.
 * @returns The words; the address itself when there is no such command.
 */
export function commandText(c: ConsoleDef, path: string): string {
  const [top, sub] = path.split("/");
  const head = commandAt(c, top)?.name ?? top;
  return sub === undefined ? head : `${head} ${commandAt(c, path)?.name ?? sub}`;
}

/**
 * Every address of a dictionary: the commands and, after each, its subcommands.
 *
 * @param c - The console.
 * @returns The addresses in dictionary order.
 */
export function commandPaths(c: ConsoleDef): string[] {
  return (c.commands ?? []).flatMap((x) => [x.id, ...(x.sub ?? []).map((y) => `${x.id}/${y.id}`)]);
}

/**
 * The mode commands at a scope.
 *
 * @param c - The console.
 * @param at - A mode or `everywhere`.
 * @returns The list; `undefined` when there is no such mode.
 */
export function scopeCommands(c: ConsoleDef, at: ScopeAt): ConsoleModeCommand[] | undefined {
  if (typeof at !== "string") return c.everywhere ?? [];
  const m = modeOf(c, at);
  return m ? (m.commands ?? []) : undefined;
}

// ── Walking reactions ───────────────────────────────────────────────────────

/** What a walk does with one reaction: keep it (`true`), drop it (`false`) or replace it. */
type EffectFn = (e: Effect) => boolean | Effect;

/**
 * Every reaction of a command: its branches, «иначе», and inside prompts their branches, «иначе» and Ctrl+C.
 *
 * @param r - The reactions.
 * @returns The flat list.
 */
export function allEffects(r: Reactions): Effect[] {
  const out: Effect[] = [];
  const walk = (list: Effect[] | undefined) => {
    for (const e of list ?? []) {
      out.push(e);
      if ("ask" in e) {
        for (const b of e.ask.branches ?? []) walk(b.effects);
        walk(e.ask.otherwise);
        walk(e.ask.cancel);
      }
    }
  };
  for (const b of r.branches ?? []) walk(b.effects);
  walk(r.otherwise);
  return out;
}

/**
 * The modes a command moves the session into.
 *
 * @param c - The console.
 * @param mc - The mode command.
 * @returns The ids of existing modes, in order, once each.
 */
export function modeTargets(c: ConsoleDef, mc: Reactions): string[] {
  const out: string[] = [];
  for (const e of allEffects(mc)) {
    if (!("mode" in e) || (e.console !== undefined && e.console !== c.id)) continue;
    if (c.modes.some((m) => m.id === e.mode) && !out.includes(e.mode)) out.push(e.mode);
  }
  return out;
}

/**
 * Applies a function to every reaction of a list, prompts `ask` included with their branches, «иначе» and Ctrl+C,
 * and drops the conditions `drop` takes away from the branches of the prompts.
 *
 * @param list - The reactions.
 * @param fn - What becomes of a reaction.
 * @param drop - What becomes of a condition; absent — conditions stay.
 * @returns The new list, or the same list when nothing changed.
 */
function walkEffects(list: Effect[], fn: EffectFn, drop?: ConditionDrop): Effect[] {
  let changed = false;
  const out = list.flatMap((e) => {
    let next: Effect = e;
    if ("ask" in e) {
      const ask = walkReactions({ branches: e.ask.branches, otherwise: e.ask.otherwise }, fn, drop);
      const cancel = e.ask.cancel ? walkEffects(e.ask.cancel, fn, drop) : undefined;
      if (ask !== null || cancel !== e.ask.cancel) {
        const a = { ...e.ask };
        if (ask) {
          if (ask.branches) a.branches = ask.branches; else delete a.branches;
          if (ask.otherwise) a.otherwise = ask.otherwise; else delete a.otherwise;
        }
        if (cancel) a.cancel = cancel;
        next = { ...e, ask: a };
      }
    }
    const r = fn(next);
    if (r === false) { changed = true; return []; }
    if (r !== true) next = r;
    if (next !== e) changed = true;
    return [next];
  });
  return changed ? out : list;
}

/**
 * Applies {@link walkEffects} to the branches and «иначе» of reactions, trimming the conditions of the branches.
 *
 * @param r - The reactions.
 * @param fn - What becomes of a reaction.
 * @param drop - What becomes of a condition.
 * @returns The new branches and «иначе», or `null` when nothing changed.
 */
function walkReactions(r: Reactions, fn: EffectFn, drop?: ConditionDrop): Reactions | null {
  let changed = false;
  const branches = r.branches?.map((b) => {
    const t = drop && b.when !== undefined ? trimReactionWhen(b.when, drop) : null;
    const effects = walkEffects(b.effects, fn, drop);
    if (!t && effects === b.effects) return b;
    changed = true;
    return { ...b, ...(t ? { when: t.when } : {}), effects };
  });
  const otherwise = r.otherwise ? walkEffects(r.otherwise, fn, drop) : undefined;
  if (otherwise !== r.otherwise) changed = true;
  if (!changed) return null;
  return { ...(branches ? { branches } : {}), ...(otherwise ? { otherwise } : {}) };
}

/** Writes walked reactions over an object that carries them. */
function withReactions<T extends Reactions>(obj: T, r: Reactions | null): T {
  if (!r) return obj;
  const next = { ...obj, ...r };
  if (r.branches === undefined) delete next.branches;
  if (r.otherwise === undefined) delete next.otherwise;
  return next;
}

/**
 * Walks every reaction of one console: the commands of its modes and of `everywhere`, the traps of the modes.
 *
 * @param c - The console.
 * @param fn - What becomes of a reaction.
 * @param drop - What becomes of a condition.
 * @returns The new console, or the same one.
 */
function walkConsole(c: ConsoleDef, fn: EffectFn, drop?: ConditionDrop): ConsoleDef {
  let changed = false;
  const list = (cmds: ConsoleModeCommand[] | undefined) => {
    if (!cmds) return cmds;
    let hit = false;
    const out = cmds.map((mc) => {
      const r = walkReactions(mc, fn, drop);
      if (!r) return mc;
      hit = true;
      return withReactions(mc, r);
    });
    return hit ? out : cmds;
  };
  const modes = c.modes.map((m) => {
    const commands = list(m.commands);
    const trap = m.unavailable ? walkEffects(m.unavailable.effects, fn, drop) : undefined;
    if (commands === m.commands && trap === m.unavailable?.effects) return m;
    changed = true;
    return { ...m, ...(commands ? { commands } : {}), ...(trap ? { unavailable: { effects: trap } } : {}) };
  });
  const everywhere = list(c.everywhere);
  if (everywhere !== c.everywhere) changed = true;
  return changed ? { ...c, modes, ...(everywhere ? { everywhere } : {}) } : c;
}

/**
 * Walks the reactions of one scene: entry, zones, keys, the commits of its fields, its menu places.
 *
 * @param sc - The scene.
 * @param fn - What becomes of a reaction.
 * @param drop - What becomes of a condition.
 * @returns The new scene, or the same one.
 */
function walkScene(sc: Scene, fn: EffectFn, drop?: ConditionDrop): Scene {
  let out = sc;
  const set = <K extends keyof Scene>(k: K, val: Scene[K]) => { out = { ...out, [k]: val }; };
  if (sc.onEnter) { const r = walkReactions(sc.onEnter, fn, drop); if (r) set("onEnter", withReactions(sc.onEnter, r)); }
  const many = <T extends Reactions>(items: T[] | undefined, get: (x: T) => Reactions | undefined, put: (x: T, r: Reactions) => T) => {
    if (!items) return items;
    let hit = false;
    const res = items.map((x) => {
      const own = get(x);
      const r = own ? walkReactions(own, fn, drop) : null;
      if (!r) return x;
      hit = true;
      return put(x, withReactions(own!, r));
    });
    return hit ? res : items;
  };
  const zones = many(sc.zones, (z) => z, (_z, r) => r as typeof _z);
  if (zones !== sc.zones) set("zones", zones);
  const keys = many(sc.keys, (k) => k, (_k, r) => r as typeof _k);
  if (keys !== sc.keys) set("keys", keys);
  const fields = many(sc.fields as (Reactions & NonNullable<Scene["fields"]>[number])[] | undefined,
    (p) => p.onCommit, (p, r) => ({ ...p, onCommit: r }));
  if (fields !== sc.fields) set("fields", fields);
  if (sc.menus) {
    let hit = false;
    const menus = sc.menus.map((m) => {
      let place = m;
      if (m.override) {
        let over = false;
        const override = Object.fromEntries(Object.entries(m.override).map(([item, r]) => {
          const w = walkReactions(r, fn, drop);
          if (w) over = true;
          return [item, w ? withReactions(r, w) : r];
        }));
        if (over) place = { ...place, override };
      }
      if (m.rows) {
        let over = false;
        const rows = Object.fromEntries(Object.entries(m.rows).map(([row, own]) => [row, Object.fromEntries(Object.entries(own).map(([item, r]) => {
          const w = walkReactions(r, fn, drop);
          if (w) over = true;
          return [item, w ? withReactions(r, w) : r];
        }))]));
        if (over) place = { ...place, rows };
      }
      if (m.close) { const w = walkReactions(m.close, fn, drop); if (w) place = { ...place, close: withReactions(m.close, w) }; }
      if (place !== m) hit = true;
      return place;
    });
    if (hit) set("menus", menus);
  }
  return out;
}

/**
 * Walks every reaction and condition of the scenario: scene events, menus, consoles, the goal, milestones and traps.
 *
 * @param s - The scenario.
 * @param fn - What becomes of a reaction.
 * @param drop - What becomes of a condition.
 * @returns The new scenario, or the same one.
 */
function walkScenario(s: Scenario, fn: EffectFn, drop?: ConditionDrop): Scenario {
  let next = s;
  const scene = (sc: Scene) => walkScene(sc, fn, drop);
  const variants = s.variants.map((v) => {
    let changed = false;
    const scenes = v.scenes.map((sc) => { const n = scene(sc); if (n !== sc) changed = true; return n; });
    let routes = v.routes;
    if (drop && v.routes) {
      routes = v.routes.map((rt) => {
        let route = rt;
        const milestones = rt.milestones.map((m) => {
          const t = m.when !== undefined ? trimMilestoneWhen({ ...m, when: m.when }, drop) : null;
          return t ? { ...m, when: t.when } : m;
        });
        if (milestones.some((m, i) => m !== rt.milestones[i])) route = { ...route, milestones };
        if (rt.traps) {
          const traps = rt.traps.map((tr) => {
            const t = tr.when !== undefined ? trimReactionWhen(tr.when, drop) : null;
            return t ? { ...tr, when: t.when } : tr;
          });
          if (traps.some((t, i) => t !== rt.traps![i])) route = { ...route, traps };
        }
        if (route !== rt) changed = true;
        return route;
      });
    }
    return changed ? { ...v, scenes, ...(routes ? { routes } : {}) } : v;
  });
  if (variants.some((v, i) => v !== s.variants[i])) next = { ...next, variants };
  if (s.menus) {
    let hit = false;
    const menus = s.menus.map((m) => {
      let changed = false;
      const items = m.items.map((it) => {
        const r = walkReactions(it, fn, drop);
        if (!r) return it;
        changed = true;
        return withReactions(it, r);
      });
      if (!changed) return m;
      hit = true;
      return { ...m, items };
    });
    if (hit) next = { ...next, menus };
  }
  if (s.consoles) {
    const consoles = s.consoles.map((c) => walkConsole(c, fn, drop));
    if (consoles.some((c, i) => c !== s.consoles![i])) next = { ...next, consoles };
  }
  if (drop && s.goal) {
    const checks = s.goal.checks.map((ch) => {
      const t = trimWhen(ch.when, drop);
      return t ? { ...ch, when: t.when } : ch;
    });
    if (checks.some((ch, i) => ch !== s.goal!.checks[i])) next = { ...next, goal: { ...s.goal, checks } };
  }
  return next;
}

/** Replaces a console; `null` from `fn` — the command does not apply. */
function withConsole(s: Scenario, id: string, fn: (c: ConsoleDef) => ConsoleDef | null): Scenario | null {
  const i = s.consoles?.findIndex((c) => c.id === id) ?? -1;
  if (i < 0) return null;
  const next = fn(s.consoles![i]);
  if (!next) return null;
  const consoles = s.consoles!.slice();
  consoles[i] = next;
  return { ...s, consoles };
}

/** Replaces a mode of a console. */
function withMode(s: Scenario, console: string, mode: string, fn: (m: ConsoleMode, c: ConsoleDef) => ConsoleMode | null): Scenario | null {
  return withConsole(s, console, (c) => {
    const i = c.modes.findIndex((m) => m.id === mode);
    if (i < 0) return null;
    const next = fn(c.modes[i], c);
    if (!next) return null;
    const modes = c.modes.slice();
    modes[i] = next;
    return { ...c, modes };
  });
}

/** Replaces the mode commands of a scope. */
function withScope(s: Scenario, console: string, at: ScopeAt, fn: (list: ConsoleModeCommand[], c: ConsoleDef) => ConsoleModeCommand[] | null): Scenario | null {
  if (typeof at !== "string") {
    return withConsole(s, console, (c) => {
      const next = fn(c.everywhere ?? [], c);
      if (!next) return null;
      const out: ConsoleDef = { ...c, everywhere: next };
      if (!next.length) delete out.everywhere;
      return out;
    });
  }
  return withMode(s, console, at, (m, c) => {
    const next = fn(m.commands ?? [], c);
    if (!next) return null;
    const out: ConsoleMode = { ...m, commands: next };
    if (!next.length) delete out.commands;
    return out;
  });
}

// ── Console ─────────────────────────────────────────────────────────────────

/**
 * Adds a console with one start mode (card 17.1, «Вставка › Консоль»).
 *
 * @param s - The scenario.
 * @returns The new scenario and the console id.
 */
export function addConsole(s: Scenario): { scenario: Scenario; id: string } {
  const list = s.consoles ?? [];
  const id = `${CONSOLE_PREFIX}${maxSerial(list.map((c) => c.id), CONSOLE_PREFIX) + 1}`;
  const title = numberedTitle(NEW_CONSOLE_TITLE, new Set(list.map((c) => c.title ?? c.id)));
  const def: ConsoleDef = { id, title, prompt: "$", modes: [{ id: `${MODE_PREFIX}1`, title: NEW_MODE_TITLE, start: true }] };
  return { scenario: { ...s, consoles: [...list, def] }, id };
}

/**
 * Changes properties of a console description (card 17.1).
 *
 * @param s - The scenario.
 * @param id - The console id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setConsole(s: Scenario, id: string, patch: ConsolePatch): Scenario | null {
  return withConsole(s, id, (c) => patched(c, patch));
}

/**
 * Deletes a console: its places leave every scene and the Tab orders, and the reactions and conditions naming it go —
 * `print`, `ask` and `mode` addressed to it, `clear`, `show`, `hide` and `toggle` of `console:<id>`, the condition
 * «режим консоли». Milestones and traps on its commands stay for the checks.
 *
 * @param s - The scenario.
 * @param id - The console id.
 * @returns The new scenario or `null` when there is no such console.
 */
export function removeConsole(s: Scenario, id: string): Scenario | null {
  if (!consoleOf(s, id)) return null;
  const own = `console:${id}`;
  const consoles = s.consoles!.filter((c) => c.id !== id);
  let next: Scenario = { ...s, consoles };
  if (!consoles.length) delete next.consoles;
  next = {
    ...next,
    variants: next.variants.map((v) => ({
      ...v,
      scenes: v.scenes.map((sc) => {
        if (!sc.consoles?.some((p) => p.console === id) && !sc.focus) return sc;
        let out: Scene = sc;
        if (sc.consoles?.some((p) => p.console === id)) {
          const places = sc.consoles.filter((p) => p.console !== id);
          out = { ...out, consoles: places };
          if (!places.length) delete out.consoles;
        }
        return withoutFocus(out, own);
      }),
    })),
  };
  return walkScenario(next, (e) => {
    if (("print" in e || "ask" in e || "mode" in e) && e.console === id) return false;
    if ("clear" in e && e.clear === own) return false;
    if (("show" in e && e.show === own) || ("hide" in e && e.hide === own) || ("toggle" in e && e.toggle === own)) return false;
    return true;
  }, (a) => "console" in a && "mode" in a && a.console === id);
}

/** Takes an object out of a scene's Tab order and initial focus. */
function withoutFocus(sc: Scene, obj: string): Scene {
  const f = sc.focus;
  if (!f || (f.initial !== obj && !f.order?.includes(obj))) return sc;
  const focus = { ...f };
  if (focus.initial === obj) delete focus.initial;
  if (focus.order) focus.order = focus.order.filter((o) => o !== obj);
  return { ...sc, focus };
}

// ── Places ──────────────────────────────────────────────────────────────────

/**
 * Puts a console on a scene (card 17.15): a scene holds a console at most once.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param console - The console id.
 * @param box - The window in stage pixels.
 * @returns The new scenario or `null`.
 */
export function placeConsole(s: Scenario, device: string, scene: string, console: string, box: Box): Scenario | null {
  if (!consoleOf(s, console)) return null;
  return withSceneOf(s, device, scene, (sc) => {
    if (sc.consoles?.some((p) => p.console === console)) return null;
    return { ...sc, consoles: [...(sc.consoles ?? []), { console, x: box.x, y: box.y, w: box.w, h: box.h }] };
  });
}

/**
 * Changes a console place: the window, «Принимает ввод», «Скрыто», «Принадлежит элементу» (card 17.15).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param console - The console id.
 * @param patch - The properties; `undefined` removes one.
 * @returns The new scenario or `null`.
 */
export function setConsolePlace(
  s: Scenario, device: string, scene: string, console: string, patch: Partial<Omit<ConsolePlacement, "console">>,
): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    const i = sc.consoles?.findIndex((p) => p.console === console) ?? -1;
    if (i < 0) return null;
    const consoles = sc.consoles!.slice();
    consoles[i] = patched(consoles[i], patch);
    return { ...sc, consoles };
  });
}

/**
 * Puts another console into a console place (card 17.15, «Консоль»): the window, its properties, its place in the Tab
 * order and the scene's reactions showing or hiding it go over to the new console. A scene holds a console at most
 * once, so a console already on the scene is refused.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param from - The console of the place now.
 * @param to - The console it gets.
 * @returns The new scenario or `null`.
 */
export function setPlaceConsole(s: Scenario, device: string, scene: string, from: string, to: string): Scenario | null {
  if (from === to || !consoleOf(s, to)) return null;
  const was = `console:${from}`;
  const now = `console:${to}`;
  return withSceneOf(s, device, scene, (sc) => {
    const i = sc.consoles?.findIndex((p) => p.console === from) ?? -1;
    if (i < 0 || sc.consoles!.some((p) => p.console === to)) return null;
    const consoles = sc.consoles!.slice();
    consoles[i] = { ...consoles[i], console: to };
    let out: Scene = { ...sc, consoles };
    const f = out.focus;
    if (f && (f.initial === was || f.order?.includes(was))) {
      out = { ...out, focus: { ...f, ...(f.initial === was ? { initial: now } : {}), ...(f.order ? { order: f.order.map((o) => (o === was ? now : o)) } : {}) } };
    }
    return walkScene(out, (e) => {
      if ("show" in e && e.show === was) return { ...e, show: now };
      if ("hide" in e && e.hide === was) return { ...e, hide: now };
      if ("toggle" in e && e.toggle === was) return { ...e, toggle: now };
      return true;
    });
  });
}

/**
 * Takes a console off a scene, with its place in the Tab order and the scene's reactions showing or hiding it.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param console - The console id.
 * @returns The new scenario or `null`.
 */
export function removeConsolePlace(s: Scenario, device: string, scene: string, console: string): Scenario | null {
  const own = `console:${console}`;
  return withSceneOf(s, device, scene, (sc) => {
    if (!sc.consoles?.some((p) => p.console === console)) return null;
    const places = sc.consoles.filter((p) => p.console !== console);
    let out: Scene = { ...sc, consoles: places };
    if (!places.length) delete out.consoles;
    out = withoutFocus(out, own);
    return walkScene(out, (e) =>
      !(("show" in e && e.show === own) || ("hide" in e && e.hide === own) || ("toggle" in e && e.toggle === own)));
  });
}

/**
 * The scenes a console stands on (card 17.1, «Где стоит»).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @returns The device and scene of every place, in document order.
 */
export function consolePlaces(s: Scenario, console: string): { device: string; scene: string }[] {
  return s.variants.flatMap((v) => v.scenes.filter((sc) => sc.consoles?.some((p) => p.console === console)).map((sc) => ({ device: v.id, scene: sc.id })));
}

/**
 * The scene «Тестовый прогон с текущей сцены» starts on while a console is shown — its description, graph or
 * dictionary (stage К2, task 12): these views show no scene, so the scene shown last counts only when the console
 * stands on it; otherwise the start scene when it stands there, otherwise its first place on the device.
 *
 * @param s - The scenario.
 * @param device - The device of the run.
 * @param console - The console shown.
 * @param shown - The scene shown last.
 * @returns The scene to start on; `shown` when the console has no place on the device.
 */
export function consoleRunScene(s: Scenario, device: string, console: string, shown: string | undefined): string | undefined {
  const v = s.variants.find((x) => x.id === device);
  const hosts = new Set(consolePlaces(s, console).filter((p) => p.device === device).map((p) => p.scene));
  if (!v || hosts.size === 0 || (shown !== undefined && hosts.has(shown))) return shown;
  return hosts.has(v.start) ? v.start : v.scenes.find((sc) => hosts.has(sc.id))?.id;
}

// ── Modes ───────────────────────────────────────────────────────────────────

/**
 * Adds a mode to a console's graph (card 17.6, double click on the empty graph). The first mode is the start one.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - Where the card stands; absent — the layout places it.
 * @returns The new scenario and the mode id, or `null`.
 */
export function addMode(s: Scenario, console: string, at?: { x: number; y: number }): { scenario: Scenario; id: string } | null {
  const c = consoleOf(s, console);
  if (!c) return null;
  const id = `${MODE_PREFIX}${maxSerial(c.modes.map((m) => m.id), MODE_PREFIX) + 1}`;
  const title = numberedTitle(NEW_MODE_TITLE, new Set(c.modes.map((m) => m.title)));
  const mode: ConsoleMode = { id, title, ...(c.modes.length ? {} : { start: true }), ...(at ? { at } : {}) };
  const scenario = withConsole(s, console, (x) => ({ ...x, modes: [...x.modes, mode] }));
  return scenario ? { scenario, id } : null;
}

/**
 * Changes properties of a mode: title, prompt, the place of its card, its own trap (cards 17.6).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param mode - The mode id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setMode(s: Scenario, console: string, mode: string, patch: ModePatch): Scenario | null {
  if ("title" in patch && !patch.title?.trim()) return null;
  return withMode(s, console, mode, (m) => patched(m, "title" in patch ? { ...patch, title: patch.title!.trim() } : patch));
}

/**
 * Makes a mode the start one: a console has exactly one.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param mode - The mode id.
 * @returns The new scenario or `null` when it already is the start mode.
 */
export function setStartMode(s: Scenario, console: string, mode: string): Scenario | null {
  return withConsole(s, console, (c) => {
    const m = modeOf(c, mode);
    if (!m || m.start) return null;
    return { ...c, modes: c.modes.map((x) => (x.id === mode ? { ...x, start: true } : patched(x, { start: undefined }))) };
  });
}

/**
 * Deletes a mode: the reactions `{ mode }` leading into it go from every branch, the condition «режим консоли» on it
 * goes from every condition. The last mode of a console cannot go; the start mode passes to the first one left.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param mode - The mode id.
 * @returns The new scenario or `null`.
 */
export function removeMode(s: Scenario, console: string, mode: string): Scenario | null {
  const c = consoleOf(s, console);
  const m = c && modeOf(c, mode);
  if (!c || !m || c.modes.length < 2) return null;
  let modes = c.modes.filter((x) => x.id !== mode);
  if (m.start) modes = modes.map((x, i) => (i === 0 ? { ...x, start: true } : x));
  const drop: ConditionDrop = (a) => "console" in a && "mode" in a && a.console === console && a.mode === mode;
  // Inside a console's own commands a reaction `mode` may name no console: it is about that console.
  const own = walkConsole({ ...c, modes }, (e) => !("mode" in e && e.mode === mode && (e.console ?? console) === console), drop);
  const next = withConsole(s, console, () => own)!;
  // Everywhere else a reaction about this console names it.
  return walkScenario(next, (e) => !("mode" in e && e.mode === mode && e.console === console), drop);
}

// ── Dictionary ──────────────────────────────────────────────────────────────

/** Replaces the dictionary list a command lives in: the top level or the subcommands of `parent`. */
function withCommands(s: Scenario, console: string, parent: string | undefined, fn: (list: ConsoleCommand[]) => ConsoleCommand[] | null): Scenario | null {
  return withConsole(s, console, (c) => {
    if (parent === undefined) {
      const next = fn(c.commands ?? []);
      if (!next) return null;
      const out: ConsoleDef = { ...c, commands: next };
      if (!next.length) delete out.commands;
      return out;
    }
    const i = c.commands?.findIndex((x) => x.id === parent) ?? -1;
    if (i < 0) return null;
    const p = c.commands![i];
    const sub = fn(p.sub ?? []);
    if (!sub) return null;
    const commands = c.commands!.slice();
    const np: ConsoleCommand = { ...p, sub };
    if (!sub.length) delete np.sub;
    commands[i] = np;
    return { ...c, commands };
  });
}

/** Replaces one dictionary command by its address. */
function withCommand(s: Scenario, console: string, path: string, fn: (cmd: ConsoleCommand) => ConsoleCommand | null): Scenario | null {
  const [top, sub] = path.split("/");
  const parent = sub === undefined ? undefined : top;
  const id = sub ?? top;
  return withCommands(s, console, parent, (list) => {
    const i = list.findIndex((x) => x.id === id);
    if (i < 0) return null;
    const next = fn(list[i]);
    if (!next) return null;
    const out = list.slice();
    out[i] = next;
    return out;
  });
}

/** Every id of a dictionary, subcommands included: a new id must be unique among them (exchange-format.md, 3.9). */
function dictionaryIds(c: ConsoleDef): string[] {
  return (c.commands ?? []).flatMap((x) => [x.id, ...(x.sub ?? []).map((y) => y.id)]);
}

/**
 * Adds a dictionary command, or a subcommand of `parent` (cards 17.2, 17.3). Its name is free in its list.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param parent - The command a subcommand goes under; absent — a top-level command.
 * @returns The new scenario and the address of the command, or `null`.
 */
export function addCommand(s: Scenario, console: string, parent?: string): { scenario: Scenario; path: string } | null {
  const c = consoleOf(s, console);
  if (!c || (parent !== undefined && !c.commands?.some((x) => x.id === parent))) return null;
  const id = `${COMMAND_PREFIX}${maxSerial(dictionaryIds(c), COMMAND_PREFIX) + 1}`;
  const siblings = parent === undefined ? (c.commands ?? []) : (c.commands!.find((x) => x.id === parent)!.sub ?? []);
  const taken = new Set(siblings.map((x) => x.name));
  let name = NEW_COMMAND_NAME;
  for (let n = 2; taken.has(name); n += 1) name = `${NEW_COMMAND_NAME}${n}`;
  const scenario = withCommands(s, console, parent, (list) => [...list, { id, name }]);
  return scenario ? { scenario, path: parent === undefined ? id : `${parent}/${id}` } : null;
}

/**
 * Changes properties of a dictionary command (cards 17.3–17.5).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The address.
 * @param patch - The properties.
 * @returns The new scenario or `null`; an empty name is refused.
 */
export function setCommand(s: Scenario, console: string, path: string, patch: CommandPatch): Scenario | null {
  if ("name" in patch && !patch.name?.trim()) return null;
  return withCommand(s, console, path, (cmd) => patched(cmd, "name" in patch ? { ...patch, name: patch.name!.trim() } : patch));
}

/** A text as a regular expression that matches it literally. */
const literal = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Switches how a command's line is parsed (cards 17.3, 17.5, «Разбор строки»): by flags and arguments, or by a
 * regular expression over the whole line (decision 129). To the expression: the flags, the arguments and the pairs of
 * incompatible flags go, with the conditions on them in the modes (as deleting each would), and the expression starts
 * as the name itself. Back to words: the expression and its group captures go, with the conditions on the groups. A
 * command with subcommands, and a subcommand, are parsed by words only.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The command address.
 * @param by - `words` or `pattern`.
 * @returns The new scenario or `null` when nothing changes or it does not apply.
 */
export function setCommandParse(s: Scenario, console: string, path: string, by: "words" | "pattern"): Scenario | null {
  const c = consoleOf(s, console);
  const cmd = c && commandAt(c, path);
  if (!cmd || path.includes("/")) return null;
  if (by === "pattern") {
    if (cmd.pattern !== undefined || cmd.sub?.length) return null;
    let next = s;
    for (const f of cmd.flags ?? []) next = removeFlag(next, console, path, f.id) ?? next;
    for (const a of cmd.args ?? []) next = removeArg(next, console, path, a.id) ?? next;
    return withCommand(next, console, path, (x) => {
      const out: ConsoleCommand = { ...x, pattern: `^${literal(x.name)}$` };
      delete out.flags;
      delete out.args;
      delete out.conflicts;
      return out;
    });
  }
  if (cmd.pattern === undefined) return null;
  const next = withCommand(s, console, path, (x) => {
    const out: ConsoleCommand = { ...x };
    delete out.pattern;
    delete out.capture;
    return out;
  });
  return next && dropCommandAtoms(next, console, path, (a) => "arg" in a);
}

/**
 * Moves a dictionary command within its list (card 17.2): the order is the order of `help` and of the Tab list.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The address.
 * @param to - The new index in its list.
 * @returns The new scenario or `null` when it does not move.
 */
export function moveCommand(s: Scenario, console: string, path: string, to: number): Scenario | null {
  const [top, sub] = path.split("/");
  const id = sub ?? top;
  return withCommands(s, console, sub === undefined ? undefined : top, (list) => {
    const from = list.findIndex((x) => x.id === id);
    const dest = Math.max(0, Math.min(list.length - 1, to));
    if (from < 0 || from === dest) return null;
    const out = list.slice();
    const [item] = out.splice(from, 1);
    out.splice(dest, 0, item);
    return out;
  });
}

/** Is a mode command about this address or one of its subcommands? */
const aboutCommand = (mc: ConsoleModeCommand, path: string) => mc.command === path || mc.command.startsWith(`${path}/`);

/**
 * Where a dictionary command acts (card 17.7, «Где действует»): the modes and `everywhere` holding it.
 *
 * @param c - The console.
 * @param path - The address.
 * @returns The scopes in graph order, `everywhere` last.
 */
export function commandScopes(c: ConsoleDef, path: string): ScopeAt[] {
  const out: ScopeAt[] = c.modes.filter((m) => m.commands?.some((mc) => mc.command === path)).map((m) => m.id);
  if (c.everywhere?.some((mc) => mc.command === path)) out.push({ everywhere: true });
  return out;
}

/**
 * Does deleting a dictionary command take mode commands along (card 17.7: the deletion asks first then)?
 *
 * @param c - The console.
 * @param path - The address.
 * @returns How many mode commands, of it and of its subcommands, would go.
 */
export function commandUses(c: ConsoleDef, path: string): number {
  return [...c.modes.flatMap((m) => m.commands ?? []), ...(c.everywhere ?? [])].filter((mc) => aboutCommand(mc, path)).length;
}

/**
 * Deletes a dictionary command or a subcommand: its arrows and commands on the spot leave every mode and
 * `everywhere` (card 17.7), those of its subcommands too.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The address.
 * @returns The new scenario or `null`.
 */
export function removeCommand(s: Scenario, console: string, path: string): Scenario | null {
  const [top, sub] = path.split("/");
  const id = sub ?? top;
  const gone = withCommands(s, console, sub === undefined ? undefined : top, (list) =>
    (list.some((x) => x.id === id) ? list.filter((x) => x.id !== id) : null));
  if (!gone) return null;
  return withConsole(gone, console, (c) => {
    const keep = (list: ConsoleModeCommand[] | undefined) => list?.filter((mc) => !aboutCommand(mc, path));
    const modes = c.modes.map((m) => {
      if (!m.commands?.some((mc) => aboutCommand(mc, path))) return m;
      const commands = keep(m.commands)!;
      const out: ConsoleMode = { ...m, commands };
      if (!commands.length) delete out.commands;
      return out;
    });
    const everywhere = keep(c.everywhere);
    const out: ConsoleDef = { ...c, modes, ...(everywhere ? { everywhere } : {}) };
    if (everywhere && !everywhere.length) delete out.everywhere;
    return out;
  });
}

/**
 * Adds a flag to a command (card 17.3). It starts without names: the checks report it until one is given.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The command address.
 * @returns The new scenario and the flag id, or `null`.
 */
export function addFlag(s: Scenario, console: string, path: string): { scenario: Scenario; id: string } | null {
  const cmd = consoleOf(s, console) && commandAt(consoleOf(s, console)!, path);
  if (!cmd || cmd.pattern !== undefined) return null;
  const id = `${FLAG_PREFIX}${maxSerial((cmd.flags ?? []).map((f) => f.id), FLAG_PREFIX) + 1}`;
  const scenario = withCommand(s, console, path, (x) => ({ ...x, flags: [...(x.flags ?? []), { id }] }));
  return scenario ? { scenario, id } : null;
}

/**
 * Changes a flag (card 17.3).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The command address.
 * @param flag - The flag id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setFlag(s: Scenario, console: string, path: string, flag: string, patch: FlagPatch): Scenario | null {
  return withCommand(s, console, path, (x) => {
    const i = x.flags?.findIndex((f) => f.id === flag) ?? -1;
    if (i < 0) return null;
    const flags = x.flags!.slice();
    flags[i] = patched(flags[i], patch);
    // A flag without a value has neither a list nor a rule.
    if (flags[i].value !== true) { delete flags[i].choices; delete flags[i].rule; }
    return { ...x, flags };
  });
}

/**
 * Deletes a flag: it leaves the pairs of incompatible flags, and the conditions «флаг указан» and «значение флага» on
 * it leave the commands of the modes.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The command address.
 * @param flag - The flag id.
 * @returns The new scenario or `null`.
 */
export function removeFlag(s: Scenario, console: string, path: string, flag: string): Scenario | null {
  const next = withCommand(s, console, path, (x) => {
    if (!x.flags?.some((f) => f.id === flag)) return null;
    const out: ConsoleCommand = { ...x, flags: x.flags.filter((f) => f.id !== flag) };
    if (!out.flags!.length) delete out.flags;
    if (x.conflicts) {
      const conflicts = x.conflicts.filter(([a, b]) => a !== flag && b !== flag);
      if (conflicts.length) out.conflicts = conflicts; else delete out.conflicts;
    }
    return out;
  });
  return next && dropCommandAtoms(next, console, path, (a) => ("flag" in a && a.flag === flag) || ("arg" in a && a.arg === flag));
}

/**
 * Adds a positional argument to a command (cards 17.3, 17.4).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The command address.
 * @returns The new scenario and the argument id, or `null`.
 */
export function addArg(s: Scenario, console: string, path: string): { scenario: Scenario; id: string } | null {
  const cmd = consoleOf(s, console) && commandAt(consoleOf(s, console)!, path);
  if (!cmd || cmd.pattern !== undefined) return null;
  const id = `${ARG_PREFIX}${maxSerial((cmd.args ?? []).map((a) => a.id), ARG_PREFIX) + 1}`;
  const scenario = withCommand(s, console, path, (x) => ({ ...x, args: [...(x.args ?? []), { id }] }));
  return scenario ? { scenario, id } : null;
}

/**
 * Changes an argument (card 17.4). «Забирает остаток строки» belongs to the last argument only.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The command address.
 * @param arg - The argument id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setArg(s: Scenario, console: string, path: string, arg: string, patch: ArgPatch): Scenario | null {
  return withCommand(s, console, path, (x) => {
    const i = x.args?.findIndex((a) => a.id === arg) ?? -1;
    if (i < 0) return null;
    if (patch.rest === true && i !== x.args!.length - 1) return null;
    const args = x.args!.slice();
    args[i] = patched(args[i], patch);
    return { ...x, args };
  });
}

/**
 * Moves an argument: the order is the order of the words in the line. «Забирает остаток строки» stays only on the last.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The command address.
 * @param arg - The argument id.
 * @param to - The new index.
 * @returns The new scenario or `null`.
 */
export function moveArg(s: Scenario, console: string, path: string, arg: string, to: number): Scenario | null {
  return withCommand(s, console, path, (x) => {
    const list = x.args ?? [];
    const from = list.findIndex((a) => a.id === arg);
    const dest = Math.max(0, Math.min(list.length - 1, to));
    if (from < 0 || from === dest) return null;
    const args = list.slice();
    const [item] = args.splice(from, 1);
    args.splice(dest, 0, item);
    return { ...x, args: args.map((a, i) => (a.rest && i !== args.length - 1 ? patched(a, { rest: undefined }) : a)) };
  });
}

/**
 * Deletes an argument: the conditions «значение аргумента» on it leave the commands of the modes; `{{arg.<id>}}` in
 * the texts stays for the checks.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param path - The command address.
 * @param arg - The argument id.
 * @returns The new scenario or `null`.
 */
export function removeArg(s: Scenario, console: string, path: string, arg: string): Scenario | null {
  const next = withCommand(s, console, path, (x) => {
    if (!x.args?.some((a) => a.id === arg)) return null;
    const out: ConsoleCommand = { ...x, args: x.args.filter((a) => a.id !== arg) };
    if (!out.args!.length) delete out.args;
    return out;
  });
  return next && dropCommandAtoms(next, console, path, (a) => "arg" in a && a.arg === arg);
}

/** Drops conditions from the branches of the mode commands of one dictionary command. */
function dropCommandAtoms(s: Scenario, console: string, path: string, drop: ConditionDrop): Scenario | null {
  return withConsole(s, console, (c) => {
    const fix = (list: ConsoleModeCommand[] | undefined) => list?.map((mc) => {
      if (mc.command !== path) return mc;
      return withReactions(mc, walkReactions(mc, () => true, drop));
    });
    const out = { ...c, modes: c.modes.map((m) => (m.commands ? { ...m, commands: fix(m.commands) } : m)) };
    if (c.everywhere) out.everywhere = fix(c.everywhere);
    return out;
  });
}

// ── Scopes: arrows and commands on the spot ─────────────────────────────────

/**
 * Adds a scope of a command (card 17.8): the command becomes available in a mode — on the spot, or as an arrow into
 * `to` — or in every mode. A mode where the command already acts is refused: a second scope in the same mode differs
 * by conditions, it is a branch added on the graph ({@link addTransition}).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - The mode or `everywhere`.
 * @param command - The dictionary address.
 * @param to - The mode an arrow leads into; absent — on the spot.
 * @returns The new scenario or `null`.
 */
export function addScope(s: Scenario, console: string, at: ScopeAt, command: string, to?: string): Scenario | null {
  const c = consoleOf(s, console);
  if (!c || !commandAt(c, command) || (to !== undefined && !modeOf(c, to))) return null;
  return withScope(s, console, at, (list) => {
    if (list.some((mc) => mc.command === command)) return null;
    return [...list, { command, branches: [{ effects: to !== undefined ? [{ mode: to }] : [] }] }];
  });
}

/**
 * Takes a command out of a scope with all its branches (card 17.7, «Убрать»).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - The mode or `everywhere`.
 * @param command - The dictionary address.
 * @returns The new scenario or `null`.
 */
export function removeScope(s: Scenario, console: string, at: ScopeAt, command: string): Scenario | null {
  return withScope(s, console, at, (list) => (list.some((mc) => mc.command === command) ? list.filter((mc) => mc.command !== command) : null));
}

/**
 * Makes a command available in every mode (card 17.8, «Во всех режимах»): its scopes in single modes go and one
 * command in `everywhere` stays — the branches of the first scope, if it had any, come along.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param command - The dictionary address.
 * @returns The new scenario or `null` when it already acts everywhere.
 */
export function makeEverywhere(s: Scenario, console: string, command: string): Scenario | null {
  const c = consoleOf(s, console);
  if (!c || !commandAt(c, command) || c.everywhere?.some((mc) => mc.command === command)) return null;
  const first = c.modes.flatMap((m) => m.commands ?? []).find((mc) => mc.command === command);
  // An arrow cannot act everywhere: reactions `mode` stay only if they came with the first scope.
  const moved: ConsoleModeCommand = first ? { ...first } : { command, branches: [{ effects: [] }] };
  return withConsole(s, console, (x) => ({
    ...x,
    modes: x.modes.map((m) => {
      if (!m.commands?.some((mc) => mc.command === command)) return m;
      const commands = m.commands.filter((mc) => mc.command !== command);
      const out: ConsoleMode = { ...m, commands };
      if (!commands.length) delete out.commands;
      return out;
    }),
    everywhere: [...(x.everywhere ?? []), moved],
  }));
}

/**
 * Replaces the branches and «иначе» of a mode command — what the property panels of an arrow and of a command on the
 * spot edit (cards 17.9, 17.10, 17.12, 17.13).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - The mode or `everywhere`.
 * @param command - The dictionary address.
 * @param r - The new reactions.
 * @returns The new scenario or `null`.
 */
export function setScopeReactions(s: Scenario, console: string, at: ScopeAt, command: string, r: Reactions): Scenario | null {
  return withScope(s, console, at, (list) => {
    const i = list.findIndex((mc) => mc.command === command);
    if (i < 0) return null;
    const out = list.slice();
    out[i] = withReactions<ConsoleModeCommand>({ command }, { ...(r.branches ? { branches: r.branches } : {}), ...(r.otherwise ? { otherwise: r.otherwise } : {}) });
    return out;
  });
}

/**
 * Draws an arrow (card 17.6, a transition dragged from one mode to another): a branch with the reaction `{ mode: to }`
 * is added to the command in `from` — the first one when the command was not available there, the next one
 * otherwise (card 17.9).
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param from - The mode the arrow starts in.
 * @param command - The dictionary address.
 * @param to - The mode it leads into.
 * @returns The new scenario and the index of the branch, or `null`.
 */
export function addTransition(s: Scenario, console: string, from: string, command: string, to: string): { scenario: Scenario; branch: number } | null {
  const c = consoleOf(s, console);
  if (!c || !modeOf(c, from) || !modeOf(c, to) || !commandAt(c, command)) return null;
  let branch = 0;
  const scenario = withScope(s, console, from, (list) => {
    const i = list.findIndex((mc) => mc.command === command);
    if (i < 0) return [...list, { command, branches: [{ effects: [{ mode: to }] }] }];
    const mc = list[i];
    const branches = [...(mc.branches ?? []), { effects: [{ mode: to } as Effect] }];
    branch = branches.length - 1;
    const out = list.slice();
    out[i] = { ...mc, branches };
    return out;
  });
  return scenario ? { scenario, branch } : null;
}

/**
 * Changes where a branch leads (card 17.9, «В режим», the end of an arrow dragged onto another mode): the reaction
 * `mode` of the branch is set, replaced or — `null` — removed, which turns the arrow into a command on the spot.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - The mode or `everywhere`.
 * @param command - The dictionary address.
 * @param branch - The branch index, or `otherwise`.
 * @param to - The mode, or `null`.
 * @returns The new scenario or `null`.
 */
export function setBranchMode(
  s: Scenario, console: string, at: ScopeAt, command: string, branch: number | "otherwise", to: string | null,
): Scenario | null {
  const c = consoleOf(s, console);
  if (!c || (to !== null && !modeOf(c, to))) return null;
  const retarget = (effects: Effect[]): Effect[] => {
    const rest = effects.filter((e) => !("mode" in e && e.console === undefined));
    return to === null ? rest : [...rest, { mode: to }];
  };
  return withScope(s, console, at, (list) => {
    const i = list.findIndex((mc) => mc.command === command);
    if (i < 0) return null;
    const mc = list[i];
    let next: ConsoleModeCommand;
    if (branch === "otherwise") {
      next = { ...mc, otherwise: retarget(mc.otherwise ?? []) };
      if (!next.otherwise!.length) delete next.otherwise;
    } else {
      if (!mc.branches?.[branch]) return null;
      const branches = mc.branches.slice();
      branches[branch] = { ...branches[branch], effects: retarget(branches[branch].effects) };
      next = { ...mc, branches };
    }
    const out = list.slice();
    out[i] = next;
    return out;
  });
}

/**
 * Moves the start of an arrow to another mode (card 17.9, «Из режима»): the branch leaves the command in `from` —
 * the whole command when it was its only branch — and becomes the next branch of the command in `to`.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param from - The mode the branch is in.
 * @param command - The dictionary address.
 * @param branch - The branch index.
 * @param to - The mode it moves to.
 * @returns The new scenario or `null`.
 */
export function moveBranch(s: Scenario, console: string, from: string, command: string, branch: number, to: string): Scenario | null {
  const c = consoleOf(s, console);
  const mc = c && modeOf(c, from)?.commands?.find((x) => x.command === command);
  const b = mc?.branches?.[branch];
  if (!c || !mc || !b || from === to || !modeOf(c, to)) return null;
  const left = withScope(s, console, from, (list) => {
    const rest = mc.branches!.filter((_, i) => i !== branch);
    if (!rest.length && !mc.otherwise?.length) return list.filter((x) => x.command !== command);
    return list.map((x) => (x.command === command ? withReactions(x, { branches: rest.length ? rest : undefined, otherwise: x.otherwise }) : x));
  });
  return left && withScope(left, console, to, (list) => {
    const i = list.findIndex((x) => x.command === command);
    if (i < 0) return [...list, { command, branches: [b] }];
    const out = list.slice();
    out[i] = { ...out[i], branches: [...(out[i].branches ?? []), b] };
    return out;
  });
}

/**
 * Takes one branch out of a mode command (Delete on an arrow, card 17.6); a command left with neither branches nor
 * «иначе» leaves the mode.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - The mode or `everywhere`.
 * @param command - The dictionary address.
 * @param branch - The branch index.
 * @returns The new scenario or `null`.
 */
export function removeBranch(s: Scenario, console: string, at: ScopeAt, command: string, branch: number): Scenario | null {
  return withScope(s, console, at, (list) => {
    const mc = list.find((x) => x.command === command);
    if (!mc?.branches?.[branch]) return null;
    const rest = mc.branches.filter((_, i) => i !== branch);
    if (!rest.length && !mc.otherwise?.length) return list.filter((x) => x.command !== command);
    return list.map((x) => (x === mc ? withReactions(x, { branches: rest.length ? rest : undefined, otherwise: x.otherwise }) : x));
  });
}

/**
 * Takes an arrow off the graph (Delete on an arrow, card 17.6): the command in `from` no longer leads into `to`. Its
 * branches that move the session there go whole; a reaction `{ mode: to }` left in «иначе» or inside a prompt goes
 * alone. A command left with neither branches nor «иначе» leaves the mode.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param from - The mode the arrow starts in, or `everywhere`.
 * @param command - The dictionary address.
 * @param to - The mode the arrow leads into.
 * @returns The new scenario or `null` when there is no such arrow.
 */
export function removeTransition(s: Scenario, console: string, from: ScopeAt, command: string, to: string): Scenario | null {
  const into = (e: Effect) => "mode" in e && e.mode === to && (e.console === undefined || e.console === console);
  return withScope(s, console, from, (list) => {
    const mc = list.find((x) => x.command === command);
    if (!mc) return null;
    const kept = (mc.branches ?? []).filter((b) => !b.effects.some(into));
    const base: Reactions = { ...(kept.length ? { branches: kept } : {}), ...(mc.otherwise ? { otherwise: mc.otherwise } : {}) };
    const walked = walkReactions(base, (e) => !into(e));
    if (kept.length === (mc.branches?.length ?? 0) && !walked) return null;
    const r = walked ?? base;
    const next: ConsoleModeCommand = {
      command,
      ...(r.branches?.length ? { branches: r.branches } : {}),
      ...(r.otherwise?.length ? { otherwise: r.otherwise } : {}),
    };
    if (!next.branches && !next.otherwise) return list.filter((x) => x !== mc);
    return list.map((x) => (x === mc ? next : x));
  });
}

/**
 * The holder of the reactions of a mode command for the commands of `document/reactions` (cards 17.9, 17.10): the
 * switch of the properties of an arrow or of a command on the spot edits the command through it.
 *
 * @param console - The console id.
 * @param at - The mode or `everywhere`.
 * @param command - The dictionary address.
 * @returns The holder.
 */
export function scopeSlot(console: string, at: ScopeAt, command: string): ReactionsSlot {
  return {
    slot: (s, fn) => {
      const c = consoleOf(s, console);
      const mc = c && scopeCommands(c, at)?.find((x) => x.command === command);
      if (!mc) return null;
      const r = fn({ ...(mc.branches ? { branches: mc.branches } : {}), ...(mc.otherwise ? { otherwise: mc.otherwise } : {}) });
      return r && setScopeReactions(s, console, at, command, r);
    },
  };
}

/**
 * Gives a mode command another dictionary command (card 17.9, «Команда»): its branches and «иначе» stay. A command
 * that already acts in the same place is refused — two entries of one command in a mode are an error of the format.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - The mode or `everywhere`.
 * @param command - The current dictionary address.
 * @param next - The new one.
 * @returns The new scenario or `null`.
 */
export function setScopeCommand(s: Scenario, console: string, at: ScopeAt, command: string, next: string): Scenario | null {
  const c = consoleOf(s, console);
  if (!c || command === next || !commandAt(c, next)) return null;
  return withScope(s, console, at, (list) => {
    if (list.some((mc) => mc.command === next) || !list.some((mc) => mc.command === command)) return null;
    return list.map((mc) => (mc.command === command ? { ...mc, command: next } : mc));
  });
}

/**
 * Moves a mode command with all its branches into another mode (card 17.9, «Из режима»). A mode where the command
 * already acts is refused.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param from - The mode or `everywhere` it is in.
 * @param command - The dictionary address.
 * @param to - The mode or `everywhere` it moves to.
 * @returns The new scenario or `null`.
 */
export function moveScope(s: Scenario, console: string, from: ScopeAt, command: string, to: ScopeAt): Scenario | null {
  const c = consoleOf(s, console);
  const mc = c && scopeCommands(c, from)?.find((x) => x.command === command);
  const same = typeof from === "string" ? from === to : typeof to !== "string";
  if (!c || !mc || same) return null;
  const there = scopeCommands(c, to);
  if (!there && typeof to === "string" && !modeOf(c, to)) return null;
  if (there?.some((x) => x.command === command)) return null;
  const left = withScope(s, console, from, (list) => list.filter((x) => x.command !== command));
  return left && withScope(left, console, to, (list) => [...list, mc]);
}

/**
 * Turns an arrow to another mode (card 17.9, «В режим»): every reaction `{ mode: to }` of the command — in its
 * branches, «иначе» and prompts — leads into `next` instead.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - The mode or `everywhere` the arrow starts in.
 * @param command - The dictionary address.
 * @param to - The mode it leads into now.
 * @param next - The mode it will lead into.
 * @returns The new scenario or `null`.
 */
export function retargetTransition(s: Scenario, console: string, at: ScopeAt, command: string, to: string, next: string): Scenario | null {
  const c = consoleOf(s, console);
  if (!c || to === next || !modeOf(c, next)) return null;
  return withScope(s, console, at, (list) => {
    const i = list.findIndex((x) => x.command === command);
    if (i < 0) return null;
    const walked = walkReactions(list[i], (e) => ("mode" in e && e.mode === to && (e.console === undefined || e.console === console) ? { ...e, mode: next } : true));
    if (!walked) return null;
    const out = list.slice();
    out[i] = withReactions(list[i], walked);
    return out;
  });
}

/**
 * What a scope does (card 17.7, «Где действует», «Что делает»): stays — every reaction `mode` of the command goes — or
 * leads into `next` — every reaction `mode` leads there; a command that moved nowhere gets `{ mode: next }` at the end of
 * each branch and of «иначе», or a first branch with it when it had none.
 *
 * @param s - The scenario.
 * @param console - The console id.
 * @param at - The mode or `everywhere`.
 * @param command - The dictionary address.
 * @param next - The mode it will lead into; absent — on the spot.
 * @returns The new scenario or `null` when nothing changes.
 */
export function setScopeTarget(s: Scenario, console: string, at: ScopeAt, command: string, next?: string): Scenario | null {
  const c = consoleOf(s, console);
  if (!c || (next !== undefined && !modeOf(c, next))) return null;
  const own = (e: Effect): e is Extract<Effect, { mode: string }> => "mode" in e && (e.console === undefined || e.console === console);
  return withScope(s, console, at, (list) => {
    const i = list.findIndex((x) => x.command === command);
    if (i < 0) return null;
    const mc = list[i];
    let r: Reactions | null;
    if (allEffects(mc).some(own)) {
      r = walkReactions(mc, (e) => (!own(e) ? true : next === undefined ? false : e.mode === next ? true : { ...e, mode: next }));
    } else {
      if (next === undefined) return null;
      const lead = (l: Effect[]): Effect[] => [...l, { mode: next }];
      r = !mc.branches?.length && !mc.otherwise
        ? { branches: [{ effects: [{ mode: next }] }] }
        : {
          ...(mc.branches ? { branches: mc.branches.map((b) => ({ ...b, effects: lead(b.effects) })) } : {}),
          ...(mc.otherwise ? { otherwise: lead(mc.otherwise) } : {}),
        };
    }
    if (!r) return null;
    const out = list.slice();
    out[i] = withReactions(mc, r);
    return out;
  });
}

// ── Attributes ──────────────────────────────────────────────────────────────

/**
 * Is a field a system attribute — a field with no place on any scene of any device (card 17.11)?
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @returns Whether it is.
 */
export function isAttribute(s: Scenario, field: string): boolean {
  return !s.variants.some((v) => v.scenes.some((sc) => sc.fields?.some((p) => p.field === field)));
}

/**
 * The system attributes of the scenario, in the order of `fields`.
 *
 * @param s - The scenario.
 * @returns The fields with no place.
 */
export function attributes(s: Scenario): FieldDef[] {
  return (s.fields ?? []).filter((f) => isAttribute(s, f.id));
}
