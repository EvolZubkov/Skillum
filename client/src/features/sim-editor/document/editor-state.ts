/**
 * @module features/sim-editor/document/editor-state
 * @description The state of the scenario editor window (plan Э2, decision Э2-4): the history of the
 * document, the version last saved (to tell unsaved edits), the one selection the tree, the canvas,
 * the inspector and the problems panel share, and the largest scene number issued in the session
 * (decision 61). A pure reducer: the React window keeps it in `useReducer`.
 *
 * Stage Э3 (decisions Э3-4, Э3-5): several objects of one scene can be selected at once — `group` holds them all,
 * the primary `selection` among them is the one the inspector shows; `vertex` is the selected vertex of the
 * selected polygon zone; `clipboard` is the window's own clipboard of objects. While an object is dragged, its frames
 * go to `preview`, not into the history (decision Э3-3): the canvas draws {@link shownDocument}, and releasing the
 * pointer records the whole drag as one edit.
 *
 * Stage Э4: typing into one property — the rules of a field — is one edit, however many changes the typing makes: an
 * edit with a `merge` key equal to the key of the edit just before replaces it instead of adding another (plan Э4,
 * task 2). The kind of a field changes through its own action: what the former kind had goes to `kindStash`, which
 * lives as long as the window (decision 95).
 *
 * Recording import, stage И2, task Р12: the draft marks of an import (`../recording/marks`) live beside the history,
 * not in it — a mark pins the object it is about, so undoing an edit wakes it without the history knowing. A change of
 * the marks («Границы верны» and the like) is an unsaved edit too: the window compares them with the saved ones.
 */
import type { Scenario } from "@shared/sim/contract";
import { findTransition } from "@shared/sim/transitions";
import { createHistory, pushHistory, redoHistory, undoHistory, type History } from "./history";
import { allSceneIds, maxSerial } from "./ids";
import { commandAt, modeTargets, scopeCommands } from "./consoles";
import { changeFieldKind, type FieldKind, type KindStash } from "./fields";
import type { ObjectClipboard } from "./objects";
import type { ImportMark } from "../recording/marks";
import { sameSelection, type Selection } from "./selection";

/** The window state. */
export interface EditorState {
  history: History<Scenario>;
  /** The document as last saved or loaded; the edits are unsaved while the present differs. */
  baseline: Scenario;
  selection: Selection | null;
  /** The largest `scene-N` number issued in this session. */
  sceneSerial: number;
  /** Every selected object when more than one is selected, the primary `selection` among them; else empty. */
  group: Selection[];
  /** The selected vertex of the selected polygon zone, or `null`. */
  vertex: number | null;
  /** The clipboard of objects: what «Копировать» and «Вырезать» put there. */
  clipboard: ObjectClipboard | null;
  /** The document as a drag in progress shows it; `null` — no drag. */
  preview: Scenario | null;
  /** The `merge` key of the last edit, while nothing else has happened since; else `null`. */
  mergeKey: string | null;
  /** What the fields had in the kinds they left during the session (decision 95). */
  kindStash: KindStash;
  /** The draft marks of imports (plan И2, task Р12). */
  marks: ImportMark[];
  /** The marks as last saved or loaded. */
  marksBaseline: ImportMark[];
}

/** What the window can do to its state. */
export type EditorAction =
  /** An edit: `run` builds the new document, `null` — the command does not apply. */
  | {
    type: "apply"; label: string; run: (s: Scenario) => Scenario | null; select?: Selection | null; group?: Selection[];
    /** Edits with the same key in a row are one edit: the later replaces the earlier in the history. */
    merge?: string;
  }
  /** Changes the kind of a field (decision 95): one edit, the former kind goes to the stash. */
  | { type: "fieldKind"; field: string; kind: FieldKind }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "select"; where: Selection | null }
  /** Several objects of one scene: a selection frame, «Выделить всё на сцене»; the last one is the primary. */
  | { type: "selectMany"; items: Selection[] }
  /** Shift-click: adds the object to the selection or takes it out. */
  | { type: "toggleSelect"; where: Selection }
  /** A vertex of the selected polygon zone, or none. */
  | { type: "selectVertex"; index: number | null }
  | { type: "setClipboard"; clip: ObjectClipboard | null }
  /** A frame of a drag: `run` builds it from the present document; it is shown, not recorded. */
  | { type: "preview"; run: (s: Scenario) => Scenario | null }
  /** The drag was cancelled (Esc): back to the present document. */
  | { type: "endPreview" }
  /** The document was saved as the draft: it becomes the baseline; `marks` — the marks saved with it. */
  | { type: "saved"; scenario: Scenario; marks?: ImportMark[] }
  /** A document read from the server: the history starts over. */
  | { type: "load"; scenario: Scenario; marks?: ImportMark[] }
  /**
   * The draft marks of imports change: an import adds some, a confirmation takes one away (plan И2); `saved` — they are
   * what the server now holds (the saved version loaded, the published one returned, the draft published).
   */
  | { type: "marks"; marks: ImportMark[]; saved?: boolean };

