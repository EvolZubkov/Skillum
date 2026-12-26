/**
 * @module tests/routes.questions-scenario-banks
 * @description `GET /api/questions/scenario-banks` — banks of scenarios for the test drawer
 * (PLAN_sim_drawer_editor.md, task 1; cards 5.1 and 5.3 of `test-editor-screens.md`): each bank says
 * whether the reader may edit it — the same predicate that guards saving a question — and a question
 * without a published scenario (the «Новый сценарий» stub) is not part of a bank.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import { exampleFull } from "./helpers/sim-example";

vi.hoisted(() => {
  process.env.DATABASE_URL = "postgresql://fake/test";
});

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getUserRoles: vi.fn(),
    getUserGroups: vi.fn(),
    getActiveTopicGrantsForGrantees: vi.fn(),
    getSharedTopicIds: vi.fn(),
    getTopicIdsByOwner: vi.fn(),
    getTopic: vi.fn(),
    getTopics: vi.fn(),
    getQuestionsByTopic: vi.fn(),
    getMediaAsset: vi.fn(),
  },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/db", () => ({ db: {} }));
vi.mock("../server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import questionsRouter from "../server/routes/questions";

const OWN = { id: "t-own", name: "Работа в СЭД", ownerId: "author1", visibility: "private" };
const SHARED = { id: "t-shared", name: "Общий банк", ownerId: "other", visibility: "shared" };

const published = (id: string, topicId: string) => ({
  id, topicId, type: "simulation", prompt: "Задание", dataJson: { scenario: exampleFull() },
});
const stub = (id: string, topicId: string) => ({
  id, topicId, type: "simulation", prompt: "Новый сценарий", dataJson: {},
});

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

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getUser.mockResolvedValue({ id: "author1", status: "active" });
  storageMock.getUserRoles.mockResolvedValue(["author"]);
  storageMock.getUserGroups.mockResolvedValue([]);
  storageMock.getActiveTopicGrantsForGrantees.mockResolvedValue([]);
  storageMock.getSharedTopicIds.mockResolvedValue([SHARED.id]);
  storageMock.getTopicIdsByOwner.mockResolvedValue([OWN.id]);
  storageMock.getTopics.mockResolvedValue([OWN]);
  storageMock.getMediaAsset.mockResolvedValue(undefined);
  storageMock.getQuestionsByTopic.mockImplementation(async (topicId: string) => [published(`q-${topicId}`, topicId)]);
});

describe("GET /api/questions/scenario-banks — право на правку банка", () => {
  it("«editable: true» у темы автора", async () => {
    const res = await request(app).get("/api/questions/scenario-banks");
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].editable).toBe(true);
  });

  it("«editable: false» у общей чужой темы", async () => {
    storageMock.getTopics.mockResolvedValue([SHARED]);
    const res = await request(app).get("/api/questions/scenario-banks");
    expect(res.body[0].topicId).toBe(SHARED.id);
    expect(res.body[0].editable).toBe(false);
  });

  it("«editable: true» при гранте manage", async () => {
    storageMock.getTopics.mockResolvedValue([SHARED]);
    storageMock.getActiveTopicGrantsForGrantees.mockResolvedValue([{ topicId: SHARED.id, accessLevel: "manage" }]);
    const res = await request(app).get("/api/questions/scenario-banks");
    expect(res.body[0].editable).toBe(true);
  });

  it("«editable: false» при гранте use", async () => {
    storageMock.getTopics.mockResolvedValue([SHARED]);
    storageMock.getActiveTopicGrantsForGrantees.mockResolvedValue([{ topicId: SHARED.id, accessLevel: "use" }]);
    const res = await request(app).get("/api/questions/scenario-banks");
    expect(res.body[0].editable).toBe(false);
  });
});

describe("GET /api/questions/scenario-banks — заготовки", () => {
  it("банк, где все вопросы-сценарии без опубликованного сценария, не отдаётся", async () => {
    storageMock.getQuestionsByTopic.mockResolvedValue([stub("s1", OWN.id), stub("s2", OWN.id)]);
    const res = await request(app).get("/api/questions/scenario-banks");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
  });

  it("заготовка рядом с опубликованным сценарием в список не попадает", async () => {
    storageMock.getQuestionsByTopic.mockResolvedValue([published("p1", OWN.id), stub("s1", OWN.id)]);
    const res = await request(app).get("/api/questions/scenario-banks");
    expect(res.body[0].scenarios.map((s: { questionId: string }) => s.questionId)).toEqual(["p1"]);
  });
});
