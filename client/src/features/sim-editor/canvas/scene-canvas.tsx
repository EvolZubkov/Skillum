/**
 * @module features/sim-editor/canvas/scene-canvas
 * @description The canvas of a scene (plan Э3, tasks 3–5; decisions Э3-1, Э3-6, Э3-7; cards 4.1–4.4, 4.6–4.10): the
 * scene block in device pixels drawn at the scale of the window, elements as images in the order of `elements[]`, zones
 * of one look over them, polygons and the figure being drawn in one SVG layer, the markers of the selection. The
 * pointer selects, moves, resizes, draws zones of three shapes and edits the vertices of a polygon; Ctrl + wheel
 * zooms around the pointer, the wheel, Shift + wheel and Space + drag move the view. Every change of the document goes
 * through the window's reducer: the frames of a drag as a preview, the release as one edit (decision Э3-3). The line
 * over the canvas says what the author can do now; the line under it names the scene and counts its objects. A file
 * dragged from the computer replaces the image of the element it is dropped on, or becomes a new element (plan Э3, task 9).
 */
import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode,
} from "react";
import { Tag, Text, Tooltip } from "@skillum/ui-kit";
import { draggedMedia, draggingFiles } from "../gallery/gallery-view";
import type { Box, Scenario, Scene, Zone } from "@shared/sim/contract";
import type { Point } from "@shared/sim/geometry";
import { isTextField } from "../keymap";
import type { EditorAction } from "../document/editor-state";
import { addZone, frameOf, objectsInFrame, sceneOf, type ObjectRef } from "../document/objects";
import type { Selection } from "../document/selection";
import { boxHandles, boxesIntersect, edgeMidpoint, fitView, nextZoom, toScene, zoomAt, type View } from "./geometry";
import {
  closesDraft, dragDocument, elementAt, hasHandles, hitAt, isPolygon, marqueeFrame, statusLine, VERTEX_MIN_TIP, zoneOf,
  type CanvasSelection, type CanvasTool, type Drag, type Hit, type StatusFact,
} from "./gesture";

/** How far from a marker a press still takes it, CSS pixels. */
const HIT_PX = 8;
/** How far the pointer goes before a press becomes a drag, CSS pixels. */
const DRAG_PX = 3;

/** What the window can ask of the canvas. */
export interface SceneCanvasHandle {
  /** «Вписать в окно». */
  fit(): void;
  /** One step of the scale around the middle of the view. */
  zoom(dir: 1 | -1): void;
  /** A given scale around the middle of the view. */
  zoomTo(scale: number): void;
  /** Esc: drops the figure being drawn; `true` when there was one. */
  cancelDraw(): boolean;
  /** Enter: closes the figure being drawn; `true` when it was closed. */
  closeDraw(): boolean;
  /** The scene point in the middle of the view: where an object inserted from the menu bar goes. */
  center(): Point;
}

/** Props of {@link SceneCanvas}. */
export interface SceneCanvasProps {
  /** The document the window shows: the frame of a drag in progress, or the present one. */
  shown: Scenario;
  /** The present document, which a release changes. */
  present: Scenario;
  device: string;
  sceneId: string;
  selection: CanvasSelection;
  /** The selected vertex of the selected polygon. */
  vertex: number | null;
  tool: CanvasTool;
  showZones: boolean;
  dispatch: Dispatch<EditorAction>;
  /** After a zone is drawn the tool returns to «Выбор» (decision Э3-7). */
  onToolDone: () => void;
  /** The scale of the view, for the zoom control of the toolbar. */
  onScale: (scale: number) => void;
  /** A right click, or the menu key, on what lies under the pointer. */
  onContextMenu: (hit: Hit, client: { x: number; y: number }, at: Point) => void;
  /** A double click on a vertex removes it. */
  onRemoveVertex: () => void;
  /** What a menu open over the canvas speaks about, for the line over it. */
  status?: StatusFact | null;
  /** The tip «У зоны не может быть меньше трёх вершин» stands at the selected vertex. */
  vertexMin?: boolean;
  /** An image of the window dropped on the canvas: a new element with its top left corner at the point (card 12.2). */
  onDropMedia?: (media: string, at: Point) => void;
  /** Files dropped from the computer: the element under the point gets the first one, else it is a new element there. */
  onDropFiles?: (files: File[], at: Point, element: string | null) => void;
}

