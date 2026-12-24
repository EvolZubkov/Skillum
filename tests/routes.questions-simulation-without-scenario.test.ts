/**
 * @module tests/routes.questions-simulation-without-scenario
 *
 * «Сценарий в ИС», план Э2, Э2-17 (владелец, 2026-12-13): вопрос «Сценарий» сохраняется и без сценария — его начинают
 * в окне редактора, а до публикации участник видит «Задание недоступно». Сценарий, если он прислан, проверяется
 * по-прежнему: негодный не сохраняется.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";

vi.hoisted(() => {
  process.env.DATABASE_URL = "postgresql://fake/test";
});

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getUserRoles: vi.fn(),
    getUserGroups: vi.fn(),
    getActiveTopicGrantsForGrantees: vi.fn(),
    getTopic: vi.fn(),
    getTopics: vi.fn(),
    getQuestion: vi.fn(),
    getQuestionsByTopic: vi.fn(),
    createQuestion: vi.fn(),
    updateQuestion: vi.fn(),
    getTestsUsingTopic: vi.fn(),
    getTestSectionsByTopic: vi.fn(),
    getMeasurementsForQuestions: vi.fn(),
    getTestQuestionScoring: vi.fn(),
    getAdaptiveLevels: vi.fn(),
    getTopicPageRefs: vi.fn(),
    getResultVariables: vi.fn(),
    getTest: vi.fn(),
  },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/db", () => ({ db: {} }));
vi.mock("../server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import questionsRouter from "../server/routes/questions";

const TOPIC = { id: "t1", name: "Охрана труда", ownerId: "author1", visibility: "private" };

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  app.use((req: any, _res: any, next: any) => {
    req.session.userId = "author1";
    next();
  });
  app.use("/api/questions", questionsRouter);
  return app;
}

const app = makeApp();

const body = (dataJson: unknown) => ({ topicId: TOPIC.id, type: "simulation", prompt: "Зарегистрируйте письмо", dataJson, correctJson: {} });

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getUser.mockResolvedValue({ id: "author1", status: "active" });
  storageMock.getUserRoles.mockResolvedValue(["author"]);
  storageMock.getUserGroups.mockResolvedValue([]);
  storageMock.getActiveTopicGrantsForGrantees.mockResolvedValue([]);
  storageMock.getTopic.mockResolvedValue(TOPIC);
  storageMock.getTopics.mockResolvedValue([TOPIC]);
  storageMock.createQuestion.mockImplementation(async (input: unknown) => ({ id: "q1", ...(input as object) }));
});

describe("POST /api/questions — вопрос «Сценарий»", () => {
  it("без сценария принимается", async () => {
    const res = await request(app).post("/api/questions").send(body({}));
    expect(res.status).toBe(201);
    expect(storageMock.createQuestion).toHaveBeenCalled();
  });

  it("с негодным сценарием отклоняется", async () => {
    const res = await request(app).post("/api/questions").send(body({ scenario: { format: "skillum.sim-scenario", version: 2 } }));
    expect(res.status).toBe(422);
    expect(storageMock.createQuestion).not.toHaveBeenCalled();
  });
});
