/**
 * @module features/analytics/slices/__tests__/test-slices-tab
 * @description Э3.2: вкладка «Срезы» уровня теста — сохранённые срезы этого теста и сравнение.
 *
 * Тест задан страницей: рамка — только период, и пустой период сказан словами (PRD-56 FR-07j).
 * Строка среза ведёт в «Прохождения» этого теста с условиями среза; «Сравнить с другим срезом»
 * открывает сравнение, где этот срез уже стоит в первом слоте. Сравнение одно на две метрики:
 * «Результат и темы» и «Качество вопросов» — выбор срезов при переключении не сбрасывается.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TestSlicesTab } from "../test-slices-tab";

let fetchMock: ReturnType<typeof vi.fn>;

/** What the page hands to the tab besides the test. */
const PAGE = { filterBar: <div>Фильтр теста</div>, conditions: { sources: ["web"] }, completed: 486, onOpenDelivery: vi.fn() };

/** Open the tab in a view, the way a link does. */
function openView(view: string | null) {
  window.history.replaceState(null, "", view ? `/?view=${view}` : "/");
}

beforeEach(() => {
  openView(null);
  fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      slices: [{
        id: "s1", name: "Розница, первый поток", conditions: { groupIds: ["g1"], testIds: ["t1"] },
        started: 170, completed: 163, passed: 139, participants: 160,
        passRate: 85, avgPercent: 81, enoughData: true,
      }],
      minObservations: 10,
    }),
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

/** Адреса запросов, содержащие `part`. */
function asked(part: string): string[] {
  return fetchMock.mock.calls.map(call => String(call[0])).filter(url => url.includes(part));
}

/** Условия последнего запроса сравнения к ручке срезов. */
function lastConditions(): unknown {
  const url = asked("/api/analytics/slices?").at(-1) ?? "";
  return JSON.parse(new URLSearchParams(url.split("?")[1]).get("conditions") ?? "null");
}

