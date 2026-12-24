/**
 * @module features/sim-editor/canvas/exits-layer
 * @description The layer «Показывать выходы со сцены» (decision 126; cards 6.16, 10.34): every reaction of the scene
 * that leaves it — «Перейти на сцену», «Завершить прогон», «Провал» — as a plaque beyond the right edge of the
 * screenshot, with a link from the source of its event: the right edge of a zone, of a field place, of a menu place,
 * a plaque of a key binding under the frame, the mark of entering the scene left of the frame. Several events to one
 * target make one plaque with a counter. Beyond the left edge the entries: «Старт прогона» on the starting scene, then a
 * plaque per scene whose reactions lead here, each with a short arrow into the frame. A link under a condition, in
 * «Иначе» or delayed is dashed and carries a short mark «если», «иначе», «если · 0,3 с»; the condition itself is in the
 * tip and in the properties of the scene.
 *
 * Plaques are sized in CSS pixels and stand at a fixed distance from the frame whatever the scale; the window keeps
 * gutters for them ({@link exitsGutter}). Plaques that do not fit the height of the frame go on below it.
 *
 * On the canvas of a scene the layer edits too (step 2 of PLAN_sim_transitions.md; cards 6.17–6.19): a click on a link
 * selects it, over a zone too (decision К2) — thicker, in the accent colour, with markers on its ends, the plaque of its
 * target outlined; the marker of the end of a «Перейти на сцену» dropped on another plaque changes its scene, the marker
 * of the start dropped on another zone or field place moves the reaction there (cards 6.20, 6.21; decisions К3, К7): a
 * field place inside a zone wins, a zone that copies text and a field place the participant does not commit take no
 * link (К4), an event with conditions asks «В какую ветку». The start of a link from a key binding, a menu or entering
 * the scene does not move: the reaction changes its source. A selected zone, field place or key binding has a port: a
 * link pulled from it to a plaque adds a reaction, «В какую ветку» asks for the branch of an event with conditions.
 * While a link is pulled the column ends with «Выход на сцену…», which opens the scenes of the device beside the column;
 * the dashed link stays while they are picked (К8). The ends of the links that meet at one plaque spread along its left
 * edge, so a click near the plaque picks the link it means (К10). Esc drops the pull. The second level of the map shows
 * the layer without `edit`: nothing there changes the scenario.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Box, Effect, Scenario, Scene, Variant } from "@shared/sim/contract";
import {
  deviceTransitions, isConditional, sceneEntries, sceneExits, targetKey, type SceneExit, type Transition,
} from "@shared/sim/transitions";
import { frameOf } from "../document/objects";
import type { Selection } from "../document/selection";
import type { SceneEvent } from "../document/reactions";
import type { BranchAt } from "../document/references";
import {
  addExit, exitAddr, exitBranch, exitEffect, moveExitBranch, moveExitSource, retargetExit, takesExit,
  type ExitAddr, type ExitBranchRow, type ExitSource,
} from "../document/exit-edit";
import { eventTitle } from "../reactions/reactions-model";
import { Icon } from "../window/icons";
import { PopupMenu } from "../window/popup-menu";
import type { MenuEntry, PopupEntry } from "../window/menus";
import { conditionText } from "../inspector/reaction-text";
import {
  eventsText, exitSelection, isExitSelected, targetColor, targetIcon, targetTitle, transitionCondition, transitionEvent, transitionMark,
} from "../inspector/transition-panels";

/** The room the window keeps around the frame while the layer is on, CSS pixels (decision П-6). */
export interface ExitsGutter {
  left: number;
  right: number;
  bottom: number;
}

/**
 * The gutters of the layer for the width of the view: a fifth of it on each side, 120 to 192 px, so a narrow view
 * keeps a frame to look at and the plaques get narrower instead.
 *
 * @param viewW - The width of the view, CSS pixels.
 * @returns The gutters.
 */
export function exitsGutter(viewW: number): ExitsGutter {
  const side = Math.round(Math.min(192, Math.max(120, viewW * 0.22)));
  return { left: side, right: side, bottom: 56 };
}

/** The widest plaque for a gutter: it leaves room for the arrow of an entry and the gap of an exit. */
export const plaqueWidth = (g: ExitsGutter) => g.left - 32;

/** Distances in CSS pixels, turned into scene units by the scale. */
const PLAQUE_GAP = 16;
const LINK_GAP = 8;
const ROW = 32;
const EDGE = 14;
const KEY_W = 120;
const ENTRY_LEN = 18;
const END_STEP = 7;
const END_SPREAD = 10;

/** One placed plaque of an exit. */
interface Placed {
  key: string;
  y: number;
}

/**
 * The heights of the plaques: in the order of the mean height of their sources, so the links cross as little as they
 * can, at least a row apart, inside the frame while they fit and below it when they do not.
 *
 * @param items - The plaques with the mean height of their sources.
 * @param h - The height of the frame, scene units.
 * @param row - The least distance between plaques, scene units.
 * @param edge - The least distance from the top and the bottom, scene units.
 * @returns The height of each plaque.
 */
