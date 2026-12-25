/**
 * @module features/sim-editor/recording/actions
 * @description Drafts of the actions of a recording, plan of the recording import, stage И1, task Р7 (decisions 5, 8,
 * 13, 15; cards 19.9–19.18). Works on the pass (`./visits`), the roles (`./roles`) and the pixels of the frames.
 *
 * - **Zone of a click** (decisions 5 and 15). Around the point a closed boundary of a change of colour is searched —
 *   the background of a button inside its border — no larger than three typical buttons a side; found, the zone takes
 *   it, else a frame of a typical button, 80 × 28 CSS px times the DPR, centred on the point. Clicks of one owner whose
 *   frames overlap by more than half of the smaller are one zone; every click stays its own step of the route. A double
 *   click is `dblclick`, a right one `rightclick`; a click outside the target gives no zone and goes to the report, as
 *   a click with the middle button, which the format does not know.
 * - **Outcome** of a click or a key — by the visit it led to (decision 8): another scene — a transition; a fragment
 *   over this scene — «Показать» it; leaving a fragment for its scene — «Скрыть» it; nothing — no reaction. A key
 *   without an outcome gives no key draft: «ArrowDown × 3 на «Сцене N»…», «Tab × N на сцене…» in the report. A key
 *   pressed on a fragment is a key of the scene with the condition that the fragment is visible.
 * - **Field place of a text series** (decision 13): the region that changed between the frame before the first
 *   character and the frame before the next action, brought to the field's edges by the same boundary search. A click
 *   right before the series, inside the region or no farther than 16 px from it, is the focus: it gives no zone and
 *   picks the region. No click, or a click away from every region — the largest region that kept its background (a
 *   button the text enabled changes its fill, typing does not), or the nearest to the click; such a click stays a zone
 *   draft (card 19.18). With `--text` the typed string is the right value.
 * - **Autocompletion** (decision 13, card 19.11): a region that appeared after the series outside the field place and
 *   is gone after the next click or key; a click into it chooses a value — no zone, a report line.
 *
 * - **A zone of the scenario** (decision 6, card 19.42): on an import into a scenario a click on a scene of it whose
 *   frame overlaps a zone of that scene by more than half is that zone — no new zone, only a milestone; the draft
 *   carries the zone and its frame. Text typed into a place of a text field of such a scene is that field (Р20). On a
 *   fragment that is a hidden element of the scenario, a zone of that element (task Р23).
 *
 * - **Tab order** (task Р30): the presses of Tab that only moved the focus ring are matched to the places found here
 *   (`./focus-walk`); the walk is part of the drafts, so a new analysis after a change of roles walks again.
 *
 * - **A candidate of an element** (card 19.60): a frame whose window was already open is the element — its clicks,
 *   keys and typing go to the element of its first frame; a click on it that leaves the window open shows nothing, a
 *   key that only changed the inside of the window has no outcome.
 *
 * Rectangles are in pixels of the frame, also for owners that are fragments: stage И3 moves them to the fragment.
 */
import {
  CELL,
  cellRegions,
  changedMask,
  difference,
  fingerprint,
  type Fingerprint,
  type Pixels,
  type Rect,
} from "./compare";
import { elementOf, type ExistingScene, type FrameRole, type Roles, type SceneRef, type ScenarioField,
  type ScenarioZone } from "./roles";
import { walkFocus, type FocusWalk } from "./focus-walk";
import type { RecClick, RecKey, RecText, Recording } from "./schema";
import type { Passage, Visit } from "./visits";

/** A typical button, CSS px (decision 5). */
export const BUTTON = { w: 80, h: 28 } as const;

/** The height a letter of ordinary text stays below, CSS px: a fill that low on an open background is no button. */
const GLYPH_H = 20;

/** How many typical buttons a found zone may span a side (decision 15). */
const MAX_BUTTONS = 3;

/** How far a click may be from a changed region and still be the focus of the field, px (card 19.18). */
export const FOCUS_REACH = 16;

/** A channel may differ from the seed by this and still be the same background, levels. */
const FILL_TOLERANCE = 24;

/** The least side of a zone or a field place, px (card 19.13). */
const MIN_SIDE = 8;

/** Who a zone or a field belongs to: a scene, or a fragment over it (by the id of the fragment's frame). */
export interface Owner {
  scene: SceneRef;
  /** The frame whose role is the fragment, when the action is inside the fragment's frame. */
  fragment: number | null;
}

/** What an action led to. */
export type Outcome =
  | { kind: "goto"; scene: SceneRef }
  | { kind: "show"; fragment: number }
  | { kind: "hide"; fragment: number }
  | { kind: "none" };

/** One click of a zone. */
export interface ZoneClick {
  /** The index in `events`. */
  event: number;
  /** The visit it was made in. */
  visit: number;
  action: "click" | "dblclick" | "rightclick";
  outcome: Outcome;
}

