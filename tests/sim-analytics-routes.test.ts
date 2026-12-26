/**
 * @module tests/sim-analytics-routes
 * @description Step П6, task 3 (П6-5, wireframe state 2.1): the «Маршруты» tab of a scenario question —
 * `server/services/analytics/simulation-routes`. Runs are made by the real engine on the reference example, so route
 * recognition is the one grading uses. Shares by route, «Вне маршрутов» and «Не дошли до финала», «Потоки» with the
 * end of each path, a stage narrowing the chains, the fold of rare paths into «Другие пути», a scenario without routes.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, SimResult } from "@shared/sim/contract";
import { buildSimulationRoutes, FLOWS_MAX } from "../server/services/analytics/simulation-routes";
import { exampleE1, exampleTwoDevices } from "./helpers/sim-example";
import { clickZone, fillCard, saveAndConfirm, startRun, toCardByButton } from "./helpers/sim-drive";

const scenario = exampleE1();

/** The toolbar route: «Входящие» → «+ Создать» → the card. */
function toolbarRun(extraMs = 0): SimResult {
  const { run, clock } = startRun(scenario);
  toCardByButton(run);
  clock.advance(extraMs);
  fillCard(run);
  saveAndConfirm(run);
  return run.result();
}

/** A detour to «Исходящие» and back, then the toolbar route. */
function detourRun(): SimResult {
  const { run } = startRun(scenario);
  clickZone(run, "home-outgoing");
  const back = (run.scene().zones ?? []).find((z) => z.id.includes("home") || z.id.includes("back"));
  if (back) clickZone(run, back.id);
  if (run.scene().id === "home") {
    toCardByButton(run);
    fillCard(run);
    saveAndConfirm(run);
  }
  return run.result();
}

/** Exit early on the start scene. */
function exitRun(): SimResult {
  const { run } = startRun(scenario);
  run.exit();
  return run.result();
}

const fact = (answer: unknown) => ({ answer, earnedPoints: null, possiblePoints: null, latencyMs: null });

describe("маршруты", () => {
  const view = buildSimulationRoutes(scenario, [fact(toolbarRun()), fact(toolbarRun(2000)), fact(exitRun()), fact("outcome[.]success")]);

  it("строка на каждый объявленный маршрут; доли — от прогонов с протоколом", () => {
    expect(view.runs).toBe(4);
    expect(view.withProtocol).toBe(3);
    expect(view.routes.map((r) => [r.id, r.index])).toEqual(scenario.variants[0].routes!.map((r, i) => [r.id, i]));
    const toolbar = view.routes.find((r) => r.id === "toolbar")!;
    expect(toolbar.runs).toBe(2);
    expect(toolbar.rating).toBe(1);
    expect(toolbar.efficiency).toBe(1);
    expect(toolbar.cost).toBe(toolbar.routeCost);
    expect(view.routes.find((r) => r.id === "keys")?.runs).toBe(0);
  });

  it("«Не дошли до финала» — по исходу; вне маршрутов никого", () => {
    expect(view.unfinished.runs).toBe(1);
    expect(view.offRoutes.runs).toBe(0);
  });

  it("потоки: путь по сценам с концом — маршрутом или исходом; доля шага в подсказке", () => {
    const flows = view.flows[""];
    expect(flows.runs).toBe(3);
    const top = flows.paths[0];
    expect(top.runs).toBe(2);
    expect(top.end).toMatchObject({ kind: "route", title: "Кнопка «Создать»", index: 0 });
    expect(top.steps.map((s) => s.title)).toEqual([
      "Рабочий стол", "Входящие", "Карточка документа", "Карточка · справочник", "Карточка документа", "Карточка · подтверждение", "Документ зарегистрирован",
    ]);
    // Every run begins on the desktop; two of three go on to «Входящие».
    expect(top.steps[0].prefixRuns).toBe(3);
    expect(top.steps[1].prefixRuns).toBe(2);
    const exited = flows.paths.find((p) => p.end.kind === "outcome");
    expect(exited).toMatchObject({ runs: 1, end: { outcome: "exited", label: "Вышли досрочно" } });
    expect(flows.others).toBeNull();
  });

  it("этап укорачивает цепочки до своих сцен; прогон без сцены этапа в него не входит", () => {
    const fill = view.flows.fill;
    expect(fill.runs).toBe(2);
    expect(fill.paths[0].steps[0].title).toBe("Карточка документа");
    expect(view.stages.map((s) => s.id)).toEqual(["find", "fill"]);
  });

  it("шаг в сторону и возврат — свой путь", () => {
    const flows = buildSimulationRoutes(scenario, [fact(detourRun())]).flows[""];
    expect(flows.paths[0].steps.map((s) => s.title)).toContain("Исходящие");
  });
});

