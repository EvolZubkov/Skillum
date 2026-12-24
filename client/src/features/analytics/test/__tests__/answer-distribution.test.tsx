/**
 * @module features/analytics/test/__tests__/answer-distribution.test
 * @description Э4а: распределение ответов — цвета, сводка и легенда у всех типов вопросов.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NoValue } from "../no-value";
import { colorize, compactModel, CompactDistribution, type CompactModel } from "../answer-distribution";

const bar = (model: CompactModel | null) => {
  if (!model || model.kind !== "bar") throw new Error("ожидалась полоса");
  return model;
};

describe("colorize", () => {
  it("цвет закреплён за вариантом, верный — зелёный, у оцениваемого бирюзового нет", () => {
    const options = colorize([
      { label: "A", share: 10 }, { label: "B", share: 50, correct: true }, { label: "C", share: 40, correct: false },
      ...Array.from({ length: 6 }, (_, i) => ({ label: `D${i}`, share: 0, correct: false })),
    ]);
    expect(options[1].color).toBe("var(--ou-success-default)");
    expect(options[0].color).toBe("var(--ou-cat-business)");
    expect(options[2].color).toBe("var(--ou-cat-bti)");
    expect(options.some(o => o.color === "var(--ou-cat-b2o)")).toBe(false);
  });

  it("у опросника палитра целиком, сумма — серая", () => {
    const options = colorize([
      ...Array.from({ length: 7 }, (_, i) => ({ label: `G${i}`, share: 10 })),
      { label: "ещё", share: 30, rest: true },
    ]);
    expect(options[6].color).toBe("var(--ou-cat-b2o)");
    expect(options[7].color).toBe("var(--ou-border-strong)");
  });
});

describe("compactModel", () => {
  it("выбор: все варианты по убыванию доли, у каждого число и процент, невыбранный — «0 (0 %)»", () => {
    const model = bar(compactModel({
      questionType: "single",
      spread: { answered: 262, options: [
        { label: "Проверка", count: 110, share: 42, correct: true }, { label: "Журнал", count: 0, share: 0, correct: false },
        { label: "Подарок", count: 89, share: 34, correct: false }, { label: "Обучение", count: 60, share: 22.9, correct: false },
        { label: "Опрос", count: 2, share: 0.8, correct: false }, { label: "Беседа", count: 1, share: 0.4, correct: false },
      ] },
    }));
    expect(model.rows?.map(o => `${o.label} ${o.value}`)).toEqual([
      "Проверка 110 (42\u00a0%)", "Подарок 89 (34\u00a0%)", "Обучение 60 (23\u00a0%)",
      "Опрос 2 (<\u00a01\u00a0%)", "Беседа 1 (<\u00a01\u00a0%)", "Журнал 0 (0\u00a0%)",
    ]);
  });

  it("короткий ответ: пять частых написаний, остальное — последней серой строкой с числом", () => {
    const options = Array.from({ length: 8 }, (_, i) => ({ label: `w${i}`, count: 20 - i, share: 20 - i, correct: i === 0 }));
    const model = bar(compactModel({ questionType: "short", spread: { answered: 100, options } }));
    expect(model.rows).toHaveLength(6);
    expect(model.rows![5]).toMatchObject({
      label: "ещё 3 написания", value: "42 (42\u00a0%)", rest: true, color: "var(--ou-border-strong)",
    });
  });

  it("распределение баллов: число — сумма баллов, отданных утверждению", () => {
    const model = bar(compactModel({
      questionType: "allocation",
      spread: { answered: 209, options: [{ label: "Задачи", count: 711, share: 34 }, { label: "Доход", count: 1379, share: 66 }] },
    }));
    expect(model.rows?.map(o => o.value)).toEqual(["1379\u00a0б. (66\u00a0%)", "711\u00a0б. (34\u00a0%)"]);
  });

  it("сценарий: исходы в своём порядке, все пять", () => {
    const keys = ["success", "partial", "fail", "exited", "timeout"];
    const model = bar(compactModel({
      questionType: "simulation",
      spread: { answered: 10, options: keys.map((key, i) => ({ key, label: key, count: i, share: i * 10 })) },
    }));
    expect(model.rows?.map(o => o.label)).toEqual(keys);
  });

  it("сопоставление: верные пары и худшая пара — числом и долей", () => {
    const model = bar(compactModel({
      questionType: "matching",
      units: { type: "matching", observations: 50, share: 0.73, correctUnits: 73, totalUnits: 100, units: [
        { index: 0, label: "Приказы", reference: "75 лет", count: 32, share: 0.64, bottomShare: null, topShare: null, mistake: null },
        { index: 1, label: "Журнал", reference: "10 лет", count: 41, share: 0.82, bottomShare: null, topShare: null, mistake: null },
      ] },
    }));
    expect(model.summary).toBe("пары верно — 73 из 100 (73\u00a0%) · хуже всех: Приказы — 32 из 50 (64\u00a0%)");
    expect(model.options.map(o => o.label)).toEqual(["пары верно", "пары неверно"]);
  });

  it("пропуски: та же запись, единственная единица «худшей» не называется", () => {
    const model = bar(compactModel({
      questionType: "short",
      units: { type: "blanks", observations: 20, share: 0.5, correctUnits: 10, totalUnits: 20, units: [
        { index: 0, label: "первый пропуск", reference: null, count: 10, share: 0.5, bottomShare: null, topShare: null, mistake: null },
      ] },
    }));
    expect(model.summary).toBe("пропуски верно — 10 из 20 (50\u00a0%)");
  });

  it("развёрнутый ответ — сводка, читать на странице вопроса", () => {
    const model = compactModel({ questionType: "long", volume: { answered: 34, medianLength: 412, minLength: 38, maxLength: 1920 } });
    expect(model).toEqual({ kind: "volume", summary: "34 ответа · медиана 412 знаков (от 38 до 1920) · читать — на странице вопроса" });
  });

  it("считать не из чего — null", () => {
    expect(compactModel({ questionType: "single", spread: null })).toBeNull();
  });
});

describe("CompactDistribution", () => {
  it("число и процент видны сразу, без наведения и легенды", () => {
    const model = compactModel({ questionType: "scale", spread: { answered: 10, options: [{ label: "Согласен", count: 6, share: 60 }, { label: "Не согласен", count: 4, share: 40 }] } })!;
    const { container } = render(<CompactDistribution model={model} />);
    expect(screen.getByText("6 (60 %)")).toBeTruthy();
    expect(screen.getByText("Согласен").getAttribute("title")).toBe("Согласен");
    fireEvent.mouseEnter(container.firstElementChild!);
    expect(document.querySelector(".tb-float-hint")).toBeNull();
  });
});

describe("NoValue", () => {
  it("«мало данных» называет, сколько не хватает, и порог в подсказке", () => {
    const { container } = render(<NoValue kind="insufficient" need={10} have={6} />);
    expect(container.textContent).toContain("мало данных");
    expect(container.textContent).toContain("ещё 4");
    expect(container.textContent).toContain("Число появится с 10 наблюдений");
  });

  it("«не применимо» объясняет причину", () => {
    const { container } = render(<NoValue kind="notApplicable" />);
    expect(container.textContent).toContain("не применимо");
    expect(container.textContent).toContain("нет автоматической оценки");
  });
});
