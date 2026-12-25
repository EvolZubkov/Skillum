/**
 * @module features/sim-editor/recording/import-session
 * @description The state of the import window, plan of the recording import, stage И2, tasks Р14 and Р15 (decisions
 * 3, 4, 16; cards 19.6, 19.8, 19.12, 19.19–19.23, 19.40, 19.41). Pure: works on the analysis (`./analyse`) and the plan
 * (`./plan`); what the parts of the window show is `./import-rows`.
 *
 * - **Stable keys.** The plan names the row of a scene by its index (`scene:3`), and the indices move when a role
 *   changes. The session keeps everything by a key that does not move: a scene by the frame that starts it
 *   (`scene@6`), anything else by its plan key (`element:5`, `series:0`, `frame:10`).
 * - **What the author did:** the names of scenes and elements; the roles chosen for frames and the frame used in a
 *   scene (they go to the analysis again, `reanalyse`); the order of the rows; the selection — one row, or several
 *   with Ctrl and Shift — and the selected visit; the folded scenes. Names, roles, frames of scenes and the order are
 *   edits: Ctrl+Z takes back the last one, closing the window asks first (card 19.12).
 * - **Order** (cards 19.40, 19.41). A scene stands with its elements and its candidates under it: the author moves
 *   whole blocks among the rows, and an element among the elements of its scene; candidates stay under their scene.
 *   The plan takes the rows in that order: the start, the final and the order of the milestones follow it.
 * - **On the frame** (task Р16, cards 19.13–19.18, 19.32–19.34). The frame of a draft zone and the place of a draft
 *   field fitted or confirmed, a draft zone deleted, zones and places of fields the author drew, the final the author
 *   marked. A draft is named by the event that made it (`zone@12` by its first click, `field@15` by its text series),
 *   since the indices of the drafts move when a role changes; a drawn place by the row it lies on.
 * - **Device and scenario** (task Р17, cards 19.42, 19.44–19.46). Where the frames of each part go, the scale of a
 *   recording without one, the stage of the new scenes on an import into a scenario.
 */
import type { Analysis } from "./analyse";
import { NameBook, nameOrTemplate } from "./names";
import type { ImportTarget } from "./import-target";
import {
  buildPlan, defaultRows, type ExistingDevice, type FinalMark, type ImportPlan, type PartChoice,
} from "./plan";
import type { Rect } from "./compare";
import type { FrameRole, RoleChoice, Roles, SceneKey, SeriesEdit } from "./roles";

/** A zone or a place of a field the author drew in the window (cards 19.14, 19.15, 19.17, 19.32). */
export interface AddedPlace {
  /** Its number in the session, from 1. */
  id: number;
  kind: "zone" | "field";
  /** The stable key of the row it lies on: a scene (`scene@6`), a fragment (`element:5`), a visit made a scene. */
  owner: string;
  /** The visit it was drawn on. */
  visit: number;
  /** In the pixels of the frame. */
  rect: Rect;
}

/** The final the author marked (cards 19.33, 19.34): a scene by the frame that starts it, or a visit. */
export type FinalChoice = { kind: "scene"; first: number } | { kind: "visit"; visit: number };

/** The edits Ctrl+Z takes back. */
export interface SessionEditsState {
  /** The names the author gave, by stable key. */
  own: ReadonlyMap<string, string>;
  /** The roles the author chose, by frame. */
  choices: ReadonlyMap<number, RoleChoice>;
  /** The frame used in a scene, by the frame that starts it. */
  images: ReadonlyMap<number, number>;
  /** The order of the blocks and the elements by stable key; null — the order of the pass. */
  order: readonly string[] | null;
  /** The rows the author moved: they carry the mark «перенесена». */
  moved: ReadonlySet<string>;
  /** Fitted frames of draft zones and places of draft fields, by draft key (`zone@12`, `field@15`). */
  rects: ReadonlyMap<string, Rect>;
  /** Drafts the author confirmed: «Границы верны», «Место верно». */
  confirmed: ReadonlySet<string>;
  /** Draft zones the author deleted, by draft key. */
  removed: ReadonlySet<string>;
  /** Zones and places of fields the author drew. */
  added: readonly AddedPlace[];
  /** The final the author marked; null — the rule. */
  final: FinalChoice | null;
  /** Where the frames of a part go, by part index (task Р17, cards 19.44, 19.46). */
  parts: ReadonlyMap<number, PartChoice>;
  /** The scale of a recording without one (Wayland, card 19.45); null — 1. */
  dpr: number | null;
  /** The stage new scenes go to on an import into a scenario (card 19.42); null — the default. */
  stage: string | null;
  /** Fragments whose cut the author cancelled with «Полный кадр», by frame (task Р21, card 19.25). */
  uncut: ReadonlySet<number>;
  /** Scrolled areas the author set, by the frame a wheel series starts on (task Р25, card 19.38). */
  areas: ReadonlyMap<number, Rect>;
  /** The edits of the stitching window, by the frame a wheel series starts on (task Р26, card 19.39). */
  stitches: ReadonlyMap<number, SeriesEdit>;
}

