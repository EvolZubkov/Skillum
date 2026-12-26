// @vitest-environment jsdom
/**
 * @module client/pages/learner/__tests__/history-points.test
 *
 * The learner history prints an attempt's score the way the results screen does: points
 * rounded to one decimal with a decimal comma and the agreeing «балл», percent with a comma.
 *
 * Found on the test stand on 2026-12-26: a scenario attempt with partial credit read
 * «2.50971 / 3 балл» — the raw value from the server, a decimal point and a word that agreed
 * with nothing.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { queryState } = vi.hoisted(() => ({
  queryState: { value: {} as { isLoading?: boolean; data?: unknown } },
}));

vi.mock("wouter", () => ({
  Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => queryState.value,
}));

import HistoryPage from "../history";

/** One test group with a single finished attempt. */
function groupWith(attempt: Record<string, unknown>) {
  return [
    {
      testId: "t1",
      testTitle: "Приёмка",
      currentVersion: 1,
      attemptCount: 1,
      overallImprovement: null,
      attempts: [
        {
          id: "a1",
          testVersion: 1,
          finishedAt: "2026-12-26T10:00:00.000Z",
          overallPercent: 83.65666,
          overallPassed: true,
          totalEarnedPoints: 2.50971,
          totalPossiblePoints: 3,
          delta: 2.45,
          isOutdated: false,
          ...attempt,
        },
      ],
    },
  ];
}

describe("баллы в «Истории»", () => {
  it("округляет дробные баллы до десятых, с запятой и согласованным словом", () => {
    queryState.value = { isLoading: false, data: groupWith({}) };
    render(<HistoryPage />);
    expect(screen.getByText("(2,5 / 3 балла)")).toBeTruthy();
    expect(screen.queryByText(/2\.50971/)).toBeNull();
  });

  it("процент и прирост пишет с запятой", () => {
    queryState.value = { isLoading: false, data: groupWith({}) };
    render(<HistoryPage />);
    expect(screen.getByText("83,7%")).toBeTruthy();
    expect(screen.getByText("+2,5%")).toBeTruthy();
  });

  it("целые баллы — без десятой и со своим словом", () => {
    queryState.value = {
      isLoading: false,
      data: groupWith({ totalEarnedPoints: 7, totalPossiblePoints: 10, overallPercent: 70, delta: null }),
    };
    render(<HistoryPage />);
    expect(screen.getByText("(7 / 10 баллов)")).toBeTruthy();
    expect(screen.getByText("70%")).toBeTruthy();
  });
});
