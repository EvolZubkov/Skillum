/**
 * @module features/analytics/test/__tests__/item-rest.test
 * @description The six looks of the discrimination cell and the hint of each one (sketch
 * approved/analytics-questions.html, states main and hints).
 */
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ItemRestValue, itemRestCaption, type ItemRestView } from "../item-rest";

const view = (over: Partial<ItemRestView> = {}): ItemRestView => ({
  itemRest: 0.34, itemRestPassages: 268, itemRestGap: null, observations: 268, ...over,
});

/** Visible text and the hint (kept in the markup for screen readers) of one cell. */
function cell(over: Partial<ItemRestView> = {}) {
  const { container } = render(<ItemRestValue view={view(over)} />);
  const hint = container.querySelector(".ou-sr-only")!;
  const text = (container.textContent ?? "").replace(hint.textContent ?? "", "").replace(/ /g, " ");
  return { text, hint: (hint.textContent ?? "").replace(/ /g, " ") };
}

describe("ItemRestValue", () => {
  it("N от 100: число и N рядом, коэффициент назван устойчивым", () => {
    expect(cell()).toEqual({
      text: "0,34 (N = 268)",
      hint: "Корреляция балла за вопрос с баллом за остальные вопросы этой же темы. Вошли 268 из 268 прохождений с этим вопросом. По 100 прохождениям и больше коэффициент устойчив.",
    });
  });

  it("часть прохождений отсеяна правилом трёх вопросов — подсказка говорит сколько", () => {
    expect(cell({ itemRestPassages: 190 }).hint).toContain("Вошли 190 из 268 прохождений с этим вопросом.");
  });

  it("N от 30 до 99: число с пометкой «Ориентировочно»", () => {
    expect(cell({ itemRest: 0.24, itemRestPassages: 64, observations: 64 })).toEqual({
      text: "0,24 (N = 64)Ориентировочно",
      hint: "Посчитано по 64 прохождениям. Пока их меньше 100, коэффициент может заметно измениться.",
    });
    expect(cell({ itemRestPassages: 99, observations: 120 }).hint).toContain("Вошли 99 из 120");
    expect(cell({ itemRestPassages: 100 }).text).not.toContain("Ориентировочно");
  });

  it("N меньше 30: «мало данных» и сколько нужно", () => {
    expect(cell({ itemRest: null, itemRestPassages: 22, itemRestGap: "fewPassages", observations: 22 })).toEqual({
      text: "мало данныхN = 22, нужно 30",
      hint: "Число появится с 30 прохождений: на меньшей выборке оно случайно. Вопрос выдан в 22 прохождениях, все они вошли в расчёт.",
    });
    expect(cell({ itemRest: null, itemRestPassages: 12, itemRestGap: "fewPassages", observations: 80 }).hint)
      .toContain("Вопрос выдан в 80 прохождениях, в расчёт вошли 12: в остальных выдано меньше трёх вопросов темы.");
  });

  it("вопрос ещё не выдавался: подсказка не говорит «все они вошли»", () => {
    expect(cell({ itemRest: null, itemRestPassages: 0, itemRestGap: "fewPassages", observations: 0 }).hint)
      .toBe("Число появится с 30 прохождений: на меньшей выборке оно случайно. Вопрос ещё не выдавался.");
  });

  it("в теме выдают меньше трёх вопросов: прочерк с причиной", () => {
    const { text, hint } = cell({ itemRest: null, itemRestPassages: 0, itemRestGap: "shortTopic" });
    expect(text).toBe("—в теме выдают меньше 3 вопросов");
    expect(hint).toBe("Связь с темой измеряют, когда участнику выдали не меньше трёх её вопросов. Здесь выдают меньше. По всему тесту вместо темы коэффициент не считается.");
  });

  it("балл у всех одинаковый: прочерк с причиной", () => {
    const { text, hint } = cell({ itemRest: null, itemRestGap: "flatScore" });
    expect(text).toBe("—балл у всех одинаковый");
    expect(hint).toContain("Вошли 268 из 268");
  });
});

describe("itemRestCaption", () => {
  it("подпись плитки: тема, N и ориентир либо причина прочерка", () => {
    const plain = (text: string) => text.replace(/ /g, " ");
    expect(plain(itemRestCaption(view(), "Право"))).toBe("в теме «Право» · N = 268 · хорошо от 0,30");
    expect(plain(itemRestCaption(view({ itemRestPassages: 64 }), "Право"))).toBe("в теме «Право» · N = 64, ориентировочно · хорошо от 0,30");
    expect(plain(itemRestCaption(view(), undefined))).toBe("N = 268 · хорошо от 0,30");
    expect(itemRestCaption(view({ itemRest: null, itemRestGap: "shortTopic" }), "Право")).toBe("не считается: в теме выдают меньше 3 вопросов");
    expect(itemRestCaption(view({ itemRest: null, itemRestGap: "flatScore" }), "Право")).toBe("не считается: балл у всех одинаковый");
    expect(plain(itemRestCaption(view({ itemRest: null, itemRestPassages: 22, itemRestGap: "fewPassages" }), "Право"))).toBe("N = 22, нужно 30 прохождений");
  });
});