/** What the author did in the window. */
export interface ImportSession extends SessionEditsState {
  /** The selected row, by stable key: its properties are shown. */
  selected: string;
  /** More selected rows, with Ctrl or Shift (card 19.41). */
  extra: readonly string[];
  /** The row a Shift range starts at. */
  anchor: string;
  /** The selected visit, by index of the pass; null — the first visit of the selected row. */
  visit: number | null;
  /** Folded scenes, by stable key. */
  collapsed: ReadonlySet<string>;
  /** The edits before the last ones, the latest last. */
  undo: readonly SessionEditsState[];
}

/** A change of the session. */
export type SessionAction =
  /** A click on a row: alone, with Ctrl (`toggle`) or with Shift (`range`, over the visible rows). */
  | { type: "select"; row: string; mode?: "one" | "toggle" | "range"; visible?: readonly string[] }
  | { type: "selectAll"; visible: readonly string[] }
  /** Esc with several rows selected: back to the current one. */
  | { type: "selectOne" }
  | { type: "visit"; visit: number; row: string }
  | { type: "name"; row: string; name: string }
  /** Roles of frames, null — back to what the rules give. */
  | { type: "role"; choices: readonly (readonly [number, RoleChoice | null])[] }
  | { type: "image"; first: number; frame: number }
  | { type: "order"; order: readonly string[] | null; moved: readonly string[] }
  | { type: "fold"; row: string; open: boolean }
  /** The frame of a draft fitted; null — back to the found one. */
  | { type: "rect"; key: string; rect: Rect | null }
  | { type: "confirm"; key: string }
  | { type: "remove"; key: string }
  | { type: "add"; place: Omit<AddedPlace, "id"> }
  | { type: "addedRect"; id: number; rect: Rect }
  | { type: "drop"; id: number }
  | { type: "final"; final: FinalChoice | null }
  | { type: "part"; part: number; choice: PartChoice | null }
  | { type: "dpr"; dpr: number | null }
  | { type: "stage"; stage: string | null }
  /**
   * The frame of a fragment changed (task Р22, card 19.24): its role choice, and the places the author drew inside the
   * frame `from` move with it when the frame moved without a change of size.
   */
  | { type: "fragment"; frame: number; choice: RoleChoice | null; from: Rect; to: Rect }
  /** «Вырезка | Полный кадр» of a fragment (card 19.25): `cut` false cancels the cut, true cuts again. */
  | { type: "cut"; frame: number; cut: boolean }
  /** The scrolled area of the wheel series begun on `start` (task Р25, card 19.38); null — back to the found one. */
  | { type: "area"; start: number; rect: Rect | null }
  /** «Готово» of the stitching window (task Р26, card 19.39): its edits and its area, as one edit. */
  | { type: "stitch"; start: number; edit: SeriesEdit | null; rect: Rect | null }
  | { type: "undo" };

/** The model of the window: the analysis it shows and the book of names, made once per window. */
export interface ImportModel {
  analysis: Analysis;
  names: NameBook;
  /**
   * The visit the author made the final (card 19.34): a scene of its own, so no visit of the scene it returned to any
   * more; null or absent — none.
   */
  finalVisit?: number | null;
  /** The scenario the recording goes into (task Р17); absent — a new scenario. */
  target?: ImportTarget | null;
  /** The devices of a new scenario (task Р18): the frames of their screen go into them. */
  devices?: readonly ExistingDevice[];
}

/**
 * The model of the window for its first analysis.
 *
 * @param analysis - The analysis.
 * @returns The model.
 */
export function importModel(analysis: Analysis): ImportModel {
  return { analysis, names: new NameBook() };
}

/** The first row of the order of the pass, by stable key. */
export function firstRow(m: ImportModel): string {
  const rows = defaultRows(m.analysis.passage, m.analysis.roles);
  return rows.length ? stableOf(m.analysis.roles, rows[0]) : "";
}

/**
 * The session the window opens with: no edits, the given row selected.
 *
 * @param selected - The stable key of the first row.
 * @returns The session.
 */
