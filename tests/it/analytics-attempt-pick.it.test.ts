/**
 * @module tests/it/analytics-attempt-pick.it.test
 * @description PRD-66 FR-51, FR-54b: the choice of one attempt per participant inside the common
 * selection, on a real database.
 *
 * The order of conditions is the subject: which passages are looked at (period, group, source) —
 * then the choice of the attempt — then the conditions on its result. Paging and the total are
 * counted after the choice, and the reader's scope holds at every step.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { attempts, groups, scormAttempts, tests, userGroups, users } from "@shared/schema";
import { createHarness, type Harness } from "./db-harness";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { loadObservations } from "../../server/services/analytics/observations";

const ALL_TESTS = { all: true, ids: new Set<string>() };
const at = (day: number) => new Date(Date.UTC(2026, 8, day, 10));

let testA: string;
let testB: string;
let anna: string;
let boris: string;

/** A finished web passage of a participant. */
async function web(userId: string, day: number, percent: number | null, testId = testA): Promise<string> {
  const id = randomUUID();
  await h.current!.db.insert(attempts).values({
    id, userId, testId, testVersion: 1, variantJson: {},
    resultJson: percent === null
      ? null
      : { overallPercent: percent, overallPassed: percent >= 70, totalPossiblePoints: 20 },
    startedAt: at(day),
    finishedAt: percent === null ? null : at(day),
  } as never);
  return id;
}

/** A passage from the LMS. */
async function lms(over: Record<string, unknown>): Promise<string> {
  const id = randomUUID();
  await h.current!.db.insert(scormAttempts).values({
    id, packageId: null, sessionId: null, testId: testA, origin: "import",
    participantKey: null, groupId: null, userId: null, lmsUserName: "X",
    resultPercent: 60, resultPassed: false, maxPoints: 20,
    startedAt: at(1), finishedAt: at(1), lastActivityAt: at(1), ...over,
  } as never);
  return id;
}

beforeAll(async () => { h.current = await createHarness(); });
afterAll(async () => { await h.current!.close(); });
beforeEach(async () => {
  await h.current!.reset();
  [testA, testB, anna, boris] = Array.from({ length: 4 }, () => randomUUID());
  for (const [id, name] of [[anna, "Анна"], [boris, "Борис"]]) {
    await h.current!.db.insert(users).values({ id, email: `${id}@x.y`, passwordHash: "x", name } as never);
  }
  for (const id of [testA, testB]) {
    await h.current!.db.insert(tests).values({
      id, title: id, overallPassRuleJson: { type: "percent", value: 70 }, createdBy: anna,
    } as never);
  }
});

const idsOf = async (...args: Parameters<typeof loadObservations>) =>
  (await loadObservations(...args)).rows.map(row => row.id).sort();

describe("loadObservations with an attempt rule", () => {
  it("«последняя + не сдал» leaves out a person whose last attempt passed", async () => {
    await web(anna, 1, 40);
    await web(anna, 2, 90);
    await web(boris, 1, 80);
    const failedLast = await web(boris, 2, 50);

    expect(await idsOf({ testIds: [testA], attempts: "last", outcomes: ["failed"] }, ALL_TESTS))
      .toEqual([failedLast]);
  });

  it("an unfinished last attempt has no outcome and is not replaced by the previous one", async () => {
    await web(anna, 1, 40);
    const open = await web(anna, 2, null);

    expect(await idsOf({ attempts: "last", outcomes: ["failed"] }, ALL_TESTS)).toEqual([]);
    expect(await idsOf({ attempts: "last" }, ALL_TESTS)).toEqual([open]);
  });

  it("chooses inside a test: one person keeps a passage in each of two tests", async () => {
    await web(anna, 1, 40, testA);
    const a = await web(anna, 2, 90, testA);
    await web(anna, 3, 40, testB);
    const b = await web(anna, 4, 50, testB);

    expect(await idsOf({ attempts: "last" }, ALL_TESTS)).toEqual([a, b].sort());
  });

  it("applies the period and the group before the choice", async () => {
    const groupId = randomUUID();
    await h.current!.db.insert(groups).values({ id: groupId, name: "Розница" } as never);
    await h.current!.db.insert(userGroups).values({ id: randomUUID(), userId: anna, groupId } as never);
    await web(anna, 1, 40);
    const second = await web(anna, 5, 60);
    await web(anna, 9, 90);
    await web(boris, 5, 60);

    expect(await idsOf({ attempts: "last", to: at(6), groupIds: [groupId] }, ALL_TESTS)).toEqual([second]);
    expect(await idsOf({ attempts: "first", from: at(4), groupIds: [groupId] }, ALL_TESTS)).toEqual([second]);
  });

  it("counts the total and the pages after the choice", async () => {
    await web(anna, 1, 40);
    const annaLast = await web(anna, 3, 90);
    await web(boris, 2, 40);
    const borisLast = await web(boris, 4, 90);

    const first = await loadObservations({ attempts: "last", limit: 1 }, ALL_TESTS);
    const second = await loadObservations({ attempts: "last", limit: 1, offset: 1 }, ALL_TESTS);

    expect([first.total, second.total]).toEqual([2, 2]);
    expect([first.rows[0].id, second.rows[0].id]).toEqual([borisLast, annaLast]);
  });

  it("holds the reader's scope", async () => {
    const visible = await web(anna, 1, 40, testA);
    await web(anna, 2, 90, testB);

    expect(await idsOf({ attempts: "last" }, { all: false, ids: new Set([testA]) })).toEqual([visible]);
    expect(await idsOf({ attempts: "last" }, { all: false, ids: new Set() })).toEqual([]);
  });

  it("«best» ignores passages without a result; unidentified participants are out", async () => {
    await web(anna, 1, 40);
    const best = await web(anna, 2, 90);
    await web(anna, 3, null);
    await web(boris, 3, null);
    await lms({ resultPercent: 100 });

    expect(await idsOf({ attempts: "best" }, ALL_TESTS)).toEqual([best]);
  });

  it("«best» tells apart telemetry passages that round to one whole percent", async () => {
    await lms({ origin: "telemetry", participantKey: "p1", resultPercent: 86.6, startedAt: at(1) });
    const best = await lms({ origin: "telemetry", participantKey: "p1", resultPercent: 87.4, startedAt: at(2) });

    expect(await idsOf({ attempts: "best" }, ALL_TESTS)).toEqual([best]);
  });

  it("sorts fractional percents of both sources by one scale", async () => {
    const low = await lms({ origin: "telemetry", resultPercent: 9.6 });
    const mid = await lms({ origin: "telemetry", resultPercent: 69.6 });
    const web698 = await web(anna, 1, 69.8);
    const high = await lms({ origin: "telemetry", resultPercent: 70.2 });

    const page = await loadObservations({ sort: "result", dir: "asc" }, ALL_TESTS);
    expect(page.rows.map(row => [row.id, row.percent])).toEqual([[low, 9.6], [mid, 69.6], [web698, 69.8], [high, 70.2]]);
  });

  it("«first» does not take a passage the export reported as a repeat", async () => {
    await lms({ participantKey: "p1", attemptNumber: 3 });
    const firstOfP2 = await lms({ participantKey: "p2", attemptNumber: 1 });

    expect(await idsOf({ attempts: "first" }, ALL_TESTS)).toEqual([firstOfP2]);
  });
});
