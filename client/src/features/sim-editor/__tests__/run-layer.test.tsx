/**
 * @module features/sim-editor/__tests__/run-layer
 * @description Plan Э5, tasks 3 and 4: the author's test run (cards 11.2, 11.3; decisions Э5-1 – Э5-13). The run
 * entries are disabled with a tip while the checks have errors; the layer plays the window's document with the
 * participant's player, starts from the beginning or from the selected scene, lists the protocol as it goes, counts
 * actions, misses and hints, outlines the zones on demand, starts over, and goes back by «К редактированию» only;
 * the result card names the outcome, the checks with their values and the share by weights. A recording (card 11.6,
 * finding 8 of the Э8 acceptance) stands its card over the protocol and marks the row of a milestone «веха N».
 * Step П6 (card 11.8): the trace of the run stays in the window's memory, nothing goes to the network; «Воспроизвести»
 * puts the replay view over the layer, «Закрыть воспроизведение» and Esc take it down, «Начать заново» forgets the run.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { Scenario, SimResult } from "@shared/sim/contract";
import { playable } from "@shared/sim/variant";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { emptyMenu } from "../canvas/menus";
import { editorMenus, type MenuEntry, type MenuState } from "../window/menus";
import { RunLayer } from "../run/run-layer";
import { RunResult, checkValue, outcomeTag } from "../run/run-result";
import { fileNameFrom } from "../run/export-protocol";

const D = "monitor-wuxga";

/** Two scenes: «Список» with a zone to «Карточка», and «Карточка» with a text field and a zone that ends the run. */
function scenario(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "Регистрация", task: "Зарегистрируйте письмо" }), D, [
    { title: "Список", file: "/api/media/a1", w: 1920, h: 1200 },
    { title: "Карточка", file: "/api/media/a2", w: 1920, h: 1200 },
  ], {}).scenario;
  const a = s.variants[0].scenes.find((x) => x.title === "Список")!;
  const b = s.variants[0].scenes.find((x) => x.title === "Карточка")!;
  return {
    ...s,
    fields: [{ id: "num", title: "Рег. номер", kind: "text" }],
    goal: { checks: [{ title: "Номер", when: { filled: ["num"] }, weight: 1 }] },
    variants: [{
      ...s.variants[0],
      title: "Монитор",
      start: a.id,
      scenes: [
        { ...a, zones: [{ id: "open", title: "Открыть", x: 0, y: 0, w: 100, h: 100, branches: [{ effects: [{ goto: b.id }] }] }] },
        {
          ...b,
          fields: [{ field: "num", x: 200, y: 200, w: 300, h: 40 }],
          zones: [{ id: "ok", title: "ОК", x: 0, y: 0, w: 100, h: 100, branches: [{ effects: [{ finish: {} }] }] }],
        },
      ],
    }],
  } as Scenario;
}

describe("входы в прогон (решение Э5-2)", () => {
  const STATE: MenuState = {
    canSave: true, saveHint: "", canPublish: false, publishHint: "", canRevert: false, canUndo: false, canRedo: false,
    sceneSelected: true, hasProblems: false, leftPanel: true, rightPanel: true, checksPanel: false, manyDevices: false,
  };
  const run = (s: MenuState) =>
    editorMenus(s).find((m) => m.title === "Сценарий")!.entries.filter((e): e is MenuEntry => e.kind === "item" && e.command.startsWith("run"));

  it("без ошибок оба пункта доступны; без сцены «с текущей сцены» просит её выделить", () => {
    expect(run({ ...STATE, runHint: null, sceneShown: true }).map((e) => e.disabled)).toEqual([false, false]);
    expect(run({ ...STATE, runHint: null, sceneShown: false }).map((e) => e.disabled)).toEqual([false, "Выделите сцену"]);
  });

  it("с ошибками проверок пункты погашены с подсказкой", () => {
    const hint = "Исправьте ошибки, чтобы запустить прогон";
    expect(run({ ...STATE, runHint: hint, sceneShown: true }).map((e) => e.disabled)).toEqual([hint, hint]);
    const item = emptyMenu({ canPaste: true, runHint: hint }).find((e): e is MenuEntry => e.kind === "item" && e.command === "runFromScene")!;
    expect(item.disabled).toBe(hint);
    expect(emptyMenu({ canPaste: true }).find((e): e is MenuEntry => e.kind === "item" && e.command === "runFromScene")!.disabled).toBe(false);
  });
});

