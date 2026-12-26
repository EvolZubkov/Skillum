/**
 * PRD-25: home-page section builders. Storage is mocked — these tests pin the
 * shaping and ordering rules, not the DAL.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Role } from "@shared/access";

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getAssignedTestsForUser: vi.fn(),
    getTestSections: vi.fn(),
    getAttemptsByUserAndTest: vi.fn(),
    getAttemptsByUser: vi.fn(),
    // PRD-31: attempts here carry no assignment, so they all fall into the implicit
    // legacy bucket (null) — one assignment as far as the access rules are concerned.
    getCurrentAssignmentId: vi.fn().mockResolvedValue(null),
    getTest: vi.fn(),
    getTests: vi.fn(),
    getTestScenariosByTests: vi.fn().mockResolvedValue([]),
    getUserTestGrants: vi.fn().mockResolvedValue([]),
    getTestFolders: vi.fn().mockResolvedValue([]),
    getTestFolderGrants: vi.fn().mockResolvedValue([]),
    getActiveTopicGrantsForGrantees: vi.fn().mockResolvedValue([]),
    getTopics: vi.fn(),
    getQuestionsByTopic: vi.fn(),
  },
}));
vi.mock("../server/storage", () => ({ storage: storageMock }));

const { accessMock } = vi.hoisted(() => ({
  accessMock: {
    readableTestScope: vi.fn(),
    visibleTopicScope: vi.fn(),
    getPublicationState: vi.fn(),
  },
}));
// Only the scopes are stubbed: which rights are GRANTED is decided by the real rules over the storage mock.
vi.mock("../server/services/test-access", async (original) => ({
  ...(await original<typeof import("../server/services/test-access")>()),
  readableTestScope: accessMock.readableTestScope,
}));
vi.mock("../server/services/topic-access", async (original) => ({
  ...(await original<typeof import("../server/services/topic-access")>()),
  visibleTopicScope: accessMock.visibleTopicScope,
}));
vi.mock("../server/services/test-snapshot", async (original) => ({
  ...(await original<typeof import("../server/services/test-snapshot")>()),
  getPublicationState: accessMock.getPublicationState,
}));

import { buildAssigned, buildRecentResults } from "../server/services/home/assigned";
import { buildMyTests } from "../server/services/home/my-tests";
import { buildMyTopics } from "../server/services/home/my-topics";

const t1 = { id: "t1", title: "JS", description: null, maxAttempts: 2, retakePolicyJson: null };
const t2 = { id: "t2", title: "TS", description: null, maxAttempts: null, retakePolicyJson: null };

/** `YYYY-MM-DD` shifted from today, matching the UTC calendar-day cooldown math. */
function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86400000);
}

/**
 * PRD-31 §3: barrier A (the calendar cooldown) guards the boundary BETWEEN
 * assignments, so a case that exercises it must place the prior attempt in an
 * EARLIER assignment and put the learner on a fresh one. Inside a single
 * assignment the cooldown deliberately does not apply — that is the defect the
 * PRD fixed, so a test asserting the opposite would re-introduce it.
 */
function onNewAssignment() {
  storageMock.getCurrentAssignmentId.mockResolvedValue("a-new");
}

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getTestSections.mockResolvedValue([{ drawCount: 5 }]);
  // `clearAllMocks` wipes CALLS, not implementations: without this, `onNewAssignment`
  // would leak into every later case and move its attempts out of the bucket they
  // are meant to be in.
  storageMock.getCurrentAssignmentId.mockResolvedValue(null);
});

