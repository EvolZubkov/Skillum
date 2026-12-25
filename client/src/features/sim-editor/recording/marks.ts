/**
 * @module features/sim-editor/recording/marks
 * @description The draft marks of an import, plan of the recording import, stage И2, task Р12 (decisions 5, 18;
 * cards 19.13, 19.15, 19.42, 19.49): what the author still has to check in what a recording gave. A mark lives in the
 * editor's draft (`scenario_drafts.import_marks`), never in the scenario format.
 *
 * A mark carries a pin: the stable form of what the import put there. While the object is as the import left it, the
 * mark is active: the «Проверки» show its warning and the «Структура» tree its sign on the row. Once the author
 * changes the object, the pin no longer matches and the mark is spent; once the object is gone, so is the mark. So
 * Ctrl+Z of an edit brings the mark back, and Ctrl+Z of the import puts it to sleep without touching the list.
 *
 * - **Zone** (decision 5): a zone of a click, its frame a guess — «Зона из записи: проверьте границы» until its shape
 *   changes.
 * - **Field place** (card 19.15): the place found by the difference of frames, the right value unknown — «Поле из
 *   записи: проверьте место и задайте верное значение»; a place the author confirmed in the import window has no pin
 *   and leaves «задайте верное значение»; a field with a right value leaves «проверьте место»; both done — no mark.
 *   A place typed over the list of a wheel series (stage И4, task Р27) stays on the scene, since a field cannot lie
 *   inside a scroll, and its mark names the scrolling element it lies over until the place moves.
 * - **Pause** (decision 18, card 19.49): a transition on entry across a pause of the recording — «Переход после паузы
 *   записи: замените действием» until the entry reactions of the scene change.
 * - **No transition** (decision 18, card 19.42): the screen changed by itself on a scene of the scenario, and the
 *   import does not change its reactions — «Сцена сменилась сама через N с: в сценарии перехода нет» until they change.
 * - **Leads elsewhere** (card 19.53): a click on a zone of the scenario went elsewhere in the recording than the zone
 *   leads, and the import keeps the reaction — a warning until the reactions of the zone change.
 * - **Origin** (cards 19.52, 19.54): no draft, the facts of where a route or a device came from — the file and the span
 *   of the pass; it speaks in the properties only and lives while its device does.
 *
 * A mark of a zone, a field place or a transition carries `note`, what the recording said of it, for the line of its
 * properties («Заготовка из записи: …», task Р19).
 */
import type { EventRef, FieldPlacement, Scenario, Scene, Variant, Zone } from "@shared/sim/contract";
import type { ValidationIssue } from "@shared/sim/validate";
import { selectionKey, type Selection } from "../document/selection";

/** A zone of a click (decision 5). */
export interface ZoneMark {
  kind: "zone";
  device: string;
  scene: string;
  zone: string;
  /** The shape as the import placed it. */
  pin: string;
  /** The clicks and how the frame was found: «клики 4 и 6 в точках …, рамка 132 × 40 найдена по изображению». */
  note?: string;
}

/** A field place found by the difference of frames (card 19.15). */
export interface FieldMark {
  kind: "field";
  device: string;
  scene: string;
  field: string;
  /** The place as the import put it; `null` — the author confirmed the place in the import window. */
  pin: string | null;
  /** How the place was found. */
  note?: string;
  /** The scrolling element the place lies over (task Р27): the place stays while the list under it moves. */
  over?: string;
}

/** A transition on entry across a pause of the recording (card 19.49). */
export interface PauseMark {
  kind: "pause";
  device: string;
  scene: string;
  /** The entry reactions of the scene as the import set them. */
  pin: string;
  /** The pause: «переход через паузу записи 0:09–0:40». */
  note?: string;
}

/** A scene of the scenario whose screen changed by itself in the recording (card 19.42). */
export interface NoTimeMark {
  kind: "no-time";
  device: string;
  scene: string;
  /** After how many seconds the screen changed. */
  seconds: number;
  /** The entry reactions of the scene at the import. */
  pin: string;
}

