/**
 * @module components/__tests__/box-plot.test
 * @description `BoxPlot` of the ui-kit: geometry in percent of the scale, the states without a box,
 * the hint reachable from the keyboard. The component draws a ready summary and counts nothing.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { BoxPlot, BoxPlotAxis, BoxPlotLegend, type BoxPlotSpread } from "@skillum/ui-kit";
import { summariseSpread } from "@shared/analytics/spread";

const SPREAD: BoxPlotSpread = {
  n: 486, min: 10, q1: 55, median: 65, mean: 65.83, q3: 80, max: 100,
  whiskerLow: 20, whiskerHigh: 100, outliers: [{ value: 10, count: 1 }, { value: 15, count: 1 }],
};

const one = (spread: BoxPlotSpread | null) => [{ id: "all", spread }];
const attrs = (node: Element | null, ...names: string[]) => names.map(name => node?.getAttribute(name));

describe("<BoxPlot>", () => {
  it("ставит ящик, медиану, усы и выбросы в процентах шкалы", () => {
    const { container } = render(<BoxPlot title="Право" series={one(SPREAD)} threshold={70} />);
    expect(attrs(container.querySelector(".ou-boxplot__box"), "x", "width")).toEqual(["55%", "25%"]);
    expect(attrs(container.querySelector(".ou-boxplot__median"), "x1")).toEqual(["65%"]);
    const whiskers = [...container.querySelectorAll(".ou-boxplot__whisker")].map(line => attrs(line, "x1", "x2"));
    expect(whiskers).toEqual([["20%", "55%"], ["20%", "20%"], ["80%", "100%"], ["100%", "100%"]]);
    expect([...container.querySelectorAll(".ou-boxplot__outlier")].map(c => c.getAttribute("cx"))).toEqual(["10%", "15%"]);
    expect(attrs(container.querySelector(".ou-boxplot__threshold"), "x1", "x2")).toEqual(["70%", "70%"]);
  });

  it("без порога нет и черты", () => {
    const { container } = render(<BoxPlot title="Право" series={one(SPREAD)} />);
    expect(container.querySelector(".ou-boxplot__threshold")).toBeNull();
  });

  it("шкала в баллах — от нуля до максимума строки, с подписанными краями", () => {
    const { container } = render(
      <BoxPlot title="Право" max={20} unit="" showRange threshold={14}
        series={one({ ...SPREAD, q1: 11, median: 13, q3: 16, whiskerLow: 4, whiskerHigh: 20, max: 20, outliers: [] })} />,
    );
    expect(attrs(container.querySelector(".ou-boxplot__box"), "x", "width")).toEqual(["55%", "25%"]);
    expect(attrs(container.querySelector(".ou-boxplot__threshold"), "x1")).toEqual(["70%"]);
    expect([...container.querySelectorAll(".ou-boxplot__range")].map(n => n.textContent)).toEqual(["0", "20"]);
  });

  it("ус внутри ящика не рисуется", () => {
    // [0, 0, 0, 100 …]: верхняя граница усов 0 меньше Q3 = 25 — рисовать нечего.
    const { container } = render(
      <BoxPlot title="Право" series={one({ ...summariseSpread([0, 0, 0, 100])!, n: 40 })} />,
    );
    expect(container.querySelectorAll(".ou-boxplot__whisker")).toHaveLength(0);
    expect(attrs(container.querySelector(".ou-boxplot__box"), "x", "width")).toEqual(["0%", "25%"]);
  });

  it("ящик нулевой ширины остаётся чертой медианы", () => {
    const { container } = render(<BoxPlot title="Право" series={one(summariseSpread(Array(20).fill(75)))} />);
    expect(attrs(container.querySelector(".ou-boxplot__box"), "width")).toEqual(["0%"]);
    expect(attrs(container.querySelector(".ou-boxplot__median"), "x1")).toEqual(["75%"]);
  });

  it("меньше границы — «мало данных» с числом прохождений, минимум и максимум в подсказке", () => {
    const { container } = render(
      <BoxPlot title="Право" threshold={70} series={one({ ...SPREAD, n: 7, min: 40, max: 60 })} />,
    );
    expect(container.querySelector(".ou-boxplot__box")).toBeNull();
    expect(screen.getByText("мало данных · 7 прохождений")).toBeTruthy();
    const line = screen.getByRole("img");
    expect(line.getAttribute("aria-label")).toBe("Право. Мало данных, прохождений 7. Порог 70 %");
    fireEvent.focus(line);
    const hint = document.querySelector<HTMLElement>(".ou-boxplot__hint")!;
    expect(within(hint).getByText("40 – 60 %")).toBeTruthy();
    expect(within(hint).queryByText("Медиана")).toBeNull();
  });

  it("граница «мало данных» приходит снаружи", () => {
    const { container } = render(<BoxPlot title="Право" minObservations={3} series={one({ ...SPREAD, n: 7 })} />);
    expect(container.querySelector(".ou-boxplot__box")).not.toBeNull();
  });

  it("прохождений нет — надпись без подсказки", () => {
    render(<BoxPlot title="Право" emptyLabel="вопросы темы не выдавались" series={one(null)} />);
    expect(screen.getByText("вопросы темы не выдавались")).toBeTruthy();
    const line = screen.getByRole("img");
    expect(line.hasAttribute("tabindex")).toBe(false);
    fireEvent.mouseEnter(line);
    expect(document.querySelector(".ou-boxplot__hint")).toBeNull();
  });

  it("четыре группы стоят каждая на своей линии, и линия без данных остаётся на месте", () => {
    const { container } = render(
      <BoxPlot title="Итог" threshold={70} series={[
        { id: "a", label: "Розница", spread: SPREAD },
        { id: "b", label: "Отдел продаж", spread: null },
        { id: "c", label: "Логистика", spread: SPREAD },
        { id: "d", label: "Бэк-офис", spread: { ...SPREAD, n: 7 } },
      ]} />,
    );
    expect(container.querySelector("svg")!.getAttribute("height")).toBe("84");
    expect([...container.querySelectorAll(".ou-boxplot__box")].map(b => b.getAttribute("y"))).toEqual(["6", "46"]);
    expect(container.querySelectorAll("g.ou-boxplot__series--3")).toHaveLength(1);
    expect(screen.getAllByRole("img").map(n => n.getAttribute("aria-label")!.split(". ")[1]))
      .toEqual(["Розница", "Отдел продаж", "Логистика", "Бэк-офис"]);
  });

  it("цвет группы задаёт вызывающий: он не зависит от места линии", () => {
    const { container } = render(
      <BoxPlot title="Итог" series={[
        { id: "a", label: "Розница", spread: SPREAD, tone: 3 },
        { id: "b", label: "Офис", spread: SPREAD },
      ]} />,
    );
    expect([...container.querySelectorAll("svg g")].map(g => g.getAttribute("class")))
      .toEqual(["ou-boxplot__series--3", "ou-boxplot__series--2"]);
    const legend = render(<BoxPlotLegend groups={[{ id: "a", label: "Розница", tone: 4 }, { id: "b", label: "Офис" }]} />);
    expect([...legend.container.querySelectorAll(".ou-boxplot__swatch")].map(n => n.className.match(/series--(\d)/)![1]))
      .toEqual(["4", "2"]);
  });

  it("подсказка открывается фокусом, закрывается Esc и уходом фокуса", () => {
    render(<BoxPlot title="Право" threshold={70} series={one(SPREAD)} />);
    const line = screen.getByRole("img");
    expect(line.getAttribute("aria-label")).toBe(
      "Право. Прохождений 486, среднее 65,8 %, медиана 65 %, средняя половина от 55 до 80 %, "
      + "усы от 20 до 100 %, выбросов 2. Порог 70 %",
    );
    const rows = () => [...document.querySelectorAll(".ou-boxplot__hint .ou-chart__tooltip-row")]
      .map(row => [...row.children].map(cell => cell.textContent).join(": "));

    fireEvent.focus(line);
    expect(rows()).toEqual([
      "Прохождений: 486", "Среднее: 65,8 %", "Медиана: 65 %",
      "Нижний квартиль, Q1: 55 %", "Верхний квартиль, Q3: 80 %", "Границы усов: 20 – 100 %",
      "Выбросы: 2: 10 %, 15 %", "Минимум, максимум: 10 – 100 %", "Порог: 70 %",
    ]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(rows()).toEqual([]);
    fireEvent.focus(line);
    fireEvent.blur(line);
    expect(rows()).toEqual([]);
  });

  it("много разных выбросов — количество и диапазон", () => {
    const outliers = [60, 70, 90, 100].map(value => ({ value, count: 10 }));
    render(<BoxPlot title="Право" series={one({ ...SPREAD, outliers })} />);
    fireEvent.focus(screen.getByRole("img"));
    expect(screen.getByText("40: от 60 до 100 %")).toBeTruthy();
  });
});

describe("<BoxPlotAxis> и <BoxPlotLegend>", () => {
  it("ось подписывает деления там же, где их рисует график", () => {
    const { container } = render(<BoxPlotAxis />);
    expect([...container.querySelectorAll(".ou-boxplot__tick")].map(n => n.textContent)).toEqual(["0 %", "50 %", "100 %"]);
  });

  it("легенда одной группы объясняет части графика, легенда нескольких — называет группы", () => {
    const { rerender } = render(<BoxPlotLegend thresholdLabel="порог темы" />);
    for (const text of ["средняя половина результатов", "медиана", "усы", "выбросы", "порог темы"]) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    rerender(<BoxPlotLegend groups={[{ id: "a", label: "Розница" }, { id: "b", label: "Логистика" }]} thresholdLabel={null} />);
    expect(screen.getByText("Логистика")).toBeTruthy();
    expect(screen.queryByText("медиана")).toBeNull();
    expect(screen.queryByText("порог")).toBeNull();
  });
});
