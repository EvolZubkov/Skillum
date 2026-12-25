/**
 * @module features/sim-editor/__tests__/reactions-model
 * @description Plan Э4, task 1: the commands on fields and their places, events and their branches, key bindings,
 * operations and goal checks, the scenario and its devices, the look and the fonts (decision Э4-1); the references
 * and their clearing by every kind of reference (Э4-2, decisions 96, 99, Э4-15, Э4-17); the rows of a condition and
 * back without loss (Э4-4); an empty event is not written (Э4-3); undo and redo of the deletions.
 */
import { describe, it, expect } from "vitest";
import type { ConditionAtom, ReactionWhen, Scenario, Scene } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addZone } from "../document/objects";
import { atomsOf, goalWhenOf, rowsOf, trimReactionWhen, whenOf, type ConditionRow } from "../document/conditions";
import {
  addField, addFieldPlace, addOption, changeFieldKind, fieldIdError, fieldOf, fieldTitleError, isFieldOnScene, moveOption,
  removeFieldPlace, removeOption, renameFieldId, renameOption, setFieldPlaceProps, setFieldProps, type KindStash,
} from "../document/fields";
import {
  addBranch, addEffect, eventsOfScene, hasReactions, moveBranch, moveEffect, reactionsOfEvent, removeBranch,
  removeEffect, setBranchWhen, setEffect, setOtherwise, type EventAddr,
} from "../document/reactions";
import { addKey, keysTaken, removeKey, setKeyProps } from "../document/keys";
import {
  addGoalCheck, addOperation, deleteOperation, moveGoalCheck, operationTitleError, removeGoalCheck, renameOperation, withCheckIds,
  setGoalCheck, setGoalCheckWhen,
} from "../document/goal";
import { referencesTo } from "../document/references";
import { presetChange, setDevicePreset, setDeviceProps, setMeta, setSettings } from "../document/scenario-props";
import { editorReducer, initEditorState } from "../document/editor-state";

const D = "monitor-wuxga";
const S1 = "scene-1";
const S2 = "scene-2";

/** Two scenes from screenshots, one zone on the first. */
function base(): Scenario {
  const s0 = emptyScenario({ title: "Сценарий", task: "Задание" });
  const s = loadScreenshots(s0, D, [
    { title: "Карточка", file: "/f/1", w: 1920, h: 1200 },
    { title: "Готово", file: "/f/2", w: 1920, h: 1200 },
  ], {}).scenario;
  return addZone(s, D, S1, { shape: "rect", x: 10, y: 10, w: 100, h: 40 })!.scenario; // zone-1
}

const scene = (s: Scenario, id = S1): Scene => s.variants[0].scenes.find((x) => x.id === id)!;
const ZONE: EventAddr = { device: D, scene: S1, event: { zone: "zone-1" } };
const DELIVERY: EventAddr = { device: D, scene: S1, event: { field: "delivery" } };

/**
 * The example of cards 5.9 and 8.16: the choice «Способ доставки» with three options placed on the first scene; its
 * option «Курьер» named by a branch of the field, by a reaction `set` and by a goal check; the operation
 * «Зарегистрировать документ» marked by the zone and checked by the goal.
 */