/** A zone draft. */
export interface ZoneDraft {
  index: number;
  owner: Owner;
  rect: Rect;
  /** `image` — the boundary around the point; `button` — the typical button around it. */
  found: "image" | "button";
  clicks: ZoneClick[];
  /** The zone of the scenario the clicks fell on (decision 6): no new zone is made; null — a zone of the import. */
  scenario: ScenarioZone | null;
}

/** A key draft. */
export interface KeyDraft {
  index: number;
  event: number;
  visit: number;
  keys: string;
  /** The scene the key belongs to; `visible` — the fragment that must be shown for it. */
  scene: SceneRef;
  visible: number | null;
  outcome: Exclude<Outcome, { kind: "none" }>;
}

/** A field place draft. */
export interface FieldDraft {
  index: number;
  owner: Owner;
  rect: Rect;
  /** `click` — found around the focus click; `frame` — over the whole frame. */
  source: "click" | "frame";
  /** The text series. */
  event: number;
  visit: number;
  /** The click that set the focus and gave no zone, if any. */
  focus: number | null;
  /** The click before the series that missed every changed region and stays a zone (card 19.18). */
  missed: number | null;
  /** How many changed regions there were to choose from. */
  choices: number;
  /** The typed string with `--text`, else null. */
  value: string | null;
  /** The autocompletion under the field, if one appeared (card 19.11). */
  suggest: Rect | null;
  /** The place of a field of the scenario the text was typed into (Р20): no new field; null — a field of the import. */
  scenario: ScenarioField | null;
}

/** A step of the pass that becomes a milestone, in the order of time. */
export type Step =
  | { kind: "zone"; zone: number; event: number }
  | { kind: "key"; key: number; event: number }
  | { kind: "field"; field: number; event: number };

/** Facts for the report. */
export type ActionNote =
  | { kind: "outside"; event: number }
  | { kind: "middle"; event: number }
  | { kind: "on-skipped"; event: number; frame: number }
  | { kind: "keys-no-place"; keys: string; count: number; scene: SceneRef; tab: boolean }
  | { kind: "text-no-place"; event: number; length: number }
  | { kind: "suggest-choice"; event: number; field: number };

/** The drafts of a recording. */
export interface Actions {
  zones: ZoneDraft[];
  keys: KeyDraft[];
  fields: FieldDraft[];
  steps: Step[];
  notes: ActionNote[];
  /**
   * Frames that only show typing, an autocompletion or a moved focus ring: they serve the field and do not go into the
   * scenario. `focus` — the frame a focus click or a Tab with no outcome opened on the same screen (card 19.9).
   */
  absorbed: Map<number, "typing" | "suggest" | "focus">;
  /** The Tab presses with no outcome matched to the places of their scenes (`./focus-walk`, task Р30). */
  focus: FocusWalk;
}

/** The input of {@link draftActions}. */
export interface ActionsInput {
  rec: Recording;
  passage: Passage;
  roles: Roles;
  /** The pixels of a frame, null when it does not decode. */
  pixels: (frame: number) => Promise<Pixels | null>;
  /** The scale of the frames; `capture.dpr` or what the author chose for a Wayland recording. */
  dpr: number;
  /** The scenes of the scenario the recording goes into, with their zones. */
  existing?: readonly ExistingScene[];
}

/**
 * Draft the zones, keys and fields of a recording.
 *
 * @param input - The description, its pass and roles, the pixels and the scale.
 * @returns The drafts, the steps of the route and the report facts.
 */
