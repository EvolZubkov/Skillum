/**
 * @module features/sim-editor/window/editor-window
 * @description The scenario editor window (plan Э2, decisions Э2-1 … Э2-15; subsections 5.1 and 5.3
 * of v2-design): a full-screen page of its own tab at `/author/questions/:id/scenario`, without the
 * author layout. It holds one document and its history; the menu bar, the toolbar, the tree, the
 * inspector, the keys and the problems panel all run the same named commands on it. Stage Э3 brings the
 * canvas of the «Сцена» view (plan Э3): zones and elements are selected, moved, drawn and edited there, by the
 * menus of the canvas and of the tree, by the keys of the window; «Карта» stands as a stub of its stage. The
 * «Галерея» view and the images part of the left panel are a file manager of the scenario's images (plan Э3, task 8):
 * folders, upload into a folder with its report, the menu and the properties of an image, the preview, moving into
 * a folder, dragging an image onto the canvas (a new element) and onto a scene of the tree (a new scene). Replacing an
 * image (plan Э3, task 9; decisions Э3-5, Э3-10, Э3-15): «Заменить изображение ▸» from a file, the gallery or the
 * clipboard, a file dropped on an element, Ctrl+V with an image; a size that does not match asks how to fit it. The
 * gallery links to a folder on the disk (task 10, decision Э3-9): a file saved there replaces its image in every scene.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useParams } from "wouter";
import { Button, Chip, EmptyState, ModalDialog, Spinner, Text, useToast } from "@skillum/ui-kit";
import type { Box, EventRef, MenuPlace, Reactions, Scenario } from "@shared/sim/contract";
import { itemReactions } from "@shared/sim/menus";
import { sameOn } from "@shared/sim/routes";
import type { Point } from "@shared/sim/geometry";
import { emptyScenario } from "@shared/sim/presets";
import { ScenarioReadError, asScenario } from "@shared/sim/upgrade";
import { scenarioHasGoal } from "@shared/sim/goal";
import "@/styles/tb-sim-editor.css";
import { useTheme } from "@/components/theme-provider";
import {
  addScene,
  deleteScene,
  duplicateScene,
  loadScreenshots,
  moveScene,
  renameScene,
  setStartScene,
  type Screenshot,
} from "../document/commands";
import { editorReducer, initEditorState, isDirty, selectedObjects, shownDocument, type EditorState } from "../document/editor-state";
import {
  addElement, addZone, bindField, bindZone, boundTo, copyObjects, deleteObjects, duplicateObjects, fieldsAlreadyOn, isSceneShot, moveLayer, moveObjects,
  moveZoneInList, pasteObjects as pasteObjects0, renameElement, sceneOf, setFrame, setHidden, setShadow, setZonePoints, setZoneProps, type LayerMove,
  type ObjectRef,
} from "../document/objects";
import { longAxis, scrollElementWithNew, setTiles, stitchedWithNew } from "../document/scroll-objects";
import { ScrollPasteDialog, type LongPasteMode } from "../media/scroll-paste-dialog";
import { loadImageFile, sliceImage, tileName, type LoadedImage } from "../media/slice";
import { MAX_IMAGE_SIDE } from "@shared/sim/limits";
import { ID_PATTERN, SCENE_ID_ERRORS, renameSceneId, sceneIdError } from "../document/scene-id";
import { insertVertex, nudgeStep, removeVertex } from "../canvas/geometry";
import { isPolygon, zoneOf, type CanvasTool, type Hit, type StatusFact } from "../canvas/gesture";
import {
  edgeMenu, elementDeleteText, elementRowMenu, emptyMenu, fieldPickMenu, fieldPlaceMenu, hiddenOf, objectMenu, ONCE_TIP, placeRefusalText, replaceItem, vertexMenu,
  zoneRowMenu,
} from "../canvas/menus";
import { SceneCanvas, canvasSelection, sceneSize, selectionOf, type SceneCanvasHandle } from "../canvas/scene-canvas";
import { redoLabel, undoLabel } from "../document/history";
import { selectionKey, type Selection } from "../document/selection";
import { KeysHelp } from "../help/keys-help";
import { Inspector } from "../inspector/inspector";
import { FieldNewDialog } from "../inspector/field-new-dialog";
import { ReferencesDialog } from "../inspector/references-dialog";
import { PresetDialog } from "../inspector/device-panel";
import { presetChange, setDevicePreset, type PresetChange } from "../document/scenario-props";
import { referenceLines, referencesLead } from "../inspector/field-facts";
import { addField, addFieldPlace, addFieldWithPlace, deleteField, nudgeMark, removeOption, renameFieldId, setListImage, setMarks, type FieldKind } from "../document/fields";
import { setPlaceLook } from "../document/look";
import { lookFromScreenshot, takesScreenshotLook } from "../canvas/screenshot-look";
import { fitMarks, fitMessage } from "../canvas/mark-fit";
import { referencesTo } from "../document/references";
import { chordOf, isTextField, resolveKey } from "../keymap";
import { ProblemsList } from "../problems/problems-panel";
import { orderProblems, problemTarget, stepProblem } from "../problems/where";
import { readDraft, DraftRequestError, type DraftView } from "../save/api";
import { RestoreBanner, SaveDialogs } from "../save/save-dialogs";
import { useSave } from "../save/use-save";
import { placeOf, runBatch, titleOf } from "../start/batch";
import { DEFAULT_DEPS, FolderUploader, IMAGE_ACCEPT, StartUploader, UploadReport, useScreenshotUpload, type ShotPlace } from "../start/start-view";
import { GalleryView, draggingFiles } from "../gallery/gallery-view";
import type { ImageActions } from "../gallery/image-panel";
import {
  addFolder, addMedia, deleteFolder, deleteMedia, FOLDER_NAME_ERRORS, TILE_TIP, tileUses, folderContents, folderNameError, folderOf, imagesIn,
  mediaNameError, mediaUses,
  moveMedia, NAME_ERRORS, renameFolder, renameMedia, ROOT_TITLE, sceneFromMedia,
} from "../gallery/media-model";
import { FolderDeleteDialog } from "../gallery/folder-delete-dialog";
import { folderMenu, imageMenu, TILE_SIZES, type TileSize } from "../gallery/menus";
import { MoveDialog } from "../gallery/move-dialog";
import { PreviewModal } from "../gallery/preview-modal";
import { FragmentDialog, type FragmentResult } from "../fragment/fragment-dialog";
import { pixelsCanvas, pngFile } from "../fragment/encode";
import { StitchDialog, type StitchOutcome } from "../media/stitch-dialog";
import { fragmentSource, placeFragment, setMarkImage, type FragmentTarget, type MarkState } from "../fragment/target";
import { copyImageToClipboard, imageFileOf, PASTE_NONE, pasteRefusal, readClipboardImage } from "../media/clipboard";
import { FitDialog, STAY_WARNING } from "../media/fit-dialog";
import type { ScrollView } from "../canvas/scroll-stage";
import { PickDialog } from "../media/pick-dialog";
import { useLinkedFolder } from "../media/use-linked-folder";
import {
  elementWithNew, pastedTitle, placeOfElement, replacedPanoramaText, replacedText, replaceMediaFile, replaceWith,
  replaceWithNew, sameSize, type FitMode,
} from "../media/replace";
import {
  attributeAddMenu, deviceAddMenu, deviceRowMenu, eventRowMenu, fieldAddMenu, fieldRowMenu, goalCheckRowMenu, keyRowMenu, menuDefAddMenu, menuDefRowMenu,
  menuFrameRowMenu, menuLevelRowMenu, menuPlaceRowMenu, operationRowMenu, placeMenuItems, routeAddMenu, routeRowMenu, sceneAddMenu, sceneRowMenu,
} from "../tree/row-menus";
import { addRoute, deleteRoute, duplicateRoute, moveRoute, setRouteProps } from "../document/routes";
import { exitAddr, removeExit } from "../document/exit-edit";
import { findTransition } from "@shared/sim/transitions";
import { actionsTo, addMilestone, addRouteLink, mergeRecorded, moveMilestone, removeMilestone, toggleMilestone, type SceneAction } from "../document/route-edit";
import { MapView, type MapViewHandle, type PendingLink } from "../map/map-view";
import { SceneLevel } from "../map/scene-level";
import { TransitionsLevel } from "../map/transitions-level";
import { recordBlocker, recordedSteps, recordingScenario } from "../run/record";
import { useOptimum } from "../routes/use-optimum";
import type { DeviceOptimum } from "../routes/optimum-calc";
import { shownRoutes } from "../map/layers";
import { hiddenChips, liveHidden, toggleHidden, type MapKind } from "../map/transition-view";
import { addDevice, copyFromDevice, copyScenesTo, deleteDevice, layoutCount, moveDevice, sameStage, type LayoutMode } from "../document/devices";
import { addStage, numberedTitle, placeScene, renameStage, scenePlaces, stagedNotice, withStagedScenes, type ScenePlace, type StagedScenes } from "../document/stages";
import { DeviceCopyDialog, DeviceStartDialog, MirrorDialog, PasteClearDialog, PasteRecalcDialog, shotText } from "../inspector/device-dialogs";
import type { TreeDrop } from "../tree/scenario-tree";
import { addGoalCheck, addOperation, deleteOperation, newOperationTitle, removeGoalCheck, renameOperationId, withCheckIds } from "../document/goal";
import { firstGoalAtoms, type EventPlace } from "../inspector/goal-facts";
import type { Pipette } from "../inspector/look-fields";
import { addKey, removeKey } from "../document/keys";
import { addToFocus } from "../document/focus-order";
import {
  addMenuDef, framePick, framesBlocked, levelMenu, placeLevel, placeMenu, placeOf as menuPlaceOf, removeLevel, removeMenuDef, removeMenuPlace, setContextOn, setItemFrame,
  setLevel, setMenuDef, setRowOverride,
} from "../document/menus";
import { contextObjectItems, contextRowItems } from "./context-place-items";
import {
  consoleAction, consoleRowMenu, hiddenAction, insertConsoleItems, isConsoleRow, modeCommandItems, renameAction, scopeModeItems, targetModeItems,
  type ConsoleAction,
} from "../console/console-actions";
import { ConsoleGraph } from "../console/graph-view";
import { ConsoleRoutePanel } from "../console/route-panel";
import { ConsoleMilestonePanel } from "../console/milestone-panel";
import { consoleMilestones, routeKey, routeNumbers, toggleConsoleMilestone } from "../console/route-model";
import { DictView } from "../console/dict-view";
import { autoLayout, writerConsole } from "../console/graph-model";
import { addMode, addTransition, consoleOf, consoleRunScene, isAttribute, removeConsolePlace, setConsolePlace, setMode } from "../document/consoles";
import type { MenuPick, MenuView } from "../canvas/menu-layer";
import { focusOrder } from "@shared/sim/focus";
import { addBranch, makeFinale, reactionsOfEvent, withEvent } from "../document/reactions";
import { EMPTY_WHEN } from "../document/conditions";
import { eventOf, eventSelection, eventTitle, newEffect, reactionsTree, sourceSelection } from "../reactions/reactions-model";
import { ScenarioTree } from "../tree/scenario-tree";
import {
  buildTree, defaultExpanded, markDrafts, openByDefault, routeColor, thumbOf, type TreeItem,
} from "../tree/tree-model";
import { confirmMark, draftKeys, markIssues, readMarks } from "../recording/marks";
import { canvasDrafts, draftCount, draftNote, draftsByScene } from "../recording/draft-note";
import { ImportReportBanner } from "../recording/draft-view";
import { importReport, type ImportReport } from "../recording/import-report";
import { browserSystem, useRecorder } from "../recording/recorder-files";
import { imagesOnly, startDrop, useRecordingEntry } from "../recording/use-recording-entry";
import { useRecordingImport } from "../recording/use-recording-import";
import { ImportWindow, ParsingDialog } from "../recording/import-window";
import { importTarget, newScenarioDevices } from "../recording/import-target";
import { applyImport } from "../recording/import-apply";
import {
  RecorderDialog, RecordingInput, RecordingRefusalDialog, RecordingStartCard,
} from "../recording/recording-entry-view";
import { Icon } from "./icons";
import { LeftPanel, type LeftTab } from "./left-panel";
import { Menubar, type MenubarHandle } from "./menubar";
import { editorMenus, type MenuCommand, type MenuDividerEntry, type MenuEntry, type PopupEntry } from "./menus";
import { readPanels, togglePart, writePanels, type PanelPrefs } from "./panels";
import { PopupMenu } from "./popup-menu";
import { saveStatus } from "./save-status";
import { Dock, scenarioSummary } from "./statusbar";
import { Toolbar, type ConsoleTools, type ConsoleView, type EditorView, type MapTools } from "./toolbar";
import { useChecks } from "./use-checks";
import { RunLayer, type RunStart } from "../run/run-layer";
import { downloadRunProtocol } from "../run/export-protocol";

/** The title of a new scenario. */
export const NEW_SCENARIO_TITLE = "Новый сценарий";

/** The session key of the chosen view. */
const VIEW_KEY = "tb.simEditor.view";

/** The session key of the preview size of the gallery. */
const SIZE_KEY = "tb.simEditor.gallerySize";

/** The routes the layers of the map hide, per question and device, kept between sessions (card 10.13). */
const LAYERS_KEY = "tb.simEditor.mapLayers";

/**
 * Reads the routes the layers of the map hide in a question.
 *
 * @param questionId - The question of the scenario.
 * @returns The hidden routes by device; none when nothing is kept.
 */
function readLayers(questionId: string): Record<string, string[]> {
  try {
    const all = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? "{}") as Record<string, Record<string, string[]>>;
    const own = all[questionId];
    return own && typeof own === "object" ? own : {};
  } catch {
    return {};
  }
}

/**
 * Keeps the routes the layers of the map hide in a question.
 *
 * @param questionId - The question of the scenario.
 * @param layers - The hidden routes by device.
 */
function writeLayers(questionId: string, layers: Record<string, string[]>): void {
  try {
    const all = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? "{}") as Record<string, Record<string, string[]>>;
    localStorage.setItem(LAYERS_KEY, JSON.stringify({ ...all, [questionId]: layers }));
  } catch { /* the layers stay for this session */ }
}

/** The view of the map and the filter of the «Переходы» view, per question and device (decision П-5, card 10.35). */
const MAP_VIEW_KEY = "tb.simEditor.mapView";

/** The view of the map of one device: «Маршруты» or «Переходы», and the conditions the filter hides. */
export interface MapViewPref {
  kind: MapKind;
  hidden: string[];
}

/**
 * Reads the views of the maps of a question.
 *
 * @param questionId - The question of the scenario.
 * @returns The view by device; none when nothing is kept.
 */
