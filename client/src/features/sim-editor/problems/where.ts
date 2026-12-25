/**
 * @module features/sim-editor/problems/where
 * @description Places of problems in the problems panel (cards 13.1, 3.12): the label of the link
 * «→» that leads to the object — «Операции › Согласовать», «Карточка документа › рег. номер», an event of the
 * «Реакции» tab «Карточка документа › Клик «Сохранить»» (decision Э4-12), a zone of an element «Сцена 002 · элемент
 * «element-002» › Клик 3» (card 19.49) — and the walk over problems with F8 and Shift+F8.
 */
import type { Scenario } from "@shared/sim/contract";
import { commandText, isAttribute } from "../document/consoles";
import type { IssueWhere, ValidationIssue } from "@shared/sim/validate";
import { eventOf, eventTitle } from "../reactions/reactions-model";
import type { Selection } from "../document/selection";

/** Where the link of a problem leads: the tab of the left panel, the selection, and whether «Шрифты» open. */
export interface ProblemTarget {
  tab: "structure" | "reactions";
  select: Selection;
  /** The look of the information system opens with «Шрифты». */
  fonts?: true;
}

/**
 * Where the link of a problem leads (decision Э4-12): an event and its branches to the «Реакции» tab, a font to
 * «Шрифты» of the look of the information system, every other place — a field, a field place, a goal check, an
 * operation, the look — to the «Структура» tab.
 *
 * @param w - The place of the problem.
 * @returns The tab and the selection.
 */
export function problemTarget(w: IssueWhere): ProblemTarget {
  if (w.kind === "event") return { tab: "reactions", select: w };
  if (w.kind === "font") return { tab: "structure", select: { kind: "look" }, fonts: true };
  // Menus have no node of their own in the tree until stage Э7: a description leads to the scenario, a place to its scene.
  if (w.kind === "menu") return { tab: "structure", select: { kind: "scenario" } };
  if (w.kind === "menuPlace") return { tab: "structure", select: { kind: "scene", device: w.device, scene: w.scene } };
  // A console, its mode, a command of its dictionary, a command of a mode, a place: each is a selection of the window
  // (stage К2, card 17.16) — the console opens with its graph, a command of the dictionary in «Словарь».
  return { tab: "structure", select: w };
}

/**
 * The parts of a label joined with « › ».
 *
 * @param parts - The parts.
 * @returns The label.
 */
const path = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" › ");

/**
 * The scene of a zone or a field place bound to an element, with that element (card 19.49): «Сцена 002 · элемент
 * «element-002»».
 *
 * @param scene - The title of the scene.
 * @param element - The element it belongs to, if any.
 * @returns The part of the label.
 */
const onElement = (scene: string | undefined, element: string | undefined) =>
  (element && scene ? `${scene} · элемент «${element}»` : scene);

/**
 * The label of the place of a problem.
 *
 * @param s - The scenario.
 * @param w - The place.
 * @returns The label.
 */
export function whereLabel(s: Scenario, w: IssueWhere): string {
  const device = "device" in w ? s.variants.find((v) => v.id === w.device) : undefined;
  const scene = "scene" in w ? device?.scenes.find((x) => x.id === w.scene) : undefined;
  const sceneTitle = scene?.title || ("scene" in w ? w.scene : undefined);
  switch (w.kind) {
    case "scenario": return "Сценарий";
    case "goal": return "Цель";
    case "goalCheck": return path("Цель", s.goal?.checks[w.index]?.title ?? `Проверка ${w.index + 1}`);
    // An attribute — a field without a place on a scene — stands in «Атрибуты системы» of the tree (stage К2, card 17.11).
    case "field": return path(isAttribute(s, w.field) ? "Атрибуты системы" : "Поля", s.fields?.find((f) => f.id === w.field)?.title ?? w.field);
    case "operation": return path("Операции", s.operations?.find((o) => o.id === w.operation)?.title ?? w.operation);
    case "media": return path("Изображения", s.media.find((m) => m.id === w.media)?.title ?? w.media);
    case "mediaFolder": return path("Изображения", s.mediaFolders?.find((f) => f.id === w.folder)?.title ?? w.folder);
    case "font": return path("Вид информационной системы", "Шрифты");
    case "look": return "Вид информационной системы";
    case "stage": return path("Этапы", s.stages?.find((x) => x.id === w.stage)?.title ?? w.stage);
    case "device": return path("Устройства", device?.title ?? w.device);
    case "scene": return path(device?.title ?? w.device, sceneTitle);
    case "element": return path(sceneTitle, w.element);
    case "zone": {
      const z = scene?.zones?.find((x) => x.id === w.zone);
      return path(onElement(sceneTitle, z?.element), z?.title ?? w.zone);
    }
    case "key": return path(sceneTitle, w.key);
    case "fieldPlace": {
      const pl = scene?.fields?.find((x) => x.field === w.field);
      return path(onElement(sceneTitle, pl?.element), s.fields?.find((f) => f.id === w.field)?.title ?? w.field);
    }
    case "event": return path(sceneTitle, scene ? eventTitle(s, scene, eventOf(w.event)) : w.event);
    case "route": return path("Маршруты", device?.routes?.find((r) => r.id === w.route)?.title ?? w.route);
    case "menu": return path("Меню", s.menus?.find((m) => m.id === w.menu)?.title ?? w.menu);
    case "menuPlace": return path(sceneTitle, `Меню «${s.menus?.find((m) => m.id === w.menu)?.title ?? w.menu}»`);
    case "console": {
      const c = s.consoles?.find((x) => x.id === w.console);
      const mode = w.mode !== undefined ? c?.modes.find((m) => m.id === w.mode) : undefined;
      return path("Консоли", c?.title ?? w.console, w.mode !== undefined ? `Режим «${mode?.title ?? w.mode}»` : undefined);
    }
    case "consolePlace": return path(sceneTitle, `Консоль «${s.consoles?.find((c) => c.id === w.console)?.title ?? w.console}»`);
    // A command of the dictionary reads as typed (card 17.16): «Консоли › systemctl › restart».
    case "consoleCommand": {
      const c = s.consoles?.find((x) => x.id === w.console);
      return path("Консоли", ...(c ? commandText(c, w.command).split(" ") : [w.command]));
    }
    case "consoleScope": {
      const c = s.consoles?.find((x) => x.id === w.console);
      const mode = w.mode === undefined ? "Во всех режимах" : `Режим «${c?.modes.find((m) => m.id === w.mode)?.title ?? w.mode}»`;
      return path("Консоли", c?.title ?? w.console, mode, c ? commandText(c, w.command) : w.command);
    }
  }
}

/**
 * The next problem to go to with F8 (forward) or Shift+F8 (back), round the list.
 *
 * @param issues - The problems in the panel's order.
 * @param current - The index of the problem gone to last; `null` — none yet.
 * @param dir - 1 forward, -1 back.
 * @returns The index, or `null` when there are no problems.
 */
export function stepProblem(issues: readonly ValidationIssue[], current: number | null, dir: 1 | -1): number | null {
  if (!issues.length) return null;
  if (current === null || current >= issues.length) return dir === 1 ? 0 : issues.length - 1;
  return (current + dir + issues.length) % issues.length;
}

/**
 * Problems in the panel's order: errors first, then warnings, each in the order the checks found them.
 *
 * @param issues - The problems.
 * @returns The ordered problems.
 */
export function orderProblems(issues: readonly ValidationIssue[]): ValidationIssue[] {
  return [...issues.filter((i) => i.level === "error"), ...issues.filter((i) => i.level === "warning")];
}
