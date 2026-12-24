/**
 * @module features/sim-editor/__tests__/reactions-tab
 * @description Plan Э4, task 4: the «Реакции» tab (decisions Э4-3, Э4-4, Э4-6; cards 6.1–6.14). The tree lists every
 * event of a scene with «N из M» and muted rows «нет реакций»; a branch row is the condition and its reactions, «иначе»
 * of a zone opens with the refusal of the system; the panel lays out the branches with a condition, then «иначе»;
 * «Добавить реакцию» of an empty event writes one branch without a condition, «Добавить условие» a branch before
 * «иначе»; the texts of reactions and conditions; the first values of the kinds; the checks warn of reactions after
 * the end of a run.
 */
import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { loadScreenshots } from "../document/commands";
import { addBranch, reactionsOfEvent } from "../document/reactions";
import { sceneOf } from "../document/objects";
import { EMPTY_WHEN } from "../document/conditions";
import {
  atomKinds, branchRows, conditionText, delayError, effectLine, eventKey, eventOf, eventSelection, eventTitle, layoutOf,
  newAtom, newEffect, reactionsTree, sourceText,
} from "../reactions/reactions-model";
import { EventPanel } from "../reactions/event-panel";
import { eventRowMenu } from "../tree/row-menus";
import type { TreeItem } from "../tree/tree-model";
import type { MenuEntry } from "../window/menus";
import { hasIcon } from "../window/icons";

const D = "monitor-wuxga";
const S1 = "scene-1";
const S2 = "scene-2";

/** «Карточка документа» with three zones, Ctrl+S and three field places; «Регистрация завершена» after it. */
function example(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [
    { title: "Карточка документа", file: "/api/media/a1", w: 1920, h: 1200 },
    { title: "Регистрация завершена", file: "/api/media/a2", w: 1920, h: 1200 },
  ], {}).scenario;
  const [a, b] = s.variants[0].scenes;
  return {
    ...s,
    fields: [
      { id: "num", title: "рег. номер", kind: "text" },
      { id: "delivery", title: "Способ доставки", kind: "choice", options: [{ label: "Почта", value: "post" }, { label: "Курьер", value: "courier" }] },
      { id: "urgent", title: "Срочный", kind: "check" },
    ],
    operations: [{ id: "op-1", title: "Зарегистрировать документ" }],
    variants: [{
      ...s.variants[0],
      scenes: [
        {
          ...a,
          elements: [...(a.elements ?? []), { id: "save-error", media: a.elements![0].media, x: 10, y: 10, w: 100, h: 20, hidden: true }],
          zones: [
            {
              id: "save", title: "Сохранить и закрыть", x: 0, y: 0, w: 100, h: 40,
              branches: [{ when: { filled: ["num"] }, effects: [{ hide: "save-error" }, { goto: S2, delayMs: 300 }] }],
              otherwise: [{ show: "save-error" }],
            },
            { id: "cancel", title: "Отмена", x: 200, y: 0, w: 100, h: 40 },
            { id: "copy", title: "Копировать номер", x: 400, y: 0, w: 100, h: 40, copyText: "ВХ-1" },
          ],
          keys: [{ id: "ctrl-s", keys: "Ctrl+S", branches: [{ effects: [{ operation: "op-1" }] }] }],
          fields: [
            { field: "num", x: 422, y: 348, w: 480, h: 72, onCommit: { branches: [{ when: { valid: true }, effects: [{ hide: "save-error" }] }] } },
            { field: "delivery", x: 422, y: 448, w: 200, h: 40 },
            { field: "urgent", x: 422, y: 548, w: 32, h: 32, editable: false },
          ],
        },
        b,
      ],
    }],
  };
}

const thumb = () => undefined;
const scene1 = (s: Scenario) => sceneOf(s, D, S1)!;

