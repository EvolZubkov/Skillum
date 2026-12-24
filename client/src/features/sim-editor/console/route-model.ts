/**
 * @module features/sim-editor/console/route-model
 * @description A route over the graph of a console session (stage К2, PLAN_sim_console_k2.md, task 10; card 17.14;
 * exchange-format.md, section 7).
 *
 * A milestone on a console is `{ console, command, mode }` with no scene: it counts on any scene with that console. On
 * the graph it stands on an arrow (a command that moves the session) or on a command on the spot; a command of «Во
 * всех режимах» has no `mode`. A click on the graph puts the next milestone — its number is its place among the
 * milestones of this console in the route — and joins it to the one before by an order arrow; a click on a milestone
 * takes it away and joins its neighbours. A milestone without a mode counts in any mode where its command is given: it
 * stands on every arrow and command of that command. The goal checks the result: the attributes of the system and the mode.
 *
 * Every command is a pure function returning a new document, or `null` when it does not apply.
 */
import type { ConditionAtom, ConsoleDef, Milestone, ReactionWhen, Route, RouteLink, Scenario } from "@shared/sim/contract";
import { atomsOf, isEmptyWhen } from "../document/conditions";
import { commandText, isAttribute } from "../document/consoles";
import { goalCheckName } from "../document/goal";
import { maxSerial } from "../document/ids";
import { withRoutes } from "../document/routes";
import { EVERYWHERE, graphEdges } from "./graph-model";

/** The caption under the milestones of the route. */
export const ROUTE_MS_HINT = "Клик по переходу или команде на графе ставит следующую веху; порядок — номер";
/** The caption under the goal checks. */
export const ROUTE_GOAL_HINT = "Результат настройки — значения атрибутов системы, которые пишут команды. Режим консоли цель тоже может проверить — например, «вышел из режима настройки»";
/** The caption at the bottom of the panel. */
export const ROUTE_CAPTION = "Порядок команд держит граф: команда доступна только в своём режиме. Маршрут — эталонный путь для оценки: участник, который дошёл до цели другим путём, тоже выполнил задание";

/**
 * The key of a command on the graph: its mode (`*` for «Во всех режимах») and its path.
 *
 * @param mode - The mode, `undefined` for «Во всех режимах».
 * @param command - The command path.
 * @returns The key.
 */
export const routeKey = (mode: string | undefined, command: string): string => `${mode ?? EVERYWHERE}|${command}`;

/** Is a milestone on this console? */
const onConsole = (m: Milestone, console: string): m is Milestone & { on: { console: string; command: string; mode?: string } } =>
  typeof m.on === "object" && "console" in m.on && m.on.console === console;

/**
 * The milestones of a route on a console, in the order of the route.
 *
 * @param r - The route.
 * @param console - The console id.
 * @returns The milestones.
 */
export function consoleMilestones(r: Route, console: string): (Milestone & { on: { console: string; command: string; mode?: string } })[] {
  return r.milestones.filter((m) => onConsole(m, console));
}

/**
 * The numbers of the milestones on the graph: a command key to its place, from 1.
 *
 * @param r - The route.
 * @param console - The console id.
 * @returns The numbers.
 */
export function routeNumbers(r: Route, console: string): Map<string, number> {
  const out = new Map<string, number>();
  consoleMilestones(r, console).forEach((m, i) => { if (!out.has(routeKey(m.on.mode, m.on.command))) out.set(routeKey(m.on.mode, m.on.command), i + 1); });
  return out;
}

/**
 * A click on a command of the graph in the route layer: puts the next milestone on it, joined to the last one before it,
 * or takes the milestone standing there away and joins its neighbours.
 *
 * @param s - The scenario.
 * @param device - The device of the route.
 * @param route - The route id.
 * @param console - The console id.
 * @param mode - The mode the command is given in, `undefined` for «Во всех режимах».
 * @param command - The command path.
 * @returns The new scenario and whether a milestone was put, or `null`.
 */
export function toggleConsoleMilestone(
  s: Scenario, device: string, route: string, console: string, mode: string | undefined, command: string,
): { scenario: Scenario; added: boolean } | null {
  let added = false;
  const scenario = withRoutes(s, device, (list) => {
    const i = list.findIndex((r) => r.id === route);
    if (i < 0) return null;
    const r = list[i];
    const mine = consoleMilestones(r, console);
    const has = mine.find((m) => m.on.command === command && m.on.mode === mode)
      ?? mine.find((m) => m.on.command === command && m.on.mode === undefined);
    let next: Route;
    if (has) {
      const at = mine.indexOf(has);
      const before = mine[at - 1];
      const after = mine[at + 1];
      let links: RouteLink[] = (r.links ?? []).filter((l) => l.from !== has.id && l.to !== has.id);
      if (before && after && !links.some((l) => l.from === before.id && l.to === after.id)) links = [...links, { from: before.id, to: after.id }];
      next = { ...r, milestones: r.milestones.filter((m) => m.id !== has.id) };
      if (links.length) next.links = links;
      else delete next.links;
    } else {
      const id = `m${maxSerial(r.milestones.map((m) => m.id), "m") + 1}`;
      const ms: Milestone = { id, on: { console, command, ...(mode === undefined ? {} : { mode }) } };
      const last = mine[mine.length - 1];
      next = { ...r, milestones: [...r.milestones, ms] };
      if (last) next.links = [...(r.links ?? []), { from: last.id, to: id }];
      added = true;
    }
    const out = list.slice();
    out[i] = next;
    return out;
  });
  return scenario ? { scenario, added } : null;
}

