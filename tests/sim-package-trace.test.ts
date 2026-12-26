/**
 * @module tests/sim-package-trace
 * @description Steps П2 and П5 (PLAN_sim_trace.md, task 6), the package host: `simulation.js` mounts the player
 * with `trace` and prints the recording line in the rules window only when the package has telemetry (the full
 * profile). Without telemetry — the compact profile and the debug run, whose package is built with telemetry
 * off — there is no `trace` and no line. The SOURCE `simulation.js` runs, the player is a recording double. Step П6:
 * once the debug player calls `collectTrace`, a package without telemetry keeps the chunks in the window's memory.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderSimRulesDialog, simRules, SIM_RECORDED_LINE } from "@shared/sim/cover";
import { exampleFull } from "./helpers/sim-example";

const simulationSrc = readFileSync(resolve(process.cwd(), "server/scorm/template/app/render/simulation.js"), "utf8");

interface TraceOption { send(chunk: unknown): void; rulesShown?: boolean }

/** `TBSimRun` from the source file with a minimal package environment, a player double and a telemetry stub. */
function load(enabled: boolean) {
  let options: { trace?: TraceOption | null } | null = null;
  const telemetry = { isEnabled: () => enabled, simTrace: vi.fn(() => enabled) };
  const tb = {
    renderSimRulesDialog,
    simRules,
    mountPlayer: (_host: unknown, o: { trace?: TraceOption | null }) => {
      options = o;
      return { run: null, destroy: () => undefined };
    },
  };
  const state = { answers: {}, questionStatuses: {}, flatQuestions: [{}, {}], currentIndex: 0 };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function("TEST_DATA", "state", "TBTemplate", "Telemetry", `${simulationSrc}\nreturn TBSimRun;`)(
    { mode: "standard" }, state, tb, telemetry,
  );
  return { run, trace: () => options?.trace ?? null, telemetry };
}

const fq = { question: { id: "q2", data: { scenario: exampleFull() } }, topicId: "t1" };

afterEach(() => {
  document.body.innerHTML = "";
});

describe("след прогона в пакете", () => {
  it("с телеметрией: строка о записи в окне правил, куски уходят телеметрией с вопросом", () => {
    const env = load(true);
    env.run.openRules(fq);
    expect(document.body.textContent).toContain(SIM_RECORDED_LINE);
    document.querySelector<HTMLElement>("[data-action=sim-start]")!.click();
    const trace = env.trace();
    expect(trace).not.toBeNull();
    expect(trace!.rulesShown).toBe(true);
    trace!.send({ seq: 0 });
    expect(env.telemetry.simTrace).toHaveBeenCalledWith("q2", { seq: 0 });
  });

  it("без телеметрии: ни строки, ни записи", () => {
    const env = load(false);
    env.run.openRules(fq);
    expect(document.body.textContent).not.toContain(SIM_RECORDED_LINE);
    document.querySelector<HTMLElement>("[data-action=sim-start]")!.click();
    expect(env.trace()).toBeNull();
  });

  it("отладчик попросил след (шаг П6, П6-10): без телеметрии куски — в память окна, строки о записи нет", () => {
    const env = load(false);
    env.run.collectTrace();
    env.run.openRules(fq);
    expect(document.body.textContent).not.toContain(SIM_RECORDED_LINE);
    document.querySelector<HTMLElement>("[data-action=sim-start]")!.click();
    const trace = env.trace();
    expect(trace).not.toBeNull();
    trace!.send({ seq: 0 });
    trace!.send({ seq: 1 });
    expect(env.telemetry.simTrace).not.toHaveBeenCalled();
    expect(env.run.traceChunksFor("q2")).toEqual([{ seq: 0 }, { seq: 1 }]);
    expect(env.run.traceChunksFor("q9")).toBeNull();
  });
});
