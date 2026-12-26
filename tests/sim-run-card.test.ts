/**
 * @module tests/sim-run-card
 * @description Step П4в (П4в-4, П4в-6, П4в-7; sim-scenario-learner.html, state 4.4): the card of the results
 * sub-block «Практические задания» — built by the core from the stored answer, the same on the web, in the
 * package and in the report. Played on the reference example; the package's compact cell (`TBRunState`) must
 * bring back a run that prints the very same card.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { bakeOptimum, gradeSimRun, judgesRun } from "@shared/sim/grade";
import { resolveSimScoring } from "@shared/sim/scoring";
import { simRunCard } from "@shared/sim/run-card";
import { finaleList, restoreCompactRun, simCompactFacts } from "@shared/sim/compact";
import { playable } from "@shared/sim/variant";
import type { SimResult } from "@shared/sim/contract";
import { playRun, REFERENCE_SCENARIO, type SimRunKind } from "./helpers/sim-runs";

const S = REFERENCE_SCENARIO;
const PLAY = playable(S);
const BAKED = bakeOptimum(S);
const AXES = resolveSimScoring({ model: "axes" }, null, S.settings);
const PENALTIES = resolveSimScoring({ model: "penalties" }, null, S.settings);
const UNGRADED = resolveSimScoring({ model: "axes", graded: false }, null, S.settings);

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const TBRunState = new Function(`${read("server/scorm/template/app/utils/scorm/runState.js")}\nreturn TBRunState;`)() as {
  encodeAnswers: (answers: unknown[], questions: Array<{ type: string }>) => string;
  decodeAnswers: (row: string, questions: Array<{ type: string }>) => unknown[];
  packSimRuns: (state: unknown) => string | undefined;
  unpackSimRuns: (row: string, testData: unknown) => Array<{ question: { id: string }; answer: unknown }>;
};
const sim = { type: "simulation" };

/** A graded run as the web server stores it. */
function graded(kind: SimRunKind, scoring = AXES): SimResult {
  const judged = judgesRun(PLAY, scoring);
  return gradeSimRun(S, playRun(kind, S, { judged }), scoring, BAKED);
}

/** The run as the package keeps it: the compact answer of `simulation.js`, through the cell and back. */
function throughCell(run: SimResult): unknown {
  const answer = {
    outcome: run.outcome,
    goal: run.goal ? { share: run.goal.share } : null,
    counts: run.counts,
    durationMs: run.durationMs,
    ...(run.axes ? { axes: run.axes } : {}),
    ...(typeof run.cost === "number" ? { cost: run.cost } : {}),
    facts: simCompactFacts(S, run),
  };
  return TBRunState.decodeAnswers(TBRunState.encodeAnswers([answer], [sim]), [sim])[0];
}

const card = (answer: unknown, scoring = AXES) => simRunCard({ scenario: S, answer, scoring, optimum: BAKED });

describe("карточка прогона по осям", () => {
  it("цель достигнута: маршрут, оси с пояснением, итог и полоса", () => {
    const c = card(graded("success"));
    expect(c).toMatchObject({ title: S.meta.title, statusLabel: "Цель достигнута", passClass: "is-pass", graded: true, percent: 90 });
    expect(c.rows.map((r) => r.label)).toEqual(["Маршрут", "Результат", "Эффективность пути", "Точность", "Итог"]);
    expect(c.rows[0].value).toBe("Кнопка «Создать»");
    expect(c.rows[2]).toMatchObject({ value: "90\u00a0%", note: "10 шагов; по маршруту «Кнопка «Создать»» хватает 9 шагов" });
    expect(c.rows.at(-1)).toMatchObject({ label: "Итог", value: "90\u00a0%", total: true });
  });

  it("путь длиннее допустимого — «Задание не засчитано», полоса пустая", () => {
    const c = card(graded("keyboard"));
    expect(c).toMatchObject({ statusLabel: "Задание не засчитано", passClass: "is-fail", percent: 0 });
  });

  it("D4: прерванное задание — тег «Задание прервано», путь не оценивается, на сайте и из ячейки пакета одинаково", () => {
    for (const kind of ["exited", "timeout"] as const) {
      const run = graded(kind);
      const c = card(run);
      expect(c).toMatchObject({ statusLabel: kind === "exited" ? "Задание прервано" : "Время вышло", passClass: "is-fail", percent: 0 });
      expect(c.rows.find((r) => r.label === "Эффективность пути")).toMatchObject({
        value: "\u2014", note: "не оценивается: задание не доведено до конца",
      });
      expect(card(throughCell(run))).toEqual(c);
    }
  });

  it("частично — тон предупреждения", () => {
    expect(card(graded("partial"))).toMatchObject({ statusLabel: "Цель достигнута частично", passClass: "is-partial" });
  });
});

