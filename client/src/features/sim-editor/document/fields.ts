/**
 * @module features/sim-editor/document/fields
 * @description The edit commands of stage Э4 on the fields of the scenario and their places on scenes (plan Э4,
 * decision Э4-1; cards 5.1–5.10; decisions 95, 96, 99, 100). Like the other commands every one is a pure function:
 * it takes the document and returns a new one, or `null` when it does not apply.
 *
 * A field is described once for the whole scenario (`fields[]`) and placed on scenes (`scene.fields[]`), at most once
 * on a scene. Changing the id of a field rewrites every reference to it in the same edit. Changing the kind of a field
 * keeps what belonged to the former kind — options, rules, initial value, the frames of the places — in a stash of the
 * editing session, and brings it back if the author returns to that kind (decision 95). Deleting an option clears the
 * references to it in the same edit (decision 96, `references`).
 */
import type { Box, FieldDef, FieldPlacement, Rect4, Scenario } from "@shared/sim/contract";
import { maxSerial } from "./ids";
import { withSceneOf, sceneOf } from "./objects";
import {
  alignedMark, boxOf, fitPlace, layoutIn, optionsIn, placeFrame, rectOf, type MarkAlign, type PlacePart,
} from "./place-geometry";
import { clearReferences } from "./references";
import { ID_PATTERN, SCENE_ID_ERRORS, type SceneIdError } from "./scene-id";

/** The kind of a field. */
export type FieldKind = FieldDef["kind"];

/** Why the title of a field is refused (card 5.10). */
export type FieldTitleError = "empty" | "taken";

/** The texts of {@link FieldTitleError} under the field «Название». */
export const FIELD_TITLE_ERRORS: Record<FieldTitleError, string> = {
  empty: "Введите название",
  taken: "Поле с таким названием уже есть",
};

/** The texts of the id errors of a field: the same as of a scene. */
export const FIELD_ID_ERRORS = SCENE_ID_ERRORS;

/** What a new field is made of (card 5.10). */
export interface NewField {
  title: string;
  kind: FieldKind;
  /** Text only: who fills the field. */
  fill?: "keyboard" | "effect";
}

/** The properties of a field description the inspector edits; `undefined` removes a property. */
export type FieldPatch = Partial<Pick<FieldDef, "title" | "fill" | "initial" | "correct" | "inputFault" | "mask" | "allowPaste" | "hint" | "placeholder">>;

/** The properties of a field place the inspector edits; `undefined` removes a property. */
export type FieldPlacePatch = Partial<Omit<FieldPlacement, "field" | "onCommit">>;

/** What a field had in one kind: the parts of its description and of every place, by `<device>/<scene>`. */
export interface KindParts {
  def: Partial<FieldDef>;
  places: Record<string, Partial<FieldPlacement>>;
}

/** The stash of decision 95: by field id, what it had in the kinds it left during the session. */
export type KindStash = Readonly<Record<string, Partial<Record<FieldKind, KindParts>>>>;

/** The parts of a description that belong to its kind. */
const DEF_KIND_KEYS = ["options", "fill", "mask", "allowPaste", "initial", "correct", "inputFault", "placeholder"] as const;

/** The parts of a place that belong to the kind of its field. */
const PLACE_KIND_KEYS = ["view", "options", "mark", "hit", "list", "marks"] as const;

/** The parts of a description each kind may have. */
const KIND_DEF_KEYS: Record<FieldKind, readonly string[]> = {
  text: ["fill", "mask", "allowPaste", "initial", "correct", "inputFault", "placeholder"],
  check: ["initial", "correct", "inputFault"],
  choice: ["options", "initial", "correct", "inputFault", "placeholder"],
};

/** The prefix of the ids the editor gives new fields. */
const FIELD_PREFIX = "field-";

/** The prefix of the values the editor gives new options. */
const OPTION_PREFIX = "opt-";

/** The title of a new option: «Вариант N». */
export const OPTION_TITLE = "Вариант";