export async function draftActions(input: ActionsInput): Promise<Actions> {
  const { rec, passage, roles } = input;
  const out: Actions = {
    zones: [], keys: [], fields: [], steps: [], notes: [], absorbed: new Map(), focus: { steps: [], orders: [] },
  };
  const visitOf = new Map<number, Visit>();
  for (const v of passage.visits) for (const e of v.events) visitOf.set(e, v);
  const role = (frame: number): FrameRole | undefined => roles.roles.get(frame);

  // Fields first: they decide which clicks are a focus and which clicks choose from an autocompletion.
  const focusClicks = new Set<number>();
  const suggestClicks = new Map<number, number>();
  for (let i = 0; i < rec.events.length; i++) {
    const e = rec.events[i];
    if (e.type !== "text" || e.frame === undefined) continue;
    const v = visitOf.get(i)!;
    if (role(v.frame)?.kind === "skip") continue;
    const field = await fieldOf(input, i, e, v, out.fields.length);
    if (!field) {
      out.notes.push({ kind: "text-no-place", event: i, length: e.length });
      continue;
    }
    out.fields.push(field.draft);
    if (field.draft.focus !== null) focusClicks.add(field.draft.focus);
    if (field.suggestClick !== null) {
      suggestClicks.set(field.suggestClick, field.draft.index);
      if (field.suggestFrame !== null) out.absorbed.set(field.suggestFrame, "suggest");
    }
    for (const f of field.typing) if (!out.absorbed.has(f)) out.absorbed.set(f, "typing");
  }

  const quiet: { keys: string; scene: SceneRef; event: number }[] = [];
  for (let i = 0; i < rec.events.length; i++) {
    const e = rec.events[i];
    if (e.type !== "click" && e.type !== "key" && e.type !== "text") continue;
    const v = visitOf.get(i)!;
    const r = role(v.frame);
    if (e.type === "text") {
      const f = out.fields.find((x) => x.event === i);
      if (f) out.steps.push({ kind: "field", field: f.index, event: i });
      continue;
    }
    if (r?.kind === "skip") {
      out.notes.push({ kind: "on-skipped", event: i, frame: v.frame });
      continue;
    }
    const scene = roles.visitScene[v.index];
    if (!scene) continue;
    if (e.type === "click") {
      if (!e.inside || e.frame === undefined) {
        out.notes.push({ kind: "outside", event: i });
        continue;
      }
      if (e.button === "middle") {
        out.notes.push({ kind: "middle", event: i });
        continue;
      }
      if (focusClicks.has(i)) continue;
      const field = suggestClicks.get(i);
      if (field !== undefined) {
        out.notes.push({ kind: "suggest-choice", event: i, field });
        continue;
      }
      const zone = await zoneFor(input, out.zones, e, v, scene, r);
      zone.clicks.push({
        event: i,
        visit: v.index,
        action: e.double ? "dblclick" : e.button === "right" ? "rightclick" : "click",
        outcome: outcomeOf(passage, roles, v, i),
      });
      out.steps.push({ kind: "zone", zone: zone.index, event: i });
      continue;
    }
    // A key.
    const outcome = outcomeOf(passage, roles, v, i);
    if (outcome.kind === "none") {
      quiet.push({ keys: (e as RecKey).keys, scene, event: i });
      continue;
    }
    const k: KeyDraft = {
      index: out.keys.length,
      event: i,
      visit: v.index,
      keys: (e as RecKey).keys,
      scene,
      visible: r?.kind === "fragment" ? elementOf(v.frame, r) : null,
      outcome,
    };
    out.keys.push(k);
    out.steps.push({ kind: "key", key: k.index, event: i });
  }
  out.notes.push(...quietNotes(quiet));
  out.steps.sort((a, b) => rec.events[a.event].t - rec.events[b.event].t || a.event - b.event);
  out.focus = await walkFocus({ rec, passage, roles, actions: out, pixels: input.pixels, existing: input.existing });
  absorbFocus(out, passage);
  return out;
}

/**
 * What an action led to: the visit it caused (`cause.event`), compared with the visit it was made in.
 *
 * @param passage - The pass.
 * @param roles - The roles.
 * @param v - The visit the action was made in.
 * @param event - The index of the action.
 * @returns The outcome.
 */
export function outcomeOf(passage: Passage, roles: Roles, v: Visit, event: number): Outcome {
  const caused = passage.visits[v.index + 1];
  if (!caused || caused.cause.kind !== "action" || caused.cause.event !== event) return { kind: "none" };
  // A skipped frame was not there: the action led to the next frame of the pass (card 19.20).
  let k = caused.index;
  while (k < passage.visits.length && roles.roles.get(passage.visits[k].frame)?.kind === "skip") k++;
  if (k >= passage.visits.length) return { kind: "none" };
  const next = passage.visits[k];
  const here = roles.visitScene[v.index];
  const there = roles.visitScene[next.index];
  if (!here || !there) return { kind: "none" };
  const nextRole = roles.roles.get(next.frame);
  const hereRole = roles.roles.get(v.frame);
  if (!sameScene(here, there)) return { kind: "goto", scene: there };
  // A candidate of the element shown here is the same window: nothing is shown or hidden (card 19.60).
  const shown = hereRole?.kind === "fragment" ? elementOf(v.frame, hereRole) : null;
  const shows = nextRole?.kind === "fragment" ? elementOf(next.frame, nextRole) : null;
  if (shows !== null && shows !== shown) return { kind: "show", fragment: shows };
  if (shown !== null && shows === null) return { kind: "hide", fragment: shown };
  return { kind: "none" };
}

/** Whether two scene references name one scene. */
export function sameScene(a: SceneRef, b: SceneRef): boolean {
  if (a.kind === "new" && b.kind === "new") return a.index === b.index;
  return a.kind === "existing" && b.kind === "existing" && a.key === b.key;
}

/**
 * The zone a click goes to: an existing zone of the same owner whose frame overlaps the click's frame by more than
 * half, or a new one.
 */
