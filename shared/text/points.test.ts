/**
 * @module shared/text/points.test
 *
 * The reader-facing format of points: one decimal as on the results screen, a decimal comma
 * and the agreeing form of «балл».
 */
import { describe, it, expect } from "vitest";
import { formatPointsValue, pointsWord, formatPoints, formatPointsOf, formatPercent, formatPercentDelta, formatPointsPair, roundPoints, roundPercent } from "./points";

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
    expect(formatPercent(83.94)).toBe("83,9%");
    expect(formatPercent(84.04)).toBe("84%");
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

describe("a partial score is never printed as the full one", () => {
  it.each([
    [0.8636, 1, "0,9", "1"],
    [0.95, 1, "0,95", "1"],
    [0.996, 1, "0,99", "1"],
    [0.99999, 1, "0,99", "1"],
    [1, 1, "1", "1"],
    [2.97, 3, "2,97", "3"],
    [0.04, 1, "0,04", "1"],
    [0.001, 1, "0,01", "1"],
    [0, 1, "0", "1"],
    [2.51, 2.54, "2,51", "2,54"],
    [2.56, 2.6, "2,56", "2,6"],
    [0, 0, "0", "0"],
  ])("%s of %s", (earned, possible, left, right) => {
    expect(formatPointsPair(earned, possible)).toEqual([left, right]);
    expect(formatPointsValue(earned, possible)).toBe(left);
  });

  it("a floating point error does not take the full score away", () => {
    expect(formatPointsValue(1 / 3 + 1 / 3 + 1 / 3, 1)).toBe("1");
    expect(formatPointsValue(0.1 + 0.2, 0.3)).toBe("0,3");
    expect(formatPointsValue(0.7 + 0.1 + 0.2 - 1e-12, 1)).toBe("1");
    expect(formatPointsValue(0.29 * 100, 29.01)).toBe("29");
  });

  it("the word agrees with the printed number", () => {
    expect(pointsWord(0.95, 1)).toBe("балла");
    expect(pointsWord(1, 1)).toBe("балл");
    expect(formatPointsOf(0.95, 1)).toBe("0,95 / 1 балл");
    expect(formatPointsOf(2.51, 2.54)).toBe("2,51 / 2,54 балла");
  });

  it("the number for Excel and the context stays a number", () => {
    expect(roundPoints(0.95, 1)).toBe(0.95);
    expect(roundPoints(0.95)).toBe(1);
    expect(roundPoints(0.8636, 1)).toBe(0.9);
    // Rounding twice, in the context and then on printing, gives the same number.
    for (const n of [0.95, 0.996, 0.04, 0.001, 0.8636]) expect(roundPoints(roundPoints(n, 1), 1)).toBe(roundPoints(n, 1));
  });

  it.each([
    [69.96, "69,9%"], [69.94, "69,9%"], [70.04, "70%"], [66.67, "66,7%"], [45.97, "45,9%"],
    [(29 / 50) * 100, "58%"], [0.97, "0,9%"], [57.999, "57,9%"],
  ])("a percent of %s is not lifted to a whole number: «%s»", (n, text) => {
    expect(formatPercent(n)).toBe(text);
    expect(roundPercent(roundPercent(n))).toBe(roundPercent(n));
  });

  it("points are not lifted to a whole number, a price or a threshold is not a score", () => {
    expect(formatPointsPair(6.96, 10)).toEqual(["6,96", "10"]);
    expect(formatPointsPair(7.04, 10)).toEqual(["7", "10"]);
    expect(formatPointsPair(0.1 * 7, 1)).toEqual(["0,7", "1"]);
    expect(formatPointsValue(6.96)).toBe("7");
  });

  it("a percent is measured against 100", () => {
    expect(formatPercent(99.96)).toBe("99,9%");
    expect(formatPercent(99.999)).toBe("99,9%");
    expect(formatPercent(0.04)).toBe("0,04%");
    expect(formatPercent(100)).toBe("100%");
    expect(formatPercent(112.46)).toBe("112,5%");
    expect(formatPercent(-3.04)).toBe("-3%");
  });

  it("a change in percent keeps tenths: it has no full value", () => {
    expect(formatPercentDelta(99.96)).toBe("+100%");
    expect(formatPercentDelta(0.04)).toBe("0%");
  });
});
