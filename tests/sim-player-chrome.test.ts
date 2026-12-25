/**
 * @module tests/sim-player-chrome
 * @description «Сценарий в ИС», step П4в (П4в-9 — П4в-11; PLAN_sim_run_result.md, task 4): the player's panel
 * and windows drawn from the test's template — the `sim.panel` and `sim.dialog` layouts of `default` through the
 * shared `renderScreenInto` — and the words from the test's labels; a template without the layouts keeps the
 * built-in markup, and the labels apply to it too.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import { renderScreenInto } from "@shared/template/render-screen";
import {
  SIM_LABEL_DECLARATIONS,
  simDeclareDialogView,
  simExitDialogView,
  simLabel,
  simPanelView,
  simRulesDialogView,
  type SimChrome,
} from "@shared/template/sim-chrome";
import { resolveLabels } from "@shared/template/labels";
import { renderSimRulesDialog, simRules } from "@shared/sim/cover";
import type { Scenario } from "@shared/sim/contract";
import { exampleE1 } from "./helpers/sim-example";

const TEMPLATE = resolve(__dirname, "../server/scorm/templates/default");
const layout = (name: string) => readFileSync(resolve(TEMPLATE, "layouts/sim", name), "utf8");
const manifest = JSON.parse(readFileSync(resolve(TEMPLATE, "manifest.json"), "utf8")) as {
  layouts: Record<string, string>;
  labels: Array<{ key: string; default: string; required?: boolean }>;
};

let mounted: MountedPlayer | null = null;
let root: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  root.remove();
  vi.useRealTimers();
});

const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
const chrome = (extra: Partial<SimChrome> = {}): SimChrome => ({
  panel: layout("panel.html"),
  dialog: layout("dialog.html"),
  render: (el, input) => renderScreenInto(el, input),
  ...extra,
});
/** A scenario the test does not grade, with a limit: «Я закончил», the timer and both windows. */
const free = (limitSeconds = 600): Scenario => {
  const { goal: _goal, ...rest } = exampleE1();
  return { ...rest, settings: { ...rest.settings, limitSeconds } } as Scenario;
};

describe("надписи плеера (П4в-11)", () => {
  it("шаблон default объявляет все надписи ядра, с теми же умолчаниями и признаком required", () => {
    for (const decl of SIM_LABEL_DECLARATIONS) {
      const own = manifest.labels.find((l) => l.key === decl.key);
      expect(own, decl.key).toBeDefined();
      expect(own!.default).toBe(decl.default);
      expect(own!.required === true).toBe(decl.required === true);
    }
    expect(manifest.layouts["sim.panel"]).toBe("layouts/sim/panel.html");
    expect(manifest.layouts["sim.dialog"]).toBe("layouts/sim/dialog.html");
  });

  it("обязательную надпись не выключить и не стереть; необязательную — можно", () => {
    const labels = resolveLabels({
      declarations: SIM_LABEL_DECLARATIONS,
      values: { "sim.panel.exit": { on: false }, "sim.panel.timer": { on: false }, "sim.panel.declare": { text: "Готово" } },
      screen: "question",
    });
    expect(labels["sim.panel.exit"]).toBe("Выйти досрочно");
    expect(labels["sim.panel.timer"]).toBe("");
    expect(labels["sim.panel.declare"]).toBe("Готово");
    expect(simLabel({ "sim.rules.start": "  " }, "sim.rules.start")).toBe("Старт");
    expect(simLabel(null, "sim.declare.title")).toBe("Завершить задание?");
  });

  it("последствие выхода и пункты правил пишет ядро, не надпись", () => {
    expect(simExitDialogView(true).description).toBe("Задание будет засчитано как невыполненное. Прогресс не сохранится.");
    expect(simExitDialogView(false).description).toBe("Задание завершится без финала. Прогресс не сохранится.");
    const rules = simRules(exampleE1(), null);
    const view = simRulesDialogView(rules, { "sim.rules.start": "Начать" });
    expect(view.items).toEqual(rules.items);
    expect(view.buttons.map((b) => [b.action, b.label])).toEqual([["sim-cancel", "Отмена"], ["sim-start", "Начать"]]);
    expect(simDeclareDialogView({ "sim.declare.ok": "Сдать" }).buttons[1]).toMatchObject({ action: "sim-declare-ok", label: "Сдать", tone: "primary" });
    expect(renderSimRulesDialog(rules, { "sim.rules.start": "Начать" })).toContain("<span>Начать</span>");
  });

  it("вид панели: таймер скрыт без лимита, кнопки — пока прогон идёт", () => {
    const base = { caption: "Тест", task: "Сделать", counters: [], declareOn: true, labels: null };
    expect(simPanelView({ ...base, hasLimit: false, done: false }).timer.shown).toBe(false);
    const done = simPanelView({ ...base, hasLimit: true, done: true });
    expect([done.timer.shown, done.declare.shown, done.exit.shown]).toEqual([false, false, false]);
  });
});

