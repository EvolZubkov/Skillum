/**
 * @module scripts/sim/convert-v1/convert
 * @description One-off translation of a «Сценарий в ИС» scenario of format version 1 into version 3
 * (`docs/plans/PLAN_sim_v1_convert.md`, section 3).
 *
 * The product reads version 3 only and has no compatibility layer (owner's decision), so the two version 1
 * scenarios left on production are translated once, outside the product, and loaded back as an exchange
 * archive. The translation covers exactly the constructs of the plan's table: any other key of a version 1
 * object is refused with its path, so a scenario the table was not written for fails loudly instead of losing
 * something silently.
 *
 * What the table cannot derive — the routes, which version 1 expressed only as zone roles — comes from the
 * caller as ready version 3 routes; traps without a failure scene are added to every one of them.
 *
 * Ids of scenes, zones, key bindings, fields and elements are kept. Pure: no files, no network.
 */
import type {
  Branch,
  Effect,
  FieldDef,
  FieldPlacement,
  GoalCheck,
  KeyBinding,
  MediaItem,
  ReactionWhen,
  Reactions,
  Route,
  RouteTrap,
  Scenario,
  Scene,
  SceneElement,
  Settings,
  Variant,
  Zone,
} from "../../../shared/sim/contract";
import { CONTRACT_VERSION, SCENARIO_FORMAT } from "../../../shared/sim/contract";
import { DEFAULT_SCALE } from "../../../shared/sim/variant";
import { DESKTOP_PRESETS } from "../../../shared/sim/presets";

type Obj = Record<string, unknown>;

/** A construct of the version 1 document the table does not cover. */
export class ConvertError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConvertError";
  }
}

/** What the caller supplies besides the document. */
export interface ConvertOptions {
  /** The routes of the device, in version 3 shape (plan, subsection 3.6). */
  routes: Route[];
  /**
   * The path of an image inside the archive, `media/<id>.<extension>`: the extension is known only once
   * the bytes are fetched. Default — `media/<id>.png`.
   */
  mediaFile?: (item: { id: string; file: string }) => string;
}

/** The translated document and what the author should know about it. */
export interface ConvertResult {
  scenario: Scenario;
  /** Translation remarks in words, one per dropped or reshaped construct. */
  notes: string[];
}

/** Delay before «Провал» on entering a failure scene, so the participant sees its screen (as the example does). */
export const FAIL_DELAY_MS = 800;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function obj(v: unknown, at: string): Obj {
  if (!isObj(v)) throw new ConvertError(`${at}: ожидался объект`);
  return v;
}

function list(v: unknown, at: string): unknown[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new ConvertError(`${at}: ожидался массив`);
  return v;
}

/** Refuse any key the table does not translate. */
function only(o: Obj, keys: readonly string[], at: string): void {
  const extra = Object.keys(o).filter((k) => !keys.includes(k));
  if (extra.length) throw new ConvertError(`${at}: в таблице перевода нет ${extra.map((k) => `«${k}»`).join(", ")}`);
}

function str(v: unknown, at: string): string {
  if (typeof v !== "string" || !v) throw new ConvertError(`${at}: ожидалась строка`);
  return v;
}

/** Copy the listed keys that are present. */
function pick<T>(o: Obj, keys: readonly string[]): Partial<T> {
  const out: Obj = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out as Partial<T>;
}

/**
 * The version 1 scenario inside whatever was given: the document itself, a question's `dataJson`, or a row
 * dump `{ data_json }` (a string or an object).
 */
export function unwrapV1(input: unknown): Obj {
  let v: unknown = input;
  if (isObj(v) && "data_json" in v) v = typeof v.data_json === "string" ? JSON.parse(v.data_json) : v.data_json;
  if (isObj(v) && isObj(v.scenario)) v = v.scenario;
  const doc = obj(v, "Документ");
  if (doc.format !== SCENARIO_FORMAT) throw new ConvertError(`Документ: format не ${SCENARIO_FORMAT}`);
  if (doc.version !== 1) throw new ConvertError(`Документ: version ${String(doc.version)}, а переводится только 1`);
  return doc;
}

