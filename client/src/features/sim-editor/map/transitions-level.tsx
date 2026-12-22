/**
 * @module features/sim-editor/map/transitions-level
 * @description The second level of the map in the «Переходы» view (decision 126, addendum 2026-12-14; card 10.34):
 * the scene as it is, its zones faded, and over it the same layer of entries and exits as on the canvas of the scene
 * (decision П-7), read only. Milestones of the routes are not drawn: the views are never mixed. A click on a plaque of
 * an exit or an entry opens the second level of that scene; «Карта» in the crumbs and Esc lead back to the map. The
 * legend stands under the scene, with no line of hints (decision К9, card 10.34); the level opens fitted and scales like
 * the canvas ({@link useLevelZoom}).
 */
import { useCallback, useEffect, useRef, type Ref } from "react";
import { Breadcrumbs, Text } from "@skillum/ui-kit";
import type { Scenario, Variant } from "@shared/sim/contract";
import { boundsOf } from "@shared/sim/geometry";
import { sceneSize } from "../canvas/scene-canvas";
import { exitsGutter, ExitsLayer, ExitsLegend } from "../canvas/exits-layer";
import type { MapViewHandle } from "./map-view";
import { useLevelZoom } from "./level-zoom";
import { inTestRun } from "../keymap";

/** Props of {@link TransitionsLevel}. */
export interface TransitionsLevelProps {
  scenario: Scenario;
  device: Variant;
  scene: string;
  /** A plaque names another scene: its second level. */
  onOpenScene: (scene: string) => void;
  /** «Карта» in the crumbs and Esc. */
  onBack: () => void;
  /** The handle the window zooms the level with: the commands of the scale (decision К9). */
  handle?: Ref<MapViewHandle>;
  /** Told the scale of the level, for the toolbar. */
  onScale?: (k: number) => void;
}

/**
 * The second level in the «Переходы» view.
 *
 * @param p - The scene and the ways out.
 * @returns The view.
 */
export function TransitionsLevel(p: TransitionsLevelProps) {
  const { scenario, device } = p;
  const sc = device.scenes.find((x) => x.id === p.scene);
  const size = sceneSize(scenario, device.id);
  const box = useRef<HTMLDivElement>(null);
  const fitOf = useCallback((w: number, h: number) => {
    const gg = exitsGutter(w);
    return Math.max(0.05, Math.min((w - gg.left - gg.right) / size.w, (h - gg.bottom - 8) / size.h));
  }, [size.w, size.h]);
  const { k, zoomed, boxW } = useLevelZoom(box, fitOf, [size.w, size.h], p.handle, p.onScale);
  const g = exitsGutter(boxW);

  const back = p.onBack;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Under a test run Esc is the player's (card 11.2; stage К2, task 12).
      if (e.key !== "Escape" || document.querySelector(".ou-modal-root") || inTestRun()) return;
      e.preventDefault();
      e.stopPropagation();
      back();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [back]);

  if (!sc) return null;
  const title = sc.title ?? sc.id;
  const fw = size.w * k;
  const fh = size.h * k;
  return (
    <div className="tb-simed-level">
      <Breadcrumbs items={[{ label: "Карта", onClick: (e) => { e.preventDefault(); p.onBack(); } }, { label: title }]} />
      <div ref={box} className={`tb-simed-level__stage is-idle is-centered${zoomed ? " is-zoomed" : ""}`}>
        <div className="tb-simed-level__frame" style={{ width: fw, height: fh, margin: `0 ${g.right}px ${g.bottom}px ${g.left}px` }}>
          <div style={{ position: "absolute", inset: 0, width: size.w, height: size.h, transform: `scale(${k})`, transformOrigin: "0 0" }}>
            {(sc.elements ?? []).filter((el) => !el.hidden).map((el) => {
              const media = scenario.media.find((m) => m.id === el.media);
              if (!media) return null;
              return <img key={el.id} src={media.file} alt="" draggable={false} style={{ position: "absolute", left: el.x, top: el.y, width: el.w ?? media.w, height: el.h ?? media.h }} />;
            })}
            {(sc.zones ?? []).filter((z) => !z.hidden).map((z) => {
              const b = boundsOf(z);
              return (
                <span
                  key={z.id}
                  className="tb-simed-level__target"
                  style={{ left: b.x, top: b.y, width: b.w, height: b.h, borderRadius: z.shape === "ellipse" ? "50%" : undefined, borderWidth: 2 / k }}
                  title={z.title ?? z.id}
                />
              );
            })}
          </div>
          <ExitsLayer
            scenario={scenario}
            device={device}
            scene={sc}
            size={size}
            scale={k}
            style={{ left: 0, top: 0, width: fw, height: fh }}
            gutter={g}
            openOn="click"
            onOpenScene={p.onOpenScene}
          />
        </div>
      </div>
      <Text variant="caption" tone="muted">{`${title} · переходы выводятся из реакций сцены`}</Text>
      <ExitsLegend />
    </div>
  );
}
