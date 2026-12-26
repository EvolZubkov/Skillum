/**
 * @module features/analytics/test/__tests__/sim-map.test
 * @description Step П6, task 4 (wireframe `docs/wireframes/sim-scenario-analytics.html`, states 2.2 — 2.10): the «Карта»
 * tab — the layers in the address, the rail of states with runs, the captions and summaries of the layers, the «Ввод»
 * table and legend, the navigation tables and the mismatch, the console tables, the panorama of a scrolling area, the
 * empty state without a trace and its way to «Промахи», the loupe by Ctrl+1.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { MapTab } from "../sim-map";
import type { MapDetailView, SimulationMapView } from "../sim-map-view";
import type { SimulationStatsView } from "../simulation-analytics";

const MAP = "/api/analytics/tests/t1/questions/q1/simulation/map";
const grid = { cell: 8, cols: 240, rows: 150, cells: [[82, 48, 3]] as Array<[number, number, number]>, max: 3 };

function detail(extra: Partial<MapDetailView> = {}): MapDetailView {
  return {
    key: "d|form|bg",
    sceneId: "form",
    title: "Карточка документа",
    stateLabel: null,
    stage: { w: 1920, h: 1200 },
    images: [{ file: "media/form.png", x: 0, y: 0, w: 1920, h: 1200 }],
    targets: [{ id: "field:num", title: "Рег. номер", kind: "field", x: 422, y: 348, w: 480, h: 72, clicks: 412, runs: 134 }],
    runs: 137,
    clicks: { grid, total: 1214, onTargets: 0.86, series: [{ x: 600, y: 380, runs: 14 }], seriesTotal: 23 },
    move: { grid, runs: 137, medianMs: 46_000, top: { title: "Тема", kind: "field", share: 0.31 } },
    input: {
      fields: [
        { id: "num", title: "Рег. номер", x: 422, y: 348, w: 480, h: 72, checked: true, runs: 100, wrongRuns: 18, topWrong: "BX-1183", via: { typed: 0.58, pasted: 0.42, chosen: 0 } },
        { id: "date", title: "Дата поступления", x: 422, y: 456, w: 480, h: 72, checked: false, runs: 100, wrongRuns: 0, topWrong: null, via: null },
      ],
      consoles: [],
    },
    nav: {
      runs: 137,
      traced: 137,
      transitions: [
        { from: "field:num", to: "field:date", fromTitle: "Рег. номер", toTitle: "Дата поступления", via: "tab", runs: 52, x1: 600, y1: 384, x2: 600, y2: 492, idle: true },
        { from: "field:num", to: "field:topic", fromTitle: "Рег. номер", toTitle: "Тема", via: "pointer", runs: 56, x1: 600, y1: 384, x2: 700, y2: 600, idle: false },
      ],
      total: 1041,
      keyboardShare: 0.44,
      order: {
        majority: [{ id: "field:num", title: "Рег. номер" }, { id: "field:topic", title: "Тема" }],
        scenario: [{ id: "field:num", title: "Рег. номер" }, { id: "field:date", title: "Дата поступления" }, { id: "field:topic", title: "Тема" }],
        mismatch: { title: "Дата поступления", idleShare: 0.38, bypassShare: 0.41 },
      },
      keys: [{ keys: "Ctrl+S", runs: 32, idleRuns: null, earlyRuns: 10 }],
      tracks: [{ run: "a:1:r", who: "Иванов Пётр", outcome: "exited", outcomeLabel: "Вышли досрочно", leftBy: "Отмена", at: 2000, points: [[10, 10], [20, 20]] }],
    },
    scroll: [],
    ...extra,
  };
}

function mapView(extra: Partial<SimulationMapView> = {}): SimulationMapView {
  return {
    runs: 214,
    withProtocol: 184,
    traced: 142,
    read: 142,
    noTrace: { fromPackage: 42, fromLms: 30, expired: 0, notRecorded: 0 },
    states: [
      { key: "d|home|bg", sceneId: "home", title: "Рабочий стол", stateLabel: null, group: "Найти раздел", runs: 142 },
      { key: "d|form|bg", sceneId: "form", title: "Карточка документа", stateLabel: null, group: "Заполнить карточку", runs: 137 },
      { key: "d|form|bg,save-error", sceneId: "form", title: "Карточка документа", stateLabel: "+ «Ошибка сохранения»", group: "Заполнить карточку", runs: 22 },
    ],
    detail: detail(),
    ...extra,
  };
}

const summary = {
  runs: 214,
  withProtocol: 184,
  scenes: [],
  missMap: [{ sceneId: "form", stateKey: "form|bg", title: "Карточка документа", stateLabel: null, stage: { w: 1920, h: 1200 }, layers: [], points: [[10, 10]], runs: 1 }],
} as unknown as SimulationStatsView;

function setup(data: Record<string, SimulationMapView>, path = "/q?simTab=map") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  for (const [key, value] of Object.entries(data)) client.setQueryData([key], value);
  const memory = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={memory.hook} searchHook={memory.searchHook}>
        <MapTab testId="t1" questionId="q1" query="" summary={summary} />
      </Router>
    </QueryClientProvider>,
  );
  return memory;
}

const layer = (name: string) => fireEvent.click(within(screen.getByRole("tablist", { name: "Слой карты" })).getByRole("tab", { name }));

describe("вкладка «Карта» (П6, задача 4)", () => {
  it("слой «Клики» по умолчанию: подпись по следу, рейл с прогонами, итог и серии", () => {
    setup({ [MAP]: mapView() });
    expect(screen.getByText("Что делали участники на сцене · по следу 142 прогонов из 214")).toBeTruthy();
    expect(screen.getByText("+ «Ошибка сохранения»")).toBeTruthy();
    expect(screen.getByText("кликов на сцене 1 214 · по зонам и полям 86 %, мимо 14 % · серий кликов в одну точку — 23")).toBeTruthy();
    expect(screen.getByText("серия · 14 прогонов")).toBeTruthy();
    expect(screen.getAllByText("Поле «Рег. номер» · 412 кликов в 134 прогонах · 98 % прогонов этой сцены").length).toBeGreaterThan(0);
  });

  it("прочитано меньше, чем записано, — подпись говорит «по 500 последним»", () => {
    setup({ [MAP]: mapView({ traced: 640, read: 500 }) });
    expect(screen.getByText("Что делали участники на сцене · по следу 640 прогонов из 214, по 500 последним")).toBeTruthy();
  });

  it("слой и состояние — в адресе; состояние уходит в запрос", () => {
    const memory = setup({ [MAP]: mapView(), [`${MAP}?state=d%7Cform%7Cbg%2Csave-error`]: mapView() });
    layer("Движение");
    expect(memory.history.at(-1)).toBe("/q?simTab=map&mapLayer=move");
    expect(screen.getByText("указатель провёл на сцене 0:46, медиана · 31 % времени — над полем «Тема»")).toBeTruthy();
    fireEvent.click(screen.getByText("+ «Ошибка сохранения»"));
    expect(memory.history.at(-1)).toContain("mapState=d%7Cform%7Cbg%2Csave-error");
  });

  it("«Ввод»: легенда шкалы и таблица полей; непроверяемое поле — «не проверяется»", () => {
    setup({ [MAP]: mapView() }, "/q?simTab=map&mapLayer=input");
    expect(screen.getByText("В каком поле ошибаются · по следу 142 прогонов из 214")).toBeTruthy();
    expect(screen.getByText("Цвет поля — доля прогонов, в которых поле осталось с неверным значением, %")).toBeTruthy();
    expect(screen.getByText("20 и больше")).toBeTruthy();
    expect(screen.getByText("«BX-1183»")).toBeTruthy();
    expect(screen.getByText("набор 58 % · вставка 42 %")).toBeTruthy();
    expect(screen.getByText("не проверяется")).toBeTruthy();
  });

  it("«Навигация»: итог, переходы с пометкой шага Tab впустую, порядок обхода и расхождение", () => {
    setup({ [MAP]: mapView() }, "/q?simTab=map&mapLayer=nav");
    expect(screen.getByText("переходов на сцене 1 041 · клавиатурой 44 %")).toBeTruthy();
    expect(screen.getByText("поле заполнено заранее: шаг Tab впустую")).toBeTruthy();
    expect(screen.getByText("Порядок обхода")).toBeTruthy();
    expect(screen.getByText(/^Расхождение: «Дата поступления» стоит в порядке фокуса сцены, но заполнено заранее: 38 % проходят его Tab-ом впустую, 41 % обходят его указателем/)).toBeTruthy();
  });

  it("«Навигация» с траекториями: выбор прогонов и исхода", () => {
    setup({ [MAP]: mapView() }, "/q?simTab=map&mapLayer=nav");
    fireEvent.click(screen.getByLabelText("Траектории"));
    expect(screen.getByText("Как переходили между элементами сцены · траектории 1 последних прогонов")).toBeTruthy();
    expect(screen.getByLabelText("Какие прогоны")).toBeTruthy();
    expect(screen.getByLabelText("Исход")).toBeTruthy();
  });

  it("клик траектории открывает воспроизведение прогона с входа на сцену в новой вкладке", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 960 });
    try {
      setup({ [MAP]: mapView() }, "/q?simTab=map&mapLayer=nav");
      fireEvent.click(screen.getByLabelText("Траектории"));
      const track = document.querySelector("path.is-track");
      expect(track).not.toBeNull();
      fireEvent.click(track!);
      expect(open).toHaveBeenCalledWith("/author/analytics/tests/t1/questions/q1/runs/a%3A1%3Ar?at=2000", "_blank", "noopener");
    } finally {
      if (own) Object.defineProperty(HTMLElement.prototype, "clientWidth", own);
      open.mockRestore();
    }
  });

  it("сцена с консолью: таблицы команд и порядков", () => {
    const consoles = [{
      id: "admin", title: "Консоль администратора", x: 0, y: 0, w: 600, h: 300, runs: 120,
      commands: [{ address: "journalctl", template: "journalctl -u sed-mail -n <значение>", runs: 101, typingMs: 21_000, errorRuns: 22, fixedRuns: 18, topError: "journalctl -n все", idle: false }],
      orders: { runs: 120, orders: [{ steps: [{ title: "status", repeat: 1 }, { title: "restart", repeat: 1 }], runs: 50 }], others: { orders: 14, runs: 29, maxShare: 0.04 } },
    }];
    setup({ [MAP]: mapView({ detail: detail({ input: { fields: [], consoles } }) }) }, "/q?simTab=map&mapLayer=input");
    expect(screen.getByText("Что набирали и вставляли · по следу 142 прогонов из 214 · на сцене консоль")).toBeTruthy();
    expect(screen.getByText("Консоль администратора · ввод — в таблицах ниже")).toBeTruthy();
    expect(screen.getByText("чаще всего — «journalctl -n все»")).toBeTruthy();
    expect(screen.getByText("14 порядков, каждый реже 5 %")).toBeTruthy();
  });

  it("прокручиваемая сцена: развёртка с отметками и свёрнутым хвостом", () => {
    const pano = {
      id: "rows", title: "Строки справочника", axis: "y" as const, frame: { x: 518, y: 444, w: 883, h: 432 },
      tiles: [{ file: "media/r1.png", offset: 0, w: 883, h: 3840 }], w: 883, h: 4320, start: 0, frameLength: 432,
      clicks: { ...grid, cols: 111, rows: 540, cells: [[10, 280, 5]] as Array<[number, number, number]> }, move: { ...grid, cells: [] }, totalClicks: 486,
      targets: [{ id: "zone:r", title: "ООО «Ромашка»", start: 2232, end: 2304, clicks: 394 }], runs: 131, scrolledRuns: 120,
      depths: [432, 2400, 2400, 4032], rowsBelow: 4, via: { wheel: 85, bar: 22, key: 13 },
    };
    setup({ [MAP]: mapView({ detail: detail({ scroll: [pano] }) }) });
    expect(screen.getByText("Развёртка «Строки справочника»")).toBeTruthy();
    expect(screen.getByText("до «ООО «Ромашка»» — 75 %")).toBeTruthy();
    expect(screen.getByText("Ниже не докручивал никто")).toBeTruthy();
    expect(screen.getByText("ещё 4 строки")).toBeTruthy();
    expect(screen.getByText(/^кликов в области 486 · по «ООО «Ромашка»» 81 % · прокручивали колесом 71 %, полосой 18 %, клавишами 11 %$/)).toBeTruthy();
  });

  it("следа нет — пустое состояние с источниками и переход на «Промахи»", () => {
    const memory = setup({ [MAP]: mapView({ traced: 0, read: 0, noTrace: { fromPackage: 184, fromLms: 30, expired: 0, notRecorded: 0 }, states: [], detail: null }) });
    expect(screen.getByText("Следа нет ни у одного прогона в выборке")).toBeTruthy();
    expect(screen.getByText("214 прогонов: 184 — из пакета, собранного до записи следа, 30 — из выгрузки LMS. Промахи есть по протоколу у 184.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Слой «Промахи»" }));
    expect(memory.history.at(-1)).toBe("/q?simTab=map&mapLayer=misses");
    expect(screen.getByTestId("sim-miss-map")).toBeTruthy();
  });

  it("Ctrl+1 — лупа, Ctrl+0 — вписать", () => {
    setup({ [MAP]: mapView() });
    const loupe = screen.getByRole("button", { name: "Лупа: кадр в натуральную величину · Ctrl+1" });
    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    expect(loupe.className).toContain("is-active");
    fireEvent.keyDown(window, { key: "0", ctrlKey: true });
    expect(loupe.className).not.toContain("is-active");
  });
});