const CONDITION_KEYS = ["filled", "empty", "field", "check", "all", "any"] as const;

/** A version 1 condition: `filled`, `{ field, check }`, `all` / `any` of them — the same atoms in version 3. */
function condition(v: unknown, at: string): ReactionWhen {
  const c = obj(v, at);
  only(c, CONDITION_KEYS, at);
  for (const group of ["all", "any"] as const) {
    if (c[group] !== undefined) {
      list(c[group], `${at}.${group}`).forEach((x, i) => condition(x, `${at}.${group}[${i}]`));
    }
  }
  return c as unknown as ReactionWhen;
}

const EFFECT_KEYS = ["goto", "show", "hide", "set", "value", "clear"] as const;

interface SceneContext {
  /** Elements of the scene that hide themselves: id → delay. */
  autoHide: Map<string, number>;
}

/** Version 1 effects; `show` of a self-hiding element is followed by its delayed `hide` (plan, 3.3). */
function effects(v: unknown, at: string, scene: SceneContext): Effect[] {
  const out: Effect[] = [];
  list(v, at).forEach((raw, i) => {
    const where = `${at}[${i}]`;
    const e = obj(raw, where);
    only(e, EFFECT_KEYS, where);
    out.push(e as unknown as Effect);
    if (typeof e.show === "string") {
      const ms = scene.autoHide.get(e.show);
      if (ms !== undefined) out.push({ hide: e.show, delayMs: ms });
    }
  });
  return out;
}

/** `when` + `effects` + `otherwise` of an action into branches. */
function reactions(a: Obj, at: string, scene: SceneContext): Reactions {
  const eff = effects(a.effects, `${at}.effects`, scene);
  if (a.when === undefined) {
    if (a.otherwise !== undefined) throw new ConvertError(`${at}: «otherwise» без условия`);
    return eff.length ? { branches: [{ effects: eff }] } : {};
  }
  const branch: Branch = { when: condition(a.when, `${at}.when`), effects: eff };
  const otherwise = effects(a.otherwise, `${at}.otherwise`, scene);
  return { branches: [branch], ...(otherwise.length ? { otherwise } : {}) };
}

const ROLES = ["path", "alt", "detour", "trap", "neutral"] as const;

function role(a: Obj, at: string): (typeof ROLES)[number] {
  if (!ROLES.includes(a.role as never)) throw new ConvertError(`${at}: роль ${String(a.role)}`);
  return a.role as (typeof ROLES)[number];
}

const ZONE_KEYS = ["id", "x", "y", "w", "h", "title", "hint", "role", "error", "effects", "when", "otherwise", "action", "copyText"] as const;

function zone(raw: unknown, at: string, scene: SceneContext): Zone {
  const z = obj(raw, at);
  only(z, ZONE_KEYS, at);
  const r = role(z, at);
  if (z.action !== undefined && z.action !== "click" && z.action !== "dblclick") throw new ConvertError(`${at}: действие ${String(z.action)}`);
  const base = pick<Zone>(z, ["id", "title", "x", "y", "w", "h", "action", "hint"]) as Zone;
  if (r === "neutral") {
    if (z.effects !== undefined || z.when !== undefined || z.otherwise !== undefined) {
      throw new ConvertError(`${at}: у нейтральной зоны есть реакции`);
    }
    return z.copyText !== undefined ? { ...base, copyText: str(z.copyText, `${at}.copyText`) } : base;
  }
  if (z.copyText !== undefined) throw new ConvertError(`${at}: копируемый текст у не нейтральной зоны`);
  return { ...base, ...reactions(z, at, scene) };
}

const KEY_KEYS = ["id", "keys", "title", "hint", "role", "error", "effects", "when", "otherwise"] as const;

