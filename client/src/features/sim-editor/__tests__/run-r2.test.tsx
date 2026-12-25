/**
 * @module features/sim-editor/__tests__/run-r2
 * @description Plan Э7, task 8: the test run of step Р2 (cards 11.1, 11.4, 11.5, 11.7; decisions Э7-11, Э7-12). The
 * facts of a run — route, costs, optimum, scenes — are those of `shared/sim/analysis`; the result card shows the axes
 * with an axis that is off as a muted «выключена», the route and the costs, and the research result its finale,
 * efficiency, lostness and scenes; the opening of a context menu reads «Правый клик» with the menu opened; the device
 * of the run is chosen in «Сценарий › Устройство прогона ▸», a device without scenes disabled. «Показать оптимум на
 * карте» runs what the window gives it or stands disabled with the reason (stage Э8, card 11.4).
 */
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Scenario, SimEvent, SimResult } from "@shared/sim/contract";
import { analyzeRun } from "@shared/sim/analysis";
import type { ProtocolRow } from "@shared/sim/protocol-rows";
import type { SimRun } from "@shared/sim/engine";
import { playable } from "@shared/sim/variant";
import { runFacts, type RunFacts } from "../run/run-facts";
import { RunAxes, RunResult, milestonesText } from "../run/run-result";
import { routeMarks } from "../run/record";
import { withContextRows } from "../run/context-rows";
import { editorMenus, NO_SCENES, type MenuEntry, type MenuState } from "../window/menus";
import { exampleE1 } from "../../../../../tests/helpers/sim-example";
import { fillCard, saveAndConfirm, startRun, toCardByButton } from "../../../../../tests/helpers/sim-drive";

/**
 * Plays a scenario with a walk.
 *
 * @param s - The scenario.
 * @param walk - What the participant does.
 * @returns The result.
 */
function play(s: Scenario, walk: (run: SimRun) => void): SimResult {
  const { run } = startRun(s);
  walk(run);
  return run.result();
}

/** The clean run by the «Создать» button of the example. */
const toolbar = (run: SimRun) => {
  toCardByButton(run);
  fillCard(run);
  saveAndConfirm(run);
};

describe("итог прогона Р2", { timeout: 60_000 }, () => {
  it("факты прогона — те же, что у analyzeRun, плюс входы в сцены и сцены лучшего пути", () => {
    const s = exampleE1();
    const r = play(s, toolbar);
    const f = runFacts(s, r);
    expect(f.analysis).toEqual(analyzeRun(s, r));
    expect(f.entered).toBe(7);
    expect(f.bestScenes).toBe(6);
  });

  it("оси, маршрут и стоимости; время без нормы — «выключена», «Показать оптимум на карте» ведёт на карту (11.4)", () => {
    const e1 = exampleE1();
    const s: Scenario = { ...e1, settings: { ...e1.settings, normSeconds: undefined } };
    const r = play(s, toolbar);
    const view = playable(s, r.device);
    render(<RunResult result={r} scenario={view} facts={{ status: "done", facts: runFacts(s, r) }} />);
    expect(screen.getByText("Результат").nextSibling?.textContent).toBe("1,00");
    expect(screen.getByText("Эффективность").nextSibling?.textContent).toBe("1,00");
    expect(screen.getByText("Время").nextSibling?.textContent).toBe("выключена");
    expect(screen.getByText("Маршрут").nextSibling?.textContent).toBe("Кнопка «Создать» · оценка 1");
    expect(screen.getByText("Стоимость прогона").nextSibling?.textContent).toBe("10");
    expect(screen.getByText("Оптимум").nextSibling?.textContent).toBe("9,5");
    expect(screen.getByRole("button", { name: "Показать оптимум на карте" })).toHaveProperty("disabled", true);
    cleanup();
    const onShow = vi.fn();
    render(<RunResult result={r} scenario={view} facts={{ status: "done", facts: runFacts(s, r) }} optimum={{ onShow }} />);
    fireEvent.click(screen.getByRole("button", { name: "Показать оптимум на карте" }));
    expect(onShow).toHaveBeenCalled();
    cleanup();
    render(<RunResult result={r} scenario={view} facts={{ status: "done", facts: runFacts(s, r) }} optimum={{ hint: "Нужно больше одного маршрута устройства" }} />);
    const b = screen.getByRole("button", { name: "Показать оптимум на карте" });
    expect(b).toHaveProperty("disabled", true);
    expect(b.getAttribute("title")).toBe("Нужно больше одного маршрута устройства");
  });

  it("одна дорожка маршрута: «Вехи: N из M, по порядку» и «веха N» на строках протокола (карточка 19.50)", () => {
    const e1 = exampleE1();
    const route = e1.variants[0].routes![0];
    const s: Scenario = { ...e1, variants: e1.variants.map((v, i) => (i === 0 ? { ...v, routes: [route] } : v)) };
    const r = play(s, toolbar);
    const v = s.variants.find((x) => x.id === r.device)!;
    const marks = routeMarks(r.events, v)!;
    const n = route.milestones.length;
    expect([marks.passed, marks.total]).toEqual([n, n]);
    expect([...marks.tags.values()].map((t) => t.text)).toEqual(route.milestones.map((_, i) => `веха ${i + 1}`));
    expect(milestonesText(marks)).toBe(`${n} из ${n}, по порядку`);
    expect(milestonesText({ passed: 1, total: 3 })).toBe("1 из 3");
    // Several routes: which of them the run walked is not one answer, so no milestones are counted.
    expect(routeMarks(r.events, { ...v, routes: [route, route] })).toBeNull();
    const view = playable(s, r.device);
    const facts = { status: "done" as const, facts: runFacts(s, r) };
    render(<RunResult result={r} scenario={view} facts={facts} milestones={marks} />);
    expect(screen.getByText("Вехи").nextSibling?.textContent).toBe(`${n} из ${n}, по порядку`);
  });

  it("досрочный выход и истёкшее время — эффективность «не оценивается», а не 1,00 модели", () => {
    const s = exampleE1();
    const done = play(s, toolbar);
    for (const outcome of ["exited", "timeout"] as const) {
      const r = { ...done, outcome, goal: null };
      const facts = runFacts(s, r);
      expect(facts.analysis.efficiency).not.toBeNull();
      const { unmount } = render(<RunAxes result={r} scenario={playable(s, r.device)} facts={{ status: "done", facts }} />);
      const tile = screen.getByText("Эффективность").parentElement;
      expect(tile?.textContent).toContain("не оценивается");
      expect(tile?.getAttribute("title")).toBe("Прогон не закончен — эффективность не оценивается");
      unmount();
    }
  });

  it("пока факты считаются — «Считается…»", () => {
    const s = exampleE1();
    const r = play(s, toolbar);
    render(<RunAxes result={r} scenario={playable(s, r.device)} facts={{ status: "busy" }} />);
    expect(screen.getByText("Считается…")).toBeTruthy();
  });

  it("исследовательский итог: финал, эффективность, потерянность, входы в сцены рядом с числом сцен лучшего пути", () => {
    const s = exampleE1();
    // Step П4б: the run did not judge its goal — the result says so, the scenario's kind is not read.
    const r = { ...play(s, toolbar), outcome: "finale" as const, judged: false, finale: { scene: "done", title: "Зарегистрировал документ", target: true } };
    const view = playable(s, r.device);
    const facts: RunFacts = {
      analysis: { cost: 14, optimum: 10.5, route: { id: "toolbar", title: "Кнопка «+ Создать»", rating: 1, cost: 11 }, efficiency: 0.79, lostness: 0.19, belowThreshold: false },
      entered: 12,
      bestScenes: 10,
    };
    render(<RunAxes result={r} scenario={view} facts={{ status: "done", facts }} />);
    expect(screen.getByText("Потерянность").nextSibling?.textContent).toBe("0,19");
    expect(screen.getByText("Входов в сцены").nextSibling?.textContent).toBe("12 · лучший путь 10");
    expect(screen.queryByText(/из числа сцен/)).toBeNull();
    expect(screen.getByText("Финал").nextSibling?.textContent).toBe("Зарегистрировал документ · целевой");
    expect(screen.getByText("C* оптимум").nextSibling?.textContent).toBe("10,5");
  });
});

