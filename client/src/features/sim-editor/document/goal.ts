/**
 * @module features/sim-editor/document/goal
 * @description The edit commands of stage Э4 on the operations and the goal of a control scenario (plan Э4, decision
 * Э4-1; decisions 86, 89; cards 6.13, 6.14, 8.4, 8.13–8.16).
 *
 * An operation is common to every device: reactions mark it, goal checks and conditions check it. A new operation
 * gets the id `op-N`, its title is required and unique. Deleting an operation clears every reference to it in the same
 * edit (decision Э4-17): the reactions «Отметить операцию» go, the other reactions of their branches stay, the
 * conditions over it go, and a goal check with nothing left keeps an empty condition the checks report.
 *
 * A goal check is a list of conditions of one level joined by «Все условия» or «Любое условие», an optional title,
 * the critical flag and a weight.
 *
 * Step П4б (decisions П4б-9, П4б-13): the goal belongs to any scenario — a scenario without one gets it with its
 * first check. Every check carries a key, `id`: a test overrides the weight and the criticality of a check by it. A
 * new check gets `check-N`; the checks of a stored file without ids get them by position at the first edit of the
 * goal (and when the window opens the document, `withCheckIds`), so moving a check keeps its key.
 */
import type { ConditionAtom, GoalCheck, OperationDef, Scenario } from "@shared/sim/contract";
import { goalCheckId } from "@shared/sim/goal";
import { atomsOf, goalWhenOf, type GoalJoin } from "./conditions";
import { patchObject } from "./fields";
import { maxSerial } from "./ids";
import { clearReferences } from "./references";
import { ID_PATTERN, type SceneIdError } from "./scene-id";

/** Why the title of an operation is refused. */
export type OperationTitleError = "empty" | "taken";

/** The texts of {@link OperationTitleError}. */
export const OPERATION_TITLE_ERRORS: Record<OperationTitleError, string> = {
  empty: "Введите название",
  taken: "Операция с таким названием уже есть",
};

/** The prefix of the ids of new operations (decision Э4-6). */
const OPERATION_PREFIX = "op-";

/**
 * The name of a goal check (decision 89): the author's title, else its first condition with «и ещё N» for the rest —
 * so in the tree, in the result of a run and in the analytics.
 *
 * @param s - The scenario.
 * @param check - The check.
 * @param index - Its index: the name of a check without conditions.
 * @returns The name.
 */
export function goalCheckName(s: Scenario, check: GoalCheck, index: number): string {
  if (check.title?.trim()) return check.title.trim();
  const { atoms } = atomsOf(check.when);
  const first = atoms[0];
  if (!first) return `Проверка ${index + 1}`;
  const fieldTitle = (id: string) => s.fields?.find((f) => f.id === id)?.title ?? id;
  let name: string;
  if ("operation" in first) {
    const op = s.operations?.find((o) => o.id === first.operation)?.title ?? first.operation;
    name = `${op}: ${first.done ? "выполнена" : "не выполнена"}`;
  } else if ("field" in first) name = fieldTitle(first.field);
  else if ("filled" in first) name = fieldTitle(first.filled[0] ?? "");
  else if ("empty" in first) name = fieldTitle(first.empty[0] ?? "");
  else name = `Проверка ${index + 1}`;
  return atoms.length > 1 ? `${name} и ещё ${atoms.length - 1}` : name;
}

/** The properties of a goal check the inspector edits; `undefined` removes one. */
export type GoalCheckPatch = Partial<Pick<GoalCheck, "title" | "critical" | "weight">>;

/**
 * Checks the title of an operation: required, unique among the operations.
 *
 * @param s - The scenario.
 * @param title - The title.
 * @param self - The operation being renamed, if any.
 * @returns The error or `null`.
 */
export function operationTitleError(s: Scenario, title: string, self?: string): OperationTitleError | null {
  const t = title.trim();
  if (!t) return "empty";
  const lower = t.toLocaleLowerCase("ru");
  return (s.operations ?? []).some((o) => o.id !== self && o.title.trim().toLocaleLowerCase("ru") === lower) ? "taken" : null;
}

/**
 * The id the next new operation gets: `op-<номер>` (decision 88).
 *
 * @param s - The scenario.
 * @returns The id.
 */
export function nextOperationId(s: Scenario): string {
  return `${OPERATION_PREFIX}${maxSerial((s.operations ?? []).map((o) => o.id), OPERATION_PREFIX) + 1}`;
}