async function zoneFor(
  input: ActionsInput,
  zones: ZoneDraft[],
  e: RecClick,
  v: Visit,
  scene: SceneRef,
  r: FrameRole | undefined,
): Promise<ZoneDraft> {
  const px = await input.pixels(v.frame);
  const frag = r?.kind === "fragment" && inside(r.rect, e.x, e.y) ? r : null;
  const owner: Owner = { scene, fragment: frag ? elementOf(v.frame, frag) : null };
  let found: ZoneDraft["found"] = "button";
  let rect: Rect | null = px ? boundaryAround(px, e.x, e.y, maxBox(input.dpr), GLYPH_H * input.dpr) : null;
  if (rect) found = "image";
  else rect = buttonAround(e.x, e.y, input.dpr, frameSize(input.rec, v.frame));
  if (frag) rect = intersect(rect, frag.rect) ?? rect;
  // On a layer that is a hidden element of the scenario, its zones (task Р23); on the scene, the zones of the scene.
  const pool = scene.kind === "existing" ? input.existing?.find((x) => x.key === scene.key)?.zones ?? [] : [];
  const bound = frag ? frag.layer ?? null : null;
  const own = frag && !bound ? undefined
    : pool.find((z) => (z.element ?? null) === bound && overlapShare(z.rect, rect!) > 0.5);
  if (own) {
    const known = zones.find((z) => z.scenario?.id === own.id && sameOwner(z.owner, owner));
    if (known) return known;
    const zone: ZoneDraft = { index: zones.length, owner, rect: { ...own.rect }, found, clicks: [], scenario: own };
    zones.push(zone);
    return zone;
  }
  const same = zones.find((z) => !z.scenario && sameOwner(z.owner, owner) && overlapShare(z.rect, rect!) > 0.5);
  if (same) return same;
  const zone: ZoneDraft = { index: zones.length, owner, rect, found, clicks: [], scenario: null };
  zones.push(zone);
  return zone;
}

/** Whether two owners are the same scene and the same fragment. */
function sameOwner(a: Owner, b: Owner): boolean {
  return sameScene(a.scene, b.scene) && a.fragment === b.fragment;
}

/** The size of a frame. */
function frameSize(rec: Recording, id: number): { w: number; h: number } {
  return rec.frames.find((f) => f.id === id)!.size;
}

/** The largest zone the image search may find (decision 15). */
function maxBox(dpr: number): { w: number; h: number } {
  return { w: BUTTON.w * MAX_BUTTONS * dpr, h: BUTTON.h * MAX_BUTTONS * dpr };
}

/**
 * A typical button around a point, kept inside the frame (decision 5).
 *
 * @param x - The point.
 * @param y - The point.
 * @param dpr - The scale.
 * @param size - The frame.
 * @returns The rectangle.
 */
export function buttonAround(x: number, y: number, dpr: number, size: { w: number; h: number }): Rect {
  const w = Math.min(size.w, Math.round(BUTTON.w * dpr));
  const h = Math.min(size.h, Math.round(BUTTON.h * dpr));
  return {
    x: Math.max(0, Math.min(size.w - w, Math.round(x - w / 2))),
    y: Math.max(0, Math.min(size.h - h, Math.round(y - h / 2))),
    w,
    h,
  };
}

/**
 * The closed boundary around a point (decision 15): the background the point lies on, filled while it stays within a
 * tolerance of its colour; text and icons on it are holes and do not matter. The point may lie on a letter, so the
 * colours near it are tried from the most common, and of the fills of a sensible size the largest wins: a point on a
 * bold letter of a button fills the letter first, the button around it is larger (acceptance Р33). A fill that grows
 * past the largest box is no closed boundary: the point lies on an open background, and what was found before it is
 * only ink on that background. The point may lie so deep inside a bold letter that the button's colour is not near it:
 * then the colour around the box found is filled too, and a closed larger fill of it wins. Open around, a box lower
 * than `glyph` is a letter on the page, not a button, and there is no zone. A fill
 * that covers less than {@link FILL_SHARE} of its box is the ink
 * of a letter or an icon, not a background (acceptance Р33: a tab without a border gave a zone of one letter).
 *
 * @param px - The frame.
 * @param x - The point.
 * @param y - The point.
 * @param max - The largest size the boundary may have.
 * @param glyph - The height below which a fill on an open background is a letter, px; 0 — no such check.
 * @returns The box of the fill, or null when there is no closed boundary of a sensible size.
 */
