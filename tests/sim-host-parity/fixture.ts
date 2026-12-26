/**
 * @module tests/sim-host-parity/fixture
 * @description «Сценарий в ИС», техдолг №4: ОДИН тест для обоих хостов паритета.
 *
 * Тест сохраняется настоящим путём (`testSettingsService.create`) в pglite, а затем веб получает
 * его через настоящий маршрут старта попытки, пакет — через настоящий `buildScormExportData`.
 * Руками не пишется ни `TEST_DATA`, ни ответ старта: иначе сравнение шло бы между двумя
 * описаниями, сделанными тестом, а не между хостами (проект — записка
 * `docs/handoff/HANDOFF-2026-10-08-sim-host-parity.md`, 9.2).
 *
 * Случайность исключена: темы отдают все вопросы в порядке автора, варианты не перемешиваются,
 * пункты-сценарии выдают фиксированный сценарий. Иначе хосты выдали бы разное и сравнивать было
 * бы нечего.
 *
 * Модуль не мокает базу сам: `vi.mock` модуля `server/db` должен стоять в файле теста (он
 * поднимается выше импортов), а сюда приходит уже подменённое хранилище.
 */
import { randomUUID } from "node:crypto";
import { topics, questions, users, testAssignments, testQuestionScoring } from "@shared/schema";
import type { SimCheckOverrides } from "@shared/sim/goal";
import type { Scenario } from "@shared/sim/contract";
import type { Harness } from "../it/db-harness";
import { SCROLL_SCENARIO } from "../helpers/sim-runs";
import { storage } from "../../server/storage";
import { testSettingsService } from "../../server/services/test-settings";

/** Topic and bank ids are fixed: the item keys and the unlock rules refer to them. */
export const T_A = "topic-a";
export const T_B = "topic-b";
export const BANK_1 = "bank-1";
export const BANK_2 = "bank-2";
export const SC_1 = "scenario-1";
export const SC_2 = "scenario-2";
export const SIM_Q1 = "sim-q1";
export const SIM_Q2 = "sim-q2";
/** Step П4в: a topic whose only question is a scenario — the scenario inside an ordinary section. */
export const T_S = "topic-s";
export const SIM_Q3 = "sim-q3";
export const KEY_SC1 = `scenario:${SC_1}`;
export const KEY_SC2 = `scenario:${SC_2}`;
export const LEARNER_ID = "learner-parity";

/**
 * The reference scenario of the contract, the full one with menus and focus (stage Э6) — a real one,
 * so `/finish` can replay its protocol, keyboard and menu steps included. Since step 10 it carries the scrolling
 * directory list (`withScrollList`): a run that scrolls is replayed by both hosts, and every other run plays as before.
 */
export const EXAMPLE_SCENARIO: Scenario = SCROLL_SCENARIO;

/** What a passage varies. Everything else is the same fixture for every passage. */
export interface FixtureOptions {
  /** `all_required_completed` (default) | `all_required_passed`. */
  completionPolicy?: string;
  /** «Итоги раздела» after each item (PRD-19 FR-05a). Default `true`. */
  showSectionResults?: boolean;
  /** «Менять ответ»: a completed scenario may be run again (tech debt №7). Default `false`. */
  allowAnswerChange?: boolean;
  /** «Засчитывать частичное» for scenarios. Default `true`. */
  countPartial?: boolean;
  /**
   * Step П4: the scoring model of the test's scenarios. Default `penalties` — EXPLICITLY, because a new
   * test now gets `axes` (П4-3): every passage written before П4 keeps grading by penalties.
   */
  simModel?: "penalties" | "axes";
  /**
   * Topic B goes LAST in delivery (after both scenarios). By default the last item is a scenario,
   * and «the last section» rules (`isLastSectionWeb`) never come into play: they concern a topic.
   */
  topicLast?: boolean;
  /** Own time limit of scenario item 1, minutes; its section clock then bounds the run. */
  scenarioTimeLimitMinutes?: number;
  /** Step П4б: `false` — the test uses its scenarios as simulations («Прогон сценария»). Default: graded. */
  simGraded?: boolean;
  /** Step П4б: the overrides of the goal checks of scenario question 1 in this test. */
  simChecks?: SimCheckOverrides;
  /**
   * Topic A asks for MORE questions than its bank holds (3 of 2, not «all»): the configured draw and
   * the delivered count part ways — what the hub card shows then is Г1.
   */
  shortBankTopicA?: boolean;
  /**
   * Step П4в: topic S (one scenario question, {@link SIM_Q3}) goes FIRST in delivery — the scenario inside an
   * ordinary section, fixed by «Принять» like any question.
   */
  simSection?: boolean;
  /** «Показывать правильные ответы»: the verdict banner after «Принять». Default `false`. */
  showCorrectAnswers?: boolean;
}

/** Single-choice question; the correct option is always the first one. */
const choice = (id: string, topicId: string, orderIndex: number) => ({
  id,
  topicId,
  // `fixed` delivers by `order_index`; a question without one is SHUFFLED by the package runtime
  // (app.js orderQuestions) but id-ordered by the web, so an unindexed fixture would diverge.
  orderIndex,
  type: "single" as const,
  prompt: `Вопрос ${id}`,
  dataJson: { options: ["верно", "неверно"] },
  correctJson: { correctIndex: 0 },
  shuffleAnswers: false,
});

