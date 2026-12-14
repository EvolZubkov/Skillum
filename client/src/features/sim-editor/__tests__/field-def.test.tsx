/**
 * @module features/sim-editor/__tests__/field-def
 * @description Plan Э4, task 2: the description of a field in the inspector (cards 5.1–5.3) — its sections by kind,
 * «Неверный ввод — сбой» unavailable without a correct value, the options of a choice; who reads the correct value
 * (decision 99); the texts of the dialog of card 5.9; typing the rules as one edit and the kind change with its stash
 * (decision 95) in the window state.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { editorReducer, initEditorState } from "../document/editor-state";
import { deleteField, fieldOf, setFieldProps } from "../document/fields";
import { referencesTo } from "../document/references";
import { FieldDefPanel } from "../inspector/field-def-panel";
import { readersText, referenceLines, referencesLead } from "../inspector/field-facts";
import { fieldNewDesc } from "../inspector/field-new-dialog";

const D = "monitor-wuxga";

/** The example of cards 5.1–5.3 and 5.9. */
function example(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [{ title: "Карточка документа", file: "/f/1", w: 1920, h: 1200 }], {}).scenario;
  const scene = s.variants[0].scenes[0];
  return {
    ...s,
    fields: [
      { id: "num", title: "рег. номер", kind: "text", correct: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "wildcard", value: "ВХ-1183" }] }, inputFault: true },
      {
        id: "delivery", title: "Способ доставки", kind: "choice", initial: "post", correct: "digital",
        options: [{ label: "Почта", value: "post" }, { label: "Курьер", value: "courier" }, { label: "Электронно", value: "digital" }],
      },
      { id: "urgent", title: "Срочный", kind: "check", initial: false },
    ],
    goal: { checks: [{ when: { field: "num", check: { answerKind: "text", join: "any", rules: [] } } }] },
    variants: [{
      ...s.variants[0],
      scenes: [{
        ...scene,
        elements: [...(scene.elements ?? []), { id: "courier-note", media: scene.elements![0].media, x: 0, y: 0 }],
        fields: [{
          field: "delivery", view: "options",
          options: [
            { value: "post", mark: [0, 0, 10, 10], hit: [0, 0, 50, 10] },
            { value: "courier", mark: [0, 20, 10, 10], hit: [0, 20, 50, 10] },
            { value: "digital", mark: [0, 40, 10, 10], hit: [0, 40, 50, 10] },
          ],
          onCommit: { branches: [{ when: { field: "delivery", is: "courier" }, effects: [{ show: "courier-note" }] }] },
        }],
      }],
      routes: [{ id: "r1", title: "Кнопка «+ Создать»", rating: 1, milestones: [{ id: "m1", on: { field: "num" } }] }],
    }],
  };
}

const panel = (s: Scenario, id: string, over: Partial<Parameters<typeof FieldDefPanel>[0]> = {}) => render(
  <FieldDefPanel scenario={s} field={fieldOf(s, id)!} apply={vi.fn()} onKind={vi.fn()} onFieldId={() => null} onRemoveOption={vi.fn()} {...over} />,
);

