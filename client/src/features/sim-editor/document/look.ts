/**
 * @module features/sim-editor/document/look
 * @description Commands of the look of the information system (plan Э4, task 7; cards 8.7 – 8.12): the scenario's
 * `look`, the own look of a field place over it (decision Э4-8: «как в сценарии» and «Вернуть как в сценарии») and the
 * embedded fonts (decisions Э4-10, Э4-23). A value set to `undefined` is removed, and a section left empty is removed
 * with it, so the file keeps only what the author set.
 *
 * Every command is pure: `(Scenario, …) → Scenario | null`, `null` when nothing changes.
 */
import type { FieldPlacement, FontDef, FrameState, FrameStyle, Look, PlaceFrame, Scenario, TextStyle } from "@shared/sim/contract";
import { withSceneOf } from "./objects";

/** A patch of one section of `look`: `undefined` removes a value. */
type SectionPatch<T> = { [K in keyof T]?: T[K] | undefined };

/** A patch of the look: per section; a frame per state. */
export interface LookPatch {
  text?: SectionPatch<TextStyle>;
  frame?: { normal?: SectionPatch<FrameState>; focus?: SectionPatch<FrameState> };
  caret?: string | undefined;
  selection?: SectionPatch<NonNullable<Look["selection"]>>;
  focusRing?: SectionPatch<NonNullable<Look["focusRing"]>>;
  shadow?: SectionPatch<NonNullable<Look["shadow"]>>;
}

/** A patch of the own look of a field place: the frame also carries `cover` and `trailing` (decision 144). */
export interface PlaceLookPatch {
  style?: SectionPatch<TextStyle>;
  frame?: { normal?: SectionPatch<FrameState>; focus?: SectionPatch<FrameState>; cover?: boolean | undefined; trailing?: number | undefined };
}

/**
 * A section with a patch applied; `undefined` when nothing is left.
 *
 * @param base - The section.
 * @param patch - The patch.
 * @returns The section.
 */
function patched<T extends object>(base: T | undefined, patch: SectionPatch<T>): T | undefined {
  const next = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) delete next[k];
    else next[k] = v;
  }
  return Object.keys(next).length ? (next as T) : undefined;
}

/**
 * A frame with a patch of its states applied.
 *
 * @param base - The frame.
 * @param patch - The patch per state.
 * @returns The frame, or `undefined` when empty.
 */
function patchedFrame(base: FrameStyle | undefined, patch: NonNullable<LookPatch["frame"]>): FrameStyle | undefined {
  const normal = patch.normal ? patched(base?.normal, patch.normal) : base?.normal;
  const focus = patch.focus ? patched(base?.focus, patch.focus) : base?.focus;
  const out: FrameStyle = {};
  if (normal) out.normal = normal;
  if (focus) out.focus = focus;
  return normal || focus ? out : undefined;
}

/**
 * The frame of a place with a patch applied: the states, and «Закрывать скриншот под полем» and «Кнопка справа».
 *
 * @param base - The frame.
 * @param patch - The patch.
 * @returns The frame, or `undefined` when empty.
 */
function patchedPlaceFrame(base: PlaceFrame | undefined, patch: NonNullable<PlaceLookPatch["frame"]>): PlaceFrame | undefined {
  const { cover: _c, trailing: _t, ...states } = base ?? {};
  let out: PlaceFrame = { ...patchedFrame(states, patch) };
  const keep = (key: "cover" | "trailing") => (key in patch ? patch[key] : base?.[key]);
  out = withKey(out, "cover", keep("cover") as boolean | undefined);
  out = withKey(out, "trailing", keep("trailing") as number | undefined);
  return Object.keys(out).length ? out : undefined;
}

/**
 * An object with a key set, or removed when the value is `undefined`.
 *
 * @param obj - The object.
 * @param key - The key.
 * @param value - The value.
 * @returns The object.
 */
function withKey<T extends object, K extends keyof T>(obj: T, key: K, value: T[K] | undefined): T {
  const next = { ...obj };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return next;
}

/**
 * Changes the look of the scenario (card 8.7).
 *
 * @param s - The scenario.
 * @param patch - The values; `undefined` removes one.
 * @returns The new scenario, or `null` when nothing changes.
 */
export function setLook(s: Scenario, patch: LookPatch): Scenario | null {
  let look: Look = { ...s.look };
  if (patch.text) look = withKey(look, "text", patched(look.text, patch.text));
  if (patch.frame) look = withKey(look, "frame", patchedFrame(look.frame, patch.frame));
  if ("caret" in patch) look = withKey(look, "caret", patch.caret);
  if (patch.selection) look = withKey(look, "selection", patched(look.selection, patch.selection));
  if (patch.focusRing) look = withKey(look, "focusRing", patched(look.focusRing, patch.focusRing));
  if (patch.shadow) look = withKey(look, "shadow", patched(look.shadow, patch.shadow));
  if (JSON.stringify(look) === JSON.stringify(s.look ?? {})) return null;
  const out = { ...s };
  if (Object.keys(look).length) out.look = look;
  else delete out.look;
  return out;
}

/**
 * Changes the own look of a field place (cards 8.10 – 8.12); `undefined` returns a value to the scenario's.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param field - The field id.
 * @param patch - The values.
 * @returns The new scenario, or `null` when nothing changes.
 */