/**
 * The selection of the window for an object of a scene.
 *
 * @param device - The device.
 * @param scene - The scene.
 * @param ref - The object.
 * @returns The selection.
 */
export function selectionOf(device: string, scene: string, ref: ObjectRef): Selection {
  return ref.kind === "zone" ? { kind: "zone", device, scene, zone: ref.id } : { kind: "element", device, scene, element: ref.id };
}

/**
 * The objects of one scene among the selected ones.
 *
 * @param sel - Every selected object of the window, the primary last.
 * @param device - The device.
 * @param scene - The scene.
 * @returns The canvas selection.
 */
export function canvasSelection(sel: readonly Selection[], device: string, scene: string): CanvasSelection {
  const objects: ObjectRef[] = [];
  for (const w of sel) {
    if (w.kind === "zone" && w.device === device && w.scene === scene) objects.push({ kind: "zone", id: w.zone });
    if (w.kind === "element" && w.device === device && w.scene === scene) objects.push({ kind: "element", id: w.element });
  }
  return { objects, single: objects.length === 1 ? objects[0] : null };
}

/**
 * The size of a scene: the screen of its device in device pixels.
 *
 * @param s - The document.
 * @param device - The device.
 * @returns The size.
 */
export function sceneSize(s: Scenario, device: string): { w: number; h: number } {
  const v = s.variants.find((x) => x.id === device);
  const dpr = v?.dpr ?? 1;
  return { w: Math.round((v?.screen.w ?? 1920) * dpr), h: Math.round((v?.screen.h ?? 1200) * dpr) };
}

/**
 * The caption under the canvas: the scene, its id, its size and its objects (card 4.1).
 *
 * @param scene - The scene.
 * @param size - Its size.
 * @param drawn - Zones being drawn, not yet in the scene.
 * @returns The caption.
 */
export function sceneCaption(scene: Scene, size: { w: number; h: number }, drawn = 0): { title: string; id: string; rest: string } {
  const zones = (scene.zones?.length ?? 0) + drawn;
  return {
    title: scene.title ?? scene.id,
    id: scene.id,
    rest: ` · ${size.w} × ${size.h} · зон ${zones} · полей ${scene.fields?.length ?? 0} · сочетаний ${scene.keys?.length ?? 0}`,
  };
}

const same = (a: ObjectRef, b: ObjectRef) => a.kind === b.kind && a.id === b.id;

