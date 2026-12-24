/**
 * @module server/services/analytics/__tests__/assignment-progress
 * @description PRD-56 FR-09, FR-23: who of the assigned people has finished the test, by group.
 *
 * The unit here is a PERSON, not a passage: one status each, however many assignments, attempts and
 * groups they have. The sums of the table follow from that, so they are what is checked.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { storageMock, loadObservations } = vi.hoisted(() => ({
  storageMock: {
    getTestAssignments: vi.fn(),
    getGroupUsers: vi.fn(),
    getUser: vi.fn(),
    getGroup: vi.fn(),
    getGroupMemberships: vi.fn(),
  },
  loadObservations: vi.fn(),
}));
vi.mock("../../../storage", () => ({ storage: storageMock }));
vi.mock("../observations", () => ({ loadObservations }));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { readAssignmentPeople, readAssignmentProgress } from "../assignment-progress";

const day = (n: number) => new Date(Date.UTC(2026, 8, n));

type Person = { id: string; name: string; isExternal: boolean; organization?: string; unit?: string; position?: string };
let people: Record<string, Person>;
let groups: Record<string, { name: string; members: string[] }>;
let runs: Array<Record<string, unknown>>;

/** A passage; `finished` is a day number, its absence means the passage was abandoned. */
function run(userId: string | null, started: number, finished?: number, over: Record<string, unknown> = {}) {
  runs.push({
    id: `r${runs.length}`, source: "web", userId, participantId: userId ?? `lms-${runs.length}`,
    startedAt: day(started), finishedAt: finished ? day(finished) : null,
    outcome: finished ? "passed" : "incomplete", ...over,
  });
}

const personal = (userId: string, assigned = 1, due: number | null = null) =>
  ({ userId, groupId: null, assignedAt: day(assigned), dueDate: due ? day(due) : null });
const toGroup = (groupId: string, assigned = 1, due: number | null = null) =>
  ({ userId: null, groupId, assignedAt: day(assigned), dueDate: due ? day(due) : null });

beforeEach(() => {
  vi.clearAllMocks();
  people = Object.fromEntries(["anna", "boris", "vera", "gleb"].map(id => [id, { id, name: id, isExternal: false }]));
  groups = { g1: { name: "Склад", members: [] }, g2: { name: "Офис", members: [] } };
  runs = [];
  storageMock.getTestAssignments.mockResolvedValue([]);
  storageMock.getUser.mockImplementation(async (id: string) => people[id]);
  storageMock.getGroup.mockImplementation(async (id: string) => (groups[id] ? { id, name: groups[id].name } : undefined));
  storageMock.getGroupUsers.mockImplementation(async (id: string) => (groups[id]?.members ?? []).map(m => people[m]));
  storageMock.getGroupMemberships.mockImplementation(async (ids: string[]) =>
    Object.entries(groups).flatMap(([groupId, group]) => group.members
      .filter(userId => ids.includes(userId))
      .map(userId => ({ userId, groupId, groupName: group.name }))));
  loadObservations.mockImplementation(async () => ({ rows: runs, total: runs.length }));
});

const brief = (row: { name: string; assigned: number; notStarted: number; inProgress: number; completed: number }) =>
  [row.name, row.assigned, row.notStarted, row.inProgress, row.completed];

