/**
 * @module features/sim-editor/recording/import-frame
 * @description The frame of the import window with what can be fitted on it, plan of the recording import, stage И2,
 * task Р16 (cards 19.9–19.11, 19.13–19.18, 19.32):
 *
 * - **Drafts.** The draft zones of the clicks, dashed, the number of the click at the corner; the places of the draft
 *   fields, dashed; a draft fitted or confirmed is drawn solid. The points of the clicks of the selected visit — dots,
 *   a turn of the wheel — the badge with the mouse.
 * - **Selection.** A click selects a zone or a place: eight handles and the tag with its size. Dragging the body moves
 *   it, a handle — resizes it; the pointer released commits the new frame. The keys are the window's
 *   (`./import-window`).
 * - **«Добавить»** over the frame: «Зона» (R) and «Поле» (F); while one is on, a drag from corner to corner draws it,
 *   the release selects it.
 * - **The area of an autocompletion** on its frame: outlined, it becomes nothing.
 * - **A fragment** (stage И3, task Р21, cards 19.24, 19.25): cut — only the part of the frame inside the frame of the
 *   fragment is shown, in its proportions, not larger than its natural size, and everything on it counts from the frame
 *   (`view`); «Полный кадр» — the whole frame with the frame of the fragment to fit by dragging and by its handles
 *   (`fragment`), without handles while a zone or a place is selected.
 * - **The scrolled area of a wheel series** (stage И4, task Р25, card 19.38): the same frame with its handles, under
 *   its own name.
 */
import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { Button, Tag, Text } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import type { Rect } from "./compare";
import { MIN_SIDE, clampRect, type FramePoint, type Overlay } from "./import-places";
import type { RecFrame } from "./schema";

/** The tool of «Добавить». */
export type DrawTool = "zone" | "field";

/** The handles: their share of the width and the height of the frame. */
export const HANDLES: readonly (readonly [number, number])[] = [
  [0, 0], [0.5, 0], [1, 0], [0, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1],
];

/** The key of the frame of a fragment among what is dragged on the frame. */
export const FRAGMENT_KEY = "fragment";

/** The style of a rectangle in frame pixels, as a share of the part of the frame shown. */
const boxStyle = (r: Rect, v: Rect): CSSProperties => ({
  left: `${((r.x - v.x) / v.w) * 100}%`,
  top: `${((r.y - v.y) / v.h) * 100}%`,
  width: `${(r.w / v.w) * 100}%`,
  height: `${(r.h / v.h) * 100}%`,
});

/** The style of a point in frame pixels. */
const atStyle = (x: number, y: number, v: Rect): CSSProperties => ({
  left: `${((x - v.x) / v.w) * 100}%`,
  top: `${((y - v.y) / v.h) * 100}%`,
});

/**
 * A rectangle kept inside another one: the part of the frame shown, a fragment.
 *
 * @param r - The rectangle, frame px.
 * @param box - Where it must stay, frame px.
 * @returns The rectangle, whole pixels, at least {@link MIN_SIDE} a side.
 */
export function clampInto(r: Rect, box: Rect): Rect {
  const c = clampRect({ ...r, x: r.x - box.x, y: r.y - box.y }, { w: box.w, h: box.h });
  return { ...c, x: c.x + box.x, y: c.y + box.y };
}

/**
 * The frame after a drag: the body moves it, a handle moves its sides.
 *
 * @param r - The frame before the drag.
 * @param handle - The handle, or null for the body.
 * @param dx - The shift, frame px.
 * @param dy - The shift, frame px.
 * @returns The frame, not yet clamped.
 */
