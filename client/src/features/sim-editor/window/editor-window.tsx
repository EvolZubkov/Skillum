/**
 * @module features/sim-editor/window/editor-window
 * @description The scenario editor window (plan Э2, decisions Э2-1 … Э2-15; subsections 5.1 and 5.3
 * of v2-design): a full-screen page of its own tab at `/author/questions/:id/scenario`, without the
 * author layout. It holds one document and its history; the menu bar, the toolbar, the tree, the
 * inspector, the keys and the problems panel all run the same named commands on it. Stage Э2 has no
 * canvas yet: the «Сцена» view shows the scene's screenshot, «Карта» and «Галерея изображений» stand
 * as stubs of their stages.
 */
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useParams } from "wouter";
import { Button, EmptyState, ModalDialog, Spinner, Text, useToast } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { ScenarioReadError, asScenario } from "@shared/sim/upgrade";
import "@/styles/tb-sim-editor.css";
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
import { editorReducer, initEditorState, isDirty, type EditorState } from "../document/editor-state";
import { redoLabel, undoLabel } from "../document/history";
import { selectionKey, type Selection } from "../document/selection";
import { KeysHelp } from "../help/keys-help";
import { Inspector } from "../inspector/inspector";
import { chordOf, isTextField, resolveKey } from "../keymap";
import { ProblemsList } from "../problems/problems-panel";
import { orderProblems, stepProblem } from "../problems/where";
import { readDraft, DraftRequestError, type DraftView } from "../save/api";
import { RestoreBanner, SaveDialogs } from "../save/save-dialogs";
import { useSave } from "../save/use-save";
import { placeOf } from "../start/batch";
import { StartUploader, UploadReport, useScreenshotUpload, type ShotPlace } from "../start/start-view";
import { sceneAddMenu, sceneRowMenu } from "../tree/row-menus";
import { ScenarioTree } from "../tree/scenario-tree";
import { buildTree, defaultExpanded, type TreeItem } from "../tree/tree-model";
import { Icon } from "./icons";
import { LeftPanel } from "./left-panel";
import { Menubar, type MenubarHandle } from "./menubar";
import { editorMenus, type MenuCommand, type MenuDividerEntry, type MenuEntry } from "./menus";
import { readPanels, togglePart, writePanels, type PanelPrefs } from "./panels";
import { PopupMenu } from "./popup-menu";
import { saveStatus } from "./save-status";
import { Dock, scenarioSummary } from "./statusbar";
import { Toolbar, type EditorView } from "./toolbar";
import { useChecks } from "./use-checks";

/** The title of a new scenario. */
export const NEW_SCENARIO_TITLE = "Новый сценарий";

/** The session key of the chosen view. */
const VIEW_KEY = "tb.simEditor.view";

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
}