function example(): Scenario {
  const s = base();
  return {
    ...s,
    fields: [
      {
        id: "delivery", title: "Способ доставки", kind: "choice", initial: "post", correct: "digital", inputFault: true,
        options: [{ label: "Почта", value: "post" }, { label: "Курьер", value: "courier" }, { label: "Электронно", value: "digital" }],
      },
      { id: "num", title: "Рег. номер", kind: "text", correct: { rules: [] } as never },
      { id: "urgent", title: "Срочный", kind: "check" },
    ],
    operations: [{ id: "op-1", title: "Зарегистрировать документ" }],
    goal: {
      checks: [
        { title: "Зарегистрировать документ: выполнена", when: { operation: "op-1", done: true } },
        { when: { all: [{ field: "delivery", is: "courier" }, { filled: ["num"] }] } },
        { when: { any: [{ operation: "op-1", done: true }, { field: "num", check: { rules: [] } as never }] } },
      ],
    },
    variants: [{
      ...s.variants[0],
      scenes: [
        {
          ...scene(s),
          zones: [{ ...scene(s).zones![0], branches: [{ effects: [{ operation: "op-1" }, { goto: S2 }] }] }],
          fields: [
            {
              field: "delivery", view: "options",
              options: [
                { value: "post", mark: [0, 0, 10, 10], hit: [0, 0, 50, 10] },
                { value: "courier", mark: [0, 20, 10, 10], hit: [0, 20, 50, 10] },
                { value: "digital", mark: [0, 40, 10, 10], hit: [0, 40, 50, 10] },
              ],
              onCommit: {
                branches: [
                  { when: { field: "delivery", is: "courier" }, effects: [{ show: "zone:zone-1" }] },
                  { when: { any: [{ all: [{ field: "delivery", is: "post" }, { not: { operation: "op-1", done: true } }] }, { valid: false }] }, effects: [{ set: "delivery", value: "courier" }, { hide: "zone:zone-1" }] },
                ],
              },
            },
            { field: "num", x: 100, y: 100, w: 200, h: 30 },
          ],
        },
        scene(s, S2),
      ],
      routes: [{
        id: "r1", title: "Маршрут", rating: 1,
        milestones: [
          { id: "m1", on: { field: "num" } },
          { id: "m2", on: { field: "delivery" }, when: { field: "delivery", is: "courier" } },
        ],
        traps: [{ scene: S1, on: { zone: "zone-1" }, when: { operation: "op-1", done: false }, error: "Рано" }],
      }],
    }],
  };
}

describe("строки условия (Э4-4)", () => {
  const A: ConditionAtom = { filled: ["a"] };
  const B: ConditionAtom = { empty: ["b"] };
  const C: ConditionAtom = { visible: "c" };
  const records: ReactionWhen[] = [
    A,
    { not: A },
    { all: [A, { not: B }] },
    { any: [A, B] },
    { any: [{ all: [A, B] }, { not: C }] },
    { any: [{ not: A }, { all: [B, { not: C }] }, A] },
  ];

  it.each(records.map((w) => [JSON.stringify(w), w]))("запись → строки → запись без потерь: %s", (_n, w) => {
    expect(whenOf(rowsOf(w as ReactionWhen))).toEqual(w);
  });

  it("строки → запись → строки: «и» сильнее «или»", () => {
    const rows: ConditionRow[] = [
      { atom: A, not: false, join: "and" },
      { atom: B, not: false, join: "and" },
      { atom: C, not: true, join: "or" },
    ];
    expect(whenOf(rows)).toEqual({ any: [{ all: [A, B] }, { not: C }] });
    expect(rowsOf(whenOf(rows))).toEqual(rows);
  });

  it("нет строк — нет условия; опустевшее условие строк не даёт", () => {
    expect(whenOf([])).toBeUndefined();
    expect(rowsOf({ all: [] })).toEqual([]);
  });

  it("удаление условий: группа уходит целиком, «или» между оставшимися сохраняется; ничего не осталось — пустое", () => {
    const w: ReactionWhen = { any: [{ all: [A, B] }, C, { all: [B, A] }] };
    expect(trimReactionWhen(w, (a) => "empty" in a)).toEqual({ when: { any: [A, C, A] }, change: "trimmed" });
    expect(trimReactionWhen(w, () => true)).toEqual({ when: { all: [] }, change: "cleared" });
    expect(trimReactionWhen(w, () => false)).toBeNull();
  });

  it("условие проверки цели: одно, «Все условия», «Любое условие»", () => {
    expect(goalWhenOf([A], "any")).toEqual(A);
    expect(goalWhenOf([A, B], "any")).toEqual({ any: [A, B] });
    expect(goalWhenOf([], "all")).toEqual({ all: [] });
    expect(atomsOf({ any: [A, B] })).toEqual({ atoms: [A, B], join: "any" });
  });
});

