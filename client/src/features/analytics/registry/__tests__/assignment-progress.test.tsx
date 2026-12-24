/**
 * @module features/analytics/registry/__tests__/assignment-progress
 * @description PRD-56 FR-09, FR-23: the card «Контроль прохождения по группам» and the window with the
 * people of a row.
 *
 * The numbers come from the server; checked here is what the card adds: the fixed places of «Итого»
 * and «Без группы», the first ten groups, the notes that explain why the numbers do not add up, and
 * the way from a number to the people behind it.
 */
import { render as rtlRender, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getQueryFn } from "@/lib/queryClient";
import { invalidateAnalytics } from "../../invalidate-analytics";
import { EMPTY_FILTER } from "../filter-state";
import { AssignmentProgressCard } from "../assignment-progress";

const row = (id: string, name: string, notStarted: number, inProgress: number, completed: number) => {
  const assigned = notStarted + inProgress + completed;
  return { id, name, assigned, notStarted, inProgress, completed, progress: assigned ? (completed / assigned) * 100 : null };
};
const ROWS = [row("g1", "Офис", 6, 4, 62), row("g2", "Склад", 21, 8, 29), row("none", "Без группы", 2, 1, 3)];
const table = (over: Record<string, unknown> = {}) => ({
  assigned: true, total: row("total", "Итого", 29, 13, 94), rows: ROWS,
  inSeveralGroups: 0, withoutAssignment: 0, ignored: [], ...over,
});
const person = (name: string, status: string, date: string | null, dueDate: string | null = null) =>
  ({ userId: name, name, status, date, dueDate });

let progress: unknown;
let people: unknown;
let failing: boolean;
let fetchMock: ReturnType<typeof vi.fn>;
let client: QueryClient;

