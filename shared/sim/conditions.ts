/**
 * @module shared/sim/conditions
 *
 * Conditions of a scenario (`docs/specs/sim-scenario/exchange-format.md`, section 6.2): one
 * evaluator for reaction branches, route traps, goal checks and milestones, so the engine, the
 * route recogniser and the optimum search never disagree on what holds.
 *
 * Two forms share the evaluator. A reaction or trap condition is rows with «не», «и» binding
 * tighter than «или» (`term`, `all` of terms, `any` of terms and `all` groups). A goal check or
 * milestone condition is one condition or `all` / `any` of one level. Both are trees of the same
 * nodes, so evaluating them is one recursive walk; the checks (`./validate`) keep each in its form.
 *
 * Console conditions (stage К1, decision 140): the mode of a console reads the run; a flag, an argument
 * and the line read the console line being run — only inside console commands and milestones on them,
 * elsewhere they do not hold.
 *
 * Pure and framework-free.
 */
import { checkRuleSet } from "@shared/answer-check";
import type { Condition, ConditionAtom, FieldDef, FieldValue, GoalCheck, OperationDef } from "./contract";

/** The committed value a field event is judged by: `valid`, `matches` and `blank` read it. */
export interface Commit {
  field: string;
  value: FieldValue;
  /** Against the field's `correct`; `null` — the field has none. */
  correct: boolean | null;
}

/** The console line a console command is judged by: `flag`, `arg` and `line` read it. */
export interface CommandLine {
  /** The line as typed. */
  line: string;
  /** Ids of the flags given. */
  flags: ReadonlySet<string>;
  /** The value of an argument or a flag with a value, by id; `undefined` — not given. */
  values: ReadonlyMap<string, string>;
}

/** What a condition reads. */
export interface ConditionState {
  /** The current value of a field; `undefined` — never set. */
  value(field: string): FieldValue | undefined;
  /** Is an object of the current scene (`<element>`, `zone:<id>`, `field:<field>`) visible? */
  visible(target: string): boolean;
  /** Was the operation marked during the run? */
  done(operation: string): boolean;
  /** The value being committed, inside `onCommit` and field milestones. */
  commit?: Commit;
  /** The current mode of a console; `undefined` — no such console. */
  mode?(console: string): string | undefined;
  /** The console line being run, inside console commands and milestones on them. */
  command?: CommandLine;
  /**
   * The optimum search only: the field holds «a correct value typed by the participant», which
   * passes every rule check on it — the search assumes a keyboard field is filled correctly by one
   * action (v2-design.md, subsection 2.2) without knowing the text.
   */
  typed?(field: string): boolean;
  /**
   * The optimum search only (stage К1): the truth of an atom the participant settles by what they type — a flag, an
   * argument or the line of a console command, `matches`, `valid` or `blank` of an answer; `undefined` — not such an
   * atom, evaluate it as usual. The search does not know the text, so it tries both truths.
   */
  free?(atom: ConditionAtom): boolean | undefined;
}

/** Atoms the participant settles by typing a console line or an answer: the optimum search tries both truths. */
export function isTypedAtom(a: ConditionAtom): boolean {
  return "flag" in a || "arg" in a || "line" in a || "matches" in a || "valid" in a || "blank" in a;
}

/** Is a value empty: blank text, no option chosen. A check box always has a value. */
export function isBlank(value: FieldValue | undefined): boolean {
  if (typeof value === "boolean") return false;
  return value === undefined || value.trim() === "";
}

/** Does the value pass a field's `correct`? `null` — the field has no correct value. */
export function isCorrect(def: FieldDef | undefined, value: FieldValue | undefined): boolean | null {
  if (!def || def.correct === undefined) return null;
  if (def.kind === "text") {
    return typeof def.correct === "object" ? checkRuleSet(def.correct, typeof value === "string" ? value : "").passed : false;
  }
  if (def.kind === "check") return (value === true) === def.correct;
  return value === def.correct;
}

/**
 * Evaluate a condition.
 *
 * @param c Any condition expression of the scenario.
 * @param s What it reads.
 */