describe("поля сценария", () => {
  it("новое поле: field-N, название обязательно и не повторяется (5.10)", () => {
    const s = example();
    expect(fieldTitleError(s, "  ")).toBe("empty");
    expect(fieldTitleError(s, "срочный")).toBe("taken");
    expect(fieldTitleError(s, "Срочный", "urgent")).toBeNull();
    expect(addField(s, { title: "Срочный", kind: "check" })).toBeNull();
    const r = addField(s, { title: "Дата", kind: "text", fill: "effect" })!;
    expect(r.id).toBe("field-1");
    expect(fieldOf(r.scenario, "field-1")).toEqual({ id: "field-1", title: "Дата", kind: "text", fill: "effect" });
    const c = addField(r.scenario, { title: "Тип", kind: "choice", fill: "effect" })!;
    expect(fieldOf(c.scenario, c.id)).toEqual({ id: "field-2", title: "Тип", kind: "choice", options: [] });
  });

  it("«Неверный ввод — сбой» только при верном значении; снятие верного значения его выключает (решение 99)", () => {
    const s = example();
    expect(setFieldProps(s, "urgent", { inputFault: true })).toBeNull();
    const off = setFieldProps(s, "delivery", { correct: undefined })!;
    expect(fieldOf(off, "delivery")).not.toHaveProperty("inputFault");
    expect(setFieldProps(s, "urgent", { mask: "99" })).toBeNull();
    expect(fieldOf(setFieldProps(s, "num", { mask: "99", hint: "Номер" })!, "num")).toMatchObject({ mask: "99", hint: "Номер" });
    expect(setFieldProps(s, "num", { title: "Срочный" })).toBeNull();
  });

  it("идентификатор поля: формат, повтор; смена переписывает все ссылки", () => {
    const s = example();
    expect(fieldIdError(s, "delivery", "num")).toBe("taken");
    expect(fieldIdError(s, "delivery", "с пробелом")).toBe("format");
    const r = renameFieldId(s, "delivery", "ship")!;
    const text = JSON.stringify(r.scenario);
    expect(text).not.toMatch(/"delivery"/);
    // the place, the commit event's 2 atoms + set, the goal atom, the milestone's on and when.
    expect(r.count).toBe(7);
    expect(fieldOf(r.scenario, "ship")!.title).toBe("Способ доставки");
  });

  it("смена вида: прежний вид в запасе сеанса и возвращается (решение 95)", () => {
    let stash: KindStash = {};
    const s = example();
    const a = changeFieldKind(s, "delivery", "text", stash)!;
    stash = a.stash;
    expect(fieldOf(a.scenario, "delivery")).toEqual({ id: "delivery", title: "Способ доставки", kind: "text" });
    expect(scene(a.scenario).fields![0]).not.toHaveProperty("options");
    const b = changeFieldKind(a.scenario, "delivery", "choice", stash)!;
    expect(fieldOf(b.scenario, "delivery")).toEqual(fieldOf(s, "delivery"));
    expect(scene(b.scenario).fields![0]).toEqual(scene(s).fields![0]);
    expect(changeFieldKind(s, "delivery", "choice", stash)).toBeNull();
  });

  it("варианты: добавить, переименовать, переставить", () => {
    let s = example();
    const r = addOption(s, "delivery")!;
    expect(r.value).toBe("opt-1");
    s = r.scenario;
    expect(fieldOf(s, "delivery")!.options!.at(-1)).toEqual({ label: "Вариант 4", value: "opt-1" });
    s = renameOption(s, "delivery", "opt-1", "Самовывоз")!;
    s = moveOption(s, "delivery", "opt-1", 0)!;
    expect(fieldOf(s, "delivery")!.options![0]).toEqual({ label: "Самовывоз", value: "opt-1" });
    expect(addOption(s, "num")).toBeNull();
    expect(renameOption(s, "delivery", "opt-1", " ")).toBeNull();
  });

  it("место поля: на сцене не больше одного раза", () => {
    let s = example();
    expect(addFieldPlace(s, D, S1, "num", { x: 0, y: 0, w: 10, h: 10 })).toBeNull();
    expect(addFieldPlace(s, D, S1, "nope", { x: 0, y: 0, w: 10, h: 10 })).toBeNull();
    s = addFieldPlace(s, D, S2, "num", { x: 1.4, y: 2.6, w: 30, h: 10 })!;
    expect(scene(s, S2).fields).toEqual([{ field: "num", x: 1, y: 3, w: 30, h: 10 }]);
    expect(isFieldOnScene(s, D, S2, "num")).toBe(true);
    s = setFieldPlaceProps(s, D, S2, "num", { editable: false })!;
    expect(scene(s, S2).fields![0].editable).toBe(false);
    s = removeFieldPlace(s, D, S2, "num")!;
    expect(isFieldOnScene(s, D, S2, "num")).toBe(false);
    expect(fieldOf(s, "num")).toBeDefined();
  });
});

