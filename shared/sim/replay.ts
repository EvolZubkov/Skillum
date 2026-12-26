/**
 * @module shared/sim/replay
 *
 * Re-derive a run result from its protocol.
 *
 * On the web the player runs in the participant's browser and posts its result. A posted
 * `"outcome": "success"` costs one request to forge, while every other question type is graded
 * against a key the browser never sees. So the server does not trust the posted outcome: it
 * replays the protocol (`events`) through the same engine on the stored scenario and grades the
 * result THAT produces. A forged outcome without a protocol leading to it grades as nothing.
 *
 * What the protocol records is enough to replay: actions and refusals by id and the way they were
 * done (pointer or keyboard), menu items by menu and id, misses by coordinates, committed values
 * and how they were entered (typed, pasted, by key), focus steps with where focus went, menu levels
 * opened and closed, a hint closed by the participant, «Я закончил», exit and timeout (stage Э6:
 * without focus steps and menu levels neither the cost nor the route could be restored); since stage
 * К1 the lines sent to consoles, answers to prompts (a secret one by its branch only) and console keys.
 * The mode, branch and error of a line are not inputs: the engine parses the line again in the mode the
 * replayed run is in. Entering
 * scenes, operations, hints and goals are not inputs — the engine derives them itself.
 *
 * Time. The protocol's timestamps are the run's clock: each input happens at its own `t`, and
 * delayed reactions (`delayMs`) fire at the same moments as in the live run — the engine fires
 * what is due at the start of every call. After the last input the replay lets the clock run on
 * to the end of the run (`durationMs`), so a delayed «Провал» the participant waited for happens
 * here too.
 *
 * The device played is the result's `device`; a result that names a device the scenario has not
 * is not a result of this scenario.
 *
 * Judging (step П4б). Whether the run judged its goal and with which overrides of the checks is the
 * test's, not an input of the protocol: the caller passes them, as the live host did. Without them
 * the replay reads `judged` from the posted result — or from its outcome, as an older result had no
 * field — so a stored result replays as it was played.
 *
 * Pure and framework-free.
 */
import { createRun, type SimCheckOverrides, type SimRun } from "./engine";
import { isJudgedResult } from "./goal";
import type { FieldValue, SimEvent, SimResult } from "./contract";
import type { RouteProgress } from "./routes";
import type { ScenarioInput } from "./upgrade";
import { playable, type PlayableScenario } from "./variant";

/** What a replay produced. */
export interface ReplayVerdict {
  /** The result the engine derived from the protocol — the one to grade. */
  result: SimResult;
  /**
   * The protocol replayed cleanly and leads to what was posted (same outcome and counts). `false`
   * means the posted result is not what its own protocol produces: tampered or from another
   * scenario.
   */
  consistent: boolean;
  /** The declared routes with their progress at the end of the replayed run. */
  routes: RouteProgress[];
}

/** A miss as the participant saw it: where, and which layers of the scene were open then. */
export interface ObservedMiss {
  scene: string;
  x: number;
  y: number;
  /** Elements of the scene visible at the moment of the miss, in scene order. */
  visible: string[];
  /** Positions of the visible scrolling elements at the moment of the miss, by element id (step 10). */
  scroll?: Record<string, number>;
}

/** Optional observers of a replay — the analytics reads the screen state at each miss. */
export interface ReplayObserver {
  onMiss?: (miss: ObservedMiss) => void;
  /**
   * A reaction wrote a field or attribute while the event at `index` of the protocol was replayed (a delayed
   * reaction counts toward the input it fired before, or toward the last one at the end of the run); `before` — the
   * value it replaced, `undefined` when the field had none.
   */
  onWrite?: (index: number, field: string, value: FieldValue, before: FieldValue | undefined) => void;
  /** The author's test run «from the selected scene»: the scene the replayed run enters first. */
  startScene?: string;
  /**
   * Step П4б (П4б-5): does the replayed run judge the goal — the test's decision. Absent — read from
   * the posted result (`isJudgedResult`): its `judged`, or, in an older result, its outcome.
   */
  judged?: boolean;
  /** Step П4б (П4б-8): the test's overrides of the goal checks the live run was judged with. */
  checks?: SimCheckOverrides | null;
}

/**
 * Feed one event of a protocol to a run, as the live player fed the input it records (step П6: the replay view drives
 * the player's run with it too, so the view and grading cannot read a protocol differently). The run's clock is the
 * caller's: set it to the event's `t` first. What the engine derives itself (entering a scene, hints, goals, operations,
 * copies) is taken as given.
 *
 * @param run The run being replayed.
 * @param event The event.
 * @param valueOf A committed value as the protocol wrote it, back in the field's own type.
 * @returns Whether the run took the event as the protocol says.
 */
