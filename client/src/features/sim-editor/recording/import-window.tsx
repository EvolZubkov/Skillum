/**
 * @module features/sim-editor/recording/import-window
 * @description The windows of the recording import, plan of the recording import, stage И2, tasks Р14 and Р15, worded
 * and laid out as the accepted wireframe states:
 *
 * - **«Разбор записи»** (card 19.5): the line of the running stage with the time left, the bar, the stages under it,
 *   «Отменить»; a failure — the banner with the reason and «Закрыть».
 * - **«Импорт записи прохода»** (cards 19.6–19.8, 19.19–19.23, 19.26, 19.31, 19.35, 19.40, 19.41): the strip of the
 *   device and the counts of the roles; the tree of the rows (`./import-list`), the frame of the selected row or a
 *   candidate beside the image of its scene in the middle (`./import-center`), its properties on the right
 *   (`./import-side`); the summary and the buttons at the foot. Up to 1920 px wide; under 1440 px the list folds to a
 *   rail of miniatures with the role tags (card 19.7), the full list opens over the frame.
 * - **Keys.** ↑↓ — the next row, Shift+↑↓ — a range, Ctrl+A — every row, ←→ — fold and unfold, Alt+↑↓ — move the
 *   selected rows, F2 — rename in place, Shift+F10 — the menu of the row, Z — the loupe of the comparison, Ctrl+Z —
 *   take back the last edit, Esc — one row again, then close.
 * - **«Закрыть импорт без создания сцен?»** (card 19.12): asked when the author changed something in the window.
 *
 * - **On the frame** (task Р16, cards 19.9–19.11, 19.13–19.18, 19.32–19.37): a click on a draft zone or a place selects
 *   it, its properties replace those of the row; arrows move it by 1 px, Shift — by 10, Delete removes one the author
 *   drew or a draft zone without a reaction, Esc returns to the row. R and F turn on «Зона» and «Поле», a drag draws
 *   it.
 *   «Сделать финалом» under the events of a visit, «Финал» returns the rule.
 *
 * - **Device and scenario** (task Р17, cards 19.42, 19.44–19.46): the banners over the list; a part of the recording
 *   in the list, its «Куда лягут кадры»; the scale of a Wayland recording in the strip; «Этап новых сцен» on an import
 *   into a scenario.
 *
 * - **Import** (task Р18, cards 19.47, 19.48): «Импортировать» uploads the frames one request each (`./import-upload`);
 *   the list shows where each frame is, the properties of the selected one what became of it, the progress stands
 *   where the summary stood. The window is read-only meanwhile. A failure of the server stops it: «Повторить» goes on
 *   from the frame, «Отменить загрузку» returns to the window with every edit kept. After the last frame the editor
 *   makes the scenario in one edit (`./import-apply`).
 *
 * - **A wheel series** (stage И4, task Р25, card 19.38): its first frame with the scrolled area, fitted by dragging,
 *   by the handles, by the arrows and by the numbers, beside the panorama to look at (`./import-scroll-view`); a series
 *   that makes no panorama says so at the foot, without stopping «Импортировать».
 *
 * A change of a role or of the scrolled area goes to the analysis again (`reanalyse`), the frame used in a scene is set
 * at once; «Импортировать» waits for it.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Button, IconButton, ModalDialog, ProgressBar, SegmentedControl, Tag, Text } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import { item, type MenuCommand, type PopupEntry } from "../window/menus";
import { PopupMenu } from "../window/popup-menu";
import { leftText, progressLine, reanalyse, stageLine, type Analysis } from "./analyse";
import type { Difference, Pixels, Rect } from "./compare";
import type { Scenario } from "@shared/sim/contract";
import { routeTwinOf, type ApplyInput } from "./import-apply";
import { CompareView, FrameView, frameSide, type CompareSide } from "./import-center";
import {
  fragmentChoice, fragmentCompare, fragmentFound, fragmentRect, fragmentView, placesOutside, uncutLine,
} from "./import-fragment";
import {
  seriesEditOf, seriesProblems, seriesSeed, seriesSignature, seriesTiles, seriesView, tileKey, tileOf, tileRect,
} from "./import-scroll";
import { SeriesCenter, SeriesPanel, useSeriesPanorama } from "./import-scroll-view";
import {
  browserFrameCodec, cutPng, dropStale, framesToUpload, keepCuts, prepareFrame, runUpload, startUpload, uploadDone,
  type UploadDeps, type UploadState,
} from "./import-upload";
import { stitchSeries as stitchPanorama } from "../media/stitch";
import { tileName } from "../media/slice";
import { UploadPanel, UploadProgress, uploadTags } from "./import-upload-view";
import { storeMedia } from "../start/start-view";
import { StitchDialog, type StitchEdits, type StitchSeed } from "../media/stitch-dialog";
import { Banners, PartPanel, ScaleLine, StageField } from "./import-device";
import {
  choiceOfOption,
  importBanners,
  optionOfChoice,
  partFrames,
  partHead,
  partNodes,
  partOptions,
  scaleLine,
  showParts,
  stageField,
} from "./import-parts";
import { deviceFor, existingScenes, type ImportTarget } from "./import-target";
import { FRAGMENT_KEY, FrameEdit, clampInto, type DrawTool } from "./import-frame";
import { clampRect, objectView, overlaysOf, surfaceOf } from "./import-places";
import { RowTree } from "./import-list";
import {
  KEY_NOTE,
  ROLE_TEXT,
  arrivalField,
  choiceOf,
  differenceRects,
  differenceWords,
  earlierScenes,
  eventLines,
  flatRows,
  finalView,
  frameDifference,
  hasControlKey,
  keyHint,
  multiLine,
  multiPath,
  nameField,
  returnRole,
  roleCounts,
  roleDesc,
  roleSelect,
  rowHead,
  rowOfFrame,
  sceneBlock,
  layerFields,
  sceneKeyOf,
  sceneOfKey,
  sceneSelect,
  elementSelect,
  selectedVisit,
  visitsOf,
  skipBlocked,
  suggestField,
  treeRows,
  visitLines,
  visitScene,
  windowDesc,
  type RoleKind,
  type SceneValue,
  type VisitLine,
} from "./import-rows";
import {
  closeText,
  dropRows,
  firstRow,
  hasEdits,
  initialSession,
  moveRows,
  planOf,
  sameChoices,
  sessionEdits,
  sessionReducer,
  withImages,
  type ImportModel,
} from "./import-session";
import {
  CompareButton,
  Events,
  Field,
  FinalField,
  Head,
  MakeFinal,
  MultiPanel,
  NameInput,
  ObjectPanel,
  RectField,
  RoleField,
  SceneField,
  ScenePart,
  Visits,
} from "./import-side";
import { NameBook } from "./names";
import { elementOf, type RecSeries, type RoleChoice, type SeriesEdit } from "./roles";
import { clock, screenOf, summaryLines, type ExistingDevice, type PartChoice } from "./plan";
import { useFrameImages, type ImportPhase } from "./use-recording-import";

/** The width of the browser window under which the list folds to a rail (card 19.7, decided 2026-12-25). */
export const NARROW_WIDTH = 1440;

/** The note of the window «Разбор записи» (card 19.5). */
const PARSING_NOTE = "Сценарий не изменится, пока вы не нажмёте «Импортировать» в окне импорта.";

/** Props of {@link ParsingDialog}. */
export interface ParsingDialogProps {
  phase: ImportPhase;
  /** «Отменить», Esc, «Закрыть» after a failure. */
  onClose: () => void;
}

