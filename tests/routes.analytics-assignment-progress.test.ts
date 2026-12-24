/**
 * @module tests/routes.analytics-assignment-progress
 * @description PRD-56 FR-09, FR-23: the routes of «Контроль прохождения по группам».
 *
 * The calculation is checked on the service; here — the rights, the reading of the page filter and
 * the choice of the row whose people are asked for.
 */
import express from "express";
import session from "express-session";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { storageMock, progress, people } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getUserRoles: vi.fn(),
    getTest: vi.fn(),
    getTestIdsByOwner: vi.fn().mockResolvedValue([]),
    getUserTestGrants: vi.fn().mockResolvedValue([]),
    getTestGrantForUser: vi.fn(),
    getTestFolders: vi.fn(),
    getTestFolderGrants: vi.fn(),
    getTestFolderIdOfTest: vi.fn(),
  },
  progress: vi.fn(),
  people: vi.fn(),
}));
vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/services/analytics/assignment-progress", () => ({
  readAssignmentProgress: progress, readAssignmentPeople: people,
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import router from "../server/routes/analytics/assignment-progress";

function makeApp() {
  const app = express();
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  app.use((req: any, _res, next) => {
    if (req.headers["x-test-user"]) req.session.userId = req.headers["x-test-user"];
    next();
  });
  app.use("/api/analytics", router);
  return app;
}
const get = (path: string, user: string | null = "admin") => {
  const req = request(makeApp()).get(`/api/analytics/tests/test1/assignment-progress${path}`);
  return user ? req.set("x-test-user", user) : req;
};

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getUser.mockImplementation(async (id: string) => ({ id, email: `${id}@x.y`, status: "active" }));
  storageMock.getUserRoles.mockResolvedValue(["administrator"]);
  storageMock.getTest.mockResolvedValue({ id: "test1", title: "T", ownerId: "someone" });
  storageMock.getTestIdsByOwner.mockResolvedValue([]);
  storageMock.getUserTestGrants.mockResolvedValue([]);
  storageMock.getTestFolders.mockResolvedValue([]);
  storageMock.getTestFolderGrants.mockResolvedValue([]);
  progress.mockResolvedValue({ assigned: true, rows: [] });
  people.mockResolvedValue({ row: {}, people: [] });
});

describe("assignment progress routes", () => {
  it("passes the whole page filter to the calculation", async () => {
    const res = await get("?groupId=g1&groupId=none&unit=Склад&outcome=failed");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ assigned: true, rows: [] });
    expect(progress).toHaveBeenCalledWith("test1", {
      testIds: ["test1"], groupIds: ["g1", "none"], units: ["Склад"], outcomes: ["failed"],
    });
  });

  it("gives the people of the asked row under the same filter", async () => {
    expect((await get("/people?row=g1&unit=Склад")).status).toBe(200);
    expect(people).toHaveBeenCalledWith("test1", { testIds: ["test1"], units: ["Склад"] }, "g1");
  });

  it("answers 400 without a row and 404 for a row the table does not have", async () => {
    expect((await get("/people")).status).toBe(400);
    people.mockResolvedValue(null);
    expect((await get("/people?row=g9")).status).toBe(404);
  });

  it.each(["", "/people?row=g1"])("refuses a reader without the right to the test: %s", async path => {
    storageMock.getUserRoles.mockResolvedValue(["author"]);
    expect((await get(path, "stranger")).status).toBe(403);
    expect((await get(path, null)).status).toBe(401);
    expect(progress).not.toHaveBeenCalled();
    expect(people).not.toHaveBeenCalled();
  });

  it("answers 500 when the reading fails", async () => {
    progress.mockRejectedValue(new Error("db"));
    people.mockRejectedValue(new Error("db"));
    expect((await get("")).status).toBe(500);
    expect((await get("/people?row=g1")).status).toBe(500);
  });
});
