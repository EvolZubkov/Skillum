/**
 * @module tests/sim-variant
 * @description The flat view of one device (`shared/sim/variant`): the common part of a scenario of
 * version 3 merged with one device, built once per scenario and device; a scenario of an older
 * format is refused with the reason the author sees.
 */
import { describe, it, expect } from "vitest";
import { playable, isPlayable, stageOf, DEFAULT_SCALE } from "@shared/sim/variant";
import { OLD_FORMAT_REASON } from "@shared/sim/upgrade";
import { exampleE1 } from "./helpers/sim-example";

describe("playable", () => {
  it("сводит общую часть и первое устройство", () => {
    const scenario = exampleE1();
    const play = playable(scenario);
    const variant = scenario.variants[0];
    expect(play.deviceId).toBe(variant.id);
    expect(play.device).toBe("desktop");
    // Step П4б: the stored kind is gone; the view only says whether the scenario has a goal.
    expect(play.hasGoal).toBe(true);
    expect(play.start).toBe(variant.start);
    expect(play.scenes).toBe(variant.scenes);
    expect(play.routes).toBe(variant.routes);
    expect(play.media).toBe(scenario.media);
    expect(play.fields).toBe(scenario.fields);
    expect(play.goal).toBe(scenario.goal);
    expect(play.stage).toEqual({ w: 1920, h: 1200 });
    expect(play.settings.minEfficiency).toBe(0.7);
  });

  it("размер сцены — экран × DPR; пределы масштаба по умолчанию", () => {
    expect(stageOf({ screen: { w: 390, h: 844 }, dpr: 3 } as never)).toEqual({ w: 1170, h: 2532 });
    const scenario = exampleE1();
    delete scenario.variants[0].scale;
    expect(playable(scenario).scale).toEqual(DEFAULT_SCALE);
  });

  it("строится один раз на сценарий и устройство", () => {
    const scenario = exampleE1();
    expect(playable(scenario)).toBe(playable(scenario));
    expect(playable(scenario, scenario.variants[0].id)).toBe(playable(scenario));
  });

  it("готовый вид возвращается как есть", () => {
    const scenario = exampleE1();
    const play = playable(scenario);
    expect(isPlayable(play)).toBe(true);
    expect(playable(play)).toBe(play);
    expect(isPlayable(scenario)).toBe(false);
  });

  it("нет такого устройства — ошибка", () => {
    expect(() => playable(exampleE1(), "phone")).toThrow(/нет устройства/);
  });

  it("сценарий старого формата — ошибка с причиной для автора", () => {
    expect(() => playable({ format: "skillum.sim-scenario", version: 1, scenes: [] } as never)).toThrow(OLD_FORMAT_REASON);
  });
});
