/**
 * @module tests/sim-host-parity/player-double
 * @description «Сценарий в ИС», техдолг №4: двойник плеера сценария — ОДИН для веба и пакета
 * (записка `docs/handoff/HANDOFF-2026-10-08-sim-host-parity.md`, 9.5).
 *
 * Плеер у хостов общий (`shared/sim/player`), его поведение — не предмет паритета. Предмет — что
 * хост делает с результатом прогона. Поэтому двойник:
 *
 * - записывает, С ЧЕМ хост его смонтировал (уровень L5: ограничение времени сценария, подпись
 *   кнопки, показ подробностей, подпись над заданием, заглушка узкого окна и её кнопки);
 * - по команде теста отдаёт результат так же, как настоящий плеер: `onFinish` при конце прогона,
 *   `onClose` — когда участник закрыл окно результата.
 *
 * Результат команды строит настоящий движок (`tests/helpers/sim-runs.ts`): `/finish` веба
 * переигрывает протокол, и самодельный объект оценился бы иначе, чем передан.
 *
 * Шаг П4: результат, как у настоящего плеера (`gradedResult` в `shared/sim/player.ts`), оценивается
 * тем, с чем хост смонтировал плеер, — разрешённой оценкой и запечённым оптимумом. Без этого пакет
 * получил бы прогон без осей и оценил бы его иначе, чем веб, где оси считает сервер.
 *
 * Шаг П4б: прогон, как у настоящего плеера, судится по решению теста из той же оценки — `runOptions`
 * отдаёт, судит ли прогон цель и с какими переопределениями проверок, а движок строит результат с ними.
 */
import type { SimResult } from "@shared/sim/contract";
import { gradeSimRun, judgesRun, type BakedOptimum, type SimScoringInput } from "@shared/sim/grade";
import { scenarioHasGoal, type SimCheckOverrides } from "@shared/sim/goal";

/** How a host mounted the player — level L5 of the snapshot. */
export interface PlayerMount {
  limitSeconds: number | null;
  closeLabel: string | null;
  showDetails: boolean | null;
  caption: string | null;
  /** The narrow-window stub (PLAN_sim_narrow_screen.md): 
ull — no check; else its second line, or 
ull. */
  narrow: { subtitle: string | null; skip: boolean; back: boolean } | null;
}

interface Mounted {
  options: {
    scenario?: { settings?: { limitSeconds?: number }; goal?: { checks?: unknown[] } };
    judged?: boolean;
    scoring?: SimScoringInput | null;
    optimum?: BakedOptimum | null;
    onFinish?: (r: SimResult) => void;
    onClose?: (r: SimResult) => void;
    showDetails?: boolean;
    closeLabel?: string;
    caption?: string;
    narrowScreen?: { subtitle?: string; onSkip?: () => void; onBack?: () => void };
  };
  destroyed: boolean;
}

export class PlayerDouble {
  /** Every mount, in order — a host that mounts twice for one run is itself a finding. */
  readonly mounts: PlayerMount[] = [];
  private current: Mounted | null = null;

  /** Stands in for `mountPlayer(host, options)`; bound, so it can be handed out as a function. */
  readonly mount = (_host: unknown, options: Mounted["options"]) => {
    const m: Mounted = { options, destroyed: false };
    this.current = m;
    this.mounts.push({
      limitSeconds: options.scenario?.settings?.limitSeconds ?? null,
      closeLabel: options.closeLabel ?? null,
      showDetails: typeof options.showDetails === "boolean" ? options.showDetails : null,
      caption: options.caption ?? null,
      narrow: options.narrowScreen
        ? {
            subtitle: options.narrowScreen.subtitle ?? null,
            skip: typeof options.narrowScreen.onSkip === "function",
            back: typeof options.narrowScreen.onBack === "function",
          }
        : null,
    });
    return {
      run: null as never,
      destroy: () => {
        m.destroyed = true;
        if (this.current === m) this.current = null;
      },
    };
  };

  /** The host's window is gone (a reload): whatever was mounted in it is gone too. */
  reset(): void {
    this.current = null;
  }

  /** Whether a run is mounted and waiting for the test's command. */
  get active(): boolean {
    return this.current !== null && !this.current.destroyed;
  }

  /**
   * How the real player would run the mounted scenario (step П4б): whether the goal is judged — the host's own
   * `judged`, else the test's decision in `scoring`, and never without a goal — and the overrides of the checks.
   */
  runOptions(): { judged: boolean; checks?: SimCheckOverrides } {
    if (!this.current) throw new Error("player double: nothing mounted");
    const { scenario, scoring, judged } = this.current.options;
    const hasGoal = !!scenario && scenarioHasGoal(scenario as Parameters<typeof scenarioHasGoal>[0]);
    const decided = (judged ?? judgesRun({ hasGoal }, scoring ?? null)) && hasGoal;
    const checks = scoring?.checks;
    return { judged: decided, ...(checks ? { checks } : {}) };
  }

  /** The run ends with `result` (the player's `onFinish`); the result dialog stays open. */
  finish(result: SimResult): void {
    if (!this.current) throw new Error("player double: nothing mounted");
    this.current.options.onFinish?.(this.graded(this.current, result));
  }

  /** The participant closes the result dialog (the player's `onClose`). */
  close(result: SimResult): void {
    if (!this.current) throw new Error("player double: nothing mounted");
    this.current.options.onClose?.(this.graded(this.current, result));
  }

  /** The real player's grading at the run's end, by the same rule. */
  private graded(m: Mounted, result: SimResult): SimResult {
    const { scoring, optimum, scenario } = m.options;
    if (scoring === undefined || !scenario) return result;
    if (scoring?.model !== "axes" && !optimum) return result;
    return gradeSimRun(scenario as Parameters<typeof gradeSimRun>[0], result, scoring, optimum);
  }
}