/**
 * Adds an operation («Новая операция…», card 6.14).
 *
 * @param s - The scenario.
 * @param title - The title.
 * @returns The new scenario and the id, or `null` when the title is refused.
 */
export function addOperation(s: Scenario, title: string): { scenario: Scenario; id: string } | null {
  if (operationTitleError(s, title) !== null) return null;
  const operations = s.operations ?? [];
  const id = nextOperationId(s);
  const op: OperationDef = { id, title: title.trim() };
  return { scenario: { ...s, operations: [...operations, op] }, id };
}

/**
 * Renames an operation.
 *
 * @param s - The scenario.
 * @param id - The operation id.
 * @param title - The new title.
 * @returns The new scenario or `null` when the title is refused or the same.
 */
export function renameOperation(s: Scenario, id: string, title: string): Scenario | null {
  const i = s.operations?.findIndex((o) => o.id === id) ?? -1;
  if (i < 0 || operationTitleError(s, title, id) !== null || s.operations![i].title === title.trim()) return null;
  const operations = s.operations!.slice();
  operations[i] = { ...operations[i], title: title.trim() };
  return { ...s, operations };
}

/**
 * Checks a new id of an operation: the format of `$defs/id`, unique among the operations.
 *
 * @param s - The scenario.
 * @param id - The current id.
 * @param next - The new id.
 * @returns The error or `null` (the same id included).
 */
export function operationIdError(s: Scenario, id: string, next: string): SceneIdError | null {
  const n = next.trim();
  if (!n) return "empty";
  if (n === id) return null;
  if (!ID_PATTERN.test(n)) return "format";
  return (s.operations ?? []).some((o) => o.id === n) ? "taken" : null;
}

/** Rewrites the references to an operation: the reactions «Отметить операцию» and the conditions over it. */
function rewriteOperation(value: unknown, from: string, to: string, key = ""): { value: unknown; count: number } {
  if (typeof value === "string") return key === "operation" && value === from ? { value: to, count: 1 } : { value, count: 0 };
  // Answer rules are texts of the author, not references.
  if (key === "check" || key === "matches" || key === "correct") return { value, count: 0 };
  if (Array.isArray(value)) {
    let count = 0;
    const out = value.map((v) => { const r = rewriteOperation(v, from, to, key); count += r.count; return r.value; });
    return { value: out, count };
  }
  if (value && typeof value === "object") {
    let count = 0;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) { const r = rewriteOperation(v, from, to, k); count += r.count; out[k] = r.value; }
    return { value: out, count };
  }
  return { value, count: 0 };
}

/**
 * Changes the id of an operation and rewrites every reference to it: the reactions and the conditions of devices,
 * menus and the goal (card 8.13).
 *
 * @param s - The scenario.
 * @param id - The current id.
 * @param next - The new id.
 * @returns The new scenario and the number of references rewritten, or `null` when the id is refused or the same.
 */
export function renameOperationId(s: Scenario, id: string, next: string): { scenario: Scenario; count: number } | null {
  const n = next.trim();
  if (n === id || operationIdError(s, id, n) !== null || !s.operations?.some((o) => o.id === id)) return null;
  const out: Scenario = { ...s, operations: s.operations.map((o) => (o.id === id ? { ...o, id: n } : o)) };
  let count = 0;
  for (const k of ["variants", "menus", "goal"] as const) {
    if (s[k] === undefined) continue;
    const r = rewriteOperation(s[k], id, n, k);
    count += r.count;
    (out as unknown as Record<string, unknown>)[k] = r.value;
  }
  return { scenario: out, count };
}

/**
 * A free title for a new operation from the tree: «Новая операция», then «Новая операция 2» and on.
 *
 * @param s - The scenario.
 * @returns The title.
 */
export function newOperationTitle(s: Scenario): string {
  const base = "Новая операция";
  for (let n = 1; ; n += 1) {
    const t = n === 1 ? base : `${base} ${n}`;
    if (operationTitleError(s, t) === null) return t;
  }
}

/**
 * Deletes an operation and every reference to it, as one edit (decision Э4-17, card 8.16).
 *
 * @param s - The scenario.
 * @param id - The operation id.
 * @returns The new scenario or `null`.
 */
export function deleteOperation(s: Scenario, id: string): Scenario | null {
  if (!s.operations?.some((o) => o.id === id)) return null;
  return clearReferences({ ...s, operations: s.operations.filter((o) => o.id !== id) }, { kind: "operation", id });
}

