/**
 * @module components/__tests__/bar-line-chart.test
 * @description `BarLineChart` of the ui-kit: bars and points share the middle of a column, the line
 * breaks on a missing rate, the numbers do not cover each other, the hint opens from the keyboard.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { BarChart, BarLineChart, type BarLinePoint } from "@skillum/ui-kit";

const point = (id: string, bar: number, line: number | null, over: Partial<BarLinePoint> = {}): BarLinePoint => ({
  id, label: `Месяц ${id}`, axisLabel: id, bar, line, details: [["Прохождений", String(bar)]], ...over,
});
const draw = (points: BarLinePoint[], lineName: string | undefined = "доля", width = 1000) =>
  render(<BarLineChart title="Динамика" barName="прохождений" lineName={lineName} points={points} width={width} />).container;
const num = (node: Element | null | undefined, name: string) => Number(node?.getAttribute(name));
const labels = (root: Element, ink: "bar" | "line") =>
  [...root.querySelectorAll(`.ou-barline__label.ou-barline__ink--${ink}`)];

describe("<BarLineChart>", () => {
  it("точка линии стоит над серединой своего столбца", () => {
    const root = draw([point("a", 10, 60), point("b", 20, 70), point("c", 30, 80)]);
    const bars = [...root.querySelectorAll(".ou-barline__bar")].map(bar => num(bar, "x") + num(bar, "width") / 2);
    const dots = [...root.querySelectorAll(".ou-barline__dot")].map(dot => num(dot, "cx"));
    dots.forEach((x, i) => expect(x).toBeCloseTo(bars[i], 5));
  });

  it("столбцы не поднимаются выше середины поля, верх шкалы — удвоенное круглое число", () => {
    const root = draw([point("a", 103, 82)]);
    const ticks = [...root.querySelectorAll(".ou-chart__axis-y.ou-barline__ink--bar text")].map(t => t.textContent);
    expect(ticks).toEqual(["0", "120", "240"]);
    const grid = [...root.querySelectorAll(".ou-chart__grid, .ou-chart__grid-strong")].map(line => num(line, "y1"));
    expect(num(root.querySelector(".ou-barline__bar"), "y")).toBeGreaterThan(grid[1]);
  });

  it("линия рвётся там, где доли нет", () => {
    const root = draw([point("a", 10, 60), point("b", 0, null), point("c", 30, 80), point("d", 30, 80)]);
    expect(root.querySelector(".ou-barline__line")!.getAttribute("d")!.match(/M/g)).toHaveLength(2);
    expect(root.querySelectorAll(".ou-barline__dot")).toHaveLength(3);
  });

  it("без линии остаются столбцы во всю высоту, без правой шкалы и легенды", () => {
    const root = render(<BarLineChart title="Динамика" barName="прохождений" points={[point("a", 100, null)]} />).container;
    expect(root.querySelector(".ou-barline__line, .ou-chart__legend, .ou-barline__ink--line")).toBeNull();
    const grid = [...root.querySelectorAll(".ou-chart__grid")].map(line => num(line, "y1"));
    expect(num(root.querySelector(".ou-barline__bar"), "y")).toBeCloseTo(Math.min(...grid), 5);
  });

  it("the middle of the scale is a whole number, so every grid line is labelled", () => {
    for (const [bar, ticks] of [[24, ["0", "15", "30"]], [1, ["0", "1", "2"]], [103, ["0", "60", "120"]]] as const) {
      const { container, unmount } = render(<BarLineChart title="Динамика" barName="прохождений" points={[point("a", bar, null)]} />);
      expect([...container.querySelectorAll(".ou-chart__axis-y text")].map(t => t.textContent)).toEqual(ticks);
      unmount();
    }
  });

  it("число стоит над столбцом, а при встрече с линией — у его основания", () => {
    const root = draw([point("a", 100, 90), point("b", 100, 48)]);
    const [free, met] = labels(root, "bar");
    const top = num(root.querySelector(".ou-barline__bar"), "y");
    expect(num(free, "y")).toBeLessThan(top);
    expect(num(met, "y")).toBeGreaterThan(top);
  });

  it("пустой месяц подписан нулём, столбца у него нет", () => {
    const root = draw([point("a", 0, null), point("b", 5, null)]);
    expect(labels(root, "bar").map(l => l.textContent)).toEqual(["0", "5"]);
    expect(root.querySelectorAll(".ou-barline__bar")).toHaveLength(1);
  });

  it("на 36 месяцах чисел нет, подписи прорежены, годы названы, столбцы все", () => {
    const months = Array.from({ length: 36 }, (_, i) =>
      point(`m${i}`, 5, 70, i % 12 === 10 ? { axisLabel: `янв ${2025 + Math.floor(i / 12)}`, major: true } : { axisLabel: "мар" }));
    const root = draw(months, "доля", 900);
    const axis = [...root.querySelectorAll(".ou-chart__axis-x text")].map(t => t.textContent);
    expect(root.querySelectorAll(".ou-barline__bar")).toHaveLength(36);
    expect(labels(root, "bar")).toHaveLength(0);
    expect(axis.length).toBeLessThan(36);
    expect(axis).toEqual(expect.arrayContaining(["янв 2025", "янв 2026", "янв 2027"]));
  });

  it("один месяц и пустой набор не ломают геометрию", () => {
    expect(draw([point("a", 1, null)]).innerHTML).not.toContain("NaN");
    expect(draw([]).innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("месяц назван для чтения с экрана, подсказка открывается фокусом и закрывается Esc", () => {
    draw([point("a", 10, 60)]);
    const column = screen.getByRole("img", { name: "Месяц a. Прохождений: 10" });
    fireEvent.focus(column);
    expect(document.querySelector(".ou-boxplot__hint")).toHaveTextContent("Месяц a");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(document.querySelector(".ou-boxplot__hint")).toBeNull();
  });
});

describe("<BarChart>", () => {
  it("рисует линию порога один раз", () => {
    const { container } = render(
      <BarChart categories={["a"]} series={[{ id: "s", label: "s", data: [1] }]} xMarker={{ position: 0.7, label: "порог" }} />,
    );
    expect(container.querySelectorAll(".ou-chart__marker")).toHaveLength(1);
  });
});