describe("панель из макета шаблона (П4в-9)", () => {
  it("рисует макет sim.panel: задание, таймер в слоте, кнопки по data-action, слова из надписей", () => {
    mounted = mountPlayer(root, {
      scenario: free(),
      mediaUrl: (f) => f,
      caption: "Аттестация",
      chrome: chrome({ labels: { "sim.panel.declare": "Готово", "sim.panel.exit": "Прервать", "sim.panel.timer": "на задание" } }),
    });
    expect($(".tbsim__bar")).toBeNull();
    const panel = $(".tbsim__chrome .tb-sim-panel")!;
    expect(panel.textContent).toContain("Аттестация");
    expect($('[data-action="sim-declare"]')!.textContent).toBe("Готово");
    expect($('[data-action="sim-exit"]')!.textContent).toBe("Прервать");
    expect($(".ou-timer__lbl")!.textContent).toBe("на задание");
    expect($('[data-slot="sim-timer"]')!.textContent).toBe("10:00");
    vi.advanceTimersByTime(1000);
    expect($('[data-slot="sim-timer"]')!.textContent).toBe("9:59");
  });

  it("«Выйти досрочно» — окно макета sim.dialog kind=exit; «Продолжить» закрывает, «Выйти» кончает прогон", () => {
    const onFinish = vi.fn();
    const onClose = vi.fn();
    mounted = mountPlayer(root, { scenario: free(), mediaUrl: (f) => f, chrome: chrome(), onFinish, onClose });
    $('[data-action="sim-exit"]')!.click();
    const dialog = $('[data-sim-kind="exit"]')!;
    expect(dialog.querySelector(".ou-modal__title")!.textContent).toBe("Выйти досрочно?");
    expect(dialog.querySelector(".ou-modal__desc")!.textContent).toBe("Задание завершится без финала. Прогресс не сохранится.");
    $('[data-action="sim-stay"]')!.click();
    expect($('[data-sim-kind="exit"]')).toBeNull();
    $('[data-action="sim-exit"]')!.click();
    $('[data-action="sim-leave"]')!.click();
    expect(onFinish.mock.calls[0][0]).toMatchObject({ outcome: "exited" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("«Я закончил» — окно kind=declare; Esc возвращает к заданию, «Завершить» кончает прогон", () => {
    const onFinish = vi.fn();
    mounted = mountPlayer(root, { scenario: free(), mediaUrl: (f) => f, chrome: chrome({ labels: { "sim.declare.title": "" } }), onFinish });
    $('[data-action="sim-declare"]')!.click();
    const dialog = $('[data-sim-kind="declare"]')!;
    // The author switched the title off: the layout prints none.
    expect(dialog.querySelector(".ou-modal__title")).toBeNull();
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect($('[data-sim-kind="declare"]')).toBeNull();
    $('[data-action="sim-declare"]')!.click();
    $('[data-action="sim-declare-ok"]')!.click();
    expect(onFinish.mock.calls[0][0]).toMatchObject({ outcome: "declared" });
  });

  it("макет без кнопки выхода выхода не отменяет: ядро добавляет свою", () => {
    mounted = mountPlayer(root, {
      scenario: free(),
      mediaUrl: (f) => f,
      chrome: chrome({ panel: '<div class="tb-sim-panel">{{ sim.panel.task }}</div>' }),
    });
    const exit = [...root.querySelectorAll<HTMLButtonElement>(".tbsim__chrome button")].find((b) => b.textContent === "Выйти досрочно");
    expect(exit).toBeDefined();
    exit!.click();
    expect($('[data-sim-kind="exit"]')).not.toBeNull();
  });

  it("без макетов — встроенная разметка ядра со словами из надписей", () => {
    mounted = mountPlayer(root, {
      scenario: free(),
      mediaUrl: (f) => f,
      chrome: { labels: { "sim.panel.exit": "Прервать", "sim.exit.title": "Уйти?" } },
    });
    expect($(".tbsim__bar")).not.toBeNull();
    const exit = [...root.querySelectorAll<HTMLButtonElement>(".tbsim__bar .tbsim__btn")].find((b) => b.textContent === "Прервать")!;
    exit.click();
    expect($(".tbsim__veil h2")!.textContent).toBe("Уйти?");
  });
});