/** A zone of the scenario the recording went elsewhere from (card 19.53). */
export interface LeadsMark {
  kind: "leads";
  device: string;
  scene: string;
  zone: string;
  /** The line of the «Проверки». */
  text: string;
  /** The reactions of the zone at the import. */
  pin: string;
}

/** Where a route or a device came from (cards 19.52, 19.54): facts, no draft. */
export interface OriginMark {
  kind: "origin";
  device: string;
  /** The route of the pass, if one was made. */
  route: string | null;
  /** «Из записи» of the route: the file, the pass. */
  routeFacts: [string, string][];
  /** «Из записи» of a device the import made; null — the device was there before. */
  deviceFacts: [string, string][] | null;
}

/** A draft mark of an import. */
export type ImportMark = ZoneMark | FieldMark | PauseMark | NoTimeMark | LeadsMark | OriginMark;

/** Where a mark stands: active — the object is as the import left it; changed — the author changed it; gone. */
export type MarkState = "active" | "changed" | "gone";

/** The mark texts of the «Проверки» (cards 19.13, 19.15, 19.42, 19.49). */
export const MARK_TEXT = {
  zone: "Зона из записи: проверьте границы",
  field: "Поле из записи: проверьте место и задайте верное значение",
  fieldPlace: "Поле из записи: проверьте место",
  fieldValue: "Поле из записи: задайте верное значение",
  fieldOver: (element: string, value: boolean) =>
    `Поле из записи лежит на прокручиваемом элементе ${element}: проверьте место${value ? " и задайте верное значение"
      : ""}`,
  pause: "Переход после паузы записи: замените действием",
  noTime: (seconds: number) => `Сцена сменилась сама через ${seconds} с: в сценарии перехода нет`,
} as const;

/**
 * The stable form of a value: object keys sorted, so two equal values give one string.
 *
 * @param value - A JSON value; `undefined` gives `null`.
 * @returns The string.
 */
export function stableJson(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v).sort()) {
        const x = (v as Record<string, unknown>)[k];
        if (x !== undefined) out[k] = norm(x);
      }
      return out;
    }
    return v === undefined ? null : v;
  };
  return JSON.stringify(norm(value));
}

/** The shape of a zone: what «проверьте границы» is about. */
export function zonePin(z: Zone): string {
  const { x, y, w, h, radius, shape, points } = z as Zone & Record<string, unknown>;
  return stableJson({ x, y, w, h, radius, shape, points });
}

/** The bounds of a field place: what «проверьте место» is about. */
export function placePin(p: FieldPlacement): string {
  return stableJson({ x: p.x, y: p.y, w: p.w, h: p.h });
}

/** The entry reactions of a scene: what a transition mark is about. */
export function enterPin(sc: Scene): string {
  return stableJson(sc.onEnter ?? null);
}

/** The reactions of a zone: what a «leads elsewhere» mark is about. */
export function reactionPin(z: Zone): string {
  return stableJson({ branches: z.branches, otherwise: z.otherwise });
}

/** The scene of a device, if both exist. */
function sceneOf(s: Scenario, device: string, scene: string): { v: Variant; sc: Scene } | null {
  const v = s.variants.find((x) => x.id === device);
  const sc = v?.scenes.find((x) => x.id === scene);
  return v && sc ? { v, sc } : null;
}

/** What is left to check of a field mark: the place, the right value. */
interface FieldLeft {
  place: boolean;
  value: boolean;
}

/** What is left of a field mark; `null` — the field or its place is gone. */
function fieldLeft(s: Scenario, m: FieldMark): FieldLeft | null {
  const at = sceneOf(s, m.device, m.scene);
  const place = at?.sc.fields?.find((p) => p.field === m.field);
  const def = s.fields?.find((f) => f.id === m.field);
  if (!place || !def) return null;
  return { place: m.pin !== null && placePin(place) === m.pin, value: def.correct === undefined };
}

