/**
 * @module features/questions/scenario/__tests__/scenario-editor-link.test
 * @description The way into the scenario editor window: its address, a new tab, and
 * «Создать сценарий в банке» (card 5.1 of `test-editor-screens.md`).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { apiRequestMock, invalidateMock } = vi.hoisted(() => ({
  apiRequestMock: vi.fn(),
  invalidateMock: vi.fn(),
}));

vi.mock("@/lib/queryClient", () => ({
  apiRequest: apiRequestMock,
  queryClient: { invalidateQueries: invalidateMock },
}));

import { createBankScenario, openScenarioEditor, scenarioEditorHref } from "../scenario-editor-link";

let openSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  openSpy = vi.spyOn(window, "open");
});

afterEach(() => {
  openSpy.mockRestore();
});

describe("scenario-editor-link", () => {
  it("адрес окна кодирует идентификатор вопроса", () => {
    expect(scenarioEditorHref("a b/c")).toBe("/author/questions/a%20b%2Fc/scenario");
  });

  it("«Открыть в редакторе» открывает окно в новой вкладке", () => {
    openSpy.mockReturnValue(null);
    openScenarioEditor("q1");
    expect(openSpy).toHaveBeenCalledWith("/author/questions/q1/scenario", "_blank", "noopener");
  });

  it("браузер не открыл вкладку — вопрос не создаётся", async () => {
    openSpy.mockReturnValue(null);
    expect(await createBankScenario("bank")).toBe("blocked");
    expect(apiRequestMock).not.toHaveBeenCalled();
  });

  it("заготовка создаётся в теме и открывается в редакторе", async () => {
    const tab = { location: { href: "about:blank" }, close: vi.fn() };
    openSpy.mockReturnValue(tab as never);
    apiRequestMock.mockResolvedValue({ json: async () => ({ id: "q9" }) });

    expect(await createBankScenario("bank")).toBe("opened");
    expect(openSpy).toHaveBeenCalledWith("about:blank", "_blank");
    expect(apiRequestMock).toHaveBeenCalledWith("POST", "/api/questions", {
      topicId: "bank",
      type: "simulation",
      prompt: "Новый сценарий",
      dataJson: {},
      correctJson: {},
    });
    expect(tab.location.href).toBe("/author/questions/q9/scenario");
    expect(tab.close).not.toHaveBeenCalled();
    expect(invalidateMock).toHaveBeenCalledWith({ queryKey: ["/api/questions"] });
  });

  it("создание не удалось — вкладка закрывается", async () => {
    const tab = { location: { href: "about:blank" }, close: vi.fn() };
    openSpy.mockReturnValue(tab as never);
    apiRequestMock.mockRejectedValue(new Error("403"));

    expect(await createBankScenario("bank")).toBe("failed");
    expect(tab.close).toHaveBeenCalled();
  });
});
