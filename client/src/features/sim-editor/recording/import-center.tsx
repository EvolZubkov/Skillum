/**
 * @module features/sim-editor/recording/import-center
 * @description The middle of the import window, plan of the recording import, stage И2, tasks Р14 and Р15 (cards 19.6,
 * 19.20, 19.21):
 *
 * - **A frame** as the recording has it, fitted into the column.
 * - **A skipped frame**, dimmed under the line «Кадр в сценарий не идёт…».
 * - **A candidate to replace** beside the frame used in its scene: the areas where they differ outlined on both. Over
 *   the pair the switch of the loupe (Z): while it is on, the loupe follows the pointer on one frame and stands at the
 *   same point of the other, the wheel changes its enlargement from ×2 to ×8.
 * - **A fragment beside its scene** (stage И3, task Р21, card 19.28): the same pair, the frame of the fragment on both;
 *   dragging it or its handles on either side moves it on both.
 */
import {
  useState, type CSSProperties, type MouseEvent, type PointerEvent as ReactPointerEvent, type WheelEvent,
} from "react";
import { IconButton, Tag, Text } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import type { Rect } from "./compare";
import { HANDLES, dragRect } from "./import-frame";
import { clampRect } from "./import-places";
import type { RecFrame } from "./schema";
import { clock } from "./plan";

/** The size of the lens, CSS px. */
const LENS = 160;

/** The least and the greatest enlargement of the loupe. */
export const LOUPE_MIN = 2;
export const LOUPE_MAX = 8;

/** The style of a rectangle in frame pixels, as a share of the frame. */
const boxStyle = (r: Rect, s: { w: number; h: number }): CSSProperties => ({
  left: `${(r.x / s.w) * 100}%`,
  top: `${(r.y / s.h) * 100}%`,
  width: `${(r.w / s.w) * 100}%`,
  height: `${(r.h / s.h) * 100}%`,
});

/** Props of {@link FrameView}. */
export interface FrameViewProps {
  /** The frame, or a scene of the scenario (card 19.42): only its size and number are read. */
  frame: Pick<RecFrame, "id" | "size">;
  url: string | undefined;
  /** Dimmed: a skipped frame. */
  dim?: boolean;
  /** The text of the image; default «Кадр N». */
  alt?: string;
}

/** One frame of the recording fitted into the middle of the window. */
export function FrameView({ frame, url, dim, alt }: FrameViewProps) {
  const ar = frame.size.w / frame.size.h;
  return (
    <div className={`tb-simed-recview${dim ? " tb-simed-recskip" : ""}`}>
      <div className="tb-simed-canvas" style={{ "--tb-rec-ar": String(ar) } as CSSProperties}>
        {url && <img className="tb-simed-recimg" src={url} alt={alt ?? `Кадр ${frame.id}`} />}
      </div>
    </div>
  );
}

/** One side of a comparison: a frame of the recording or the image of a scene of the scenario. */
export interface CompareSide {
  /** What it shows, for `data-frame`: the frame number, or the scene. */
  id: string;
  size: { w: number; h: number };
  url: string | undefined;
  /** The line under it: «Кадр 6 · 0:05 · в сцене». */
  caption: string;
  alt: string;
}

/** Props of {@link CompareView}. */
export interface CompareViewProps {
  /** The image of the scene. */
  left: CompareSide;
  /** The selected frame. */
  right: CompareSide;
  /** The areas where they differ. */
  rects: readonly Rect[];
  /** The lines over the pair. */
  notes: readonly string[];
  /** The loupe: on, and its enlargement. */
  loupe: { on: boolean; k: number };
  onLoupe: (loupe: { on: boolean; k: number }) => void;
  /** The frame of a fragment, on both and dragged on either (card 19.28); absent — a candidate. */
  fragment?: { rect: Rect; onRect: (r: Rect) => void };
}

/**
 * A frame beside the image of its scene: a candidate (card 19.21), a fragment (card 19.28).
 *
 * @param p - The two images, their difference and the loupe.
 * @returns The comparison.
 */
