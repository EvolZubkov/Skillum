/**
 * @module tests/sim-cover
 * @description «Сценарий в ИС» в обычном разделе (техдолг №5): обложка вопроса-сценария и окно
 * правил (`shared/sim/cover.ts`) — по согласованному эскизу sim-scenario-learner.html.
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { DEFAULT_SIM_PENALTIES, resolveSimScoring } from "@shared/sim/scoring";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { SIM_COVER_DEFAULTS, renderSimCover, renderSimRulesDialog, simCoverShot, simCoverState, simRules, simRunReplaces } from "@shared/sim/cover";
import { NO_SCENARIO_REASON, OLD_FORMAT_REASON } from "@shared/sim/upgrade";
import { exampleE1 } from "./helpers/sim-example";
import { exampleConsole } from "./helpers/sim-console";

const scenario: Scenario = exampleE1();

describe("состояние обложки", () => {
  it("читает исход и полного результата веба, и компактной ячейки пакета", () => {
    expect(simCoverState(undefined)).toBe("fresh");
    expect(simCoverState({ outcome: "success", events: [] })).toBe("done");
    expect(simCoverState({ outcome: "partial" })).toBe("done");
    expect(simCoverState({ outcome: "fail" })).toBe("done");
    expect(simCoverState({ outcome: "exited" })).toBe("exited");
    expect(simCoverState({ outcome: "timeout" })).toBe("timeout");
    expect(simCoverState("ответ")).toBe("fresh");
  });

  it("берёт изображение первой сцены", () => {
    expect(simCoverShot(scenario)).toBe("media/home.png");
    expect(simCoverShot(null)).toBeNull();
  });
});

describe("разметка обложки", () => {
  it("не начат — «Пройти» и подпись", () => {
    const html = renderSimCover({ state: "fresh", shotUrl: "media/home.png", retake: false });
    expect(html).toContain('data-action="sim-open"');
    expect(html).toContain("Пройти");
    expect(html).toContain("Задание выполняется на весь экран");
    expect(html).toContain('src="media/home.png"');
  });

  it("завершён — значок в тоне исхода и заголовок; «Пройти заново» только по праву менять ответ", () => {
    const done = renderSimCover({ state: "done", shotUrl: null, retake: false });
    expect(done).toContain("ou-iconbadge--success");
    expect(done).toContain("Задание выполнено");
    expect(done).not.toContain("sim-open");
    expect(renderSimCover({ state: "done", shotUrl: null, retake: true })).toContain("Пройти заново");
    expect(renderSimCover({ state: "exited", shotUrl: null, retake: false })).toContain("Выход досрочно: задание не выполнено");
    expect(renderSimCover({ state: "timeout", shotUrl: null, retake: false })).toContain("ou-iconbadge--warning");
  });

  it("только чтение — без кнопок", () => {
    expect(renderSimCover({ state: "fresh", shotUrl: null, retake: true, readonly: true })).not.toContain("<button");
    expect(renderSimCover({ state: "done", shotUrl: null, retake: true, readonly: true })).not.toContain("<button");
  });

  it("экранирует адрес изображения", () => {
    expect(renderSimCover({ state: "fresh", shotUrl: 'a"b', retake: false })).toContain('src="a&quot;b"');
  });
});

describe("вид обложки — у шаблона (шаг П4в, П4в-3)", () => {
  const states = ["fresh", "done", "exited", "timeout"] as const;

  it("встроенных стилей нет ни в одном состоянии", () => {
    for (const state of states) {
      for (const shotUrl of ["media/home.png", null]) {
        expect(renderSimCover({ state, shotUrl, retake: true })).not.toMatch(/\sstyle="/);
      }
    }
  });

  it("умолчания ядра — один раз и с нулевой специфичностью", () => {
    const html = renderSimCover({ state: "fresh", shotUrl: null, retake: false });
    expect(html.match(/<style/g)).toHaveLength(1);
    const rules = SIM_COVER_DEFAULTS.split("}").filter(Boolean);
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) expect(rule).toMatch(/^:where\(\.tb-sim-cover[\w-]*\)\{/);
  });

  it("шаблон default оформляет каждый класс обложки сам", () => {
    const css = readFileSync(resolve(__dirname, "../server/scorm/templates/default/styles/theme.css"), "utf8");
    const classes = [...SIM_COVER_DEFAULTS.matchAll(/:where\((\.tb-sim-cover[\w-]*)\)/g)].map((m) => m[1]);
    for (const cls of classes) expect(css).toMatch(new RegExp(`^\\${cls} \\{`, "m"));
  });
});

describe("окно правил", () => {
  it("говорит только правду: лимит, ненулевые штрафы, подсказки", () => {
    const rules = simRules(
      { ...scenario, settings: { limitSeconds: 300, hints: { enabled: true, afterStalls: 3 } } },
      { ...DEFAULT_SIM_PENALTIES, miss: 0.02, wrongValue: 0.1, blocked: 0, detour: 0, trap: 0, hint: 0.05 },
    );
    expect(rules.title).toBe("Практическое задание");
    expect(rules.items).toContain("На задание отводится 5 минут. Таймер — на панели над окном системы; когда время выйдет, задание завершится.");
    expect(rules.items).toContain("Балл снижают: клики мимо действий экрана; неверные значения в полях.");
    expect(rules.items).toContain("После 3 лишних шагов подряд появится подсказка. Подсказка тоже снижает балл.");
    expect(rules.items.at(-1)).toContain("Выйти досрочно");
  });

  it("при консоли в сценарии строка о недоступных действиях называет и команды", () => {
    const penalties = { ...DEFAULT_SIM_PENALTIES, miss: 0, wrongValue: 0, blocked: 0.02, detour: 0, trap: 0, hint: 0 };
    expect(simRules(exampleConsole(), penalties).items)
      .toContain("Балл снижают: действия и команды, которые система не даёт выполнить.");
    expect(simRules(scenario, penalties).items)
      .toContain("Балл снижают: действия, которые система не даёт выполнить.");
  });

  it("без лимита, без штрафов и без подсказок — этих строк нет", () => {
    const zero = { miss: 0, blocked: 0, wrongValue: 0, detour: 0, trap: 0, hint: 0 };
    const rules = simRules({ ...scenario, settings: { hints: { enabled: false } } }, zero);
    expect(rules.items).toHaveLength(2);
    expect(simRules({ ...scenario, settings: { hints: { enabled: false } } }, null).items).toHaveLength(2);
    // v3: hints are on unless switched off.
    expect(simRules({ ...scenario, settings: {} }, null).items).toHaveLength(3);
  });

  it("диалог пакета — модальное окно ДС с «Отмена» и «Старт»", () => {
    const html = renderSimRulesDialog(simRules(scenario, null));
    expect(html).toContain("ou-modal");
    expect(html).toContain('data-action="sim-cancel"');
    expect(html).toContain('data-action="sim-start"');
  });
});

describe("окно правил задания без оценки (шаг П4б, эскиз 3.8)", () => {
  const settings = { limitSeconds: 300, hints: { enabled: true, afterStalls: 3 } };
  // A stored research file: no goal, its stored kind is not read.
  const noGoal = (() => {
    const s = { ...scenario, kind: "research", settings } as Scenario;
    delete s.goal;
    return s;
  })();
  const withGoal = { ...scenario, settings } as Scenario;
  const penalties = { ...DEFAULT_SIM_PENALTIES, miss: 0.02, wrongValue: 0.1, blocked: 0.02, detour: 0.02, trap: 0.15, hint: 0.05 };
  const simulation = (level: Record<string, unknown> = {}) => resolveSimScoring({ graded: false, ...level }, null, null);
  const expected = [
    "Задание откроется на весь экран. Выполните действия в окне системы так, как делаете это в работе.",
    "На задание отводится 5 минут. Таймер — на панели над окном системы; когда время выйдет, задание завершится.",
    "После 3 лишних шагов подряд появится подсказка.",
    "Когда закончите, нажмите «Я закончил» на панели.",
    "Выйти досрочно можно кнопкой на панели.",
  ];

  it("сценарий без цели и симуляция — одни строки эскиза: ни слова о балле, строка о «Я закончил», при любой модели", () => {
    expect(simRules(noGoal, penalties).items).toEqual(expected);
    expect(simRules(noGoal, penalties, resolveSimScoring({ model: "axes" }, null, null)).items).toEqual(expected);
    expect(simRules(withGoal, penalties, simulation()).items).toEqual(expected);
    expect(simRules(withGoal, penalties, simulation({ model: "axes" })).items).toEqual(expected);
  });

  it("D2 (карточка 3.10): строка называет кнопку словами автора, как панель; пустая надпись — слова шаблона", () => {
    const line = (labels?: Record<string, string> | null) =>
      simRules(withGoal, penalties, simulation(), { labels }).items.filter((l) => l.startsWith("Когда закончите"));
    expect(line({ "sim.panel.declare": "Готово" })).toEqual(["Когда закончите, нажмите «Готово» на панели."]);
    expect(line({ "sim.panel.declare": "  " })).toEqual(["Когда закончите, нажмите «Я закончил» на панели."]);
    expect(line({})).toEqual(["Когда закончите, нажмите «Я закончил» на панели."]);
    expect(line(null)).toEqual(["Когда закончите, нажмите «Я закончил» на панели."]);
    // The line about the early exit names the action, not the button: the author's word does not touch it.
    const items = simRules(withGoal, penalties, simulation(), { labels: { "sim.panel.declare": "Готово", "sim.panel.exit": "Прервать" } }).items;
    expect(items.at(-1)).toBe("Выйти досрочно можно кнопкой на панели.");
  });

  it("«Я закончил» выключен автором — строки о нём нет", () => {
    const off = { ...withGoal, settings: { ...settings, finishButton: false } } as Scenario;
    expect(simRules(off, penalties, simulation()).items).toEqual(expected.filter((line) => !line.includes("Я закончил")));
  });

  it("тест оценивает сценарий с целью — о цене подсказки и о засчитывании, как раньше, без «Я закончил»", () => {
    const items = simRules(withGoal, penalties, resolveSimScoring({ graded: true }, null, null)).items;
    expect(items).toContain("После 3 лишних шагов подряд появится подсказка. Подсказка тоже снижает балл.");
    expect(items.at(-1)).toBe("Выйти досрочно можно кнопкой на панели. Задание тогда будет засчитано как невыполненное.");
    expect(items.some((line) => line.includes("Я закончил"))).toBe(false);
  });
});

describe("окно правил при оценке по осям (шаг П4, эскиз 3.7)", () => {
  const settings = { limitSeconds: 300, normSeconds: 150, hints: { enabled: true, afterStalls: 3 } };
  const s = { ...scenario, settings } as Scenario;
  const scoring = (level: Record<string, unknown>) => resolveSimScoring({ model: "axes", ...level }, null, { minEfficiency: 0.7 });

  it("состав строк — как в эскизе: состав балла, точность, путь, порог, подсказка", () => {
    const sc = scoring({});
    expect(simRules(s, sc.penalties, sc).items).toEqual([
      "Задание откроется на весь экран. Выполните действия в окне системы так, как делаете это в работе.",
      "На задание отводится 5 минут. Таймер — на панели над окном системы; когда время выйдет, задание завершится.",
      "Балл учитывает, достигнута ли цель, насколько короток путь к ней и сколько было ошибок.",
      "Балл снижают: действия, которые система не даёт выполнить; неверные значения в полях; ошибочные действия с последствиями. Клики мимо действий экрана и лишние шаги удлиняют путь — это тоже снижает балл.",
      "Если путь окажется намного длиннее нужного, задание не будет засчитано.",
      "После 3 лишних шагов подряд появится подсказка. Подсказка тоже снижает балл.",
      "Выйти досрочно можно кнопкой на панели. Задание тогда будет засчитано как невыполненное.",
    ]);
  });

  it("эффективность выключена — о пути, кликах и пороге ни слова", () => {
    const sc = scoring({ axes: { efficiency: false } });
    const items = simRules(s, sc.penalties, sc).items;
    expect(items).toContain("Балл учитывает, достигнута ли цель и сколько было ошибок.");
    expect(items).toContain("Балл снижают: действия, которые система не даёт выполнить; неверные значения в полях; ошибочные действия с последствиями.");
    expect(items.some((i) => i.includes("длиннее нужного") || i.includes("Клики мимо"))).toBe(false);
  });

  it("время учитывается — строка о норме; порога нет — строки о нём нет", () => {
    const sc = resolveSimScoring({ model: "axes", axes: { time: true } }, { minEfficiency: null }, { minEfficiency: 0.7 });
    const items = simRules(s, sc.penalties, sc).items;
    expect(items).toContain("Балл учитывает, достигнута ли цель, насколько короток путь к ней, сколько было ошибок и сколько ушло времени.");
    expect(items).toContain("Балл снижается, если задание займёт больше 2 мин 30 с.");
    expect(items.some((i) => i.includes("длиннее нужного"))).toBe(false);
  });

  it("штрафы точности нулевые — строки «Балл снижают» нет, о пути — своя строка", () => {
    const sc = resolveSimScoring({ model: "axes", penalties: { blocked: 0, wrongValue: 0, trap: 0, hint: 0 } }, null, null);
    const items = simRules(s, sc.penalties, sc).items;
    expect(items.some((i) => i.startsWith("Балл снижают"))).toBe(false);
    expect(items).toContain("Клики мимо действий экрана и лишние шаги удлиняют путь — это снижает балл.");
    expect(items).toContain("После 3 лишних шагов подряд появится подсказка.");
  });

  it("модель штрафами — правила прежние", () => {
    const sc = resolveSimScoring(null, null);
    expect(simRules(s, sc.penalties, sc).items).toEqual(simRules(s, sc.penalties).items);
  });
});

describe("какой прогон остаётся (техдолг №7)", () => {
  it("досрочный выход из повтора не затирает завершённый прогон; время вышло — затирает", () => {
    expect(simRunReplaces({ outcome: "success" }, { outcome: "exited" })).toBe(false);
    expect(simRunReplaces({ outcome: "fail" }, { outcome: "exited" })).toBe(false);
    expect(simRunReplaces({ outcome: "timeout" }, { outcome: "exited" })).toBe(false);
    expect(simRunReplaces({ outcome: "success" }, { outcome: "timeout" })).toBe(true);
    expect(simRunReplaces({ outcome: "success" }, { outcome: "partial" })).toBe(true);
  });

  it("если завершённого не было, записывается любой прогон", () => {
    expect(simRunReplaces(undefined, { outcome: "exited" })).toBe(true);
    expect(simRunReplaces({ outcome: "exited" }, { outcome: "exited" })).toBe(true);
  });
});

describe("сценарий старого формата", () => {
  it("обложка без снимка, правила называют причину вместо падения", () => {
    const old = { format: "skillum.sim-scenario", version: 2, variants: [] };
    expect(simCoverShot(old as never)).toBeNull();
    expect(simRules(old as never, null).items).toEqual([OLD_FORMAT_REASON]);
  });

  it("сценария нет — так и сказано", () => {
    expect(simRules({} as never, null).items).toEqual([NO_SCENARIO_REASON]);
    expect(simRules(null as never, null).items).toEqual([NO_SCENARIO_REASON]);
  });
  it("финал и «Я закончил» — задание завершено", () => {
    expect(simCoverState({ outcome: "finale" })).toBe("done");
    expect(simCoverState({ outcome: "declared" })).toBe("done");
  });
});
