/**
 * @module features/analytics/test/__tests__/sim-summary.test
 * @description Step П6, task 2 (wireframe `docs/wireframes/sim-scenario-analytics.html`, state 1.2): the scenario
 * page by tabs — «Сводка» with the efficiency and lostness tiles, «Отвлечения и вставки» by the trace, the «До первого
 * действия» column; the device choice only for several devices, kept in the address with the tab; the miss map on
 * «Карта».
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { SimulationAnalytics, type SimulationStatsView } from "../simulation-analytics";

const BASE = "/api/analytics/tests/t1/questions/q1/simulation";

function view(extra: Partial<SimulationStatsView> = {}): SimulationStatsView {
  return {
    runs: 214,
    withProtocol: 184,
    outcomes: [
      { outcome: "success", label: "Цель достигнута", runs: 137 },
      { outcome: "partial", label: "Частично", runs: 39 },
      { outcome: "fail", label: "Цель не достигнута", runs: 12 },
      { outcome: "exited", label: "Вышли досрочно", runs: 15 },
      { outcome: "timeout", label: "Время вышло", runs: 11 },
    ],
    meanShare: 0.71,
    pricing: "penalties",
    duration: { medianMs: 161_000, q1Ms: 118_000, q3Ms: 220_000, measured: 214 },
    limitSeconds: 300,
    misses: { perRun: 4.2, median: 3, topScene: "Карточка документа" },
    hints: { runs: 66, topScene: null },
    scenes: [
      { id: "form", title: "Карточка документа", device: "Ноутбук WXGA", onPath: true, reached: 175, medianMs: 52_000, firstActionMs: 9_000, missesPerRun: 2.1, hintShare: 0.09, flag: null },
      { id: "done", title: "Документ зарегистрирован", device: null, onPath: true, reached: 151, medianMs: null, firstActionMs: null, missesPerRun: null, hintShare: null, flag: null },
    ],
    errors: [],
    missMap: [{
      sceneId: "form", stateKey: "form|a", title: "Карточка документа", stateLabel: null, stage: { w: 1920, h: 1200 },
      layers: [{ file: "media/form.png", x: 0, y: 0, w: 1920, h: 1200 }], points: [[10, 10]], runs: 1,
    }],
    missRuns: 1,
    devices: [{ id: "wuxga", title: "Монитор WUXGA" }],
    device: null,
    efficiency: { median: 0.84, runs: 155, threshold: 0.5, belowShare: 0.04, noOptimum: false },
    lostness: { median: 0.12, runs: 184, overShare: 0.11 },
    traced: 142,
    distractions: {
      away: { runs: 13, medianMs: 41_000, overMinute: 4 },
      fullscreen: { runs: 6, medianMs: 6_000, notReturned: 0 },
      foreignPaste: { runs: 9, fields: [{ title: "Тема", runs: 7 }, { title: "Рег. номер", runs: 2 }] },
      taskCopy: { runs: 30, fields: [{ title: "Рег. номер", runs: 20 }, { title: "Тема", runs: 15 }] },
    },
    ...extra,
  };
}

function setup(data: Record<string, SimulationStatsView>, path = "/q") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const [key, value] of Object.entries(data)) client.setQueryData([key], value);
  const memory = memoryLocation({ path, record: true });
  const utils = render(
    <QueryClientProvider client={client}>
      <Router hook={memory.hook} searchHook={memory.searchHook}>
        <SimulationAnalytics testId="t1" questionId="q1" search="" itemRest={null} />
      </Router>
    </QueryClientProvider>,
  );
  return { ...utils, memory };
}

describe("страница сценария: сводка (П6, задача 2)", () => {
  it("восемь плиток: эффективность и потерянность с подписями эскиза", () => {
    setup({ [BASE]: view() });
    expect(screen.getByText("0,84")).toBeTruthy();
    expect(screen.getByText("по 155 прогонам, дошедшим до финала · ниже порога 0,5 — 4%")).toBeTruthy();
    expect(screen.getByText("0,12")).toBeTruthy();
    expect(screen.getByText("по 184 прогонам с протоколом · больше 0,4 — у 11%")).toBeTruthy();
  });

  it("«Доля цены» подписана моделью, которой тест оценивает сценарий", () => {
    const first = setup({ [BASE]: view() });
    expect(screen.getByText("по штрафам этого теста")).toBeTruthy();
    first.unmount();
    const second = setup({ [BASE]: view({ pricing: "axes" }) });
    expect(screen.getByText("по осям этого теста")).toBeTruthy();
    expect(screen.queryByText("по штрафам этого теста")).toBeNull();
    second.unmount();
    setup({ [BASE]: view({ pricing: "simulation" }) });
    expect(screen.getByText("по прогонам с баллом")).toBeTruthy();
  });

  it("медиана на меньшем пороге прогонов — «мало данных»", () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData([BASE], view({ efficiency: { median: 0.9, runs: 12, threshold: null, belowShare: null, noOptimum: false } }));
    const memory = memoryLocation({ path: "/q" });
    render(
      <QueryClientProvider client={client}>
        <Router hook={memory.hook} searchHook={memory.searchHook}>
          <SimulationAnalytics testId="t1" questionId="q1" search="" itemRest={null} minObservations={30} />
        </Router>
      </QueryClientProvider>,
    );
    expect(screen.getByText("нужно ещё 18 наблюдений · собрано 12")).toBeTruthy();
  });

  it("сценарий без оптимума: плитка эффективности говорит почему", () => {
    setup({ [BASE]: view({ efficiency: { median: null, runs: 0, threshold: null, belowShare: null, noOptimum: true } }) });
    expect(screen.getByText("у сценария нет маршрутов и целевого финала")).toBeTruthy();
  });

  it("отвлечения и вставки — по следу, с подробностями; без следа блока нет", () => {
    const { unmount } = setup({ [BASE]: view() });
    expect(screen.getByText("По следу 142 прогонов из 214 · у прогонов без следа не известно")).toBeTruthy();
    expect(screen.getByText("медиана 0:41 · дольше минуты — у 3%")).toBeTruthy();
    expect(screen.getByText("медиана 0:06 · все вернулись")).toBeTruthy();
    expect(screen.getByText("в «Тема» — 5%, в «Рег. номер» — 1%")).toBeTruthy();
    expect(screen.getByText("вставляли в «Рег. номер» и «Тема»; само по себе не нарушение")).toBeTruthy();
    unmount();
    // «Прогоны с отвлечениями» — вкладка «Прогоны» сразу с фильтром, одним шагом истории.
    vi.stubGlobal("fetch", vi.fn(() => new Promise(() => undefined)));
    const { memory, unmount: close } = setup({ [BASE]: view() });
    fireEvent.click(screen.getByRole("button", { name: "Прогоны с отвлечениями" }));
    expect(memory.history.at(-1)).toBe("/q?simTab=runs&runAway=with");
    vi.unstubAllGlobals();
    close();
    setup({ [BASE]: view({ traced: 0, distractions: null }) });
    expect(screen.queryByText("Отвлечения и вставки")).toBeNull();
  });

  it("«До первого действия» в разборе по сценам", () => {
    setup({ [BASE]: view() });
    // The term hint keeps its last word with the mark: the header text spans two nodes.
    expect(screen.getAllByText((_, el) => el?.textContent?.startsWith("До первого действия") ?? false).length).toBeGreaterThan(0);
    expect(screen.getByText("0:09")).toBeTruthy();
    // П6-4: «все устройства» at two devices — the scene says whose it is.
    expect(screen.getByText("Ноутбук WXGA")).toBeTruthy();
  });

  it("одно устройство — выбора нет; два — выбор, и он уходит в адрес и в запрос", () => {
    const { unmount } = setup({ [BASE]: view() });
    expect(screen.queryByLabelText("Устройство")).toBeNull();
    unmount();
    const two = view({ devices: [{ id: "wuxga", title: "Монитор WUXGA" }, { id: "laptop", title: "Ноутбук" }] });
    const laptop = view({ ...two, device: "laptop", runs: 30 });
    setup({ [BASE]: two, [`${BASE}?device=laptop`]: laptop }, "/q?device=laptop");
    expect(screen.getByLabelText("Устройство")).toBeTruthy();
    expect(screen.getByText("Чем закончились прогоны · 30 прогонов")).toBeTruthy();
  });

  it("карта — на вкладке «Карта», промахи — её слой; вкладка в адресе", () => {
    const { memory } = setup({ [BASE]: view() });
    expect(screen.queryByTestId("sim-miss-map")).toBeNull();
    const tabs = screen.getByRole("tablist", { name: "Разделы аналитики сценария" });
    fireEvent.click(within(tabs).getByRole("tab", { name: "Карта" }));
    expect(memory.history.at(-1)).toBe("/q?simTab=map");
    const layers = screen.getByRole("tablist", { name: "Слой карты" });
    fireEvent.click(within(layers).getByRole("tab", { name: "Промахи" }));
    expect(memory.history.at(-1)).toBe("/q?simTab=map&mapLayer=misses");
    expect(screen.getByTestId("sim-miss-map")).toBeTruthy();
  });
});
