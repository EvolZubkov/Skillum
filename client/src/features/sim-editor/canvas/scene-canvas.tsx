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
 * A drag of files that are not all images may carry a pass recording (recording import, task Р13, card 19.3): the whole
 * canvas is the target, and the release hands the files to the import.
 *
 * Stage Э4 draws the places of fields in the same markup layer (decision Э4-7; cards 5.4–5.8): a text field and the
 * closed field of a list as a frame, a check box and every option of a choice as a mark inside a dashed hit area; the
 * selected list opens its image with the rows. The tool «Место поля» draws the frame of a new place and hands it to
 * the window, which asks which field stands there (card 5.8).
 *
 * Task 7 of the stage: under the markup a field is drawn as the participant sees it — its initial value in the font and
 * colours of «Вид информационной системы» or of the place (decision Э4-22, `shared/sim/field-look`), each right above its
 * form in the order of the elements, by the player's rule (`canvas/field-stack`): a dialog drawn after the form covers
 * the form's fields, and a covered place is not drawn at all unless selected (card 5.4). A zone or a field place
 * bound to an element (decision 58) is hidden with that element unless it is selected; the pipette (card 8.8, decision Э4-9) takes the colour of a pixel of the scene, with a lens around
 * the pointer.
 *
 * «Показывать выходы со сцены» (decision 126, card 6.16) puts the layer of entries and exits over the view: the
 * view keeps gutters for its plaques left, right and below the frame, and «Вписать в окно» fits the frame between them.
 *
 * Step 10 (cards 18.2, 18.4, 18.5): a scrolling element is drawn as its frame over the panorama with the player's bar,
 * pale beyond the frame while selected. The wheel over a frame and its bar scroll the panorama — a view of the editor
 * kept by the window, not the document, so it is not undone. The zones inside a panorama are shown, hit and edited where
 * the frame puts them: every gesture runs on the staged document of `canvas/scroll-stage`. A zone drawn inside a frame
 * lies in its panorama at once. «Развернуть панораму» lays the whole panorama in place of the scene, with the seams of
 * its tiles and a frame of what the canvas shows; its zones are drawn and edited there in panorama pixels.
 */
import {
  forwardRef, Fragment, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Dispatch, type ReactNode,
  type SetStateAction,
} from "react";
import { FocusLayer } from "./focus-layer";
import { hiddenWithOwner, isPlaceCovered, placeStacking } from "./field-stack";
import { exitsGutter, ExitsLayer, ExitsLegend, type ExitsEdit } from "./exits-layer";
import { MenuLayer, pictureAt, type MenuPick, type MenuView } from "./menu-layer";
import { ConsoleFrame, ConsoleWindows } from "./console-place-view";
import { Breadcrumbs, Button, IconButton, Tag, Text, Tooltip } from "@skillum/ui-kit";
import { frameLength, seenTiles } from "@shared/sim/scroll";
import { Icon } from "../window/icons";
import { ScrollFrame } from "./scroll-frame";
import {
  fromPanoramaDoc, panoramaDoc, positionText, revealIn, runStaged, scrollBy, scrollersOf, scrollerAt, scrollView, seenInFrame,
  stagedDoc, viewKey, type Scroller, type ScrollView,
} from "./scroll-stage";
import { draggedMedia, draggingFiles } from "../gallery/gallery-view";
import { imagesOnly } from "../recording/use-recording-entry";
import type { Box, FieldPlacement, Scenario, Scene, Zone } from "@shared/sim/contract";
import type { Point } from "@shared/sim/geometry";
import { isTextField } from "../keymap";
import type { EditorAction } from "../document/editor-state";
import { addZone, frameOf, objectsInFrame, sceneOf, type ObjectRef } from "../document/objects";
import { boxOf, placeBox, type PlacePart } from "../document/place-geometry";
import type { Selection } from "../document/selection";
import { boxHandles, boxesIntersect, edgeMidpoint, fitView, MIN_SIZE, nextZoom, normalizedBox, toScene, zoomAt, type View } from "./geometry";
import {
  closesDraft, dragDocument, editedParts, elementAt, hasHandles, hitAt, isPolygon, marqueeFrame, statusLine, VERTEX_MIN_TIP, zoneOf,
  type CanvasSelection, type CanvasTool, type Drag, type Hit, type StatusFact,
} from "./gesture";
import { composeScene, drawLens, LENS_PIXELS, LENS_ZOOM, pixelAt, type PickLayer } from "./pipette";
import { frameCss, placeCovers, placeFrame, placeholderColor, placeTextStyle, placeTrailing, shadowFilter, textCss } from "@shared/sim/field-look";
import type { FontDef } from "@shared/sim/contract";

/**
 * The fonts of the scenario in the document of the window (decision Э4-10): one `FontFace` per font, removed when
 * the font goes or changes. A browser without `FontFace` draws the fallback.
 *
 * @param fonts - The fonts of the scenario.
 */
export function useScenarioFonts(fonts: readonly FontDef[] | undefined): void {
  const key = JSON.stringify((fonts ?? []).map((f) => [f.family, f.weight ?? 400, f.style ?? "normal", f.file]));
  useEffect(() => {
    if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) return undefined;
    const faces = (JSON.parse(key) as [string, number, string, string][]).map(([family, weight, style, file]) => {
      const face = new FontFace(family, `url("${file.replace(/"/g, "%22")}")`, { weight: String(weight), style });
      document.fonts.add(face);
      face.load().catch(() => {});
      return face;
    });
    return () => { for (const face of faces) document.fonts.delete(face); };
  }, [key]);
}

/**
 * A field place as the participant sees it (decision Э4-22): a text field with its frame and initial value, a label of
 * a field the participant does not type into, the closed field of a list with the label of its initial value — in the
 * font and colours of the place or of «Вид информационной системы». A list draws its frame and background once
 * `frame.cover` turns them on, the background short of the band «Кнопка справа»; an empty field shows its «Текст в
 * пустом поле» (decision 144), as the player does. Stage pixels; the layer is scaled as a whole.
 *
 * @param p - The scenario and the place.
 * @returns The node, or nothing for a check box and options.
 */
