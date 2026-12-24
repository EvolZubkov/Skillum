/**
 * @module features/sim-editor/document/conditions
 * @description The conditions as the editor shows them (plan Э4, decision Э4-4) and their record in format v3
 * (exchange-format.md, section 6.2).
 *
 * A condition of a reaction branch or a route trap is a list of rows: every row is one condition with a «не» switch,
 * and between two rows stands «и» or «или»; «и» binds tighter than «или». {@link rowsOf} and {@link whenOf} turn the
 * record into rows and back without loss: `whenOf(rowsOf(w))` is `w` for every record the format accepts.
 *
 * A condition of a goal check or a milestone is a list of conditions of one level joined by «Все условия» or «Любое
 * условие» (decision 89); {@link atomsOf} and {@link goalWhenOf} do the same for it.
 *
 * A condition the author emptied by deleting what it named — an option of a field, an operation (cards 5.9, 8.16) — is
 * kept as {@link EMPTY_WHEN}: the branch or the check stays, and the checks report it until the author sets a condition
 * or removes the branch. A row the author removes by hand leaves no such mark: a branch without rows is a branch
 * without a condition.
 */
import type { ConditionAtom, Milestone, ReactionWhen, Term, TermsAll, When } from "@shared/sim/contract";

/** How a row joins the row above it. */
export type RowJoin = "and" | "or";

/** One row of a reaction condition. */
export interface ConditionRow {
  /** The condition of the row. */
  atom: ConditionAtom;
  /** The «не» switch. */
  not: boolean;
  /** «и» or «или» with the row above; the first row has none to join, its value means nothing. */
  join: RowJoin;
}

/** How the conditions of a goal check or a milestone join: «Все условия» or «Любое условие». */
export type GoalJoin = "all" | "any";

/** A condition emptied by a deletion: the checks report it (cards 5.9, 8.16). */
export const EMPTY_WHEN: { all: [] } = { all: [] };

/**
 * Is the condition an emptied one, {@link EMPTY_WHEN}?
 *
 * @param when - The condition, if any.
 * @returns `true` for `{ all: [] }`.
 */
export function isEmptyWhen(when: unknown): boolean {
  return typeof when === "object" && when !== null && Array.isArray((when as { all?: unknown }).all)
    && (when as { all: unknown[] }).all.length === 0;
}

function isGroup(x: Term | TermsAll): x is TermsAll {
  return "all" in x && Array.isArray((x as TermsAll).all);
}

function termOf(t: Term): { atom: ConditionAtom; not: boolean } {
  return "not" in t ? { atom: t.not, not: true } : { atom: t, not: false };
}

function termFrom(r: { atom: ConditionAtom; not: boolean }): Term {
  return r.not ? { not: r.atom } : r.atom;
}

/**
 * The groups of a reaction condition: rows joined by «и», the groups joined by «или».
 *
 * @param when - The condition; none — no groups.
 * @returns The groups, every group a non-empty list of terms.
 */
export function groupsOf(when: ReactionWhen | undefined): Term[][] {
  if (when === undefined || isEmptyWhen(when)) return [];
  if ("any" in when && Array.isArray(when.any)) return when.any.map((x) => (isGroup(x) ? x.all.slice() : [x]));
  if (isGroup(when as Term | TermsAll)) return [(when as TermsAll).all.slice()];
  return [[when as Term]];
}

/**
 * The record of groups: one term, `all` of terms, or `any` of terms and `all` groups.
 *
 * @param groups - The groups; empty groups are dropped.
 * @returns The condition, or `undefined` when no term is left.
 */
export function whenOfGroups(groups: readonly (readonly Term[])[]): ReactionWhen | undefined {
  const parts = groups.filter((g) => g.length > 0).map((g): Term | TermsAll => (g.length === 1 ? g[0] : { all: g.slice() }));
  if (parts.length === 0) return undefined;
  if (parts.length === 1) return parts[0];
  return { any: parts };
}

/**
 * The rows of a reaction condition, top down.
 *
 * @param when - The condition; none or an emptied one — no rows.
 * @returns The rows.
 */
export function rowsOf(when: ReactionWhen | undefined): ConditionRow[] {
  return groupsOf(when).flatMap((g, gi) => g.map((t, ti) => ({
    ...termOf(t),
    join: (gi > 0 && ti === 0 ? "or" : "and") as RowJoin,
  })));
}

/**
 * The record of rows (decision Э4-4): the inverse of {@link rowsOf}.
 *
 * @param rows - The rows, top down.
 * @returns The condition, or `undefined` for no rows — a branch without a condition.
 */
