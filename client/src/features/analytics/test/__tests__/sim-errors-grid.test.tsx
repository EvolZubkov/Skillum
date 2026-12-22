/**
 * @module features/analytics/test/__tests__/sim-errors-grid.test
 * @description «Типичные ошибки» of the scenario analytics (wireframe `docs/wireframes/sim-scenario-analytics.html`,
 * stage К1, decision 136): a «Неверная команда» row shows the normalized line, its chevron opens the lines as typed
 * with the number of participants under it, other rows keep their look.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ErrorsGrid, type SimulationStatsView } from "../simulation-analytics";

const errors: SimulationStatsView["errors"] = [
  {
    kind: "command", text: "ls -n 7", where: "консоль «Маршрутизатор» · Терминал", runs: 4,
    lines: [{ line: "ls -n 7", participants: 2 }, { line: "ls  -n   7", participants: 1 }],
  },
  { kind: "trap", text: "Удалили документ", where: "Входящие", runs: 1 },
];

describe("ErrorsGrid", () => {
  it("ряд неверной команды раскрывается исходными строками с числом участников и сворачивается", () => {
    render(<ErrorsGrid errors={errors} withProtocol={10} />);
    expect(screen.getByText("Неверная команда")).toBeTruthy();
    expect(screen.getByText("Ловушка")).toBeTruthy();
    expect(screen.queryByText("участников 2")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Показать исходные строки" }));
    expect(screen.getByText("участников 2")).toBeTruthy();
    expect(screen.getByText("участников 1")).toBeTruthy();
    // The line as typed keeps its spaces.
    expect(screen.getAllByText((_, el) => el?.textContent === "ls  -n   7").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Свернуть исходные строки" }));
    expect(screen.queryByText("участников 2")).toBeNull();
  });
});