export function readMapViews(questionId: string): Record<string, MapViewPref> {
  try {
    const all = JSON.parse(localStorage.getItem(MAP_VIEW_KEY) ?? "{}") as Record<string, Record<string, MapViewPref>>;
    const own = all[questionId];
    if (!own || typeof own !== "object") return {};
    const out: Record<string, MapViewPref> = {};
    for (const [dev, v] of Object.entries(own)) {
      if (!v || typeof v !== "object") continue;
      out[dev] = {
        kind: v.kind === "transitions" ? "transitions" : "routes",
        hidden: Array.isArray(v.hidden) ? v.hidden.filter((k): k is string => typeof k === "string") : [],
      };
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Keeps the views of the maps of a question.
 *
 * @param questionId - The question of the scenario.
 * @param views - The view by device.
 */
export function writeMapViews(questionId: string, views: Record<string, MapViewPref>): void {
  try {
    const all = JSON.parse(localStorage.getItem(MAP_VIEW_KEY) ?? "{}") as Record<string, Record<string, MapViewPref>>;
    localStorage.setItem(MAP_VIEW_KEY, JSON.stringify({ ...all, [questionId]: views }));
  } catch { /* the view stays for this session */ }
}

/** «Показывать выходы со сцены», kept in the browser for every scenario (card 6.16). */
const EXITS_KEY = "tb.simEditor.showExits";

/**
 * Reads whether the layer of entries and exits is on.
 *
 * @returns Whether it is.
 */
function readShowExits(): boolean {
  try { return localStorage.getItem(EXITS_KEY) === "1"; } catch { return false; }
}

/**
 * Keeps whether the layer of entries and exits is on.
 *
 * @param on - Whether it is.
 */
function writeShowExits(on: boolean): void {
  try { localStorage.setItem(EXITS_KEY, on ? "1" : "0"); } catch { /* kept for this session */ }
}

/** «Миникарта» on the map, kept in the browser for every scenario (card 10.11, point 10 of PLAN_sim_minimap.md). */
const MINIMAP_KEY = "tb.simEditor.showMinimap";

/**
 * Reads whether the minimap is shown; it is unless the author switched it off.
 *
 * @returns Whether it is.
 */
export function readShowMinimap(): boolean {
  try { return localStorage.getItem(MINIMAP_KEY) !== "0"; } catch { return true; }
}

/**
 * Keeps whether the minimap is shown.
 *
 * @param on - Whether it is.
 */
export function writeShowMinimap(on: boolean): void {
  try { localStorage.setItem(MINIMAP_KEY, on ? "1" : "0"); } catch { /* kept for this session */ }
}

/** Widths of the side panels, px: default, least, most. */
const LEFT_W = { def: 360, min: 240, max: 640 };
const RIGHT_W = { def: 400, min: 280, max: 640 };

/** What the window opens. */
export interface OpenedDocument {
  scenario: Scenario;
  /** Never saved: a new scenario, or one the editor cannot read. */
  fresh: boolean;
  /** Why the stored scenario was not read. */
  readError: string | null;
  /** The scenes without a stage the window put into the first stage (decision К6): the document is not saved then. */
  staged: StagedScenes | null;
}

/**
 * The plain text of the question's prompt, the task of a new scenario.
 *
 * @param html - The prompt.
 * @returns The text.
 */
/** The place of a menu on a scene of a device, if it stands there. */
const placeOfScene = (s: Scenario, device: string, scene: string, menu: string): MenuPlace | undefined => {
  const sc = sceneOf(s, device, scene);
  return sc ? menuPlaceOf(sc, menu) : undefined;
};

const plainText = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();

/**
 * The document the window opens: the draft or the published version; a new scenario when there is
 * none, or when the stored one cannot be read (contract v3, no compatibility).
 *
 * @param view - What was read.
 * @returns The document.
 */
export function openDocument(view: DraftView): OpenedDocument {
  const fresh = () => emptyScenario({ title: NEW_SCENARIO_TITLE, task: plainText(view.task ?? "") });
  if (view.scenario === null || view.scenario === undefined) return { scenario: fresh(), fresh: true, readError: null, staged: null };
  try {
    // Step П4б (decisions П4б-3, П4б-9): the kind left the model, and every goal check carries its key; the first
    // save writes the document so.
    const { kind: _kind, ...stored } = asScenario(view.scenario as never);
    const read = withCheckIds(stored);
    const staged = withStagedScenes(read);
    return { scenario: staged?.scenario ?? read, fresh: false, readError: null, staged };
  } catch (e) {
    if (e instanceof ScenarioReadError) return { scenario: fresh(), fresh: true, readError: e.message, staged: null };
    throw e;
  }
}

/**
 * The selection a window opens with: the start scene of the first device, or that device.
 *
 * @param s - The document.
 * @returns The selection.
 */
export function initialSelection(s: Scenario): Selection | null {
  const v = s.variants[0];
  if (!v) return { kind: "scenario" };
  const start = v.scenes.find((x) => x.id === v.start) ?? v.scenes[0];
  return start ? { kind: "scene", device: v.id, scene: start.id } : { kind: "device", device: v.id };
}

/**
 * The device a selection belongs to, else the first one.
 *
 * @param s - The document.
 * @param sel - The selection.
 * @returns The device id.
 */
function deviceOf(s: Scenario, sel: Selection | null): string | undefined {
  return (sel && "device" in sel ? sel.device : undefined) ?? s.variants[0]?.id;
}

/**
 * Reads the view kept in this tab.
 *
 * @returns The view.
 */
/**
 * The menu the canvas shows for a selection on the shown scene: a place, a level, or the event of an item on it.
 *
 * @param sel - The selection.
 * @param scene - The scene the canvas shows.
 * @returns The view, or `null`.
 */
function menuViewOf(sel: Selection | null, scene: string | undefined): MenuView | null {
  if (!sel || !("scene" in sel) || sel.scene !== scene) return null;
  if (sel.kind === "menuPlace") return { menu: sel.menu };
  if (sel.kind === "menuLevel") return { menu: sel.menu, level: sel.level };
  return null;
}

function readView(): EditorView {
  try {
    const v = sessionStorage.getItem(VIEW_KEY);
    return v === "map" || v === "gallery" ? v : "scene";
  } catch {
    return "scene";
  }
}

/**
 * Reads the preview size of the gallery kept in this tab.
 *
 * @returns The size; «Крупные значки» by default.
 */
function readSize(): TileSize {
  try {
    const v = sessionStorage.getItem(SIZE_KEY);
    return TILE_SIZES.some(([k]) => k === v) ? (v as TileSize) : "l";
  } catch {
    return "l";
  }
}

/** A popup menu open in the window. */
/** What waits for the next steps of the editor: «Новая зона…» and «Новое сочетание клавиш…» of a transition (Э8-6). */
const MAP_LATER = "Появится на следующих этапах редактора";

interface OpenMenu {
  label: string;
  entries: PopupEntry[];
  at: { x: number; y: number };
  /** A menu of the canvas: what the line over the canvas says while it is open. */
  status?: StatusFact;
  /** A caption over the items (the field pick, card 5.8). */
  heading?: string;
  /** A head with a title and a line under it (cards 10.9, 10.22). */
  head?: { title: string; meta?: string };
  /** Esc in the menu: the field pick drops its frame (card 5.8). */
  onCancel?: () => void;
}

/**
 * Why copies of field places were not pasted: their fields already stand on the scene.
 *
 * @param doc - The document.
 * @param fields - The field ids.
 * @returns The message.
 */
function placeRefusal(doc: Scenario, fields: readonly string[]): string {
  return placeRefusalText(fields.map((id) => doc.fields?.find((f) => f.id === id)?.title ?? id));
}

/** A new field place inserted from a menu: its size, scene pixels. */
const NEW_FIELD_PLACE = { w: 300, h: 40 };

/** A frame drawn for a new field place, waiting for its field (card 5.8). */
interface PendingPlace {
  device: string;
  scene: string;
  frame: Box;
}

/** A new zone inserted from a menu: its size, scene pixels (card 4.13: «с размером по умолчанию»). */
const NEW_ZONE = { w: 200, h: 60 };

/** Labels of the layer commands in the history. */
const LAYER_LABEL: Record<LayerMove, string> = {
  front: "На передний план", forward: "Переместить вперёд", backward: "Переместить назад", back: "На задний план",
};

/**
 * The objects of a scene among the selected ones of the window.
 *
 * @param sel - The selected objects of the window.
 * @returns The scene and its objects, or `null` when none is a zone or an element.
 */
function objectsOf(sel: readonly Selection[]): { device: string; scene: string; refs: ObjectRef[] } | null {
  // A field place is an object of its scene as a zone is (decision Э4-7).
  // So is a console place (card 17.15).
  const first = sel.find((w) => w.kind === "zone" || w.kind === "element" || w.kind === "fieldPlace" || w.kind === "consolePlace");
  if (!first || !("scene" in first)) return null;
  const c = canvasSelection(sel, first.device, first.scene);
  return c.objects.length ? { device: first.device, scene: first.scene, refs: c.objects } : null;
}

/** The element whose image is replaced. */
interface ReplaceTarget {
  device: string;
  scene: string;
  element: string;
}

/** Where a new element goes: a scene and a point, `null` for the middle of the view. */
interface InsertPlace {
  device: string;
  scene: string;
  at: Point | null;
}

/** An image that does not match its place, waiting for the way to fit it (card 12.12). */
interface FitAsk {
  place: Box;
  image: { w: number; h: number; name: string; src: string };
  sceneShot: boolean;
  done: (mode: FitMode) => void;
}

/** What the window of a picked file or a gallery pick is for. */
type PickFor = { kind: "replace"; t: ReplaceTarget } | { kind: "insert"; p: InsertPlace } | { kind: "media"; media: string };

/**
 * The size of an image file.
 *
 * @param file - The file.
 * @returns Its size, or `null` when the browser cannot read it.
 */
async function imageSize(file: File): Promise<{ w: number; h: number } | null> {
  try {
    const b = await createImageBitmap(file);
    const size = { w: b.width, h: b.height };
    b.close();
    return size;
  } catch {
    return null;
  }
}

/** Props of {@link EditorWindow}. */
export interface EditorWindowProps {
  questionId: string;
  view: DraftView;
}

/**
 * The editor window over a read draft.
 *
 * @param p - The question and what was read.
 * @returns The window.
 */
export function EditorWindow({ questionId, view: draft }: EditorWindowProps) {
  const opened = useMemo(() => openDocument(draft), [draft]);
  const [st, dispatch] = useReducer(editorReducer, opened, (o): EditorState => ({
    ...initEditorState(o.scenario, { saved: !o.fresh && !o.staged, marks: readMarks(draft.importMarks) }),
    selection: initialSelection(o.scenario),
  }));
  const present = st.history.present;
  const shown = shownDocument(st);
  const dirty = isDirty(st);
  const stRef = useRef(st);
  stRef.current = st;
  const { push: toast } = useToast();
  const { theme, toggleTheme, setTheme } = useTheme();

  const save = useSave({
    questionId,
    view: draft,
    present,
    marks: st.marks,
    dirty,
    dispatch,
    onFailure: (f) => toast({ tone: "error", title: f.title, description: f.description }),
    onNotice: (text) => toast({ tone: "info", title: text }),
  });
  // Scenes without a stage were put into the first stage when the window opened (decision К6): said once.
  const stagedSaid = useRef(false);
  useEffect(() => {
    if (stagedSaid.current || !opened.staged) return;
    stagedSaid.current = true;
    toast({ tone: "info", title: stagedNotice(opened.staged) });
  }, [opened.staged, toast]);

  const checks = useChecks(present);
  const routeErrors = useCallback((dev: string, route: string) => checks.issues
    .filter((x) => x.level === "error" && x.where.kind === "route" && x.where.device === dev && x.where.route === route)
    .map((x) => x.message), [checks.issues]);
  // The draft marks of imports (plan of the recording import, task Р12) speak in «Проверки» as warnings.
  const marked = useMemo(() => markIssues(present, st.marks), [present, st.marks]);
  const issues = useMemo(() => orderProblems([...checks.issues, ...marked]), [checks.issues, marked]);
  // Why a route of the device cannot be recorded (finding 2 of the Э8 acceptance): route errors do not block it.
  const recordHintOf = useCallback((dev: string) => recordBlocker(present, checks.issues, dev), [present, checks.issues]);
  const errors = checks.errors.length;
  const warnings = checks.warnings.length + marked.length;
  const status = saveStatus({
    dirty, offline: save.facts.offline, hasDraft: save.facts.hasDraft, savedAt: save.facts.savedAt,
    everPublished: save.facts.everPublished, publishedAt: save.facts.publishedAt, errors,
  });

  const [prefs, setPrefsState] = useState<PanelPrefs>(() => readPanels());
  const setPrefs = (p: PanelPrefs) => { setPrefsState(p); writePanels(p); };
  const [view, setViewState] = useState<EditorView>(readView);
  const setView = (v: EditorView) => {
    setViewState(v);
    try { sessionStorage.setItem(VIEW_KEY, v); } catch { /* the view stays for this render */ }
  };
  const [leftW, setLeftW] = useState(LEFT_W.def);
  const [imagesH, setImagesH] = useState<number | null>(null);
  const [rightW, setRightW] = useState(RIGHT_W.def);
  // The operation just added by «+» of «Операции»: its title takes the focus once (card 8.13).
  const [freshOperation, setFreshOperation] = useState<string | null>(null);
  // The author's test run over the window (PLAN_sim_e5_run.md, task 3): where it starts; `null` — no run.
  const [runOpen, setRunOpen] = useState<{ start: RunStart; scene?: string } | null>(null);
  // The device of the test run, picked in the list right of «Тестовый прогон»: remembered by the window, never written
  // into the scenario (decision Э7-11).
  const [runDev, setRunDev] = useState<string | undefined>(undefined);
  // «Запись маршрута» (stage Э8, card 11.6): the route recorded; `null` — no recording.
  const [recording, setRecording] = useState<{ device: string; route: string } | null>(null);
  const runOpenRef = useRef(false);
  runOpenRef.current = runOpen !== null || recording !== null;
  // The map (stage Э8): the scene whose second level is open, the route drawn alone — kept while a scene of the map is
  // selected, so a double click on it still puts the milestones of that route — and the arrow of a new transition
  // waiting for its route and action (cards 10.9, 10.22).
  const [mapScene, setMapScene] = useState<string | null>(null);
  const [mapRoute, setMapRoute] = useState<{ device: string; route: string } | null>(null);
  const [layers, setLayers] = useState<Record<string, string[]>>(() => readLayers(questionId));
  // The view of the map and the filter of «Переходы», per device, kept between sessions (decision П-5).
  const [mapViews, setMapViews] = useState<Record<string, MapViewPref>>(() => readMapViews(questionId));
  const mapViewOf = (dev: string): MapViewPref => mapViews[dev] ?? { kind: "routes", hidden: [] };
  const changeMapView = (dev: string, change: Partial<MapViewPref>) => {
    setMapViews((was) => {
      const next = { ...was, [dev]: { ...(was[dev] ?? { kind: "routes", hidden: [] }), ...change } };
      writeMapViews(questionId, next);
      return next;
    });
  };
  // «Подсветить оптимум» pressed on the map (card 10.10): a view of this session, never written into the scenario.
  const [optOn, setOptOn] = useState(false);
  /**
   * A check box of the layers menu changed (card 10.13): the routes hide or show, the routes of the device are selected
   * so the map leaves the route drawn alone, and the choice is kept for the next session.
   *
   * @param dev - The device of the map.
   * @param off - The routes hidden now.
   */
  const changeLayers = (dev: string, off: string[]) => {
    setLayers((was) => {
      const next = { ...was, [dev]: off };
      writeLayers(questionId, next);
      return next;
    });
    setMapRoute(null);
    dispatch({ type: "select", where: { kind: "section", section: "routes", device: stRef.current.history.present.variants.length > 1 ? dev : undefined } });
  };
  /**
   * «Показать оптимум на карте» from the menu «Сценарий» or the result of a run (cards 10.10, 11.4): the run closes, the
   * routes of the device are selected, the map shows every route of it with the optimum highlighted, as card `map-opt`.
   *
   * @param dev - The device whose optimum is shown.
   */
  const showOptimum = (dev: string) => {
    setRunOpen(null);
    setMapScene(null);
    setMapRoute(null);
    setLayers((was) => {
      const next = { ...was, [dev]: [] };
      writeLayers(questionId, next);
      return next;
    });
    dispatch({ type: "select", where: { kind: "section", section: "routes", device: stRef.current.history.present.variants.length > 1 ? dev : undefined } });
    setView("map");
    setOptOn(true);
  };
  const showOptimumRef = useRef(showOptimum);
  showOptimumRef.current = showOptimum;
  /**
   * Why «Показать оптимум на карте» stands disabled for a device.
   *
   * @param dev - The device.
   * @returns The reason; `false` — it is available.
   */
  const optimumHintOf = (dev: string | undefined): string | false => {
    const v = present.variants.find((x) => x.id === dev);
    if (!v || !v.scenes.length) return "У устройства нет сцен";
    return (v.routes ?? []).length > 1 ? false : "Нужно больше одного маршрута устройства";
  };
  const [linkAsk, setLinkAsk] = useState<{ device: string; from: string; to: string; at: { x: number; y: number }; route?: string; actions?: SceneAction[]; milestone?: string } | null>(null);
  const linkRef = useRef(linkAsk);
  linkRef.current = linkAsk;
  // The arrow of a new transition being drawn on the map: from which scene of which device (card 10.28).
  const [linkDrag, setLinkDrag] = useState<{ device: string; from: string } | null>(null);

  const root = useMemo(() => markDrafts(buildTree(present), draftKeys(present, st.marks)), [present, st.marks]);
  const autoOpen = useMemo(() => openByDefault(root), [root]);
  const [expanded, setExpanded] = useState<string[]>(() => defaultExpanded(buildTree(opened.scenario)));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  // «Переопределить у строки» opens the new override in the «Реакции» tab from inside the command runner (card 18.10).
  const openEventRef = useRef<((where: Selection) => void) | null>(null);
  // A target clicked on the second level without a route chosen: the menu «Для какого маршрута» is open for it (card 10.23).
  const levelAsk = useRef<{ device: string; scene: string; on: EventRef } | null>(null);
  const [askDelete, setAskDelete] = useState<{ device: string; scene: string } | null>(null);
  // Deleting a console, a mode or a dictionary command that takes more than its row asks first (card 17.7).
  const [askConsole, setAskConsole] = useState<Extract<ConsoleAction, { kind: "ask" }> | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  // The entries of the recording import (plan of the recording import, task Р13): the file, the refusal, the recorder.
  const recEntry = useRecordingEntry();
  // The analysis of the opened recording and the import window (task Р14).
  const recTarget = useMemo(() => importTarget(present), [present]);
  const recImport = useRecordingImport(recEntry.opened, recEntry.closeOpened, recTarget);
  // The report of the last import over the canvas (decision 19): not stored, × closes it for good.
  const [recReport, setRecReport] = useState<ImportReport | null>(null);
  const recDevices = useMemo(() => (recTarget ? undefined : newScenarioDevices(present)), [recTarget, present]);
  const recorder = useRecorder();
  const system = useMemo(() => browserSystem(), []);
  const [recorderOpen, setRecorderOpen] = useState(false);
  /** A start-screen drop with a recording (card 19.1): the recording opens, the rest waits in the report. */
  const startRecording = (files: File[]): boolean => {
    const d = startDrop(files);
    if (!d) return false;
    upload.refuse(d.refused);
    void recEntry.open(d.recording);
    return true;
  };
  const [problem, setProblem] = useState<number | null>(null);
  const menubar = useRef<MenubarHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const canvas = useRef<SceneCanvasHandle>(null);
  // The scroll positions of the frames on the canvas (step 10, card 18.2): a view of the editor, not the document.
  const [scrollView, setScrollView] = useState<ScrollView>({});
  /** The map of a device, while it is shown: the scale buttons of the toolbar drive it (finding 6 of the Э8 acceptance). */
  const mapView = useRef<MapViewHandle>(null);
  const [mapScale, setMapScale] = useState(1);
  /**
   * The console whose session graph the «Сцена» view shows in place of the canvas (card 17.6): a mode or a command of
   * the graph selected, or «Открыть граф»; anything that stands on a scene brings the canvas back.
   */
  const [graph, setGraph] = useState<string | null>(null);
  // The route shown over the graph of a console (card 17.14): a route of the device in the window; another graph or
  // closing it drops the layer.
  const [graphRoute, setGraphRoute] = useState<string | null>(null);
  /** The milestone of the console route open in the panel (card 17.23); `null` — the route itself. */
  const [conMs, setConMs] = useState<string | null>(null);
  useEffect(() => { setGraphRoute(null); }, [graph]);
  /** The view of that console: its session graph or its dictionary (cards 17.6, 17.7). */
  const [consoleView, setConsoleView] = useState<ConsoleView>("graph");
  const graphView = useRef<MapViewHandle>(null);
  const [graphScale, setGraphScale] = useState(1);
  /** A new arrow of the graph waiting for its command in the menu, or the mode and command of «Добавить переход». */
  const [graphLink, setGraphLink] = useState<{ console: string; from: string; to: string } | null>(null);
  const graphLinkRef = useRef(graphLink);
  graphLinkRef.current = graphLink;
  const graphOut = useRef<{ console: string; from: string; at: { x: number; y: number }; command?: string } | null>(null);
  const [tool, setTool] = useState<CanvasTool>("select");
  const [showZones, setShowZones] = useState(true);
  const [showFields, setShowFields] = useState(true);
  const [showOrder, setShowOrder] = useState(false);
  const [showFocus, setShowFocus] = useState(false);
  // «Показывать выходы со сцены» (card 6.16): kept in the browser and shown on every scene.
  const [showExits, setShowExitsState] = useState(readShowExits);
  const [showMinimap, setShowMinimap] = useState(readShowMinimap);
  const setShowExits = useCallback((v: boolean | ((was: boolean) => boolean)) => {
    setShowExitsState((was) => {
      const next = typeof v === "function" ? v(was) : v;
      writeShowExits(next);
      return next;
    });
  }, []);
  /** The current option of the selected choice place: its frames have the handles (card 5.5). */
  const [fieldOption, setFieldOption] = useState<string | null>(null);
  // Read by the keyboard handler, which is bound once per a few dependencies, not per render.
  const fieldOptionRef = useRef(fieldOption);
  fieldOptionRef.current = fieldOption;
  // The caption under the canvas after a look or marks were taken from the screenshot (cards 5.14, 5.16): it belongs
  // to the edit that made it — `doc` is the document that edit produced, set on the first change after it — and goes
  // with the next change.
  const [canvasNote, setCanvasNote] = useState<{ text: string; doc: Scenario | null } | null>(null);
  useEffect(() => {
    setCanvasNote((n) => (!n ? n : n.doc === null ? { ...n, doc: present } : n.doc === present ? n : null));
  }, [present]);
  /** A frame drawn for a new field place, waiting for its field (card 5.8). */
  const [pendingPlace, setPendingPlace] = useState<PendingPlace | null>(null);
  /** «Записать» of a key binding (card 7.10): the binding being recorded, or `null` for a new one not written yet. */
  const [keyRec, setKeyRec] = useState<{ device: string; scene: string; key: string | null } | null>(null);
  // Another object selected: the recording of a binding ends with the old combination.
  const selKeyNow = st.selection ? selectionKey(st.selection) : "";
  useEffect(() => {
    setKeyRec((kr) => (kr && kr.key !== null && selKeyNow !== selectionKey({ kind: "key", device: kr.device, scene: kr.scene, key: kr.key }) ? null : kr));
  }, [selKeyNow]);
  useEffect(() => {
    setFreshOperation((f) => (f && selKeyNow !== selectionKey({ kind: "operation", operation: f }) ? null : f));
  }, [selKeyNow]);
  // A route or a milestone selected is the route the map draws alone, and stays so while a scene of the map is
  // selected; «Маршруты» shows every route (decision 85). A route or «Маршруты» selected shows the map (cards 10.2, 10.29).
  useEffect(() => {
    const w = stRef.current.selection;
    if (w?.kind === "route" || w?.kind === "milestone") setMapRoute({ device: w.device, route: w.route });
    else if (w?.kind === "section" && w.section === "routes") setMapRoute(null);
    if (w?.kind === "route" || (w?.kind === "section" && w.section === "routes")) {
      setViewState((v) => {
        if (v !== "scene") return v;
        try { sessionStorage.setItem(VIEW_KEY, "map"); } catch { /* the view stays for this render */ }
        return "map";
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKeyNow]);
  /**
   * The pipette (card 8.8, decision Э4-25): the colour field it is on, what takes the colour, and the object whose
   * properties stay in the inspector while the tree shows other scenes.
   */
  const [pipette, setPipette] = useState<{ key: string; take: (color: string) => void; sel: Selection | null } | null>(null);
  const pipetteHost: Pipette = {
    key: pipette?.key ?? null,
    toggle: (key, take) => setPipette((p) => (p?.key === key ? null : { key, take, sel: stRef.current.selection })),
  };
  // Esc turns the pipette off before any other key of the window sees it.
  useEffect(() => {
    if (!pipette) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPipette(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pipette]);
  /** The place whose open list takes an image from the gallery (card 5.7). */
  const [listPick, setListPick] = useState<{ device: string; scene: string; field: string } | null>(null);
  /** The window «Вырезать фрагмент» and what it was opened for (plan Э9). */
  const [fragment, setFragment] = useState<FragmentTarget | null>(null);
  /** The mark state of the selected place that takes an image from the gallery (card 5.5). */
  const [markPick, setMarkPick] = useState<{ device: string; scene: string; field: string; state: MarkState } | null>(null);
  const [scale, setScale] = useState(1);
  const [vertexMin, setVertexMin] = useState(false);
  const [folded, setFolded] = useState<string[]>([]);
  /** The tab of the scenario part: «Структура» or «Реакции» (plan Э4, task 4). */
  const [leftTab, setLeftTab] = useState<LeftTab>("structure");
  /** The rows of the «Реакции» tab the author opened, and the ones open by default the author folded. */
  const [rxOpen, setRxOpen] = useState<string[]>([]);
  const [rxFolded, setRxFolded] = useState<string[]>([]);
  const [askElement, setAskElement] = useState<{ device: string; scene: string; element: string; text: string } | null>(null);
  // The gallery: the open folder (`undefined` — «Все изображения»), the folders «Назад» returns to, the preview size.
  const [gFolder, setGFolder] = useState<string | undefined>(undefined);
  const [gBack, setGBack] = useState<(string | undefined)[]>([]);
  const [gSize, setGSizeState] = useState<TileSize>(readSize);
  const [renamingMedia, setRenamingMedia] = useState<string | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ ids: string[]; index: number } | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  /** The folder whose deletion waits for its name (card 12.25). */
  const [folderDel, setFolderDel] = useState<string | null>(null);
  /** «Новое поле» of the given kind is open (card 5.10). */
  const [newField, setNewField] = useState<FieldKind | null>(null);
  /** The option whose deletion asks first: the scenario refers to it (card 5.9). */
  const [optionDel, setOptionDel] = useState<{ field: string; value: string } | null>(null);
  /** The operation whose «Удалить» waits for the dialog of its references (card 8.16). */
  const [operationDel, setOperationDel] = useState<string | null>(null);
  // A field of the scenario asked to be deleted: the dialog of its references (card 5.12).
  const [fieldDel, setFieldDel] = useState<string | null>(null);
  // A new preset whose screenshots stop matching waits for «Сменить» (decision Э4-19, card 9.10).
  // A font problem opens «Шрифты» of the look (decision Э4-12): the count remounts the panel with that section open.
  const [lookFonts, setLookFonts] = useState(0);
  /** «Цены действий в настройках сценария» was followed: the scenario opens with «Стоимость действий» (card 7.6). */
  const [costsOpen, setCostsOpen] = useState(0);
  /** «Расставить рамки» of a menu place or level (card 7.5). */
  const [menuPick, setMenuPick] = useState<(MenuPick & { device: string; scene: string }) | null>(null);
  /** «Выбрать картинку» / «Заменить» of a menu level: the gallery picks the image (card 7.4). */
  // Several devices (plan Э7, task 6): «С чего начать?» of a new device, «Скопировать из устройства», and «Создать такую же
  // сцену у …?» after a scene is added on one of several devices (cards 9.3, 9.5, 9.7).
  const [deviceStart, setDeviceStart] = useState<string | null>(null);
  // «Вставка › Сцена» and «Вставка › Этап» when the selection does not say where (cards 3.10, 3.11).
  const [placing, setPlacing] = useState<{ kind: "scene"; device: string; index: number } | { kind: "stage"; index: number } | null>(null);
  const [deviceCopy, setDeviceCopy] = useState<{ to: string; stage?: string } | null>(null);
  const [mirror, setMirror] = useState<{ device: string; scene: string } | null>(null);
  // Scenes cut or copied in the tree (card 3.4), and a paste into a device of another size waiting for its answers
  // (cards 9.8, 9.9).
  const sceneClip = useRef<{ device: string; scenes: string[]; cut: boolean } | null>(null);
  const [pasteAsk, setPasteAsk] = useState<{ step: "recalc" | "clear"; from: string; scenes: string[]; cut: boolean; to: string; place: ScenePlace } | null>(null);
  const shotsInput = useRef<HTMLInputElement>(null);
  const [levelPick, setLevelPick] = useState<{ device: string; scene: string; menu: string; level: string } | null>(null);
  /** «Своё изображение» of «Вид в фокусе»: the zone whose image the gallery picks (card 7.6). */
  const [focusPick, setFocusPick] = useState<{ device: string; scene: string; zone: string } | null>(null);
  const [presetAsk, setPresetAsk] = useState<{ device: string; key: string; change: PresetChange } | null>(null);
  // The folder an upload of the library goes to; the input of «Загрузить изображения».
  const uploadFolder = useRef<string | undefined>(undefined);
  const libraryInput = useRef<HTMLInputElement>(null);
  // The scene the «Сцена» view showed last: an image or a folder selected in the images part keeps it on the canvas.
  const lastPlace = useRef<{ device: string; scene: string } | null>(null);
  // Where the open menu of the canvas was opened: the point «Вставка ▸» puts an object at, the side «Добавить вершину»
  // takes. Forgotten when the menu closes.
  const menuHit = useRef<{ at: Point; edge: number | null; element?: ReplaceTarget } | null>(null);
  // Replacing and inserting images: the window of the way to fit, the gallery pick, the target of the file input.
  const [fit, setFit] = useState<FitAsk | null>(null);
  // A long image waiting for the way to put it on the scene (step 10, card 18.1).
  // «Собрать панораму…» of an element and «Вставка › Панорама из скриншотов…» (step 10, cards 18.6–18.8).
  const [stitching, setStitching] = useState<{ device: string; scene: string; element: string | null; wantShot: boolean } | null>(null);
  const [longPaste, setLongPaste] = useState<{ p: InsertPlace; file: File; title: string; image: LoadedImage; axis: "x" | "y"; at: Point } | null>(null);
  const [picking, setPicking] = useState<Exclude<PickFor, { kind: "media" }> | null>(null);
  const pickFor = useRef<PickFor | null>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  // The picture Ctrl+C of an element wrote into the system clipboard along with the objects: Ctrl+V of that same
  // picture pastes the objects. Forgotten when the window loses focus — the clipboard may change outside.
  const ownImage = useRef<{ w: number; h: number; clip: unknown } | null>(null);

  const sel = st.selection;
  const selScene = sel?.kind === "scene" ? sel : null;
  if (sel && "scene" in sel) lastPlace.current = { device: sel.device, scene: sel.scene };
  const last = lastPlace.current && present.variants.find((v) => v.id === lastPlace.current?.device)?.scenes.some((x) => x.id === lastPlace.current?.scene)
    ? lastPlace.current : null;
  /**
   * The device of a selection; a selection without one (an image, a folder) keeps the device shown last.
   *
   * @param doc - The document.
   * @param w - The selection.
   * @returns The device id.
   */
  const devOf = (doc: Scenario, w: Selection | null) => (w && "device" in w ? w.device : undefined) ?? lastPlace.current?.device ?? deviceOf(doc, w);
  const device = devOf(present, sel);
  const variant = present.variants.find((v) => v.id === device);
  // The numbers of the routes of one device, counted in a Web Worker while «Маршруты», a route or the scenario is
  // shown (decision Э7-8): the device of the selection, or the only one.
  const optDevice = sel?.kind === "route" ? sel.device
    : sel?.kind === "section" && sel.section === "routes" ? sel.device ?? (present.variants.length === 1 ? present.variants[0].id : undefined)
      : sel?.kind === "scenario" ? device
        // The map counts too: «Подсветить оптимум» needs the optimum route before it is pressed (card 10.10).
        : view === "map" && !mapScene ? device
          : undefined;
  const routesOpt = useOptimum(present, optDevice, optDevice !== undefined);
  // The last optimum counted per device: while an edit is counted again the highlight stays instead of blinking.
  const lastOpt = useRef<Record<string, DeviceOptimum>>({});
  if (routesOpt.status === "done") lastOpt.current[routesOpt.result.device] = routesOpt.result;
  // The scene the «Сцена» view shows: the selected one, else the one of the selected object, else the one shown last,
  // else the start.
  // A route or the routes of a device keep the canvas of the scene open last: the map comes with stage Э8 (Э7-1).
  const keepsScene = sel?.kind === "route" || sel?.kind === "section";
  const baseScene = sel && "scene" in sel ? sel.scene
    : (!(sel && "device" in sel) || keepsScene) && last && last.device === device ? last.scene
      : variant ? (variant.scenes.find((x) => x.id === variant.start) ?? variant.scenes[0])?.id : undefined;
  // A selected console shows a scene it stands on, with the line «стоит на N сценах» over it (card 17.1).
  const shownScene = sel?.kind === "console" && device ? consoleRunScene(present, device, sel.console, baseScene) : baseScene;
  // The caption speaks of a place of the scene shown: another scene, and it goes.
  useEffect(() => { setCanvasNote(null); }, [shownScene, device]);
  const consoleScenes: StatusFact | null = sel?.kind === "console" && variant ? {
    kind: "consoleScenes",
    console: consoleOf(present, sel.console)?.title ?? sel.console,
    scenes: variant.scenes.filter((x) => x.consoles?.some((c) => c.console === sel.console)).map((x) => x.title ?? x.id),
  } : null;
  const openG = gFolder !== undefined && folderOf(present, gFolder) ? gFolder : undefined;
  const selMedia = sel?.kind === "media" ? sel.media : null;
  const selFolder = sel?.kind === "mediaFolder" ? sel.folder : null;
  const noScenes = !variant || variant.scenes.length === 0;
  // The device of the run: the one picked, else the first with scenes (decision Э7-11).
  const runDevice = runDev && present.variants.some((v) => v.id === runDev) ? runDev
    : (present.variants.find((v) => v.scenes.length > 0) ?? present.variants[0])?.id;
  const runVariant = present.variants.find((v) => v.id === runDevice);
  // Why the test run cannot start (decision Э5-2): a broken scenario is not played.
  const runHint = !runVariant || runVariant.scenes.length === 0 ? "В устройстве нет сцен" : errors > 0 ? "Исправьте ошибки, чтобы запустить прогон" : null;
  // «С выбранной сцены» — only a scene of the device played.
  // A console shown in its own view starts the run on a scene it stands on (stage К2, task 12).
  const shownConsole = sel && "console" in sel && typeof sel.console === "string" ? sel.console : undefined;
  const runScene = device !== runDevice ? undefined
    : shownConsole && runDevice ? consoleRunScene(present, runDevice, shownConsole, shownScene) : shownScene;
  const objs = selectedObjects(st);
  const objects = objectsOf(objs);
  // The graph of a console follows the selection: a mode or a command of the graph opens it, a scene object closes it.
  useEffect(() => {
    if (!sel) return;
    if ((sel.kind === "console" && sel.mode !== undefined) || sel.kind === "consoleScope") {
      setGraph(sel.console);
      setConsoleView("graph");
      if (view !== "scene") setView("scene");
    } else if (sel.kind === "field" && isAttribute(stRef.current.history.present, sel.field)) {
      // An attribute: the graph of the console whose commands write it, with them lit (card 17.11).
      const con = writerConsole(stRef.current.history.present, sel.field);
      if (con !== undefined) {
        setGraph(con);
        setConsoleView("graph");
        if (view !== "scene") setView("scene");
      }
    } else if (sel.kind === "consoleCommand" || (sel.kind === "section" && sel.section === "consoleCommands" && sel.console !== undefined)) {
      // «Команды» or a command in the tree: the view «Словарь» (card 17.7).
      setGraph(sel.console!);
      setConsoleView("dict");
      if (view !== "scene") setView("scene");
    } else if ("scene" in sel || sel.kind === "sceneFolder" || sel.kind === "device" || sel.kind === "stage") setGraph(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new selection moves the centre
  }, [sel]);
  // The menu of a new arrow closed without a choice: the arrow goes.
  useEffect(() => { if (!menu && graphLink) setGraphLink(null); }, [menu, graphLink]);
  const graphCon = view === "scene" && graph !== null ? consoleOf(present, graph) : undefined;
  const conRoute = graphCon && graphRoute !== null && consoleView === "graph" ? variant?.routes?.find((r) => r.id === graphRoute) : undefined;
  /** A click on a command of the graph in the route layer, or «Убрать веху» of the panel. */
  const toggleConRoute = (mode: string | undefined, command: string) => {
    if (!graphCon || !conRoute || !variant) return;
    const r = toggleConsoleMilestone(stRef.current.history.present, variant.id, conRoute.id, graphCon.id, mode, command);
    if (r) apply(r.added ? "Поставить веху" : "Убрать веху", () => r.scenario);
  };
  // The open milestone of the route layer: gone with the layer, the route or the milestone itself.
  const openMs = conRoute && graphCon && conMs !== null ? consoleMilestones(conRoute, graphCon.id).find((m) => m.id === conMs) : undefined;
  useEffect(() => { if (conMs !== null && !openMs) setConMs(null); }, [conMs, openMs]);
  /** A click on the number of a milestone on the graph: opens the milestone standing on that command. */
  const openConMs = (mode: string | undefined, command: string) => {
    if (!conRoute || !graphCon) return;
    const mine = consoleMilestones(conRoute, graphCon.id);
    const m = mine.find((x) => x.on.command === command && x.on.mode === mode) ?? mine.find((x) => x.on.command === command && x.on.mode === undefined);
    if (m) setConMs(m.id);
  };
  const sceneOpen = view === "scene" && !graphCon && !noScenes && !!device && !!shownScene;
  /**
   * «Расставить рамки» of the selected menu place (`level` absent), level or context menu — from the inspector or by a
   * double click on the picture on the canvas (cards 7.4, 7.5): the pick starts at the first item without a frame.
   *
   * @param level - The level, the id of a context menu for its root, or `undefined` for the place itself.
   */
  const startMenuPick = (level?: string) => {
    if (sel?.kind !== "menuPlace" && sel?.kind !== "menuLevel") return;
    setMenuPick({ device: sel.device, scene: sel.scene, menu: sel.menu, level, ...framePick(present, sel, level) });
  };
  /** The frame row whose «…» is open: frames select their place, so the item comes with the menu (card 3.24). */
  const rowFrame = useRef<{ device: string; scene: string; menu: string; level?: string; item: string } | null>(null);
  // «Показывать вид в фокусе» (card 7.6): the selected zone or field place when it takes focus, else the focus on entering.
  // «Расставить рамки» ends when the selection leaves its place (card 7.5).
  const pickKey = menuPick ? `${menuPick.scene}/${menuPick.menu}` : null;
  const selPlaceKey = sel && (sel.kind === "menuPlace" || sel.kind === "menuLevel") ? `${sel.scene}/${sel.menu}` : null;
  useEffect(() => { if (pickKey && pickKey !== selPlaceKey) setMenuPick(null); }, [pickKey, selPlaceKey]);
  const focusedTarget = (() => {
    const sc = device && shownScene ? sceneOf(present, device, shownScene) : undefined;
    if (!sc) return null;
    const order = focusOrder(sc);
    const own = sel?.kind === "zone" ? `zone:${sel.zone}` : sel?.kind === "fieldPlace" ? `field:${sel.field}` : null;
    return own && order.includes(own) ? own : sc.focus?.initial ?? null;
  })();
  // «Вставить» stays available with a scene open: the browser does not show the system clipboard beforehand (4.13).
  const canPaste = sceneOpen;
  // A new scenario shows where dropped screenshots go: the images part is open (card 2.1).
  const shownPrefs = noScenes && present.media.length === 0 ? { ...prefs, imagesOpen: true } : prefs;

  useEffect(() => { document.title = present.meta.title || NEW_SCENARIO_TITLE; }, [present.meta.title]);
  // The tip «У зоны не может быть меньше трёх вершин» goes with the vertex it was shown at.
  useEffect(() => { setVertexMin(false); }, [st.vertex, sel]);
  // A frame waiting for its field goes away when the author selects something else (card 5.8).
  useEffect(() => {
    setPendingPlace((pp) => (pp && !(sel?.kind === "scene" && sel.device === pp.device && sel.scene === pp.scene) ? null : pp));
  }, [sel]);

  const apply = useCallback((label: string, run: (s: Scenario) => Scenario | null, select?: Selection | null) => {
    dispatch({ type: "apply", label, run, select });
  }, []);

  /**
   * «Взять вид со скриншота» of a field place (decision 144, cards 5.13, 5.14): the background from the screenshot, the
   * normal frame transparent, its own edit. A new place does it by itself right after it is put, so the first Ctrl+Z
   * returns the scenario's look and the second removes the place.
   *
   * @param device - The device id.
   * @param scene - The scene id.
   * @param field - The field id.
   * @param auto - Done for a new place, not by the button.
   * @param doc - The scenario the place is already in; the present one by default.
   */
  const sampleLook = useCallback(async (device: string, scene: string, field: string, auto: boolean, doc?: Scenario) => {
    const from = doc ?? stRef.current.history.present;
    const place = sceneOf(from, device, scene)?.fields?.find((x) => x.field === field);
    if (!takesScreenshotLook(from.fields?.find((f) => f.id === field), place)) return;
    const frame = await lookFromScreenshot(from, device, scene, field);
    if (!frame) {
      toast({ tone: "info", title: "Вид со скриншота не взят: в рамке нет сплошного фона" });
      return;
    }
    apply(auto ? "Вид поля со скриншота" : "Взять вид со скриншота", (d) => setPlaceLook(d, device, scene, field, { frame }));
    setCanvasNote({ text: "Вид поля взят со скриншота · Ctrl+Z — вернуть как в сценарии", doc: null });
  }, [apply, toast]);

  /**
   * «Подогнать отметки по скриншоту» (decision 145, card 5.16): the marks of a place put on the circles or boxes the
   * screenshot draws, one edit. A new place does it by itself right after it is put: the first Ctrl+Z returns the
   * guessed marks, the second removes the place. Nothing found — nothing changes; by the button it is said.
   *
   * @param device - The device id.
   * @param scene - The scene id.
   * @param field - The field id.
   * @param auto - Done for a new place, not by the button.
   * @param doc - The scenario the place is already in; the present one by default.
   */
  const fitMarksOf = useCallback(async (device: string, scene: string, field: string, auto: boolean, doc?: Scenario) => {
    const from = doc ?? stRef.current.history.present;
    const fit = await fitMarks(from, device, scene, field);
    if (!fit) return;
    const check = from.fields?.find((f) => f.id === field)?.kind === "check";
    const msg = fitMessage(fit, check);
    if (!msg.found) {
      if (!auto) toast({ tone: "info", title: msg.text });
      return;
    }
    if (!fit.moved.length) {
      if (!auto) toast({ tone: "info", title: check ? "Отметка уже стоит по скриншоту" : "Отметки уже стоят по скриншоту" });
      return;
    }
    apply(auto ? "Отметки по скриншоту" : "Подогнать отметки по скриншоту", (d) => setMarks(d, device, scene, field, fit.moved));
    setCanvasNote({ text: msg.text, doc: null });
  }, [apply, toast]);

  /** Carries out an action over consoles (stage К2): applies it, asks first, or selects. */
  const doConsole = useCallback((a: ConsoleAction) => {
    if (a.kind === "apply") apply(a.label, a.run, a.select);
    else if (a.kind === "ask") setAskConsole(a);
    else dispatch({ type: "select", where: a.where });
  }, [apply]);

  const addShots = useCallback((shots: Screenshot[], place?: ShotPlace) => {
    const s = stRef.current;
    const doc = s.history.present;
    const dev = devOf(doc, s.selection);
    const v = doc.variants.find((x) => x.id === dev);
    if (!dev || !v) return;
    const at = place ? placeOf(v.scenes.map((x) => x.title ?? x.id), place.after, place.first) : undefined;
    const r = loadScreenshots(doc, dev, shots, { at, serial: s.sceneSerial });
    if (!r.created.length) return;
    // Loaded into the device folder of a stage, the scenes go to that stage in the order of the names (decision Э7-6).
    const stage = s.selection?.kind === "sceneFolder" && s.selection.device === dev ? s.selection.stage : undefined;
    const placed = stage === undefined ? r.scenario : r.created.reduce((d, id) => placeScene(d, dev, id, { stage }) ?? d, r.scenario);
    apply("Загрузить скриншоты", () => placed, { kind: "scene", device: dev, scene: r.created[0] });
    setView("scene");
    // The first batch of a new scenario keeps the images part open, now with its pictures (card 2.2).
    if (doc.media.length === 0) setPrefsState((p) => { const next = { ...p, imagesOpen: true }; writePanels(next); return next; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply]);
  const upload = useScreenshotUpload(addShots);

  // Files loaded into a gallery folder: images, no scenes; the whole batch is one edit (decision 94).
  const addToLibrary = useCallback((shots: Screenshot[]) => {
    const r = addMedia(stRef.current.history.present, uploadFolder.current, shots);
    if (r.created.length) dispatch({ type: "apply", label: "Загрузить изображения", run: () => r.scenario });
  }, []);
  const libUpload = useScreenshotUpload(addToLibrary);

  const setGSize = (v: TileSize) => {
    setGSizeState(v);
    try { sessionStorage.setItem(SIZE_KEY, v); } catch { /* the size stays for this render */ }
  };
  /** Opens a folder in the gallery; «Назад» returns to the one open before. */
  const openFolder = (f: string | undefined) => {
    if (view !== "gallery") setView("gallery");
    if (f === openG && view === "gallery") return;
    setGBack((b) => [...b, openG]);
    setGFolder(f);
  };
  const galleryBack = () => {
    if (!gBack.length) return;
    setGFolder(gBack[gBack.length - 1]);
    setGBack(gBack.slice(0, -1));
  };
  const galleryUp = () => { if (openG !== undefined) openFolder(folderOf(present, openG)?.parent); };

  /** The folder «Новая папка» and «Загрузить» act in: the selected folder, the folder of the selected image, the open one. */
  const targetFolder = (): string | undefined => {
    const doc = stRef.current.history.present;
    const cur = stRef.current.selection;
    if (cur?.kind === "mediaFolder" && folderOf(doc, cur.folder)) return cur.folder;
    if (cur?.kind === "media") return doc.media.find((m) => m.id === cur.media)?.folder;
    return view === "gallery" ? openG : undefined;
  };
  /** Loads files into a folder of the gallery: the gallery opens on it with the report over the tiles. */
  const loadLibrary = (files: File[], folder: string | undefined) => {
    if (!files.length) return;
    uploadFolder.current = folder;
    openFolder(folder);
    void libUpload.load(files, folderOf(stRef.current.history.present, folder)?.title ?? ROOT_TITLE);
  };
  /**
   * Makes a folder «Новая папка».
   *
   * @param parent - The folder it goes into.
   * @param select - Select the new folder.
   * @returns The new folder id.
   */
  const newFolder = (parent: string | undefined, select = true): string | null => {
    const r = addFolder(stRef.current.history.present, parent);
    if (!r) return null;
    apply("Новая папка", () => r.scenario, select ? { kind: "mediaFolder", folder: r.created } : undefined);
    return r.created;
  };
  const renameFolderTo = (folder: string, title: string): string | null => {
    const err = folderNameError(stRef.current.history.present, folder, title);
    if (err) return FOLDER_NAME_ERRORS[err];
    apply("Переименовать папку", (d) => renameFolder(d, folder, title));
    return null;
  };
  const renameMediaTo = (media: string, title: string): string | null => {
    const err = mediaNameError(stRef.current.history.present, media, title);
    if (err) return NAME_ERRORS[err];
    apply("Переименовать изображение", (d) => renameMedia(d, media, title));
    return null;
  };
  const moveMediaTo = (media: string, folder: string | undefined) => apply("Переместить в папку", (d) => moveMedia(d, media, folder));
  // An image some scene uses is not deleted (decision Э3-16); an unused one goes without asking, Ctrl+Z returns it.
  const deleteMediaNow = (media: string) => {
    if (mediaUses(stRef.current.history.present, media).length) return;
    apply("Удалить изображение", (d) => deleteMedia(d, media), null);
  };
  const previewMedia = (media: string) => {
    const doc = stRef.current.history.present;
    const m = doc.media.find((x) => x.id === media);
    if (!m) return;
    const ids = imagesIn(doc, m.folder).map((x) => x.id);
    setPreview({ ids, index: Math.max(0, ids.indexOf(media)) });
  };
  const copyMedia = async (media: string) => {
    const m = stRef.current.history.present.media.find((x) => x.id === media);
    if (m && !(await copyImageToClipboard(m.file))) toast({ tone: "error", title: "Изображение не скопировано: браузер не дал доступ к буферу обмена" });
  };
  /** The menu of an image (card 12.8). */
  const mediaMenuAt = (media: string, at: { x: number; y: number }) => {
    const doc = stRef.current.history.present;
    const m = doc.media.find((x) => x.id === media);
    if (!m) return;
    setMenu({ label: `Изображение «${m.title}»`, at, entries: imageMenu(mediaUses(doc, media).length, tileUses(doc, media).length ? TILE_TIP : undefined) });
  };
  /** The menu of a folder (card 12.23): the folder gets selected, so «Новая папка» and «Загрузить» act in it. */
  const folderMenuAt = (folder: string, at: { x: number; y: number }) => {
    const doc = stRef.current.history.present;
    const f = folderOf(doc, folder);
    if (!f) return;
    dispatch({ type: "select", where: { kind: "mediaFolder", folder } });
    setMenu({ label: `Папка «${f.title}»`, at, entries: folderMenu(folderContents(doc, folder).used) });
  };
  /**
   * Deletes a folder (cards 12.23, 12.25): an empty one at once, one with images after its name is typed; one with an
   * image some scene uses stays (decision Э3-16).
   */
  const deleteFolderAsk = (folder: string) => {
    const doc = stRef.current.history.present;
    if (!folderOf(doc, folder)) return;
    const c = folderContents(doc, folder);
    if (c.used > 0) return;
    if (c.images + c.folders === 0) apply("Удалить папку", (d) => deleteFolder(d, folder), null);
    else setFolderDel(folder);
  };
  /** Opens the folder of an image in the gallery with the image selected. */
  const showInGallery = (media: string) => {
    const m = stRef.current.history.present.media.find((x) => x.id === media);
    if (!m) return;
    openFolder(m.folder);
    dispatch({ type: "select", where: { kind: "media", media } });
  };
  const imageActions: ImageActions = {
    mediaUrl: (f) => f,
    preview: previewMedia,
    rename: renameMediaTo,
    move: moveMediaTo,
    replace: (media) => pickFile({ kind: "media", media }),
    fragment: (media) => setFragment({ kind: "media", media }),
    remove: deleteMediaNow,
    goScene: (d, x) => { dispatch({ type: "select", where: { kind: "scene", device: d, scene: x } }); setView("scene"); },
    goElement: (d, x, element) => { dispatch({ type: "select", where: { kind: "element", device: d, scene: x, element } }); setView("scene"); },
    menu: mediaMenuAt,
  };

  /**
   * Stores one image file the way an upload does (the limits, the compression); a refused file is told by a message.
   *
   * @param file - The file.
   * @param title - The name of the new image; the file name without extension by default.
   * @returns The stored file, or `null`.
   */
  const storeImage = async (file: File, title?: string): Promise<Screenshot | null> => {
    const r = await runBatch([file], DEFAULT_DEPS);
    const shot = r.shots[0];
    if (!shot) {
      toast({ tone: "error", title: `Файл «${file.name}» не загружен`, description: r.refused[0]?.reason });
      return null;
    }
    return title ? { ...shot, title } : shot;
  };
  /**
   * «Создать изображение» of the cut (decision Э9-7): the pixels become a PNG, the PNG is stored as an upload is, and
   * the new image goes into the gallery and, at a slot, into the slot — one edit.
   *
   * @param t - What the window was opened for.
   * @param r - The pixels, the name and the frame.
   * @returns Whether the image was stored and placed.
   */
  const createFragment = async (t: FragmentTarget, r: FragmentResult): Promise<boolean> => {
    const file = await pngFile(r.pixels, r.name);
    if (!file) {
      toast({ tone: "error", title: "Изображение не создано", description: "Браузер не смог записать PNG" });
      return false;
    }
    const shot = await storeImage(file, r.name);
    if (!shot) return false;
    const placed = placeFragment(stRef.current.history.present, t, shot, r.frame);
    if (!placed) return false;
    apply("Вырезать фрагмент", () => placed.scenario, placed.select ?? undefined);
    setFragment(null);
    return true;
  };
  /** Opens the file choice for a replacement, a new element or the file of a gallery image. */
  const pickFile = (what: PickFor) => {
    pickFor.current = what;
    imageInput.current?.click();
  };
  /**
   * The element «Заменить изображение» acts on: the one of the open canvas menu, the one selected element, else the
   * screenshot of the selected scene.
   *
   * @returns The element, or `null`.
   */
  const replaceTarget = (): ReplaceTarget | null => {
    if (menuHit.current?.element) return menuHit.current.element;
    const o = curObjects();
    if (o && o.refs.length === 1 && o.refs[0].kind === "element") return { device: o.device, scene: o.scene, element: o.refs[0].id };
    const cur = stRef.current.selection;
    if (cur?.kind !== "scene") return null;
    const shot = sceneOf(stRef.current.history.present, cur.device, cur.scene)?.elements?.[0];
    return shot ? { device: cur.device, scene: cur.scene, element: shot.id } : null;
  };
  /**
   * The folder of the image an element shows now: a new image for it goes there.
   *
   * @param t - The element.
   * @returns The folder id.
   */
  const folderOfTarget = (t: ReplaceTarget): string | undefined => {
    const doc = stRef.current.history.present;
    const el = sceneOf(doc, t.device, t.scene)?.elements?.find((e) => e.id === t.element);
    return doc.media.find((m) => m.id === el?.media)?.folder;
  };
  /**
   * Replaces the image of an element: at once when the size matches, else after the window of the way to fit (Э3-10).
   * The message after it offers the undo (card 12.17).
   *
   * @param t - The element.
   * @param image - The new image: its size, name and address.
   * @param make - Makes the new document for a way of fitting.
   */
  const replaceBy = (t: ReplaceTarget, image: FitAsk["image"], make: (mode?: FitMode) => { scenario: Scenario; media: string } | null) => {
    const doc = stRef.current.history.present;
    const place = placeOfElement(doc, t.device, t.scene, t.element);
    const sc = sceneOf(doc, t.device, t.scene);
    if (!place || !sc) return;
    const done = (mode?: FitMode) => {
      const r = make(mode);
      if (!r) return;
      apply("Заменить изображение", () => r.scenario);
      toast({
        tone: "success",
        title: "Изображение заменено",
        description: replacedText(r.scenario, t.device, t.scene, t.element, r.media),
        action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) },
      });
    };
    if (sameSize(place, image)) done();
    else setFit({ place, image, sceneShot: isSceneShot(sc, t.element), done });
  };
  /**
   * Applies «Заменить панораму» and says so with an undo, as a replaced image does (cards 18.2, 12.17): across the axis
   * the frame may have changed with the panorama.
   *
   * @param t - The scrolling element.
   * @param next - The scenario with the new panorama.
   */
  const panoramaReplaced = (t: ReplaceTarget, next: Scenario) => {
    apply("Заменить панораму", () => next);
    toast({
      tone: "success",
      title: "Панорама заменена",
      description: replacedPanoramaText(next, t.device, t.scene, t.element),
      action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) },
    });
  };
  /** The scrolling element a replacement goes to, if the target is one (step 10). */
  const scrollTarget = (t: ReplaceTarget) => {
    const e = sceneOf(stRef.current.history.present, t.device, t.scene)?.elements?.find((x) => x.id === t.element);
    return e?.scroll !== undefined ? e : undefined;
  };
  /** Replaces the image of an element with an image of the gallery. */
  const replaceByMedia = (t: ReplaceTarget, media: string) => {
    const m = stRef.current.history.present.media.find((x) => x.id === media);
    if (!m) return;
    if (scrollTarget(t)) {
      const next = setTiles(stRef.current.history.present, t.device, t.scene, t.element, [media]);
      if (next) panoramaReplaced(t, next);
      return;
    }
    replaceBy(t, { w: m.w, h: m.h, name: m.title, src: m.file }, (mode) => {
      const next = replaceWith(stRef.current.history.present, t.device, t.scene, t.element, media, mode);
      return next ? { scenario: next, media } : null;
    });
  };
  /** Replaces the image of an element with a file: it is stored and becomes an image of the gallery. */
  const replaceByFile = async (t: ReplaceTarget, file: File, title?: string) => {
    const host = scrollTarget(t);
    if (host?.scroll) {
      // «Заменить панораму» (card 18.2): the file is cut along the axis of the element, the frame and the zones stay.
      const image = await loadImageFile(file);
      if (!image) { toast({ tone: "error", title: `Файл «${file.name}» не загружен`, description: "Браузер не прочитал изображение" }); return; }
      const name = title ?? titleOf(file.name);
      try {
        const files = await sliceImage(image, host.scroll, MAX_IMAGE_SIDE, name);
        if (!files) { toast({ tone: "error", title: "Изображение не нарезано", description: "Браузер не смог записать плитки" }); return; }
        const shots: Screenshot[] = [];
        for (const [i, f] of files.entries()) {
          const shot = await storeImage(f, tileName(name, i));
          if (!shot) return;
          shots.push(shot);
        }
        const added = addMedia(stRef.current.history.present, openG, shots);
        const next = setTiles(added.scenario, t.device, t.scene, t.element, added.created);
        if (next) panoramaReplaced(t, next);
      } finally {
        URL.revokeObjectURL(image.src);
      }
      return;
    }
    const shot = await storeImage(file, title);
    if (!shot) return;
    replaceBy(t, { w: shot.w, h: shot.h, name: shot.title, src: shot.file }, (mode) => replaceWithNew(stRef.current.history.present, t.device, t.scene, t.element, shot, mode));
  };
  /**
   * The top left corner that puts an image in the middle of the view.
   *
   * @param w - Its width.
   * @param h - Its height.
   * @returns The corner.
   */
  const centeredAt = (w: number, h: number): Point => {
    const c = canvas.current?.center() ?? [0, 0];
    return [Math.round(c[0] - w / 2), Math.round(c[1] - h / 2)];
  };
  /** A new element from a file: the file is stored, becomes an image of the gallery and an element of the scene. */
  const insertFile = async (p: InsertPlace, file: File, title?: string) => {
    // An image longer than the scene asks how to put it: as a scrolling element first (card 18.1).
    const image = await loadImageFile(file);
    const axis = image ? longAxis(image, sceneSize(stRef.current.history.present, p.device)) : null;
    if (image && axis) {
      setLongPaste({ p, file, title: title ?? titleOf(file.name), image, axis, at: p.at ?? canvas.current?.center() ?? [0, 0] });
      return;
    }
    if (image) URL.revokeObjectURL(image.src);
    const shot = await storeImage(file, title);
    if (!shot) return;
    const r = elementWithNew(stRef.current.history.present, p.device, p.scene, shot, p.at ?? centeredAt(shot.w, shot.h));
    if (r) apply("Добавить элемент", () => r.scenario, selectionOf(p.device, p.scene, r.created[0]));
  };
  /**
   * «Вставить» of «Изображение длиннее сцены» (card 18.1): a scrolling element of tiles cut in the browser, stored and put
   * into the open gallery folder, or the image fitted onto the scene; one edit either way. A tile refused by the upload
   * stops the whole paste.
   *
   * @param mode - How the image goes.
   * @param frame - The frame of the element.
   */
  const placeLong = async (mode: LongPasteMode, frame: Box) => {
    const lp = longPaste;
    setLongPaste(null);
    if (!lp) return;
    try {
      if (mode !== "scroll") {
        const shot = await storeImage(lp.file, lp.title);
        if (!shot) return;
        const r = elementWithNew(stRef.current.history.present, lp.p.device, lp.p.scene, shot, [frame.x, frame.y]);
        const placed = r ? setFrame(r.scenario, lp.p.device, lp.p.scene, r.created[0], frame) ?? r.scenario : null;
        if (r && placed) apply("Добавить элемент", () => placed, selectionOf(lp.p.device, lp.p.scene, r.created[0]));
        return;
      }
      const files = await sliceImage(lp.image, lp.axis, MAX_IMAGE_SIDE, lp.title);
      if (!files) { toast({ tone: "error", title: "Изображение не нарезано", description: "Браузер не смог записать плитки" }); return; }
      const shots: Screenshot[] = [];
      for (const [i, f] of files.entries()) {
        const shot = await storeImage(f, tileName(lp.title, i));
        if (!shot) return;
        shots.push(shot);
      }
      const r = scrollElementWithNew(stRef.current.history.present, lp.p.device, lp.p.scene, shots, frame, lp.axis, openG);
      if (r) apply("Вставить прокручиваемый элемент", () => r.scenario, selectionOf(lp.p.device, lp.p.scene, r.created[0]));
    } finally {
      URL.revokeObjectURL(lp.image.src);
    }
  };
  /**
   * «Создать элемент» of the stitching window (card 18.7): the panorama is cut into tiles in the browser, the tiles — and
   * for «Вставка» on a scene without a screenshot, the still part of the screen — are stored as uploads are and go with
   * the element into one edit. The tiles go to the folder of the element's image, else to the open gallery folder. A
   * file the upload refuses stops it, and the window stays open.
   *
   * @param o - The panorama, its area, axis and name.
   * @returns Whether the panorama was placed.
   */
  const placeStitched = async (o: StitchOutcome): Promise<boolean> => {
    const t = stitching;
    if (!t) return false;
    const fail = (description: string) => { toast({ tone: "error", title: "Панорама не создана", description }); return false; };
    const board = pixelsCanvas(o.panorama);
    if (!board) return fail("Браузер не дал холст для панорамы");
    const files = await sliceImage({ img: board, w: o.panorama.width, h: o.panorama.height }, o.axis, MAX_IMAGE_SIDE, o.name);
    if (!files) return fail("Браузер не смог записать плитки");
    const shots: Screenshot[] = [];
    for (const [i, f] of files.entries()) {
      const shot = await storeImage(f, tileName(o.name, i));
      if (!shot) return false;
      shots.push(shot);
    }
    let still: Screenshot | undefined;
    if (o.sceneShot) {
      const file = await pngFile(o.sceneShot, `${o.name} · экран`);
      if (!file) return fail("Браузер не смог записать скриншот сцены");
      const shot = await storeImage(file, `${o.name} · экран`);
      if (!shot) return false;
      still = shot;
    }
    const doc = stRef.current.history.present;
    const el = t.element ? sceneOf(doc, t.device, t.scene)?.elements?.find((e) => e.id === t.element) : undefined;
    const folder = doc.media.find((m) => m.id === (el?.tiles?.[0] ?? el?.media))?.folder ?? openG;
    const r = stitchedWithNew(doc, t.device, t.scene, t.element, shots, o.area, o.axis, folder, still);
    if (!r) return fail("Элемента или сцены больше нет");
    apply(t.element ? "Собрать панораму" : "Вставить панораму", () => r.scenario, selectionOf(t.device, t.scene, r.created[0]));
    setStitching(null);
    return true;
  };
  /** A new element from an image of the gallery. */
  const insertMedia = (p: InsertPlace, media: string) => {
    const doc = stRef.current.history.present;
    const m = doc.media.find((x) => x.id === media);
    if (!m) return;
    const r = addElement(doc, p.device, p.scene, media, p.at ?? centeredAt(m.w, m.h));
    if (r) apply("Добавить элемент", () => r.scenario, selectionOf(p.device, p.scene, r.created[0]));
  };
  /** «Заменить файл…» of a gallery image: the image keeps its id, so every scene that shows it shows the new file. */
  const replaceMediaBy = async (media: string, file: File) => {
    const shot = await storeImage(file);
    if (!shot) return;
    const doc = stRef.current.history.present;
    const old = doc.media.find((m) => m.id === media);
    const next = old ? replaceMediaFile(doc, media, shot) : null;
    if (!old || !next) return;
    apply("Заменить файл изображения", () => next);
    // Card 12.24: how many scenes the new file reached; a new size warns that the markup stays (decision Э3-15).
    const n = mediaUses(doc, media).length;
    const resized = old.w !== shot.w || old.h !== shot.h;
    const what = [resized ? `${old.w} × ${old.h} → ${shot.w} × ${shot.h}` : "", n ? `во всех сценах, где оно стоит: ${n}` : ""].filter(Boolean).join(", ");
    toast({
      tone: resized && n ? "warning" : "success",
      title: "Файл изображения заменён",
      description: `«${old.title}»${what ? ` — ${what}` : ""}${resized && n ? `. ${STAY_WARNING}` : ""}`,
      action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) },
    });
  };
  // The linked folder: a changed file replaces the file of its image in every scene as one edit (card 12.20), a new
  // file becomes an image of the gallery folder its subfolder names.
  const linked = useLinkedFolder({
    questionId,
    scenario: () => stRef.current.history.present,
    onChanged: async (media, file) => {
      const shot = await storeImage(file);
      if (!shot) return;
      const doc = stRef.current.history.present;
      const old = doc.media.find((m) => m.id === media);
      const next = old ? replaceMediaFile(doc, media, shot) : null;
      if (!old || !next) return;
      apply("Обновить из папки", () => next);
      const n = mediaUses(doc, media).length;
      const resized = old.w !== shot.w || old.h !== shot.h;
      toast({
        tone: "info",
        icon: <Icon16 name="folder-sync" size={20} />,
        title: "Изображение обновлено из папки",
        description: `«${old.title}» — во всех сценах, где оно стоит: ${n}${resized && n ? `. ${STAY_WARNING}` : ""}`,
        action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) },
      });
    },
    onAdded: async (folder, file, title) => {
      const shot = await storeImage(file, title);
      if (!shot) return null;
      const r = addMedia(stRef.current.history.present, folder, [shot]);
      const id = r.created[0];
      if (!id) return null;
      apply("Добавить из папки", () => r.scenario);
      toast({ tone: "info", icon: <Icon16 name="folder-sync" size={20} />, title: "Изображение добавлено из папки", description: `«${r.scenario.media.find((m) => m.id === id)?.title ?? title}»` });
      return id;
    },
    onError: (title) => toast({ tone: "error", title }),
  });

  /** Reads an image from the system clipboard for a menu item «Из буфера обмена». */
  const fromClipboard = async (use: (file: File) => void) => {
    const r = await readClipboardImage();
    if ("file" in r) use(r.file);
    else if ("none" in r) toast({ tone: "info", title: "В буфере обмена нет изображения" });
    else toast({ tone: "error", title: "Браузер не дал доступ к буферу обмена" });
  };
  /** Where a new element from «Вставка ▸ Элемент» goes: the point of the canvas menu, else the middle of the view. */
  const insertPlace = (): InsertPlace | null => {
    const dev = devOf(stRef.current.history.present, stRef.current.selection);
    return dev && shownScene && sceneOpen ? { device: dev, scene: shownScene, at: menuHit.current?.at ?? null } : null;
  };
  /**
   * Pastes an image (rule Э3-5): in the open gallery — a new image of the open folder; on the one selected element —
   * its new image; on the canvas otherwise — a new element in the middle of the view. Each is named «Изображение N».
   *
   * @param file - The image.
   */
  const pasteImage = (file: File) => {
    const doc = stRef.current.history.present;
    if (view === "gallery") {
      const folder = openG;
      void storeImage(file, pastedTitle(doc, folder)).then((shot) => {
        if (!shot) return;
        const r = addMedia(stRef.current.history.present, folder, [shot]);
        if (r.created.length) apply("Вставить изображение", () => r.scenario, { kind: "media", media: r.created[0] });
      });
      return;
    }
    if (!sceneOpen) return;
    const o = curObjects();
    if (o && o.refs.length === 1 && o.refs[0].kind === "element") {
      const t = { device: o.device, scene: o.scene, element: o.refs[0].id };
      void replaceByFile(t, file, pastedTitle(doc, folderOfTarget(t)));
      return;
    }
    const p = insertPlace();
    if (p) void insertFile({ ...p, at: null }, file, pastedTitle(doc, undefined));
  };
  /**
   * Pastes the objects of the window into the shown scene.
   */
  const pasteObjects = () => {
    const s = stRef.current;
    const dev = devOf(s.history.present, s.selection);
    if (!s.clipboard || !dev || !shownScene || view !== "scene") return;
    const r = pasteObjects0(s.history.present, dev, shownScene, s.clipboard);
    const skipped = r?.skipped ?? fieldsAlreadyOn(s.history.present, dev, shownScene, s.clipboard);
    if (r) {
      apply("Вставить", () => r.scenario, null);
      dispatch({ type: "selectMany", items: r.created.map((c) => selectionOf(dev, shownScene, c)) });
    }
    // A field stands on a scene at most once: a copy of its place is refused with the reason (card 5.4).
    if (skipped.length) toast({ tone: "info", title: placeRefusal(s.history.present, skipped) });
  };
  /**
   * Ctrl+V and «Вставить»: an image of the system clipboard comes first, the objects of the window without one
   * (rule Э3-5). The picture Ctrl+C of an element wrote there itself pastes the objects.
   *
   * @param file - The image of the clipboard, or `null`.
   */
  const pasteFrom = async (file: File | null) => {
    if (!file && !stRef.current.clipboard) { toast({ tone: "info", title: PASTE_NONE }); return; }
    const own = ownImage.current;
    if (file && own && own.clip === stRef.current.clipboard) {
      const size = await imageSize(file);
      if (size && size.w === own.w && size.h === own.h) { pasteObjects(); return; }
    }
    if (file) pasteImage(file);
    else pasteObjects();
  };
  const pasteRef = useRef(pasteFrom);
  pasteRef.current = pasteFrom;
  // Ctrl+V comes as the `paste` event, which carries the clipboard without asking the author for access.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTextField(document.activeElement) || document.querySelector(".ou-modal-root")) return;
      e.preventDefault();
      void pasteRef.current(imageFileOf(e.clipboardData));
    };
    const onBlur = () => { ownImage.current = null; };
    window.addEventListener("paste", onPaste);
    window.addEventListener("blur", onBlur);
    return () => { window.removeEventListener("paste", onPaste); window.removeEventListener("blur", onBlur); };
  }, []);

  /** Closes the open menu and forgets where a menu of the canvas was opened. */
  const closeMenu = () => {
    setMenu(null);
    menuHit.current = null;
    setLinkAsk(null);
  };

  /** «…» of a zone or element row (cards 3.13, 3.14). */
  const rowMenuAt = (w: Selection, at: { x: number; y: number }) => {
    if (w.kind === "event") {
      const sc = sceneOf(stRef.current.history.present, w.device, w.scene);
      const r = sc ? reactionsOfEvent(sc, eventOf(w.event), stRef.current.history.present) : undefined;
      const written = !!r && (r.branches !== undefined || r.otherwise !== undefined);
      setMenu({ label: sc ? `Действия с событием «${eventTitle(stRef.current.history.present, sc, eventOf(w.event))}»` : "Действия с событием", at, entries: eventRowMenu(written, w.event !== "enter") });
      return;
    }
    if (w.kind === "field") {
      const f = stRef.current.history.present.fields?.find((x) => x.id === w.field);
      setMenu({ label: `Действия с полем «${f?.title ?? w.field}»`, at, entries: fieldRowMenu() });
      return;
    }
    if (w.kind === "operation") {
      const o = stRef.current.history.present.operations?.find((x) => x.id === w.operation);
      setMenu({ label: `Операция «${o?.title ?? w.operation}»`, at, entries: operationRowMenu() });
      return;
    }
    if (w.kind === "goalCheck") {
      setMenu({ label: "Действия с проверкой", at, entries: goalCheckRowMenu() });
      return;
    }
    if (w.kind === "key") {
      const k = sceneOf(stRef.current.history.present, w.device, w.scene)?.keys?.find((x) => x.id === w.key);
      setMenu({ label: `Сочетание клавиш ${k?.keys ?? w.key}`, at, entries: keyRowMenu() });
      return;
    }
    if (w.kind === "route") {
      const doc = stRef.current.history.present;
      const r = doc.variants.find((x) => x.id === w.device)?.routes?.find((x) => x.id === w.route);
      setMenu({
        label: `Действия с маршрутом «${r?.title ?? w.route}»`,
        at,
        entries: routeRowMenu({ canMoveUp: moveRoute(doc, w.device, w.route, -1) !== null, canMoveDown: moveRoute(doc, w.device, w.route, 1) !== null }),
      });
      return;
    }
    if (w.kind === "device" || w.kind === "sceneFolder") {
      const doc = stRef.current.history.present;
      const v = doc.variants.find((x) => x.id === w.device);
      setMenu({ label: `Устройство «${v?.title ?? w.device}»`, at, entries: deviceRowMenu(doc, w.device) });
      return;
    }
    if (isConsoleRow(w)) {
      const m = consoleRowMenu(stRef.current.history.present, w);
      if (m) setMenu({ label: m.label, at, entries: m.entries });
      return;
    }
    // The rows of menus (card 3.24): a description, a place on a scene, an expanded level.
    if (w.kind === "menu" || w.kind === "menuPlace" || w.kind === "menuLevel") {
      const doc = stRef.current.history.present;
      const title = (id: string) => doc.menus?.find((m) => m.id === id)?.title ?? id;
      if (w.kind === "menu") setMenu({ label: `Действия с меню «${title(w.menu)}»`, at, entries: menuDefRowMenu() });
      else if (w.kind === "menuPlace") {
        setMenu({ label: `Действия с местом меню «${title(w.menu)}»`, at, entries: menuPlaceRowMenu(framesBlocked(doc, w, placeLevel(doc, w.menu))) });
      } else {
        const sub = doc.menus?.flatMap((m) => m.items).find((it) => it.id === w.level)?.submenu;
        setMenu({ label: `Действия с уровнем «${sub ? title(sub) : w.level}»`, at, entries: menuLevelRowMenu(framesBlocked(doc, w, w.level)) });
      }
    }
    if (w.kind !== "zone" && w.kind !== "element" && w.kind !== "fieldPlace") return;
    const doc = stRef.current.history.present;
    const sc = sceneOf(doc, w.device, w.scene);
    if (!sc) return;
    const state = { canPaste: true };
    if (w.kind === "fieldPlace") {
      const title = doc.fields?.find((f) => f.id === w.field)?.title ?? w.field;
      setMenu({ label: `Действия с местом поля «${title}»`, at, entries: fieldPlaceMenu(sc, w.field, state) });
    } else if (w.kind === "zone") setMenu({ label: `Зона «${zoneOf(sc, w.zone)?.title ?? w.zone}»`, at, entries: zoneRowMenu(sc, w.zone, state) });
    else setMenu({ label: `Элемент «${w.element}»`, at, entries: elementRowMenu(sc, w.element, state) });
  };

  // A new id of a scene rewrites every reference to it in one change (decision Э3-11); the message offers the undo.
  const onSceneId = (d: string, x: string, id: string): string | null => {
    const doc = stRef.current.history.present;
    const err = sceneIdError(doc, x, id);
    if (err) return SCENE_ID_ERRORS[err];
    const r = renameSceneId(doc, d, x, id);
    if (!r) return null;
    apply("Изменить идентификатор сцены", () => r.scenario, { kind: "scene", device: d, scene: id });
    if (r.count > 0) toast({ tone: "info", title: `Ссылок обновлено: ${r.count}`, action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) } });
    return null;
  };

  // «…» of the inspector heading: the menu of the scene, or the row menu of a zone or an element.
  const inspectorMenuAt = (at: { x: number; y: number }) => {
    const cur = stRef.current.selection;
    if (cur?.kind === "media") mediaMenuAt(cur.media, at);
    else if (cur?.kind === "zone" || cur?.kind === "element" || cur?.kind === "fieldPlace" || cur?.kind === "event" || cur?.kind === "key" || cur?.kind === "operation" || cur?.kind === "goalCheck" || cur?.kind === "field" || cur?.kind === "device" || cur?.kind === "sceneFolder" || cur?.kind === "route" || isConsoleRow(cur)) rowMenuAt(cur, at);
    else sceneMenuAt(at);
  };

  const sceneMenuAt = useCallback((at: { x: number; y: number }) => {
    const s = stRef.current;
    const cur = s.selection;
    if (cur?.kind !== "scene") return;
    const v = s.history.present.variants.find((x) => x.id === cur.device);
    setMenu({
      label: "Действия со сценой",
      at,
      entries: sceneRowMenu({
        isStart: v?.start === cur.scene,
        canMoveUp: moveScene(s.history.present, cur.device, cur.scene, -1) !== null,
        canMoveDown: moveScene(s.history.present, cur.device, cur.scene, 1) !== null,
        stages: (s.history.present.stages ?? []).map((st) => ({ id: st.id, title: st.title, current: v?.scenes.find((x) => x.id === cur.scene)?.stage === st.id })),
        canPaste: sceneClip.current !== null,
      }),
    });
  }, []);

  /**
   * The present objects of the window: the selected zones and elements of one scene.
   *
   * @returns The scene and the objects, or `null`.
   */
  const curObjects = () => objectsOf(selectedObjects(stRef.current));

  /** Deletes zones and elements; an element with bound zones or field places asks first (card 4.11). */
  const deleteRefs = (dev: string, scene: string, refs: ObjectRef[]) => {
    const doc = stRef.current.history.present;
    const sc = sceneOf(doc, dev, scene);
    if (!sc) return;
    const own = refs.filter((r) => !(r.kind === "element" && isSceneShot(sc, r.id)));
    if (!own.length) return;
    if (own.length === 1 && own[0].kind === "element") {
      const b = boundTo(sc, own[0].id);
      if (b.zones.length || b.fields.length) {
        const fieldTitle = (id: string) => doc.fields?.find((f) => f.id === id)?.title ?? id;
        setAskElement({ device: dev, scene, element: own[0].id, text: elementDeleteText(b.zones.map((z) => z.title ?? z.id), b.fields.map((f) => fieldTitle(f.field))) });
        return;
      }
    }
    // Removing a field place keeps the field of the scenario (card 3.15).
    const label = own.every((r) => r.kind === "field" || r.kind === "console") ? "Убрать со сцены" : "Удалить";
    // A console place goes with its place in the Tab order and the reactions showing or hiding it (card 17.15), also
    // when the element it belongs to goes.
    const gone = new Set(own.filter((r) => r.kind === "element").map((r) => r.id));
    const cons = (sc.consoles ?? []).filter((c) => own.some((r) => r.kind === "console" && r.id === c.console) || (c.element !== undefined && gone.has(c.element)));
    apply(label, (d) => {
      const off = cons.reduce<Scenario>((acc, c) => removeConsolePlace(acc, dev, scene, c.console) ?? acc, d);
      const rest = own.filter((r) => r.kind !== "console");
      return (rest.length ? deleteObjects(off, dev, scene, rest) : null) ?? (off === d ? null : off);
    }, { kind: "scene", device: dev, scene });
  };

  /**
   * Removes the selected vertex; at three vertices shows why it cannot (card 4.9).
   *
   * @returns `true` when a vertex was selected.
   */
  const removeSelectedVertex = () => {
    const s = stRef.current;
    const cur = s.selection;
    if (cur?.kind !== "zone" || s.vertex === null) return false;
    const sc = sceneOf(s.history.present, cur.device, cur.scene);
    const z = sc ? zoneOf(sc, cur.zone) : undefined;
    if (!z || !isPolygon(z)) return false;
    const next = removeVertex(z.points, s.vertex);
    if (!next) { setVertexMin(true); return true; }
    const index = s.vertex;
    apply("Удалить вершину", (d) => setZonePoints(d, cur.device, cur.scene, cur.zone, next));
    dispatch({ type: "selectVertex", index: Math.min(index, next.length - 1) });
    return true;
  };

  /** Puts a new zone of the given shape at a point of the shown scene, or in the middle of the view. */
  const insertZoneAt = (shape: "rect" | "ellipse", at: Point | null) => {
    const s = stRef.current;
    const doc = s.history.present;
    const dev = devOf(doc, s.selection);
    if (!dev || !shownScene) return;
    const c = at ?? canvas.current?.center() ?? [0, 0];
    const r = addZone(doc, dev, shownScene, { shape, x: Math.round(c[0]), y: Math.round(c[1]), ...NEW_ZONE });
    if (r) apply("Добавить зону", () => r.scenario, selectionOf(dev, shownScene, r.created[0]));
  };

  /**
   * The field pick at a frame (card 5.8): the frame waits for its field, the scene stays selected, the list of the
   * fields opens under the frame.
   *
   * @param pp - The frame.
   */
  const openFieldPick = (pp: PendingPlace) => {
    const doc = stRef.current.history.present;
    dispatch({ type: "select", where: { kind: "scene", device: pp.device, scene: pp.scene } });
    setPendingPlace(pp);
    const here = new Set((sceneOf(doc, pp.device, pp.scene)?.fields ?? []).map((p) => p.field));
    const fields = (doc.fields ?? []).map((f) => ({ id: f.id, title: f.title ?? f.id, placed: here.has(f.id) }));
    const at = canvas.current?.clientOf([pp.frame.x, pp.frame.y + pp.frame.h]) ?? { x: 320, y: 200 };
    setMenu({
      label: "Какое поле", heading: "Поля сценария", at: { x: at.x, y: at.y + 8 }, entries: fieldPickMenu(fields),
      onCancel: () => setPendingPlace(null),
    });
  };

  /** «Поле на сцене…» of «Вставка», of the «+» of a scene and of the empty place: a frame at the point or in the middle. */
  const insertFieldPlaceAt = (at: Point | null) => {
    const s = stRef.current;
    const dev = devOf(s.history.present, s.selection);
    if (!dev || !shownScene) return;
    const c = at ?? canvas.current?.center() ?? [0, 0];
    openFieldPick({ device: dev, scene: shownScene, frame: { x: Math.round(c[0]), y: Math.round(c[1]), ...NEW_FIELD_PLACE } });
  };

  /**
   * Puts a field of the scenario into the waiting frame: one edit, the place selected (card 5.8).
   *
   * @param field - The field id.
   */
  const placePending = (field: string) => {
    const pp = pendingPlace;
    if (!pp) return;
    setPendingPlace(null);
    setTool("select");
    apply("Поставить поле на сцену", (d) => addFieldPlace(d, pp.device, pp.scene, field, pp.frame), { kind: "fieldPlace", device: pp.device, scene: pp.scene, field });
    const placed = addFieldPlace(stRef.current.history.present, pp.device, pp.scene, field, pp.frame);
    if (placed) {
      void sampleLook(pp.device, pp.scene, field, true, placed);
      void fitMarksOf(pp.device, pp.scene, field, true, placed);
    }
  };

  /** Opens the menu of what lies under a right click on the canvas: a vertex, a side, objects, the empty place. */
  const canvasMenu = (hit: Hit, at: { x: number; y: number }, point: Point) => {
    const s = stRef.current;
    const doc = s.history.present;
    const dev = devOf(doc, s.selection);
    if (!dev || !shownScene) return;
    const sc = sceneOf(doc, dev, shownScene);
    if (!sc) return;
    menuHit.current = { at: point, edge: hit.kind === "edge" ? hit.edge : null };
    const state = { canPaste: true, runHint, menuItems: placeMenuItems(stRef.current.history.present, sc) as MenuEntry[] };
    if (hit.kind === "vertex") {
      const z = zoneOf(sc, hit.zone);
      const n = z && isPolygon(z) ? z.points.length : 0;
      setMenu({ label: `Вершина ${hit.index + 1}`, at, entries: vertexMenu(n), status: { kind: "vertexMenu", index: hit.index } });
      return;
    }
    if (hit.kind === "edge") {
      const z = zoneOf(sc, hit.zone);
      const n = z && isPolygon(z) ? z.points.length : 0;
      setMenu({ label: `Контур: ${z?.title ?? hit.zone}`, at, entries: edgeMenu(sc, hit.zone, state), status: { kind: "edgeMenu", edge: hit.edge, vertices: n } });
      return;
    }
    if (hit.kind === "empty" || hit.kind === "mid") {
      setMenu({ label: `Сцена «${sc.title ?? sc.id}»`, at, entries: emptyMenu(state), status: { kind: "emptyMenu", scene: sc.title ?? sc.id } });
      return;
    }
    const ref: ObjectRef = hit.kind === "part" ? { kind: "field", id: hit.field } : hit.ref;
    const cur = canvasSelection(selectedObjects(s), dev, shownScene).objects;
    const refs = cur.some((r) => r.kind === ref.kind && r.id === ref.id) ? cur : [ref];
    const one = refs.length === 1 ? refs[0] : null;
    if (one?.kind === "element") menuHit.current = { ...menuHit.current, element: { device: dev, scene: shownScene, element: one.id } };
    const fieldTitle = (id: string) => doc.fields?.find((f) => f.id === id)?.title ?? id;
    const label = !one ? `Объектов: ${refs.length}`
      : one.kind === "zone" ? `Зона «${zoneOf(sc, one.id)?.title ?? one.id}»`
        : one.kind === "field" ? `Место поля «${fieldTitle(one.id)}»`
          : one.kind === "console" ? `Место консоли «${consoleOf(doc, one.id)?.title ?? one.id}»` : `Элемент «${one.id}»`;
    setMenu({ label, at, entries: objectMenu(sc, refs, state), status: { kind: "objectMenu", label } });
  };

  // The link of a problem (decision Э4-12): the tab, the selection and, for a font, «Шрифты» of the look.
  const goProblem = useCallback((index: number | null) => {
    if (index === null) return;
    const issue = issues[index];
    if (!issue) return;
    setProblem(index);
    const t = problemTarget(issue.where);
    if (t.tab === "reactions") { openEvent(t.select); return; }
    setLeftTab("structure");
    if (t.fonts) setLookFonts((n) => n + 1);
    dispatch({ type: "select", where: t.select });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [issues, prefs]);

  /**
   * Adds «Новая сцена» to a device: after a scene, or at the end of a stage. With several devices the window then asks
   * whether the others get the same scene (card 9.7).
   */
  /**
   * Where pasted scenes go: after the selected scene in its stage, or at the end of the selected folder or stage.
   *
   * @returns The device and the place, or `null`.
   */
  const pasteTarget = (): { device: string; place: ScenePlace } | null => {
    const s = stRef.current;
    const doc = s.history.present;
    const cur = s.selection;
    if (cur?.kind === "scene") {
      const v = doc.variants.find((x) => x.id === cur.device);
      const self = v?.scenes.find((x) => x.id === cur.scene);
      if (!v || !self) return null;
      const group = v.scenes.filter((x) => x.stage === self.stage);
      const next = group[group.findIndex((x) => x.id === cur.scene) + 1];
      return { device: cur.device, place: { stage: self.stage, ...(next ? { before: next.id } : {}) } };
    }
    if (cur?.kind === "sceneFolder") return { device: cur.device, place: { stage: cur.stage } };
    if (cur?.kind === "stage") {
      const dev = devOf(doc, cur) ?? doc.variants[0]?.id;
      return dev ? { device: dev, place: { stage: cur.stage } } : null;
    }
    return null;
  };
  /**
   * Puts the copies of scenes at a place: one edit; a cut also takes the originals away. Within a device a cut scene
   * only moves.
   */
  const placeCopies = (from: string, scenes: string[], cut: boolean, to: string, place: ScenePlace, layout: LayoutMode) => {
    const doc = stRef.current.history.present;
    if (cut && from === to) {
      const moved = scenes.reduce<Scenario>((d, id) => placeScene(d, to, id, place) ?? d, doc);
      apply("Вставить", () => moved, { kind: "scene", device: to, scene: scenes[0] });
      sceneClip.current = null;
      return;
    }
    const r = copyScenesTo(doc, from, scenes, to, layout);
    if (!r) return;
    let next = r.scenes.reduce<Scenario>((d, id) => placeScene(d, to, id, place) ?? d, r.scenario);
    if (cut) next = scenes.reduce<Scenario>((d, id) => deleteScene(d, from, id) ?? d, next);
    apply("Вставить", () => next, { kind: "scene", device: to, scene: r.scenes[0] });
    if (cut) sceneClip.current = null;
  };
  const pasteScenes = (clip: { device: string; scenes: string[]; cut: boolean }) => {
    const t = pasteTarget();
    const doc = stRef.current.history.present;
    const from = doc.variants.find((v) => v.id === clip.device);
    const to = t ? doc.variants.find((v) => v.id === t.device) : undefined;
    if (!t || !from || !to) return;
    const scenes = clip.scenes.filter((id) => from.scenes.some((x) => x.id === id));
    if (!scenes.length) return;
    const marked = layoutCount(from.scenes.filter((x) => scenes.includes(x.id)));
    // A device of another size asks about the markup (cards 9.8, 9.9); the same size or no markup pastes at once.
    if (from.id !== to.id && !sameStage(from, to) && marked.zones + marked.fields + marked.elements + marked.keys > 0) {
      setPasteAsk({ step: "recalc", from: from.id, scenes, cut: clip.cut, to: to.id, place: t.place });
      return;
    }
    placeCopies(from.id, scenes, clip.cut, to.id, t.place, "keep");
  };
  const insertStageAt = useCallback((before?: string) => {
    const r = addStage(stRef.current.history.present, { before });
    apply("Добавить этап", () => r.scenario, { kind: "stage", stage: r.id });
    setRenaming(selectionKey({ kind: "stage", stage: r.id }));
  }, [apply]);
  const addSceneTo = useCallback((dev: string, after?: string, stage?: string) => {
    const s = stRef.current;
    const r = addScene(s.history.present, dev, { after, serial: s.sceneSerial });
    if (!r) return;
    const placed = after === undefined && stage !== undefined ? placeScene(r.scenario, dev, r.created, { stage }) ?? r.scenario : r.scenario;
    apply("Добавить сцену", () => placed, { kind: "scene", device: dev, scene: r.created });
    setView("scene");
    if (placed.variants.length > 1) setMirror({ device: dev, scene: r.created });
  }, [apply]);

  /**
   * «Действие для перехода» of a new arrow on the map (cards 10.22, 10.28; decision Э8-6): the actions of the source
   * scene that already lead to the target; creating a zone or a key binding there waits for its wireframes.
   *
   * @param dev - The device.
   * @param route - The route the transition goes to.
   * @param from - The source scene.
   * @param to - The target scene.
   * @param at - Where the menu opens.
   */
  /**
   * The route the map draws alone and the second level puts milestones to: the selected route or milestone, else the
   * route picked last while a scene of the map is selected; «Маршруты» selected — none.
   *
   * @param dev - The device of the map.
   * @returns The route id or `null`.
   */
  const activeRouteOf = (dev: string): string | null => {
    const w = stRef.current.selection;
    if ((w?.kind === "route" || w?.kind === "milestone") && w.device === dev) return w.route;
    if (w?.kind === "section") return null;
    const v = stRef.current.history.present.variants.find((x) => x.id === dev);
    return mapRoute && mapRoute.device === dev && v?.routes?.some((r) => r.id === mapRoute.route) ? mapRoute.route : null;
  };
  /**
   * «Действие для перехода» (cards 10.22, 10.28): the actions of `from` that lead to `to`. With `milestone` the end of a
   * line was dragged to `to` (card 10.7): the action picked moves that milestone instead of adding one.
   *
   * @param dev - The device.
   * @param route - The route.
   * @param from - The source scene.
   * @param to - The target scene.
   * @param at - Where the menu opens.
   * @param milestone - The milestone of the transition being led elsewhere.
   */
  const askAction = (dev: string, route: string, from: string, to: string, at: { x: number; y: number }, milestone?: string) => {
    const doc = stRef.current.history.present;
    const v = doc.variants.find((x) => x.id === dev);
    const r = v?.routes?.find((x) => x.id === route);
    if (!v || !r) return;
    const actions = actionsTo(doc, dev, from, to);
    const sceneTitle = (id: string) => v.scenes.find((x) => x.id === id)?.title ?? id;
    const toTitle = sceneTitle(to);
    // How each action is done, as card 10.28 says it: «зона · клик».
    const KIND = { zone: "зона · клик", key: "сочетание клавиш", menu: "пункт меню" } as const;
    const ICON = { zone: "mouse-pointer-click", key: "keyboard", menu: "square-menu" } as const;
    setLinkAsk({ device: dev, from, to, at, route, actions, milestone });
    setMenu({
      label: "Действие для перехода",
      head: { title: "Действие для перехода", meta: `${sceneTitle(from)} → ${toTitle} · маршрут «${r.title}»` },
      at,
      entries: [
        { kind: "label", label: `Ведут в «${toTitle}»` },
        ...(actions.length
          ? actions.map((a, i): MenuEntry => ({ kind: "item", command: "linkAction", label: a.title, icon: ICON[a.kind], meta: KIND[a.kind], arg: String(i) }))
          : [{ kind: "item", command: "linkAction", label: "Таких действий на сцене нет", disabled: true } as MenuEntry]),
        { kind: "divider" },
        { kind: "label", label: "Создать" },
        { kind: "item", command: "linkAction", label: "Новая зона…", icon: "square-dashed", disabled: MAP_LATER },
        { kind: "item", command: "linkAction", label: "Новое сочетание клавиш…", icon: "keyboard", disabled: MAP_LATER },
        { kind: "divider" },
        { kind: "note", text: "Действия, которые ведут в другие сцены, здесь не предлагаются: их переход меняют в реакциях сцены" },
      ],
    });
  };

  /**
   * An arrow released on another card of the map (cards 10.8, 10.9): the route drawn alone gets the transition;
   * otherwise the window asks which route.
   *
   * @param dev - The device.
   * @param from - The source scene.
   * @param to - The target scene.
   * @param at - Where the pointer was released.
   */
  /**
   * Puts or takes a milestone of a route on a target of the second level (cards 10.14, 10.23): the milestone put is
   * selected, a milestone taken leaves its route selected.
   *
   * @param dev - The device.
   * @param route - The route.
   * @param scene - The scene of the level.
   * @param on - The target.
   */
  const toggleLevelMilestone = (dev: string, route: string, scene: string, on: EventRef) => {
    const r = toggleMilestone(stRef.current.history.present, dev, route, scene, on);
    if (!r) return;
    apply(r.id ? "Поставить веху" : "Убрать веху", () => r.scenario, r.id
      ? { kind: "milestone", device: dev, route, milestone: r.id }
      : { kind: "route", device: dev, route });
  };
  /**
   * A target clicked on the second level without a route chosen (card 10.23): the menu «Для какого маршрута» of the
   * routes the layers show; a route that already has a milestone there says so — picking it takes the milestone.
   *
   * @param dev - The device.
   * @param scene - The scene of the level.
   * @param on - The target.
   * @param title - The name of the target.
   * @param shown - The routes the layers show.
   * @param at - Where the click was.
   */
  const askLevelRoute = (dev: string, scene: string, on: EventRef, title: string, shown: string[], at: { x: number; y: number }) => {
    const routes = stRef.current.history.present.variants.find((x) => x.id === dev)?.routes ?? [];
    const list = routes.filter((r) => shown.includes(r.id));
    if (list.length === 1) { toggleLevelMilestone(dev, list[0].id, scene, on); return; }
    levelAsk.current = { device: dev, scene, on };
    setMenu({
      label: "Для какого маршрута",
      head: { title: "Для какого маршрута", meta: title },
      at,
      entries: list.map((r): MenuEntry => ({
        kind: "item",
        command: "levelRoute",
        label: r.title,
        swatch: routeColor(routes.indexOf(r)),
        arg: r.id,
        meta: r.milestones.some((m) => m.scene === scene && sameOn(m.on, on)) ? "убрать веху" : undefined,
      })),
      onCancel: () => { levelAsk.current = null; },
    });
  };
  const onMapLink = (dev: string, from: string, to: string, at: { x: number; y: number }) => {
    const doc = stRef.current.history.present;
    const routes = doc.variants.find((x) => x.id === dev)?.routes ?? [];
    const active = activeRouteOf(dev);
    if (active) { askAction(dev, active, from, to, at); return; }
    if (!routes.length) {
      toast({ tone: "info", title: "Сначала добавьте маршрут", description: "«+» у «Маршрутов» в дереве, затем тяните стрелки на карте" });
      return;
    }
    if (routes.length === 1) { dispatch({ type: "select", where: { kind: "route", device: dev, route: routes[0].id } }); askAction(dev, routes[0].id, from, to, at); return; }
    setLinkAsk({ device: dev, from, to, at });
    const v = doc.variants.find((x) => x.id === dev);
    const sceneTitle = (id: string) => v?.scenes.find((x) => x.id === id)?.title ?? id;
    setMenu({
      label: "Для какого маршрута",
      head: { title: "Для какого маршрута", meta: `${sceneTitle(from)} → ${sceneTitle(to)}` },
      at,
      entries: routes.map((r, i): MenuEntry => ({ kind: "item", command: "linkRoute", label: r.title, swatch: routeColor(i), arg: r.id })),
    });
  };

  /** A new empty route of a device, selected (cards 10.2, 10.27); the map shows it alone. */
  const newRoute = useCallback((dev: string) => {
    const r = addRoute(stRef.current.history.present, dev);
    if (r) apply("Новый маршрут", () => r.scenario, { kind: "route", device: dev, route: r.id });
  }, [apply]);

  const run = useCallback((cmd: MenuCommand, arg?: string) => {
    const s = stRef.current;
    const doc = s.history.present;
    const cur = s.selection;
    const scene = cur?.kind === "scene" ? cur : null;
    const obj = curObjects();
    const one = obj && obj.refs.length === 1 ? obj.refs[0] : null;
    const hit = menuHit.current;
    if (cmd === "galleryView") { if (arg) setGSize(arg as TileSize); return; }
    if (cmd === "newFieldText" || cmd === "newFieldCheck" || cmd === "newFieldChoice") {
      setPendingPlace(null);
      setNewField(cmd === "newFieldText" ? "text" : cmd === "newFieldCheck" ? "check" : "choice");
      return;
    }
    if (cmd === "pickField") { if (arg) placePending(arg); return; }
    // «+» of «Атрибуты системы» (card 17.11): a field with no place, opened at once.
    if (cmd === "newAttribute") {
      const kind = (arg ?? "text") as FieldKind;
      const title = numberedTitle("Атрибут", new Set((doc.fields ?? []).map((f) => f.title ?? f.id)));
      const r = addField(doc, { title, kind, fill: kind === "text" ? "effect" : undefined });
      if (r) apply("Добавить атрибут", () => r.scenario, { kind: "field", field: r.id });
      return;
    }
    // The session graph (card 17.6): «Открыть граф», the command of a new arrow, «Добавить переход».
    if (cmd === "openConsoleGraph") {
      const id = cur && "console" in cur ? cur.console : undefined;
      if (!id) return;
      if (cur?.kind === "consolePlace") dispatch({ type: "select", where: { kind: "console", console: id } });
      setGraph(id);
      setView("scene");
      return;
    }
    // «Маршрут» of the graph (card 17.14): a route of the device over the graph, a new one, or the layer off.
    if (cmd === "consoleRoute") {
      if (!arg) { setGraphRoute(null); return; }
      const dev = devOf(doc, cur);
      if (arg === "+") {
        const r = dev ? addRoute(doc, dev) : null;
        if (r) { apply("Новый маршрут", () => r.scenario); setGraphRoute(r.id); }
        return;
      }
      setGraphRoute(arg);
      return;
    }
    if (cmd === "consoleLink") {
      const l = graphLinkRef.current;
      setGraphLink(null);
      if (!l || !arg) return;
      const r = addTransition(doc, l.console, l.from, arg, l.to);
      if (r) apply("Добавить переход", () => r.scenario, { kind: "consoleScope", console: l.console, mode: l.from, command: arg, to: l.to });
      return;
    }
    if (cmd === "consoleOutCmd") {
      const o = graphOut.current;
      if (!o || !arg) return;
      graphOut.current = { ...o, command: arg };
      const at = o.at;
      setTimeout(() => setMenu({ label: "В режим", head: { title: "В режим" }, at, entries: targetModeItems(stRef.current.history.present, o.console, o.from) }), 0);
      return;
    }
    if (cmd === "consoleOutTo") {
      const o = graphOut.current;
      graphOut.current = null;
      if (!o?.command || !arg) return;
      const r = addTransition(doc, o.console, o.from, o.command, arg);
      if (r) apply("Добавить переход", () => r.scenario, { kind: "consoleScope", console: o.console, mode: o.from, command: o.command, to: arg });
      return;
    }
    // «Новое поле ▸» of the field pick: the window of card 5.10, the field stands in the waiting frame.
    if (cmd === "pickNewField") { if (arg) setNewField(arg as FieldKind); return; }
    // Consoles (stage К2): their rows, «Вставка › Консоль ▸» and Delete on a console row. A console place among
    // several selected objects is one of them: the common commands of the objects take it (card 17.15).
    if (!(cur?.kind === "consolePlace" && (curObjects()?.refs.length ?? 0) > 1)) {
      const dev = devOf(doc, cur);
      const at = cur && "scene" in cur && "device" in cur && cur.device === dev ? cur.scene : shownScene;
      const act = consoleAction(doc, cmd, arg, cur, { device: dev, scene: at ?? undefined });
      if (act) { doConsole(act); return; }
    }
    if (cmd === "escape" && !menu && view === "gallery") {
      if (renamingMedia) setRenamingMedia(null);
      else setView("scene");
      return;
    }
    if (cur?.kind === "media") {
      const media = cur.media;
      switch (cmd) {
        case "copy": case "mediaCopy": void copyMedia(media); return;
        case "rename": case "mediaRename":
          if (view !== "gallery") showInGallery(media);
          setRenamingMedia(media);
          return;
        case "delete": case "mediaDelete": deleteMediaNow(media); return;
        case "mediaPreview": previewMedia(media); return;
        case "mediaMove": setMoving(media); return;
        case "mediaReplace": pickFile({ kind: "media", media }); return;
        case "mediaFragment": setFragment({ kind: "media", media }); return;
        case "contextMenu": {
          const row = document.querySelector(".tb-simed-left .ou-tree__node.is-selected > .ou-tree__row, .tb-simed-tile.is-selected");
          if (!row) break;
          const r = row.getBoundingClientRect();
          mediaMenuAt(media, { x: r.left + 24, y: r.bottom + 4 });
          return;
        }
        default:
      }
    }
    if (cur?.kind === "mediaFolder") {
      const folder = cur.folder;
      switch (cmd) {
        case "folderOpen": openFolder(folder); return;
        case "folderNew": {
          if (!prefs.left || !prefs.imagesOpen) setPrefs({ ...prefs, left: true, imagesOpen: true });
          const id = newFolder(folder);
          if (id) setRenamingFolder(id);
          return;
        }
        case "folderUpload": libraryInput.current?.click(); return;
        case "rename": case "folderRename":
          if (!prefs.left || !prefs.imagesOpen) setPrefs({ ...prefs, left: true, imagesOpen: true });
          setRenamingFolder(folder);
          return;
        case "delete": case "folderDelete": deleteFolderAsk(folder); return;
        case "contextMenu": {
          const row = document.querySelector(".tb-simed-left .ou-tree__node.is-selected > .ou-tree__row, .tb-simed-tile.is-selected");
          const r = row?.getBoundingClientRect();
          folderMenuAt(folder, r ? { x: r.left + 24, y: r.bottom + 4 } : { x: 320, y: 200 });
          return;
        }
        default:
      }
    }
    switch (cmd) {
      case "cut":
      case "copy":
        if (!obj && cur?.kind === "scene") {
          sceneClip.current = { device: cur.device, scenes: [cur.scene], cut: cmd === "cut" };
          dispatch({ type: "setClipboard", clip: null });
          return;
        }
        if (obj) sceneClip.current = null;
        if (obj) {
          const sc = sceneOf(doc, obj.device, obj.scene);
          if (!sc) break;
          // A cut element takes its bound zones along (card 4.11), so the clipboard holds them too.
          const refs = cmd === "cut"
            ? [...obj.refs, ...obj.refs.filter((r) => r.kind === "element").flatMap((r) => boundTo(sc, r.id).zones.map((z): ObjectRef => ({ kind: "zone", id: z.id })))]
              .filter((r, i, a) => a.findIndex((x) => x.kind === r.kind && x.id === r.id) === i)
            : obj.refs;
          const clip = copyObjects(sc, refs);
          if (clip) dispatch({ type: "setClipboard", clip });
          // The one copied element also puts its picture into the system clipboard (rule Э3-5, subsection 5.2).
          const el = cmd === "copy" && one?.kind === "element" ? sc.elements?.find((e) => e.id === one.id) : undefined;
          const m = el ? doc.media.find((x) => x.id === el.media) : undefined;
          ownImage.current = null;
          if (m && clip) void copyImageToClipboard(m.file).then((ok) => { if (ok) ownImage.current = { w: m.w, h: m.h, clip }; });
          if (cmd === "cut") apply("Вырезать", (d) => deleteObjects(d, obj.device, obj.scene, refs.filter((r) => !(r.kind === "element" && isSceneShot(sc, r.id)))), { kind: "scene", device: obj.device, scene: obj.scene });
        }
        return;
      case "paste":
        if (sceneClip.current && !obj && (cur?.kind === "scene" || cur?.kind === "sceneFolder" || cur?.kind === "stage")) {
          pasteScenes(sceneClip.current);
          return;
        }
        void readClipboardImage().then((r) => {
          const refusal = pasteRefusal(r, !!stRef.current.clipboard);
          if (refusal) toast({ tone: "denied" in r ? "error" : "info", title: refusal });
          else void pasteFrom("file" in r ? r.file : null);
        });
        return;
      case "replaceFile": { const t = replaceTarget(); if (t) pickFile({ kind: "replace", t }); return; }
      case "replaceGallery": { const t = replaceTarget(); if (t) setPicking({ kind: "replace", t }); return; }
      case "replaceClipboard": {
        const t = replaceTarget();
        if (t) void fromClipboard((f) => { void replaceByFile(t, f, pastedTitle(stRef.current.history.present, folderOfTarget(t))); });
        return;
      }
      case "insertElementFile": { const p = insertPlace(); if (p) pickFile({ kind: "insert", p }); return; }
      case "insertElementGallery": { const p = insertPlace(); if (p) setPicking({ kind: "insert", p }); return; }
      case "insertElementClipboard": {
        const p = insertPlace();
        if (p) void fromClipboard((f) => { void insertFile(p, f, pastedTitle(stRef.current.history.present, undefined)); });
        return;
      }
      case "selectAll": {
        const dev = devOf(doc, cur);
        const sc = dev && shownScene ? sceneOf(doc, dev, shownScene) : undefined;
        if (!dev || !sc || !shownScene) return;
        const refs: ObjectRef[] = [
          ...(sc.elements ?? []).filter((e) => !isSceneShot(sc, e.id)).map((e): ObjectRef => ({ kind: "element", id: e.id })),
          ...(sc.consoles ?? []).map((c): ObjectRef => ({ kind: "console", id: c.console })),
          ...(showFields ? sc.fields ?? [] : []).map((p): ObjectRef => ({ kind: "field", id: p.field })),
          ...(sc.zones ?? []).map((z): ObjectRef => ({ kind: "zone", id: z.id })),
        ];
        if (refs.length) dispatch({ type: "selectMany", items: refs.map((r) => selectionOf(dev, shownScene, r)) });
        return;
      }
      case "toggleHidden":
        if (obj) {
          const sc = sceneOf(doc, obj.device, obj.scene);
          const hidden = !!sc && obj.refs.every((r) => hiddenOf(sc, r) === true);
          apply(hidden ? "Показать" : "Скрыть", (d) => setHidden(d, obj.device, obj.scene, obj.refs, !hidden));
        }
        return;
      case "toggleShadow":
        if (one?.kind === "element" && obj) {
          const el = sceneOf(doc, obj.device, obj.scene)?.elements?.find((e) => e.id === one.id);
          apply("Тень", (d) => setShadow(d, obj.device, obj.scene, one.id, !el?.shadow));
        }
        return;
      case "bindElement":
        if (obj) {
          const zones = obj.refs.filter((r) => r.kind === "zone" || r.kind === "field" || r.kind === "console");
          const bind = (d: Scenario, r: ObjectRef) => (r.kind === "field"
            ? bindField(d, obj.device, obj.scene, r.id, arg || undefined)
            : r.kind === "console" ? setConsolePlace(d, obj.device, obj.scene, r.id, { element: arg || undefined })
              : bindZone(d, obj.device, obj.scene, r.id, arg || undefined));
          apply("Привязать к элементу", (d) => zones.reduce<Scenario | null>((acc, z) => bind(acc ?? d, z) ?? acc, null));
        }
        return;
      case "layerFront":
      case "layerForward":
      case "layerBackward":
      case "layerBack":
        if (one?.kind === "element" && obj) {
          const move: LayerMove = cmd === "layerFront" ? "front" : cmd === "layerForward" ? "forward" : cmd === "layerBackward" ? "backward" : "back";
          apply(LAYER_LABEL[move], (d) => moveLayer(d, obj.device, obj.scene, one.id, move));
        }
        return;
      case "addVertex":
        if (cur?.kind === "zone" && hit && hit.edge !== null) {
          const sc = sceneOf(doc, cur.device, cur.scene);
          const z = sc ? zoneOf(sc, cur.zone) : undefined;
          const edge = hit.edge;
          if (z && isPolygon(z)) {
            apply("Добавить вершину", (d) => setZonePoints(d, cur.device, cur.scene, cur.zone, insertVertex(z.points, edge, hit.at)));
            dispatch({ type: "selectVertex", index: edge + 1 });
          }
        }
        return;
      case "removeVertex": removeSelectedVertex(); return;
      case "insertZoneRect": setView("scene"); insertZoneAt("rect", hit?.at ?? null); return;
      case "insertZoneEllipse": setView("scene"); insertZoneAt("ellipse", hit?.at ?? null); return;
      case "insertZonePolygon": setView("scene"); setTool("polygon"); return;
      case "insertPanorama": {
        const p = insertPlace();
        if (p) setStitching({ device: p.device, scene: p.scene, element: null, wantShot: !sceneOf(stRef.current.history.present, p.device, p.scene)?.elements?.length });
        return;
      }
      case "insertFieldPlace": setView("scene"); insertFieldPlaceAt(hit?.at ?? null); return;
      case "toolField": setTool("field"); return;
      case "showFields": setShowFields((v) => !v); return;
      case "showOrder": setShowOrder((v) => !v); return;
      case "showFocus": setShowFocus((v) => !v); return;
      case "showExits": setShowExits((v) => !v); return;
      case "showMinimap": setShowMinimap((v) => { writeShowMinimap(!v); return !v; }); return;
      case "newMenuBar":
      case "newMenuDrop":
      case "newMenuContext": {
        const kind = cmd === "newMenuBar" ? "bar" : cmd === "newMenuDrop" ? "drop" : "context";
        const r = addMenuDef(doc, kind);
        apply("Добавить меню", () => r.scenario, { kind: "menu", menu: r.id });
        return;
      }
      case "placeMenu": {
        const dev = devOf(doc, cur);
        const at = cur && "scene" in cur && cur.device === dev ? cur.scene : shownScene;
        if (arg && dev && at) apply("Поставить меню на сцену", (d) => placeMenu(d, dev, at, arg), { kind: "menuPlace", device: dev, scene: at, menu: arg });
        return;
      }
      case "addToFocus":
        if (cur?.kind === "focusOrder" && arg) apply("Добавить в обход", (d) => addToFocus(d, cur.device, cur.scene, arg));
        return;
      // «Добавить объект» of a context menu place (card 7.12); «Вся сцена» takes the place of every other object.
      case "contextAddObject":
        if (cur?.kind === "menuPlace" && arg) {
          apply("Добавить объект меню", (d) => {
            const place = placeOfScene(d, cur.device, cur.scene, cur.menu);
            return place ? setContextOn(d, cur.device, cur.scene, cur.menu, arg === "scene" ? ["scene"] : [...(place.on ?? []), arg]) : null;
          });
        }
        return;
      // «Переопределить у строки» (card 18.10): the row starts from the item's reactions on all rows, then the
      // «Реакции» tab opens them.
      case "contextAddRow": {
        const slash = arg?.indexOf("/") ?? -1;
        if (cur?.kind !== "menuPlace" || !arg || slash < 0) return;
        const row = arg.slice(0, slash);
        const item = arg.slice(slash + 1);
        const place = placeOfScene(doc, cur.device, cur.scene, cur.menu);
        const it = (doc.menus ?? []).flatMap((m) => m.items).find((x) => x.id === item);
        if (!place || !it) return;
        const base = itemReactions(place, it);
        const own: Reactions = { branches: base.branches ?? [], ...(base.otherwise ? { otherwise: base.otherwise } : {}) };
        apply("Переопределить у строки", (d) => setRowOverride(d, cur.device, cur.scene, cur.menu, row, item, own));
        openEventRef.current?.(eventSelection(cur.device, cur.scene, { place: cur.menu, item, row }));
        return;
      }
      case "openFieldDef": if (cur?.kind === "fieldPlace") dispatch({ type: "select", where: { kind: "field", field: cur.field } }); return;
      // The rows of menus (card 3.24). A frame row brings its item: the menu was opened on it.
      // A level opens the description it shows — the submenu, as «Открыть описание» of its properties does.
      case "openMenuDef": {
        const id = cur?.kind === "menuLevel" ? levelMenu(doc, cur.menu, cur.level) : cur?.kind === "menuPlace" ? cur.menu : undefined;
        if (id) dispatch({ type: "select", where: { kind: "menu", menu: id } });
        return;
      }
      case "pickFrames": {
        const f = arg !== undefined ? rowFrame.current : null;
        const at = f ?? (cur?.kind === "menuPlace" || cur?.kind === "menuLevel" ? cur : null);
        if (!at) return;
        const level = f ? f.level : cur?.kind === "menuLevel" ? cur.level : placeLevel(doc, at.menu);
        if (!f && framesBlocked(doc, at, level)) return;
        setMenuPick({ device: at.device, scene: at.scene, menu: at.menu, level, ...framePick(doc, at, level, f?.item) });
        return;
      }
      case "replaceLevelPicture":
        if (cur?.kind === "menuLevel") setLevelPick({ device: cur.device, scene: cur.scene, menu: cur.menu, level: cur.level });
        return;
      case "removeFrame": {
        const f = rowFrame.current;
        if (f && arg === f.item) apply("Убрать рамку", (d) => setItemFrame(d, f.device, f.scene, f.menu, f.level, f.item, null));
        return;
      }
      case "reactions":
        if (cur?.kind === "zone") openEvent({ kind: "event", device: cur.device, scene: cur.scene, event: `zone:${cur.zone}` });
        if (cur?.kind === "fieldPlace") openEvent({ kind: "event", device: cur.device, scene: cur.scene, event: `field:${cur.field}` });
        if (cur?.kind === "key") openEvent({ kind: "event", device: cur.device, scene: cur.scene, event: `key:${cur.key}` });
        return;
      case "recordKey":
        if (cur?.kind === "key") setKeyRec({ device: cur.device, scene: cur.scene, key: cur.key });
        return;
      case "insertKey": {
        // A new binding opens in the recording; the first press writes it (decisions Э4-3, Э4-21).
        const dev = devOf(doc, cur);
        const at = cur && "scene" in cur && cur.device === dev ? cur.scene : shownScene;
        if (!dev || !at) return;
        setPendingPlace(null);
        if (!prefs.right) setPrefs({ ...prefs, right: true });
        setKeyRec({ device: dev, scene: at, key: null });
        return;
      }
      case "rxAddEffect":
      case "rxAddCase":
      case "rxSource":
      case "rxClear": {
        if (cur?.kind !== "event") return;
        const addr = { device: cur.device, scene: cur.scene, event: eventOf(cur.event) };
        if (cmd === "rxSource") { setLeftTab("structure"); dispatch({ type: "select", where: sourceSelection(cur.device, cur.scene, addr.event) }); return; }
        if (cmd === "rxClear") { apply("Убрать все реакции", (d) => withEvent(d, addr, () => ({}))); return; }
        if (cmd === "rxAddCase") { apply("Добавить условие", (d) => addBranch(d, addr, { when: EMPTY_WHEN, effects: [] })?.scenario ?? null); return; }
        const v = doc.variants.find((x) => x.id === cur.device);
        const sc = sceneOf(doc, cur.device, cur.scene);
        const e = v && sc ? newEffect(doc, v, sc, "goto") : null;
        if (e) apply("Добавить реакцию", (d) => addBranch(d, addr, { effects: [e] })?.scenario ?? null);
        return;
      }
      case "toolSelect": setTool("select"); return;
      case "toolRect": setTool("rect"); return;
      case "toolEllipse": setTool("ellipse"); return;
      case "toolPolygon": setTool("polygon"); return;
      case "showZones": setShowZones((v) => !v); return;
      case "fitWindow": if (graphView.current) graphView.current.fit(); else if (mapView.current) mapView.current.fit(); else canvas.current?.fit(); return;
      case "zoomIn": if (graphView.current) graphView.current.zoom(1); else if (mapView.current) mapView.current.zoom(1); else canvas.current?.zoom(1); return;
      case "zoomOut": if (graphView.current) graphView.current.zoom(-1); else if (mapView.current) mapView.current.zoom(-1); else canvas.current?.zoom(-1); return;
      default:
    }
    switch (cmd) {
      case "runFromStart": if (!runHint) setRunOpen({ start: "start", scene: runScene }); break;
      case "runFromScene": if (!runHint && runScene) setRunOpen({ start: "scene", scene: runScene }); break;
      case "runDevice": if (arg) setRunDev(arg); break;
      case "save": if (status.canSave) void save.save(); break;
      case "publish": if (status.canPublish) void save.publish(); break;
      case "revert": if (save.facts.everPublished && (save.facts.hasDraft || dirty)) save.openRevert(); break;
      case "exportFile": void save.exportFile(); break;
      case "loadFile": fileInput.current?.click(); break;
      case "importRecording": recEntry.pick(); break;
      case "close": save.requestClose(); break;
      case "undo": dispatch({ type: "undo" }); break;
      case "redo": dispatch({ type: "redo" }); break;
      case "duplicate":
        if (cur?.kind === "route") {
          const r = duplicateRoute(doc, cur.device, cur.route);
          if (r) apply("Дублировать маршрут", () => r.scenario, { kind: "route", device: cur.device, route: r.id });
          break;
        }
        if (obj) {
          const r = duplicateObjects(doc, obj.device, obj.scene, obj.refs);
          if (r) {
            apply("Дублировать", () => r.scenario, null);
            dispatch({ type: "selectMany", items: r.created.map((c) => selectionOf(obj.device, obj.scene, c)) });
          }
          // A field stands on a scene once: there is no copy of its place to make here (card 3.15).
          if (obj.refs.some((x) => x.kind === "field")) toast({ tone: "info", title: ONCE_TIP });
        } else if (scene) {
          const r = duplicateScene(doc, scene.device, scene.scene);
          if (r) apply("Дублировать сцену", () => r.scenario, { kind: "scene", device: scene.device, scene: r.created });
        }
        break;
      case "rename": {
        const target = scene ?? (one && cur && (cur.kind === "zone" || cur.kind === "element") ? cur
          : cur?.kind === "stage" || cur?.kind === "route" || cur?.kind === "menu" || cur?.kind === "console" || cur?.kind === "consoleCommand" ? cur : null);
        if (target) {
          if (!prefs.left || prefs.scenarioFolded) setPrefs({ ...prefs, left: true, scenarioFolded: false });
          setRenaming(selectionKey(target));
        }
        break;
      }
      case "delete":
        if (cur?.kind === "operation") { onDeleteOperation(cur.operation); break; }
        // A link of the layer of exits: its reaction goes out of the branch, the rest of the branch stays (card 6.17).
        if (cur?.kind === "exit") {
          const v = doc.variants.find((x) => x.id === cur.device);
          const t = v && findTransition(doc, v, cur.scene, cur.source, cur.branch, cur.effect);
          const a = t && exitAddr(cur.device, t);
          if (a) apply("Убрать переход", (d) => removeExit(d, a), { kind: "scene", device: cur.device, scene: cur.scene });
          break;
        }
        // A milestone, a transition of the map included: out of the route with its arrows; the zone stays (decision 116).
        if (cur?.kind === "milestone") {
          apply("Убрать веху из маршрута", (d) => removeMilestone(d, cur.device, cur.route, cur.milestone), { kind: "route", device: cur.device, route: cur.route });
          break;
        }
        if (cur?.kind === "route") {
          const title = doc.variants.find((v) => v.id === cur.device)?.routes?.find((r) => r.id === cur.route)?.title;
          if (!deleteRoute(doc, cur.device, cur.route)) break;
          apply("Удалить маршрут", (d) => deleteRoute(d, cur.device, cur.route), { kind: "section", section: "routes", device: cur.device });
          toast({ tone: "info", title: `Маршрут «${title}» удалён`, action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) } });
          break;
        }
        if (cur?.kind === "field") { onDeleteField(cur.field); break; }
        // Delete on a device row does what «Удалить устройство» of its «…» does (plan Э7, discrepancy 13).
        if (cur?.kind === "device") {
          const title = doc.variants.find((v) => v.id === cur.device)?.title;
          if (!deleteDevice(doc, cur.device)) break;
          apply("Удалить устройство", (d) => deleteDevice(d, cur.device), { kind: "section", section: "devices" });
          toast({ tone: "info", title: `Устройство «${title}» удалено`, action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) } });
          break;
        }
        if (cur?.kind === "goalCheck") { apply("Удалить проверку", (d) => removeGoalCheck(d, cur.index), { kind: "goal" }); break; }
        if (cur?.kind === "menu") { apply("Удалить меню", (d) => removeMenuDef(d, cur.menu), { kind: "section", section: "menus" }); break; }
        if (cur?.kind === "menuPlace") { apply("Убрать меню со сцены", (d) => removeMenuPlace(d, cur.device, cur.scene, cur.menu), { kind: "scene", device: cur.device, scene: cur.scene }); break; }
        if (cur?.kind === "menuLevel") { apply("Удалить уровень меню", (d) => removeLevel(d, cur.device, cur.scene, cur.menu, cur.level), { kind: "menuPlace", device: cur.device, scene: cur.scene, menu: cur.menu }); break; }
        if (cur?.kind === "key") { apply("Удалить сочетание клавиш", (d) => removeKey(d, cur.device, cur.scene, cur.key), { kind: "scene", device: cur.device, scene: cur.scene }); break; }
        if (removeSelectedVertex()) break;
        if (obj) deleteRefs(obj.device, obj.scene, obj.refs);
        else if (scene) setAskDelete({ device: scene.device, scene: scene.scene });
        break;
      case "moveUp":
      case "moveDown":
        if (cur?.kind === "route") {
          apply(cmd === "moveUp" ? "Переместить маршрут вверх" : "Переместить маршрут вниз", (d) => moveRoute(d, cur.device, cur.route, cmd === "moveUp" ? -1 : 1));
        } else if (one && obj) {
          if (one.kind === "zone") apply(cmd === "moveUp" ? "Переместить зону вверх" : "Переместить зону вниз", (d) => moveZoneInList(d, obj.device, obj.scene, one.id, cmd === "moveUp" ? -1 : 1));
          // The rows of «Элементы» stand top layer first: up is forward (card 4.15).
          else apply(cmd === "moveUp" ? LAYER_LABEL.forward : LAYER_LABEL.backward, (d) => moveLayer(d, obj.device, obj.scene, one.id, cmd === "moveUp" ? "forward" : "backward"));
        } else if (scene) apply(cmd === "moveUp" ? "Переместить сцену вверх" : "Переместить сцену вниз", (d) => moveScene(d, scene.device, scene.scene, cmd === "moveUp" ? -1 : 1));
        break;
      case "addScene":
      case "insertScene": {
        const dev = devOf(doc, cur);
        if (!dev) break;
        // Nothing in the selection says where: the tree waits for a place (card 3.10).
        if (cmd === "insertScene" && !scene && cur?.kind !== "sceneFolder" && cur?.kind !== "stage" && scenePlaces(doc, dev).length > 1) {
          setPlacing({ kind: "scene", device: dev, index: 0 });
          break;
        }
        addSceneTo(dev, scene?.scene, cur?.kind === "sceneFolder" || cur?.kind === "stage" ? cur.stage : undefined);
        break;
      }
      case "insertRoute": {
        // The device of the menu, of the selection, or the only one (card 10.2).
        const dev = arg ?? (cur?.kind === "route" ? cur.device : cur?.kind === "section" ? cur.device : undefined)
          ?? (doc.variants.length === 1 ? doc.variants[0].id : devOf(doc, cur));
        if (dev) newRoute(dev);
        break;
      }
      case "insertStage": {
        const stages = doc.stages ?? [];
        const own = cur?.kind === "stage" ? cur.stage : scene ? sceneOf(doc, scene.device, scene.scene)?.stage : undefined;
        if (!stages.length || own !== undefined) {
          // After the selected stage, or the stage of the selected scene; the first stage takes every scene (card 3.11).
          const next = own === undefined ? undefined : stages[stages.findIndex((x) => x.id === own) + 1]?.id;
          insertStageAt(next);
        } else setPlacing({ kind: "stage", index: stages.length });
        break;
      }
      case "moveToStage": {
        if (!scene || !arg) break;
        apply("Переместить в этап", (d) => placeScene(d, scene.device, scene.scene, { stage: arg }), scene);
        break;
      }
      case "addDevice": {
        const r = arg ? addDevice(doc, arg) : null;
        if (!r) break;
        apply("Добавить устройство", () => r.scenario, { kind: "device", device: r.id });
        // With nothing to copy from the window would only be in the way (card 9.3).
        if (r.scenario.variants.some((v) => v.id !== r.id && v.scenes.length > 0)) setDeviceStart(r.id);
        break;
      }
      case "copyFromDevice": {
        const to = arg ?? devOf(doc, cur);
        if (to) setDeviceCopy({ to, stage: cur?.kind === "sceneFolder" && cur.device === to ? cur.stage : undefined });
        break;
      }
      case "deleteDevice": {
        const id = arg ?? devOf(doc, cur);
        const title = doc.variants.find((v) => v.id === id)?.title;
        if (!id || !deleteDevice(doc, id)) break;
        apply("Удалить устройство", (d) => deleteDevice(d, id), { kind: "section", section: "devices" });
        toast({ tone: "info", title: `Устройство «${title}» удалено`, action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) } });
        break;
      }
      case "makeStart": if (scene) apply("Сделать сцену стартовой", (d) => setStartScene(d, scene.device, scene.scene)); break;
      case "viewScene":
        // Alt+1 on the second level of the map: the canvas of the same scene (subsection 5.3).
        if (view === "map" && mapScene) {
          const dev = devOf(doc, cur);
          if (dev) dispatch({ type: "select", where: { kind: "scene", device: dev, scene: mapScene } });
        }
        // On the graph of a console: back to the canvas.
        if (view === "scene") setGraph(null);
        setView("scene");
        break;
      case "viewMap":
        // From «Сцена» — the second level of the scene on the canvas; on the map — the whole map (decision 126).
        if (view === "scene" && shownScene) setMapScene(shownScene);
        else if (view === "map") setMapScene(null);
        setView("map");
        break;
      case "showRoute":
        if (cur?.kind === "route") { setMapScene(null); setView("map"); }
        break;
      case "showOptimum": {
        const dev = devOf(doc, cur);
        if (dev) showOptimumRef.current(dev);
        break;
      }
      case "recordRoute": {
        const w = cur?.kind === "route" || cur?.kind === "milestone" ? cur : null;
        if (!w) break;
        const why = recordHintOf(w.device);
        if (why) { toast({ tone: "warning", title: why }); break; }
        setRecording({ device: w.device, route: w.route });
        break;
      }
      case "levelRoute": {
        const la = levelAsk.current;
        levelAsk.current = null;
        if (!la || !arg) break;
        toggleLevelMilestone(la.device, arg, la.scene, la.on);
        break;
      }
      case "linkRoute": {
        const la = linkRef.current;
        if (!la || !arg) break;
        dispatch({ type: "select", where: { kind: "route", device: la.device, route: arg } });
        // The menu of the route closes after this command: the menu of the action opens after it.
        setTimeout(() => askAction(la.device, arg, la.from, la.to, la.at), 0);
        break;
      }
      case "linkAction": {
        const la = linkRef.current;
        const a = la?.actions?.[Number(arg)];
        if (!la?.route || !a) break;
        if (la.milestone) {
          // The end of a line dragged to another card (card 10.7): the transition now leads there, its arrows stay.
          const moved = moveMilestone(doc, la.device, la.route, la.milestone, a.on);
          const at: Selection = { kind: "milestone", device: la.device, route: la.route, milestone: la.milestone };
          if (moved) apply("Перенаправить переход", () => moved, at);
          else toast({ tone: "info", title: "Это действие уже веха маршрута", description: "Переход оставлен как был" });
          break;
        }
        const r = addMilestone(doc, la.device, la.route, la.from, a.on);
        if (!r) break;
        const where: Selection = { kind: "milestone", device: la.device, route: la.route, milestone: r.id };
        if (r.scenario === doc) dispatch({ type: "select", where });
        else apply("Переход маршрута", () => r.scenario, where);
        break;
      }
      case "viewGallery": setView("gallery"); break;
      case "toggleLeft": setPrefs({ ...prefs, left: !prefs.left }); break;
      case "toggleRight": setPrefs({ ...prefs, right: !prefs.right }); break;
      case "toggleChecks": setPrefs({ ...prefs, checks: !prefs.checks }); break;
      // The theme of this window only (card 3.8): it opens in the theme of the service and does not change it.
      case "toggleTheme": toggleTheme({ remember: false }); break;
      case "setTheme": if (arg === "dark" || arg === "light") setTheme(arg, { remember: false }); break;
      case "nextProblem": goProblem(stepProblem(issues, problem, 1)); break;
      case "prevProblem": goProblem(stepProblem(issues, problem, -1)); break;
      case "keysHelp": setKeysOpen(true); break;
      case "recorderHelp": setRecorderOpen(true); break;
      case "authorGuide": window.open("/api/docs/test-authoring", "_blank", "noopener"); break;
      case "scenarioProps": dispatch({ type: "select", where: { kind: "scenario" } }); break;
      case "contextMenu": {
        const inTree = !!document.activeElement?.closest(".tb-simed-left");
        const stage = document.querySelector(".tb-simed-stage");
        if (!inTree && stage && view === "scene") {
          const r = stage.getBoundingClientRect();
          const at = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          const center = canvas.current?.center() ?? [0, 0];
          if (obj) canvasMenu({ kind: "object", ref: obj.refs[obj.refs.length - 1] }, at, center);
          else canvasMenu({ kind: "empty" }, at, center);
          break;
        }
        const row = document.querySelector(".tb-simed-left .ou-tree__node.is-selected > .ou-tree__row");
        const r = row?.getBoundingClientRect();
        const at = r ? { x: r.left + 24, y: r.bottom + 4 } : { x: 320, y: 200 };
        rowFrame.current = null;
        if (cur && (cur.kind === "zone" || cur.kind === "element" || cur.kind === "fieldPlace" || cur.kind === "event" || cur.kind === "key"
          || cur.kind === "menu" || cur.kind === "menuPlace" || cur.kind === "menuLevel")) rowMenuAt(cur, at);
        else sceneMenuAt(at);
        break;
      }
      case "escape":
        if (menu) { closeMenu(); if (pendingPlace) setPendingPlace(null); break; }
        if (pendingPlace) { setPendingPlace(null); break; }
        if (canvas.current?.cancelDraw()) break;
        if (tool !== "select") { setTool("select"); break; }
        if (s.vertex !== null) { dispatch({ type: "selectVertex", index: null }); break; }
        // Esc on a selected link drops the selection to its scene (card 6.17).
        if (cur?.kind === "exit") { dispatch({ type: "select", where: { kind: "scene", device: cur.device, scene: cur.scene } }); break; }
        if (obj) dispatch({ type: "select", where: { kind: "scene", device: obj.device, scene: obj.scene } });
        break;
      default:
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.canSave, status.canPublish, save, dirty, apply, doConsole, prefs, issues, problem, goProblem, sceneMenuAt, view, shownScene, tool, menu, renamingMedia, openG, sceneOpen, showFields, pendingPlace, runHint, runScene, mapScene, recordHintOf]);

  /**
   * Keys of the canvas the key map leaves to it: arrows move the selected objects or vertex by 1 px, with Shift by
   * 10 px (decision 73); Enter closes the figure being drawn; V, R, E, P pick a tool (decision Э3-7). The tree keeps
   * its arrows, a text field keeps every key.
   *
   * @param e - The key.
   * @returns `true` when the canvas took it.
   */
  const canvasKey = (e: KeyboardEvent): boolean => {
    if (isTextField(document.activeElement) || document.activeElement?.closest(".tb-simed-left, .tb-simed-right, .tb-simed-dock")) return false;
    if (view !== "scene" || e.ctrlKey || e.metaKey || e.altKey) return false;
    const step = nudgeStep(e.key, e.shiftKey);
    const s = stRef.current;
    if (step) {
      const cur = s.selection;
      if (cur?.kind === "zone" && s.vertex !== null) {
        const sc = sceneOf(s.history.present, cur.device, cur.scene);
        const z = sc ? zoneOf(sc, cur.zone) : undefined;
        const v = s.vertex;
        if (z && isPolygon(z) && z.points[v]) {
          const pts = z.points.map((p, i): Point => (i === v ? [p[0] + step[0], p[1] + step[1]] : p));
          apply("Переместить вершину", (d) => setZonePoints(d, cur.device, cur.scene, cur.zone, pts));
          return true;
        }
      }
      const o = curObjects();
      if (!o) return false;
      // One place of a check box or of options: the arrows move the mark in work, its hit area stays (decision 145).
      const one = o.refs.length === 1 && o.refs[0].kind === "field" ? o.refs[0].id : null;
      const opt = fieldOptionRef.current;
      if (one && nudgeMark(s.history.present, o.device, o.scene, one, opt, step[0], step[1])) {
        apply("Переместить отметку", (d) => nudgeMark(d, o.device, o.scene, one, opt, step[0], step[1]));
        return true;
      }
      apply("Переместить", (d) => moveObjects(d, o.device, o.scene, o.refs, step[0], step[1]));
      return true;
    }
    if (e.key === "Enter") return canvas.current?.closeDraw() ?? false;
    if (e.shiftKey) return false;
    const tools: Record<string, CanvasTool> = { KeyV: "select", KeyR: "rect", KeyE: "ellipse", KeyP: "polygon", KeyF: "field" };
    const t = tools[e.code];
    if (t && !noScenes) { setTool(t); return true; }
    return false;
  };

  /**
   * Keys of the gallery (card 12.3): Alt+← back, Alt+↑ up a level; over the tiles ← and → walk the images, Enter
   * opens the selected folder or the preview, Space the preview. A text field keeps every key.
   *
   * @param e - The key.
   * @returns `true` when the gallery took it.
   */
  const galleryKey = (e: KeyboardEvent): boolean => {
    if (view !== "gallery" || isTextField(document.activeElement)) return false;
    if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
      if (e.key === "ArrowLeft") { galleryBack(); return true; }
      if (e.key === "ArrowUp") { galleryUp(); return true; }
      return false;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
    if (document.activeElement?.closest(".tb-simed-left, .tb-simed-right, .tb-simed-dock, .ou-menubar, .tb-simed-toolbar")) return false;
    const cur = stRef.current.selection;
    if (e.key === " " || e.key === "Enter") {
      if (cur?.kind === "media") { previewMedia(cur.media); return true; }
      if (e.key === "Enter" && cur?.kind === "mediaFolder") { openFolder(cur.folder); return true; }
      return false;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const ids = imagesIn(stRef.current.history.present, openG).map((m) => m.id);
      if (!ids.length) return false;
      const at = cur?.kind === "media" ? ids.indexOf(cur.media) : -1;
      const next = ids[Math.max(0, Math.min(ids.length - 1, at < 0 ? 0 : at + (e.key === "ArrowRight" ? 1 : -1)))];
      dispatch({ type: "select", where: { kind: "media", media: next } });
      return true;
    }
    return false;
  };

  // The keys of the window (decision Э2-5): menus by Alt+letter, commands by the key map.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // In a test run the keyboard belongs to the player (card 11.2): no command of the window fires.
      if (runOpenRef.current) return;
      if (e.defaultPrevented || menubar.current?.isOpen()) return;
      if (document.querySelector(".ou-modal-root")) return;
      if (galleryKey(e)) { e.preventDefault(); return; }
      const command = resolveKey(chordOf(e), isTextField(document.activeElement));
      // Ctrl+V is left to the browser: its `paste` event brings the clipboard (rule Э3-5).
      if (command === "paste") return;
      if (command) {
        e.preventDefault();
        run(command);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && /^Key[A-Z]$/.test(e.code) && menubar.current?.openByLetter(e.code)) {
        e.preventDefault();
        return;
      }
      if (canvasKey(e)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, view, noScenes, openG, gBack]);

  // An arrow of a route laid on the map (card 10.28): the inspector keeps the route and says what the arrow waits for.
  const linkScene = (dev: string, id: string) => present.variants.find((v) => v.id === dev)?.scenes.find((x) => x.id === id)?.title ?? id;
  const linkRoute = linkAsk?.route ? { device: linkAsk.device, route: linkAsk.route } : linkDrag ? { device: linkDrag.device, route: activeRouteOf(linkDrag.device) } : null;
  const linkSel: Selection | null = linkRoute?.route ? { kind: "route", device: linkRoute.device, route: linkRoute.route } : null;
  const linkHint = linkAsk?.route && linkAsk.milestone
    ? `Переход «${linkScene(linkAsk.device, linkAsk.from)}» поведёт в «${linkScene(linkAsk.device, linkAsk.to)}»: выберите действие в меню на карте, Esc — оставить как был.`
    : linkAsk?.route
    ? `Стрелка «${linkScene(linkAsk.device, linkAsk.from)} → ${linkScene(linkAsk.device, linkAsk.to)}» ждёт действия: выберите его в меню на карте, Esc — отмена.`
    : linkDrag ? `Тяните стрелку от «${linkScene(linkDrag.device, linkDrag.from)}» к другой сцене, Esc — отмена.` : null;

  const menus = editorMenus({
    recordHint: sel?.kind === "route" || sel?.kind === "milestone" ? (recordHintOf(sel.device) ?? false) : "Выделите маршрут в дереве",
    optimumHint: optimumHintOf(device),
    canSave: status.canSave,
    saveHint: status.saveHint,
    canPublish: status.canPublish,
    publishHint: status.publishHint,
    canRevert: save.facts.everPublished && (save.facts.hasDraft || dirty),
    canUndo: st.history.past.length > 0,
    canRedo: st.history.future.length > 0,
    sceneSelected: selScene !== null,
    hasProblems: issues.length > 0,
    leftPanel: prefs.left,
    rightPanel: prefs.right,
    checksPanel: prefs.checks,
    darkTheme: theme === "dark",
    manyDevices: present.variants.length > 1,
    runDevices: present.variants.map((v) => ({ id: v.id, title: v.title, size: `${v.screen.w} × ${v.screen.h}`, scenes: v.scenes.length })),
    runDevice,
    objectsSelected: !!objects,
    canPaste,
    sceneOpen,
    showZones,
    showFields,
    showOrder,
    showFocus,
    showExits,
    menuItems: placeMenuItems(present, device && shownScene ? sceneOf(present, device, shownScene) : undefined),
    deviceItems: deviceAddMenu(present),
    routeItems: routeAddMenu(present),
    consoleItems: insertConsoleItems(present, device, shownScene ?? undefined),
    runHint,
    sceneShown: !!shownScene,
  });

  /** Drags a side panel's splitter. */
  const dragSplitter = (side: "left" | "right") => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = side === "left" ? leftW : rightW;
    const lim = side === "left" ? LEFT_W : RIGHT_W;
    const move = (ev: PointerEvent) => {
      const dx = side === "left" ? ev.clientX - x0 : x0 - ev.clientX;
      const w = Math.max(lim.min, Math.min(lim.max, w0 + dx));
      if (side === "left") setLeftW(w); else setRightW(w);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  /** Drags the splitter between the scenario part and the images part of the left panel. */
  const dragImagesSplitter = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const pane = e.currentTarget.parentElement;
    const panel = pane?.parentElement;
    if (!pane || !panel) return;
    const y0 = e.clientY;
    const h0 = pane.getBoundingClientRect().height;
    const total = panel.getBoundingClientRect().height;
    const move = (ev: PointerEvent) => {
      const h = Math.max(120, Math.min(total - 120, h0 + (y0 - ev.clientY)));
      setImagesH(h);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const onTreeAdd = (item: TreeItem, at: { x: number; y: number }) => {
    if (item.add === "scene" && item.sel.kind === "sceneFolder") {
      addSceneTo(item.sel.device, undefined, item.sel.stage);
    } else if (item.add === "scene" && item.sel.kind === "stage") {
      const dev = devOf(present, sel) ?? present.variants[0]?.id;
      if (dev) addSceneTo(dev, undefined, item.sel.stage);
    } else if (item.add === "route" && item.sel.kind === "section" && item.sel.device) {
      newRoute(item.sel.device);
    } else if (item.add === "routeMenu") {
      // One device: the route goes straight into it; several — «В устройство: …» (card 10.2).
      if (present.variants.length === 1) newRoute(present.variants[0].id);
      else setMenu({ label: "Новый маршрут", at, entries: routeAddMenu(present) });
    } else if (item.add === "deviceMenu") {
      // The presets stand under the heading of their group, as in card 9.1: only computers so far (plan Э7, discrepancy 12).
      setMenu({ label: "Новое устройство", heading: "Компьютер", at, entries: deviceAddMenu(present) });
    } else if (item.add === "sceneMenu") {
      // «+» of a scene row inserts into that scene: it becomes the shown one.
      if (item.sel.kind === "scene") {
        dispatch({ type: "select", where: item.sel });
        setView("scene");
      }
      setMenu({ label: "Добавить", at, entries: sceneAddMenu(placeMenuItems(present, item.sel.kind === "scene" ? sceneOf(present, item.sel.device, item.sel.scene) : undefined)) });
    } else if (item.add === "console" || item.add === "consoleMode" || item.add === "consoleCommand") {
      const cmd = item.add === "console" ? "newConsole" : item.add === "consoleMode" ? "addConsoleMode"
        : item.sel.kind === "consoleCommand" ? "addSubcommand" : "addConsoleCommand";
      const act = consoleAction(present, cmd, undefined, item.sel);
      if (act) doConsole(act);
    } else if (item.add === "menuDef") {
      setMenu({ label: "Новое меню", at, entries: menuDefAddMenu() });
    } else if (item.add === "fieldMenu") {
      setMenu({ label: "Новое поле", at, entries: fieldAddMenu() });
    } else if (item.add === "attributeMenu") {
      setMenu({ label: "Новый атрибут", at, entries: attributeAddMenu() });
    } else if (item.add === "operation") {
      const r = addOperation(present, newOperationTitle(present));
      if (r) {
        setFreshOperation(r.id);
        apply("Добавить операцию", () => r.scenario, { kind: "operation", operation: r.id });
      }
    } else if (item.add === "goalCheck" && !item.addOff) {
      const r = addGoalCheck(present, firstGoalAtoms(present));
      if (r) apply("Добавить проверку", () => r.scenario, { kind: "goalCheck", index: r.index });
    } else if (item.add === "case" && item.sel.kind === "event") {
      const w = item.sel;
      apply("Добавить условие", (d) => addBranch(d, { device: w.device, scene: w.scene, event: eventOf(w.event) }, { when: EMPTY_WHEN, effects: [] })?.scenario ?? null, w);
    }
  };

  /** The event in the «Реакции» tab: «Добавить реакцию» and the arrows of the properties of a source (card 6.1). */
  const openEvent = (where: Selection) => {
    if (!prefs.left || prefs.scenarioFolded) setPrefs({ ...prefs, left: true, scenarioFolded: false });
    setLeftTab("reactions");
    dispatch({ type: "select", where });
  };
  openEventRef.current = openEvent;

  /** «Убрать вариант» (decision 96): without references at once, else the dialog of card 5.9. */
  const onRemoveOption = (field: string, value: string) => {
    const doc = stRef.current.history.present;
    if (referencesTo(doc, { kind: "option", field, value }).length) setOptionDel({ field, value });
    else apply("Убрать вариант", (d) => removeOption(d, field, value));
  };

  /** A new id of an operation: every reference follows it, as with a field (card 8.2). */
  const onOperationId = (operation: string, id: string): string | null => {
    const r = renameOperationId(stRef.current.history.present, operation, id);
    if (!r) return null;
    apply("Изменить идентификатор операции", () => r.scenario, { kind: "operation", operation: id });
    if (r.count > 0) toast({ tone: "info", title: `Ссылок обновлено: ${r.count}`, action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) } });
    return null;
  };

  /** «Удалить операцию»: without references at once, else the dialog of card 8.16. */
  const onDeleteOperation = (operation: string) => {
    const doc = stRef.current.history.present;
    if (referencesTo(doc, { kind: "operation", id: operation }).length) setOperationDel(operation);
    else apply("Удалить операцию", (d) => deleteOperation(d, operation), { kind: "section", section: "operations" });
  };

  /** «Удалить поле»: without references at once, else the dialog of card 5.12. */
  const onDeleteField = (field: string) => {
    const doc = stRef.current.history.present;
    if (referencesTo(doc, { kind: "field", field }).length) setFieldDel(field);
    else apply("Удалить поле", (d) => deleteField(d, field), { kind: "section", section: "fields" });
  };

  /** The chevron of a place: the scene for its entering, else the event in the «Реакции» tab. */
  const onGoPlace = (place: EventPlace) => {
    if (place.event === "enter") {
      setLeftTab("structure");
      dispatch({ type: "select", where: { kind: "scene", device: place.device, scene: place.scene } });
    } else openEvent(eventSelection(place.device, place.scene, place.event));
  };

  /** A new id of a field: every reference follows it, the window says how many it rewrote. */
  const onFieldId = (field: string, id: string): string | null => {
    const r = renameFieldId(stRef.current.history.present, field, id);
    if (!r) return null;
    apply("Изменить идентификатор поля", () => r.scenario, { kind: "field", field: id });
    if (r.count > 0) toast({ tone: "info", title: `Ссылок обновлено: ${r.count}`, action: { label: "Отменить", onClick: () => dispatch({ type: "undo" }) } });
    return null;
  };
  const onTreeMenu = (item: TreeItem, at: { x: number; y: number }) => {
    if (!item.menu) return;
    dispatch({ type: "select", where: item.sel });
    stRef.current = { ...stRef.current, selection: item.sel, group: [], vertex: null };
    const w = item.sel;
    rowFrame.current = item.frame && (w.kind === "menuPlace" || w.kind === "menuLevel")
      ? { device: w.device, scene: w.scene, menu: w.menu, level: item.frame.level, item: item.frame.item }
      : null;
    if (rowFrame.current) {
      const it = present.menus?.flatMap((m) => m.items).find((x) => x.id === rowFrame.current?.item);
      setMenu({ label: `Действия с рамкой «${it?.title ?? rowFrame.current.item}»`, at, entries: menuFrameRowMenu(rowFrame.current.item) });
    } else if (w.kind === "scene") sceneMenuAt(at);
    else rowMenuAt(w, at);
  };
  /**
   * Where a dragged row of the «Структура» tree lands (decision Э7-10): a scene among the scenes of its own device, at
   * the end of a stage or of its folder (card 3.5); a device among the devices — its priority (card 9.2).
   */
  const treeDropAt = (dragged: TreeItem, over: TreeItem, after: boolean): TreeDrop | null => {
    const a = dragged.sel;
    const b = over.sel;
    if (a.kind === "device") {
      return b.kind === "device" && !over.key.startsWith("routes|") && !dragged.key.startsWith("routes|") ? { line: over.key, after } : null;
    }
    if (a.kind !== "scene") return null;
    const stageKey = (stage: string | undefined) => (stage === undefined ? undefined : selectionKey({ kind: "stage", stage }));
    if (b.kind === "scene" && b.device === a.device) {
      const stage = sceneOf(present, b.device, b.scene)?.stage;
      return { line: over.key, after, zone: stageKey(stage) ?? selectionKey({ kind: "sceneFolder", device: b.device }) };
    }
    if (b.kind === "sceneFolder" && b.device === a.device) return { line: over.key, after: true, zone: stageKey(b.stage) ?? over.key };
    if (b.kind === "stage") return { line: over.key, after: true, zone: over.key };
    return null;
  };
  const onTreeDrop = (dragged: TreeItem, over: TreeItem, after: boolean) => {
    const a = dragged.sel;
    const b = over.sel;
    if (a.kind === "device" && b.kind === "device") {
      const list = present.variants.map((v) => v.id);
      const from = list.indexOf(a.device);
      let to = list.indexOf(b.device) + (after ? 1 : 0);
      if (from < to) to -= 1;
      apply("Изменить приоритет устройства", (d) => moveDevice(d, a.device, to), a);
      return;
    }
    if (a.kind !== "scene") return;
    let place: { stage?: string; before?: string } | null = null;
    if (b.kind === "scene" && b.device === a.device) {
      const v = present.variants.find((x) => x.id === b.device);
      const target = v?.scenes.find((x) => x.id === b.scene);
      if (!v || !target) return;
      const group = v.scenes.filter((x) => x.stage === target.stage && x.id !== a.scene);
      const i = group.findIndex((x) => x.id === b.scene);
      place = { stage: target.stage, before: after ? group[i + 1]?.id : b.scene };
    } else if (b.kind === "sceneFolder" && b.device === a.device) place = { stage: b.stage };
    else if (b.kind === "stage") place = { stage: b.stage };
    if (!place) return;
    const p = place;
    apply("Переместить сцену", (d) => placeScene(d, a.device, a.scene, p), a);
  };

  // The lines of the place mode (cards 3.10, 3.11) and the branches it mutes.
  const placeLines = useMemo((): TreeDrop[] => {
    if (!placing) return [];
    const stages = present.stages ?? [];
    if (placing.kind === "stage") {
      return stages.length ? [...stages.map((st) => ({ line: selectionKey({ kind: "stage", stage: st.id }), after: false })), { line: selectionKey({ kind: "stage", stage: stages[stages.length - 1].id }), after: true }] : [];
    }
    const v = present.variants.find((x) => x.id === placing.device);
    return scenePlaces(present, placing.device).map((pl: ScenePlace): TreeDrop => {
      if (pl.before !== undefined) return { line: selectionKey({ kind: "scene", device: placing.device, scene: pl.before }), after: false };
      const inFolder = (v?.scenes ?? []).filter((x) => x.stage === pl.stage);
      const folder: Selection = pl.stage === undefined ? { kind: "sceneFolder", device: placing.device } : { kind: "sceneFolder", device: placing.device, stage: pl.stage };
      return inFolder.length
        ? { line: selectionKey({ kind: "scene", device: placing.device, scene: inFolder[inFolder.length - 1].id }), after: true }
        : { line: `${selectionKey(folder)}|empty`, after: false };
    });
  }, [placing, present]);
  const placeMuted = (it: TreeItem): boolean => {
    if (!placing) return false;
    const w = it.sel;
    if (w.kind === "scenario") return false;
    if (placing.kind === "stage") return !(w.kind === "stage" || (w.kind === "section" && w.section === "scenes"));
    if (w.kind === "section") return w.section !== "scenes";
    if (w.kind === "stage") return false;
    if (w.kind === "sceneFolder" || w.kind === "scene") return w.device !== placing.device;
    return !("scene" in w) || ("device" in w && w.device !== placing.device);
  };
  const pickPlace = (i: number) => {
    const pl = placing;
    setPlacing(null);
    if (!pl) return;
    if (pl.kind === "stage") { insertStageAt((present.stages ?? [])[i]?.id); return; }
    const place = scenePlaces(present, pl.device)[i];
    if (!place) return;
    const doc = stRef.current.history.present;
    const r = addScene(doc, pl.device, { serial: stRef.current.sceneSerial });
    if (!r) return;
    const placed = place.before === undefined && place.stage === undefined ? r.scenario : placeScene(r.scenario, pl.device, r.created, place) ?? r.scenario;
    apply("Добавить сцену", () => placed, { kind: "scene", device: pl.device, scene: r.created });
    setView("scene");
    if (placed.variants.length > 1) setMirror({ device: pl.device, scene: r.created });
  };
  // The place mode opens the branches its lines stand in.
  useEffect(() => {
    if (!placing) return;
    setLeftTab("structure");
    if (!prefs.left || prefs.scenarioFolded) setPrefs({ ...prefs, left: true, scenarioFolded: false });
    const keys = [selectionKey({ kind: "section", section: "scenes" })];
    if (placing.kind === "scene") {
      for (const st of present.stages ?? []) keys.push(selectionKey({ kind: "stage", stage: st.id }), selectionKey({ kind: "sceneFolder", device: placing.device, stage: st.id }));
      if (!(present.stages ?? []).length) keys.push(selectionKey({ kind: "sceneFolder", device: placing.device }));
    }
    const missing = keys.filter((k) => !treeExpanded.includes(k));
    if (missing.length) onTreeExpanded([...treeExpanded, ...missing]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing]);

  const onTreeHidden = (item: TreeItem) => {
    const w = item.sel;
    const con = hiddenAction(w, item.hidden === true);
    if (con) doConsole(con);
    if (w.kind === "fieldPlace") apply(item.hidden ? "Показать" : "Скрыть", (d) => setHidden(d, w.device, w.scene, [{ kind: "field", id: w.field }], !item.hidden));
    if (w.kind === "zone") apply(item.hidden ? "Показать" : "Скрыть", (d) => setHidden(d, w.device, w.scene, [{ kind: "zone", id: w.zone }], !item.hidden));
    if (w.kind === "element") apply(item.hidden ? "Показать" : "Скрыть", (d) => setHidden(d, w.device, w.scene, [{ kind: "element", id: w.element }], !item.hidden));
  };
  const onTreeRename = (item: TreeItem, title: string) => {
    const w = item.sel;
    if (w.kind === "stage") apply("Переименовать этап", (doc) => renameStage(doc, w.stage, title));
    if (w.kind === "route" && title.trim()) apply("Переименовать маршрут", (doc) => setRouteProps(doc, w.device, w.route, { title: title.trim() }));
    if (w.kind === "scene") apply("Переименовать сцену", (doc) => renameScene(doc, w.device, w.scene, title));
    if (w.kind === "zone") apply("Переименовать зону", (doc) => setZoneProps(doc, w.device, w.scene, w.zone, { title }));
    if (w.kind === "menu" && title.trim()) apply("Переименовать меню", (doc) => setMenuDef(doc, w.menu, { title: title.trim() }));
    const con = renameAction(present, w, title);
    if (con) doConsole(con);
    if (w.kind === "element") {
      const id = title.trim();
      if (id === w.element) return;
      if (!ID_PATTERN.test(id)) { toast({ tone: "error", title: SCENE_ID_ERRORS.format }); return; }
      const r = renameElement(present, w.device, w.scene, w.element, id);
      if (!r) { toast({ tone: "error", title: "Такой идентификатор уже есть на сцене" }); return; }
      apply("Переименовать элемент", () => r, { kind: "element", device: w.device, scene: w.scene, element: id });
    }
  };
  const treeExpanded = useMemo(() => [...expanded, ...autoOpen.filter((k) => !folded.includes(k))], [expanded, autoOpen, folded]);
  // The «Реакции» tab: the scenes of the device shown, events and groups open unless folded (cards 6.1, 6.2).
  const rxRoot = useMemo<TreeItem>(() => ({
    key: "reactions-root",
    sel: { kind: "scenario" },
    label: "",
    children: variant ? reactionsTree(present, variant, (sc) => thumbOf(present, sc)) : [],
  }), [present, variant]);
  const rxAuto = useMemo(() => openByDefault(rxRoot), [rxRoot]);
  const rxExpanded = useMemo(() => [...rxOpen, ...rxAuto.filter((k) => !rxFolded.includes(k))], [rxOpen, rxAuto, rxFolded]);
  const onRxExpanded = (keys: string[]) => {
    const auto = new Set(rxAuto);
    setRxOpen(keys.filter((k) => !auto.has(k)));
    setRxFolded([...rxFolded.filter((k) => !auto.has(k)), ...rxAuto.filter((k) => !keys.includes(k))]);
  };
  const onTreeExpanded = (keys: string[]) => {
    const auto = new Set(autoOpen);
    setExpanded(keys.filter((k) => !auto.has(k)));
    setFolded([...folded.filter((k) => !auto.has(k)), ...autoOpen.filter((k) => !keys.includes(k))]);
  };

  const bodyClass = [
    "tb-simed-body",
    !prefs.left && prefs.right ? "tb-simed-body--noleft" : "",
    prefs.left && !prefs.right ? "tb-simed-body--noright" : "",
    !prefs.left && !prefs.right ? "tb-simed-body--nopanels" : "",
  ].filter(Boolean).join(" ");

  const deleting = askDelete ? present.variants.find((v) => v.id === askDelete.device)?.scenes.find((x) => x.id === askDelete.scene) : undefined;

  let center: React.ReactNode;
  let mapTools: MapTools | undefined;
  let graphTools: ConsoleTools | undefined;
  let optimum: { route: string; scenes: string[] } | null = null;
  // Only the routes the device still has: a deleted route leaves the kept choice, a new one starts shown.
  const layersOf = (d: { id: string; routes?: { id: string }[] }) => (layers[d.id] ?? []).filter((id) => d.routes?.some((r) => r.id === id));
  if (view === "map") {
    const mapDev = variant && !noScenes ? variant : undefined;
    const mapKind: MapKind = mapDev ? mapViewOf(mapDev.id).kind : "routes";
    const mapHidden = mapDev ? liveHidden(mapViewOf(mapDev.id).hidden, present) : [];
    const routeId = mapDev ? activeRouteOf(mapDev.id) : null;
    const route = routeId ? mapDev?.routes?.find((r) => r.id === routeId) ?? null : null;
    const color = route && mapDev ? routeColor((mapDev.routes ?? []).indexOf(route)) : "var(--ou-accent-default)";
    if (!mapDev) {
      center = <EmptyState title="Карта" description="На карте пока нет сцен: загрузите скриншоты — каждый станет сценой" />;
    } else if (mapScene && mapDev.scenes.some((x) => x.id === mapScene)) {
      const level = mapScene;
      const levelShown = shownRoutes(mapDev.routes ?? [], null, layersOf(mapDev));
      mapTools = {
        routes: (mapDev.routes ?? []).map((r, i) => ({ id: r.id, title: r.title, color: routeColor(i) })),
        route: routeId,
        off: layersOf(mapDev),
        onLayers: (off) => changeLayers(mapDev.id, off),
        // The level scales like the canvas (decision К9): the commands of the scale go to it through the handle of the map.
        scale: mapScale,
        onZoom: (z) => mapView.current?.zoomTo(z),
        level: { onEdit: () => { dispatch({ type: "select", where: { kind: "scene", device: mapDev.id, scene: level } }); setView("scene"); } },
        kind: mapKind,
        onKind: (k) => changeMapView(mapDev.id, { kind: k }),
      };
      center = mapKind === "transitions" ? (
        <TransitionsLevel
          scenario={present}
          device={mapDev}
          scene={level}
          onOpenScene={(sc) => { dispatch({ type: "select", where: { kind: "scene", device: mapDev.id, scene: sc } }); setMapScene(sc); }}
          onBack={() => setMapScene(null)}
          handle={mapView}
          onScale={setMapScale}
        />
      ) : (
        <SceneLevel
          scenario={present}
          device={mapDev}
          scene={level}
          route={route}
          color={color}
          others={levelShown.map((r) => ({ route: r, color: routeColor((mapDev.routes ?? []).indexOf(r)) }))}
          onAsk={(on, title, at) => askLevelRoute(mapDev.id, level, on, title, levelShown.map((r) => r.id), at)}
          selection={sel}
          onSelect={(where) => dispatch({ type: "select", where })}
          onToggle={(on) => { if (route) toggleLevelMilestone(mapDev.id, route.id, level, on); }}
          onLink={(from, to) => {
            if (!route) return;
            const d = addRouteLink(stRef.current.history.present, mapDev.id, route.id, from, to);
            if (d) apply("Стрелка порядка вех", () => d);
          }}
          onBack={() => setMapScene(null)}
          handle={mapView}
          onScale={setMapScale}
        />
      );
    } else {
      const pending: PendingLink | null = linkAsk && linkAsk.device === mapDev.id ? { from: linkAsk.from, to: linkAsk.to } : null;
      const devRoutes = mapDev.routes ?? [];
      const shownIds = shownRoutes(devRoutes, routeId, layersOf(mapDev)).map((r) => r.id);
      const best = (routesOpt.status === "done" && routesOpt.result.device === mapDev.id ? routesOpt.result : lastOpt.current[mapDev.id])?.best ?? null;
      const optHint = shownIds.length < 2 ? "Подсветить оптимум — нужно больше одного маршрута на карте"
        : !lastOpt.current[mapDev.id] && routesOpt.status !== "done" ? "Подсветить оптимум — стоимость маршрутов считается"
          : !best ? "Подсветить оптимум — ни один маршрут не доходит до цели"
            : !shownIds.includes(best.route) ? "Подсветить оптимум — маршрут-оптимум скрыт"
              : null;
      optimum = optOn && !optHint && best && mapKind === "routes" ? { route: best.route, scenes: best.scenes } : null;
      const chips = hiddenChips(mapHidden, present);
      const setHidden = (hidden: string[]) => changeMapView(mapDev.id, { hidden });
      mapTools = {
        kind: mapKind,
        onKind: (k) => changeMapView(mapDev.id, { kind: k }),
        filter: { stages: (present.stages ?? []).map((st) => ({ id: st.id, title: st.title })), hidden: mapHidden, onHidden: setHidden },
        routes: devRoutes.map((r, i) => ({ id: r.id, title: r.title, color: routeColor(i) })),
        route: routeId,
        off: layersOf(mapDev),
        onLayers: (off) => changeLayers(mapDev.id, off),
        optimum: {
          pressed: optimum !== null,
          hint: optHint,
          onToggle: () => {
            if (optimum) { setOptOn(false); return; }
            setOptOn(true);
            setMapRoute(null);
            dispatch({ type: "select", where: { kind: "section", section: "routes", device: present.variants.length > 1 ? mapDev.id : undefined } });
          },
        },
        minimap: showMinimap,
        scale: mapScale,
        onZoom: (z) => mapView.current?.zoomTo(z),
      };
      center = (
        <MapView
          minimap={showMinimap}
          drafts={draftsByScene(present, st.marks, mapDev.id)}
          ref={mapView}
          onScale={setMapScale}
          scenario={present}
          device={mapDev}
          selection={sel}
          route={routeId}
          off={layersOf(mapDev)}
          optimum={optimum}
          pending={pending}
          onSelect={(where) => dispatch({ type: "select", where })}
          onOpenScene={(scene) => {
            // The route stays selected: on the second level the properties show «Вехи в сцене» (card 10.14).
            if (mapKind === "transitions") dispatch({ type: "select", where: { kind: "scene", device: mapDev.id, scene } });
            else if (routeId) dispatch({ type: "select", where: { kind: "route", device: mapDev.id, route: routeId } });
            setMapScene(scene);
          }}
          onLink={(from, to, at) => onMapLink(mapDev.id, from, to, at)}
          onLinkDrag={(from) => setLinkDrag(from ? { device: mapDev.id, from } : null)}
          onRelink={(route, milestone, from, to, at) => askAction(mapDev.id, route, from, to, at, milestone)}
          transitions={mapKind === "transitions" ? { hidden: mapHidden } : null}
          onClearSelection={() => dispatch({ type: "select", where: { kind: "device", device: mapDev.id } })}
          above={mapKind === "transitions" && chips.length ? (
            <div className="ou-filterbar__applied tb-simed-filterstrip" aria-label="Скрыто фильтром">
              <Text variant="body-s" tone="muted">Скрыто:</Text>
              {chips.map((c) => (
                <Chip
                  key={c.key}
                  size="s"
                  removeLabel={`Снять условие: ${c.label}`}
                  onRemove={() => setHidden(toggleHidden(mapHidden, c.key))}
                  onKeyDown={(e) => { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); setHidden(toggleHidden(mapHidden, c.key)); } }}
                >
                  {c.label}
                </Chip>
              ))}
              <Button variant="ghost" size="s" className="ou-filterbar__reset" onClick={() => setHidden([])}>Сбросить</Button>
            </div>
          ) : null}
        />
      );
    }
  } else if (view === "gallery") {
    center = (
      <GalleryView
        scenario={present}
        folder={openG}
        selected={selMedia}
        selectedFolder={selFolder}
        size={gSize}
        canBack={gBack.length > 0}
        renaming={renamingMedia}
        loading={libUpload.report && !libUpload.report.over && uploadFolder.current === openG ? libUpload.report.loading : []}
        report={<UploadReport upload={libUpload} />}
        mediaUrl={(f) => f}
        onSize={setGSize}
        onBack={galleryBack}
        onUp={galleryUp}
        onOpenFolder={openFolder}
        onClose={() => setView("scene")}
        onSelect={(media) => dispatch({ type: "select", where: { kind: "media", media } })}
        onSelectFolder={(folder) => dispatch({ type: "select", where: { kind: "mediaFolder", folder } })}
        onPreview={previewMedia}
        onMenu={mediaMenuAt}
        onFolderMenu={folderMenuAt}
        onRename={renameMediaTo}
        onRenameEnd={() => setRenamingMedia(null)}
        onMove={moveMediaTo}
        onFiles={loadLibrary}
      />
    );
  } else if (graphCon) {
    const con = graphCon.id;
    graphTools = {
      view: consoleView,
      onView: (v) => {
        setConsoleView(v);
        // The graph shows the modes, the dictionary the commands: a command of the graph opens as its row, a command of
        // the dictionary lets go on the graph.
        const cur = stRef.current.selection;
        if (v === "graph" && cur?.kind === "consoleCommand") dispatch({ type: "select", where: { kind: "console", console: con } });
        if (v === "dict" && cur?.kind === "consoleScope") dispatch({ type: "select", where: { kind: "consoleCommand", console: con, command: cur.command } });
      },
      onAddCommand: () => {
        const a = consoleAction(stRef.current.history.present, "addConsoleCommand", undefined, { kind: "console", console: con });
        if (a) doConsole(a);
      },
      onAddMode: () => {
        const r = addMode(stRef.current.history.present, con);
        if (r) apply("Добавить режим", () => r.scenario, { kind: "console", console: con, mode: r.id });
      },
      onArrange: () => apply("Упорядочить граф", (d) => {
        const c = consoleOf(d, con);
        if (!c) return null;
        const places = autoLayout(c);
        return c.modes.reduce<Scenario | null>((acc, m) => (acc && (setMode(acc, con, m.id, { at: places.get(m.id) }) ?? acc)), d);
      }),
      scale: graphScale,
      onZoom: (z) => graphView.current?.zoomTo(z),
      route: conRoute?.title ?? null,
      onRoute: (at) => setMenu({
        label: "Маршрут",
        at,
        entries: [
          ...(variant?.routes ?? []).map((r): MenuEntry => ({ kind: "item", command: "consoleRoute", arg: r.id, label: r.title, checked: r.id === conRoute?.id })),
          ...((variant?.routes ?? []).length ? [{ kind: "divider" } as MenuDividerEntry] : []),
          { kind: "item", command: "consoleRoute", arg: "+", icon: "plus", label: "Новый маршрут" },
          ...(conRoute ? [{ kind: "item", command: "consoleRoute", arg: "", icon: "eye-off", label: "Скрыть маршрут" } as MenuEntry] : []),
        ],
      }),
    };
    center = consoleView === "dict" ? (
      <DictView
        key={con}
        scenario={present}
        console={graphCon}
        selected={sel?.kind === "consoleCommand" && sel.console === con ? sel.command : undefined}
        onOpen={(command) => dispatch({ type: "select", where: { kind: "consoleCommand", console: con, command } })}
        onDelete={(command) => {
          const a = consoleAction(stRef.current.history.present, "delete", undefined, { kind: "consoleCommand", console: con, command });
          if (a) doConsole(a);
        }}
      />
    ) : (
      <ConsoleGraph
        key={con}
        ref={graphView}
        scenario={present}
        console={graphCon}
        selection={sel}
        onSelect={(where) => dispatch({ type: "select", where })}
        onMove={(mode, at) => apply("Переместить режим", (d) => setMode(d, con, mode, { at }), { kind: "console", console: con, mode })}
        onAddMode={(at) => {
          const r = addMode(stRef.current.history.present, con, at);
          if (r) apply("Добавить режим", () => r.scenario, { kind: "console", console: con, mode: r.id });
        }}
        onLink={(from, to, at) => {
          setGraphLink({ console: con, from, to });
          const fromT = graphCon.modes.find((m) => m.id === from)?.title ?? from;
          const toT = graphCon.modes.find((m) => m.id === to)?.title ?? to;
          setMenu({ label: "Команда перехода", head: { title: "Команда перехода", meta: `${fromT} → ${toT}` }, at, entries: modeCommandItems(present, con, from, "consoleLink", false) });
        }}
        pending={graphLink && graphLink.console === con ? { from: graphLink.from, to: graphLink.to } : null}
        route={conRoute ? {
          title: conRoute.title, numbers: routeNumbers(conRoute, con), onToggle: toggleConRoute, onOpen: openConMs,
          ...(openMs ? { open: routeKey(openMs.on.mode, openMs.on.command) } : {}),
        } : undefined}
        lit={sel?.kind === "field" && isAttribute(present, sel.field) ? { field: sel.field, title: present.fields?.find((f) => f.id === sel.field)?.title ?? sel.field } : undefined}
        onScale={setGraphScale}
      />
    );
  } else if (sel?.kind === "sceneFolder" && variant && !variant.scenes.some((x) => x.stage === sel.stage) && (present.stages ?? []).length > 0) {
    // An empty device folder of a stage (card 9.4): its own screenshots become its scenes (decision Э7-6).
    center = <FolderUploader upload={upload} stage={present.stages?.find((x) => x.id === sel.stage)?.title} device={variant.title} size={shotText(variant)} />;
  } else if (noScenes) {
    center = variant && present.variants.length > 1
      ? <FolderUploader upload={upload} device={variant.title} size={shotText(variant)} />
      : (
        <div className="ou-formgroup ou-formgroup--one" style={{ gridTemplateColumns: "minmax(0,1fr)" }}>
          <StartUploader upload={upload} onRecording={startRecording} />
          <RecordingStartCard
            entry={recEntry} info={recorder} system={system} onRecorder={() => setRecorderOpen(true)}
          />
        </div>
      );
  } else if (device && shownScene) {
    center = (
      <SceneCanvas
        ref={canvas}
        note={canvasNote?.text}
        scrollView={scrollView}
        onScrollView={setScrollView}
        shown={shown}
        present={present}
        device={device}
        sceneId={shownScene}
        selection={{ ...canvasSelection(sel?.kind === "event" ? [sourceSelection(sel.device, sel.scene, eventOf(sel.event))] : objs, device, shownScene), option: fieldOption }}
        vertex={st.vertex}
        tool={tool}
        showZones={showZones}
        showFields={showFields}
        drafts={canvasDrafts(present, st.marks, device, shownScene)}
        menuView={menuViewOf(sel, shownScene)}
        menuPick={menuPick && menuPick.scene === shownScene ? menuPick : null}
        onMenuFrame={(item, frame) => {
          const mp = menuPick;
          if (mp) apply(frame ? "Рамка пункта" : "Убрать рамку", (d) => setItemFrame(d, mp.device, mp.scene, mp.menu, mp.level, item, frame));
        }}
        onMenuPick={(item, edit) => setMenuPick((mp) => (mp ? { ...mp, item, edit } : mp))}
        onMenuDone={() => setMenuPick(null)}
        onMenuStartPick={startMenuPick}
        showOrder={showOrder || (sel?.kind === "focusOrder" && sel.scene === shownScene)}
        focused={showFocus ? focusedTarget : null}
        showExits={showExits}
        onOpenScene={(sc) => { if (variant) dispatch({ type: "select", where: { kind: "scene", device: variant.id, scene: sc } }); }}
        exitEdit={{
          selection: sel,
          // The layer itself leaves the port off a source that takes no link: a zone that copies text, a field place
          // the participant does not commit (decision К4).
          port: objs.length === 1 && sel?.kind === "zone" && sel.scene === shownScene ? { zone: sel.zone }
            : objs.length === 1 && sel?.kind === "fieldPlace" && sel.scene === shownScene ? { field: sel.field }
            : sel?.kind === "key" && sel.scene === shownScene ? { key: sel.key } : null,
          onSelect: (w) => dispatch({ type: "select", where: w }),
          apply: (label, run, select) => apply(label, run, select),
        }}
        onOption={setFieldOption}
        onFieldFrame={(frame) => openFieldPick({ device, scene: shownScene, frame })}
        pendingFrame={pendingPlace && pendingPlace.device === device && pendingPlace.scene === shownScene ? pendingPlace.frame : null}
        dispatch={dispatch}
        onToolDone={() => setTool("select")}
        onScale={setScale}
        onContextMenu={canvasMenu}
        onRemoveVertex={() => { removeSelectedVertex(); }}
        status={menu?.status ?? (keyRec ? { kind: "keyRecord" } : consoleScenes)}
        pipette={!!pipette}
        onPick={(color) => { const pp = pipette; setPipette(null); pp?.take(color); }}
        vertexMin={vertexMin}
        onDropMedia={(media, at) => {
          const r = addElement(stRef.current.history.present, device, shownScene, media, at);
          if (r) apply("Добавить элемент", () => r.scenario, selectionOf(device, shownScene, r.created[0]));
        }}
        onDropRecording={recEntry.drop}
        onDropFiles={(files, at, element) => {
          const file = files.find((f) => f.type.startsWith("image/")) ?? files[0];
          if (!file) return;
          // Several files: the first image is taken, and the author is told (card 4.20).
          if (files.length > 1) toast({ tone: "info", title: "Взят первый файл", description: `«${file.name}»` });
          if (element) void replaceByFile({ device, scene: shownScene, element }, file);
          else void insertFile({ device, scene: shownScene, at }, file);
        }}
      />
    );
  }

  // The window «Вырезать фрагмент» (plan Э9): gone with its source, it closes.
  const fragSource = fragment ? fragmentSource(present, fragment) : null;
  const fragOption = fragment?.kind === "mark"
    ? present.fields?.find((f) => f.id === fragment.field)?.options?.find((o) => o.value === fragment.option)?.label
    : undefined;
  const fragmentView = fragment && fragSource ? (
    <FragmentDialog
      key={JSON.stringify(fragment)}
      scenario={present}
      source={fragSource}
      folderTitle={folderOf(present, fragSource.folder)?.title ?? ROOT_TITLE}
      optionLabel={fragOption}
      mediaUrl={(f) => f}
      onCreate={(r) => createFragment(fragment, r)}
      onClose={() => setFragment(null)}
    />
  ) : null;

  return (
    <div className="tb-simed-window">
      <Menubar ref={menubar} menus={menus} onCommand={run} />
      <Toolbar
        save={status}
        darkTheme={theme === "dark"}
        canUndo={st.history.past.length > 0}
        canRedo={st.history.future.length > 0}
        undoLabel={undoLabel(st.history)}
        redoLabel={redoLabel(st.history)}
        canDelete={selScene !== null || !!objects || sel?.kind === "key" || sel?.kind === "operation" || sel?.kind === "goalCheck" || sel?.kind === "menu" || sel?.kind === "menuPlace" || sel?.kind === "menuLevel" || sel?.kind === "route" || sel?.kind === "milestone" || sel?.kind === "exit" || (sel?.kind === "device" && present.variants.length > 1) || sel?.kind === "consoleScope" || (sel?.kind === "console" && sel.mode !== undefined && (consoleOf(present, sel.console)?.modes.length ?? 0) > 1)}
        canCut={!!objects}
        canPaste={canPaste}
        tool={tool}
        showZones={showZones}
        showFields={showFields}
        showOrder={showOrder}
        showFocus={showFocus}
        showExits={showExits}
        scale={scale}
        onZoom={(z) => canvas.current?.zoomTo(z)}
        view={view}
        sceneOpen={sceneOpen}
        errors={errors}
        warnings={warnings}
        checksOpen={prefs.checks}
        devices={present.variants.map((v) => ({ id: v.id, title: v.title, scenes: v.scenes.length, size: `${v.screen.w} × ${v.screen.h}` }))}
        runDevice={runDevice}
        onRunDevice={setRunDev}
        leftPanel={prefs.left}
        rightPanel={prefs.right}
        runHint={runHint}
        map={mapTools}
        console={graphTools}
        consolePlace={sceneOpen && sel?.kind === "consolePlace"}
        onCommand={run}
      />
      {opened.readError && (
        <div className="tb-simed-banner">
          <div className="ou-banner ou-banner--error">
            <span className="ou-banner__ico"><Icon16 name="circle-x" /></span>
            <div className="ou-banner__body">
              <div className="ou-banner__title">{opened.readError}</div>
              <div className="ou-banner__desc">Сохранённый сценарий прочитать нельзя. Загрузите сценарий из файла или соберите его заново.</div>
            </div>
          </div>
        </div>
      )}
      <RestoreBanner save={save} />
      <div className={bodyClass} style={{ ["--tb-left-w" as string]: `${leftW}px`, ["--tb-right-w" as string]: `${rightW}px` }}>
        {prefs.left && (
          <div className="tb-simed-splitter tb-simed-splitter--left" role="separator" aria-orientation="vertical" aria-label="Ширина левой панели" tabIndex={0} onPointerDown={dragSplitter("left")} />
        )}
        {prefs.right && (
          <div className="tb-simed-splitter tb-simed-splitter--right" role="separator" aria-orientation="vertical" aria-label="Ширина панели свойств" tabIndex={0} onPointerDown={dragSplitter("right")} />
        )}
        {prefs.left && (
          <LeftPanel
              scenario={present}
              mediaUrl={(f) => f}
              prefs={shownPrefs}
              onTogglePart={(part) => setPrefs(togglePart(shownPrefs, part))}
              onOpenGallery={() => setView("gallery")}
              selected={selMedia ? { kind: "media", id: selMedia } : selFolder ? { kind: "folder", id: selFolder } : null}
              loading={libUpload.report && !libUpload.report.over ? { folder: uploadFolder.current, files: libUpload.report.loading } : undefined}
              renamingFolder={renamingFolder}
              onSelectMedia={(media) => dispatch({ type: "select", where: { kind: "media", media } })}
              onSelectFolder={(folder) => dispatch({ type: "select", where: { kind: "mediaFolder", folder } })}
              onOpenFolder={(folder) => openFolder(folder)}
              onFolderMenu={folderMenuAt}
              onOpenMedia={showInGallery}
              onNewFolder={() => { const id = newFolder(targetFolder()); if (id) setRenamingFolder(id); }}
              onUpload={() => libraryInput.current?.click()}
              onMoveMedia={moveMediaTo}
              onFiles={loadLibrary}
              onRenameFolder={renameFolderTo}
              onRenameFolderEnd={() => setRenamingFolder(null)}
              link={{ ...linked, onLink: () => { void linked.link(); }, onResume: () => { void linked.resume(); }, onFinish: linked.finish }}
              imagesHeight={imagesH === null ? undefined : `${imagesH}px`}
              onImagesSplitter={dragImagesSplitter}
              tab={leftTab}
              onTab={setLeftTab}
              reactions={(
                // The tab lists the scenes of the current device only: its caption says which (card 6.1).
                <div className="ou-stack ou-stack--gap-1">
                  {variant && (
                    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                      <span className="ou-tree__ico"><Icon name="monitor" size={16} /></span>
                      <Text variant="body-s" weight="semibold">{variant.title}</Text>
                      <Text variant="caption" tone="muted">{`${variant.screen.w} × ${variant.screen.h}`}</Text>
                    </div>
                  )}
                  <ScenarioTree
                    root={rxRoot}
                    hideRoot
                    ariaLabel="Реакции сценария"
                    selection={sel}
                    expanded={rxExpanded}
                    onExpandedChange={onRxExpanded}
                    onSelect={(where) => dispatch({ type: "select", where })}
                    onAdd={onTreeAdd}
                    onRowMenu={onTreeMenu}
                    renaming={null}
                    onRename={() => undefined}
                    onRenameEnd={() => undefined}
                    mediaUrl={(f) => f}
                  />
                </div>
              )}
              structure={(
                // A pass recording dropped on the tree imports as on the canvas (card 19.3).
                <div
                  style={{ display: "contents" }}
                  onDragOver={(e) => {
                    if (!draggingFiles(e) || imagesOnly(e.dataTransfer.items)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                  }}
                  onDrop={(e) => {
                    const files = Array.from(e.dataTransfer.files);
                    if (!files.length || files.every((f) => f.type.startsWith("image/"))) return;
                    e.preventDefault();
                    recEntry.drop(files);
                  }}
                >
                <ScenarioTree
                  root={root}
                  selection={sel}
                  expanded={treeExpanded}
                  onExpandedChange={onTreeExpanded}
                  onSelect={(where) => dispatch({ type: "select", where })}
                  onAdd={onTreeAdd}
                  onRowMenu={onTreeMenu}
                  renaming={renaming}
                  onRename={onTreeRename}
                  onToggleHidden={onTreeHidden}
                  onRenameEnd={() => setRenaming(null)}
                  mediaUrl={(f) => f}
                  placing={placing && placeLines.length ? {
                    hint: placing.kind === "stage" ? "Выберите место для нового этапа · Esc — отмена" : "Выберите место для новой сцены · Esc — отмена",
                    lines: placeLines,
                    index: Math.min(placing.index, placeLines.length - 1),
                    muted: placeMuted,
                    onIndex: (index) => setPlacing({ ...placing, index }),
                    onPick: pickPlace,
                    onCancel: () => setPlacing(null),
                  } : null}
                  dropAt={treeDropAt}
                  onDropRow={onTreeDrop}
                  canDropMedia={(item) => item.sel.kind === "scene" || item.sel.kind === "element"}
                  onDropMedia={(item, media) => {
                    const w = item.sel;
                    // On an element row the image replaces the element's own (its screenshot row included).
                    if (w.kind === "element") { replaceByMedia({ device: w.device, scene: w.scene, element: w.element }, media); return; }
                    if (w.kind !== "scene") return;
                    const r = sceneFromMedia(stRef.current.history.present, w.device, w.scene, media, stRef.current.sceneSerial);
                    if (r) apply("Добавить сцену", () => r.scenario, { kind: "scene", device: w.device, scene: r.created });
                  }}
                />
                </div>
              )}
            />
        )}
        <section className="tb-simed-center">
          <UploadReport upload={upload} />
          {recReport && view === "scene" && (
            <ImportReportBanner report={recReport} onClose={() => setRecReport(null)} />
          )}
          {center}
        </section>
        {prefs.right && (
          <aside className="tb-simed-right">
            {graphCon && conRoute && variant && openMs ? (
              <ConsoleMilestonePanel
                scenario={present}
                console={graphCon}
                device={variant.id}
                route={conRoute}
                milestone={openMs.id}
                apply={(label, run, merge) => (merge ? dispatch({ type: "apply", label, run, merge }) : apply(label, run))}
                onBack={() => setConMs(null)}
                onToggle={toggleConRoute}
                onSelect={(where) => { setConMs(null); setGraphRoute(null); dispatch({ type: "select", where }); }}
              />
            ) : graphCon && conRoute && variant ? (
              <ConsoleRoutePanel
                scenario={present}
                console={graphCon}
                device={variant.id}
                route={conRoute}
                apply={(label, run) => apply(label, run)}
                onToggle={toggleConRoute}
                onSelect={(where) => { setGraphRoute(null); dispatch({ type: "select", where }); }}
                onOpen={setConMs}
              />
            ) : (
            <Inspector
              scenario={present}
              draft={pipette || linkSel ? null : draftNote(present, st.marks, sel)}
              onConfirmDraft={(m) => dispatch({ type: "marks", marks: confirmMark(stRef.current.marks, m) })}
              selection={pipette ? pipette.sel : linkSel ?? sel}
              routeHint={linkSel ? linkHint : null}
              onOpenSceneExits={(dev, sc) => { dispatch({ type: "select", where: { kind: "scene", device: dev, scene: sc } }); setMapScene(null); setShowExits(true); setView("scene"); }}
              level={view === "map" && mapScene && variant && mapViewOf(variant.id).kind === "routes" ? { device: variant.id, scene: mapScene, shown: shownRoutes(variant.routes ?? [], null, layersOf(variant)).map((r) => r.id) } : null}
              pipette={pipetteHost}
              onRenameScene={(d, x, title) => apply("Переименовать сцену", (doc) => renameScene(doc, d, x, title))}
              onMakeStart={(d, x) => apply("Сделать сцену стартовой", (doc) => setStartScene(doc, d, x))}
              onMakeFinale={(d, x) => apply("Сделать сцену финальной", (doc) => makeFinale(doc, d, x))}
              onOpenRouteScene={(_d, x) => { setMapScene(x); setView("map"); }}
              onRecordRoute={(d, r) => { if (!recordHintOf(d)) setRecording({ device: d, route: r }); }}
              recordHint={recordHintOf}
              onMenu={inspectorMenuAt}
              onSceneId={onSceneId}
              vertex={st.vertex}
              apply={apply}
              applyMerged={(label, run, merge) => dispatch({ type: "apply", label, run, merge })}
              onFieldKind={(field, kind) => dispatch({ type: "fieldKind", field, kind })}
              onFieldId={onFieldId}
              onRemoveOption={onRemoveOption}
              onSelect={(where) => dispatch({ type: "select", where })}
              onGoSource={(where) => { setLeftTab("structure"); dispatch({ type: "select", where }); }}
              onOpenEvent={openEvent}
              onReplace={(at) => setMenu({ label: "Заменить изображение", at, entries: replaceItem().children ?? [] })}
              image={imageActions}
              fieldOption={fieldOption}
              onFieldOption={setFieldOption}
              onPickListImage={() => { if (sel?.kind === "fieldPlace") setListPick({ device: sel.device, scene: sel.scene, field: sel.field }); }}
              onSampleLook={() => { if (sel?.kind === "fieldPlace") void sampleLook(sel.device, sel.scene, sel.field, false); }}
              onFitMarks={() => { if (sel?.kind === "fieldPlace") void fitMarksOf(sel.device, sel.scene, sel.field, false); }}
              onFragment={setFragment}
              onStitch={(device, scene, element) => setStitching({ device, scene, element, wantShot: false })}
              onPickMark={(state) => { if (sel?.kind === "fieldPlace") setMarkPick({ device: sel.device, scene: sel.scene, field: sel.field, state }); }}
              pendingPlace={pendingPlace}
              onPickPending={placePending}
              onPendingFrame={(frame) => setPendingPlace((pp) => (pp ? { ...pp, frame } : pp))}
              newKey={keyRec && keyRec.key === null ? keyRec : null}
              onNewKey={(keys) => {
                const kr = keyRec;
                setKeyRec(null);
                if (!kr) return;
                const r = addKey(stRef.current.history.present, kr.device, kr.scene, keys);
                if (r) apply("Добавить сочетание клавиш", () => r.scenario, { kind: "key", device: kr.device, scene: kr.scene, key: r.id });
              }}
              onCancelNewKey={() => setKeyRec(null)}
              onOperationId={onOperationId}
              onDeleteOperation={onDeleteOperation}
              freshOperation={freshOperation}
              onGoPlace={onGoPlace}
              lookFonts={sel?.kind === "look" ? lookFonts : 0}
              costsOpen={sel?.kind === "scenario" ? costsOpen : 0}
              onGoCosts={() => { setCostsOpen((n) => n + 1); setLeftTab("structure"); dispatch({ type: "select", where: { kind: "scenario" } }); }}
              menuPick={menuPick}
              onMenuPickRow={(item, edit) => setMenuPick((mp) => (mp ? { ...mp, item, edit } : mp))}
              onMenuPickRemove={(item) => {
                const mp = menuPick;
                if (mp) apply("Убрать рамку", (d) => setItemFrame(d, mp.device, mp.scene, mp.menu, mp.level, item, null));
              }}
              onMenuPickDone={() => setMenuPick(null)}
              onAddConsoleSub={(id, command) => { const a = consoleAction(stRef.current.history.present, "addSubcommand", undefined, { kind: "consoleCommand", console: id, command }); if (a) doConsole(a); }}
              onAddConsoleCommand={(id) => { const a = consoleAction(stRef.current.history.present, "addConsoleCommand", undefined, { kind: "console", console: id }); if (a) doConsole(a); }}
              onOpenConsoleGraph={(id) => { setGraph(id); setView("scene"); }}
              onConsoleAddScope={(id, command, at) => setMenu({
                label: "Добавить область действия", head: { title: "Область действия" }, at,
                entries: scopeModeItems(stRef.current.history.present, id, command),
              })}
              onModeAddHere={(id, mode, at) => setMenu({
                label: "Добавить команду на месте", head: { title: "Команда на месте" }, at,
                entries: modeCommandItems(stRef.current.history.present, id, mode, "consoleAddHere"),
              })}
              onModeAddOut={(id, mode, at) => {
                graphOut.current = { console: id, from: mode, at };
                setMenu({ label: "Команда перехода", head: { title: "Команда перехода" }, at, entries: modeCommandItems(stRef.current.history.present, id, mode, "consoleOutCmd", false) });
              }}
              onMenuPick={startMenuPick}
              onMenuImage={(level) => { if (sel?.kind === "menuPlace" || sel?.kind === "menuLevel") setLevelPick({ device: sel.device, scene: sel.scene, menu: sel.menu, level }); }}
              onMenuAddObject={(at) => {
                if (sel?.kind !== "menuPlace") return;
                const sc = sceneOf(present, sel.device, sel.scene);
                const place = sc && menuPlaceOf(sc, sel.menu);
                if (sc && place) setMenu({ label: "Добавить объект", at, entries: contextObjectItems(sc, place) });
              }}
              onMenuAddRow={(at) => {
                if (sel?.kind !== "menuPlace") return;
                const sc = sceneOf(present, sel.device, sel.scene);
                const place = sc && menuPlaceOf(sc, sel.menu);
                if (sc && place) setMenu({ label: "Переопределить у строки", at, entries: contextRowItems(present, sc, place) });
              }}
              onFocusAddMenu={(at, items) => setMenu({
                label: "Добавить в обход",
                at,
                entries: items.map((i) => ({ kind: "item", command: "addToFocus", arg: i.target, label: i.title, meta: i.kind === "zone" ? "зона" : "поле" })),
              })}
              onPickFocus={() => { if (sel?.kind === "zone") setFocusPick({ device: sel.device, scene: sel.scene, zone: sel.zone }); }}
              scrollView={scrollView}
              onUploadShots={() => shotsInput.current?.click()}
              onCopyFromDevice={(to, stage) => setDeviceCopy({ to, stage })}
              routesOptimum={routesOpt}
              optimum={routesOpt.status === "done" ? routesOpt.result.best?.cost ?? null : null}
              onNewRoute={newRoute}
              routeErrors={routeErrors}
              onReplaceShot={(dev, sc) => {
                const shot = sceneOf(present, dev, sc)?.elements?.find((e) => e.id === "bg");
                if (shot) pickFile({ kind: "replace", t: { device: dev, scene: sc, element: shot.id } });
              }}
              onPreset={(device, key) => {
                const change = presetChange(stRef.current.history.present, device, key);
                if (!change) return;
                if (change.scenes > 0) setPresetAsk({ device, key, change });
                else apply("Сменить предустановку", (d) => setDevicePreset(d, device, key));
              }}
              recordingKey={!!keyRec && sel?.kind === "key" && keyRec.key === sel.key && keyRec.scene === sel.scene && keyRec.device === sel.device}
              onRecordingKey={(on) => setKeyRec(on && sel?.kind === "key" ? { device: sel.device, scene: sel.scene, key: sel.key } : null)}
            />
            )}
          </aside>
        )}
      </div>
      <Dock
        errors={errors}
        warnings={warnings}
        save={status}
        summary={scenarioSummary(scenarioHasGoal(present), variant?.title ?? "", variant?.scenes.length ?? 0)}
        checks={prefs.checks ? <ProblemsList scenario={present} issues={issues} current={problem} onGo={(_w, i) => goProblem(i)} /> : null}
        onOpenChecks={() => setPrefs({ ...prefs, checks: true })}
        onCloseChecks={() => setPrefs({ ...prefs, checks: false })}
      />

      {deviceStart && present.variants.some((v) => v.id === deviceStart) && (
        <DeviceStartDialog
          title={present.variants.find((v) => v.id === deviceStart)!.title}
          onEmpty={() => setDeviceStart(null)}
          onCopy={() => { setDeviceCopy({ to: deviceStart }); setDeviceStart(null); }}
        />
      )}
      {deviceCopy && present.variants.some((v) => v.id === deviceCopy.to) && present.variants.some((v) => v.id !== deviceCopy.to && v.scenes.length > 0) && (
        <DeviceCopyDialog
          scenario={present}
          to={deviceCopy.to}
          stage={deviceCopy.stage}
          onClose={() => setDeviceCopy(null)}
          onCopy={(plan) => {
            setDeviceCopy(null);
            const r = copyFromDevice(stRef.current.history.present, plan);
            if (!r) return;
            apply("Скопировать из устройства", () => r.scenario, { kind: "scene", device: plan.to, scene: r.scenes[0] });
            setView("scene");
          }}
        />
      )}
      {pasteAsk && (() => {
        const from = present.variants.find((v) => v.id === pasteAsk.from);
        const to = present.variants.find((v) => v.id === pasteAsk.to);
        if (!from || !to) return null;
        const done = (layout: LayoutMode) => { setPasteAsk(null); placeCopies(pasteAsk.from, pasteAsk.scenes, pasteAsk.cut, pasteAsk.to, pasteAsk.place, layout); };
        return pasteAsk.step === "recalc" ? (
          <PasteRecalcDialog
            count={pasteAsk.scenes.length}
            from={from}
            to={to}
            onRecalc={() => done("recalc")}
            onKeep={() => setPasteAsk({ ...pasteAsk, step: "clear" })}
            onClose={() => setPasteAsk(null)}
          />
        ) : (
          <PasteClearDialog
            count={pasteAsk.scenes.length}
            to={to}
            layout={layoutCount(from.scenes.filter((x) => pasteAsk.scenes.includes(x.id)))}
            onClear={() => done("clear")}
            onKeep={() => done("keep")}
            onClose={() => setPasteAsk(null)}
          />
        );
      })()}
      {mirror && (() => {
        const v = present.variants.find((x) => x.id === mirror.device);
        const sc = v?.scenes.find((x) => x.id === mirror.scene);
        const others = present.variants.filter((x) => x.id !== mirror.device);
        if (!v || !sc || !others.length) return null;
        return (
          <MirrorDialog
            scene={sc.title ?? sc.id}
            stage={present.stages?.find((x) => x.id === sc.stage)?.title}
            from={v.title}
            to={others.map((x) => x.title)}
            onClose={() => setMirror(null)}
            onCreate={() => {
              const m = mirror;
              setMirror(null);
              // The new scene is empty: nothing to recalculate, so «Создать» copies it as it is (card 9.7).
              apply("Создать такую же сцену", (d) => others.reduce<typeof d | null>((acc, o) => (acc ? copyScenesTo(acc, m.device, [m.scene], o.id, "keep")?.scenario ?? acc : acc), d), { kind: "scene", device: m.device, scene: m.scene });
            }}
          />
        );
      })()}
      <input
        ref={shotsInput}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        hidden
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void upload.load(files); }}
      />
      {menu && <PopupMenu label={menu.label} heading={menu.heading} head={menu.head} entries={menu.entries} at={menu.at} onCommand={run} onClose={closeMenu} onCancel={menu.onCancel} />}

      <ModalDialog
        open={askConsole !== null}
        onClose={() => setAskConsole(null)}
        size="m"
        icon={<Icon16 name="trash-2" size={20} />}
        iconTone="danger"
        title={askConsole?.title ?? ""}
        description={askConsole?.text}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setAskConsole(null)}>Отмена</Button>
            <Button
              variant="destructive"
              leadingIcon={<Icon16 name="trash-2" />}
              onClick={() => {
                const a = askConsole;
                setAskConsole(null);
                if (a) apply(a.label, a.run, a.select);
              }}
            >
              {askConsole?.confirm ?? "Удалить"}
            </Button>
          </>
        )}
      />
      <ModalDialog
        open={askDelete !== null}
        onClose={() => setAskDelete(null)}
        size="m"
        icon={<Icon16 name="trash-2" size={20} />}
        iconTone="danger"
        title="Удалить сцену?"
        description={deleting ? `«${deleting.title ?? deleting.id}»` : undefined}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setAskDelete(null)}>Отмена</Button>
            <Button
              variant="destructive"
              leadingIcon={<Icon16 name="trash-2" />}
              onClick={() => {
                const target = askDelete;
                setAskDelete(null);
                if (target) apply("Удалить сцену", (doc) => deleteScene(doc, target.device, target.scene));
              }}
            >
              Удалить
            </Button>
          </>
        )}
      />
      <ModalDialog
        open={askElement !== null}
        onClose={() => setAskElement(null)}
        size="m"
        icon={<Icon16 name="trash-2" size={20} />}
        iconTone="warning"
        title={askElement ? `Удалить элемент «${askElement.element}»?` : ""}
        description={askElement?.text}
        footer={(
          <>
            <Button variant="secondary" onClick={() => setAskElement(null)}>Отмена</Button>
            <Button
              variant="destructive"
              leadingIcon={<Icon16 name="trash-2" />}
              autoFocus
              onClick={() => {
                const t = askElement;
                setAskElement(null);
                if (t) apply("Удалить", (doc) => deleteObjects(doc, t.device, t.scene, [{ kind: "element", id: t.element }]), { kind: "scene", device: t.device, scene: t.scene });
              }}
            >
              Удалить
            </Button>
          </>
        )}
      />
      {preview && (
        <PreviewModal
          items={preview.ids.map((id) => present.media.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m)}
          index={preview.index}
          folder={folderOf(present, present.media.find((m) => m.id === preview.ids[preview.index])?.folder)?.title ?? ROOT_TITLE}
          mediaUrl={(f) => f}
          onIndex={(index) => {
            setPreview({ ...preview, index });
            const id = preview.ids[index];
            if (id) dispatch({ type: "select", where: { kind: "media", media: id } });
          }}
          onClose={() => setPreview(null)}
        />
      )}
      {moving && present.media.some((m) => m.id === moving) && (
        <MoveDialog
          scenario={present}
          media={present.media.find((m) => m.id === moving)!}
          onNewFolder={(parent) => newFolder(parent, false)}
          onRenameFolder={renameFolderTo}
          onMove={(folder) => {
            const id = moving;
            setMoving(null);
            moveMediaTo(id, folder);
            openFolder(folder);
            dispatch({ type: "select", where: { kind: "media", media: id } });
          }}
          onClose={() => setMoving(null)}
        />
      )}
      {newField && (
        <FieldNewDialog
          scenario={present}
          kind={newField}
          sceneTitle={pendingPlace ? sceneOf(present, pendingPlace.device, pendingPlace.scene)?.title ?? pendingPlace.scene : undefined}
          onClose={() => setNewField(null)}
          onCreate={(title, fill) => {
            const init = { title, kind: newField, fill: newField === "text" ? fill : undefined };
            setNewField(null);
            const pp = pendingPlace;
            if (pp) {
              // «Новое поле ▸» of the field pick: the field and its place on the scene are one edit (card 5.10).
              const r = addFieldWithPlace(stRef.current.history.present, init, pp.device, pp.scene, pp.frame);
              setPendingPlace(null);
              setTool("select");
              if (r) {
                apply("Добавить поле", () => r.scenario, { kind: "fieldPlace", device: pp.device, scene: pp.scene, field: r.id });
                void sampleLook(pp.device, pp.scene, r.id, true, r.scenario);
                void fitMarksOf(pp.device, pp.scene, r.id, true, r.scenario);
              }
              return;
            }
            const r = addField(stRef.current.history.present, init);
            if (r) apply("Добавить поле", () => r.scenario, { kind: "field", field: r.id });
          }}
        />
      )}
      {fragmentView}
      {markPick && (
        <PickDialog
          scenario={present}
          title={markPick.state === "checked" ? "Изображение отмеченного" : "Изображение неотмеченного"}
          description={`Поле «${present.fields?.find((f) => f.id === markPick.field)?.title ?? markPick.field}»`}
          current={sceneOf(present, markPick.device, markPick.scene)?.fields?.find((x) => x.field === markPick.field)?.marks?.[markPick.state]}
          action="Выбрать"
          actionIcon="image"
          mediaUrl={(f) => f}
          onPick={(media) => {
            const t = markPick;
            setMarkPick(null);
            apply("Изображение отметки", (d) => setMarkImage(d, t.device, t.scene, t.field, t.state, media));
          }}
          onClose={() => setMarkPick(null)}
        />
      )}
      {listPick && (
        <PickDialog
          scenario={present}
          title="Изображение раскрытого списка"
          description={`Поле «${present.fields?.find((f) => f.id === listPick.field)?.title ?? listPick.field}»`}
          action="Выбрать"
          actionIcon="image"
          mediaUrl={(f) => f}
          onPick={(media) => {
            const t = listPick;
            setListPick(null);
            apply("Изображение списка", (d) => setListImage(d, t.device, t.scene, t.field, media));
          }}
          onClose={() => setListPick(null)}
        />
      )}
      {levelPick && (
        <PickDialog
          scenario={present}
          title="Картинка уровня меню"
          description={present.menus?.find((m) => m.id === (levelMenu(present, levelPick.menu, levelPick.level) ?? levelPick.menu))?.title ?? levelPick.menu}
          action="Выбрать"
          actionIcon="image"
          mediaUrl={(f) => f}
          onPick={(media) => {
            const t = levelPick;
            setLevelPick(null);
            const sc = sceneOf(present, t.device, t.scene);
            const place = sc?.menus?.find((x) => x.menu === t.menu);
            const exists = place?.levels?.some((l) => l.item === t.level);
            // A new level opens under the frame of its item, as the player opens it; a context menu at the sample point.
            const opener = place?.items?.find((x) => x.item === t.level);
            const at = exists ? {} : opener ? { x: opener.x, y: opener.y + opener.h } : { x: 800, y: 450 };
            apply(exists ? "Заменить картинку уровня" : "Добавить уровень меню", (d) => setLevel(d, t.device, t.scene, t.menu, t.level, { media, ...at }),
              t.level === t.menu ? undefined : { kind: "menuLevel", device: t.device, scene: t.scene, menu: t.menu, level: t.level });
          }}
          onClose={() => setLevelPick(null)}
        />
      )}
      {focusPick && (
        <PickDialog
          scenario={present}
          title="Вид в фокусе"
          description={`Зона «${sceneOf(present, focusPick.device, focusPick.scene)?.zones?.find((z) => z.id === focusPick.zone)?.title ?? focusPick.zone}»`}
          action="Выбрать"
          actionIcon="image"
          mediaUrl={(f) => f}
          onPick={(media) => {
            const t = focusPick;
            setFocusPick(null);
            apply("Вид в фокусе", (d) => setZoneProps(d, t.device, t.scene, t.zone, { focusMedia: media }));
          }}
          onClose={() => setFocusPick(null)}
        />
      )}
      {optionDel && (() => {
        const f = present.fields?.find((x) => x.id === optionDel.field);
        const o = f?.options?.find((x) => x.value === optionDel.value);
        if (!f || !o) return null;
        const refs = referencesTo(present, { kind: "option", field: f.id, value: o.value });
        return (
          <ReferencesDialog
            title={`Удалить вариант «${o.label}»?`}
            description={referencesLead("вариант", refs.length)}
            lines={referenceLines(present, refs)}
            onClose={() => setOptionDel(null)}
            onDelete={() => {
              setOptionDel(null);
              apply("Убрать вариант", (d) => removeOption(d, f.id, o.value));
            }}
          />
        );
      })()}
      {fieldDel && (() => {
        const f = present.fields?.find((x) => x.id === fieldDel);
        if (!f) return null;
        const refs = referencesTo(present, { kind: "field", field: f.id });
        return (
          <ReferencesDialog
            title={`Удалить поле «${f.title ?? f.id}»?`}
            description={referencesLead("поле", refs.length)}
            lines={referenceLines(present, refs, "field")}
            onClose={() => setFieldDel(null)}
            onDelete={() => {
              setFieldDel(null);
              apply("Удалить поле", (d) => deleteField(d, f.id), { kind: "section", section: "fields" });
            }}
          />
        );
      })()}
      {presetAsk && (
        <PresetDialog
          preset={presetAsk.key}
          change={presetAsk.change}
          onClose={() => setPresetAsk(null)}
          onChange={() => {
            const { device, key } = presetAsk;
            setPresetAsk(null);
            apply("Сменить предустановку", (d) => setDevicePreset(d, device, key));
          }}
        />
      )}
      {operationDel && (() => {
        const o = present.operations?.find((x) => x.id === operationDel);
        if (!o) return null;
        const refs = referencesTo(present, { kind: "operation", id: o.id });
        return (
          <ReferencesDialog
            title={`Удалить операцию «${o.title}»?`}
            description={referencesLead("операцию", refs.length)}
            lines={referenceLines(present, refs, "operation")}
            onClose={() => setOperationDel(null)}
            onDelete={() => {
              setOperationDel(null);
              apply("Удалить операцию", (d) => deleteOperation(d, o.id), { kind: "section", section: "operations" });
            }}
          />
        );
      })()}
      {folderDel && folderOf(present, folderDel) && (() => {
        const c = folderContents(present, folderDel);
        return (
          <FolderDeleteDialog
            title={folderOf(present, folderDel)!.title}
            images={c.images}
            folders={c.folders}
            onDelete={() => {
              const folder = folderDel;
              setFolderDel(null);
              apply("Удалить папку", (d) => deleteFolder(d, folder), null);
            }}
            onClose={() => setFolderDel(null)}
          />
        );
      })()}
      {stitching && (
        <StitchDialog
          scenario={present}
          element={stitching.element ?? undefined}
          sceneTitle={sceneOf(present, stitching.device, stitching.scene)?.title ?? stitching.scene}
          wantShot={stitching.wantShot}
          mediaUrl={(f) => f}
          onCreate={placeStitched}
          onClose={() => setStitching(null)}
        />
      )}
      {longPaste && (
        <ScrollPasteDialog
          image={{ name: longPaste.file.name, src: longPaste.image.src, w: longPaste.image.w, h: longPaste.image.h }}
          scene={sceneSize(present, longPaste.p.device)}
          sceneShot={(() => {
            const first = sceneOf(present, longPaste.p.device, longPaste.p.scene)?.elements?.[0];
            return first?.media !== undefined ? present.media.find((m) => m.id === first.media)?.file : undefined;
          })()}
          at={[Math.round(longPaste.at[0]), Math.round(longPaste.at[1])]}
          axis={longPaste.axis}
          folderTitle={folderOf(present, openG)?.title ?? ROOT_TITLE}
          onInsert={(mode, frame) => { void placeLong(mode, frame); }}
          onClose={() => { URL.revokeObjectURL(longPaste.image.src); setLongPaste(null); }}
        />
      )}
      {fit && (
        <FitDialog
          place={fit.place}
          image={fit.image}
          sceneShot={fit.sceneShot}
          onReplace={(mode) => { const f = fit; setFit(null); f.done(mode); }}
          onClose={() => setFit(null)}
        />
      )}
      {picking && (() => {
        if (picking.kind === "insert") {
          const sc = sceneOf(present, picking.p.device, picking.p.scene);
          return (
            <PickDialog
              scenario={present}
              title="Вставить элемент из галереи"
              description={`Сцена «${sc?.title ?? picking.p.scene}»`}
              action="Вставить"
              actionIcon="plus"
              insertWhere={picking.p.at ? "в точке клика" : "в середине видимой части"}
              mediaUrl={(f) => f}
              onPick={(media) => { const p = picking.p; setPicking(null); insertMedia(p, media); }}
              onClose={() => setPicking(null)}
            />
          );
        }
        const t = picking.t;
        const sc = sceneOf(present, t.device, t.scene);
        const place = placeOfElement(present, t.device, t.scene, t.element);
        const shot = sc ? isSceneShot(sc, t.element) : false;
        return (
          <PickDialog
            scenario={present}
            title={shot ? "Заменить скриншот из галереи" : "Заменить изображение из галереи"}
            description={shot ? `Сцена «${sc?.title ?? t.scene}» · ${place?.w ?? 0} × ${place?.h ?? 0}` : `Элемент «${t.element}» · ${place?.w ?? 0} × ${place?.h ?? 0}`}
            current={sc?.elements?.find((e) => e.id === t.element)?.media}
            place={place ? { w: place.w, h: place.h } : undefined}
            placeWord={shot ? "сценой" : "элементом"}
            action="Заменить"
            mediaUrl={(f) => f}
            onPick={(media) => { setPicking(null); replaceByMedia(t, media); }}
            onClose={() => setPicking(null)}
          />
        );
      })()}
      <KeysHelp open={keysOpen} onClose={() => setKeysOpen(false)} />
      <RecorderDialog open={recorderOpen} onClose={() => setRecorderOpen(false)} info={recorder} system={system} />
      <RecordingRefusalDialog entry={recEntry} info={recorder} system={system} />
      <RecordingInput entry={recEntry} />
      <ParsingDialog phase={recImport.phase} onClose={recImport.close} />
      {recImport.phase.kind === "ready" && (
        <ImportWindow
          file={recImport.phase.file}
          analysis={recImport.phase.analysis}
          target={recImport.phase.target}
          scenario={recImport.phase.target ? present : null}
          devices={recDevices}
          onClose={recImport.close}
          onImport={(ready) => {
            // The whole import is one edit (task Р18): Ctrl+Z takes it back with its gallery folder.
            const s = stRef.current;
            const r = applyImport(s.history.present, { ...ready, serial: s.sceneSerial });
            apply("Импорт записи прохода", () => r.scenario,
              r.scene ? { kind: "scene", device: r.device, scene: r.scene } : undefined);
            dispatch({ type: "marks", marks: [...s.marks, ...r.marks] });
            setRecReport(importReport({ model: ready.model, plan: ready.plan, upload: ready.upload, result: r }));
            // The drafts are to check: «Проверки» open with them (card 19.49).
            if (!prefs.checks) setPrefs({ ...prefs, checks: true });
            setView("scene");
            recImport.close();
          }}
        />
      )}
      <SaveDialogs save={save} onPickFile={() => fileInput.current?.click()} />
      <input
        ref={libraryInput}
        type="file"
        hidden
        multiple
        accept={IMAGE_ACCEPT}
        aria-label="Загрузить изображения"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          loadLibrary(files, targetFolder());
        }}
      />
      <input
        ref={imageInput}
        type="file"
        hidden
        accept={IMAGE_ACCEPT}
        aria-label="Выбрать изображение"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          const what = pickFor.current;
          pickFor.current = null;
          if (!file || !what) return;
          if (what.kind === "replace") void replaceByFile(what.t, file);
          else if (what.kind === "insert") void insertFile(what.p, file);
          else void replaceMediaBy(what.media, file);
        }}
      />
      <input
        ref={fileInput}
        type="file"
        hidden
        accept=".zip,application/zip"
        aria-label="Загрузить сценарий из файла"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void save.readFile(file);
        }}
      />
      {recording && (() => {
        const rv = present.variants.find((v) => v.id === recording.device);
        const rr = rv?.routes?.find((r) => r.id === recording.route);
        if (!rv || !rr) return null;
        return (
          <RunLayer
            scenario={recordingScenario(present, rv.id)}
            device={rv.id}
            start="start"
            mediaUrl={(f) => f}
            onBack={() => setRecording(null)}
            onExport={(events, result) => {
              downloadRunProtocol(questionId, { scenario: present, device: rv.id, events, result }).catch((e: Error) =>
                toast({ tone: "error", title: "Протокол не выгружен", description: e.message === "Failed to fetch" ? "Нет связи с сервером" : e.message }));
            }}
            record={{
              title: rr.title,
              onStop: (events) => {
                const steps = recordedSteps(events, rv);
                const r = mergeRecorded(stRef.current.history.present, rv.id, rr.id, steps);
                setRecording(null);
                setMapScene(null);
                setView("map");
                if (!r) { toast({ tone: "info", title: "Ничего не записано", description: "Промахи, раскрытие меню и отказы системы вехами не становятся" }); return; }
                apply("Записать маршрут", () => r.scenario, { kind: "route", device: rv.id, route: rr.id });
                toast({ tone: "success", title: `Маршрут «${rr.title}» записан`, description: r.added ? `Новых вех: ${r.added}` : "Новых вех нет: все действия уже были вехами" });
              },
            }}
          />
        );
      })()}
      {runOpen && runDevice && (
        <RunLayer
          scenario={present}
          device={runDevice}
          scene={runOpen.scene}
          start={runOpen.start}
          mediaUrl={(f) => f}
          onBack={() => setRunOpen(null)}
          drafts={{
            count: draftCount(present, st.marks),
            // «К заготовкам» (card 19.50): back to the editor, on the first draft of the «Проверки».
            onGo: () => {
              setRunOpen(null);
              setView("scene");
              goProblem(issues.findIndex((x) => marked.includes(x)));
            },
          }}
          optimum={(() => { const why = optimumHintOf(runDevice); return why ? { hint: why } : { onShow: () => showOptimum(runDevice) }; })()}
          onExport={(events, result, startScene) => {
            downloadRunProtocol(questionId, { scenario: present, device: runDevice, events, result, ...(startScene !== undefined ? { startScene } : {}) }).catch((e: Error) =>
              toast({ tone: "error", title: "Протокол не выгружен", description: e.message === "Failed to fetch" ? "Нет связи с сервером" : e.message }));
          }}
        />
      )}
    </div>
  );
}

