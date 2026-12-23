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

function zoneMark(z: Zone): HintMark {
  return { target: `zone:${z.id}`, box: boundsOf(z), shape: zoneShape(z), text: z.hint ?? "" };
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
      const door = (c.scene.zones ?? []).find((z) => c.isActive(z) && leadsTo(z, scenes));
      if (door) marks.push(zoneMark(door));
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
    return z && c.isActive(z) ? zoneMark(z) : null;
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