describe("ссылки на вариант (решение 96, карточка 5.9)", () => {
  it("по каждому виду ссылки: место, ветка, реакция set, веха, проверка цели, начальное значение", () => {
    const refs = referencesTo(example(), { kind: "option", field: "delivery", value: "post" });
    expect(refs.map((r) => r.where.kind)).toEqual(["field", "place", "event"]);
    expect(refs[0]).toMatchObject({ values: ["initial"] });
    expect(refs[1]).toMatchObject({ frames: 1 });
    expect(refs[2]).toMatchObject({ where: { branch: 1 }, condition: "trimmed" });

    const courier = referencesTo(example(), { kind: "option", field: "delivery", value: "courier" });
    expect(courier.map((r) => r.where.kind)).toEqual(["place", "event", "event", "milestone", "goalCheck"]);
    expect(courier[1]).toMatchObject({ where: { event: { field: "delivery" }, branch: 0 }, condition: "cleared" });
    expect(courier[2]).toMatchObject({ removed: [{ set: "delivery", value: "courier" }], kept: [{ hide: "zone:zone-1" }] });
    expect(courier[3]).toMatchObject({ condition: "cleared" });
    expect(courier[4]).toMatchObject({ where: { index: 1 }, condition: "trimmed" });
  });

  it("удаление чистит ссылки одной правкой; верное значение — «не задано», сбой выключен", () => {
    const s = removeOption(example(), "delivery", "digital")!;
    expect(fieldOf(s, "delivery")).not.toHaveProperty("correct");
    expect(fieldOf(s, "delivery")).not.toHaveProperty("inputFault");
    expect(fieldOf(s, "delivery")!.initial).toBe("post");
    expect(scene(s).fields![0].options!.map((o) => o.value)).toEqual(["post", "courier"]);

    const c = removeOption(example(), "delivery", "courier")!;
    const commit = reactionsOfEvent(scene(c), { field: "delivery" })!;
    expect(commit.branches![0]).toEqual({ when: { all: [] }, effects: [{ show: "zone:zone-1" }] });
    expect(commit.branches![1].effects).toEqual([{ hide: "zone:zone-1" }]);
    expect(c.goal!.checks[1].when).toEqual({ filled: ["num"] });
    expect(c.variants[0].routes![0].milestones[1].when).toEqual({ all: [] });
    expect(referencesTo(c, { kind: "option", field: "delivery", value: "courier" })).toEqual([]);
  });

  it("список: строки варианта уходят из списка", () => {
    const s0 = example();
    const sc = scene(s0);
    const listed: Scenario = {
      ...s0,
      variants: [{ ...s0.variants[0], scenes: [{ ...sc, fields: [{ field: "delivery", view: "list", list: { media: "m", x: 0, y: 0, rows: [{ value: "post", x: 0, y: 0, w: 1, h: 1 }, { value: "courier", x: 0, y: 1, w: 1, h: 1 }] } }] }, scene(s0, S2)] }],
    };
    const s = removeOption(listed, "delivery", "post")!;
    expect(scene(s).fields![0].list!.rows.map((r) => r.value)).toEqual(["courier"]);
  });

  it("вариант без ссылок удаляется без диалога: ссылок нет", () => {
    const f = addField(example(), { title: "Вид документа", kind: "choice" })!;
    const s = addOption(f.scenario, f.id)!;
    expect(referencesTo(s.scenario, { kind: "option", field: f.id, value: s.value })).toEqual([]);
  });

  it("новый вариант поля на сцене получает рамки под последним, и они — ссылка на вариант", () => {
    const s = addOption(example(), "delivery")!;
    const place = scene(s.scenario).fields!.find((p) => p.field === "delivery")!;
    const last = place.options!.at(-2)!;
    const added = place.options!.at(-1)!;
    expect(added.value).toBe(s.value);
    const step = last.hit[1] - place.options!.at(-3)!.hit[1];
    expect(added.hit).toEqual([last.hit[0], last.hit[1] + step, last.hit[2], last.hit[3]]);
    expect(added.mark).toEqual([last.mark[0], last.mark[1] + step, last.mark[2], last.mark[3]]);
    expect(referencesTo(s.scenario, { kind: "option", field: "delivery", value: s.value }).map((r) => r.where.kind)).toEqual(["place"]);
  });

  it("удаление отменяется и повторяется одной правкой", () => {
    let st = initEditorState(example());
    st = editorReducer(st, { type: "apply", label: "Удалить вариант", run: (s) => removeOption(s, "delivery", "courier") });
    const after = st.history.present;
    st = editorReducer(st, { type: "undo" });
    expect(st.history.present).toEqual(example());
    st = editorReducer(st, { type: "redo" });
    expect(st.history.present).toEqual(after);
  });
});

