/**
 * @module features/sim-editor/__tests__/field-places
 * @description Plan Э4, task 3: the places of fields on a scene (decision Э4-7; cards 3.15, 5.4–5.8, 5.10). A frame
 * drawn by the tool «Место поля» goes to the field pick, where a field already on the scene is «уже на сцене»; a new
 * field and its place are one edit; the parts of a check box and of every option are laid out in the frame and
 * aligned; a copy of a place is refused on a scene that has the field; the canvas hits the options; the menu of a place
 * row; the place panel.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario, Scene } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { editorReducer, initEditorState } from "../document/editor-state";
import {
  addFieldPlace, addFieldWithPlace, addOption, alignMark, changeFieldKind, distributeRows, setChoiceView, setListImage,
  setPlaceField, setPlacePart,
} from "../document/fields";
import { copyObjects, deleteObjects, fieldsAlreadyOn, moveObjects, objectsInFrame, pasteObjects, sceneOf, setHidden } from "../document/objects";
import { alignedMark, layoutIn, placeFrame } from "../document/place-geometry";
import { boxesIntersect } from "../canvas/geometry";
import { editedParts, hitAt, statusLine, type CanvasSelection } from "../canvas/gesture";
import { fieldPickMenu, fieldPlaceMenu, objectMenu, ONCE_TIP, placeRefusalText } from "../canvas/menus";
import { SceneCanvas, canvasSelection, selectionOf } from "../canvas/scene-canvas";
import { FieldPlacePanel, correctText } from "../inspector/field-place-panel";
import { buildTree, type TreeItem } from "../tree/tree-model";
import type { MenuDividerEntry, MenuEntry } from "../window/menus";

const D = "monitor-wuxga";
const S1 = "scene-1";
const S2 = "scene-2";

/** Two scenes; «рег. номер» stands on the first, «Способ доставки» with three options and «Срочный» too. */
function example(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [
    { title: "Карточка документа", file: "/f/1", w: 1920, h: 1200 },
    { title: "Подтверждение", file: "/f/2", w: 1920, h: 1200 },
  ], {}).scenario;
  const [a, b] = s.variants[0].scenes;
  return {
    ...s,
    media: [...s.media, { id: "img-list", title: "doctype-list", file: "/f/l", w: 448, h: 120 }],
    fields: [
      { id: "num", title: "рег. номер", kind: "text", mask: "ВХ-0000" },
      {
        id: "delivery", title: "Способ доставки", kind: "choice", initial: "post",
        options: [{ label: "Почта", value: "post" }, { label: "Электронно", value: "digital" }, { label: "Курьер", value: "courier" }],
      },
      { id: "urgent", title: "Срочный", kind: "check" },
      { id: "topic", title: "тема", kind: "text" },
    ],
    variants: [{
      ...s.variants[0],
      scenes: [
        {
          ...a,
          fields: [
            { field: "num", x: 422, y: 348, w: 480, h: 72 },
            {
              field: "delivery",
              options: [
                { value: "post", mark: [422, 800, 28, 28], hit: [422, 800, 344, 28] },
                { value: "digital", mark: [422, 848, 28, 28], hit: [422, 848, 344, 28] },
                { value: "courier", mark: [422, 896, 28, 28], hit: [422, 896, 344, 28] },
              ],
            },
            { field: "urgent", mark: [422, 960, 28, 28], hit: [422, 960, 200, 28] },
          ],
        },
        b,
      ],
    }],
  };
}
const scene = (s: Scenario, id = S1): Scene => sceneOf(s, D, id)!;
const place = (s: Scenario, field: string, id = S1) => scene(s, id).fields!.find((p) => p.field === field)!;
const labels = (e: (MenuEntry | MenuDividerEntry)[]) => e.map((x) => (x.kind === "divider" ? "—" : x.label));
const find = (e: (MenuEntry | MenuDividerEntry)[], label: string) => e.find((x): x is MenuEntry => x.kind === "item" && x.label === label)!;

