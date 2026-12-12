/**
 * @module tests/sim-optimum
 * @description `C(r)` and the optimum of contract version 3 (`shared/sim/optimum`; v2-design.md,
 * subsection 2.2; decisions 82 and 86): Dijkstra over run states through the milestones of a route
 * in the order of its arrows, to the finale with every goal check passed. Numbers of the reference
 * example are counted by hand; small scenarios check one rule each — branch conditions, traps and
 * arrows excluded, delays without cost, operations of the goal, fields of three kinds, a research
 * target, the state limit, no routes, ties.
 */
import { describe, it, expect } from "vitest";
import { optimumOf, routeCost, type PathSearch } from "@shared/sim/optimum";
import { playable, type PlayableScenario } from "@shared/sim/variant";
import { SCENARIO_FORMAT, type FieldDef, type Goal, type Route, type Scenario, type Scene, type Settings } from "@shared/sim/contract";
import { exampleE1, exampleFull } from "./helpers/sim-example";

const found = (s: PathSearch) => {
  if (s.status !== "found") throw new Error(`ожидался путь, получено ${s.status}`);
  return s;
};

/** A one-device scenario of the given scenes; the first scene is the start. */
function mini(scenes: Scene[], extra: {
  routes?: Route[]; fields?: FieldDef[]; goal?: Goal; kind?: "control" | "research"; settings?: Settings;
  operations?: Scenario["operations"];
} = {}): PlayableScenario {
  const kind = extra.kind ?? "control";
  const s: Scenario = {
    format: SCENARIO_FORMAT,
    version: 3,
    kind,
    meta: { title: "Мини" },
    ...(extra.settings ? { settings: extra.settings } : {}),
    media: [],
    fields: extra.fields ?? [],
    ...(kind === "control" ? { operations: extra.operations ?? [], goal: extra.goal ?? { checks: [] } } : {}),
    variants: [{
      id: "d", title: "Монитор", preset: "custom", type: "desktop", screen: { w: 800, h: 600 },
      start: scenes[0].id, scenes, routes: extra.routes ?? [],
    }],
  } as Scenario;
  return playable(s);
}

const z = (id: string, effects: unknown[], extra: Record<string, unknown> = {}) =>
  ({ id, x: 0, y: 0, w: 50, h: 20, branches: [{ effects }], ...extra });
const finishScene = (id = "end"): Scene => ({ id, onEnter: { branches: [{ effects: [{ finish: {} }] }] } } as Scene);
const route = (id: string, milestones: Route["milestones"], extra: Partial<Route> = {}): Route =>
  ({ id, title: id, rating: 1, milestones, ...extra });

describe("пример «Регистрация входящего письма», срез Э1", () => {
  // По кнопке «Создать»: «Входящие» 1, «Создать» 1, номер 1, тема 1, «…» у корреспондента 1,
  // строка «ООО «Ромашка»» 1, «Выбрать» 1, исполнитель 1, «Сохранить и закрыть» 1, «Да» 1 — 10.
  // По Ctrl+N то же, но сочетание стоит 0,5 вместо клика по «Создать» — 9,5.
  it("C(r) маршрутов посчитаны вручную: 10 и 9,5; оптимум — Ctrl+N", () => {
    const play = playable(exampleE1());
    const o = optimumOf(play);
    expect(o.routes.map((r) => [r.route, r.search.status === "found" ? r.search.cost : r.search.status])).toEqual([
      ["toolbar", 10],
      ["keys", 9.5],
    ]);
    expect(o.best).toMatchObject({ route: "keys", cost: 9.5 });
  });

  it("путь маршрута «Кнопка «Создать»»: шаги, способы и сцены", () => {
    const play = playable(exampleE1());
    const walk = found(routeCost(play, play.routes[0]));
    const fieldSteps = walk.steps.filter((s) => s.action.startsWith("field:"));
    expect(fieldSteps.map((s) => s.action).sort()).toEqual(["field:exec", "field:num", "field:topic"]);
    expect(fieldSteps.find((s) => s.action === "field:exec")?.value).toBe("petrova");
    const actions = walk.steps.filter((s) => !s.action.startsWith("field:")).map((s) => s.action);
    expect(actions).toEqual(["home-inbox", "list-create", "form-corr", "dir-row-2", "dir-choose", "form-save-close", "confirm-ok"]);
    expect(walk.scenes[0]).toBe("home");
    expect(walk.scenes[walk.scenes.length - 1]).toBe("done");
  });

  it("веха пункта меню в Э1 не наступает: маршрут «Меню «Файл»» до финала не доходит", () => {
    const play = playable(exampleFull());
    const menu = play.routes.find((r) => r.id === "menu")!;
    expect(routeCost(play, menu).status).toBe("none");
    expect(optimumOf(play).best?.route).toBe("keys");
  });

  it("предел состояний: маршрут не считается, оптимум без него", () => {
    const play = playable(exampleE1());
    expect(routeCost(play, play.routes[0], { maxStates: 5 }).status).toBe("limit");
    expect(optimumOf(play, { maxStates: 5 }).best).toBeNull();
  });
});