export function placeRows(items: Placed[], h: number, row: number, edge: number): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const ys = sorted.map((it) => Math.min(Math.max(it.y, edge), h - edge));
  for (let i = 0; i < ys.length; i += 1) ys[i] = Math.max(ys[i], i ? ys[i - 1] + row : edge);
  // Pushed past the bottom: move up as far as the top allows, the rest goes on below the frame.
  for (let i = ys.length - 1; i >= 0; i -= 1) ys[i] = Math.min(ys[i], i === ys.length - 1 ? h - edge : ys[i + 1] - row);
  for (let i = 0; i < ys.length; i += 1) ys[i] = Math.max(ys[i], i ? ys[i - 1] + row : edge);
  return new Map(sorted.map((it, i) => [it.key, ys[i]]));
}

/**
 * The box of the frames of a menu place that an item stands in, or of the whole place.
 *
 * @param scene - The scene.
 * @param menu - The menu the item belongs to.
 * @param item - The item; absent — the whole place.
 * @returns The box, or `undefined`.
 */
function menuBox(scene: Scene, menu: string, item?: string): Box | undefined {
  const frames = (scene.menus ?? []).flatMap((pl) => [...(pl.items ?? []), ...(pl.levels ?? []).flatMap((l) => l.items)]);
  const own = item ? frames.find((f) => f.item === item) : undefined;
  if (own) return own;
  const place = (scene.menus ?? []).find((pl) => pl.menu === menu) ?? scene.menus?.[0];
  const all = place?.items ?? [];
  if (!all.length) return undefined;
  const x = Math.min(...all.map((f) => f.x));
  const y = Math.min(...all.map((f) => f.y));
  return { x, y, w: Math.max(...all.map((f) => f.x + f.w)) - x, h: Math.max(...all.map((f) => f.y + f.h)) - y };
}

/** What the layer edits with, on the canvas of a scene (cards 6.17–6.19). */
export interface ExitsEdit {
  /** The selection of the window: a selected link is drawn so. */
  selection: Selection | null;
  /** The selected zone, field place or key binding of the scene: its port pulls a new link (card 6.18). */
  port: { zone: string } | { field: string } | { key: string } | null;
  onSelect: (sel: Selection) => void;
  /** One edit of the history; `select` — what is selected after it. */
  apply: (label: string, run: (s: Scenario) => Scenario | null, select?: Selection) => void;
}

/** A link being pulled. */
type Pull =
  /** A new link from the port of an event. */
  | { mode: "new"; event: SceneEvent; from: [number, number]; at: [number, number]; over: string | null }
  /** The end of a selected «Перейти на сцену». */
  | { mode: "end"; t: Transition; from: [number, number]; at: [number, number]; over: string | null }
  /** The start of a selected link from a zone or a field place; `over` — a source key ({@link startKey}). */
  | { mode: "start"; t: Transition; to: [number, number]; at: [number, number]; over: string | null };

/** The ends of a link the layer keeps drawn while its menu is open, scene units. */
type Ghost = [[number, number], [number, number]];

/** A menu the layer opened after a pull: the scenes of «Выход на сцену…», «В какую ветку» of a new or a moved link. */
type Ask =
  | { kind: "scene"; pull: Extract<Pull, { mode: "new" | "end" }> }
  | { kind: "branch"; event: SceneEvent; effect: Effect; ghost: Ghost }
  | { kind: "move"; a: ExitAddr; to: ExitSource; t: Transition; ghost: Ghost };

/** The key of a source the start of a link is dropped on: `zone:<id>` or `field:<id>`. */
export const startKey = (src: ExitSource): string => ("zone" in src ? `zone:${src.zone}` : `field:${src.field}`);

/**
 * The source a key names.
 *
 * @param key - `zone:<id>` or `field:<id>`.
 * @returns The source.
 */
export function startOfKey(key: string): ExitSource {
  return key.startsWith("field:") ? { field: key.slice(6) } : { zone: key.slice(5) };
}

/**
 * The source under a point of the frame for the start of a link (cards 6.17, 6.20; decisions К3, К4): a field place
 * inside a zone wins over it; the uppermost one wins among zones and among fields. A zone that copies text and a field
 * place the participant does not commit take no link: they come back with `ok: false`, for the cursor «нельзя».
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param pt - The point, scene units.
 * @returns The source and whether it takes a link, or `null` over nothing.
 */
export function sourceAt(s: Scenario, scene: Scene, pt: [number, number]): { src: ExitSource; ok: boolean } | null {
  const inside = (b: Box | undefined) => !!b && pt[0] >= b.x && pt[0] <= b.x + b.w && pt[1] >= b.y && pt[1] <= b.y + b.h;
  const fs = scene.fields ?? [];
  for (let i = fs.length - 1; i >= 0; i -= 1) {
    if (inside(frameOf(s, scene, { kind: "field", id: fs[i].field }))) return { src: { field: fs[i].field }, ok: fs[i].editable !== false };
  }
  const zs = scene.zones ?? [];
  for (let i = zs.length - 1; i >= 0; i -= 1) {
    if (inside(frameOf(s, scene, { kind: "zone", id: zs[i].id }))) return { src: { zone: zs[i].id }, ok: zs[i].copyText === undefined };
  }
  return null;
}

/**
 * The ends of the links that meet at one plaque, along its left edge (decision К10): a step apart around its middle;
 * more links than fit share the spread.
 *
 * @param n - How many links meet there.
 * @param step - The step, scene units.
 * @param spread - The most an end moves from the middle, scene units.
 * @returns The offset of each end from the middle.
 */
