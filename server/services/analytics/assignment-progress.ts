/**
 * @module server/services/analytics/assignment-progress
 * @description PRD-56 FR-09, FR-23: «Контроль прохождения по группам» — how many of the people the
 * test is assigned to have not started, have not finished and have finished it.
 *
 * The unit is a PERSON. Everybody assigned has exactly one status, so the statuses of a row add up
 * to its «Назначено», and that is what makes the table checkable by eye. Passages are only the
 * evidence of the status: all sources and the whole time, including before the assignment (owner's
 * decision 2026-12-11), because a person who has already passed the test has nothing to be reminded of.
 *
 * The filter of the page acts by its conditions about a person — group and org fields. The conditions
 * about a passage (period, outcome, source and the rest) cannot: whoever has not started has no
 * passage, and «не начали» would turn into zero. They are named in the answer so that the screen can
 * say so instead of leaving an ignored chip unexplained.
 */
import { NO_GROUP_ID, NO_GROUP_LABEL, splitGroupFilter } from "@shared/analytics/no-group";
import { orgValueKey, type OrgField } from "@shared/org-fields";

import { storage } from "../../storage";
import { readAssignedPeople, type AssignedPerson } from "./assigned-count";
import { loadObservations, type Observation, type ObservationFilter } from "./observations";

/** Id of the row «Итого» in the request for its people. */
export const TOTAL_ROW_ID = "total";

/** What an assigned person has done with the test. */
export type AssignmentStatus = "notStarted" | "inProgress" | "completed";

/** One row of the table. */
export interface AssignmentProgressRow {
  /** Group id, `none` for «Без группы», `total` for «Итого». */
  id: string;
  name: string;
  assigned: number;
  notStarted: number;
  inProgress: number;
  completed: number;
  /** Share of the finished, percent; `null` when nobody is assigned. */
  progress: number | null;
}

/** Filter conditions that do not act on the table. */
export type IgnoredCondition =
  "period" | "outcomes" | "sources" | "attempts" | "formIds" | "snapshotIds" | "wrongQuestionIds";

/** The table. */
export interface AssignmentProgress {
  /** Whether the test is assigned to anybody at all, regardless of the filter. */
  assigned: boolean;
  total: AssignmentProgressRow;
  /** Rows by name, «Без группы» last. */
  rows: AssignmentProgressRow[];
  /** People standing in more than one row: why «Итого» is less than the sum of the rows. */
  inSeveralGroups: number;
  /** People under the same conditions who took the test without an assignment. */
  withoutAssignment: number;
  ignored: IgnoredCondition[];
}

/** One person of a row. */
export interface AssignmentPerson {
  userId: string;
  name: string;
  status: AssignmentStatus;
  /** Assigned, started or finished — by the status. */
  date: Date | null;
  dueDate: Date | null;
}

/** People of one row with its numbers. */
export interface AssignmentPeople {
  row: AssignmentProgressRow;
  people: AssignmentPerson[];
}

/** Filter field and org field of every condition about the org structure. */
const ORG_FILTERS: ReadonlyArray<{ key: "organizations" | "units" | "positions"; field: OrgField }> = [
  { key: "organizations", field: "organization" },
  { key: "units", field: "unit" },
  { key: "positions", field: "position" },
];

/** Everything both answers are built from. */
interface Selection {
  anybodyAssigned: boolean;
  /** Assigned people under the filter. */
  people: Map<string, AssignmentPerson>;
  /** Rows of the table before counting, in their order. */
  rows: Array<{ id: string; name: string; members: string[] }>;
  assignedIds: ReadonlySet<string>;
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "ru");

/** The later of two moments; an unknown one loses to a known one. */
function later(a: Date | null, b: Date | null): Date | null {
  if (!a || !b) return a ?? b;
  return b > a ? b : a;
}

