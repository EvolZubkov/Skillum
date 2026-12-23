/**
 * @module tests/demo-analytics-sim-runs
 * @description Synthetic scenario runs of the demo analytics kit (`scripts/dev/demo-analytics/sim-runs.ts`) on the
 * reference scenario: what the plan walks and refuses, that runs are deterministic and graded by the real engine,
 * and that ability shows in the counters.
 */
import { describe, expect, it } from "vitest";
import { exampleFull } from "./helpers/sim-example";
import { planScenario, playRun, ScenarioPlanError, simCells } from "../scripts/dev/demo-analytics/sim-runs";
import { SIM_PROTOCOL_PREFIX } from "@shared/sim/protocol-codec";
import type { Scenario } from "@shared/sim/contract";

/** The registration number is checked by a regular expression, so the scenario does not spell it out. */
const NUM = (id: string): string | undefined => (id === "num" ? "ВХ-1183" : undefined);

/**
 * A small deterministic generator.
 * @param seed Seed.
 * @returns Numbers in [0, 1).
 */
function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

describe("planScenario", () => {
  it("walks the pointer and key routes, takes literal values from the rules and leaves the menu route out", () => {
    const plan = planScenario(exampleFull(), { textValue: NUM });
    expect(plan.routes.map((r) => r.route)).toEqual(["toolbar", "keys"]);
    expect(plan.texts.get("topic")).toBe("Запрос коммерческого предложения");
    expect(plan.texts.get("num")).toBe("ВХ-1183");
    expect(plan.skipped).toEqual([{ route: "menu", reason: expect.stringContaining("menu:") }]);
  });

  it("refuses a scenario whose typed value it cannot know, naming the field", () => {
    expect(() => planScenario(exampleFull())).toThrow(ScenarioPlanError);
    expect(() => planScenario(exampleFull())).toThrow(/«num»/);
  });
});

describe("playRun", () => {
  it("is deterministic for one generator seed", () => {
    const plan = planScenario(exampleFull(), { textValue: NUM });
    const a = playRun(plan, 0, lcg(11));
    const b = playRun(plan, 0, lcg(11));
    expect(a.events).toEqual(b.events);
    expect(a.outcome).toBe(b.outcome);
  });

  it("lets a strong participant reach the goal, and the weak miss more", () => {
    const plan = planScenario(exampleFull(), { textValue: NUM });
    const rand = lcg(5);
    const strong = Array.from({ length: 40 }, () => playRun(plan, 3, rand));
    const weak = Array.from({ length: 40 }, () => playRun(plan, -2, rand));
    expect(strong.every((r) => r.outcome === "success")).toBe(true);
    const misses = (runs: typeof strong) => runs.reduce((s, r) => s + r.counts.misses, 0);
    expect(misses(weak)).toBeGreaterThan(misses(strong));
  });

  it("enters wrong values first only where a wrong value is not a fault", () => {
    const faulty = planScenario(exampleFull(), { textValue: NUM });
    const rand = lcg(3);
    const wrongCommit = (r: ReturnType<typeof playRun>) => r.events.some((e) => e.type === "value" && (e as { correct?: boolean | null }).correct === false);
    const strict = Array.from({ length: 30 }, () => playRun(faulty, -2, rand));
    expect(strict.some(wrongCommit)).toBe(false);
    expect(strict.every((r) => r.counts.wrongValues === 0)).toBe(true);

    const lenient = exampleFull() as Scenario;
    for (const f of lenient.fields ?? []) if (f.id === "topic") f.inputFault = false;
    const plan = planScenario(lenient, { textValue: NUM });
    const runs = Array.from({ length: 30 }, () => playRun(plan, -2, rand));
    expect(runs.some(wrongCommit)).toBe(true);
    // A corrected value on a lenient field is no fault: the run still reaches the goal.
    expect(runs.filter(wrongCommit).some((r) => r.outcome === "success")).toBe(true);
  });
});

describe("simCells", () => {
  it("writes the performance block and the protocol blocks the import replays", () => {
    const plan = planScenario(exampleFull(), { textValue: NUM });
    const result = playRun(plan, 3, lcg(2));
    const { ratio, cells } = simCells("q1", result);
    expect(ratio).toBeGreaterThan(0);
    expect(ratio).toBeLessThanOrEqual(1);
    const [first, ...protocol] = cells;
    expect(first[0]).toBe("q_q1");
    expect(first[1]).toMatchObject({ type: "performance", result: String(Math.round(ratio * 10000) / 10000) });
    expect(first[1].answer.startsWith("outcome[.]success[,]")).toBe(true);
    expect(protocol.length).toBeGreaterThan(0);
    protocol.forEach(([id], i) => expect(id).toBe(`${SIM_PROTOCOL_PREFIX}q1_${i + 1}`));
  });
});