describe("buildAssigned", () => {
  it("puts a test with an in-progress attempt first", async () => {
    storageMock.getAssignedTestsForUser.mockResolvedValue([t1, t2]);
    storageMock.getAttemptsByUserAndTest.mockImplementation(async (_u: string, testId: string) =>
      testId === "t2" ? [{ id: "a2", finishedAt: null, variantJson: null }] : [],
    );

    const result = await buildAssigned("u1");

    expect(result.items[0].testId).toBe("t2");
    expect(result.items[0].inProgressAttemptId).toBe("a2");
    expect(result.items[1].testId).toBe("t1");
    expect(result.items[1].inProgressAttemptId).toBeNull();
    expect(result.total).toBe(2);
  });

  it("drops a test whose attempt cap is spent", async () => {
    storageMock.getAssignedTestsForUser.mockResolvedValue([t1, t2]);
    storageMock.getAttemptsByUserAndTest.mockImplementation(async (_u: string, testId: string) =>
      testId === "t1"
        ? [
            { id: "a1", finishedAt: daysAgo(3), variantJson: null, assignmentId: null },
            { id: "a2", finishedAt: daysAgo(2), variantJson: null, assignmentId: null },
          ]
        : [],
    );

    const result = await buildAssigned("u1");

    expect(result.items.map((i) => i.testId)).toEqual(["t2"]);
    expect(result.total).toBe(1);
  });

  it("keeps a spent test while its attempt is still running", async () => {
    storageMock.getAssignedTestsForUser.mockResolvedValue([t1]);
    storageMock.getAttemptsByUserAndTest.mockResolvedValue([
      { id: "a1", finishedAt: daysAgo(3), variantJson: null, assignmentId: null },
      { id: "a2", finishedAt: daysAgo(2), variantJson: null, assignmentId: null },
      { id: "a3", finishedAt: null, variantJson: null, assignmentId: null },
    ]);

    const result = await buildAssigned("u1");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].inProgressAttemptId).toBe("a3");
  });

  it("keeps an uncapped test however many attempts are behind it", async () => {
    storageMock.getAssignedTestsForUser.mockResolvedValue([t2]);
    storageMock.getAttemptsByUserAndTest.mockResolvedValue([
      { id: "a1", finishedAt: daysAgo(3), variantJson: null, assignmentId: null },
      { id: "a2", finishedAt: daysAgo(2), variantJson: null, assignmentId: null },
    ]);

    const result = await buildAssigned("u1");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].completedAttempts).toBe(2);
  });

  it("keeps a test the cooldown blocks — it is takeable later, just not now", async () => {
    const gated = { ...t1, retakePolicyJson: { enabled: true, cooldownPeriodDays: 30 } };
    storageMock.getAssignedTestsForUser.mockResolvedValue([gated]);
    onNewAssignment();
    storageMock.getAttemptsByUserAndTest.mockResolvedValue([
      { id: "a1", finishedAt: daysAgo(1), variantJson: null, assignmentId: "a-old" },
    ]);

    const result = await buildAssigned("u1");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].blockedUntil).not.toBeNull();
  });

  it("caps the list at four items but reports the true total", async () => {
    storageMock.getAssignedTestsForUser.mockResolvedValue([t1, t2, t1, t2, t1, t2]);
    storageMock.getAttemptsByUserAndTest.mockResolvedValue([]);

    const result = await buildAssigned("u1");

    expect(result.items).toHaveLength(4);
    expect(result.total).toBe(6);
  });

  it("sums drawCount across sections into questionCount", async () => {
    storageMock.getAssignedTestsForUser.mockResolvedValue([t1]);
    storageMock.getAttemptsByUserAndTest.mockResolvedValue([]);
    storageMock.getTestSections.mockResolvedValue([{ topicId: "a", drawCount: 5 }, { topicId: "b", drawCount: 3 }]);

    const result = await buildAssigned("u1");

    expect(result.items[0].questionCount).toBe(8);
    expect(result.items[0].completedAttempts).toBe(0);
    expect(result.items[0].maxAttempts).toBe(2);
  });

  it("reports blockedUntil while the retake cooldown is closed", async () => {
    const gated = { ...t1, retakePolicyJson: { enabled: true, cooldownPeriodDays: 30 } };
    storageMock.getAssignedTestsForUser.mockResolvedValue([gated]);
    onNewAssignment();
    storageMock.getAttemptsByUserAndTest.mockResolvedValue([
      { id: "a1", finishedAt: daysAgo(1), resultJson: null, assignmentId: "a-old" },
    ]);

    const result = await buildAssigned("u1");

    const expected = new Date(daysAgo(1).getTime() + 30 * 86400000).toISOString().slice(0, 10);
    expect(result.items[0].blockedUntil).toBe(expected);
    // PRD-31 (FR-07): the counter belongs to the assignment, and this one is fresh —
    // the attempt behind the cooldown was spent under the PREVIOUS assignment.
    expect(result.items[0].completedAttempts).toBe(0);
  });

  it("leaves blockedUntil null once the cooldown has elapsed", async () => {
    const gated = { ...t1, retakePolicyJson: { enabled: true, cooldownPeriodDays: 2 } };
    storageMock.getAssignedTestsForUser.mockResolvedValue([gated]);
    onNewAssignment();
    storageMock.getAttemptsByUserAndTest.mockResolvedValue([
      { id: "a1", finishedAt: daysAgo(10), resultJson: null, assignmentId: "a-old" },
    ]);

    const result = await buildAssigned("u1");

    expect(result.items[0].blockedUntil).toBeNull();
  });

  it("leaves blockedUntil null when no retake policy is configured", async () => {
    storageMock.getAssignedTestsForUser.mockResolvedValue([t1]);
    storageMock.getAttemptsByUserAndTest.mockResolvedValue([
      { id: "a1", finishedAt: daysAgo(0), resultJson: null },
    ]);

    const result = await buildAssigned("u1");

    expect(result.items[0].blockedUntil).toBeNull();
  });
});