export function applyProtocolInput(run: SimRun, event: SimEvent, valueOf: (field: string, text: string) => FieldValue): boolean {
  switch (event.type) {
    case "action":
    case "blocked": {
      const via = event.via === "keyboard" ? "keyboard" : "pointer";
      const reaction = event.menu !== undefined ? run.chooseItem(event.menu, event.id, via) : run.trigger(event.id, via);
      const expected = event.type === "blocked" ? "blocked" : null;
      return !!reaction && (expected === "blocked") === (reaction.kind === "blocked");
    }
    case "miss":
      run.missAt(event.x, event.y);
      break;
    case "value": {
      const via = event.via === "paste" || event.via === "key" ? event.via : "type";
      const reaction = run.commitField(event.field, valueOf(event.field, String(event.value)), via);
      return reaction.kind !== "none";
    }
    case "focus":
      return !!run.focusStep(event.key, event.target ?? null);
    case "menu": {
      const via = event.via === "keyboard" ? "keyboard" : "pointer";
      const reaction = event.open ? run.openMenu(event.menu, event.item, via, event.on) : run.closeMenu(event.menu, via);
      return !!reaction;
    }
    case "hintclose":
      return run.closeHint().kind === "hintclose";
    case "command":
      // A line sent while a prompt was open would be its answer, not a command.
      return run.consoleView(event.console)?.asking === false && !!run.sendLine(event.console, event.line);
    case "answer": {
      const view = run.consoleView(event.console);
      if (!view?.asking) return false;
      const reaction = event.cancelled ? run.consoleKey(event.console, "Ctrl+C")
        : event.line === undefined ? run.answerBranch(event.console, typeof event.branch === "number" ? event.branch : -1)
          : view.secret ? null : run.sendLine(event.console, event.line);
      return !!reaction;
    }
    case "consolekey":
      // Ctrl+C at an open prompt is written as a cancelled answer.
      return !(event.key === "Ctrl+C" && run.consoleView(event.console)?.asking !== false) && !!run.consoleKey(event.console, event.key);
    case "scroll":
      return !!run.scrollSeries(event.element, event.to, event.length, event.via);
    case "declare":
      run.declare();
      break;
    case "exit":
      run.exit();
      break;
    case "timeout":
      run.timeout();
      break;
    // Derived by the engine itself, or with no bearing on the grade.
    case "enter":
    case "hint":
    case "goal":
    case "op":
    case "copy":
      break;
    default:
      return false;
  }
  return true;
}

/**
 * Replay a posted run against the stored scenario.
 *
 * @param scenario The scenario of the question, as stored.
 * @param posted The result the browser posted (anything — it is not trusted).
 * @param observe Optional observers: the analytics needs the open layers at each miss, which only
 *   the engine knows — the protocol records the click, not the screen.
 */
export function replayRun(scenario: ScenarioInput | PlayableScenario, posted: unknown, observe?: ReplayObserver): ReplayVerdict {
  let clock = 0;
  const claimed = posted as Partial<SimResult> | null;
  let consistent = true;
  // The posted device decides which device is replayed; none named — the first one.
  let play: PlayableScenario;
  try {
    play = playable(scenario, typeof claimed?.device === "string" ? claimed.device : undefined);
  } catch {
    play = playable(scenario);
    consistent = false;
  }
  let at = 0;
  const onWrite = observe?.onWrite;
  const judged = typeof observe?.judged === "boolean"
    ? observe.judged
    : claimed && typeof claimed.outcome === "string" ? isJudgedResult(claimed as SimResult) : true;
  const run = createRun(play, {
    now: () => clock,
    judged,
    ...(observe?.checks ? { checks: observe.checks } : {}),
    ...(observe?.startScene !== undefined ? { startScene: observe.startScene } : {}),
    ...(onWrite ? { onWrite: (field: string, value: FieldValue, before: FieldValue | undefined) => onWrite(at, field, value, before) } : {}),
  });
  const events: SimEvent[] = Array.isArray(claimed?.events) ? (claimed!.events as SimEvent[]) : [];
  const fieldKind = new Map(play.fields.map((f) => [f.id, f.kind]));
  /** A value as the protocol wrote it, back in the field's own type. */
  const valueOf = (field: string, text: string): FieldValue => (fieldKind.get(field) === "check" ? text === "true" : text);

  for (const [index, event] of events.entries()) {
    at = index;
    if (!event || typeof event !== "object" || typeof (event as { t?: unknown }).t !== "number") {
      consistent = false;
      break;
    }
    if (run.done()) {
      // After the end only what the engine itself derives may follow (the operation the ending
      // action marked, entering the goal scene, the goal); an INPUT after the end was never possible.
      if (event.type === "enter" || event.type === "goal" || event.type === "hint" || event.type === "op") continue;
      consistent = false;
      break;
    }
    clock = Math.max(clock, event.t);
    if (event.type === "miss" && observe?.onMiss) {
      const scene = run.scene();
      const scrolled = (scene.elements ?? []).filter((el) => el.scroll !== undefined && run.isVisible(el.id));
      observe.onMiss({
        scene: scene.id,
        x: event.x,
        y: event.y,
        visible: (scene.elements ?? []).filter((el) => run.isVisible(el.id)).map((el) => el.id),
        ...(scrolled.length ? { scroll: Object.fromEntries(scrolled.map((el) => [el.id, run.scrollPos(el.id)])) } : {}),
      });
    }
    if (!applyProtocolInput(run, event, valueOf)) consistent = false;
    if (!consistent) break;
  }

  // The clock runs on to the end of the run: delayed reactions the participant waited for happen.
  const end = typeof claimed?.durationMs === "number" && Number.isFinite(claimed.durationMs) ? claimed.durationMs : Infinity;
  for (let due = run.nextDue(); consistent && !run.done() && due !== null && due <= end; due = run.nextDue()) {
    clock = Math.max(clock, due);
    run.tick();
  }
  // A run the protocol leaves unfinished ended without a goal: the participant left.
  if (!run.done()) {
    if (Number.isFinite(end)) clock = Math.max(clock, end);
    run.exit();
  }
  const result = run.result();
  if (consistent && claimed) {
    const sameCounts = JSON.stringify(result.counts) === JSON.stringify(claimed.counts ?? null);
    consistent = result.outcome === claimed.outcome && sameCounts;
  }
  // The start time is the one fact a protocol cannot carry; keep the posted one when present.
  if (typeof claimed?.startedAt === "string") result.startedAt = claimed.startedAt;
  return { result, consistent, routes: run.routes() };
}