export function dragRect(r: Rect, handle: number | null, dx: number, dy: number): Rect {
  if (handle === null) return { ...r, x: r.x + dx, y: r.y + dy };
  const [hx, hy] = HANDLES[handle];
  let { x, y, w, h } = r;
  if (hx === 0) { x = Math.min(r.x + dx, r.x + r.w - MIN_SIDE); w = r.x + r.w - x; }
  if (hx === 1) w = Math.max(MIN_SIDE, r.w + dx);
  if (hy === 0) { y = Math.min(r.y + dy, r.y + r.h - MIN_SIDE); h = r.y + r.h - y; }
  if (hy === 1) h = Math.max(MIN_SIDE, r.h + dy);
  return { x, y, w, h };
}

/** The rectangle between two corners. */
export const spanRect = (a: { x: number; y: number }, b: { x: number; y: number }): Rect => ({
  x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y),
});

/** Props of {@link FrameEdit}. */
export interface FrameEditProps {
  frame: RecFrame;
  url: string | undefined;
  dim?: boolean;
  places: readonly Overlay[];
  points: readonly FramePoint[];
  /** The area of an autocompletion, or null. */
  suggest: Rect | null;
  selected: string | null;
  /** The line over the frame: how to fit the selected one or to draw, or null. */
  hint: string | null;
  /** The tool of «Добавить»; null — none. «Добавить» is not shown where nothing can be drawn. */
  tool: DrawTool | null;
  canDraw: boolean;
  onTool: (tool: DrawTool | null) => void;
  onSelect: (key: string | null) => void;
  onRect: (key: string, rect: Rect) => void;
  onDraw: (kind: DrawTool, rect: Rect) => void;
  /** The part of the frame shown, frame px: the cut of a fragment; absent — the whole frame. */
  view?: Rect;
  /**
   * The frame of a fragment to fit on the whole frame («Полный кадр»); `handles` — it is the one being fitted. `label`
   * names it on its tag and in its tip: the scrolled area of a wheel series (task Р25); absent — a fragment.
   */
  fragment?: { rect: Rect; handles: boolean; label?: string } | null;
  /** The places the frame of the fragment left outside, under the frame: a click selects one (task Р22). */
  outside?: readonly { key: string; text: string }[];
}

type Drag =
  | {
    kind: "move"; key: string; handle: number | null; from: { x: number; y: number }; rect: Rect; now: Rect;
    box: Rect | undefined;
  }
  | { kind: "draw"; from: { x: number; y: number }; now: Rect; box: Rect | undefined };

/**
 * The frame with its zones, places and points; fitted and drawn on.
 *
 * @param p - The frame, what lies on it and the handlers.
 * @returns The frame.
 */