/**
 * Where a mark stands in a document.
 *
 * @param s - The document.
 * @param m - The mark.
 * @returns `active`, `changed` or `gone`.
 */
export function markState(s: Scenario, m: ImportMark): MarkState {
  if (m.kind === "origin") return s.variants.some((v) => v.id === m.device) ? "active" : "gone";
  const at = sceneOf(s, m.device, m.scene);
  if (!at) return "gone";
  switch (m.kind) {
    case "zone": {
      const z = at.sc.zones?.find((x) => x.id === m.zone);
      if (!z) return "gone";
      return zonePin(z) === m.pin ? "active" : "changed";
    }
    case "field": {
      const left = fieldLeft(s, m);
      if (!left) return "gone";
      return left.place || left.value ? "active" : "changed";
    }
    case "pause":
    case "no-time":
      return enterPin(at.sc) === m.pin ? "active" : "changed";
    case "leads": {
      const z = at.sc.zones?.find((x) => x.id === m.zone);
      if (!z) return "gone";
      return reactionPin(z) === m.pin ? "active" : "changed";
    }
  }
}

/**
 * The marks active in a document.
 *
 * @param s - The document.
 * @param marks - Every mark of the draft.
 * @returns The active ones, in order.
 */
export function activeMarks(s: Scenario, marks: readonly ImportMark[]): ImportMark[] {
  return marks.filter((m) => markState(s, m) === "active");
}

/**
 * The marks a save keeps: the active ones. A changed mark never comes back once saved over, and a gone one names an
 * object the draft no longer has.
 *
 * @param s - The document saved.
 * @param marks - Every mark of the window.
 * @returns The marks to store.
 */
export function pruneMarks(s: Scenario, marks: readonly ImportMark[]): ImportMark[] {
  return activeMarks(s, marks);
}

/** The object a mark is about: one key for the marks of one object. */
function markTarget(m: ImportMark): string {
  switch (m.kind) {
    case "zone": return `zone|${m.device}|${m.scene}|${m.zone}`;
    case "field": return `field|${m.device}|${m.scene}|${m.field}`;
    case "leads": return `leads|${m.device}|${m.scene}|${m.zone}`;
    case "origin": return `origin|${m.device}|${m.route ?? ""}`;
    default: return `${m.kind}|${m.device}|${m.scene}`;
  }
}

/**
 * The marks after the author confirmed an object («Границы верны», «Место верно», «Переход верен», task Р19): its
 * mark goes; a field place keeps «задайте верное значение» while the field has no right value. An origin is no draft
 * and stays.
 *
 * @param marks - Every mark of the window.
 * @param m - The mark confirmed.
 * @returns The new list; the same list when the mark was not in it.
 */
export function confirmMark(marks: readonly ImportMark[], m: ImportMark): ImportMark[] {
  const target = markTarget(m);
  const i = marks.findIndex((x) => markTarget(x) === target);
  if (i < 0 || m.kind === "origin") return marks as ImportMark[];
  const next = marks.slice();
  if (m.kind === "field") next[i] = { ...(marks[i] as FieldMark), pin: null };
  else next.splice(i, 1);
  return next;
}

/**
 * Reads marks as the server gives them: what is not a mark is left out.
 *
 * @param value - The stored list.
 * @returns The marks.
 */
