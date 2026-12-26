/**
 * @module server/storage/scenario-drafts-repository
 * @description «Сценарий в ИС», этап Э1 (решение 102, план Э1-9 … Э1-13): черновик сценария вопроса и автокопия.
 *
 * Опубликованная версия живёт в `questions.data_json.scenario` и здесь не трогается. Черновик — одна строка на
 * вопрос; строки нет — черновик совпадает с опубликованной версией (Э1-10).
 *
 * Конфликт версий (Э1-12): сохранение несёт ревизию, от которой автор правил. Запись проходит, только если ревизия в
 * базе та же; проверка и запись — одним запросом (`UPDATE … WHERE revision = …` или вставка без перезаписи), так что
 * два одновременных сохранения от одной ревизии не пройдут оба. Проигравший получает, кто и когда сохранил.
 *
 * Автокопия — страховка несохранённых правок, не сохранение: ревизию она не двигает; сохранение её стирает, потому
 * что сохранённое и есть то, что она страховала.
 */
import { and, eq, sql } from "drizzle-orm";

import { db } from "../db";
import { scenarioDrafts, type ScenarioDraft } from "@shared/schema";
import type { DbExecutor } from "./shared";

/** Кто и когда сохранил черновик последним — то, что видит автор при конфликте. */
export interface ScenarioDraftConflict {
  revision: number;
  savedBy: string | null;
  savedAt: Date | null;
}

/**
 * Публикация черновика не той ревизии: между чтением и публикацией кто-то сохранил. Бросается из транзакции записи
 * вопроса, так что ни вопрос, ни черновик не меняются.
 */
export class ScenarioDraftConflictError extends Error {
  constructor(readonly conflict: ScenarioDraftConflict) {
    super("Черновик сценария сохранили после того, как его открыли");
    this.name = "ScenarioDraftConflictError";
  }
}

/** Итог сохранения черновика. */
export type ScenarioDraftSave =
  | { ok: true; draft: ScenarioDraft }
  | { ok: false; conflict: ScenarioDraftConflict };

export class ScenarioDraftsRepository {
  /**
   * Черновик вопроса.
   *
   * @param questionId вопрос
   * @returns строка черновика; `undefined` — черновик совпадает с опубликованной версией и автокопии нет
   */
  async getScenarioDraft(questionId: string): Promise<ScenarioDraft | undefined> {
    const [row] = await db.select().from(scenarioDrafts).where(eq(scenarioDrafts.questionId, questionId));
    return row;
  }

  /**
   * Сохранить черновик от ревизии `baseRevision`.
   *
   * @param questionId вопрос
   * @param scenario сценарий черновика
   * @param baseRevision ревизия, от которой автор правил; 0 — от опубликованной версии
   * @param userId кто сохраняет
   * @param at когда — время ставит приложение, а не база: сервер БД может жить в другом поясе
   * @param marks пометки заготовок импорта при черновике (И2, Р12); `undefined` — оставить прежние
   * @returns новая строка с ревизией `baseRevision + 1` либо конфликт с последним сохранением
   */
  async saveScenarioDraft(
    questionId: string,
    scenario: unknown,
    baseRevision: number,
    userId: string,
    at: Date,
    marks?: unknown,
  ): Promise<ScenarioDraftSave> {
    const values = {
      scenario,
      revision: baseRevision + 1,
      savedBy: userId,
      savedAt: at,
      autosave: null,
      autosaveBy: null,
      autosaveAt: null,
      autosaveMarks: null,
      ...(marks === undefined ? {} : { importMarks: marks }),
    };
    const [updated] = await db
      .update(scenarioDrafts)
      .set(values)
      .where(and(eq(scenarioDrafts.questionId, questionId), eq(scenarioDrafts.revision, baseRevision)))
      .returning();
    if (updated) return { ok: true, draft: updated };
    if (baseRevision === 0) {
      // No row yet: the first save inserts one. A row that appeared in between is not overwritten.
      const [inserted] = await db
        .insert(scenarioDrafts)
        .values({ questionId, ...values })
        .onConflictDoNothing()
        .returning();
      if (inserted) return { ok: true, draft: inserted };
    }
    const current = await this.getScenarioDraft(questionId);
    return {
      ok: false,
      conflict: { revision: current?.revision ?? 0, savedBy: current?.savedBy ?? null, savedAt: current?.savedAt ?? null },
    };
  }

  /**
   * Записать автокопию. Ревизию и сохранённый черновик не трогает; строки нет — создаёт её с пустым черновиком.
   *
   * @param questionId вопрос
   * @param autosave несохранённые правки
   * @param userId чьи
   * @param at когда
   * @param marks пометки заготовок импорта при автокопии (И2, Р12); `undefined` — их нет
   */
  async writeScenarioAutosave(
    questionId: string,
    autosave: unknown,
    userId: string,
    at: Date,
    marks?: unknown,
  ): Promise<ScenarioDraft> {
    const [row] = await db
      .insert(scenarioDrafts)
      .values({ questionId, autosave, autosaveBy: userId, autosaveAt: at, autosaveMarks: marks ?? null })
      .onConflictDoUpdate({
        target: scenarioDrafts.questionId,
        set: {
          autosave: sql`excluded.autosave`,
          autosaveBy: sql`excluded.autosave_by`,
          autosaveAt: sql`excluded.autosave_at`,
          autosaveMarks: sql`excluded.autosave_marks`,
        },
      })
      .returning();
    return row;
  }

  /**
   * Стереть автокопию («Не сохранять», «Удалить» на плашке восстановления). Строка, в которой ничего не остаётся,
   * удаляется: пустая строка значила бы то же, что её отсутствие.
   *
   * @param questionId вопрос
   */
  async clearScenarioAutosave(questionId: string): Promise<void> {
    await db.transaction(async (tx) => {
      await tx
        .update(scenarioDrafts)
        .set({ autosave: null, autosaveBy: null, autosaveAt: null, autosaveMarks: null })
        .where(eq(scenarioDrafts.questionId, questionId));
      await tx
        .delete(scenarioDrafts)
        .where(and(eq(scenarioDrafts.questionId, questionId), sql`${scenarioDrafts.scenario} IS NULL`));
    });
  }

  /**
   * Удалить черновик вместе с автокопией: публикация, загрузка архива в ящике вопроса, возврат к опубликованной
   * версии (Э1-11, Э1-13).
   *
   * @param questionId вопрос
   * @param executor открытая транзакция вызывающего, чтобы удаление шло вместе с записью вопроса
   * @returns была ли строка
   */
  async deleteScenarioDraft(questionId: string, executor: DbExecutor = db): Promise<boolean> {
    const rows = await executor
      .delete(scenarioDrafts)
      .where(eq(scenarioDrafts.questionId, questionId))
      .returning({ questionId: scenarioDrafts.questionId });
    return rows.length > 0;
  }
}
