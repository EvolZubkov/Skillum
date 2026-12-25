/**
 * @module features/sim-editor/__tests__/finales.test
 * @description Step П4б (decision П4б-13): the finale names a scenario uses, for the «Финал» list of the «Завершить
 * прогон» reaction, read from any scenario — with a goal or without.
 */
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { exampleFull } from "../../../../../tests/helpers/sim-example";
import { allEffects, finaleNames } from "../document/finales";

describe("finaleNames", () => {
  it("у сценария без названий финалов список пуст", () => {
    expect(finaleNames(exampleFull())).toEqual([]);
  });

  it("названия — без повторов и пробелов по краям, в порядке документа; сценарий с целью тоже", () => {
    const named = JSON.parse(
      JSON.stringify(exampleFull()).replace(/"finish":\{/g, '"finish":{"finale":" Готово ","target":true,'),
    ) as Scenario;
    expect(named.goal?.checks.length).toBeGreaterThan(0);
    expect(finaleNames(named)).toEqual(["Готово"]);
  });

  it("реакции читаются со всех сцен всех устройств", () => {
    const s = exampleFull();
    const finishes = allEffects(s).filter((e) => "finish" in e);
    expect(finishes.length).toBeGreaterThanOrEqual(s.variants.length);
  });
});
