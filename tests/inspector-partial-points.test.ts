/**
 * @module tests/inspector-partial-points.test
 *
 * The debug player's compute layer writes a partial score by the rule of `shared/text/points`: it is
 * served to the package window as a plain script, so it carries a twin of the rule instead of an import.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { formatPercentValue, formatPointsPair, formatPointsValue } from "@shared/text/points";

interface Inspector {
  numberText(value: unknown, whole?: unknown): string;
  percentText(value: unknown): string;
  pairText(earned: unknown, possible: unknown, separator: string): string;
  humanizeTraffic(traffic: { fn: string; key: string; value: string }[]): { text: string }[];
}

const win: { TBInspector?: Inspector } = {};
new Function("window", readFileSync(resolve(process.cwd(), "server/scorm/debug-player/assets/inspector-compute.js"), "utf8"))(win);
const TB = win.TBInspector!;

const set = (key: string, value: string) => ({ fn: "SetValue", key, value });

describe("a partial score in the debug player", () => {
  it.each([
    [0.95, 1], [0.8636, 1], [0.996, 1], [0.04, 1], [0.001, 1], [1, 1], [0, 1], [2.51, 2.54], [1.5, 2.54],
    [1 - 1e-12, 1], [0, 0], [99.96, 100], [6.96, 10], [7.04, 10],
  ])("%s of %s reads as the shared formatter writes it", (earned, possible) => {
    expect(TB.numberText(earned, possible)).toBe(formatPointsValue(earned, possible));
    expect(TB.pairText(earned, possible, " / ")).toBe(formatPointsPair(earned, possible).join(" / "));
  });

  it.each([69.96, 70.04, 66.67, 99.96, 100, 0.04, 0, (29 / 50) * 100])("%s percent reads as the shared formatter writes it", (n) => {
    expect(TB.percentText(n)).toBe(formatPercentValue(n));
  });

  it("a value without a whole keeps plain tenths, an absent one stays as it was", () => {
    expect(TB.numberText(99.96)).toBe("100");
    expect(TB.numberText("")).toBe("");
    expect(TB.pairText("0.95", undefined, " из ")).toBe("1 из undefined");
  });

  it("the LMS journal does not call an incomplete score full", () => {
    const events = TB.humanizeTraffic([
      set("cmi.score.raw", "0.95"), set("cmi.score.max", "1"), set("cmi.score.scaled", "0.9996"),
      set("cmi.objectives.0.id", "topic_t1"), set("cmi.objectives.0.score.raw", "0.95"), set("cmi.objectives.0.score.max", "1"),
    ]);
    expect(events[0].text).toContain("0,95 из 1 (99,9%)");
    expect(events[1].text).toContain("балл 0,95");
  });
});
