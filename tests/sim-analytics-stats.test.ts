/**
 * @module tests/sim-analytics-stats
 * @description «Сценарий в ИС», этап Э5б: аналитика вопроса-сценария
 * (`server/services/analytics/simulation-stats.ts`). Прогоны получены настоящим движком на примере
 * сценария (`docs/specs/sim-scenario/example`, срез этапа Э1), так что проверяется и разбор протокола, и карта
 * промахов по состояниям экрана: промах при открытом сообщении об ошибке — отдельное состояние с
 * этим слоем на подложке.
 *
 * Шаг П6, задача 2: разрез по устройству, медианы эффективности и потерянности, исследовательский сценарий без
 * оптимума, «До первого действия», «Отвлечения и вставки» по признакам следа и прогон без следа.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, SimResult } from "@shared/sim/contract";
import type { RunSignals } from "../server/services/analytics/simulation-signals";
import { buildSimulationStats, readSimRun, simulationSpread } from "../server/services/analytics/simulation-stats";
import { exampleE1, exampleTwoDevices } from "./helpers/sim-example";
import { clickZone, fillCard, saveAndConfirm, startRun, toCardByButton } from "./helpers/sim-drive";

const scenario = exampleE1();

/** Пройти сценарий до успеха с промахом по полю «Корреспондент» до и после сохранения раньше времени. */
function successRun(): SimResult {
  const { run, clock } = startRun(scenario);
  toCardByButton(run);
  clock.advance(1000);
  run.click(900, 276);                 // промах: клик по самому полю «Корреспондент»
  run.key("Ctrl+S");                   // сохранение раньше времени — отказ и сообщение об ошибке
  run.click(900, 276);                 // промах при открытом сообщении
  clock.advance(3000);                 // сообщение закрылось само
  fillCard(run);
  saveAndConfirm(run);
  return run.result();
}

/** Уйти в «Исходящие» и выйти досрочно. */
function detourExit(): SimResult {
  const { run, clock } = startRun(scenario);
  clickZone(run, "home-outgoing");     // шаг в сторону
  clock.advance(1000);
  run.exit();
  return run.result();
}

/** Отменить заполнение карточки — ловушка всех маршрутов. */
function trapRun(): SimResult {
  const { run } = startRun(scenario);
  toCardByButton(run);
  clickZone(run, "form-cancel");
  return run.result();
}

const fact = (answer: unknown, earned: number | null = null) => ({ answer, earnedPoints: earned, possiblePoints: earned === null ? null : 1, latencyMs: null });

describe("чтение прогона", () => {
  it("полный результат, компактный и шаги performance из выгрузки LMS", () => {
    const full = successRun();
    expect(readSimRun(full)?.events?.length).toBeGreaterThan(0);
    expect(readSimRun({ outcome: "partial", goal: { share: 0.5 }, counts: { misses: 2 } })).toMatchObject({ outcome: "partial", goalShare: 0.5, events: null });
    const lms = readSimRun("outcome[.]success[,]goal[.]100[,]misses[.]1[,]blocked[.]0[,]wrong[.]0[,]detours[.]1[,]traps[.]0[,]hints[.]0");
    expect(lms).toMatchObject({ outcome: "success", goalShare: 1, counts: { misses: 1, detours: 1 }, events: null });
    expect(readSimRun("ответ")).toBeNull();
    expect(readSimRun(null)).toBeNull();
  });

  it("разброс исходов для таблицы вопросов — доли прогонов", () => {
    const spread = simulationSpread([successRun(), detourExit(), "outcome[.]fail[,]goal[.]0"]);
    expect(spread?.answered).toBe(3);
    expect(spread?.options.map((o) => [o.key, Math.round(o.share)])).toEqual([
      ["success", 33], ["partial", 0], ["fail", 33], ["exited", 33], ["timeout", 0],
    ]);
    expect(spread?.options.map((o) => o.count)).toEqual([1, 0, 1, 1, 0]);
  });
});

