/**
 * @module tests/debug-player-sim-protocol
 * @description The actions of a «Сценарий в ИС» run in the «Протокол» of the test debugger (PRD-18; the wireframe
 * prd18-debug-player.html, states «сценарий · Протокол» and «сценарий · после перезагрузки»). The package hands the
 * run over through `TBSimRun.protocolFor` and the bundle words it through `TBTemplate.simRunProtocol`; the shared
 * inspector compute arranges both into the protocol row: a running run is in the protocol before it is committed,
 * a finished one carries its outcome and its actions, a run restored after a reload carries no actions and says so.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRun, type SimRun } from "@shared/sim/engine";
import { runProtocol } from "@shared/sim/run-protocol";
import { simulationRatio } from "@shared/sim/scoring";
import type { SimResult } from "@shared/sim/contract";
import { protocolToCsv, type ProtocolRow } from "@/features/tests/debug-player/inspector-snapshot";
import { exampleE1 } from "./helpers/sim-example";

type Inspector = {
  buildProtocolRows: (pkg: unknown, cmi: Record<string, string>, mode: string) => { rows: ProtocolRow[]; note: string };
};

let TB: Inspector;

beforeAll(() => {
  const src = readFileSync(resolve(process.cwd(), "server/scorm/debug-player/assets/inspector-compute.js"), "utf8");
  const win: Record<string, unknown> = {};
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  new Function("window", src)(win);
  TB = win.TBInspector as Inspector;
});

const scenario = exampleE1();
const choice = { id: "q-choice", type: "single", prompt: "Срок регистрации?", data: { options: ["1 день", "3 дня"] }, correct: { correctIndex: 0 } };
const sim = { id: "q-sim", type: "simulation", prompt: "", data: { scenario } };

/** A run with an action and a miss behind it. */
function playedRun(): SimRun {
  let at = 0;
  const run = createRun(scenario, { now: () => at });
  at = 3000;
  run.trigger("home-inbox");
  at = 5000;
  run.missAt(1, 1);
  return run;
}

/** The compact answer the package keeps in the attempt (`TBSimRun.compact`). */
function compact(r: SimResult) {
  return { outcome: r.outcome, goal: r.goal ? { share: r.goal.share } : null, counts: { ...r.counts }, durationMs: r.durationMs };
}

/**
 * The live package as `readPkg` returns it: the scenario question is the current one (index 1).
 *
 * @param answers - `state.answers`.
 * @param statuses - `state.questionStatuses`.
 * @param protocolFor - What `TBSimRun.protocolFor` returns.
 */
function pkgWith(answers: Record<string, unknown>, statuses: Record<string, string>, protocolFor: unknown) {
  return {
    w: {
      TBSimRun: { protocolFor: (id: string) => (id === "q-sim" ? protocolFor : null) },
      TBTemplate: { simRunProtocol: runProtocol },
      ScoringEngine: {
        explainAnswer: (input: { type: string; answer: unknown }) => {
          if (input.type === "simulation") {
            const ratio = simulationRatio(input.answer);
            return { score: ratio, sMax: 1, ratio, kind: "exact", answered: input.answer != null, c: 0, x: 0 };
          }
          const ratio = input.answer === 0 ? 1 : 0;
          return { score: ratio, sMax: 1, ratio, kind: "exact", answered: input.answer != null, c: 0, x: 0 };
        },
      },
    },
    started: true,
    hasData: true,
    mode: "standard",
    measurements: [],
    TEST_DATA: { mode: "standard" },
    state: {
      phase: "question",
      currentIndex: 1,
      flatQuestions: [{ question: choice, topicName: "Документы" }, { question: sim, topicName: "Документы" }],
      answers,
      questionStatuses: statuses,
    },
  };
}