describe("дерево вкладки «Реакции»", () => {
  it("все события сцены: вход, зоны, клавиши, поля с «N из M», без реакций — приглушённые", () => {
    const s = example();
    const [first, second] = reactionsTree(s, s.variants[0], thumb);
    expect(first.label).toBe("Карточка документа");
    expect(first.meta).toBe("3");
    expect(second.meta).toBeUndefined();
    const kids = first.children!;
    expect(kids[0]).toMatchObject({ label: "Вход на сцену", muted: true, meta: "нет реакций" });
    const groups = kids.slice(1).map((g) => [g.label, g.meta]);
    expect(groups).toEqual([["Зоны", "1 из 2"], ["Клавиши", "1 из 1"], ["Поля", "1 из 2"]]);
    // A zone that copies text has no reactions; a field place the participant does not edit has no event.
    const zones = kids[1].children!.map((c) => c.label);
    expect(zones).toEqual(["Клик «Сохранить и закрыть»", "Клик «Отмена»"]);
    expect(kids[3].children!.map((c) => c.label)).toEqual(["Ввод в «рег. номер»", "Выбор в «Способ доставки»"]);
  });

  it("строка ветки — условие и реакции; «иначе» зоны начинается с отказа системы", () => {
    const s = example();
    const save = reactionsTree(s, s.variants[0], thumb)[0].children![1].children![0];
    const rows = save.children!.map((c: TreeItem) => c.rx);
    expect(rows[0]).toEqual({
      mark: { icon: "split", tip: "Если" }, cond: "поля заполнены: 1",
      acts: ["скрыть save-error", "перейти: Регистрация завершена, через 0,3 с"],
    });
    expect(rows[1]).toEqual({ mark: { icon: "corner-down-right", tip: "Иначе" }, acts: ["отказ системы", "показать save-error"] });
    // The event row selects the event; «+» adds a branch; «…» has its menu.
    expect(save).toMatchObject({ sel: eventSelection(D, S1, { zone: "save" }), add: "case", menu: true });
    // A branch row leads to its branch (decision Э4-12); «иначе» — to the event.
    expect(save.children![0].sel).toEqual({ ...eventSelection(D, S1, { zone: "save" }), branch: 0 });
    expect(save.children![1].sel).toEqual(eventSelection(D, S1, { zone: "save" }));
  });

  it("ветка без условия — одна строка реакций", () => {
    const s = example();
    const sc = scene1(s);
    expect(branchRows(s, s.variants[0], sc, reactionsOfEvent(sc, { key: "ctrl-s" })!, true))
      .toEqual([{ acts: ["отметить операцию «Зарегистрировать документ»"] }]);
  });
});

describe("тексты и адреса событий", () => {
  it("ключ события туда и обратно", () => {
    for (const e of ["enter", { zone: "a:b" }, { key: "k" }, { field: "f" }] as const) expect(eventOf(eventKey(e))).toEqual(e);
  });

  it("названия событий и источники", () => {
    const s = example();
    const sc = scene1(s);
    expect(eventTitle(s, sc, { key: "ctrl-s" })).toBe("Ctrl+S");
    expect(eventTitle(s, sc, { field: "urgent" })).toBe("Отметка «Срочный»");
    expect(sourceText(s, sc, { zone: "save" })).toBe("Зона «Сохранить и закрыть»");
    expect(sourceText(s, sc, { key: "ctrl-s" })).toBe("Сочетание Ctrl+S");
    expect(sourceText(s, sc, { field: "num" })).toBe("Поле «рег. номер» на сцене");
    expect(sourceText(s, sc, "enter")).toBeNull();
  });

  it("условие: «и» сильнее «или», «не» у строки", () => {
    const s = example();
    const text = conditionText(s, scene1(s), {
      any: [{ all: [{ filled: ["num", "delivery"] }, { field: "delivery", is: "courier" }] }, { not: { visible: "save-error" } }],
    });
    expect(text).toBe("поля заполнены: 2 и Способ доставки = Курьер или не save-error виден");
    expect(conditionText(s, scene1(s), EMPTY_WHEN)).toBe("условие не задано");
  });

  it("реакции: значение выбора и флажка, провал с ошибкой", () => {
    const s = example();
    const v = s.variants[0];
    const sc = scene1(s);
    expect(effectLine(s, v, sc, { set: "delivery", value: "courier" })).toBe("вписать: Способ доставки = Курьер");
    expect(effectLine(s, v, sc, { set: "urgent", value: false })).toBe("вписать: Срочный = нет");
    expect(effectLine(s, v, sc, { fail: { error: "Отменил карточку" }, delayMs: 1500 })).toBe("провал: Отменил карточку, через 1,5 с");
    expect(effectLine(s, v, sc, { toggle: "zone:cancel" })).toBe("переключить зона «Отмена»");
  });

  it("задержка — целое число от 0 до 60 000", () => {
    expect(delayError("")).toBeNull();
    expect(delayError("300")).toBeNull();
    expect(delayError("60001")).toBe("Целое число от 0 до 60 000");
    expect(delayError("0,3")).toBe("Целое число от 0 до 60 000");
  });
});

