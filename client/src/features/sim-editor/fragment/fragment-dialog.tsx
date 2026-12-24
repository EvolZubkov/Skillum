/**
 * @module features/sim-editor/fragment/fragment-dialog
 * @description The window «Вырезать фрагмент» (plan Э9; cards 12.13, 12.14, 12.15, 12.27, 12.28; decision 42). On the
 * left the source with the frame of the cut and the zoom under it — «−», the scale with its presets, «+», «Вписать в
 * окно», Ctrl and the mouse wheel zoom at the pointer. On the right the name, the shape (rectangle, ellipse, polygon),
 * the frame «X, Y, Ш, В», the transparent colour — the pipette with a lens over the source, the tolerance and «Только
 * фон, соединённый с краем» —, the result on a checkerboard and its size; a mark also tells how its frame compares.
 * The frame is dragged by its body and eight markers, the arrows nudge it; a polygon is drawn and edited as a polygon
 * zone is (decision 79). Enter — «Создать изображение», Esc — first the pipette or the unfinished polygon, then the
 * window. The window only cuts: what happens to the image is the caller's.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import { Banner, Button, ColorPicker, FormField, IconButton, Input, ModalDialog, SegmentedControl, Select, Slider, Switch, Text } from "@skillum/ui-kit";
import type { Box, MediaItem, Scenario } from "@shared/sim/contract";
import { drawLens, hexOf, LENS_PIXELS, LENS_ZOOM } from "../canvas/pipette";
import { FORBIDDEN_NAME, imagesIn, NAME_ERRORS } from "../gallery/media-model";
import { FrameFields } from "../inspector/fields";
import { Icon } from "../window/icons";
import { cutFragment, DEFAULT_CUT_TOLERANCE, MAX_CUT_TOLERANCE, type CutKey, type CutPoint, type CutRect, type CutShape, type Pixels } from "./cut";
import { aboutSize, loadPixels, pixelsCanvas } from "./encode";
import {
  canClose, clampFrame, fitPolygon, insertVertex, moveFrame, moveVertex, nudgeFrame, polygonBox, rectPolygon, removeVertex, resizeFrame,
  type FrameHandle,
} from "./frame";
import { markSizeLine, type FragmentSource } from "./target";

/** The shapes of the cut, in the order of the buttons. */
type ShapeKind = CutShape["kind"];

/** The fixed scales of the zoom, percent. */
export const FRAGMENT_ZOOMS = [10, 25, 50, 75, 100, 150, 200, 300, 400, 600, 800];

/** The hint under the zoom while a polygon is drawn (card 12.27). */
export const drawHint = (n: number) => `Вершин ${n} · замкнуть: клик по первой вершине, двойной клик или Enter · Esc — отменить фигуру`;

/** The screen pixels around a vertex that still hit it. */
const HIT = 6;

/** The eight markers of the frame, with where each sits in the frame, percent. */
const HANDLES: { h: FrameHandle; x: number; y: number }[] = [
  { h: "nw", x: 0, y: 0 }, { h: "n", x: 50, y: 0 }, { h: "ne", x: 100, y: 0 }, { h: "w", x: 0, y: 50 },
  { h: "e", x: 100, y: 50 }, { h: "sw", x: 0, y: 100 }, { h: "s", x: 50, y: 100 }, { h: "se", x: 100, y: 100 },
];

/**
 * The next fixed scale from a scale.
 *
 * @param now - The scale, percent.
 * @param dir - `1` larger, `-1` smaller.
 * @returns The scale.
 */
export function fragmentZoomStep(now: number, dir: 1 | -1): number {
  if (dir > 0) return FRAGMENT_ZOOMS.find((x) => x > now) ?? FRAGMENT_ZOOMS[FRAGMENT_ZOOMS.length - 1];
  return [...FRAGMENT_ZOOMS].reverse().find((x) => x < now) ?? FRAGMENT_ZOOMS[0];
}

