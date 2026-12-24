/**
 * @module features/sim-editor/inspector/facts
 * @description What the inspector reads from the document without editing it (plan Э3, decision Э3-12): the
 * events of a source with reactions («Реакции» of a zone, card 4.2), the milestones of routes standing on a zone
 * («Вехи маршрутов», 4.2), what shows, hides, toggles or checks an element («Что на него влияет», 4.5), and the
 * check of a number typed into a coordinate field. Texts are those of the accepted wireframe. Pure functions.
 */
import type { Effect, Reactions, Scenario, Scene, Variant, ZoneAction } from "@shared/sim/contract";

/** The name of a zone action as the wireframe writes it. */
export const ACTION_TITLE: Record<ZoneAction, string> = {
  click: "Клик", dblclick: "Двойной клик", rightclick: "Правый клик", hover: "Наведение", drag: "Перетаскивание",
};

/** A source of reactions on a scene, as the tree and the «Реакции» tab order them. */
export type ReactionSource =
  | { kind: "enter" }
  | { kind: "zone"; zone: string }
  | { kind: "key"; key: string }
  | { kind: "field"; field: string };

/** One event that has reactions. */
export interface SourceEvent {
  source: ReactionSource;
  /** «Клик «Создать»», «Ctrl+S», «Вход на сцену», «Ввод в «Номер»». */
  title: string;
  reactions: Reactions;
}

/** Whether reactions hold anything. */
const hasReactions = (r: Reactions | undefined): r is Reactions => !!r && ((r.branches ?? []).some((b) => b.effects.length > 0 || !!b.when) || (r.otherwise ?? []).length > 0);

/**
 * The title of the event of entering a value into a field: «Ввод в», «Выбор в» or «Отметка», by the kind of field.
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @returns The title.
 */
export function fieldEventTitle(s: Scenario, field: string): string {
  const f = s.fields?.find((x) => x.id === field);
  const verb = f?.kind === "choice" ? "Выбор в" : f?.kind === "check" ? "Отметка" : "Ввод в";
  return `${verb} «${f?.title ?? field}»`;
}

/**
 * Every event of a scene that has reactions, in tree order: entering the scene, zones, key bindings, field places.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @returns The events.
 */
export function sceneEvents(s: Scenario, scene: Scene): SourceEvent[] {
  const out: SourceEvent[] = [];
  if (hasReactions(scene.onEnter)) out.push({ source: { kind: "enter" }, title: "Вход на сцену", reactions: scene.onEnter });
  for (const z of scene.zones ?? []) {
    if (hasReactions(z)) out.push({ source: { kind: "zone", zone: z.id }, title: `${ACTION_TITLE[z.action ?? "click"]} «${z.title ?? z.id}»`, reactions: z });
  }
  for (const k of scene.keys ?? []) {
    if (hasReactions(k)) out.push({ source: { kind: "key", key: k.id }, title: k.keys, reactions: k });
  }
  for (const p of scene.fields ?? []) {
    if (hasReactions(p.onCommit)) out.push({ source: { kind: "field", field: p.field }, title: fieldEventTitle(s, p.field), reactions: p.onCommit });
  }
  return out;
}

/**
 * The events of one zone that have reactions: the list «Реакции» of its properties.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param zone - The zone id.
 * @returns The events, none or one.
 */
export function zoneEvents(s: Scenario, scene: Scene, zone: string): SourceEvent[] {
  return sceneEvents(s, scene).filter((e) => e.source.kind === "zone" && e.source.zone === zone);
}

/** A milestone of a route standing on a zone. */
export interface ZoneMilestone {
  route: string;
  /** The number of the milestone in its route, from 1. */
  n: number;
}

/**
 * The milestones of the routes of a device that stand on a zone of a scene.
 *
 * @param v - The device.
 * @param scene - The scene id.
 * @param zone - The zone id.
 * @returns Route titles with milestone numbers.
 */
export function zoneMilestones(v: Variant, scene: string, zone: string): ZoneMilestone[] {
  const out: ZoneMilestone[] = [];
  for (const r of v.routes ?? []) {
    r.milestones.forEach((m, i) => {
      if (m.scene === scene && typeof m.on === "object" && "zone" in m.on && m.on.zone === zone) out.push({ route: r.title, n: i + 1 });
    });
  }
  return out;
}

/**
 * The text of a milestone line.
 *
 * @param m - The milestone.
 * @returns «Маршрут · веха N».
 */
export const milestoneText = (m: ZoneMilestone): string => `${m.route} · веха ${m.n}`;

/** The line of «Вехи маршрутов» when no milestone stands on the zone. */
export const NO_MILESTONES = "Ни одна веха маршрута на этой зоне не стоит";

/** One line of «Что на него влияет». */
export interface AffectLine {
  /** «Показывает», «Скрывает, задержка 3 с», «Проверяет в условии». */
  what: string;
  /** The event, with the branch when it is not the only one: «Клик «Сохранить», ветка «Иначе»». */
  from: string;
  source: ReactionSource;
}

/** The text of «Что на него влияет» when nothing changes the object. */
export const NO_AFFECTS = "Никакие реакции его не меняют";

/**
 * A delay in seconds with a decimal comma.
 *
 * @param ms - The delay.
 * @returns «3 с», «1,5 с».
 */
export const delayText = (ms: number): string => `${String(ms / 1000).replace(".", ",")} с`;

/**
 * What shows, hides, toggles or checks an element of a scene (card 4.5): shows first, then hides, toggles and
 * conditions, each in event order.
 *
 * @param s - The scenario.
 * @param scene - The scene.
 * @param target - The element id.
 * @returns The lines.
 */
export function affectsOf(s: Scenario, scene: Scene, target: string): AffectLine[] {
  const rows: { event: SourceEvent; branch: string; effect: Effect }[] = [];
  const checks: AffectLine[] = [];
  for (const ev of sceneEvents(s, scene)) {
    const branches = ev.reactions.branches ?? [];
    branches.forEach((b, i) => {
      for (const effect of b.effects) rows.push({ event: ev, branch: branches.length > 1 ? `ветка ${i + 1}` : "", effect });
    });
    for (const effect of ev.reactions.otherwise ?? []) rows.push({ event: ev, branch: "ветка «Иначе»", effect });
    if (branches.some((b) => JSON.stringify(b.when ?? {}).includes(`"${target}"`))) {
      checks.push({ what: "Проверяет в условии", from: ev.title, source: ev.source });
    }
  }
  const from = (r: { event: SourceEvent; branch: string }) => `${r.event.title}${r.branch ? `, ${r.branch}` : ""}`;
  const pick = (key: "show" | "hide" | "toggle", verb: string): AffectLine[] => rows
    .filter((r) => key in r.effect && (r.effect as unknown as Record<string, unknown>)[key] === target)
    .map((r) => ({ what: `${verb}${r.effect.delayMs ? `, задержка ${delayText(r.effect.delayMs)}` : ""}`, from: from(r), source: r.event.source }));
  return [...pick("show", "Показывает"), ...pick("hide", "Скрывает"), ...pick("toggle", "Переключает"), ...checks];
}

/**
 * The check of a whole number typed into a coordinate or size field.
 *
 * @param text - What was typed.
 * @param positive - The value must be greater than zero (a width or a height).
 * @returns The message under the field, or `null` for a valid number.
 */
export function numberError(text: string, positive = false): string | null {
  const t = text.trim();
  if (!/^-?\d+$/.test(t)) return "Введите целое число";
  if (positive && Number(t) <= 0) return "Введите число больше нуля";
  return null;
}