describe("кто читает верное значение (решение 99)", () => {
  it("ветка «Значение неверное», веха поля без условия, проверка цели по полю", () => {
    expect(referencesTo(example(), { kind: "correct", field: "delivery" }).map((r) => r.where))
      .toEqual([{ kind: "event", device: D, scene: S1, event: { field: "delivery" }, branch: 1 }, { kind: "goalCheck", index: 1 }]);
    // «Поле заполнено» does not read the correct value: only the check of the value does.
    expect(referencesTo(example(), { kind: "correct", field: "num" }).map((r) => r.where))
      .toEqual([{ kind: "milestone", device: D, route: "r1", milestone: "m1" }, { kind: "goalCheck", index: 2 }]);
    expect(referencesTo(example(), { kind: "correct", field: "urgent" })).toEqual([]);
  });
});

describe("события и ветки (Э4-3)", () => {
  it("пустое событие не пишется: первая реакция создаёт ветку, последняя убранная — убирает", () => {
    let s = base();
    expect(hasReactions(scene(s), { zone: "zone-1" })).toBe(false);
    s = addBranch(s, ZONE, { effects: [{ goto: S2 }] })!.scenario;
    expect(scene(s).zones![0].branches).toEqual([{ effects: [{ goto: S2 }] }]);
    s = removeEffect(s, ZONE, 0, 0)!;
    expect(scene(s).zones![0]).not.toHaveProperty("branches");
    expect(hasReactions(scene(s), { zone: "zone-1" })).toBe(false);
  });

  it("вход на сцену и ввод в поле: пустые не пишутся", () => {
    let s = example();
    const enter: EventAddr = { device: D, scene: S1, event: "enter" };
    s = addBranch(s, enter, { effects: [{ show: "zone:zone-1" }] })!.scenario;
    expect(scene(s).onEnter).toEqual({ branches: [{ effects: [{ show: "zone:zone-1" }] }] });
    s = removeBranch(s, enter, 0)!;
    expect(scene(s)).not.toHaveProperty("onEnter");
    s = removeBranch(removeBranch(s, DELIVERY, 0)!, DELIVERY, 0)!;
    expect(scene(s).fields![0]).not.toHaveProperty("onCommit");
  });

  it("ветка без условия одна и последней; при ней нет «Иначе»", () => {
    let s = addBranch(base(), ZONE, { effects: [{ goto: S2 }] })!.scenario;
    expect(addBranch(s, ZONE, { effects: [] })).toBeNull();
    expect(setOtherwise(s, ZONE, true)).toBeNull();
    const r = addBranch(s, ZONE, { when: { filled: ["num"] }, effects: [] })!;
    expect(r.index).toBe(0);
    s = r.scenario;
    expect(moveBranch(s, ZONE, 1, 0)).toBeNull();
    expect(setBranchWhen(s, ZONE, 0, undefined)).toBeNull();
    s = setBranchWhen(s, ZONE, 1, { empty: ["num"] })!;
    s = setOtherwise(s, ZONE, true)!;
    expect(reactionsOfEvent(scene(s), { zone: "zone-1" })).toEqual({
      branches: [{ when: { filled: ["num"] }, effects: [] }, { when: { empty: ["num"] }, effects: [{ goto: S2 }] }],
      otherwise: [],
    });
    s = moveBranch(s, ZONE, 1, 0)!;
    expect(scene(s).zones![0].branches![0].when).toEqual({ empty: ["num"] });
  });

  it("реакции: добавить, заменить, переставить, убрать — в ветке и в «Иначе»", () => {
    let s = addBranch(base(), ZONE, { when: { filled: ["num"] }, effects: [{ goto: S2 }] })!.scenario;
    s = setOtherwise(s, ZONE, true)!;
    s = addEffect(s, ZONE, "otherwise", { fail: { error: "Отказ" } })!;
    s = addEffect(s, ZONE, 0, { show: "zone:zone-1" }, 0)!;
    s = setEffect(s, ZONE, 0, 1, { goto: S1 })!;
    s = moveEffect(s, ZONE, 0, 0, 1)!;
    expect(scene(s).zones![0].branches![0].effects).toEqual([{ goto: S1 }, { show: "zone:zone-1" }]);
    expect(scene(s).zones![0].otherwise).toEqual([{ fail: { error: "Отказ" } }]);
    s = removeEffect(s, ZONE, "otherwise", 0)!;
    expect(scene(s).zones![0].otherwise).toEqual([]);
    expect(addEffect(s, ZONE, 3, { goto: S1 })).toBeNull();
  });

  it("события сцены по порядку вкладки: вход, зоны, клавиши, поля", () => {
    const s = addKey(example(), D, S1, "Ctrl+S")!.scenario;
    expect(eventsOfScene(s, D, S1)).toEqual(["enter", { zone: "zone-1" }, { key: "key-1" }, { field: "delivery" }, { field: "num" }]);
  });
});

