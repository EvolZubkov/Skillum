/**
 * @module features/sim-editor/__tests__/costs-edit
 * @description Plan Э7, task 3: the costs of actions and the efficiency threshold in the scenario settings (card 8.2),
 * the cost of a zone «как в сценарии» and its image in focus (card 7.6), the cost of a key binding (card 7.1).
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { exampleFull } from "../../../../../tests/helpers/sim-example";
import { setSettings } from "../document/scenario-props";
import { setZoneProps } from "../document/objects";
import { addKey, setKeyProps } from "../document/keys";

/** The first scene with a zone: its device, scene and zone ids. */
function firstZone(s: Scenario): { device: string; scene: string; zone: string } {
  for (const v of s.variants) {
    for (const x of v.scenes) {
      if (x.zones?.length) return { device: v.id, scene: x.id, zone: x.zones[0].id };
    }
  }
  throw new Error("no zone");
}

describe("стоимость действий и эффективность (8.2)", () => {
  it("пишет цены, пустые не пишет; отрицательная цена не принимается", () => {
    const s = exampleFull();
    const a = setSettings(s, { costs: { click: 2, hover: undefined } })!;
    expect(a.settings?.costs).toEqual({ click: 2 });
    const b = setSettings(a, { costs: {} })!;
    expect(b.settings?.costs).toBeUndefined();
    expect(setSettings(s, { costs: { click: -1 } })).toBeNull();
  });

  it("порог и оценка вне маршрутов — доля в (0; 1]", () => {
    const s = exampleFull();
    expect(setSettings(s, { minEfficiency: 0.7 })!.settings?.minEfficiency).toBe(0.7);
    expect(setSettings(s, { minEfficiency: 0 })).toBeNull();
    expect(setSettings(s, { otherRouteRating: 1.2 })).toBeNull();
    const c = setSettings(setSettings(s, { minEfficiency: 0.7 })!, { minEfficiency: undefined })!;
    expect(c.settings?.minEfficiency).toBeUndefined();
  });

  it("«Я закончил» включена по умолчанию и не пишется", () => {
    const s = exampleFull();
    const off = setSettings(s, { finishButton: false })!;
    expect(off.settings?.finishButton).toBe(false);
    expect(setSettings(off, { finishButton: true })!.settings?.finishButton).toBeUndefined();
  });
});

describe("цена зоны и сочетания (7.6, 7.1)", () => {
  it("своя цена зоны, возврат «как в сценарии», отрицательная не принимается", () => {
    const s = exampleFull();
    const { device, scene, zone } = firstZone(s);
    const zoneOf = (d: Scenario) => d.variants.find((v) => v.id === device)!.scenes.find((x) => x.id === scene)!.zones!.find((z) => z.id === zone)!;
    const a = setZoneProps(s, device, scene, zone, { cost: 3 })!;
    expect(zoneOf(a).cost).toBe(3);
    expect(setZoneProps(a, device, scene, zone, { cost: 3 })).toBeNull();
    expect(zoneOf(setZoneProps(a, device, scene, zone, { cost: null })!).cost).toBeUndefined();
    expect(setZoneProps(s, device, scene, zone, { cost: -2 })).toBeNull();
  });

  it("своё изображение в фокусе ставится и снимается", () => {
    const s = exampleFull();
    const { device, scene, zone } = firstZone(s);
    const zoneOf = (d: Scenario) => d.variants.find((v) => v.id === device)!.scenes.find((x) => x.id === scene)!.zones!.find((z) => z.id === zone)!;
    const a = setZoneProps(s, device, scene, zone, { focusMedia: "media/focus.png" })!;
    expect(zoneOf(a).focusMedia).toBe("media/focus.png");
    expect(zoneOf(setZoneProps(a, device, scene, zone, { focusMedia: "" })!).focusMedia).toBeUndefined();
  });

  it("цена сочетания клавиш", () => {
    const s = exampleFull();
    const { device, scene } = firstZone(s);
    const added = addKey(s, device, scene, "Ctrl+S")!;
    const keyOf = (d: Scenario) => d.variants.find((v) => v.id === device)!.scenes.find((x) => x.id === scene)!.keys!.find((k) => k.id === added.id)!;
    const a = setKeyProps(added.scenario, device, scene, added.id, { cost: 1.5 })!;
    expect(keyOf(a).cost).toBe(1.5);
    expect(keyOf(setKeyProps(a, device, scene, added.id, { cost: undefined })!).cost).toBeUndefined();
    expect(setKeyProps(a, device, scene, added.id, { cost: -1 })).toBeNull();
  });
});