describe("выбор поля для нарисованной рамки (карточка 5.8)", () => {
  it("рамка инструментом «Место поля» уходит в выбор поля, а не в документ", () => {
    const rect = { x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 625, width: 1000, height: 625, toJSON: () => ({}) };
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect as DOMRect);
    const capture = { setPointerCapture: () => {}, hasPointerCapture: () => false, releasePointerCapture: () => {} };
    Object.assign(HTMLElement.prototype, capture);
    const onFieldFrame = vi.fn();
    const dispatch = vi.fn();
    const s = example();
    render(
      <SceneCanvas
        shown={s} present={s} device={D} sceneId={S2} selection={{ objects: [], single: null }} vertex={null}
        tool="field" showZones dispatch={dispatch} onToolDone={() => {}} onScale={() => {}} onContextMenu={() => {}}
        onRemoveVertex={() => {}} onFieldFrame={onFieldFrame}
      />,
    );
    const stage = screen.getByLabelText("Холст сцены «Подтверждение»");
    fireEvent.pointerDown(stage, { button: 0, clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(stage, { clientX: 300, clientY: 150, pointerId: 1 });
    fireEvent.pointerUp(stage, { clientX: 300, clientY: 150, pointerId: 1 });
    spy.mockRestore();
    expect(onFieldFrame).toHaveBeenCalledTimes(1);
    const frame = onFieldFrame.mock.calls[0][0];
    expect(frame.w).toBeGreaterThan(0);
    expect(frame.h).toBeGreaterThan(0);
    expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "apply" }));
  });

  it("поле, которое уже стоит на сцене, недоступно с пометкой «уже на сцене»; ниже — «Новое поле ▸»", () => {
    const menu = fieldPickMenu([
      { id: "num", title: "рег. номер", placed: false },
      { id: "delivery", title: "Способ доставки", placed: true },
    ]);
    expect(labels(menu)).toEqual(["рег. номер", "Способ доставки", "—", "Новое поле"]);
    expect(find(menu, "Способ доставки")).toMatchObject({ disabled: true, meta: "уже на сцене", arg: "delivery" });
    expect(find(menu, "рег. номер").disabled).toBe(false);
    expect(labels(find(menu, "Новое поле").children!)).toEqual(["Текст", "Флажок", "Выбор"]);
    expect(addFieldPlace(example(), D, S1, "num", { x: 0, y: 0, w: 100, h: 30 })).toBeNull();
  });

  it("новое поле с местом — одна правка: одна отмена убирает и поле, и место", () => {
    const s = example();
    const r = addFieldWithPlace(s, { title: "дата регистрации", kind: "text", fill: "keyboard" }, D, S2, { x: 10, y: 20, w: 300, h: 40 })!;
    expect(place(r.scenario, r.id, S2)).toEqual({ field: r.id, x: 10, y: 20, w: 300, h: 40 });
    let st = initEditorState(s);
    st = editorReducer(st, { type: "apply", label: "Добавить поле", run: () => r.scenario });
    expect(st.history.past).toHaveLength(1);
    st = editorReducer(st, { type: "undo" });
    expect(st.history.present).toEqual(s);
  });

  it("строка над рамкой называет её размер", () => {
    expect(statusLine({ kind: "fieldFrame", w: 480, h: 72 })).toBe("Место поля · 480 × 72");
  });
});