describe("виды условий и реакций", () => {
  it("условия ввода — только у события ввода; вид из документа остаётся в списке", () => {
    expect(atomKinds(false).map((k) => k.title)).toEqual(["Поля заполнены", "Значение поля", "Элемент виден"]);
    expect(atomKinds(true).map((k) => k.title).slice(0, 4)).toEqual(["Значение верное", "Значение неверное", "Совпадает с правилом", "Поле пустое"]);
    expect(atomKinds(false, "hidden").map((k) => k.title)).toContain("Элемент скрыт");
  });

  it("значки видов условий и строк ветки есть в наборе окна", () => {
    const names = [...atomKinds(true, "empty"), ...atomKinds(false, "hidden"), ...atomKinds(false, "operation")].map((k) => k.icon);
    for (const n of [...names, "split", "corner-down-right", "grip-vertical", "zap", "mouse-pointer-click", "keyboard"]) expect(hasIcon(n), n).toBe(true);
  });

  it("первые значения: поле события, вариант выбора, объект сцены", () => {
    const s = example();
    const sc = scene1(s);
    expect(newAtom(s, sc, "field", "delivery")).toEqual({ field: "delivery", is: "post" });
    expect(newAtom(s, sc, "field")).toEqual({ field: "num", check: { answerKind: "text", join: "any", rules: [] } });
    expect(newAtom(s, sc, "visible")).toEqual({ visible: "save-error" });
    expect(newEffect(s, s.variants[0], sc, "goto")).toEqual({ goto: S2 });
    expect(newEffect(s, s.variants[0], sc, "set", 200)).toEqual({ set: "num", value: "", delayMs: 200 });
  });
});

describe("раскладка панели события", () => {
  it("ветки с условием — «Если», без условия — «иначе»", () => {
    expect(layoutOf({ branches: [{ when: { valid: true }, effects: [] }, { effects: [{ finish: {} }] }] }))
      .toEqual({ cases: [0], tail: 1, otherwise: true });
    expect(layoutOf({ branches: [{ effects: [{ finish: {} }] }] })).toEqual({ cases: [], tail: 0, otherwise: false });
    expect(layoutOf({})).toEqual({ cases: [], tail: null, otherwise: false });
  });

  it("ветка без условия — одна и последней", () => {
    const s = example();
    const addr = { device: D, scene: S1, event: { key: "ctrl-s" } } as const;
    expect(addBranch(s, addr, { effects: [] })).toBeNull();
    const r = addBranch(s, addr, { when: EMPTY_WHEN, effects: [] })!;
    expect(r.index).toBe(0);
    expect(reactionsOfEvent(scene1(r.scenario), addr.event)!.branches!.map((b) => b.when)).toEqual([EMPTY_WHEN, undefined]);
  });

  it("меню события: добавить реакцию только пустому, убрать все — только с реакциями", () => {
    const flags = (w: boolean, src: boolean) => eventRowMenu(w, src).filter((e): e is MenuEntry => e.kind === "item").map((e) => [e.label, !!e.disabled]);
    expect(flags(false, false)).toEqual([["Добавить реакцию", false], ["Добавить условие", false], ["Перейти к источнику", true], ["Убрать все реакции", true]]);
    expect(flags(true, true)).toEqual([["Добавить реакцию", true], ["Добавить условие", false], ["Перейти к источнику", false], ["Убрать все реакции", false]]);
    // A disabled item says why (card 6.15).
    expect(eventRowMenu(true, true)[0]).toMatchObject({ disabled: "У события уже есть реакции: добавляйте их в ветку" });
  });
});