export function readMarks(value: unknown): ImportMark[] {
  if (!Array.isArray(value)) return [];
  const str = (x: unknown) => typeof x === "string" && x.length > 0;
  return value.filter((m): m is ImportMark => {
    if (!m || typeof m !== "object") return false;
    const r = m as Record<string, unknown>;
    if (r.kind === "origin") {
      const facts = (x: unknown) => Array.isArray(x) && x.every((f) => Array.isArray(f) && f.length === 2
        && f.every((y) => typeof y === "string"));
      return str(r.device) && (r.route === null || str(r.route)) && facts(r.routeFacts)
        && (r.deviceFacts === null || facts(r.deviceFacts));
    }
    if (!str(r.device) || !str(r.scene)) return false;
    switch (r.kind) {
      case "zone": return str(r.zone) && typeof r.pin === "string";
      case "field": return str(r.field) && (r.pin === null || typeof r.pin === "string")
        && (r.over === undefined || str(r.over));
      case "pause": return typeof r.pin === "string";
      case "no-time": return typeof r.pin === "string" && typeof r.seconds === "number";
      case "leads": return str(r.zone) && str(r.text) && typeof r.pin === "string";
      default: return false;
    }
  });
}

/**
 * The warnings of the active marks for the «Проверки» (card 19.49), each with the place to go to.
 *
 * @param s - The document.
 * @param marks - Every mark of the window.
 * @returns The warnings, in the order of the marks.
 */
export function markIssues(s: Scenario, marks: readonly ImportMark[]): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const m of marks) {
    if (m.kind === "origin" || markState(s, m) !== "active") continue;
    const { device, scene } = m;
    switch (m.kind) {
      case "zone":
        out.push({ level: "warning", message: MARK_TEXT.zone, where: { kind: "zone", device, scene, zone: m.zone } });
        break;
      case "field": {
        const left = fieldLeft(s, m)!;
        const message = left.place && m.over ? MARK_TEXT.fieldOver(m.over, left.value)
          : left.place && left.value ? MARK_TEXT.field : left.place ? MARK_TEXT.fieldPlace : MARK_TEXT.fieldValue;
        out.push({ level: "warning", message, where: { kind: "fieldPlace", device, scene, field: m.field } });
        break;
      }
      case "pause":
        out.push({
          level: "warning", message: MARK_TEXT.pause, where: { kind: "event", device, scene, event: "enter" },
        });
        break;
      case "no-time":
        out.push({ level: "warning", message: MARK_TEXT.noTime(m.seconds), where: { kind: "scene", device, scene } });
        break;
      case "leads":
        out.push({ level: "warning", message: m.text, where: { kind: "zone", device, scene, zone: m.zone } });
        break;
    }
  }
  return out;
}

/** Whether a milestone event is about the object of a mark of its scene. */
function eventMarked(on: EventRef, m: ImportMark): boolean {
  if (typeof on !== "object") return false;
  if (m.kind === "zone") return "zone" in on && on.zone === m.zone;
  if (m.kind === "field") return "field" in on && on.field === m.field;
  return false;
}

/**
 * The tree rows that carry the sign «Заготовка из записи» (card 19.49): the zones and field places of the active marks,
 * the field of a field mark, the scene of a transition mark, and the route whose milestone is on a marked zone or
 * field.
 *
 * @param s - The document.
 * @param marks - Every mark of the window.
 * @returns The selection keys of the rows.
 */
export function draftKeys(s: Scenario, marks: readonly ImportMark[]): Set<string> {
  const keys = new Set<string>();
  const add = (sel: Selection) => keys.add(selectionKey(sel));
  const active = activeMarks(s, marks);
  for (const m of active) {
    if (m.kind === "origin" || m.kind === "leads") continue;
    const { device, scene } = m;
    if (m.kind === "zone") add({ kind: "zone", device, scene, zone: m.zone });
    else if (m.kind === "field") {
      add({ kind: "fieldPlace", device, scene, field: m.field });
      add({ kind: "field", field: m.field });
    } else add({ kind: "scene", device, scene });
  }
  for (const v of s.variants) {
    for (const r of v.routes ?? []) {
      const hit = r.milestones.some((ms) => active.some((m) => m.kind !== "origin" && m.device === v.id
        && m.scene === ms.scene
        && eventMarked(ms.on, m)));
      if (hit) add({ kind: "route", device: v.id, route: r.id });
    }
  }
  return keys;
}
