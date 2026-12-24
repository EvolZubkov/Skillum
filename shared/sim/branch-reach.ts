/**
 * @module shared/sim/branch-reach
 * @description Branches of an event that never fire (plan Э4, reconciliation with the wireframes, owner 2026-12-13).
 * Branches are tried top-down and the first one whose condition holds fires, so a branch never fires when its
 * condition can never hold — «X и не X» — or when a branch above holds whenever it does: the same condition repeated,
 * or a narrower one below a wider one. Only these three cases are reported, and only when they follow from the
 * structure of the conditions: rows are compared as written, nothing about the values of fields is assumed, so a
 * branch is never reported by mistake.
 */
import type { ConditionAtom, Reactions, ReactionWhen, Term } from "./contract";

/** Why a branch never fires. */
export type UnreachableBranch =
  /** Its condition can never hold: a row and its negation joined by «и». */
  | { branch: number; reason: "never" }
  /** A branch above (`by`) holds whenever this one does. */
  | { branch: number; reason: "shadowed"; by: number };

/** A row as written, its negation included: the key compares rows by content. */
type Literal = string;

/**
 * A stable text of a value: object keys sorted, so `{ a, b }` and `{ b, a }` read the same.
 *
 * @param v - The value.
 * @returns The text.
 */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

/**
 * The literals a positive row stands for: «Поля заполнены: a, b» is «a заполнено» and «b заполнено», so a branch on
 * «a, b» is narrower than a branch on «a». Other rows stand for themselves.
 *
 * @param a - The row.
 * @returns The literals.
 */
function positive(a: ConditionAtom): Literal[] {
  if ("filled" in a) return a.filled.map((f) => `+${stable({ filled: [f] })}`);
  if ("empty" in a) return a.empty.map((f) => `+${stable({ empty: [f] })}`);
  return [`+${stable(a)}`];
}

/**
 * The literals of a row with its «не». A negated list is one literal: «не (a и b заполнены)» is not a conjunction.
 *
 * @param t - The row.
 * @returns The literals.
 */
function literals(t: Term): Literal[] {
  if ("not" in t) {
    const a = t.not;
    const sorted = "filled" in a ? { filled: [...a.filled].sort() } : "empty" in a ? { empty: [...a.empty].sort() } : a;
    return [`-${stable(sorted)}`];
  }
  return positive(t);
}

/**
 * A condition as alternatives of conjunctions: «и» binds tighter than «или» (contract `ReactionWhen`).
 *
 * @param w - The condition.
 * @returns The conjunctions, each a set of literals.
 */
function alternatives(w: ReactionWhen): Set<Literal>[] {
  const conj = (x: Term | { all: Term[] }): Set<Literal> => new Set(("all" in x ? x.all : [x]).flatMap(literals));
  if ("any" in w) return w.any.map(conj);
  return [conj(w as Term | { all: Term[] })];
}

/**
 * Whether a conjunction can never hold: it holds a row and the negation of the same row.
 *
 * @param c - The conjunction.
 * @returns `true` when it is contradictory.
 */
function contradictory(c: Set<Literal>): boolean {
  for (const l of c) if (l.startsWith("+") && c.has(`-${l.slice(1)}`)) return true;
  return false;
}

/**
 * The branches of an event that never fire, in the order of branches. A branch without a condition and «Иначе» are
 * not judged. A branch already reported as never holding is not used to judge the branches below it.
 *
 * @param r - The reactions of the event.
 * @returns The branches, by their index from 0.
 */
export function unreachableBranches(r: Reactions): UnreachableBranch[] {
  const out: UnreachableBranch[] = [];
  const above: { index: number; alts: Set<Literal>[] }[] = [];
  (r.branches ?? []).forEach((b, i) => {
    if (b.when === undefined) return;
    const alts = alternatives(b.when);
    const live = alts.filter((c) => !contradictory(c));
    if (!alts.length || alts.some((c) => c.size === 0)) {
      above.push({ index: i, alts });
      return;
    }
    if (!live.length) {
      out.push({ branch: i, reason: "never" });
      return;
    }
    // A conjunction implies a condition above when it holds every row of one of its alternatives.
    const implies = (c: Set<Literal>, upper: Set<Literal>[]) => upper.some((d) => d.size > 0 && [...d].every((l) => c.has(l)));
    const by = above.find((u) => live.every((c) => implies(c, u.alts)));
    if (by) out.push({ branch: i, reason: "shadowed", by: by.index });
    above.push({ index: i, alts: live });
  });
  return out;
}
