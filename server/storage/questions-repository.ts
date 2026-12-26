/**
 * @module server/storage/questions-repository
 * @description Data access for the question domain: CRUD over the `questions`
 * table (4 types — single/multiple choice, matching, ranking), lookup by id/ids/
 * topic, single-question duplication and the topic-scoped content-hash set used
 * by the PRD-15 integrity checks. Scoring is NOT a property of the question
 * (PRD-15 block D): it resolves per-test elsewhere. Exposed through the
 * `IStorage` facade, never imported by routes.
 *
 * PRD-25 FR-20: every write here also refreshes `topics.updated_at` of the
 * affected topic(s) via {@link touchTopics}. That is why the mutating methods
 * run in a transaction even though each of them issues a single content
 * statement — the stamp and the mutation must commit or roll back together, or
 * the home page would order topics by a change that never happened.
 */
import { randomUUID } from "crypto";
import { eq, inArray, and, sql } from "drizzle-orm";
import { db } from "../db";
import { questions, scenarioDrafts, type Question, type InsertQuestion } from "@shared/schema";
import { ScenarioDraftConflictError } from "./scenario-drafts-repository";
import { computePsychoHash } from "@shared/questions/psycho-hash";
import { touchTopics } from "./shared";
/**
 * «Сценарий в ИС», plan Э2: the published scenario a simulation question carries in `data_json.scenario`.
 *
 * @param type the question type
 * @param dataJson the question data
 * @returns the scenario in canonical form (key order dropped, since jsonb reorders keys), `null` — none
 */
function publishedScenarioKey(type: string | null | undefined, dataJson: unknown): string | null {
  if (type !== "simulation" || !dataJson || typeof dataJson !== "object") return null;
  const scenario = (dataJson as Record<string, unknown>).scenario;
  return scenario === null || scenario === undefined ? null : stable(scenario);
}
import { questionReviewHash, stable } from "../services/review-content-hash";

/**
 * The PRD-66 FR-09a content stamp of a question, computed HERE and never taken from
 * the caller.
 *
 * Every path that writes a question — the editor, the workbook import, the copy button —
 * goes through this repository, and one that forgot to stamp would silently produce
 * answers that cannot be grouped into an observation series. Computing it at the single
 * write point is what makes «every create and update» true by construction rather than
 * by everyone remembering.
 */
function stampOf(content: { type: string; prompt: string; dataJson: unknown; correctJson: unknown }): string {
  return computePsychoHash(content);
}

/** Repository for the `questions` table. */
export class QuestionsRepository {
  async getQuestions(): Promise<Question[]> {
    // PRD-30 FR-08: the whole-bank read feeds the author's «Темы и вопросы»
    // tree, which groups by topic — so it needs the SAME order as the per-topic
    // read below, otherwise the tree and the delivery disagree about the order.
    return db
      .select()
      .from(questions)
      .orderBy(questions.topicId, sql`${questions.orderIndex} ASC NULLS LAST`, questions.id);
  }

  async getQuestionsByTopic(topicId: string): Promise<Question[]> {
    // PRD-30 FR-08: the bank is read in the author's order — ascending
    // `order_index`, questions without one last, `id` breaking ties so the read
    // is deterministic. Before this the query had no ORDER BY at all, so both
    // the author's list and the input of the draw engines were arbitrary.
    return db
      .select()
      .from(questions)
      .where(eq(questions.topicId, topicId))
      .orderBy(sql`${questions.orderIndex} ASC NULLS LAST`, questions.id);
  }

  /**
   * The grading TRAITS of every question in the given topics — the two columns
   * {@link module:shared/questions/question-type isMeasurementOnly} reads, and
   * nothing else.
   *
   * Batched over topics on purpose: its caller is the learner's test LIST, which
   * asks the question «does this test grade at all» once per assigned test. Reading
   * whole rows per topic there would be a query per section and a payload of option
   * texts nobody looks at. The predicate itself stays in the shared module — the
   * measurement rule must not be re-expressed in SQL, or the answer key's meaning
   * would live in two places.
   */
  async getGradingTraitsByTopics(
    topicIds: string[],
  ): Promise<Array<{ id: string; topicId: string; type: string; correctJson: unknown; dataJson: unknown }>> {
    if (topicIds.length === 0) return [];
    const checks = sql`${questions.dataJson} -> 'scenario' -> 'goal' -> 'checks'`;
    const rows = await db
      .select({
        id: questions.id,
        topicId: questions.topicId,
        type: questions.type,
        correctJson: questions.correctJson,
        // Step П4б (П4б-15): a scenario without a goal is not graded. Only whether the scenario is
        // there and how many goal checks it has are read — the whole content would be the scene
        // graph with its images; the rule itself stays in the shared module, which gets the goal
        // back in the shape it reads. The stored `kind` is not read (П4б-3).
        hasScenario: sql<boolean>`jsonb_typeof(${questions.dataJson} -> 'scenario') = 'object'`,
        goalChecks: sql<number>`CASE WHEN jsonb_typeof(${checks}) = 'array' THEN jsonb_array_length(${checks}) ELSE 0 END`,
      })
      .from(questions)
      .where(inArray(questions.topicId, topicIds));
    return rows.map(({ hasScenario, goalChecks, ...row }) => ({
      ...row,
      dataJson: hasScenario ? { scenario: { goal: { checks: Array.from({ length: Number(goalChecks) || 0 }, () => ({})) } } } : null,
    }));
  }