/**
 * Finds a field description.
 *
 * @param s - The scenario.
 * @param id - The field id.
 * @returns The description or `undefined`.
 */
export function fieldOf(s: Scenario, id: string): FieldDef | undefined {
  return s.fields?.find((f) => f.id === id);
}

function withField(s: Scenario, id: string, fn: (f: FieldDef) => FieldDef | null): Scenario | null {
  const i = s.fields?.findIndex((f) => f.id === id) ?? -1;
  if (i < 0) return null;
  const next = fn(s.fields![i]);
  if (!next) return null;
  const fields = s.fields!.slice();
  fields[i] = next;
  return { ...s, fields };
}

/**
 * Applies a patch: `undefined` removes the property.
 *
 * @param obj - The object.
 * @param patch - The patch.
 * @returns The new object.
 */
export function patchObject<T extends object>(obj: T, patch: { [K in keyof T]?: T[K] | undefined }): T {
  const next = { ...obj } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  return next as T;
}

/**
 * Checks the title of a field: it is required and unique among the fields (card 5.10).
 *
 * @param s - The scenario.
 * @param title - The title.
 * @param self - The field being renamed, if any: its own title is not a repeat.
 * @returns The error or `null`.
 */
export function fieldTitleError(s: Scenario, title: string, self?: string): FieldTitleError | null {
  const t = title.trim();
  if (!t) return "empty";
  const lower = t.toLocaleLowerCase("ru");
  return (s.fields ?? []).some((f) => f.id !== self && (f.title ?? "").trim().toLocaleLowerCase("ru") === lower) ? "taken" : null;
}

/**
 * Checks a new id of a field: the format of `$defs/id`, unique among the fields.
 *
 * @param s - The scenario.
 * @param field - The current id.
 * @param id - The new id.
 * @returns The error or `null` (the same id included).
 */
export function fieldIdError(s: Scenario, field: string, id: string): SceneIdError | null {
  const next = id.trim();
  if (!next) return "empty";
  if (next === field) return null;
  if (!ID_PATTERN.test(next)) return "format";
  return (s.fields ?? []).some((f) => f.id === next) ? "taken" : null;
}

/**
 * Deletes a field of the scenario with its places and every reference to it, as one edit (card 5.12, as an option
 * and an operation are deleted).
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @returns The new scenario or `null` when there is no such field.
 */
export function deleteField(s: Scenario, field: string): Scenario | null {
  if (!s.fields?.some((f) => f.id === field)) return null;
  return clearReferences({ ...s, fields: s.fields.filter((f) => f.id !== field) }, { kind: "field", field });
}

/**
 * Adds a field description (card 5.10): a choice starts with no options, the checks warn about it.
 *
 * @param s - The scenario.
 * @param init - The title, kind and, for a text, who fills it.
 * @returns The new scenario and the id of the field, or `null` when the title is refused.
 */
export function addField(s: Scenario, init: NewField): { scenario: Scenario; id: string } | null {
  if (fieldTitleError(s, init.title) !== null) return null;
  const fields = s.fields ?? [];
  const id = `${FIELD_PREFIX}${maxSerial(fields.map((f) => f.id), FIELD_PREFIX) + 1}`;
  const def: FieldDef = {
    id,
    title: init.title.trim(),
    kind: init.kind,
    ...(init.kind === "choice" ? { options: [] } : {}),
    ...(init.kind === "text" && init.fill ? { fill: init.fill } : {}),
  };
  return { scenario: { ...s, fields: [...fields, def] }, id };
}

