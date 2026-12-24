/**
 * @module features/analytics/test/__tests__/test-overview
 * @description PRD-56 FR-13, FR-13a, FR-14a: блоки обзора теста.
 *
 * Три блока, и у каждого своё обещание читателю. Распределение показывает, как результаты
 * легли относительно порога, — и подпись обязана назвать сам порог, иначе цвет столбиков не с
 * чем соотнести. Таблица тем считает завершённые прохождения и говорит «мало данных» там, где
 * их не хватает. «Динамика» показывает объём каждого месяца, а долю — только там, где было кого
 * судить, вместо того чтобы рисовать ноль.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { emptySelectionText } from "../empty-selection";
import { PassTrend } from "../pass-trend";
import { ScoreDistribution, shareAxis } from "../score-distribution";
import { TopicBreakdown, type TopicBreakdownProps, type TopicView } from "../topic-breakdown";

/** A selection with passages in it. */
const FULL = { total: 512, filtered: false };

const BUCKETS = [
  { label: "0–9", from: 0, to: 10, count: 1, share: 10, tone: "error" as const, holdsThreshold: false },
  { label: "70–79", from: 70, to: 80, count: 4, share: 40, tone: "warning" as const, holdsThreshold: true },
  { label: "80–89", from: 80, to: 90, count: 5, share: 50, tone: "success" as const, holdsThreshold: false },
];

describe("ScoreDistribution", () => {
  it("называет объём выборки и проходной балл", () => {
    render(<ScoreDistribution buckets={BUCKETS} completed={10} thresholdPercent={75} selection={FULL} />);

    expect(screen.getByText(/10 завершённых прохождений/)).toBeTruthy();
    expect(screen.getByText(/проходной балл 75 %/)).toBeTruthy();
  });

  it("говорит, что порога нет, а не молчит о нём", () => {
    // Молчание читается как «порог просто не поместился»: одноцветные столбики без подписи
    // выглядят сломанной диаграммой, а не опросником, который ничего не оценивает.
    render(<ScoreDistribution buckets={BUCKETS} completed={10} thresholdPercent={null} selection={FULL} />);

    expect(screen.getByText(/проходного балла нет/i)).toBeTruthy();
  });

  it.each([
    [{ kind: "points", value: 14 } as const, "10 завершённых прохождений · проходной балл 14 баллов"],
    [{ kind: "points", value: 12.5 } as const, "10 завершённых прохождений · проходной балл 12,5 балла"],
    [{ kind: "topics" } as const, "10 завершённых прохождений · сдачу решают темы, а не общий результат"],
  ])("names a pass mark that has no place on the percent scale: %o", (passMark, caption) => {
    // «Проходного балла нет: тест не выносит вердикта» used to stand here, although the test judged.
    render(
      <ScoreDistribution
        buckets={BUCKETS} completed={10} thresholdPercent={null} passMark={passMark} selection={FULL}
      />,
    );

    expect(screen.getByText(caption)).toBeTruthy();
    expect(screen.queryByText(/не выносит вердикта/)).toBeNull();
  });

  it("объясняет пустую сетку там, где результата в процентах нет", () => {
    // Адаптивный тест судят достигнутые уровни: процента у прохождения может не быть вовсе.
    // Пустые столбики под подписью «10 завершённых прохождений» читаются как поломка.
    render(
      <ScoreDistribution
        buckets={BUCKETS.map(b => ({ ...b, count: 0, share: 0 }))}
        completed={10}
        thresholdPercent={null}
        selection={FULL}
      />,
    );

    expect(screen.getByText(/результата в процентах/i)).toBeTruthy();
  });

  it("на пустой выборке говорит, что прохождений нет", () => {
    render(
      <ScoreDistribution
        buckets={BUCKETS.map(b => ({ ...b, count: 0, share: 0 }))}
        completed={0}
        thresholdPercent={70}
        selection={{ total: 0, filtered: false }}
      />,
    );

    expect(screen.getByText(/Прохождений пока нет/i)).toBeTruthy();
  });

  it.each([
    [{ measurement: true }, "Этот тест не оценивает ответы — распределять нечего."],
    [{ adaptive: true }, "Результат адаптивного теста — уровень, а не процент."],
  ])("names the reason by the kind of the test: %o", (kind, text) => {
    render(<ScoreDistribution buckets={BUCKETS} completed={10} thresholdPercent={70} selection={FULL} {...kind} />);

    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByText(/проходной балл/)).toBeNull();
  });
});

