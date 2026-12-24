/**
 * @module tests/it/analytics-assignment-progress.it.test
 * @description PRD-56 FR-06, FR-09, FR-23: the table of assigned people on a real database.
 *
 * Web and LMS passages meet here, and «Назначено» has to be the same number as in «Результаты по
 * группам»: two screens naming one thing must not disagree.
 */
import { randomUUID } from "node:crypto";
import express from "express";
import session from "express-session";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import {
  attempts, groups, scormAttempts, testAssignments, tests, userGroups, userRoles, users,
} from "@shared/schema";
import { createHarness, type Harness } from "./db-harness";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import analyticsRouter from "../../server/routes/analytics";

const TEST = "test";
const at = (day: number) => new Date(Date.UTC(2026, 8, day, 10));
const app = express();
app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
app.use((req: any, _res, next) => { req.session.userId = "admin"; next(); });
app.use("/api/analytics", analyticsRouter);

const get = async (path: string) => {
  const res = await request(app).get(`/api/analytics${path}`);
  expect(res.status, `${path}: ${JSON.stringify(res.body)}`).toBe(200);
  return res.body;
};
const insert = (table: unknown, values: unknown) => h.current!.db.insert(table as never).values(values as never);

const web = (userId: string, startedAt: Date, finishedAt: Date | null) => insert(attempts, {
  id: randomUUID(), userId, testId: TEST, testVersion: 1, variantJson: { sections: [] }, answersJson: {},
  resultJson: finishedAt ? { overallPercent: 40, overallPassed: false } : null, startedAt, finishedAt,
});
const lms = (over: Record<string, unknown>) => insert(scormAttempts, {
  id: randomUUID(), testId: TEST, origin: "import", sessionId: randomUUID(), attemptNumber: 1,
  startedAt: at(1), finishedAt: at(2), lastActivityAt: at(2), resultPercent: 80, resultPassed: true, ...over,
});

beforeAll(async () => { h.current = await createHarness(); });
afterAll(async () => { await h.current!.close(); });
beforeEach(async () => {
  await h.current!.reset();
  const units: Record<string, string> = { anna: "Приёмка", boris: "Приёмка" };
  for (const id of ["admin", "anna", "boris", "vera", "gleb", "dina"]) {
    await insert(users, { id, email: `${id}@x.y`, passwordHash: "x", name: id, unit: units[id] ?? null });
  }
  await insert(userRoles, { id: randomUUID(), userId: "admin", role: "administrator" });
  await insert(tests, { id: TEST, title: "Тест", overallPassRuleJson: { type: "percent", value: 70 }, createdBy: "admin" });
  await insert(groups, [{ id: "g1", name: "Склад" }, { id: "g2", name: "Офис" }]);
  for (const [userId, groupId] of [["anna", "g1"], ["boris", "g1"], ["vera", "g1"], ["anna", "g2"]]) {
    await insert(userGroups, { id: randomUUID(), userId, groupId });
  }
  // The group of three, one of them also by name; gleb is in no group; dina is not assigned.
  for (const target of [{ groupId: "g1" }, { userId: "anna", dueDate: at(20) }, { userId: "gleb" }]) {
    await insert(testAssignments, {
      id: randomUUID(), testId: TEST, assignedBy: "admin", assignedAt: target.dueDate ? at(5) : at(3), ...target,
    });
  }
  await web("anna", at(1), at(1));
  await web("boris", at(6), null);
  await lms({ userId: "gleb" });
  await lms({ participantKey: "p1" });
  await web("dina", at(7), at(7));
});

const brief = (row: Record<string, unknown>) =>
  [row.name, row.assigned, row.notStarted, row.inProgress, row.completed];

it("puts web and LMS passages into one table", async () => {
  const result = await get(`/tests/${TEST}/assignment-progress`);
  expect(result.rows.map(brief)).toEqual([["Офис", 1, 0, 0, 1], ["Склад", 3, 1, 1, 1], ["Без группы", 1, 0, 0, 1]]);
  expect(brief(result.total)).toEqual(["Итого", 4, 1, 1, 2]);
  expect(result).toMatchObject({ inSeveralGroups: 1, withoutAssignment: 2, ignored: [] });
});

it("names the same «Назначено» as «Результаты по группам»", async () => {
  const { rows } = await get(`/tests/${TEST}/assignment-progress`);
  const { slices } = await get(`/slices?testId=${TEST}&axis=group`);
  const other = new Map(slices.map((slice: { id: string; assigned: number }) => [slice.id.replace("group:", ""), slice.assigned]));
  expect([other.get("g1"), other.get("g2")]).toEqual(
    ["g1", "g2"].map(id => rows.find((row: { id: string }) => row.id === id).assigned),
  );
});

it("filters people by group and unit, and leaves the outcome to the registry", async () => {
  const result = await get(`/tests/${TEST}/assignment-progress?groupId=g1&unit=${encodeURIComponent("приёмка")}&outcome=passed`);
  expect(result.rows.map(brief)).toEqual([["Склад", 2, 0, 1, 1]]);
  expect(result.ignored).toEqual(["outcomes"]);
});

it("lists the people of a row with the last assignment", async () => {
  const { people } = await get(`/tests/${TEST}/assignment-progress/people?row=g1`);
  expect(people).toEqual([
    { userId: "anna", name: "anna", status: "completed", date: at(1).toISOString(), dueDate: at(20).toISOString() },
    { userId: "boris", name: "boris", status: "inProgress", date: at(6).toISOString(), dueDate: null },
    { userId: "vera", name: "vera", status: "notStarted", date: at(3).toISOString(), dueDate: null },
  ]);
});
