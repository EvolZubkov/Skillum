/**
 * @module tests/sim-keyboard-menus
 * @description Keyboard, focus and menus of the engine (`shared/sim/engine`, `shared/sim/focus`,
 * `shared/sim/menus`; PLAN_sim_e6_model.md, tasks 2, 3, 5 and 6) on the full reference example: the
 * card walked from the keyboard only, the route «Меню «Файл»» by the mouse and from the keyboard,
 * closing levels, a context menu, a scene-double, a hint closed by the participant — and for each the
 * circle «run → LMS codec → replay» that gives back the same result.
 */
import { describe, it, expect } from "vitest";
import { accessKeyMatches, createRun, type SimRun } from "@shared/sim/engine";
import { decodeProtocol, encodeProtocol } from "@shared/sim/protocol-codec";
import { replayRun } from "@shared/sim/replay";
import { walkedRoutes } from "@shared/sim/routes";
import { protocolRows } from "@shared/sim/protocol-rows";
import { playable } from "@shared/sim/variant";
import type { Scenario, Scene, SimResult } from "@shared/sim/contract";
import { exampleFull } from "./helpers/sim-example";
import { clickZone, startRun, type Clock } from "./helpers/sim-drive";

const scene = (s: Scenario, id: string): Scene => s.variants[0].scenes.find((x) => x.id === id)!;

/** Press Tab until focus is on the target. */
function tabTo(run: SimRun, target: string): void {
  for (let i = 0; i < 20 && run.focused() !== target; i += 1) run.key("Tab");
  expect(run.focused()).toBe(target);
}

/** Play with a pause of 500 ms before every step. */
function live(s: Scenario, play: (run: SimRun, step: () => void, clock: Clock) => void): SimResult {
  const { run, clock } = startRun(s);
  play(run, () => clock.advance(500), clock);
  return run.result();
}

/** Through the codec and back, replayed; the replayed result equals the live one. */
function circle(s: Scenario, result: SimResult): string {
  const encoded = encodeProtocol(result.events, result.durationMs);
  const decoded = decodeProtocol(encoded);
  expect(decoded).not.toBeNull();
  const replayed = replayRun(s, { events: decoded!.events, durationMs: decoded!.durationMs });
  expect({ ...replayed.result, startedAt: "" }).toEqual({ ...result, startedAt: "" });
  expect(replayRun(s, result).consistent).toBe(true);
  return encoded;
}

/** The middle of a frame. */
const mid = (f: { x: number; y: number; w: number; h: number }) => [f.x + f.w / 2, f.y + f.h / 2] as const;

/** The card filled from the keyboard after it opened with focus on the number. */
function cardByKeyboard(run: SimRun, step: () => void): void {
  expect(run.focused()).toBe("field:num");
  step(); run.commitField("num", "ВХ-1183");
  step(); run.key("Tab");
  expect(run.focused()).toBe("field:topic");
  step(); run.commitField("topic", "Запрос коммерческого предложения");
  step(); run.key("Tab");
  step(); run.key("ArrowDown");
  expect(run.value("exec")).toBe("petrova");
  step(); tabTo(run, "zone:form-corr");
  step(); run.key("Enter");
  expect(run.scene().id).toBe("form-dir");
  step(); tabTo(run, "zone:dir-row-2");
  step(); run.key("Space");
  step(); tabTo(run, "zone:dir-choose");
  step(); run.key("Enter");
  expect(run.scene().id).toBe("form");
  expect(run.focused()).toBe("field:num");
  // Enter in a field does the default zone «Сохранить и закрыть», the confirmation has «ОК» in focus.
  step(); run.key("Enter");
  expect(run.scene().id).toBe("form-confirm");
  step(); run.key("Enter");
}

