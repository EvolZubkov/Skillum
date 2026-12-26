/**
 * @module tests/sim-engine
 * @description The engine of scenario contract version 3 (`shared/sim/engine`, PLAN_sim_e1_model.md,
 * tasks 3–6) on the reference example of stage Э1: reactions in branches, refusals, delays,
 * fields of three kinds, zone shapes and overlap, copying; the end of a run and every outcome;
 * route recognition with progress, deviation and fouls by an arrow and a trap; the hint after
 * steps without progress.
 */
import { describe, it, expect } from "vitest";
import { createRun } from "@shared/sim/engine";
import { walkedRoutes } from "@shared/sim/routes";
import type { Scenario, Scene, Zone } from "@shared/sim/contract";
import { exampleE1 } from "./helpers/sim-example";
import { clickZone, fillCard, saveAndConfirm, startRun, toCardByButton } from "./helpers/sim-drive";

const scene = (s: Scenario, id: string): Scene => s.variants[0].scenes.find((x) => x.id === id)!;
const zone = (s: Scenario, sceneId: string, id: string): Zone => scene(s, sceneId).zones!.find((z) => z.id === id)!;
const steps = (events: { type: string; step?: string }[]) => events.filter((e) => e.type === "action").map((e) => e.step);

describe("события и реакции", () => {
  it("чистый прогон по кнопке «Создать»: успех, операция, проверки с названиями, значения строками", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    fillCard(run);
    saveAndConfirm(run);
    const r = run.result();
    expect(r.version).toBe(3);
    expect(r.device).toBe("monitor-wuxga");
    expect(r.outcome).toBe("success");
    expect(r.goal).toMatchObject({ scene: "done", end: "final", share: 1, message: "Документ зарегистрирован" });
    expect(r.goal!.checks.map((c) => [c.index, c.title, c.field])).toEqual([
      [0, "Документ зарегистрирован", "op:register"],
      [1, "Корреспондент верный", "corr"],
      [2, "Номер верный", "num"],
      [3, "Тема верная", "topic"],
      [4, "Исполнитель — Петрова", "exec"],
    ]);
    expect(r.operations?.map((o) => o.id)).toEqual(["register"]);
    expect(r.fields).toEqual({ corr: "ООО «Ромашка»", num: "ВХ-1183", topic: "Запрос коммерческого предложения", exec: "petrova", urgent: "false" });
    expect(r.events.some((e) => e.type === "op")).toBe(true);
    expect(run.counters()).toEqual({ actions: 10, errors: 0, idle: 3 });
  });

  it("ветки сверху вниз: выбор строки решает, какое значение впишет «Выбрать»", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    clickZone(run, "form-corr");
    clickZone(run, "dir-row-0");
    clickZone(run, "dir-choose");
    expect(run.value("corr")).toBe("АО «Север»");
    expect(run.scene().id).toBe("form");
  });

  it("ни одна ветка — «иначе»: отказ системы, сообщение показано и скрыто по задержке", () => {
    const { run, clock } = startRun(exampleE1());
    toCardByButton(run);
    const reaction = clickZone(run, "form-save-close");
    expect(reaction.kind).toBe("blocked");
    expect(run.isVisible("save-error")).toBe(true);
    expect(run.result().counts.blocked).toBe(1);
    expect(run.counters().errors).toBe(1);
    expect(run.nextDue()).not.toBeNull();
    clock.advance(2499);
    expect(run.tick()).toBe(false);
    clock.advance(1);
    expect(run.tick()).toBe(true);
    expect(run.isVisible("save-error")).toBe(false);
  });

  it("уход со сцены отменяет несработавшие отложенные реакции", () => {
    const { run, clock } = startRun(exampleE1());
    toCardByButton(run);
    clickZone(run, "form-save-close");
    clickZone(run, "form-corr");
    expect(run.nextDue()).toBeNull();
    clock.advance(5000);
    expect(run.tick()).toBe(false);
  });

  it("провал при входе с задержкой: исход fail, ошибка, источник enter:<сцена>", () => {
    const { run, clock } = startRun(exampleE1());
    clickZone(run, "home-inbox");
    clickZone(run, "list-delete");
    clickZone(run, "delete-yes");
    expect(run.scene().id).toBe("deleted");
    expect(run.done()).toBe(false);
    clock.advance(800);
    run.tick();
    const r = run.result();
    expect(r.outcome).toBe("fail");
    expect(r.goal).toMatchObject({ end: "abort", error: "Удалил чужой документ вместо создания нового", message: "Документ ВХ-1182 удалён", share: 0, checks: [] });
    expect(r.traps).toEqual([{ id: "enter:deleted", error: "Удалил чужой документ вместо создания нового", t: 800 }]);
    expect(r.counts.traps).toBe(1);
  });

  it("показать, скрыть, переключить зону и место поля; зона элемента активна, пока элемент виден", () => {
    const s = exampleE1();
    const home = scene(s, "home");
    home.elements!.push({ id: "panel", media: "save-error", x: 0, y: 0, hidden: true });
    home.zones!.unshift({ id: "panel-zone", x: 0, y: 0, w: 100, h: 50, element: "panel", branches: [{ effects: [{ goto: "outgoing" }] }] });
    home.zones!.push({ id: "secret", x: 1500, y: 1000, w: 100, h: 100, hidden: true, branches: [{ effects: [{ goto: "outgoing" }] }] });
    home.zones!.push({ id: "reveal", x: 1700, y: 1000, w: 100, h: 100, branches: [{ effects: [{ show: "zone:secret" }, { toggle: "panel" }] }] });
    const { run } = startRun(s);
    expect(run.click(50, 25).kind).toBe("miss");
    expect(run.click(1550, 1050).kind).toBe("miss");
    clickZone(run, "reveal");
    expect(run.isVisible("zone:secret")).toBe(true);
    expect(run.isVisible("panel")).toBe(true);
    expect(run.click(50, 25)).toMatchObject({ kind: "action", id: "panel-zone" });
  });

  it("перекрытие: побеждает зона раньше в массиве; эллипс не ловит угол описанного прямоугольника", () => {
    const s = exampleE1();
    const home = scene(s, "home");
    home.zones = [
      { id: "round", shape: "ellipse", x: 1000, y: 500, w: 200, h: 200, branches: [{ effects: [{ goto: "outgoing" }] }] },
      { id: "under", x: 1000, y: 500, w: 200, h: 200, branches: [{ effects: [{ goto: "list" }] }] },
      ...home.zones!,
    ];
    const a = startRun(s).run;
    expect(a.click(1100, 600)).toMatchObject({ kind: "action", id: "round" });
    const b = startRun(s).run;
    expect(b.click(1005, 505)).toMatchObject({ kind: "action", id: "under" });
  });

  it("поля: текст, флажок, выбор; поле реакции и чужое значение не принимаются", () => {
    const s = exampleE1();
    scene(s, "form").zones!.push({ id: "tick", x: 1500, y: 1000, w: 100, h: 100, branches: [{ effects: [{ set: "urgent", value: true }] }] });
    const { run } = startRun(s);
    toCardByButton(run);
    expect(run.commitField("corr", "ООО «Ромашка»").kind).toBe("none");
    expect(run.commitField("exec", "kozlov").kind).toBe("none");
    expect(run.commitField("urgent", "да").kind).toBe("none");
    expect(run.commitField("urgent", true)).toEqual({ kind: "value", field: "urgent", correct: null });
    expect(run.value("urgent")).toBe("true");
    expect(run.commitField("exec", "ivanov")).toEqual({ kind: "value", field: "exec", correct: false });
    expect(run.isWrong("exec")).toBe(true);
  });

  it("неверный ввод — сбой; реакции на ввод видят «Значение неверное»", () => {
    const s = exampleE1();
    scene(s, "form").fields!.find((p) => p.field === "num")!.onCommit = { branches: [{ when: { valid: false }, effects: [{ show: "save-error" }] }] };
    const { run } = startRun(s);
    toCardByButton(run);
    expect(run.commitField("num", "123")).toEqual({ kind: "value", field: "num", correct: false });
    expect(run.isVisible("save-error")).toBe(true);
    expect(run.result().counts.wrongValues).toBe(1);
    expect(run.counters().errors).toBe(1);
  });

  it("вставка: только где разрешена; способ пишется в протокол", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    expect(run.commitField("topic", "Запрос", "paste").kind).toBe("none");
    run.commitField("num", "ВХ-1183", "paste");
    expect(run.result().events.find((e) => e.type === "value")).toMatchObject({ field: "num", via: "paste", correct: true });
  });

  it("копирование: двойной клик выделяет, Ctrl+C копирует; это не действие и не ошибка", () => {
    const { run } = startRun(exampleE1());
    clickZone(run, "home-inbox");
    expect(clickZone(run, "list-copy-number", "dblclick")).toEqual({ kind: "select", id: "list-copy-number", text: "ВХ-1182" });
    expect(run.key("Ctrl+C")).toEqual({ kind: "copy", text: "ВХ-1182" });
    const r = run.result();
    expect(r.counts.actions).toBe(1);
    expect(r.counts.misses).toBe(0);
    expect(r.events.some((e) => e.type === "copy")).toBe(true);
  });

  it("промах: лишний шаг со стоимостью клика, не ошибка", () => {
    const { run } = startRun(exampleE1());
    expect(run.click(1900, 1190).kind).toBe("miss");
    expect(run.result().cost).toBe(1);
    expect(run.counters()).toEqual({ actions: 0, errors: 0, idle: 1 });
  });
});

