/**
 * @module features/sim-editor/canvas/menu-layer
 * @description The menu layer of the canvas (plan Э7, task 5; cards 7.3 – 7.5, 7.8, 7.9). The selected place of a menu
 * shows the frames of its items, numbered in the order of the description; a level shows its picture where the player
 * puts it, with the frames of its items on it; a context menu shows its picture at the sample point with the pointer at
 * its corner and outlines the objects it opens on.
 *
 * «Расставить рамки» (card 7.5): a pad over the scene takes the pointer. Dragging draws the frame of the picked item;
 * when it is drawn the pick moves on to the next item without a frame. A click on a frame selects it for edits (card
 * 7.9): dragging moves it, a corner handle resizes it, the arrows move it by 1 px and with Shift by 10 px, Delete removes
 * it. Inside a level a frame stays inside the picture. Tab picks the next item, Enter ends, Esc drops the selection,
 * then ends. Every frame drawn, moved or removed is one edit of the window. A double click on the picture of a level or
 * of a context menu starts the mode as well (cards 7.4, 7.5): {@link pictureAt} finds the picture under the point.
 */
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Tag } from "@skillum/ui-kit";
import type { Box, MenuItemPlace, Scenario, Scene } from "@shared/sim/contract";
import { levelItems } from "../document/menus";
import { frameOf } from "../document/objects";
import { contextObjectTitle } from "../tree/tree-model";
import { Icon } from "../window/icons";

/** What the layer shows: a place (`level` absent), a level, or the root of a context menu (`level` = its menu id). */
export interface MenuView {
  menu: string;
  level?: string;
}

/** The pick of «Расставить рамки». */
export interface MenuPick extends MenuView {
  /** The item whose frame is drawn or edited. */
  item: string | null;
  /** The frame of the item is selected for edits, not drawn. */
  edit: boolean;
}

/** Props of {@link MenuLayer}. */
export interface MenuLayerProps {
  scenario: Scenario;
  scene: Scene;
  size: { w: number; h: number };
  view: MenuView;
  pick: MenuPick | null;
  boxStyle: (b: Box) => CSSProperties;
  /** A frame drawn, moved, resized (a box) or removed (`null`). */
  onFrame?: (item: string, frame: Box | null) => void;
  /** Another item picked; `edit` — its frame selected. */
  onPick?: (item: string | null, edit: boolean) => void;
  /** «Готово» (Enter) or the end of the mode (Esc without a selection). */
  onDone?: () => void;
}

/** A drag in progress: drawing from a point, moving or resizing a frame. */
type Drag =
  | { kind: "draw"; from: [number, number]; to: [number, number] }
  | { kind: "move"; item: string; start: [number, number]; base: Box; box: Box }
  | { kind: "size"; item: string; corner: number; base: Box; box: Box };

/** The four corners of a box, clockwise from the top left. */
const corners = (b: Box): [number, number][] => [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]];

/**
 * Keeps a box inside a bound.
 *
 * @param b - The box.
 * @param bound - The bound, if any.
 * @returns The box moved inside.
 */
function clampBox(b: Box, bound: Box | null): Box {
  if (!bound) return b;
  const w = Math.min(b.w, bound.w);
  const h = Math.min(b.h, bound.h);
  return { x: Math.min(Math.max(b.x, bound.x), bound.x + bound.w - w), y: Math.min(Math.max(b.y, bound.y), bound.y + bound.h - h), w, h };
}

/**
 * The picture of a level or of a context menu the layer shows, if a point of the scene lies on it: a double click there
 * starts «Расставить рамки» (cards 7.4, 7.5). A menu bar has no picture: its frames lie on the screenshot.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param view - What the layer shows.
 * @param pt - The point in scene pixels.
 * @returns The level to pick frames on (the id of a context menu for its root), or `null` — no picture there.
 */
export function pictureAt(s: Scenario, scene: Scene, view: MenuView, pt: [number, number]): { level: string } | null {
  const place = scene.menus?.find((x) => x.menu === view.menu);
  const def = s.menus?.find((m) => m.id === view.menu);
  if (!place || !def) return null;
  const levelId = view.level ?? (def.kind === "context" ? def.id : undefined);
  const level = levelId ? place.levels?.find((l) => l.item === levelId) : undefined;
  const media = level ? s.media.find((m) => m.id === level.media) : undefined;
  if (!levelId || !level || !media) return null;
  const inside = pt[0] >= level.x && pt[0] <= level.x + media.w && pt[1] >= level.y && pt[1] <= level.y + media.h;
  return inside ? { level: levelId } : null;
}

