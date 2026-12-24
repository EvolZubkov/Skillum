/**
 * @module shared/sim/hints
 *
 * Where the hint after a stall points (`docs/specs/sim-scenario/v2-design.md`, subsection 2.3,
 * «Подсказка», decision 98). A hint helps a participant who is not progressing; it does not
 * punish a mistake and does not choose between equal milestones.
 *
 * - The route is the best remaining candidate: higher rating, on a tie — declared earlier.
 * - On the current scene every unpassed milestone of it the arrows allow now is outlined; a
 *   wrong field with «Неверный ввод — сбой» comes first.
 * - No such milestone on the scene — the hint leads to the scenes that have them: it outlines a
 *   zone whose «Перейти» goes there, otherwise it says «Перейдите на сцену „…“».
 * - Without routes — only to a wrong field with «Неверный ввод — сбой».
 *
 * The text is the hint of the milestone's object: a zone, a field, a key binding; a menu item has no
 * hint of its own and is named by its title. A menu item is outlined where the participant sees it: in
 * the open level, or on the bar item its menu opens from (stage Э6).
 *
 * A zone in a scrolling element (step 10) is outlined where it stands on the stage now, clipped by the frame; a zone
 * hidden by the scrolling outlines the frame instead and says where to scroll. The hint scrolls nothing itself, and a
 * shown hint follows the scrolling (`refreshHint`). The bubble of such a hint stands beside the frame, not under it
 * (`hintBubblePlace`, card 18.13): under a tall list it would cover the buttons of the window the list is in.
 *
 * Pure and framework-free.
 */
import type { Box, FieldDef, FieldPlacement, FieldValue, Milestone, Scene, Zone } from "./contract";
import { boundsOf, type ZoneShape } from "./geometry";
import type { RouteTracker } from "./routes";
import type { PlayableScenario } from "./variant";

/** One outlined object of a hint. */
export interface HintMark {
  /** `zone:<id>`, `field:<field>`, `key:<id>`, `menu:<menu>/<item>`, `console:<console>`. */
  target: string;
  box: Box;
  /** Outline: a field place is a rectangle, a zone keeps its own shape. */
  shape: ZoneShape;
  text: string;
  /** The frame that clips the outline: a zone seen in a scrolling element. */
  clip?: Box;
  /** The zone is hidden by scrolling: the outline is the frame of its scrolling element (card 18.13). */
  scrolled?: true;
}

/** What a hint draws of a zone now: where it stands on the stage and how it stands against a scrolling frame. */
export interface ZoneView {
  shape: ZoneShape;
  /** `seen` — in view (or not in a scrolling element); `before`/`after` — hidden above or left / below or right. */
  side: "seen" | "before" | "after";
  /** The frame of the scrolling element the zone lies in. */
  frame?: Box;
  axis?: "y" | "x";
}

/** The hint shown to the participant. */
export interface Hint {
  /** What the protocol names: the first outlined object, or `scene:<id>` for a hint in words. */
  target: string;
  /** The outlined objects; empty — a hint in words only. */
  marks: HintMark[];
  /** The text of the first object, or «Перейдите на сцену „…“». */
  text: string;
}

/** What the hint reads of the run. */
export interface HintContext {
  scenario: PlayableScenario;
  scene: Scene;
  tracker: RouteTracker;
  values: Map<string, FieldValue>;
  wrong: Set<string>;
  isVisible(target: string): boolean;
  isActive(zone: Zone): boolean;
  /** Is a zone shown with its element, wherever the scrolling stands (step 10)? Absent — `isActive`. */
  isLive?(zone: Zone): boolean;
  /** Where a zone stands now (step 10). Absent — its own shape, in view. */
  zoneView?(zone: Zone): ZoneView;
  placeActive(place: FieldPlacement): boolean;
  /** Where a menu item is seen now: its frame in an open level, or the bar item it opens from. */
  menuMark?(menu: string, item: string): Box | null;
}

function zoneShape(z: Zone): ZoneShape {
  if (z.shape === "polygon") return { shape: "polygon", points: z.points.map((p) => [p[0], p[1]]) };
  if (z.shape === "ellipse") return { shape: "ellipse", x: z.x, y: z.y, w: z.w, h: z.h };
  return z.radius ? { x: z.x, y: z.y, w: z.w, h: z.h, radius: z.radius } : { x: z.x, y: z.y, w: z.w, h: z.h };
}

