/**
 * @module features/sim-editor/canvas/focus-layer
 * @description The keyboard layer of the canvas (plan Э7, task 4; cards 7.2, 7.6). «Показывать порядок обхода»: a
 * number at the corner of every target of the Tab order and a line through their middles from a start circle to an
 * arrow. «Показывать вид в фокусе»: the object in focus looks as the player draws it — a zone's own image in focus
 * (`focusMedia`) over its frame, or the ring of «Вид информационной системы» (`look.focusRing`) in its shape.
 */
import type { CSSProperties } from "react";
import type { Box, Scenario, Scene, Zone } from "@shared/sim/contract";
import { focusOrder } from "@shared/sim/focus";
import { DEFAULT_RING } from "@shared/sim/field-look";
import { frameOf, type ObjectRef } from "../document/objects";

/** The ring of the player when the look sets none (`shared/sim/player`). */
const RING = DEFAULT_RING;

/**
 * The object a target of the order names.
 *
 * @param target - `zone:<id>` or `field:<field>`.
 * @returns The reference.
 */
const refOf = (target: string): ObjectRef =>
  target.startsWith("field:") ? { kind: "field", id: target.slice(6) } : { kind: "zone", id: target.slice(5) };

/** Props of {@link FocusLayer}. */
export interface FocusLayerProps {
  scenario: Scenario;
  scene: Scene;
  /** The scene size in device pixels. */
  size: { w: number; h: number };
  /** The numbers and the line of the order. */
  order: boolean;
  /** The target whose look in focus is shown, if any. */
  focused: string | null;
  boxStyle: (b: Box) => CSSProperties;
  /** A unique id of the arrow marker: one page may hold several canvases. */
  markerId: string;
}

/**
 * The order and the look in focus over the scene.
 *
 * @param p - The scene and what to show.
 * @returns The layer.
 */
export function FocusLayer(p: FocusLayerProps) {
  const { scenario: s, scene } = p;
  const targets = p.order
    ? focusOrder(scene).map((t) => ({ t, f: frameOf(s, scene, refOf(t)) })).filter((x): x is { t: string; f: Box } => x.f !== undefined)
    : [];
  const pts = targets.map(({ f }) => [f.x + f.w / 2, f.y + f.h / 2] as const);
  let look = null;
  if (p.focused) {
    const f = frameOf(s, scene, refOf(p.focused));
    const zone: Zone | undefined = p.focused.startsWith("zone:") ? scene.zones?.find((z) => z.id === p.focused!.slice(5)) : undefined;
    const media = zone?.focusMedia ? s.media.find((m) => m.id === zone.focusMedia) : undefined;
    const ring = { ...RING, ...s.look?.focusRing };
    if (f && media) look = <img className="tb-simed-focusimg" src={media.file} alt="" draggable={false} style={p.boxStyle(f)} />;
    else if (f) {
      const round = zone?.shape === "ellipse" ? "50%" : zone && zone.shape !== "polygon" && zone.radius ? `${zone.radius}px` : undefined;
      look = (
        <span
          className="tb-simed-focusring"
          style={{ ...p.boxStyle(f), outline: `${ring.width}px solid ${ring.color}`, outlineOffset: `${ring.offset}px`, borderRadius: round }}
        />
      );
    }
  }
  return (
    <>
      {look}
      {pts.length > 1 && (
        <svg className="tb-simed-overlay" viewBox={`0 0 ${p.size.w} ${p.size.h}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <marker id={p.markerId} markerUnits="userSpaceOnUse" markerWidth="44" markerHeight="44" viewBox="0 0 10 10" refX="8" refY="5" orient="auto">
              <path className="tb-simed-line__end" d="M0,0 L10,5 L0,10 z" />
            </marker>
          </defs>
          <polyline className="tb-simed-line tb-simed-line--focus" points={pts.map((q) => q.join(",")).join(" ")} markerEnd={`url(#${p.markerId})`} />
          <circle className="tb-simed-line__start" cx={pts[0][0]} cy={pts[0][1]} r={12} />
        </svg>
      )}
      {targets.map(({ t, f }, i) => (
        <span key={t} className="tb-simed-numhost" style={p.boxStyle(f)}>
          <span className="tb-simed-num tb-simed-num--focus">{String(i + 1)}</span>
        </span>
      ))}
    </>
  );
}