  async getContentHashesByTopic(topicId: string): Promise<Set<string>> {
    const rows = await db
      .select({ contentHash: questions.contentHash })
      .from(questions)
      .where(and(eq(questions.topicId, topicId), sql`${questions.contentHash} IS NOT NULL`));
    return new Set(rows.map((r) => r.contentHash!));
  }

  async getQuestion(id: string): Promise<Question | undefined> {
    const [question] = await db.select().from(questions).where(eq(questions.id, id));
    return question || undefined;
  }

  async getQuestionsByIds(ids: string[]): Promise<Question[]> {
    if (ids.length === 0) return [];
    return db.select().from(questions).where(inArray(questions.id, ids));
  }

  async createQuestion(question: InsertQuestion): Promise<Question> {
    const id = randomUUID();
    return db.transaction(async (tx) => {
      const [newQuestion] = await tx.insert(questions).values({
        id,
        topicId: question.topicId,
        type: question.type,
        prompt: question.prompt,
        // PRD-57 §4.3: формат текста задания. Перечень колонок здесь ЯВНЫЙ, и поле, не
        // названное в нём, молча не сохраняется — этой граблей трек уже ловил себя трижды.
        promptFormat: question.promptFormat ?? "markdown",
        dataJson: question.dataJson,
        correctJson: question.correctJson,
        // PRD-16 FR-10: `null` — «Не задано» и сохраняется как NULL; 50 — только когда поля нет.
        difficulty: question.difficulty === undefined ? 50 : question.difficulty,
        mediaUrl: question.mediaUrl || null,
        mediaType: question.mediaType || null,
        shuffleAnswers: question.shuffleAnswers ?? true,
        feedback: question.feedback || null,
        feedbackMode: question.feedbackMode || "general",
        feedbackCorrect: question.feedbackCorrect || null,
        feedbackIncorrect: question.feedbackIncorrect || null,
        optionFeedbackJson: question.optionFeedbackJson ?? null,
        contentHash: question.contentHash || null,
        // PRD-66 FR-09a: the stamp is derived from the content being written, so a
        // value supplied by the caller is deliberately ignored.
        psychoHash: stampOf({
          type: question.type,
          prompt: question.prompt,
          dataJson: question.dataJson,
          correctJson: question.correctJson,
        }),
        tags: question.tags ?? [],
        // PRD-30 FR-01: `??` and not `||` — 0 is a legitimate index, only an
        // absent value means «not set».
        orderIndex: question.orderIndex ?? null,
        createdBy: question.createdBy || null,
        // «Сценарий в ИС», plan Э2: a question created with a scenario publishes it now.
        scenarioPublishedAt: publishedScenarioKey(question.type, question.dataJson) === null ? null : new Date(),
      }).returning();
      // PRD-25 FR-20: the topic gained a question — that is a change to it.
      await touchTopics(tx, [newQuestion.topicId]);
      return newQuestion;
    });
  }

  async duplicateQuestion(id: string): Promise<Question | undefined> {
    const original = await this.getQuestion(id);
    if (!original) return undefined;

    const newId = randomUUID();
    return db.transaction(async (tx) => {
      const [newQuestion] = await tx.insert(questions).values({
        id: newId,
        topicId: original.topicId,
        type: original.type,
        prompt: original.prompt + " (копия)",
        promptFormat: original.promptFormat,
        dataJson: original.dataJson,
        correctJson: original.correctJson,
        difficulty: original.difficulty,
        feedback: original.feedback,
        feedbackMode: original.feedbackMode,
        feedbackCorrect: original.feedbackCorrect,
        feedbackIncorrect: original.feedbackIncorrect,
        optionFeedbackJson: original.optionFeedbackJson,
        mediaUrl: original.mediaUrl,
        mediaType: original.mediaType,
        shuffleAnswers: original.shuffleAnswers,
        // The copy carries the «(копия)» suffix, so it is a different instrument and
        // gets a stamp of its own — not the original's, and not an empty column.
        psychoHash: stampOf({
          type: original.type,
          prompt: original.prompt + " (копия)",
          dataJson: original.dataJson,
          correctJson: original.correctJson,
        }),
        tags: original.tags,
        // PRD-30: the copy keeps the original's index. It lands in the same
        // group of equals right next to its source, which is where the author
        // expects to find a duplicate before re-indexing it.
        orderIndex: original.orderIndex,
        // The copy carries the same published scenario, so it keeps its date.
        scenarioPublishedAt: original.scenarioPublishedAt,
      }).returning();
      await touchTopics(tx, [newQuestion.topicId]);
      return newQuestion;
    });
  }