beforeEach(() => {
  progress = table();
  people = { row: ROWS[1], people: [] };
  failing = false;
  fetchMock = vi.fn(async (url: string) => ({
    ok: !failing, status: failing ? 500 : 200, statusText: "", text: async () => "",
    json: async () => (String(url).includes("/people") ? people : progress),
  }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function render(filter = EMPTY_FILTER) {
  client = new QueryClient({ defaultOptions: { queries: { queryFn: getQueryFn({ on401: "throw" }), retry: false } } });
  return rtlRender(
    <QueryClientProvider client={client}><AssignmentProgressCard testId="t1" filter={filter} /></QueryClientProvider>,
  );
}
const names = () => screen.getAllByRole("row").slice(1).map(item => within(item).getAllByRole("cell")[0].textContent);
const cells = (name: string) =>
  within(screen.getByText(name).closest("tr")!).getAllByRole("cell").map(cell => cell.textContent!.replace(/ /g, " "));

describe("the table", () => {
  it("shows people of every group with the total first", async () => {
    render();
    await screen.findByText("Склад");
    expect(names()).toEqual(["Итого", "Офис", "Склад", "Без группы"]);
    expect(cells("Склад")).toEqual(["Склад", "58", "21", "8", "29", "50 %"]);
    expect(cells("Итого")[5]).toBe("69,1 %");
  });

  it("keeps «Итого» first and «Без группы» last whatever the order", async () => {
    render();
    await screen.findByText("Склад");
    await userEvent.click(screen.getByText("Не начали"));
    expect(names()).toEqual(["Итого", "Офис", "Склад", "Без группы"]);
    await userEvent.click(screen.getByText("Не начали"));
    expect(names()).toEqual(["Итого", "Склад", "Офис", "Без группы"]);
  });

  it("has no total when there is one row, and a dash instead of progress of nobody", async () => {
    progress = table({ rows: [row("g1", "Пустая", 0, 0, 0)], total: row("total", "Итого", 0, 0, 0) });
    render();
    await screen.findByText("Пустая");
    expect(names()).toEqual(["Пустая"]);
    expect(cells("Пустая")[5]).toBe("—");
    await userEvent.click(screen.getByText("Пустая"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the first ten groups in the current order and the rest by the button", async () => {
    const many = Array.from({ length: 12 }, (_, i) => row(`g${i}`, `Филиал ${String(i + 10)}`, i, 0, 1));
    progress = table({ rows: [...many, ROWS[2]] });
    render();
    await screen.findByText("Филиал 10");
    expect(names()).toHaveLength(11);
    expect(screen.getByText("показано 10 из 12")).toBeTruthy();
    await userEvent.click(screen.getByText("Группа"));
    expect(names()[1]).toBe("Филиал 21");
    await userEvent.click(screen.getByRole("button", { name: "Показать все группы" }));
    expect(names()).toHaveLength(14);
    expect(names().at(-1)).toBe("Без группы");
    expect(screen.queryByText(/^показано/)).toBeNull();
  });

  it("asks the server with the filter of the page", async () => {
    render({ ...EMPTY_FILTER, groupIds: ["g1"], outcomes: ["failed"] });
    await screen.findByText("Склад");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/analytics/tests/t1/assignment-progress?groupId=g1&outcome=failed");
  });
});

describe("the notes", () => {
  it("says nothing when the numbers need no explanation", async () => {
    render();
    await screen.findByText("Склад");
    expect(screen.queryByText(/человек|не действ/)).toBeNull();
  });

  it("explains the total, the people without an assignment and the ignored condition", async () => {
    progress = table({ inSeveralGroups: 18, withoutAssignment: 12, ignored: ["outcomes"] });
    render();
    expect(await screen.findByText("18 человек состоят в нескольких группах, в «Итого» каждый посчитан один раз")).toBeTruthy();
    expect(screen.getByText("Ещё 12 человек проходили тест без назначения, в таблицу они не входят")).toBeTruthy();
    expect(screen.getByText("Условие «Исход» на эту таблицу не действует")).toBeTruthy();
  });

  it("agrees the words with one person and names every ignored condition", async () => {
    progress = table({ inSeveralGroups: 1, withoutAssignment: 1, ignored: ["period", "outcomes", "attempts"] });
    render();
    expect(await screen.findByText("1 человек состоит в нескольких группах, в «Итого» он посчитан один раз")).toBeTruthy();
    expect(screen.getByText("Ещё 1 человек проходил тест без назначения, в таблицу он не входит")).toBeTruthy();
    expect(screen.getByText("Условия «Период», «Исход» и «Попытки» на эту таблицу не действуют")).toBeTruthy();
  });
});

describe("no table", () => {
  it("says that the test is assigned to nobody", async () => {
    progress = table({ assigned: false, rows: [], withoutAssignment: 7 });
    render();
    expect(await screen.findByText("Этот тест никому не назначен в Skill'Ум")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText(/Считаются люди|Ещё 7/)).toBeNull();
  });

  it("says that nobody assigned meets the conditions", async () => {
    progress = table({ rows: [] });
    render();
    expect(await screen.findByText("Под эти условия не подошёл никто из назначенных")).toBeTruthy();
  });

  it("reports a failure and reads again on demand", async () => {
    failing = true;
    render();
    expect(await screen.findByText("Не удалось загрузить назначения")).toBeTruthy();
    failing = false;
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("Склад")).toBeTruthy();
  });

  it("is read again by the refresh of the page", async () => {
    render();
    await screen.findByText("Склад");
    progress = table({ rows: [row("g9", "Новая", 1, 0, 0)] });
    await invalidateAnalytics(client);
    expect(await screen.findByText("Новая")).toBeTruthy();
  });
});

describe("the people", () => {
  const dialog = () => within(screen.getByRole("dialog"));
  const open = async (name: string) => {
    render();
    await userEvent.click(await screen.findByText(name));
    await waitFor(() => expect(dialog().getByRole("group", { name: "Статус" })).toBeTruthy());
  };
  const listed = () => dialog().getAllByRole("row").slice(1)
    .map(item => within(item).getAllByRole("cell").map(cell => cell.textContent));

  it("opens on those who have not started, with the dates of the status", async () => {
    people = {
      row: row("g2", "Склад", 2, 1, 1),
      people: [
        person("Абрамов", "notStarted", "2026-08-14T09:00:00Z", "2026-09-15T09:00:00Z"),
        person("Дёмина", "notStarted", "2026-09-02T09:00:00Z"),
        person("Ершов", "inProgress", "2026-09-03T09:00:00Z"),
        person("Жуков", "completed", "2026-09-04T09:00:00Z"),
      ],
    };
    await open("Склад");

    expect(dialog().getByRole("heading", { name: "Склад" })).toBeTruthy();
    expect(dialog().getByText(/^Назначено 4 · завершили 1 \(25.%\)$/)).toBeTruthy();
    expect(dialog().getByText("Дата назначения")).toBeTruthy();
    expect(listed()).toEqual([["Абрамов", "14.08.2026", "15.09.2026"], ["Дёмина", "02.09.2026", "—"]]);

    await userEvent.click(dialog().getByRole("button", { name: /Начали, не завершили/ }));
    expect(dialog().getByText("Начало попытки")).toBeTruthy();
    // An attempt is a moment, an assignment is a day: the time tells «an hour ago» from «this morning».
    const at = new Date("2026-09-03T09:00:00Z").toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    expect(listed()).toEqual([["Ершов", `03.09.2026, ${at}`, "—"]]);
    await userEvent.click(dialog().getByRole("button", { name: /^Завершили/ }));
    expect(dialog().getByText("Завершение попытки")).toBeTruthy();
  });

  it("opens on the first status that has people", async () => {
    people = { row: row("g2", "Склад", 0, 0, 1), people: [person("Жуков", "completed", null)] };
    await open("Склад");
    expect(listed()).toEqual([["Жуков", "—", "—"]]);
  });

  it("sorts by a date, the unknown ones last", async () => {
    people = {
      row: row("g2", "Склад", 3, 0, 0),
      people: [
        person("А", "notStarted", "2026-09-02T09:00:00Z"),
        person("Б", "notStarted", "2026-08-02T09:00:00Z", "2026-10-02T09:00:00Z"),
        person("В", "notStarted", "2026-08-03T09:00:00Z", "2026-10-01T09:00:00Z"),
      ],
    };
    await open("Склад");
    await userEvent.click(dialog().getByText("Срок"));
    expect(listed().map(([name]) => name)).toEqual(["В", "Б", "А"]);
    await userEvent.click(dialog().getByText("Срок"));
    expect(listed().map(([name]) => name)).toEqual(["Б", "В", "А"]);
  });

  it("opens the total from the keyboard, under the filter, and closes by Escape", async () => {
    people = { row: row("total", "Итого", 1, 0, 0), people: [person("А", "notStarted", null)] };
    render({ ...EMPTY_FILTER, units: ["Приёмка"] });
    (await screen.findByText("Итого")).closest("tr")!.focus();
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("dialog")).toBeTruthy();
    const url = new URL(String(fetchMock.mock.calls.at(-1)![0]), "http://x");
    expect(url.pathname).toBe("/api/analytics/tests/t1/assignment-progress/people");
    expect([url.searchParams.get("row"), url.searchParams.get("unit")]).toEqual(["total", "Приёмка"]);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("reports a failure inside the window", async () => {
    render();
    await screen.findByText("Склад");
    failing = true;
    await userEvent.click(screen.getByText("Склад"));
    expect(await screen.findByText("Не удалось загрузить список людей")).toBeTruthy();
    failing = false;
    people = { row: ROWS[1], people: [person("А", "notStarted", null)] };
    await userEvent.click(screen.getByRole("button", { name: "Повторить" }));
    expect(await screen.findByText("А")).toBeTruthy();
  });
});
