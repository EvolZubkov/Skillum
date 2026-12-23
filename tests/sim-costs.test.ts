/**
 * @module tests/sim-costs
 * @description Cost of an action of contract version 3 (`shared/sim/costs`; v2-design.md,
 * subsection 2.1): the action's own cost, else the scenario's default for its kind, else the system
 * default; a zone done from the keyboard costs as a key; a field commit and a miss.
 */
import { describe, it, expect } from "vitest";
import { actionCost, fieldCost, kindCost, missCost, DEFAULT_ACTION_COSTS } from "@shared/sim/costs";
import type { KeyBinding, Zone } from "@shared/sim/contract";

const zone = (extra: Partial<Zone> = {}): Zone => ({ id: "z", x: 0, y: 0, w: 10, h: 10, ...extra }) as Zone;
const keys = (extra: Partial<KeyBinding> = {}): KeyBinding => ({ id: "k", keys: "Ctrl+S", ...extra });

describe("стоимость действия", () => {
  it("умолчания системы по виду", () => {
    expect(DEFAULT_ACTION_COSTS).toEqual({
      click: 1, rightclick: 1, dblclick: 1, hover: 0.5, drag: 1.5, key: 0.5, focus: 0.5, field: 1, fieldKey: 0.5, command: 1, scroll: 0.5,
    });
    expect(actionCost(zone())).toBe(1);
    expect(actionCost(zone({ action: "dblclick" }))).toBe(1);
    expect(actionCost(zone({ action: "hover" }))).toBe(0.5);
    expect(actionCost(zone({ action: "drag" }))).toBe(1.5);
    expect(actionCost(keys())).toBe(0.5);
    expect(fieldCost()).toBe(1);
    expect(fieldCost(undefined, true)).toBe(0.5);
    expect(missCost()).toBe(1);
  });

  it("зона с клавиатуры стоит как сочетание, своя стоимость зоны относится к клику", () => {
    expect(actionCost(zone(), undefined, "keyboard")).toBe(0.5);
    expect(actionCost(zone({ cost: 3 }), undefined, "keyboard")).toBe(0.5);
    expect(actionCost(zone({ cost: 3 }), undefined, "pointer")).toBe(3);
  });

  it("умолчание сценария сильнее системного, своя стоимость сильнее обоих", () => {
    expect(actionCost(zone(), { click: 2 })).toBe(2);
    expect(actionCost(zone({ cost: 3 }), { click: 2 })).toBe(3);
    expect(actionCost(keys(), { key: 0.25 })).toBe(0.25);
    expect(actionCost(keys({ cost: 2 }), { key: 0.25 })).toBe(2);
    expect(fieldCost({ field: 2 })).toBe(2);
    expect(missCost({ click: 2 })).toBe(2);
    expect(kindCost("focus", { focus: 0.1 })).toBe(0.1);
  });

  it("негодные числа не принимаются", () => {
    expect(actionCost(zone({ cost: -1 }))).toBe(1);
    expect(actionCost(zone(), { click: Number.NaN })).toBe(1);
    expect(kindCost("drag", { drag: Infinity })).toBe(1.5);
  });
});