/**
 * Bounding box of a field place, as the editor frames it (`placeFrame`): the own frame of a text field or a list; the
 * mark and the hit area of a check box; the marks and the hit areas of every option of a choice shown as options. A
 * choice without options yet keeps the frame it was drawn in.
 *
 * @param p - The place.
 * @returns The box, or `null` when the place has none.
 */
export function placeBox(p: FieldPlacement): Box | null {
  const own = p.x !== undefined && p.y !== undefined && p.w !== undefined && p.h !== undefined ? { x: p.x, y: p.y, w: p.w, h: p.h } : null;
  const parts: [number, number, number, number][] = [];
  for (const o of p.options ?? []) parts.push(o.mark, o.hit);
  if (p.mark) parts.push(p.mark);
  if (p.hit) parts.push(p.hit);
  if ((p.view === "list" || !parts.length) && own) return own;
  if (!parts.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y, w, h] of parts) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

function fieldMark(p: FieldPlacement, def: FieldDef | undefined): HintMark | null {
  const box = placeBox(p);
  return box ? { target: `field:${p.field}`, box, shape: { ...box }, text: def?.hint ?? "" } : null;
}

/** The words added to a hint of a zone hidden by scrolling: where to scroll. */
export function scrollWords(side: "before" | "after", axis: "y" | "x"): string {
  if (axis === "x") return side === "after" ? "Столбец правее — прокрутите список" : "Столбец левее — прокрутите список";
  return side === "after" ? "Строка ниже — прокрутите список" : "Строка выше — прокрутите список";
}

function zoneMark(z: Zone, c?: HintContext): HintMark {
  const target = `zone:${z.id}`;
  const v = c?.zoneView?.(z);
  if (!v) return { target, box: boundsOf(z), shape: zoneShape(z), text: z.hint ?? "" };
  if (v.side !== "seen" && v.frame) {
    const words = scrollWords(v.side, v.axis ?? "y");
    const hint = z.hint?.trim();
    return { target, box: { ...v.frame }, shape: { ...v.frame }, text: hint ? `${hint.replace(/[.!?…]+$/, "")}. ${words}` : words, scrolled: true };
  }
  return { target, box: boundsOf(v.shape), shape: v.shape, text: z.hint ?? "", ...(v.frame ? { clip: { ...v.frame } } : {}) };
}

/** Where the bubble of a hint stands on the stage, stage pixels: a `top` or a `bottom`, and its widest text. */
export interface BubblePlace {
  left: number;
  top?: number;
  bottom?: number;
  /** The widest the text may be: the room beside a scrolling frame, else the bubble's own limit. */
  maxWidth: number;
}

/** The bubble of a hint: the widest text, its horizontal padding, its usual height and its gap to the outline. */
export const HINT_BUBBLE = { text: 520, padding: 40, height: 160, gap: 16, minText: 320 } as const;

/**
 * Where the bubble of a hint stands. Under its first outline, or over it when there is no room below; a hint in words
 * only — at the top centre. A zone hidden by scrolling outlines the whole frame of its list (card 18.13): the bubble
 * then stands beside the frame at its top — to the right when there is room, else to the left — and narrows to the
 * room, but not below {@link HINT_BUBBLE}`.minText`; with no room on either side it falls back to the rule above.
 *
 * @param mark - The first outline of the hint, if any.
 * @param stage - The size of the stage.
 * @returns The place.
 */
export function hintBubblePlace(mark: HintMark | undefined, stage: { w: number; h: number }): BubblePlace {
  const { text, padding, height, gap, minText } = HINT_BUBBLE;
  if (!mark) return { left: Math.max(0, stage.w / 2 - text / 2), top: 24, maxWidth: text };
  const b = mark.box;
  if (mark.scrolled) {
    const top = Math.max(0, Math.min(b.y, stage.h - height));
    const right = stage.w - gap - (b.x + b.w + gap);
    const left = b.x - gap - gap;
    if (right - padding >= minText) return { left: b.x + b.w + gap, top, maxWidth: Math.min(text, right - padding) };
    if (left - padding >= minText) {
      const w = Math.min(text, left - padding);
      return { left: b.x - gap - (w + padding), top, maxWidth: w };
    }
  }
  const below = b.y + b.h + gap;
  const left = Math.max(0, Math.min(b.x, stage.w - (text + 20)));
  return below + height < stage.h ? { left, top: below, maxWidth: text } : { left, bottom: stage.h - b.y + gap, maxWidth: text };
}

/** Is a zone one the hint may point at: shown, and — a zone in a scrolling element — wherever it is scrolled. */
const zoneLive = (z: Zone, c: HintContext) => (c.isLive ? c.isLive(z) : c.isActive(z));

