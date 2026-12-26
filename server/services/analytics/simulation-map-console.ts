/**
 * @module server/services/analytics/simulation-map-console
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 4, П6-20; wireframe state 2.9 `sim-map-console`): the console
 * of a scene on the «Ввод» layer of the map. Input into a console does not lie on the map, so it is summed into two
 * tables:
 *
 *   - «Команды» — a row per command of the console's dictionary that the runs sent: its template (the words of the
 *     command, a value that differs between runs in angle brackets), the share of runs, the median time from the first
 *     key to Enter (by the trace), the share of runs with a parse error on the command and the share of them that sent it
 *     right later. A command whose every run stayed idle is «к цели не ведёт» — only where steps are judged: the
 *     engine calls a step progress by the routes, and a scenario without routes marks every command idle.
 *   - «Порядок команд» — the order of commands a run sent, a repeat in a row folded, as «Потоки» (П6-5): ten orders, the
 *     rest one «Другие порядки» row.
 *
 * The rows come from the console protocol (stages К1, К2); a line no command matched stays in «Типичные ошибки». The
 * answers to prompts (`answer`) are never read: a secret prompt is not shown anywhere (П6-11).
 */
import type { ConsoleCommand, ConsoleDef, SimEvent } from "@shared/sim/contract";
import { normalizeUnparsed } from "@shared/sim/console/parse";
import type { ReadTrace } from "@shared/sim/trace-read";

/** How many orders «Порядок команд» shows before «Другие порядки». */
export const ORDERS_MAX = 10;

/** A row of «Команды». */
export interface ConsoleCommandRow {
  /** The command's address in the dictionary: `<command>/<subcommand>`. */
  address: string;
  template: string;
  runs: number;
  /** Median ms from the first key to Enter by the trace; `null` — no trace. */
  typingMs: number | null;
  /** Runs with a parse error on the command. */
  errorRuns: number;
  /** Of them, runs that sent the command right later. */
  fixedRuns: number;
  /** The most frequent wrong line of the command, normalized; `null` — none. */
  topError: string | null;
  /** Every run that sent it stayed idle. */
  idle: boolean;
}

/** «Порядок команд». */
export interface ConsoleOrders {
  runs: number;
  orders: Array<{ steps: Array<{ title: string; repeat: number }>; runs: number }>;
  others: { orders: number; runs: number; maxShare: number } | null;
}

/** A console of a scene. */
export interface ConsoleView {
  id: string;
  title: string;
  /** The place on the scene. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Runs that sent at least one line into it. */
  runs: number;
  commands: ConsoleCommandRow[];
  orders: ConsoleOrders;
}

/** A run as the console tables read it: its protocol and its trace. */
export interface ConsoleRun {
  events: readonly SimEvent[];
  trace: ReadTrace | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = (sorted.length - 1) / 2;
  return (sorted[Math.floor(mid)] + sorted[Math.ceil(mid)]) / 2;
}

/**
 * The template of a command from its sent lines: the normalized words, a word that differs between the lines in angle
 * brackets — `<значение>` after a flag, the argument's title otherwise.
 *
 * @param def The console.
 * @param address The command's address.
 * @param lines The normalized lines sent.
 */
function templateOf(def: ConsoleDef, address: string, lines: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? address;
  const words = top.split(" ");
  const same = lines.map((l) => l.split(" ")).filter((w) => w.length === words.length);
  const path = address.split("/");
  let cmd: ConsoleCommand | undefined;
  for (const [i, id] of path.entries()) cmd = i === 0 ? def.commands?.find((c) => c.id === id) : cmd?.sub?.find((c) => c.id === id);
  let positional = 0;
  return words.map((word, i) => {
    if (i < path.length) return word;
    const previous = words[i - 1] ?? "";
    const isValue = previous.startsWith("-") && !word.startsWith("-");
    const differs = same.some((w) => w[i] !== word);
    if (!isValue && !word.startsWith("-")) positional += 1;
    if (!differs) return word;
    if (isValue) return "<значение>";
    const arg = cmd?.args?.[positional - 1];
    return `<${arg?.title?.replace(/^<|>$/g, "") ?? arg?.id ?? "значение"}>`;
  }).join(" ");
}