export function initialSession(selected: string): ImportSession {
  return {
    own: new Map(), choices: new Map(), images: new Map(), order: null, moved: new Set(),
    rects: new Map(), confirmed: new Set(), removed: new Set(), added: [], final: null,
    parts: new Map(), dpr: null, stage: null, uncut: new Set(), areas: new Map(), stitches: new Map(),
    selected, extra: [], anchor: selected, visit: null, collapsed: new Set(), undo: [],
  };
}

/** The edits of a session, as a snapshot for Ctrl+Z. */
function editsOf(s: ImportSession): SessionEditsState {
  return {
    own: s.own, choices: s.choices, images: s.images, order: s.order, moved: s.moved,
    rects: s.rects, confirmed: s.confirmed, removed: s.removed, added: s.added, final: s.final,
    parts: s.parts, dpr: s.dpr, stage: s.stage, uncut: s.uncut, areas: s.areas, stitches: s.stitches,
  };
}

/** A session with its edits changed and the old ones kept for Ctrl+Z. */
function edited(s: ImportSession, change: Partial<SessionEditsState>): ImportSession {
  return { ...s, ...change, undo: [...s.undo, editsOf(s)].slice(-100) };
}

/**
 * Apply a change to the session.
 *
 * @param s - The session.
 * @param a - The change.
 * @returns The new session.
 */
export function sessionReducer(s: ImportSession, a: SessionAction): ImportSession {
  switch (a.type) {
    case "select": {
      const mode = a.mode ?? "one";
      if (mode === "one") return { ...s, selected: a.row, extra: [], anchor: a.row, visit: null };
      if (mode === "toggle") {
        const all = [s.selected, ...s.extra];
        if (all.includes(a.row)) {
          const left = all.filter((k) => k !== a.row);
          if (!left.length) return s;
          return { ...s, selected: left[left.length - 1], extra: left.slice(0, -1), visit: null };
        }
        return { ...s, selected: a.row, extra: all, anchor: a.row, visit: null };
      }
      const visible = a.visible ?? [];
      const from = visible.indexOf(s.anchor);
      const to = visible.indexOf(a.row);
      if (from < 0 || to < 0) return { ...s, selected: a.row, extra: [], anchor: a.row, visit: null };
      const range = visible.slice(Math.min(from, to), Math.max(from, to) + 1);
      return { ...s, selected: a.row, extra: range.filter((k) => k !== a.row), visit: null };
    }
    case "selectAll": {
      if (!a.visible.length) return s;
      return { ...s, extra: a.visible.filter((k) => k !== s.selected) };
    }
    case "selectOne":
      return s.extra.length ? { ...s, extra: [] } : s;
    case "visit":
      return { ...s, selected: a.row, extra: [], anchor: a.row, visit: a.visit };
    case "name": {
      const own = new Map(s.own);
      const name = a.name.trim();
      if ((own.get(a.row) ?? "") === name) return s;
      if (name) own.set(a.row, name);
      else own.delete(a.row);
      return edited(s, { own });
    }
    case "role": {
      const choices = new Map(s.choices);
      for (const [frame, choice] of a.choices) {
        if (choice) choices.set(frame, choice);
        else choices.delete(frame);
      }
      return sameChoices(choices, s.choices) ? s : edited(s, { choices });
    }
    case "image": {
      const images = new Map(s.images);
      if (a.frame === a.first) images.delete(a.first);
      else images.set(a.first, a.frame);
      return edited(s, { images });
    }
    case "order": {
      const moved = a.order === null ? new Set<string>() : new Set([...s.moved, ...a.moved]);
      return edited(s, { order: a.order, moved });
    }
    case "fold": {
      const collapsed = new Set(s.collapsed);
      if (a.open) collapsed.delete(a.row);
      else collapsed.add(a.row);
      return { ...s, collapsed };
    }
    case "rect": {
      const rects = new Map(s.rects);
      if (a.rect) rects.set(a.key, { ...a.rect });
      else if (!rects.delete(a.key)) return s;
      return edited(s, { rects });
    }
    case "confirm":
      return s.confirmed.has(a.key) ? s : edited(s, { confirmed: new Set([...s.confirmed, a.key]) });
    case "remove":
      return s.removed.has(a.key) ? s : edited(s, { removed: new Set([...s.removed, a.key]) });
    case "add": {
      const id = s.added.reduce((m, p) => Math.max(m, p.id), 0) + 1;
      return edited(s, { added: [...s.added, { ...a.place, rect: { ...a.place.rect }, id }] });
    }
    case "addedRect":
      return edited(s, { added: s.added.map((p) => (p.id === a.id ? { ...p, rect: { ...a.rect } } : p)) });
    case "drop":
      return edited(s, { added: s.added.filter((p) => p.id !== a.id) });
    case "final":
      return JSON.stringify(s.final) === JSON.stringify(a.final) ? s : edited(s, { final: a.final });
    case "part": {
      if (JSON.stringify(s.parts.get(a.part) ?? null) === JSON.stringify(a.choice)) return s;
      const parts = new Map(s.parts);
      if (a.choice) parts.set(a.part, a.choice);
      else parts.delete(a.part);
      return edited(s, { parts });
    }
    case "dpr":
      return s.dpr === a.dpr ? s : edited(s, { dpr: a.dpr });
    case "stage":
      return s.stage === a.stage ? s : edited(s, { stage: a.stage });
    case "fragment": {
      const choices = new Map(s.choices);
      if (a.choice) choices.set(a.frame, a.choice);
      else choices.delete(a.frame);
      const owner = `element:${a.frame}`;
      const dx = a.to.x - a.from.x;
      const dy = a.to.y - a.from.y;
      const moved = a.to.w === a.from.w && a.to.h === a.from.h && (dx || dy);
      const within = (r: Rect) => r.x >= a.from.x && r.y >= a.from.y && r.x + r.w <= a.from.x + a.from.w
        && r.y + r.h <= a.from.y + a.from.h;
      const added = moved
        ? s.added.map((x) => (x.owner === owner && within(x.rect)
          ? { ...x, rect: { ...x.rect, x: x.rect.x + dx, y: x.rect.y + dy } } : x))
        : s.added;
      if (sameChoices(choices, s.choices) && added === s.added) return s;
      return edited(s, { choices, added });
    }
    case "cut": {
      if (s.uncut.has(a.frame) !== a.cut) return s;
      const uncut = new Set(s.uncut);
      if (a.cut) uncut.delete(a.frame);
      else uncut.add(a.frame);
      return edited(s, { uncut });
    }
    case "area": {
      const was = s.areas.get(a.start);
      const r = a.rect;
      if (r ? was && was.x === r.x && was.y === r.y && was.w === r.w && was.h === r.h : !was) return s;
      const areas = new Map(s.areas);
      if (r) areas.set(a.start, r);
      else areas.delete(a.start);
      return edited(s, { areas });
    }
    case "stitch": {
      const areas = new Map(s.areas);
      if (a.rect) areas.set(a.start, a.rect);
      else areas.delete(a.start);
      const stitches = new Map(s.stitches);
      if (a.edit) stitches.set(a.start, a.edit);
      else stitches.delete(a.start);
      if (sameChoices(areas, s.areas) && sameChoices(stitches, s.stitches)) return s;
      return edited(s, { areas, stitches });
    }
    case "undo": {
      const last = s.undo[s.undo.length - 1];
      if (!last) return s;
      return { ...s, ...last, undo: s.undo.slice(0, -1) };
    }
  }
}

