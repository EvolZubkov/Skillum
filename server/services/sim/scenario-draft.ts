/**
 * @module server/services/sim/scenario-draft
 *
 * «Сценарий в ИС», этап Э1, задача 14 (решение 102, план Э1-9 … Э1-13): черновик сценария вопроса — то, что читают и
 * пишут адреса `server/routes/scenario-drafts.ts`.
 *
 * - Прочитать: сохранённый черновик или, если его нет, опубликованную версию; рядом — автокопия.
 * - Сохранить: от ревизии, с которой автор начал; ошибки проверки сохранению не мешают (решение 102) и возвращаются
 *   в ответе; чужое сохранение между ними — конфликт.
 * - Опубликовать: черновик без ошибок проверки становится содержимым вопроса тем же путём, что сохранение вопроса —
 *   `storage.updateQuestion`, приведение адресов медиатеки, индекс использования медиа. Черновик удаляется в той же
 *   транзакции, и только если он той ревизии, которую автор публиковал (Э1-11, Э1-12).
 * - Вернуть опубликованную версию: удалить черновик и автокопию.
 * - Автокопия: записать и стереть.
 * - Архив: выгрузить из черновика; загрузить в черновик.
 * - Пометки заготовок импорта записи (план импорта, И2, Р12): едут с сохранением и с автокопией, читаются вместе с
 *   ними. Сервер их не толкует — проверяет только, что это список объектов разумного размера.
 *
 * Право — правка вопроса: роль `questions.manage` (её проверяет маршрут) и управление темой вопроса (здесь, тем же
 * правилом, что у правки вопроса: администратор или тот, кто управляет темой).
 */
import type { Request } from "express";
import type { Question } from "@shared/schema";
import { isSimulation } from "@shared/questions/question-type";
import { withCurrentScenario } from "@shared/sim/upgrade";
import { validateScenario, type ValidationResult } from "@shared/sim/validate";
import { storage } from "../../storage";
import { ScenarioDraftConflictError, type ScenarioDraftConflict } from "../../storage/scenario-drafts-repository";
import { canManageTopicContent, isAdminOrSuper } from "../topic-access";
import { canonicalizeEntityMedia, syncEntityUsages } from "../media/usage-index";
import { logger } from "../../logger";

/** Why a request about a draft failed, with the HTTP status the route answers. */
export class ScenarioDraftError extends Error {
  constructor(readonly status: 403 | 404 | 409 | 422, message: string, readonly body: Record<string, unknown> = {}) {
    super(message);
    this.name = "ScenarioDraftError";
  }
}

/** The question was not found, or it is not a scenario question. */
const notFound = () => new ScenarioDraftError(404, "Question not found");

/** What the editor reads. */
export interface ScenarioDraftView {
  /** The draft, or the published version when there is no draft. */
  scenario: unknown;
  /** The revision to send back with the next save; 0 — the draft is the published version. */
  revision: number;
  /** Is what `scenario` holds the published version? */
  published: boolean;
  savedBy: { id: string; name: string } | null;
  savedAt: string | null;
  /** Does the question have a published scenario (plan Э2, status line 5.1)? */
  everPublished: boolean;
  /** When the published version was published; `null` — unknown (published before migration `0073`) or none. */
  publishedAt: string | null;
  /** The question's prompt: the task of a new scenario (card 2.1). */
  task: string;
  /** The published scenario, as stored; `null` — none. The question drawer re-reads it when the author returns to its tab. */
  publishedScenario: unknown;
  /** The import draft marks of the saved draft (plan И2, Р12); empty — none. */
  importMarks: unknown[];
  /** Unsaved changes, if any, with their import draft marks. */
  autosave: {
    scenario: unknown;
    by: { id: string; name: string } | null;
    at: string | null;
    importMarks: unknown[];
  } | null;
}

/** The most import draft marks a draft keeps: far more than a recording gives. */
export const MAX_IMPORT_MARKS = 5000;
/** The largest stored form of the marks, in characters. */
export const MAX_IMPORT_MARKS_SIZE = 1_000_000;

/** Who the author sees: the name of a user id; `null` for none. */
async function person(id: string | null): Promise<{ id: string; name: string } | null> {
  if (!id) return null;
  const user = await storage.getUser(id);
  return { id, name: user?.name ?? "" };
}