/**
 * Changes properties of a field description. «Неверный ввод — сбой» needs a correct value (decision 99): removing the
 * correct value turns it off, turning it on without one is refused; a mask and who fills belong to a text only.
 *
 * @param s - The scenario.
 * @param id - The field id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setFieldProps(s: Scenario, id: string, patch: FieldPatch): Scenario | null {
  return withField(s, id, (f) => {
    if ("title" in patch && fieldTitleError(s, patch.title ?? "", id) !== null) return null;
    if (f.kind !== "text" && (patch.mask !== undefined || patch.fill !== undefined)) return null;
    // «Текст в пустом поле» (decision 144): a check box has none.
    if (f.kind === "check" && patch.placeholder !== undefined) return null;
    const next = patchObject<FieldDef>(f, "title" in patch ? { ...patch, title: patch.title!.trim() } : patch);
    if (next.correct === undefined) delete next.inputFault;
    if (patch.inputFault === true && next.correct === undefined) return null;
    return next;
  });
}

/** The keys whose string value is the id of a field. */
const FIELD_KEYS = new Set(["field", "set", "clear", "filled", "empty", "capture"]);

/** The keys whose value is a text of the author (an answer rule, a regular expression), never a reference. */
const RULE_KEYS = new Set(["check", "matches", "correct", "rule", "pattern"]);

/** Rewrites the substitutions `{{<field>}}` of a template text (decision 140, card 17.11). */
function rewriteTemplate(text: string, from: string, to: string): { value: string; count: number } {
  const mark = `{{${from}}}`;
  const parts = text.split(mark);
  return parts.length === 1 ? { value: text, count: 0 } : { value: parts.join(`{{${to}}}`), count: parts.length - 1 };
}

/**
 * Rewrites the references to a field inside a part of the scenario: the keys naming a field, `field:<id>` of showing
 * and hiding, the substitutions `{{<id>}}` of texts, the captures of console commands — an argument names its field,
 * a regular expression maps its groups to fields (exchange-format.md, section 3.9).
 */
function rewriteField(value: unknown, from: string, to: string, key = ""): { value: unknown; count: number } {
  // Answer rules are texts of the author, not references.
  if (RULE_KEYS.has(key)) return { value, count: 0 };
  if (typeof value === "string") {
    if (FIELD_KEYS.has(key) && value === from) return { value: to, count: 1 };
    if (value === `field:${from}`) return { value: `field:${to}`, count: 1 };
    return rewriteTemplate(value, from, to);
  }
  if (key === "capture" && value && typeof value === "object" && !Array.isArray(value)) {
    // The groups of a regular expression are its own names: only the fields they go into change.
    let count = 0;
    const out = Object.fromEntries(Object.entries(value).map(([group, f]) => {
      if (f !== from) return [group, f];
      count += 1;
      return [group, to];
    }));
    return { value: out, count };
  }
  if (Array.isArray(value)) {
    let count = 0;
    const out = value.map((v) => {
      const r = rewriteField(v, from, to, key);
      count += r.count;
      return r.value;
    });
    return { value: out, count };
  }
  if (value && typeof value === "object") {
    let count = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const r = rewriteField(v, from, to, k);
      count += r.count;
      out[k] = r.value;
    }
    return { value: out, count };
  }
  return { value, count: 0 };
}

/**
 * Changes the id of a field and rewrites every reference to it: its places, the conditions, the reactions `set`,
 * `clear` and those naming `field:<id>`, the milestones and traps of its events, the focus order, and in the consoles
 * the captures of the dictionary, the prompts `ask` writing into it and the substitutions `{{<id>}}` of every text
 * (card 17.11: renaming an attribute changes them).
 *
 * @param s - The scenario.
 * @param field - The current id.
 * @param id - The new id.
 * @returns The new scenario and the number of references rewritten, or `null` when the id is refused or the same.
 */
export function renameFieldId(s: Scenario, field: string, id: string): { scenario: Scenario; count: number } | null {
  const next = id.trim();
  if (next === field || fieldIdError(s, field, next) !== null || !fieldOf(s, field)) return null;
  const fields = s.fields!.map((f) => (f.id === field ? { ...f, id: next } : f));
  let count = 0;
  const parts = ["variants", "menus", "goal", "consoles"] as const;
  const out: Scenario = { ...s, fields };
  for (const k of parts) {
    if (s[k] === undefined) continue;
    const r = rewriteField(s[k], field, next, k);
    count += r.count;
    (out as unknown as Record<string, unknown>)[k] = r.value;
  }
  return { scenario: out, count };
}

