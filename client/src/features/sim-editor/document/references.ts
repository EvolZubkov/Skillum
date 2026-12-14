/**
 * @module features/sim-editor/document/references
 * @description References to an option of a field, to an operation, to a field and to the correct value of a field
 * (plan Э4, decision Э4-2; decisions 96, 99; decision Э4-17; card 5.12).
 *
 * One walk over the scenario, {@link sweep}, both finds the references and clears them, so the list the deletion
 * dialogs show (cards 5.9, 8.16) and what the deletion does can never part. What a deletion does:
 *
 * - an option: its frames leave the field places (`options[]`) and its rows leave the lists (`list.rows[]`); the
 *   conditions `{ field, is: <option> }` leave the conditions of branches, traps, milestones and goal checks; the
 *   reactions `{ set: <field>, value: <option> }` leave the branches; an initial value naming it becomes «не выбрано»
 *   (decision Э4-15), a correct value naming it becomes «не задано» and «Неверный ввод — сбой» goes off with it
 *   (decision 99);
 * - an operation: the reactions `{ operation }` leave the branches, the other reactions of the branch stay; the
 *   conditions `{ operation, done }` leave every condition;
 * - a field of the scenario (owner, 2026-12-13, card 5.12): its places leave the scenes with their reactions; the
 *   conditions on it leave every condition, «Поля заполнены» and «Поля пустые» only lose the field; the reactions
 *   `set`, `clear`, and showing or hiding its place leave the branches.
 *
 * A condition with nothing left becomes `{ all: [] }` (`EMPTY_WHEN` of the conditions module): the branch, the check, the milestone or
 * the trap stays and the checks report it.
 *
 * The readers of a correct value (decision 99; cards 5.1–5.3) are only found, never cleared: the branches with
 * «Значение верное» or «Значение неверное» of the field's places, the milestones of the field — without a condition
 * a field milestone means «the value is correct» (`shared/sim/routes`) — and the goal checks over the field.
 */
import type {
  ConditionAtom, Effect, EventRef, FieldDef, FieldPlacement, Reactions, Scenario, Scene, Variant,
} from "@shared/sim/contract";
import { atomsOf, groupsOf, trimReactionWhen, trimWhen, type ConditionChange, type ConditionDrop } from "./conditions";

/** What the references are looked for. */
export type RefTarget =
  | { kind: "option"; field: string; value: string }
  | { kind: "operation"; id: string }
  | { kind: "field"; field: string }
  | { kind: "correct"; field: string };

/** Which list of an event a reference sits in: a branch by its index, or «иначе». */
export type BranchAt = number | "otherwise";

/** Where a reference is. */
export type RefPlace =
  /** The description of the field itself: its initial or correct value. */
  | { kind: "field"; field: string }
  /** A place of the field on a scene: frames of options, rows of the list. */
  | { kind: "place"; device: string; scene: string; field: string }
  /** A branch of an event of a scene. */
  | { kind: "event"; device: string; scene: string; event: EventRef; branch: BranchAt }
  /**
   * A menu item of the scenario's menus, or one overridden on a scene (`device` and `scene` given); no `item` — the
   * closing of the menu on the scene.
   */
  | { kind: "menu"; menu: string; item?: string; branch: BranchAt; device?: string; scene?: string }
  /** A goal check, by its index. */
  | { kind: "goalCheck"; index: number }
  /** A milestone of a route. */
  | { kind: "milestone"; device: string; route: string; milestone: string }
  /** A trap of a route, by its index. */
  | { kind: "trap"; device: string; route: string; trap: number };

/** One reference and what the deletion does to it. */
export interface Reference {
  where: RefPlace;
  /** The condition loses conditions: some (`trimmed`) or all (`cleared`). */
  condition?: ConditionChange;
  /** The reactions that go. */
  removed?: Effect[];
  /** The reactions of the same list that stay: of a branch, always given. */
  kept?: Effect[];
  /** How many frames of options and rows of the list go. */
  frames?: number;
  /** The values of the field description that are reset. */
  values?: ("initial" | "correct")[];
  /** The place leaves the scene: the field it shows is deleted. */
  gone?: true;
}

/** What a deletion takes away; every part is optional. */
interface Rule {
  atom?: ConditionDrop;
  effect?: (e: Effect) => boolean;
  place?: (p: FieldPlacement) => { place: FieldPlacement; frames: number } | null;
  field?: (f: FieldDef) => { def: FieldDef; values: ("initial" | "correct")[] } | null;
  /** The place leaves the scene. */
  dropPlace?: (p: FieldPlacement) => boolean;
}