describe("сочетания клавиш (Э4-14, Э4-21)", () => {
  it("key-N, свойства, повтор на сцене записывается и находится, удаление", () => {
    let s = base();
    const a = addKey(s, D, S1, " Ctrl+S ")!;
    expect(a.id).toBe("key-1");
    s = addKey(a.scenario, D, S2, "Escape")!.scenario;
    expect(scene(s, S2).keys![0].id).toBe("key-2");
    s = addKey(s, D, S1, "ctrl+s")!.scenario;
    expect(keysTaken(s, D, S1, "Ctrl+S", "key-3")!.id).toBe("key-1");
    s = setKeyProps(s, D, S1, "key-1", { title: "Сохранить", hint: " " })!;
    expect(scene(s).keys![0]).toEqual({ id: "key-1", keys: "Ctrl+S", title: "Сохранить" });
    expect(setKeyProps(s, D, S1, "key-1", { keys: " " })).toBeNull();
    s = removeKey(s, D, S1, "key-1")!;
    expect(scene(s).keys!.map((k) => k.id)).toEqual(["key-3"]);
  });
});

describe("операции (Э4-17, карточка 8.16)", () => {
  it("op-N, название обязательно и не повторяется", () => {
    const s = example();
    expect(operationTitleError(s, "зарегистрировать документ")).toBe("taken");
    expect(addOperation(s, " ")).toBeNull();
    const r = addOperation(s, "Отправить")!;
    expect(r.id).toBe("op-2");
    expect(renameOperation(r.scenario, "op-2", "Зарегистрировать документ")).toBeNull();
    expect(renameOperation(r.scenario, "op-2", "Отправить ответ")!.operations![1].title).toBe("Отправить ответ");
  });

  it("ссылки по каждому виду: реакция, условие ветки, ловушка, проверки цели", () => {
    const refs = referencesTo(example(), { kind: "operation", id: "op-1" });
    expect(refs.map((r) => r.where.kind)).toEqual(["event", "event", "trap", "goalCheck", "goalCheck"]);
    expect(refs[0]).toMatchObject({ removed: [{ operation: "op-1" }], kept: [{ goto: S2 }] });
    expect(refs[1]).toMatchObject({ condition: "trimmed" });
    expect(refs[2]).toMatchObject({ condition: "cleared" });
    expect(refs[3]).toMatchObject({ where: { index: 0 }, condition: "cleared" });
    expect(refs[4]).toMatchObject({ where: { index: 2 }, condition: "trimmed" });
  });

  it("удаление уносит реакции и условия, проверка без условий остаётся пустой; Ctrl+Z возвращает всё", () => {
    const s = deleteOperation(example(), "op-1")!;
    expect(s.operations).toEqual([]);
    expect(scene(s).zones![0].branches).toEqual([{ effects: [{ goto: S2 }] }]);
    expect(s.goal!.checks[0].when).toEqual({ all: [] });
    expect(s.goal!.checks[2].when).toEqual({ field: "num", check: { rules: [] } });
    expect(s.variants[0].routes![0].traps![0].when).toEqual({ all: [] });
    expect(JSON.stringify(s)).not.toContain("op-1");

    let st = initEditorState(example());
    st = editorReducer(st, { type: "apply", label: "Удалить операцию", run: (x) => deleteOperation(x, "op-1") });
    st = editorReducer(st, { type: "undo" });
    expect(st.history.present).toEqual(example());
  });
});

