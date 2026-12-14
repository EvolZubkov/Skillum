/**
 * @module tests/sim-branch-reach
 * @description Branches that never fire (owner, 2026-12-13): the three reliable cases — a repeated condition, a
 * narrower condition below a wider one, «X и не X» — and no report where the structure does not prove it. The model
 * check warns with the branch numbers and leads the link to the branch itself.
 */
import { describe, it, expect } from "vitest";
import type { ConditionAtom, Reactions, ReactionWhen, Scenario, Zone } from "@shared/sim/contract";
import { unreachableBranches } from "@shared/sim/branch-reach";
import { validateScenario } from "@shared/sim/validate";
import { archiveFilesOf, exampleE1 } from "./helpers/sim-example";

const A: ConditionAtom = { filled: ["corr"] };
const B: ConditionAtom = { visible: "save-error" };

/** Reactions of conditional branches with no reactions of their own. */
const of = (...whens: ReactionWhen[]): Reactions => ({ branches: whens.map((when) => ({ when, effects: [] })) });

describe("unreachableBranches", () => {
  it("повтор условия выше", () => {
    expect(unreachableBranches(of(A, B, A))).toEqual([{ branch: 2, reason: "shadowed", by: 0 }]);
  });

  it("порядок ключей и полей в условии не важен", () => {
    const one: ReactionWhen = { field: "num", is: "1" };
    const same = JSON.parse('{"is":"1","field":"num"}') as ReactionWhen;
    expect(unreachableBranches(of(one, same))).toEqual([{ branch: 1, reason: "shadowed", by: 0 }]);
    expect(unreachableBranches(of({ filled: ["a", "b"] }, { filled: ["b", "a"] }))).toEqual([{ branch: 1, reason: "shadowed", by: 0 }]);
  });

  it("ветка уже ветки выше: «A и B» под «A», «a и b заполнены» под «a заполнено»", () => {
    expect(unreachableBranches(of(A, { all: [A, B] }))).toEqual([{ branch: 1, reason: "shadowed", by: 0 }]);
    expect(unreachableBranches(of({ filled: ["a"] }, { filled: ["a", "b"] }))).toEqual([{ branch: 1, reason: "shadowed", by: 0 }]);
    expect(unreachableBranches(of({ any: [A, B] }, B))).toEqual([{ branch: 1, reason: "shadowed", by: 0 }]);
  });

  it("«X и не X» не выполняется никогда", () => {
    expect(unreachableBranches(of({ all: [A, { not: A }] }))).toEqual([{ branch: 0, reason: "never" }]);
  });

  it("без ложных срабатываний: шире ниже, разные условия, отрицание, «или» только частью", () => {
    expect(unreachableBranches(of({ all: [A, B] }, A))).toEqual([]);
    expect(unreachableBranches(of(A, B))).toEqual([]);
    expect(unreachableBranches(of(A, { not: A }))).toEqual([]);
    expect(unreachableBranches(of(A, { any: [A, B] }))).toEqual([]);
    expect(unreachableBranches(of({ field: "num", is: "1" }, { field: "num", is: "2" }))).toEqual([]);
    expect(unreachableBranches({ branches: [{ when: A, effects: [] }, { effects: [] }] })).toEqual([]);
  });
});

describe("проверки сценария", () => {
  /** The scenario with the reactions of the zone «Сохранить» of the card replaced. */
  function verdict(r: Reactions) {
    const s: Scenario = exampleE1();
    const z = s.variants[0].scenes.find((x) => x.id === "form")!.zones!.find((x) => x.id === "form-save") as Zone;
    z.branches = r.branches;
    z.otherwise = [{ show: "save-error" }];
    return validateScenario(s, { mode: "archive", files: archiveFilesOf(s) });
  }
  const at = (branch: number) => ({ kind: "event", device: "monitor-wuxga", scene: "form", event: "zone:form-save", branch });

  it("предупреждения с номерами веток и ссылкой на ветку", () => {
    const shadow = verdict({ branches: [{ when: A, effects: [{ goto: "form-confirm" }] }, { when: A, effects: [{ goto: "form-confirm" }] }] });
    const w1 = shadow.issues.find((i) => i.message.includes("не сработает никогда"))!;
    expect(w1.level).toBe("warning");
    expect(w1.message).toMatch(/: ветка 2 не сработает никогда — ветка 1 выше шире$/);
    expect(w1.where).toEqual(at(1));

    const never = verdict({ branches: [{ when: { all: [A, { not: A }] }, effects: [{ goto: "form-confirm" }] }] });
    const w2 = never.issues.find((i) => i.message.includes("не выполняется никогда"))!;
    expect(w2.message).toMatch(/: условие ветки 1 не выполняется никогда$/);
    expect(w2.where).toEqual(at(0));
  });
});
