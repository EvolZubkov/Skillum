/**
 * @module tests/routes.analytics-export-observations
 * @description PRD-56 FR-25: выгрузка теста говорит то же, что экран.
 *
 * Лист «Сводка» считался по одним веб-попыткам, как и сама страница до этого этапа. Экран
 * починили — файл остался бы со своими числами, и автор получил бы два разных ответа на один
 * вопрос: один в браузере, другой в книге, которую он отправит коллеге.
 *
 * Книга уровня теста теперь — общая книга (`POST /api/export/excel` с `testIds: [testId]`);
 * свойство проверяется на ней.
 *
 * Проверяется содержимое книги, а не только её тип: заголовок `Content-Type` ничего не говорит
 * о числах внутри.
 */
import ExcelJS from "exceljs";
import express from "express";
import session from "express-session";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { observationsDouble } from "./helpers/observations-double";

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getUserRoles: vi.fn().mockResolvedValue(["administrator"]),
    getTest: vi.fn(), getTests: vi.fn(), getTopics: vi.fn(),
    getAllAttempts: vi.fn(), async getAttemptsByTests(ids: string[]) { return ((await this.getAllAttempts()) ?? []).filter((a: { testId: string }) => ids.includes(a.testId)); }, getAllScormAttempts: vi.fn(), getScormPackages: vi.fn(),
    getQuestionsByIds: vi.fn(), getTopicCourses: vi.fn(),
    getTestSections: vi.fn(), getTestQuestionScoring: vi.fn(),
    getScales: vi.fn().mockResolvedValue([]),
    getResultVariables: vi.fn().mockResolvedValue([]),
    getQuestionMeasurements: vi.fn().mockResolvedValue([]),
    selectObservations: vi.fn(),
    // Уровни и курсы прохождений LMS — для листов уровней и рекомендаций книги.
    // PRD-56 FR-21h: stored measurements of LMS runs — from the same rows.
    getScormAttemptMeasures: vi.fn(async (ids: string[]) => ((await storageMock.getAllScormAttempts()) ?? [])
      .filter((row: { id: string }) => ids.includes(row.id))
      .map((row: { id: string; scalesJson?: unknown; variablesJson?: unknown }) => ({
        id: row.id, scalesJson: row.scalesJson ?? null, variablesJson: row.variablesJson ?? null,
      }))),
    getScormAttemptOutcomes: vi.fn(async (ids: string[]) => ((await storageMock.getAllScormAttempts()) ?? [])
      .filter((row: { id: string }) => ids.includes(row.id))
      .map((row: { id: string; achievedLevelsJson?: unknown; failedTopicCoursesJson?: unknown }) => ({
        id: row.id, achievedLevelsJson: row.achievedLevelsJson ?? null, failedTopicCoursesJson: row.failedTopicCoursesJson ?? null,
      }))),
    selectAnswersForTest: vi.fn().mockResolvedValue([]),
    // Выданный состав импорта — итог по темам добирает по нему баллы неотвеченных заданий.
    selectDeliveredQuestionIds: vi.fn().mockResolvedValue(new Map()),
    selectOrgSpellings: vi.fn().mockResolvedValue({ organization: [], unit: [], position: [] }),
  },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import exportRouter from "../server/routes/analytics/export";

const TEST = {
  id: "test1", title: "Сертификация", mode: "standard",
  overallPassRuleJson: { type: "percent", value: 70 }, createdAt: new Date(),
};

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  app.use((req: any, _res: any, next: any) => {
    if (req.headers["x-test-user"]) req.session.userId = req.headers["x-test-user"];
    next();
  });
  app.use("/api", exportRouter);
  return app;
}

/** Значение показателя из листа «Сводка». */
async function summaryValue(body: Buffer, label: string): Promise<unknown> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(body as never);
  const sheet = workbook.getWorksheet("Сводка");
  let found: unknown;
  sheet?.eachRow(row => {
    if (String(row.getCell(1).value ?? "").trim() === label) found = row.getCell(2).value;
  });
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.selectObservations.mockImplementation(observationsDouble(storageMock as never));
  storageMock.getUserRoles.mockResolvedValue(["administrator"]);
  storageMock.getUser.mockResolvedValue({ id: "u1", name: "Морозова Анна", email: "a@b.c" });
  storageMock.getTest.mockResolvedValue(TEST);
  storageMock.getTests.mockResolvedValue([TEST]);
  storageMock.getTopics.mockResolvedValue([]);
  storageMock.getQuestionsByIds.mockResolvedValue([]);
  storageMock.getTopicCourses.mockResolvedValue([]);
  storageMock.getTestSections.mockResolvedValue([]);
  storageMock.getTestQuestionScoring.mockResolvedValue([]);
  storageMock.getScormPackages.mockResolvedValue([]);
});

