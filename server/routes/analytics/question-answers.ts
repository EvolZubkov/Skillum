/**
 * @module server/routes/analytics/question-answers
 * @description PRD-57 FR-32: ответы одного задания списком и выгрузкой.
 *
 * Свободный текст участника — самое личное, что есть в прохождении, поэтому маршрут закрыт
 * тем же гейтом, что и вся аналитика теста: право плюс область видимости теста. Выгрузка
 * требует отдельного права (`analytics.export`) — как и всякий файл, который уносят из
 * системы.
 *
 * Данные берутся общим сбором ответов (`test-answer-facts`) и слоем наблюдений: свой запрос
 * к таблицам означал бы второе мнение о том, что такое ответ на задание.
 *
 * Список и книга понимают фильтр страницы теста — те же условия, что у психометрики, вместе с
 * «только первой попыткой». Страница вопроса показывает разбор по отобранной выборке, и список
 * ответов под ним не может говорить о других прохождениях.
 */
import { Router, type Request, type Response } from "express";
import ExcelJS from "exceljs";

import { logger } from "../../logger";
import { requirePermission } from "../../middleware/auth";
import { requireTestScope } from "../../middleware/test-scope";
import { storage } from "../../storage";
import { addAoaSheet, workbookToBuffer } from "../../utils/excel";
import { loadObservations, type ObservationFilter } from "../../services/analytics/observations";
import { loadTestAnswerFacts } from "../../services/analytics/test-answer-facts";
import {
  buildQuestionAnswerRows,
  type AnswerObservation,
  type QuestionAnswerRow,
} from "../../services/analytics/question-answers";
import { readTestFilterQuery } from "./observation-query";
import { buildSimulationStats, OUTCOME_LABEL, readSimRun } from "../../services/analytics/simulation-stats";
import { buildSimulationRoutes } from "../../services/analytics/simulation-routes";
import { simulationMapOf } from "../../services/analytics/simulation-map-load";
import { signalsOfRuns, type SignalRun } from "../../services/analytics/simulation-signals";
import { parseSimTraceRunKey, simTraceRunKey, type SimTraceRunKey } from "../../storage/sim-trace-keys";
import { loadRunTraces } from "../../services/analytics/sim-trace-load";
import {
  RUNS_PAGE_MAX,
  simulationRunOfAnswer,
  simulationRunsOf,
  type RunSortKey,
  type RunsRequest,
  type TraceState,
} from "../../services/analytics/simulation-runs";
import type { Outcome } from "@shared/sim/contract";
import { loadTestScoringContext } from "../../services/effective-scoring";
import { dataSourceForAttempt, liveDataSource } from "../../services/test-snapshot";
import { optimumForQuestion } from "../../services/sim/optimum-cache";
import type { AnswerFact } from "../../services/analytics/answers";
import { isSimulation } from "@shared/questions/question-type";
import { scenarioOf } from "@shared/sim/upgrade";
import { scenarioHasGoal } from "@shared/sim/goal";
import { simPricingOf } from "@shared/sim/pricing";

const router = Router();

/** Parameters of the «Прогоны» list (П6-6): its filters and order, not conditions of the selection. */
const RUNS_PARAMS = ["runOutcome", "runAway", "runTrace", "runSort"] as const;
const RUN_SORT_KEYS: readonly RunSortKey[] = ["who", "at", "device", "outcome", "route", "efficiency", "lostness", "duration", "trace"];
const TRACE_STATES: readonly TraceState[] = ["recorded", "truncated", "expired", "missing", "none"];

/**
 * The filters, the order and the portion of the «Прогоны» list from the address.
 *
 * @param req The request.
 */
function readRunsQuery(req: Request): Pick<RunsRequest, "outcome" | "distractions" | "trace" | "sort" | "offset" | "limit"> {
  const text = (name: string) => (typeof req.query[name] === "string" ? (req.query[name] as string) : "");
  const outcome = text("runOutcome");
  const away = text("runAway");
  const trace = text("runTrace");
  const [sortKey, sortDir] = text("runSort").split(":");
  const limit = Number.parseInt(text("limit"), 10);
  return {
    outcome: outcome in OUTCOME_LABEL ? (outcome as Outcome) : "",
    distractions: away === "with" || away === "without" ? away : "",
    trace: (TRACE_STATES as readonly string[]).includes(trace) ? (trace as TraceState) : "",
    sort: (RUN_SORT_KEYS as readonly string[]).includes(sortKey) ? { key: sortKey as RunSortKey, dir: sortDir === "asc" ? "asc" : "desc" } : null,
    offset: Math.max(0, Number.parseInt(text("offset"), 10) || 0),
    limit: Number.isFinite(limit) && limit > 0 ? Math.min(limit, RUNS_PAGE_MAX) : RUNS_PAGE_MAX,
  };
}

