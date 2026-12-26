/**
 * @module tests/sim-package-narrow
 * @description «Сценарий в ИС» в пакете: с чем `simulation.js` монтирует плеер ради заглушки узкого окна
 * (PLAN_sim_narrow_screen.md, задача 4; Н-6 — Н-10, Н-14). В разделе — «Вопрос N из M», штатный пропуск
 * `skipQuestion`, если тест его разрешает и вопрос не зафиксирован, иначе «Вернуться к вопросу» к обложке; в тесте
 * «Сценарий» — без кнопок. Исполняется ИСХОДНЫЙ `simulation.js`, плеер подменён записывающим двойником.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderSimRulesDialog, simRules } from "@shared/sim/cover";
import { exampleFull } from "./helpers/sim-example";

const simulationSrc = readFileSync(resolve(process.cwd(), "server/scorm/template/app/render/simulation.js"), "utf8");

interface Narrow { subtitle?: string; onSkip?: () => void; onBack?: () => void }

interface Env {
  run: { openRules(fq: unknown): void; render(fq: unknown): void };
  narrow: () => Narrow | undefined;
  skipQuestion: ReturnType<typeof vi.fn>;
  redraw: ReturnType<typeof vi.fn>;
}

/** `TBSimRun` из исходного файла с минимальным окружением пакета и двойником плеера. */
function load(testData: Record<string, unknown>, status: Record<string, string> = {}): Env {
  let options: { narrowScreen?: Narrow } | null = null;
  const skipQuestion = vi.fn();
  const redraw = vi.fn();
  const tb = {
    renderSimRulesDialog,
    simRules,
    mountPlayer: (_host: unknown, o: { narrowScreen?: Narrow }) => {
      options = o;
      return { run: null, destroy: () => undefined };
    },
  };
  const state = { answers: {}, questionStatuses: status, flatQuestions: [{}, {}, {}, {}, {}], currentIndex: 1 };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function("TEST_DATA", "state", "TBTemplate", "skipQuestion", "render", `${simulationSrc}\nreturn TBSimRun;`)(
    testData, state, tb, skipQuestion, redraw,
  );
  return { run, narrow: () => options?.narrowScreen, skipQuestion, redraw };
}

const fq = { question: { id: "q2", data: { scenario: exampleFull() } }, topicId: "t1" };

/** «Пройти» → окно правил → «Старт»: плеер раздела. */
function startInSection(env: Env): void {
  env.run.openRules(fq);
  document.querySelector<HTMLElement>("[data-action=sim-start]")!.click();
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("заглушка узкого окна в пакете", () => {
  it("раздел, пропуск разрешён: «Вопрос 2 из 5», пропуск — штатный skipQuestion, слой плеера снят", () => {
    const env = load({ mode: "standard", allowReturnToUnanswered: true });
    startInSection(env);
    expect(env.narrow()?.subtitle).toBe("Вопрос 2 из 5");
    expect(typeof env.narrow()?.onSkip).toBe("function");
    env.narrow()!.onSkip!();
    expect(env.skipQuestion).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-testid=scenario-player]")).toBeNull();
  });

  it("раздел, строгий тест: пропуска нет, «Вернуться к вопросу» перерисовывает экран вопроса", () => {
    const env = load({ mode: "standard", allowReturnToUnanswered: false });
    startInSection(env);
    expect(env.narrow()?.onSkip).toBeUndefined();
    env.narrow()!.onBack!();
    expect(env.redraw).toHaveBeenCalledTimes(1);
    expect(env.skipQuestion).not.toHaveBeenCalled();
    expect(document.querySelector("[data-testid=scenario-player]")).toBeNull();
  });

  it("раздел, вопрос уже зафиксирован: пропуска нет, возврат есть", () => {
    const env = load({ mode: "standard", allowReturnToUnanswered: true }, { q2: "answered" });
    startInSection(env);
    expect(env.narrow()?.onSkip).toBeUndefined();
    expect(typeof env.narrow()?.onBack).toBe("function");
  });

  it("тест «Сценарий»: заглушка без подписи и без кнопок", () => {
    const env = load({ mode: "scenario", allowReturnToUnanswered: true });
    env.run.render(fq);
    expect(env.narrow()).toEqual({});
  });
});