export function boundaryAround(
  px: Pixels,
  x: number,
  y: number,
  max: { w: number; h: number },
  glyph = 0,
): Rect | null {
  if (x < 0 || y < 0 || x >= px.width || y >= px.height) return null;
  let best: Rect | null = null;
  for (const seed of seedsAround(px, x, y).slice(0, SEEDS)) {
    const fill = fillBox(px, seed.start, seed.color, max);
    if (fill === "open") return null;
    const { rect, count } = fill;
    if (rect.w < MIN_SIDE || rect.h < MIN_SIDE || count < FILL_SHARE * rect.w * rect.h) continue;
    if (!best || rect.w * rect.h > best.w * best.h) best = rect;
  }
  const around = best ? ringSeed(px, best) : null;
  const outer = around ? fillBox(px, around.start, around.color, max) : "open";
  if (best && outer !== "open" && outer.rect.w * outer.rect.h > best.w * best.h
    && outer.count >= FILL_SHARE * outer.rect.w * outer.rect.h) return outer.rect;
  if (best && outer === "open" && best.h < glyph) return null;
  return best;
}

/** How many colours near the point {@link boundaryAround} tries. */
const SEEDS = 3;

/** The least share of its box a background fill covers: text on a button leaves holes, a letter is mostly holes. */
const FILL_SHARE = 0.5;

/**
 * Fill from a pixel over the pixels of one colour.
 *
 * @returns The box of the fill and how many pixels it took; `open` when it grew past the largest box.
 */
function fillBox(
  px: Pixels,
  start: number,
  color: [number, number, number],
  max: { w: number; h: number },
): { rect: Rect; count: number } | "open" {
  const fits = (p: number) => {
    const i = p * 4;
    return (
      Math.abs(px.data[i] - color[0]) <= FILL_TOLERANCE &&
      Math.abs(px.data[i + 1] - color[1]) <= FILL_TOLERANCE &&
      Math.abs(px.data[i + 2] - color[2]) <= FILL_TOLERANCE
    );
  };
  const seen = new Uint8Array(px.width * px.height);
  const stack = [start];
  seen[start] = 1;
  let x0 = px.width, y0 = px.height, x1 = -1, y1 = -1;
  let count = 0;
  while (stack.length) {
    const p = stack.pop()!;
    count++;
    const cx = p % px.width;
    const cy = (p - cx) / px.width;
    if (cx < x0) x0 = cx;
    if (cx > x1) x1 = cx;
    if (cy < y0) y0 = cy;
    if (cy > y1) y1 = cy;
    if (x1 - x0 + 1 > max.w || y1 - y0 + 1 > max.h) return "open";
    const near = [
      cx > 0 ? p - 1 : -1,
      cx < px.width - 1 ? p + 1 : -1,
      cy > 0 ? p - px.width : -1,
      cy < px.height - 1 ? p + px.width : -1,
    ];
    for (const n of near) {
      if (n >= 0 && !seen[n] && fits(n)) {
        seen[n] = 1;
        stack.push(n);
      }
    }
  }
  return { rect: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, count };
}

/** The colours within 3 px of a point, the most common first, each with its pixel nearest to the point. */
function seedsAround(px: Pixels, x: number, y: number): { start: number; color: [number, number, number] }[] {
  const counts = new Map<string, { n: number; color: [number, number, number]; start: number; dist: number }>();
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= px.width || yy >= px.height) continue;
      const p = yy * px.width + xx;
      const c: [number, number, number] = [px.data[p * 4], px.data[p * 4 + 1], px.data[p * 4 + 2]];
      const key = c.map((v) => v >> 3).join(",");
      const d = dx * dx + dy * dy;
      const entry = counts.get(key);
      if (!entry) counts.set(key, { n: 1, color: c, start: p, dist: d });
      else {
        entry.n++;
        if (d < entry.dist) Object.assign(entry, { start: p, dist: d });
      }
    }
  }
  return [...counts.values()].sort((a, b) => b.n - a.n || a.dist - b.dist);
}

/** The most common colour on the line of pixels just outside a box, with one pixel of it; null at the frame's edge. */
function ringSeed(px: Pixels, r: Rect): { start: number; color: [number, number, number] } | null {
  const x0 = r.x - 1, y0 = r.y - 1, x1 = r.x + r.w, y1 = r.y + r.h;
  if (x0 < 0 || y0 < 0 || x1 >= px.width || y1 >= px.height) return null;
  const counts = new Map<string, { n: number; start: number; color: [number, number, number] }>();
  const add = (x: number, y: number) => {
    const p = y * px.width + x;
    const c: [number, number, number] = [px.data[p * 4], px.data[p * 4 + 1], px.data[p * 4 + 2]];
    const key = c.map((v) => v >> 3).join(",");
    const e = counts.get(key);
    if (e) e.n++;
    else counts.set(key, { n: 1, start: p, color: c });
  };
  for (let x = x0; x <= x1; x++) { add(x, y0); add(x, y1); }
  for (let y = y0 + 1; y < y1; y++) { add(x0, y); add(x1, y); }
  return [...counts.values()].sort((a, b) => b.n - a.n)[0] ?? null;
}