/** The conflict as the route answers it: who saved, and when. */
async function conflictBody(c: ScenarioDraftConflict): Promise<Record<string, unknown>> {
  return { revision: c.revision, savedBy: await person(c.savedBy), savedAt: c.savedAt?.toISOString() ?? null };
}

/**
 * The scenario question the user may edit.
 *
 * @throws ScenarioDraftError 404 — no such scenario question; 403 — the user cannot edit it.
 */
export async function editableScenarioQuestion(req: Request, questionId: string): Promise<Question> {
  const question = await storage.getQuestion(questionId);
  if (!question || !isSimulation(question.type)) throw notFound();
  const roles = req.effectiveRoles ?? [];
  if (isAdminOrSuper(roles)) return question;
  const topic = await storage.getTopic(question.topicId);
  if (!topic || !(await canManageTopicContent(roles, req.currentUser?.id ?? "", topic))) {
    // The same answer as the question routes give (`respondForbiddenContent`).
    throw new ScenarioDraftError(403, "content_forbidden", {
      message: "Изменять или удалять этот элемент может его создатель или администратор",
    });
  }
  return question;
}

/** The published scenario of a question, as stored. */
function publishedOf(question: Question): unknown {
  const data = question.dataJson as { scenario?: unknown } | null;
  return data?.scenario ?? null;
}

/**
 * Read the draft of a question.
 *
 * @param question an editable scenario question
 */
export async function readScenarioDraft(question: Question): Promise<ScenarioDraftView> {
  const row = await storage.getScenarioDraft(question.id);
  const saved = row && row.scenario !== null && row.scenario !== undefined;
  return {
    scenario: saved ? row!.scenario : publishedOf(question),
    revision: row?.revision ?? 0,
    published: !saved,
    savedBy: saved ? await person(row!.savedBy) : null,
    savedAt: saved ? row!.savedAt?.toISOString() ?? null : null,
    everPublished: publishedOf(question) !== null,
    publishedAt: question.scenarioPublishedAt ? question.scenarioPublishedAt.toISOString() : null,
    task: question.prompt ?? "",
    publishedScenario: publishedOf(question),
    importMarks: saved ? marksOf(row!.importMarks) : [],
    autosave: row?.autosave !== null && row?.autosave !== undefined
      ? {
        scenario: row.autosave,
        by: await person(row.autosaveBy),
        at: row.autosaveAt?.toISOString() ?? null,
        importMarks: marksOf(row.autosaveMarks),
      }
      : null,
  };
}

/** Stored marks as the editor reads them: a list, empty for none. */
function marksOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/**
 * Import draft marks as the client sent them.
 *
 * @param value the `marks` field of the body
 * @returns `undefined` — not sent (keep what is stored); `null` — none; else the list
 * @throws ScenarioDraftError 422 — not a list of objects, or too large
 */
export function marksBody(value: unknown): unknown[] | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const refused = () => new ScenarioDraftError(422, "Пометки заготовок импорта переданы неверно");
  if (!Array.isArray(value) || value.length > MAX_IMPORT_MARKS) throw refused();
  if (value.some((m) => !m || typeof m !== "object" || Array.isArray(m))) throw refused();
  if (JSON.stringify(value).length > MAX_IMPORT_MARKS_SIZE) throw refused();
  return value.length ? value : null;
}

/** A revision as the client sent it: a whole number from 0. */
function revisionOf(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new ScenarioDraftError(422, "Не указана ревизия черновика");
  }
  return value;
}

/** A scenario as the client sent it: an object. */
function scenarioBody(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ScenarioDraftError(422, "Сценарий не передан");
  return value as Record<string, unknown>;
}

/**
 * Save the draft.
 *
 * @param question an editable scenario question
 * @param body `{ scenario, revision, marks? }` — `revision` is the one the author started from; `marks` — the import
 *   draft marks, absent to keep the stored ones
 * @param userId who saves
 * @returns the new revision and the checks of the saved draft
 * @throws ScenarioDraftError 409 — someone saved in between; 422 — the body is not a draft
 */
export async function saveScenarioDraft(
  question: Question,
  body: { scenario?: unknown; revision?: unknown; marks?: unknown },
  userId: string,
): Promise<{ revision: number; savedAt: string } & Omit<ValidationResult, "issues">> {
  const scenario = scenarioBody(body.scenario);
  const revision = revisionOf(body.revision);
  const marks = marksBody(body.marks);
  const saved = await storage.saveScenarioDraft(question.id, scenario, revision, userId, new Date(), marks);
  if (!saved.ok) {
    throw new ScenarioDraftError(409, "Черновик сохранили после того, как вы его открыли", await conflictBody(saved.conflict));
  }
  // The window checks its own document with places (plan Э2, Э2-7); the answer keeps the texts only.
  const { errors, warnings } = validateScenario(scenario, { mode: "stored" });
  return { revision: saved.draft.revision, savedAt: saved.draft.savedAt!.toISOString(), errors, warnings };
}