describe("описание поля по видам (5.1–5.3)", () => {
  it("текст: разделы и подписи эскиза по порядку", () => {
    const { container } = panel(example(), "num");
    const labels = [...container.querySelectorAll(".ou-formfield__lbl, .ou-acc__title, .ou-switch-field__label")].map((x) => x.textContent?.trim());
    const order = ["Название", "Идентификатор", "Вид поля", "Верное значение", "Неверный ввод — сбой", "Начальное значение", "Маска ввода", "Проба маски", "Разрешить вставку", "Подсказка к полю"];
    expect(labels.filter((l) => order.includes(l ?? ""))).toEqual(order);
    expect(screen.getByText("Правила и места прежнего вида сохраняются до конца сеанса: вернёте прежний вид — вернутся и они")).toBeTruthy();
  });

  it("«Неверный ввод — сбой» без верного значения недоступен: «Нужно верное значение»", () => {
    panel(example(), "urgent");
    const sw = screen.getByRole("checkbox", { name: /Неверный ввод — сбой/ }) as HTMLInputElement;
    expect(sw.disabled).toBe(true);
    expect(screen.getByText("Нужно верное значение")).toBeTruthy();
  });

  it("флажок: начальное «да / нет», верное «да / нет / не задано»", () => {
    panel(example(), "urgent");
    expect(screen.getByRole("group", { name: "Начальное значение" }).textContent).toBe("данет");
    expect(screen.getByRole("group", { name: "Верное значение" }).textContent).toBe("данетне задано");
  });

  it("выбор: варианты, «Убрать вариант» и «Добавить вариант»", () => {
    const apply = vi.fn();
    const onRemoveOption = vi.fn();
    panel(example(), "delivery", { apply, onRemoveOption });
    expect(screen.getAllByRole("textbox", { name: "Вариант" }).map((x) => (x as HTMLInputElement).value)).toEqual(["Почта", "Курьер", "Электронно"]);
    fireEvent.click(screen.getAllByRole("button", { name: "Убрать вариант" })[1]);
    expect(onRemoveOption).toHaveBeenCalledWith("courier");
    fireEvent.click(screen.getByRole("button", { name: /Добавить вариант/ }));
    expect(apply.mock.calls[0][0]).toBe("Добавить вариант");
    expect(fieldOf(apply.mock.calls[0][1](example()), "delivery")!.options).toHaveLength(4);
  });
});

describe("кто читает верное значение (решение 99)", () => {
  it("читатели по видам, «никто не читает», «не задано»", () => {
    const s = example();
    expect(readersText(s, fieldOf(s, "num")!)).toBe("Читают: проверка цели «рег. номер»; вехи маршрута «Кнопка «+ Создать»»");
    expect(readersText(s, fieldOf(s, "delivery")!)).toBe("Никто не читает: поля нет в цели, вех и веток «Значение верное / неверное» на нём нет. Значение можно не задавать");
    expect(readersText(s, fieldOf(s, "urgent")!)).toBe("Не задано — поле никогда не бывает неверным. Никто не читает: поля нет в цели, вех и веток на нём нет");
    const unset = setFieldProps(s, "num", { correct: undefined })!;
    expect(readersText(unset, fieldOf(unset, "num")!)).toMatch(/^Не задано — .* — пока значение не задано, это ошибки проверок$/);
  });
});

describe("диалог удаления варианта (5.9)", () => {
  it("тексты эскиза", () => {
    const s = example();
    const refs = referencesTo(s, { kind: "option", field: "delivery", value: "courier" });
    expect(referencesLead("вариант", refs.length)).toBe("На вариант ссылаются 2 объекта сценария. После удаления ссылки очистятся. Действие отменяется Ctrl+Z.");
    expect(referenceLines(s, refs)).toEqual([
      { title: "Место поля на сцене «Карточка документа»", desc: "Рамки отметки и зоны нажатия варианта удалятся" },
      {
        title: "Ветка «Курьер» события «Выбор в „Способ доставки“»",
        desc: "Условие очистится — ветка без условия станет ошибкой проверок; реакция «Показать courier-note» останется",
      },
    ]);
    expect(referencesLead("операцию", 1)).toBe("На операцию ссылается 1 объект сценария. После удаления ссылки уберутся. Действие отменяется Ctrl+Z.");
    expect(referencesLead("вариант", 5)).toMatch(/^На вариант ссылаются 5 объектов/);
  });

  it("«Новое поле» из дерева и с холста", () => {
    expect(fieldNewDesc("Карточка документа")).toBe("Поле станет общим для сценария и встанет в нарисованную рамку на сцене «Карточка документа»");
    expect(fieldNewDesc()).toMatch(/^Поле станет общим для сценария\./);
  });
});