/** Whether a point is inside a rectangle. */
function inside(r: Rect, x: number, y: number): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

/** The common part of two rectangles, or null. */
function intersect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const w = Math.min(a.x + a.w, b.x + b.w) - x;
  const h = Math.min(a.y + a.h, b.y + b.h) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}

/** The share of the smaller rectangle the common part covers. */
function overlapShare(a: Rect, b: Rect): number {
  const c = intersect(a, b);
  return c ? (c.w * c.h) / Math.min(a.w * a.h, b.w * b.h) : 0;
}

/** The distance from a point to a rectangle, 0 inside it. */
function distance(r: Rect, x: number, y: number): number {
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w - 1));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h - 1));
  return Math.hypot(dx, dy);
}

/** What {@link fieldOf} found. */
interface FieldFound {
  draft: FieldDraft;
  /** The click into the autocompletion, if any. */
  suggestClick: number | null;
  /** The frame that shows the autocompletion. */
  suggestFrame: number | null;
  /** Frames that only show the typing. */
  typing: number[];
}

/**
 * The field place of a text series (decision 13).
 *
 * @param input - The input of the drafts.
 * @param index - The index of the series in `events`.
 * @param e - The series.
 * @param v - The visit it was typed in.
 * @param fieldIndex - The index the field gets.
 * @returns The field and what it explains, or null when no place was found.
 */
async function fieldOf(
  input: ActionsInput,
  index: number,
  e: RecText,
  v: Visit,
  fieldIndex: number,
): Promise<FieldFound | null> {
  const { rec, passage } = input;
  const beforeId = e.frame!;
  const next = nextAction(rec, index, e);
  const afterId =
    next !== null
      ? (frameOfEvent(rec, next) ?? lastFrameBefore(passage, rec.events[next].t))
      : lastFrameBefore(passage, Infinity);
  if (afterId === null || afterId === beforeId) return null;
  const [before, after] = await Promise.all([input.pixels(beforeId), input.pixels(afterId)]);
  if (!before || !after || before.width !== after.width || before.height !== after.height) return null;
  const fpBefore = fingerprint(before);
  const fpAfter = fingerprint(after);
  const d = difference(fpBefore, fpAfter);
  if (d.many || !d.regions.length) return null;

  // The click right before the series, in the same visit and on the same frame.
  const prev = v.events.filter((i) => i !== index && rec.events[i].t <= e.t);
  const lastIdx = prev.length ? prev[prev.length - 1] : null;
  const last = lastIdx !== null ? rec.events[lastIdx] : null;
  const click = last && last.type === "click" && last.frame === beforeId && last.inside ? (last as RecClick) : null;
  // Or the click that only drew the focus ring of the field, and so opened this visit on the same screen (task Р29).
  const opener = prev.length ? null : focusVisitClick(input, v);

  let region: Rect;
  let source: FieldDraft["source"] = "frame";
  let focus: number | null = null;
  let missed: number | null = null;
  if (click) {
    const byDistance = [...d.regions].sort((a, b) => distance(a, click.x, click.y) - distance(b, click.x, click.y));
    region = byDistance[0];
    if (distance(region, click.x, click.y) <= FOCUS_REACH) {
      source = "click";
      focus = lastIdx;
    } else {
      missed = lastIdx;
    }
  } else {
    // Typing keeps the background of its field; a button the text enabled, or another restyle, changes its fill.
    const bySize = [...d.regions].sort((a, b) => b.w * b.h - a.w * a.h);
    region = bySize.find((r) => keepsBackground(before, after, r)) ?? bySize[0];
    const o = opener !== null ? (rec.events[opener] as RecClick) : null;
    const near = o ? d.regions.find((r) => distance(r, o.x, o.y) <= FOCUS_REACH) : undefined;
    if (o && near) {
      region = near;
      source = "click";
      focus = opener;
    }
  }

  // The empty field on the frame before the typing gives the edges: searched from the focus click, else from the
  // middle of the region. An autocompletion right under the field joins the region; the field's own edges part them.
  const maxField = { w: before.width, h: BUTTON.h * MAX_BUTTONS * input.dpr };
  // Without a click the search starts on the field's own background next to the middle, not on a character: a letter
  // of the placeholder is a closed shape of its own.
  const at = focus !== null ? (rec.events[focus] as RecClick) : null;
  const from = at ? { x: at.x, y: at.y } : onBackground(before, region);
  const edge = boundaryAround(before, from.x, from.y, maxField);
  const rect = edge && intersect(edge, region) ? edge : region;

  // An autocompletion: what changed outside the field and is gone after the next action.
  let suggest: Rect | null = null;
  let suggestClick: number | null = null;
  let suggestFrame: number | null = null;
  const outside = changedMask(fpBefore, fpAfter);
  clearCells(outside, fpBefore, rect);
  const others = cellRegions(outside, fpBefore);
  if (others.length && next !== null) {
    const nextVisit = passage.visits.find((x) => x.cause.kind === "action" && x.cause.event === next);
    const later = nextVisit ? await input.pixels(nextVisit.frame) : null;
    if (later && later.width === before.width && later.height === before.height) {
      const left = changedMask(fpBefore, fingerprint(later));
      clearCells(left, fpBefore, rect);
      const gone = others.find((r) => !anyCell(left, fpBefore, r));
      if (gone) {
        suggest = gone;
        suggestFrame = afterId;
        const n = rec.events[next];
        if (n.type === "click" && inside(gone, n.x, n.y)) suggestClick = next;
      }
    }
  }

  const owner: Owner = { scene: input.roles.visitScene[v.index]!, fragment: fragmentAt(input.roles, v.frame, rect) };
  // Typed into a place of a field of the scenario: that field, as a click on its zone is that zone.
  const theirs = owner.scene.kind === "existing" && owner.fragment === null
    ? input.existing?.find((x) => x.key === (owner.scene as { key: string }).key)?.fields
      ?.find((f) => overlapShare(f.rect, rect) > 0.5) ?? null
    : null;
  const draft: FieldDraft = {
    index: fieldIndex,
    owner,
    rect: theirs ? { ...theirs.rect } : rect,
    source,
    event: index,
    visit: v.index,
    focus,
    missed,
    choices: d.regions.length,
    value: rec.capture.text && typeof e.value === "string" ? e.value : null,
    suggest,
    scenario: theirs,
  };
  // The frame that shows the typing serves the field; a frame of another screen keeps its role.
  const afterRole = input.roles.roles.get(afterId);
  const shows = afterRole?.kind === "candidate" || (afterRole?.kind === "fragment" && afterRole.element !== undefined);
  const typing = suggestFrame === afterId || !shows ? [] : [afterId];
  return { draft, suggestClick, suggestFrame, typing };
}