describe("аналитика вопроса-сценария", () => {
  const stats = buildSimulationStats(scenario, [
    fact(successRun(), 0.9),
    fact(detourExit(), 0),
    fact("outcome[.]success[,]goal[.]100[,]misses[.]3", 1),
  ]);

  it("исходы и плитки — по всем прогонам, разбор — только по прогонам с протоколом", () => {
    expect(stats.runs).toBe(3);
    expect(stats.withProtocol).toBe(2);
    expect(stats.outcomes.find((o) => o.outcome === "success")?.runs).toBe(2);
    expect(stats.outcomes.find((o) => o.outcome === "exited")?.runs).toBe(1);
    expect(stats.meanShare).toBeCloseTo((0.9 + 0 + 1) / 3, 10);
    expect(stats.misses.perRun).toBeCloseTo((2 + 0 + 3) / 3, 10);
  });

  it("сцены: основной путь по порядку, шаг в сторону — в конце с пометкой", () => {
    const ids = stats.scenes.map((s) => s.id);
    expect(ids.slice(0, 3)).toEqual(["home", "list", "form"]);
    const outgoing = stats.scenes.find((s) => s.id === "outgoing");
    expect(outgoing).toMatchObject({ onPath: false, flag: { kind: "detour" } });
    expect(stats.scenes.find((s) => s.id === "form")?.reached).toBe(1);
  });

  it("типичные ошибки: отказ системы — по названию действия, ловушка — по названию ошибки из результата", () => {
    const withTrap = buildSimulationStats(scenario, [fact(successRun(), 0.9), fact(trapRun(), 0)]);
    const blocked = withTrap.errors.find((e) => e.kind === "blocked");
    expect(blocked).toMatchObject({ text: "Ctrl+S", runs: 1 });
    const trap = withTrap.errors.find((e) => e.kind === "trap");
    expect(trap).toMatchObject({ text: "Отменил заполнение карточки — введённые данные потеряны", runs: 1 });
  });

  it("карта промахов: вид при входе и отдельное состояние с открытым сообщением об ошибке", () => {
    const form = stats.missMap.filter((s) => s.sceneId === "form");
    expect(form.map((s) => s.stateLabel)).toEqual([null, "+ «save-error»"]);
    expect(form[0].points).toEqual([[900, 276]]);
    expect(form[1].points).toEqual([[900, 276]]);
    expect(form[0].layers.map((l) => l.file)).toEqual(["media/form.png"]);
    expect(form[1].layers.map((l) => l.file)).toEqual(["media/form.png", "media/save-error.png"]);
    // У каждой сцены разбора есть вид при входе — и у той, где промахов не было.
    expect(stats.missMap.find((s) => s.sceneId === "home")?.points).toEqual([]);
    expect(stats.missRuns).toBe(1);
    // Подложка — размера экрана устройства.
    expect(form[0].stage).toEqual({ w: 1920, h: 1200 });
  });
});

describe("шаг П6: метрики, устройство, отвлечения", () => {
  /** Тот же сценарий с двумя устройствами: «Ноутбук» — копия первого. */
  const twoDevices: Scenario = { ...scenario, variants: [scenario.variants[0], { ...scenario.variants[0], id: "laptop", title: "Ноутбук" }] };
  /** Исследовательский: ни у одного устройства нет маршрутов. */
  const noRoutes: Scenario = { ...scenario, variants: scenario.variants.map((v) => ({ ...v, routes: [] })) };

  function laptopRun(): SimResult {
    const { run, clock } = startRun(twoDevices, { device: "laptop" });
    toCardByButton(run);
    clock.advance(500);
    fillCard(run);
    saveAndConfirm(run);
    return run.result();
  }

  const signals = (extra: Partial<RunSignals> = {}): RunSignals => ({
    awayMs: 0, awayCount: 0, fullscreenExits: 0, fullscreenOutMs: 0, fullscreenNotReturned: false,
    foreignPasteFields: [], taskCopy: false, taskPasteFields: [], ...extra,
  });

  it("эффективность и потерянность — у дошедших до финала; порог теста", () => {
    const stats = buildSimulationStats(scenario, [fact(successRun(), 1), fact(detourExit(), 0), fact("outcome[.]success", 1)], { threshold: 0.99 });
    expect(stats.efficiency.runs).toBe(1);
    expect(stats.efficiency.median).toBeGreaterThan(0);
    expect(stats.efficiency.median).toBeLessThanOrEqual(1);
    expect(stats.efficiency.threshold).toBe(0.99);
    expect(stats.efficiency.noOptimum).toBe(false);
    expect(stats.lostness.runs).toBe(1);
    expect(stats.lostness.median).not.toBeNull();
    const noThreshold = buildSimulationStats(scenario, [fact(successRun(), 1)], { threshold: null });
    expect(noThreshold.efficiency).toMatchObject({ threshold: null, belowShare: null });
  });

  it("сценарий без маршрутов: эффективность не оценивается, потерянности тоже нечем мерить", () => {
    const { run } = startRun(noRoutes);
    toCardByButton(run);
    fillCard(run);
    saveAndConfirm(run);
    const stats = buildSimulationStats(noRoutes, [fact(run.result(), 1)]);
    expect(stats.efficiency).toMatchObject({ median: null, runs: 0, noOptimum: true });
    expect(stats.lostness.median).toBeNull();
  });

  it("два устройства: выбор отсекает прогоны другого и тех, у кого устройства нет", () => {
    const facts = [fact(successRun(), 1), fact(laptopRun(), 1), fact("outcome[.]fail", 0)];
    const all = buildSimulationStats(twoDevices, facts);
    expect(all.devices).toEqual([{ id: scenario.variants[0].id, title: scenario.variants[0].title }, { id: "laptop", title: "Ноутбук" }]);
    expect([all.device, all.runs]).toEqual([null, 3]);
    const laptop = buildSimulationStats(twoDevices, facts, { device: "laptop" });
    expect([laptop.device, laptop.runs, laptop.withProtocol]).toEqual(["laptop", 1, 1]);
    // Неизвестное устройство — как «все».
    expect(buildSimulationStats(twoDevices, facts, { device: "phone" }).device).toBeNull();
  });

  it("до первого действия: от первого входа на сцену до первого действия на ней", () => {
    const stats = buildSimulationStats(scenario, [fact(successRun(), 1)]);
    // На карточке первым действием был промах через 1 с после входа.
    expect(stats.scenes.find((s) => s.id === "form")?.firstActionMs).toBe(1000);
    expect(stats.scenes.find((s) => s.id === "home")?.firstActionMs).toBe(0);
  });

  it("отвлечения и вставки — по прогонам со следом; у прогона без следа не известно", () => {
    const facts = [
      { ...fact(successRun(), 1), signals: signals({ awayMs: 90_000, foreignPasteFields: ["topic"] }) },
      { ...fact(successRun(), 1), signals: signals({ awayMs: 20_000, fullscreenExits: 1, fullscreenOutMs: 6_000, fullscreenNotReturned: true }) },
      { ...fact(successRun(), 1), signals: signals({ taskCopy: true, taskPasteFields: ["num", "topic"] }) },
      { ...fact(successRun(), 1), signals: null },
    ];
    const stats = buildSimulationStats(scenario, facts);
    expect(stats.traced).toBe(3);
    const d = stats.distractions!;
    expect(d.away).toEqual({ runs: 2, medianMs: 55_000, overMinute: 1 });
    expect(d.fullscreen).toEqual({ runs: 1, medianMs: 6_000, notReturned: 1 });
    expect(d.foreignPaste.runs).toBe(1);
    expect(d.foreignPaste.fields.map((f) => f.runs)).toEqual([1]);
    expect(d.taskCopy.runs).toBe(1);
    expect(d.taskCopy.fields).toHaveLength(2);
    expect(buildSimulationStats(scenario, [fact(successRun(), 1)]).distractions).toBeNull();
  });
});

