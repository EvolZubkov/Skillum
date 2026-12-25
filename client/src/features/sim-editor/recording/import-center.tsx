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
 */
import { useState, type CSSProperties, type MouseEvent, type WheelEvent } from "react";
import { IconButton, Text } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import type { Rect } from "./compare";
import type { RecFrame } from "./schema";
import { clock } from "./plan";

/** The size of the lens, CSS px. */
const LENS = 160;

/** The least and the greatest enlargement of the loupe. */
export const LOUPE_MIN = 2;
export const LOUPE_MAX = 8;

/** The style of a rectangle in frame pixels, as a share of the frame. */
const boxStyle = (r: Rect, f: RecFrame): CSSProperties => ({
  left: `${(r.x / f.size.w) * 100}%`,
  top: `${(r.y / f.size.h) * 100}%`,
  width: `${(r.w / f.size.w) * 100}%`,
  height: `${(r.h / f.size.h) * 100}%`,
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

/** Props of {@link CompareView}. */
export interface CompareViewProps {
  /** The frame used in the scene. */
  image: RecFrame;
  /** The selected candidate. */
  frame: RecFrame;
  url: (frame: number) => string | undefined;
  /** The areas where they differ. */
  rects: readonly Rect[];
  /** «Отличается одна область 120 × 32 px». */
  note: string;
  /** The loupe: on, and its enlargement. */
  loupe: { on: boolean; k: number };
  onLoupe: (loupe: { on: boolean; k: number }) => void;
}

/**
 * A candidate beside the frame used in its scene (card 19.21).
 *
 * @param p - The two frames, their difference and the loupe.
 * @returns The comparison.
 */
export function CompareView(p: CompareViewProps) {
  const [point, setPoint] = useState<{ fx: number; fy: number; w: number; h: number } | null>(null);
  const ar = p.image.size.w / p.image.size.h;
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
  const lens = (f: RecFrame) => {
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
      backgroundImage: p.url(f.id) ? `url("${p.url(f.id)}")` : undefined,
      backgroundSize: `${w * k}px ${h * k}px`,
      backgroundPosition: `${LENS / 2 - x * k}px ${LENS / 2 - y * k}px`,
    };
    return (
      <div className="tb-simed-recloupe" style={style} aria-hidden="true">
        <span className="tb-simed-recloupe__cross" />
      </div>
    );
  };
  const one = (f: RecFrame, label: string) => (
    <div className="ou-stack ou-stack--gap-1">
      <div
        className="tb-simed-canvas"
        style={{ "--tb-rec-ar": String(ar) } as CSSProperties}
        data-frame={f.id}
        onMouseMove={move}
        onMouseLeave={() => setPoint(null)}
        onWheel={wheel}
      >
        {p.url(f.id) && <img className="tb-simed-recimg" src={p.url(f.id)} alt={`Кадр ${f.id}`} />}
        {p.rects.map((r) => (
          <div key={`${r.x}:${r.y}:${r.w}:${r.h}`} className="tb-simed-recwin tb-simed-recwin--diff"
            style={boxStyle(r, f)} />
        ))}
        {lens(f)}
      </div>
      <Text variant="body-s" tone="muted">{`Кадр ${f.id} · ${clock(f.t)} · ${label}`}</Text>
    </div>
  );
  return (
    <>
      <div className="ou-stack ou-stack--gap-0">
        <Text variant="body-s" tone="muted">{p.note}</Text>
        <Text variant="body-s" tone="muted">
          {`Пока не использован в сцене, в ней остаётся кадр ${p.image.id}; кадр ${p.frame.id} в сценарий не попадёт`}
        </Text>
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
        {one(p.image, "в сцене")}
        {one(p.frame, "кандидат")}
      </div>
    </>
  );
}