describe("readAssignmentProgress — people and rows", () => {
  it("counts a person assigned both personally and through the group once", async () => {
    groups.g1.members = ["anna", "boris"];
    storageMock.getTestAssignments.mockResolvedValue([toGroup("g1"), personal("anna")]);

    const result = await readAssignmentProgress("t", {});

    expect(result.assigned).toBe(true);
    expect(result.rows.map(brief)).toEqual([["Склад", 2, 2, 0, 0]]);
    expect(result.total.assigned).toBe(2);
  });

  it("puts a person of two groups into both rows and once into the total", async () => {
    groups.g1.members = ["anna", "boris"];
    groups.g2.members = ["anna"];
    storageMock.getTestAssignments.mockResolvedValue([toGroup("g1")]);

    const result = await readAssignmentProgress("t", {});

    expect(result.rows.map(brief)).toEqual([["Офис", 1, 1, 0, 0], ["Склад", 2, 2, 0, 0]]);
    expect(result.total.assigned).toBe(2);
    expect(result.inSeveralGroups).toBe(1);
  });

  it("keeps people without a group in the last row", async () => {
    groups.g1.members = ["anna"];
    storageMock.getTestAssignments.mockResolvedValue([personal("vera"), personal("anna")]);

    const result = await readAssignmentProgress("t", {});

    expect(result.rows.map(row => [row.id, row.name, row.assigned]))
      .toEqual([["g1", "Склад", 1], ["none", "Без группы", 1]]);
  });

  it("shows an assigned group without members with a zero and no progress", async () => {
    storageMock.getTestAssignments.mockResolvedValue([toGroup("g1")]);

    const result = await readAssignmentProgress("t", {});

    expect(result.assigned).toBe(true);
    expect(result.rows.map(brief)).toEqual([["Склад", 0, 0, 0, 0]]);
    expect(result.rows[0].progress).toBeNull();
  });

  it("does not take the assignment of a deleted group for an assignment", async () => {
    storageMock.getTestAssignments.mockResolvedValue([toGroup("gone")]);
    expect((await readAssignmentProgress("t", {})).assigned).toBe(false);
  });

  it("says that the test is assigned to nobody", async () => {
    run(null, 1, 2);
    const result = await readAssignmentProgress("t", {});
    expect(result.assigned).toBe(false);
    expect(result.rows).toEqual([]);
    expect(result.withoutAssignment).toBe(1);
  });
});

describe("readAssignmentProgress — statuses", () => {
  it("gives every person one status, and the statuses add up to the assigned", async () => {
    storageMock.getTestAssignments.mockResolvedValue(["anna", "boris", "vera", "gleb"].map(id => personal(id)));
    run("boris", 1);
    run("vera", 1);
    run("vera", 2, 3);
    run("gleb", 1, 2, { outcome: "failed" });

    const { total } = await readAssignmentProgress("t", {});

    expect(brief(total)).toEqual(["Итого", 4, 1, 1, 2]);
    expect(total.progress).toBe(50);
  });

  it("counts a passage made before the assignment", async () => {
    storageMock.getTestAssignments.mockResolvedValue([personal("anna", 20)]);
    run("anna", 1, 2);
    expect((await readAssignmentProgress("t", {})).total.completed).toBe(1);
  });

  it("counts a linked LMS passage and leaves an unlinked one outside the table", async () => {
    storageMock.getTestAssignments.mockResolvedValue([personal("anna"), personal("boris")]);
    run("anna", 1, 2, { source: "import" });
    run(null, 1, 2, { source: "import", participantId: "pseudonym" });
    run(null, 3, 4, { source: "import", participantId: "pseudonym" });
    run("gleb", 1, 2);

    const result = await readAssignmentProgress("t", {});

    expect(brief(result.total)).toEqual(["Итого", 2, 1, 0, 1]);
    // The pseudonym came twice, gleb has an account but no assignment.
    expect(result.withoutAssignment).toBe(2);
  });
});