/** Summary of `n` passages around a mean, as the server gives it. */
function spreadOf(n: number, mean: number, max = 100) {
  return {
    n, mean, min: 0, max, q1: mean * 0.8, median: mean, q3: Math.min(max, mean * 1.2),
    whiskerLow: mean * 0.5, whiskerHigh: max, outliers: [],
  };
}

const one = (value: number) => ({ min: value, max: value });

const LAW: TopicView = {
  topicId: "t1", topicName: "Право и комплаенс",
  passedShare: 64.4, percents: spreadOf(486, 65.8), points: spreadOf(486, 13.16, 20),
  maxPoints: one(20), threshold: one(70), thresholdPoints: one(14), inSample: 486,
  subtopics: [{
    name: "Антикоррупция",
    passedShare: 58, percents: spreadOf(240, 63), points: spreadOf(240, 5, 8),
    maxPoints: one(8), threshold: one(70), thresholdPoints: one(5.6), inSample: 240,
  }],
};

/** A topic without subtopics, with the given fields changed. */
const plain = (over: Partial<TopicView> = {}): TopicView =>
  ({ ...LAW, topicId: "t2", topicName: "Охрана труда", subtopics: [], ...over });

/** Render the card for an ordinary test with ten observations as the minimum. */
function renderTopics(topics: TopicView[], over: Partial<TopicBreakdownProps> = {}) {
  const onOpenDelivery = vi.fn();
  render(
    <TopicBreakdown
      topics={topics} minObservations={10} adaptive={false} completed={486}
      selection={FULL} onOpenDelivery={onOpenDelivery} {...over}
    />,
  );
  return { onOpenDelivery };
}

/** Texts of the numeric cells of a row: passages, mean, reached, threshold. */
function numbersOf(name: string): string[] {
  const row = screen.getByText(name, { selector: "td *" }).closest("tr")!;
  return within(row).getAllByRole("cell").slice(2).map(cell => cell.textContent!.replace(/\u00a0/g, " "));
}