describe("buildRecentResults", () => {
  it("returns the three most recent finished attempts, newest first", async () => {
    storageMock.getAttemptsByUser.mockResolvedValue([
      { id: "a1", testId: "t1", finishedAt: new Date("2026-01-01"), resultJson: { overallPercent: 50, overallPassed: false } },
      { id: "a2", testId: "t1", finishedAt: null, resultJson: null },
      { id: "a3", testId: "t1", finishedAt: new Date("2026-03-01"), resultJson: { overallPercent: 90, overallPassed: true } },
      { id: "a4", testId: "t1", finishedAt: new Date("2026-02-01"), resultJson: { overallPercent: 70, overallPassed: true } },
      { id: "a5", testId: "t1", finishedAt: new Date("2025-12-01"), resultJson: { overallPercent: 10, overallPassed: false } },
    ]);
    storageMock.getTest.mockResolvedValue({ id: "t1", title: "JS" });

    const result = await buildRecentResults("u1");

    expect(result.items.map((i) => i.attemptId)).toEqual(["a3", "a4", "a1"]);
    expect(result.items[0].percent).toBe(90);
    expect(result.items[0].passed).toBe(true);
    expect(result.items[0].testTitle).toBe("JS");
  });

  it("survives an attempt whose resultJson is missing", async () => {
    storageMock.getAttemptsByUser.mockResolvedValue([
      { id: "a1", testId: "t1", finishedAt: new Date("2026-01-01"), resultJson: null },
      { id: "a2", testId: "t1", finishedAt: new Date("2026-02-01"), resultJson: {} },
    ]);
    storageMock.getTest.mockResolvedValue({ id: "t1", title: "JS" });

    const result = await buildRecentResults("u1");

    expect(result.items).toHaveLength(2);
    expect(result.items[0].percent).toBe(0);
    expect(result.items[0].passed).toBeNull();
    expect(result.items[1].percent).toBe(0);
    expect(result.items[1].passed).toBeNull();
  });

  it("survives a deleted test behind the attempt", async () => {
    storageMock.getAttemptsByUser.mockResolvedValue([
      { id: "a1", testId: "gone", finishedAt: new Date("2026-01-01"), resultJson: { overallPercent: 42, overallPassed: false } },
    ]);
    storageMock.getTest.mockResolvedValue(undefined);

    const result = await buildRecentResults("u1");

    expect(result.items).toHaveLength(1);
    expect(result.items[0].testTitle).toBeTruthy();
    expect(result.items[0].percent).toBe(42);
  });
});

/** An author holds tests.edit / tests.publish / tests.debug.play — but NOT export. */
const AUTHOR: Role[] = ["author"];
/** A developer holds everything the author does plus tests.export.scorm. */
const DEVELOPER: Role[] = ["developer"];
/** A manager holds tests.read only — no edit, publish, debug or export. */
const MANAGER: Role[] = ["manager"];