function PlaceLook({ s, place }: { s: Scenario; place: FieldPlacement }) {
  const def = s.fields?.find((f) => f.id === place.field);
  const box = placeBox(place);
  if (!def || !box || place.options?.length || (place.mark && place.hit)) return null;
  const list = place.view === "list";
  const input = !list && def.kind === "text" && place.editable !== false && def.fill !== "effect";
  const framed = input || (list && placeCovers(place, true));
  const trailing = framed ? placeTrailing(place, list) : 0;
  const text = placeTextStyle(s.look, place);
  const style = textCss(text, box.h, trailing);
  const value = list ? def.options?.find((o) => o.value === def.initial)?.label ?? "" : typeof def.initial === "string" ? def.initial : "";
  const empty = !value && !!def.placeholder;
  const frame = framed ? frameCss(placeFrame(s.look, place, "normal"), { trailing, width: box.w }) : {};
  return (
    <div
      className={`tb-simed-look${framed ? " tb-simed-look--input" : ""}`}
      style={{ left: box.x, top: box.y, width: box.w, height: box.h, ...style, ...frame, ...(empty ? { color: placeholderColor(text) } : {}) }}
    >
      {empty ? def.placeholder : value}
    </div>
  );
}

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
  /** Where a scene point is in the window: the field pick opens under the frame (card 5.8). */
  clientOf(at: Point): { x: number; y: number };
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
  /** «Показывать поля» (decision Э4-7). */
  showFields?: boolean;
  /** A click on an option of a choice place, or a row of its open list, makes it the current one (card 5.5). */
  onOption?: (option: string | null) => void;
  /** A frame drawn by the tool «Место поля»: the window asks which field stands there (card 5.8). */
  onFieldFrame?: (frame: Box) => void;
  /** The frame of a new place waiting for its field. */
  pendingFrame?: Box | null;
  dispatch: Dispatch<EditorAction>;
  /** The selected place or level of a menu on this scene (cards 7.3, 7.4, 7.8). */
  menuView?: MenuView | null;
  /** «Расставить рамки» (card 7.5). */
  menuPick?: MenuPick | null;
  onMenuFrame?: (item: string, frame: Box | null) => void;
  onMenuPick?: (item: string | null, edit: boolean) => void;
  onMenuDone?: () => void;
  /** A double click on the picture of a level or of a context menu: «Расставить рамки» there (cards 7.4, 7.5). */
  onMenuStartPick?: (level: string) => void;
  /** «Показывать порядок обхода»: the numbers and the line of the Tab order (card 7.2). */
  showOrder?: boolean;
  /** «Показывать вид в фокусе»: the target whose look in focus is drawn (card 7.6). */
  focused?: string | null;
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
  /** Files dropped that are not all images: the recording import takes them (card 19.3). */
  onDropRecording?: (files: File[]) => void;
  /** The pipette is on (card 8.8): a click takes the colour of a pixel of the scene. */
  pipette?: boolean;
  /** The caption at the right of the line under the canvas: what was just taken from the screenshot (cards 5.14, 5.16). */
  note?: string;
  /**
   * The drafts of an import on the scene (task Р19, card 19.49): `zone:<id>`, `field:<id>` — a dashed warning frame
   * with its name, selected or not.
   */
  drafts?: ReadonlySet<string>;
  /** The colour a click of the pipette took. */
  onPick?: (color: string) => void;
  /** «Показывать выходы со сцены» (card 6.16). */
  showExits?: boolean;
  /** A double click on a plaque of the layer: the scene it names. */
  onOpenScene?: (scene: string) => void;
  /** The links of the layer are selected and edited here (cards 6.17–6.19). */
  exitEdit?: ExitsEdit;
  /** The scroll positions of the frames (step 10): a view the window keeps; absent — the canvas keeps its own. */
  scrollView?: ScrollView;
  onScrollView?: Dispatch<SetStateAction<ScrollView>>;
}

/** The line under the canvas while the pipette is on. */
export const PIPETTE_STATUS = "Клик — взять цвет · Esc — отмена";

/**
 * The selection of the window for an object of a scene.
 *
 * @param device - The device.
 * @param scene - The scene.
 * @param ref - The object.
 * @returns The selection.
 */