describe("сценарий в «Протоколе» отладчика", () => {
  it("идущий прогон — в протоколе до фиксации: «идёт прогон», действия растут на лету", () => {
    const run = playedRun();
    const { rows } = TB.buildProtocolRows(pkgWith({ "q-choice": 0 }, { "q-choice": "answered" }, { running: true, result: run.result() }), {}, "live");
    expect(rows).toHaveLength(2);
    const row = rows[1];
    expect(row.verdict).toBe("running");
    expect(row.earned).toBe(0);
    expect(row.prompt).toBe(scenario.meta.title);
    expect(row.typeLabel).toBe("Сценарий в ИС");
    expect(row.sim?.running).toBe(true);
    expect(row.priceNote).toMatch(/^идёт прогон · промахов 1 · подсказок 0 · 0:05 · 1 действий$/);
    expect(row.sim?.actions?.map((a) => a.action)).toEqual(["Вход: Рабочий стол", "«Входящие»", "Вход: Входящие", "Мимо зон"]);
    expect(row.sim?.actions?.[3].tag).toEqual({ text: "промах", tone: "error" });
    // Step П6: a running run is not replayed yet.
    expect(row.sim?.replayable).toBe(false);
  });

  it("завершённый прогон этой сессии — исход, доля цены и действия", () => {
    const run = playedRun();
    run.exit();
    const result = run.result();
    const { rows } = TB.buildProtocolRows(
      pkgWith({ "q-sim": compact(result) }, { "q-sim": "answered" }, { running: false, result }),
      {},
      "live",
    );
    const row = rows.find((r) => r.type === "simulation")!;
    expect(row.verdict).toBe("wrong");
    expect(row.sim?.running).toBe(false);
    expect(row.priceNote).toMatch(/^выход досрочно · доля цены 0 · промахов 1 · подсказок 0 · 0:05 · 1 действий$/);
    expect(row.sim?.actions?.at(-1)?.action).toBe("Выход досрочно");
    expect(row.sim?.note).toBe("");
    expect(row.answerStr).toBe("выход досрочно · промахов 1 · подсказок 0 · 0:05");
    // Step П6 (П6-10): the finished run of this session names its question and can be replayed.
    expect(row.sim?.questionId).toBe("q-sim");
    expect(row.sim?.replayable).toBe(true);
  });

  it("прогон, восстановленный после перезагрузки, — без действий и с пометкой", () => {
    const run = playedRun();
    run.exit();
    const { rows } = TB.buildProtocolRows(
      pkgWith({ "q-sim": compact(run.result()) }, { "q-sim": "answered" }, null),
      {},
      "live",
    );
    const row = rows.find((r) => r.type === "simulation")!;
    expect(row.sim?.actions).toBeNull();
    expect(row.sim?.replayable).toBe(false);
    expect(row.sim?.note).toBe("Действия этого прогона не сохранились: окно перезагружено, протокол живёт одну сессию");
    expect(row.answerStr).not.toContain("[object Object]");
  });

  it("сценарий, который ещё не начинали, в протокол не попадает", () => {
    const { rows } = TB.buildProtocolRows(pkgWith({ "q-choice": 0 }, { "q-choice": "answered" }, null), {}, "live");
    expect(rows.map((r) => r.type)).toEqual(["single"]);
  });

  it("CSV: действия прогона — строками под строкой сценария", () => {
    const run = playedRun();
    const { rows } = TB.buildProtocolRows(pkgWith({}, {}, { running: true, result: run.result() }), {}, "live");
    const lines = protocolToCsv(rows).split("\n");
    const at = lines.findIndex((l) => l.includes("simulation"));
    expect(lines.slice(at + 1, at + 5)).toEqual([
      ";;;action;0:00 · Вход: Рабочий стол;;;;;;;;;",
      ";;;action;0:03 · «Входящие» · мышь · 1;;;;;;;;;",
      ";;;action;0:03 · Вход: Входящие;;;;;;;;;",
      ";;;action;0:05 · Мимо зон [промах] · мышь · 1;;;;;;;;;",
    ]);
  });
});

describe("протокол прогона для хостов", () => {
  it("строки и счётчики: действий, промахов, подсказок", () => {
    const run = playedRun();
    const p = runProtocol(scenario, run.result().events);
    expect(p.actions).toBe(1);
    expect(p.misses).toBe(1);
    expect(p.hints).toBe(0);
    expect(p.rows).toHaveLength(4);
  });
});