  /**
   * Patch a question.
   *
   * «Сценарий в ИС» (plan Э1-11, Э1-13): a patch that writes `dataJson` of a scenario question replaces its published
   * version, so the scenario draft goes in the same transaction — publication and an archive uploaded in the question
   * drawer alike. `options.draftRevision` is the publication: the draft removed must be of that revision, otherwise
   * someone saved in between, and nothing is written ({@link ScenarioDraftConflictError}).
   *
   * @param id question
   * @param updates the fields to change
   * @param options `draftRevision` — publication of the draft of this revision
   * @throws ScenarioDraftConflictError when `draftRevision` is given and the draft is of another revision
   */
  async updateQuestion(
    id: string,
    updates: Partial<InsertQuestion>,
    options: { draftRevision?: number } = {},
  ): Promise<Question | undefined> {
    return db.transaction(async (tx) => {
      // The question's topic has to be read BEFORE the patch: a question can be
      // moved between topics, and the topic it LEAVES changed too — without this
      // read it would never learn that it lost a question.
      // The content fields come along for the PRD-66 stamp: a patch is PARTIAL, so the
      // new fingerprint is computed over the row as it will be — the patched fields plus
      // the ones it leaves alone. Recomputing it unconditionally keeps an edit that does
      // not touch the content (feedback, media, difficulty) on the SAME stamp, so the
      // observation series survives it.
      const [before] = await tx
        .select({
          topicId: questions.topicId,
          type: questions.type,
          prompt: questions.prompt,
          dataJson: questions.dataJson,
          correctJson: questions.correctJson,
          feedback: questions.feedback,
        })
        .from(questions)
        .where(eq(questions.id, id));
      if (!before) return undefined;

      // PRD-52 (issue 61): the moment the REVIEWED content moves. Same partial-patch rule as the stamp above:
      // the hash is taken over the row as it will be, and the date is written only when it differs from the
      // hash of the row as it was - an edit of difficulty or tags leaves it alone.
      const reviewedBefore = questionReviewHash(before);
      const reviewedAfter = questionReviewHash({
        prompt: updates.prompt ?? before.prompt,
        dataJson: updates.dataJson ?? before.dataJson,
        correctJson: updates.correctJson ?? before.correctJson,
        feedback: updates.feedback !== undefined ? updates.feedback : before.feedback,
      });

      const scenarioBefore = publishedScenarioKey(before.type, before.dataJson);
      const scenarioAfter = publishedScenarioKey(updates.type ?? before.type, updates.dataJson ?? before.dataJson);

      const patch = {
        ...updates,
        // `undefined` is skipped by drizzle, so a value smuggled in `updates` is dropped as well.
        contentChangedAt: reviewedAfter !== reviewedBefore ? new Date() : undefined,
        // «Сценарий в ИС», plan Э2: the published scenario moved — by a publication or by any other write of it.
        // `undefined` leaves the date alone, which also drops a value smuggled in `updates`.
        scenarioPublishedAt: scenarioAfter === scenarioBefore ? undefined : scenarioAfter === null ? null : new Date(),
        psychoHash: stampOf({
          type: updates.type ?? before.type,
          prompt: updates.prompt ?? before.prompt,
          dataJson: updates.dataJson ?? before.dataJson,
          correctJson: updates.correctJson ?? before.correctJson,
        }),
      };
      const [updated] = await tx.update(questions).set(patch).where(eq(questions.id, id)).returning();
      if (!updated) return undefined;
      if (updates.dataJson !== undefined && updated.type === "simulation") {
        // The DELETE locks the row, so a save racing the publication either lands before it (and is caught here) or
        // waits and then finds no draft of its revision.
        const [gone] = await tx
          .delete(scenarioDrafts)
          .where(eq(scenarioDrafts.questionId, id))
          .returning({ revision: scenarioDrafts.revision, savedBy: scenarioDrafts.savedBy, savedAt: scenarioDrafts.savedAt });
        if (options.draftRevision !== undefined && (gone?.revision ?? 0) !== options.draftRevision) {
          throw new ScenarioDraftConflictError({ revision: gone?.revision ?? 0, savedBy: gone?.savedBy ?? null, savedAt: gone?.savedAt ?? null });
        }
      }
      // Same id twice when the topic did not change — touchTopics dedupes.
      await touchTopics(tx, [before.topicId, updated.topicId]);
      return updated;
    });
  }

  async deleteQuestion(id: string): Promise<boolean> {
    return db.transaction(async (tx) => {
      // RETURNING carries the topic id out of the row being deleted, so the
      // parent topic is still known after it is gone — no pre-read needed.
      const result = await tx.delete(questions).where(eq(questions.id, id)).returning();
      await touchTopics(tx, result.map((q) => q.topicId));
      return result.length > 0;
    });
  }

  async deleteQuestionsBulk(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    return db.transaction(async (tx) => {
      // One statement may span several topics; RETURNING yields every parent.
      const result = await tx.delete(questions).where(inArray(questions.id, ids)).returning();
      await touchTopics(tx, result.map((q) => q.topicId));
      return result.length;
    });
  }
}