/**
 * The state of a window that has just opened a document.
 *
 * @param scenario - The document.
 * @param opts - `saved: false` — the document was never saved (a new scenario, card 2.1): it opens
 *   with unsaved edits, so the baseline is a copy that the present never is; `marks` — the draft marks read with it.
 * @returns The state.
 */
export function initEditorState(scenario: Scenario, opts: { saved?: boolean; marks?: ImportMark[] } = {}): EditorState {
  const marks = opts.marks ?? [];
  return {
    history: createHistory(scenario),
    baseline: opts.saved === false ? { ...scenario } : scenario,
    selection: null,
    sceneSerial: maxSerial(allSceneIds(scenario), "scene-"),
    group: [],
    vertex: null,
    clipboard: null,
    preview: null,
    mergeKey: null,
    kindStash: {},
    marks,
    marksBaseline: marks,
  };
}

/**
 * Whether the document has edits not saved as the draft.
 *
 * @param st - The state.
 * @returns `true` while the present document is not the baseline, or the marks are not the saved ones.
 */
export function isDirty(st: EditorState): boolean {
  return st.history.present !== st.baseline || st.marks !== st.marksBaseline;
}

/**
 * Whether the object a selection names still exists in the document.
 *
 * @param s - The document.
 * @param w - The selection.
 * @returns `true` when the object is there.
 */
export function selectionExists(s: Scenario, w: Selection): boolean {
  const device = "device" in w ? s.variants.find((v) => v.id === w.device) : undefined;
  const scene = "scene" in w ? device?.scenes.find((x) => x.id === w.scene) : undefined;
  switch (w.kind) {
    case "scenario":
    case "look":
      return true;
    case "section":
      return (w.device === undefined || device !== undefined) && (w.console === undefined || (s.consoles ?? []).some((c) => c.id === w.console));
    case "sceneFolder":
      return device !== undefined;
    case "goal":
      return s.goal !== undefined;
    case "goalCheck":
      return (s.goal?.checks.length ?? 0) > w.index;
    case "field":
      return (s.fields ?? []).some((f) => f.id === w.field);
    case "operation":
      return (s.operations ?? []).some((o) => o.id === w.operation);
    case "media":
      return s.media.some((m) => m.id === w.media);
    case "mediaFolder":
      return (s.mediaFolders ?? []).some((f) => f.id === w.folder);
    case "font":
      return (s.fonts ?? []).some((f) => f.id === w.font);
    case "stage":
      return (s.stages ?? []).some((x) => x.id === w.stage);
    case "device":
      return device !== undefined;
    case "scene":
    case "focusOrder":
      return scene !== undefined;
    case "element":
      return (scene?.elements ?? []).some((e) => e.id === w.element);
    case "zone":
      return (scene?.zones ?? []).some((z) => z.id === w.zone);
    case "key":
      return (scene?.keys ?? []).some((k) => k.id === w.key);
    case "fieldPlace":
      return (scene?.fields ?? []).some((f) => f.field === w.field);
    case "route":
      return (device?.routes ?? []).some((r) => r.id === w.route);
    case "milestone":
      return (device?.routes ?? []).some((r) => r.id === w.route && r.milestones.some((m) => m.id === w.milestone));
    case "scenePair":
      return [w.a, w.b].every((id) => (device?.scenes ?? []).some((x) => x.id === id));
    case "exit":
      return !!device && findTransition(s, device, w.scene, w.source, w.branch, w.effect) !== undefined;
    case "menu":
      return (s.menus ?? []).some((m) => m.id === w.menu);
    case "menuPlace":
      return (scene?.menus ?? []).some((m) => m.menu === w.menu);
    case "menuLevel":
      return (scene?.menus ?? []).some((m) => m.menu === w.menu && (m.levels ?? []).some((l) => l.item === w.level));
    case "console": {
      const c = (s.consoles ?? []).find((x) => x.id === w.console);
      return !!c && (w.mode === undefined || c.modes.some((m) => m.id === w.mode));
    }
    case "consoleCommand": {
      const c = (s.consoles ?? []).find((x) => x.id === w.console);
      return !!c && commandAt(c, w.command) !== undefined;
    }
    case "consolePlace":
      return (scene?.consoles ?? []).some((p) => p.console === w.console);
    case "consoleScope": {
      const c = (s.consoles ?? []).find((x) => x.id === w.console);
      const mc = c && scopeCommands(c, w.mode ?? { everywhere: true })?.find((x) => x.command === w.command);
      if (!c || !mc) return false;
      const targets = modeTargets(c, mc);
      return w.to === undefined ? !targets.length : targets.includes(w.to);
    }
    case "event": {
      if (!scene) return false;
      if (w.event === "enter") return true;
      const at = w.event.indexOf(":");
      const id = w.event.slice(at + 1);
      const kind = w.event.slice(0, at);
      if (kind === "zone") return (scene.zones ?? []).some((z) => z.id === id);
      if (kind === "key") return (scene.keys ?? []).some((k) => k.id === id);
      if (kind === "menu") {
        const [menu, item] = id.split("/");
        return (s.menus ?? []).some((m) => m.id === menu && m.items.some((it) => it.id === item));
      }
      if (kind === "over") return (scene.menus ?? []).some((m) => m.menu === id.split("/")[0]);
      return (scene.fields ?? []).some((f) => f.field === id);
    }
  }
}