/**
 * Whether a name for a new image is wrong in its folder: the messages of renaming (card 12.21).
 *
 * @param s - The scenario.
 * @param folder - The folder of the new image.
 * @param name - The name.
 * @returns The message, or `null`.
 */
export function fragmentNameError(s: Scenario, folder: string | undefined, name: string): string | null {
  const t = name.trim();
  if (!t) return NAME_ERRORS.empty;
  if (FORBIDDEN_NAME.test(t)) return NAME_ERRORS.chars;
  if (imagesIn(s, folder).some((m) => m.title === t)) return NAME_ERRORS.taken;
  return null;
}

/** What the window hands back. */
export interface FragmentResult {
  pixels: Pixels;
  name: string;
  frame: CutRect;
}

/** Props of {@link FragmentDialog}. */
export interface FragmentDialogProps {
  scenario: Scenario;
  source: FragmentSource;
  /** The title of the folder the image goes to, for a cut without a slot. */
  folderTitle: string;
  /** The option of a mark, for «Как рамка отметки варианта «Почта»». */
  optionLabel?: string;
  mediaUrl: (file: string) => string;
  /** «Создать изображение»: resolves when the image is stored, `false` when it was not. */
  onCreate: (r: FragmentResult) => Promise<boolean>;
  onClose: () => void;
}

/** A drag in progress over the source. */
type Drag =
  | { kind: "move"; from: CutPoint; start: CutRect }
  | { kind: "resize"; handle: FrameHandle; from: CutPoint; start: CutRect }
  | { kind: "vertex"; i: number };

/**
 * The window «Вырезать фрагмент».
 *
 * @param p - The source and what happens to the cut.
 * @returns The window.
 */
