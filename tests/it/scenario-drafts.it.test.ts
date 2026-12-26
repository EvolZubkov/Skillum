/**
 * @module tests/it/scenario-drafts.it.test
 * @description «Сценарий в ИС», этап Э1, задача 13: черновик сценария вопроса на настоящей базе (решение 102, план
 * Э1-9 … Э1-13). Записать и прочитать; ревизия растёт на каждом сохранении; сохранение от устаревшей ревизии — конфликт
 * с тем, кто и когда сохранил, и без записи; автокопия не двигает ревизию, сохранение её стирает; удаление черновика
 * (публикация, загрузка архива) идёт в транзакции вызывающего; удалённый вопрос уносит черновик с собой. Пометки
 * заготовок импорта (И2, Р12) едут с сохранением и с автокопией и уходят вместе со строкой.
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { questions, scenarioDrafts, topics } from "@shared/schema";
import { eq } from "drizzle-orm";
import { createHarness, type Harness } from "./db-harness";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { DatabaseStorage } from "../../server/storage";
// eslint-disable-next-line import/first
import { ScenarioDraftConflictError, ScenarioDraftsRepository } from "../../server/storage/scenario-drafts-repository";

let storage: DatabaseStorage;
let questionId: string;
const AUTHOR = "author-1";
const OTHER = "author-2";
const T1 = new Date("2026-12-12T10:00:00Z");
const T2 = new Date("2026-12-12T10:05:00Z");
const draftA = { meta: { title: "Черновик А" } };
const draftB = { meta: { title: "Черновик Б" } };

beforeAll(async () => {
  h.current = await createHarness();
  storage = new DatabaseStorage();
});
afterAll(async () => {
  await h.current!.close();
});
beforeEach(async () => {
  await h.current!.reset();
  const topicId = randomUUID();
  questionId = randomUUID();
  await h.current!.db.insert(topics).values({ id: topicId, name: "T" } as never);
  await h.current!.db.insert(questions).values({
    id: questionId, topicId, type: "simulation", prompt: "Задание", dataJson: { scenario: { meta: { title: "Опубликован" } } }, correctJson: {},
  } as never);
});

describe("scenario_drafts", () => {
  it("строки нет — черновик совпадает с опубликованной версией", async () => {
    expect(await storage.getScenarioDraft(questionId)).toBeUndefined();
  });

  it("первое сохранение от опубликованной версии даёт ревизию 1; следующее — 2", async () => {
    const first = await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    expect(first).toMatchObject({ ok: true, draft: { revision: 1, scenario: draftA, savedBy: AUTHOR, savedAt: T1 } });
    const second = await storage.saveScenarioDraft(questionId, draftB, 1, AUTHOR, T2);
    expect(second).toMatchObject({ ok: true, draft: { revision: 2, scenario: draftB, savedAt: T2 } });
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 2, scenario: draftB });
  });

  it("сохранение от устаревшей ревизии — конфликт с тем, кто и когда сохранил, и без записи", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, OTHER, T1);
    const late = await storage.saveScenarioDraft(questionId, draftB, 0, AUTHOR, T2);
    expect(late).toEqual({ ok: false, conflict: { revision: 1, savedBy: OTHER, savedAt: T1 } });
    const ahead = await storage.saveScenarioDraft(questionId, draftB, 5, AUTHOR, T2);
    expect(ahead).toMatchObject({ ok: false, conflict: { revision: 1 } });
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 1, scenario: draftA });
  });

  it("два одновременных сохранения от одной ревизии: проходит одно", async () => {
    const results = await Promise.all([
      storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1),
      storage.saveScenarioDraft(questionId, draftB, 0, OTHER, T1),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect((await storage.getScenarioDraft(questionId))!.revision).toBe(1);
  });

  it("автокопия не двигает ревизию и не трогает сохранённое; сохранение её стирает", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    const copy = await storage.writeScenarioAutosave(questionId, draftB, AUTHOR, T2);
    expect(copy).toMatchObject({ revision: 1, scenario: draftA, autosave: draftB, autosaveBy: AUTHOR, autosaveAt: T2 });
    const saved = await storage.saveScenarioDraft(questionId, draftB, 1, AUTHOR, T2);
    expect(saved).toMatchObject({ ok: true, draft: { revision: 2, autosave: null, autosaveBy: null, autosaveAt: null } });
  });

  it("автокопия без сохранённого черновика: строка с пустым черновиком и ревизией 0; стёртая — строки нет", async () => {
    await storage.writeScenarioAutosave(questionId, draftA, AUTHOR, T1);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 0, scenario: null, autosave: draftA });
    // Сохранить от опубликованной версии по-прежнему можно: ревизия 0 совпадает.
    await storage.clearScenarioAutosave(questionId);
    expect(await storage.getScenarioDraft(questionId)).toBeUndefined();
  });

  it("стёртая автокопия при сохранённом черновике оставляет черновик", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    await storage.writeScenarioAutosave(questionId, draftB, AUTHOR, T2);
    await storage.clearScenarioAutosave(questionId);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 1, scenario: draftA, autosave: null });
  });

  it("пометки импорта: сохранение пишет их, без пометок — оставляет прежние", async () => {
    const marks = [{ kind: "zone", zone: "z1" }];
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1, marks);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ importMarks: marks, autosaveMarks: null });
    await storage.saveScenarioDraft(questionId, draftB, 1, AUTHOR, T2);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 2, importMarks: marks });
    await storage.saveScenarioDraft(questionId, draftA, 2, AUTHOR, T2, null);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 3, importMarks: null });
  });

  it("пометки автокопии живут отдельно от пометок черновика и стираются вместе с автокопией", async () => {
    const saved = [{ kind: "zone", zone: "z1" }];
    const copy = [{ kind: "pause", scene: "s1" }];
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1, saved);
    await storage.writeScenarioAutosave(questionId, draftB, AUTHOR, T2, copy);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ importMarks: saved, autosaveMarks: copy });
    await storage.writeScenarioAutosave(questionId, draftB, AUTHOR, T2);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ autosaveMarks: null });
    await storage.writeScenarioAutosave(questionId, draftB, AUTHOR, T2, copy);
    await storage.clearScenarioAutosave(questionId);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ importMarks: saved, autosaveMarks: null });
    await storage.writeScenarioAutosave(questionId, draftB, AUTHOR, T2, copy);
    await storage.saveScenarioDraft(questionId, draftB, 1, AUTHOR, T2, copy);
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ importMarks: copy, autosaveMarks: null });
  });

  it("удаление черновика идёт в транзакции вызывающего: откат возвращает черновик", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    const repo = new ScenarioDraftsRepository();
    await expect(h.current!.db.transaction(async (tx) => {
      await tx.update(questions).set({ dataJson: { scenario: draftA } } as never).where(eq(questions.id, questionId));
      expect(await repo.deleteScenarioDraft(questionId, tx)).toBe(true);
      throw new Error("rollback");
    })).rejects.toThrow("rollback");
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 1 });
    expect(await storage.deleteScenarioDraft(questionId)).toBe(true);
    expect(await storage.getScenarioDraft(questionId)).toBeUndefined();
    expect(await storage.deleteScenarioDraft(questionId)).toBe(false);
  });

  it("удалённый вопрос уносит черновик", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    await h.current!.db.delete(questions).where(eq(questions.id, questionId));
    expect(await h.current!.db.select().from(scenarioDrafts)).toEqual([]);
  });

  it("запись сценария в вопрос (загрузка архива в ящике) удаляет черновик и автокопию", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    await storage.writeScenarioAutosave(questionId, draftB, AUTHOR, T2);
    await storage.updateQuestion(questionId, { dataJson: { scenario: { meta: { title: "Из архива" } } } });
    expect(await storage.getScenarioDraft(questionId)).toBeUndefined();
  });

  it("правка вопроса без dataJson черновик не трогает", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    await storage.updateQuestion(questionId, { prompt: "Новое задание" });
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 1 });
  });

  it("публикация черновика своей ревизии: сценарий в вопросе, черновика нет", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    await storage.updateQuestion(questionId, { dataJson: { scenario: draftA } }, { draftRevision: 1 });
    expect((await storage.getQuestion(questionId))!.dataJson).toEqual({ scenario: draftA });
    expect(await storage.getScenarioDraft(questionId)).toBeUndefined();
  });

  it("публикация чужой ревизии — конфликт, ни вопрос, ни черновик не меняются", async () => {
    await storage.saveScenarioDraft(questionId, draftA, 0, AUTHOR, T1);
    await storage.saveScenarioDraft(questionId, draftB, 1, OTHER, T2);
    const publish = storage.updateQuestion(questionId, { dataJson: { scenario: draftA } }, { draftRevision: 1 });
    await expect(publish).rejects.toBeInstanceOf(ScenarioDraftConflictError);
    await expect(publish).rejects.toMatchObject({ conflict: { revision: 2, savedBy: OTHER, savedAt: T2 } });
    expect((await storage.getQuestion(questionId))!.dataJson).toEqual({ scenario: { meta: { title: "Опубликован" } } });
    expect(await storage.getScenarioDraft(questionId)).toMatchObject({ revision: 2, scenario: draftB });
  });
});
