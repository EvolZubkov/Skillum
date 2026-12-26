/**
 * @module features/analytics/test/__tests__/sim-runs.test
 * @description Step П6, task 5 (wireframe `docs/wireframes/sim-scenario-analytics.html`, states 2.11 and 2.12): the
 * «Прогоны» tab — rows with the participant, outcome, route, metrics, distractions in words and the trace sign; the
 * replay button by the trace or by the protocol, none for an LMS export passage; the filters and the order in the
 * address and in the request; the replay in a new browser tab. The run of an answer in «Детали попытки».
 */
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";

import { SimRunRows } from "../../attempt/attempt-details-dialog";
import { RunsTab, type RunRowView, type SimulationRunsView } from "../sim-runs";

const calm = { awayCount: 0, awayMs: 0, fullscreenExits: 0, fullscreenOutMs: 0, foreignPaste: false };

function row(extra: Partial<RunRowView>): RunRowView {
  return {
    attemptId: "a1",
    key: "a:a1:2026-12-24T11:05:00.000Z",
    who: "Петрова Анна",
    at: "2026-12-24T11:05:00.000Z",
    outcome: "partial",
    outcomeLabel: "Частично",
    device: "Монитор WUXGA",
    route: { kind: "route", title: "Кнопка «Создать»" },
    efficiency: 0.86,
    lostness: 0.12,
    durationMs: 161_000,
    misses: 1,
    hints: 0,
    distractions: calm,
    trace: "recorded",
    replay: "trace",
    ...extra,
  };
}

const page: SimulationRunsView = {
  runs: 214,
  traced: 142,
  total: 4,
  offset: 0,
  outcomes: [{ value: "success", label: "Цель достигнута" }, { value: "partial", label: "Частично" }, { value: "exited", label: "Вышли досрочно" }],
  rows: [
    row({}),
    row({ attemptId: "a2", key: "a:a2:x", who: "Участник 7f3a…", trace: "truncated", distractions: { ...calm, awayCount: 1, awayMs: 41_000 } }),
    row({ attemptId: "a3", key: "a:a3:x", who: "Иванов Пётр", outcome: "exited", outcomeLabel: "Вышли досрочно", route: null, efficiency: null, distractions: { ...calm, awayCount: 3, awayMs: 112_000, foreignPaste: true } }),
    row({ attemptId: "a4", key: "s:a4:x", who: "Смирнова Ольга", trace: "none", replay: "protocol", distractions: null }),
    row({ attemptId: "a5", key: null, who: "Участник c91e…", device: null, route: null, efficiency: null, lostness: null, trace: "none", replay: null, distractions: null }),
  ],
};

let calls: string[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    calls.push(url);
    return Promise.resolve({ ok: true, json: () => Promise.resolve(page) });
  }));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function setup(path = "/q?simTab=runs") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const memory = memoryLocation({ path, record: true });
  render(
    <QueryClientProvider client={client}>
      <Router hook={memory.hook} searchHook={memory.searchHook}>
        <RunsTab testId="t1" questionId="q1" query="?group=g1" />
      </Router>
    </QueryClientProvider>,
  );
  return memory;
}

describe("вкладка «Прогоны» (П6, задача 5)", () => {
  it("строки: участник, исход, маршрут, метрики, отвлечения словами, след; подпись блока", async () => {
    setup();
    expect(await screen.findByText("214 прогонов · след записан у 142 · новые сверху")).toBeTruthy();
    expect(screen.getByText("Участник 7f3a…")).toBeTruthy();
    expect(screen.getAllByText("Кнопка «Создать»").length).toBeGreaterThan(0);
    expect(screen.getAllByText("0,86").length).toBeGreaterThan(0);
    expect(screen.getAllByText("2:41").length).toBeGreaterThan(0);
    expect(screen.getByText("ушёл со вкладки · 0:41")).toBeTruthy();
    expect(screen.getByText("ушёл 3 раза · 1:52, вставка извне")).toBeTruthy();
    expect(screen.getAllByText("нет").length).toBe(1);
    expect(screen.getByText("Обрезан")).toBeTruthy();
    expect(screen.getAllByText("Не пишется")).toHaveLength(2);
  });

  it("кнопка — по следу или по протоколу; у прохождения из выгрузки LMS кнопки нет", async () => {
    setup();
    await screen.findByText("Участник c91e…");
    expect(screen.getAllByRole("button", { name: "Воспроизвести прогон" })).toHaveLength(3);
    expect(screen.getAllByRole("button", { name: "Воспроизвести по протоколу" })).toHaveLength(1);
    const lms = screen.getByText("Участник c91e…").closest("tr")!;
    expect(within(lms).queryByRole("button")).toBeNull();
  });

  it("воспроизведение — в новой вкладке браузера по ключу прогона", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    setup();
    await screen.findByText("Петрова Анна");
    fireEvent.click(screen.getAllByRole("button", { name: "Воспроизвести прогон" })[0]);
    expect(open).toHaveBeenCalledWith(
      `/author/analytics/tests/t1/questions/q1/runs/${encodeURIComponent("a:a1:2026-12-24T11:05:00.000Z")}`,
      "_blank",
      "noopener",
    );
    open.mockRestore();
  });

  it("фильтр отвлечений — в адресе и в запросе вместе с условиями страницы", async () => {
    const memory = setup("/q?simTab=runs&runAway=with");
    await screen.findByText("Петрова Анна");
    expect(calls[0]).toContain("group=g1");
    expect(calls[0]).toContain("runAway=with");
    expect(calls[0]).toContain("runSort=at%3Adesc");
    fireEvent.click(within(screen.getByLabelText("След")).getByRole("button"));
    fireEvent.click(screen.getByRole("option", { name: "Обрезан" }));
    expect(memory.history.at(-1)).toBe("/q?simTab=runs&runAway=with&runTrace=truncated");
    await waitFor(() => expect(calls.some((u) => u.includes("runTrace=truncated"))).toBe(true));
  });

  it("сортировка по колонке — в адресе; подпись больше не говорит «новые сверху»", async () => {
    const memory = setup();
    await screen.findByText("Петрова Анна");
    fireEvent.click(screen.getByText("Эффективность"));
    expect(memory.history.at(-1)).toBe("/q?simTab=runs&runSort=efficiency%3Aasc");
    expect(await screen.findByText("214 прогонов · след записан у 142")).toBeTruthy();
  });
});

describe("прогон в «Деталях попытки» (эскиз 2.12)", () => {
  it("исход с пояснением, маршрут, сводка прогона, след и «Воспроизвести прогон»", () => {
    render(<SimRunRows run={row({})} testId="t1" questionId="q1" />);
    expect(screen.getByText("критичные проверки прошли, остальные — не все")).toBeTruthy();
    expect(screen.getByText("Кнопка «Создать» · эффективность 0,86 · потерянность 0,12")).toBeTruthy();
    expect(screen.getByText("2:41 · промахов 1 · подсказок 0 · отвлечений нет")).toBeTruthy();
    expect(screen.getByText("Записан")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Воспроизвести прогон" })).toBeTruthy();
    expect(screen.getByText("откроется в новой вкладке")).toBeTruthy();
  });

  it("прохождение из выгрузки LMS без протокола — только исход и «Не пишется», без кнопки", () => {
    render(<SimRunRows run={row({ key: null, route: null, efficiency: null, lostness: null, trace: "none", replay: null, distractions: null })} testId="t1" questionId="q1" />);
    expect(screen.queryByText("Маршрут")).toBeNull();
    expect(screen.queryByText("Прогон")).toBeNull();
    expect(screen.getByText("Не пишется")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