describe("слой прогона (11.2)", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const mount = (over: Partial<Parameters<typeof RunLayer>[0]> = {}) => {
    const sc = scenario();
    const onBack = vi.fn();
    const onExport = vi.fn();
    const p = { scenario: sc, device: D, scene: sc.variants[0].scenes.find((x) => x.title === "Карточка")!.id, start: "start" as const, mediaUrl: (f: string) => f, onBack, onExport, ...over };
    const view = render(<RunLayer {...p} />);
    return { ...view, p, onBack, onExport };
  };
  /** Click the middle of the run's first zone: the canvas maps client coordinates through its scale. */
  const clickFirstZone = (container: HTMLElement) => {
    const canvas = container.querySelector<HTMLElement>(".tbsim__canvas")!;
    const scale = Number(/scale\(([^)]+)\)/.exec(canvas.style.transform)?.[1] ?? "1");
    act(() => { canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 50 * scale, clientY: 50 * scale })); });
  };
  const protocol = () => within(screen.getByRole("complementary", { name: "Протокол прогона" }));

  it("шапка: название, устройство, «Начать» с двумя пунктами; первая строка протокола — вход на стартовую сцену", () => {
    mount();
    expect(screen.getByRole("heading", { name: "Тестовый прогон" })).toBeTruthy();
    expect(screen.getByText("Регистрация · Монитор 1920 × 1200")).toBeTruthy();
    expect(protocol().getByText("Вход: Список")).toBeTruthy();
    expect(protocol().getByText("действий 0")).toBeTruthy();
  });

  it("старт с выбранной сцены — плеер входит на неё", () => {
    mount({ start: "scene" });
    expect(protocol().getByText("Вход: Карточка")).toBeTruthy();
  });

  it("без выбранной сцены — только «С начала»", () => {
    mount({ scene: undefined, start: "scene" });
    expect(protocol().getByText("Вход: Список")).toBeTruthy();
  });

  it("действия идут в протокол по ходу прогона; «Начать заново» очищает его", () => {
    const { container } = mount();
    clickFirstZone(container);
    expect(protocol().getByText("«Открыть»")).toBeTruthy();
    expect(protocol().getByText("Вход: Карточка")).toBeTruthy();
    expect(protocol().getByText("действий 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Начать заново" }));
    expect(protocol().queryByText("«Открыть»")).toBeNull();
  });

  it("запись маршрута: карточка над протоколом считает вехи, строка действия помечена «веха 1»", () => {
    const { container } = mount({ record: { title: "Маршрут 4", onStop: vi.fn() } });
    expect(screen.getByRole("heading", { name: "Маршрут «Маршрут 4»" })).toBeTruthy();
    expect(protocol().getByText("вех 0")).toBeTruthy();
    expect(protocol().getByText("каждое принятое действие — веха, по порядку")).toBeTruthy();
    clickFirstZone(container);
    expect(protocol().getByText("вех 1")).toBeTruthy();
    expect(protocol().getByText("веха 1")).toBeTruthy();
  });

  it("обычный прогон карточки записи не показывает", () => {
    const { container } = mount();
    clickFirstZone(container);
    expect(protocol().queryByText(/^вех /)).toBeNull();
    expect(protocol().queryByText("веха 1")).toBeNull();
  });

  it("«Показать зоны» обводит зоны, не начиная прогон заново", () => {
    const { container } = mount();
    expect(container.querySelectorAll(".tbsim__zonebox")).toHaveLength(0);
    fireEvent.click(screen.getByLabelText("Показать зоны"));
    expect(container.querySelectorAll(".tbsim__zonebox")).toHaveLength(1);
  });

  it("«К редактированию» — выход; Escape остаётся плееру", () => {
    const { onBack } = mount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "К редактированию" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("конец прогона: карточка итога вместо окна плеера; выгрузка получает протокол", () => {
    const { container, onExport } = mount({ start: "scene" });
    clickFirstZone(container);
    expect(container.querySelector(".tbsim__veil")).toBeNull();
    expect(screen.getByRole("heading", { name: "Прогон завершён" })).toBeTruthy();
    expect(screen.getByText("цель не достигнута")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Выгрузить протокол в Excel" }));
    expect(onExport).toHaveBeenCalledTimes(1);
    expect(onExport.mock.calls[0][0].map((e: { type: string }) => e.type)).toEqual(["enter", "action", "goal"]);
  });
});

describe("воспроизведение тестового прогона (шаг П6, 11.8)", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("след живёт в памяти окна и в сеть не уходит; «Воспроизвести» открывает вид, «Закрыть воспроизведение» и «Начать заново» его снимают", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("no network")));
    vi.stubGlobal("fetch", fetchSpy);
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal("navigator", { ...navigator, sendBeacon });
    const sc = scenario();
    const { container } = render(
      <RunLayer
        scenario={sc}
        device={D}
        scene={sc.variants[0].scenes.find((x) => x.title === "Карточка")!.id}
        start="scene"
        mediaUrl={(f) => f}
        onBack={vi.fn()}
        onExport={vi.fn()}
      />,
    );
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    const canvas = container.querySelector<HTMLElement>(".tbsim__canvas")!;
    const scale = Number(/scale\(([^)]+)\)/.exec(canvas.style.transform)?.[1] ?? "1");
    act(() => { canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 50 * scale, clientY: 50 * scale })); });
    expect(screen.getByRole("heading", { name: "Прогон завершён" })).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });

    fireEvent.click(screen.getByRole("button", { name: "Воспроизвести" }));
    const region = await screen.findByRole("region", { name: "Воспроизведение прогона" });
    expect(within(region).getByRole("heading", { name: "Воспроизведение прогона" })).toBeTruthy();
    expect(within(region).queryByText("Следа у прогона нет — воспроизведение по протоколу")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(sendBeacon).not.toHaveBeenCalled();

    fireEvent.click(within(region).getByRole("button", { name: "Закрыть воспроизведение" }));
    expect(screen.queryByRole("region", { name: "Воспроизведение прогона" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Прогон завершён" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Воспроизвести" }));
    await screen.findByRole("region", { name: "Воспроизведение прогона" });
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Воспроизведение прогона" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Начать заново" }));
    expect(screen.queryByRole("button", { name: "Воспроизвести" })).toBeNull();
  });
});