function placeKey(device: string, scene: string): string {
  return `${device}/${scene}`;
}

/**
 * Changes the kind of a field (decision 95): what belonged to the former kind goes to the stash, what the new kind had
 * before comes back from it. References in conditions and reactions stay as they are: the checks report those that
 * no longer fit.
 *
 * @param s - The scenario.
 * @param id - The field id.
 * @param kind - The new kind.
 * @param stash - The stash of the session.
 * @returns The new scenario and the new stash, or `null` when the kind is the same.
 */
export function changeFieldKind(
  s: Scenario, id: string, kind: FieldKind, stash: KindStash,
): { scenario: Scenario; stash: KindStash } | null {
  const f = fieldOf(s, id);
  if (!f || f.kind === kind) return null;
  const saved: KindParts = { def: {}, places: {} };
  const def = { ...f, kind } as Record<string, unknown>;
  for (const k of DEF_KIND_KEYS) {
    if (f[k] === undefined) continue;
    (saved.def as Record<string, unknown>)[k] = f[k];
    delete def[k];
  }
  const back = stash[id]?.[kind];
  for (const [k, v] of Object.entries(back?.def ?? {})) if (KIND_DEF_KEYS[kind].includes(k)) def[k] = v;
  if (kind === "choice" && def.options === undefined) def.options = [];

  const variants = s.variants.map((v) => {
    let changed = false;
    const scenes = v.scenes.map((sc) => {
      if (!sc.fields?.some((p) => p.field === id)) return sc;
      changed = true;
      const key = placeKey(v.id, sc.id);
      return {
        ...sc,
        fields: sc.fields.map((p) => {
          if (p.field !== id) return p;
          const place = { ...p } as Record<string, unknown>;
          const own: Partial<FieldPlacement> = {};
          for (const k of PLACE_KIND_KEYS) {
            if (p[k] === undefined) continue;
            (own as Record<string, unknown>)[k] = p[k];
            delete place[k];
          }
          if (Object.keys(own).length) saved.places[key] = own;
          Object.assign(place, back?.places[key] ?? {});
          // A place left with no frame keeps the one its former parts held, for the layout of the new kind.
          const was = placeFrame(p);
          if (!placeFrame(place as unknown as FieldPlacement) && was) Object.assign(place, rectBox(was));
          // Parts of a check box or of options brought back from the stash hold the place: the frame of a text goes.
          const kept = place as unknown as FieldPlacement;
          if (kind !== "text" && kept.view !== "list" && (kept.mark || kept.options?.length)) {
            for (const k of ["x", "y", "w", "h"]) delete place[k];
          }
          return place as unknown as FieldPlacement;
        }),
      };
    });
    return changed ? { ...v, scenes } : v;
  });

  const fields = s.fields!.map((x) => (x.id === id ? (def as unknown as FieldDef) : x));
  return {
    // A place left without the parts of its new kind gets them laid out in the frame it had.
    scenario: fitPlacesOf({ ...s, fields, variants }, id),
    stash: { ...stash, [id]: { ...stash[id], [f.kind]: saved } },
  };
}

/**
 * Adds an option to a choice field: «Вариант N» with a value of its own.
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @param label - The title; empty — «Вариант N».
 * @returns The new scenario and the value of the option, or `null` when the field is not a choice.
 */
export function addOption(s: Scenario, field: string, label = ""): { scenario: Scenario; value: string } | null {
  const f = fieldOf(s, field);
  if (!f || f.kind !== "choice") return null;
  const options = f.options ?? [];
  const n = maxSerial(options.map((o) => o.value), OPTION_PREFIX) + 1;
  const value = `${OPTION_PREFIX}${n}`;
  const title = label.trim() || `${OPTION_TITLE} ${options.length + 1}`;
  const scenario = withField(s, field, (x) => ({ ...x, options: [...options, { label: title, value }] }))!;
  // Every place of the field on the scenes gets a frame for the new option, under the last one (decision Э4-7).
  return { scenario: fitPlacesOf(scenario, field), value };
}