/**
 * The stable key of a plan row: `scene:3` — `scene@6` by the frame that starts the scene; any other row as it is.
 *
 * @param roles - The roles the row key is of.
 * @param row - The plan key.
 * @returns The stable key.
 */
export function stableOf(roles: Roles, row: string): string {
  if (!row.startsWith("scene:")) return row;
  const s = roles.scenes[Number(row.slice(6))];
  return s ? `scene@${s.first}` : row;
}

/**
 * The plan row of a stable key: `scene@6` — `scene:3`; a scene that is gone (its frame took another role) gives the
 * row of its frame.
 *
 * @param roles - The roles.
 * @param key - The stable key.
 * @returns The plan key.
 */
export function rowOf(roles: Roles, key: string): string {
  if (!key.startsWith("scene@")) return key;
  const first = Number(key.slice(6));
  const s = roles.scenes.find((x) => x.first === first);
  if (s) return `scene:${s.index}`;
  const r = roles.roles.get(first);
  if (r?.kind === "fragment") return `element:${first}`;
  if (r?.kind === "scroll") return `series:${r.series}`;
  return `frame:${first}`;
}

/** The stable key of the scene a scene key names. */
export const sceneStable = (key: SceneKey) => (key.kind === "new" ? `scene@${key.first}` : `existing:${key.key}`);

/** The row a frame stands in: its scene, its element, or the row of the frame itself (a candidate, a skipped frame). */
export function frameRow(roles: Roles, frame: number): string {
  const r = roles.roles.get(frame);
  if (!r) return `frame:${frame}`;
  if (r.kind === "scene") return `scene@${roles.scenes[r.index].first}`;
  if (r.kind === "fragment") {
    // A candidate of an element stands in the element row while its frame gives the image (card 19.60).
    if (r.element === undefined) return `element:${frame}`;
    const el = roles.elements.find((e) => e.first === r.element);
    return el?.image === frame ? `element:${r.element}` : `frame:${frame}`;
  }
  if (r.kind === "scroll") return `series:${r.series}`;
  const sc = r.kind === "candidate" && r.scene.kind === "new" ? roles.scenes[r.scene.index] : null;
  if (sc && sc.image === frame) return `scene@${sc.first}`;
  return `frame:${frame}`;
}