/** A test row as the DAL returns it, reduced to the fields the section reads. */
function testRow(id: string, updatedAt: string, over: Record<string, unknown> = {}) {
  return {
    id,
    title: id.toUpperCase(),
    status: "draft",
    ownerId: "u1",
    updatedAt: new Date(updatedAt),
    ...over,
  };
}

const CLEAN_STATE = { state: "draft", editedAfterPublish: false, poolDrift: false };

describe("buildMyTests", () => {
  beforeEach(() => {
    accessMock.readableTestScope.mockResolvedValue({ all: true, ids: new Set<string>() });
    accessMock.getPublicationState.mockResolvedValue(CLEAN_STATE);
  });

  it("sorts by updatedAt descending and caps at six with the true total", async () => {
    storageMock.getTests.mockResolvedValue([
      testRow("t3", "2026-03-01"),
      testRow("t7", "2026-07-01"),
      testRow("t1", "2026-01-01"),
      testRow("t5", "2026-05-01"),
      testRow("t2", "2026-02-01"),
      testRow("t6", "2026-06-01"),
      testRow("t4", "2026-04-01"),
    ]);

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.items.map((i) => i.testId)).toEqual(["t7", "t6", "t5", "t4", "t3", "t2"]);
    expect(result.total).toBe(7);
  });

  it("keeps only tests inside the readable scope", async () => {
    accessMock.readableTestScope.mockResolvedValue({ all: false, ids: new Set(["t2"]) });
    storageMock.getTests.mockResolvedValue([
      testRow("t1", "2026-01-01"),
      testRow("t2", "2026-02-01"),
    ]);

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.items.map((i) => i.testId)).toEqual(["t2"]);
    expect(result.total).toBe(1);
  });

  it("#28: «Доступ выдан» — only where somebody granted it: on the test or on its folder", async () => {
    storageMock.getTests.mockResolvedValue([
      testRow("mine", "2026-02-06", { ownerId: "u1" }),
      testRow("by-role", "2026-02-05", { ownerId: "u2" }),
      testRow("by-grant", "2026-02-04", { ownerId: "u2" }),
      testRow("by-folder", "2026-02-03", { ownerId: "u2", folderId: "granted-sub" }),
      testRow("in-own-folder", "2026-02-02", { ownerId: "u2", folderId: "own" }),
      testRow("review-only", "2026-02-01", { ownerId: "u2" }),
    ]);
    storageMock.getUserTestGrants.mockResolvedValue([
      { testId: "by-grant", accessLevel: "edit" }, { testId: "review-only", accessLevel: "review" },
    ]);
    storageMock.getTestFolders.mockResolvedValue([
      { id: "granted", parentId: null, ownerId: "u2" },
      { id: "granted-sub", parentId: "granted", ownerId: "u2" },
      { id: "own", parentId: null, ownerId: "u1" },
    ]);
    storageMock.getTestFolderGrants.mockResolvedValue([{ folderId: "granted", userId: "u1", accessLevel: "assign" }]);

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.items.filter((i) => i.granted).map((i) => i.testId)).toEqual(["by-grant", "by-folder"]);
  });

  it("counts scenario items: a scenario test is one question, a router adds its scenarios to the draw", async () => {
    storageMock.getTests.mockResolvedValue([
      testRow("scenario", "2026-01-03", { mode: "scenario" }),
      testRow("router", "2026-01-02", { flowPolicyJson: { mode: "router_by_topics" } }),
      testRow("empty-scenario", "2026-01-01", { mode: "scenario" }),
    ]);
    accessMock.getPublicationState.mockResolvedValue({ ...CLEAN_STATE, state: "draft" });
    storageMock.getTestSections.mockImplementation(async (id: string) =>
      id === "router" ? [{ topicId: "a", drawCount: 5 }] : []);
    storageMock.getTestScenariosByTests.mockResolvedValue([
      { id: "i1", testId: "scenario", topicId: "bank", sortOrder: 0 },
      { id: "i2", testId: "router", topicId: "a", sortOrder: 0 },
      { id: "i3", testId: "router", topicId: "bank", sortOrder: 1 },
    ]);

    const { items } = await buildMyTests("u1", AUTHOR);
    const of = (id: string) => items.find((i) => i.testId === id)!;

    expect(of("scenario")).toMatchObject({ topicCount: 1, questionCount: 1, flags: [] });
    expect(of("router")).toMatchObject({ topicCount: 2, questionCount: 7, flags: [] });
    expect(of("empty-scenario")).toMatchObject({ topicCount: 0, questionCount: 0, flags: ["test-empty-draft"] });
    expect(storageMock.getTestScenariosByTests).toHaveBeenCalledTimes(1);
  });

  it("a draft router made of scenarios only is not empty", async () => {
    storageMock.getTests.mockResolvedValue([testRow("router", "2026-01-02", { flowPolicyJson: { mode: "router_by_topics" } })]);
    accessMock.getPublicationState.mockResolvedValue({ ...CLEAN_STATE, state: "draft" });
    storageMock.getTestSections.mockResolvedValue([]);
    storageMock.getTestScenariosByTests.mockResolvedValue([{ id: "i1", testId: "router", topicId: "bank", sortOrder: 0 }]);

    expect((await buildMyTests("u1", AUTHOR)).items[0].flags).toEqual([]);
  });

  it("counts sections and the drawn questions of a test", async () => {
    storageMock.getTests.mockResolvedValue([testRow("t1", "2026-01-01")]);
    storageMock.getTestSections.mockResolvedValue([{ topicId: "a", drawCount: 5 }, { topicId: "b", drawCount: 3 }]);

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.items[0].topicCount).toBe(2);
    expect(result.items[0].questionCount).toBe(8);
  });

  it("takes the status and the publication flags from the snapshot service", async () => {
    storageMock.getTests.mockResolvedValue([testRow("t1", "2026-01-01", { status: "published" })]);
    accessMock.getPublicationState.mockResolvedValue({
      state: "published_with_changes",
      editedAfterPublish: true,
      poolDrift: true,
    });

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.items[0].status).toBe("published_with_changes");
    expect(result.items[0].flags).toEqual(
      expect.arrayContaining(["test-edited-after-publish", "test-pool-drift"]),
    );
  });

  it("flags a draft without questions as an empty draft", async () => {
    storageMock.getTests.mockResolvedValue([testRow("t1", "2026-01-01")]);
    storageMock.getTestSections.mockResolvedValue([]);

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.items[0].flags).toEqual(["test-empty-draft"]);
  });

  it("hides the publication flags from a user without tests.publish", async () => {
    storageMock.getTests.mockResolvedValue([testRow("t1", "2026-01-01", { status: "published" })]);
    accessMock.getPublicationState.mockResolvedValue({
      state: "published_with_changes",
      editedAfterPublish: true,
      poolDrift: true,
    });

    const result = await buildMyTests("u1", MANAGER);

    expect(result.items[0].flags).toEqual([]);
    expect(result.items[0].canEdit).toBe(false);
    expect(result.items[0].canDebug).toBe(false);
    expect(result.items[0].canExport).toBe(false);
  });

  it("derives the actions from the capabilities of the roles", async () => {
    storageMock.getTests.mockResolvedValue([testRow("t1", "2026-01-01")]);

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.items[0].canEdit).toBe(true);
    expect(result.items[0].canDebug).toBe(true);
    // SCORM generation is developer-only, so the author card offers no export.
    expect(result.items[0].canExport).toBe(false);
  });

  it("offers the SCORM export to a developer", async () => {
    storageMock.getTests.mockResolvedValue([testRow("t1", "2026-01-01")]);

    const result = await buildMyTests("u1", DEVELOPER);

    expect(result.items[0].canEdit).toBe(true);
    expect(result.items[0].canDebug).toBe(true);
    expect(result.items[0].canExport).toBe(true);
  });

  it("raises flagged tests to the top of the window", async () => {
    storageMock.getTests.mockResolvedValue([
      testRow("fresh", "2026-05-01"),
      testRow("stale", "2026-01-01", { status: "published" }),
    ]);
    accessMock.getPublicationState.mockImplementation(async (id: string) =>
      id === "stale"
        ? { state: "published_with_changes", editedAfterPublish: true, poolDrift: false }
        : CLEAN_STATE,
    );

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.items.map((i) => i.testId)).toEqual(["stale", "fresh"]);
  });

  it("asks the snapshot service only about the six tests in the window (R-3)", async () => {
    storageMock.getTests.mockResolvedValue(
      Array.from({ length: 20 }, (_, i) => testRow(`t${i}`, `2026-01-${String(i + 1).padStart(2, "0")}`)),
    );

    const result = await buildMyTests("u1", AUTHOR);

    expect(result.total).toBe(20);
    expect(result.items).toHaveLength(6);
    expect(accessMock.getPublicationState).toHaveBeenCalledTimes(6);
  });
});