export function endOffsets(n: number, step: number, spread: number): number[] {
  const d = n > 1 ? Math.min(step, (spread * 2) / (n - 1)) : 0;
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * d);
}

/**
 * The note of a row of «В какую ветку» (card 6.21): the link the branch makes now, which a new one replaces.
 *
 * @param v - The device.
 * @param row - The row.
 * @returns «→ «сцена»», «Завершить прогон», «Провал» or «нет перехода».
 */
export function branchRowMeta(v: Variant, row: ExitBranchRow): string {
  const e = row.exit;
  if (!e) return "нет перехода";
  if ("goto" in e) return `→ «${v.scenes.find((x) => x.id === e.goto)?.title ?? e.goto}»`;
  if ("finish" in e) return "Завершить прогон";
  return "Провал";
}

/** The key of the plaque «Выход на сцену…». */
const NEW_EXIT = "new";

/** Props of {@link ExitsLayer}. */
export interface ExitsLayerProps {
  scenario: Scenario;
  device: Variant;
  scene: Scene;
  /** The size of the frame, scene units. */
  size: { w: number; h: number };
  /** The scale of the view: CSS pixels per scene unit. */
  scale: number;
  /** Where the frame stands in its parent, CSS pixels. */
  style: CSSProperties;
  /** The gutters around the frame: the widest plaque follows them. */
  gutter: ExitsGutter;
  /** A plaque opens its scene: by a double click on the canvas, by a click on the second level of the map. */
  openOn: "click" | "dblclick";
  onOpenScene: (scene: string) => void;
  /** Absent — the layer only shows (the second level of the map). */
  edit?: ExitsEdit;
}

/**
 * The reaction a plaque stands for, for a new link dropped on it: «Перейти на сцену» of its scene, or a copy of the
 * «Завершить прогон» or «Провал» the plaque already has, without its delay.
 *
 * @param s - The scenario.
 * @param device - The device.
 * @param e - The plaque.
 * @returns The reaction.
 */
function effectOfExit(s: Scenario, device: string, e: SceneExit): Effect {
  if ("scene" in e.to) return { goto: e.to.scene };
  for (const t of e.via) {
    const a = exitAddr(device, t);
    const eff = a && exitEffect(s, a);
    if (eff && ("finish" in eff || "fail" in eff)) {
      const { delayMs: _drop, ...rest } = eff;
      return rest as Effect;
    }
  }
  return "finish" in e.to ? { finish: {} } : { fail: e.to.fail ? { error: e.to.fail } : {} };
}

/**
 * The layer.
 *
 * @param p - The scene, the frame and where a plaque leads.
 * @returns The layer.
 */