/** Whether a stable key is an element row: it stands under a scene. */
const isElementKey = (k: string) => k.startsWith("element:") || k.startsWith("series:");

/**
 * The scene an element row stands under, by stable key: a fragment under the scene it lies over, a wheel series under
 * the scene of the frame it starts on; null for one of an existing scene or of no scene.
 *
 * @param roles - The roles.
 * @param key - The stable key of the element row.
 * @returns The stable key of the scene, or null.
 */
export function ownerOf(roles: Roles, key: string): string | null {
  let ref: FrameRole | undefined;
  if (key.startsWith("element:")) {
    ref = roles.roles.get(Number(key.slice(8)));
    if (ref?.kind === "fragment" && ref.scene.kind === "new") return `scene@${roles.scenes[ref.scene.index].first}`;
    return null;
  }
  if (key.startsWith("series:")) {
    const s = roles.series[Number(key.slice(7))];
    if (!s) return null;
    const row = frameRow(roles, s.start);
    return row.startsWith("scene@") ? row : null;
  }
  return null;
}

/**
 * Whether a plan row is a candidate of a scene of the recording or of an element: it stands under its scene or element,
 * not in the order.
 */
function isCandidateRow(roles: Roles, row: string): boolean {
  if (!row.startsWith("frame:")) return false;
  const r = roles.roles.get(Number(row.slice(6)));
  return (r?.kind === "candidate" && r.scene.kind === "new") || (r?.kind === "fragment" && r.element !== undefined);
}

/** The rows of the candidates of an element, by its row: `element:5` — `frame:6`, `frame:7` (card 19.60). */
function elementCandidates(roles: Roles, row: string): string[] {
  if (!row.startsWith("element:")) return [];
  const el = roles.elements.find((e) => e.first === Number(row.slice(8)));
  return el ? el.frames.filter((f) => f !== el.first).map((f) => `frame:${f}`) : [];
}

/** A block of the list: a top row with the elements under it. */
export interface Block {
  top: string;
  elements: string[];
}

/**
 * The blocks of the list in the author's order (stable keys): the order kept where its rows are still there, the rows
 * it does not know at their place in the pass, every element under its scene.
 *
 * @param m - The model.
 * @param order - The author's order, or null.
 * @returns The blocks.
 */
export function blocksOf(m: ImportModel, order: readonly string[] | null): Block[] {
  const { roles, passage } = m.analysis;
  const pass = defaultRows(passage, roles).filter((r) => !isCandidateRow(roles, r)).map((r) => stableOf(roles, r));
  const items = reconcile(order, pass);
  const owner = new Map(items.filter(isElementKey).map((k) => [k, ownerOf(roles, k)]));
  const tops = items.filter((k) => !isElementKey(k) || owner.get(k) === null || !items.includes(owner.get(k)!));
  return tops.map((top) => ({
    top,
    elements: isElementKey(top) ? [] : items.filter((k) => isElementKey(k) && owner.get(k) === top),
  }));
}

/**
 * Merge an order with the rows there are: the order where its keys still exist, a new key right after the key before
 * it in the pass.
 *
 * @param order - The author's order, or null.
 * @param pass - The keys in the order of the pass.
 * @returns The keys.
 */
export function reconcile(order: readonly string[] | null, pass: readonly string[]): string[] {
  if (!order) return [...pass];
  const there = new Set(pass);
  const out = order.filter((k, i) => there.has(k) && order.indexOf(k) === i);
  for (let i = 0; i < pass.length; i++) {
    const k = pass[i];
    if (out.includes(k)) continue;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const p = out.indexOf(pass[j]);
      if (p >= 0) { at = p + 1; break; }
    }
    out.splice(at, 0, k);
  }
  return out;
}

/** The order of the blocks as one list of stable keys: each top, then its elements. */
export const flatOrder = (blocks: readonly Block[]) => blocks.flatMap((b) => [b.top, ...b.elements]);

/**
 * The rows of the plan in the author's order: each block, then the candidates of its scene.
 *
 * @param m - The model.
 * @param s - The session.
 * @returns The plan keys.
 */