export function whenOf(rows: readonly ConditionRow[]): ReactionWhen | undefined {
  const groups: Term[][] = [];
  rows.forEach((r, i) => {
    if (i === 0 || r.join === "or") groups.push([]);
    groups[groups.length - 1].push(termFrom(r));
  });
  return whenOfGroups(groups);
}

/**
 * The conditions of a goal check or a milestone and how they join.
 *
 * @param when - The condition.
 * @returns The conditions and the join; one condition joins as «Все условия».
 */
export function atomsOf(when: When | undefined): { atoms: ConditionAtom[]; join: GoalJoin } {
  if (when === undefined) return { atoms: [], join: "all" };
  if ("all" in when && Array.isArray(when.all)) return { atoms: when.all.slice(), join: "all" };
  if ("any" in when && Array.isArray(when.any)) return { atoms: when.any.slice(), join: "any" };
  return { atoms: [when as ConditionAtom], join: "all" };
}

/**
 * The record of the conditions of a goal check or a milestone: the inverse of {@link atomsOf}.
 *
 * @param atoms - The conditions.
 * @param join - «Все условия» or «Любое условие»; with one condition it is not written.
 * @returns The condition; no conditions — {@link EMPTY_WHEN}, which the checks report.
 */
export function goalWhenOf(atoms: readonly ConditionAtom[], join: GoalJoin): When {
  if (atoms.length === 0) return { all: [] };
  if (atoms.length === 1) return atoms[0];
  return join === "any" ? { any: atoms.slice() } : { all: atoms.slice() };
}

/** What dropping conditions did to a condition. */
export type ConditionChange = "cleared" | "trimmed";

/**
 * What a deletion does to one condition: `true` — it goes, `false` — it stays, a condition — it is rewritten so
 * («Поля заполнены» loses one of its fields).
 */
export type ConditionDrop = (a: ConditionAtom) => boolean | ConditionAtom;

/**
 * Drops the conditions a deletion takes away from a reaction condition; groups left empty go, and «или» between the
 * groups that stay is kept. A rewritten condition keeps its «не».
 *
 * @param when - The condition.
 * @param drop - Does a condition go, or what does it become?
 * @returns The new condition and what happened, or `null` when no condition changes. A condition with nothing left is
 * {@link EMPTY_WHEN}.
 */
export function trimReactionWhen(
  when: ReactionWhen | undefined, drop: ConditionDrop,
): { when: ReactionWhen; change: ConditionChange } | null {
  const groups = groupsOf(when);
  let changed = false;
  const kept = groups.map((g) => g.flatMap((t) => {
    const term = termOf(t);
    const out = drop(term.atom);
    if (out === false) return [t];
    changed = true;
    return out === true ? [] : [termFrom({ atom: out, not: term.not })];
  }));
  if (!changed) return null;
  const next = whenOfGroups(kept);
  return next === undefined ? { when: { all: [] }, change: "cleared" } : { when: next, change: "trimmed" };
}

/**
 * Drops the conditions a deletion takes away from the condition of a milestone: a milestone on a console command has
 * the condition of a reaction branch, with «не» (owner, 2026-12-23), any other the condition of a goal check.
 *
 * @param m - The milestone; its `when` is set.
 * @param drop - Does a condition go, or what does it become?
 * @returns The new condition and what happened, or `null` when no condition changes.
 */
export function trimMilestoneWhen(
  m: Milestone & { when: When | ReactionWhen }, drop: ConditionDrop,
): { when: When | ReactionWhen; change: ConditionChange } | null {
  if (typeof m.on === "object" && "console" in m.on) return trimReactionWhen(m.when, drop);
  // The validator holds every other milestone to the shape of a goal check (scenario.schema.json, milestone).
  return trimWhen(m.when as When, drop);
}

/**
 * Drops the conditions a deletion takes away from a goal check or a milestone condition other than a console one.
 *
 * @param when - The condition.
 * @param drop - Does a condition go, or what does it become?
 * @returns The new condition and what happened, or `null` when no condition changes.
 */
export function trimWhen(when: When, drop: ConditionDrop): { when: When; change: ConditionChange } | null {
  const { atoms, join } = atomsOf(when);
  let changed = false;
  const kept = atoms.flatMap((a) => {
    const out = drop(a);
    if (out === false) return [a];
    changed = true;
    return out === true ? [] : [out];
  });
  if (!changed) return null;
  return { when: goalWhenOf(kept, join), change: kept.length ? "trimmed" : "cleared" };
}
