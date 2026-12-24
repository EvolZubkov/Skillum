/**
 * @module features/sim-editor/inspector/goal-facts
 * @description What the panels of the scenario, its operations and its goal show (plan Э4, task 6; cards 8.1, 8.2,
 * 8.4, 8.13 – 8.15): the time of the scenario as «м:сс», the weights of the goal checks, the events where an operation
 * is marked and where a device finishes the run, the kinds of a goal condition in Р1 and their first values.
 *
 * A goal condition in Р1 is what format v3 can write (decision of the owner 2026-12-13, Э4-26): «Операция»,
 * «Значение поля» by the author's own rules or the option of a choice or a check field, «Поле пустое». «Проверка поля»
 * and «Значение неверное» of the wireframe need a condition over the field's own correct value the format lacks.
 */
import type { ConditionAtom, Effect, Scenario, Scene, Variant } from "@shared/sim/contract";
import { eventsOfScene, reactionsOfEvent, type SceneEvent } from "../document/reactions";
import { NO_RULES } from "../reactions/reactions-model";
import { eventTitle } from "./reaction-text";

/** The error of a time typed otherwise than «м:сс». */
export const TIME_ERROR = "Введите время как 2:30";

/**
 * A number of seconds as «м:сс».
 *
 * @param sec - The seconds.
 * @returns The text, or an empty string for no time.
 */