/**
 * Makes every place of a field fit for its description: a new option gets its frames, a new kind its parts.
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @returns The scenario.
 */
export function fitPlacesOf(s: Scenario, field: string): Scenario {
  const def = fieldOf(s, field);
  if (!def) return s;
  let any = false;
  const variants = s.variants.map((v) => {
    let changed = false;
    const scenes = v.scenes.map((sc) => {
      if (!sc.fields?.some((p) => p.field === field)) return sc;
      const fields = sc.fields.map((p) => {
        if (p.field !== field) return p;
        const next = fitPlace(def, p);
        if (next !== p) changed = true;
        return next;
      });
      return changed ? { ...sc, fields } : sc;
    });
    if (changed) any = true;
    return changed ? { ...v, scenes } : v;
  });
  return any ? { ...s, variants } : s;
}

/**
 * Renames an option. Its value — what conditions and reactions name — stays.
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @param value - The value of the option.
 * @param label - The new title.
 * @returns The new scenario or `null` when the title is empty or the same.
 */
export function renameOption(s: Scenario, field: string, value: string, label: string): Scenario | null {
  const t = label.trim();
  if (!t) return null;
  return withField(s, field, (f) => {
    const i = f.options?.findIndex((o) => o.value === value) ?? -1;
    if (i < 0 || f.options![i].label === t) return null;
    const options = f.options!.slice();
    options[i] = { ...options[i], label: t };
    return { ...f, options };
  });
}

/**
 * Moves an option in the list of a field (card 5.2: by dragging).
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @param value - The value of the option.
 * @param to - Its new index.
 * @returns The new scenario or `null`.
 */
export function moveOption(s: Scenario, field: string, value: string, to: number): Scenario | null {
  return withField(s, field, (f) => {
    const list = f.options ?? [];
    const from = list.findIndex((o) => o.value === value);
    if (from < 0 || to < 0 || to >= list.length || to === from) return null;
    const options = list.slice();
    const [o] = options.splice(from, 1);
    options.splice(to, 0, o);
    return { ...f, options };
  });
}

/**
 * Deletes an option and clears every reference to it in the same edit (decision 96, card 5.9).
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @param value - The value of the option.
 * @returns The new scenario or `null`.
 */
export function removeOption(s: Scenario, field: string, value: string): Scenario | null {
  const next = withField(s, field, (f) => {
    if (!f.options?.some((o) => o.value === value)) return null;
    return { ...f, options: f.options.filter((o) => o.value !== value) };
  });
  return next && clearReferences(next, { kind: "option", field, value });
}

/**
 * Is the field placed on the scene?
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @returns `true` when the scene has a place of the field.
 */
export function isFieldOnScene(s: Scenario, device: string, scene: string, field: string): boolean {
  return !!sceneOf(s, device, scene)?.fields?.some((p) => p.field === field);
}

/**
 * Places a field on a scene in a frame (cards 5.8, 5.10). A field stands on a scene at most once.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param box - The frame, scene pixels.
 * @returns The new scenario or `null` when there is no such field or it is already on the scene.
 */
export function addFieldPlace(s: Scenario, device: string, scene: string, field: string, box: Box): Scenario | null {
  const def = fieldOf(s, field);
  if (!def) return null;
  return withSceneOf(s, device, scene, (sc) => {
    if (sc.fields?.some((p) => p.field === field)) return null;
    // The parts the kind needs are laid out in the drawn frame (decision Э4-7): a mark and a hit area for a check
    // box, a pair per option for a choice.
    const place: FieldPlacement = { field, ...layoutIn(def, box) };
    return { ...sc, fields: [...(sc.fields ?? []), place] };
  });
}