/**
 * The menu layer.
 *
 * @param p - The scene, the place shown and the pick.
 * @returns The layer.
 */
export function MenuLayer(p: MenuLayerProps) {
  const { scenario: s, scene, view, pick } = p;
  const pad = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const place = scene.menus?.find((x) => x.menu === view.menu);
  const def = s.menus?.find((m) => m.id === view.menu);
  useEffect(() => { if (pick) pad.current?.focus({ preventScroll: true }); }, [pick?.item, pick?.edit, pick !== null]);
  if (!place || !def) return null;
  const rootId = def.kind === "context" ? def.id : undefined;
  const levelId = view.level ?? rootId;
  const level = levelId ? place.levels?.find((l) => l.item === levelId) : undefined;
  const media = level ? s.media.find((m) => m.id === level.media) : undefined;
  const bound: Box | null = level && media ? { x: level.x, y: level.y, w: media.w, h: media.h } : null;
  const frames: MenuItemPlace[] = levelId ? level?.items ?? [] : place.items ?? [];
  const items = levelItems(s, view.menu, levelId);
  const titleOf = (id: string) => items.find((it) => it.id === id)?.title ?? id;
  const shown = (f: MenuItemPlace): Box => {
    if (drag && drag.kind !== "draw" && drag.item === f.item) return drag.box;
    return f;
  };

  /** A viewport point in scene pixels. */
  const atOf = (x: number, y: number): [number, number] => {
    const r = pad.current!.getBoundingClientRect();
    return [((x - r.left) / r.width) * p.size.w, ((y - r.top) / r.height) * p.size.h];
  };
  const hitFrame = (pt: [number, number]) =>
    [...frames].reverse().find((f) => pt[0] >= f.x && pt[0] <= f.x + f.w && pt[1] >= f.y && pt[1] <= f.y + f.h);
  const nextWithout = (after: string | null) => {
    const has = new Set(frames.map((f) => f.item));
    const start = after ? items.findIndex((it) => it.id === after) + 1 : 0;
    return [...items.slice(start), ...items.slice(0, start)].find((it) => !has.has(it.id) && it.id !== after)?.id ?? null;
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pick || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    pad.current?.setPointerCapture(e.pointerId);
    const pt = atOf(e.clientX, e.clientY);
    // A corner of the selected frame within 8 screen pixels resizes it.
    const cur = pick.item && pick.edit ? frames.find((x) => x.item === pick.item) : undefined;
    if (cur) {
      const tol = (8 * p.size.w) / pad.current!.getBoundingClientRect().width;
      const corner = corners(cur).findIndex(([cx, cy]) => Math.abs(cx - pt[0]) <= tol && Math.abs(cy - pt[1]) <= tol);
      if (corner >= 0) { setDrag({ kind: "size", item: cur.item, corner, base: cur, box: cur }); return; }
    }
    const hit = hitFrame(pt);
    if (hit) {
      p.onPick?.(hit.item, true);
      setDrag({ kind: "move", item: hit.item, start: pt, base: hit, box: hit });
      return;
    }
    if (pick.item && (!pick.edit || !frames.some((f) => f.item === pick.item))) setDrag({ kind: "draw", from: pt, to: pt });
    else p.onPick?.(nextWithout(pick.item), false);
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const pt = atOf(e.clientX, e.clientY);
    if (drag.kind === "draw") setDrag({ ...drag, to: pt });
    else if (drag.kind === "move") {
      const b = { ...drag.base, x: drag.base.x + pt[0] - drag.start[0], y: drag.base.y + pt[1] - drag.start[1] };
      setDrag({ ...drag, box: clampBox(b, bound) });
    } else {
      const c = corners(drag.base);
      const opp = c[(drag.corner + 2) % 4];
      const b = { x: Math.min(opp[0], pt[0]), y: Math.min(opp[1], pt[1]), w: Math.abs(pt[0] - opp[0]), h: Math.abs(pt[1] - opp[1]) };
      setDrag({ ...drag, box: clampBox(b, bound) });
    }
  };
  const onUp = () => {
    const d = drag;
    setDrag(null);
    if (!d || !pick) return;
    if (d.kind === "draw") {
      const b = clampBox({ x: Math.min(d.from[0], d.to[0]), y: Math.min(d.from[1], d.to[1]), w: Math.abs(d.to[0] - d.from[0]), h: Math.abs(d.to[1] - d.from[1]) }, bound);
      if (b.w < 4 || b.h < 4 || !pick.item) return;
      p.onFrame?.(pick.item, b);
      p.onPick?.(nextWithout(pick.item), false);
      return;
    }
    if (d.box.x !== d.base.x || d.box.y !== d.base.y || d.box.w !== d.base.w || d.box.h !== d.base.h) p.onFrame?.(d.item, d.box);
  };
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!pick) return;
    const f = pick.edit && pick.item ? frames.find((x) => x.item === pick.item) : undefined;
    const step = e.shiftKey ? 10 : 1;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (e.key === "Tab") {
      e.preventDefault();
      const i = items.findIndex((it) => it.id === pick.item);
      const next = items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length];
      if (next) p.onPick?.(next.id, frames.some((x) => x.item === next.id));
    } else if (e.key === "Enter") { e.preventDefault(); p.onDone?.(); }
    else if (e.key === "Escape") {
      e.preventDefault();
      if (pick.edit) p.onPick?.(nextWithout(null), false);
      else p.onDone?.();
    } else if (f && arrows[e.key]) {
      e.preventDefault();
      const [dx, dy] = arrows[e.key];
      p.onFrame?.(f.item, clampBox({ ...f, x: f.x + dx, y: f.y + dy }, bound));
    } else if (f && (e.key === "Delete" || e.key === "Backspace")) {
      e.preventDefault();
      p.onFrame?.(f.item, null);
      p.onPick?.(f.item, false);
    }
    e.stopPropagation();
  };

  const ons = def.kind === "context" ? (place.on ?? []) : [];
  const draft = drag?.kind === "draw"
    ? { x: Math.min(drag.from[0], drag.to[0]), y: Math.min(drag.from[1], drag.to[1]), w: Math.abs(drag.to[0] - drag.from[0]), h: Math.abs(drag.to[1] - drag.from[1]) }
    : null;
  return (
    <>
      {ons.filter((o) => o !== "scene").map((o) => {
        const id = o.slice(o.indexOf(":") + 1);
        const kind = o.startsWith("zone:") ? "zone" : o.startsWith("field:") ? "field" : "element";
        const f = frameOf(s, scene, { kind, id } as never);
        if (!f) return null;
        return (
          <div key={o} className="tb-simed-group" style={p.boxStyle(f)}>
            <span className="tb-simed-group__tag"><Tag tone="info" size="s">{`Открывается на: ${contextObjectTitle(s, scene, o)}`}</Tag></span>
          </div>
        );
      })}
      {level && media && <img className="tb-simed-menuimg" src={media.file} alt="" draggable={false} style={p.boxStyle({ x: level.x, y: level.y, w: media.w, h: media.h })} />}
      {rootId && level && (
        <span className="tb-simed-menupointer" style={p.boxStyle({ x: level.x - 8, y: level.y - 8, w: 56, h: 56 })} role="img" aria-label="Указатель: точка правого клика" title="Точка правого клика">
          <Icon name="mouse-pointer-2" size={20} />
        </span>
      )}
      {frames.map((f) => {
        const cur = pick?.item === f.item && pick.edit;
        const b = shown(f);
        const n = items.findIndex((it) => it.id === f.item) + 1;
        return (
          <div key={f.item} className={`tb-simed-hit is-selected${cur ? " is-current" : ""}`} style={p.boxStyle(b)} title={titleOf(f.item)}>
            <span className="tb-simed-num tb-simed-num--focus" style={levelId ? { top: "50%", transform: "translateY(-50%)", left: "calc(100% + var(--ou-space-1))" } : undefined}>{n || "?"}</span>
            {cur && corners({ x: 0, y: 0, w: 100, h: 100 }).map(([cx, cy], i) => (
              <span key={i} className="tb-simed-handle" style={{ left: `${cx}%`, top: `${cy}%` }} />
            ))}
          </div>
        );
      })}
      {draft && <div className="tb-simed-hit is-selected is-current" style={p.boxStyle(draft)} />}
      {pick && (
        <div
          ref={pad}
          className="tb-simed-pickpad"
          style={{ left: 0, top: 0, width: "100%", height: "100%" }}
          tabIndex={0}
          aria-label="Расстановка рамок пунктов"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => setDrag(null)}
          onKeyDown={onKey}
        />
      )}
    </>
  );
}