/**
 * Keeps the selection while its object exists.
 *
 * @param s - The document.
 * @param w - The selection.
 * @returns The selection or `null`.
 */
function keepSelection(s: Scenario, w: Selection | null): Selection | null {
  if (!w) return null;
  if (selectionExists(s, w)) return w;
  return w.kind === "consoleScope" ? nearScope(s, w) : null;
}

/**
 * Where the selection of a graph command goes when an edit took it away (stage К2, task 6): the reactions of an arrow
 * now lead into another mode, or into none, or the command left the mode. The same command in the same mode stays
 * selected — as its first arrow, or as a command on the spot; a command gone leaves its mode selected.
 *
 * @param s - The document.
 * @param w - The selection that no longer names anything.
 * @returns The nearest selection, or `null`.
 */
function nearScope(s: Scenario, w: Extract<Selection, { kind: "consoleScope" }>): Selection | null {
  const c = (s.consoles ?? []).find((x) => x.id === w.console);
  if (!c) return null;
  const mc = scopeCommands(c, w.mode ?? { everywhere: true })?.find((x) => x.command === w.command);
  if (!mc) return w.mode !== undefined && c.modes.some((m) => m.id === w.mode) ? { kind: "console", console: c.id, mode: w.mode } : { kind: "console", console: c.id };
  const { to: _to, ...rest } = w;
  const targets = modeTargets(c, mc);
  return targets.length ? { ...rest, to: targets[0] } : rest;
}

/**
 * The document the window shows: the frame of a drag in progress, or the present document.
 *
 * @param st - The state.
 * @returns The document.
 */
export function shownDocument(st: EditorState): Scenario {
  return st.preview ?? st.history.present;
}

/**
 * Every selected object: the group, or the one selection.
 *
 * @param st - The state.
 * @returns The selected objects, the primary last.
 */
export function selectedObjects(st: EditorState): Selection[] {
  if (st.group.length > 0) return st.group;
  return st.selection ? [st.selection] : [];
}

/**
 * A group as the state keeps it: one object or none is no group.
 *
 * @param items - The objects.
 * @returns The group.
 */
function asGroup(items: Selection[]): Selection[] {
  return items.length > 1 ? items : [];
}

/**
 * The vertex index while it still names a vertex of the selected polygon zone.
 *
 * @param s - The document.
 * @param w - The selection.
 * @param vertex - The index.
 * @returns The index or `null`.
 */
function keepVertex(s: Scenario, w: Selection | null, vertex: number | null): number | null {
  if (vertex === null || !w || w.kind !== "zone") return null;
  const z = s.variants.find((v) => v.id === w.device)?.scenes.find((x) => x.id === w.scene)?.zones?.find((x) => x.id === w.zone);
  return z && z.shape === "polygon" && vertex < z.points.length ? vertex : null;
}