describe("контекстное меню в протоколе (карточка 11.7)", () => {
  it("открытие контекстного меню — «Правый клик» по объекту с меткой открытого меню", () => {
    const view = {
      menus: [{ id: "ctx", kind: "context", title: "Меню строки списка", items: [] }],
      scenes: [{ id: "list", title: "Входящие", zones: [{ id: "table", title: "Таблица" }] }],
    } as unknown as ReturnType<typeof playable>;
    const events: SimEvent[] = [
      { t: 0, type: "enter", scene: "list" },
      { t: 7000, type: "menu", scene: "list", menu: "ctx", open: true, via: "pointer", on: "table" },
      { t: 8000, type: "menu", scene: "list", menu: "ctx", open: true, via: "keyboard", on: "table" },
    ];
    const rows: ProtocolRow[] = events.map((e) => ({ t: e.t, time: "", action: "Меню «Меню строки списка»", via: "мышь", cost: "1" }));
    const out = withContextRows(events, rows, view);
    expect(out[0]).toBe(rows[0]);
    expect(out[1]).toMatchObject({ action: "Правый клик: «Таблица»", tag: { text: "открыто: Меню строки списка", tone: "info" } });
    expect(out[2].action).toBe("Shift+F10: «Таблица»");
  });
});

describe("устройство прогона (решение Э7-11)", () => {
  const STATE: MenuState = {
    canSave: true, saveHint: "", canPublish: false, publishHint: "", canRevert: false, canUndo: false, canRedo: false,
    sceneSelected: true, hasProblems: false, leftPanel: true, rightPanel: true, checksPanel: false, manyDevices: true,
    runDevice: "wuxga",
    runDevices: [
      { id: "wuxga", title: "Монитор WUXGA", size: "1920 × 1200", scenes: 16 },
      { id: "laptop", title: "Ноутбук", size: "1366 × 768", scenes: 0 },
    ],
  };
  it("«Устройство прогона ▸»: выбранное отмечено, устройство без сцен погашено", () => {
    const sub = editorMenus(STATE).find((m) => m.title === "Сценарий")!.entries
      .find((e): e is MenuEntry => e.kind === "item" && e.command === "runDevice")!;
    expect(sub.disabled).toBeFalsy();
    const kids = sub.children!.filter((e): e is MenuEntry => e.kind === "item");
    expect(kids.map((k) => [k.label, k.checked, k.disabled, k.meta])).toEqual([
      ["Монитор WUXGA", true, false, "1920 × 1200"],
      ["Ноутбук", false, NO_SCENES, "1366 × 768"],
    ]);
  });
});
