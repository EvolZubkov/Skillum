/**
 * @module features/tests/editor/sections/__tests__/scenario-bank-fields.test
 * @description The bank of a scenario item in the test drawer: «Сценарии банка» with «Запустить» and
 * «Открыть в редакторе», «Создать сценарий в банке», the fixed scenario, a bank the reader may not
 * edit (cards 5.1–5.4 of `docs/specs/sim-scenario/test-editor-screens.md`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ToastProvider } from "@skillum/ui-kit";
import type { ScenarioBank } from "../scenario-bank-fields";

const { createMock, openMock, toastMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
  openMock: vi.fn(),
  toastMock: vi.fn(),
}));

vi.mock("@/features/questions/scenario/scenario-editor-link", () => ({
  createBankScenario: createMock,
  openScenarioEditor: openMock,
}));

vi.mock("@/features/questions/scenario/scenario-run", () => ({
  ScenarioRun: ({ caption }: { caption?: string }) => <div data-testid="scenario-run">{caption}</div>,
  requestScenarioFullscreen: vi.fn(),
}));

vi.mock("@skillum/ui-kit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@skillum/ui-kit")>();
  return { ...actual, useToast: () => ({ push: toastMock }) };
});

import { ScenarioBankFields } from "../scenario-bank-fields";

const summary = (title: string) => ({ title, scenes: 11, images: 12, fields: 3, traps: 2, checks: 4, limitSeconds: null });
const bank = (editable: boolean): ScenarioBank => ({
  topicId: "bank",
  topicName: "Работа в СЭД",
  editable,
  scenarios: [
    { questionId: "q1", summary: summary("Регистрация входящего письма"), mediaBytes: 2_400_000, scenario: { id: "s1" } as never },
    { questionId: "q2", summary: summary("Согласование договора"), mediaBytes: 3_100_000, scenario: { id: "s2" } as never },
  ],
}) as unknown as ScenarioBank;

const randomItem = { topicId: "bank", topicName: "Работа в СЭД", questionId: null };
const fixedItem = { ...randomItem, questionId: "q1" };

function renderFields(props: { editable?: boolean; item?: object; beforeActions?: React.ReactNode; banks?: ScenarioBank[] } = {}) {
  const banks = props.banks ?? [bank(props.editable ?? true)];
  const node = (b: ScenarioBank[]) => (
    <ToastProvider>
      <ScenarioBankFields
        item={(props.item ?? randomItem) as never}
        onChange={() => undefined}
        banks={b}
        isLoading={false}
        beforeActions={props.beforeActions}
      />
    </ToastProvider>
  );
  const view = render(node(banks));
  return { ...view, rerenderWith: (b: ScenarioBank[]) => view.rerender(node(b)) };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("Сценарии банка (5.1)", () => {
  it("список показывает каждый сценарий банка с двумя кнопками", () => {
    renderFields();
    expect(screen.getByText("Сценарии банка")).toBeInTheDocument();
    expect(screen.getAllByTestId(/^scenario-bank-row-/)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Запустить «Регистрация входящего письма»" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Открыть в редакторе «Согласование договора»" })).toBeInTheDocument();
    expect(screen.getAllByText(/^11 сцен · 12 изображений · 3 поля · 2 ловушки · цель: 4 проверки · изображения: /)).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Создать сценарий в банке" })).toBeInTheDocument();
  });

  it("«Открыть в редакторе» открывает окно сценария", () => {
    renderFields();
    fireEvent.click(screen.getByRole("button", { name: "Открыть в редакторе «Регистрация входящего письма»" }));
    expect(openMock).toHaveBeenCalledWith("q1");
  });

  it("«Запустить» открывает прогон", () => {
    renderFields();
    fireEvent.click(screen.getByRole("button", { name: "Запустить «Согласование договора»" }));
    expect(screen.getByTestId("scenario-run")).toHaveTextContent("Проверка сценария · результат не сохраняется");
  });

  it("перечитанный список не закрывает прогон", () => {
    const { rerenderWith } = renderFields();
    fireEvent.click(screen.getByRole("button", { name: "Запустить «Согласование договора»" }));
    rerenderWith([bank(true)]);
    expect(screen.getByTestId("scenario-run")).toBeInTheDocument();
  });

  it("«Обязательный» стоит после списка", () => {
    renderFields({ beforeActions: <div data-testid="required-switch" /> });
    const list = screen.getByTestId("scenario-bank-list");
    const required = screen.getByTestId("required-switch");
    expect(list.compareDocumentPosition(required) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("создание не удалось — тост «Не удалось создать вопрос.»", async () => {
    createMock.mockResolvedValue("failed");
    renderFields();
    fireEvent.click(screen.getByRole("button", { name: "Создать сценарий в банке" }));
    expect(createMock).toHaveBeenCalledWith("bank");
    await waitFor(() => expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ tone: "error", description: "Не удалось создать вопрос." })));
  });

  it("браузер не открыл вкладку — ни тоста, ни перемен", async () => {
    createMock.mockResolvedValue("blocked");
    renderFields();
    fireEvent.click(screen.getByRole("button", { name: "Создать сценарий в банке" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Создать сценарий в банке" })).not.toBeDisabled());
    expect(toastMock).not.toHaveBeenCalled();
  });

  it("кнопка создания неактивна, пока идёт запрос", async () => {
    let finish: (v: string) => void = () => undefined;
    createMock.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    renderFields();
    const button = screen.getByRole("button", { name: "Создать сценарий в банке" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(createMock).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();
    finish("opened");
    await waitFor(() => expect(button).not.toBeDisabled());
  });
});

describe("Тема только для чтения (5.3)", () => {
  it("в строках только «Запустить», создания нет", () => {
    renderFields({ editable: false });
    expect(screen.getByRole("button", { name: "Запустить «Регистрация входящего письма»" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Открыть в редакторе/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Создать сценарий в банке" })).not.toBeInTheDocument();
  });
});

describe("Фиксированный сценарий (5.2)", () => {
  it("«Запустить» и «Открыть в редакторе», «Сыграть» нет", () => {
    renderFields({ item: fixedItem });
    expect(screen.getByTestId("scenario-fixed-play")).toHaveTextContent("Запустить");
    expect(screen.queryByText("Сыграть")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("scenario-fixed-edit"));
    expect(openMock).toHaveBeenCalledWith("q1");
    expect(screen.queryByTestId("scenario-bank-list")).not.toBeInTheDocument();
  });

  it("тема только для чтения: остаётся «Запустить»", () => {
    renderFields({ item: fixedItem, editable: false });
    expect(screen.getByTestId("scenario-fixed-play")).toBeInTheDocument();
    expect(screen.queryByTestId("scenario-fixed-edit")).not.toBeInTheDocument();
  });
});