export function planRows(m: ImportModel, s: Pick<ImportSession, "order">): string[] {
  const { roles, passage } = m.analysis;
  const pass = defaultRows(passage, roles);
  if (!s.order) return pass;
  const candidates = pass.filter((r) => isCandidateRow(roles, r));
  const rows: string[] = [];
  for (const b of blocksOf(m, s.order)) {
    const top = rowOf(roles, b.top);
    rows.push(top, ...elementCandidates(roles, top));
    for (const k of b.elements) {
      const row = rowOf(roles, k);
      rows.push(row, ...elementCandidates(roles, row));
    }
    if (top.startsWith("scene:")) {
      const index = Number(top.slice(6));
      rows.push(...candidates.filter((r) => {
        const role = roles.roles.get(Number(r.slice(6)));
        return role?.kind === "candidate" && role.scene.kind === "new" && role.scene.index === index;
      }));
    }
  }
  return rows;
}

/**
 * The plan of the window for the session.
 *
 * @param m - The model.
 * @param s - The session.
 * @returns The plan.
 */
export function planOf(
  m: ImportModel,
  s: Pick<ImportSession, "own" | "order">
    & Partial<Pick<ImportSession, "rects" | "removed" | "added" | "final" | "parts">>,
): ImportPlan {
  const { rec, passage, roles, actions, dpr } = m.analysis;
  const own = new Map<string, string>();
  for (const [k, v] of s.own) own.set(rowOf(roles, k), v);
  const rows = s.order ? planRows(m, s) : undefined;
  const zoneOf = (key: string) => (key.startsWith("zone@") ? zoneByKey(m, key) : null);
  const removedZones = new Set([...(s.removed ?? [])].map(zoneOf).filter((z): z is number => z !== null));
  const zoneRects = new Map<number, Rect>();
  for (const [k, r] of s.rects ?? []) {
    const z = zoneOf(k);
    if (z !== null) zoneRects.set(z, r);
  }
  const added = (s.added ?? []).map((p) => ({ kind: p.kind, row: rowOf(roles, p.owner) }));
  const finalMark = s.final ? finalMarkOf(m, s.final) : null;
  return buildPlan({
    rec, passage, roles, actions, names: m.names, dpr, own, rows, removedZones, zoneRects, added, finalMark,
    existing: m.target?.scenario, devices: m.target ? undefined : m.devices, parts: s.parts,
  });
}

/** The key of a draft zone: `zone@` and its first click. */
export const zoneKey = (m: ImportModel, zone: number) =>
  `zone@${m.analysis.actions.zones[zone].clicks[0]?.event ?? -1}`;

/** The key of a draft field: `field@` and its text series. */
export const fieldKey = (m: ImportModel, field: number) => `field@${m.analysis.actions.fields[field].event}`;

/** The draft zone of a key, or null when the analysis has it no more. */
export function zoneByKey(m: ImportModel, key: string): number | null {
  const e = Number(key.slice(5));
  const z = m.analysis.actions.zones.find((x) => x.clicks[0]?.event === e);
  return z ? z.index : null;
}

/** The draft field of a key, or null. */
export function fieldByKey(m: ImportModel, key: string): number | null {
  const e = Number(key.slice(6));
  const f = m.analysis.actions.fields.find((x) => x.event === e);
  return f ? f.index : null;
}

/** The mark of the plan for the author's final, or null when its scene is gone. */
export function finalMarkOf(m: ImportModel, f: FinalChoice): FinalMark | null {
  if (f.kind === "visit") return { kind: "visit", visit: f.visit };
  const sc = m.analysis.roles.scenes.find((x) => x.first === f.first);
  return sc ? { kind: "scene", index: sc.index } : null;
}

/** The name of a scene or an element: the author's or the template, by stable key. */
export function nameOfKey(m: ImportModel, s: Pick<ImportSession, "own">, key: string): string {
  if (key.startsWith("scene@")) return nameOrTemplate(s.own.get(key), m.names.name("scene", key.slice(6)));
  return nameOrTemplate(s.own.get(key), m.names.name("element", key));
}

/** The edits of the session by kind (card 19.12). */
export interface SessionEdits {
  sceneNames: { row: string; name: string }[];
  elementNames: { row: string; name: string }[];
  /** Frames whose role the author chose. */
  roles: number[];
  /** Scenes whose frame the author changed. */
  images: number[];
  /** Whether the author changed the order of the rows. */
  order: boolean;
  /** Draft zones fitted or confirmed, places of draft fields fitted or confirmed. */
  zoneRects: number;
  fieldRects: number;
  /** Draft zones deleted. */
  removed: number;
  /** Zones and places of fields drawn. */
  addedZones: number;
  addedFields: number;
  /** Whether the author marked the final. */
  final: boolean;
  /** Parts whose device the author chose. */
  parts: number;
  /** Whether the author set the scale, the stage of new scenes. */
  dpr: boolean;
  stage: boolean;
  /** Fragments whose cut is cancelled. */
  uncut: number;
  /** Wheel series whose scrolled area the author set. */
  areas: number;
  /** Wheel series the author stitched in the stitching window. */
  stitches: number;
}

