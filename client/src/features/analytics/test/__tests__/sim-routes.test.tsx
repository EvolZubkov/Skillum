/**
 * @module features/analytics/test/__tests__/sim-routes.test
 * @description Step П6, task 3 (wireframe `docs/wireframes/sim-scenario-analytics.html`, state 2.1): the «Маршруты»
 * tab — the routes table with «Вне маршрутов» and «Не дошли до финала», the flows by scenes with the stage choice and
 * the «Другие пути» tail, the empty state without a protocol, the tab in the address with its own request.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { RoutesView, type SimulationRoutesView } from "../sim-routes";
import { SimulationAnalytics, type SimulationStatsView } from "../simulation-analytics";

const BASE = "/api/analytics/tests/t1/questions/q1/simulation";

function routesView(extra: Partial<SimulationRoutesView> = {}): SimulationRoutesView {
  const step = (title: string, prefixRuns: number, repeat = 1) => ({ title, repeat, prefixRuns });
  return {
    runs: 214,
    withProtocol: 184,
    routes: [
      { id: "btn", title: "Кнопка «Создать»", device: null, rating: 1, index: 0, runs: 96, efficiency: 0.86, cost: 13, routeCost: 11, durationMs: 140_000 },
      { id: "menu", title: "Меню «Файл»", device: "Ноутбук WXGA", rating: 0.8, index: 1, runs: 31, efficiency: 0.66, cost: 15, routeCost: 12, durationMs: 168_000 },
    ],
    offRoutes: { runs: 11, efficiency: 0.52, cost: 19, optimum: 10, durationMs: 211_000 },
    unfinished: { runs: 30, durationMs: 182_000 },
    stages: [{ id: "reg", title: "Регистрация" }],
    flows: {
      "": {
        runs: 184,
        paths: [
          { steps: [step("Рабочий стол", 184), step("Карточка документа", 120, 3)], runs: 70, end: { kind: "route", title: "Кнопка «Создать»", index: 0 } },
          { steps: [step("Рабочий стол", 184), step("Входящие", 20)], runs: 9, end: { kind: "outcome", outcome: "exited", label: "Вышли досрочно" } },
        ],
        others: { paths: 31, runs: 40, maxShare: 0.016 },
      },
      reg: {
        runs: 150,
        paths: [{ steps: [step("Карточка документа", 150)], runs: 150, end: { kind: "off" } }],
        others: null,
      },
    },
    ...extra,
  };
}

function renderView(data: SimulationRoutesView) {
  return render(<RoutesView data={data} />);
}

describe("вкладка «Маршруты» (П6, задача 3)", () => {
  it("маршруты: оценка, доля, эффективность, стоимость против маршрута, время; служебные ряды", () => {
    renderView(routesView());
    expect(screen.getByText("Каким путём дошли до финала · 184 прогона с протоколом из 214")).toBeTruthy();
    expect(screen.getByText("Меню «Файл»")).toBeTruthy();
    // П6-4: two devices in the cut — the route says whose it is.
    expect(screen.getByText("Ноутбук WXGA")).toBeTruthy();
    expect(screen.getByText("0,8")).toBeTruthy();
    expect(screen.getByText("0,86")).toBeTruthy();
    expect(screen.getByText("13 из 11")).toBeTruthy();
    expect(screen.getByText("2:20")).toBeTruthy();
    expect(screen.getByText("дошли до финала, но не всеми вехами одного маршрута")).toBeTruthy();
    expect(screen.getByText("19 из 10")).toBeTruthy();
    expect(screen.getByText("вышли досрочно, время, провал")).toBeTruthy();
    expect(screen.getByText("3:02")).toBeTruthy();
  });

  it("сценарий без маршрутов — блока «Маршруты» нет, «Потоки» остаются", () => {
    renderView(routesView({ routes: [] }));
    expect(screen.queryByText("Маршрут")).toBeNull();
    expect(screen.getByText("Потоки")).toBeTruthy();
  });

  it("потоки: цепочка с повтором, исход, хвост «Другие пути»; подсказка шага — прогоны тем же путём", () => {
    renderView(routesView());
    expect(screen.getByText("Карточка документа ×3")).toBeTruthy();
    expect(screen.getByText("Вышли досрочно")).toBeTruthy();
    expect(screen.getByText("31 путь, каждый реже 2 %")).toBeTruthy();
    expect(screen.getAllByText("Тем же путём до этой сцены — 120 прогонов (65 %)").length).toBeGreaterThan(0);
  });

  it("выбор этапа укорачивает цепочки до сцен этапа", () => {
    renderView(routesView());
    // «Вне маршрутов» — ряд таблицы маршрутов; в этапе к нему добавляется исход пути.
    expect(screen.getAllByText("Вне маршрутов")).toHaveLength(1);
    const select = within(screen.getByLabelText("Этап")).getByRole("button");
    fireEvent.click(select);
    fireEvent.click(screen.getByRole("option", { name: "Регистрация" }));
    expect(screen.getByText("Самые частые пути по сценам от входа до конца прогона · 150 прогонов с протоколом")).toBeTruthy();
    expect(screen.queryByText("Карточка документа ×3")).toBeNull();
    expect(screen.getAllByText("Вне маршрутов")).toHaveLength(2);
  });

  it("без протокола у всех прогонов — пустое состояние", () => {
    renderView(routesView({ withProtocol: 0 }));
    expect(screen.getByText("Маршруты считаются по протоколу")).toBeTruthy();
    expect(screen.queryByText("Потоки")).toBeNull();
  });

  it("вкладка «Маршруты» на странице: из адреса и со своим запросом", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    const summary = { devices: [{ id: "wuxga", title: "Монитор WUXGA" }], device: null } as unknown as SimulationStatsView;
    client.setQueryData([BASE], summary);
    client.setQueryData([`${BASE}/routes`], routesView());
    const memory = memoryLocation({ path: "/q?simTab=routes", record: true });
    render(
      <QueryClientProvider client={client}>
        <Router hook={memory.hook} searchHook={memory.searchHook}>
          <SimulationAnalytics testId="t1" questionId="q1" search="" itemRest={null} />
        </Router>
      </QueryClientProvider>,
    );
    const tabs = screen.getByRole("tablist", { name: "Разделы аналитики сценария" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Сводка", "Маршруты", "Карта", "Прогоны"]);
    expect(within(tabs).getByRole("tab", { name: "Маршруты" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Потоки")).toBeTruthy();
  });
});