describe("части места по виду поля", () => {
  it("флажок — отметка слева в рамке и рамка как зона нажатия; выбор — строка на вариант", () => {
    expect(layoutIn({ id: "c", kind: "check" }, { x: 10, y: 10, w: 200, h: 28 })).toEqual({ mark: [10, 10, 28, 28], hit: [10, 10, 200, 28] });
    const choice = layoutIn({ id: "c", kind: "choice", options: [{ label: "А", value: "a" }, { label: "Б", value: "b" }] }, { x: 0, y: 0, w: 300, h: 80 });
    expect(choice).toEqual({ options: [
      { value: "a", mark: [0, 4, 32, 32], hit: [0, 0, 300, 40] },
      { value: "b", mark: [0, 44, 32, 32], hit: [0, 40, 300, 40] },
    ] });
    expect(layoutIn({ id: "c", kind: "choice", options: [] }, { x: 1, y: 2, w: 3, h: 4 })).toEqual({ x: 1, y: 2, w: 3, h: 4 });
  });

  it("смена вида поля раскладывает части в прежней рамке", () => {
    const r = changeFieldKind(example(), "num", "check", {})!;
    expect(place(r.scenario, "num")).toEqual({ field: "num", mark: [422, 368, 32, 32], hit: [422, 348, 480, 72] });
    const back = changeFieldKind(r.scenario, "num", "text", r.stash)!;
    expect(place(back.scenario, "num")).toEqual({ field: "num", x: 422, y: 348, w: 480, h: 72 });
  });

  it("«Выровнять отметку по зоне нажатия» — к краю или к середине по одной оси", () => {
    expect(alignedMark([10, 10, 20, 20], [0, 0, 100, 40], "right")).toEqual([80, 10, 20, 20]);
    expect(alignedMark([10, 10, 20, 20], [0, 0, 100, 40], "vcenter")).toEqual([10, 10, 20, 20]);
    expect(alignedMark([10, 3, 20, 20], [0, 0, 100, 40], "bottom")).toEqual([10, 20, 20, 20]);
    const s = alignMark(example(), D, S1, "urgent", undefined, "right")!;
    expect(place(s, "urgent").mark).toEqual([594, 960, 28, 28]);
    expect(alignMark(s, D, S1, "urgent", undefined, "right")).toBeNull();
    const c = alignMark(example(), D, S1, "delivery", "digital", "hcenter")!;
    expect(place(c, "delivery").options![1].mark).toEqual([580, 848, 28, 28]);
  });

  it("маркеры правят отметку и зону нажатия текущего варианта", () => {
    const s = setPlacePart(example(), D, S1, "delivery", { which: "hit", option: "courier" }, { x: 420, y: 894, w: 300, h: 32 })!;
    expect(place(s, "delivery").options![2].hit).toEqual([420, 894, 300, 32]);
    expect(editedParts(place(s, "delivery"), "courier")).toEqual([{ which: "mark", option: "courier" }, { which: "hit", option: "courier" }]);
    expect(editedParts(place(s, "delivery"), null)).toEqual([{ which: "mark", option: "post" }, { which: "hit", option: "post" }]);
  });

  it("вид «Список»: закрытое поле высотой в строку первого варианта, изображение под ним, строки по высоте", () => {
    let s = setChoiceView(example(), D, S1, "delivery", "list")!;
    expect(place(s, "delivery")).toEqual({ field: "delivery", view: "list", x: 422, y: 800, w: 344, h: 28 });
    s = setListImage(s, D, S1, "delivery", "img-list")!;
    expect(place(s, "delivery").list).toEqual({
      media: "img-list", x: 422, y: 828, w: 448, h: 120,
      rows: [
        { value: "post", x: 422, y: 828, w: 448, h: 40 },
        { value: "digital", x: 422, y: 868, w: 448, h: 40 },
        { value: "courier", x: 422, y: 908, w: 448, h: 40 },
      ],
    });
    expect(distributeRows(s, D, S1, "delivery")).toBeNull();
    const back = setChoiceView(s, D, S1, "delivery", "options")!;
    expect(place(back, "delivery").options).toHaveLength(3);
  });

  it("другое поле в том же месте: части раскладываются заново, поле со сцены — отказ", () => {
    const s = setPlaceField(example(), D, S1, "num", "topic")!;
    expect(place(s, "topic")).toEqual({ field: "topic", x: 422, y: 348, w: 480, h: 72 });
    expect(setPlaceField(example(), D, S1, "num", "urgent")).toBeNull();
  });

  it("новый вариант встаёт рамками под последним", () => {
    const r = addOption(example(), "delivery")!;
    expect(place(r.scenario, "delivery").options!.at(-1)).toEqual({ value: r.value, mark: [422, 944, 28, 28], hit: [422, 944, 344, 28] });
  });
});