describe("шаг П6: карта промахов двух устройств", () => {
  it("устройство «все» — у каждого свои сцены и подложка, ключи состояний не смешиваются", () => {
    const two = exampleTwoDevices();
    const missOn = (device: string) => {
      const { run } = startRun(two, { device });
      run.click(5, 5);
      run.exit();
      return { answer: run.result(), earnedPoints: null, possiblePoints: null, latencyMs: null };
    };
    const view = buildSimulationStats(two, [missOn(two.variants[0].id), missOn("laptop")]);
    const withMisses = view.missMap.filter((m) => m.points.length > 0);
    expect(withMisses.map((m) => m.device).sort()).toEqual([two.variants[0].title, "Ноутбук"].sort());
    expect(new Set(view.missMap.map((m) => m.stateKey)).size).toBe(view.missMap.length);
    const laptop = withMisses.find((m) => m.device === "Ноутбук")!;
    expect(laptop.stage).toEqual({ w: 1920, h: 1200 });
  });

  it("«все устройства»: сцены второго устройства — с названием, на своём основном пути и с подписью устройства", () => {
    const two = exampleTwoDevices();
    const exitOn = (device: string) => {
      const { run, clock } = startRun(two, { device });
      clock.advance(500);
      run.exit();
      return fact(run.result());
    };
    const facts = [exitOn(two.variants[0].id), exitOn("laptop")];
    const all = buildSimulationStats(two, facts);
    expect(all.scenes).toHaveLength(2);
    expect(all.scenes.map((s) => s.device)).toEqual([two.variants[0].title, "Ноутбук"]);
    expect(all.scenes.every((s) => s.onPath && s.flag?.kind !== "detour")).toBe(true);
    expect(all.scenes[1].title).toBe(all.scenes[0].title);
    expect(all.scenes[1].id).not.toBe(all.scenes[0].id);
    // A blocked action of the second device — by its name, with the device in «Где».
    const { run } = startRun(two, { device: "laptop" });
    clickZone(run, "home-inbox-l");
    clickZone(run, "list-create-l");
    run.key("Ctrl+S");
    run.exit();
    const blocked = buildSimulationStats(two, [...facts, fact(run.result())]).errors.find((e) => e.kind === "blocked");
    expect(blocked).toMatchObject({ text: "Ctrl+S" });
    expect(blocked?.where.endsWith("· Ноутбук")).toBe(true);
    // One device in the cut: no device caption.
    expect(buildSimulationStats(two, facts, { device: "laptop" }).scenes.map((s) => s.device)).toEqual([null]);
  });

  it("неверный выбор в типичных ошибках — подписью варианта, не значением", () => {
    const { run } = startRun(scenario);
    toCardByButton(run);
    run.commitField("exec", "sidorov");
    run.exit();
    const wrong = buildSimulationStats(scenario, [fact(run.result())]).errors.find((e) => e.kind === "wrong");
    expect(wrong?.text).toBe("«Сидоров П. П.»");
  });
});