/**
 * Step П6: the run of an answer to a scenario question as its stored trace is keyed — the attempt (web) or the
 * telemetry passage, and `SimResult.startedAt`. An imported passage has no trace, nor a compact run without a start.
 *
 * @param fact the answer
 * @returns the run, or `null` when it cannot have a trace
 */
function traceRunOf(fact: AnswerFact): SignalRun | null {
  const startedAt = (fact.answer as { startedAt?: unknown } | null)?.startedAt;
  if (typeof startedAt !== "string" || startedAt === "") return null;
  const protocol = readSimRun(fact.answer)?.events ?? null;
  if (fact.source === "web") return { attemptId: fact.attemptId, runStartedAt: startedAt, protocol };
  if (fact.source === "telemetry") return { scormAttemptId: fact.attemptId, runStartedAt: startedAt, protocol };
  return null;
}

/**
 * The facts with the run each one's trace is stored under (`run: null` — none can exist).
 *
 * @param facts The answers.
 */
function withTraceRuns<T extends AnswerFact>(facts: readonly T[]): Array<T & { run: SimTraceRunKey | null }> {
  return facts.map((fact) => {
    const traced = traceRunOf(fact);
    if (!traced) return { ...fact, run: null };
    const { protocol: _protocol, ...run } = traced;
    return { ...fact, run };
  });
}

/** Как источник прохождения подписывается человеку. */
const SOURCE_TITLE: Record<string, string> = {
  web: "Веб",
  telemetry: "Телеметрия LMS",
  import: "Импорт",
};

/** Исход ответа словами: у неоценённого ответа «неверно» было бы ложью. */
const RESULT_TITLE: Record<string, string> = {
  correct: "Верно",
  partial: "Частично",
  incorrect: "Неверно",
  neutral: "Без оценки",
};

/**
 * Conditions of the page, when the address carries any.
 *
 * Without a single condition the answer is every passage of the test. With conditions the reading
 * is the common one (`readTestFilterQuery`), the attempt rule included.
 *
 * @param req request
 * @param testId the test of the route
 * @returns the filter, or `null` when there are no conditions
 */
function readSelection(req: Request, testId: string): ObservationFilter | null {
  // Paging, the device of a scenario page (П6-4), the map state and the list's own filters and order (П6-6) are not
  // conditions of the selection.
  const notConditions = new Set(["offset", "limit", "device", "state", ...RUNS_PARAMS]);
  const named = Object.keys(req.query).some(name => !notConditions.has(name));
  return named ? readTestFilterQuery(req, testId) : null;
}

/**
 * Собрать список ответов задания; `null` — задания в этом тесте нет.
 *
 * @param testId тест
 * @param questionId задание
 * @param selection условия страницы; `null` — все прохождения теста
 */
async function selectFacts(
  testId: string,
  questionId: string,
  selection: ObservationFilter | null,
) {
  // Область видимости уже проверена гейтом маршрута, поэтому здесь она открыта — ровно как
  // на странице теста.
  const observations = await loadObservations(
    selection ?? { testIds: [testId] },
    { all: true, ids: new Set([testId]) },
  );

  // PRD-70 FR-01: the test by query, not the whole table filtered in memory.
  const attempts = (await storage.getAttemptsByTests([testId]))
    .filter((attempt) => attempt.resultJson !== null);

  const { facts, questionById } = await loadTestAnswerFacts(testId, attempts);
  const question = questionById.get(questionId);
  if (!question) return null;

  // С условиями страницы ответы ограничены отобранными прохождениями — веб, телеметрия и импорт
  // одинаково. Без условий — прежнее поведение: все ответы теста.
  let selected = facts;
  if (selection) {
    const inScope = new Set(observations.rows.map((row) => row.id));
    selected = facts.filter((fact) => inScope.has(fact.attemptId));
  }

  return { question, selected: selected.filter((fact) => fact.questionId === questionId), observations };
}

