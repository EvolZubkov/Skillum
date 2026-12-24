/**
 * @module shared/sim/costs
 *
 * What an action costs, in steps (`docs/specs/sim-scenario/exchange-format.md`, section 7;
 * `v2-design.md`, subsection 2.1). The run cost and the route costs are sums of these:
 * efficiency compares them.
 *
 * Resolution: the zone's or key binding's own `cost` (for a zone — of its mouse action), else the
 * scenario's `settings.costs` for the kind, else the system default. A negative or non-finite
 * number is ignored at every level.
 *
 * Pure and framework-free.
 */
import type { ActionCosts, ActionKind, KeyBinding, Zone } from "./contract";

/** System defaults by kind. */
export const DEFAULT_ACTION_COSTS: Readonly<Record<ActionKind, number>> = Object.freeze({
  click: 1,
  rightclick: 1,
  dblclick: 1,
  hover: 0.5,
  drag: 1.5,
  key: 0.5,
  focus: 0.5,
  field: 1,
  fieldKey: 0.5,
  command: 1,
  scroll: 0.5,
});

const usable = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

/**
 * The cost of an action kind in a scenario.
 *
 * @param kind The kind.
 * @param costs `settings.costs` of the scenario.
 */
export function kindCost(kind: ActionKind, costs?: ActionCosts): number {
  const own = costs?.[kind];
  return usable(own) ? own : DEFAULT_ACTION_COSTS[kind];
}

/**
 * The cost of a zone action or a key binding.
 *
 * @param action The zone or key binding.
 * @param costs `settings.costs` of the scenario.
 * @param via How a zone was done; a zone done from the keyboard costs as `key` (decision 110).
 */
export function actionCost(action: Zone | KeyBinding, costs?: ActionCosts, via: "pointer" | "keyboard" = "pointer"): number {
  if ("keys" in action) return usable(action.cost) ? action.cost : kindCost("key", costs);
  if (via === "keyboard") return kindCost("key", costs);
  return usable(action.cost) ? action.cost : kindCost(action.action ?? "click", costs);
}

/** The cost of a field commit: by mouse or typing `field`, by the keyboard on a choice or check `fieldKey`. */
export function fieldCost(costs?: ActionCosts, byKey = false): number {
  return kindCost(byKey ? "fieldKey" : "field", costs);
}

/** The cost of a miss: a click past every zone (decision 57). */
export function missCost(costs?: ActionCosts): number {
  return kindCost("click", costs);
}