export function CompareView(p: CompareViewProps) {
  const [point, setPoint] = useState<{ fx: number; fy: number; w: number; h: number } | null>(null);
  const [drag, setDrag] = useState<{ handle: number | null; from: { x: number; y: number }; now: Rect } | null>(null);
  const size = p.right.size;
  const ar = p.left.size.w / p.left.size.h;
  const move = (e: MouseEvent<HTMLDivElement>) => {
    if (!p.loupe.on) return;
    const b = e.currentTarget.getBoundingClientRect();
    if (!b.width || !b.height) return;
    setPoint({ fx: (e.clientX - b.left) / b.width, fy: (e.clientY - b.top) / b.height, w: b.width, h: b.height });
  };
  const wheel = (e: WheelEvent<HTMLDivElement>) => {
    if (!p.loupe.on) return;
    e.preventDefault();
    const k = Math.min(LOUPE_MAX, Math.max(LOUPE_MIN, p.loupe.k + (e.deltaY < 0 ? 1 : -1)));
    if (k !== p.loupe.k) p.onLoupe({ ...p.loupe, k });
  };
  /** A point of the pointer in frame pixels, by the canvas it is over. */
  const at = (e: { clientX: number; clientY: number; currentTarget: Element }) => {
    const canvas = e.currentTarget.closest(".tb-simed-canvas");
    const b = canvas?.getBoundingClientRect();
    if (!b || !b.width || !b.height) return { x: 0, y: 0 };
    return { x: ((e.clientX - b.left) / b.width) * size.w, y: ((e.clientY - b.top) / b.height) * size.h };
  };
  const start = (e: ReactPointerEvent<HTMLElement>, handle: number | null) => {
    if (e.button !== 0 || !p.fragment) return;
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* jsdom has no capture */ }
    setDrag({ handle, from: at(e), now: p.fragment.rect });
  };
  const dragTo = (e: ReactPointerEvent<HTMLElement>) => {
    if (!drag || !p.fragment) return;
    const now = at(e);
    const r = dragRect(p.fragment.rect, drag.handle, now.x - drag.from.x, now.y - drag.from.y);
    setDrag({ ...drag, now: clampRect(r, size) });
  };
  const end = () => {
    if (!drag || !p.fragment) return;
    setDrag(null);
    const r = drag.now;
    const o = p.fragment.rect;
    if (r.x !== o.x || r.y !== o.y || r.w !== o.w || r.h !== o.h) p.fragment.onRect(r);
  };
  const lens = (s: CompareSide) => {
    if (!p.loupe.on || !point) return null;
    const { fx, fy, w, h } = point;
    const k = p.loupe.k;
    const x = fx * w;
    const y = fy * h;
    // Beside the point: to its left near the right edge, above it near the bottom.
    const left = x + 24 + LENS > w ? x - 24 - LENS : x + 24;
    const top = y + 24 + LENS > h ? y - 24 - LENS : y + 24;
    const style: CSSProperties = {
      left, top,
      backgroundImage: s.url ? `url("${s.url}")` : undefined,
      backgroundSize: `${w * k}px ${h * k}px`,
      backgroundPosition: `${LENS / 2 - x * k}px ${LENS / 2 - y * k}px`,
    };
    return (
      <div className="tb-simed-recloupe" style={style} aria-hidden="true">
        <span className="tb-simed-recloupe__cross" />
      </div>
    );
  };
  const frag = p.fragment ? (drag?.now ?? p.fragment.rect) : null;
  const one = (s: CompareSide) => (
    <div className="ou-stack ou-stack--gap-1">
      <div
        className="tb-simed-canvas"
        style={{ "--tb-rec-ar": String(ar) } as CSSProperties}
        data-frame={s.id}
        onMouseMove={move}
        onMouseLeave={() => setPoint(null)}
        onWheel={wheel}
      >
        {s.url && <img className="tb-simed-recimg" src={s.url} alt={s.alt} draggable={false} />}
        {p.rects.map((r) => (
          <div key={`${r.x}:${r.y}:${r.w}:${r.h}`} className="tb-simed-recwin tb-simed-recwin--diff"
            style={boxStyle(r, size)} />
        ))}
        {frag && (
          <div className="tb-simed-recwin tb-simed-recfrag" style={boxStyle(frag, size)} title="Рамка фрагмента"
            data-place="fragment" onPointerDown={(e) => start(e, null)} onPointerMove={dragTo} onPointerUp={end}
            onPointerCancel={() => setDrag(null)}>
            {HANDLES.map(([hx, hy], i) => (
              <span
                key={i}
                className={`tb-simed-handle${hx === 0.5 || hy === 0.5 ? " tb-simed-handle--mid" : ""}`}
                style={{ left: `${hx * 100}%`, top: `${hy * 100}%` }}
                data-handle={i}
                onPointerDown={(e) => start(e, i)}
                onPointerMove={dragTo}
                onPointerUp={end}
              />
            ))}
            <span className="tb-simed-zone__tag tb-simed-recwin__tag--below">
              <Tag size="s" tone="info">{`фрагмент · ${frag.w} × ${frag.h}`}</Tag>
            </span>
          </div>
        )}
        {lens(s)}
      </div>
      <Text variant="body-s" tone="muted">{s.caption}</Text>
    </div>
  );
  return (
    <>
      <div className="ou-stack ou-stack--gap-0">
        {p.notes.map((n) => <Text key={n} variant="body-s" tone="muted">{n}</Text>)}
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <IconButton
          icon={<Icon name="zoom-in" size={16} />}
          aria-label="Лупа · Z"
          title="Лупа · Z"
          size="s"
          aria-pressed={p.loupe.on}
          onClick={() => p.onLoupe({ ...p.loupe, on: !p.loupe.on })}
        />
        <Text variant="caption" tone="muted">
          {p.loupe.on
            ? `Лупа × ${p.loupe.k} · идёт за мышью по обоим кадрам · колесо — увеличение · Z — выключить`
            : "Лупа · Z"}
        </Text>
      </div>
      <div className="tb-simed-reccompare">
        {one(p.left)}
        {one(p.right)}
      </div>
    </>
  );
}

/**
 * A frame of the recording as one side of a comparison.
 *
 * @param f - The frame.
 * @param url - Its address.
 * @param label - «в сцене», «кандидат», «фрагмент».
 * @returns The side.
 */
export function frameSide(f: RecFrame, url: string | undefined, label: string): CompareSide {
  const caption = `Кадр ${f.id} · ${clock(f.t)} · ${label}`;
  return { id: String(f.id), size: f.size, url, caption, alt: `Кадр ${f.id}` };
}