describe("конец прогона и цель", () => {
  it("partial: не прошла некритичная проверка, доля по весам", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    fillCard(run);
    run.commitField("topic", "Другая тема");
    saveAndConfirm(run);
    const r = run.result();
    expect(r.outcome).toBe("partial");
    expect(r.goal!.share).toBeCloseTo(5 / 6);
  });

  it("fail: не прошла критичная проверка", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    fillCard(run);
    run.commitField("num", "ВХ-1");
    saveAndConfirm(run);
    expect(run.result()).toMatchObject({ outcome: "fail", goal: { end: "final" } });
  });

  it("исследовательский: финал с названием и «Я закончил»", () => {
    const s = exampleE1();
    s.kind = "research";
    delete s.goal;
    delete s.operations;
    zone(s, "form-confirm", "confirm-ok").branches = [{ effects: [{ goto: "done" }] }];
    scene(s, "done").onEnter = { branches: [{ effects: [{ finish: { finale: "Зарегистрировал", target: true } }] }] };
    const a = startRun(s).run;
    toCardByButton(a);
    fillCard(a);
    saveAndConfirm(a);
    expect(a.result()).toMatchObject({ outcome: "finale", goal: null, finale: { scene: "done", title: "Зарегистрировал", target: true } });
    // Step П4б: operations are facts of the run, written whether it is judged or not.
    expect(a.result()).toMatchObject({ judged: false, operations: [] });
    const b = startRun(s).run;
    expect(b.declare()).toEqual({ kind: "done", outcome: "declared" });
    // A scenario without a goal is never judged, whatever the test passes (П4б-2).
    expect(startRun(s, { judged: true }).run.result().judged).toBe(false);
  });

  it("П4б: сценарий с целью как симуляция — финал вместо суда, «Я закончил» открыт, операции пишутся", () => {
    const s = exampleE1();
    scene(s, "done").onEnter = { branches: [{ effects: [{ finish: { finale: "Зарегистрировал", target: true } }] }] };
    zone(s, "form-confirm", "confirm-ok").branches = [{ effects: [{ operation: "register" }, { goto: "done" }] }];
    const a = startRun(s, { judged: false }).run;
    toCardByButton(a);
    fillCard(a);
    saveAndConfirm(a);
    const r = a.result();
    expect(r).toMatchObject({ outcome: "finale", judged: false, goal: null, finale: { scene: "done", title: "Зарегистрировал", target: true } });
    expect(r.operations!.map((o) => o.id)).toEqual(["register"]);
    expect(startRun(s, { judged: false }).run.declare()).toEqual({ kind: "done", outcome: "declared" });
    // Judged — the same run is judged by the goal, the name of the final beside the verdict.
    const b = startRun(s).run;
    toCardByButton(b);
    fillCard(b);
    saveAndConfirm(b);
    expect(b.result()).toMatchObject({ outcome: "success", judged: true, finale: { scene: "done", title: "Зарегистрировал" } });
    expect(startRun(s).run.declare()).toEqual({ kind: "none" });
  });

  it("П4б: «Я закончил» выключен автором — у симуляции тоже ничего не делает", () => {
    const s = exampleE1();
    s.settings = { ...(s.settings ?? {}), finishButton: false };
    expect(startRun(s, { judged: false }).run.declare()).toEqual({ kind: "none" });
  });

  it("П4б: переопределения теста — вес и критичность проверки по ключу, результат несёт действовавшие", () => {
    const s = exampleE1();
    s.goal!.checks[3].id = "topic";
    const wrongTopic = (checks: Record<string, { weight?: number; critical?: boolean }> | undefined) => {
      const { run } = startRun(s, checks ? { checks } : {});
      toCardByButton(run);
      fillCard(run);
      run.commitField("topic", "Другая тема");
      saveAndConfirm(run);
      return run.result();
    };
    expect(wrongTopic(undefined).outcome).toBe("partial");
    const critical = wrongTopic({ topic: { critical: true } });
    expect(critical.outcome).toBe("fail");
    expect(critical.goal!.checks[3]).toMatchObject({ index: 3, passed: false, critical: true, weight: 1 });
    // A check without an id is keyed by its position: «Корреспондент верный» is check-2.
    const heavy = wrongTopic({ "check-2": { weight: 4 }, gone: { weight: 9 } });
    expect(heavy.goal!.checks[1].weight).toBe(4);
    expect(heavy.goal!.share).toBeCloseTo(7 / 8);
  });

  it("выход и время; «Я закончил» в контрольном ничего не делает", () => {
    const a = startRun(exampleE1()).run;
    expect(a.declare()).toEqual({ kind: "none" });
    expect(a.exit()).toEqual({ kind: "done", outcome: "exited" });
    const b = startRun(exampleE1()).run;
    expect(b.timeout()).toEqual({ kind: "done", outcome: "timeout" });
    expect(b.click(10, 10)).toEqual({ kind: "none" });
  });
});