describe("место поля как объект сцены", () => {
  it("перенос двигает все части места", () => {
    const s = moveObjects(example(), D, S1, [{ kind: "field", id: "delivery" }, { kind: "field", id: "num" }], 10, -5)!;
    expect(place(s, "delivery").options![0]).toEqual({ value: "post", mark: [432, 795, 28, 28], hit: [432, 795, 344, 28] });
    expect(place(s, "num")).toMatchObject({ x: 432, y: 343 });
  });

  it("вставка копии места на ту же сцену отказывает, на другую — проходит", () => {
    const s = example();
    const clip = copyObjects(scene(s), [{ kind: "field", id: "num" }])!;
    expect(fieldsAlreadyOn(s, D, S1, clip)).toEqual(["num"]);
    expect(pasteObjects(s, D, S1, clip)).toBeNull();
    const r = pasteObjects(s, D, S2, clip)!;
    expect(r.created).toEqual([{ kind: "field", id: "num" }]);
    expect(place(r.scenario, "num", S2)).toEqual({ field: "num", x: 432, y: 358, w: 480, h: 72 });
    expect(placeRefusalText(["рег. номер"])).toBe("Поле «рег. номер» уже стоит на этой сцене: поле стоит на сцене не больше одного раза");
  });

  it("удаление места оставляет поле сценария; «Скрыто» ставится на место", () => {
    const s = deleteObjects(example(), D, S1, [{ kind: "field", id: "num" }])!;
    expect(scene(s).fields!.map((p) => p.field)).toEqual(["delivery", "urgent"]);
    expect(s.fields!.some((f) => f.id === "num")).toBe(true);
    expect(place(setHidden(example(), D, S1, [{ kind: "field", id: "num" }], true)!, "num").hidden).toBe(true);
  });

  it("клик по варианту выделяет место и называет вариант; маркеры текущего варианта ловятся", () => {
    const s = example();
    const none: CanvasSelection = { objects: [], single: null };
    expect(hitAt(s, scene(s), [600, 860], 4, none)).toEqual({ kind: "object", ref: { kind: "field", id: "delivery" }, option: "digital" });
    expect(hitAt(s, scene(s), [500, 380], 4, none)).toEqual({ kind: "object", ref: { kind: "field", id: "num" } });
    expect(hitAt(s, scene(s), [500, 380], 4, none, false)).toEqual({ kind: "empty" });
    const sel: CanvasSelection = { objects: [{ kind: "field", id: "delivery" }], single: { kind: "field", id: "delivery" }, option: "courier" };
    expect(hitAt(s, scene(s), [766, 924], 4, sel)).toMatchObject({ kind: "part", field: "delivery", part: { which: "hit", option: "courier" }, handle: "se" });
    expect(placeFrame(place(s, "delivery"))).toEqual({ x: 422, y: 800, w: 344, h: 124 });
    expect(objectsInFrame(s, scene(s), { x: 400, y: 950, w: 100, h: 100 }, boxesIntersect)).toEqual([{ kind: "field", id: "urgent" }]);
  });

  it("выделение окна и холста знает место поля", () => {
    expect(selectionOf(D, S1, { kind: "field", id: "num" })).toEqual({ kind: "fieldPlace", device: D, scene: S1, field: "num" });
    expect(canvasSelection([{ kind: "fieldPlace", device: D, scene: S1, field: "num" }], D, S1).single).toEqual({ kind: "field", id: "num" });
  });
});

describe("меню и дерево", () => {
  it("меню строки места поля (карточка 3.15)", () => {
    const s = example();
    const menu = fieldPlaceMenu(scene(s), "num", { canPaste: true });
    expect(labels(menu)).toEqual([
      "Вырезать", "Копировать", "Вставить", "Дублировать", "—", "Скрыто", "Привязать к элементу", "—",
      "Реакции на ввод…", "Открыть поле сценария", "—", "Убрать со сцены",
    ]);
    expect(find(menu, "Дублировать").disabled).toBe(ONCE_TIP);
    expect(objectMenu(scene(s), [{ kind: "field", id: "num" }], { canPaste: true })).toEqual(menu);
  });

  it("в дереве сцены — «Поля» с местами, их значками и глазом", () => {
    const s = setHidden(example(), D, S1, [{ kind: "field", id: "urgent" }], true)!;
    const flat = (xs: TreeItem[]): TreeItem[] => xs.flatMap((x) => [x, ...flat(x.children ?? [])]);
    const rows = flat([buildTree(s)]);
    const fields = rows.find((r) => r.label === "Поля" && r.sel.kind === "scene")!;
    expect(fields.meta).toBe("3");
    expect(fields.children!.map((r) => [r.label, r.icon, r.hidden, r.editable === true])).toEqual([
      ["рег. номер", "text-cursor-input", false, true],
      ["Способ доставки", "circle-dot", false, true],
      ["Срочный", "square-check", true, true],
    ]);
  });
});