describe("обход и клавиатура", () => {
  it("карточка примера только с клавиатуры: успех, маршрут по кнопке, шаги фокуса со своей ценой", () => {
    const s = exampleFull();
    const result = live(s, (run, step) => {
      step(); run.key("Tab");
      expect(run.focused()).toBe("zone:home-inbox");
      step(); run.key("Enter");
      step(); tabTo(run, "zone:list-create");
      step(); run.key("Enter");
      cardByKeyboard(run, step);
    });
    expect(result.outcome).toBe("success");
    const actions = result.events.filter((e) => e.type === "action");
    expect(actions.every((e) => e.type === "action" && e.via === "keyboard")).toBe(true);
    const focusSteps = result.events.filter((e) => e.type === "focus");
    expect(focusSteps.length).toBeGreaterThan(5);
    // Focus steps are not actions, but they cost: counts.actions has the zones and commits only.
    expect(result.counts.actions).toBe(actions.length + result.events.filter((e) => e.type === "value").length);
    expect(result.events.find((e) => e.type === "value" && e.field === "exec")).toMatchObject({ via: "key", correct: true });
    expect(walkedRoutes(replayRun(s, result).routes).map((r) => r.route.id)).toContain("toolbar");
    const encoded = circle(s, result);
    expect(encoded).toMatch(/^3;/);
    expect(encoded).toContain(";kTab=zone:home-inbox@");
    expect(encoded).toContain(";qexec=petrova@");
  });

  it("Tab без порядка обхода идёт по полям, затем по зонам; Shift+Tab — назад по кругу", () => {
    const s = exampleFull();
    delete scene(s, "form").focus;
    const { run } = startRun(s);
    clickZone(run, "home-inbox");
    clickZone(run, "list-create");
    expect(run.focused()).toBeNull();
    run.key("Tab");
    expect(run.focused()).toBe("field:num");
    run.key("Shift+Tab");
    expect(run.focused()).toBe("zone:form-cancel");
  });

  it("пробел на флажке ставит и снимает его; стрелка в выборе — соседний вариант по кругу", () => {
    const s = exampleFull();
    const { run } = startRun(s);
    clickZone(run, "home-inbox");
    clickZone(run, "list-create");
    const before = run.result().cost;
    tabTo(run, "field:urgent");
    run.key("Space");
    expect(run.fieldValue("urgent")).toBe(true);
    run.key("Space");
    expect(run.fieldValue("urgent")).toBe(false);
    tabTo(run, "field:exec");
    run.key("ArrowUp");
    expect(run.value("exec")).toBe("smirnova");
    run.key("ArrowDown");
    expect(run.value("exec")).toBe("ivanov");
    const r = run.result();
    const focusCost = r.events.filter((e) => e.type === "focus").length * 0.5;
    expect(r.cost - before).toBeCloseTo(focusCost + 4 * 0.5);
  });

  it("стрелки по вариантам выбирают без вердикта; вердикт — при уходе из группы (решение 35, уточнение 2026-12-23)", () => {
    const s = exampleFull();
    s.settings.hints = { enabled: true, afterStalls: 1 };
    const exec = s.fields.find((f) => f.id === "exec")!;
    exec.inputFault = true;
    const result = live(s, (run, step) => {
      clickZone(run, "home-inbox");
      clickZone(run, "list-create");
      step(); tabTo(run, "field:exec");
      const before = run.result();
      step(); run.key("ArrowUp");
      step(); run.key("ArrowUp");
      expect(run.value("exec")).toBe("sidorov");
      expect(run.isWrong("exec")).toBe(false);
      // Going through the options: each press is paid for, but it is no fault and no stall into a hint.
      const during = run.result();
      expect(during.counts.wrongValues).toBe(before.counts.wrongValues);
      expect(during.counts.actions).toBe(before.counts.actions + 2);
      expect(run.hint()).toBeNull();
      const values = during.events.filter((e) => e.type === "value" && e.field === "exec");
      expect(values.map((e) => e.type === "value" && e.correct)).toEqual([null, null]);
      // Leaving the group judges the value it was left with, on its last event.
      step(); run.key("Tab");
      expect(run.isWrong("exec")).toBe(true);
      const after = run.result();
      expect(after.counts.wrongValues).toBe(before.counts.wrongValues + 1);
      const judged = after.events.filter((e) => e.type === "value" && e.field === "exec");
      expect(judged.map((e) => e.type === "value" && e.correct)).toEqual([null, false]);
      // A click on an option is a choice made on purpose: judged at once.
      step(); tabTo(run, "field:exec");
      step(); run.key("ArrowDown");
      step(); run.commitField("exec", "petrova");
      const last = run.result().events.filter((e) => e.type === "value" && e.field === "exec").slice(-2);
      expect(last.map((e) => e.type === "value" && e.correct)).toEqual([false, true]);
      step(); run.key("ArrowDown");
      // Ending the run leaves the group too.
      step(); run.exit();
      expect(run.result().events.filter((e) => e.type === "value" && e.field === "exec").pop()).toMatchObject({ value: "sidorov", correct: false });
    });
    circle(s, result);
  });

  it("сочетание сцены сильнее обхода: Escape диалога удаления — его сочетание", () => {
    const s = exampleFull();
    const { run } = startRun(s);
    clickZone(run, "home-inbox");
    clickZone(run, "list-delete");
    expect(run.focused()).toBe("zone:delete-no");
    const r = run.key("Escape");
    expect(r.kind).toBe("action");
  });

  it("клик по зоне порядка переносит фокус без шага", () => {
    const s = exampleFull();
    const { run } = startRun(s);
    clickZone(run, "home-inbox");
    expect(run.result().events.some((e) => e.type === "focus")).toBe(false);
    run.key("Tab");
    expect(run.focused()).toBe("zone:list-create");
  });
});