/**
 * «Новое поле ▸» of the field pick (cards 5.8, 5.10): a new field of the scenario standing in the drawn frame, one
 * edit.
 *
 * @param s - The scenario.
 * @param init - The new field.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param box - The frame.
 * @returns The new scenario and the field id, or `null`.
 */
export function addFieldWithPlace(
  s: Scenario, init: NewField, device: string, scene: string, box: Box,
): { scenario: Scenario; id: string } | null {
  const r = addField(s, init);
  if (!r) return null;
  const scenario = addFieldPlace(r.scenario, device, scene, r.id, box);
  return scenario ? { scenario, id: r.id } : null;
}

/**
 * Changes one place of a field on a scene.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param fn - Builds the new place; `null` — the command does not apply.
 * @returns The new scenario or `null`.
 */
function withPlace(s: Scenario, device: string, scene: string, field: string, fn: (p: FieldPlacement) => FieldPlacement | null): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    const i = sc.fields?.findIndex((p) => p.field === field) ?? -1;
    if (i < 0) return null;
    const next = fn(sc.fields![i]);
    if (!next) return null;
    const fields = sc.fields!.slice();
    fields[i] = next;
    return { ...sc, fields };
  });
}

/**
 * «Поле» of a place (card 5.4): another field of the scenario stands in this place. What belongs to the place —
 * whether the participant edits it, «Скрыто», the element, the look and the reactions — stays; the parts of a field of
 * another kind are laid out anew in the frame of the place. A field already on the scene is refused (decision 100).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param from - The field of the place.
 * @param to - The new field.
 * @returns The new scenario or `null`.
 */
export function setPlaceField(s: Scenario, device: string, scene: string, from: string, to: string): Scenario | null {
  const def = fieldOf(s, to);
  const was = fieldOf(s, from);
  if (!def || !was || from === to || isFieldOnScene(s, device, scene, to)) return null;
  return withPlace(s, device, scene, from, (p) => {
    const frame = placeFrame(p);
    if (!frame) return null;
    const { view: _v, options: _o, list: _l, mark: _m, hit: _h, marks: _k, x: _x, y: _y, w: _w, h: _hh, ...rest } = p;
    const sameKind = def.kind === was.kind && def.kind !== "choice";
    const parts = sameKind ? { ...p, field: to } : { ...rest, field: to, ...layoutIn(def, frame) };
    return fitPlace(def, parts);
  });
}

/**
 * Sets the frame of a part of a place: a mark, a hit area, a row of the open list (handles of cards 5.5–5.7).
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param part - The part.
 * @param box - The new frame.
 * @returns The new scenario or `null`.
 */
export function setPlacePart(s: Scenario, device: string, scene: string, field: string, part: PlacePart, box: Box): Scenario | null {
  const r = rectOf(box);
  if (r[2] <= 0 || r[3] <= 0) return null;
  const same = (a: readonly number[] | undefined) => !!a && a.every((v, i) => v === r[i]);
  return withPlace(s, device, scene, field, (p) => {
    if (part.which === "row") {
      const i = p.list?.rows.findIndex((x) => x.value === part.option) ?? -1;
      if (i < 0) return null;
      const row = p.list!.rows[i];
      if (same([row.x, row.y, row.w, row.h])) return null;
      const rows = p.list!.rows.slice();
      rows[i] = { ...row, x: r[0], y: r[1], w: r[2], h: r[3] };
      return { ...p, list: { ...p.list!, rows } };
    }
    if (part.option === undefined) {
      if (!p[part.which] || same(p[part.which])) return null;
      return { ...p, [part.which]: r };
    }
    const i = p.options?.findIndex((o) => o.value === part.option) ?? -1;
    if (i < 0 || same(p.options![i][part.which])) return null;
    const options = p.options!.slice();
    options[i] = { ...options[i], [part.which]: r };
    return { ...p, options };
  });
}

/**
 * «Подогнать отметки по скриншоту» (decision 145, card 5.16): new frames of the marks of a place at once — of the
 * options named, or of the check box (`option` absent). The hit areas stay.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param marks - The marks and their frames.
 * @returns The scenario, or `null` when nothing changes.
 */