describe("buildMyTopics", () => {
  beforeEach(() => {
    accessMock.visibleTopicScope.mockResolvedValue({ all: true, ids: new Set<string>() });
    storageMock.getQuestionsByTopic.mockResolvedValue([]);
  });

  function topicRow(id: string, updatedAt: string, over: Record<string, unknown> = {}) {
    return {
      id,
      name: id.toUpperCase(),
      code: `code_${id}`,
      ownerId: "u1",
      updatedAt: new Date(updatedAt),
      ...over,
    };
  }

  it("sorts by updatedAt descending and caps at six with the true total", async () => {
    storageMock.getTopics.mockResolvedValue([
      topicRow("a3", "2026-03-01"),
      topicRow("a7", "2026-07-01"),
      topicRow("a1", "2026-01-01"),
      topicRow("a5", "2026-05-01"),
      topicRow("a2", "2026-02-01"),
      topicRow("a6", "2026-06-01"),
      topicRow("a4", "2026-04-01"),
    ]);

    const result = await buildMyTopics("u1", AUTHOR);

    expect(result.items.map((i) => i.topicId)).toEqual(["a7", "a6", "a5", "a4", "a3", "a2"]);
    expect(result.total).toBe(7);
  });

  it("keeps only topics inside the visible scope", async () => {
    accessMock.visibleTopicScope.mockResolvedValue({ all: false, ids: new Set(["a2"]) });
    storageMock.getTopics.mockResolvedValue([
      topicRow("a1", "2026-01-01"),
      topicRow("a2", "2026-02-01"),
    ]);

    const result = await buildMyTopics("u1", AUTHOR);

    expect(result.items.map((i) => i.topicId)).toEqual(["a2"]);
    expect(result.total).toBe(1);
  });

  it("counts the questions of a topic and keeps its code", async () => {
    storageMock.getTopics.mockResolvedValue([topicRow("a1", "2026-01-01")]);
    storageMock.getQuestionsByTopic.mockResolvedValue([{ id: "q1" }, { id: "q2" }, { id: "q3" }]);

    const result = await buildMyTopics("u1", AUTHOR);

    expect(result.items[0].questionCount).toBe(3);
    expect(result.items[0].code).toBe("code_a1");
    expect(result.items[0].name).toBe("A1");
  });

  it("#28: «Доступ выдан» — only on a topic with a grant, not on one from the common pool", async () => {
    storageMock.getTopics.mockResolvedValue([
      topicRow("mine", "2026-02-01", { ownerId: "u1" }),
      topicRow("granted", "2026-01-03", { ownerId: "u2" }),
      topicRow("shared", "2026-01-02", { ownerId: "u2", visibility: "shared" }),
      topicRow("legacy", "2026-01-01", { ownerId: null, visibility: "shared" }),
    ]);
    storageMock.getActiveTopicGrantsForGrantees.mockResolvedValue([{ topicId: "granted", accessLevel: "use" }]);

    const result = await buildMyTopics("u1", AUTHOR);

    expect(result.items.filter((i) => i.granted).map((i) => i.topicId)).toEqual(["granted"]);
  });
});
