/**
 * @module tests/it/attempt-return-term.it.test
 * @description PRD-74: the two columns behind the return term, proven on a real schema.
 *
 * `tests.attempt_return_term_hours` and `attempts.last_activity_at` are written by the app, read
 * by the resume route and gated by a column whitelist in the repository — a column missing from
 * an INSERT or from the `updateAttempt` whitelist is lost without a single error (the same way
 * `assignmentId` once was). Rows made before the migration carry `NULL` in both, and a resume
 * must read that as «no term» / «counts from the start».
 */
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { createHarness, type Harness } from "./db-harness";
import { attempts, tests, users } from "@shared/schema";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { DatabaseStorage } from "../../server/storage";

let storage: DatabaseStorage;
let userId: string;
let testId: string;

beforeAll(async () => {
  h.current = await createHarness();
  storage = new DatabaseStorage();
});
afterAll(async () => {
  await h.current!.close();
});
beforeEach(async () => {
  await h.current!.reset();
  userId = randomUUID();
  testId = randomUUID();
  await h.current!.db.insert(users).values({
    id: userId, email: "a@b.c", passwordHash: "x", name: "Морозова Анна",
  } as never);
  await h.current!.db.insert(tests).values({
    id: testId, title: "Тест", overallPassRuleJson: { type: "percent", value: 70 }, createdBy: userId,
  } as never);
});

function attemptRow(over: Record<string, unknown> = {}) {
  return {
    userId, testId, testVersion: 1, variantJson: { sections: [] },
    answersJson: null, resultJson: null, startedAt: new Date("2026-12-01T10:00:00Z"), finishedAt: null,
    ...over,
  } as never;
}

describe("tests.attempt_return_term_hours", () => {
  it("is NULL for a test that never set it", async () => {
    const [row] = await h.current!.db.select().from(tests).where(eq(tests.id, testId));
    expect(row.attemptReturnTermHours).toBeNull();
  });

  it("round-trips a set term and can be cleared back to NULL", async () => {
    await h.current!.db.update(tests).set({ attemptReturnTermHours: 72 }).where(eq(tests.id, testId));
    expect((await storage.getTest(testId))?.attemptReturnTermHours).toBe(72);
    await h.current!.db.update(tests).set({ attemptReturnTermHours: null }).where(eq(tests.id, testId));
    expect((await storage.getTest(testId))?.attemptReturnTermHours).toBeNull();
  });
});

describe("attempts.last_activity_at", () => {
  it("a new attempt starts with its own start as the last activity", async () => {
    const created = await storage.createAttempt(attemptRow());
    const read = await storage.getAttempt(created.id);
    expect(read?.lastActivityAt?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
  });

  it("an explicit value is stored as given", async () => {
    const at = new Date("2026-12-02T08:30:00Z");
    const created = await storage.createAttempt(attemptRow({ lastActivityAt: at }));
    expect((await storage.getAttempt(created.id))?.lastActivityAt?.toISOString()).toBe(at.toISOString());
  });

  it("updateAttempt moves it (the column is on the whitelist)", async () => {
    const created = await storage.createAttempt(attemptRow());
    const later = new Date("2026-12-05T12:00:00Z");
    await storage.updateAttempt(created.id, { lastActivityAt: later });
    expect((await storage.getAttempt(created.id))?.lastActivityAt?.toISOString()).toBe(later.toISOString());
  });

  it("a row made before the column stays NULL and survives an unrelated update", async () => {
    const id = randomUUID();
    await h.current!.db.insert(attempts).values({
      id, userId, testId, testVersion: 1, variantJson: { sections: [] },
      startedAt: new Date("2026-11-01T10:00:00Z"), lastActivityAt: null,
    } as never);
    expect((await storage.getAttempt(id))?.lastActivityAt).toBeNull();

    await storage.updateAttempt(id, { answersJson: { q1: 0 } });
    const after = await storage.getAttempt(id);
    expect(after?.lastActivityAt).toBeNull();
    expect(after?.answersJson).toEqual({ q1: 0 });
    // The resume route counts such an attempt from its start.
    expect(after?.lastActivityAt ?? after?.startedAt).toEqual(new Date("2026-11-01T10:00:00Z"));
  });
});