describe("потоки: свёртка", () => {
  it("повтор сцены подряд — «×N»", () => {
    const run = toolbarRun();
    const events = [...run.events];
    const at = events.findIndex((e) => e.type === "enter" && e.scene === "list");
    events.splice(at + 1, 0, { t: events[at].t, type: "enter", scene: "list" }, { t: events[at].t, type: "enter", scene: "list" });
    const flows = buildSimulationRoutes(scenario, [fact({ ...run, events })]).flows[""];
    const step = flows.paths[0].steps.find((s) => s.title === "Входящие");
    expect(step?.repeat).toBe(3);
  });

  it("путей больше десяти — остальные одной строкой «Другие пути»", () => {
    const facts = Array.from({ length: FLOWS_MAX + 3 }, (_, i) => {
      const run = exitRun();
      // Each run a path of its own: the start scene repeated a different number of times.
      const events = [...Array.from({ length: i + 1 }, () => ({ t: 0, type: "enter" as const, scene: i % 2 ? "home" : "outgoing" })), ...run.events];
      return fact({ ...run, events: events.map((e, j) => (j === 0 ? { ...e, scene: `s${i}` } : e)) });
    });
    const flows = buildSimulationRoutes(scenario, facts).flows[""];
    expect(flows.paths).toHaveLength(FLOWS_MAX);
    expect(flows.others).toMatchObject({ paths: 3, runs: 3 });
    expect(flows.others!.maxShare).toBeCloseTo(1 / (FLOWS_MAX + 3), 10);
  });
});

describe("сценарий без маршрутов", () => {
  it("строк маршрутов нет, потоки остаются", () => {
    const noRoutes: Scenario = { ...scenario, variants: scenario.variants.map((v) => ({ ...v, routes: [] })) };
    const { run } = startRun(noRoutes);
    toCardByButton(run);
    fillCard(run);
    saveAndConfirm(run);
    const view = buildSimulationRoutes(noRoutes, [fact(run.result())]);
    expect(view.routes).toEqual([]);
    expect(view.flows[""].paths).toHaveLength(1);
    // Nothing to be off: the path ends with the outcome.
    expect(view.flows[""].paths[0].end).toMatchObject({ kind: "outcome", outcome: "success" });
  });
});

describe("два устройства", () => {
  it("«все устройства»: маршрут подписан устройством, цвет — место в своём устройстве; одно устройство — без подписи", () => {
    const two = exampleTwoDevices();
    const all = buildSimulationRoutes(two, []);
    const perDevice = two.variants[0].routes!.length;
    expect(all.routes).toHaveLength(perDevice * 2);
    expect(all.routes.map((r) => r.device)).toEqual([...Array(perDevice).fill(two.variants[0].title), ...Array(perDevice).fill("Ноутбук")]);
    expect(all.routes.map((r) => r.index)).toEqual([...two.variants[0].routes!.keys(), ...two.variants[1].routes!.keys()]);
    expect(buildSimulationRoutes(two, [], { device: "laptop" }).routes.every((r) => r.device === null)).toBe(true);
  });
});
