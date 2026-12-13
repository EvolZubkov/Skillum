/**
 * @module features/sim-editor/document/editor-state
 * @description The state of the scenario editor window (plan Э2, decision Э2-4): the history of the
 * document, the version last saved (to tell unsaved edits), the one selection the tree, the canvas,
 * the inspector and the problems panel share, and the largest scene number issued in the session
 * (decision 61). A pure reducer: the React window keeps it in `useReducer`.
 */
import type { Scenario } from "@shared/sim/contract";
import { createHistory, pushHistory, redoHistory, undoHistory, type History } from "./history";
import { allSceneIds, maxSerial } from "./ids";
import type { Selection } from "./selection";

/** The window state. */
export interface EditorState {
  history: History<Scenario>;
  /** The document as last saved or loaded; the edits are unsaved while the present differs. */
  baseline: Scenario;
  selection: Selection | null;
  /** The largest `scene-N` number issued in this session. */
  sceneSerial: number;
}

/** What the window can do to its state. */
export type EditorAction =
  /** An edit: `run` builds the new document, `null` — the command does not apply. */
  | { type: "apply"; label: string; run: (s: Scenario) => Scenario | null; select?: Selection | null }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "select"; where: Selection | null }
  /** The document was saved as the draft: it becomes the baseline. */
  | { type: "saved"; scenario: Scenario }
  /** A document read from the server: the history starts over. */
  | { type: "load"; scenario: Scenario };

/**
 * The state of a window that has just opened a document.
 *
 * @param scenario - The document.
 * @param opts - `saved: false` — the document was never saved (a new scenario, card 2.1): it opens
 *   with unsaved edits, so the baseline is a copy that the present never is.
 * @returns The state.
 */
export function initEditorState(scenario: Scenario, opts: { saved?: boolean } = {}): EditorState {
  return {
    history: createHistory(scenario),
    baseline: opts.saved === false ? { ...scenario } : scenario,
    selection: null,
    sceneSerial: maxSerial(allSceneIds(scenario), "scene-"),
  };
}

/**
 * Whether the document has edits not saved as the draft.
 *
 * @param st - The state.
 * @returns `true` while the present document is not the baseline.
 */
export function isDirty(st: EditorState): boolean {
  return st.history.present !== st.baseline;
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
    case "section":
      return true;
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
  return w && selectionExists(s, w) ? w : null;
}

/**
 * The reducer of the window state.
 *
 * @param st - The state.
 * @param a - The action.
 * @returns The new state; the same object when nothing changed.
 */
export function editorReducer(st: EditorState, a: EditorAction): EditorState {
  switch (a.type) {
    case "apply": {
      const next = a.run(st.history.present);
      if (!next || next === st.history.present) return st;
      return {
        ...st,
        history: pushHistory(st.history, next, a.label),
        selection: keepSelection(next, a.select === undefined ? st.selection : a.select),
        sceneSerial: Math.max(st.sceneSerial, maxSerial(allSceneIds(next), "scene-")),
      };
    }
    case "undo":
    case "redo": {
      const history = a.type === "undo" ? undoHistory(st.history) : redoHistory(st.history);
      if (history === st.history) return st;
      return { ...st, history, selection: keepSelection(history.present, st.selection) };
    }
    case "select":
      return { ...st, selection: a.where };
    case "saved":
      return { ...st, baseline: a.scenario };
    case "load":
      return { ...initEditorState(a.scenario), sceneSerial: Math.max(st.sceneSerial, maxSerial(allSceneIds(a.scenario), "scene-")) };
  }
}