export function FragmentDialog(p: FragmentDialogProps) {
  const m: MediaItem = p.source.media;
  const size = useMemo(() => ({ w: m.w, h: m.h }), [m.w, m.h]);
  const [pixels, setPixels] = useState<Pixels | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState(p.source.name);
  const [shape, setShape] = useState<ShapeKind>("rect");
  const [frame, setFrame] = useState<CutRect>(() => clampFrame(p.source.frame, size));
  const [points, setPoints] = useState<CutPoint[]>([]);
  const [closed, setClosed] = useState(true);
  const [pointer, setPointer] = useState<CutPoint | null>(null);
  const [vertex, setVertex] = useState<number | null>(null);
  const [key, setKey] = useState<CutKey | null>(null);
  const [picking, setPicking] = useState(false);
  const [lens, setLens] = useState<{ x: number; y: number; at: CutPoint; hex: string } | null>(null);
  const [zoom, setZoom] = useState<number | "fit">(p.source.zoom ?? "fit");
  const [fitPct, setFitPct] = useState(100);
  const [bytes, setBytes] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const lensRef = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);
  const anchor = useRef<{ at: CutPoint; screen: [number, number] } | null>(null);

  const url = p.mediaUrl(m.file);
  useEffect(() => {
    let live = true;
    void loadPixels(url).then((px) => { if (!live) return; if (px) setPixels(px); else setFailed(true); });
    return () => { live = false; };
  }, [url]);
  const sourceCanvas = useMemo(() => (pixels ? pixelsCanvas(pixels) : null), [pixels]);

  // The fitted scale follows the size of the view.
  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) setFitPct(Math.max(1, Math.floor(Math.min(r.width / m.w, r.height / m.h) * 100)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [m.w, m.h]);
  const pct = zoom === "fit" ? fitPct : zoom;
  const k = pct / 100;

  // A zoomed source opens on the frame; a zoom at the pointer keeps the pixel under it.
  useLayoutEffect(() => {
    const el = view.current;
    if (!el || zoom === "fit") return;
    const a = anchor.current;
    anchor.current = null;
    if (a) {
      el.scrollLeft = a.at[0] * k - a.screen[0];
      el.scrollTop = a.at[1] * k - a.screen[1];
      return;
    }
    el.scrollLeft = (frame.x + frame.w / 2) * k - el.clientWidth / 2;
    el.scrollTop = (frame.y + frame.h / 2) * k - el.clientHeight / 2;
    // Only a change of the scale moves the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom]);

  const zoomTo = useCallback((next: number | "fit", at?: { at: CutPoint; screen: [number, number] }) => {
    anchor.current = at ?? null;
    setZoom(next);
  }, []);

  const cutShape: CutShape = shape === "polygon" ? { kind: "polygon", points } : { kind: shape };
  const ready = !!pixels && (shape !== "polygon" || (closed && points.length >= 3));
  const cut = useMemo(
    () => (pixels && ready ? cutFragment(pixels, frame, cutShape, key) : null),
    // `cutShape` is rebuilt from `shape` and `points`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pixels, ready, frame, shape, points, key],
  );

  useEffect(() => {
    setBytes(null);
    if (!cut) return undefined;
    const c = preview.current ? pixelsCanvas(cut, preview.current) : null;
    if (!c) return undefined;
    let live = true;
    const t = window.setTimeout(() => c.toBlob((b) => { if (live && b) setBytes(b.size); }, "image/png"), 200);
    return () => { live = false; window.clearTimeout(t); };
  }, [cut]);

  useEffect(() => {
    if (lens && lensRef.current && sourceCanvas) drawLens(lensRef.current, sourceCanvas, lens.at[0], lens.at[1]);
  }, [lens, sourceCanvas]);

  const nameError = fragmentNameError(p.scenario, p.source.folder, name);
  const canCreate = !!cut && !nameError && !busy;

  const create = useCallback(async () => {
    if (!cut || nameError || busy) return;
    setBusy(true);
    const ok = await p.onCreate({ pixels: cut, name: name.trim(), frame });
    if (!ok) setBusy(false);
  }, [cut, nameError, busy, p, name, frame]);

  /** Starts a new polygon, or ends drawing with the figure closed. */
  const chooseShape = (next: ShapeKind) => {
    if (next === shape) return;
    if (next === "polygon") {
      setPoints([]);
      setClosed(false);
    } else if (shape === "polygon") {
      if (closed && points.length >= 3) setFrame(clampFrame(polygonBox(points), size));
      setClosed(true);
    }
    setVertex(null);
    setShape(next);
  };

  /** Closes the polygon being drawn. */
  const closePolygon = useCallback(() => {
    if (!canClose(points)) return;
    setClosed(true);
    setPointer(null);
    setFrame(clampFrame(polygonBox(points), size));
  }, [points, size]);

  /** Drops the polygon being drawn: the figure takes the corners of the frame (card 12.27). */
  const cancelPolygon = useCallback(() => {
    setPoints(rectPolygon(frame));
    setClosed(true);
    setPointer(null);
  }, [frame]);

  const setFrameFields = (b: Box) => {
    if (shape === "polygon" && closed && points.length >= 3) {
      const r = clampFrame(b, size);
      setPoints(fitPolygon(points, r));
      setFrame(r);
    } else setFrame(clampFrame(b, size));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      const typing = el?.closest("input, textarea, [contenteditable='true']");
      if (e.key === "Escape") {
        e.stopPropagation();
        e.preventDefault();
        if (picking) { setPicking(false); setLens(null); return; }
        if (shape === "polygon" && !closed) { cancelPolygon(); return; }
        p.onClose();
        return;
      }
      // Enter in a field of the frame commits the field; in the name it makes the image.
      if (e.key === "Enter" && !el?.closest("button") && !(typing && el?.getAttribute("aria-label") !== "Имя")) {
        e.preventDefault();
        e.stopPropagation();
        if (shape === "polygon" && !closed) closePolygon();
        else void create();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === "0" || e.key === "+" || e.key === "=" || e.key === "-")) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "0") zoomTo("fit");
        else zoomTo(fragmentZoomStep(pct, e.key === "-" ? -1 : 1));
        return;
      }
      if (typing) return;
      if ((e.key === "Delete" || e.key === "Backspace") && shape === "polygon" && closed && vertex !== null) {
        const next = removeVertex(points, vertex);
        if (next) { setPoints(next); setVertex(null); setFrame(clampFrame(polygonBox(next), size)); }
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key.startsWith("Arrow") && ready) {
        const moved = nudgeFrame(frame, e.key, e.shiftKey, size);
        if (!moved) return;
        e.preventDefault();
        e.stopPropagation();
        if (shape === "polygon") setPoints(fitPolygon(points, moved));
        setFrame(moved);
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [picking, shape, closed, points, vertex, frame, size, pct, ready, p, create, closePolygon, cancelPolygon, zoomTo]);

  /** The pixel of the source under the pointer. */
  const at = (e: { clientX: number; clientY: number }): CutPoint => {
    const r = stage.current!.getBoundingClientRect();
    return [Math.max(0, Math.min(m.w, (e.clientX - r.left) / k)), Math.max(0, Math.min(m.h, (e.clientY - r.top) / k))];
  };

  const near = (a: CutPoint, b: CutPoint) => Math.hypot((a[0] - b[0]) * k, (a[1] - b[1]) * k) <= HIT;

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !pixels) return;
    const pt = at(e);
    if (picking) {
      const i = (Math.floor(pt[1]) * pixels.width + Math.floor(pt[0])) * 4;
      if (i >= 0 && i + 2 < pixels.data.length) {
        setKey((old) => ({ color: hexOf(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]), tolerance: old?.tolerance ?? DEFAULT_CUT_TOLERANCE, edgeOnly: old?.edgeOnly ?? true }));
      }
      setPicking(false);
      setLens(null);
      return;
    }
    if (shape === "polygon" && !closed) {
      if (points.length >= 3 && near(pt, points[0])) { closePolygon(); return; }
      const last = points[points.length - 1];
      if (last && near(pt, last)) return;
      setPoints([...points, [Math.round(pt[0]), Math.round(pt[1])]]);
      return;
    }
    const target = e.target as HTMLElement;
    const handle = target.dataset.handle as FrameHandle | undefined;
    const v = target.dataset.vertex;
    const mid = target.dataset.mid;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (v !== undefined) { setVertex(Number(v)); drag.current = { kind: "vertex", i: Number(v) }; return; }
    if (mid !== undefined) {
      const i = Number(mid);
      const next = insertVertex(points, i);
      setPoints(next);
      setVertex(i + 1);
      drag.current = { kind: "vertex", i: i + 1 };
      return;
    }
    if (handle && shape !== "polygon") { drag.current = { kind: "resize", handle, from: pt, start: frame }; return; }
    const inside = pt[0] >= frame.x && pt[0] <= frame.x + frame.w && pt[1] >= frame.y && pt[1] <= frame.y + frame.h;
    setVertex(null);
    if (inside) drag.current = { kind: "move", from: pt, start: frame };
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!pixels) return;
    const pt = at(e);
    if (picking) {
      const host = view.current!.parentElement!.getBoundingClientRect();
      const i = (Math.floor(pt[1]) * pixels.width + Math.floor(pt[0])) * 4;
      const hex = i >= 0 && i + 2 < pixels.data.length ? hexOf(pixels.data[i], pixels.data[i + 1], pixels.data[i + 2]) : "";
      setLens({ x: e.clientX - host.left, y: e.clientY - host.top, at: pt, hex });
      return;
    }
    if (shape === "polygon" && !closed) { setPointer(pt); return; }
    const d = drag.current;
    if (!d) return;
    if (d.kind === "vertex") {
      const next = moveVertex(points, d.i, pt, size);
      setPoints(next);
      setFrame(clampFrame(polygonBox(next), size));
      return;
    }
    const dx = Math.round(pt[0] - d.from[0]);
    const dy = Math.round(pt[1] - d.from[1]);
    if (d.kind === "move") {
      const moved = moveFrame(d.start, dx, dy, size);
      if (shape === "polygon") setPoints((pts) => fitPolygon(pts, moved));
      setFrame(moved);
    } else setFrame(resizeFrame(d.start, d.handle, dx, dy, size));
  };

  const onUp = () => { drag.current = null; };

  const onDouble = (e: React.MouseEvent<HTMLDivElement>) => {
    if (shape !== "polygon") return;
    if (!closed) { closePolygon(); return; }
    const v = (e.target as HTMLElement).dataset.vertex;
    if (v === undefined) return;
    const next = removeVertex(points, Number(v));
    if (next) { setPoints(next); setVertex(null); setFrame(clampFrame(polygonBox(next), size)); }
  };

  const onWheel = (e: ReactWheelEvent<HTMLDivElement>) => {
    if (!(e.ctrlKey || e.metaKey) || !stage.current || !view.current) return;
    e.preventDefault();
    const v = view.current.getBoundingClientRect();
    zoomTo(fragmentZoomStep(pct, e.deltaY > 0 ? -1 : 1), { at: at(e), screen: [e.clientX - v.left, e.clientY - v.top] });
  };

  const zoomOptions = [
    { value: "fit", label: zoom === "fit" ? `${fitPct} %` : "Вписать в окно" },
    ...FRAGMENT_ZOOMS.map((x) => ({ value: String(x), label: `${x} %` })),
  ];

  // The frame and the polygon, scaled to the view.
  const sx = (v: number) => v * k;
  const dim = shape === "polygon"
    ? (closed && points.length >= 3 ? `M0,0H${sx(m.w)}V${sx(m.h)}H0Z M${points.map(([x, y]) => `${sx(x)},${sx(y)}`).join(" L")}Z` : null)
    : shape === "ellipse"
      ? `M0,0H${sx(m.w)}V${sx(m.h)}H0Z M${sx(frame.x)},${sx(frame.y + frame.h / 2)} a${sx(frame.w / 2)},${sx(frame.h / 2)} 0 1,0 ${sx(frame.w)},0 a${sx(frame.w / 2)},${sx(frame.h / 2)} 0 1,0 ${-sx(frame.w)},0Z`
      : `M0,0H${sx(m.w)}V${sx(m.h)}H0Z M${sx(frame.x)},${sx(frame.y)}h${sx(frame.w)}v${sx(frame.h)}h${-sx(frame.w)}Z`;

  const mark = p.source.markSize && cut ? markSizeLine({ w: cut.width, h: cut.height }, p.source.markSize, p.optionLabel) : null;
  const where = p.source.slot ?? `новое изображение в папке «${p.folderTitle}»`;

  return (
    <ModalDialog
      open
      size="xl"
      className="tb-simed-frag"
      title="Вырезать фрагмент"
      description={`Источник: «${m.title}» · ${m.w} × ${m.h} · ${where}`}
      closeOnEsc={false}
      onClose={p.onClose}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" leadingIcon={<Icon name="crop" />} disabled={!canCreate} loading={busy} onClick={() => void create()}>Создать изображение</Button>
        </>
      )}
    >
      <div className="tb-simed-frag__body">
        <div className="ou-stack ou-stack--gap-2 tb-simed-frag__left">
          <div className="tb-simed-frag__host">
            <div ref={view} className={`tb-simed-frag__view${zoom === "fit" ? "" : " is-zoomed"}`} onWheel={onWheel}>
              {failed && <Text variant="body-s" tone="muted">Изображение не загрузилось</Text>}
              <div
                ref={stage}
                className={`tb-simed-frag__stage${picking ? " is-picking" : ""}${shape === "polygon" && !closed ? " is-drawing" : ""}${k >= 2 ? " is-pixelated" : ""}`}
                style={{ width: sx(m.w), height: sx(m.h) }}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerLeave={() => { if (picking) setLens(null); }}
                onDoubleClick={onDouble}
                data-testid="fragment-stage"
              >
                <img src={url} alt="" draggable={false} />
                <svg className="tb-simed-frag__over" width={sx(m.w)} height={sx(m.h)} aria-hidden="true">
                  {dim && <path className="tb-simed-frag__dim" d={dim} fillRule="evenodd" />}
                  {shape === "rect" && <rect className="tb-simed-frag__line" x={sx(frame.x)} y={sx(frame.y)} width={sx(frame.w)} height={sx(frame.h)} />}
                  {shape === "ellipse" && (
                    <>
                      <ellipse className="tb-simed-frag__line" cx={sx(frame.x + frame.w / 2)} cy={sx(frame.y + frame.h / 2)} rx={sx(frame.w / 2)} ry={sx(frame.h / 2)} />
                      <rect className="tb-simed-frag__bounds" x={sx(frame.x)} y={sx(frame.y)} width={sx(frame.w)} height={sx(frame.h)} />
                    </>
                  )}
                  {shape === "polygon" && closed && points.length >= 3 && (
                    <polygon className="tb-simed-frag__line" points={points.map(([x, y]) => `${sx(x)},${sx(y)}`).join(" ")} />
                  )}
                  {shape === "polygon" && !closed && points.length > 0 && (
                    <>
                      <polyline className="tb-simed-frag__line" points={points.map(([x, y]) => `${sx(x)},${sx(y)}`).join(" ")} />
                      {pointer && <line className="tb-simed-frag__draft" x1={sx(points[points.length - 1][0])} y1={sx(points[points.length - 1][1])} x2={sx(pointer[0])} y2={sx(pointer[1])} />}
                    </>
                  )}
                </svg>
                {shape !== "polygon" && HANDLES.map((h) => (
                  <span
                    key={h.h}
                    className={`tb-simed-frag__handle tb-simed-frag__handle--${h.h}`}
                    data-handle={h.h}
                    style={{ left: sx(frame.x) + (sx(frame.w) * h.x) / 100, top: sx(frame.y) + (sx(frame.h) * h.y) / 100 }}
                  />
                ))}
                {shape === "polygon" && points.map(([x, y], i) => (
                  <span
                    key={`v${i}`}
                    className={`tb-simed-handle${vertex === i ? " is-active" : ""}`}
                    data-vertex={closed ? i : undefined}
                    title={!closed && i === 0 ? "Замкнуть фигуру" : undefined}
                    style={{ left: sx(x), top: sx(y) }}
                  />
                ))}
                {shape === "polygon" && closed && points.map(([x, y], i) => {
                  const [nx, ny] = points[(i + 1) % points.length];
                  return <span key={`m${i}`} className="tb-simed-handle tb-simed-handle--mid" data-mid={i} style={{ left: sx((x + nx) / 2), top: sx((y + ny) / 2) }} />;
                })}
              </div>
            </div>
            {picking && lens && (
              <div className="tb-simed-lens" style={{ left: lens.x, top: lens.y }} aria-hidden="true">
                <span className="tb-simed-lens__glass">
                  <canvas ref={lensRef} width={LENS_PIXELS * LENS_ZOOM} height={LENS_PIXELS * LENS_ZOOM} />
                </span>
                <span className="tb-simed-lens__hex">{lens.hex}</span>
              </div>
            )}
          </div>
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
              <IconButton icon={<Icon name="minus" size={16} />} aria-label="Уменьшить (Ctrl + −)" title="Уменьшить (Ctrl + −)" size="s" onClick={() => zoomTo(fragmentZoomStep(pct, -1))} />
              <span style={{ display: "inline-flex", ["--ou-select-min-width" as string]: "100px" }}>
                <Select size="s" aria-label="Масштаб" value={zoom === "fit" ? "fit" : String(zoom)} options={zoomOptions} onChange={(v) => zoomTo(v === "fit" ? "fit" : Number(v))} />
              </span>
              <IconButton icon={<Icon name="plus" size={16} />} aria-label="Увеличить (Ctrl + +)" title="Увеличить (Ctrl + +)" size="s" onClick={() => zoomTo(fragmentZoomStep(pct, 1))} />
              <IconButton icon={<Icon name="maximize" size={16} />} aria-label="Вписать в окно (Ctrl + 0)" title="Вписать в окно (Ctrl + 0)" size="s" onClick={() => zoomTo("fit")} />
            </div>
            <span className="ou-grow" />
            {shape === "polygon" && !closed && <Text variant="caption" tone="muted">{drawHint(points.length)}</Text>}
          </div>
        </div>
        <div className="ou-stack ou-stack--gap-4">
          <FormField label="Имя" error={nameError ?? undefined}>
            <Input fullWidth value={name} aria-label="Имя" onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField label="Форма">
            <SegmentedControl
              size="s"
              iconOnly
              aria-label="Форма"
              value={shape}
              items={[
                { value: "rect", label: "Прямоугольник", icon: <Icon name="square" size={16} /> },
                { value: "ellipse", label: "Эллипс", icon: <Icon name="circle" size={16} /> },
                { value: "polygon", label: "Многоугольник", icon: <Icon name="pentagon" size={16} /> },
              ]}
              onChange={(v) => chooseShape(v as ShapeKind)}
            />
          </FormField>
          <FormField label="Рамка">
            <FrameFields box={frame} onCommit={setFrameFields} />
          </FormField>
          <FormField label="Прозрачный цвет">
            {key ? (
              <div className="ou-stack ou-stack--gap-2">
                <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                  <ColorPicker value={key.color} aria-label="Прозрачный цвет" onChange={(c) => { if (/^#[0-9A-Fa-f]{6}$/.test(c)) setKey({ ...key, color: c.toUpperCase() }); }} />
                  <IconButton icon={<Icon name="pipette" size={14} />} aria-label="Взять цвет пипеткой" title="Взять цвет пипеткой" size="s" active={picking} onClick={() => setPicking(!picking)} />
                  <span className="ou-grow" />
                  <IconButton icon={<Icon name="x" size={14} />} aria-label="Убрать прозрачный цвет" title="Убрать прозрачный цвет" size="s" onClick={() => setKey(null)} />
                </div>
                <Slider label="Допуск" min={0} max={MAX_CUT_TOLERANCE} value={key.tolerance} onChange={(v) => setKey({ ...key, tolerance: v as number })} />
                <Switch size="s" label="Только фон, соединённый с краем" checked={key.edgeOnly} onChange={(e) => setKey({ ...key, edgeOnly: e.target.checked })} />
              </div>
            ) : (
              <div className="ou-stack ou-stack--row ou-stack--ai-center">
                <Button variant="ghost" size="s" leadingIcon={<Icon name="pipette" />} aria-pressed={picking} onClick={() => setPicking(!picking)}>Взять цвет пипеткой</Button>
              </div>
            )}
          </FormField>
          <FormField label="Результат">
            {cut
              ? <div className="tb-simed-frag__result"><canvas ref={preview} aria-label="Результат на прозрачном фоне" /></div>
              : <Text variant="body-s" tone="muted">Появится, когда фигура замкнута</Text>}
          </FormField>
          <div className="ou-stack ou-stack--gap-1">
            <Text variant="body-s" tone="muted">{`PNG · ${frame.w} × ${frame.h}${bytes !== null ? ` · ${aboutSize(bytes)}` : ""}`}</Text>
            {mark && !mark.warn && <Text variant="caption" tone="muted">{mark.text}</Text>}
            {mark?.warn && <Banner tone="warning" size="sm" role="status" description={mark.text} />}
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