describe("TestSlicesTab", () => {
  it("показывает сохранённые срезы этого теста, без колонок разбивки", async () => {
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);

    expect(await screen.findByText("Розница, первый поток")).toBeTruthy();
    const query = new URLSearchParams(asked("/api/analytics/slices?")[0].split("?")[1]);
    expect(query.get("testId")).toBe("t1");
    expect(query.get("axis")).toBeNull();
    expect(screen.getByText("Сохранённые срезы")).toBeTruthy();
    expect(await screen.findByText("1 срез этого теста · считаются заново при каждом открытии")).toBeTruthy();
    // «Назначено» и «Начато» — величины разбивки по людям, у сохранённого среза их нет (эскиз).
    expect(screen.queryByText("Назначено")).toBeNull();
    expect(screen.queryByText("Начато")).toBeNull();
    // Рамка — только период, и пустой сказан словами.
    expect(screen.queryByLabelText("Тест")).toBeNull();
    expect(screen.getAllByText("не ограничен").length).toBeGreaterThan(0);
  });

  it("строка среза ведёт в «Прохождения» теста с условиями среза", async () => {
    const onOpenPassages = vi.fn();
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={onOpenPassages} />);

    await userEvent.click(await screen.findByRole("button", { name: "Действия со срезом: Розница, первый поток" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Открыть прохождения" }));

    expect(onOpenPassages).toHaveBeenCalledWith(expect.objectContaining({ groupIds: ["g1"] }));
  });

  it("«Сравнить с другим срезом» открывает сравнение с этим срезом в первом слоте", async () => {
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);

    await userEvent.click(await screen.findByRole("button", { name: "Действия со срезом: Розница, первый поток" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Сравнить с другим срезом" }));

    expect(await screen.findByText("Сравнение срезов")).toBeTruthy();
    await waitFor(() => expect(lastConditions()).toEqual({ groupIds: ["g1"], testIds: ["t1"] }));
  });

  it("отбор из фильтра теста стоит в первом слоте сравнения", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" adhoc={{ sources: ["web"] }} onOpenPassages={vi.fn()} />);

    expect(await screen.findByText("Сравнение срезов")).toBeTruthy();
    await waitFor(() => expect(lastConditions()).toEqual({ sources: ["web"] }));
  });

  it("сравнение одно на две метрики: «Качество вопросов» считает психометрика", async () => {
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);
    await screen.findByText("Розница, первый поток");

    await userEvent.click(screen.getByRole("button", { name: "Сравнение" }));
    await userEvent.click(await screen.findByRole("button", { name: "Качество вопросов" }));

    await waitFor(() => expect(asked("/api/analytics/psychometrics/t1/slices").length).toBeGreaterThan(0));
  });

  it("«Качество вопросов» считается в той же рамке периода", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" adhoc={{ sources: ["web"] }} onOpenPassages={vi.fn()} />);
    expect(await screen.findByText("Сравнение срезов")).toBeTruthy();

    await userEvent.click(screen.getByLabelText("Период с"));
    await userEvent.click(await screen.findByRole("button", { name: "15" }));
    await userEvent.click(await screen.findByRole("button", { name: "Качество вопросов" }));

    await waitFor(() => expect(asked("/api/analytics/psychometrics/t1/slices").length).toBeGreaterThan(0));
    const url = asked("/api/analytics/psychometrics/t1/slices").at(-1) ?? "";
    expect(new URLSearchParams(url.split("?")[1]).get("from")).toMatch(/^\d{4}-\d{2}-15$/);
  });

  it("правило попытки среза правится там же, где остальные условия, и уходит в срез", async () => {
    render(<TestSlicesTab {...PAGE} testId="t1" measurement onOpenPassages={vi.fn()} />);
    await screen.findByText("Розница, первый поток");

    await userEvent.click(screen.getAllByRole("button", { name: /Действия/ })[0]);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Изменить условия" }));
    expect(await screen.findByLabelText(/^Только лучшая/)).toBeDisabled();
    await userEvent.click(screen.getByLabelText("Только последняя"));
    await userEvent.click(screen.getByRole("button", { name: "Применить" }));

    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT")!;
    expect(JSON.parse(String(put[1]!.body)).conditions).toMatchObject({ attempts: "last" });
  });

  it("отбор из фильтра теста не теряется при переключении на «Качество вопросов»", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" adhoc={{ sources: ["web"] }} onOpenPassages={vi.fn()} />);
    expect(await screen.findByText("Сравнение срезов")).toBeTruthy();

    await userEvent.click(await screen.findByRole("button", { name: "Качество вопросов" }));

    await waitFor(() => expect(asked("/api/analytics/psychometrics/t1/slices").length).toBeGreaterThan(0));
    const url = asked("/api/analytics/psychometrics/t1/slices").at(-1) ?? "";
    expect(JSON.parse(new URLSearchParams(url.split("?")[1]).get("conditions") ?? "null"))
      .toEqual({ sources: ["web"] });
  });
});

describe("TestSlicesTab — вид «Результаты по группам»", () => {
  it("stands between the list and the comparison; the list opens by default", async () => {
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);
    await screen.findByText("Розница, первый поток");

    const views = screen.getByRole("group", { name: "Вид вкладки" });
    expect([...views.querySelectorAll("button")].map(button => button.textContent))
      .toEqual(["Список срезов", "Результаты по группам", "Сравнение"]);
    expect(screen.getByText("Сохранённые срезы")).toBeTruthy();
    expect(screen.queryByText("Фильтр теста")).toBeNull();
  });

  it("stands under the test's filter instead of the period and splits its selection", async () => {
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Результаты по группам" }));

    expect(screen.getByText("Фильтр теста")).toBeTruthy();
    expect(screen.queryByLabelText("Период с")).toBeNull();
    expect(new URLSearchParams(window.location.search).get("view")).toBe("groups");
    await waitFor(() => expect(asked("axis=group").length).toBeGreaterThan(0));
    expect(lastConditions()).toEqual({ sources: ["web"] });
  });

  it("a link with the view opens it", async () => {
    openView("groups");
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);

    expect(screen.getByText("Результаты по группам", { selector: ".ou-card__title" })).toBeTruthy();
    expect(await screen.findByText("Розница, первый поток")).toBeTruthy();
  });

  it("compares a row with the conditions of the filter and of the row together", async () => {
    openView("groups");
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);

    await userEvent.click(await screen.findByRole("button", { name: "Действия со срезом: Розница, первый поток" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Сравнить с другим срезом" }));

    expect(await screen.findByText("Сравнение срезов")).toBeTruthy();
    await waitFor(() => expect(lastConditions()).toEqual({ sources: ["web"], groupIds: ["g1"], testIds: ["t1"] }));
  });
});