describe("карточка прогона по штрафам", () => {
  it("доля цели, штрафы и итог", () => {
    const run = graded("partial", PENALTIES);
    const c = card(run, PENALTIES);
    expect(c.rows.map((r) => r.label)).toEqual(["Доля цели", "Штрафы", "Итог"]);
    expect(c.rows[1].value.startsWith("\u2212")).toBe(true);
    expect(c.graded).toBe(true);
  });
});

describe("прогон без оценки и невыполненное задание", () => {
  it("тег «Без оценки», финал, время, ошибки и подсказки, без полосы", () => {
    const c = card(graded("success", UNGRADED), UNGRADED);
    expect(c).toMatchObject({ statusLabel: "Без оценки", passClass: "tb-tone--neutral", graded: false });
    expect(c.percent).toBeUndefined();
    expect(c.rows.map((r) => r.label)).toEqual(["Финал", "Время", "Ошибки и подсказки"]);
  });

  it("нет ответа — «Не выполнено» без строк", () => {
    expect(card(undefined)).toMatchObject({ statusLabel: "Не выполнено", graded: false, rows: [] });
  });
});

describe("ячейка пакета (П4в-7)", () => {
  it("прогон, прошедший через ячейку, печатает ту же карточку, что веб", () => {
    for (const kind of ["success", "keyboard", "menu", "partial", "fail"] as const) {
      const run = graded(kind);
      expect(card(throughCell(run))).toEqual(card(run));
    }
  });

  it("исходы без оценки — «финал» и «Я закончил» — переживают ячейку, финал восстанавливается по позиции", () => {
    const finale = graded("success", UNGRADED);
    expect(finale.outcome).toBe("finale");
    const back = throughCell(finale) as SimResult;
    expect(back.outcome).toBe("finale");
    expect(card(back, UNGRADED)).toEqual(card(finale, UNGRADED));
    const declared = graded("declared", UNGRADED);
    expect((throughCell(declared) as SimResult).outcome).toBe("declared");
  });

  it("ответ без фактов (собранный до шага) — ячейка прежняя байт в байт", () => {
    const plain = { outcome: "success", goal: { share: 1 }, counts: { misses: 1, blocked: 0, wrongValues: 0, detours: 1, traps: 0, hints: 0 }, durationMs: 242000 };
    expect(TBRunState.encodeAnswers([plain], [sim])).toBe("s2s.1.0.0.1.0.0.6q");
  });

  it("позиции фактов — устройство, маршрут и финал в запечённом сценарии", () => {
    const run = graded("success");
    const facts = simCompactFacts(S, run)!;
    expect(facts.route).toBe(PLAY.routes.findIndex((r) => r.id === run.route!.id) + 1);
    const restored = restoreCompactRun(S, { outcome: run.outcome, facts });
    expect(restored.route).toEqual(run.route);
    expect(finaleList(PLAY).length).toBeGreaterThan(0);
  });

  it("прогоны попытки уходят в сводку и возвращаются вопросами", () => {
    const q = { id: "q-sim", type: "simulation" };
    const other = { id: "q-1", type: "single" };
    const state = {
      flatQuestions: [{ question: other }, { question: q }],
      deliveryPositions: [{ s: 0, q: 0 }, { s: 0, q: 1 }],
      answers: { "q-sim": { outcome: "fail", goal: { share: 0 }, counts: {}, durationMs: 1000 } },
    };
    const row = TBRunState.packSimRuns(state)!;
    expect(row.startsWith("0.1=f0")).toBe(true);
    const back = TBRunState.unpackSimRuns(row, { sections: [{ questions: [other, q] }] });
    expect(back).toHaveLength(1);
    expect(back[0].question.id).toBe("q-sim");
    expect(back[0].answer).toMatchObject({ outcome: "fail" });
    expect(TBRunState.packSimRuns({ flatQuestions: [{ question: other }], deliveryPositions: [{ s: 0, q: 0 }], answers: {} })).toBeUndefined();
  });
});