describe("удаление поля сценария (5.12)", () => {
  /** The example with the field «рег. номер» placed and referred to by a key binding and a goal check. */
  function withNum(): Scenario {
    const s = example();
    const sc = s.variants[0].scenes[0];
    sc.fields = [
      ...(sc.fields ?? []),
      { field: "num", x: 0, y: 100, w: 300, h: 40, onCommit: { branches: [{ when: { valid: true }, effects: [{ hide: "courier-note" }] }] } },
    ];
    sc.keys = [{
      id: "ctrl-s", keys: "Ctrl+S",
      branches: [
        { when: { all: [{ filled: ["num", "delivery"] }, { not: { field: "urgent", is: true } }] }, effects: [{ goto: sc.id }] },
        { when: { field: "num", check: { answerKind: "text", join: "any", rules: [] } }, effects: [{ set: "num", value: "1" }, { show: "field:num" }, { finish: {} }] },
      ],
    }];
    return s;
  }

  it("место, строка условия и условие цели — в диалоге словами эскиза", () => {
    const s = withNum();
    const refs = referencesTo(s, { kind: "field", field: "num" });
    expect(referencesLead("поле", refs.length)).toBe("На поле ссылаются 4 объекта сценария. После удаления ссылки уберутся. Действие отменяется Ctrl+Z.");
    const lines = referenceLines(s, refs, "field");
    expect(lines[0]).toEqual({ title: "Место поля на сцене «Карточка документа»", desc: "Место уберётся со сцены" });
    expect(lines[1].desc).toBe("Строка условия с полем уберётся; ветка и её реакции останутся");
    expect(lines[2].desc).toMatch(/^Условие с полем уберётся — ветка без условий станет ошибкой проверок; Реакции .+ уберутся; реакция «Завершить прогон» останется$/);
    expect(lines[3].desc).toBe("Условие с полем уберётся — проверка без условий станет ошибкой проверок");
  });

  it("одна правка: описание, места, ссылки; «Поля заполнены» теряет только это поле", () => {
    const next = deleteField(withNum(), "num")!;
    expect(next.fields!.map((f) => f.id)).toEqual(["delivery", "urgent"]);
    const sc = next.variants[0].scenes[0];
    expect(sc.fields!.map((p) => p.field)).toEqual(["delivery"]);
    const [first, second] = sc.keys![0].branches!;
    expect(first.when).toEqual({ all: [{ filled: ["delivery"] }, { not: { field: "urgent", is: true } }] });
    expect(second).toEqual({ when: { all: [] }, effects: [{ finish: {} }] });
    expect(next.goal!.checks[0].when).toEqual({ all: [] });
    expect(deleteField(next, "num")).toBeNull();
  });
});

describe("состояние окна: правка правил и смена вида", () => {
  it("набор правил подряд — одна правка; другая правка начинает новую", () => {
    let st = initEditorState(example());
    const rules = (v: string) => (s: Scenario) => setFieldProps(s, "num", { correct: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "wildcard", value: v }] } });
    st = editorReducer(st, { type: "apply", label: "Изменить верное значение", run: rules("В"), merge: "rules:num" });
    st = editorReducer(st, { type: "apply", label: "Изменить верное значение", run: rules("ВХ"), merge: "rules:num" });
    expect(st.history.past).toHaveLength(1);
    st = editorReducer(st, { type: "select", where: { kind: "field", field: "num" } });
    st = editorReducer(st, { type: "apply", label: "Изменить верное значение", run: rules("ВХ-"), merge: "rules:num" });
    expect(st.history.past).toHaveLength(2);
    st = editorReducer(st, { type: "undo" });
    st = editorReducer(st, { type: "undo" });
    expect(st.history.present).toEqual(example());
  });

  it("смена вида — одна правка, прежний вид возвращается из запаса сеанса", () => {
    let st = initEditorState(example());
    st = editorReducer(st, { type: "fieldKind", field: "delivery", kind: "text" });
    expect(fieldOf(st.history.present, "delivery")!.kind).toBe("text");
    st = editorReducer(st, { type: "fieldKind", field: "delivery", kind: "choice" });
    expect(st.history.present).toEqual(example());
    expect(st.history.past.map((e) => e.label)).toEqual(["Изменить вид поля", "Изменить вид поля"]);
  });
});