export function setMarks(s: Scenario, device: string, scene: string, field: string, marks: readonly { option?: string; mark: Rect4 }[]): Scenario | null {
  let next: Scenario | null = null;
  for (const m of marks) {
    const r = setPlacePart(next ?? s, device, scene, field, { which: "mark", ...(m.option !== undefined ? { option: m.option } : {}) }, boxOf(m.mark));
    if (r) next = r;
  }
  return next;
}

/**
 * The arrows over one selected place of a check box or of a choice shown as options (decision 145, cards 5.5, 5.16):
 * the mark of the option in work — the one picked, the first by default, as the canvas shows its handles — or the
 * mark of the check box moves; its hit area stays. A text field and a list have no mark: `null`, the caller moves the
 * whole place.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param option - The option picked on the canvas, `null` — none.
 * @param dx - The shift right, scene pixels.
 * @param dy - The shift down.
 * @returns The scenario, or `null` when the place has no mark to move.
 */
export function nudgeMark(s: Scenario, device: string, scene: string, field: string, option: string | null, dx: number, dy: number): Scenario | null {
  const place = sceneOf(s, device, scene)?.fields?.find((p) => p.field === field);
  if (!place || place.view === "list") return null;
  const o = place.options?.length ? place.options.find((x) => x.value === option) ?? place.options[0] : undefined;
  const mark = o ? o.mark : place.mark && place.hit ? place.mark : undefined;
  if (!mark) return null;
  return setPlacePart(s, device, scene, field, { which: "mark", ...(o ? { option: o.value } : {}) }, { x: mark[0] + dx, y: mark[1] + dy, w: mark[2], h: mark[3] });
}

/**
 * «Выровнять отметку по зоне нажатия» (cards 5.5, 5.6): the mark of a check box, or of an option, to an edge or the
 * middle of its hit area along one axis.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param option - The option of a choice; `undefined` for a check box.
 * @param how - How.
 * @returns The new scenario or `null` when the mark stands so already.
 */
export function alignMark(
  s: Scenario, device: string, scene: string, field: string, option: string | undefined, how: MarkAlign,
): Scenario | null {
  return withPlace(s, device, scene, field, (p) => {
    if (option === undefined) {
      if (!p.mark || !p.hit) return null;
      const mark = alignedMark(p.mark, p.hit, how);
      return mark.every((v, i) => v === p.mark![i]) ? null : { ...p, mark };
    }
    const i = p.options?.findIndex((o) => o.value === option) ?? -1;
    if (i < 0) return null;
    const o = p.options![i];
    const mark = alignedMark(o.mark, o.hit, how);
    if (mark.every((v, k) => v === o.mark[k])) return null;
    const options = p.options!.slice();
    options[i] = { ...o, mark };
    return { ...p, options };
  });
}

/**
 * «Вид на сцене» of a choice place: «Варианты» — a pair of frames per option, «Список» — the closed field and the
 * image of the open list (card 5.7). The new view is laid out in the frame of the place: the closed field takes the
 * frame of the options; the options are laid out in the closed field. The image of the list is chosen afterwards.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param view - The view.
 * @returns The new scenario or `null`.
 */
export function setChoiceView(s: Scenario, device: string, scene: string, field: string, view: "options" | "list"): Scenario | null {
  const def = fieldOf(s, field);
  if (!def || def.kind !== "choice") return null;
  return withPlace(s, device, scene, field, (p) => {
    if ((p.view ?? "options") === view) return null;
    const frame = placeFrame(p);
    if (!frame) return null;
    const { view: _v, options: _o, list: _l, x: _x, y: _y, w: _w, h: _h, ...rest } = p;
    // The closed list is one row high (card 5.7): the options' frame cut to the height of the first row.
    const first = p.options?.[0]?.hit;
    if (view === "list") {
      const closed = first ? { ...frame, h: first[3] } : frame;
      return { ...rest, view: "list", ...rectBox(closed) };
    }
    const values = (def.options ?? []).map((o) => o.value);
    return values.length ? { ...rest, options: optionsIn(values, frame) } : { ...rest, ...rectBox(frame) };
  });
}

