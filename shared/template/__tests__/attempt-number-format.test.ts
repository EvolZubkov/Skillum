// @vitest-environment jsdom
/**
 * @module shared/template/__tests__/attempt-number-format
 * @description One attempt looks the same everywhere: points and percent with one decimal at most,
 * a decimal comma, no space before «%», the word «балл» agreeing with the number.
 */
import { describe, it, expect } from "vitest";
import { buildResultContext, buildSectionResultContext } from "../result-context";
import { buildStartState } from "../start-state";
import { sectionPassConditionText } from "../pass-condition";
import { renderResultField } from "../renderers";
import { renderScreenInto } from "../render-screen";

const topic = {
  topicName: "Право", correct: 1, total: 2, percent: 39.46, earnedPoints: 0.79, possiblePoints: 2,
  passed: false,
  breakdown: [
    { scope: "section:law", axis: "tag", key: "ПДн", items: 2, answered: 2, earned: 0.79, possible: 2,
      unitEarned: 0.79, unitPossible: 2, percentPoints: 39.46, percentUnits: 39.46, thresholdPercent: 70 },
  ],
};
const input = {
  passed: false, percent: 39.46, totalQuestions: 2, correct: 1,
  earnedPoints: 0.79, possiblePoints: 2, topicResults: [topic],
};

function textOf(layout: string, context: unknown): string {
  const root = document.createElement("div");
  renderScreenInto(root, { layout, context });
  return [...root.querySelectorAll("b")].map((el) => el.textContent).join("|");
}

describe("числа попытки на экране итогов", () => {
  const ctx = buildResultContext(input as never, "Тест", {
    withTopicPoints: true,
    labels: { "facts.points": "баллов" },
    breakdownDisplay: { visibility: "bar_and_value", basis: "points" },
  } as never);
  const card = ctx.result.topicResults![0] as never as {
    pointsLabel: string; breakdown: Array<{ valueLabel: string; requiredLabel: string }>;
  };

  it("процент хранит десятую, а не округляется до целого", () => {
    expect(ctx.result.scorePercent).toBe(39.5);
  });

  it("строка темы и разрез печатают запятую и % без пробела", () => {
    expect(card.pointsLabel).toBe("0,8 / 2");
    expect(card.breakdown[0].valueLabel).toBe("39,5%");
    expect(card.breakdown[0].requiredLabel).toBe("Нужно 70%");
  });

  it("подпись под числом баллов согласуется с числом", () => {
    expect((ctx as never as { labels: { facts: { points: string } } }).labels.facts.points).toBe("балла");
  });

  it("авторскую подпись не меняет", () => {
    const own = buildResultContext(input as never, "Тест", { labels: { "facts.points": "очков" } } as never);
    expect((own as never as { labels: { facts: { points: string } } }).labels.facts.points).toBe("очков");
  });

  it("data-path печатает дробное число с запятой, целое — как есть", () => {
    expect(textOf('<b data-path="result.earnedPoints"></b><b data-path="result.scorePercent"></b><b data-path="result.totalQuestions"></b>', ctx))
      .toBe("0,8|39,5|2");
    expect(textOf('<b data-path="a.v"></b>', { a: { v: 66.66666 } })).toBe("66,7");
  });
});

describe("неполный балл не печатается как полный", () => {
  const near = {
    ...topic, correct: 0, total: 1, percent: 95, earnedPoints: 0.95, possiblePoints: 1,
    breakdown: [{ ...topic.breakdown[0], items: 1, answered: 1, earned: 0.95, possible: 1, percentPoints: 99.96, percentUnits: 95 }],
  };
  const ctx = buildResultContext(
    { ...input, percent: 99.96, totalQuestions: 1, correct: 0, earnedPoints: 0.95, possiblePoints: 1, topicResults: [near] } as never,
    "Тест",
    { withTopicPoints: true, labels: { "facts.points": "баллов" }, breakdownDisplay: { visibility: "bar_and_value", basis: "points" } } as never,
  );

  it("сводка, карточка темы и разрез", () => {
    expect(textOf('<b data-path="result.earnedPoints"></b><b data-path="result.scorePercent"></b>', ctx)).toBe("0,95|99,9");
    expect((ctx as never as { labels: { facts: { points: string } } }).labels.facts.points).toBe("балла");
    const card = ctx.result.topicResults![0] as never as { pointsLabel: string; percent: number; breakdown: Array<{ valueLabel: string; earned: number }> };
    expect(card.pointsLabel).toBe("0,95 / 1");
    expect(card.percent).toBe(95);
    expect(card.breakdown[0]).toMatchObject({ valueLabel: "99,9%", earned: 0.95 });
  });

  it("цена с сотыми: максимум печатается с той же точностью", () => {
    const c = buildResultContext({ ...input, earnedPoints: 2.51, possiblePoints: 2.54 } as never, "Тест", {} as never);
    expect(textOf('<b data-path="result.earnedPoints"></b>', c)).toBe("2,51");
    expect(c.result.possiblePoints).toBe(2.54);
  });

  it("итоги раздела и прошлая попытка", () => {
    const section = buildSectionResultContext({ topicName: "Право", correct: 0, total: 1, percent: 99.96, passed: true });
    expect(section.sectionResult.summaryLabel).toBe("0 из 1 верно · 99,9%");
    expect(textOf('<b data-path="sectionResult.scorePercent"></b>', section)).toBe("99,9");
    const { state } = buildStartState({
      info: { hasGradedContent: false }, priorResult: { percent: 99.96, passed: true, attemptNumber: 1, maxAttempts: 2 },
    } as never);
    expect(textOf('<b data-path="state.priorResult.percent"></b>', { state })).toBe("99,9");
  });
});

describe("прочие экраны попытки", () => {
  it("итоги раздела", () => {
    const { sectionResult } = buildSectionResultContext({
      topicName: "Право", correct: 1, total: 2, percent: 39.46, passed: false,
    });
    expect(sectionResult.scorePercent).toBe(39.5);
    expect(sectionResult.summaryLabel).toBe("1 из 2 верно · 39,5%");
  });

  it("прошлая попытка на стартовом экране", () => {
    const { state } = buildStartState({
      info: { hasGradedContent: false },
      priorResult: { percent: 39.46, passed: false, attemptNumber: 1, maxAttempts: 2 },
    } as never);
    expect(state.priorResult?.percent).toBe(39.5);
  });

  it("условие прохождения темы", () => {
    expect(sectionPassConditionText({ type: "percent", value: 70 } as never)).toBe("Для прохождения: 70%");
  });

  it("поля результата на страницах контента", () => {
    const html = (renderer: string, v: number, opts: Record<string, unknown> = {}) =>
      renderResultField({ path: "v", renderer, rendererOptions: { showValue: true, ...opts } }, { v });
    expect(html("core.textMetric", 0.79)).toContain(">0,8<");
    expect(html("core.textMetric", 0.79, { decimals: 2 })).toContain(">0,79<");
    expect(html("core.progressBar", 39.46)).toContain(">39,5%<");
    expect(html("core.ringChart", 40)).toContain(">40%<");
    expect(html("core.segmentedProgress", 39.46)).toContain(">39,5%<");
  });
});