/**
 * The edits of the session: what closing the window would lose.
 *
 * @param s - The session.
 * @returns The edits by kind.
 */
export function sessionEdits(s: SessionEditsState): SessionEdits {
  const sceneNames: SessionEdits["sceneNames"] = [];
  const elementNames: SessionEdits["elementNames"] = [];
  for (const [row, name] of s.own) (isElementKey(row) ? elementNames : sceneNames).push({ row, name });
  const fitted = new Set([...s.rects.keys(), ...s.confirmed].filter((k) => !s.removed.has(k)));
  return {
    sceneNames, elementNames, roles: [...s.choices.keys()], images: [...s.images.keys()], order: s.order !== null,
    zoneRects: [...fitted].filter((k) => k.startsWith("zone@")).length,
    fieldRects: [...fitted].filter((k) => k.startsWith("field@")).length,
    removed: s.removed.size,
    addedZones: s.added.filter((p) => p.kind === "zone").length,
    addedFields: s.added.filter((p) => p.kind === "field").length,
    final: s.final !== null,
    parts: s.parts.size,
    dpr: s.dpr !== null,
    stage: s.stage !== null,
    uncut: s.uncut.size,
    areas: s.areas.size,
    stitches: s.stitches.size,
  };
}

/** How many edits there are. */
const editCount = (e: SessionEdits) =>
  e.sceneNames.length + e.elementNames.length + e.roles.length + e.images.length + (e.order ? 1 : 0)
  + e.zoneRects + e.fieldRects + e.removed + e.addedZones + e.addedFields + (e.final ? 1 : 0)
  + e.parts + (e.dpr ? 1 : 0) + (e.stage ? 1 : 0) + e.uncut + e.areas + e.stitches;

/** Whether the session has edits. */
export const hasEdits = (e: SessionEdits) => editCount(e) > 0;

/**
 * The text of the question before closing (card 19.12): one edit named directly — «название сцены «Карточка
 * входящего документа»», several by kind and count — «названия сцен 2, роли кадров 1».
 *
 * @param e - The edits.
 * @returns «Правки в окне пропадут: …».
 */
export function closeText(e: SessionEdits): string {
  if (editCount(e) === 1) {
    const one = e.sceneNames[0] ? `название сцены «${e.sceneNames[0].name}»`
      : e.elementNames[0] ? `название элемента «${e.elementNames[0].name}»`
        : e.roles.length ? `роль кадра ${e.roles[0]}`
          : e.images.length ? `кадр сцены кадра ${e.images[0]}`
            : e.order ? "порядок строк"
              : e.zoneRects ? "рамка зоны"
                : e.fieldRects ? "место поля"
                  : e.removed ? "удалённая заготовка зоны"
                    : e.addedZones ? "добавленная зона"
                      : e.addedFields ? "добавленное поле"
                        : e.final ? "финал"
                          : e.parts ? "устройство части"
                            : e.dpr ? "масштаб экрана"
                              : e.stage ? "этап новых сцен"
                                : e.uncut ? "отменённая вырезка фрагмента"
                                  : e.areas ? "прокручиваемая область" : "склейка серии";
    return `Правки в окне пропадут: ${one}.`;
  }
  // Several edits are counted as the summary counts: «названия сцен 2», the word of many whatever the count.
  const parts: string[] = [];
  const add = (n: number, words: string) => { if (n) parts.push(`${words} ${n}`); };
  add(e.sceneNames.length, "названия сцен");
  add(e.elementNames.length, "названия элементов");
  add(e.roles.length, "роли кадров");
  add(e.images.length, "кадры сцен");
  if (e.order) parts.push("порядок строк");
  add(e.zoneRects, "рамки зон");
  add(e.fieldRects, "места полей");
  add(e.removed, "удалённые заготовки зон");
  add(e.addedZones, "добавленные зоны");
  add(e.addedFields, "добавленные поля");
  if (e.final) parts.push("финал");
  add(e.parts, "устройства частей");
  if (e.dpr) parts.push("масштаб экрана");
  if (e.stage) parts.push("этап новых сцен");
  add(e.uncut, "отменённые вырезки фрагментов");
  add(e.areas, "прокручиваемые области");
  add(e.stitches, "склейки серий");
  return `Правки в окне пропадут: ${parts.join(", ")}.`;
}