/**
 * Marks the frames that only moved the focus ring (card 19.9): the frame a focus click opened, and the frame a Tab with
 * no outcome opened, unless the whole screen changed after it. Such a frame is the same screen as its scene: it is no
 * candidate in the list, its visit belongs to the scene.
 *
 * @param out - The drafts, `fields` and `focus` filled; `absorbed` gets the frames.
 * @param passage - The pass.
 */
function absorbFocus(out: Actions, passage: Passage): void {
  const opened = (event: number) => passage.visits.find((v) => v.first && v.cause.kind === "action"
    && v.cause.event === event);
  const mark = (event: number | null) => {
    const v = event === null ? undefined : opened(event);
    if (v && !out.absorbed.has(v.frame)) out.absorbed.set(v.frame, "focus");
  };
  for (const f of out.fields) mark(f.focus);
  for (const s of out.focus.steps) if (s.reason !== "screen") mark(s.event);
}

/**
 * The click that opened a visit when it only changed the look of its scene: the next frame is the same scene with the
 * focus ring of the field drawn (task Р29, the stand recordings of 2026-12-25).
 *
 * @param input - The input of the drafts.
 * @param v - The visit a text series begins.
 * @returns The index of the click, or null.
 */
function focusVisitClick(input: ActionsInput, v: Visit): number | null {
  if (v.cause.kind !== "action" || v.index === 0) return null;
  const e = input.rec.events[v.cause.event];
  const was = input.passage.visits[v.index - 1];
  const here = input.roles.visitScene[v.index];
  const there = input.roles.visitScene[was.index];
  if (e.type !== "click" || !e.inside || e.button !== "left" || !here || !there || !sameScene(here, there)) return null;
  // A click that showed a window is its opener, not the focus of a field inside it.
  const shown = (frame: number) => {
    const r = input.roles.roles.get(frame);
    return r?.kind === "fragment" ? elementOf(frame, r) : null;
  };
  return shown(v.frame) === shown(was.frame) ? v.cause.event : null;
}

/** The quantized colour of a pixel, 4 bits a channel. */
function quantized(px: Pixels, x: number, y: number): number {
  const i = (y * px.width + x) * 4;
  return ((px.data[i] >> 4) << 8) | ((px.data[i + 1] >> 4) << 4) | (px.data[i + 2] >> 4);
}

/**
 * The point a field's edges are searched from without a click: the pixel of the most common colour of the region
 * nearest to its middle along its middle line, else the middle.
 *
 * @param px - The frame before the typing.
 * @param r - The changed region.
 * @returns The point.
 */