/**
 * Ответы задания строками — для списка и выгрузки.
 */
async function collect(
  testId: string,
  questionId: string,
  selection: ObservationFilter | null,
): Promise<{
  question: { id: string; type: string; prompt: string };
  rows: QuestionAnswerRow[];
} | null> {
  const found = await selectFacts(testId, questionId, selection);
  if (!found) return null;
  const { question, selected, observations } = found;
  const byAttempt = new Map<string, AnswerObservation>(
    observations.rows.map((row) => [row.id, {
      participant: row.participant,
      finishedAt: row.finishedAt,
      startedAt: row.startedAt,
      source: row.source,
    }]),
  );

  return {
    question: { id: question.id, type: question.type, prompt: question.prompt },
    rows: buildQuestionAnswerRows({ questionId, question, facts: selected, observations: byAttempt }),
  };
}

/**
 * The answers to a scenario question in the page's selection, as the scenario tabs read them (Э5б, step П6).
 *
 * @param req the request: the test, the question, the page's conditions and `device`
 * @returns the scenario and the facts, or an HTTP refusal
 */
async function scenarioFacts(req: Request) {
  const { testId, questionId } = req.params;
  const found = await selectFacts(testId, questionId, readSelection(req, testId));
  if (!found) return { refusal: { status: 404, error: "Задание не входит в этот тест" } } as const;
  const scenario = scenarioOf(found.question.dataJson);
  if (!isSimulation(found.question.type) || !scenario) return { refusal: { status: 422, error: "Задание не сценарий" } } as const;
  // К1, решение 136: «участников N» у исходных строк неверной команды — по участнику прохождения.
  const participantOf = new Map(found.observations.rows.map((row) => [row.id, row.participantId ?? row.id]));
  // П6-13: the participant of a trajectory, as the attempts list shows it.
  const whoOf = new Map(found.observations.rows.map((row) => [row.id, row.participant]));
  // П6-6: when the passage started — the time of a run whose answer does not carry its own.
  const atOf = new Map(found.observations.rows.map((row) => [row.id, row.startedAt.toISOString()]));
  const facts = found.selected.map((fact) => ({
    ...fact,
    participant: participantOf.get(fact.attemptId) ?? fact.attemptId,
    who: whoOf.get(fact.attemptId),
    at: atOf.get(fact.attemptId) ?? null,
  }));
  const device = typeof req.query.device === "string" && req.query.device !== "" ? req.query.device : null;
  return { found, scenario, facts, device, optimum: optimumForQuestion(found.question) } as const;
}

// «Сценарий в ИС» (Э5б): аналитика вопроса-сценария — исходы, разбор по сценам, типичные ошибки,
// карта промахов. Те же условия страницы и та же выборка фактов, что у ответов задания.
router.get(
  "/tests/:testId/questions/:questionId/simulation",
  requirePermission("analytics.read"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    try {
      const input = await scenarioFacts(req);
      if (input.refusal) return res.status(input.refusal.status).json({ error: input.refusal.error });
      const { found, scenario, device, optimum } = input;
      // П6-17: признаки следа — у прогонов, чей след хранится.
      const runs = input.facts.map((fact) => ({ fact, run: traceRunOf(fact) }));
      const signals = await signalsOfRuns(req.params.questionId, runs.flatMap(({ run }) => (run ? [run] : [])));
      const facts = runs.map(({ fact, run }) => ({ ...fact, signals: run ? signals.get(simTraceRunKey(run)) ?? null : null }));
      // П6-3: оптимум запечён по содержанию вопроса; порог эффективности — тот, что разрешил тест.
      const scoring = (await loadTestScoringContext(req.params.testId, liveDataSource())).resolve(found.question).scoring;
      res.json(buildSimulationStats(scenario, facts, {
        device,
        optimum,
        ...(scoring?.kind === "simulation" ? { threshold: scoring.minEfficiency, pricing: simPricingOf(scenarioHasGoal(scenario), scoring) } : {}),
      }));
    } catch (error) {
      logger.error("GET question simulation error: " + (error as Error).message);
      res.status(500).json({ error: "Не удалось собрать аналитику сценария" });
    }
  },
);