/**
 * The plain text of the question's prompt, the task of a new scenario.
 *
 * @param html - The prompt.
 * @returns The text.
 */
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
  if (view.scenario === null || view.scenario === undefined) return { scenario: fresh(), fresh: true, readError: null };
  try {
    return { scenario: asScenario(view.scenario as never), fresh: false, readError: null };
  } catch (e) {
    if (e instanceof ScenarioReadError) return { scenario: fresh(), fresh: true, readError: e.message };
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
function readView(): EditorView {
  try {
    const v = sessionStorage.getItem(VIEW_KEY);
    return v === "map" || v === "gallery" ? v : "scene";
  } catch {
    return "scene";
  }
}

/** A popup menu open in the window. */
interface OpenMenu {
  label: string;
  entries: (MenuEntry | MenuDividerEntry)[];
  at: { x: number; y: number };
}

/**
 * The screenshot of a scene in the «Сцена» view, until the canvas of stage Э3.
 *
 * @param p - The document and the scene.
 * @returns The view.
 */
function ScenePreview({ scenario, device, scene }: { scenario: Scenario; device: string; scene: string }) {
  const v = scenario.variants.find((x) => x.id === device);
  const sc = v?.scenes.find((x) => x.id === scene);
  if (!v || !sc) return null;
  const bg = sc.elements?.[0];
  const media = bg ? scenario.media.find((m) => m.id === bg.media) : undefined;
  const dpr = v.dpr ?? 1;
  const size = `${Math.round(v.screen.w * dpr)} × ${Math.round(v.screen.h * dpr)}`;
  return (
    <>
      <div className="tb-simed-view">
        {media ? <img className="tb-simed-shot" src={media.file} alt={sc.title ?? sc.id} /> : <Text variant="body-s" tone="muted">Изображения у сцены нет</Text>}
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
        <Text variant="body-s" tone="muted">
          {sc.title ?? sc.id} · <span className="ou-text ou-text--mono-s">{sc.id}</span>
          {` · ${size} · зон ${sc.zones?.length ?? 0} · полей ${sc.fields?.length ?? 0} · сочетаний ${sc.keys?.length ?? 0}`}
        </Text>
      </div>
    </>
  );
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
    ...initEditorState(o.scenario, { saved: !o.fresh }),
    selection: initialSelection(o.scenario),
  }));
  const present = st.history.present;
  const dirty = isDirty(st);
  const stRef = useRef(st);
  stRef.current = st;
  const { push: toast } = useToast();

  const save = useSave({
    questionId,
    view: draft,
    present,
    dirty,
    dispatch,
    onFailure: (f) => toast({ tone: "error", title: f.title, description: f.description }),
  });

  const checks = useChecks(present);
  const issues = useMemo(() => orderProblems(checks.issues), [checks.issues]);
  const errors = checks.errors.length;
  const warnings = checks.warnings.length;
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

  const root = useMemo(() => buildTree(present), [present]);
  const [expanded, setExpanded] = useState<string[]>(() => defaultExpanded(buildTree(opened.scenario)));
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [askDelete, setAskDelete] = useState<{ device: string; scene: string } | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const [problem, setProblem] = useState<number | null>(null);
  const menubar = useRef<MenubarHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const sel = st.selection;
  const selScene = sel?.kind === "scene" ? sel : null;
  const device = deviceOf(present, sel);
  const variant = present.variants.find((v) => v.id === device);
  // The scene the «Сцена» view shows: the selected one, else the one of the selected object, else the start.
  const shownScene = sel && "scene" in sel ? sel.scene : variant ? (variant.scenes.find((x) => x.id === variant.start) ?? variant.scenes[0])?.id : undefined;
  const noScenes = !variant || variant.scenes.length === 0;
  // A new scenario shows where dropped screenshots go: the images part is open (card 2.1).
  const shownPrefs = noScenes && present.media.length === 0 ? { ...prefs, imagesOpen: true } : prefs;

  useEffect(() => { document.title = present.meta.title || NEW_SCENARIO_TITLE; }, [present.meta.title]);

  const apply = useCallback((label: string, run: (s: Scenario) => Scenario | null, select?: Selection | null) => {
    dispatch({ type: "apply", label, run, select });
  }, []);

  const addShots = useCallback((shots: Screenshot[], place?: ShotPlace) => {
    const s = stRef.current;
    const doc = s.history.present;
    const dev = deviceOf(doc, s.selection);
    const v = doc.variants.find((x) => x.id === dev);
    if (!dev || !v) return;
    const at = place ? placeOf(v.scenes.map((x) => x.title ?? x.id), place.after, place.first) : undefined;
    const r = loadScreenshots(doc, dev, shots, { at, serial: s.sceneSerial });
    if (!r.created.length) return;
    apply("Загрузить скриншоты", () => r.scenario, { kind: "scene", device: dev, scene: r.created[0] });
    setView("scene");
    // The first batch of a new scenario keeps the images part open, now with its pictures (card 2.2).
    if (doc.media.length === 0) setPrefsState((p) => { const next = { ...p, imagesOpen: true }; writePanels(next); return next; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apply]);
  const upload = useScreenshotUpload(addShots);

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
      }),
    });
  }, []);

  const goProblem = useCallback((index: number | null) => {
    if (index === null) return;
    const issue = issues[index];
    if (!issue) return;
    setProblem(index);
    dispatch({ type: "select", where: issue.where as Selection });
  }, [issues]);

  const run = useCallback((cmd: MenuCommand) => {
    const s = stRef.current;
    const doc = s.history.present;
    const cur = s.selection;
    const scene = cur?.kind === "scene" ? cur : null;
    switch (cmd) {
      case "save": if (status.canSave) void save.save(); break;
      case "publish": if (status.canPublish) void save.publish(); break;
      case "revert": if (save.facts.everPublished && (save.facts.hasDraft || dirty)) save.openRevert(); break;
      case "exportFile": void save.exportFile(); break;
      case "loadFile": fileInput.current?.click(); break;
      case "close": save.requestClose(); break;
      case "undo": dispatch({ type: "undo" }); break;
      case "redo": dispatch({ type: "redo" }); break;
      case "duplicate":
        if (scene) {
          const r = duplicateScene(doc, scene.device, scene.scene);
          if (r) apply("Дублировать сцену", () => r.scenario, { kind: "scene", device: scene.device, scene: r.created });
        }
        break;
      case "rename":
        if (scene) {
          if (!prefs.left || prefs.scenarioFolded) setPrefs({ ...prefs, left: true, scenarioFolded: false });
          setRenaming(selectionKey(scene));
        }
        break;
      case "delete": if (scene) setAskDelete({ device: scene.device, scene: scene.scene }); break;
      case "moveUp":
      case "moveDown":
        if (scene) apply(cmd === "moveUp" ? "Переместить сцену вверх" : "Переместить сцену вниз", (d) => moveScene(d, scene.device, scene.scene, cmd === "moveUp" ? -1 : 1));
        break;
      case "addScene":
      case "insertScene": {
        const dev = deviceOf(doc, cur);
        if (!dev) break;
        const r = addScene(doc, dev, { after: scene?.scene, serial: s.sceneSerial });
        if (r) { apply("Добавить сцену", () => r.scenario, { kind: "scene", device: dev, scene: r.created }); setView("scene"); }
        break;
      }
      case "makeStart": if (scene) apply("Сделать сцену стартовой", (d) => setStartScene(d, scene.device, scene.scene)); break;
      case "viewScene": setView("scene"); break;
      case "viewMap": setView("map"); break;
      case "viewGallery": setView("gallery"); break;
      case "toggleLeft": setPrefs({ ...prefs, left: !prefs.left }); break;
      case "toggleRight": setPrefs({ ...prefs, right: !prefs.right }); break;
      case "toggleChecks": setPrefs({ ...prefs, checks: !prefs.checks }); break;
      case "nextProblem": goProblem(stepProblem(issues, problem, 1)); break;
      case "prevProblem": goProblem(stepProblem(issues, problem, -1)); break;
      case "keysHelp": setKeysOpen(true); break;
      case "authorGuide": window.open("/api/docs/test-authoring", "_blank", "noopener"); break;
      case "scenarioProps": dispatch({ type: "select", where: { kind: "scenario" } }); break;
      case "contextMenu": {
        const row = document.querySelector(".tb-simed-left .ou-tree__node.is-selected > .ou-tree__row");
        const r = row?.getBoundingClientRect();
        sceneMenuAt(r ? { x: r.left + 24, y: r.bottom + 4 } : { x: 320, y: 200 });
        break;
      }
      case "escape": setMenu(null); break;
      default:
    }
  }, [status.canSave, status.canPublish, save, dirty, apply, prefs, issues, problem, goProblem, sceneMenuAt]);

  // The keys of the window (decision Э2-5): menus by Alt+letter, commands by the key map.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || menubar.current?.isOpen()) return;
      if (document.querySelector(".ou-modal-root")) return;
      const command = resolveKey(chordOf(e), isTextField(document.activeElement));
      if (command) {
        e.preventDefault();
        run(command);
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && /^Key[A-Z]$/.test(e.code) && menubar.current?.openByLetter(e.code)) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run]);

  const menus = editorMenus({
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
    manyDevices: present.variants.length > 1,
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
      const dev = item.sel.device;
      const r = addScene(present, dev, { serial: st.sceneSerial });
      if (r) apply("Добавить сцену", () => r.scenario, { kind: "scene", device: dev, scene: r.created });
    } else if (item.add === "sceneMenu") {
      setMenu({ label: "Добавить", at, entries: sceneAddMenu() });
    }
  };
  const onTreeMenu = (item: TreeItem, at: { x: number; y: number }) => {
    if (item.sel.kind !== "scene") return;
    dispatch({ type: "select", where: item.sel });
    stRef.current = { ...stRef.current, selection: item.sel };
    sceneMenuAt(at);
  };

  const bodyClass = [
    "tb-simed-body",
    !prefs.left && prefs.right ? "tb-simed-body--noleft" : "",
    prefs.left && !prefs.right ? "tb-simed-body--noright" : "",
    !prefs.left && !prefs.right ? "tb-simed-body--nopanels" : "",
  ].filter(Boolean).join(" ");

  const deleting = askDelete ? present.variants.find((v) => v.id === askDelete.device)?.scenes.find((x) => x.id === askDelete.scene) : undefined;

  let center: React.ReactNode;
  if (view === "map") {
    center = <EmptyState title="Карта" description="Карта сцен и маршрутов появится на следующих этапах редактора" />;
  } else if (view === "gallery") {
    center = <EmptyState title="Галерея изображений" description="Галерея с папками появится на следующих этапах редактора; изображения сценария — в левой панели" />;
  } else if (noScenes) {
    center = <StartUploader upload={upload} />;
  } else if (device && shownScene) {
    center = <ScenePreview scenario={present} device={device} scene={shownScene} />;
  }

  return (
    <div className="ou tb-simed-window">
      <Menubar ref={menubar} menus={menus} onCommand={run} />
      <Toolbar
        save={status}
        canUndo={st.history.past.length > 0}
        canRedo={st.history.future.length > 0}
        undoLabel={undoLabel(st.history)}
        redoLabel={redoLabel(st.history)}
        canDelete={selScene !== null}
        view={view}
        sceneOpen={view === "scene" && !noScenes}
        errors={errors}
        warnings={warnings}
        checksOpen={prefs.checks}
        devices={present.variants.map((v) => ({ id: v.id, title: v.title }))}
        leftPanel={prefs.left}
        rightPanel={prefs.right}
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
              imagesHeight={imagesH === null ? undefined : `${imagesH}px`}
              onImagesSplitter={dragImagesSplitter}
              structure={(
                <ScenarioTree
                  root={root}
                  selection={sel}
                  expanded={expanded}
                  onExpandedChange={setExpanded}
                  onSelect={(where) => dispatch({ type: "select", where })}
                  onAdd={onTreeAdd}
                  onRowMenu={onTreeMenu}
                  renaming={renaming}
                  onRename={(item, title) => {
                    if (item.sel.kind === "scene") {
                      const { device: d, scene: x } = item.sel;
                      apply("Переименовать сцену", (doc) => renameScene(doc, d, x, title));
                    }
                  }}
                  onRenameEnd={() => setRenaming(null)}
                  mediaUrl={(f) => f}
                />
              )}
            />
        )}
        <section className="tb-simed-center">
          <UploadReport upload={upload} />
          {center}
        </section>
        {prefs.right && (
          <aside className="tb-simed-right">
            <Inspector
              scenario={present}
              selection={sel}
              onRenameScene={(d, x, title) => apply("Переименовать сцену", (doc) => renameScene(doc, d, x, title))}
              onMakeStart={(d, x) => apply("Сделать сцену стартовой", (doc) => setStartScene(doc, d, x))}
              onMenu={sceneMenuAt}
            />
          </aside>
        )}
      </div>
      <Dock
        errors={errors}
        warnings={warnings}
        save={status}
        summary={scenarioSummary(present.kind === "research" ? "research" : "control", variant?.title ?? "", variant?.scenes.length ?? 0)}
        checks={prefs.checks ? <ProblemsList scenario={present} issues={issues} current={problem} onGo={(_w, i) => goProblem(i)} /> : null}
        onOpenChecks={() => setPrefs({ ...prefs, checks: true })}
        onCloseChecks={() => setPrefs({ ...prefs, checks: false })}
      />

      {menu && <PopupMenu label={menu.label} entries={menu.entries} at={menu.at} onCommand={run} onClose={() => setMenu(null)} />}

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
      <KeysHelp open={keysOpen} onClose={() => setKeysOpen(false)} />
      <SaveDialogs save={save} onPickFile={() => fileInput.current?.click()} />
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
    return <div className="ou tb-simed-window tb-simed-window--center"><Spinner ariaLabel="Загрузка сценария" /></div>;
  }
  if ("error" in state) {
    return (
      <div className="ou tb-simed-window tb-simed-window--center">
        <EmptyState title="Редактор сценария не открыт" description={state.error} />
      </div>
    );
  }
  return <EditorWindow questionId={id} view={state.view} />;
}