describe("TestSlicesTab — «Результат и темы» (эскиз approved/analytics-slices-compare.html)", () => {
  it("selection and its colours survive a visit to another kind of comparison", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" adhoc={{ sources: ["web"] }} onOpenPassages={vi.fn()} />);
    const pickers = () => screen.findAllByRole("button", { name: /Сохранённый срез/ });
    await userEvent.click((await pickers())[1]);
    await userEvent.click(await screen.findByRole("option", { name: "Розница, первый поток" }));
    expect(document.querySelectorAll(".tb-slice-name__dot.ou-boxplot__series--2")).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Качество вопросов" }));
    await userEvent.click(await screen.findByRole("button", { name: "Результат и темы" }));

    expect((await pickers())[1].textContent).toContain("Розница, первый поток");
    await waitFor(() => expect(document.querySelectorAll(".tb-slice-name__dot.ou-boxplot__series--2")).toHaveLength(1));
  });

  it("a questionnaire says that there is nothing to judge by", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" measurement onOpenPassages={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Результат и темы" }));

    expect(await screen.findByText("В этом тесте нет оценивания")).toBeTruthy();
  });
});

describe("TestSlicesTab — вид «Ответы, шкалы и показатели» (PRD-56 FR-07k)", () => {
  it("у измерительного теста сравнение открывается на «Ответах и шкалах»", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" measurement adhoc={{ groupIds: ["g1"] }} onOpenPassages={vi.fn()} />);

    expect(await screen.findByText("Сравнение срезов")).toBeTruthy();
    await waitFor(() => expect(asked("/api/analytics/tests/t1/answer-slices?").length).toBeGreaterThan(0));
    const query = new URLSearchParams(asked("/answer-slices?")[0].split("?")[1]);
    expect(query.get("withWhole")).toBe("1");
    expect(JSON.parse(query.get("conditions") ?? "null")).toEqual({ groupIds: ["g1"] });
    expect(screen.getByRole("button", { name: "Ответы, шкалы и показатели" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("у оцениваемого теста — на «Результате и темах», третий вид доступен переключателем", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" adhoc={{ groupIds: ["g1"] }} onOpenPassages={vi.fn()} />);

    expect(await screen.findByText("Сравнение срезов")).toBeTruthy();
    expect(asked("/answer-slices?")).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "Ответы, шкалы и показатели" }));
    await waitFor(() => expect(asked("/api/analytics/tests/t1/answer-slices?").length).toBeGreaterThan(0));
  });
});