describe("проверки цели", () => {
  it("добавить, название, критичность, вес, условия, порядок, удалить", () => {
    let s = example();
    const r = addGoalCheck(s, [{ filled: ["num"] }])!;
    expect(r.index).toBe(3);
    // Шаг П4б (П4б-9): новая проверка получает ключ, проверки без ключа — по месту при первой правке цели.
    expect(r.scenario.goal!.checks.map((c) => c.id)).toEqual(["check-1", "check-2", "check-3", "check-4"]);
    s = setGoalCheck(r.scenario, 3, { title: "  ", critical: false, weight: 2 })!;
    expect(s.goal!.checks[3]).toEqual({ id: "check-4", when: { filled: ["num"] }, critical: false, weight: 2 });
    expect(setGoalCheck(s, 3, { weight: 0 })).toBeNull();
    s = setGoalCheck(s, 3, { critical: true })!;
    expect(s.goal!.checks[3]).not.toHaveProperty("critical");
    s = setGoalCheckWhen(s, 3, [{ filled: ["num"] }, { field: "urgent", is: true }], "any")!;
    expect(s.goal!.checks[3].when).toEqual({ any: [{ filled: ["num"] }, { field: "urgent", is: true }] });
    s = moveGoalCheck(s, 3, 0)!;
    expect(s.goal!.checks[0].weight).toBe(2);
    // Перестановка сохраняет ключ: переопределение теста остаётся на своей проверке.
    expect(s.goal!.checks.map((c) => c.id)).toEqual(["check-4", "check-1", "check-2", "check-3"]);
    s = removeGoalCheck(s, 0)!;
    expect(s.goal!.checks).toHaveLength(3);
    expect(addGoalCheck(s, [{ filled: ["num"] }])!.scenario.goal!.checks[3].id).toBe("check-4");
  });

  it("шаг П4б: у сценария без цели первая проверка создаёт цель; окно открывает файл с ключами проверок", () => {
    const s = example();
    delete (s as Partial<Scenario>).goal;
    const r = addGoalCheck(s, [{ filled: ["num"] }])!;
    expect(r.scenario.goal).toEqual({ checks: [{ id: "check-1", when: { filled: ["num"] } }] });
    const keyed = withCheckIds(example());
    expect(keyed.goal!.checks.map((c) => c.id)).toEqual(["check-1", "check-2", "check-3"]);
    expect(withCheckIds(keyed)).toBe(keyed);
    expect(withCheckIds(s)).toBe(s);
  });
});