describe("меню", () => {
  it("маршрут «Меню «Файл»» мышью: раскрытие, пункт, распознан маршрут меню", () => {
    const s = exampleFull();
    const place = scene(s, "list").menus![0];
    const result = live(s, (run, step) => {
      step(); clickZone(run, "home-inbox");
      step(); run.click(...mid(place.items![0]));
      const view = run.menuView()!;
      expect(view).toMatchObject({ menu: "main", kind: "bar", root: "file" });
      expect(view.levels).toEqual([expect.objectContaining({ menu: "file", item: "file", media: "file-menu", x: 19, y: 132, highlight: null })]);
      step(); run.click(...mid(place.levels![0].items[0]));
      expect(run.scene().id).toBe("form");
      expect(run.menuView()).toBeNull();
      cardByKeyboard(run, step);
    });
    expect(result.outcome).toBe("success");
    expect(result.events.find((e) => e.type === "menu")).toMatchObject({ menu: "main", item: "file", open: true, via: "pointer" });
    expect(result.events.find((e) => e.type === "action" && e.menu === "file")).toMatchObject({ id: "create", step: "progress" });
    expect(walkedRoutes(replayRun(s, result).routes).map((r) => r.route.id)).toContain("menu");
    const encoded = circle(s, result);
    expect(encoded).toContain(";lmain/file@");
    expect(encoded).toContain(";ifile/create@");
    expect(encoded).not.toContain(";m");
  });

  it("маршрут меню с клавиатуры: Alt+Ф раскрывает «Файл» с выделенным первым пунктом, С задействует «Создать»", () => {
    const s = exampleFull();
    const result = live(s, (run, step) => {
      step(); clickZone(run, "home-inbox");
      step(); run.key("Alt+A", "ф");
      expect(run.menuView()!.levels[0].highlight).toBe("create");
      step(); run.key("C", "с");
      expect(run.scene().id).toBe("form");
      step(); run.exit();
    });
    expect(result.events.filter((e) => e.type === "menu" || e.type === "action").map((e) => e.type === "menu" ? `menu:${e.menu}/${e.item}:${e.via}` : `${e.type}:${e.type === "action" ? `${e.menu}/${e.id}:${e.via}` : ""}`))
      .toEqual(["action:undefined/home-inbox:undefined", "menu:main/file:keyboard", "action:file/create:keyboard"]);
    // Alt+access key and the item from the keyboard cost a key each.
    expect(result.cost).toBe(1 + 0.5 + 0.5);
    const encoded = circle(s, result);
    expect(encoded).toContain(";Lmain/file@");
    expect(encoded).toContain(";Ifile/create@");
  });

  it("Alt, стрелки, Esc: выделение строки, раскрытие, закрытие по уровню и целиком", () => {
    const s = exampleFull();
    const result = live(s, (run, step) => {
      step(); clickZone(run, "home-inbox");
      step(); run.key("Alt");
      expect(run.menuView()).toMatchObject({ root: "file", levels: [] });
      step(); run.key("ArrowDown");
      expect(run.menuView()!.levels[0].highlight).toBe("create");
      step(); run.key("ArrowDown");
      step(); run.key("End");
      step(); run.key("ArrowDown");
      // «wrap»: from the last item to the first.
      expect(run.menuView()!.levels[0].highlight).toBe("create");
      step(); run.key("Escape");
      expect(run.menuView()).toMatchObject({ root: "file", levels: [] });
      step(); run.key("Escape");
      expect(run.menuView()).toBeNull();
      step(); run.exit();
    });
    const closes = result.events.filter((e) => e.type === "menu" && !e.open);
    expect(closes).toEqual([
      expect.objectContaining({ menu: "file", via: "keyboard" }),
      expect.objectContaining({ menu: "main", via: "keyboard" }),
    ]);
    expect(result.counts.misses).toBe(0);
    const encoded = circle(s, result);
    expect(encoded).toContain(";Lmain/@");
    expect(encoded).toContain(";kArrowDown=menu:file%2fopen@");
    expect(encoded).toContain(";Cfile@");
    expect(encoded).toContain(";Cmain@");
  });

  it("клик мимо раскрытого меню закрывает его: не промах, дальше клик не проходит, цена клика", () => {
    const s = exampleFull();
    const place = scene(s, "list").menus![0];
    const result = live(s, (run, step) => {
      step(); clickZone(run, "home-inbox");
      step(); run.click(...mid(place.items![0]));
      const before = run.result().cost;
      // «Удалить» lies outside the open level: the click closes the menu and goes no further.
      step(); clickZone(run, "list-delete");
      expect(run.scene().id).toBe("list");
      expect(run.menuView()).toBeNull();
      expect(run.result().cost - before).toBe(1);
      step(); run.exit();
    });
    expect(result.counts.misses).toBe(0);
    expect(result.events.filter((e) => e.type === "menu").map((e) => e.type === "menu" && e.open)).toEqual([true, false]);
    circle(s, result);
  });

  it("клавиша доступа по физической клавише: «Ф» — это A и без символа раскладки", () => {
    expect(accessKeyMatches("Ф", "A", undefined)).toBe(true);
    expect(accessKeyMatches("ф", "B", "Ф")).toBe(true);
    expect(accessKeyMatches("F", "F", undefined)).toBe(true);
    expect(accessKeyMatches("Ф", "B", undefined)).toBe(false);
  });

  it("контекстное меню: правым кликом у указателя, у края — в другую сторону; с клавиатуры — Shift+F10", () => {
    const s = exampleFull();
    s.menus!.push({ id: "row", title: "Строка", kind: "context", items: [{ id: "del", title: "Удалить", key: "У", branches: [{ effects: [{ goto: "list-delete" }] }] }] });
    scene(s, "list").menus!.push({
      menu: "row", on: ["scene"],
      levels: [{ item: "row", media: "file-menu", x: 19, y: 132, items: [{ item: "del", x: 29, y: 138, w: 384, h: 60 }] }],
    });
    const result = live(s, (run, step) => {
      step(); clickZone(run, "home-inbox");
      step(); run.click(1800, 1100, "rightclick");
      expect(run.menuView()!.levels[0]).toMatchObject({ x: 1398, y: 824 });
      step(); run.key("Escape");
      expect(run.menuView()).toBeNull();
      step(); run.click(1000, 600, "rightclick");
      const level = run.menuView()!.levels[0];
      expect(level).toMatchObject({ menu: "row", item: "row", x: 1000, y: 600, highlight: null });
      step(); run.click(...mid(level.items[0]));
      expect(run.scene().id).toBe("list-delete");
      step(); run.exit();
    });
    expect(result.events.find((e) => e.type === "menu" && e.open)).toMatchObject({ menu: "row", on: "scene", via: "pointer" });
    expect(result.events.find((e) => e.type === "action" && e.menu === "row")).toMatchObject({ id: "del" });
    const encoded = circle(s, result);
    expect(encoded).toContain(";lrow/=scene@");

    const { run } = startRun(s);
    clickZone(run, "home-inbox");
    run.key("Shift+F10");
    expect(run.menuView()!.levels[0]).toMatchObject({ x: 19, y: 132, highlight: "del" });
    run.key("Enter");
    expect(run.scene().id).toBe("list-delete");
  });

  it("сцена-дубль: меню раскрыто, пока сцена на экране; Esc выполняет реакции закрытия места", () => {
    const s = exampleFull();
    const list = scene(s, "list");
    const level = list.menus![0].levels![0];
    s.variants[0].scenes.push({
      id: "list-file", title: "Меню «Файл»", elements: [{ id: "bg", media: "list", x: 0, y: 0 }],
      menus: [{ menu: "file", items: level.items, close: { branches: [{ effects: [{ goto: "list" }] }] } }],
    });
    const r1 = replayable(s, (r) => {
      r.key("Escape");
      expect(r.scene().id).toBe("list");
    }, "list-file");
    expect(r1.events.find((e) => e.type === "menu")).toMatchObject({ menu: "file", open: false, via: "keyboard" });

    const r2 = replayable(s, (r) => {
      expect(r.menuView()).toMatchObject({ menu: "file", kind: "drop", levels: [] });
      r.click(...mid(level.items[0]));
      expect(r.scene().id).toBe("form");
    }, "list-file");
    expect(r2.events.find((e) => e.type === "action")).toMatchObject({ menu: "file", id: "create" });
  });

  it("строки протокола называют пункт меню, шаг фокуса и цену", () => {
    const s = exampleFull();
    const result = live(s, (run, step) => {
      step(); run.key("Tab");
      step(); clickZone(run, "home-inbox");
      step(); run.key("Alt+A", "ф");
      step(); run.key("C", "с");
      step(); run.exit();
    });
    const rows = protocolRows(result.events, playable(s)).map((r) => [r.action, r.via, r.cost]);
    expect(rows).toContainEqual(["Tab → «Входящие»", "клавиатура", "0,5"]);
    expect(rows).toContainEqual(["Меню «Строка меню» › «Файл»", "клавиатура", "0,5"]);
    expect(rows).toContainEqual(["Меню «Файл» › «Создать входящий»", "клавиатура", "0,5"]);
  });
});

