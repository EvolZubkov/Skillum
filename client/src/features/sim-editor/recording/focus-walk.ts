/**
 * @module features/sim-editor/recording/focus-walk
 * @description The Tab order of a recording, plan of the recording import, stage И5, task Р29 (decision 8). Works on
 * the pass (`./visits`), the roles (`./roles`), the drafts of the actions (`./actions`) and the pixels of the frames.
 *
 * - **No focus ring is recognised.** A Tab that changed nothing but the look of its scene moves the focus from one
 *   place to another: the frames before and after it differ where the ring left and where it came. The places of the
 *   scene are known already — the zone and field drafts of the import and, on an import into a scenario, the zones
 *   and text fields of its scene — so a Tab is matched to them: a place at least half of which lies in a changed
 *   region is touched; the touched place that is not the focus before the press is where the focus went.
 * - **The focus before a press** is what the pass says: the field typed into, the zone clicked, the place the Tab
 *   before it reached. Another scene forgets it; a press whose target is not found forgets it too.
 * - **A press is not found** when the frame after it is the same (`unchanged`), when almost the whole frame changed
 *   (`screen`: a scroll, a list that opened), when no known place was touched (`unknown`: the ring went to a place the
 *   import has no draft for, the changed region is kept) or when more than one was (`ambiguous`).
 * - **The order of a scene** is built from its presses: the focus before the first one, then every place reached, a
 *   Tab putting it after the place it left, Shift+Tab before. A press that is not found breaks the chain: the next one
 *   starts from nothing and appends what it reaches.
 *
 * Only presses with no outcome walk: a Tab that led to another scene or showed a window is a key draft
 * (`./actions`, decision 8).
 */
import { difference, fingerprint, type Pixels, type Rect } from "./compare";
import type { Actions } from "./actions";
import type { ExistingScene, Roles, SceneRef } from "./roles";
import type { RecKey, Recording } from "./schema";
import type { Passage } from "./visits";

/** The share of a place that must lie in a changed region for the place to be touched by a press. */
export const TOUCH_SHARE = 0.5;

/** A place the focus can be on. */
export type FocusTarget =
  /** A zone draft, by its index in {@link Actions.zones}. */
  | { kind: "zone"; index: number }
  /** A field draft, by its index in {@link Actions.fields}. */
  | { kind: "field"; index: number }
  /** A zone of the scene of the scenario no click of the recording fell on. */
  | { kind: "scenario-zone"; id: string }
  /** A text field of the scene of the scenario nothing was typed into. */
  | { kind: "scenario-field"; id: string };

/** Why a press did or did not give a target. */
export type FocusReason = "found" | "unchanged" | "screen" | "unknown" | "ambiguous";

/** One press of Tab or Shift+Tab with no outcome. */
export interface FocusStep {
  /** The index in `events`. */
  event: number;
  /** The visit it was made in. */
  visit: number;
  scene: SceneRef;
  /** Shift+Tab. */
  back: boolean;
  /** The focus before the press, if known. */
  from: FocusTarget | null;
  /** Where it went, when found. */
  to: FocusTarget | null;
  reason: FocusReason;
  /** With `unknown`: the changed region where the focus most likely went (the one away from the focus before). */
  region: Rect | null;
}

/** The Tab order of one scene. */
export interface FocusOrder {
  scene: SceneRef;
  order: FocusTarget[];
  /** The indices in {@link FocusWalk.steps} of the presses on the scene. */
  steps: number[];
  /** How many of them gave no target. */
  missed: number;
}

/** The Tab walk of a recording. */
export interface FocusWalk {
  steps: FocusStep[];
  /** One for every scene with a press, in the order of the first press. */
  orders: FocusOrder[];
}

/** The input of {@link walkFocus}. */
export interface FocusInput {
  rec: Recording;
  passage: Passage;
  roles: Roles;
  actions: Pick<Actions, "zones" | "fields">;
  pixels: (frame: number) => Promise<Pixels | null>;
  existing?: readonly ExistingScene[];
}

/** A place of a scene with its frame. */
interface Place {
  target: FocusTarget;
  rect: Rect;
}

/**
 * Walk the Tab presses of a recording.
 *
 * @param input - The description, its pass, roles and drafts, the pixels and the scenes of the scenario.
 * @returns The presses and the order of every scene they were made on.
 */
export async function walkFocus(input: FocusInput): Promise<FocusWalk> {
  const { rec, passage, roles, actions } = input;
  const steps: FocusStep[] = [];
  let focus: { scene: SceneRef; target: FocusTarget } | null = null;
  for (const v of passage.visits) {
    const scene = roles.visitScene[v.index];
    if (!scene || (focus && !sameRef(focus.scene, scene))) focus = null;
    if (!scene) continue;
    for (const i of v.events) {
      const e = rec.events[i];
      if (e.type === "text") {
        const f = actions.fields.findIndex((x) => x.event === i);
        if (f >= 0) focus = { scene, target: { kind: "field", index: f } };
        continue;
      }
      if (e.type === "click") {
        const z = actions.zones.findIndex((x) => x.clicks.some((c) => c.event === i));
        if (z >= 0) focus = { scene, target: { kind: "zone", index: z } };
        continue;
      }
      if (e.type !== "key" || !isTab(e)) continue;
      const next = passage.visits[v.index + 1];
      const caused = next && next.cause.kind === "action" && next.cause.event === i ? next : null;
      // A Tab that led elsewhere is a key draft, not a step of the walk.
      if (caused && !sameRef(roles.visitScene[caused.index] ?? scene, scene)) continue;
      if (caused && shownOf(roles, caused.frame) !== shownOf(roles, v.frame)) continue;
      const from = focus?.target ?? null;
      const step = await stepOf(input, { event: i, visit: v.index, scene, back: e.keys === "Shift+Tab", from },
        v.frame, caused?.frame ?? null);
      steps.push(step);
      focus = step.to ? { scene, target: step.to } : null;
    }
  }
  return { steps, orders: ordersOf(steps) };
}