describe("TopicBreakdown", () => {
  it("has the agreed columns and no share of correct answers", () => {
    renderTopics([LAW]);

    expect(screen.getAllByRole("columnheader").map(th => {
      const term = th.querySelector(".tb-term-hint__term") ?? th;
      return term.textContent!.replace(/\u00a0/g, " ");
    })).toEqual([
      "Тема · подтема", "Распределение результатов0 %50 %100 %", "Прохождений", "Средний результат",
      "Достигли порога", "Порог темы",
    ]);
    expect(screen.queryByText(/доля верных|вердикт/i)).toBeNull();
  });

  it("prints whole percents of the topic and of the subtopic under it", () => {
    renderTopics([LAW]);

    expect(numbersOf("Право и комплаенс")).toEqual(["486", "66 %", "64 %", "70 %"]);
    expect(numbersOf("Антикоррупция")).toEqual(["240", "63 %", "58 %", "70 %"]);
  });

  it("prints points out of the maximum, the share of those who reached stays a percent", async () => {
    renderTopics([LAW]);
    await userEvent.click(screen.getByRole("button", { name: "В баллах" }));

    expect(screen.getByText("Распределение результатов, баллы")).toBeTruthy();
    expect(numbersOf("Право и комплаенс")).toEqual(["486", "13,2 из 20", "64 %", "14"]);
    expect(numbersOf("Антикоррупция")).toEqual(["240", "5 из 8", "58 %", "5,6"]);
  });

  it("names the range where the maximum differs between passages", async () => {
    renderTopics([plain({ maxPoints: { min: 16, max: 20 }, thresholdPoints: { min: 11.2, max: 14 } })]);
    await userEvent.click(screen.getByRole("button", { name: "В баллах" }));

    expect(numbersOf("Охрана труда")).toEqual(["486", "13,2максимум 16–20", "64 %", "11,2–14"]);
  });

  it("a threshold that differs is a range without a line on the plot", () => {
    renderTopics([plain({ threshold: { min: 60, max: 70 } })]);

    expect(numbersOf("Охрана труда")[3]).toBe("60–70 %");
    expect(document.querySelector("tbody .ou-boxplot__threshold")).toBeNull();
  });

  it("no threshold: dashes, however many passages there are", () => {
    renderTopics([plain({ passedShare: null, threshold: null, thresholdPoints: null })]);

    expect(numbersOf("Охрана труда")).toEqual(["486", "66 %", "—", "—"]);
  });

  it("too few passages: words instead of the mean, the share and the plot", () => {
    renderTopics([plain({ inSample: 7, percents: spreadOf(7, 60) })]);

    expect(numbersOf("Охрана труда")).toEqual(["7", "мало данных", "мало данных", "70 %"]);
    expect(screen.getByText("мало данных · 7 прохождений")).toBeTruthy();
  });

  it("questions of the topic were not delivered to anybody", () => {
    renderTopics([plain({ inSample: 0, passedShare: null, percents: null, points: null, maxPoints: null })]);

    expect(numbersOf("Охрана труда")).toEqual(["0", "—", "—", "70 %"]);
    expect(screen.getByText("вопросы темы не выдавались")).toBeTruthy();
  });

  it("in points a topic nobody was given has no scale to put the threshold on", async () => {
    renderTopics([plain({ inSample: 0, passedShare: null, percents: null, points: null, maxPoints: null })]);
    expect(document.querySelector("tbody .ou-boxplot__threshold")).not.toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "В баллах" }));

    expect(numbersOf("Охрана труда")[3]).toBe("14");
    expect(document.querySelector("tbody .ou-boxplot__threshold")).toBeNull();
  });

  it("collapses one topic and all of them", async () => {
    renderTopics([LAW, plain()]);

    await userEvent.click(screen.getByRole("button", { name: "Свернуть: Право и комплаенс" }));
    expect(screen.queryByText("Антикоррупция")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Развернуть все" }));
    expect(screen.getByText("Антикоррупция")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Свернуть все" }));
    expect(screen.queryByText("Антикоррупция")).toBeNull();
    expect(screen.getByRole("button", { name: "Развернуть: Право и комплаенс" }).getAttribute("aria-expanded")).toBe("false");
  });

  it("has nothing to collapse without subtopics", () => {
    renderTopics([plain()]);

    expect(screen.queryByRole("button", { name: /Свернуть/ })).toBeNull();
  });

  it("explains the plot in a window", async () => {
    renderTopics([LAW]);
    await userEvent.click(screen.getByRole("button", { name: "Как читать график?" }));

    const dialog = screen.getByRole("dialog", { name: "Как читать график" });
    expect(within(dialog).getByText("Выбросы")).toBeTruthy();
    await userEvent.click(within(dialog).getAllByRole("button", { name: "Закрыть" }).at(-1)!);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("an adaptive test leads to the levels instead of the table", async () => {
    const { onOpenDelivery } = renderTopics([LAW], { adaptive: true });

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText(/достигнутый уровень/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Открыть «Выдачу»" }));
    expect(onOpenDelivery).toHaveBeenCalledOnce();
  });

  it("says why there is nothing to show", () => {
    renderTopics([LAW], { completed: 0, selection: { total: 0, filtered: true } });

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("Под условия фильтра не попало ни одного прохождения.")).toBeTruthy();
  });
});

describe("emptySelectionText", () => {
  it.each([
    [{ total: 0, filtered: false }, "Прохождений пока нет."],
    [{ total: 0, filtered: true }, "Под условия фильтра не попало ни одного прохождения."],
    [{ total: 3, filtered: false }, "Завершённых прохождений пока нет."],
    [{ total: 3, filtered: true }, "Среди отобранных прохождений нет завершённых."],
  ])("%o", (selection, text) => {
    expect(emptySelectionText(selection)).toBe(text);
  });
});

describe("PassTrend", () => {
  const MONTHS = [
    { key: "2025-12", label: "декабрь 2025", attempts: 54, judged: 50, passed: 37, passRate: 74 },
    { key: "2026-01", label: "январь 2026", attempts: 7, judged: 6, passed: 5, passRate: 83.3 },
  ];

  /** Accessible names of the columns. */
  const columns = () => screen.getAllByRole("img").map(node => node.getAttribute("aria-label")!.replace(/\u00a0/g, " "));

  it("shows the amount and the share, and says where there is too little for the share", () => {
    render(<PassTrend points={MONTHS} minObservations={10} measurement={false} selection={FULL} />);

    expect(columns()).toEqual([
      "Декабрь 2025. Прохождений: 54. С исходом: 50. Успешных: 37 · 74 %",
      "Январь 2026. Прохождений: 7. С исходом: 6. Успешных: 5 · мало данных",
    ]);
    expect(document.querySelectorAll(".ou-barline__dot")).toHaveLength(1);
    expect(screen.getByText("По месяцам начала прохождения")).toBeTruthy();
    expect(screen.getByText("дек 2025")).toBeTruthy();
    expect(screen.getByText("янв 2026")).toBeTruthy();
  });

  it("keeps the bars of a test that judges nobody", () => {
    render(<PassTrend points={MONTHS} minObservations={10} measurement selection={FULL} />);

    expect(columns()).toEqual(["Декабрь 2025. Прохождений: 54", "Январь 2026. Прохождений: 7"]);
    expect(document.querySelector(".ou-barline__dot")).toBeNull();
    expect(screen.queryByText(/доля успешных/)).toBeNull();
    expect(screen.getByText("Прохождения по месяцам начала")).toBeTruthy();
  });

  it("says why there is nothing to show", () => {
    render(<PassTrend points={[]} minObservations={10} measurement={false} selection={{ total: 0, filtered: false }} />);

    expect(screen.getByText("Прохождений пока нет.")).toBeTruthy();
  });
});

/**
 * План сверки 5.9: деления оси долей — целые проценты. Четыре равных шага от 37 % давали
 * 9,25 / 18,5 / 27,75, и подписи обрезались левым полем диаграммы.
 */
describe("shareAxis — круглые деления оси", () => {
  it("при 37 % — шаг 10, верх 50: над столбиком остаётся место для подписи", () => {
    expect(shareAxis(37)).toEqual({ max: 50, ticks: [0, 10, 20, 30, 40, 50] });
  });

  it("верх оси не ниже самого высокого столбика плюс полшага", () => {
    for (const top of [4, 12, 22, 37, 44, 58, 81]) {
      const { max, ticks } = shareAxis(top);
      const step = ticks[1] - ticks[0];
      expect(max - top).toBeGreaterThanOrEqual(step / 2);
    }
  });

  it("низкие столбики — шаг 5", () => {
    expect(shareAxis(12)).toEqual({ max: 15, ticks: [0, 5, 10, 15] });
    expect(shareAxis(8)).toEqual({ max: 15, ticks: [0, 5, 10, 15] });
  });

  it("высокие — шаг 20 и не выше 100 %", () => {
    expect(shareAxis(97)).toEqual({ max: 100, ticks: [0, 20, 40, 60, 80, 100] });
  });

  it("все деления — целые числа", () => {
    for (const top of [1, 7, 23, 37, 49, 51, 66, 100]) {
      expect(shareAxis(top).ticks.every(Number.isInteger)).toBe(true);
    }
  });
});