/** Status of a person and the date that explains it. */
function statusOf(person: AssignedPerson, runs: readonly Observation[]): AssignmentPerson {
  const finished = runs.filter(run => run.outcome !== "incomplete");
  const base = { userId: person.userId, name: person.name, dueDate: person.dueDate };
  if (finished.length > 0) {
    return { ...base, status: "completed", date: finished.map(run => run.finishedAt).reduce(later, null) };
  }
  if (runs.length > 0) {
    return { ...base, status: "inProgress", date: runs.map(run => run.startedAt).reduce(later, null) };
  }
  return { ...base, status: "notStarted", date: person.assignedAt };
}

/** Does the profile meet the org conditions: any of the values inside a field, all the fields together. */
function matchesOrg(person: AssignedPerson, filter: ObservationFilter): boolean {
  return ORG_FILTERS.every(({ key, field }) => {
    const wanted = filter[key];
    return !wanted?.length || wanted.some(value => orgValueKey(value) === orgValueKey(person.org[field]));
  });
}

/** Only the conditions about a person, for the test. */
function personFilter(testId: string, filter: ObservationFilter): ObservationFilter {
  return {
    testIds: [testId],
    ...(filter.groupIds?.length ? { groupIds: filter.groupIds } : {}),
    ...Object.fromEntries(ORG_FILTERS.flatMap(({ key }) => (filter[key]?.length ? [[key, filter[key]]] : []))),
  };
}

/** Conditions of the filter that say something about a passage. */
function ignoredOf(filter: ObservationFilter): IgnoredCondition[] {
  const lists = ["outcomes", "sources", "formIds", "snapshotIds", "wrongQuestionIds"] as const;
  const set = new Set<IgnoredCondition>(lists.filter(key => filter[key]?.length));
  if (filter.from || filter.to) set.add("period");
  if (filter.attempts && filter.attempts !== "all") set.add("attempts");
  const order: IgnoredCondition[] = [
    "period", "outcomes", "sources", "attempts", "formIds", "snapshotIds", "wrongQuestionIds",
  ];
  return order.filter(key => set.has(key));
}

/** All the passages of a checked test under the filter. */
async function runsOf(testId: string, filter: ObservationFilter): Promise<Observation[]> {
  return (await loadObservations(filter, { all: true, ids: new Set([testId]) })).rows;
}

/**
 * Assigned people with their statuses, laid out into rows.
 *
 * @param testId the test
 * @param filter filter of the page
 * @param runs every passage of the test
 */
async function select(testId: string, filter: ObservationFilter, runs: readonly Observation[]): Promise<Selection> {
  const { people: assigned, assignedGroupIds } = await readAssignedPeople(testId);
  const memberships = await storage.getGroupMemberships([...assigned.keys()]);
  const { groups: chosen, none } = splitGroupFilter(filter.groupIds);
  const byGroup = chosen.length > 0 || none;
  const byOrg = ORG_FILTERS.some(({ key }) => filter[key]?.length);

  const runsByUser = new Map<string, Observation[]>();
  for (const run of runs) {
    if (!run.userId) continue;
    const known = runsByUser.get(run.userId);
    if (known) known.push(run);
    else runsByUser.set(run.userId, [run]);
  }
  const matching = [...assigned.values()].filter(person => matchesOrg(person, filter));
  const matchingIds = new Set(matching.map(person => person.userId));

  const groups = new Map<string, { id: string; name: string; members: string[] }>();
  // A chosen group stands in the table even when nobody of it is assigned: zero is the answer. So
  // does an assigned group without members — unless an org condition is what left the row empty.
  const named = byGroup ? chosen : byOrg ? [] : assignedGroupIds;
  // An assignment may outlive its group: a deleted one is nobody's row.
  const existing = new Map((await Promise.all([...new Set([...named, ...assignedGroupIds])]
    .map(id => storage.getGroup(id)))).flatMap(group => (group ? [[group.id, group] as const] : [])));
  for (const id of named) {
    const group = existing.get(id);
    if (group) groups.set(id, { id, name: group.name, members: [] });
  }
  const grouped = new Set<string>();
  for (const { userId, groupId, groupName } of memberships) {
    grouped.add(userId);
    if (!matchingIds.has(userId) || (byGroup && !chosen.includes(groupId))) continue;
    const row = groups.get(groupId) ?? { id: groupId, name: groupName, members: [] };
    row.members.push(userId);
    groups.set(groupId, row);
  }
  const rows = [...groups.values()].sort(byName);

  const ungrouped = matching.map(person => person.userId).filter(id => !grouped.has(id));
  if (none || (!byGroup && ungrouped.length > 0)) {
    rows.push({ id: NO_GROUP_ID, name: NO_GROUP_LABEL, members: ungrouped });
  }

  const shown = new Set(rows.flatMap(row => row.members));
  return {
    anybodyAssigned: assigned.size > 0 || assignedGroupIds.some(id => existing.has(id)),
    people: new Map(matching
      .filter(person => shown.has(person.userId))
      .map(person => [person.userId, statusOf(person, runsByUser.get(person.userId) ?? [])])),
    rows,
    assignedIds: new Set(assigned.keys()),
  };
}

