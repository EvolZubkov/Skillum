/**
 * @module tests/analytics-export-simulation
 * @description A scenario in the Excel exports of analytics: its answer, reference and options are printed in words.
 * The three exports (the protocol of a passage, the sheets «Ответы» and «Статистика вопросов») share the formatters of
 * `routes/analytics/helpers`; before this the scenario printed `[object Object]`, `{}` and the JSON of its content.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("../server/storage", () => ({ storage: {} }));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { formatAllOptions, formatCorrectAnswerText, formatQuestionType, formatUserAnswerText } from "../server/routes/analytics/helpers";
// eslint-disable-next-line import/first
import { answerRows } from "../server/services/analytics/attempt-protocol";

const run = (outcome: string, extra: Record<string, unknown> = {}) => ({
  outcome, durationMs: 2400, counts: { misses: 1, hints: 0 }, ...extra,
});
const text = (answer: unknown) => formatUserAnswerText("simulation", { scenario: {} }, answer);

describe("a scenario in the exports", () => {
  it("names the type", () => {
    expect(formatQuestionType("simulation")).toBe("Сценарий");
  });

  it.each([
    ["success", "Цель достигнута"], ["partial", "Частично"], ["fail", "Цель не достигнута"],
    ["exited", "Вышли досрочно"], ["timeout", "Время вышло"], ["finale", "Финал достигнут"],
    ["declared", "Заявили о завершении"],
  ])("prints the outcome %s in words", (outcome, label) => {
    expect(text(run(outcome))).toBe(`${label}; время 0:02; промахов 1; подсказок 0`);
  });

  it("keeps minutes and seconds of a long run", () => {
    expect(text(run("success", { durationMs: 605_000 }))).toContain("время 10:05");
  });

  it("reads the steps of an LMS export, which carry no time", () => {
    expect(text("outcome[.]success[,]goal[.]100[,]misses[.]2[,]hints[.]1"))
      .toBe("Цель достигнута; промахов 2; подсказок 1");
  });

  it("tells a skipped scenario from an unreadable answer", () => {
    expect(text(null)).toBe("(нет ответа)");
    expect(text({ foo: 1 })).toBe("—");
    expect(text("мусор")).toBe("—");
  });

  it("has neither a reference answer nor options", () => {
    const data = { scenario: { goal: { checks: [{}] }, scenes: [] } };
    expect(formatCorrectAnswerText("simulation", data, {})).toBe("—");
    expect(formatCorrectAnswerText("simulation", data, null)).toBe("—");
    expect(formatAllOptions("simulation", data, {})).toBe("—");
  });

  it.each(["web", "lms"] as const)("prints the row of the protocol in words (%s)", (source) => {
    const answer = {
      questionPrompt: "Зарегистрируйте письмо", questionType: "simulation", earnedPoints: 0.75, possiblePoints: 1,
      userAnswerRaw: run("success"), correctAnswerRaw: {}, userAnswer: run("success"), correctAnswer: {},
    };
    expect(answerRows([answer], source)[1].slice(2, 5)).toEqual([
      "Сценарий", "Цель достигнута; время 0:02; промахов 1; подсказок 0", "—",
    ]);
  });
});