describe("TestSlicesTab — one attempt rule for the comparison (approved/analytics-slices-compare-attempts.html)", () => {
  /** Attempt rule of the last request to an endpoint; `null` — the request names none. */
  const lastRule = (part: string) =>
    new URLSearchParams((asked(part).at(-1) ?? "").split("?")[1]).get("attempts");
  const field = () => screen.getByRole("button", { name: /Попытки/ });
  const choose = async (option: string) => {
    await userEvent.click(field());
    await userEvent.click(await screen.findByRole("option", { name: option }));
  };

  it("stands beside the period in the comparison alone", async () => {
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);
    await screen.findByText("Розница, первый поток");
    expect(screen.queryByRole("button", { name: /Попытки/ })).toBeNull();
    // The list counts every slice by its own rule.
    expect(lastRule("/api/analytics/slices?")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Сравнение" }));
    expect(field().textContent).toContain("Все");
    await waitFor(() => expect(lastRule("/api/analytics/slices?")).toBe("all"));
  });

  it("keeps «Добавить срез» in the same grid of equal cards as the slices", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);

    const cards = (await screen.findByRole("button", { name: "+ Добавить срез" })).closest(".tb-slice-slots")?.children;
    expect(cards).toHaveLength(3);
    const css = readFileSync(resolve(process.cwd(), "client/src/styles/tb-components.css"), "utf8");
    expect(css).toMatch(/\.tb-slice-slots\s*\{[^}]*280px[^}]*grid-auto-rows:\s*1fr/);
  });

  it("acts on all three kinds of comparison", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);
    await screen.findByText("Сравнение срезов");
    await choose("Только первая");
    await waitFor(() => expect(lastRule("/api/analytics/slices?")).toBe("first"));

    await userEvent.click(screen.getByRole("button", { name: "Качество вопросов" }));
    await waitFor(() => expect(lastRule("/api/analytics/psychometrics/t1/slices")).toBe("first"));

    await userEvent.click(screen.getByRole("button", { name: "Ответы, шкалы и показатели" }));
    await waitFor(() => expect(lastRule("/answer-slices?")).toBe("first"));
  });

  it("starts with the rule of the selection the comparison was opened from", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" adhoc={{ attempts: "last" }} onOpenPassages={vi.fn()} />);

    await waitFor(() => expect(field().textContent).toContain("Только последняя"));
    await waitFor(() => expect(lastRule("/api/analytics/slices?")).toBe("last"));
  });

  it("takes the rule of the row sent to the comparison", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        slices: [{
          id: "s1", name: "Розница", conditions: { attempts: "first" }, started: 20, completed: 18, passed: 15,
          participants: 18, passRate: 83, avgPercent: 78, enoughData: true,
        }],
        minObservations: 10,
      }),
    });
    render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);
    await userEvent.click(await screen.findByRole("button", { name: "Действия со срезом: Розница" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Сравнить с другим срезом" }));

    expect(field().textContent).toContain("Только первая");
  });

  it("the best attempt is out of reach without a total score", async () => {
    openView("compare");
    render(
      <TestSlicesTab {...PAGE} testId="t1" bestAttemptUnavailable adhoc={{ attempts: "best" }} onOpenPassages={vi.fn()} />,
    );
    await screen.findByText("Сравнение срезов");
    // A rule that cannot be applied is not taken over from the selection either.
    expect(field().textContent).toContain("Все");

    await userEvent.click(field());
    expect((await screen.findByRole("option", { name: "Только лучшая — у теста нет общего балла" }))
      .getAttribute("aria-disabled")).toBe("true");
  });

  it("says under a slice that its own rule gives way to the common one", async () => {
    openView("compare");
    render(<TestSlicesTab {...PAGE} testId="t1" adhoc={{ attempts: "first" }} onOpenPassages={vi.fn()} />);
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        slices: [{
          id: "adhoc", name: "Текущий отбор", conditions: { attempts: "first" }, started: 20, completed: 18, passed: 15,
          participants: 18, passRate: 83, avgPercent: 78, enoughData: true,
        }],
        minObservations: 10,
      }),
    });
    await screen.findByText("Сравнение срезов");
    expect(screen.queryByText(/В сравнении действует/)).toBeNull();

    await choose("Все");
    expect(await screen.findByText("В срезе задано «Только первая». В сравнении действует «Все».")).toBeTruthy();
  });

  it.each(["Результат и темы", "Качество вопросов", "Ответы, шкалы и показатели"])(
    "the switch of the kinds stands between the cards: %s",
    async kind => {
      openView("compare");
      render(<TestSlicesTab {...PAGE} testId="t1" onOpenPassages={vi.fn()} />);
      await userEvent.click(await screen.findByRole("button", { name: kind }));

      const choice = screen.getByText("Сравнение срезов").closest(".ou-card")!;
      const kinds = screen.getByRole("group", { name: "Что сравнивать" });
      expect(kinds.closest(".ou-card")).toBeNull();
      expect(choice.compareDocumentPosition(kinds) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // What the switch changes stands in a card of its own below it.
      await waitFor(() => expect(
        [...document.querySelectorAll(".ou-card")]
          .some(card => kinds.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING),
      ).toBe(true));
    },
  );
});
