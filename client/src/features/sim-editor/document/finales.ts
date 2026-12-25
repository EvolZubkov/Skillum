/**
 * @module features/sim-editor/document/finales
 * @description The finale names a scenario already uses (card 8.5): the «Финал» list of the «Завершить прогон»
 * reaction offers them. Step П4б (decision П4б-13): a finale is a parameter of any scenario, with a goal or
 * without — it names the end of the run when the test uses the scenario as a simulation. Moved here from the
 * removed `document/kind.ts`, which changed the kind of a scenario: the kind left the model.
 */
import type { Effect, Scenario } from "@shared/sim/contract";

/** The keys whose arrays hold reactions, wherever they stand in the document. */
const EFFECT_LISTS = new Set(["effects", "otherwise"]);

/**
 * Collects every reaction of a part of the document.
 *
 * @param value - A part of the document.
 * @param out - Where the reactions go.
 */
function collectEffects(value: unknown, out: Effect[]): void {
  if (Array.isArray(value)) {
    for (const x of value) collectEffects(x, out);
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [k, v] of Object.entries(value)) {
    if (EFFECT_LISTS.has(k) && Array.isArray(v) && v.every((e) => e && typeof e === "object" && !Array.isArray(e))) {
      for (const e of v as Effect[]) {
        out.push(e);
        collectEffects(e, out);
      }
    } else {
      collectEffects(v, out);
    }
  }
}

/**
 * Every reaction of the document, read only: of the scenes of every device and of the scenario's menus.
 *
 * @param s - The scenario.
 * @returns The reactions.
 */
export function allEffects(s: Scenario): Effect[] {
  const out: Effect[] = [];
  collectEffects({ variants: s.variants, menus: s.menus }, out);
  return out;
}

/**
 * The distinct finale names the «Завершить прогон» reactions of the scenario use, in document order.
 *
 * @param s - The scenario.
 * @returns The names.
 */
export function finaleNames(s: Scenario): string[] {
  const out: string[] = [];
  for (const e of allEffects(s)) {
    const name = "finish" in e ? e.finish.finale?.trim() : undefined;
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}
