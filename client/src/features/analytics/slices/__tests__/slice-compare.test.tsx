/**
 * @module features/analytics/slices/__tests__/slice-compare
 * @description PRD-56 FR-07: comparison of slices, «Результат и темы» (wireframe
 * approved/analytics-slices-compare.html).
 *
 * The choice of slices is one request, the comparison of the chosen ones is another. What is
 * checked here is what a reader sees in the four cards: people in the totals, passages in the plot,
 * the summary and the matrices; the same topics open in the plot and in the summary; «мало данных»
 * decided row by row.
 */
import { useState } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { summariseSpread } from "@shared/analytics/spread";

import { SliceCompare, type SliceCompareProps } from "../slice-compare";
import { useSliceTones } from "../use-slice-tones";

/** What the list of slices answers with: the choice and the volume of each. */
const available = (id: string, name: string, conditions: Record<string, unknown> = {}) => ({
  id, name, conditions, started: 20, completed: 18, passed: 15, participants: 18,
  passRate: 83, avgPercent: 78, enoughData: true,
});
const SLICES = [
  available("whole", "Тест целиком"),
  available("s1", "Розница", { groupIds: ["g1"] }),
  available("s2", "Офис", { groupIds: ["g2"] }),
  available("s3", "Склад", { groupIds: ["g3"] }),
  available("s4", "Подрядчики", { groupIds: ["g4"] }),
];

/** Result of a measure: every passage has the same percent unless a list is given. */
const measure = (values: number | number[], n = 20, max = 20) => {
  const percents = Array.isArray(values) ? values : Array<number>(n).fill(values);
  return {
    percents: summariseSpread(percents),
    points: summariseSpread(percents.map(value => (value / 100) * max)),
    maxPoints: percents.length ? { min: max, max } : null,
  };
};

/** One compared slice: «Право» with two subtopics and «Логистика» without any. */
const compared = (id: string, name: string, total: number, law: number, over: Record<string, unknown> = {}) => ({
  id, name, conditions: {}, participants: 42, passedParticipants: 40,
  total: measure(total, 20, 50),
  topics: [
    { topicId: "law", ...measure(law), subtopics: [
      { name: "Договоры", ...measure(law - 10, 20, 8) }, { name: "Персональные данные", ...measure(law + 10, 20, 12) },
    ] },
    { topicId: "log", ...measure(75, 20, 10), subtopics: [] },
  ],
  ...over,
});

const COMPARISON = {
  minObservations: 10, adaptive: false, passCriterion: true, threshold: 70,
  differenceColors: { higher: "#0891B2", lower: "#C98A1B" },
  rows: [
    { topicId: "law", topicName: "Право", threshold: 60, subtopics: ["Договоры", "Персональные данные"] },
    { topicId: "log", topicName: "Логистика", threshold: null, subtopics: [] },
  ],
  slices: [compared("s1", "Розница", 80, 70), compared("s2", "Офис", 72, 58), compared("s3", "Склад", 55, 69)],
};