export function onBackground(px: Pixels, r: Rect): { x: number; y: number } {
  const c = centre(r);
  const bg = dominant(px, r);
  for (let dx = 0; dx <= r.w / 2; dx++) {
    for (const x of [c.x - dx, c.x + dx]) {
      if (x >= 0 && x < px.width && quantized(px, x, c.y) === bg) return { x, y: c.y };
    }
  }
  return c;
}

/** The most common colour of a rectangle of a frame, 4 bits a channel, every other pixel. */
function dominant(px: Pixels, r: Rect): number {
  const count = new Map<number, number>();
  let best = -1;
  let most = 0;
  for (let y = r.y; y < Math.min(px.height, r.y + r.h); y += 2) {
    for (let x = r.x; x < Math.min(px.width, r.x + r.w); x += 2) {
      const c = quantized(px, x, y);
      const n = (count.get(c) ?? 0) + 1;
      count.set(c, n);
      if (n > most) {
        most = n;
        best = c;
      }
    }
  }
  return best;
}

/**
 * Whether a changed region kept its background: typed characters change the glyphs over the field's own colour, while
 * a button the text enabled (or any restyle) changes its fill.
 *
 * @param before - The frame before the typing.
 * @param after - The frame after it.
 * @param r - The changed region.
 * @returns True when its most common colour stayed the same.
 */
export function keepsBackground(before: Pixels, after: Pixels, r: Rect): boolean {
  return dominant(before, r) === dominant(after, r);
}

/** The fragment of a frame when a rectangle lies inside its frame. */
function fragmentAt(roles: Roles, frame: number, rect: Rect): number | null {
  const r = roles.roles.get(frame);
  return r?.kind === "fragment" && contains(r.rect, rect) ? elementOf(frame, r) : null;
}

/** The first click or key after a text series. */
function nextAction(rec: Recording, index: number, e: RecText): number | null {
  let best: number | null = null;
  rec.events.forEach((x, i) => {
    if (i === index || (x.type !== "click" && x.type !== "key") || x.t < e.t) return;
    if (best === null || x.t < rec.events[best].t) best = i;
  });
  return best;
}

/** The frame an event names. */
function frameOfEvent(rec: Recording, i: number): number | null {
  const e = rec.events[i];
  return "frame" in e && typeof e.frame === "number" ? e.frame : null;
}

/** The frame of the last visit that began before a time. */
function lastFrameBefore(passage: Passage, t: number): number | null {
  let id: number | null = null;
  for (const v of passage.visits) if (v.t < t) id = v.frame;
  return id;
}

/** The middle of a rectangle. */
function centre(r: Rect): { x: number; y: number } {
  return { x: Math.round(r.x + r.w / 2), y: Math.round(r.y + r.h / 2) };
}

/** The range of cells of a fingerprint a rectangle touches. */
function cellRange(f: Fingerprint, r: Rect): { c0: number; c1: number; r0: number; r1: number } {
  return {
    c0: Math.max(0, Math.floor(r.x / CELL)),
    c1: Math.min(f.cols - 1, Math.floor((r.x + r.w - 1) / CELL)),
    r0: Math.max(0, Math.floor(r.y / CELL)),
    r1: Math.min(f.rows - 1, Math.floor((r.y + r.h - 1) / CELL)),
  };
}

/** Unmark the cells a rectangle touches. */
function clearCells(mask: Uint8Array, f: Fingerprint, r: Rect): void {
  const { c0, c1, r0, r1 } = cellRange(f, r);
  for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) mask[y * f.cols + x] = 0;
}

/** Whether any cell a rectangle touches is marked. */
function anyCell(mask: Uint8Array, f: Fingerprint, r: Rect): boolean {
  const { c0, c1, r0, r1 } = cellRange(f, r);
  for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) if (mask[y * f.cols + x]) return true;
  return false;
}

/** A rectangle grown by a margin on every side. */
function grow(r: Rect, m: number): Rect {
  return { x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m };
}

/** Whether a rectangle holds another. */
function contains(outer: Rect, r: Rect): boolean {
  return r.x >= outer.x && r.y >= outer.y && r.x + r.w <= outer.x + outer.w && r.y + r.h <= outer.y + outer.h;
}

/**
 * The report lines of keys that changed nothing: runs of one key on one scene counted together (card 19.10).
 *
 * @param quiet - The keys, in order.
 * @returns The notes.
 */
function quietNotes(quiet: { keys: string; scene: SceneRef; event: number }[]): ActionNote[] {
  const out: ActionNote[] = [];
  for (const q of quiet) {
    const tab = q.keys === "Tab" || q.keys === "Shift+Tab";
    const key = tab ? "Tab" : q.keys;
    const last = out[out.length - 1];
    if (last && last.kind === "keys-no-place" && last.keys === key && sameScene(last.scene, q.scene)) last.count++;
    else out.push({ kind: "keys-no-place", keys: key, count: 1, scene: q.scene, tab });
  }
  return out;
}