/** The prefix of the key of a goal check (decision П4б-9). */
const CHECK_PREFIX = "check-";

/**
 * The checks of the goal, each with its key: a check of a stored file without one gets `check-<position>`.
 *
 * @param checks - The checks.
 * @returns The same list when every check has its key, else a keyed copy.
 */
function keyedChecks(checks: readonly GoalCheck[]): GoalCheck[] {
  if (checks.every((c) => typeof c.id === "string" && c.id)) return checks as GoalCheck[];
  return checks.map((c, i) => (typeof c.id === "string" && c.id ? c : { ...c, id: goalCheckId(c, i) }));
}

/**
 * The document with a key on every goal check (decision П4б-9): the window opens a stored file with it, so the
 * first save writes the keys a test already overrides by.
 *
 * @param s - The scenario.
 * @returns The same scenario when nothing is missing.
 */
export function withCheckIds(s: Scenario): Scenario {
  if (!s.goal) return s;
  const checks = keyedChecks(s.goal.checks);
  return checks === s.goal.checks ? s : { ...s, goal: { ...s.goal, checks } };
}

function withChecks(s: Scenario, fn: (checks: GoalCheck[]) => GoalCheck[] | null): Scenario | null {
  const checks = fn(keyedChecks(s.goal?.checks ?? []).slice());
  return checks && { ...s, goal: { ...(s.goal ?? {}), checks } };
}

/**
 * Adds a goal check.
 *
 * @param s - The scenario.
 * @param atoms - Its conditions.
 * @param join - How they join.
 * @returns The new scenario and the index of the check. A scenario without a goal gets one (step П4б).
 */
export function addGoalCheck(s: Scenario, atoms: readonly ConditionAtom[], join: GoalJoin = "all"): { scenario: Scenario; index: number } | null {
  let index = -1;
  const scenario = withChecks(s, (checks) => {
    index = checks.length;
    const id = `${CHECK_PREFIX}${maxSerial(checks.map((c) => c.id ?? ""), CHECK_PREFIX) + 1}`;
    return [...checks, { id, when: goalWhenOf(atoms, join) }];
  });
  return scenario && { scenario, index };
}

/**
 * Removes a goal check.
 *
 * @param s - The scenario.
 * @param index - The check.
 * @returns The new scenario or `null`.
 */
export function removeGoalCheck(s: Scenario, index: number): Scenario | null {
  return withChecks(s, (checks) => (checks[index] ? checks.filter((_, i) => i !== index) : null));
}

/**
 * Changes the title, the critical flag or the weight of a goal check. An empty title is not written: the check is
 * named after its first condition (decision 89). A check is critical by default, only `false` is written; a weight is
 * a number above zero.
 *
 * @param s - The scenario.
 * @param index - The check.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setGoalCheck(s: Scenario, index: number, patch: GoalCheckPatch): Scenario | null {
  if (patch.weight !== undefined && !(patch.weight > 0)) return null;
  return withChecks(s, (checks) => {
    if (!checks[index]) return null;
    const p = { ...patch };
    if (p.title !== undefined && !p.title.trim()) p.title = undefined;
    // Critical is the default (contract): only «не критичная» is written.
    if (p.critical === true) p.critical = undefined;
    checks[index] = patchObject<GoalCheck>(checks[index], p);
    return checks;
  });
}

/**
 * Sets the conditions of a goal check.
 *
 * @param s - The scenario.
 * @param index - The check.
 * @param atoms - The conditions; none — an empty condition, which the checks report.
 * @param join - «Все условия» or «Любое условие».
 * @returns The new scenario or `null`.
 */
export function setGoalCheckWhen(s: Scenario, index: number, atoms: readonly ConditionAtom[], join: GoalJoin): Scenario | null {
  return withChecks(s, (checks) => {
    if (!checks[index]) return null;
    checks[index] = { ...checks[index], when: goalWhenOf(atoms, join) };
    return checks;
  });
}

/**
 * Moves a goal check in the list of the goal.
 *
 * @param s - The scenario.
 * @param from - The current index.
 * @param to - The new index.
 * @returns The new scenario or `null`.
 */
export function moveGoalCheck(s: Scenario, from: number, to: number): Scenario | null {
  return withChecks(s, (checks) => {
    if (!checks[from] || to < 0 || to >= checks.length || to === from) return null;
    const [c] = checks.splice(from, 1);
    checks.splice(to, 0, c);
    return checks;
  });
}