/**
 * The roles with the frames the author used in scenes and elements, without a new analysis: «Использовать в сцене»
 * and «Использовать в элементе» change no role, only the frame the image is taken from (cards 19.22, 19.60).
 *
 * @param roles - The roles.
 * @param images - The frame used in a scene, by the frame that starts it; in an element, by its first frame.
 * @returns The roles with those images.
 */
export function withImages(roles: Roles, images: ReadonlyMap<number, number>): Roles {
  if (!images.size) return roles;
  const pick = <T extends { first: number; frames: number[]; image: number }>(x: T): T => {
    const want = images.get(x.first);
    return want !== undefined && x.frames.includes(want) && want !== x.image ? { ...x, image: want } : x;
  };
  return { ...roles, scenes: roles.scenes.map(pick), elements: roles.elements.map(pick) };
}

/** Whether two maps of choices name the same roles; also two maps of scrolled areas (task Р25). */
export function sameChoices<T = RoleChoice>(a: ReadonlyMap<number, T>, b: ReadonlyMap<number, T>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (JSON.stringify(b.get(k)) !== JSON.stringify(v)) return false;
  return true;
}

/**
 * Move the selected rows one place up or down (Alt+↑↓, «Выше», «Ниже»; cards 19.26, 19.40, 19.41): a top row moves
 * with its block among the blocks, an element among the elements of its scene; the selected keep their order.
 *
 * @param m - The model.
 * @param s - The session.
 * @param keys - The selected stable keys.
 * @param delta - −1 up, +1 down.
 * @returns The new order and the moved keys, or null when nothing can move.
 */
export function moveRows(
  m: ImportModel,
  s: Pick<ImportSession, "order">,
  keys: readonly string[],
  delta: -1 | 1,
): { order: string[]; moved: string[] } | null {
  const blocks = blocksOf(m, s.order).map((b) => ({ ...b, elements: [...b.elements] }));
  const sel = new Set(keys);
  let any = false;
  const shift = <T>(list: T[], picked: (x: T) => boolean) => {
    const idx = list.map((x, i) => (picked(x) ? i : -1)).filter((i) => i >= 0);
    const walk = delta < 0 ? idx : [...idx].reverse();
    for (const i of walk) {
      const j = i + delta;
      if (j < 0 || j >= list.length || picked(list[j])) continue;
      [list[i], list[j]] = [list[j], list[i]];
      any = true;
    }
  };
  shift(blocks, (b) => sel.has(b.top));
  for (const b of blocks) shift(b.elements, (k) => sel.has(k));
  if (!any) return null;
  const moved = keys.filter((k) => !k.startsWith("frame:") || blocks.some((b) => b.top === k));
  return { order: flatOrder(blocks), moved };
}

/**
 * Put the dragged rows before or after a row (cards 19.40, 19.41): blocks among blocks, elements among the elements
 * of their scene.
 *
 * @param m - The model.
 * @param s - The session.
 * @param keys - The dragged stable keys.
 * @param target - The row of the drop.
 * @param after - After the target, not before it.
 * @returns The new order and the moved keys, or null when the drop does not fit.
 */
export function dropRows(
  m: ImportModel,
  s: Pick<ImportSession, "order">,
  keys: readonly string[],
  target: string,
  after: boolean,
): { order: string[]; moved: string[] } | null {
  const blocks = blocksOf(m, s.order).map((b) => ({ ...b, elements: [...b.elements] }));
  const sel = new Set(keys);
  if (sel.has(target)) return null;
  const tops = blocks.filter((b) => sel.has(b.top));
  const elements = keys.filter((k) => blocks.some((b) => b.elements.includes(k)));
  if (tops.length && elements.length) return null;
  if (tops.length) {
    const host = blocks.find((b) => b.top === target || b.elements.includes(target));
    if (!host || sel.has(host.top)) return null;
    const rest = blocks.filter((b) => !sel.has(b.top));
    const at = rest.indexOf(host) + (after || host.top !== target ? 1 : 0);
    rest.splice(at, 0, ...tops);
    return { order: flatOrder(rest), moved: tops.map((b) => b.top) };
  }
  const home = blocks.find((b) => elements.every((k) => b.elements.includes(k)));
  if (!home || !home.elements.includes(target) && home.top !== target) return null;
  const rest = home.elements.filter((k) => !sel.has(k));
  const at = home.top === target ? 0 : rest.indexOf(target) + (after ? 1 : 0);
  rest.splice(at, 0, ...elements);
  home.elements = rest;
  return { order: flatOrder(blocks), moved: elements };
}