describe("маршруты", () => {
  it("кнопка «Создать»: вехи — продвижение, маршрут пройден", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    fillCard(run);
    saveAndConfirm(run);
    const r = run.result();
    expect(steps(r.events)).toEqual(["idle", "progress", "idle", "idle", "progress", "progress", "progress"]);
    expect(r.events.find((e) => e.type === "action" && e.id === "list-create")).toMatchObject({ role: "path", step: "progress" });
    expect(walkedRoutes(run.routes()).map((p) => p.route.id)).toEqual(["toolbar"]);
  });

  it("Ctrl+N: веха сочетания с клавиатуры, маршрут пройден", () => {
    const { run } = startRun(exampleE1());
    clickZone(run, "home-inbox");
    expect(run.key("Ctrl+N")).toMatchObject({ kind: "action", step: "progress" });
    fillCard(run);
    saveAndConfirm(run);
    expect(run.result().outcome).toBe("success");
    expect(walkedRoutes(run.routes()).map((p) => p.route.id)).toEqual(["keys"]);
  });

  it("веха засчитывается один раз: повторный ввод — холостой шаг", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    run.commitField("num", "ВХ-1183");
    run.commitField("num", "ВХ-1183");
    expect(run.counters().idle).toBe(2);
  });

  it("фол по ловушке: «Отмена» в карточке — провал с названием ошибки маршрута", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    expect(clickZone(run, "form-cancel")).toEqual({ kind: "done", outcome: "fail" });
    const r = run.result();
    expect(r.goal).toMatchObject({ end: "abort", error: "Отменил заполнение карточки — введённые данные потеряны", message: "Карточка закрыта без сохранения" });
    expect(r.traps[0]).toMatchObject({ id: "form-cancel" });
    expect(r.events.find((e) => e.type === "action" && e.id === "form-cancel")).toMatchObject({ step: "foul", role: "trap" });
  });

  it("фол по стрелке: после «Сохранить» следующей должна быть «Зарегистрировать»", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    run.commitField("num", "ВХ-1183");
    run.commitField("topic", "Запрос коммерческого предложения");
    clickZone(run, "form-corr");
    clickZone(run, "dir-row-2");
    clickZone(run, "dir-choose");
    run.commitField("exec", "ivanov");
    clickZone(run, "form-save-close");
    clickZone(run, "confirm-cancel");
    expect(run.commitField("exec", "petrova")).toEqual({ kind: "done", outcome: "fail" });
    expect(run.result().goal).toMatchObject({ end: "abort", error: "Не подтвердил регистрацию", message: "Регистрацию нужно подтвердить" });
  });

  it("сход: выбыла часть кандидатов — шаг deviation, роль detour, прогон идёт", () => {
    const s = exampleE1();
    s.variants[0].routes!.find((r) => r.id === "keys")!.traps!.push({ scene: "home", on: { zone: "home-outgoing" }, error: "Ушёл в исходящие" });
    const { run } = startRun(s);
    expect(clickZone(run, "home-outgoing")).toMatchObject({ kind: "action", step: "deviation" });
    const r = run.result();
    expect(r.counts.detours).toBe(1);
    expect(r.events.find((e) => e.type === "action")).toMatchObject({ role: "detour" });
    expect(run.done()).toBe(false);
    expect(run.routes().find((p) => p.route.id === "keys")!.out).toEqual({ error: "Ушёл в исходящие", message: undefined });
  });

  it("без маршрутов продвижения нет: всё — холостые шаги", () => {
    const s = exampleE1();
    delete s.variants[0].routes;
    const { run } = startRun(s);
    toCardByButton(run);
    expect(steps(run.result().events)).toEqual(["idle", "idle"]);
  });
});