describe("свойства места поля (карточки 5.4–5.6)", () => {
  beforeEach(() => { vi.useRealTimers(); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("текст: основное, реакции, что влияет и раздел поля, общий для всех сцен", () => {
    const s = example();
    const v = s.variants[0];
    render(<FieldPlacePanel scenario={s} variant={v} scene={scene(s)} place={place(s, "num")} option={null} onOption={() => {}} apply={() => {}} onSelect={() => {}} onPickListImage={() => {}} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent).filter((t) => /Основное|Реакции|влияет|Поле «/.test(t ?? ""))).toEqual([
      "Основное", "Реакции", "Что на него влияет", "Поле «рег. номер»Общее для всех сцен: 1",
    ]);
    expect(screen.getByText("Меняет поле на всех сценах, где оно стоит")).toBeTruthy();
    expect(screen.getByText("не задано")).toBeTruthy();
  });

  it("выбор: строки вариантов с рамками справочно, клик делает вариант текущим, выравнивание — у текущего", () => {
    const s = example();
    const onOption = vi.fn();
    const apply = vi.fn();
    render(<FieldPlacePanel scenario={s} variant={s.variants[0]} scene={scene(s)} place={place(s, "delivery")} option="digital" onOption={onOption} apply={apply} onSelect={() => {}} onPickListImage={() => {}} />);
    expect(screen.getByText("Отметка: 422, 848 · 28 × 28")).toBeTruthy();
    expect(screen.getAllByLabelText("По правому краю")).toHaveLength(1);
    fireEvent.click(screen.getByText("Курьер"));
    expect(onOption).toHaveBeenCalledWith("courier");
    fireEvent.click(screen.getByLabelText("По правому краю"));
    expect(apply).toHaveBeenCalledWith("Выровнять отметку", expect.any(Function));
    const run = apply.mock.calls[0][1] as (x: Scenario) => Scenario | null;
    expect(place(run(s)!, "delivery").options![1].mark).toEqual([738, 848, 28, 28]);
  });

  it("верное значение в разделе поля — одной строкой", () => {
    expect(correctText({ id: "n", kind: "text", correct: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "wildcard", value: "ВХ-1183" }, { kind: "text", match: "regex", value: "^вх\\d+$" }] } })).toBe("«ВХ-1183» или ^вх\\d+$");
    expect(correctText({ id: "c", kind: "check", correct: false })).toBe("нет");
    expect(correctText({ id: "c", kind: "check" })).toBe("не задано");
  });
});

