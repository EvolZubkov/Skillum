/**
 * @module features/sim-editor/__tests__/kind
 * @description Plan Э7, task 2: changing the kind of a scenario (decision Э7-4, card 8.21) — what goes is counted for
 * the confirmation, the change is one edit that leaves a document of the new kind, and the finale names of a
 * research scenario are read from its reactions (card 8.20).
 */
import { describe, it, expect } from "vitest";
import type { Effect, Scenario } from "@shared/sim/contract";
import { validateScenario } from "@shared/sim/validate";
import { archiveFilesOf, exampleFull } from "../../../../../tests/helpers/sim-example";
import { finaleNames, kindLosses, losesAnything, setKind } from "../document/kind";

/** Every reaction of a document, for the assertions. */
function effects(s: Scenario): Effect[] {
  const out: Effect[] = [];
  const walk = (v: unknown, key = ""): void => {
    if (Array.isArray(v)) {
      if (key === "effects" || key === "otherwise") out.push(...(v as Effect[]));
      else v.forEach((x) => walk(x));
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) walk(x, k);
    }
  };
  walk({ variants: s.variants, menus: s.menus });
  return out;
}

// The first validation loads the whole checker: under a loaded run it can pass the default 5 s.
describe("смена вида сценария (Э7-4)", { timeout: 20_000 }, () => {
  it("в исследовательский: уходят проверки цели, операции и «Отметить операцию»", () => {
    const s = exampleFull();
    const l = kindLosses(s, "research");
    expect(l.checks).toBe(s.goal!.checks.length);
    expect(l.operations).toBe(s.operations!.length);
    expect(l.operationEffects).toBeGreaterThan(0);
    expect(losesAnything(l)).toBe(true);
    const r = setKind(s, "research")!;
    expect(r.kind).toBe("research");
    expect(r.goal).toBeUndefined();
    expect(r.operations).toBeUndefined();
    expect(effects(r).some((e) => "operation" in e)).toBe(false);
    expect(effects(r).length).toBe(effects(s).length - l.operationEffects);
    // A finale without a name is an error of the checks, not a schema failure.
    const v = validateScenario(r, { mode: "archive", files: archiveFilesOf(r) });
    expect(v.errors.some((e) => /финал/.test(e))).toBe(true);
  });

  it("обратно в контрольный: уходят названия финалов, «Целевой» и «Я закончил»; цель — пустая", () => {
    const research = setKind(exampleFull(), "research")!;
    const named = JSON.parse(JSON.stringify(research).replace(/"finish":\{/g, '"finish":{"finale":"Готово","target":true,')) as Scenario;
    named.settings = { ...named.settings, finishButton: false };
    expect(finaleNames(named)).toEqual(["Готово"]);
    const l = kindLosses(named, "control");
    expect(l.finales).toEqual(["Готово"]);
    expect(l.targets).toBeGreaterThan(0);
    expect(l.finishButton).toBe(true);
    const c = setKind(named, "control")!;
    expect(c.kind).toBe("control");
    expect(c.goal).toEqual({ checks: [] });
    expect(c.settings?.finishButton).toBeUndefined();
    expect(effects(c).filter((e) => "finish" in e).every((e) => "finish" in e && e.finish.finale === undefined && e.finish.target === undefined)).toBe(true);
  });

  it("без уходящих частей — смена сразу; тот же вид — не применяется", () => {
    const s = exampleFull();
    const bare: Scenario = { ...s, goal: { checks: [] }, operations: [] };
    const stripped = setKind(setKind(bare, "research")!, "control")!;
    expect(losesAnything(kindLosses({ ...stripped, goal: { checks: [] } }, "research"))).toBe(false);
    expect(setKind(s, "control")).toBeNull();
  });
});