/** Whether a key is Tab or Shift+Tab. */
function isTab(e: RecKey): boolean {
  return e.keys === "Tab" || e.keys === "Shift+Tab";
}

/** The element a frame shows over its scene, or null. */
function shownOf(roles: Roles, frame: number): number | null {
  const r = roles.roles.get(frame);
  return r?.kind === "fragment" ? (r.element ?? frame) : null;
}

/** Whether two scene references name one scene. */
function sameRef(a: SceneRef, b: SceneRef): boolean {
  if (a.kind === "new" && b.kind === "new") return a.index === b.index;
  return a.kind === "existing" && b.kind === "existing" && a.key === b.key;
}

/**
 * Where one press moved the focus.
 *
 * @param input - The input of the walk.
 * @param base - The press, without its result.
 * @param before - The frame it was made on.
 * @param after - The frame it led to, or null when the screen stayed the same.
 * @returns The step.
 */
async function stepOf(
  input: FocusInput,
  base: Omit<FocusStep, "to" | "reason" | "region">,
  before: number,
  after: number | null,
): Promise<FocusStep> {
  const miss = (reason: FocusReason, region: Rect | null = null): FocusStep => ({ ...base, to: null, reason, region });
  if (after === null || after === before) return miss("unchanged");
  const [a, b] = await Promise.all([input.pixels(before), input.pixels(after)]);
  if (!a || !b || a.width !== b.width || a.height !== b.height) return miss("unchanged");
  const d = difference(fingerprint(a), fingerprint(b));
  if (d.many) return miss("screen");
  if (!d.regions.length) return miss("unchanged");
  const places = placesOf(input, base.scene);
  const was = base.from ? places.find((p) => sameTarget(p.target, base.from!)) ?? null : null;
  const touched = places.filter((p) => !sameTarget(p.target, base.from) && touches(d.regions, p.rect));
  if (touched.length === 1) return { ...base, to: touched[0].target, reason: "found", region: null };
  if (touched.length > 1) return miss("ambiguous");
  const away = was ? d.regions.filter((r) => share(r, was.rect) < TOUCH_SHARE) : d.regions;
  return miss("unknown", away.length === 1 ? away[0] : null);
}

/**
 * The places of a scene the focus can be on: its zone and field drafts and the zones and text fields of the
 * scenario's scene that no draft stands for.
 *
 * @param input - The input of the walk.
 * @param scene - The scene.
 * @returns The places.
 */
export function placesOf(input: Pick<FocusInput, "actions" | "existing">, scene: SceneRef): Place[] {
  const out: Place[] = [];
  const { zones, fields } = input.actions;
  zones.forEach((z, index) => {
    if (sameRef(z.owner.scene, scene)) out.push({ target: { kind: "zone", index }, rect: z.rect });
  });
  fields.forEach((f, index) => {
    if (sameRef(f.owner.scene, scene)) out.push({ target: { kind: "field", index }, rect: f.rect });
  });
  if (scene.kind !== "existing") return out;
  const theirs = input.existing?.find((x) => x.key === scene.key);
  for (const z of theirs?.zones ?? []) {
    if (!zones.some((d) => d.scenario?.id === z.id)) {
      out.push({ target: { kind: "scenario-zone", id: z.id }, rect: z.rect });
    }
  }
  for (const f of theirs?.fields ?? []) {
    if (!fields.some((d) => d.scenario?.id === f.id)) {
      out.push({ target: { kind: "scenario-field", id: f.id }, rect: f.rect });
    }
  }
  return out;
}

/** Whether two targets are one place. */
export function sameTarget(a: FocusTarget, b: FocusTarget | null): boolean {
  if (!b || a.kind !== b.kind) return false;
  return "index" in a ? a.index === (b as { index: number }).index : a.id === (b as { id: string }).id;
}

/** Whether at least {@link TOUCH_SHARE} of a place lies in one of the changed regions. */
function touches(regions: readonly Rect[], place: Rect): boolean {
  return regions.some((r) => share(r, place) >= TOUCH_SHARE);
}

/** The share of a place a region covers. */
function share(region: Rect, place: Rect): number {
  const x = Math.max(region.x, place.x);
  const y = Math.max(region.y, place.y);
  const w = Math.min(region.x + region.w, place.x + place.w) - x;
  const h = Math.min(region.y + region.h, place.y + place.h) - y;
  return w > 0 && h > 0 ? (w * h) / (place.w * place.h) : 0;
}

/**
 * The order of every scene from its presses.
 *
 * @param steps - The presses, in the order of the pass.
 * @returns The orders, in the order of the first press of each scene.
 */
export function ordersOf(steps: readonly FocusStep[]): FocusOrder[] {
  const out: FocusOrder[] = [];
  steps.forEach((s, k) => {
    let o = out.find((x) => sameRef(x.scene, s.scene));
    if (!o) out.push((o = { scene: s.scene, order: [], steps: [], missed: 0 }));
    o.steps.push(k);
    if (!s.to) {
      o.missed++;
      return;
    }
    const has = (t: FocusTarget) => o!.order.findIndex((x) => sameTarget(x, t));
    if (s.from && has(s.from) < 0) o.order.push(s.from);
    if (has(s.to) >= 0) return;
    const at = s.from ? has(s.from) : -1;
    if (at < 0) o.order.push(s.to);
    else o.order.splice(s.back ? at : at + 1, 0, s.to);
  });
  return out;
}
