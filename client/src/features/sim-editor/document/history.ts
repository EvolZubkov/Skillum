/**
 * @module features/sim-editor/document/history
 * @description The history of edits of the scenario editor (plan Э2, decision Э2-4). The document is
 * immutable: every edit produces a new value, the history keeps the values before and after it. One
 * entry is one edit the author sees in «Отменить» and «Повторить», whatever the number of objects it
 * changed (an upload batch, a whole file loaded in place of the document).
 */

/** How many edits back the author can undo. Older edits drop out. */
export const HISTORY_LIMIT = 100;

/** A value the history can return to, with the name of the edit that separates it from the present. */
export interface HistoryEntry<T> {
  value: T;
  /** The name of the edit, shown in the «Правка» menu: «Отменить: Переименовать сцену». */
  label: string;
}

/** The history: values before the present, the present, values undone. */
export interface History<T> {
  /** Oldest first. */
  past: HistoryEntry<T>[];
  present: T;
  /** The next value to redo first. */
  future: HistoryEntry<T>[];
}

/**
 * Starts a history with no edits.
 *
 * @param value - The document as loaded.
 * @returns The history.
 */
export function createHistory<T>(value: T): History<T> {
  return { past: [], present: value, future: [] };
}

/**
 * Records an edit: the present goes into the past, the redo list is dropped.
 *
 * @param h - The history.
 * @param value - The document after the edit.
 * @param label - The name of the edit.
 * @returns The new history.
 */
export function pushHistory<T>(h: History<T>, value: T, label: string): History<T> {
  const past = [...h.past, { value: h.present, label }];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { past, present: value, future: [] };
}

/**
 * Undoes the last edit.
 *
 * @param h - The history.
 * @returns The new history, or the same one when there is nothing to undo.
 */
export function undoHistory<T>(h: History<T>): History<T> {
  const last = h.past[h.past.length - 1];
  if (!last) return h;
  return {
    past: h.past.slice(0, -1),
    present: last.value,
    future: [{ value: h.present, label: last.label }, ...h.future],
  };
}

/**
 * Redoes the last undone edit.
 *
 * @param h - The history.
 * @returns The new history, or the same one when there is nothing to redo.
 */
export function redoHistory<T>(h: History<T>): History<T> {
  const next = h.future[0];
  if (!next) return h;
  return {
    past: [...h.past, { value: h.present, label: next.label }],
    present: next.value,
    future: h.future.slice(1),
  };
}

/**
 * The name of the edit «Отменить» would undo.
 *
 * @param h - The history.
 * @returns The label, or `null` when there is nothing to undo.
 */
export function undoLabel<T>(h: History<T>): string | null {
  return h.past[h.past.length - 1]?.label ?? null;
}

/**
 * The name of the edit «Повторить» would redo.
 *
 * @param h - The history.
 * @returns The label, or `null` when there is nothing to redo.
 */
export function redoLabel<T>(h: History<T>): string | null {
  return h.future[0]?.label ?? null;
}
