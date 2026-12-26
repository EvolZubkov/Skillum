// @vitest-environment jsdom
/**
 * @module client/features/analytics/attempt/__tests__/attempt-answer-verdict.test
 *
 * «Детали попытки», «Ответы»: a partially credited answer is marked with a minus in a circle, not with the
 * cross of a wrong one (wireframe `docs/wireframes/approved/attempt-partial-answer.html`).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AttemptDetailsDialog, answerVerdict, type CombinedAttempt } from "../attempt-details-dialog";

const attempt: CombinedAttempt = {
  id: "a1", testId: "t1", testTitle: "Тест", startedAt: "2026-12-26T10:00:00Z", finishedAt: "2026-12-26T10:05:00Z",
  resultPercent: 50, resultPassed: false, totalPoints: 2.5, maxPoints: 5, source: "web",
};

const answer = (id: string, over: Record<string, unknown>) => ({
  questionId: id, questionPrompt: `Вопрос ${id}`, questionType: "short", topicId: "p1", topicName: "Тема", difficulty: null,
  userAnswer: `ответ ${id}`, correctAnswer: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "wildcard", value: `эталон ${id}` }] },
  isCorrect: false, earnedPoints: 0, possiblePoints: 1, ...over,
});

/** Opens the dialog on the «Ответы» tab with the given answers. */
async function openAnswers(answers: unknown[]) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
    attemptId: "a1", testId: "t1", testTitle: "Тест", testMode: "standard", startedAt: attempt.startedAt,
    finishedAt: attempt.finishedAt, duration: 300, answers, topicResults: [], earnedPoints: 2.5, possiblePoints: 5,
    overallPercent: 50, overallPassed: false,
  }), { status: 200, headers: { "Content-Type": "application/json" } })));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AttemptDetailsDialog attempt={attempt} open onClose={() => {}} />
    </QueryClientProvider>,
  );
  await userEvent.click(await screen.findByRole("tab", { name: /Ответы/ }));
}

/** Card of the answer with the given ordinal. */
const card = (n: number) => screen.getByTestId(`attempt-answer-toggle-${n}`).closest(".ou-card") as HTMLElement;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("answerVerdict", () => {
  it.each([
    [true, 1, "correct"],
    [true, 0, "correct"],
    [false, 0.75, "partial"],
    [false, 0, "incorrect"],
    [false, null, "incorrect"],
  ])("isCorrect %s with %s points is %s", (isCorrect, earnedPoints, verdict) => {
    expect(answerVerdict({ isCorrect, earnedPoints: earnedPoints as number })).toBe(verdict);
  });
});

describe("mark of an answer in the attempt details", () => {
  it("names each verdict and keeps the reference answer of a partial one", async () => {
    await openAnswers([
      answer("1", { isCorrect: true, earnedPoints: 1 }),
      answer("2", { earnedPoints: 1.5, possiblePoints: 3 }),
      answer("3", {}),
    ]);
    expect(within(card(1)).getByRole("img", { name: "Верно" }).getAttribute("title")).toBe("Верно");
    const partial = within(card(2)).getByRole("img", { name: "Частично" });
    expect(partial.querySelector("svg.lucide-circle-minus")).not.toBeNull();
    expect(within(card(2)).queryByRole("img", { name: "Неверно" })).toBeNull();
    expect(within(card(2)).getByText("эталон 2")).toBeTruthy();
    expect(within(card(3)).getByRole("img", { name: "Неверно" })).toBeTruthy();
  });

  it("prints a partial answer in the default colour, a wrong one in the error colour", async () => {
    await openAnswers([answer("1", { earnedPoints: 0.5 }), answer("2", {})]);
    expect(screen.getByText("ответ 1").className).not.toContain("tone-error");
    expect(screen.getByText("ответ 2").className).toContain("tone-error");
  });

  it("does not print a partial score as the full one", async () => {
    await openAnswers([answer("1", { earnedPoints: 0.95, possiblePoints: 1 }), answer("2", { isCorrect: true, earnedPoints: 1, possiblePoints: 1 })]);
    expect(within(card(1)).getByText("0,95/1")).toBeTruthy();
    expect(within(card(2)).getByText("1/1")).toBeTruthy();
  });

  it("puts no verdict on a measurement answer", async () => {
    await openAnswers([answer("1", { measurementOnly: true, earnedPoints: 0, possiblePoints: 0 })]);
    expect(within(card(1)).getByText("Измерение")).toBeTruthy();
    expect(within(card(1)).queryByRole("img", { name: /ерно|Частично/ })).toBeNull();
  });
});