/** The canvas of a scene. */
export const SceneCanvas = forwardRef<SceneCanvasHandle, SceneCanvasProps>(function SceneCanvas(p, ref) {
  const { shown, present, device, sceneId, selection, vertex, tool, showZones, dispatch } = p;
  const size = sceneSize(shown, device);
  const stage = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View | null>(null);
  const fitted = useRef(true);
  const [draft, setDraft] = useState<Point[]>([]);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  // What the marquee touches while it is drawn: highlighted at once, selected on release (card 4.16).
  // With Shift the frame adds to the selection, so the selection stays highlighted too.
  const [marqueeHit, setMarqueeHit] = useState<{ refs: ObjectRef[]; add: boolean } | null>(null);
  const [dragVertex, setDragVertex] = useState<Point | null>(null);
  const [space, setSpace] = useState(false);
  const [ghost, setGhost] = useState<{ media: string; at: Point } | null>(null);
  // A file dragged over the canvas: the element it would replace, `null` for a new element.
  const [fileOver, setFileOver] = useState<{ element: string | null } | null>(null);
  const press = useRef<{ drag: Drag | { kind: "pan"; view: View; client: Point }; client: Point; moved: boolean } | null>(null);
  const props = useRef(p);
  props.current = p;

  const scene = sceneOf(shown, device, sceneId);
  const sceneW = size.w;
  const sceneH = size.h;

  const viewport = useCallback(() => {
    const r = stage.current?.getBoundingClientRect();
    return { w: r?.width ?? 0, h: r?.height ?? 0 };
  }, []);

  const applyView = useCallback((v: View) => {
    setView(v);
    props.current.onScale(v.scale);
  }, []);

  const fit = useCallback(() => {
    const vp = viewport();
    if (vp.w === 0 || vp.h === 0) return;
    fitted.current = true;
    applyView(fitView({ w: sceneW, h: sceneH }, vp, 0));
  }, [viewport, applyView, sceneW, sceneH]);

  // A new scene, or another size, opens fitted to the window (the legend of the wireframe: «По умолчанию сцена вписана
  // в окно целиком»).
  useLayoutEffect(() => {
    fit();
    setDraft([]);
    setMarquee(null);
  }, [device, sceneId, fit]);

  // While fitted, the scene follows the size of the view.
  useEffect(() => {
    const el = stage.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => { if (fitted.current) fit(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  const zoomAround = useCallback((scale: number, sx?: number, sy?: number) => {
    setView((v) => {
      if (!v) return v;
      const vp = viewport();
      const next = zoomAt(v, scale, sx ?? vp.w / 2, sy ?? vp.h / 2);
      fitted.current = false;
      props.current.onScale(next.scale);
      return next;
    });
  }, [viewport]);

  const closeDraft = useCallback((points: Point[]) => {
    const cur = props.current;
    if (points.length < 3) return false;
    const r = addZone(cur.present, cur.device, cur.sceneId, { shape: "polygon", points });
    setDraft([]);
    setPointer(null);
    if (!r) return false;
    const id = r.created[0].id;
    cur.dispatch({ type: "apply", label: "Добавить зону", run: () => r.scenario, select: selectionOf(cur.device, cur.sceneId, { kind: "zone", id }) });
    cur.onToolDone();
    return true;
  }, []);

  useImperativeHandle(ref, () => ({
    fit,
    zoom: (dir) => { if (view) zoomAround(nextZoom(view.scale, dir)); },
    zoomTo: (scale) => zoomAround(scale),
    cancelDraw: () => {
      if (draft.length === 0) return false;
      setDraft([]);
      setPointer(null);
      return true;
    },
    closeDraw: () => closeDraft(draft),
    center: () => {
      const vp = viewport();
      if (!view) return [0, 0];
      const [x, y] = toScene(view, vp.w / 2, vp.h / 2);
      return [Math.max(0, Math.round(x)), Math.max(0, Math.round(y))];
    },
  }), [fit, view, zoomAround, draft, closeDraft, viewport]);

  // A tool other than «Многоугольник» drops the figure being drawn.
  useEffect(() => { if (tool !== "polygon") setDraft([]); }, [tool]);

  // Ctrl + wheel zooms around the pointer, the wheel moves the view, Shift + wheel moves it sideways (decision Э3-6).
  useEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        setView((v) => {
          if (!v) return v;
          const next = zoomAt(v, v.scale * Math.pow(1.1, -e.deltaY / 100), e.clientX - r.left, e.clientY - r.top);
          fitted.current = false;
          props.current.onScale(next.scale);
          return next;
        });
        return;
      }
      const dx = e.shiftKey ? e.deltaY || e.deltaX : e.deltaX;
      const dy = e.shiftKey ? 0 : e.deltaY;
      fitted.current = false;
      setView((v) => (v ? { ...v, panX: v.panX - dx, panY: v.panY - dy } : v));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Space held moves the view by dragging, as in graphic editors.
  useEffect(() => {
    const free = () => !isTextField(document.activeElement) && !document.querySelector(".ou-modal-root");
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || !free()) return;
      const a = document.activeElement;
      if (a && a !== document.body && !stage.current?.contains(a)) return;
      e.preventDefault();
      setSpace(true);
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

  // Esc while a marquee is drawn drops it; the selection stays as it was (card 4.16).
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || press.current?.drag.kind !== "marquee") return;
      e.preventDefault();
      e.stopPropagation();
      press.current = null;
      setMarquee(null);
      setMarqueeHit(null);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, []);

  if (!scene || !view) {
    return <div ref={stage} className="tb-simed-view tb-simed-stage" />;
  }

  const scale = view.scale;
  const tol = HIT_PX / scale;
  const atOf = (clientX: number, clientY: number): Point => {
    const r = stage.current!.getBoundingClientRect();
    return toScene(view, clientX - r.left, clientY - r.top);
  };
  const base = sceneOf(present, device, sceneId) ?? scene;

  const select = (refs: ObjectRef[]) => {
    if (refs.length === 0) dispatch({ type: "select", where: { kind: "scene", device, scene: sceneId } });
    else if (refs.length === 1) dispatch({ type: "select", where: selectionOf(device, sceneId, refs[0]) });
    else dispatch({ type: "selectMany", items: refs.map((r) => selectionOf(device, sceneId, r)) });
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) return;
    stage.current?.focus({ preventScroll: true });
    const client: Point = [e.clientX, e.clientY];
    if (e.button === 1 || space) {
      e.preventDefault();
      press.current = { drag: { kind: "pan", view, client }, client, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    const at = atOf(e.clientX, e.clientY);
    if (tool === "polygon") {
      if (closesDraft(draft, at, tol)) { closeDraft(draft); return; }
      const last = draft[draft.length - 1];
      // The second press of a double click lands on the vertex just set: no second vertex there.
      if (last && Math.hypot(last[0] - at[0], last[1] - at[1]) <= tol) return;
      setDraft([...draft, [Math.round(at[0]), Math.round(at[1])]]);
      return;
    }
    let drag: Drag | null = null;
    if (tool === "rect" || tool === "ellipse") {
      drag = { kind: "draw", shape: tool, start: at };
    } else {
      const hit = hitAt(present, base, at, tol, selection);
      if (hit.kind === "vertex") {
        dispatch({ type: "selectVertex", index: hit.index });
        const z = zoneOf(base, hit.zone);
        if (z && isPolygon(z)) drag = { kind: "vertex", zone: z.id, index: hit.index, points: z.points, start: at };
      } else if (hit.kind === "mid") {
        const z = zoneOf(base, hit.zone);
        if (z && isPolygon(z)) drag = { kind: "mid", zone: z.id, edge: hit.edge, points: z.points, start: at };
      } else if (hit.kind === "handle") {
        const f = frameOf(present, base, hit.ref);
        if (f) drag = { kind: "resize", ref: hit.ref, handle: hit.handle, frame: f, start: at };
      } else if (hit.kind === "object" || hit.kind === "edge") {
        const r: ObjectRef = hit.kind === "edge" ? { kind: "zone", id: hit.zone } : hit.ref;
        const selected = selection.objects.some((x) => same(x, r));
        if (e.shiftKey) {
          dispatch({ type: "toggleSelect", where: selectionOf(device, sceneId, r) });
        } else {
          if (!selected) select([r]);
          else if (selection.single && vertex !== null) dispatch({ type: "selectVertex", index: null });
          drag = { kind: "move", refs: selected ? selection.objects : [r], start: at };
        }
      } else {
        drag = { kind: "marquee", start: at, add: e.shiftKey };
      }
    }
    if (drag) {
      press.current = { drag, client, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const at = atOf(e.clientX, e.clientY);
    if (tool === "polygon" && draft.length > 0) setPointer(at);
    const pr = press.current;
    if (!pr) return;
    if (!pr.moved && Math.hypot(e.clientX - pr.client[0], e.clientY - pr.client[1]) < DRAG_PX) return;
    pr.moved = true;
    const d = pr.drag;
    if (d.kind === "pan") {
      fitted.current = false;
      setView({ ...d.view, panX: d.view.panX + e.clientX - d.client[0], panY: d.view.panY + e.clientY - d.client[1] });
      return;
    }
    if (d.kind === "marquee") {
      const frame = marqueeFrame(d, at);
      setMarquee(frame);
      setMarqueeHit({ refs: frame ? objectsInFrame(present, base, frame, boxesIntersect) : [], add: d.add });
      return;
    }
    if (d.kind === "vertex") {
      const [vx, vy] = d.points[d.index];
      const dx = Math.round(at[0] - d.start[0]);
      const dy = Math.round(at[1] - d.start[1]);
      const [lx, ly] = e.shiftKey ? (Math.abs(dx) >= Math.abs(dy) ? [dx, 0] : [0, dy]) : [dx, dy];
      setDragVertex([vx + lx, vy + ly]);
    }
    const shift = e.shiftKey;
    dispatch({ type: "preview", run: (s) => dragDocument(d, s, device, sceneId, at, shift) });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const pr = press.current;
    press.current = null;
    setDragVertex(null);
    if (!pr) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const d = pr.drag;
    if (d.kind === "pan") return;
    const at = atOf(e.clientX, e.clientY);
    const shift = e.shiftKey;
    if (d.kind === "marquee") {
      setMarquee(null);
      setMarqueeHit(null);
      // A press without a drag is a click on the empty place: it drops the selection.
      if (!pr.moved) { if (!d.add) select([]); return; }
      const frame = marqueeFrame(d, at);
      if (!frame) return;
      const found = objectsInFrame(present, base, frame, boxesIntersect);
      const refs = d.add ? [...selection.objects, ...found.filter((r) => !selection.objects.some((x) => same(x, r)))] : found;
      select(refs);
      return;
    }
    if (!pr.moved) {
      dispatch({ type: "endPreview" });
      // A click on the middle of a side adds a vertex there (card 4.7).
      if (d.kind === "mid") {
        dispatch({ type: "apply", label: "Добавить вершину", run: (s) => dragDocument(d, s, device, sceneId, d.start, false) });
        dispatch({ type: "selectVertex", index: d.edge + 1 });
      }
      return;
    }
    if (d.kind === "draw") {
      const r = dragDocument(d, present, device, sceneId, at, shift);
      if (!r) { dispatch({ type: "endPreview" }); return; }
      const before = new Set((base.zones ?? []).map((z) => z.id));
      const created = sceneOf(r, device, sceneId)?.zones?.find((z) => !before.has(z.id));
      dispatch({ type: "apply", label: "Добавить зону", run: () => r, select: created ? selectionOf(device, sceneId, { kind: "zone", id: created.id }) : undefined });
      props.current.onToolDone();
      return;
    }
    const label = d.kind === "move" ? "Переместить" : d.kind === "resize" ? "Изменить размер" : d.kind === "vertex" ? "Переместить вершину" : "Добавить вершину";
    dispatch({ type: "apply", label, run: (s) => dragDocument(d, s, device, sceneId, at, shift) });
    if (d.kind === "mid") dispatch({ type: "selectVertex", index: d.edge + 1 });
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool === "polygon") { closeDraft(draft); return; }
    const at = atOf(e.clientX, e.clientY);
    const hit = hitAt(present, base, at, tol, selection);
    if (hit.kind === "vertex") p.onRemoveVertex();
  };

  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (tool === "polygon" && draft.length > 0) return;
    const at = atOf(e.clientX, e.clientY);
    const hit = hitAt(present, base, at, tol, selection);
    if (hit.kind === "object" && !selection.objects.some((x) => same(x, hit.ref))) select([hit.ref]);
    if (hit.kind === "empty" && selection.objects.length > 0) select([]);
    if (hit.kind === "vertex") dispatch({ type: "selectVertex", index: hit.index });
    p.onContextMenu(hit, { x: e.clientX, y: e.clientY }, [Math.round(at[0]), Math.round(at[1])]);
  };

  // ── Drawing ──
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const boxStyle = (b: Box): React.CSSProperties => ({ left: pct(b.x, sceneW), top: pct(b.y, sceneH), width: pct(b.w, sceneW), height: pct(b.h, sceneH) });
  const pointStyle = (pt: Point): React.CSSProperties => ({ left: pct(pt[0], sceneW), top: pct(pt[1], sceneH) });
  const handles = (b: Box) => boxHandles(b).map((h) => (
    <span key={h.handle} className="tb-simed-handle" style={{ left: pct(h.x - b.x, b.w || 1), top: pct(h.y - b.y, b.h || 1) }} />
  ));

  const single = selection.single;
  const singleZone = single?.kind === "zone" ? zoneOf(scene, single.id) : undefined;
  const editingPolygon = singleZone && isPolygon(singleZone) ? singleZone : undefined;
  const drawing = tool === "polygon" && draft.length > 0;
  // Other zones step back while a polygon is drawn or edited and while an element is selected (cards 4.3, 4.4, 4.7).
  const fadeOthers = drawing || !!editingPolygon || single?.kind === "element";
  const isSel = (r: ObjectRef) => (marqueeHit && !marqueeHit.add ? false : selection.objects.some((x) => same(x, r)))
    || !!marqueeHit?.refs.some((x) => same(x, r));

  const els = (scene.elements ?? []).map((el) => {
    const selected = isSel({ kind: "element", id: el.id });
    if (el.hidden && !selected) return null;
    const f = frameOf(shown, scene, { kind: "element", id: el.id });
    const media = shown.media.find((m) => m.id === el.media);
    if (!f || !media) return null;
    const cls = ["tb-simed-el", selected ? "is-selected" : "", fileOver?.element === el.id ? "is-droptarget" : "", el.hidden ? "is-hidden-el" : "", el.shadow ? "tb-simed-el--shadow" : ""].filter(Boolean).join(" ");
    return (
      <ElementView key={el.id} cls={cls} src={media.file} style={boxStyle(f)} handles={selected && single?.kind === "element" && hasHandles(scene, single) ? <span style={boxStyle(f)}>{handles(f)}</span> : null} />
    );
  });

  const zones: Zone[] = showZones ? scene.zones ?? [] : [];
  const boxZones = zones.filter((z) => !isPolygon(z)).map((z) => {
    const selected = isSel({ kind: "zone", id: z.id });
    const f = frameOf(shown, scene, { kind: "zone", id: z.id })!;
    const cls = ["tb-simed-zone", z.shape === "ellipse" ? "tb-simed-zone--ellipse" : "", selected ? "is-selected" : "", fadeOthers && !selected ? "is-faded" : ""].filter(Boolean).join(" ");
    const radius = z.shape !== "ellipse" && z.radius ? { borderRadius: `${z.radius * scale}px` } : {};
    return (
      <div key={z.id} className={cls} style={{ ...boxStyle(f), ...radius }} title={z.title ?? z.id}>
        {selected && single && (
          <>
            <span className="tb-simed-zone__tag"><Tag tone="accent" size="s">{z.title ?? z.id}</Tag></span>
            {handles(f)}
          </>
        )}
      </div>
    );
  });
  const polyZones = zones.filter(isPolygon);

  // A zone of an element: the element framed with a dashed line and named (card 4.6).
  let owner: ReactNode = null;
  if (singleZone?.element) {
    const f = frameOf(shown, scene, { kind: "element", id: singleZone.element });
    if (f) {
      owner = (
        <div className="tb-simed-group" style={boxStyle({ x: f.x - 4, y: f.y - 4, w: f.w + 8, h: f.h + 8 })}>
          <span className="tb-simed-group__tag"><Tag tone="info" size="s">{`Элемент: ${singleZone.element}`}</Tag></span>
        </div>
      );
    }
  }

  // The vertices and side middles of the selected polygon (decision 79).
  let polyMarks: ReactNode = null;
  if (editingPolygon && showZones) {
    const pts = editingPolygon.points;
    polyMarks = (
      <>
        {pts.map((_, i) => <span key={`m${i}`} className="tb-simed-handle tb-simed-handle--mid" title="Тянуть или кликнуть — новая вершина" style={pointStyle(edgeMidpoint(pts, i))} />)}
        {pts.map((pt, i) => {
          const active = i === vertex;
          const cls = `tb-simed-handle${active ? " is-active" : ""}`;
          if (active && (p.vertexMin || dragVertex)) {
            return (
              <Tooltip key={`v${i}`} open className="tb-simed-pin" style={pointStyle(pt)} content={p.vertexMin ? VERTEX_MIN_TIP : `${pt[0]}, ${pt[1]}`}>
                <span className={cls} />
              </Tooltip>
            );
          }
          return <span key={`v${i}`} className={cls} style={pointStyle(pt)} />;
        })}
      </>
    );
  }

  const draftPts = drawing ? draft : [];
  const svgPts = (pts: Point[]) => pts.map((q) => q.join(",")).join(" ");
  const ptr = pointer ? [Math.round(pointer[0]), Math.round(pointer[1])] as Point : null;

  let fact: StatusFact | null = null;
  if (ghost) fact = { kind: "dropMedia", scene: scene.title ?? scene.id };
  else if (fileOver) fact = { kind: "dropFile", scene: scene.title ?? scene.id, element: fileOver.element };
  else if (marquee && marqueeHit) {
    fact = { kind: "marquee", zones: marqueeHit.refs.filter((r) => r.kind === "zone").length, elements: marqueeHit.refs.filter((r) => r.kind === "element").length };
  }
  else if (drawing) fact = { kind: "drawing", vertices: draft.length };
  else if (p.status) fact = p.status;
  else if (editingPolygon) {
    if (p.vertexMin) fact = { kind: "vertexMin" };
    else if (vertex !== null && editingPolygon.points[vertex]) fact = { kind: "vertex", index: vertex, at: editingPolygon.points[vertex] };
    else fact = { kind: "polygon", vertices: editingPolygon.points.length };
  }
  const caption = sceneCaption(scene, size, drawing ? 1 : 0);
  const ghostMedia = ghost ? present.media.find((m) => m.id === ghost.media) : undefined;
  const ghostView = ghost && ghostMedia ? (
    <div className="tb-simed-dropghost" style={boxStyle({ x: ghost.at[0], y: ghost.at[1], w: ghostMedia.w, h: ghostMedia.h })}>
      <img src={ghostMedia.file} alt="" draggable={false} />
      <span className="tb-simed-zone__tag"><Tag tone="accent" size="s">{`Новый элемент: ${ghostMedia.title}`}</Tag></span>
    </div>
  ) : null;

  return (
    <>
      {fact && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          <Text variant="body-s" tone="muted">{statusLine(fact)}</Text>
        </div>
      )}
      <div
        ref={stage}
        className={`tb-simed-view tb-simed-stage${space ? " is-panning" : ""}${tool !== "select" ? " is-drawing" : ""}`}
        tabIndex={0}
        aria-label={`Холст сцены «${caption.title}»`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onDragOver={(e) => {
          if (draggingFiles(e) && p.onDropFiles) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            const element = elementAt(present, base, atOf(e.clientX, e.clientY));
            if (fileOver?.element !== element || !fileOver) setFileOver({ element });
            return;
          }
          const media = draggedMedia();
          if (!media || !p.onDropMedia) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          const [x, y] = atOf(e.clientX, e.clientY);
          setGhost({ media, at: [Math.round(x), Math.round(y)] });
        }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { setGhost(null); setFileOver(null); } }}
        onDrop={(e) => {
          if (draggingFiles(e) && p.onDropFiles) {
            e.preventDefault();
            setFileOver(null);
            const at = atOf(e.clientX, e.clientY);
            p.onDropFiles(Array.from(e.dataTransfer.files), [Math.round(at[0]), Math.round(at[1])], elementAt(present, base, at));
            return;
          }
          const media = draggedMedia();
          setGhost(null);
          if (!media || !p.onDropMedia) return;
          e.preventDefault();
          const [x, y] = atOf(e.clientX, e.clientY);
          p.onDropMedia(media, [Math.round(x), Math.round(y)]);
        }}
      >
        <div className="tb-simed-canvas" style={{ left: view.panX, top: view.panY, width: sceneW * scale, height: sceneH * scale }}>
          {els}
          {owner}
          {boxZones}
          <svg className="tb-simed-overlay" viewBox={`0 0 ${sceneW} ${sceneH}`} preserveAspectRatio="none" aria-hidden="true">
            {polyZones.map((z) => {
              const selected = isSel({ kind: "zone", id: z.id });
              return <polygon key={z.id} className={`tb-simed-poly${fadeOthers && !selected ? " is-faded" : ""}${selected ? " is-selected" : ""}`} points={svgPts(z.points)} />;
            })}
            {draftPts.length > 0 && (
              <>
                <polygon className="tb-simed-poly tb-simed-poly--open" points={svgPts(ptr ? [...draftPts, ptr] : draftPts)} />
                <polyline className="tb-simed-line tb-simed-line--set" points={svgPts(draftPts)} />
                {ptr && <polyline className="tb-simed-line tb-simed-line--draft" points={svgPts([draftPts[draftPts.length - 1], ptr])} />}
              </>
            )}
          </svg>
          {draftPts.map((pt, i) => <span key={`d${i}`} className="tb-simed-handle" title={i === 0 ? "Замкнуть фигуру" : undefined} style={pointStyle(pt)} />)}
          {polyMarks}
          {marquee && <div className="tb-simed-marquee" style={boxStyle(marquee)} />}
          {ghostView}
        </div>
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <Text variant="body-s" tone="muted">
          {caption.title} · <span className="ou-text ou-text--mono-s">{caption.id}</span>{caption.rest}
        </Text>
      </div>
    </>
  );
});

/**
 * An element of the scene: its image, and its handles while it is the one selected object.
 *
 * @param p - The class, the image, the frame and the handles.
 * @returns The element.
 */
function ElementView({ cls, src, style, handles }: { cls: string; src: string; style: React.CSSProperties; handles: ReactNode }) {
  return (
    <>
      <img className={cls} src={src} alt="" draggable={false} style={style} />
      {handles}
    </>
  );
}

/** The scale shown by the zoom control: «62 %». */
export const scaleLabel = (scale: number) => `${Math.round(scale * 100)} %`;

export type { Hit };