const simulation = (id: string, topicId: string) => ({
  id,
  topicId,
  type: "simulation" as const,
  prompt: `Сценарий ${id}`,
  dataJson: { scenario: EXAMPLE_SCENARIO },
  correctJson: {},
  shuffleAnswers: false,
});

/** Topics, questions and the learner — once per database. */
export async function seedBank(h: Harness): Promise<void> {
  const db = h.db;
  const names: Record<string, string> = {
    [T_A]: "Тема А",
    [T_B]: "Тема Б",
    [BANK_1]: "Банк сценариев 1",
    [BANK_2]: "Банк сценариев 2",
    [T_S]: "Тема со сценарием",
  };
  for (const [id, name] of Object.entries(names)) {
    await db.insert(topics).values({ id, name, nameNormalized: name.toLowerCase() });
  }
  await db.insert(questions).values([
    choice("qa1", T_A, 1),
    choice("qa2", T_A, 2),
    choice("qb1", T_B, 1),
    choice("qb2", T_B, 2),
    simulation(SIM_Q1, BANK_1),
    simulation(SIM_Q2, BANK_2),
    simulation(SIM_Q3, T_S),
  ] as never);
  await db.insert(users).values({
    id: LEARNER_ID,
    name: "Участник",
    status: "active",
    mustChangePassword: false,
    gdprConsent: true,
  } as never);
}

/**
 * Saves one router test and returns its id. Scenario item ids are unique per call (the key
 * `scenario:<id>` is what both hosts address), so several variants live in one database.
 */
export async function createRouterTest(h: Harness, options: FixtureOptions = {}, suffix = ""): Promise<{
  testId: string;
  keySc1: string;
  keySc2: string;
}> {
  const sc1 = SC_1 + suffix;
  const sc2 = SC_2 + suffix;
  const keySc1 = `scenario:${sc1}`;
  const keySc2 = `scenario:${sc2}`;
  const created = await testSettingsService.create({
    test: {
      title: "Паритет хостов",
      mode: "standard",
      status: "published",
      questionOrder: "fixed",
      overallPassRuleJson: { type: "percent", value: 50 },
      allowAnswerChange: options.allowAnswerChange ?? false,
      showCorrectAnswers: options.showCorrectAnswers ?? false,
      showSectionResults: options.showSectionResults ?? true,
      simScoringJson: {
        model: options.simModel ?? "penalties",
        countPartial: options.countPartial ?? true,
        ...(options.simGraded === false ? { graded: false } : {}),
      },
      flowPolicyJson: {
        mode: "router_by_topics",
        router: {
          completionPolicy: options.completionPolicy ?? "all_required_completed",
          itemOrder: [
            ...(options.simSection ? [`topic:${T_S}`] : []),
            ...(options.topicLast
              ? [`topic:${T_A}`, keySc1, keySc2, `topic:${T_B}`]
              : [`topic:${T_A}`, keySc1, `topic:${T_B}`, keySc2]),
          ],
          sectionUnlockRules: {
            // The scenario opens only after topic A is PASSED — the rule that needs an outcome.
            [keySc1]: { mode: "after_sections_passed", sectionIds: [T_A] },
          },
        },
      },
    } as never,
    sections: [
      ...(options.simSection
        ? [{ topicId: T_S, drawCount: 1, drawAll: true, topicPassRuleJson: { source: "custom", type: "percent", value: 60 } }]
        : []),
      options.shortBankTopicA
        ? { topicId: T_A, drawCount: 3, drawAll: false, topicPassRuleJson: { source: "custom", type: "percent", value: 60 } }
        : { topicId: T_A, drawCount: 2, drawAll: true, topicPassRuleJson: { source: "custom", type: "percent", value: 60 } },
      { topicId: T_B, drawCount: 2, drawAll: true, topicPassRuleJson: { source: "custom", type: "percent", value: 60 } },
    ] as never,
    scenarios: [
      {
        id: sc1,
        topicId: BANK_1,
        questionId: SIM_Q1,
        title: "Сценарий один",
        required: true,
        timeLimitMinutes: options.scenarioTimeLimitMinutes ?? null,
        passRuleJson: { source: "custom", type: "percent", value: 80 },
      },
      { id: sc2, topicId: BANK_2, questionId: SIM_Q2, title: "Сценарий два", required: false },
    ],
  });
  await ensureRouterPage(created.id);
  if (options.simChecks) {
    await h.db.insert(testQuestionScoring).values({
      testId: created.id,
      questionId: SIM_Q1,
      scoringJson: { kind: "simulation", checks: options.simChecks },
    } as never);
  }
  // The learner's list (and so the web start screen) shows only assigned tests.
  await h.db.insert(testAssignments).values({
    id: randomUUID(),
    testId: created.id,
    userId: LEARNER_ID,
    assignedBy: LEARNER_ID,
  } as never);
  return { testId: created.id, keySc1, keySc2 };
}

/** The hub is the test's `router` content page; both hosts need it to return to. */
async function ensureRouterPage(testId: string): Promise<void> {
  const pages = await storage.getContentPages(testId);
  if (pages.some((p) => p.kind === "router")) return;
  await storage.createContentPage({
    testId,
    topicId: null,
    position: "before",
    mode: "template",
    type: "info",
    kind: "router",
    templateKey: "router.menu",
    sortOrder: 0,
    valuesJson: { values: { title: "Разделы" }, placeholderStyles: {} },
  } as never);
}