/**
 * A box rounded to whole pixels.
 *
 * @param b - The box.
 * @returns The rounded box.
 */
function rectBox(b: Box): Box {
  const [x, y, w, h] = rectOf(b);
  return { x, y, w, h };
}

/**
 * The rows of an open list laid out over the height of its image, one per option, top to bottom («Разложить строки по
 * высоте списка», card 5.7).
 *
 * @param values - The options.
 * @param list - The place and size of the image.
 * @returns The rows.
 */
function rowsIn(values: readonly string[], list: Box): { value: string; x: number; y: number; w: number; h: number }[] {
  const n = values.length;
  if (!n) return [];
  const h = list.h / n;
  return values.map((value, i) => {
    const top = Math.round(list.y + i * h);
    return { value, x: Math.round(list.x), y: top, w: Math.round(list.w), h: Math.round(list.y + (i + 1) * h) - top };
  });
}

/**
 * Sets the image of the open list of a choice shown as «Список» (card 5.7): it opens under the closed field, in the
 * size of the image; a list without rows gets a row per option over its height.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param media - The image id.
 * @returns The new scenario or `null`.
 */
export function setListImage(s: Scenario, device: string, scene: string, field: string, media: string): Scenario | null {
  const def = fieldOf(s, field);
  const m = s.media.find((x) => x.id === media);
  if (!def || def.kind !== "choice" || !m) return null;
  return withPlace(s, device, scene, field, (p) => {
    if (p.view !== "list" || p.list?.media === media) return null;
    const at = p.list ?? { x: p.x ?? 0, y: (p.y ?? 0) + (p.h ?? 0) };
    const box = { x: at.x, y: at.y, w: m.w, h: m.h };
    const rows = p.list?.rows.length ? p.list.rows : rowsIn((def.options ?? []).map((o) => o.value), box);
    return { ...p, list: { media, x: box.x, y: box.y, w: m.w, h: m.h, rows } };
  });
}

/**
 * «Разложить строки по высоте списка» (card 5.7): a row per option, of equal height, over the whole image.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @returns The new scenario or `null`.
 */
export function distributeRows(s: Scenario, device: string, scene: string, field: string): Scenario | null {
  const def = fieldOf(s, field);
  if (!def || def.kind !== "choice") return null;
  return withPlace(s, device, scene, field, (p) => {
    if (!p.list) return null;
    const m = s.media.find((x) => x.id === p.list!.media);
    const box = { x: p.list.x, y: p.list.y, w: p.list.w ?? m?.w ?? 0, h: p.list.h ?? m?.h ?? 0 };
    const rows = rowsIn((def.options ?? []).map((o) => o.value), box);
    if (JSON.stringify(rows) === JSON.stringify(p.list.rows)) return null;
    return { ...p, list: { ...p.list, rows } };
  });
}

/**
 * Changes properties of a field place.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param patch - The properties; `undefined` removes one.
 * @returns The new scenario or `null`.
 */
export function setFieldPlaceProps(s: Scenario, device: string, scene: string, field: string, patch: FieldPlacePatch): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    const i = sc.fields?.findIndex((p) => p.field === field) ?? -1;
    if (i < 0) return null;
    const fields = sc.fields!.slice();
    fields[i] = patchObject<FieldPlacement>(fields[i], patch);
    return { ...sc, fields };
  });
}

/**
 * Removes a field from a scene; the description stays.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @returns The new scenario or `null`.
 */
export function removeFieldPlace(s: Scenario, device: string, scene: string, field: string): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    if (!sc.fields?.some((p) => p.field === field)) return null;
    return { ...sc, fields: sc.fields.filter((p) => p.field !== field) };
  });
}
