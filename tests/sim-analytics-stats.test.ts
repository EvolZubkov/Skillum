/**
 * @module tests/sim-analytics-stats
 * @description «Сценарий в ИС», этап Э5б: аналитика вопроса-сценария
 * (`server/services/analytics/simulation-stats.ts`). Прогоны получены настоящим движком на примере
 * сценария (`docs/specs/sim-scenario/example`, срез этапа Э1), так что проверяется и разбор протокола, и карта
 * промахов по состояниям экрана: промах при открытом сообщении об ошибке — отдельное состояние с
 * этим слоем на подложке.
 */
import { describe, it, expect } from "vitest";
import type { SimResult } from "@shared/sim/contract";
import { buildSimulationStats, readSimRun, simulationSpread } from "../server/services/analytics/simulation-stats";
import { exampleE1 } from "./helpers/sim-example";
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