/** An event holder of a scene and the event it is. */
type Holder = { r: Reactions; at: (branch: BranchAt) => RefPlace };

function sweepList(effects: Effect[] | undefined, rule: Rule): { list: Effect[]; removed: Effect[] } | null {
  if (!effects || !rule.effect) return null;
  const removed = effects.filter(rule.effect);
  return removed.length ? { list: effects.filter((e) => !rule.effect!(e)), removed } : null;
}

/** Clears one set of reactions; `null` — nothing in it refers to the target. */
function sweepReactions(h: Holder, rule: Rule, refs: Reference[]): Reactions | null {
  let changed = false;
  const branches = h.r.branches?.map((b, i) => {
    const cond = rule.atom && b.when !== undefined ? trimReactionWhen(b.when, rule.atom) : null;
    const fx = sweepList(b.effects, rule);
    if (!cond && !fx) return b;
    changed = true;
    refs.push({
      where: h.at(i),
      ...(cond ? { condition: cond.change } : {}),
      ...(fx ? { removed: fx.removed } : {}),
      kept: fx ? fx.list : b.effects,
    });
    return { ...b, ...(cond ? { when: cond.when } : {}), ...(fx ? { effects: fx.list } : {}) };
  });
  const other = sweepList(h.r.otherwise, rule);
  if (other) {
    changed = true;
    refs.push({ where: h.at("otherwise"), removed: other.removed, kept: other.list });
  }
  if (!changed) return null;
  return { ...(branches ? { branches } : {}), ...(other ? { otherwise: other.list } : h.r.otherwise ? { otherwise: h.r.otherwise } : {}) };
}

/** Writes swept reactions back over an object that carries them. */
function mergeReactions<T extends Reactions>(obj: T, r: Reactions): T {
  const next = { ...obj, ...r };
  if (r.otherwise === undefined) delete next.otherwise;
  return next;
}

function sweepScene(v: Variant, sc: Scene, rule: Rule, refs: Reference[]): Scene {
  const ev = (event: EventRef) => (branch: BranchAt): RefPlace => ({ kind: "event", device: v.id, scene: sc.id, event, branch });
  let next = sc;
  const set = <K extends keyof Scene>(k: K, val: Scene[K]) => { next = { ...next, [k]: val }; };
  // Places that leave the scene are named first, as the dialog lists them (card 5.12); their reactions go with them.
  const places = sc.fields?.filter((p) => {
    if (!rule.dropPlace?.(p)) return true;
    refs.push({ where: { kind: "place", device: v.id, scene: sc.id, field: p.field }, gone: true });
    return false;
  });

  if (sc.onEnter) {
    const r = sweepReactions({ r: sc.onEnter, at: ev("enter") }, rule, refs);
    if (r) set("onEnter", r);
  }
  if (sc.zones) {
    let hit = false;
    const zones = sc.zones.map((z) => {
      const r = sweepReactions({ r: z, at: ev({ zone: z.id }) }, rule, refs);
      if (!r) return z;
      hit = true;
      return mergeReactions(z, r);
    });
    if (hit) set("zones", zones);
  }
  if (sc.keys) {
    let hit = false;
    const keys = sc.keys.map((k) => {
      const r = sweepReactions({ r: k, at: ev({ key: k.id }) }, rule, refs);
      if (!r) return k;
      hit = true;
      return mergeReactions(k, r);
    });
    if (hit) set("keys", keys);
  }
  if (sc.fields && places) {
    let hit = places.length !== sc.fields.length;
    const fields = places.map((p) => {
      let place = p;
      const framed = rule.place?.(p);
      if (framed) {
        refs.push({ where: { kind: "place", device: v.id, scene: sc.id, field: p.field }, frames: framed.frames });
        place = framed.place;
      }
      if (place.onCommit) {
        const r = sweepReactions({ r: place.onCommit, at: ev({ field: p.field }) }, rule, refs);
        if (r) place = { ...place, onCommit: r };
      }
      if (place !== p) hit = true;
      return place;
    });
    if (hit) set("fields", fields);
  }
  if (sc.menus) {
    let hit = false;
    const menus = sc.menus.map((m) => {
      let place = m;
      if (m.override) {
        let over = false;
        const override = Object.fromEntries(Object.entries(m.override).map(([item, r]) => {
          const swept = sweepReactions({ r, at: (branch) => ({ kind: "menu", menu: m.menu, item, branch, device: v.id, scene: sc.id }) }, rule, refs);
          if (swept) over = true;
          return [item, swept ?? r];
        }));
        if (over) place = { ...place, override };
      }
      if (m.close) {
        const swept = sweepReactions({ r: m.close, at: (branch) => ({ kind: "menu", menu: m.menu, branch, device: v.id, scene: sc.id }) }, rule, refs);
        if (swept) place = { ...place, close: swept };
      }
      if (place !== m) hit = true;
      return place;
    });
    if (hit) set("menus", menus);
  }
  return next;
}