export function selectionOf(device: string, scene: string, ref: ObjectRef): Selection {
  if (ref.kind === "field") return { kind: "fieldPlace", device, scene, field: ref.id };
  if (ref.kind === "console") return { kind: "consolePlace", device, scene, console: ref.id };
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
    if (w.kind === "fieldPlace" && w.device === device && w.scene === scene) objects.push({ kind: "field", id: w.field });
    if (w.kind === "consolePlace" && w.device === device && w.scene === scene) objects.push({ kind: "console", id: w.console });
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
  const showFields = p.showFields !== false;
  // The frame the tool «Место поля» is drawing.
  const [fieldDraft, setFieldDraft] = useState<Box | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  // The node of the view: the placeholder shown before the first fit is a different node from the view itself, so the
  // listeners of the wheel and of the size hang on the node in this state, not on the one present at mount.
  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const stageRef = useCallback((n: HTMLDivElement | null) => { stage.current = n; setStageEl(n); }, []);
  const [view, setView] = useState<View | null>(null);
  const fitted = useRef(true);
  const [draft, setDraft] = useState<Point[]>([]);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [pointer, setPointer] = useState<Point | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  // What the marquee touches while it is drawn: highlighted at once, selected on release (card 4.16).
  // With Shift the frame adds to the selection, so the selection stays highlighted too.
  const [marqueeHit, setMarqueeHit] = useState<{ refs: ObjectRef[]; add: boolean } | null>(null);
  const [dragVertex, setDragVertex] = useState<Point | null>(null);
  const [space, setSpace] = useState(false);
  const [ghost, setGhost] = useState<{ media: string; at: Point } | null>(null);
  // A file dragged over the canvas: the element it would replace, `null` for a new element.
  const [fileOver, setFileOver] = useState<{ element: string | null; recording?: boolean } | null>(null);
  const press = useRef<{ drag: Drag | { kind: "pan"; view: View; client: Point }; client: Point; moved: boolean } | null>(null);
  const props = useRef(p);
  props.current = p;
  // The scroll positions of the frames (step 10) and the panorama laid whole («Развернуть панораму», card 18.5).
  const [ownScroll, setOwnScroll] = useState<ScrollView>({});
  const sview = p.scrollView ?? ownScroll;
  const setSview = p.onScrollView ?? setOwnScroll;
  const sviewRef = useRef(sview);
  sviewRef.current = sview;
  const [panoEl, setPanoEl] = useState<string | null>(null);
  const panoRef = useRef(panoEl);
  panoRef.current = panoEl;
  // The scale of the scene the author looked at last: the panorama laid whole opens at it (card 18.5).
  const sceneScale = useRef<number | null>(null);
  if (!panoEl && view) sceneScale.current = view.scale;
  /**
   * A change of the document made on the canvas: on the staged document, or on the panorama laid whole, and back to the
   * real one (`canvas/scroll-stage`). `adopt` — a new zone inside a frame lies in its panorama.
   */
  const edit = useCallback((fn: (s: Scenario) => Scenario | null, adopt = false) => (s: Scenario): Scenario | null => {
    const cur = props.current;
    const el = panoRef.current;
    if (el) {
      const pd = panoramaDoc(s, cur.device, cur.sceneId, el);
      return pd ? fromPanoramaDoc(s, fn(pd.doc), cur.device, cur.sceneId, el) : null;
    }
    return runStaged(s, cur.device, cur.sceneId, sviewRef.current, fn, adopt);
  }, []);
  // The pipette: the scene drawn into a canvas, and the lens at the pointer.
  const composite = useRef<HTMLCanvasElement | null>(null);
  const lensRef = useRef<HTMLCanvasElement>(null);
  const [lens, setLens] = useState<{ x: number; y: number; at: Point; hex: string } | null>(null);

  // What the canvas shows: the scene with the zones of its panoramas where the frames put them, or the panorama laid whole.
  const realScene = sceneOf(shown, device, sceneId);
  const panoShown = panoEl ? panoramaDoc(shown, device, sceneId, panoEl) : null;
  const toView = (s: Scenario) => (panoEl ? panoramaDoc(s, device, sceneId, panoEl)?.doc ?? s : stagedDoc(s, device, sceneId, sview).doc);
  const shownV = panoShown?.doc ?? toView(shown);
  const presentV = toView(present);
  const scene = sceneOf(shownV, device, sceneId);
  const scrollers: Map<string, Scroller> = scene ? scrollersOf(shownV, scene, panoShown ? {} : sview) : new Map();
  const realHosts: Map<string, Scroller> = realScene ? scrollersOf(shown, realScene, sview) : new Map();
  const realHostsRef = useRef(realHosts);
  realHostsRef.current = realHosts;
  const size = panoShown ? { w: panoShown.w, h: panoShown.h } : sceneSize(shown, device);
  const leavePanorama = useRef(() => {});
  leavePanorama.current = () => {
    const el = panoRef.current;
    setPanoEl(null);
    const one = props.current.selection.single;
    const z = one?.kind === "zone" ? realScene?.zones?.find((x) => x.id === one.id) : undefined;
    const host = el ? realHosts.get(el) : undefined;
    if (z?.in === el && host) setSview((v) => revealIn(v, sceneId, z, host));
  };
  useScenarioFonts(shown.fonts);
  // The layers the pipette reads: the visible elements, bottom first, at their frames.
  const pickLayers: PickLayer[] = p.pipette && scene
    ? (scene.elements ?? []).flatMap((el): PickLayer[] => {
      if (el.hidden) return [];
      const host = scrollers.get(el.id);
      if (host) {
        const clip = { x: el.x, y: el.y, w: host.el.w, h: host.el.h };
        return seenTiles(host.el, host.pano, host.pos).map((t) => ({ src: t.media.file, box: { x: t.x, y: t.y, w: t.w, h: t.h }, clip }));
      }
      const f = frameOf(presentV, scene, { kind: "element", id: el.id });
      const m = present.media.find((x) => x.id === el.media);
      return f && m ? [{ src: m.file, box: f }] : [];
    })
    : [];
  const pickKey = p.pipette ? JSON.stringify([size.w, size.h, pickLayers]) : "";
  useEffect(() => {
    composite.current = null;
    setLens(null);
    if (!pickKey) return undefined;
    let alive = true;
    const [w, h, layers] = JSON.parse(pickKey) as [number, number, PickLayer[]];
    void composeScene(w, h, layers).then((c) => { if (alive) composite.current = c; });
    return () => { alive = false; };
  }, [pickKey]);
  useLayoutEffect(() => {
    if (lens && lensRef.current && composite.current) drawLens(lensRef.current, composite.current, lens.at[0], lens.at[1]);
  }, [lens]);
  const sceneW = size.w;
  const sceneH = size.h;
  const markerId = `tb-simed-fo-${useId().replace(/:/g, "")}`;

  const viewport = useCallback(() => {
    const r = stage.current?.getBoundingClientRect();
    return { w: r?.width ?? 0, h: r?.height ?? 0 };
  }, []);

  const applyView = useCallback((v: View) => {
    setView(v);
    props.current.onScale(v.scale);
  }, []);

  const exitsOn = p.showExits === true;
  const fit = useCallback(() => {
    const vp = viewport();
    if (vp.w === 0 || vp.h === 0) return;
    fitted.current = true;
    if (panoRef.current) {
      // The panorama laid whole is a column at the scale of the canvas the author came from, no wider than the view, and
      // is scrolled by the wheel (card 18.5): the rows keep their size. It opens on what the frame shows on the canvas,
      // marked there, as the browser keeps the place of a page.
      const scale = Math.max(0.05, Math.min(vp.w / sceneW, sceneScale.current ?? 1, 1));
      const host = realHostsRef.current.get(panoRef.current);
      const mid = host?.el.scroll === "y" ? (host.pos + host.el.h / 2) * scale : 0;
      const panY = mid ? Math.min(0, Math.max(vp.h - sceneH * scale, vp.h / 2 - mid)) : 0;
      applyView({ scale, panX: (vp.w - sceneW * scale) / 2, panY });
      return;
    }
    if (!exitsOn) {
      applyView(fitView({ w: sceneW, h: sceneH }, vp, 0));
      return;
    }
    // The plaques of the layer stand beyond the frame: it is fitted between the gutters (decision П-6), below the least
    // scale of the zoom steps if it must, so that no plaque is cut by the edge of the view.
    const g = exitsGutter(vp.w);
    const w = Math.max(1, vp.w - g.left - g.right);
    const h = Math.max(1, vp.h - g.bottom);
    const scale = Math.max(0.05, Math.min(w / sceneW, h / sceneH, 4));
    applyView({ scale, panX: g.left + (w - sceneW * scale) / 2, panY: (h - sceneH * scale) / 2 });
  }, [viewport, applyView, sceneW, sceneH, exitsOn, panoEl]);

  // A new scene, or another size, opens fitted to the window (the legend of the wireframe: «По умолчанию сцена вписана
  // в окно целиком»).
  useLayoutEffect(() => {
    fit();
    setDraft([]);
    setMarquee(null);
  }, [device, sceneId, fit]);
  // Another scene leaves the panorama laid whole.
  useLayoutEffect(() => { setPanoEl(null); }, [device, sceneId]);

  // While fitted, the scene follows the size of the view.
  useEffect(() => {
    const el = stageEl;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => { if (fitted.current) fit(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, stageEl]);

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
    const r = edit((s) => addZone(s, cur.device, cur.sceneId, { shape: "polygon", points })?.scenario ?? null, true)(cur.present);
    setDraft([]);
    setPointer(null);
    if (!r) return false;
    const before = new Set((sceneOf(cur.present, cur.device, cur.sceneId)?.zones ?? []).map((z) => z.id));
    const id = sceneOf(r, cur.device, cur.sceneId)?.zones?.find((z) => !before.has(z.id))?.id;
    cur.dispatch({ type: "apply", label: "Добавить зону", run: () => r, select: id ? selectionOf(cur.device, cur.sceneId, { kind: "zone", id }) : undefined });
    cur.onToolDone();
    return true;
  }, [edit]);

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
    clientOf: (at) => {
      const r = stage.current?.getBoundingClientRect();
      if (!r || !view) return { x: 0, y: 0 };
      return { x: r.left + view.panX + at[0] * view.scale, y: r.top + view.panY + at[1] * view.scale };
    },
  }), [fit, view, zoomAround, draft, closeDraft, viewport]);

  // A tool other than «Многоугольник» drops the figure being drawn.
  useEffect(() => { if (tool !== "polygon") setDraft([]); }, [tool]);

  // What the wheel needs of the last render: over a frame it scrolls the panorama (step 10, card 18.2).
  const wheelCtx = useRef<{ scene?: Scene; scrollers: Map<string, Scroller>; view: View | null; pano: boolean }>({ scrollers: new Map(), view: null, pano: false });
  wheelCtx.current = { scene, scrollers, view, pano: !!panoShown };

  // Ctrl + wheel zooms around the pointer, the wheel moves the view, Shift + wheel moves it sideways (decision Э3-6).
  // Over the frame of a scrolling element the wheel scrolls its panorama along its axis, Shift + wheel the horizontal one,
  // as in the player; this is a view of the editor, not an edit.
  useEffect(() => {
    const el = stageEl;
    if (!el) return undefined;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const w = wheelCtx.current;
      if (!e.ctrlKey && !e.metaKey && w.view && w.scene && !w.pano) {
        const at = toScene(w.view, e.clientX - r.left, e.clientY - r.top);
        const host = scrollerAt(w.scene, w.scrollers, at[0], at[1]);
        const raw = host?.el.scroll === "y" ? (e.shiftKey ? 0 : e.deltaY) : e.shiftKey ? e.deltaY || e.deltaX : e.deltaX;
        if (host && host.max > 0 && raw) {
          const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? frameLength(host.el) : 1;
          const sc = props.current.sceneId;
          setSview((v) => scrollBy(v, sc, host, raw * unit));
          return;
        }
      }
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
  }, [setSview, stageEl]);

  // A zone inside a panorama selected elsewhere — in the tree, by the arrow of the element's properties — scrolls its
  // frame to it (card 18.4).
  const single0 = selection.single;
  const revealKey = single0?.kind === "zone" ? single0.id : "";
  useEffect(() => {
    if (!revealKey || panoRef.current) return;
    const cur = props.current;
    const x = sceneOf(cur.shown, cur.device, cur.sceneId);
    const z = x?.zones?.find((zz) => zz.id === revealKey);
    const host = z?.in !== undefined && x ? scrollersOf(cur.shown, x, sviewRef.current).get(z.in) : undefined;
    if (z && host) setSview((v) => revealIn(v, cur.sceneId, z, host));
  }, [revealKey, setSview]);

  // Esc leaves the panorama laid whole, back to the scene with the frame at the selected zone (card 18.5).
  useEffect(() => {
    if (!panoEl) return undefined;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".ou-modal-root") || isTextField(document.activeElement)) return;
      if (press.current || draftRef.current.length) return;
      e.preventDefault();
      e.stopPropagation();
      leavePanorama.current();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [panoEl]);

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
    return <div ref={stageRef} className="tb-simed-view tb-simed-stage" />;
  }

  const scale = view.scale;
  const tol = HIT_PX / scale;
  const atOf = (clientX: number, clientY: number): Point => {
    const r = stage.current!.getBoundingClientRect();
    return toScene(view, clientX - r.left, clientY - r.top);
  };
  const base = sceneOf(presentV, device, sceneId) ?? scene;
  /** A zone inside a panorama the frame does not show at all: not drawn, not hit, not taken by a selection frame. */
  const outOfFrame = (z: Zone) => {
    const host = z.in !== undefined ? scrollers.get(z.in) : undefined;
    return !!host && !seenInFrame(z, host);
  };

  // What a selection frame takes: field places only while they are shown; zones of panoramas only where the frame shows them.
  const inFrame = (frame: Box) => objectsInFrame(presentV, base, frame, boxesIntersect).filter((r) => {
    if (r.kind === "field") return showFields;
    if (r.kind !== "zone") return true;
    const z = base.zones?.find((x) => x.id === r.id);
    return !z || !outOfFrame(z);
  });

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
    if (p.pipette) {
      const hex = composite.current ? pixelAt(composite.current, at[0], at[1]) : null;
      if (hex) p.onPick?.(hex);
      return;
    }
    if (tool === "polygon") {
      if (closesDraft(draft, at, tol)) { closeDraft(draft); return; }
      const last = draft[draft.length - 1];
      // The second press of a double click lands on the vertex just set: no second vertex there.
      if (last && Math.hypot(last[0] - at[0], last[1] - at[1]) <= tol) return;
      setDraft([...draft, [Math.round(at[0]), Math.round(at[1])]]);
      return;
    }
    // The picture of the shown level covers the screenshot as in the player: a press on it keeps the level selected, so
    // that the second press of a double click starts «Расставить рамки» (cards 7.4, 7.5).
    if (p.menuView && !p.menuPick && scene && pictureAt(shown, scene, p.menuView, at)) return;
    let drag: Drag | null = null;
    if (tool === "rect" || tool === "ellipse") {
      drag = { kind: "draw", shape: tool, start: at };
    } else if (tool === "field") {
      drag = { kind: "drawField", start: at };
    } else {
      const hit = hitAt(presentV, base, at, tol, selection, showFields);
      if (hit.kind === "vertex") {
        dispatch({ type: "selectVertex", index: hit.index });
        const z = zoneOf(base, hit.zone);
        if (z && isPolygon(z)) drag = { kind: "vertex", zone: z.id, index: hit.index, points: z.points, start: at };
      } else if (hit.kind === "mid") {
        const z = zoneOf(base, hit.zone);
        if (z && isPolygon(z)) drag = { kind: "mid", zone: z.id, edge: hit.edge, points: z.points, start: at };
      } else if (hit.kind === "handle") {
        const f = frameOf(presentV, base, hit.ref);
        if (f) drag = { kind: "resize", ref: hit.ref, handle: hit.handle, frame: f, start: at };
      } else if (hit.kind === "part") {
        const place = base.fields?.find((x) => x.field === hit.field);
        const r = place ? partOf(place, hit.part) : undefined;
        if (r) drag = { kind: "part", field: hit.field, part: hit.part, handle: hit.handle, frame: r, start: at };
      } else if (hit.kind === "object" || hit.kind === "edge") {
        const r: ObjectRef = hit.kind === "edge" ? { kind: "zone", id: hit.zone } : hit.ref;
        if (hit.kind === "object" && hit.ref.kind === "field" && !e.shiftKey) p.onOption?.(hit.option ?? null);
        const selected = selection.objects.some((x) => same(x, r));
        if (e.shiftKey) {
          dispatch({ type: "toggleSelect", where: selectionOf(device, sceneId, r) });
        } else {
          if (!selected) select([r]);
          else if (selection.single && vertex !== null) dispatch({ type: "selectVertex", index: null });
          drag = { kind: "move", refs: selected ? selection.objects : [r], start: at };
        }
      } else {
        // A press on the panorama laid whole puts the frame of the canvas there (card 18.5).
        if (panoShown && panoEl) {
          const host = realHosts.get(panoEl);
          const along = host?.el.scroll === "x" ? at[0] : at[1];
          if (host) setSview((v) => scrollView(v, sceneId, host, along - frameLength(host.el) / 2));
        }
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
    if (p.pipette && !press.current) {
      const r = stage.current!.getBoundingClientRect();
      const hex = composite.current ? pixelAt(composite.current, at[0], at[1]) : null;
      setLens(hex ? { x: e.clientX - r.left, y: e.clientY - r.top, at, hex } : null);
      return;
    }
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
      setMarqueeHit({ refs: frame ? inFrame(frame) : [], add: d.add });
      return;
    }
    if (d.kind === "drawField") {
      setFieldDraft(normalizedBox(d.start, at));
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
    dispatch({ type: "preview", run: edit((s) => dragDocument(d, s, device, sceneId, at, shift), d.kind === "draw") });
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
      const found = inFrame(frame);
      const refs = d.add ? [...selection.objects, ...found.filter((r) => !selection.objects.some((x) => same(x, r)))] : found;
      select(refs);
      return;
    }
    if (d.kind === "drawField") {
      setFieldDraft(null);
      const b = normalizedBox(d.start, at);
      if (pr.moved && b.w >= MIN_SIZE && b.h >= MIN_SIZE) p.onFieldFrame?.({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) });
      return;
    }
    if (!pr.moved) {
      dispatch({ type: "endPreview" });
      // A click on the middle of a side adds a vertex there (card 4.7).
      if (d.kind === "mid") {
        dispatch({ type: "apply", label: "Добавить вершину", run: edit((s) => dragDocument(d, s, device, sceneId, d.start, false)) });
        dispatch({ type: "selectVertex", index: d.edge + 1 });
      }
      return;
    }
    if (d.kind === "draw") {
      const r = edit((s) => dragDocument(d, s, device, sceneId, at, shift), true)(present);
      if (!r) { dispatch({ type: "endPreview" }); return; }
      const before = new Set((sceneOf(present, device, sceneId)?.zones ?? []).map((z) => z.id));
      const created = sceneOf(r, device, sceneId)?.zones?.find((z) => !before.has(z.id));
      dispatch({ type: "apply", label: "Добавить зону", run: () => r, select: created ? selectionOf(device, sceneId, { kind: "zone", id: created.id }) : undefined });
      props.current.onToolDone();
      return;
    }
    const label = d.kind === "move" ? "Переместить" : d.kind === "resize" || d.kind === "part" ? "Изменить размер" : d.kind === "vertex" ? "Переместить вершину" : "Добавить вершину";
    dispatch({ type: "apply", label, run: edit((s) => dragDocument(d, s, device, sceneId, at, shift)) });
    if (d.kind === "mid") dispatch({ type: "selectVertex", index: d.edge + 1 });
  };

  const onDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool === "polygon") { closeDraft(draft); return; }
    const at = atOf(e.clientX, e.clientY);
    const picture = p.menuView && !p.menuPick && scene ? pictureAt(shown, scene, p.menuView, at) : null;
    if (picture) { p.onMenuStartPick?.(picture.level); return; }
    const hit = hitAt(presentV, base, at, tol, selection, showFields);
    if (hit.kind === "vertex") p.onRemoveVertex();
    // A double click on the frame of a scrolling element lays its panorama whole (card 18.5).
    if (hit.kind === "object" && hit.ref.kind === "element" && !panoShown && realHosts.has(hit.ref.id)) setPanoEl(hit.ref.id);
  };

  const onContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (tool === "polygon" && draft.length > 0) return;
    const at = atOf(e.clientX, e.clientY);
    const hit = hitAt(presentV, base, at, tol, selection, showFields);
    if (hit.kind === "object" && !selection.objects.some((x) => same(x, hit.ref))) select([hit.ref]);
    if (hit.kind === "object" && hit.ref.kind === "field") p.onOption?.(hit.option ?? null);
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
  // Other zones step back while a polygon is drawn or edited and while an element is selected (cards 4.3, 4.4, 4.7),
  // and while a field place is selected or drawn (cards 5.4–5.8).
  const fadeOthers = drawing || !!editingPolygon || single?.kind === "element" || single?.kind === "field" || tool === "field" || !!p.pendingFrame;
  const isSel = (r: ObjectRef) => (marqueeHit && !marqueeHit.add ? false : selection.objects.some((x) => same(x, r)))
    || !!marqueeHit?.refs.some((x) => same(x, r));

  const els = (scene.elements ?? []).map((el) => {
    const selected = isSel({ kind: "element", id: el.id });
    if (el.hidden && !selected) return null;
    const f = frameOf(shownV, scene, { kind: "element", id: el.id });
    if (!f) return null;
    // The shadow of «Вид информационной системы» at the scale of the view (decision Э4-22), the player's default
    // when the scenario sets none.
    const filter = shadowFilter(shown.look, el.shadow, scale);
    const marks = ["", selected ? "is-selected" : "", fileOver?.element === el.id ? "is-droptarget" : "", el.hidden ? "is-hidden-el" : ""].filter(Boolean).join(" ");
    const own = selected && single?.kind === "element" && hasHandles(scene, single) ? <span style={boxStyle(f)}>{handles(f)}</span> : null;
    const host = scrollers.get(el.id);
    if (host) {
      // The selected scrolling element carries its tag above the frame, outside the frame's clip (card 18.2); with nothing
      // to scroll it is drawn as a plain element: no tag, no pale panorama (card 18.3).
      const ownScroll = own && host.max > 0 ? (
        <span style={boxStyle(f)}>
          <span className="tb-simed-zone__tag"><Tag tone="accent" size="s">{`${el.id} · прокрутка`}</Tag></span>
          {handles(f)}
        </span>
      ) : own;
      return (
        <Fragment key={el.id}>
          <ScrollFrame
            host={host}
            boxStyle={boxStyle}
            scale={scale}
            cls={marks.trim()}
            style={filter ? { filter } : undefined}
            ghost={selected && !panoShown && host.max > 0}
            onScroll={panoShown ? undefined : (pos) => setSview((v) => scrollView(v, sceneId, host, pos))}
          />
          {ownScroll}
        </Fragment>
      );
    }
    const media = shown.media.find((m) => m.id === el.media);
    if (!media) return null;
    return (
      <ElementView key={el.id} cls={`tb-simed-el${marks}`} src={media.file} style={filter ? { ...boxStyle(f), filter } : boxStyle(f)} handles={own} />
    );
  });

  // A zone bound to an element is hidden with it (decision 58), unless the zone itself is selected.
  // A zone inside a panorama is shown only where its frame shows it, cut by the frame (step 10, card 18.4).
  const zones: Zone[] = showZones
    ? (scene.zones ?? []).filter((z) => !hiddenWithOwner(scene, z.in ?? z.element, { kind: "zone", id: z.id }, isSel) && !outOfFrame(z))
    : [];
  const cutOf = (z: Zone, f: Box): React.CSSProperties => {
    const host = z.in !== undefined ? scrollers.get(z.in) : undefined;
    if (!host || panoShown) return {};
    const e = host.el;
    const top = Math.max(0, e.y - f.y);
    const left = Math.max(0, e.x - f.x);
    const bottom = Math.max(0, f.y + f.h - (e.y + e.h));
    const right = Math.max(0, f.x + f.w - (e.x + e.w));
    if (!top && !left && !bottom && !right) return {};
    const k = (v: number, of: number) => `${(v / (of || 1)) * 100}%`;
    return { clipPath: `inset(${k(top, f.h)} ${k(right, f.w)} ${k(bottom, f.h)} ${k(left, f.w)})` };
  };
  const boxZones = zones.filter((z) => !isPolygon(z)).map((z) => {
    const selected = isSel({ kind: "zone", id: z.id });
    const f = frameOf(shownV, scene, { kind: "zone", id: z.id })!;
    const draft = !!p.drafts?.has(`zone:${z.id}`);
    const cls = ["tb-simed-zone", z.shape === "ellipse" ? "tb-simed-zone--ellipse" : "",
      draft ? "tb-simed-zone--draft" : "",
      selected ? "is-selected" : "", fadeOthers && !selected ? "is-faded" : ""].filter(Boolean).join(" ");
    const radius = z.shape !== "ellipse" && z.radius ? { borderRadius: `${z.radius * scale}px` } : {};
    return (
      <div key={z.id} className={cls} style={{ ...boxStyle(f), ...radius, ...cutOf(z, f) }} title={z.title ?? z.id}>
        {(draft || (selected && single)) && (
          <span className="tb-simed-zone__tag">
            <Tag tone={draft ? "warning" : "accent"} size="s">{z.title ?? z.id}</Tag>
          </span>
        )}
        {selected && single && handles(f)}
      </div>
    );
  });
  const polyZones = zones.filter(isPolygon);

  // Field places (decision Э4-7): frames of their own look in the markup layer, under the zones.
  const fieldTitle = (id: string) => shown.fields?.find((f) => f.id === id)?.title ?? id;
  // Where each place stands among the elements: the player's rule (`fieldStacking`), so the canvas shows what the
  // participant sees — a dialog drawn after a form covers the form's fields.
  const stacks = new Map((scene.fields ?? []).map((pl) => [pl.field, placeStacking(shown, scene, pl, isSel)] as const));
  // A place bound to a hidden element is hidden with it, as a zone is.
  const placeShown = (pl: FieldPlacement) => !hiddenWithOwner(scene, pl.element, { kind: "field", id: pl.field }, isSel);
  // The frame of a place the participant does not see — under a dialog, on a hidden form — is not drawn until the place
  // is selected (card 5.4); its look stays in its layer, under the dialog, so a part sticking out from under it shows.
  const frameShown = (pl: FieldPlacement) =>
    placeShown(pl) && (isSel({ kind: "field", id: pl.field }) || !isPlaceCovered(stacks.get(pl.field)!));
  const places = showFields ? (scene.fields ?? []).filter(frameShown).map((pl) => (
    <FieldPlaceView
      key={pl.field}
      s={shown}
      place={pl}
      title={fieldTitle(pl.field)}
      selected={isSel({ kind: "field", id: pl.field })}
      single={single?.kind === "field" && single.id === pl.field}
      option={selection.option ?? null}
      boxStyle={boxStyle}
      handles={handles}
      draft={!!p.drafts?.has(`field:${pl.field}`)}
    />
  )) : [];
  /**
   * The places drawn as the participant sees them that stand right above the element `host` (`-1` — above every
   * element: a place no element holds). A place of a hidden form is not drawn, unless it is selected.
   */
  const looksOn = (host: number) => {
    const list = (scene.fields ?? []).filter((pl) => {
      const chosen = isSel({ kind: "field", id: pl.field });
      const st = stacks.get(pl.field)!;
      return (!pl.hidden || chosen) && placeShown(pl) && st.host === host && (st.shown || chosen);
    });
    if (!list.length) return null;
    return (
      <div key={`looks:${host}`} className="tb-simed-looks" style={{ width: sceneW, height: sceneH, transform: `scale(${scale})` }} aria-hidden="true">
        {list.map((pl) => <PlaceLook key={pl.field} s={shown} place={pl} />)}
      </div>
    );
  };
  const newFrame = fieldDraft ?? p.pendingFrame ?? null;

  // Console places (card 17.15): the windows over the elements, a hidden one only while selected; the frames of the
  // selected ones over the markup.
  const conPlaces = scene.consoles ?? [];
  const conSelected = (c: { console: string }) => isSel({ kind: "console", id: c.console });
  const conFrames = conPlaces.filter(conSelected).map((c) => (
    <ConsoleFrame
      key={c.console}
      title={shown.consoles?.find((d) => d.id === c.console)?.title ?? c.console}
      frame={{ x: c.x, y: c.y, w: c.w, h: c.h }}
      single={single?.kind === "console" && single.id === c.console}
      boxStyle={boxStyle}
      handles={handles}
    />
  ));

  // A zone of an element: the element framed with a dashed line and named (card 4.6). A zone inside a panorama has no
  // such frame: the frame of the scroll already shows where it lies, the properties name the element (card 18.4).
  let owner: ReactNode = null;
  const ownerId = singleZone?.in === undefined ? singleZone?.element : undefined;
  if (ownerId && !panoShown) {
    const f = frameOf(shownV, scene, { kind: "element", id: ownerId });
    if (f) {
      owner = (
        <div className="tb-simed-group" style={boxStyle({ x: f.x - 4, y: f.y - 4, w: f.w + 8, h: f.h + 8 })}>
          <span className="tb-simed-group__tag"><Tag tone="info" size="s">{`Элемент: ${ownerId}`}</Tag></span>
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
  else if (fileOver?.recording) fact = { kind: "dropRecording" };
  else if (fileOver) fact = { kind: "dropFile", scene: scene.title ?? scene.id, element: fileOver.element };
  else if (marquee && marqueeHit) {
    fact = {
      kind: "marquee",
      zones: marqueeHit.refs.filter((r) => r.kind === "zone").length,
      elements: marqueeHit.refs.filter((r) => r.kind === "element").length,
      fields: marqueeHit.refs.filter((r) => r.kind === "field").length,
      consoles: marqueeHit.refs.filter((r) => r.kind === "console").length,
    };
  }
  else if (newFrame) fact = { kind: "fieldFrame", w: Math.round(newFrame.w), h: Math.round(newFrame.h) };
  else if (drawing) fact = { kind: "drawing", vertices: draft.length };
  else if (p.status) fact = p.status;
  else if (editingPolygon) {
    if (p.vertexMin) fact = { kind: "vertexMin" };
    else if (vertex !== null && editingPolygon.points[vertex]) fact = { kind: "vertex", index: vertex, at: editingPolygon.points[vertex] };
    else fact = { kind: "polygon", vertices: editingPolygon.points.length };
  }
  else if (single?.kind === "console") fact = { kind: "consolePlace" };
  const caption = sceneCaption(scene, size, drawing ? 1 : 0);
  const variantOf = shown.variants.find((x) => x.id === device);
  const ghostMedia = ghost ? present.media.find((m) => m.id === ghost.media) : undefined;
  const ghostView = ghost && ghostMedia ? (
    <div className="tb-simed-dropghost" style={boxStyle({ x: ghost.at[0], y: ghost.at[1], w: ghostMedia.w, h: ghostMedia.h })}>
      <img src={ghostMedia.file} alt="" draggable={false} />
      <span className="tb-simed-zone__tag"><Tag tone="accent" size="s">{`Новый элемент: ${ghostMedia.title}`}</Tag></span>
    </div>
  ) : null;

  // The scroll of the selected element, or of the element the selected zone lies in, under the canvas (card 18.2).
  // Not shown when there is nothing to scroll (card 18.3).
  const capFound = panoShown ? undefined : single?.kind === "element" ? scrollers.get(single.id) : singleZone?.in !== undefined ? scrollers.get(singleZone.in) : undefined;
  const capHost = capFound && capFound.max > 0 ? capFound : undefined;
  const capY = capHost?.el.scroll === "y";
  // It stands in the row of the scene's summary, right after it, as in the sketch.
  const scrollCaption = capHost ? (
    <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
      <Icon name={capY ? "arrow-down-up" : "arrow-left-right"} size={14} />
      <Text variant="body-s" tone="muted">{`Прокрутка «${capHost.el.id}»: ${positionText(capHost)}`}</Text>
      <IconButton
        icon={<Icon name={capY ? "arrow-up-to-line" : "arrow-left-to-line"} size={14} />}
        aria-label="В начало панорамы"
        title="В начало панорамы"
        size="xs"
        disabled={capHost.pos === 0}
        onClick={() => setSview((v) => scrollView(v, sceneId, capHost, 0))}
      />
      <Button variant="ghost" size="s" leadingIcon={<Icon name={capY ? "unfold-vertical" : "unfold-horizontal"} />} onClick={() => setPanoEl(capHost.el.id)}>
        Развернуть панораму
      </Button>
    </span>
  ) : null;

  // The panorama laid whole (card 18.5): the seams of its tiles and the frame of what the canvas shows.
  const panoHost = panoShown && panoEl ? realHosts.get(panoEl) : undefined;
  const panoMarks = panoHost ? (
    <>
      {panoHost.pano.tiles.slice(1).map((t, i) => {
        const seam: Box = panoHost.el.scroll === "y" ? { x: 0, y: t.offset, w: sceneW, h: 0 } : { x: t.offset, y: 0, w: 0, h: sceneH };
        return (
          <div key={t.offset} className={`tb-simed-tileseam${panoHost.el.scroll === "x" ? " tb-simed-tileseam--x" : ""}`} style={boxStyle(seam)}>
            <span><Tag tone="neutral" size="s">{`плитка ${i + 1} · плитка ${i + 2}`}</Tag></span>
          </div>
        );
      })}
      <div
        className="tb-simed-seen"
        style={boxStyle(panoHost.el.scroll === "y"
          ? { x: 0, y: panoHost.pos, w: sceneW, h: panoHost.el.h }
          : { x: panoHost.pos, y: 0, w: panoHost.el.w, h: sceneH })}
        title="Сейчас видно на холсте"
      />
    </>
  ) : null;

  return (
    <>
      {panoShown && panoEl && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          <Breadcrumbs
            aria-label="Хлебные крошки"
            items={[
              { label: realScene?.title ?? sceneId, onClick: (e) => { e.preventDefault(); leavePanorama.current(); } },
              { label: `Панорама «${panoEl}»` },
            ]}
          />
          <span className="ou-grow" />
          <Button variant="ghost" size="s" leadingIcon={<Icon name="arrow-left" />} onClick={() => leavePanorama.current()}>Вернуться к сцене</Button>
        </div>
      )}
      {fact && !panoShown && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          <Text variant="body-s" tone="muted">{statusLine(fact)}</Text>
        </div>
      )}
      <div
        ref={stageRef}
        className={`tb-simed-view tb-simed-stage${space ? " is-panning" : ""}${tool !== "select" || p.pipette ? " is-drawing" : ""}`}
        onPointerLeave={() => setLens(null)}
        tabIndex={0}
        aria-label={`Холст сцены «${caption.title}»`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onDragOver={(e) => {
          if (draggingFiles(e) && p.onDropRecording && !imagesOnly(e.dataTransfer.items)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            if (!fileOver?.recording) setFileOver({ element: null, recording: true });
            return;
          }
          if (draggingFiles(e) && p.onDropFiles) {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
            const element = elementAt(presentV, base, atOf(e.clientX, e.clientY));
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
          const dropped = draggingFiles(e) ? Array.from(e.dataTransfer.files) : [];
          if (dropped.length && p.onDropRecording && !dropped.every((f) => f.type.startsWith("image/"))) {
            e.preventDefault();
            setFileOver(null);
            p.onDropRecording(dropped);
            return;
          }
          if (draggingFiles(e) && p.onDropFiles) {
            e.preventDefault();
            setFileOver(null);
            const at = atOf(e.clientX, e.clientY);
            p.onDropFiles(Array.from(e.dataTransfer.files), [Math.round(at[0]), Math.round(at[1])], elementAt(presentV, base, at));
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
          {fileOver?.recording && (
            <div className="tb-simed-recdrop">
              <div className="tb-simed-recdrop__msg">
                <span className="tb-simed-recdrop__ico"><Icon name="film" size={32} /></span>
                <Text variant="heading-s">Отпустите, чтобы импортировать запись прохода</Text>
                <Text variant="body-m" tone="muted">Сцены добавятся к сценарию, открытая сцена не изменится</Text>
              </div>
            </div>
          )}
          {els.flatMap((node, i) => [node, looksOn(i)])}
          {looksOn(-1)}
          {conPlaces.length > 0 && (
            <div className="tb-simed-looks" style={{ width: sceneW, height: sceneH, transform: `scale(${scale})` }}>
              <ConsoleWindows s={shown} places={conPlaces} isShown={(c) => !c.hidden || conSelected(c)} isHidden={(c) => !!c.hidden} />
            </div>
          )}
          {owner}
          {conFrames}
          {places}
          {panoMarks}
          {boxZones}
          {p.menuView && !panoShown && (
            <MenuLayer
              scenario={shown}
              scene={scene}
              size={size}
              view={p.menuView}
              pick={p.menuPick ?? null}
              boxStyle={boxStyle}
              onFrame={p.onMenuFrame}
              onPick={p.onMenuPick}
              onDone={p.onMenuDone}
            />
          )}
          {(p.showOrder || p.focused) && !panoShown && (
            <FocusLayer scenario={shown} scene={scene} size={size} order={p.showOrder === true} focused={p.focused ?? null} boxStyle={boxStyle} markerId={markerId} />
          )}
          <svg className="tb-simed-overlay" viewBox={`0 0 ${sceneW} ${sceneH}`} preserveAspectRatio="none" aria-hidden="true">
            {!panoShown && scrollers.size > 0 && (
              <defs>
                {[...scrollers.values()].map((h) => (
                  <clipPath key={h.el.id} id={`${markerId}-cut-${h.el.id}`}>
                    <rect x={h.el.x} y={h.el.y} width={h.el.w} height={h.el.h} />
                  </clipPath>
                ))}
              </defs>
            )}
            {polyZones.map((z) => {
              const selected = isSel({ kind: "zone", id: z.id });
              const cut = !panoShown && z.in !== undefined && scrollers.has(z.in) ? `url(#${markerId}-cut-${z.in})` : undefined;
              return <polygon key={z.id} className={`tb-simed-poly${fadeOthers && !selected ? " is-faded" : ""}${selected ? " is-selected" : ""}`} points={svgPts(z.points)} clipPath={cut} />;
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
          {newFrame && <div className="tb-simed-field is-selected" style={boxStyle(newFrame)}>{handles(newFrame)}</div>}
          {marquee && <div className="tb-simed-marquee" style={boxStyle(marquee)} />}
          {ghostView}
        </div>
        {exitsOn && variantOf && !panoShown && (
          <ExitsLayer
            scenario={shown}
            device={variantOf}
            scene={scene}
            size={size}
            scale={scale}
            style={{ left: view.panX, top: view.panY, width: sceneW * scale, height: sceneH * scale }}
            gutter={exitsGutter(viewport().w)}
            openOn="dblclick"
            onOpenScene={(sc) => p.onOpenScene?.(sc)}
            edit={p.exitEdit}
          />
        )}
        {p.pipette && lens && (
          <div className="tb-simed-lens" style={{ left: lens.x, top: lens.y }} aria-hidden="true">
            <span className="tb-simed-lens__glass">
              <canvas ref={lensRef} width={LENS_PIXELS * LENS_ZOOM} height={LENS_PIXELS * LENS_ZOOM} />
            </span>
            <span className="tb-simed-lens__hex">{lens.hex}</span>
          </div>
        )}
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2 ou-stack--wrap">
        {panoHost ? (
          <Text variant="body-s" tone="muted">
            {`Панорама ${panoHost.pano.w} × ${panoHost.pano.h} · плиток ${panoHost.pano.tiles.length} · рамкой отмечено, что видно на холсте · зоны рисуются здесь в координатах панорамы`}
          </Text>
        ) : (
          <Text variant="body-s" tone="muted">
            {caption.title} · <span className="ou-text ou-text--mono-s">{caption.id}</span>{caption.rest}
          </Text>
        )}
        {scrollCaption}
        {p.pipette ? <><span className="ou-grow" /><Text variant="body-s" tone="muted">{PIPETTE_STATUS}</Text></>
          : p.note && <><span className="ou-grow" /><Text variant="body-s" tone="muted" role="status">{p.note}</Text></>}
      </div>
      {exitsOn && !panoShown && <ExitsLegend />}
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

/**
 * The frame of a part of a field place as a box.
 *
 * @param place - The place.
 * @param part - The part.
 * @returns The box, or `undefined`.
 */
function partOf(place: FieldPlacement, part: PlacePart): Box | undefined {
  if (part.which === "row") {
    const r = place.list?.rows.find((x) => x.value === part.option);
    return r ? { x: r.x, y: r.y, w: r.w, h: r.h } : undefined;
  }
  const rect = part.option === undefined ? place[part.which] : place.options?.find((o) => o.value === part.option)?.[part.which];
  return rect ? boxOf(rect) : undefined;
}

/** Props of {@link FieldPlaceView}. */
interface FieldPlaceViewProps {
  s: Scenario;
  place: FieldPlacement;
  title: string;
  selected: boolean;
  /** The one selected object: its tag and handles are shown. */
  single: boolean;
  option: string | null;
  boxStyle: (b: Box) => React.CSSProperties;
  handles: (b: Box) => ReactNode;
  /** A draft of an import (card 19.49): a text field place is a dashed warning frame with its name. */
  draft?: boolean;
}

/**
 * A field place on the canvas (decision Э4-7, cards 5.4–5.7): a text field as a frame; a check box and every option of
 * a choice as a mark in a dashed hit area, the mark of the initial value carrying the player's mark; a list as its
 * closed field with the initial value, and while selected the image of the open list with the rows. A place the
 * participant does not see on this scene — under a dialog drawn after its form, or on a hidden form — never gets here
 * unless selected (card 5.4).
 *
 * @param p - The place and how it is drawn.
 * @returns The frames.
 */
function FieldPlaceView(p: FieldPlaceViewProps) {
  const { place, selected, single, boxStyle, handles } = p;
  const def = p.s.fields?.find((f) => f.id === place.field);
  const labelOf = (v: unknown) => def?.options?.find((o) => o.value === v)?.label ?? "";
  const sel = selected ? " is-selected" : "";
  const tag = (text: string) => <span className="tb-simed-zone__tag"><Tag tone="success" size="s">{text}</Tag></span>;
  const parts = single ? editedParts(place, p.option) : [];
  const first = parts[0];
  const cur = first && "option" in first ? first.option : undefined;
  if (place.view === "list") {
    const box = placeBox(place);
    const media = place.list ? p.s.media.find((m) => m.id === place.list!.media) : undefined;
    return (
      <>
        {box && (
          <div className={`tb-simed-field tb-simed-field--list${sel}`} style={boxStyle(box)} title={p.title}>
            {single && tag(cur !== undefined ? `${p.title}: ${labelOf(cur)}` : `Поле: ${p.title}`)}
            {single && handles(box)}
          </div>
        )}
        {selected && place.list && media && (
          <img className="tb-simed-listimg" src={media.file} alt="" draggable={false} style={boxStyle({ x: place.list.x, y: place.list.y, w: place.list.w ?? media.w, h: place.list.h ?? media.h })} />
        )}
        {selected && place.list?.rows.map((r) => {
          const b = { x: r.x, y: r.y, w: r.w, h: r.h };
          const current = r.value === cur;
          return (
            <div key={r.value} className={`tb-simed-hit tb-simed-hit--row is-selected${current ? " is-current" : ""}${r.value === def?.initial ? " is-on" : ""}`} style={boxStyle(b)} title={`${p.title}: ${labelOf(r.value)}`}>
              {current && handles(b)}
            </div>
          );
        })}
      </>
    );
  }
  if (place.options?.length) {
    return (
      <>
        {place.options.map((o) => {
          const hit = boxOf(o.hit);
          const current = o.value === cur;
          return (
            <div key={`h-${o.value}`} className={`tb-simed-hit${sel}${current ? " is-current" : ""}`} style={boxStyle(hit)} aria-hidden="true">
              {current && handles(hit)}
            </div>
          );
        })}
        {place.options.map((o) => {
          const mark = boxOf(o.mark);
          const current = o.value === cur;
          return (
            <div key={`m-${o.value}`} className={`tb-simed-field tb-simed-field--choice${sel}${o.value === def?.initial ? " is-on" : ""}`} style={boxStyle(mark)} title={`${p.title}: ${labelOf(o.value)}`}>
              {current && tag(`${p.title}: ${labelOf(o.value)}`)}
              {current && handles(mark)}
            </div>
          );
        })}
      </>
    );
  }
  if (place.mark && place.hit) {
    const hit = boxOf(place.hit);
    const mark = boxOf(place.mark);
    const check = def?.kind === "check";
    return (
      <>
        <div className={`tb-simed-hit${selected ? " is-selected is-current" : ""}`} style={boxStyle(hit)} aria-hidden="true">
          {single && tag(p.title)}
          {single && handles(hit)}
        </div>
        <div className={`tb-simed-field${check ? " tb-simed-field--check" : ""}${sel}${check && def?.initial === true ? " is-on" : ""}`} style={boxStyle(mark)} title={p.title}>
          {single && handles(mark)}
        </div>
      </>
    );
  }
  const box = placeBox(place);
  if (!box) return null;
  return (
    <div className={`tb-simed-field${p.draft ? " tb-simed-field--draft" : ""}${sel}`} style={boxStyle(box)}
      title={p.title}>
      {p.draft
        ? <span className="tb-simed-zone__tag"><Tag tone="warning" size="s">{p.title}</Tag></span>
        : single && tag(`Поле: ${p.title}`)}
      {single && handles(box)}
    </div>
  );
}

/** The scale shown by the zoom control: «62 %». */
export const scaleLabel = (scale: number) => `${Math.round(scale * 100)} %`;

export type { Hit };
