/**
 * @module features/sim-replay/replay-driver
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 6; П6-9): the run of a replay at a moment.
 *
 * The participant's own player (`shared/sim/player`) is mounted in its replay view — no bar, no input, the host's
 * clock — and the protocol is fed to its run event by event (`shared/sim/replay.applyProtocolInput`), the delayed
 * reactions the participant waited for fired on the way (`tick`). So the scene, its state, the menus, the hint and
 * the values in the fields are drawn by the same code that drew them for the participant. A step forward feeds what
 * lies between; a step back mounts the player again and feeds from the start: the run cannot be wound back.
 *
 * After the end only what the engine itself derives follows in a protocol; it is skipped, as the server's replay
 * skips it.
 */
import type { FieldValue, SimEvent, SimResult } from "@shared/sim/contract";
import { isJudgedResult } from "@shared/sim/goal";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import { applyProtocolInput } from "@shared/sim/replay";
import type { ScenarioInput } from "@shared/sim/upgrade";
import { playable } from "@shared/sim/variant";

/** Options of {@link createReplayDriver}. */
export interface ReplayDriverOptions {
  /** The scenario at the version the run was played on. */
  scenario: ScenarioInput;
  /** The stored answer of the run: its device and protocol. */
  answer: SimResult;
  /** The scale of the frame now: the whole scene in the area, or its own size. */
  zoom: () => "fit" | "actual";
  /** A player was mounted (the first time and after a step back): the host's layer moved. */
  onMount?: (player: MountedPlayer) => void;
  /** URL of a media or font file; stored scenarios carry media-library addresses. */
  mediaUrl?: (file: string) => string;
  /** The scene the run started from, when not the scenario's start. */
  startScene?: string;
}

/** The run of a replay, driven to a moment. */
export interface ReplayDriver {
  /** Bring the run to the moment, ms since its start. */
  seek(t: number): void;
  /** Fit the scene again: the area or the zoom changed. */
  refit(): void;
  /** The player mounted now. */
  player(): MountedPlayer | null;
  destroy(): void;
}

/**
 * The driver of a replay.
 *
 * @param root The container of the player.
 * @param options The scenario, the run and the zoom.
 * @returns The driver.
 */
export function createReplayDriver(root: HTMLElement, options: ReplayDriverOptions): ReplayDriver {
  const events: readonly SimEvent[] = Array.isArray(options.answer.events) ? options.answer.events : [];
  const device = typeof options.answer.device === "string" ? options.answer.device : undefined;
  let fieldKind = new Map<string, string>();
  try {
    fieldKind = new Map(playable(options.scenario, device).fields.map((f) => [f.id, f.kind]));
  } catch {
    // The player shows its own window for a scenario it cannot read.
  }
  const valueOf = (field: string, text: string): FieldValue => (fieldKind.get(field) === "check" ? text === "true" : text);
  const judged = isJudgedResult(options.answer);

  let clock = 0;
  let index = 0;
  let mounted: MountedPlayer | null = null;

  function mount(): void {
    mounted?.destroy();
    clock = 0;
    index = 0;
    mounted = mountPlayer(root, {
      scenario: options.scenario,
      device,
      mediaUrl: options.mediaUrl ?? ((file) => file),
      judged,
      ...(options.startScene ? { startScene: options.startScene } : {}),
      view: { now: () => clock, zoom: options.zoom },
    });
    options.onMount?.(mounted);
  }

  /** Fire the reactions due up to the moment; whether any fired. */
  function tickTo(t: number): boolean {
    const run = mounted?.run;
    if (!run) return false;
    let fired = false;
    for (let due = run.nextDue(); !run.done() && due !== null && due <= t; due = run.nextDue()) {
      clock = Math.max(clock, due);
      if (run.tick()) fired = true;
    }
    return fired;
  }

  return {
    seek(t) {
      const target = Math.max(0, t);
      let changed = false;
      if (!mounted || target < clock) {
        mount();
        changed = true;
      }
      const run = mounted?.run;
      if (!run) return;
      while (index < events.length && events[index].t <= target) {
        const event = events[index];
        index += 1;
        if (tickTo(event.t)) changed = true;
        clock = Math.max(clock, event.t);
        if (run.done()) continue;
        applyProtocolInput(run, event, valueOf);
        changed = true;
      }
      if (tickTo(target)) changed = true;
      clock = Math.max(clock, target);
      if (changed) mounted?.redraw?.();
    },
    refit() {
      mounted?.redraw?.();
    },
    player: () => mounted,
    destroy() {
      mounted?.destroy();
      mounted = null;
    },
  };
}