describe("сценарий, устройство, вид ИС, шрифты", () => {
  it("название и задание не опустошаются; пустые система и язык не пишутся", () => {
    const s = example();
    expect(setMeta(s, { title: " " })).toBeNull();
    const m = setMeta(setMeta(s, { system: "СЭД", language: "ru" })!, { language: "" })!;
    expect(m.meta).toEqual({ title: "Сценарий", task: "Задание", system: "СЭД" });
  });

  it("настройки: подсказки и счётчики, пустые не пишутся", () => {
    let s = example();
    expect(setSettings(s, { normSeconds: -1 })).toBeNull();
    expect(setSettings(s, { hints: { enabled: true, afterStalls: 0 } })).toBeNull();
    s = setSettings(s, { normSeconds: 150, hints: { enabled: true, afterStalls: 3 }, counters: { errors: true } })!;
    expect(s.settings).toEqual({ normSeconds: 150, hints: { enabled: true, afterStalls: 3 }, counters: { errors: true } });
    s = setSettings(s, { normSeconds: undefined, hints: undefined, counters: undefined })!;
    expect(s).not.toHaveProperty("settings");
  });

  it("смена предустановки сохраняет сцены и спрашивает подтверждение, когда скриншоты перестанут совпадать (Э4-19)", () => {
    const s = example();
    expect(presetChange(s, D, "monitor-full-hd")).toEqual({ from: { w: 1920, h: 1200 }, to: { w: 1920, h: 1080 }, scenes: 2 });
    expect(presetChange(emptyScenario({ title: "x", task: "y" }), D, "laptop")!.scenes).toBe(0);
    // Ноутбук HD+ is 1536 × 864 at 1,25: its screenshots are 1920 × 1080, as Full HD's.
    const fullHd = setDevicePreset(s, D, "monitor-full-hd")!;
    expect(presetChange(fullHd, D, "laptop-hd-plus")!.scenes).toBe(0);
    expect(presetChange(s, D, "custom")).toBeNull();
    const n = setDevicePreset(s, D, "laptop")!;
    expect(n.variants[0]).toMatchObject({ preset: "laptop", title: "Ноутбук", screen: { w: 1366, h: 768 }, dpr: 1 });
    expect(n.variants[0].scenes).toBe(s.variants[0].scenes);
    expect(setDevicePreset(s, D, "custom")).toBeNull();
    const titled = setDevicePreset(setDeviceProps(s, D, { title: "Рабочее место" })!, D, "laptop")!;
    expect(titled.variants[0].title).toBe("Рабочее место");
  });

  it("свойства устройства: стартовая сцена из его сцен, предел «от» не больше «до»", () => {
    const s = example();
    expect(setDeviceProps(s, D, { start: "nope" })).toBeNull();
    expect(setDeviceProps(s, D, { start: S2 })!.variants[0].start).toBe(S2);
    expect(setDeviceProps(s, D, { scale: { min: 1.6, max: 1.5 } })).toBeNull();
    expect(setDeviceProps(s, D, { title: " " })).toBeNull();
  });
});
