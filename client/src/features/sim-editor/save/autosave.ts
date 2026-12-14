/**
 * @module features/sim-editor/save/autosave
 * @description The autosave of the editor window when the server cannot be reached (subsection 5.1,
 * plan Э2 decision Э2-8): edits are written to `localStorage` under the question and moved to the
 * server by the next successful write. Pure helpers over a storage, so they are tested without a
 * browser.
 */
import type { Scenario } from "@shared/sim/contract";

/** The autosave kept in this browser. */
export interface LocalAutosave {
  scenario: Scenario;
  /** When it was written; ISO time. */
  at: string;
}

/** Debounce of the autosave after the last edit, ms. */
export const AUTOSAVE_DELAY_MS = 1500;

/**
 * The storage key of a question's autosave.
 *
 * @param questionId - The question.
 * @returns The key.
 */
export const autosaveKey = (questionId: string) => `tb.simEditor.autosave.${questionId}`;

/**
 * Reads the autosave kept in this browser.
 *
 * @param storage - The storage.
 * @param questionId - The question.
 * @returns The autosave, or `null`.
 */
export function readLocalAutosave(storage: Pick<Storage, "getItem"> | null, questionId: string): LocalAutosave | null {
  try {
    const raw = storage?.getItem(autosaveKey(questionId));
    if (!raw) return null;
    const v = JSON.parse(raw) as LocalAutosave;
    return v && typeof v === "object" && v.scenario && typeof v.at === "string" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Keeps the autosave in this browser.
 *
 * @param storage - The storage.
 * @param questionId - The question.
 * @param scenario - The document.
 * @param at - When.
 */
export function writeLocalAutosave(storage: Pick<Storage, "setItem"> | null, questionId: string, scenario: Scenario, at: Date = new Date()): void {
  try {
    storage?.setItem(autosaveKey(questionId), JSON.stringify({ scenario, at: at.toISOString() }));
  } catch {
    // A full storage: the edits stay in the window only.
  }
}

/**
 * Drops the autosave kept in this browser.
 *
 * @param storage - The storage.
 * @param questionId - The question.
 */
export function clearLocalAutosave(storage: Pick<Storage, "removeItem"> | null, questionId: string): void {
  try {
    storage?.removeItem(autosaveKey(questionId));
  } catch {
    // Nothing to drop.
  }
}

/**
 * The autosave to offer when the window opens: the newer of the server's and this browser's.
 *
 * @param server - The server's autosave.
 * @param local - This browser's.
 * @returns The one to offer, or `null`.
 */
export function pickAutosave(
  server: { scenario: unknown; at: string | null } | null,
  local: LocalAutosave | null,
): { scenario: unknown; at: string | null; local: boolean } | null {
  if (server && local) {
    const s = server.at ? Date.parse(server.at) : 0;
    return Date.parse(local.at) > s ? { ...local, local: true } : { ...server, local: false };
  }
  if (local) return { ...local, local: true };
  if (server) return { ...server, local: false };
  return null;
}

/**
 * The storage of this browser, if it can be used.
 *
 * @returns `localStorage` or `null`.
 */
export function browserStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
