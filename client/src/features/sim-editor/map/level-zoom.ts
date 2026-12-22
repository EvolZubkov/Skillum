/**
 * @module features/sim-editor/map/level-zoom
 * @description The scale of a second level of the map (plan «Переходы», decision К9; cards 10.14, 10.34): both levels
 * — the milestones of a route and the entries and exits of a scene — open fitted into their field, and scale like the
 * canvas: «−» and «+» step through the scales of the canvas, the list picks one, «Вписать в окно» and Ctrl+0 fit again.
 * The toolbar shows the real scale of the level. A level scaled past its fit scrolls. The handle is the one of the map
 * ({@link MapViewHandle}), so the window sends the same commands to whichever of them is open.
 */
import { useEffect, useImperativeHandle, useLayoutEffect, useState, type Ref, type RefObject } from "react";
import { nextZoom, ZOOM_MAX, ZOOM_MIN } from "../canvas/geometry";
import type { MapViewHandle } from "./map-view";

/** What {@link useLevelZoom} gives the level. */
export interface LevelZoom {
  /** The scale the level is drawn at: CSS pixels per scene pixel. */
  k: number;
  /** The level is scaled past its fit: its field scrolls. */
  zoomed: boolean;
  /** The width of the field, CSS pixels; `0` before it is measured. */
  boxW: number;
}

/**
 * The scale of a second level.
 *
 * @param box - The field the scene is drawn in.
 * @param fitOf - The scale that fits the scene into a field of this size.
 * @param deps - What the fit depends on besides the size of the field (the size of the scene).
 * @param ref - The handle the window zooms the level with.
 * @param onScale - Told the scale whenever it changes, for the toolbar.
 * @returns The scale.
 */
export function useLevelZoom(
  box: RefObject<HTMLDivElement | null>,
  fitOf: (w: number, h: number) => number,
  deps: readonly unknown[],
  ref: Ref<MapViewHandle> | undefined,
  onScale: ((k: number) => void) | undefined,
): LevelZoom {
  const [fit, setFit] = useState(0.5);
  const [boxW, setBoxW] = useState(0);
  // `null` — fitted: the scale follows the field.
  const [zoom, setZoom] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => {
      setBoxW(el.clientWidth);
      setFit(fitOf(el.clientWidth, el.clientHeight));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // The fit is measured again when the scene changes; `fitOf` is a new function each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  const k = zoom ?? fit;
  const clamp = (v: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v));
  useImperativeHandle(ref, () => ({
    fit: () => setZoom(null),
    zoom: (dir) => setZoom(clamp(nextZoom(k, dir))),
    zoomTo: (scale) => setZoom(clamp(scale)),
  }), [k]);
  useEffect(() => {
    onScale?.(k);
  }, [k, onScale]);
  return { k, zoomed: zoom !== null && zoom > fit + 1e-6, boxW };
}