/**
 * A shown hint as the scrolling stands now: the outlines of its zones follow their scrolling elements. The objects
 * outlined stay the same — a hint is chosen once.
 *
 * @param h The hint chosen.
 * @param c The run's state now.
 */
export function refreshHint(h: Hint, c: HintContext): Hint {
  if (!c.zoneView || !h.marks.some((m) => m.target.startsWith("zone:"))) return h;
  const zones = new Map((c.scene.zones ?? []).map((z) => [`zone:${z.id}`, z]));
  const marks = h.marks.map((m) => { const z = zones.get(m.target); return z ? zoneMark(z, c) : m; });
  return { ...h, marks, text: marks.find((m) => m.text)?.text ?? h.text };
}

/**
 * The hint for the current moment, or `null` when there is nothing to point at.
 *
 * @param c The run's state.
 */
export function findHint(c: HintContext): Hint | null {
  const fields = new Map(c.scenario.fields.map((f) => [f.id, f]));
  const marks: HintMark[] = [];

  // A wrong field with «Неверный ввод — сбой» comes first, with and without routes.
  for (const p of c.scene.fields ?? []) {
    const def = fields.get(p.field);
    if (def?.inputFault && c.wrong.has(p.field) && p.editable !== false && c.placeActive(p)) {
      const m = fieldMark(p, def);
      if (m) marks.push(m);
    }
  }

  const best = c.tracker.candidates().sort((a, b) => b.route.rating - a.route.rating)[0];
  if (best) {
    const next = c.tracker.allowedNext(best.route.id);
    const here = next.filter((m) => m.scene === undefined || m.scene === c.scene.id);
    for (const m of here) {
      const mark = markOf(m, c, fields);
      if (mark && !marks.some((x) => x.target === mark.target)) marks.push(mark);
    }
    if (!marks.length && next.length) {
      const scenes = new Set(next.map((m) => m.scene).filter((s): s is string => !!s && s !== c.scene.id));
      const door = (c.scene.zones ?? []).find((z) => zoneLive(z, c) && leadsTo(z, scenes));
      if (door) marks.push(zoneMark(door, c));
      else {
        const target = c.scenario.scenes.find((s) => scenes.has(s.id));
        if (target) {
          return { target: `scene:${target.id}`, marks: [], text: `Перейдите на сцену «${target.title?.trim() || target.id}»` };
        }
      }
    }
  }
  if (!marks.length) return null;
  return { target: marks[0].target, marks, text: marks.find((m) => m.text)?.text ?? "" };
}

function leadsTo(z: Zone, scenes: Set<string>): boolean {
  return [...(z.branches ?? []).flatMap((b) => b.effects), ...(z.otherwise ?? [])].some((e) => "goto" in e && scenes.has(e.goto));
}

function markOf(m: Milestone, c: HintContext, fields: Map<string, FieldDef>): HintMark | null {
  const on = m.on;
  if (on === "enter") return null;
  if ("zone" in on) {
    const z = (c.scene.zones ?? []).find((x) => x.id === on.zone);
    return z && zoneLive(z, c) ? zoneMark(z, c) : null;
  }
  if ("field" in on) {
    const p = (c.scene.fields ?? []).find((x) => x.field === on.field);
    return p && c.placeActive(p) ? fieldMark(p, fields.get(p.field)) : null;
  }
  if ("key" in on) {
    const k = (c.scene.keys ?? []).find((x) => x.id === on.key);
    // A key binding has no place on the screen: the hint names it in words over the whole stage.
    return k ? { target: `key:${k.id}`, box: { x: 0, y: 0, w: 0, h: 0 }, shape: { x: 0, y: 0, w: 0, h: 0 }, text: k.hint ?? k.keys } : null;
  }
  if ("console" in on) {
    // A console command: the hint outlines the console window and names the command.
    const p = (c.scene.consoles ?? []).find((x) => x.console === on.console);
    if (!p || !c.isVisible(`console:${p.console}`)) return null;
    const box = { x: p.x, y: p.y, w: p.w, h: p.h };
    return { target: `console:${p.console}`, box, shape: { ...box }, text: `«${on.command}»` };
  }
  const box = c.menuMark?.(on.menu, on.item) ?? null;
  if (!box) return null;
  const title = c.scenario.menus.find((x) => x.id === on.menu)?.items.find((i) => i.id === on.item)?.title ?? on.item;
  return { target: `menu:${on.menu}/${on.item}`, box, shape: { ...box }, text: `«${title}»` };
}