describe("правила поиска", () => {
  it("маршрутов нет — оптимума нет", () => {
    const play = mini([{ id: "a", zones: [z("go", [{ goto: "end" }])] } as Scene, finishScene()]);
    expect(optimumOf(play)).toEqual({ routes: [], best: null });
  });

  it("условие ветки: «Сохранить» работает только с заполненным полем — ввод входит в стоимость", () => {
    const play = mini(
      [{
        id: "a",
        zones: [{ id: "save", x: 0, y: 0, w: 50, h: 20, branches: [{ when: { filled: ["n"] }, effects: [{ goto: "end" }] }], otherwise: [] }],
        fields: [{ field: "n", x: 0, y: 30, w: 100, h: 20 }],
      } as Scene, finishScene()],
      { fields: [{ id: "n", title: "Номер", kind: "text", fill: "keyboard" }], routes: [route("r", [{ id: "s", scene: "a", on: { zone: "save" } }])] },
    );
    const walk = found(routeCost(play, play.routes[0]));
    expect(walk.cost).toBe(2);
    expect(walk.steps.map((s) => s.action)).toEqual(["field:n", "save"]);
  });

  it("ловушка маршрута и стрелка исключают ход: обход дороже, но годится", () => {
    const scenes = [
      { id: "a", zones: [z("cheap", [{ goto: "end" }]), z("long", [{ goto: "b" }])] } as Scene,
      { id: "b", zones: [z("on", [{ goto: "end" }])] } as Scene,
      finishScene(),
    ];
    const withTrap = mini(scenes, { routes: [route("r", [], { traps: [{ scene: "a", on: { zone: "cheap" }, error: "Нельзя" }] })] });
    expect(found(routeCost(withTrap, withTrap.routes[0])).cost).toBe(2);

    // Веха m2 («on») обязана идти после m1 (вход в b); веха на «cheap» без стрелки — не мешает.
    const arrows = mini(scenes, {
      routes: [route("r", [{ id: "m1", scene: "b", on: "enter" }, { id: "m2", scene: "b", on: { zone: "on" } }], {
        links: [{ from: "m1", to: "m2" }],
      })],
    });
    expect(found(routeCost(arrows, arrows.routes[0])).cost).toBe(2);
  });

  it("порядок вех задают стрелки: нарушить нельзя, поэтому путь идёт кругом", () => {
    // Сцена a: зоны x и y; x → b, y остаётся на a. Стрелка y → x: сначала y, потом x.
    const scenes = [
      { id: "a", zones: [z("x", [{ goto: "b" }]), z("y", [])] } as Scene,
      { id: "b", zones: [z("fin", [{ goto: "end" }])] } as Scene,
      finishScene(),
    ];
    const play = mini(scenes, {
      routes: [route("r", [{ id: "mx", scene: "a", on: { zone: "x" } }, { id: "my", scene: "a", on: { zone: "y" } }], {
        links: [{ from: "my", to: "mx" }],
      })],
    });
    const walk = found(routeCost(play, play.routes[0]));
    expect(walk.steps.map((s) => s.action)).toEqual(["y", "x", "fin"]);
    expect(walk.cost).toBe(3);
  });

  it("отложенная реакция — переход без действия и без стоимости; «Провал» — тупик", () => {
    const splash = mini([
      { id: "s", onEnter: { branches: [{ effects: [{ goto: "a", delayMs: 1500 }] }] } } as Scene,
      { id: "a", zones: [z("go", [{ goto: "end" }])] } as Scene,
      finishScene(),
    ], { routes: [route("r", [])] });
    expect(found(routeCost(splash, splash.routes[0])).cost).toBe(1);

    const doomed = mini([
      { id: "a", zones: [z("go", [{ goto: "b" }])] } as Scene,
      { id: "b", onEnter: { branches: [{ effects: [{ fail: { error: "Ошибка" }, delayMs: 800 }, { finish: {} }] }] } } as Scene,
    ], { routes: [route("r", [])] });
    expect(routeCost(doomed, doomed.routes[0]).status).toBe("none");
  });

  it("операция из цели: путь проходит через действие, которое её отмечает", () => {
    const play = mini([
      { id: "a", zones: [z("quick", [{ goto: "end" }]), z("mark", [{ operation: "op" }])] } as Scene,
      finishScene(),
    ], {
      operations: [{ id: "op", title: "Сделано" }],
      goal: { checks: [{ when: { operation: "op", done: true } }] },
      routes: [route("r", [])],
    });
    const walk = found(routeCost(play, play.routes[0]));
    expect(walk.steps.map((s) => s.action)).toEqual(["mark", "quick"]);
    expect(walk.cost).toBe(2);
  });

  it("флажок и выбор: фиксация стоит 1, неверный выбор со сбоем — не ход", () => {
    const play = mini([
      {
        id: "a",
        zones: [z("go", [{ goto: "end" }])],
        fields: [{ field: "c", x: 0, y: 30, w: 20, h: 20 }, { field: "ch", x: 0, y: 60, w: 100, h: 20 }],
      } as Scene,
      finishScene(),
    ], {
      fields: [
        { id: "c", title: "Срочно", kind: "check" },
        { id: "ch", title: "Исполнитель", kind: "choice", options: [{ value: "a", title: "А" }, { value: "b", title: "Б" }], correct: "b", inputFault: true },
      ],
      goal: { checks: [{ when: { field: "c", is: true } }, { when: { field: "ch", is: "b" } }] },
      routes: [route("r", [])],
    });
    const walk = found(routeCost(play, play.routes[0]));
    expect(walk.cost).toBe(3);
    expect(walk.steps.filter((s) => s.action.startsWith("field:")).map((s) => [s.action, s.value]).sort()).toEqual([
      ["field:c", true],
      ["field:ch", "b"],
    ]);
  });

  it("веха поля со способом «вставка»: шаг вставкой, без разрешения вставки маршрут не пройти", () => {
    const scenes = [
      { id: "a", zones: [z("go", [{ goto: "end" }])], fields: [{ field: "n", x: 0, y: 30, w: 100, h: 20 }] } as Scene,
      finishScene(),
    ];
    const r = route("r", [{ id: "p", scene: "a", on: { field: "n" }, via: "paste" }]);
    const ok = mini(scenes, { fields: [{ id: "n", title: "Номер", kind: "text", fill: "keyboard", allowPaste: true }], routes: [r] });
    const walk = found(routeCost(ok, ok.routes[0]));
    expect(walk.cost).toBe(2);
    expect(walk.steps[0]).toMatchObject({ action: "field:n", via: "paste" });
    const no = mini(scenes, { fields: [{ id: "n", title: "Номер", kind: "text", fill: "keyboard" }], routes: [r] });
    expect(routeCost(no, no.routes[0]).status).toBe("none");
  });

  it("исследовательский сценарий: цель — только целевой финал", () => {
    const play = mini([
      { id: "a", zones: [z("near", [{ finish: { finale: "Не тот" } }]), z("far", [{ goto: "b" }])] } as Scene,
      { id: "b", zones: [z("there", [{ finish: { finale: "Тот", target: true } }])] } as Scene,
    ], { kind: "research", routes: [route("r", [])] });
    const walk = found(routeCost(play, play.routes[0]));
    expect(walk.steps.map((s) => s.action)).toEqual(["far", "there"]);
  });

  it("стоимость из настроек сценария и своя стоимость зоны", () => {
    const play = mini([
      { id: "a", keys: [{ id: "k", keys: "Ctrl+S", branches: [{ effects: [{ goto: "end" }] }] }], zones: [z("btn", [{ goto: "end" }], { cost: 0.2 })] } as Scene,
      finishScene(),
    ], { settings: { costs: { key: 0.3 } }, routes: [route("r", [])] });
    const walk = found(routeCost(play, play.routes[0]));
    expect(walk.cost).toBe(0.2);
    expect(walk.steps[0]).toMatchObject({ action: "btn", via: "pointer" });
  });

  it("равная стоимость — выигрывает маршрут с большей оценкой", () => {
    const scenes = [
      { id: "a", zones: [z("one", [{ goto: "end" }]), z("two", [{ goto: "end" }])] } as Scene,
      finishScene(),
    ];
    const play = mini(scenes, {
      routes: [
        route("low", [{ id: "m", scene: "a", on: { zone: "one" } }], { rating: 0.5 }),
        route("high", [{ id: "m", scene: "a", on: { zone: "two" } }], { rating: 0.9 }),
      ],
    });
    expect(optimumOf(play).best).toMatchObject({ route: "high", cost: 1 });
  });
});
