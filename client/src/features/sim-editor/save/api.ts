/**
 * @module features/sim-editor/save/api
 * @description The editor window's calls to the scenario draft addresses of stage Э1
 * (`server/routes/scenario-drafts.ts`, plan Э2 decisions Э2-8, Э2-10, Э2-11): read the draft, save it
 * from a revision, publish it, return the published version, write and clear the autosave, read an
 * archive for the window without saving it, build an archive from the window's document. The draft marks of an
 * import (plan of the recording import, stage И2, task Р12) travel with the save and the autosave.
 */
import type { Scenario } from "@shared/sim/contract";
import type { ImportMark } from "../recording/marks";

/** A person who saved. */
export interface Person {
  id: string;
  name: string;
}

/** What the window reads when it opens. */
export interface DraftView {
  /** The draft, or the published version when there is no draft; `null` for a new question. */
  scenario: unknown;
  /** The revision to save from; 0 — no draft was ever saved. */
  revision: number;
  /** `scenario` is the published version. */
  published: boolean;
  savedBy: Person | null;
  savedAt: string | null;
  /** The question has a published scenario. */
  everPublished: boolean;
  /** When the published version was published, if known. */
  publishedAt: string | null;
  /** The question's prompt: the task of a new scenario. */
  task: string;
  /** The autosave, with its draft marks of imports. */
  autosave: { scenario: unknown; by: Person | null; at: string | null; importMarks?: unknown[] } | null;
  /** The draft marks of imports of the saved draft; absent or empty — none. */
  importMarks?: unknown[];
  /** The published scenario as stored; `null` — none. */
  publishedScenario?: unknown;
}

/** Someone saved between the author's open and save (409). */
export interface DraftConflict {
  revision: number;
  savedBy: Person | null;
  savedAt: string | null;
}

/** A request the server refused, with its status and body. */
export class DraftRequestError extends Error {
  constructor(readonly status: number, readonly body: Record<string, unknown>) {
    super(typeof body.error === "string" ? body.error : `HTTP ${status}`);
    this.name = "DraftRequestError";
  }
}

/** The network failed: the server was not reached. */
export class OfflineError extends Error {
  constructor() {
    super("Нет связи с сервером");
    this.name = "OfflineError";
  }
}

/**
 * The base address of a question's draft.
 *
 * @param id - The question.
 * @returns The address.
 */
const base = (id: string) => `/api/questions/${encodeURIComponent(id)}/scenario-draft`;

/**
 * Sends a request and reads its JSON.
 *
 * @param url - The address.
 * @param init - The request.
 * @returns The body, or `null` for 204.
 * @throws OfflineError when the server is not reached; DraftRequestError for a refusal.
 */
async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { credentials: "include", ...init });
  } catch {
    throw new OfflineError();
  }
  if (res.status === 204) return null as T;
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { error: text }; }
  if (!res.ok) throw new DraftRequestError(res.status, (body as Record<string, unknown>) ?? {});
  return body as T;
}

/**
 * A JSON request.
 *
 * @param method - The method.
 * @param body - The body.
 * @returns The request.
 */
const json = (method: string, body?: unknown): RequestInit => ({
  method, headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
});

/** Reads the draft. */
export const readDraft = (id: string) => call<DraftView>(base(id));

/** Saves the draft from a revision, with the draft marks of imports; the answer carries the checks. */
export const saveDraft = (id: string, scenario: Scenario, revision: number, marks: readonly ImportMark[] = []) =>
  call<{ revision: number; savedAt: string; errors: string[]; warnings: string[] }>(
    base(id), json("PUT", { scenario, revision, marks }),
  );

/** Publishes the saved draft of a revision. */
export const publishDraft = (id: string, revision: number) => call<unknown>(`${base(id)}/publish`, json("POST", { revision }));

/** Returns the published version: removes the draft and the autosave. */
export const revertDraft = (id: string) => call<null>(base(id), json("DELETE"));

/** Writes the autosave, with the draft marks of imports. */
export const writeAutosave = (id: string, scenario: Scenario, marks: readonly ImportMark[] = []) =>
  call<{ at: string }>(`${base(id)}/autosave`, json("PUT", { scenario, marks }));

/** Clears the autosave. */
export const clearAutosave = (id: string) => call<null>(`${base(id)}/autosave`, json("DELETE"));

/** What reading an archive for the window returns (decision Э2-10). */
export interface ArchiveRead {
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** The scenario with library addresses, when the archive was read. */
  scenario?: unknown;
}

/**
 * Reads an archive for the window: images and fonts go to the media library, the scenario comes back
 * and becomes unsaved edits; the draft on the server does not change.
 *
 * @param id - The question.
 * @param file - The archive.
 * @returns The reading.
 */
export function readArchive(id: string, file: File): Promise<ArchiveRead> {
  const form = new FormData();
  form.append("file", file);
  return call<ArchiveRead>(`${base(id)}/archive`, { method: "POST", body: form });
}

/**
 * Builds an archive of the window's document, unsaved edits included (decisions 92, Э2-11).
 *
 * @param id - The question.
 * @param scenario - The document.
 * @returns The archive and its file name.
 */
export async function buildArchive(id: string, scenario: Scenario): Promise<{ blob: Blob; name: string }> {
  let res: Response;
  try {
    res = await fetch(`${base(id)}/archive/build`, { credentials: "include", ...json("POST", { scenario }) });
  } catch {
    throw new OfflineError();
  }
  if (!res.ok) {
    let body: Record<string, unknown> = {};
    try { body = await res.json(); } catch { /* no body */ }
    throw new DraftRequestError(res.status, body);
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const m = /filename\*=UTF-8''([^;]+)/.exec(disposition);
  return { blob: await res.blob(), name: m ? decodeURIComponent(m[1]) : "scenario.zip" };
}