function key(raw: unknown, at: string, scene: SceneContext): KeyBinding {
  const k = obj(raw, at);
  only(k, KEY_KEYS, at);
  const r = role(k, at);
  if (r === "neutral") throw new ConvertError(`${at}: нейтральное сочетание`);
  return { ...(pick<KeyBinding>(k, ["id", "title", "keys", "hint"]) as KeyBinding), ...reactions(k, at, scene) };
}

const ELEMENT_KEYS = ["id", "media", "x", "y", "w", "h", "hidden", "autoHideMs", "appear"] as const;

const PLACE_KEYS = ["field", "x", "y", "w", "h", "editable"] as const;

const SCENE_KEYS = ["id", "title", "elements", "zones", "keys", "fields", "onMissGoto", "goal"] as const;

const GOAL_KEYS = ["outcome", "message", "checks"] as const;

const FIELD_KEYS = ["id", "fill", "check", "title", "hint", "tabIndex", "checkWhen", "allowPaste"] as const;

/**
 * Translate a version 1 scenario.
 *
 * @param input The version 1 document, a question's `dataJson` or a row dump — see {@link unwrapV1}.
 * @throws ConvertError on a construct the table does not cover.
 */
export function convertV1(input: unknown, options: ConvertOptions): ConvertResult {
  const v1 = unwrapV1(input);
  only(v1, ["$schema", "format", "version", "meta", "media", "start", "fields", "scenes", "settings"], "Документ");
  const notes: string[] = [];

  // ── Settings and device ──
  const s1 = obj(v1.settings ?? {}, "settings");
  only(s1, ["hints", "stage", "counters", "normSeconds", "limitSeconds", "minViewportWidth"], "settings");
  const stage = obj(s1.stage, "settings.stage") as { w: number; h: number };
  const preset = DESKTOP_PRESETS.find((p) => p.screen.w === stage.w && p.screen.h === stage.h && (p.dpr ?? 1) === 1);
  if (!preset) throw new ConvertError(`settings.stage: нет предустановки ${stage.w}×${stage.h}`);
  const settings: Settings = {};
  if (s1.normSeconds !== undefined) settings.normSeconds = s1.normSeconds as number;
  if (s1.limitSeconds !== undefined) settings.limitSeconds = s1.limitSeconds as number;
  if (s1.hints !== undefined) {
    const h = obj(s1.hints, "settings.hints");
    only(h, ["enabled", "afterMisses"], "settings.hints");
    settings.hints = {
      ...(h.enabled !== undefined ? { enabled: h.enabled as boolean } : {}),
      ...(h.afterMisses !== undefined ? { afterStalls: h.afterMisses as number } : {}),
    };
  }
  if (s1.counters !== undefined) {
    const c = obj(s1.counters, "settings.counters");
    only(c, ["misses", "actions", "detours"], "settings.counters");
    settings.counters = {
      actions: c.actions === true,
      errors: c.misses === true,
      idle: c.detours === true,
    };
  }
  if (s1.minViewportWidth !== undefined) {
    notes.push(`Наименьшая ширина окна ${String(s1.minViewportWidth)} px не переносится: пределы масштаба устройства — по умолчанию`);
  }

  // ── Media and fields ──
  const mediaFile = options.mediaFile ?? ((m) => `media/${m.id}.png`);
  const media: MediaItem[] = list(v1.media, "media").map((raw, i) => {
    const at = `media[${i}]`;
    const m = obj(raw, at);
    only(m, ["id", "file", "w", "h"], at);
    const id = str(m.id, `${at}.id`);
    return { id, title: id, file: mediaFile({ id, file: str(m.file, `${at}.file`) }), w: m.w as number, h: m.h as number };
  });

  const tabIndex = new Map<string, number>();
  const fieldChecks = new Map<string, unknown>();
  const fields: FieldDef[] = list(v1.fields, "fields").map((raw, i) => {
    const at = `fields[${i}]`;
    const f = obj(raw, at);
    only(f, FIELD_KEYS, at);
    const id = str(f.id, `${at}.id`);
    if (f.fill !== "keyboard" && f.fill !== "effect") throw new ConvertError(`${at}: заполнение ${String(f.fill)}`);
    if (typeof f.tabIndex === "number") tabIndex.set(id, f.tabIndex);
    if (f.check !== undefined) fieldChecks.set(id, f.check);
    const def: FieldDef = { id, kind: "text", ...(pick<FieldDef>(f, ["title", "fill"]) as object) } as FieldDef;
    if (f.check !== undefined) def.correct = f.check as FieldDef["correct"];
    // Version 1 judged a typed value at input unless told `goal`; an effect-filled field is never typed.
    if (f.check !== undefined && f.fill === "keyboard" && (f.checkWhen ?? "input") === "input") def.inputFault = true;
    if (f.allowPaste !== undefined) def.allowPaste = f.allowPaste as boolean;
    if (f.hint !== undefined) def.hint = f.hint as string;
    return def;
  });
  const fill = new Map(fields.map((f) => [f.id, f.fill]));

  // ── Scenes ──
  const scenes1 = list(v1.scenes, "scenes").map((raw, i) => obj(raw, `scenes[${i}]`));
  const sceneName = (s: Obj) => `сцена ${String(s.id)}`;

  // The error of a failure scene is the error of the trap zone that leads into it.
  const trapInto = new Map<string, string>();
  const looseTraps: RouteTrap[] = [];
  for (const s of scenes1) {
    for (const raw of [...list(s.zones, "zones"), ...list(s.keys, "keys")]) {
      const a = obj(raw, sceneName(s));
      if (a.role !== "trap") continue;
      const goto = list(a.effects, "effects").map((e) => obj(e, "effect").goto).find((g) => typeof g === "string") as string | undefined;
      const target = goto ? scenes1.find((x) => x.id === goto) : undefined;
      const failing = !!target && isObj(target.goal) && target.goal.outcome === "fail";
      if (failing) {
        if (typeof a.error === "string") trapInto.set(goto!, a.error);
      } else {
        const isKey = list(s.keys, "keys").includes(raw);
        looseTraps.push({
          scene: s.id as string,
          on: isKey ? { key: a.id as string } : { zone: a.id as string },
          error: str(a.error, `${sceneName(s)}, ловушка ${String(a.id)}: нет текста ошибки`),
        });
      }
    }
  }

  let checks: GoalCheck[] = [];
  let finishes = 0;
  const scenes: Scene[] = scenes1.map((s) => {
    const at = sceneName(s);
    only(s, SCENE_KEYS, at);
    const id = str(s.id, `${at}.id`);
    const autoHide = new Map<string, number>();
    const elements: SceneElement[] = list(s.elements, `${at}.elements`).map((raw, i) => {
      const where = `${at}.elements[${i}]`;
      const e = obj(raw, where);
      only(e, ELEMENT_KEYS, where);
      if (typeof e.autoHideMs === "number") autoHide.set(e.id as string, e.autoHideMs);
      if (e.appear !== undefined) notes.push(`${at}, элемент ${String(e.id)}: появление «${JSON.stringify(e.appear)}» не переносится — элемент виден сразу`);
      return pick<SceneElement>(e, ["id", "media", "x", "y", "w", "h", "hidden"]) as SceneElement;
    });
    const ctx: SceneContext = { autoHide };
    const zones = list(s.zones, `${at}.zones`).map((raw, i) => zone(raw, `${at}.zones[${i}]`, ctx));
    const keys = list(s.keys, `${at}.keys`).map((raw, i) => key(raw, `${at}.keys[${i}]`, ctx));

    if (s.onMissGoto !== undefined) {
      const target = str(s.onMissGoto, `${at}.onMissGoto`);
      const missId = `${id}-miss`;
      if (zones.some((z) => z.id === missId)) throw new ConvertError(`${at}: зона ${missId} уже есть`);
      // Last in the array: overlapping zones earlier in it win, so only a click past all of them lands here.
      zones.push({ id: missId, title: "Мимо меню", x: 0, y: 0, w: stage.w, h: stage.h, branches: [{ effects: [{ goto: target }] }] });
    }

    const places: FieldPlacement[] = list(s.fields, `${at}.fields`).map((raw, i) => {
      const where = `${at}.fields[${i}]`;
      const p = obj(raw, where);
      only(p, PLACE_KEYS, where);
      const place = pick<FieldPlacement>(p, ["field", "x", "y", "w", "h"]) as FieldPlacement;
      // Version 1 placed a field read-only unless told otherwise; version 3 the other way round.
      if (p.editable !== true || fill.get(place.field) === "effect") place.editable = false;
      return place;
    });
    const order = places
      .filter((p) => p.editable !== false && tabIndex.has(p.field))
      .sort((a, b) => tabIndex.get(a.field)! - tabIndex.get(b.field)!)
      .map((p) => `field:${p.field}`);

    const scene: Scene = { id, ...(s.title !== undefined ? { title: s.title as string } : {}) };
    if (elements.length) scene.elements = elements;
    if (zones.length) scene.zones = zones;
    if (keys.length) scene.keys = keys;
    if (places.length) scene.fields = places;
    if (order.length) scene.focus = { order };

    if (s.goal !== undefined) {
      const g = obj(s.goal, `${at}.goal`);
      only(g, GOAL_KEYS, `${at}.goal`);
      if (g.outcome === "success") {
        finishes += 1;
        checks = list(g.checks, `${at}.goal.checks`).map((raw, i) => {
          const where = `${at}.goal.checks[${i}]`;
          const c = obj(raw, where);
          only(c, ["field", "weight", "critical"], where);
          const field = str(c.field, `${where}.field`);
          const check = fieldChecks.get(field);
          if (check === undefined) throw new ConvertError(`${where}: у поля ${field} нет правила`);
          return {
            when: { field, check },
            ...(c.critical !== undefined ? { critical: c.critical as boolean } : {}),
            ...(c.weight !== undefined ? { weight: c.weight as number } : {}),
          } as GoalCheck;
        });
        const message = (g.message as string | undefined) ?? (s.title as string | undefined);
        scene.onEnter = { branches: [{ effects: [{ finish: message ? { message } : {} }] }] };
      } else if (g.outcome === "fail") {
        if (g.checks !== undefined) throw new ConvertError(`${at}.goal: проверки у провала`);
        const error = trapInto.get(id);
        const fail = { ...(error ? { error } : {}), ...(g.message !== undefined ? { message: g.message as string } : {}) };
        scene.onEnter = { branches: [{ effects: [{ fail, delayMs: FAIL_DELAY_MS }] }] };
      } else {
        throw new ConvertError(`${at}.goal: исход ${String(g.outcome)}`);
      }
    }
    return scene;
  });
  if (finishes !== 1) throw new ConvertError(`Сцен успеха ${finishes}, а в версии 3 точка завершения одна`);

  const routes: Route[] = options.routes.map((r) => ({
    ...r,
    ...(looseTraps.length || r.traps ? { traps: [...(r.traps ?? []), ...looseTraps] } : {}),
  }));

  const variant: Variant = {
    id: preset.key,
    title: preset.title,
    preset: preset.key,
    type: "desktop",
    screen: { ...preset.screen },
    dpr: preset.dpr ?? 1,
    scale: { ...DEFAULT_SCALE },
    start: str(v1.start, "start"),
    scenes,
    ...(routes.length ? { routes } : {}),
  };

  const scenario: Scenario = {
    format: SCENARIO_FORMAT,
    version: CONTRACT_VERSION,
    kind: "control",
    meta: obj(v1.meta, "meta") as unknown as Scenario["meta"],
    ...(Object.keys(settings).length ? { settings } : {}),
    media,
    ...(fields.length ? { fields } : {}),
    goal: { checks },
    variants: [variant],
  };
  return { scenario, notes };
}
