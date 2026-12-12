/**
 * @module tests/sim-upgrade
 * @description The reader of scenario contract version 3 (`shared/sim/upgrade`, PLAN_sim_e1_model.md,
 * task 1): the reference example is read as it is, versions 1 and 2 are rejected with a reason and
 * are never converted, question content is read through one helper and written back untouched.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  asScenario,
  isCurrentScenario,
  OLD_FORMAT_REASON,
  scenarioOf,
  ScenarioReadError,
  unreadableScenarioReason,
  withCurrentScenario,
} from "@shared/sim/upgrade";
import type { Scenario } from "@shared/sim/contract";
import { EXAMPLE_PATH } from "./helpers/sim-example";

const read = (path: string) => JSON.parse(readFileSync(resolve(process.cwd(), path), "utf8"));
const example = read(EXAMPLE_PATH) as Scenario;
/** A scenario of version 1 as it was stored: scenes at the root, no devices. */
const v1 = {
  format: "skillum.sim-scenario", version: 1, meta: { title: "Старый", task: "т" },
  settings: { stage: { w: 1920, h: 1200 } }, media: [], start: "s", scenes: [{ id: "s", title: "С", elements: [] }],
};
const v2 = { format: "skillum.sim-scenario", version: 2, kind: "control", meta: { title: "Старый", task: "т" }, media: [], variants: [] };

describe("читатель версии 3", () => {
  it("пример версии 3 читается тем же объектом", () => {
    expect(asScenario(example)).toBe(example);
    expect(isCurrentScenario(example)).toBe(true);
  });

  it.each([
    ["версии 1", v1],
    ["версии 2", v2],
    ["чужого формата", { ...example, format: "other" }],
  ])("сценарий %s отклоняется с причиной и не переводится", (_label, doc) => {
    expect(() => asScenario(doc as never)).toThrow(ScenarioReadError);
    expect(() => asScenario(doc as never)).toThrow(OLD_FORMAT_REASON);
    expect(isCurrentScenario(doc)).toBe(false);
  });

  it("причина — дословно та, что видит автор", () => {
    expect(OLD_FORMAT_REASON).toBe("Сценарий старого формата, загрузите его заново");
  });
});

describe("содержимое вопроса", () => {
  it("scenarioOf читает версию 3", () => {
    expect(scenarioOf({ scenario: example })).toBe(example);
  });

  it("scenarioOf на версиях 1 и 2 и без сценария — null", () => {
    expect(scenarioOf({ scenario: v1 })).toBeNull();
    expect(scenarioOf({ scenario: v2 })).toBeNull();
    expect(scenarioOf({})).toBeNull();
    expect(scenarioOf(null)).toBeNull();
    expect(scenarioOf("oops")).toBeNull();
  });

  it("причина нечитаемого сценария: есть у старого, нет у версии 3 и у пустого", () => {
    expect(unreadableScenarioReason({ scenario: v2 })).toBe(OLD_FORMAT_REASON);
    expect(unreadableScenarioReason({ scenario: v1 })).toBe(OLD_FORMAT_REASON);
    expect(unreadableScenarioReason({ scenario: "мусор" })).toBe(OLD_FORMAT_REASON);
    expect(unreadableScenarioReason({ scenario: example })).toBeNull();
    expect(unreadableScenarioReason({})).toBeNull();
    expect(unreadableScenarioReason(null)).toBeNull();
  });

  it("withCurrentScenario возвращает содержимое как есть: старый сценарий не стирается", () => {
    const old = { scenario: v2, extra: 1 };
    expect(withCurrentScenario(old)).toBe(old);
    const current = { scenario: example };
    expect(withCurrentScenario(current)).toBe(current);
    expect(withCurrentScenario(null)).toBeNull();
  });
});