/**
 * The console tables of a scene.
 *
 * @param def The console.
 * @param place Where it sits on the scene.
 * @param scene The scene id.
 * @param runs The runs with a protocol that were on the scene.
 * @param titleOf The title of a command by its address.
 * @param judged Whether the device has routes, so that an idle step means «к цели не ведёт».
 */
export function consoleView(
  def: ConsoleDef,
  place: { x: number; y: number; w: number; h: number },
  scene: string,
  runs: readonly ConsoleRun[],
  titleOf: (address: string) => string,
  judged = true,
): ConsoleView {
  const rows = new Map<string, { runs: Set<number>; lines: string[]; typing: number[]; errorRuns: Set<number>; fixed: Set<number>; errors: Map<string, number>; progress: boolean }>();
  const rowOf = (address: string) => {
    const row = rows.get(address) ?? { runs: new Set<number>(), lines: [], typing: [], errorRuns: new Set<number>(), fixed: new Set<number>(), errors: new Map<string, number>(), progress: false };
    rows.set(address, row);
    return row;
  };
  const orderGroups = new Map<string, { steps: Array<{ title: string; repeat: number }>; runs: number }>();
  let consoleRuns = 0;

  runs.forEach((run, index) => {
    const commands = run.events.filter((e): e is Extract<SimEvent, { type: "command" }> => e.type === "command" && e.scene === scene && e.console === def.id);
    if (commands.length === 0) return;
    consoleRuns += 1;
    // Keys of the trace typed on this scene: the first key after the previous line starts the typing of the next.
    const keys = (run.trace?.events ?? []).filter((e) => e.kind === "keydown" && e.scene === scene).map((e) => e.t);
    let since = -Infinity;
    const order: Array<{ title: string; repeat: number }> = [];
    for (const e of commands) {
      const firstKey = keys.find((t) => t > since && t <= e.t);
      since = e.t;
      if (e.command === undefined) continue;
      const row = rowOf(e.command);
      if (e.error) {
        row.errorRuns.add(index);
        const line = normalizeUnparsed(def, e.line);
        row.errors.set(line, (row.errors.get(line) ?? 0) + 1);
        continue;
      }
      row.runs.add(index);
      row.lines.push(normalizeUnparsed(def, e.line));
      if (row.errorRuns.has(index)) row.fixed.add(index);
      if (e.step === "progress") row.progress = true;
      if (firstKey !== undefined && run.trace) row.typing.push(e.t - firstKey);
      const title = titleOf(e.command);
      const last = order[order.length - 1];
      if (last && last.title === title) last.repeat += 1;
      else order.push({ title, repeat: 1 });
    }
    if (order.length === 0) return;
    const key = order.map((s) => `${s.title}×${s.repeat}`).join("\u0001");
    const group = orderGroups.get(key) ?? { steps: order, runs: 0 };
    group.runs += 1;
    orderGroups.set(key, group);
  });

  const sortedOrders = [...orderGroups.values()].sort((a, b) => b.runs - a.runs);
  const ordered = sortedOrders.reduce((sum, g) => sum + g.runs, 0);
  const rest = sortedOrders.slice(ORDERS_MAX);
  return {
    id: def.id,
    title: def.title ?? def.id,
    ...place,
    runs: consoleRuns,
    commands: [...rows.entries()]
      .map(([address, row]) => ({
        address,
        template: templateOf(def, address, row.lines.length > 0 ? row.lines : [...row.errors.keys()]),
        runs: new Set([...row.runs, ...row.errorRuns]).size,
        typingMs: median(row.typing),
        errorRuns: row.errorRuns.size,
        fixedRuns: row.fixed.size,
        topError: [...row.errors.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
        idle: judged && row.runs.size > 0 && !row.progress,
      }))
      .sort((a, b) => b.runs - a.runs),
    orders: {
      runs: ordered,
      orders: sortedOrders.slice(0, ORDERS_MAX),
      others: rest.length > 0
        ? { orders: rest.length, runs: rest.reduce((sum, g) => sum + g.runs, 0), maxShare: ordered > 0 ? rest[0].runs / ordered : 0 }
        : null,
    },
  };
}