describe("readAssignmentProgress — filter", () => {
  beforeEach(() => {
    groups.g1.members = ["anna", "boris"];
    groups.g2.members = ["anna"];
    people.anna.unit = "Отдел  продаж";
    people.vera.unit = "отдел продаж";
    storageMock.getTestAssignments.mockResolvedValue([toGroup("g1"), personal("vera")]);
  });

  it("shows only the chosen groups", async () => {
    const result = await readAssignmentProgress("t", { groupIds: ["g1"] });
    expect(result.rows.map(brief)).toEqual([["Склад", 2, 2, 0, 0]]);
    expect(result.total.assigned).toBe(2);
    expect(result.inSeveralGroups).toBe(0);
  });

  it("combines a group with «Без группы»", async () => {
    const result = await readAssignmentProgress("t", { groupIds: ["g2", "none"] });
    expect(result.rows.map(brief)).toEqual([["Офис", 1, 1, 0, 0], ["Без группы", 1, 1, 0, 0]]);
  });

  it("answers for a chosen group nobody of which is assigned", async () => {
    groups.g3 = { name: "Архив", members: ["gleb"] };
    const result = await readAssignmentProgress("t", { groupIds: ["g3"] });
    expect(result.assigned).toBe(true);
    expect(result.rows.map(brief)).toEqual([["Архив", 0, 0, 0, 0]]);
  });

  it("takes the unit from the profile, in any spelling, and hides rows left empty", async () => {
    const result = await readAssignmentProgress("t", { units: ["Отдел продаж"] });
    expect(result.rows.map(brief)).toEqual([
      ["Офис", 1, 1, 0, 0], ["Склад", 1, 1, 0, 0], ["Без группы", 1, 1, 0, 0],
    ]);
    expect((await readAssignmentProgress("t", { units: ["Бухгалтерия"] })).rows).toEqual([]);
  });

  it("ignores the conditions of a passage and names them", async () => {
    const result = await readAssignmentProgress("t", {
      testIds: ["t"], groupIds: ["g1"], outcomes: ["failed"], from: day(5), attempts: "first",
    });
    expect(result.ignored).toEqual(["period", "outcomes", "attempts"]);
    for (const [filter] of loadObservations.mock.calls) {
      expect(filter).not.toHaveProperty("outcomes");
      expect(filter).not.toHaveProperty("from");
      expect(filter).not.toHaveProperty("attempts");
    }
  });

  it("counts people without an assignment under the conditions about a person", async () => {
    await readAssignmentProgress("t", { groupIds: ["g1"], units: ["Отдел продаж"] });
    expect(loadObservations).toHaveBeenCalledWith(
      { testIds: ["t"], groupIds: ["g1"], units: ["Отдел продаж"] },
      { all: true, ids: new Set(["t"]) },
    );
  });
});

describe("readAssignmentPeople", () => {
  it("gives the people of the row with the dates their status needs", async () => {
    groups.g1.members = ["boris", "anna", "vera"];
    storageMock.getTestAssignments.mockResolvedValue([toGroup("g1", 1, 10), personal("gleb")]);
    run("boris", 2);
    run("boris", 4);
    run("vera", 2, 3);
    run("vera", 5, 6);

    const result = await readAssignmentPeople("t", {}, "g1");

    expect(result!.people).toEqual([
      { userId: "anna", name: "anna", status: "notStarted", date: day(1), dueDate: day(10) },
      { userId: "boris", name: "boris", status: "inProgress", date: day(4), dueDate: day(10) },
      { userId: "vera", name: "vera", status: "completed", date: day(6), dueDate: day(10) },
    ]);
    expect(brief(result!.row)).toEqual(["Склад", 3, 1, 1, 1]);
  });

  it("takes the last of several assignments, even when it has no due date", async () => {
    groups.g1.members = ["anna"];
    storageMock.getTestAssignments.mockResolvedValue([personal("anna", 5), toGroup("g1", 1, 10)]);
    const result = await readAssignmentPeople("t", {}, "g1");
    expect(result!.people[0]).toMatchObject({ date: day(5), dueDate: null });
  });

  it("lists every person once for the total, and nothing for an unknown row", async () => {
    groups.g1.members = ["anna"];
    groups.g2.members = ["anna"];
    storageMock.getTestAssignments.mockResolvedValue([toGroup("g1"), personal("vera")]);
    expect((await readAssignmentPeople("t", {}, "total"))!.people.map(p => p.userId)).toEqual(["anna", "vera"]);
    expect((await readAssignmentPeople("t", {}, "none"))!.people.map(p => p.userId)).toEqual(["vera"]);
    expect(await readAssignmentPeople("t", {}, "g9")).toBeNull();
  });
});
