/**
 * @module features/sim-editor/__tests__/scenario-goal
 * @description Plan Э4, task 6: the scenario, operations and the goal (cards 8.1, 8.2, 8.4, 8.13 – 8.16). Time is
 * typed as «м:сс» or whole minutes; a new id of an operation rewrites every reference; the operation knows where it is
 * marked and which goal checks hold it; the goal totals the weights; an unnamed check is named by its first
 * condition; a new goal condition takes only what format v3 writes (decision Э4-26); the tree adds an operation and a
 * check with «+»; «Сделать финальной» puts «Завершить прогон» on entering a scene (card 4.1, decision 101). Step П4б
 * (decision П4б-13): «Я закончил» and the finale of «Завершить прогон» belong to any scenario.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Effect, Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addField } from "../document/fields";
import { addBranch, makeFinale } from "../document/reactions";
import { addGoalCheck, addOperation, goalCheckName, newOperationTitle, renameOperationId, setGoalCheck } from "../document/goal";
import { firstGoalAtoms, goalAtomKinds, goalTotals, newGoalAtom, operationMarks, parseTime, timeText, totalText, finishPlaces } from "../inspector/goal-facts";
import { GoalPanel, OperationPanel, ScenarioPanel } from "../inspector/scenario-panels";
import { FINALE_WITH_GOAL_HINT, FINISH_NOTE, ReactionPopover } from "../reactions/reaction-popover";
import { Inspector, type InspectorProps } from "../inspector/inspector";
import { buildTree, type TreeItem } from "../tree/tree-model";
import { fieldRowMenu, goalCheckRowMenu, operationRowMenu } from "../tree/row-menus";
import type { MenuDividerEntry, MenuEntry } from "../window/menus";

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

  it("операция нигде не задействована — тексты эскиза 8.13", () => {
    const { s } = example();
    const r = addOperation(s, "Архив")!;
    const op = r.scenario.operations!.find((o) => o.id === r.id)!;
    render(<OperationPanel scenario={r.scenario} operation={op} apply={() => {}} onOperationId={() => null} onDelete={() => {}} onGoEvent={() => {}} />);
    expect(screen.getByText("Ни одна реакция не отмечает операцию")).toBeTruthy();
    expect(screen.getByText("Не участвует")).toBeTruthy();
    expect(screen.getByText("Операцию можно объявить и нигде не задействовать — это не ошибка")).toBeTruthy();
  });

  it("новая операция: курсор в «Названии», текст выделен", () => {
    const { s } = example();
    const r = addOperation(s, newOperationTitle(s))!;
    const op = r.scenario.operations!.find((o) => o.id === r.id)!;
    render(<OperationPanel scenario={r.scenario} operation={op} apply={() => {}} onOperationId={() => null} onDelete={() => {}} onGoEvent={() => {}} fresh />);
    const input = screen.getByRole("textbox", { name: "Название" }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe("Новая операция".length);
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

describe("финал сцены", () => {
  /** The inspector of a scene, with what it needs to render. */
  const sceneInspector = (s: Scenario, scene: string, more: Partial<InspectorProps> = {}) => render(
    <Inspector
      scenario={s}
      selection={{ kind: "scene", device: D, scene }}
      onRenameScene={() => {}}
      onMakeStart={() => {}}
      onMenu={() => {}}
      onSceneId={() => null}
      vertex={null}
      apply={() => {}}
      applyMerged={() => {}}
      onFieldKind={() => {}}
      onFieldId={() => null}
      onRemoveOption={() => {}}
      onSelect={() => {}}
      onReplace={() => {}}
      {...more}
    />,
  );
  const two = () => loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [
    { title: "Список", file: "/api/media/a1", w: 1920, h: 1200 },
    { title: "Готово", file: "/api/media/a2", w: 1920, h: 1200 },
  ], {}).scenario;

  it("«Сделать финальной» ставит «Завершить прогон» на вход в сцену, к реакциям без условия", () => {
    const { s } = example();
    const r = makeFinale(s, D, S1)!;
    expect(r.variants[0].scenes[0].onEnter?.branches?.[0].effects).toEqual([{ operation: s.operations![0].id }, { finish: {} }]);
    const bare = makeFinale(two(), D, "scene-2")!;
    expect(bare.variants[0].scenes[1].onEnter).toEqual({ branches: [{ effects: [{ finish: {} }] }] });
  });

  it("кнопка: без финала доступна, при финале на другой сцене погашена с её названием, у финальной — подпись", () => {
    const s = two();
    const onMakeFinale = vi.fn();
    const first = sceneInspector(s, "scene-2", { onMakeFinale });
    fireEvent.click(screen.getByRole("button", { name: "Сделать финальной" }));
    expect(onMakeFinale).toHaveBeenCalledWith(D, "scene-2");
    first.unmount();
    const fin = makeFinale(s, D, "scene-2")!;
    const other = sceneInspector(fin, "scene-1");
    expect((screen.getByRole("button", { name: "Сделать финальной" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Финал устройства — сцена «Список»: финал у устройства один")).toBeTruthy();
    other.unmount();
    sceneInspector(fin, "scene-2");
    expect(screen.getByText("Финал устройства: здесь стоит «Завершить прогон»")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Сделать финальной" })).toBeNull();
  });

  it("«…» устройства открывает его меню (Э7, карточка 9.5)", () => {
    sceneInspector(two(), "scene-1", { selection: { kind: "device", device: D } });
    const more = screen.getByRole("button", { name: "Действия" }) as HTMLButtonElement;
    expect(more.disabled).toBe(false);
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

  it("без операций и полей проверку не из чего собрать: «+» погашен с подсказкой (8.17)", () => {
    const goal = rows(buildTree(emptyScenario({ title: "С", task: "З" }))).find((r) => r.label === "Цель")!;
    expect(goal.add).toBe("goalCheck");
    expect(goal.addOff).toBe("Сначала добавьте поле или операцию: условию проверки нужно, что проверять");
    expect(rows(buildTree(example().s)).find((r) => r.label === "Цель")?.addOff).toBeUndefined();
  });

  it("строки полей, операций и проверок — с меню «Удалить …» и Delete (3.20, 3.22, 3.23)", () => {
    const all = rows(buildTree(example().s));
    expect(all.find((r) => r.label === "Номер")?.menu).toBe(true);
    const only = (m: (MenuEntry | MenuDividerEntry)[]) => m.map((e) => (e.kind === "item" ? [e.label, e.shortcut, e.danger] : null));
    expect(only(fieldRowMenu())).toEqual([["Удалить поле", "Delete", true]]);
    expect(only(operationRowMenu())).toEqual([["Удалить операцию", "Delete", true]]);
    expect(only(goalCheckRowMenu())).toEqual([["Удалить проверку", "Delete", true]]);
  });
});

describe("шаг П4б: вид сценария ушёл из редактора (П4б-13)", () => {
  /** The example with its finale reaction, a finish on entering the scene. */
  function withFinale(): { s: Scenario; finish: Effect } {
    const { s } = example();
    const fin = makeFinale(s, D, S1)!;
    const finish = fin.variants[0].scenes[0].onEnter!.branches![0].effects!.find((e) => "finish" in e)!;
    return { s: fin, finish };
  }

  it("«Кнопка „Я закончил“» — в «Участнику» у сценария с целью", () => {
    const { s } = example();
    render(<ScenarioPanel scenario={s} apply={vi.fn()} />);
    fireEvent.click(screen.getByText("Участнику"));
    expect(screen.getByText("Кнопка «Я закончил»")).toBeInTheDocument();
    expect(screen.getByText(/когда тест использует сценарий как симуляцию/)).toBeInTheDocument();
  });

  it("«Завершить прогон» сценария с целью: «Финал» необязателен, «Целевой финал» и пояснение суда", () => {
    const { s, finish } = withFinale();
    render(
      <ReactionPopover
        scenario={s}
        scope={{ scenes: [], objects: [] }}
        effect={finish}
        anchorRef={{ current: document.body }}
        onChange={vi.fn()}
        onRemove={vi.fn()}
        onClose={vi.fn()}
        onNewOperation={vi.fn()}
        nextOperationId="op-2"
      />,
    );
    expect(screen.getByText(FINALE_WITH_GOAL_HINT)).toBeInTheDocument();
    expect(screen.getByText("Целевой финал")).toBeInTheDocument();
    expect(screen.getByText(FINISH_NOTE)).toBeInTheDocument();
  });

  it("сценарий без цели: «Финал» без пояснения суда", () => {
    const { s, finish } = withFinale();
    delete (s as Partial<Scenario>).goal;
    render(
      <ReactionPopover
        scenario={s}
        scope={{ scenes: [], objects: [] }}
        effect={finish}
        anchorRef={{ current: document.body }}
        onChange={vi.fn()}
        onRemove={vi.fn()}
        onClose={vi.fn()}
        onNewOperation={vi.fn()}
        nextOperationId="op-2"
      />,
    );
    expect(screen.getByText("Целевой финал")).toBeInTheDocument();
    expect(screen.queryByText(FINALE_WITH_GOAL_HINT)).toBeNull();
    expect(screen.queryByText(FINISH_NOTE)).toBeNull();
  });
});