export function timeText(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return "";
  const m = Math.floor(sec / 60);
  const s = Math.round(sec - m * 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * A typed time: «м:сс», or whole minutes.
 *
 * @param text - The text.
 * @returns The seconds, `null` for an empty field, or `"error"`.
 */
export function parseTime(text: string): number | null | "error" {
  const t = text.trim();
  if (!t) return null;
  const ms = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  if (ms) return Number(ms[1]) * 60 + Number(ms[2]);
  if (/^\d{1,3}$/.test(t)) return Number(t) * 60;
  return "error";
}

/** The count and the weight of a group of goal checks. */
export interface CheckTotal {
  n: number;
  weight: number;
}

/**
 * The weights of the goal (card 8.15): all checks, the critical ones and the others.
 *
 * @param s - The scenario.
 * @returns The three totals.
 */
export function goalTotals(s: Scenario): { all: CheckTotal; critical: CheckTotal; other: CheckTotal } {
  const out = { all: { n: 0, weight: 0 }, critical: { n: 0, weight: 0 }, other: { n: 0, weight: 0 } };
  for (const c of s.goal?.checks ?? []) {
    const w = c.weight ?? 1;
    const group = c.critical !== false ? out.critical : out.other;
    group.n += 1;
    group.weight += w;
    out.all.n += 1;
    out.all.weight += w;
  }
  return out;
}

/**
 * «3 · вес 4».
 *
 * @param t - The total.
 * @returns The text.
 */
export const totalText = (t: CheckTotal) => `${t.n} · вес ${formatWeight(t.weight)}`;

/**
 * A weight as the wireframe writes numbers: a decimal comma.
 *
 * @param w - The weight.
 * @returns The text.
 */
export const formatWeight = (w: number) => String(w).replace(".", ",");

/** An event of a scene that holds some reactions. */
export interface EventPlace {
  device: string;
  scene: string;
  event: SceneEvent;
  /** «Монитор WUXGA: вход на сцену «…»» or «Монитор WUXGA: «…» › клик «ОК»». */
  text: string;
}

/**
 * The place of an event in words (cards 8.13, 8.15).
 *
 * @param s - The scenario.
 * @param v - The device.
 * @param sc - The scene.
 * @param e - The event.
 * @returns The text.
 */
export function eventPlaceText(s: Scenario, v: Variant, sc: Scene, e: SceneEvent): string {
  const scene = sc.title ?? sc.id;
  if (e === "enter") return `${v.title}: вход на сцену «${scene}»`;
  const ev = eventTitle(s, v.id, sc.id, e);
  return `${v.title}: «${scene}» › ${ev.charAt(0).toLocaleLowerCase("ru") + ev.slice(1)}`;
}

/**
 * The events of every scene of the scenario with a reaction the test accepts, in the order of devices and scenes.
 *
 * @param s - The scenario.
 * @param test - The reaction looked for.
 * @returns The places.
 */
export function eventsWith(s: Scenario, test: (e: Effect) => boolean): EventPlace[] {
  const out: EventPlace[] = [];
  for (const v of s.variants) {
    for (const sc of v.scenes) {
      for (const e of eventsOfScene(s, v.id, sc.id)) {
        const r = reactionsOfEvent(sc, e);
        const all = [...(r?.branches ?? []).flatMap((b) => b.effects), ...(r?.otherwise ?? [])];
        if (all.some(test)) out.push({ device: v.id, scene: sc.id, event: e, text: eventPlaceText(s, v, sc, e) });
      }
    }
  }
  return out;
}

/**
 * Where an operation is marked: the events with «Отметить операцию» of it (card 8.13).
 *
 * @param s - The scenario.
 * @param id - The operation.
 * @returns The places.
 */
export const operationMarks = (s: Scenario, id: string) => eventsWith(s, (e) => "operation" in e && e.operation === id);

/**
 * Where the runs finish: the events with «Завершить прогон» (card 8.15).
 *
 * @param s - The scenario.
 * @returns The places.
 */
export const finishPlaces = (s: Scenario) => eventsWith(s, (e) => "finish" in e);

/** A kind of a goal condition in Р1; «Поля заполнены» only shows while a check holds it (a file written elsewhere). */
export type GoalAtomKind = "operation" | "field" | "empty" | "filled";

/** The kinds of a goal condition, in the order of the wireframe. */
export const GOAL_ATOM_KINDS: { kind: GoalAtomKind; title: string }[] = [
  { kind: "operation", title: "Операция" },
  { kind: "field", title: "Значение поля" },
  { kind: "empty", title: "Поле пустое" },
];

/**
 * The kinds of a goal condition the list offers: the three of Р1, and the current one if it is another.
 *
 * @param current - The kind of the row.
 * @returns The kinds.
 */
export function goalAtomKinds(current: GoalAtomKind | null): { kind: GoalAtomKind; title: string }[] {
  return current === "filled" ? [...GOAL_ATOM_KINDS, { kind: "filled", title: "Поля заполнены" }] : GOAL_ATOM_KINDS;
}

/**
 * The kind of a goal condition; conditions of other kinds (a file written elsewhere) keep their own.
 *
 * @param a - The condition.
 * @returns The kind, or `null`.
 */
export function goalAtomKind(a: ConditionAtom): GoalAtomKind | null {
  if ("operation" in a) return "operation";
  if ("field" in a) return "field";
  if ("empty" in a) return "empty";
  if ("filled" in a) return "filled";
  return null;
}

/**
 * The first value of a goal condition of a kind: the first operation done; the first field — its first option, a
 * flag on, the author's empty rules for a text; the first field empty.
 *
 * @param s - The scenario.
 * @param kind - The kind.
 * @param field - The field to keep, if the condition had one.
 * @returns The condition, or `null` when the scenario has nothing to check.
 */
export function newGoalAtom(s: Scenario, kind: GoalAtomKind, field?: string): ConditionAtom | null {
  if (kind === "operation") {
    const op = s.operations?.[0];
    return op ? { operation: op.id, done: true } : null;
  }
  const f = s.fields?.find((x) => x.id === field) ?? s.fields?.[0];
  if (!f) return null;
  if (kind === "empty") return { empty: [f.id] };
  if (kind === "filled") return { filled: [f.id] };
  if (f.kind === "check") return { field: f.id, is: true };
  if (f.kind === "choice" && f.options?.length) return { field: f.id, is: f.options[0].value };
  return { field: f.id, check: NO_RULES };
}

/**
 * The first condition of a new goal check: an operation if there is one, else a field.
 *
 * @param s - The scenario.
 * @returns The conditions.
 */
export function firstGoalAtoms(s: Scenario): ConditionAtom[] {
  const a = newGoalAtom(s, "operation") ?? newGoalAtom(s, "field");
  return a ? [a] : [];
}
