/**
 * @module features/analytics/test/__tests__/overview-tiles
 * @description PRD-56 FR-13: tiles of the test's overview — order, captions and the dash with a
 * reason where a value does not apply.
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { OverviewTiles, type OverviewSummary } from "../overview-tiles";

const SUMMARY: OverviewSummary = {
  totalAttempts: 512, completedAttempts: 486, uniqueUsers: 422,
  passRate: 81.6, avgPercent: 74.2, medianDuration: 1105,
};

/** Texts of the tiles in the order of the screen: value, label, caption. */
function tilesOf(summary: Partial<OverviewSummary> = {}, adaptive = false): string[][] {
  const { container } = render(<OverviewTiles summary={{ ...SUMMARY, ...summary }} adaptive={adaptive} />);
  return [...container.querySelectorAll(".ou-card")]
    .map(card => [...card.querySelectorAll(".ou-text")].map(text => text.textContent!.replace(/\u00a0/g, " ")));
}

describe("OverviewTiles", () => {
  it("stand in the agreed order and name the unit of each number", () => {
    expect(tilesOf()).toEqual([
      ["512", "Прохождений", "попыток"],
      ["422", "Уникальных участников", "человека"],
      ["82 %", "Доля успешных прохождений", "среди прохождений с исходом"],
      ["74 %", "Средний результат прохождений", "по завершённым попыткам"],
      ["18:25", "Медианное время прохождения", "мин:сек, по завершённым попыткам"],
    ]);
  });

  it.each([
    [1, "попытка", "человек"],
    [3, "попытки", "человека"],
    [11, "попыток", "человек"],
  ])("agree the captions with %i", (count, attempts, people) => {
    const tiles = tilesOf({ totalAttempts: count, uniqueUsers: count });
    expect(tiles[0][2]).toBe(attempts);
    expect(tiles[1][2]).toBe(people);
  });

  it("a questionnaire: dashes with the reason, the tiles stay in place", () => {
    const tiles = tilesOf({ passRate: null, avgPercent: null });
    expect(tiles).toHaveLength(5);
    expect(tiles[2]).toEqual(["—", "Доля успешных прохождений", "вердикт не выносится"]);
    expect(tiles[3]).toEqual(["—", "Средний результат прохождений", "тест не оценивает ответы"]);
  });

  it("an adaptive test: the result is a level, the share of the passed stays", () => {
    const tiles = tilesOf({ avgPercent: null }, true);
    expect(tiles[2][0]).toBe("82 %");
    expect(tiles[3]).toEqual(["—", "Средний результат прохождений", "результат — уровень, а не процент"]);
  });

  it("an empty selection: zeros and dashes without a reason that nobody knows", () => {
    expect(tilesOf({
      totalAttempts: 0, completedAttempts: 0, uniqueUsers: 0, passRate: null, avgPercent: null, medianDuration: null,
    })).toEqual([
      ["0", "Прохождений", "попыток"],
      ["0", "Уникальных участников", "человек"],
      ["—", "Доля успешных прохождений", "среди прохождений с исходом"],
      ["—", "Средний результат прохождений", "по завершённым попыткам"],
      ["—", "Медианное время прохождения", "мин:сек, по завершённым попыткам"],
    ]);
  });
});