export function holds(c: Condition, s: ConditionState): boolean {
  if ("all" in c) return (c.all as Condition[]).every((x) => holds(x, s));
  if ("any" in c) return (c.any as Condition[]).some((x) => holds(x, s));
  if ("not" in c) return !holds(c.not, s);
  return atom(c, s);
}

/** A regular expression over a whole line, through the same rule engine (and budget) as PRD-57 answers. */
function lineMatches(expression: string, line: string): boolean {
  return checkRuleSet({ answerKind: "text", join: "any", rules: [{ kind: "text", match: "regex", value: expression }] }, line).passed;
}

function atom(a: ConditionAtom, s: ConditionState): boolean {
  const free = s.free?.(a);
  if (free !== undefined) return free;
  if ("mode" in a) return s.mode?.(a.console) === a.mode;
  if ("flag" in a) return s.command?.flags.has(a.flag) ?? false;
  if ("arg" in a) {
    const v = s.command?.values.get(a.arg);
    return v !== undefined && checkRuleSet(a.check, v).passed;
  }
  if ("line" in a) return s.command !== undefined && lineMatches(a.line, s.command.line);
  if ("filled" in a) return a.filled.every((f) => s.typed?.(f) === true || !isBlank(s.value(f)));
  if ("empty" in a) return a.empty.every((f) => s.typed?.(f) !== true && isBlank(s.value(f)));
  if ("check" in a) {
    if (s.typed?.(a.field)) return true;
    const v = s.value(a.field);
    return checkRuleSet(a.check, typeof v === "string" ? v : "").passed;
  }
  if ("is" in a) {
    const v = s.value(a.field);
    return typeof a.is === "boolean" ? (v === true) === a.is : v === a.is;
  }
  if ("visible" in a) return s.visible(a.visible);
  if ("hidden" in a) return !s.visible(a.hidden);
  if ("operation" in a) return s.done(a.operation) === a.done;
  if ("valid" in a) return s.commit !== undefined && s.commit.correct === a.valid;
  if ("matches" in a) {
    if (s.commit && s.typed?.(s.commit.field)) return true;
    const v = s.commit?.value;
    return checkRuleSet(a.matches, typeof v === "string" ? v : "").passed;
  }
  if ("blank" in a) return isBlank(s.commit?.value) === a.blank;
  return false;
}

/** The atoms of a goal check or milestone condition, in order. */
export function atomsOf(c: Condition): ConditionAtom[] {
  if ("all" in c) return (c.all as Condition[]).flatMap(atomsOf);
  if ("any" in c) return (c.any as Condition[]).flatMap(atomsOf);
  if ("not" in c) return atomsOf(c.not);
  return [c];
}

/** The fields a condition reads, in order of first mention. */
export function fieldsOf(c: Condition): string[] {
  const out: string[] = [];
  for (const a of atomsOf(c)) {
    const ids = "filled" in a ? a.filled : "empty" in a ? a.empty : "field" in a ? [a.field] : [];
    for (const id of ids) if (!out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * The name of a goal check (decision 89): the author's title, else its first condition — a
 * field by its title, an operation as «<название>: выполнена / не выполнена» — with «и ещё N» for
 * the rest. The same as the editor's tree and the run's result show.
 */
export function checkTitle(check: GoalCheck, fields: FieldDef[], operations: OperationDef[]): string {
  if (check.title?.trim()) return check.title;
  const atoms = atomsOf(check.when);
  const first = atoms[0];
  let name = "";
  if (first && "operation" in first) {
    const op = operations.find((o) => o.id === first.operation);
    name = `${op?.title ?? first.operation}: ${first.done ? "выполнена" : "не выполнена"}`;
  } else if (first) {
    const id = fieldsOf(first)[0];
    const def = fields.find((f) => f.id === id);
    name = def?.title || id || "";
  }
  return atoms.length > 1 ? `${name} и ещё ${atoms.length - 1}` : name;
}

/**
 * The legacy `field` of a check result (result-format.md, section 6): the first field of the
 * conditions; `op:<id>` of the first operation for a check over operations only.
 */
export function checkField(check: GoalCheck): string {
  const field = fieldsOf(check.when)[0];
  if (field) return field;
  const op = atomsOf(check.when).find((a): a is { operation: string; done: boolean } => "operation" in a);
  return op ? `op:${op.operation}` : "";
}