describe("закрытие подсказки", () => {
  it("× обнуляет счётчик застоя: следующая подсказка — через столько же шагов", () => {
    const s = exampleFull();
    const result = live(s, (run, step) => {
      for (let i = 0; i < 3; i += 1) { step(); run.click(1900, 1190); }
      expect(run.hint()).not.toBeNull();
      step();
      expect(run.closeHint().kind).toBe("hintclose");
      expect(run.hint()).toBeNull();
      for (let i = 0; i < 2; i += 1) { step(); run.click(1900, 1190); }
      expect(run.hint()).toBeNull();
      step(); run.click(1900, 1190);
      expect(run.hint()).not.toBeNull();
      step(); run.exit();
    });
    expect(result.counts.hints).toBe(2);
    expect(result.events.filter((e) => e.type === "hintclose")).toHaveLength(1);
    // Closing a hint is not an action and costs nothing: six misses cost six clicks.
    expect(result.cost).toBe(6);
    expect(circle(s, result)).toContain(";h@");
  });

  it("закрыть нечего — ничего не происходит", () => {
    const { run } = startRun(exampleFull());
    expect(run.closeHint().kind).toBe("none");
    expect(run.result().events.some((e) => e.type === "hintclose")).toBe(false);
  });
});

/** Play from a start scene, then replay the protocol from the same scene and compare. */
function replayable(s: Scenario, play: (run: SimRun) => void, startScene: string): SimResult {
  const { run } = startRunAt(s, startScene);
  play(run);
  const result = run.result();
  const again = startRunAt(s, startScene).run;
  for (const e of result.events) {
    if (e.type === "menu") again.closeMenu(e.menu, e.via);
    if (e.type === "action" && e.menu !== undefined) again.chooseItem(e.menu, e.id, e.via ?? "pointer");
  }
  expect(again.scene().id).toBe(run.scene().id);
  return result;
}

/** A run that starts on the given scene, with a still clock. */
function startRunAt(s: Scenario, startScene: string): { run: SimRun } {
  return { run: createRun(s, { now: () => 1000, startScene }) };
}