/**
 * The window «Разбор записи» (card 19.5): shown while the analysis lasts longer than 1 s, and after a failure.
 *
 * @param p - The phase and the close.
 * @returns The window, or nothing.
 */
export function ParsingDialog({ phase, onClose }: ParsingDialogProps) {
  const open = (phase.kind === "parsing" && phase.shown) || phase.kind === "failed";
  if (!open) return null;
  const failed = phase.kind === "failed" ? phase : null;
  const progress = phase.kind === "parsing" ? phase.progress : null;
  return (
    <ModalDialog
      open
      onClose={onClose}
      closeOnBackdrop={false}
      size="m"
      icon={<Icon name="film" size={20} />}
      iconTone="info"
      title="Разбор записи"
      description={phase.desc}
      footer={failed
        ? <Button variant="primary" onClick={onClose}>Закрыть</Button>
        : <Button variant="secondary" onClick={onClose}>Отменить</Button>}
    >
      <div className="ou-stack ou-stack--gap-3">
        {failed ? (
          <div className="ou-banner ou-banner--error ou-banner--sm" role="alert">
            <span className="ou-banner__ico"><Icon name="circle-x" size={16} /></span>
            <div className="ou-banner__body">
              <div className="ou-banner__title">{failed.message}</div>
              {failed.advice && <div className="ou-banner__desc">{failed.advice}</div>}
            </div>
          </div>
        ) : (
          <>
            <div className="ou-stack ou-stack--gap-1">
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                <Text variant="body-s">{progress ? progressLine(progress) : ""}</Text>
                <span className="ou-grow" />
                <Text variant="body-s" tone="muted">{progress ? leftText(progress.leftMs) : ""}</Text>
              </div>
              <ProgressBar
                size="s"
                value={Math.round((progress?.share ?? 0) * 100)}
                hideHeader
                aria-label="Ход разбора записи"
              />
            </div>
            <div className="ou-stack ou-stack--gap-0">
              {(progress?.stages ?? []).map((s) => (
                <Text key={s.key} variant="caption" tone="muted">{stageLine(s)}</Text>
              ))}
            </div>
            <Text variant="body-s" tone="muted">{PARSING_NOTE}</Text>
          </>
        )}
      </div>
    </ModalDialog>
  );
}

/** Whether the browser window is narrower than {@link NARROW_WIDTH}; follows its resizing. */
function useNarrow(): boolean {
  const query = `(max-width: ${NARROW_WIDTH - 0.02}px)`;
  const get = () => typeof window.matchMedia === "function" && window.matchMedia(query).matches;
  const [narrow, setNarrow] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, [query]);
  return narrow;
}