export function ExitsLayer(p: ExitsLayerProps) {
  const { scenario: s, device: v, scene, size } = p;
  const k = p.scale || 1;
  const u = (px: number) => px / k;
  const all = deviceTransitions(s, v).all;
  const exits = sceneExits(all, scene.id);
  const entries = sceneEntries(all, scene.id, v.scenes.map((x) => x.id));
  const start = v.start === scene.id;
  const titleOf = (id: string) => v.scenes.find((x) => x.id === id)?.title ?? id;
  const ed = p.edit;
  const holder = useRef<HTMLDivElement>(null);
  const [pull, setPull] = useState<Pull | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const selected = ed ? all.find((t) => t.from === scene.id && isExitSelected(ed.selection, t)) : undefined;

  // Key bindings with an exit get a plaque under the frame, from the right part leftwards; a selected one gets it too,
  // for its port (card 6.18).
  const portKey = ed?.port && "key" in ed.port ? ed.port.key : null;
  const keys = (scene.keys ?? []).filter((kb) => kb.id === portKey || exits.some((e) => e.via.some((t) => t.source.kind === "key" && t.source.key === kb.id)));
  const keyAt = (id: string): [number, number] => {
    const i = keys.findIndex((kb) => kb.id === id);
    return [size.w - u(KEY_W / 2 + 8) - i * u(KEY_W + 8), size.h + u(28)];
  };
  const enterAt: [number, number] = [-u(LINK_GAP), size.h / 2];
  const from = (t: Transition): [number, number] => {
    const src = t.source;
    const right = (b: Box | undefined): [number, number] => (b ? [b.x + b.w, b.y + b.h / 2] : enterAt);
    switch (src.kind) {
      case "enter": return enterAt;
      case "zone": return right(frameOf(s, scene, { kind: "zone", id: src.zone }));
      case "field": return right(frameOf(s, scene, { kind: "field", id: src.field }));
      case "key": { const [x, y] = keyAt(src.key); return [x, y - u(12)]; }
      case "menu": return right(menuBox(scene, src.menu, src.item));
      default: return right(menuBox(scene, src.menu));
    }
  };

  const rows = placeRows(
    exits.map((e) => ({ key: targetKey(e.to), y: e.via.reduce((sum, t) => sum + Math.min(from(t)[1], size.h), 0) / e.via.length })),
    size.h, u(ROW), u(EDGE),
  );
  const endX = size.w + u(LINK_GAP);
  // «Выход на сцену…» closes the column while a link is pulled to a plaque or a scene is picked for it.
  const lastY = Math.max(...[...rows.values()], -Infinity);
  const newY = rows.size ? Math.max(lastY + u(ROW), size.h - u(EDGE)) : size.h / 2;
  const pulling = pull && pull.mode !== "start" ? pull : ask?.kind === "scene" ? ask.pull : null;
  const showNew = !!pulling;
  // The ends of the links at each plaque, spread along its left edge (decision К10).
  const endY = new Map<Transition, number>();
  for (const e of exits) {
    const y = rows.get(targetKey(e.to)) ?? size.h / 2;
    const off = endOffsets(e.via.length, u(END_STEP), u(END_SPREAD));
    e.via.forEach((t, i) => endY.set(t, y + off[i]));
  }
  const markSize = u(10);
  const markers = [...new Set(exits.map((e) => targetColor(e.to)).concat("var(--ou-neutral-900)", "var(--ou-accent-default)"))];
  const markerId = (c: string) => `tb-simed-exit-arrow-${markers.indexOf(c)}`;
  const pct = (x: number, total: number) => `${(x / total) * 100}%`;
  const enterUsed = exits.some((e) => e.via.some((t) => t.source.kind === "enter"));

  // The link being re-based or re-targeted, while it is pulled or its menu is open: it follows the pull instead. The
  // transitions are derived again on every render, so the link is matched by its reaction, not by identity.
  const reshaped: Transition | null = pull && pull.mode !== "new" ? pull.t
    : ask?.kind === "scene" && ask.pull.mode === "end" ? ask.pull.t
      : ask?.kind === "move" ? ask.t : null;
  const lines: React.ReactNode[] = [];
  const marks: React.ReactNode[] = [];
  let n = 0;
  for (const e of exits) {
    const color = targetColor(e.to);
    for (const t of e.via) {
      const [x1, y1] = from(t);
      const y2 = endY.get(t) ?? size.h / 2;
      const cond = isConditional(t);
      const tip = `${transitionEvent(s, v, t)} → ${targetTitle(v, t.to)}${transitionCondition(s, t) ? ` — ${transitionCondition(s, t)}` : ""}`;
      const sel = t === selected;
      // The link being re-based follows the pointer instead.
      const moved = !!reshaped && isExitSelected(exitSelection(v.id, reshaped), t);
      if (!moved) {
        lines.push(
          <g key={`l${n}`}>
            <line className="tb-simed-exitlink__halo" x1={x1} y1={y1} x2={endX} y2={y2} />
            <line
              className={`tb-simed-exitlink${cond ? " is-cond" : ""}${sel ? " is-selected" : ""}`}
              x1={x1} y1={y1} x2={endX} y2={y2}
              style={{ stroke: color }}
              markerEnd={`url(#${markerId(sel ? "var(--ou-accent-default)" : color)})`}
            >
              <title>{tip}</title>
            </line>
            {ed && (
              <line
                className="tb-simed-exitlink__hit"
                x1={x1} y1={y1} x2={endX} y2={y2}
                // A click on a link selects it, over a zone too (decision К2): the zone is picked beside the link.
                onPointerDown={(ev) => ev.stopPropagation()}
                onDoubleClick={(ev) => ev.stopPropagation()}
                onClick={(ev) => { ev.stopPropagation(); ed.onSelect(exitSelection(v.id, t)); }}
              >
                <title>{tip}</title>
              </line>
            )}
          </g>,
        );
      }
      const mark = transitionMark(t);
      if (mark) {
        // Neighbouring links alternate the place of their marks, so the marks of close links do not touch.
        const at = n % 2 ? 0.58 : 0.42;
        marks.push(
          <span
            key={`m${n}`}
            className={`tb-simed-exitmark${sel ? " is-selected" : ""}`}
            style={{ left: pct(x1 + (endX - x1) * at, size.w), top: pct(y1 + (y2 - y1) * at, size.h), ["--rc" as string]: sel ? "var(--ou-accent-default)" : color }}
            title={tip}
            // The mark belongs to its link: a click on it selects the link, not what lies under it.
            {...(ed ? {
              onPointerDown: (ev: React.PointerEvent) => ev.stopPropagation(),
              onDoubleClick: (ev: React.MouseEvent) => ev.stopPropagation(),
              onClick: (ev: React.MouseEvent) => { ev.stopPropagation(); ed.onSelect(exitSelection(v.id, t)); },
            } : {})}
          >
            {mark}
          </span>,
        );
      }
      n += 1;
    }
  }

  // ── Editing on the canvas (cards 6.17–6.19) ─────────────────────────────────────────────────────────────────────
  const toScene = (cx: number, cy: number): [number, number] => {
    const r = holder.current?.getBoundingClientRect();
    if (!r || !r.width || !r.height) return [0, 0];
    return [((cx - r.left) / r.width) * size.w, ((cy - r.top) / r.height) * size.h];
  };
  /** The source under a point for the start of a link: its key, and `blocked` over one that takes no link. */
  const startAt = (pt: [number, number]): { key: string | null; blocked: boolean } => {
    const hit = sourceAt(s, scene, pt);
    if (!hit) return { key: null, blocked: false };
    return hit.ok && takesExit(s, v.id, scene.id, hit.src) ? { key: startKey(hit.src), blocked: false } : { key: null, blocked: true };
  };
  const exitByKey = (k: string) => exits.find((e) => targetKey(e.to) === k);
  /** The key of the source a link starts at now, when it is a zone or a field place. */
  const ownSource = (t: Transition): string | null =>
    t.source.kind === "zone" ? startKey({ zone: t.source.zone }) : t.source.kind === "field" ? startKey({ field: t.source.field }) : null;
  /** What a pull may be dropped on: any plaque for a new link, another scene for an end, another source for a start. */
  const dropOk = (pl: Pull, k: string | null): string | null => {
    if (!k) return null;
    if (pl.mode === "start") return ownSource(pl.t) === k ? null : k;
    if (k === NEW_EXIT) return k;
    const e = exitByKey(k);
    if (!e) return null;
    if (pl.mode === "end") return "scene" in e.to && !("scene" in pl.t.to && pl.t.to.scene === e.to.scene) ? k : null;
    return k;
  };
  const addrOf = (event: SceneEvent) => ({ device: v.id, scene: scene.id, event });
  /** A new reaction of an event: at once, or after «В какую ветку» (card 6.18); `ghost` — the link kept meanwhile. */
  const commitNew = (event: SceneEvent, effect: Effect, ghost: Ghost) => {
    if (!ed) return;
    const b = exitBranch(s, v.id, scene.id, event);
    if (!b) return;
    if (b.ask) { setAsk({ kind: "branch", event, effect, ghost }); return; }
    ed.apply("Добавить переход", (d) => addExit(d, addrOf(event), effect));
  };
  /** The link that a moved start makes in a document, selected after the move. */
  const movedSelection = (doc: Scenario | null, to: ExitSource, t: Transition): Selection => {
    const nv = doc?.variants.find((x) => x.id === v.id);
    const key = startKey(to);
    const moved = nv && deviceTransitions(doc!, nv).all.find((x) => x.from === scene.id && ownSource(x) === key && targetKey(x.to) === targetKey(t.to));
    if (moved) return exitSelection(v.id, moved);
    return "zone" in to ? { kind: "zone", device: v.id, scene: scene.id, zone: to.zone } : { kind: "fieldPlace", device: v.id, scene: scene.id, field: to.field };
  };
  const MOVE_LABEL = "Перенести начало перехода";
  /** The plaque height of a target, for a link kept drawn while a menu is open. */
  const plaqueY = (to: Transition["to"]) => rows.get(targetKey(to)) ?? size.h / 2;
  const retarget = (t: Transition, to: string) => {
    const a = exitAddr(v.id, t);
    if (ed && a) ed.apply("Изменить сцену перехода", (d) => retargetExit(d, a, to), exitSelection(v.id, t));
  };
  const drop = (cur: Pull) => {
    if (!ed || !cur.over) return;
    if (cur.mode === "start") {
      const a: ExitAddr | null = exitAddr(v.id, cur.t);
      if (!a) return;
      const to = startOfKey(cur.over);
      // The same rules as a new link (decision К7): an event with conditions asks for the branch.
      const b = moveExitBranch(s, a, to);
      if (!b) return;
      if (b.ask) {
        const at = (() => {
          const box = frameOf(s, scene, "zone" in to ? { kind: "zone", id: to.zone } : { kind: "field", id: to.field });
          return box ? [box.x + box.w, box.y + box.h / 2] as [number, number] : cur.at;
        })();
        setAsk({ kind: "move", a, to, t: cur.t, ghost: [at, [endX, plaqueY(cur.t.to)]] });
        return;
      }
      ed.apply(MOVE_LABEL, (d) => moveExitSource(d, a, to), movedSelection(moveExitSource(s, a, to), to, cur.t));
      return;
    }
    if (cur.over === NEW_EXIT) { setAsk({ kind: "scene", pull: cur }); return; }
    const e = exitByKey(cur.over);
    if (!e) return;
    if (cur.mode === "end") { if ("scene" in e.to) retarget(cur.t, e.to.scene); return; }
    commitNew(cur.event, effectOfExit(s, v.id, e), [cur.from, [endX, plaqueY(e.to)]]);
  };
  // The pointer is followed by the window while a link is pulled: the press may leave the layer.
  const live = useRef({ toScene, startAt, dropOk, drop });
  live.current = { toScene, startAt, dropOk, drop };
  const pullRef = useRef<Pull | null>(null);
  pullRef.current = pull;
  const pulled = pull !== null;
  useEffect(() => {
    if (!pulled) return undefined;
    const move = (ev: PointerEvent) => {
      const cur = pullRef.current;
      if (!cur) return;
      const h = live.current;
      const at = h.toScene(ev.clientX, ev.clientY);
      let over: string | null;
      if (cur.mode === "start") {
        const hit = h.startAt(at);
        over = hit.key;
        // A zone that copies text or a field place without input takes no link: the cursor says so (decision К4).
        document.body.style.cursor = hit.blocked ? "not-allowed" : "grabbing";
      } else {
        over = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>("[data-exit]")?.dataset.exit ?? null;
      }
      setPull({ ...cur, at, over: h.dropOk(cur, over) } as Pull);
    };
    const up = () => {
      const cur = pullRef.current;
      setPull(null);
      if (cur) live.current.drop(cur);
    };
    // Esc drops the pull, and only the pull: the window keeps its selection (cards 6.17, 6.18).
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      setPull(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key, true);
    return () => {
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key, true);
    };
  }, [pulled]);
  const startPull = (ev: React.PointerEvent, next: Pull) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    setAsk(null);
    setPull(next);
  };

  // The port of the selected zone, field place or key binding: the right edge of the zone or the place, the top of the
  // plaque of the key. A source that takes no link has none (decision К4).
  const port: { event: SceneEvent; at: [number, number] } | null = (() => {
    if (!ed?.port) return null;
    if ("zone" in ed.port || "field" in ed.port) {
      const event: ExitSource = "zone" in ed.port ? { zone: ed.port.zone } : { field: ed.port.field };
      if (!takesExit(s, v.id, scene.id, event)) return null;
      const b = frameOf(s, scene, "zone" in event ? { kind: "zone", id: event.zone } : { kind: "field", id: event.field });
      return b ? { event, at: [b.x + b.w, b.y + b.h / 2] } : null;
    }
    const id = ed.port.key;
    if (!keys.some((kb) => kb.id === id)) return null;
    const [x, y] = keyAt(id);
    return { event: { key: id }, at: [x, y - u(14)] };
  })();

  // The menus open beside the column of plaques, from the top of the frame (decision К8).
  const column = (() => {
    const r = holder.current?.getBoundingClientRect();
    if (!r) return undefined;
    const left = r.right + PLAQUE_GAP;
    return { left, right: left + plaqueWidth(p.gutter), y: r.top };
  })();
  const askMenu = (() => {
    if (!ask || !ed) return null;
    const close = () => setAsk(null);
    const at = column ? { x: column.right, y: column.y } : { x: 0, y: 0 };
    if (ask.kind === "scene") {
      const pl = ask.pull;
      const already = new Set(exits.flatMap((e) => ("scene" in e.to ? [e.to.scene] : [])));
      const item = (id: string, title: string): MenuEntry => ({
        kind: "item", command: "exitScene", label: title, arg: id,
        meta: id === scene.id ? "эта сцена" : already.has(id) ? "уже выход" : undefined,
        disabled: id === scene.id ? "Это текущая сцена" : undefined,
      });
      const stages = s.stages ?? [];
      const entries: PopupEntry[] = [];
      if (stages.length) {
        for (const st of stages) {
          const list = v.scenes.filter((x) => x.stage === st.id);
          if (!list.length) continue;
          entries.push({ kind: "label", label: st.title });
          entries.push(...list.map((x) => item(x.id, x.title ?? x.id)));
        }
      } else entries.push(...v.scenes.map((x) => item(x.id, x.title ?? x.id)));
      const meta = pl.mode === "end" ? transitionEvent(s, v, pl.t) : eventTitle(s, scene, pl.event);
      return (
        <PopupMenu
          label="Перейти на сцену"
          head={{ title: "Перейти на сцену", meta }}
          entries={entries}
          at={at}
          anchor={column}
          search
          onClose={close}
          onCommand={(_cmd, id) => {
            if (!id) return;
            if (pl.mode === "end") retarget(pl.t, id);
            else commitNew(pl.event, { goto: id }, [pl.from, [endX, newY]]);
          }}
        />
      );
    }
    const event: SceneEvent = ask.kind === "branch" ? ask.event : ask.to;
    const b = ask.kind === "branch" ? exitBranch(s, v.id, scene.id, event) : moveExitBranch(s, ask.a, ask.to);
    if (!b || !b.ask) return null;
    const field = typeof event === "object" && "field" in event ? event.field : undefined;
    const entries: MenuEntry[] = b.branches.map((row) => ({
      kind: "item", command: "exitBranch", arg: String(row.at), meta: branchRowMeta(v, row),
      label: row.at === "otherwise" ? "Иначе" : `Ветка ${row.at + 1}: ${row.when !== undefined ? `если ${conditionText(s, row.when, field)}` : "без условия"}`,
    }));
    const target = ask.kind === "branch"
      ? ("goto" in ask.effect ? `«${titleOf(ask.effect.goto)}»` : "finish" in ask.effect ? "«Завершить прогон»" : "«Провал»")
      : `«${targetTitle(v, ask.t.to)}»`;
    return (
      <PopupMenu
        label="В какую ветку"
        head={{ title: "В какую ветку", meta: `${eventTitle(s, scene, event)} → ${target}` }}
        entries={entries}
        at={at}
        anchor={column}
        onClose={close}
        onCommand={(_cmd, arg) => {
          if (arg === undefined) return;
          const where: BranchAt = arg === "otherwise" ? "otherwise" : Number(arg);
          if (ask.kind === "branch") { const { effect } = ask; ed.apply("Добавить переход", (d) => addExit(d, addrOf(event), effect, where)); return; }
          const { a, to, t } = ask;
          ed.apply(MOVE_LABEL, (d) => moveExitSource(d, a, to, where), movedSelection(moveExitSource(s, a, to, where), to, t));
        }}
      />
    );
  })();
  // The link kept drawn while a menu of the layer is open (decision К8): to «Выход на сцену…», to the plaque it was
  // dropped on, from the source a start was moved to.
  const ghost: Ghost | null = pull
    ? null
    : ask?.kind === "scene" ? [ask.pull.from, [endX, newY]] : ask ? ask.ghost : null;
  const movedAway = ask?.kind === "move" ? ask.t : null;

  const open = (scene: string | null) => {
    const on = { onPointerDown: (ev: React.PointerEvent) => ev.stopPropagation() };
    if (!scene) return on;
    const go = (ev: React.SyntheticEvent) => { ev.stopPropagation(); p.onOpenScene(scene); };
    return p.openOn === "click"
      ? { ...on, role: "button", tabIndex: 0, onClick: go, onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === "Enter") go(ev); } }
      : { ...on, role: "button", tabIndex: 0, onDoubleClick: go, onKeyDown: (ev: React.KeyboardEvent) => { if (ev.key === "Enter") go(ev); } };
  };

  // Entries: «Старт прогона» first, then the scenes in their order, spread around the middle of the frame.
  const entryList: { id: string | null; title: string; tip: string; cond: boolean; count: number }[] = [
    ...(start ? [{ id: null, title: "Старт прогона", tip: "Старт прогона: прогон начинается с этой сцены", cond: false, count: 0 }] : []),
    ...entries.map((en) => ({
      id: en.from, title: titleOf(en.from), tip: `${titleOf(en.from)}: ${eventsText(s, v, en.via)}`, cond: en.via.every(isConditional), count: en.via.length,
    })),
  ];
  // Entries never overlap: when they do not fit the height of the frame they go on below it.
  const gap = u(ROW);
  const top = Math.max(u(EDGE), (size.h - gap * (entryList.length - 1)) / 2);

  return (
    <div ref={holder} className="tb-simed-exits" style={{ ...p.style, ["--tb-exit-w" as string]: `${plaqueWidth(p.gutter)}px` }} aria-label="Входы и выходы сцены">
      <svg className="tb-simed-exits__svg" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {markers.map((c) => (
            <marker key={c} id={markerId(c)} markerUnits="userSpaceOnUse" markerWidth={markSize} markerHeight={markSize} viewBox="0 0 10 10" refX="9" refY="5" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" style={{ fill: c }} />
            </marker>
          ))}
        </defs>
        {entryList.map((en, i) => {
          const y = top + i * gap;
          return (
            <g key={`e${en.id ?? "start"}`}>
              <line className="tb-simed-exitlink__halo" x1={-u(ENTRY_LEN + 6)} y1={y} x2={-u(4)} y2={y} />
              <line
                className={`tb-simed-exitlink${en.cond ? " is-cond" : ""}`}
                x1={-u(ENTRY_LEN + 6)} y1={y} x2={-u(4)} y2={y}
                style={{ stroke: en.id ? "var(--ou-neutral-900)" : "var(--ou-accent-default)" }}
                markerEnd={en.id ? `url(#${markerId("var(--ou-neutral-900)")})` : undefined}
              />
            </g>
          );
        })}
        {lines}
        {ed && selected && !reshaped && (() => {
          const [x1, y1] = from(selected);
          const y2 = endY.get(selected) ?? size.h / 2;
          const r = u(6);
          const movable = ownSource(selected) !== null && exitAddr(v.id, selected) !== null;
          const endable = "scene" in selected.to && exitAddr(v.id, selected) !== null;
          return (
            <>
              <circle
                className={`tb-simed-exits__end${movable ? " is-movable" : ""}`}
                cx={x1} cy={y1} r={r}
                onPointerDown={movable ? (ev) => startPull(ev, { mode: "start", t: selected, to: [endX, y2], at: [x1, y1], over: null }) : (ev) => ev.stopPropagation()}
              >
                <title>{movable ? "Потяните на другую зону или место поля, чтобы перенести реакцию" : "Источник меняется в реакции"}</title>
              </circle>
              {endable && (
                <circle
                  className="tb-simed-exits__end is-movable"
                  cx={endX} cy={y2} r={r}
                  onPointerDown={(ev) => startPull(ev, { mode: "end", t: selected, from: [x1, y1], at: [endX, y2], over: null })}
                >
                  <title>Потяните на другой выход, чтобы сменить сцену назначения</title>
                </circle>
              )}
            </>
          );
        })()}
        {pull && pull.mode === "start" && pull.over && (() => {
          const src = startOfKey(pull.over);
          const b = frameOf(s, scene, "zone" in src ? { kind: "zone", id: src.zone } : { kind: "field", id: src.field });
          return b ? <rect className="tb-simed-exits__zonedrop" x={b.x} y={b.y} width={b.w} height={b.h} /> : null;
        })()}
        {ghost && (
          <line
            className="tb-simed-exitlink is-drag"
            x1={ghost[0][0]} y1={ghost[0][1]} x2={ghost[1][0]} y2={ghost[1][1]}
            markerEnd={`url(#${markerId("var(--ou-accent-default)")})`}
          />
        )}
        {pull && (
          <line
            className="tb-simed-exitlink is-drag"
            x1={pull.mode === "start" ? pull.at[0] : pull.from[0]}
            y1={pull.mode === "start" ? pull.at[1] : pull.from[1]}
            x2={pull.mode === "start" ? pull.to[0] : pull.at[0]}
            y2={pull.mode === "start" ? pull.to[1] : pull.at[1]}
            markerEnd={`url(#${markerId("var(--ou-accent-default)")})`}
          />
        )}
      </svg>
      {enterUsed && <span className="tb-simed-exits__enter" style={{ left: pct(enterAt[0], size.w), top: "50%" }} title="Вход на сцену" />}
      {entryList.map((en, i) => (
        <span
          key={`ep${en.id ?? "start"}`}
          className={`tb-simed-entry${en.id ? "" : " tb-simed-entry--start"}`}
          style={{ right: `calc(100% + ${ENTRY_LEN + 10}px)`, top: pct(top + i * gap, size.h) }}
          title={en.tip}
          {...open(en.id)}
        >
          <span className="tb-simed-exit__ico"><Icon name={en.id ? "log-in" : "circle-play"} size={14} /></span>
          <span className="tb-simed-exit__text">{en.title}</span>
          {en.count > 1 && <span className="tb-simed-exit__count">{en.count}</span>}
        </span>
      ))}
      {marks}
      {exits.map((e) => {
        const kind = "scene" in e.to ? "goto" : "finish" in e.to ? "finish" : "fail";
        const target = "scene" in e.to ? e.to.scene : null;
        const key = targetKey(e.to);
        const linked = !!selected && targetKey(selected.to) === key;
        const drop = pull?.over === key;
        return (
          <span
            key={`x${key}`}
            data-exit={key}
            className={`tb-simed-exit tb-simed-exit--${kind}${linked ? " is-linked" : ""}${drop ? " is-drop" : ""}`}
            style={{ left: `calc(100% + ${PLAQUE_GAP}px)`, top: pct(rows.get(targetKey(e.to)) ?? size.h / 2, size.h) }}
            title={`${targetTitle(v, e.to)}: ${eventsText(s, v, e.via)}`}
            {...open(target)}
          >
            <span className="tb-simed-exit__ico" style={{ color: kind === "goto" ? undefined : targetColor(e.to) }}><Icon name={targetIcon(e.to)} size={14} /></span>
            <span className="tb-simed-exit__text">{targetTitle(v, e.to)}</span>
            {e.via.length > 1 && <span className="tb-simed-exit__count">{e.via.length}</span>}
          </span>
        );
      })}
      {keys.map((kb) => {
        const [x, y] = keyAt(kb.id);
        return (
          <span key={`k${kb.id}`} className="tb-simed-exits__key" style={{ left: pct(x, size.w), top: pct(y, size.h) }} title="Сочетание клавиш сцены">
            <span className="ou-kbd">{kb.keys}</span>
          </span>
        );
      })}
      {showNew && (
        <span
          data-exit={NEW_EXIT}
          className={`tb-simed-exit tb-simed-exit--new${pull?.over === NEW_EXIT || ask?.kind === "scene" ? " is-drop" : ""}`}
          style={{ left: `calc(100% + ${PLAQUE_GAP}px)`, top: pct(newY, size.h) }}
        >
          <span className="tb-simed-exit__ico"><Icon name="plus" size={14} /></span>
          <span className="tb-simed-exit__text">Выход на сцену…</span>
        </span>
      )}
      {port && !pull && (
        <span
          className="tb-simed-exitport"
          style={{ left: pct(port.at[0], size.w), top: pct(port.at[1], size.h) }}
          title="Потяните к выходу, чтобы добавить реакцию «Перейти на сцену»"
          onPointerDown={(ev) => startPull(ev, { mode: "new", event: port.event, from: port.at, at: port.at, over: null })}
        />
      )}
      {askMenu && (
        // The menu is portalled to the page, yet its React events still bubble through the layer to the canvas, which
        // would take a press on an item for a click on the scene and drop the selection: they stop here.
        <span
          style={{ display: "contents" }}
          onPointerDown={(ev) => ev.stopPropagation()}
          onMouseDown={(ev) => ev.stopPropagation()}
          onClick={(ev) => ev.stopPropagation()}
          onDoubleClick={(ev) => ev.stopPropagation()}
          onContextMenu={(ev) => ev.stopPropagation()}
          onKeyDown={(ev) => ev.stopPropagation()}
        >
          {askMenu}
        </span>
      )}
    </div>
  );
}

/**
 * The legend of the layer (cards 6.16, 10.34): its marks are deliberately not those of the routes — neutral plaques
 * with scene names, grey links, red only for a fail.
 *
 * @returns The legend.
 */
export function ExitsLegend() {
  const item = (sample: React.ReactNode, label: string) => (
    <span className="tb-simed-scenelegend__item">{sample}{label}</span>
  );
  const ico = (name: string, color?: string) => <span style={{ display: "inline-flex", color: color ?? "var(--ou-fg-default)" }}><Icon name={name} size={14} /></span>;
  return (
    <div className="tb-simed-scenelegend" aria-label="Легенда слоя «Входы и выходы»">
      {item(ico("log-in"), "вход: сцена, откуда приходят")}
      {item(ico("circle-play", "var(--ou-accent-default)"), "старт прогона")}
      {item(ico("arrow-right"), "выход: сцена назначения")}
      {item(ico("circle-x", "var(--ou-error-default)"), "провал")}
      {item(<span className="tb-simed-linesample" />, "переход без условия")}
      {item(<span className="tb-simed-linesample is-dashed" />, "с условием, «иначе» или задержкой")}
    </div>
  );
}
