/**
 * @module features/sim-editor/__tests__/stages
 * @description Plan Э7, task 1: the commands on stages and on the place of a scene — adding a stage (the first one
 * takes every scene), renaming, deleting with the scenes moved to the neighbour stage on every device (decision
 * Э7-3), the order of stages, a scene put at a place of its device (cards 3.5, 3.10) and the places the tree offers.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, Scene, Variant } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { addStage, deleteStage, moveStage, placeScene, renameStage, scenePlaces } from "../document/stages";

const sc = (id: string, stage?: string): Scene => (stage ? { id, title: id, stage } : { id, title: id });

/** A scenario of two devices; `a` holds `a1…`, `b` holds `b1…`. */
function two(a: Scene[], b: Scene[], stages?: string[]): Scenario {
  const base = emptyScenario({ title: "С", task: "З" });
  const dev = (id: string, scenes: Scene[]): Variant => ({ ...base.variants[0], id, title: id, scenes, start: scenes[0]?.id ?? "" });
  const s: Scenario = { ...base, variants: [dev("a", a), dev("b", b)] };
  if (stages) s.stages = stages.map((id) => ({ id, title: id.toUpperCase() }));
  return s;
}

const order = (s: Scenario, d: number): string[] => s.variants[d].scenes.map((x) => `${x.id}:${x.stage ?? "-"}`);

describe("этапы: добавить, переименовать, порядок", () => {
  it("первый этап забирает все сцены всех устройств", () => {
    const { scenario, id } = addStage(two([sc("a1"), sc("a2")], [sc("b1")]));
    expect(scenario.stages).toEqual([{ id, title: "Новый этап" }]);
    expect(order(scenario, 0)).toEqual([`a1:${id}`, `a2:${id}`]);
    expect(order(scenario, 1)).toEqual([`b1:${id}`]);
  });

  it("следующий этап пустой и встаёт перед указанным или в конец; имя не повторяется", () => {
    const s = two([sc("a1", "x")], [sc("b1", "x")], ["x", "y"]);
    const first = addStage(s, { before: "y" });
    expect(first.scenario.stages!.map((x) => x.id)).toEqual(["x", first.id, "y"]);
    const second = addStage(first.scenario);
    expect(second.scenario.stages!.map((x) => x.title)).toEqual(["X", "Новый этап", "Y", "Новый этап 2"]);
    expect(order(second.scenario, 0)).toEqual(["a1:x"]);
  });

  it("переименование: пустое и прежнее имя не применяются", () => {
    const s = two([], [], ["x"]);
    expect(renameStage(s, "x", "  ")).toBeNull();
    expect(renameStage(s, "x", "X")).toBeNull();
    expect(renameStage(s, "x", "Регистрация")!.stages![0].title).toBe("Регистрация");
  });

  it("порядок этапов: на одно место, у края — не применяется", () => {
    const s = two([], [], ["x", "y"]);
    expect(moveStage(s, "x", 1)!.stages!.map((x) => x.id)).toEqual(["y", "x"]);
    expect(moveStage(s, "x", -1)).toBeNull();
  });
});

describe("удалить этап (решение Э7-3)", () => {
  const s = two(
    [sc("a1", "x"), sc("a2", "y"), sc("a3", "y"), sc("a4", "z")],
    [sc("b1", "x"), sc("b2", "y"), sc("b3", "z")],
    ["x", "y", "z"],
  );

  it("сцены среднего этапа уходят в конец предыдущего на всех устройствах", () => {
    const r = deleteStage(s, "y")!;
    expect(r.to).toBe("x");
    expect(r.moved).toBe(3);
    expect(r.scenario.stages!.map((x) => x.id)).toEqual(["x", "z"]);
    expect(order(r.scenario, 0)).toEqual(["a1:x", "a2:x", "a3:x", "a4:z"]);
    expect(order(r.scenario, 1)).toEqual(["b1:x", "b2:x", "b3:z"]);
  });

  it("сцены первого этапа — в начало следующего", () => {
    const r = deleteStage(s, "x")!;
    expect(r.to).toBe("y");
    expect(order(r.scenario, 0)).toEqual(["a1:y", "a2:y", "a3:y", "a4:z"]);
  });

  it("последний этап: сценарий остаётся без этапов, сцены — без `stage`", () => {
    const one = two([sc("a1", "x")], [sc("b1", "x")], ["x"]);
    const r = deleteStage(one, "x")!;
    expect(r.to).toBeUndefined();
    expect(r.scenario.stages).toBeUndefined();
    expect(order(r.scenario, 0)).toEqual(["a1:-"]);
  });

  it("неизвестный этап — null", () => {
    expect(deleteStage(s, "nope")).toBeNull();
  });
});

describe("место сцены (3.5, 3.10)", () => {
  const s = two([sc("a1", "x"), sc("a2", "x"), sc("a3", "y")], [sc("b1", "x")], ["x", "y", "z"]);

  it("в другой этап перед сценой", () => {
    const r = placeScene(s, "a", "a1", { stage: "y", before: "a3" })!;
    expect(order(r, 0)).toEqual(["a2:x", "a1:y", "a3:y"]);
  });

  it("в конец этапа, в том числе пустого, — по порядку этапов", () => {
    expect(order(placeScene(s, "a", "a1", { stage: "y" })!, 0)).toEqual(["a2:x", "a3:y", "a1:y"]);
    expect(order(placeScene(s, "a", "a3", { stage: "z" })!, 0)).toEqual(["a1:x", "a2:x", "a3:z"]);
  });

  it("сцена другого устройства, чужой этап у `before`, то же место — не применяется", () => {
    expect(placeScene(s, "a", "b1", { stage: "x" })).toBeNull();
    expect(placeScene(s, "a", "a1", { stage: "y", before: "a2" })).toBeNull();
    expect(placeScene(s, "a", "a1", { stage: "x", before: "a2" })).toBeNull();
  });

  it("места для дерева: перед каждой сценой и в конце каждого этапа; без этапов — по сценам и в конец", () => {
    expect(scenePlaces(s, "a")).toEqual([
      { stage: "x", before: "a1" }, { stage: "x", before: "a2" }, { stage: "x" },
      { stage: "y", before: "a3" }, { stage: "y" }, { stage: "z" },
    ]);
    const flat = two([sc("a1"), sc("a2")], []);
    expect(scenePlaces(flat, "a")).toEqual([{ before: "a1" }, { before: "a2" }, {}]);
    expect(order(placeScene(flat, "a", "a2", { before: "a1" })!, 0)).toEqual(["a2:-", "a1:-"]);
  });
});