/** Whether a key goes to a field the author types in, not to the window. */
function typing(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/** The frame a stable key names, or null for a row of no one frame (a series, a scene of the scenario). */
function frameOfStable(key: string): number | null {
  const m = /^(?:scene@|frame:|element:)(\d+)$/.exec(key);
  return m ? Number(m[1]) : null;
}

/** Props of {@link ImportWindow}. */
export interface ImportWindowProps {
  file: string;
  analysis: Analysis;
  /** The scenario the recording goes into, or null for a new one. */
  target?: ImportTarget | null;
  /** That scenario as it is: the summary finds the route the import would twin (card 19.53). */
  scenario?: Scenario | null;
  /** The devices of a new scenario: the frames of their screen go into them. */
  devices?: readonly ExistingDevice[];
  /** Closes the window without a trace. */
  onClose: () => void;
  /** Every frame stored: the editor makes the scenario (task Р18). */
  onImport?: (input: ImportReady) => void;
  /** Preparing and storing the frames: the browser's and the server's by default. */
  uploadDeps?: Partial<Pick<UploadDeps, "prepare" | "store" | "timeoutMs">> & {
    /** The PNG of the cut of a fragment; by default the browser's canvas (task Р23). */
    cut?: (frame: number, rect: Rect) => Promise<Uint8Array | null>;
    /** The PNG of a tile of the panorama of a series; by default stitched and cut in the browser (task Р27). */
    tile?: (series: RecSeries, rect: Rect) => Promise<Uint8Array | null>;
  };
}

/** What the window hands over once the frames are stored. */
export type ImportReady = Omit<ApplyInput, "serial"> & { upload: UploadState };

/**
 * The window «Импорт записи прохода» (cards 19.6–19.8, 19.19–19.23, 19.26, 19.31, 19.35, 19.40, 19.41) and its question
 * before closing (card 19.12).
 *
 * @param p - The file, the analysis and the close.
 * @returns The window.
 */
export function ImportWindow(props: ImportWindowProps) {
  const { file, analysis: first, target = null, scenario = null, devices, onClose, onImport, uploadDeps } = props;
  const names = useMemo(() => new NameBook(), []);
  const baseModel = useMemo<ImportModel>(
    () => ({ analysis: first, names, target, devices }),
    [first, names, target, devices],
  );
  const [analysis, setAnalysis] = useState(first);
  const [session, dispatch] = useReducer(sessionReducer, null, () => initialSession(firstRow(baseModel)));
  const effective = useMemo(
    () => ({ ...analysis, roles: withImages(analysis.roles, session.images) }),
    [analysis, session.images],
  );
  const finalVisit = session.final?.kind === "visit" ? session.final.visit : null;
  const model = useMemo<ImportModel>(
    () => ({ analysis: effective, names, finalVisit, target, devices }),
    [effective, names, finalVisit, target, devices],
  );
  const plan = useMemo(() => planOf(model, session), [model, session]);
  // The route the import would twin (card 19.53): the import run on the scenario, only into one that has routes.
  const twin = useMemo(
    () => (target && scenario?.variants.some((v) => v.routes?.length) ? routeTwinOf(scenario, { model, session, plan })
      : null),
    [target, scenario, model, session, plan],
  );
  // The final the rule gives, named by the way back from the author's one.
  const ruleName = useMemo(() => {
    if (!session.final) return null;
    const p = planOf({ ...model, finalVisit: null }, { ...session, final: null });
    return p.final ? p.sceneName(p.final.scene) : null;
  }, [model, session]);
  const tree = useMemo(() => treeRows(model, session, plan), [model, session, plan]);
  const all = useMemo(() => flatRows(tree), [tree]);
  const visible = useMemo(() => flatRows(tree, session.collapsed), [tree, session.collapsed]);
  const edits = sessionEdits(session);
  const image = useFrameImages(analysis.archive);
  const narrow = useNarrow();
  const [overlay, setOverlay] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [menu, setMenu] = useState<{ row: string; at: { x: number; y: number } } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [loupe, setLoupe] = useState({ on: false, k: 3 });
  const [tool, setTool] = useState<DrawTool | null>(null);
  const [picked, setPicked] = useState<{ row: string; visit: number | null; key: string } | null>(null);
  // A part of the recording selected in the list (cards 19.44, 19.46): its properties replace those of the row.
  const [partSel, setPartSel] = useState<number | null>(null);
  // The fragment row compared with its scene (card 19.28); another row selected — no comparison.
  const [cmpRow, setCmpRow] = useState<string | null>(null);
  const dragged = useRef<string[]>([]);
  const seq = useRef(0);
  // The upload of the frames (task Р18): its state, the frames stored by the attempts before, the cancel.
  const [upload, setUpload] = useState<UploadState | null>(null);
  // The wheel series whose stitching window is open (task Р26): the frame it starts on.
  const [stitching, setStitching] = useState<number | null>(null);
  const stored = useRef<UploadState | null>(null);
  const halted = useRef(false);
  // What the tiles stored by the attempt before were cut from, by series (task Р27).
  const tileSigs = useRef(new Map<number, string>());

  // A change of a role or of the scale goes to the analysis again; the latest change wins. Another scale is another
  // screen: the frames are compared with the scenes of the device of that screen.
  useEffect(() => {
    const dpr = session.dpr ?? first.dpr;
    if (sameChoices(session.choices, analysis.choices) && dpr === analysis.dpr
      && sameChoices(session.areas, analysis.areas) && sameChoices(session.stitches, analysis.stitches)) return;
    const n = ++seq.current;
    void (async () => {
      let existing: Awaited<ReturnType<typeof existingScenes>> | null | undefined;
      const part = analysis.passage.parts[0];
      if (dpr !== analysis.dpr && target && part) {
        const device = deviceFor(target, screenOf(part.size, dpr));
        existing = device ? await existingScenes(target, device, dpr) : null;
      }
      const next = await reanalyse(analysis, {
        choices: session.choices, images: session.images, areas: session.areas, stitches: session.stitches, dpr,
        existing,
      });
      if (n === seq.current) setAnalysis(next);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session.choices, session.dpr, session.areas, session.stitches]);

  // A row that is gone after a change of roles hands the selection to the row its frame stands in now.
  const current = all.find((r) => r.key === session.selected)
    ?? (() => {
      const f = frameOfStable(session.selected);
      const k = f === null ? null : rowOfFrame(model, f);
      return all.find((r) => r.key === k) ?? all[0];
    })();
  const extra = session.extra.filter((k) => k !== current?.key && all.some((r) => r.key === k));
  const chosen = current ? [current.key, ...extra] : [];

  const requestClose = () => (hasEdits(edits) ? setConfirm(true) : onClose());
  // Esc in a text field: the field commits what was typed as it is left, and the window asks once that is an edit.
  const [closeAfterBlur, setCloseAfterBlur] = useState(false);
  useEffect(() => {
    if (!closeAfterBlur) return;
    setCloseAfterBlur(false);
    requestClose();
  });
  // The analysis catches up with a change of roles or of the scale: the plan waits for it.
  const pending = !sameChoices(session.choices, analysis.choices) || (session.dpr ?? first.dpr) !== analysis.dpr
    || !sameChoices(session.areas, analysis.areas) || !sameChoices(session.stitches, analysis.stitches);
  /** «Импортировать», «Повторить»: the frames not yet stored go to the library, then the editor makes the scenario. */
  const runImport = async () => {
    const frozen = { model, session, plan, file };
    const order = analysis.passage.visits.filter((v) => v.first).map((v) => v.frame);
    // A fragment goes to the library as the cut of its frame (task Р23).
    const cuts = new Map<number, Rect>();
    for (const e of plan.elements) {
      const r = e.kind === "layer" && !e.existing ? fragmentRect(model, session, e.source) : null;
      if (r) cuts.set(e.image ?? e.source, r);
    }
    const cut = uploadDeps?.cut ?? (async (f: number, r: Rect) => {
      const px = await analysis.pixels(f);
      return px ? cutPng(px, r) : null;
    });
    // The panorama of each wheel series goes in the same batch, cut into tiles after the frames (task Р27).
    const tiles: number[] = [];
    const names = new Map<number, string>();
    const sigs = new Map<number, string>();
    for (const e of plan.elements) {
      const s = e.kind === "scroll" && !e.existing ? analysis.roles.series[e.source] : undefined;
      if (!s) continue;
      sigs.set(s.index, seriesSignature(s));
      seriesTiles(s).forEach((_, i) => {
        tiles.push(tileKey(s.index, i));
        names.set(tileKey(s.index, i), tileName(e.name, i));
      });
    }
    const before = dropStale(keepCuts(stored.current, cuts), (k) => {
      const t = tileOf(k);
      return t !== null && sigs.get(t.series) !== tileSigs.current.get(t.series);
    });
    tileSigs.current = sigs;
    const panoramas = new Map<number, Promise<Pixels | null>>();
    const panorama = (s: RecSeries) => {
      let got = panoramas.get(s.index);
      if (!got) {
        got = (async () => {
          const px = await Promise.all(s.stitch.map(analysis.pixels));
          if (px.some((x) => !x)) return null;
          return stitchPanorama(px.map((x) => x!), s.area, s.axis, s.seams.map((x) => x.shift)).pixels;
        })();
        panoramas.set(s.index, got);
      }
      return got;
    };
    const tile = uploadDeps?.tile ?? (async (s: RecSeries, r: Rect) => {
      const px = await panorama(s);
      return px ? cutPng(px, r) : null;
    });
    const start = startUpload([...framesToUpload(plan, order), ...tiles], before, names);
    halted.current = false;
    setUpload(start);
    const byId = new Map(analysis.rec.frames.map((f) => [f.id, f]));
    const end = await runUpload(start, {
      read: async (f) => {
        const t = tileOf(f);
        const s = t ? analysis.roles.series[t.series] : undefined;
        if (t && s) return tile(s, tileRect(s, seriesTiles(s)[t.tile]));
        const box = cuts.get(f);
        if (box) return cut(f, box);
        const r = byId.get(f);
        const got = r ? await analysis.archive.frame(r.file) : null;
        return got?.ok ? got.bytes : null;
      },
      prepare: uploadDeps?.prepare ?? ((f, bytes) => prepareFrame(f, bytes, browserFrameCodec, names.get(f))),
      store: uploadDeps?.store ?? ((f) => storeMedia(f)),
      timeoutMs: uploadDeps?.timeoutMs,
      cancelled: () => halted.current,
    }, (s) => { if (!halted.current) setUpload(s); });
    stored.current = end;
    if (halted.current) return;
    setUpload(end);
    if (uploadDone(end)) onImport?.({ ...frozen, stored: end.stored, upload: end });
  };
  /** «Отменить загрузку»: back to the window, every edit and every frame stored kept. */
  const haltUpload = () => {
    halted.current = true;
    setUpload(null);
  };
  const select = (row: string, mode: "one" | "toggle" | "range" = "one") => {
    dispatch({ type: "select", row, mode, visible: visible.map((r) => r.key) });
    setPicked(null);
    setTool(null);
    setPartSel(null);
    if (mode === "one") setOverlay(false);
  };
  const move = (delta: -1 | 1) => {
    const keys = chosen.filter((k) => all.find((r) => r.key === k)?.fixed === null);
    const next = keys.length ? moveRows(model, session, keys, delta) : null;
    if (next) dispatch({ type: "order", order: next.order, moved: next.moved });
  };
  const pick = (frames: number[], value: RoleKind, scene: SceneValue | null) => {
    dispatch({ type: "role", choices: frames.map((f): readonly [number, RoleChoice | null] => {
      const c = choiceOf(baseModel, f, value, scene);
      // A frame of a fragment the author fitted stays when the scene changes (card 19.29).
      const was = session.choices.get(f);
      const rect = value === "fragment" && was?.kind === "fragment" ? was.rect : undefined;
      return [f, rect && scene !== null ? { kind: "fragment", scene: sceneKeyOf(scene), rect } : c];
    }) });
  };
  const skipRows = (keys: string[]) => {
    for (const k of keys) {
      const sel = roleSelect(model, baseModel, k);
      if (sel && !skipBlocked(model, baseModel, k)) pick(sel.frames, "skip", null);
    }
  };
  const cropRow = (key: string) => {
    const f = frameOfStable(key);
    const sc = f === null ? null : sceneOfKey(model, key);
    if (f !== null && sc) dispatch({ type: "role", choices: [[f, choiceOf(baseModel, f, "fragment", sc.first)]] });
  };
  const nameOf = (key: string) => {
    const row = all.find((r) => r.key === key);
    return row ? nameField(model, session, plan, row)?.value ?? null : null;
  };
  const commitName = (key: string, v: string) => {
    const row = all.find((r) => r.key === key);
    const field = row ? nameField(model, session, plan, row) : null;
    if (!field) return;
    dispatch({ type: "name", row: key, name: v.trim() === field.template ? "" : v });
  };
  const drop = (target: string, after: boolean) => {
    const keys = dragged.current;
    dragged.current = [];
    if (!keys.length) return;
    const next = dropRows(model, session, keys, target, after);
    if (next) { dispatch({ type: "order", order: next.order, moved: next.moved }); return; }
    // A fragment dropped on another scene becomes a fragment of that scene (card 19.40).
    const one = keys.length === 1 && keys[0].startsWith("element:") ? Number(keys[0].slice(8)) : null;
    const host = tree.find((t) => t.key === target || t.kids.some((k) => k.key === target));
    const sc = host ? sceneOfKey(model, host.key) : null;
    if (one !== null && sc && earlierScenes(model, one).some((x) => x.first === sc.first)) {
      dispatch({ type: "role", choices: [[one, choiceOf(baseModel, one, "fragment", sc.first)]] });
    }
  };
  const runMenu = (command: MenuCommand) => {
    const row = menu?.row ?? current?.key;
    setMenu(null);
    if (!row) return;
    if (command === "recRowUp") move(-1);
    else if (command === "recRowDown") move(1);
    else if (command === "recRowCrop") cropRow(row);
    else if (command === "recRowSkip") skipRows(chosen.includes(row) ? chosen : [row]);
  };
  const menuEntries = (row: string): PopupEntry[] => {
    const r = all.find((x) => x.key === row);
    const fixed = r?.fixed ?? null;
    const crop = r?.role === "candidate" && model.analysis.roles.roles.get(r.frame)?.kind === "candidate";
    const skip = skipBlocked(model, baseModel, row);
    return [
      item("recRowUp", "Вы&ше", "arrow-up", { shortcut: "Alt+↑", ...(fixed ? { disabled: fixed } : {}) }),
      item("recRowDown", "&Ниже", "arrow-down", { shortcut: "Alt+↓", ...(fixed ? { disabled: fixed } : {}) }),
      { kind: "divider" },
      item("recRowCrop", "&Вырезать элемент", "crop",
        crop ? {} : { disabled: "Только у кандидата на замену: элемент уже вырезан" }),
      item("recRowSkip", "&Пропустить", "eye-off", skip ? { disabled: skip } : {}),
    ];
  };
  const openMenuAtRow = (row: string) => {
    const el = document.querySelector(`.tb-simed-recimport__list [data-key="${CSS.escape(row)}"]`);
    const b = el?.getBoundingClientRect();
    setMenu({ row, at: { x: b ? b.left + 24 : 0, y: b ? b.bottom : 0 } });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirm) {
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setConfirm(false); }
        return;
      }
      // The stitching window over the import has its own keys.
      if (stitching !== null) return;
      if (menu || renaming) return;
      if (typing(e.target)) {
        // A text field of the window («Название сцены», the frame's X/Y/W/H): Esc leaves it and is the window's Esc,
        // as anywhere in the window (card 19.12). A select keeps its own Esc.
        const el = e.target as HTMLElement;
        if (e.key !== "Escape" || el.tagName === "SELECT" || upload || !el.closest(".tb-simed-recimport")) return;
        e.preventDefault(); e.stopPropagation();
        el.blur();
        setCloseAfterBlur(true);
        return;
      }
      // A select of the properties open: its own keys.
      if (document.querySelector(".ou-select__menu")) return;
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      // During the upload the window is read-only: only ↑↓ walk the rows.
      if (upload && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (e.key === "Escape" && (tool || pickedKey)) {
        stop();
        if (tool) setTool(null);
        else setPicked(null);
        return;
      }
      if (e.key === "Escape") {
        stop();
        if (overlay) setOverlay(false);
        else if (extra.length) dispatch({ type: "selectOne" });
        else requestClose();
        return;
      }
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && !e.altKey && (e.key === "z" || e.key === "я" || e.code === "KeyZ") && !e.shiftKey) {
        stop(); dispatch({ type: "undo" }); return;
      }
      if (ctrl && (e.key === "a" || e.key === "ф" || e.code === "KeyA")) {
        stop(); dispatch({ type: "selectAll", visible: visible.map((r) => r.key) }); return;
      }
      if ((e.key === "F10" && e.shiftKey) || e.key === "ContextMenu") {
        if (current) { stop(); openMenuAtRow(current.key); }
        return;
      }
      if (e.key === "F2" && current && nameOf(current.key) !== null) { stop(); setRenaming(current.key); return; }
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        stop(); move(e.key === "ArrowUp" ? -1 : 1); return;
      }
      if (ctrl || e.altKey) return;
      if ((e.key === "z" || e.key === "я" || e.code === "KeyZ") && (compare || fragCompare)) {
        stop(); setLoupe((l) => ({ ...l, on: !l.on })); return;
      }
      if (pickedKey && obj && frame && e.key.startsWith("Arrow")) {
        stop();
        const d = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
        const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
        placeRect(pickedKey, keepIn({ ...obj.rect, x: obj.rect.x + dx, y: obj.rect.y + dy }));
        return;
      }
      // The frame of a fragment on the whole frame or beside the scene: the arrows move it (cards 19.25, 19.28); in the
      // list they still walk the rows.
      const inList = e.target instanceof Element && !!e.target.closest(".tb-simed-recimport__list");
      if (fv && (!fv.cut || fragCompare) && !pickedKey && frame && e.key.startsWith("Arrow") && !inList) {
        stop();
        const d = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
        const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
        setFragRect({ ...fv.rect, x: fv.rect.x + dx, y: fv.rect.y + dy });
        return;
      }
      // The scrolled area of a series: the arrows move it (card 19.38).
      if (sv && !inList && e.key.startsWith("Arrow")) {
        stop();
        const d = e.shiftKey ? 10 : 1;
        const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
        const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
        setArea({ ...sv.rect, x: sv.rect.x + dx, y: sv.rect.y + dy });
        return;
      }
      if (pickedKey && deletable && (e.key === "Delete" || e.key === "Backspace")) {
        stop(); removePlace(pickedKey); return;
      }
      if (canDraw && !e.shiftKey && (e.code === "KeyR" || e.code === "KeyF")) {
        stop();
        const t: DrawTool = e.code === "KeyR" ? "zone" : "field";
        setPicked(null);
        setTool((x) => (x === t ? null : t));
        return;
      }
      const at = visible.findIndex((r) => r.key === current?.key);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const next = visible[at + (e.key === "ArrowDown" ? 1 : -1)];
        if (next) { stop(); select(next.key, e.shiftKey ? "range" : "one"); }
        return;
      }
      if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && current) {
        const open = !session.collapsed.has(current.key);
        const fold = (to: boolean) => { stop(); dispatch({ type: "fold", row: current.key, open: to }); };
        if (e.key === "ArrowRight" && current.kids.length && !open) fold(true);
        else if (e.key === "ArrowLeft" && current.kids.length && open) fold(false);
        else if (e.key === "ArrowLeft") {
          const parent = tree.find((t) => t.kids.some((k) => k.key === current.key));
          if (parent) { stop(); select(parent.key); }
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  });

  const visit = current ? selectedVisit(model, session, current.key) : null;
  const onPart = partSel !== null && showParts(plan) && analysis.passage.parts[partSel] ? partSel : null;
  const frameId = onPart !== null
    ? partFrames(model, analysis.passage.parts[onPart])[0] ?? 0
    : visit?.frame ?? current?.frame ?? 0;
  const frame = analysis.rec.frames.find((f) => f.id === frameId);
  const block = current ? sceneBlock(model, current.key, frameId) : null;
  // The block of an element only compares its frames: its properties are those of a fragment (card 19.60).
  const sceneBlk = block?.of === "scene" ? block : null;
  const imageFrame = block ? analysis.rec.frames.find((f) => f.id === block.image) : undefined;
  const diff = block && block.kind === "candidate" ? frameDifference(model, block.image, frameId) : null;
  const compare = onPart === null && !!(block && block.kind === "candidate" && imageFrame && frame);
  const skipped = current?.role === "skip";
  const surface = current ? surfaceOf(model, current.key) : null;
  // A fragment (task Р21): cut or on the whole frame, beside its scene on «Сравнить со сценой». A return to it is
  // only a visit: its frame is fitted on the first one (card 19.10).
  const fv = current && !extra.length && onPart === null && current.role === "fragment" && frame
    && !(visit && !visit.first)
    ? fragmentView(model, plan, session, elementOf(frameId, analysis.roles.roles.get(frameId))) : null;
  const fragCmp = fv && cmpRow === current?.key ? fragmentCompare(model, fv) : null;
  // A wheel series (task Р25): its first frame with the area, the panorama beside it.
  const sv = current && !extra.length && onPart === null && current.role === "scroll"
    ? seriesView(model, session, plan, current.key) : null;
  const svFrame = sv ? analysis.rec.frames.find((f) => f.id === sv.first) : undefined;
  const pano = useSeriesPanorama(analysis, sv && !pending ? sv.series : null);
  // The clicks and the turns of the wheel on the first frame of the series, as on any frame (card 19.38).
  const svPoints = sv && current ? analysis.passage.visits.filter((v) => v.frame === sv.first)
    .flatMap((v) => overlaysOf(model, session, plan, current.key, v).points) : [];
  const setArea = (r: Rect | null) => {
    if (!sv || !svFrame) return;
    dispatch({ type: "area", start: sv.series.start, rect: r ? clampRect(r, svFrame.size) : null });
  };
  // «Открыть склейку…» (task Р26): the stitching window of step 10 over the import, at the frames of the series.
  const stitchSeries: RecSeries | undefined = stitching === null ? undefined
    : analysis.roles.series.find((x) => x.start === stitching);
  const stitchBase = stitchSeries
    ? seriesSeed(stitchSeries, session.stitches.get(stitchSeries.start), analysis.rec.frames, image) : null;
  const stitchSeed: StitchSeed | null = stitchSeries && stitchBase ? {
    ...stitchBase,
    subtitle: sv?.subtitle(file, current?.name ?? "") ?? "",
    onDone: (e: StitchEdits) => {
      const r = seriesEditOf(e, stitchSeries);
      dispatch({ type: "stitch", start: stitchSeries.start, edit: r.edit, rect: r.rect });
      setStitching(null);
    },
  } : null;
  const fragCompare = !!fragCmp;
  // The image of the scene a fragment lies on, the left side of its comparison.
  const fragBase: CompareSide | null = (() => {
    if (!fv?.base) return null;
    if (fv.base.kind === "existing") {
      return { id: "scene", size: fv.base.size, url: fv.base.url, caption: `Сцена «${fv.scene}» · в сценарии`,
        alt: fv.scene };
    }
    const bf = analysis.rec.frames.find((x) => x.id === (fv.base as { frame: number }).frame);
    return bf ? frameSide(bf, image(bf.id), "в сцене") : null;
  })();
  const setFragRect = (r: Rect | null) => {
    if (!fv || !frame) return;
    const to = r ? clampRect(r, frame.size) : fragmentFound(model, fv.frame);
    const c = fragmentChoice(baseModel, model, fv.frame, r ? to : null);
    // The places drawn on the fragment move with its frame (card 19.24).
    if (to) dispatch({ type: "fragment", frame: fv.frame, choice: c, from: fv.rect, to });
  };
  /** A frame of a zone or a place kept where it must stay: inside its fragment, else inside the frame. */
  const keepIn = (r: Rect): Rect => {
    const box = marks.places.find((o) => o.key === pickedKey)?.box;
    return clampInto(r, box ?? { x: 0, y: 0, w: frame?.size.w ?? r.w, h: frame?.size.h ?? r.h });
  };
  // The places the frame of the fragment left outside: they go onto the scene (card 19.24).
  const outside = fv ? placesOutside(model, session, fv.frame) : [];
  const canDraw = onPart === null && !!surface && !!visit && !!frame && !skipped && !compare && !fragCompare
    && !extra.length;
  const marks = current && !extra.length && onPart === null
    ? overlaysOf(model, session, plan, current.key, visit)
    : { places: [], points: [], suggest: null };
  const pickedKey = picked && current && picked.row === current.key && picked.visit === (visit?.index ?? null)
    && marks.places.some((o) => o.key === picked.key) ? picked.key : null;
  const obj = pickedKey ? objectView(model, session, plan, pickedKey, visit) : null;
  const deletable = !!obj && (obj.kind === "addedZone" || obj.kind === "addedField"
    || (obj.kind === "zone" && obj.reaction === "Нет"));
  const pickPlace = (key: string | null) => {
    setPicked(key && current ? { row: current.key, visit: visit?.index ?? null, key } : null);
  };
  const placeRect = (key: string, rect: Rect) => {
    if (key.startsWith("added:")) dispatch({ type: "addedRect", id: Number(key.slice(6)), rect });
    else dispatch({ type: "rect", key, rect });
  };
  const removePlace = (key: string) => {
    if (key.startsWith("added:")) dispatch({ type: "drop", id: Number(key.slice(6)) });
    else dispatch({ type: "remove", key });
    setPicked(null);
  };
  const draw = (kind: DrawTool, rect: Rect) => {
    if (!surface || !visit) return;
    const id = session.added.reduce((n, x) => Math.max(n, x.id), 0) + 1;
    dispatch({ type: "add", place: { kind, owner: surface, visit: visit.index, rect } });
    setTool(null);
    pickPlace(`added:${id}`);
  };
  const isZone = obj?.kind === "zone" || obj?.kind === "addedZone";
  const hint = tool
    ? tool === "zone"
      ? "Новая зона · тяните от угла до угла · отпустите — зона выделится"
      : "Новое поле · тяните от угла до угла · отпустите — поле выделится"
    : obj
      ? `${isZone ? "Рамка зоны" : "Место поля"} · тяните — сдвинуть · маркеры — размер · стрелки — 1 px, `
        + `Shift — 10 px${deletable ? " · Delete — удалить" : ""} · Esc — к свойствам кадра`
      : visit && !compare ? keyHint(model, visit) : null;
  const gridClass = `tb-simed-recimport__grid${narrow ? " is-narrow" : ""}${narrow && overlay ? " is-overlay" : ""}`;

  // The parts of the recording and where each goes (cards 19.44–19.46); the stage of new scenes (card 19.42).
  const parts = showParts(plan)
    ? partNodes(model, plan, tree.map((t) => ({ key: t.key, visit: visitsOf(model, t.key)[0]?.index ?? 0 })))
    : null;
  const part = onPart !== null ? plan.parts.find((x) => x.index === onPart) ?? null : null;
  const stage = stageField(model, plan, session.stage);
  const stageNode = stage ? <StageField field={stage} onStage={(v) => dispatch({ type: "stage", stage: v })} /> : null;
  const setPart = (index: number, choice: PartChoice) => {
    const was = plan.parts.find((x) => x.index === index)?.choice;
    dispatch({ type: "part", part: index, choice });
    // A skipped part gives no scenes: its frames take the role «Пропустить», and back again.
    const frames = partFrames(model, analysis.passage.parts[index]);
    if (choice.kind === "skip" && was?.kind !== "skip") {
      dispatch({ type: "role", choices: frames.map((f) => [f, { kind: "skip" }] as const) });
    } else if (choice.kind !== "skip" && was?.kind === "skip") {
      dispatch({ type: "role", choices: frames.map((f) => [f, null] as const) });
    }
  };
  const side = (() => {
    if (upload && current && !part) {
      const own = visitScene(model, plan, current);
      const head = { ...rowHead(model, current, all, visit), ...(own ? { title: own.title } : {}) };
      return {
        props: (
          <div className="ou-stack ou-stack--gap-4">
            <Head head={head} path />
            <UploadPanel upload={upload} frame={frameId} />
          </div>
        ),
        visits: null,
        scene: null,
      };
    }
    if (part) {
      const c = part.choice;
      return {
        props: (
          <PartPanel
            head={partHead(model, plan, part.index)}
            options={partOptions(model, plan, part.index)}
            value={optionOfChoice(c)}
            name={c.kind === "new" ? (plan.devices.find((d) => d.key === `new:${part.index}`)?.name ?? "") : null}
            how={c.kind === "fit" ? c.how : null}
            onPick={(v) => setPart(part.index, choiceOfOption(v, c.kind === "fit" ? c.how : "pad"))}
            onName={(name) => setPart(part.index, { kind: "new", ...(name ? { name } : {}) })}
            onHow={(how) => { if (c.kind === "fit") setPart(part.index, { ...c, how }); }}
            stage={stageNode}
          />
        ),
        visits: null,
        scene: null,
      };
    }
    if (!current) return { props: null, visits: null, scene: null };
    if (extra.length) {
      const no = (k: string) => all.findIndex((r) => r.key === k) + 1;
      const rows = [...chosen].sort((a, b) => no(a) - no(b));
      return {
        props: (
          <MultiPanel
            path={multiPath(rows.map(no), all.length)}
            rows={rows.map((k) => ({ no: no(k), line: multiLine(all.find((r) => r.key === k)!) }))}
            onUp={() => move(-1)}
            onDown={() => move(1)}
          />
        ),
        visits: null,
        scene: null,
      };
    }
    if (obj && pickedKey) {
      return {
        props: (
          <ObjectPanel
            view={obj}
            onRect={(r) => placeRect(pickedKey, keepIn(r))}
            onReset={() => dispatch({ type: "rect", key: pickedKey, rect: null })}
            onConfirm={() => dispatch({ type: "confirm", key: pickedKey })}
            onRemove={() => removePlace(pickedKey)}
          />
        ),
        visits: null,
        scene: null,
      };
    }
    if (sv) {
      const roles = roleSelect(model, baseModel, current.key);
      return {
        props: (
          <SeriesPanel
            view={sv}
            name={current.name}
            roles={roles}
            nameField={nameField(model, session, plan, current)}
            onRole={(value) => { if (roles) pick(roles.frames, value, null); }}
            onArea={setArea}
            onName={(name) => dispatch({ type: "name", row: current.key, name })}
            onStitch={() => setStitching(sv.series.start)}
          />
        ),
        visits: null,
        scene: null,
      };
    }
    const own = visitScene(model, plan, current);
    const head = { ...rowHead(model, current, all, visit), ...(own ? { title: own.title } : {}) };
    const isReturn = !!visit && !visit.first;
    const roles = roleSelect(model, baseModel, current.key);
    const field = nameField(model, session, plan, current);
    const r = model.analysis.roles.roles.get(frameId);
    // A scene row and a visit made the final stand for a scene: no scene to choose, no difference (cards 19.22, 19.34).
    const ownScene = current.role === "scene" || current.role === "visit";
    const sceneKind = !ownScene && (r?.kind === "candidate" || r?.kind === "fragment") ? r.kind : null;
    // A candidate of an element names its element, not a scene (card 19.60).
    const ofElement = !isReturn ? elementSelect(model, plan, frameId) : null;
    const scenes = sceneKind && !isReturn && !ofElement ? sceneSelect(model, plan, frameId, sceneKind) : null;
    const layer = layerFields(model, plan, frameId);
    const sceneDesc = sceneKind === "fragment"
        ? "Фрагмент станет скрытым элементом этой сцены, клик, открывший его, — реакцией «Показать»"
        : !ownScene && r?.kind === "candidate" ? `Разбор: отличие ${differenceWords(r.difference)}` : null;
    const lines = visitLines(model, current.key);
    const events = visit ? eventLines(model, plan, visit) : [];
    const ret = isReturn && visit ? returnRole(model, plan, current, visit) : null;
    const arrival = visit ? arrivalField(model, plan, visit) : null;
    const suggest = suggestField(model, plan, frameId);
    const fin = finalView(model, plan, ruleName, current, visit);
    const make = fin.make;
    const under = (
      <>
        {visit && hasControlKey(model, visit) && <Text variant="caption" tone="muted">{KEY_NOTE}</Text>}
        {make && (
          <MakeFinal
            onMake={() => {
              dispatch({ type: "final", final: make });
              // The marked final is selected: a visit made a scene stands as a row of its own (card 19.34).
              select(make.kind === "visit" ? `visit:${make.visit}` : `scene@${make.first}`);
            }}
          />
        )}
      </>
    );
    const props = (
      <div className="ou-stack ou-stack--gap-4">
        <Head head={head} path={!sceneBlk} />
        {own ? (
          <Field label="Роль" desc={own.desc}><Text variant="body-s">{own.text}</Text></Field>
        ) : ret ? (
          <Field label="Роль" desc={ret.desc}><Text variant="body-s">{ret.text}</Text></Field>
        ) : roles ? (
          <RoleField
            select={roles}
            desc={baseModel.analysis.roles.roles.get(frameId)?.kind === "candidate" && current.role === "fragment"
              ? CROP_ROLE_NOTE : roleDesc(model, plan, current)}
            onPick={(value) => {
              const target = value === "candidate" || value === "fragment"
                ? (scenes?.value ?? ofElement?.scene ?? earlierScenes(model, roles.frames[0]).slice(-1)[0]?.first
                  ?? null) : null;
              pick(roles.frames, value, target);
            }}
          />
        ) : (
          <Field label="Роль"><Text variant="body-s">{ROLE_TEXT[current.role].name}</Text></Field>
        )}
        {fv && (
          <RectField
            label="Рамка фрагмента"
            rect={fv.rect}
            found={fv.foundText}
            fitted={fv.fitted}
            back="Вернуть найденную рамку"
            onRect={setFragRect}
            onReset={() => setFragRect(null)}
          />
        )}
        {field && (!isReturn || own) && (
          <NameInput field={field} onName={(name) => dispatch({ type: "name", row: current.key, name })} />
        )}
        {arrival && <Field label="Как пришёл" desc={arrival.desc}><Text variant="body-s">{arrival.text}</Text></Field>}
        {suggest && (
          <Field label="Автодополнение" desc={suggest.desc}><Text variant="body-s">{suggest.text}</Text></Field>
        )}
        {fin.field && <FinalField field={fin.field} onReset={() => dispatch({ type: "final", final: null })} />}
        {stageNode}
        {layer && (
          <>
            <Field label="Сцена">
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                <Text variant="body-s">{layer.scene}</Text>
                <Tag size="s" tone="neutral">в сценарии</Tag>
              </div>
            </Field>
            <Field label="Элемент" desc={layer.desc}>
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                <Text variant="body-s">{layer.element}</Text>
                <Tag size="s" tone="neutral">в сценарии</Tag>
              </div>
            </Field>
          </>
        )}
        {scenes && !layer && (
          <SceneField
            value={scenes.value}
            options={scenes.options}
            desc={sceneDesc}
            image={image}
            onPick={(firstFrame) => pick([frameId], sceneKind!, firstFrame)}
          />
        )}
        {ofElement && (
          <SceneField
            label="Элемент"
            value={ofElement.value}
            options={ofElement.options}
            desc={ofElement.desc}
            image={image}
            onPick={(first) => {
              if (typeof first !== "number") return;
              dispatch({ type: "role",
                choices: [[frameId, choiceOf(baseModel, frameId, "candidate", ofElement.scene, first)]] });
            }}
          />
        )}
        {fv && <CompareButton on={fragCompare} onToggle={() => setCmpRow(fragCompare ? null : current.key)} />}
        {!sceneBlk && lines.length <= 1 && (
          <Field label="События" desc={skipped ? "Действия на пропущенном кадре — в отчёт"
            : ofElement ? ELEMENT_EVENTS_NOTE : null}>
            <div className="ou-stack ou-stack--gap-2">
              <Events lines={events} />
              {under}
            </div>
          </Field>
        )}
        {block?.of === "element" && block.kind === "candidate" && (
          <div className="ou-stack ou-stack--gap-2">
            <div className="ou-stack ou-stack--row">
              <Button variant="secondary" size="s" leadingIcon={<Icon name="image" />}
                onClick={() => dispatch({ type: "image", first: block.first, frame: frameId })}>
                Использовать в элементе
              </Button>
            </div>
            <Text variant="caption" tone="muted">{block.tip}</Text>
          </div>
        )}
      </div>
    );
    const onVisit = (l: VisitLine) => {
      dispatch({ type: "visit", visit: l.visit.index, row: l.row });
      setPicked(null);
    };
    const visits = sceneBlk || lines.length > 1
      ? <Visits lines={lines} current={visit?.index ?? null} events={events} actions={under} onVisit={onVisit} />
      : null;
    const scene = sceneBlk ? (
      <ScenePart
        block={sceneBlk}
        onUse={() => dispatch({ type: "image", first: sceneBlk.first, frame: frameId })}
        onCrop={() => cropRow(`frame:${frameId}`)}
      />
    ) : null;
    return { props, visits, scene };
  })();
  const hasBlock = side.visits !== null;
  const uncut = uncutLine(model, session);
  const banners = importBanners(model, plan);
  const scale = scaleLine(model, plan);

  return (
    <>
      <ModalDialog
        open
        onClose={upload ? haltUpload : requestClose}
        closeOnEsc={false}
        closeOnBackdrop={false}
        size="xl"
        className="tb-simed-preview tb-simed-recmodal"
        icon={<Icon name="film" size={20} />}
        iconTone="info"
        title="Импорт записи прохода"
        description={windowDesc(file, analysis.rec)}
        footerAlign="between"
        footer={(
          <>
            {upload ? <UploadProgress upload={upload} /> : (
              <div className="ou-stack ou-stack--gap-0">
                {uncut && <Text variant="body-s" tone="warning">{uncut}</Text>}
                {seriesProblems(model).map((l) => <Text key={l} variant="body-s" tone="warning">{l}</Text>)}
                {summaryLines(plan, analysis.rec.name, twin).map((l) => (
                  <Text key={l} variant="body-s" tone="muted">{l}</Text>
                ))}
              </div>
            )}
            {upload ? (
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                <Button variant="secondary" onClick={haltUpload}>Отменить загрузку</Button>
                {upload.error && (
                  <Button variant="primary" leadingIcon={<Icon name="rotate-cw" />} onClick={() => void runImport()}>
                    Повторить
                  </Button>
                )}
              </div>
            ) : (
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                <Button variant="secondary" onClick={requestClose}>Отмена</Button>
                <Button
                  variant="primary"
                  leadingIcon={<Icon name="check" />}
                  disabled={pending || uncut !== null
                    || plan.scenes.length + plan.zones.length + plan.keys.length === 0}
                  onClick={() => void runImport()}
                >
                  Импортировать
                </Button>
              </div>
            )}
          </>
        )}
      >
        <div className="tb-simed-recimport">
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2 ou-stack--wrap">
            {scale && (
              <ScaleLine
                dpr={session.dpr ?? analysis.dpr}
                screen={scale.screen}
                device={scale.device}
                fits={scale.fits}
                onDpr={(dpr) => dispatch({ type: "dpr", dpr })}
              />
            )}
            {!scale && plan.devices.map((d) => (
              <div
                key={`${d.name}:${d.parts.join(",")}`}
                className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2"
              >
                <span className="tb-simed-phead__ico"><Icon name="monitor" size={16} /></span>
                <Text variant="body-s">{`Устройство: ${d.name} · сцена ${d.screen.w} × ${d.screen.h}`}</Text>
                {d.existing !== null && <Tag size="s" tone="success">совпадает с кадрами</Tag>}
              </div>
            ))}
            <span className="ou-grow" />
            <span className="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--wrap">
              {roleCounts(model).map(({ role, count }) => (
                <Tag key={role} size="s" tone={ROLE_TEXT[role].tone}>{`${ROLE_TEXT[role].tag} · ${count}`}</Tag>
              ))}
            </span>
          </div>
          <Banners items={banners} />
          <div className="tb-simed-recimport__cols">
            <div className={gridClass}>
              <div className="tb-simed-recimport__list">
                {narrow && (
                  <div className="tb-simed-recrailhead">
                    <IconButton
                      icon={<Icon name="panel-left-open" size={16} />}
                      aria-label="Развернуть список поверх кадра"
                      title="Развернуть список поверх кадра"
                      size="s"
                      aria-pressed={overlay}
                      onClick={() => setOverlay((o) => !o)}
                    />
                    <Text variant="caption" tone="muted">{`Строк ${all.length}`}</Text>
                  </div>
                )}
                <RowTree
                  rows={tree}
                  selected={part ? "" : current?.key ?? ""}
                  extra={extra}
                  collapsed={session.collapsed}
                  image={image}
                  reordered={session.order !== null}
                  renaming={renaming}
                  nameOf={nameOf}
                  onSelect={select}
                  onFold={(row, open) => dispatch({ type: "fold", row, open })}
                  onMenu={(row, at) => { if (!upload) setMenu({ row, at }); }}
                  onRename={(row) => { if (!upload) setRenaming(row); }}
                  onCommitName={commitName}
                  onDrop={(row, after) => { if (!upload) drop(row, after); }}
                  onDragStart={(row) => {
                    const movable = (k: string) => all.find((r) => r.key === k)?.fixed === null;
                    dragged.current = chosen.includes(row) ? chosen.filter(movable) : [row];
                  }}
                  onResetOrder={() => dispatch({ type: "order", order: null, moved: [] })}
                  parts={parts}
                  selectedPart={part ? part.index : null}
                  onPart={(i) => { setPartSel(i); setPicked(null); setTool(null); }}
                  upload={upload ? uploadTags(model, upload) : null}
                />
              </div>
              <div className="tb-simed-recimport__frame">
                {upload ? (
                  frame && <FrameView frame={frame} url={image(frame.id)} dim={false} />
                ) : compare ? (
                  <CompareView
                    left={frameSide(imageFrame!, image(imageFrame!.id), sceneBlk ? "в сцене" : "в элементе")}
                    right={frameSide(frame!, image(frame!.id), "кандидат")}
                    rects={differenceRects(diff)}
                    notes={[compareNote(diff), sceneBlk
                      ? `Пока не использован в сцене, в ней остаётся кадр ${imageFrame!.id}; `
                        + `кадр ${frame!.id} в сценарий не попадёт`
                      : `Пока не использован в элементе, в нём остаётся кадр ${imageFrame!.id}; `
                        + `кадр ${frame!.id} в сценарий не попадёт`]}
                    loupe={loupe}
                    onLoupe={setLoupe}
                  />
                ) : fragCmp && fv && frame && fragBase ? (
                  <CompareView
                    left={fragBase}
                    right={frameSide(frame, image(frame.id), "фрагмент")}
                    rects={fragCmp.outside}
                    notes={[fragCmp.note, "«Сравнить со сценой» ещё раз — снова один кадр с рамкой"]}
                    loupe={loupe}
                    onLoupe={setLoupe}
                    fragment={{ rect: fv.rect, onRect: setFragRect }}
                  />
                ) : sv && svFrame ? (
                  <SeriesCenter view={sv} frame={svFrame} url={image(svFrame.id)} pano={pano} points={svPoints}
                    onArea={setArea}
                    onStitch={() => setStitching(sv.series.start)} />
                ) : fv && frame ? (
                  <>
                    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                      <SegmentedControl
                        size="s"
                        aria-label="Показ фрагмента"
                        value={fv.cut ? "cut" : "full"}
                        items={[
                          { value: "cut", label: "Вырезка", icon: <Icon name="crop" size={16} /> },
                          { value: "full", label: "Полный кадр", icon: <Icon name="maximize" size={16} /> },
                        ]}
                        onChange={(v) => dispatch({ type: "cut", frame: fv.frame, cut: v === "cut" })}
                      />
                      <Text variant="body-s" tone="muted">
                        {hint && obj ? hint : fv.cut
                          ? `Вырезано из кадра ${frame.id} · ${fv.rect.w} × ${fv.rect.h} · зоны и поля — от угла `
                            + "вырезанной части"
                          : "Вырезка отменена · Рамка фрагмента · тяните — сдвинуть · маркеры — размер · стрелки — "
                            + "1 px, Shift — 10 px"}
                      </Text>
                    </div>
                    <FrameEdit
                      frame={frame}
                      url={image(frame.id)}
                      places={marks.places}
                      points={marks.points}
                      suggest={marks.suggest}
                      selected={pickedKey}
                      hint={obj ? null : hint}
                      tool={canDraw ? tool : null}
                      canDraw={canDraw}
                      onTool={(t) => { setPicked(null); setTool(t); }}
                      onSelect={pickPlace}
                      onRect={(key, r) => (key === FRAGMENT_KEY ? setFragRect(r) : placeRect(key, r))}
                      onDraw={draw}
                      outside={outside.map((x) => ({
                        key: `added:${x.id}`,
                        text: `${x.kind === "zone" ? "Зона вышла" : "Поле вышло"} из фрагмента — будет на сцене`,
                      }))}
                      view={fv.cut ? fv.rect : undefined}
                      fragment={fv.cut ? null : { rect: fv.rect, handles: !pickedKey }}
                    />
                  </>
                ) : (
                  <>
                    {skipped && (
                      <Text variant="body-s" tone="muted">
                        Кадр в сценарий не идёт: не загружается, ни сцены, ни кандидата не даёт
                      </Text>
                    )}
                    {!frame && current?.image && (
                      <FrameView frame={{ id: 0, size: { w: current.image.w, h: current.image.h } }}
                        url={current.image.url} alt={current.name} />
                    )}
                    {frame && (
                      <FrameEdit
                        frame={frame}
                        url={image(frame.id)}
                        dim={skipped}
                        places={marks.places}
                        points={marks.points}
                        suggest={marks.suggest}
                        selected={pickedKey}
                        hint={hint}
                        tool={canDraw ? tool : null}
                        canDraw={canDraw}
                        onTool={(t) => { setPicked(null); setTool(t); }}
                        onSelect={pickPlace}
                        onRect={placeRect}
                        onDraw={draw}
                      />
                    )}
                  </>
                )}
              </div>
              <div className={`tb-simed-recimport__side${hasBlock ? " has-block" : ""}`}>
                <div className="tb-simed-recimport__props">{side.props}</div>
                {hasBlock && <div className="tb-simed-recimport__visits">{side.visits}</div>}
                {side.scene && <div className="tb-simed-recimport__scene">{side.scene}</div>}
              </div>
            </div>
          </div>
        </div>
      </ModalDialog>
      {stitchSeed && (
        <StitchDialog sceneTitle="" wantShot={false} seed={stitchSeed} onClose={() => setStitching(null)} />
      )}
      {menu && (
        <PopupMenu
          label="Действия строки"
          entries={menuEntries(menu.row)}
          at={menu.at}
          onCommand={runMenu}
          onClose={() => setMenu(null)}
        />
      )}
      <ModalDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        closeOnEsc={false}
        size="m"
        icon={<Icon name="triangle-alert" size={20} />}
        iconTone="warning"
        title="Закрыть импорт без создания сцен?"
        description={`«${file}»`}
        footer={(
          <>
            <Button variant="secondary" autoFocus onClick={() => setConfirm(false)}>Вернуться к импорту</Button>
            <Button variant="destructive" onClick={() => { setConfirm(false); onClose(); }}>
              Закрыть без импорта
            </Button>
          </>
        )}
      >
        <div className="ou-stack ou-stack--gap-2">
          <Text variant="body-s">{closeText(edits)}</Text>
          <Text variant="body-s" tone="muted">
            Сценарий не изменится. Запись можно открыть снова — разбор начнётся с начала.
          </Text>
        </div>
      </ModalDialog>
    </>
  );
}

/** Under the events of a candidate of an element: where what was done on it goes (card 19.60). */
const ELEMENT_EVENTS_NOTE = "Зоны, места полей и клик, закрывший окно, с кадра-кандидата ложатся на элемент: "
  + "своего элемента кандидат не даёт";

/** The line under the role of a candidate that «Вырезать элемент» made a fragment (card 19.43). */
const CROP_ROLE_NOTE = "Роль сменила кнопка «Вырезать элемент»; вернуть кадр в кандидаты — роль «Кандидат на замену» "
  + "или Ctrl+Z";

/** The line over the comparison: «Отличается одна область 120 × 32 px», «Кадры различаются во многих местах». */
function compareNote(d: Difference | null): string {
  if (!d) return "Кадры не сравнить: один из них не читается";
  if (d.many) return "Кадры различаются во многих местах";
  if (!d.regions.length) return "Кадры совпадают";
  if (d.regions.length === 1) return `Отличается одна область ${d.regions[0].w} × ${d.regions[0].h} px`;
  return `Отличаются области: ${d.regions.length}`;
}