function sweepVariant(v: Variant, rule: Rule, refs: Reference[]): Variant {
  let changed = false;
  const scenes = v.scenes.map((sc) => {
    const next = sweepScene(v, sc, rule, refs);
    if (next !== sc) changed = true;
    return next;
  });
  let routes = v.routes;
  if (v.routes && rule.atom) {
    routes = v.routes.map((rt) => {
      let route = rt;
      const milestones = rt.milestones.map((m) => {
        const t = m.when !== undefined ? trimWhen(m.when, rule.atom!) : null;
        if (!t) return m;
        refs.push({ where: { kind: "milestone", device: v.id, route: rt.id, milestone: m.id }, condition: t.change });
        return { ...m, when: t.when };
      });
      if (milestones.some((m, i) => m !== rt.milestones[i])) route = { ...route, milestones };
      if (rt.traps) {
        const traps = rt.traps.map((tr, i) => {
          const t = tr.when !== undefined ? trimReactionWhen(tr.when, rule.atom!) : null;
          if (!t) return tr;
          refs.push({ where: { kind: "trap", device: v.id, route: rt.id, trap: i }, condition: t.change });
          return { ...tr, when: t.when };
        });
        if (traps.some((t, i) => t !== rt.traps![i])) route = { ...route, traps };
      }
      if (route !== rt) changed = true;
      return route;
    });
  }
  return changed ? { ...v, scenes, ...(routes ? { routes } : {}) } : v;
}

/**
 * Walks the whole scenario, finds what refers to the target and takes it away.
 *
 * @param s - The scenario.
 * @param rule - What the deletion takes away.
 * @returns The cleared scenario and the references, in document order: field description, devices with their scenes
 * and routes, scenario menus, goal checks.
 */
function sweep(s: Scenario, rule: Rule): { scenario: Scenario; refs: Reference[] } {
  const refs: Reference[] = [];
  let next = s;

  if (rule.field && s.fields) {
    const fields = s.fields.map((f) => {
      const r = rule.field!(f);
      if (!r) return f;
      refs.push({ where: { kind: "field", field: f.id }, values: r.values });
      return r.def;
    });
    if (fields.some((f, i) => f !== s.fields![i])) next = { ...next, fields };
  }

  const variants = s.variants.map((v) => sweepVariant(v, rule, refs));
  if (variants.some((v, i) => v !== s.variants[i])) next = { ...next, variants };

  if (s.menus) {
    let hit = false;
    const menus = s.menus.map((m) => {
      let changed = false;
      const items = m.items.map((it) => {
        const r = sweepReactions({ r: it, at: (branch) => ({ kind: "menu", menu: m.id, item: it.id, branch }) }, rule, refs);
        if (!r) return it;
        changed = true;
        return mergeReactions(it, r);
      });
      if (!changed) return m;
      hit = true;
      return { ...m, items };
    });
    if (hit) next = { ...next, menus };
  }

  if (s.goal && rule.atom) {
    let hit = false;
    const checks = s.goal.checks.map((c, index) => {
      const t = trimWhen(c.when, rule.atom!);
      if (!t) return c;
      hit = true;
      refs.push({ where: { kind: "goalCheck", index }, condition: t.change });
      return { ...c, when: t.when };
    });
    if (hit) next = { ...next, goal: { ...s.goal, checks } };
  }
  return { scenario: next, refs };
}