/** The panel over a scenario it edits, as the window does. */
function Harness(p: { start: Scenario; event: string; branch?: number; onDoc?: (s: Scenario) => void }) {
  const [doc, setDoc] = useState(p.start);
  const sc = sceneOf(doc, D, S1)!;
  return (
    <EventPanel
      scenario={doc}
      variant={doc.variants[0]}
      scene={sc}
      sel={{ kind: "event", device: D, scene: S1, event: p.event, ...(p.branch !== undefined ? { branch: p.branch } : {}) }}
      apply={(_label, run) => { const next = run(doc); if (next) { setDoc(next); p.onDoc?.(next); } }}
      onGoSource={() => undefined}
    />
  );
}

describe("панель события", () => {
  it("пустое событие: «Добавить реакцию» пишет ветку без условия и открывает окошко реакции", () => {
    let last: Scenario | null = null;
    render(<Harness start={example()} event="zone:cancel" onDoc={(s) => { last = s; }} />);
    fireEvent.click(screen.getByRole("button", { name: "Добавить реакцию" }));
    expect(reactionsOfEvent(scene1(last!), { zone: "cancel" })).toEqual({ branches: [{ effects: [{ goto: S2 }] }] });
    expect(screen.getByRole("dialog", { name: "Реакция" })).toBeTruthy();
    expect(screen.getByText("перейти: Регистрация завершена")).toBeTruthy();
  });

  it("зона с условием: «Если», «иначе» с отказом системы, «Добавить условие» — ветка перед «иначе»", () => {
    let last: Scenario | null = null;
    render(<Harness start={example()} event="zone:save" onDoc={(s) => { last = s; }} />);
    expect(screen.getByText("Если")).toBeTruthy();
    expect(screen.getByText("иначе")).toBeTruthy();
    expect(screen.getByText("отказ системы")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Добавить условие" }));
    const r = reactionsOfEvent(scene1(last!), { zone: "save" })!;
    expect(r.branches!.map((b) => b.when)).toEqual([{ filled: ["num"] }, EMPTY_WHEN]);
    expect(r.otherwise).toEqual([{ show: "save-error" }]);
    expect(screen.getAllByText("Если")).toHaveLength(2);
  });

  it("убрать реакцию и условие", () => {
    let last: Scenario | null = null;
    render(<Harness start={example()} event="zone:save" onDoc={(s) => { last = s; }} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Убрать реакцию" })[0]);
    expect(reactionsOfEvent(scene1(last!), { zone: "save" })!.branches![0].effects).toEqual([{ goto: S2, delayMs: 300 }]);
    fireEvent.click(screen.getByRole("button", { name: "Убрать условие" }));
    // «Иначе» goes with the last branch.
    expect(reactionsOfEvent(scene1(last!), { zone: "save" })).toEqual({});
  });

  it("ветка, названная выделением, подсвечена на миг", () => {
    vi.useFakeTimers();
    try {
      const { container } = render(<Harness start={example()} event="zone:save" branch={0} />);
      const lit = container.querySelector(".tb-simed-sw__case.is-lit");
      expect(lit?.getAttribute("data-branch")).toBe("1");
      act(() => { vi.advanceTimersByTime(2000); });
      expect(container.querySelector(".is-lit")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("событие ввода: условия по значению в «Что проверяем»", () => {
    render(<Harness start={example()} event="field:num" />);
    const head = screen.getByText("Источник").closest(".ou-formfield")!;
    expect(within(head as HTMLElement).getByText("Поле «рег. номер» на сцене")).toBeTruthy();
    expect(screen.getAllByLabelText("Что проверяем")[0].textContent).toContain("Значение верное");
  });
});

describe("проверки сценария", () => {
  it("реакции после «Завершить прогон» не выполнятся — предупреждение", () => {
    const s = example();
    const sc = scene1(s);
    const next: Scenario = {
      ...s,
      variants: [{ ...s.variants[0], scenes: s.variants[0].scenes.map((x) => (x.id === sc.id ? { ...x, onEnter: { branches: [{ effects: [{ finish: {} }, { goto: S2 }] }] } } : x)) }],
    };
    const res = validateScenario(next, { mode: "stored" }); expect(res.warnings.some((w) => w.includes("не выполнятся"))).toBe(true);
  });
});