export function setPlaceLook(s: Scenario, device: string, scene: string, field: string, patch: PlaceLookPatch): Scenario | null {
  return withSceneOf(s, device, scene, (sc) => {
    const i = sc.fields?.findIndex((p) => p.field === field) ?? -1;
    if (i < 0) return null;
    let place: FieldPlacement = sc.fields![i];
    if (patch.style) place = withKey(place, "style", patched(place.style, patch.style));
    if (patch.frame) place = withKey(place, "frame", patchedPlaceFrame(place.frame, patch.frame));
    if (JSON.stringify(place) === JSON.stringify(sc.fields![i])) return null;
    const fields = sc.fields!.slice();
    fields[i] = place;
    return { ...sc, fields };
  });
}

/** Words of a font file name that name its face, not its family (decision Э4-23). */
const FACE_WORDS: Record<string, { weight?: 400 | 700; italic?: boolean }> = {
  regular: { weight: 400 },
  normal: { weight: 400 },
  book: { weight: 400 },
  roman: { weight: 400 },
  medium: { weight: 400 },
  bold: { weight: 700 },
  semibold: { weight: 700 },
  demibold: { weight: 700 },
  extrabold: { weight: 700 },
  heavy: { weight: 700 },
  black: { weight: 700 },
  italic: { italic: true },
  oblique: { italic: true },
  bolditalic: { weight: 700, italic: true },
};

/** A font face named by its file. */
export interface FontFaceName {
  family: string;
  weight: 400 | 700;
  style: "normal" | "italic";
}

/**
 * The family and face of a font by its file name (decision Э4-23): `Golos-Text-Bold.woff2` → «Golos Text», 700, normal.
 * Hyphens and underscores are spaces; a word of the face anywhere after the first sets the weight or the slant, and
 * the rest is the family. A name of face words only is its own family.
 *
 * @param fileName - The file name.
 * @returns The family and face.
 */
export function fontFromFileName(fileName: string): FontFaceName {
  const base = fileName.replace(/\.[^.]+$/, "");
  const words = base.split(/[-_\s]+/).filter(Boolean);
  let weight: 400 | 700 = 400;
  let italic = false;
  const family: string[] = [];
  words.forEach((w, i) => {
    const face = i > 0 ? FACE_WORDS[w.toLowerCase()] : undefined;
    if (face) {
      if (face.weight) weight = Math.max(weight, face.weight) as 400 | 700;
      if (face.italic) italic = true;
    } else family.push(w);
  });
  return { family: family.join(" ") || base, weight, style: italic ? "italic" : "normal" };
}

/**
 * The next free id of a font: `font-1`, `font-2`…
 *
 * @param s - The scenario.
 * @returns The id.
 */
export function nextFontId(s: Scenario): string {
  let n = 0;
  for (const f of s.fonts ?? []) {
    const m = /^font-(\d+)$/.exec(f.id);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `font-${n + 1}`;
}

/**
 * Adds uploaded fonts (card 8.9).
 *
 * @param s - The scenario.
 * @param faces - The faces with their library addresses.
 * @returns The new scenario, or `null` with nothing to add.
 */
export function addFonts(s: Scenario, faces: readonly (FontFaceName & { file: string })[]): Scenario | null {
  if (!faces.length) return null;
  const fonts = (s.fonts ?? []).slice();
  let cur: Scenario = s;
  for (const f of faces) {
    const id = nextFontId(cur);
    const def: FontDef = { id, family: f.family, file: f.file };
    if (f.weight !== 400) def.weight = f.weight;
    if (f.style !== "normal") def.style = f.style;
    fonts.push(def);
    cur = { ...cur, fonts };
  }
  return { ...s, fonts };
}

/**
 * Changes a font: its family, face or file («Заменить файл»).
 *
 * @param s - The scenario.
 * @param id - The font id.
 * @param patch - The values; a weight of 400 and a normal style are the defaults and are not written.
 * @returns The new scenario, or `null`.
 */
export function setFont(s: Scenario, id: string, patch: Partial<Pick<FontDef, "family" | "weight" | "style" | "file">>): Scenario | null {
  const i = s.fonts?.findIndex((f) => f.id === id) ?? -1;
  if (i < 0) return null;
  const was = s.fonts![i];
  let next: FontDef = { ...was, ...patch };
  if (patch.family !== undefined) {
    const family = patch.family.trim();
    if (!family) return null;
    next.family = family;
  }
  if (next.weight === 400) next = withKey(next, "weight", undefined);
  if (next.style === "normal") next = withKey(next, "style", undefined);
  if (JSON.stringify(next) === JSON.stringify(was)) return null;
  const fonts = s.fonts!.slice();
  fonts[i] = next;
  return { ...s, fonts };
}

/**
 * Removes a font; the texts that name its family keep the name and fall back as the player does.
 *
 * @param s - The scenario.
 * @param id - The font id.
 * @returns The new scenario, or `null`.
 */
export function removeFont(s: Scenario, id: string): Scenario | null {
  if (!s.fonts?.some((f) => f.id === id)) return null;
  const fonts = s.fonts.filter((f) => f.id !== id);
  const out = { ...s, fonts };
  if (!fonts.length) delete (out as Partial<Scenario>).fonts;
  return out;
}

/**
 * The families of the scenario's fonts, in their order, once each.
 *
 * @param s - The scenario.
 * @returns The families.
 */
export function fontFamilies(s: Scenario): string[] {
  return [...new Set((s.fonts ?? []).map((f) => f.family))];
}

/**
 * Whether a family writes the text of a field: `look.text`, or a place of any scene.
 *
 * @param s - The scenario.
 * @param family - The family.
 * @returns `true` when used.
 */
export function familyUsed(s: Scenario, family: string): boolean {
  if (s.look?.text?.font === family) return true;
  return s.variants.some((v) => v.scenes.some((sc) => (sc.fields ?? []).some((p) => p.style?.font === family)));
}