// Шаг П6 (П6-2, П6-8): вкладка «Карта» — рейл состояний и слои выбранного; след — у последних 500 прогонов.
router.get(
  "/tests/:testId/questions/:questionId/simulation/map",
  requirePermission("analytics.read"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    try {
      const input = await scenarioFacts(req);
      if (input.refusal) return res.status(input.refusal.status).json({ error: input.refusal.error });
      const test = await storage.getTest(req.params.testId);
      const state = typeof req.query.state === "string" && req.query.state !== "" ? req.query.state : null;
      const selection = Object.entries(req.query)
        .filter(([name]) => name !== "state" && name !== "device")
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([name, value]) => `${name}=${String(value)}`)
        .join("&");
      res.json(await simulationMapOf(input.scenario, withTraceRuns(input.facts), {
        testId: req.params.testId,
        questionId: req.params.questionId,
        selection,
        device: input.device,
        state,
        retentionDays: test?.simTraceRetentionDays ?? 365,
      }));
    } catch (error) {
      logger.error("GET question simulation map error: " + (error as Error).message);
      res.status(500).json({ error: "Не удалось собрать карту сценария" });
    }
  },
);

// Шаг П6 (П6-5): вкладка «Маршруты» — маршруты и потоки по той же выборке.
router.get(
  "/tests/:testId/questions/:questionId/simulation/routes",
  requirePermission("analytics.read"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    try {
      const input = await scenarioFacts(req);
      if (input.refusal) return res.status(input.refusal.status).json({ error: input.refusal.error });
      res.json(buildSimulationRoutes(input.scenario, input.facts, { device: input.device, optimum: input.optimum }));
    } catch (error) {
      logger.error("GET question simulation routes error: " + (error as Error).message);
      res.status(500).json({ error: "Не удалось собрать маршруты сценария" });
    }
  },
);

// Шаг П6 (П6-6, П6-7, П6-17): вкладка «Прогоны» — прогоны по одному с признаком следа и отвлечениями, порциями.
router.get(
  "/tests/:testId/questions/:questionId/simulation/runs",
  requirePermission("analytics.read"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    try {
      const input = await scenarioFacts(req);
      if (input.refusal) return res.status(input.refusal.status).json({ error: input.refusal.error });
      const test = await storage.getTest(req.params.testId);
      res.json(await simulationRunsOf(input.scenario, req.params.questionId, withTraceRuns(input.facts), {
        device: input.device,
        optimum: input.optimum,
        retentionDays: test?.simTraceRetentionDays ?? 365,
        ...readRunsQuery(req),
      }));
    } catch (error) {
      logger.error("GET question simulation runs error: " + (error as Error).message);
      res.status(500).json({ error: "Не удалось собрать прогоны сценария" });
    }
  },
);

/**
 * The scenario a run was played on: the question at the version of its passage (the snapshot the passage is pinned
 * to), else the question as it is now. A replay draws the scenes the participant saw, not the ones edited since.
 *
 * @param run The run.
 * @param questionId The question.
 */
async function playedScenario(run: SimTraceRunKey, questionId: string) {
  const owner = "attemptId" in run ? await storage.getAttempt(run.attemptId) : await storage.getScormAttempt(run.scormAttemptId);
  const source = await dataSourceForAttempt(owner?.snapshotId ?? null);
  const [question] = await source.getQuestionsByIds([questionId]);
  return question ? scenarioOf(question.dataJson) : null;
}

