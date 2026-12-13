/**
 * @module features/sim-editor/__tests__/scenario-goal
 * @description Plan Э4, task 6: the scenario, operations and the goal (cards 8.1, 8.2, 8.4, 8.13 – 8.16). Time is
 * typed as «м:сс» or whole minutes; a new id of an operation rewrites every reference; the operation knows where it is
 * marked and which goal checks hold it; the goal totals the weights; an unnamed check is named by its first
 * condition; a new goal condition takes only what format v3 writes (decision Э4-26); the tree adds an operation and a
 * check with «+».
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addField } from "../document/fields";
import { addBranch } from "../document/reactions";
import { addGoalCheck, addOperation, goalCheckName, newOperationTitle, renameOperationId, setGoalCheck } from "../document/goal";
import { firstGoalAtoms, goalAtomKinds, goalTotals, newGoalAtom, operationMarks, parseTime, timeText, totalText, finishPlaces } from "../inspector/goal-facts";
import { GoalPanel, OperationPanel } from "../inspector/scenario-panels";
import { buildTree, type TreeItem } from "../tree/tree-model";

const D = "monitor-wuxga";
const S1 = "scene-1";

/** One scene, an operation marked on its entering, a text field and one goal check over the operation. */
function example(): { s: Scenario; op: string } {
  let s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [{ title: "Карточка", file: "/api/media/a1", w: 1920, h: 1200 }], {}).scenario;
  const o = addOperation(s, "Регистрация")!;
  s = o.scenario;
  s = addBranch(s, { device: D, scene: S1, event: "enter" }, { effects: [{ operation: o.id }] })!.scenario;
  s = addField(s, { title: "Номер", kind: "text" })!.scenario;
  s = addGoalCheck(s, [{ operation: o.id, done: true }])!.scenario;
  return { s, op: o.id };
}

/** The rows of the tree, flat. */
const rows = (t: TreeItem): TreeItem[] => [t, ...(t.children ?? []).flatMap(rows)];

describe("время сценария", () => {
  it("м:сс и целые минуты", () => {
    expect(parseTime("2:30")).toBe(150);
    expect(parseTime("5")).toBe(300);
    expect(parseTime("")).toBeNull();
    expect(parseTime("2:75")).toBe("error");
    expect(parseTime("две")).toBe("error");
    expect(timeText(150)).toBe("2:30");
    expect(timeText(undefined)).toBe("");
  });
});

describe("операции", () => {
  it("новая операция получает свободное название", () => {
    const { s } = example();
    expect(newOperationTitle(s)).toBe("Новая операция");
    const r = addOperation(s, newOperationTitle(s))!;
    expect(newOperationTitle(r.scenario)).toBe("Новая операция 2");
  });

  it("новый идентификатор переписывает реакции и условия цели", () => {
    const { s, op } = example();
    const r = renameOperationId(s, op, "reg")!;
    expect(r.count).toBe(2);
    expect(r.scenario.operations?.[0].id).toBe("reg");
    expect(JSON.stringify(r.scenario)).not.toContain(`"${op}"`);
    expect(renameOperationId(s, op, "плохой id")).toBeNull();
  });

  it("свойства: где отмечается и в каких проверках", () => {
    const { s, op } = example();
    expect(operationMarks(s, op).map((m) => m.text)).toEqual(["Монитор WUXGA: вход на сцену «Карточка»"]);
    const onGo = vi.fn();
    render(<OperationPanel scenario={s} operation={s.operations![0]} apply={() => {}} onOperationId={() => null} onDelete={() => {}} onGoEvent={onGo} />);
    expect(screen.getByText("Монитор WUXGA: вход на сцену «Карточка»")).toBeTruthy();
    expect(screen.getByText("«Регистрация: выполнена» — критичная, вес 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Открыть во вкладке «Реакции»" }));
    expect(onGo).toHaveBeenCalledWith(expect.objectContaining({ device: D, scene: S1, event: "enter" }));
  });
});

describe("цель", () => {
  it("итоги весов по критичным и некритичным", () => {
    const { s } = example();
    const two = setGoalCheck(addGoalCheck(s, firstGoalAtoms(s))!.scenario, 1, { critical: false, weight: 2.5 })!;
    const t = goalTotals(two);
    expect(totalText(t.all)).toBe("2 · вес 3,5");
    expect(totalText(t.critical)).toBe("1 · вес 1");
    expect(totalText(t.other)).toBe("1 · вес 2,5");
  });

  it("проверка без названия зовётся по первому условию", () => {
    const { s } = example();
    expect(goalCheckName(s, s.goal!.checks[0], 0)).toBe("Регистрация: выполнена");
    const two = addGoalCheck(s, [newGoalAtom(s, "empty")!, newGoalAtom(s, "operation")!])!.scenario;
    expect(goalCheckName(two, two.goal!.checks[1], 1)).toBe("Номер и ещё 1");
  });

  it("условия цели — только записываемые форматом (Э4-26)", () => {
    const { s } = example();
    expect(goalAtomKinds(null).map((k) => k.title)).toEqual(["Операция", "Значение поля", "Поле пустое"]);
    expect(newGoalAtom(s, "field")).toMatchObject({ field: "field-1" });
    expect(newGoalAtom(s, "empty")).toEqual({ empty: ["field-1"] });
    expect(newGoalAtom(emptyScenario({ title: "С", task: "З" }), "operation")).toBeNull();
  });

  it("финала нет — панель цели так и говорит", () => {
    const { s } = example();
    expect(finishPlaces(s)).toEqual([]);
    render(<GoalPanel scenario={s} onGoFinish={() => {}} />);
    expect(screen.getByText("Монитор WUXGA: реакции «Завершить прогон» нет")).toBeTruthy();
  });
});

describe("дерево", () => {
  it("«+» у операций и цели, проверка названа по условию", () => {
    const { s } = example();
    const all = rows(buildTree(s));
    expect(all.find((r) => r.label === "Операции")?.add).toBe("operation");
    const goal = all.find((r) => r.label === "Цель")!;
    expect(goal.add).toBe("goalCheck");
    expect(goal.children?.[0].label).toBe("Регистрация: выполнена");
    expect(goal.children?.[0].menu).toBe(true);
  });

  it("без операций и полей проверку не из чего собрать", () => {
    const all = rows(buildTree(emptyScenario({ title: "С", task: "З" })));
    expect(all.find((r) => r.label === "Цель")?.add).toBeUndefined();
  });
});