describe("итог прогона (11.3)", () => {
  const view = playable(scenario(), D);
  const result = (over: Partial<SimResult>): SimResult => ({
    format: "skillum.sim-result", version: 3, scenario: { title: "Р" }, startedAt: "", durationMs: 72_000, outcome: "partial",
    goal: { scene: "card", share: 0.8, end: "final", checks: [
      { title: "Номер", field: "num", passed: true, critical: false, weight: 4 },
      { title: "Исполнитель", field: "exec", passed: false, critical: false, weight: 1 },
    ] },
    counts: { actions: 0, misses: 0, blocked: 0, wrongValues: 0, detours: 0, traps: 0, hints: 0 },
    traps: [], fields: { num: "ВХ-1" }, events: [], ...over,
  } as SimResult);

  it("исходы словами", () => {
    expect(outcomeTag(result({ outcome: "success" }))).toEqual({ text: "цель достигнута", tone: "success" });
    expect(outcomeTag(result({ outcome: "partial" }))).toEqual({ text: "цель достигнута частично", tone: "warning" });
    expect(outcomeTag(result({ outcome: "fail" }))).toEqual({ text: "цель не достигнута", tone: "error" });
    expect(outcomeTag(result({ outcome: "fail", goal: { scene: "c", checks: [], share: 0, end: "abort", error: "Удалил" } })).text).toBe("провал");
    expect(outcomeTag(result({ outcome: "exited", goal: null })).text).toBe("выход досрочно");
  });

  it("проверки со значениями, «—» у пустого поля; доля по весам с запятой", () => {
    render(<RunResult result={result({})} scenario={view} />);
    expect(screen.getByText("Номер")).toBeTruthy();
    expect(screen.getByText("ВХ-1")).toBeTruthy();
    expect(screen.getByText("—")).toBeTruthy();
    expect(screen.getByText("Доля по весам 0,8")).toBeTruthy();
    expect(screen.getByRole("img", { name: "выполнена" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "не выполнена" })).toBeTruthy();
  });

  it("проверка по операции — «отмечена» или «не отмечена»", () => {
    const c = { field: "op:reg", passed: true, critical: true, weight: 1 };
    expect(checkValue(c, result({ operations: [{ id: "reg", t: 1 }] }), view)).toBe("отмечена");
    expect(checkValue(c, result({ operations: [] }), view)).toBe("не отмечена");
  });

  it("имя файла протокола из заголовка ответа", () => {
    expect(fileNameFrom(`attachment; filename="run-protocol.xlsx"; filename*=UTF-8''${encodeURIComponent("Протокол прогона — Р.xlsx")}`, "x")).toBe("Протокол прогона — Р.xlsx");
    expect(fileNameFrom(null, "x.xlsx")).toBe("x.xlsx");
  });
});