describe("POST /api/export/excel — сводка книги одного теста", () => {
  it("считает прохождения всех источников, а не только веб-попытки", async () => {
    storageMock.getAllAttempts.mockResolvedValue([{
      id: "web-1", testId: "test1", userId: "u1",
      startedAt: new Date("2026-09-11T14:00:00Z"), finishedAt: new Date("2026-09-11T14:20:00Z"),
      variantJson: { sections: [] }, answersJson: {},
      resultJson: { overallPercent: 80, overallPassed: true, totalPossiblePoints: 20, totalEarnedPoints: 16 },
    }]);
    storageMock.getAllScormAttempts.mockResolvedValue([{
      id: "lms-1", testId: "test1", packageId: null, origin: "telemetry",
      userId: null, participantKey: null, groupId: null, lmsUserName: "Иванов Пётр",
      startedAt: new Date("2026-09-10T09:00:00Z"), finishedAt: new Date("2026-09-10T09:30:00Z"),
      resultPercent: 60, resultPassed: false, maxPoints: 20, totalPoints: 12,
    }]);

    const res = await request(makeApp())
      .post("/api/export/excel")
      .set("x-test-user", "author1")
      .send({ testIds: ["test1"] })
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        response.on("end", () => callback(null, Buffer.concat(chunks)));
      });

    expect(res.status).toBe(200);
    expect(await summaryValue(res.body, "Завершённых")).toBe(2);
    expect(await summaryValue(res.body, "Участников")).toBe(2);
    // Средний результат по обоим источникам: (80 + 60) / 2.
    expect(await summaryValue(res.body, "Средний результат")).toBe("70%");
    expect(await summaryValue(res.body, "Процент прохождения")).toBe("50%");
  });
});

describe("POST /api/export/excel — a scenario in words", () => {
  it("prints the type, the run and dashes on the sheets «Ответы» and «Статистика вопросов»", async () => {
    storageMock.getAllAttempts.mockResolvedValue([]);
    storageMock.getAllScormAttempts.mockResolvedValue([{
      id: "lms-1", testId: "test1", packageId: null, origin: "telemetry",
      userId: null, participantKey: null, groupId: null, lmsUserName: null,
      startedAt: new Date("2026-12-26T09:00:00Z"), finishedAt: new Date("2026-12-26T09:01:00Z"),
      resultPercent: 75, resultPassed: true, maxPoints: 1, totalPoints: 0.75,
    }]);
    storageMock.getQuestionsByIds.mockResolvedValue([{
      id: "q1", topicId: "t1", type: "simulation", prompt: "Зарегистрируйте письмо", difficulty: null, tags: null,
      dataJson: { scenario: { goal: { checks: [{}] }, scenes: [] } }, correctJson: {},
    }]);
    storageMock.selectAnswersForTest.mockResolvedValue([{
      questionId: "q1", attemptId: "lms-1", result: "incorrect", latencyMs: null, points: 0.75, maxPoints: 1,
      userAnswer: { outcome: "success", durationMs: 2400, counts: { misses: 1, hints: 0 } }, origin: "telemetry",
    }]);

    const res = await request(makeApp())
      .post("/api/export/excel").set("x-test-user", "author1").send({ testIds: ["test1"] })
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        response.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as never);
    /** The first data row of a sheet by the titles of its columns. */
    const firstRow = (name: string) => {
      const sheet = workbook.getWorksheet(name)!;
      const titles = (sheet.getRow(1).values as unknown[]).slice(1) as string[];
      return Object.fromEntries(titles.map((title, i) => [title, sheet.getRow(2).getCell(i + 1).value]));
    };
    const words = { "Тип": "Сценарий", "Варианты ответа": "—", "Правильный ответ": "—" };
    expect(firstRow("Ответы")).toMatchObject(words);
    expect(Object.values(firstRow("Ответы"))).toContain("Цель достигнута; время 0:02; промахов 1; подсказок 0");
    expect(firstRow("Статистика вопросов")).toMatchObject(words);
  });
});

describe("POST /api/export/excel — a fractional percent from telemetry", () => {
  it("prints 69.6 and points without a floating point tail on «Прохождения» and «Ответы»", async () => {
    storageMock.getAllAttempts.mockResolvedValue([]);
    storageMock.getAllScormAttempts.mockResolvedValue([{
      id: "lms-1", testId: "test1", packageId: null, origin: "telemetry",
      userId: null, participantKey: null, groupId: null, lmsUserName: "Иванов Пётр",
      startedAt: new Date("2026-12-26T09:00:00Z"), finishedAt: new Date("2026-12-26T09:01:00Z"),
      resultPercent: 69.6, resultPassed: false, maxPoints: 10, totalPoints: 6.96 - 1e-15,
    }]);
    storageMock.getQuestionsByIds.mockResolvedValue([{
      id: "q1", topicId: "t1", type: "single", prompt: "Вопрос", difficulty: null, tags: null,
      dataJson: { options: ["А", "Б"] }, correctJson: { correctIndex: 0 },
    }]);
    storageMock.selectAnswersForTest.mockResolvedValue([{
      questionId: "q1", attemptId: "lms-1", result: "incorrect", latencyMs: null, points: 0.1 + 0.2, maxPoints: 1,
      userAnswer: 1, origin: "telemetry",
    }]);

    const res = await request(makeApp())
      .post("/api/export/excel").set("x-test-user", "author1").send({ testIds: ["test1"] })
      .buffer(true)
      .parse((response, callback) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        response.on("end", () => callback(null, Buffer.concat(chunks)));
      });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(res.body as never);
    const rowOf = (sheet: string) => (workbook.getWorksheet(sheet)!.getRow(2).values as unknown[]).map(String);
    expect(rowOf("Ответы")).toContain("0.3");
    const row = rowOf("Прохождения");
    expect(row).toContain("69.6");
    expect(row).toContain("6.96");
    expect(row).toContain("Не сдан");
  });
});