describe("подсказка при застое", () => {
  it("три шага без продвижения на старте — к зоне, что ведёт на сцену с вехой", () => {
    const { run } = startRun(exampleE1());
    run.click(1900, 1190);
    run.click(1900, 1190);
    expect(run.hint()).toBeNull();
    run.click(1900, 1190);
    const hint = run.hint()!;
    expect(hint.target).toBe("zone:home-inbox");
    expect(hint.text).toBe("Входящие документы — в меню слева");
    expect(run.result().counts.hints).toBe(1);
    expect(run.result().events.filter((e) => e.type === "hint")).toHaveLength(1);
  });

  it("на сцене с непройденными вехами обводятся все разрешённые; продвижение снимает подсказку", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    run.click(1900, 1190);
    run.click(1900, 1190);
    run.click(1900, 1190);
    const targets = run.hint()!.marks.map((m) => m.target);
    expect(targets).toEqual(expect.arrayContaining(["field:num", "field:topic", "field:exec", "zone:form-save-close"]));
    run.commitField("num", "ВХ-1183");
    expect(run.hint()).toBeNull();
  });

  it("неверное поле со сбоем идёт первым", () => {
    const { run } = startRun(exampleE1());
    toCardByButton(run);
    run.commitField("num", "1");
    run.click(1900, 1190);
    run.click(1900, 1190);
    expect(run.hint()!.target).toBe("field:num");
  });

  it("без маршрутов — только к неверному полю", () => {
    const s = exampleE1();
    delete s.variants[0].routes;
    const a = startRun(s).run;
    for (let i = 0; i < 5; i += 1) a.click(1900, 1190);
    expect(a.hint()).toBeNull();
    const b = startRun(s).run;
    toCardByButton(b);
    b.commitField("num", "1");
    b.click(1900, 1190);
    expect(b.hint()!.target).toBe("field:num");
  });

  it("подсказки выключены — их нет", () => {
    const s = exampleE1();
    s.settings!.hints = { enabled: false };
    const { run } = startRun(s);
    for (let i = 0; i < 5; i += 1) run.click(1900, 1190);
    expect(run.hint()).toBeNull();
  });
});

describe("createRun", () => {
  it("принимает и сценарий, и плоский вид устройства", () => {
    const s = exampleE1();
    const run = createRun(s);
    expect(createRun(run.scenario).scene().id).toBe("home");
  });
});