/**
 * An icon of the window, 16 px unless told.
 *
 * @param p - The name and size.
 * @returns The icon.
 */
function Icon16({ name, size = 16 }: { name: string; size?: number }) {
  return <Icon name={name} size={size} />;
}

/**
 * The page of the editor window: reads the draft, then opens the window.
 *
 * @returns The page.
 */
export default function SimEditorPage() {
  const params = useParams<{ id: string }>();
  const id = params.id ?? "";
  const [state, setState] = useState<{ view: DraftView } | { error: string } | null>(null);
  useEffect(() => {
    let live = true;
    readDraft(id).then(
      (view) => { if (live) setState({ view }); },
      (e) => {
        if (!live) return;
        const status = e instanceof DraftRequestError ? e.status : 0;
        setState({
          error: status === 404 ? "Вопрос не найден или это не вопрос «Сценарий»"
            : status === 403 ? "Изменять этот сценарий может создатель вопроса или администратор"
              : "Сценарий не открылся: нет связи с сервером",
        });
      },
    );
    return () => { live = false; };
  }, [id]);
  if (!state) {
    return <div className="tb-simed-window tb-simed-window--center"><Spinner ariaLabel="Загрузка сценария" /></div>;
  }
  if ("error" in state) {
    return (
      <div className="tb-simed-window tb-simed-window--center">
        <EmptyState title="Редактор сценария не открыт" description={state.error} />
      </div>
    );
  }
  return <EditorWindow questionId={id} view={state.view} />;
}
