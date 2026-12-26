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
import { SCENARIO_FORMAT, type FieldDef, type Goal, type Route, type Scenario, type Scene, type Settings, type Zone } from "@shared/sim/contract";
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
    // Step П4б: a scenario is judged by its goal, and a goal without checks is no goal; «control» here is a
    // scenario with a goal — by default one check that always holds, so any finale passes it.
    ...(kind === "control" ? { operations: extra.operations ?? [], goal: extra.goal ?? { checks: [{ when: { all: [] } }] } } : {}),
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

  it("предел состояний считается и на полном примере", () => {
    const play = playable(exampleFull());
    expect(routeCost(play, play.routes[0], { maxStates: 5 }).status).toBe("limit");
  });

  it("предел состояний: маршрут не считается, оптимум без него", () => {
    const play = playable(exampleE1());
    expect(routeCost(play, play.routes[0], { maxStates: 5 }).status).toBe("limit");
    expect(optimumOf(play, { maxStates: 5 }).best).toBeNull();
  });
});

describe("полный пример: фокус и меню в поиске (Э6)", () => {
  // Клавиатура дешевле там, где фокус уже стоит: после «Выбрать» карточка открывается с фокусом на номере,
  // Enter в поле задействует кнопку по умолчанию «Сохранить и закрыть» за 0,5 вместо клика; диалог
  // подтверждения открывается с фокусом на «ОК», Enter — 0,5. Каждый маршрут дешевле среза Э1 на 1.
  // Меню: Alt+Ф 0,5 и «С» 0,5 — столько же, сколько клик по «Создать».
  it("C(r) трёх маршрутов: 9, 9 и 8,5; оптимум — Ctrl+N", () => {
    const o = optimumOf(playable(exampleFull()));
    expect(o.routes.map((r) => [r.route, r.search.status === "found" ? r.search.cost : r.search.status])).toEqual([
      ["toolbar", 9],
      ["menu", 9],
      ["keys", 8.5],
    ]);
    expect(o.best).toMatchObject({ route: "keys", cost: 8.5 });
  });

  it("путь маршрута «Меню «Файл»»: пункт с подменю и пункт клавишами доступа, Enter в поле и на «ОК»", () => {
    const play = playable(exampleFull());
    const walk = found(routeCost(play, play.routes.find((r) => r.id === "menu")!));
    const steps = walk.steps.filter((s) => !s.action.startsWith("field:")).map((s) => `${s.action}:${s.via}`);
    expect(steps).toEqual([
      "home-inbox:pointer", "menu:main/file:keyboard", "menu:file/create:keyboard",
      "form-corr:pointer", "dir-row-2:pointer", "dir-choose:pointer", "form-save-close:keyboard", "confirm-ok:keyboard",
    ]);
  });

  it("Tab, Tab, Enter дороже клика: без фокуса при входе кнопка — мышью", () => {
    const s = exampleFull();
    for (const sc of s.variants[0].scenes) delete sc.focus;
    const o = optimumOf(playable(s));
    expect(o.routes.map((r) => [r.route, r.search.status === "found" ? r.search.cost : r.search.status])).toEqual([
      ["toolbar", 10],
      ["menu", 10],
      ["keys", 9.5],
    ]);
  });

  it("стрелка в выборе и пробел на флажке — фиксации по 0,5 после Tab", () => {
    const fields: FieldDef[] = [
      { id: "c", kind: "choice", options: [{ label: "A", value: "a" }, { label: "B", value: "b" }], correct: "b" },
      { id: "f", kind: "check", correct: true },
    ];
    const play = mini([
      {
        id: "a",
        fields: [
          { field: "c", view: "options", options: [{ value: "a", mark: [0, 0, 10, 10], hit: [0, 0, 10, 10] }, { value: "b", mark: [0, 20, 10, 10], hit: [0, 20, 10, 10] }] },
          { field: "f", mark: [0, 40, 10, 10], hit: [0, 40, 10, 10] },
        ],
        zones: [z("ok", [{ finish: {} }])],
        focus: { order: ["field:c", "field:f", "zone:ok"], initial: "field:c", default: "ok" },
      } as Scene,
    ], {
      fields,
      // A click on an option or the box costs 2 here: the keys win outright, no tie to break.
      settings: { costs: { field: 2 } },
      goal: { checks: [{ when: { field: "c", is: "b" } }, { when: { field: "f", is: true } }] },
      routes: [route("r", [{ id: "m", scene: "a", on: { zone: "ok" } }])],
    });
    const walk = found(routeCost(play, play.routes[0]));
    // ↓ в выборе 0,5 (фокус при входе на нём, без отмеченного — со второго варианта), Tab 0,5, пробел 0,5, Enter 0,5.
    expect(walk.cost).toBe(2);
    expect(walk.steps.map((s) => `${s.action}:${s.via ?? ""}`)).toEqual(["field:c:key", "focus:Tab:", "field:f:key", "ok:keyboard"]);
  });

  it("контекстное меню: правый клик и пункт — веха на пункте без сцены засчитывается", () => {
    const s = exampleFull();
    s.menus!.push({ id: "row", title: "Строка", kind: "context", items: [{ id: "new", title: "Создать", branches: [{ effects: [{ goto: "form" }] }] }] });
    const list = s.variants[0].scenes.find((x) => x.id === "list")!;
    list.menus!.push({ menu: "row", on: ["scene"], levels: [{ item: "row", media: "file-menu", x: 19, y: 132, items: [{ item: "new", x: 29, y: 138, w: 384, h: 60 }] }] });
    const r = s.variants[0].routes!.find((x) => x.id === "menu")!;
    r.milestones[0] = { id: "create", on: { menu: "row", item: "new" } };
    const play = playable(s);
    const walk = found(routeCost(play, play.routes.find((x) => x.id === "menu")!));
    expect(walk.steps.slice(0, 3).map((x) => `${x.action}:${x.via}`)).toEqual(["home-inbox:pointer", "context:row:keyboard", "menu:row/new:pointer"]);
    expect(walk.cost).toBe(9.5);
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

describe("прокрутка (шаг 10, решение 7 плана)", () => {
  /** A list 100 × 100 over a panorama 100 × 1000; rows are zones in it. */
  function listScene(rows: { id: string; y: number; effects: unknown[] }[], extra: { start?: number; focus?: Scene["focus"] } = {}): Scene {
    return {
      id: "list",
      elements: [{ id: "rows", scroll: "y", tiles: ["tile"], x: 10, y: 20, w: 100, h: 100, ...(extra.start !== undefined ? { start: extra.start } : {}) }],
      zones: rows.map((r) => ({ id: r.id, in: "rows", x: 0, y: r.y, w: 100, h: 50, branches: [{ effects: r.effects }] })),
      ...(extra.focus ? { focus: extra.focus } : {}),
    } as Scene;
  }
  function withList(scene: Scene, milestones: Route["milestones"]): PlayableScenario {
    const play = mini([scene, finishScene()], { routes: [route("r", milestones)] });
    play.media.push({ id: "tile", title: "Строки", file: "media/tile.png", w: 100, h: 1000 });
    return play;
  }

  it("строка за рамкой: одна серия прямо до неё — 0,5 + 0,25 за экран, затем клик", () => {
    const play = withList(listScene([{ id: "row", y: 800, effects: [{ goto: "end" }] }], { focus: { order: [] } }),
      [{ id: "m", scene: "list", on: { zone: "row" } }]);
    const r = found(routeCost(play, play.routes[0]));
    expect(r.steps.map((s) => [s.action, s.to])).toEqual([["scroll:rows", 750], ["row", undefined]]);
    expect(r.cost).toBeCloseTo(0.5 + 0.25 * 7.5 + 1);
  });

  it("контекстное меню списка: своя реакция строки — только у строки, когда она видна (карточка 18.10)", () => {
    const scene = listScene([{ id: "row", y: 800, effects: [] }, { id: "other", y: 40, effects: [] }], { focus: { order: [] } });
    scene.menus = [{
      menu: "m", on: ["element:rows"],
      levels: [{ item: "m", media: "tile", x: 200, y: 200, items: [{ item: "pick", x: 200, y: 200, w: 100, h: 40 }] }],
      rows: { row: { pick: { branches: [{ effects: [{ goto: "end" }] }] } } },
    }];
    const play = withList(scene, [{ id: "m1", scene: "list", on: { menu: "m", item: "pick" } }]);
    play.menus.push({ id: "m", title: "Строка", kind: "context", items: [{ id: "pick", title: "Выбрать", branches: [{ effects: [{ fail: { message: "Не та строка" } }] }] }] });
    const r = found(routeCost(play, play.routes[0]));
    expect(r.steps.map((s) => s.action)).toEqual(["scroll:rows", "context:m@row", "menu:m/pick"]);
    expect(r.cost).toBeCloseTo(0.5 + 0.25 * 7.5 + 1 + 1);
  });

  it("положение `start` — начало счёта пути", () => {
    const play = withList(listScene([{ id: "row", y: 800, effects: [{ goto: "end" }] }], { start: 700, focus: { order: [] } }),
      [{ id: "m", scene: "list", on: { zone: "row" } }]);
    expect(found(routeCost(play, play.routes[0])).cost).toBeCloseTo(0.5 + 0.25 * 0.5 + 1);
  });

  it("две строки по очереди: каждая — своя серия от того места, где список остался", () => {
    const play = withList(listScene([
      { id: "a", y: 300, effects: [] },
      { id: "b", y: 900, effects: [{ goto: "end" }] },
    ], { focus: { order: [] } }), [{ id: "m1", scene: "list", on: { zone: "a" } }, { id: "m2", scene: "list", on: { zone: "b" } }]);
    const r = found(routeCost(play, play.routes[0]));
    expect(r.steps.map((s) => s.action)).toEqual(["scroll:rows", "a", "scroll:rows", "b"]);
    expect(r.cost).toBeCloseTo((0.5 + 0.25 * 2.5) + 1 + (0.5 + 0.25 * 6) + 1);
  });

  it("Tab до скрытой строки платит за прокрутку как колесо: оба пути стоят одинаково", () => {
    const rows = [{ id: "row", y: 800, effects: [{ goto: "end" }] }];
    const milestones: Route["milestones"] = [{ id: "m", scene: "list", on: { zone: "row" } }];
    const both = withList(listScene(rows), milestones);
    const wheelOnly = withList(listScene(rows, { focus: { order: [] } }), milestones);
    const wheel = found(routeCost(wheelOnly, wheelOnly.routes[0])).cost;
    // The wheel and a click: 0.5 + 0.25 per screen + 1; Tab and Enter: 0.5 + the same scrolling + 0.5.
    expect(wheel).toBeCloseTo(0.5 + 0.25 * 7.5 + 1);
    expect(found(routeCost(both, both.routes[0])).cost).toBeCloseTo(wheel);
  });

  it("Tab через скрытые строки — одна серия: 0,5 один раз и весь путь; дешевле колеса, когда мышь дороже", () => {
    const play = withList(listScene([
      { id: "a", y: 300, effects: [] }, { id: "b", y: 600, effects: [] }, { id: "row", y: 800, effects: [{ goto: "end" }] },
    ]), [{ id: "m", scene: "list", on: { zone: "row" } }]);
    play.settings.costs = { click: 5 };
    const r = found(routeCost(play, play.routes[0]));
    // Shift+Tab goes straight to the last row.
    expect(r.steps.map((s) => s.action)).toEqual(["focus:Shift+Tab", "row"]);
    expect(r.cost).toBeCloseTo(0.5 + (0.5 + 0.25 * 7.5) + 0.5);

    play.scenes[0].zones!.push({ id: "last", in: "rows", x: 0, y: 900, w: 100, h: 50, branches: [{ effects: [] }] } as Zone);
    play.scenes[0].zones!.splice(0, 2);
    // Shift+Tab, Shift+Tab: to 850, then back up to 800 — one series over 8.5 and 0.5 screens; Tab: 7.5 straight.
    const straight = found(routeCost(play, play.routes[0]));
    expect(straight.steps.map((s) => s.action)).toEqual(["focus:Tab", "row"]);
    expect(straight.cost).toBeCloseTo(0.5 + (0.5 + 0.25 * 7.5) + 0.5);
  });

  it("Tab на строку в рамке стоит как прежде", () => {
    const play = withList(listScene([{ id: "row", y: 40, effects: [{ goto: "end" }] }]), [{ id: "m", scene: "list", on: { zone: "row" } }]);
    play.settings.costs = { click: 5 };
    const r = found(routeCost(play, play.routes[0]));
    expect(r.steps.map((s) => s.action)).toEqual(["focus:Tab", "row"]);
    expect(r.cost).toBeCloseTo(1);
  });

  it("строка в рамке — без прокрутки", () => {
    const play = withList(listScene([{ id: "row", y: 40, effects: [{ goto: "end" }] }], { focus: { order: [] } }),
      [{ id: "m", scene: "list", on: { zone: "row" } }]);
    const r = found(routeCost(play, play.routes[0]));
    expect(r.steps.map((s) => s.action)).toEqual(["row"]);
  });
});