export function FrameEdit(p: FrameEditProps) {
  const { frame: f } = p;
  const canvas = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const whole: Rect = { x: 0, y: 0, w: f.size.w, h: f.size.h };
  const v = p.view ?? whole;
  const ar = v.w / v.h;
  const toFrame = (e: { clientX: number; clientY: number }) => {
    const b = canvas.current?.getBoundingClientRect();
    if (!b || !b.width || !b.height) return { x: v.x, y: v.y };
    return {
      x: v.x + Math.max(0, Math.min(v.w, ((e.clientX - b.left) / b.width) * v.w)),
      y: v.y + Math.max(0, Math.min(v.h, ((e.clientY - b.top) / b.height) * v.h)),
    };
  };
  const capture = (e: ReactPointerEvent) => {
    try { canvas.current?.setPointerCapture?.(e.pointerId); } catch { /* jsdom has no capture */ }
  };
  const startMove = (e: ReactPointerEvent, o: Overlay, handle: number | null) => {
    if (e.button !== 0 || p.tool) return;
    e.stopPropagation();
    e.preventDefault();
    if (p.selected !== o.key && o.key !== FRAGMENT_KEY) p.onSelect(o.key);
    capture(e);
    setDrag({ kind: "move", key: o.key, handle, from: toFrame(e), rect: o.rect, now: o.rect, box: o.box });
  };
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if (!p.tool) { p.onSelect(null); return; }
    e.preventDefault();
    capture(e);
    const at = toFrame(e);
    // A drag begun inside the frame of a fragment stays inside it (card 19.24).
    const f = p.fragment?.rect;
    const box = f && at.x >= f.x && at.y >= f.y && at.x <= f.x + f.w && at.y <= f.y + f.h ? f : undefined;
    setDrag({ kind: "draw", from: at, now: { x: at.x, y: at.y, w: 0, h: 0 }, box });
  };
  const moveTo = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const at = toFrame(e);
    if (drag.kind === "draw") {
      const b = drag.box;
      const to = b ? { x: Math.max(b.x, Math.min(b.x + b.w, at.x)), y: Math.max(b.y, Math.min(b.y + b.h, at.y)) } : at;
      setDrag({ ...drag, now: spanRect(drag.from, to) });
      return;
    }
    const now = clampInto(dragRect(drag.rect, drag.handle, at.x - drag.from.x, at.y - drag.from.y), drag.box ?? v);
    setDrag({ ...drag, now });
  };
  const up = () => {
    if (!drag) return;
    setDrag(null);
    if (drag.kind === "draw") {
      if (p.tool && drag.now.w >= MIN_SIDE && drag.now.h >= MIN_SIDE) {
        p.onDraw(p.tool, clampInto(drag.now, drag.box ?? v));
      }
      return;
    }
    const r = drag.now;
    const o = drag.rect;
    if (r.x !== o.x || r.y !== o.y || r.w !== o.w || r.h !== o.h) p.onRect(drag.key, r);
  };
  const rectOf = (o: Overlay) => (drag?.kind === "move" && drag.key === o.key ? drag.now : o.rect);
  const hint = p.tool ? "тяните по кадру · Esc — отменить" : "тяните по кадру · R — зона, F — поле";
  return (
    <div className="ou-stack ou-stack--gap-2 tb-simed-recedit">
      {p.hint && <Text variant="body-s" tone="muted">{p.hint}</Text>}
      {p.canDraw && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          <Text variant="caption" tone="muted">Добавить</Text>
          {(["zone", "field"] as const).map((t) => (
            <Button
              key={t}
              variant={p.tool === t ? "secondary" : "ghost"}
              size="s"
              leadingIcon={<Icon name={t === "zone" ? "square" : "text-cursor-input"} />}
              title={t === "zone" ? "Зона · R" : "Поле · F"}
              aria-pressed={p.tool === t}
              onClick={() => p.onTool(p.tool === t ? null : t)}
            >
              {t === "zone" ? "Зона" : "Поле"}
            </Button>
          ))}
          <Text variant="caption" tone="muted">{hint}</Text>
        </div>
      )}
      <div className={`tb-simed-recview${p.dim ? " tb-simed-recskip" : ""}`}>
        <div
          ref={canvas}
          className={`tb-simed-canvas${p.tool ? " is-drawing" : ""}`}
          style={{ "--tb-rec-ar": String(ar), ...(p.view ? { maxWidth: `${v.w}px` } : {}) } as CSSProperties}
          data-frame={f.id}
          onPointerDown={down}
          onPointerMove={moveTo}
          onPointerUp={up}
          onPointerCancel={() => setDrag(null)}
        >
          {p.url && (
            <img className="tb-simed-recimg" src={p.url} alt={`Кадр ${f.id}`} draggable={false}
              style={p.view ? { ...boxStyle(whole, v), maxWidth: "none", maxHeight: "none" } : undefined} />
          )}
          {p.fragment && (() => {
            const o: Overlay = { key: FRAGMENT_KEY, kind: "zone", rect: p.fragment.rect, draft: false, added: false,
              num: null, tag: "", addedTag: null, title: p.fragment.label ?? "Рамка фрагмента" };
            const r = rectOf(o);
            return (
              <div className="tb-simed-recwin tb-simed-recfrag" style={boxStyle(r, v)} title={o.title}
                data-place={FRAGMENT_KEY} onPointerDown={(e) => startMove(e, o, null)}>
                {p.fragment.handles && HANDLES.map(([hx, hy], i) => (
                  <span
                    key={i}
                    className={`tb-simed-handle${hx === 0.5 || hy === 0.5 ? " tb-simed-handle--mid" : ""}`}
                    style={{ left: `${hx * 100}%`, top: `${hy * 100}%` }}
                    data-handle={i}
                    onPointerDown={(e) => startMove(e, o, i)}
                  />
                ))}
                <span className={`tb-simed-zone__tag${p.fragment.label ? "" : " tb-simed-recwin__tag--below"}`}>
                  <Tag size="s" tone="info">{`${p.fragment.label ?? "фрагмент"} · ${r.w} × ${r.h}`}</Tag>
                </span>
              </div>
            );
          })()}
          {p.suggest && (
            <div className="tb-simed-recwin tb-simed-recwin--diff" style={boxStyle(p.suggest, v)}>
              <span className="tb-simed-zone__tag">
                <Tag size="s" tone="warning">{`автодополнение · ${p.suggest.w} × ${p.suggest.h}`}</Tag>
              </span>
            </div>
          )}
          {p.places.map((o) => {
            const sel = p.selected === o.key;
            const r = rectOf(o);
            const base = o.kind === "zone" ? "tb-simed-zone" : "tb-simed-field";
            const cls = `${base}${o.draft ? ` ${base}--draft` : ""}${sel ? " is-selected" : ""}`;
            const tag = sel ? `${o.tag.replace(/ · \d+ × \d+$/, "")} · ${r.w} × ${r.h}` : o.addedTag;
            return (
              <div
                key={o.key}
                className={cls}
                style={boxStyle(r, v)}
                title={o.title}
                data-place={o.key}
                onPointerDown={(e) => startMove(e, o, null)}
              >
                {o.num !== null && <span className="tb-simed-num">{o.num}</span>}
                {sel && HANDLES.map(([hx, hy], i) => (
                  <span
                    key={i}
                    className={`tb-simed-handle${hx === 0.5 || hy === 0.5 ? " tb-simed-handle--mid" : ""}`}
                    style={{ left: `${hx * 100}%`, top: `${hy * 100}%` }}
                    data-handle={i}
                    onPointerDown={(e) => startMove(e, o, i)}
                  />
                ))}
                {tag && (
                  <span className="tb-simed-zone__tag tb-simed-recwin__tag--below">
                    <Tag size="s" tone={sel ? "accent" : "neutral"}>{tag}</Tag>
                  </span>
                )}
              </div>
            );
          })}
          {p.points.map((pt, i) => (
            <span key={i} className="tb-simed-recat" style={atStyle(pt.x, pt.y, v)} title={pt.title}>
              {pt.kind === "click"
                ? <span className="tb-simed-recdot" />
                : <span className="tb-simed-num tb-simed-num--derived"><Icon name="mouse" size={12} /></span>}
            </span>
          ))}
          {drag?.kind === "draw" && (
            <div
              className={`${p.tool === "field" ? "tb-simed-field" : "tb-simed-zone"} is-selected`}
              style={boxStyle(drag.now, v)}
            >
              <span className="tb-simed-zone__tag tb-simed-recwin__tag--below">
                <Tag size="s" tone="accent">{`${Math.round(drag.now.w)} × ${Math.round(drag.now.h)}`}</Tag>
              </span>
            </div>
          )}
        </div>
      </div>
      {!!p.outside?.length && (
        <div className="ou-stack ou-stack--gap-1">
          {p.outside.map((o) => (
            <div key={o.key} className="ou-stack ou-stack--row">
              <Button variant="ghost" size="s" leadingIcon={<Icon name="triangle-alert" />}
                aria-pressed={p.selected === o.key} onClick={() => p.onSelect(o.key)}>
                {o.text}
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