/** The caption under the condition of a milestone (card 17.23). */
export const MS_WHEN_HINT = "Без условия — на любой строке этой команды, которую консоль разобрала";
/** The caption at the bottom of the panel of a milestone (card 17.23). */
export const MS_CAPTION = "Условие — те же виды, что у команды: флаг, значение аргумента, строка, режим консоли, поля и атрибуты. Условие сужает веху, а не путь: команда работает как прежде, только веха не засчитывается";
/** The caption under «Где» (card 17.23). */
export const MS_WHERE_HINT = "Веха стоит на стрелке или на команде на месте; поменять место — снять веху и поставить на другой команде";

/**
 * Sets the condition of a milestone of a route (card 17.23): the milestone counts only when it holds. The condition is
 * that of a reaction branch — rows with «не», «и» binds tighter than «или» (owner, 2026-12-23). No rows — the
 * milestone has no `when` and counts on any parsed line of its command.
 *
 * @param s - The scenario.
 * @param device - The device of the route.
 * @param route - The route id.
 * @param milestone - The milestone id.
 * @param when - The condition; absent or emptied — none.
 * @returns The new scenario, or `null` when there is no such milestone.
 */
export function setMilestoneWhen(
  s: Scenario, device: string, route: string, milestone: string, when: ReactionWhen | undefined,
): Scenario | null {
  return withRoutes(s, device, (list) => {
    const i = list.findIndex((r) => r.id === route);
    if (i < 0) return null;
    const j = list[i].milestones.findIndex((m) => m.id === milestone);
    if (j < 0) return null;
    const { when: _old, ...bare } = list[i].milestones[j];
    const ms: Milestone = when !== undefined && !isEmptyWhen(when) ? { ...bare, when } : bare;
    const milestones = list[i].milestones.slice();
    milestones[j] = ms;
    const out = list.slice();
    out[i] = { ...list[i], milestones };
    return out;
  });
}

/** A row of «Вехи по порядку». */
export interface RouteRow {
  n: number;
  milestone: string;
  /** The milestone has a condition (card 17.23): the row shows a mark. */
  conditional: boolean;
  /** The command as typed: `interface`, `ip address`. */
  text: string;
  /** «Пользователь → Привилегированный» for an arrow, «в «Интерфейс»» for a command on the spot. */
  where: string;
  mode?: string;
  command: string;
  /** The mode it leads to, for an arrow. */
  to?: string;
}

/**
 * «Вехи по порядку» of a route on a console.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param r - The route.
 * @returns The rows.
 */
export function routeRows(s: Scenario, c: ConsoleDef, r: Route): RouteRow[] {
  const edges = graphEdges(s, c);
  const title = (id: string) => (id === EVERYWHERE ? "Во всех режимах" : c.modes.find((m) => m.id === id)?.title ?? id);
  return consoleMilestones(r, c.id).map((m, i) => {
    const has = (e: { commands: { command: string }[] }) => e.commands.some((x) => x.command === m.on.command);
    let edge = edges.find((e) => e.from === (m.on.mode ?? EVERYWHERE) && has(e));
    let where: string;
    if (edge) where = `${title(edge.from)} → ${title(edge.to)}`;
    else if (m.on.mode !== undefined) where = `в «${title(m.on.mode)}»`;
    else if ((c.everywhere ?? []).some((x) => x.command === m.on.command)) where = "во всех режимах";
    else {
      // No mode: the arrows and the commands on the spot that give the command, wherever they are.
      const arrows = edges.filter(has);
      const spots = c.modes.filter((x) => (x.commands ?? []).some((mc) => mc.command === m.on.command) && !arrows.some((e) => e.from === x.id));
      if (arrows.length === 1 && !spots.length) { edge = arrows[0]; where = `${title(edge.from)} → ${title(edge.to)}`; }
      else if (!arrows.length && spots.length === 1) where = `в «${spots[0].title ?? spots[0].id}»`;
      else where = "в любом режиме";
    }
    return {
      n: i + 1, milestone: m.id, conditional: m.when !== undefined, text: commandText(c, m.on.command), where, command: m.on.command,
      ...(m.on.mode === undefined ? {} : { mode: m.on.mode }), ...(edge ? { to: edge.to } : {}),
    };
  });
}

/**
 * Does a condition read the system: an attribute or the mode of a console?
 *
 * @param s - The scenario.
 * @param a - The condition.
 * @returns `true` when it does.
 */
function readsSystem(s: Scenario, a: ConditionAtom): boolean {
  if ("console" in a) return true;
  if ("field" in a) return isAttribute(s, a.field);
  if ("filled" in a) return a.filled.some((f) => isAttribute(s, f));
  if ("empty" in a) return a.empty.some((f) => isAttribute(s, f));
  return false;
}

/**
 * The goal checks that read the system — its attributes or the mode of a console (card 17.14, «Цель проверяет
 * атрибуты»).
 *
 * @param s - The scenario.
 * @returns The index and the name of each.
 */
export function systemChecks(s: Scenario): { index: number; title: string }[] {
  return (s.goal?.checks ?? []).flatMap((ch, index) => (atomsOf(ch.when).atoms.some((a) => readsSystem(s, a)) ? [{ index, title: goalCheckName(s, ch, index) }] : []));
}

/**
 * The caption under the graph in the route layer.
 *
 * @param title - The route.
 * @param n - Its milestones on the console.
 * @returns The caption.
 */
export function routeCaption(title: string, n: number): string {
  const ms = n === 0 ? "вех на графе нет — кликните переход или команду" : n === 1 ? "веха 1" : `вехи 1–${n} по порядку`;
  return `Слой маршрута «${title}» · ${ms} · остальное приглушено`;
}