/**
 * Publish the saved draft: it becomes the content of the question.
 *
 * @param question an editable scenario question
 * @param body `{ revision }` — the revision the author publishes
 * @returns the updated question
 * @throws ScenarioDraftError 409 — there is no draft of that revision; 422 — the draft has errors
 */
export async function publishScenarioDraft(question: Question, body: { revision?: unknown }): Promise<Question> {
  const revision = revisionOf(body.revision);
  const row = await storage.getScenarioDraft(question.id);
  if (!row || row.revision !== revision) {
    throw new ScenarioDraftError(409, "Черновик сохранили после того, как вы его открыли", await conflictBody({
      revision: row?.revision ?? 0, savedBy: row?.savedBy ?? null, savedAt: row?.savedAt ?? null,
    }));
  }
  if (row.scenario === null || row.scenario === undefined) {
    throw new ScenarioDraftError(422, "Черновик не сохранён: публиковать нечего");
  }
  const { errors, warnings } = validateScenario(row.scenario, { mode: "stored" });
  if (errors.length > 0) {
    throw new ScenarioDraftError(422, "В черновике есть ошибки — опубликовать нельзя", { errors, warnings });
  }
  // The same path as a saved question: the stored form of the scenario and canonical media addresses.
  const data = { ...((question.dataJson as Record<string, unknown> | null) ?? {}), scenario: row.scenario };
  const payload = await canonicalizeEntityMedia({ dataJson: withCurrentScenario(data) });
  let updated: Question | undefined;
  try {
    updated = await storage.updateQuestion(question.id, payload as never, { draftRevision: revision });
  } catch (error) {
    if (error instanceof ScenarioDraftConflictError) {
      throw new ScenarioDraftError(409, "Черновик сохранили после того, как вы его открыли", await conflictBody(error.conflict));
    }
    throw error;
  }
  if (!updated) throw notFound();
  // As on the question route: a failed index costs the author nothing, a rebuild repairs it.
  try {
    await syncEntityUsages("question", updated.id, updated);
  } catch (error) {
    logger.error(`Media usage sync failed for question ${updated.id}: ${(error as Error).message}`);
  }
  return updated;
}

/**
 * Write the autosave of unsaved changes, with their import draft marks.
 *
 * @param question an editable scenario question
 * @param body `{ scenario, marks? }`
 * @param userId whose changes
 * @throws ScenarioDraftError 422 — the body is not a scenario, or the marks are not marks
 */
export async function writeScenarioAutosave(
  question: Question,
  body: { scenario?: unknown; marks?: unknown },
  userId: string,
): Promise<{ at: string }> {
  const scenario = scenarioBody(body.scenario);
  const marks = marksBody(body.marks) ?? undefined;
  const row = await storage.writeScenarioAutosave(question.id, scenario, userId, new Date(), marks);
  return { at: row.autosaveAt!.toISOString() };
}

/**
 * Save an uploaded archive as the draft, from the revision the author started from. An archive with errors is not
 * saved: its images were not taken into the library, so the draft would point at nothing.
 *
 * @param question an editable scenario question
 * @param inspection what the archive import returned
 * @param revision the revision the author started from
 * @param userId who uploads
 */
export async function saveArchiveAsDraft(
  question: Question,
  inspection: { ok: boolean; dataJson?: { scenario: unknown } },
  revision: unknown,
  userId: string,
): Promise<{ revision: number; savedAt: string } | null> {
  const base = revisionOf(revision);
  if (!inspection.ok || !inspection.dataJson) return null;
  // The archive replaces the document: the import draft marks of the old one point at nothing.
  const scenario = inspection.dataJson.scenario;
  const saved = await storage.saveScenarioDraft(question.id, scenario, base, userId, new Date(), null);
  if (!saved.ok) {
    throw new ScenarioDraftError(409, "Черновик сохранили после того, как вы его открыли", await conflictBody(saved.conflict));
  }
  return { revision: saved.draft.revision, savedAt: saved.draft.savedAt!.toISOString() };
}
