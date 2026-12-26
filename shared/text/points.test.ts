/**
 * @module shared/text/points.test
 *
 * The reader-facing format of points: one decimal as on the results screen, a decimal comma
 * and the agreeing form of «балл».
 */
import { describe, it, expect } from "vitest";
import { formatPointsValue, pointsWord, formatPoints, formatPointsOf, formatPercent, formatPercentDelta } from "./points";

describe("formatPointsValue", () => {
  it("округляет до десятых и ставит запятую", () => {
    expect(formatPointsValue(2.50971)).toBe("2,5");
    expect(formatPointsValue(1.96)).toBe("2");
    expect(formatPointsValue(3)).toBe("3");
    expect(formatPointsValue(0)).toBe("0");
  });

  it("не число читает как ноль", () => {
    expect(formatPointsValue(Number.NaN)).toBe("0");
  });
});

describe("pointsWord", () => {
  it("согласует целое число", () => {
    expect(pointsWord(1)).toBe("балл");
    expect(pointsWord(21)).toBe("балл");
    expect(pointsWord(3)).toBe("балла");
    expect(pointsWord(5)).toBe("баллов");
    expect(pointsWord(11)).toBe("баллов");
    expect(pointsWord(14)).toBe("баллов");
    expect(pointsWord(0)).toBe("баллов");
  });

  it("дробь — всегда «балла»", () => {
    expect(pointsWord(2.5)).toBe("балла");
    expect(pointsWord(0.3)).toBe("балла");
  });

  it("согласует уже округлённое число", () => {
    expect(pointsWord(2.04)).toBe("балла");
    expect(pointsWord(4.96)).toBe("баллов");
  });
});

describe("formatPoints / formatPointsOf", () => {
  it("число со словом", () => {
    expect(formatPoints(1)).toBe("1 балл");
    expect(formatPoints(2.50971)).toBe("2,5 балла");
  });

  it("пара «набрано / максимум» согласуется с максимумом", () => {
    expect(formatPointsOf(2.50971, 3)).toBe("2,5 / 3 балла");
    expect(formatPointsOf(7, 10)).toBe("7 / 10 баллов");
    expect(formatPointsOf(0.5, 1)).toBe("0,5 / 1 балл");
  });
});

describe("formatPercent / formatPercentDelta", () => {
  it("десятая — только когда она есть, запятая, знак без пробела", () => {
    expect(formatPercent(83.65666)).toBe("83,7%");
    expect(formatPercent(83.96)).toBe("84%");
    expect(formatPercent(70)).toBe("70%");
    expect(formatPercent(0)).toBe("0%");
  });

  it("прирост со знаком по тому же правилу", () => {
    expect(formatPercentDelta(22.5)).toBe("+22,5%");
    expect(formatPercentDelta(3)).toBe("+3%");
    expect(formatPercentDelta(-3.04)).toBe("-3%");
    expect(formatPercentDelta(-0.4)).toBe("-0,4%");
    expect(formatPercentDelta(0)).toBe("0%");
    expect(formatPercentDelta(0.04)).toBe("0%");
  });
});