/** The rule of deleting an option of a choice field. */
function optionRule(field: string, value: string): Rule {
  return {
    atom: (a) => "field" in a && "is" in a && a.field === field && a.is === value,
    effect: (e) => "set" in e && e.set === field && e.value === value,
    place: (p) => {
      if (p.field !== field) return null;
      const options = p.options?.filter((o) => o.value !== value);
      const rows = p.list?.rows.filter((r) => r.value !== value);
      const frames = (p.options?.length ?? 0) - (options?.length ?? 0) + (p.list?.rows.length ?? 0) - (rows?.length ?? 0);
      if (!frames) return null;
      return {
        frames,
        place: { ...p, ...(options ? { options } : {}), ...(p.list && rows ? { list: { ...p.list, rows } } : {}) },
      };
    },
    field: (f) => {
      if (f.id !== field) return null;
      const values: ("initial" | "correct")[] = [];
      const def = { ...f };
      if (f.initial === value) {
        delete def.initial;
        values.push("initial");
      }
      if (f.correct === value) {
        delete def.correct;
        delete def.inputFault;
        values.push("correct");
      }
      return values.length ? { def, values } : null;
    },
  };
}

/** The rule of deleting an operation. */
function operationRule(id: string): Rule {
  return {
    atom: (a) => "operation" in a && a.operation === id,
    effect: (e) => "operation" in e && e.operation === id,
  };
}

/** The rule of deleting a field of the scenario. */
function fieldRule(field: string): Rule {
  const own = `field:${field}`;
  return {
    atom: (a) => {
      if ("filled" in a || "empty" in a) {
        const list = "filled" in a ? a.filled : a.empty;
        if (!list.includes(field)) return false;
        const rest = list.filter((f) => f !== field);
        if (!rest.length) return true;
        return "filled" in a ? { filled: rest } : { empty: rest };
      }
      return "field" in a && a.field === field;
    },
    effect: (e) => ("set" in e && e.set === field) || ("clear" in e && e.clear === field)
      || ("show" in e && e.show === own) || ("hide" in e && e.hide === own) || ("toggle" in e && e.toggle === own),
    dropPlace: (p) => p.field === field,
  };
}

/**
 * The rule of a deletion target.
 *
 * @param target - The option, the operation or the field.
 * @returns The rule.
 */
function ruleOf(target: Exclude<RefTarget, { kind: "correct" }>): Rule {
  if (target.kind === "option") return optionRule(target.field, target.value);
  if (target.kind === "field") return fieldRule(target.field);
  return operationRule(target.id);
}

/** The readers of a field's correct value; nothing is cleared. */
function correctReaders(s: Scenario, field: string): Reference[] {
  const refs: Reference[] = [];
  const readsValid = (r: Reactions | undefined, at: (b: BranchAt) => RefPlace) => {
    r?.branches?.forEach((b, i) => {
      if (groupsOf(b.when).some((g) => g.some((t) => "valid" in ("not" in t ? t.not : t)))) refs.push({ where: at(i) });
    });
  };
  for (const v of s.variants) {
    for (const sc of v.scenes) {
      for (const p of sc.fields ?? []) {
        if (p.field !== field) continue;
        readsValid(p.onCommit, (branch) => ({ kind: "event", device: v.id, scene: sc.id, event: { field }, branch }));
      }
    }
    for (const rt of v.routes ?? []) {
      for (const m of rt.milestones) {
        if (typeof m.on !== "object" || !("field" in m.on) || m.on.field !== field) continue;
        if (m.when === undefined || atomsOf(m.when).atoms.some((a) => "valid" in a)) {
          refs.push({ where: { kind: "milestone", device: v.id, route: rt.id, milestone: m.id } });
        }
      }
    }
  }
  s.goal?.checks.forEach((c, index) => {
    if (atomsOf(c.when).atoms.some((a) => "field" in a && a.field === field)) refs.push({ where: { kind: "goalCheck", index } });
  });
  return refs;
}

/**
 * The references to an option, an operation, a field or a correct value (decision Э4-2): what the deletion dialogs list and
 * what the description of a field names under its correct value.
 *
 * @param s - The scenario.
 * @param target - What is referred to.
 * @returns The references, each with what the deletion does to it; for a correct value — only where it is read.
 */
export function referencesTo(s: Scenario, target: RefTarget): Reference[] {
  if (target.kind === "correct") return correctReaders(s, target.field);
  return sweep(s, ruleOf(target)).refs;
}

/**
 * Clears every reference to an option, an operation or a field — the part of their deletion outside their own list.
 *
 * @param s - The scenario.
 * @param target - The option, the operation or the field.
 * @returns The cleared scenario.
 */
export function clearReferences(s: Scenario, target: Exclude<RefTarget, { kind: "correct" }>): Scenario {
  return sweep(s, ruleOf(target)).scenario;
}