let comparison: typeof COMPARISON & Record<string, unknown>;
let list: unknown[];
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  comparison = COMPARISON;
  list = SLICES;
  fetchMock = vi.fn().mockImplementation(async (url: string) => {
    const query = new URL(url, "http://x").searchParams;
    if (!url.includes("/slices/compare")) return { ok: true, json: async () => ({ slices: list, minObservations: 10 }) };
    const ids = query.getAll("sliceId");
    return {
      ok: true,
      json: async () => ({
        ...comparison,
        slices: ids.flatMap(id => comparison.slices.find(slice => slice.id === id) ?? []),
      }),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => vi.unstubAllGlobals());

/** The comparison with the selection held the way the tab holds it. */
function Compare({ initial = [null], ...rest }: { initial?: Array<string | null> } & Partial<SliceCompareProps>) {
  const [slots, setSlots] = useState(initial);
  return (
    <SliceCompare
      testId="test1" attempts="all" heading={<h2>Сравнение срезов</h2>} onOpenDelivery={vi.fn()} {...rest}
      slots={slots} onSlotsChange={setSlots} tones={useSliceTones(slots)}
    />
  );
}

/** Choose a slice in the last empty slot. */
async function pick(name: string) {
  // Доступное имя кнопке списка даёт ПОДПИСЬ поля, а не выбранное значение, поэтому пустой
  // слот отличается по тексту внутри неё.
  const triggers = await screen.findAllByRole("button", { name: /Сохранённый срез/ });
  const empty = triggers.filter(trigger => trigger.textContent?.includes("— не выбран —"));
  await userEvent.click(empty[empty.length - 1] ?? triggers[triggers.length - 1]);
  await userEvent.click(await screen.findByRole("option", { name }));
}

/** Add an empty slot. */
async function addSlot() {
  await userEvent.click(screen.getByRole("button", { name: "+ Добавить срез" }));
}

/** A card by its title. */
async function card(title: string): Promise<HTMLElement> {
  return (await screen.findByText(title, { selector: ".ou-card__title" })).closest<HTMLElement>(".ou-card")!;
}

/** Text of the cells of the row whose first cell starts with the name. */
function cells(scope: HTMLElement, name: string | RegExp): string[] {
  const row = within(scope).getAllByRole("row").find(item => {
    const text = item.querySelector("td")?.textContent ?? "";
    return typeof name === "string" ? text.startsWith(name) : name.test(text);
  });
  return [...(row?.querySelectorAll("td") ?? [])].slice(1).map(cell => (cell.textContent ?? "").replace(/\u00a0/g, " "));
}

describe("SliceCompare — выбор срезов", () => {
  it("asks for the comparison of the chosen slices in the order they were chosen", async () => {
    render(<Compare />);
    await pick("Офис");
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/slices/compare"))).toBe(false);
    await addSlot();
    await pick("Розница");

    const totals = await card("Итоги прохождения");
    expect(within(totals).getAllByRole("columnheader").map(cell => cell.textContent)).toEqual(["Показатель", "Офис", "Розница"]);
    const url = fetchMock.mock.calls.map(([value]) => String(value)).find(value => value.includes("/slices/compare"))!;
    expect(new URLSearchParams(url.split("?")[1]).getAll("sliceId")).toEqual(["s2", "s1"]);
  });

  it("with one slice asks for the second one", async () => {
    render(<Compare initial={["s1", null]} />);

    expect(await screen.findByText("Выберите второй срез")).toBeTruthy();
    expect(screen.queryByText("Итоги прохождения")).toBeNull();
  });

  // FR-07v: a slice deleted on the list may still sit in a slot of the tab. The slot must read
  // «— не выбран —» rather than keep an id nobody can see, and the comparison must not ask for it.
  it("shows a slot of a deleted slice as empty and does not compare it", async () => {
    list = SLICES.filter(slice => slice.id !== "s2");
    render(<Compare initial={["s1", "s2"]} />);

    expect(await screen.findByText("Выберите второй срез")).toBeTruthy();
    const triggers = screen.getAllByRole("button", { name: /Сохранённый срез/ });
    expect(triggers[1].textContent).toContain("— не выбран —");
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/slices/compare"))).toBe(false);
  });

  it("tells where slices come from when there is nothing to compare with", async () => {
    list = [SLICES[0]];
    render(<Compare initial={["whole", null]} />);

    expect(await screen.findByText("Сохранённых срезов пока нет")).toBeTruthy();
  });

  it("keeps the colour of a slice when its neighbour is removed", async () => {
    render(<Compare initial={["s1", "s2", "s3"]} />);
    const tones = (scope: HTMLElement) => [...scope.querySelectorAll("thead .tb-slice-name__dot")]
      .map(dot => dot.className.match(/series--(\d)/)![1]);
    expect(tones(await card("Итоги прохождения"))).toEqual(["1", "2", "3"]);

    await userEvent.click(screen.getAllByRole("button", { name: "Убрать" })[0]);

    await waitFor(async () => expect(tones(await card("Итоги прохождения"))).toEqual(["2", "3"]));
    const plot = await card("Распределение результатов");
    expect([...plot.querySelectorAll("tbody tr:first-child svg g")].map(g => g.getAttribute("class")))
      .toEqual(["ou-boxplot__series--2", "ou-boxplot__series--3"]);
  });

  it("says that the comparison failed", async () => {
    fetchMock.mockImplementation(async (url: string) => (url.includes("/slices/compare")
      ? { ok: false, status: 500 }
      : { ok: true, json: async () => ({ slices: list }) }));
    render(<Compare initial={["s1", "s2"]} />);

    expect(await screen.findByText("Не удалось сравнить срезы. Обновите страницу.")).toBeTruthy();
  });

  // FR-07f: имя срезу даёт автор, и оно может обещать не то, что срез считает, — поэтому
  // условия видны и в слоте, и подписью под именем столбца.
  it("показывает условия выбранного среза", async () => {
    render(<Compare />);

    await pick("Тест целиком");

    expect(await screen.findByText("Условия отбора · 0")).toBeTruthy();
    expect(screen.getAllByText("без условий — тест целиком").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Убрать" })).toBeTruthy();
  });

  it("не даёт сравнивать больше четырёх срезов и говорит почему", async () => {
    render(<Compare />);

    for (const name of ["Розница", "Офис", "Склад", "Подрядчики"]) {
      await pick(name);
      await addSlot();
    }

    // FR-07g: плитка ВЫКЛЮЧАЕТСЯ, а не исчезает — исчезнувшая читается как «больше срезов
    // нет», а выключенная с подписью объясняет, почему пятого не будет.
    expect(screen.getByRole("button", { name: "+ Добавить срез" })).toBeDisabled();
    expect(screen.getByText(/Сравнивают не больше четырёх/i)).toBeTruthy();
  });

  // Срез, отправленный в сравнение из строки списка, приходит со своим именем: колонка
  // «Текущий отбор» заставила бы гадать, какую строку сюда принесли.
  it("передаёт имя временного среза, чтобы колонка звалась по нему", async () => {
    render(<Compare adhoc={{ groupIds: ["g1"] }} adhocName="Розница" />);

    await waitFor(() => expect(
      fetchMock.mock.calls.some(call => String(call[0]).includes("conditionsName=%D0%A0%D0%BE%D0%B7%D0%BD%D0%B8%D1%86%D0%B0")),
    ).toBe(true));
  });

  // Окно правки условий тест не показывает, и срез без теста перестал бы быть выборкой
  // одного теста: тест обязан пережить правку, как и вариант с версией.
  it("правка условий в слоте сохраняет тест среза", async () => {
    list = [
      SLICES[0],
      { ...SLICES[1], conditions: { testIds: ["test1"], groupIds: ["g1"] } },
    ];

    render(<Compare />);
    await pick("Розница");
    await userEvent.click(screen.getByRole("button", { name: "Изменить условия" }));
    await userEvent.click(await screen.findByRole("button", { name: "Применить" }));

    await waitFor(() => {
      const put = fetchMock.mock.calls.find(call => (call[1] as RequestInit | undefined)?.method === "PUT");
      expect(put).toBeTruthy();
      const body = JSON.parse(String((put![1] as RequestInit).body));
      expect(body.conditions).toMatchObject({ testIds: ["test1"], groupIds: ["g1"] });
    });
  });

  it("правка условий в слоте не теряет оргусловия (FR-06b)", async () => {
    list = [
      SLICES[0],
      { ...SLICES[1], conditions: { testIds: ["test1"], positions: ["Кладовщик"] } },
    ];

    render(<Compare />);
    await pick("Розница");
    await userEvent.click(screen.getByRole("button", { name: "Изменить условия" }));
    await userEvent.click(await screen.findByRole("button", { name: "Применить" }));

    await waitFor(() => {
      const put = fetchMock.mock.calls.find(call => (call[1] as RequestInit | undefined)?.method === "PUT");
      expect(put).toBeTruthy();
      expect(JSON.parse(String((put![1] as RequestInit).body)).conditions)
        .toMatchObject({ positions: ["Кладовщик"] });
    });
  });

  // Править условия можно у СОХРАНЁННОГО среза: «тест целиком» условий не имеет, а набранный
  // отбор правится там, где набран, — в фильтре реестра.
  it("предлагает правку условий только сохранённому срезу", async () => {
    render(<Compare />);

    await pick("Тест целиком");
    expect(screen.queryByRole("button", { name: "Изменить условия" })).toBeNull();

    await addSlot();
    await pick("Розница");
    expect(screen.getByRole("button", { name: "Изменить условия" })).toBeTruthy();
  });
});

describe("SliceCompare — «Итоги прохождения»", () => {
  it("counts people; the share appears from the minimum of observations", async () => {
    comparison = { ...COMPARISON, slices: [
      COMPARISON.slices[0],
      compared("s2", "Офис", 70, 60, { participants: 6, passedParticipants: 6 }),
      compared("s3", "Склад", 70, 60, { participants: 0, passedParticipants: null }),
    ] };
    render(<Compare initial={["s1", "s2", "s3"]} />);

    const totals = await card("Итоги прохождения");
    expect(cells(totals, "Участников с результатом")).toEqual(["42", "6", "0"]);
    expect(cells(totals, "Успешно прошли")).toEqual(["40 из 42 (95,2 %)", "6 из 6", "—"]);
  });

  it("has no line of those who passed without a pass criterion", async () => {
    comparison = { ...COMPARISON, passCriterion: false, threshold: null as never };
    render(<Compare initial={["s1", "s2"]} />);

    const totals = await card("Итоги прохождения");
    expect(within(totals).queryByText(/Успешно/)).toBeNull();
  });
});

describe("SliceCompare — «Распределение результатов»", () => {
  it("draws the test and the topics, every row with a threshold of its own", async () => {
    render(<Compare initial={["s1", "s2"]} />);

    const plot = await card("Распределение результатов");
    const rows = within(plot).getAllByRole("row").slice(1);
    expect(rows.map(row => row.querySelector("td")!.textContent)).toEqual(["Итог по тесту", "Право", "Логистика"]);
    expect(rows.map(row => row.querySelector(".ou-boxplot__threshold")?.getAttribute("x1"))).toEqual(["70%", "60%", undefined]);
    expect([...plot.querySelectorAll(".ou-boxplot__tick")].map(tick => tick.textContent)).toHaveLength(5);
    expect(within(plot).getByText("порог")).toBeTruthy();
  });

  it("opens a topic in the plot and in the summary together", async () => {
    render(<Compare initial={["s1", "s2"]} />);
    const plot = await card("Распределение результатов");
    const summary = await card("Сводные показатели по группам");

    await userEvent.click(within(plot).getByRole("button", { name: "Развернуть: Право" }));
    expect(within(plot).getByText("Договоры")).toBeTruthy();
    expect(within(summary).getByText("Договоры")).toBeTruthy();

    await userEvent.click(within(plot).getByRole("button", { name: "Свернуть темы" }));
    expect(within(summary).queryByText("Договоры")).toBeNull();
    await userEvent.click(within(plot).getByRole("button", { name: "Развернуть темы" }));
    expect(within(summary).getByText("Персональные данные")).toBeTruthy();
    // A subtopic is judged by the threshold of its topic.
    const subtopic = within(plot).getByText("Договоры").closest("tr")!;
    expect(subtopic.querySelector(".ou-boxplot__threshold")?.getAttribute("x1")).toBe("60%");
  });

  it("keeps the line of a slice without passages", async () => {
    comparison = { ...COMPARISON, slices: [
      COMPARISON.slices[0], compared("s2", "Офис", 0, 0, { total: measure([]), topics: [] }),
    ] };
    render(<Compare initial={["s1", "s2"]} />);

    expect(within(await card("Распределение результатов")).getAllByText("нет прохождений")).toHaveLength(3);
  });
});

describe("SliceCompare — «Сводные показатели по группам»", () => {
  it("prints mean, median, minimum, maximum and N of every slice and the range of medians", async () => {
    comparison = { ...COMPARISON, slices: [
      compared("s1", "Розница", 80, 70, { total: measure([50, ...Array<number>(9).fill(80)], 10, 50) }),
      COMPARISON.slices[1],
    ] };
    render(<Compare initial={["s1", "s2"]} />);

    expect(cells(await card("Сводные показатели по группам"), "Итог по тесту"))
      .toEqual(["77", "80", "50", "80", "10", "72", "72", "72", "72", "20", "8"]);
  });

  it("says «мало данных» row by row and leaves N", async () => {
    comparison = { ...COMPARISON, slices: [
      COMPARISON.slices[0],
      compared("s2", "Офис", 72, 58, { topics: [{ topicId: "law", ...measure(58, 7), subtopics: [] }] }),
    ] };
    render(<Compare initial={["s1", "s2"]} />);

    const summary = await card("Сводные показатели по группам");
    expect(cells(summary, "Право")).toEqual(["70", "70", "70", "70", "20", "мало данных", "7", "—"]);
    expect(cells(summary, "Логистика")).toEqual(["75", "75", "75", "75", "20", "нет прохождений", "0", "—"]);
    expect(cells(summary, "Итог по тесту")).toHaveLength(11);
  });

  it("in points prints the maximum of the row, as a range where the passages differ", async () => {
    const wide = { ...measure(70), maxPoints: { min: 16, max: 20 } };
    comparison = { ...COMPARISON, slices: [
      COMPARISON.slices[0], compared("s2", "Офис", 72, 58, { topics: [{ topicId: "law", ...wide, subtopics: [] }] }),
    ] };
    render(<Compare initial={["s1", "s2"]} />);
    const summary = await card("Сводные показатели по группам");
    await userEvent.click(within(summary).getByRole("button", { name: "Баллы" }));

    expect(within(summary).getByText("из 50")).toBeTruthy();
    expect(within(summary).getByText("из 16–20")).toBeTruthy();
    expect(cells(summary, "Итог по тесту").slice(0, 5)).toEqual(["40", "40", "40", "40", "20"]);
    // The plot keeps its percents: rows of different maximums stand on one scale.
    expect(within(await card("Распределение результатов")).getByText("100 %")).toBeTruthy();
  });
});

describe("SliceCompare — «Матрицы различий»", () => {
  it("subtracts the row from the column and leaves the diagonal empty", async () => {
    render(<Compare initial={["s1", "s2", "s3"]} />);

    const matrices = await card("Матрицы различий");
    expect(cells(matrices, "Розница")).toEqual(["—", "−8 п. п.", "−25 п. п."]);
    expect(cells(matrices, "Офис")).toEqual(["+8 п. п.", "—", "−17 п. п."]);
    expect(cells(matrices, "Склад")).toEqual(["+25 п. п.", "+17 п. п.", "—"]);
    const level = (text: string) => within(matrices).getByText(text).closest("td")!.className.match(/tb-diff--\S+/)?.[0];
    expect(["+8 п. п.", "−17 п. п.", "+25 п. п."].map(text => level(text)))
      .toEqual(["tb-diff--higher-1", "tb-diff--lower-2", "tb-diff--higher-3"]);
    expect(within(matrices).getByText("Различия носят описательный характер и не проверялись на статистическую значимость")).toBeTruthy();
  });

  it("opens a topic with its subtopics", async () => {
    render(<Compare initial={["s1", "s2"]} />);
    const matrices = await card("Матрицы различий");
    expect(within(matrices).getAllByRole("table")).toHaveLength(1);

    await userEvent.click(within(matrices).getByRole("button", { name: "Право" }));

    expect(within(matrices).getAllByRole("table")).toHaveLength(4);
    expect(within(matrices).getByText("Тема целиком")).toBeTruthy();
    expect(within(matrices).getByText("Договоры")).toBeTruthy();
  });

  it("subtracts medians and counts in points on demand", async () => {
    comparison = { ...COMPARISON, slices: [
      compared("s1", "Розница", 80, 70, { total: measure([50, ...Array<number>(9).fill(80)], 10, 50) }),
      COMPARISON.slices[1],
    ] };
    render(<Compare initial={["s1", "s2"]} />);
    const matrices = await card("Матрицы различий");
    expect(cells(matrices, "Офис")[0]).toBe("+5 п. п.");

    await userEvent.click(within(matrices).getByRole("button", { name: "Разница медиан" }));
    expect(cells(matrices, "Офис")[0]).toBe("+8 п. п.");
    await userEvent.click(screen.getByRole("button", { name: "Баллы" }));
    expect(cells(matrices, "Офис")[0]).toBe("+4");
  });

  it("says «мало данных» where either side has too few passages", async () => {
    comparison = { ...COMPARISON, slices: [COMPARISON.slices[0], compared("s2", "Офис", 72, 58, { total: measure(72, 7) })] };
    render(<Compare initial={["s1", "s2"]} />);

    expect(cells(await card("Матрицы различий"), "Розница")).toEqual(["—", "мало данных"]);
  });

  it("takes the colours from the settings of the installation", async () => {
    comparison = { ...COMPARISON, differenceColors: { higher: "#112233", lower: "#445566" } };
    render(<Compare initial={["s1", "s2"]} />);

    const scope = (await card("Матрицы различий")).querySelector<HTMLElement>(".tb-diff-scope")!;
    expect(scope.style.getPropertyValue("--tb-diff-higher")).toBe("#112233");
    expect(scope.style.getPropertyValue("--tb-diff-lower")).toBe("#445566");
  });
});

describe("SliceCompare — особые тесты", () => {
  it("an adaptive test has the totals and the way to «Выдача»", async () => {
    comparison = { ...COMPARISON, adaptive: true };
    const onOpenDelivery = vi.fn();
    render(<Compare initial={["s1", "s2"]} onOpenDelivery={onOpenDelivery} />);

    const totals = await card("Итоги прохождения");
    expect(cells(totals, "Участников, завершивших тест")).toEqual(["42", "42"]);
    expect(screen.getByText("Распределения и различий здесь нет")).toBeTruthy();
    expect(screen.queryByText("Матрицы различий")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Открыть «Выдачу»" }));
    expect(onOpenDelivery).toHaveBeenCalled();
  });

  it("a questionnaire has nothing to judge by", async () => {
    render(<Compare initial={["s1", "s2"]} notGraded />);

    expect(await screen.findByText("В этом тесте нет оценивания")).toBeTruthy();
    expect(screen.queryByText("Итоги прохождения")).toBeNull();
  });
});