describe("поле под окном: холст показывает то же, что плеер", () => {
  /** The first scene with a full-frame dialog drawn after the form: the form's fields stay under it. */
  function withDialog(): Scenario {
    const s = example();
    const [a, b] = s.variants[0].scenes;
    return {
      ...s,
      media: [...s.media, { id: "img-dlg", title: "dir-dialog", file: "/f/dlg", w: 1920, h: 1200 }],
      variants: [{
        ...s.variants[0],
        scenes: [{ ...a, elements: [...(a.elements ?? []), { id: "dlg", media: "img-dlg", x: 0, y: 0 }] }, b],
      }],
    };
  }

  it("клик по закрытому месту достаётся окну; выделенное место ловится", () => {
    const s = withDialog();
    const none: CanvasSelection = { objects: [], single: null };
    expect(hitAt(s, scene(s), [500, 380], 4, none)).not.toMatchObject({ ref: { kind: "field" } });
    const sel: CanvasSelection = { objects: [{ kind: "field", id: "num" }], single: { kind: "field", id: "num" } };
    expect(hitAt(s, scene(s), [500, 380], 4, sel)).toEqual({ kind: "object", ref: { kind: "field", id: "num" } });
  });

  it("скрытое окно место не закрывает", () => {
    const s = setHidden(withDialog(), D, S1, [{ kind: "element", id: "dlg" }], true)!;
    expect(hitAt(s, scene(s), [500, 380], 4, { objects: [], single: null })).toEqual({ kind: "object", ref: { kind: "field", id: "num" } });
  });

  it("вид поля стоит над своей формой и под окном; рамка закрытого места приглушена", () => {
    // The canvas fits the scene into the view it measures; jsdom measures nothing.
    const rect = { x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 625, width: 1000, height: 625, toJSON: () => ({}) };
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect as DOMRect);
    const s = withDialog();
    const { container } = render(
      <SceneCanvas
        shown={s} present={s} device={D} sceneId={S1} selection={{ objects: [], single: null }} vertex={null}
        tool="select" showZones dispatch={vi.fn()} onToolDone={() => {}} onScale={() => {}} onContextMenu={() => {}}
        onRemoveVertex={() => {}}
      />,
    );
    const canvas = container.querySelector(".tb-simed-canvas")!;
    const layers = [...canvas.children].map((n) => (n.classList.contains("tb-simed-looks") ? "looks" : n.getAttribute("src") ?? ""));
    expect(layers.slice(0, 3)).toEqual(["/f/1", "looks", "/f/dlg"]);
    expect(container.querySelector(".tb-simed-field[title='рег. номер']")!.classList.contains("is-covered")).toBe(true);
    spy.mockRestore();
  });

  it("закрытый список под окном не закрашивает окно своим значением; выделенный — показывает его", () => {
    const rect = { x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 625, width: 1000, height: 625, toJSON: () => ({}) };
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rect as DOMRect);
    const s = setChoiceView(withDialog(), D, S1, "delivery", "list")!;
    const draw = (selection: CanvasSelection) => render(
      <SceneCanvas
        shown={s} present={s} device={D} sceneId={S1} selection={selection} vertex={null}
        tool="select" showZones dispatch={vi.fn()} onToolDone={() => {}} onScale={() => {}} onContextMenu={() => {}}
        onRemoveVertex={() => {}}
      />,
    );
    const covered = draw({ objects: [], single: null });
    const field = covered.container.querySelector(".tb-simed-field--list")!;
    expect(field.classList.contains("is-covered")).toBe(true);
    expect(field.querySelector(".tb-simed-field__value")).toBeNull();
    covered.unmount();
    const ref = { kind: "field" as const, id: "delivery" };
    const selected = draw({ objects: [ref], single: ref });
    expect(selected.container.querySelector(".tb-simed-field--list .tb-simed-field__value")!.textContent).toBe("Почта");
    spy.mockRestore();
  });

  /** The dialog scene with a zone `pick` bound to the dialog. */
  function withBoundZone(): Scenario {
    const s = withDialog();
    const [a, b] = s.variants[0].scenes;
    return { ...s, variants: [{ ...s.variants[0], scenes: [{ ...a, zones: [...(a.zones ?? []), { id: "pick", element: "dlg", x: 100, y: 100, w: 200, h: 50 }] }, b] }] };
  }

  it("зона окна скрывается вместе с окном, даже если окно выделено", () => {
    const none: CanvasSelection = { objects: [], single: null };
    const s = withBoundZone();
    expect(hitAt(s, scene(s), [150, 120], 4, none)).toEqual({ kind: "object", ref: { kind: "zone", id: "pick" } });
    const hidden = setHidden(s, D, S1, [{ kind: "element", id: "dlg" }], true)!;
    expect(hitAt(hidden, scene(hidden), [150, 120], 4, none)).not.toMatchObject({ ref: { kind: "zone" } });
    const dlg: CanvasSelection = { objects: [{ kind: "element", id: "dlg" }], single: { kind: "element", id: "dlg" } };
    expect(hitAt(hidden, scene(hidden), [150, 120], 4, dlg)).not.toMatchObject({ ref: { kind: "zone" } });
    const zone: CanvasSelection = { objects: [{ kind: "zone", id: "pick" }], single: { kind: "zone", id: "pick" } };
    expect(hitAt(hidden, scene(hidden), [150, 120], 4, zone)).toMatchObject({ ref: { kind: "zone", id: "pick" } });
  });
});