/**
 * The reducer of the window state.
 *
 * @param st - The state.
 * @param a - The action.
 * @returns The new state; the same object when nothing changed.
 */
export function editorReducer(st: EditorState, a: EditorAction): EditorState {
  const next = reduce(st, a);
  if (a.type === "apply" && next !== st) return { ...next, mergeKey: a.merge ?? null };
  return next.mergeKey === null || a.type === "apply" || a.type === "preview" || a.type === "endPreview" ? next : { ...next, mergeKey: null };
}

/**
 * The reducer proper, without the bookkeeping of the `merge` key.
 *
 * @param st - The state.
 * @param a - The action.
 * @returns The new state; the same object when nothing changed.
 */
function reduce(st: EditorState, a: EditorAction): EditorState {
  switch (a.type) {
    case "fieldKind": {
      const r = changeFieldKind(st.history.present, a.field, a.kind, st.kindStash);
      if (!r) return st;
      return { ...st, history: pushHistory(st.history, r.scenario, "Изменить вид поля"), kindStash: r.stash, preview: null };
    }
    case "apply": {
      const next = a.run(st.history.present);
      if (!next || next === st.history.present) return st.preview ? { ...st, preview: null } : st;
      const group = (a.group ?? (a.select === undefined ? st.group : [])).filter((w) => selectionExists(next, w));
      // When the primary object of a group is gone, the last one that survived becomes the primary.
      const selection = keepSelection(next, a.group?.length ? a.group[a.group.length - 1] : a.select === undefined ? st.selection : a.select)
        ?? group[group.length - 1] ?? null;
      // Typing on in the same property: the edit replaces the one before it, the history does not grow.
      const merged = a.merge !== undefined && a.merge === st.mergeKey && st.history.past.length > 0;
      return {
        ...st,
        history: merged ? { ...st.history, present: next, future: [] } : pushHistory(st.history, next, a.label),
        selection,
        sceneSerial: Math.max(st.sceneSerial, maxSerial(allSceneIds(next), "scene-")),
        group: asGroup(group),
        vertex: a.select === undefined && !a.group ? keepVertex(next, selection, st.vertex) : null,
        preview: null,
      };
    }
    case "undo":
    case "redo": {
      const history = a.type === "undo" ? undoHistory(st.history) : redoHistory(st.history);
      if (history === st.history) return st;
      const survivors = st.group.filter((w) => selectionExists(history.present, w));
      const selection = keepSelection(history.present, st.selection) ?? survivors[survivors.length - 1] ?? null;
      return {
        ...st, history, selection, preview: null,
        group: asGroup(survivors),
        vertex: keepVertex(history.present, selection, st.vertex),
      };
    }
    case "select":
      return { ...st, selection: a.where, group: [], vertex: null };
    case "selectMany": {
      const items = a.items.filter((w, i) => a.items.findIndex((x) => sameSelection(x, w)) === i);
      return { ...st, selection: items[items.length - 1] ?? null, group: asGroup(items), vertex: null };
    }
    case "toggleSelect": {
      const now = selectedObjects(st);
      const has = now.some((w) => sameSelection(w, a.where));
      const items = has ? now.filter((w) => !sameSelection(w, a.where)) : [...now, a.where];
      return { ...st, selection: items[items.length - 1] ?? null, group: asGroup(items), vertex: null };
    }
    case "selectVertex":
      return { ...st, vertex: keepVertex(st.history.present, st.selection, a.index) };
    case "setClipboard":
      return { ...st, clipboard: a.clip };
    case "preview": {
      const frame = a.run(st.history.present);
      return { ...st, preview: frame && frame !== st.history.present ? frame : null };
    }
    case "endPreview":
      return st.preview ? { ...st, preview: null } : st;
    case "saved":
      return { ...st, baseline: a.scenario, marksBaseline: a.marks ?? st.marks };
    case "marks":
      if (a.saved) return { ...st, marks: a.marks, marksBaseline: a.marks };
      return a.marks === st.marks ? st : { ...st, marks: a.marks };
    case "load":
      return {
        ...initEditorState(a.scenario, { marks: a.marks }),
        sceneSerial: Math.max(st.sceneSerial, maxSerial(allSceneIds(a.scenario), "scene-")),
        clipboard: st.clipboard,
        kindStash: st.kindStash,
      };
  }
}
