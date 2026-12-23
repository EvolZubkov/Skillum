/**
 * @module shared/sim/run-protocol
 *
 * The protocol of one run of a «Сценарий в ИС» as a host shows it: the rows in the words of
 * `shared/sim/protocol-rows`, the context-menu rows of `shared/sim/context-rows` and the attribute writes
 * after the lines that made them, plus the tallies the heading of a protocol names. Two hosts read it: the
 * author's test run in the scenario editor and the debug player of a test (PRD-18), where the package hands
 * over the events of its run. One assembly keeps the two protocols word for word the same.
 *
 * Pure and framework-free: the SCORM package gets it through the `TBTemplate` bundle.
 */
import type { SimEvent } from "./contract";
import { withContextRows, type RunRow } from "./context-rows";
import { attributeWrites, protocolRows, withWriteRows } from "./protocol-rows";
import type { ScenarioInput } from "./upgrade";
import { playable, type PlayableScenario } from "./variant";

/**
 * Events that count as actions in the heading «действий N»: accepted, refused and value commits, and the lines a
 * console takes — a command and an answer to its question, not a cancelled one (stage К2, task 12). The keys of a
 * console (Tab, Ctrl+C, the arrows) are not actions, as the opening of a menu is not. A series of scrolling is one action
 * (step 10, v2-design.md, subsection 1.4).
 */
const ACTION_TYPES = new Set<SimEvent["type"]>(["action", "blocked", "value", "command", "answer", "scroll"]);

/**
 * Whether an event counts in «действий N».
 *
 * @param e - The event.
 * @returns `true` for an action of the participant.
 */
export function isRunAction(e: SimEvent): boolean {
  return ACTION_TYPES.has(e.type) && !(e.type === "answer" && e.cancelled);
}

/** The protocol of a run with its tallies. */
export interface RunProtocol {
  /** The rows, one per event plus the attribute writes. */
  rows: RunRow[];
  /** Actions of the participant ({@link isRunAction}). */
  actions: number;
  /** Clicks past every zone. */
  misses: number;
  /** Hints taken. */
  hints: number;
}

/**
 * The protocol rows of a run with the context-menu rows and the attribute writes.
 *
 * @param events - The events of the run.
 * @param view - The played device view.
 * @param startScene - The scene the run started from, when not the scenario's start.
 * @returns The rows.
 */
export function runRows(events: readonly SimEvent[], view: PlayableScenario, startScene?: string): RunRow[] {
  const base = withContextRows(events, protocolRows(events, view), view);
  return withWriteRows<RunRow>(base, attributeWrites(events, view, startScene), view);
}

/**
 * The protocol of a run of a scenario, for a host that holds the scenario document and the events.
 *
 * @param scenario - The scenario of the question, or a device view.
 * @param events - The events of the run.
 * @param device - The device played (`SimResult.device`); absent — the first one.
 * @returns The protocol.
 * @throws ScenarioReadError when the scenario cannot be played on that device.
 */
export function runProtocol(scenario: ScenarioInput | PlayableScenario, events: readonly SimEvent[], device?: string): RunProtocol {
  const view = playable(scenario, device);
  return {
    rows: runRows(events, view),
    actions: events.filter(isRunAction).length,
    misses: events.filter((e) => e.type === "miss").length,
    hints: events.filter((e) => e.type === "hint").length,
  };
}