// Шаг П6 (П6-9): воспроизведение одного прогона — сводка, протокол, сценарий в версии прохождения и след.
// Прогон ищется среди ответов этого теста на это задание: чужой тест его ключом не откроет.
router.get(
  "/tests/:testId/questions/:questionId/simulation/runs/:runKey",
  requirePermission("analytics.read"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    try {
      const { testId, questionId, runKey } = req.params;
      const key = parseSimTraceRunKey(runKey);
      if (!key) return res.status(404).json({ error: "Прогон не найден" });
      const found = await selectFacts(testId, questionId, null);
      if (!found) return res.status(404).json({ error: "Задание не входит в этот тест" });
      const live = scenarioOf(found.question.dataJson);
      if (!isSimulation(found.question.type) || !live) return res.status(422).json({ error: "Задание не сценарий" });
      const wanted = simTraceRunKey(key);
      const fact = withTraceRuns(found.selected).find((f) => f.run !== null && simTraceRunKey(f.run) === wanted);
      if (!fact || !fact.run) return res.status(404).json({ error: "Прогон не найден" });
      const observation = found.observations.rows.find((row) => row.id === fact.attemptId);
      const test = await storage.getTest(testId);
      // The summary reads the run the way the «Прогоны» list does, so the page repeats the row it was opened from.
      const summary = await simulationRunOfAnswer(live, questionId, fact, {
        optimum: optimumForQuestion(found.question),
        retentionDays: test?.simTraceRetentionDays ?? 365,
      });
      if (!summary) return res.status(404).json({ error: "Прогон не найден" });
      const recorded = summary.trace === "recorded" || summary.trace === "truncated";
      const trace = recorded ? (await loadRunTraces(questionId, [fact.run])).get(wanted) ?? null : null;
      res.json({
        run: {
          ...summary,
          attemptId: fact.attemptId,
          who: observation?.participant ?? "Неизвестный участник",
          at: fact.run.runStartedAt,
        },
        title: found.question.prompt,
        scenario: (await playedScenario(fact.run, questionId)) ?? live,
        answer: fact.answer,
        trace,
      });
    } catch (error) {
      logger.error("GET question simulation run error: " + (error as Error).message);
      res.status(500).json({ error: "Не удалось открыть прогон" });
    }
  },
);

// GET /api/analytics/tests/:testId/questions/:questionId/answers — ответы задания списком
router.get(
  "/tests/:testId/questions/:questionId/answers",
  requirePermission("analytics.read"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    try {
      const { testId, questionId } = req.params;
      const found = await collect(testId, questionId, readSelection(req, testId));
      if (!found) return res.status(404).json({ error: "Задание не входит в этот тест" });
      // Э4а: страница вопроса читает ответы порциями при прокрутке. Без `limit` — все разом,
      // как раньше: так ответ остаётся совместимым с прежними читателями.
      const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? "0"), 10) || 0);
      const limitRaw = Number.parseInt(String(req.query.limit ?? ""), 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : null;
      res.json({
        questionId,
        questionType: found.question.type,
        total: found.rows.length,
        offset,
        rows: limit === null ? found.rows.slice(offset) : found.rows.slice(offset, offset + limit),
      });
    } catch (error) {
      logger.error("GET question answers error: " + (error as Error).message);
      res.status(500).json({ error: "Не удалось собрать ответы задания" });
    }
  },
);

// GET .../answers/export/excel — та же выборка книгой, по тем же условиям страницы
router.get(
  "/tests/:testId/questions/:questionId/answers/export/excel",
  requirePermission("analytics.export"),
  requireTestScope("analytics", "testId"),
  async (req: Request, res: Response) => {
    try {
      const { testId, questionId } = req.params;
      const found = await collect(testId, questionId, readSelection(req, testId));
      if (!found) return res.status(404).json({ error: "Задание не входит в этот тест" });

      const data: unknown[][] = [
        ["Участник", "Источник", "Когда", "Ответ", "Длина", "Исход", "Время на задании, с"],
        ...found.rows.map((row) => [
          row.participant,
          SOURCE_TITLE[row.source] ?? row.source,
          row.at ? new Date(row.at).toLocaleString("ru-RU") : "—",
          row.answer,
          row.length,
          RESULT_TITLE[row.outcome] ?? row.outcome,
          row.latencyMs === null ? "—" : Math.round(row.latencyMs / 1000),
        ]),
      ];

      const workbook = new ExcelJS.Workbook();
      addAoaSheet(workbook, "Ответы задания", data, [28, 18, 20, 80, 10, 14, 20]);
      const buffer = await workbookToBuffer(workbook);

      const filename = `answers_${questionId}_${new Date().toISOString().split("T")[0]}.xlsx`;
      res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(filename)}"`);
      res.send(buffer);
    } catch (error) {
      logger.error("Excel export of question answers error: " + (error as Error).message);
      res.status(500).json({ error: "Не удалось выгрузить ответы задания" });
    }
  },
);

export default router;