/** Numbers of one row. */
function countRow(id: string, name: string, people: readonly AssignmentPerson[]): AssignmentProgressRow {
  const count = (status: AssignmentStatus) => people.filter(person => person.status === status).length;
  const completed = count("completed");
  return {
    id,
    name,
    assigned: people.length,
    notStarted: count("notStarted"),
    inProgress: count("inProgress"),
    completed,
    progress: people.length > 0 ? (completed / people.length) * 100 : null,
  };
}

/** People of a row by the ids of its members. */
function peopleOf(selection: Selection, members: readonly string[]): AssignmentPerson[] {
  return members.flatMap(id => selection.people.get(id) ?? []);
}

/**
 * The table «Контроль прохождения по группам».
 *
 * @param testId the test; its scope is checked by the caller
 * @param filter filter of the page: the conditions about a passage are ignored and named
 * @returns rows, the total over unique people and what the notes under the table say
 */
export async function readAssignmentProgress(testId: string, filter: ObservationFilter): Promise<AssignmentProgress> {
  const everyRun = { testIds: [testId] };
  const narrowed = personFilter(testId, filter);
  const all = await runsOf(testId, everyRun);
  const underFilter = Object.keys(narrowed).length > 1 ? await runsOf(testId, narrowed) : all;
  const selection = await select(testId, filter, all);

  const strangers = new Set(underFilter
    .filter(run => !run.userId || !selection.assignedIds.has(run.userId))
    // A passage nobody is named by is still somebody's: it cannot be merged with another one.
    .map(run => run.userId ?? run.participantId ?? run.id));
  return {
    assigned: selection.anybodyAssigned,
    total: countRow(TOTAL_ROW_ID, "Итого", [...selection.people.values()]),
    rows: selection.rows.map(row => countRow(row.id, row.name, peopleOf(selection, row.members))),
    inSeveralGroups: countRepeated(selection.rows.flatMap(row => row.members)),
    withoutAssignment: strangers.size,
    ignored: ignoredOf(filter),
  };
}

/** How many values occur more than once. */
function countRepeated(values: readonly string[]): number {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) (seen.has(value) ? repeated : seen).add(value);
  return repeated.size;
}

/**
 * People of one row, by name.
 *
 * @param testId the test; its scope is checked by the caller
 * @param filter filter of the page
 * @param rowId group id, `none` or {@link TOTAL_ROW_ID}
 * @returns the people with the date of their status, or `null` when the table has no such row
 */
export async function readAssignmentPeople(
  testId: string,
  filter: ObservationFilter,
  rowId: string,
): Promise<AssignmentPeople | null> {
  const selection = await select(testId, filter, await runsOf(testId, { testIds: [testId] }));
  const row = rowId === TOTAL_ROW_ID
    ? { id: TOTAL_ROW_ID, name: "Итого", members: [...selection.people.keys()] }
    : selection.rows.find(item => item.id === rowId);
  if (!row) return null;
  const people = peopleOf(selection, row.members).sort(byName);
  return { row: countRow(row.id, row.name, people), people };
}
