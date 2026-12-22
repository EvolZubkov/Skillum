/**
 * @module features/sim-editor/__tests__/exit-edit
 * @description Step 2 of PLAN_sim_transitions.md (decision 126; cards 6.17–6.19): the edits of a link of the layer
 * «Показывать выходы со сцены» — Delete, a moved end, a moved start, a new link with the rules of the branch — each one
 * edit of the history; the selected link, its panel and the rows of «Выходы со сцены»; the port, «Выход на сцену…» with
 * the scenes by stage and its search field, «В какую ветку». Step 3 (decisions К1–К10; cards 6.17–6.21): a start moves
 * between zones and field places, a field place inside a zone wins, a zone that copies text and a field place without
 * input take no link, a move onto an event with conditions asks for the branch with the current link of each row, scenes
 * without a stage go to the first stage when the editor opens a document, the ends of links spread at their plaque.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { Effect, Scenario, Zone } from "@shared/sim/contract";
import { deviceTransitions, findTransition, sourceKey, type Transition } from "@shared/sim/transitions";
import {
  addExit, exitAddr, exitBranch, moveExitBranch, moveExitSource, removeExit, retargetExit, takesExit,
} from "../document/exit-edit";
import { stagedNotice, withStagedScenes } from "../document/stages";
import { editorReducer, initEditorState, selectionExists } from "../document/editor-state";
import { reactionsOfEvent } from "../document/reactions";
import type { Selection } from "../document/selection";
import { branchRowMeta, endOffsets, ExitsLayer, sourceAt, type ExitsEdit } from "../canvas/exits-layer";
import { frameOf } from "../document/objects";
import { ExitPanel, exitSelection, exitTitle, SceneTransitions } from "../inspector/transition-panels";
import { inspectorHead } from "../inspector/inspector";
import { menuPlace, narrowEntries, PopupMenu } from "../window/popup-menu";
import { exampleFull } from "../../../../../tests/helpers/sim-example";

const MON = "monitor-wuxga";
const fresh = (): Scenario => structuredClone(exampleFull());
const dev = (s: Scenario) => s.variants[0];
const scene = (s: Scenario, id: string) => dev(s).scenes.find((x) => x.id === id)!;
const zone = (s: Scenario, sc: string, id: string) => scene(s, sc).zones!.find((z) => z.id === id)!;
const tr = (s: Scenario, from: string, pick: (t: Transition) => boolean) => deviceTransitions(s, dev(s)).all.find((t) => t.from === from && pick(t))!;
const fromZone = (id: string) => (t: Transition) => t.source.kind === "zone" && t.source.zone === id;
const fromField = (id: string) => (t: Transition) => t.source.kind === "field" && t.source.field === id;
/** A zone of «Входящие» without reactions and without text to copy: `list-plain`, where the copy zone stands. */
function withPlain(s: Scenario): Scenario {
  const sc = scene(s, "list");
  const { copyText: _copy, ...rest } = zone(s, "list", "list-copy-number");
  sc.zones = [...sc.zones!, { ...rest, id: "list-plain", title: "Пустая зона" }];
  return s;
}

describe("правки связи", () => {
  it("Delete убирает реакцию из ветки, остальные реакции ветки остаются", () => {
    const s = fresh();
    const t = tr(s, "form", fromZone("form-cancel"));
    const next = removeExit(s, exitAddr(MON, t)!)!;
    const effects = zone(next, "form", "form-cancel").branches![0].effects;
    expect(effects.some((e) => "goto" in e)).toBe(false);
    expect(effects.filter((e) => "clear" in e)).toHaveLength(4);
    // A branch without a condition left empty goes: the document does not keep one.
    const only = removeExit(s, exitAddr(MON, tr(s, "list", fromZone("list-create")))!)!;
    expect(zone(only, "list", "list-create").branches).toBeUndefined();
  });

  it("перенос конца меняет сцену той же реакции с её задержкой; «Завершить» и «Провал» не переносятся", () => {
    const s = fresh();
    zone(s, "form", "form-save-close").branches![0].effects = [{ goto: "form-confirm", delayMs: 300 }];
    const t = tr(s, "form", fromZone("form-save-close"));
    const next = retargetExit(s, exitAddr(MON, t)!, "list")!;
    expect(zone(next, "form", "form-save-close").branches![0].effects).toEqual([{ goto: "list", delayMs: 300 }]);
    expect(retargetExit(s, exitAddr(MON, t)!, "form-confirm")).toBeNull();
    expect(retargetExit(s, exitAddr(MON, t)!, "nowhere")).toBeNull();
    const fail = deviceTransitions(s, dev(s)).all.find((x) => "fail" in x.to)!;
    expect(retargetExit(s, exitAddr(MON, fail)!, "list")).toBeNull();
  });

  it("новая связь: событие без реакций — новая ветка, одна ветка без условия — её конец, двух переходов в ветке не бывает", () => {
    const s = fresh();
    withPlain(s);
    const addr = (z: string) => ({ device: MON, scene: "list", event: { zone: z } });
    expect(exitBranch(s, MON, "list", { zone: "list-plain" })).toEqual({ ask: false, at: "new" });
    const a = addExit(s, addr("list-plain"), { goto: "home" })!;
    expect(zone(a, "list", "list-plain").branches).toEqual([{ effects: [{ goto: "home" }] }]);
    expect(exitBranch(s, MON, "list", { zone: "list-home" })).toEqual({ ask: false, at: 0 });
    const b = addExit(s, addr("list-home"), { goto: "outgoing" })!;
    expect(zone(b, "list", "list-home").branches![0].effects).toEqual([{ goto: "outgoing" }]);
    const fin = addExit(s, addr("list-home"), { finish: {} })!;
    expect(zone(fin, "list", "list-home").branches![0].effects).toEqual([{ goto: "home" }, { finish: {} }]);
    expect(addExit(fin, addr("list-home"), { finish: {} })).toBeNull();
  });

  it("событие с условиями спрашивает ветку: строки веток и «Иначе», если ветки без условия нет", () => {
    const s = fresh();
    const ev = { zone: "form-save" };
    const b = exitBranch(s, MON, "form", ev);
    expect(b?.ask).toBe(true);
    expect(b && b.ask && b.branches.map((x) => x.at)).toEqual([0, "otherwise"]);
    const addr = { device: MON, scene: "form", event: ev };
    expect(addExit(s, addr, { goto: "list" })).toBeNull();
    const next = addExit(s, addr, { goto: "list" }, "otherwise")!;
    expect(zone(next, "form", "form-save").otherwise!.at(-1)).toEqual({ goto: "list" });
    const first = addExit(s, addr, { goto: "list" }, 0)!;
    expect(zone(first, "form", "form-save").branches![0].effects).toEqual([{ goto: "list" }]);
  });

  it("связь не начинается у зоны копирования, у поля без ввода, у входа на сцену и у меню (К4)", () => {
    const s = fresh();
    expect(takesExit(s, MON, "list", { zone: "list-copy-number" })).toBe(false);
    expect(addExit(s, { device: MON, scene: "list", event: { zone: "list-copy-number" } }, { goto: "home" })).toBeNull();
    expect(takesExit(s, MON, "form", { field: "corr" })).toBe(false);
    expect(takesExit(s, MON, "form", { field: "num" })).toBe(true);
    expect(takesExit(s, MON, "form", "enter")).toBe(false);
    expect(takesExit(s, MON, "list", { key: "list-ctrl-n" })).toBe(true);
  });

  it("перенос начала — в ветку без условия другой зоны; на себя, на зону копирования и на поле без ввода — нельзя", () => {
    const s = withPlain(fresh());
    const t = tr(s, "list", fromZone("list-create"));
    const moved = moveExitSource(s, exitAddr(MON, t)!, { zone: "list-plain" })!;
    expect(zone(moved, "list", "list-create").branches).toBeUndefined();
    expect(zone(moved, "list", "list-plain").branches).toEqual([{ effects: [{ goto: "form" }] }]);
    expect(moveExitSource(s, exitAddr(MON, t)!, { zone: "list-create" })).toBeNull();
    expect(moveExitSource(s, exitAddr(MON, t)!, { zone: "list-copy-number" })).toBeNull();
    const f = fresh();
    const dots = tr(f, "form", fromZone("form-corr"));
    expect(moveExitSource(f, exitAddr(MON, dots)!, { field: "corr" })).toBeNull();
  });

  it("перенос начала между зоной и местом поля — в обе стороны (К3)", () => {
    const f = fresh();
    const dots = tr(f, "form", fromZone("form-corr"));
    const target = dots.to;
    const onField = moveExitSource(f, exitAddr(MON, dots)!, { field: "num" })!;
    const place = scene(onField, "form").fields!.find((p) => p.field === "num")!;
    expect(place.onCommit?.branches).toEqual([{ effects: [{ goto: "form-dir" }] }]);
    expect(zone(onField, "form", "form-corr").branches).toBeUndefined();
    const back = tr(onField, "form", fromField("num"));
    expect(back.to).toEqual(target);
    const again = moveExitSource(onField, exitAddr(MON, back)!, { zone: "form-corr" })!;
    expect(zone(again, "form", "form-corr").branches).toEqual([{ effects: [{ goto: "form-dir" }] }]);
    expect(scene(again, "form").fields!.find((p) => p.field === "num")!.onCommit).toBeUndefined();
  });

  it("перенос начала на событие с условиями спрашивает ветку, как новая связь, со своей целью в каждой строке (К7)", () => {
    const f = fresh();
    const cancel = tr(f, "form", fromZone("form-cancel"));
    const a = exitAddr(MON, cancel)!;
    const b = moveExitBranch(f, a, { zone: "form-save" });
    expect(b?.ask).toBe(true);
    const rows = b && b.ask ? b.branches : [];
    expect(rows.map((r) => r.at)).toEqual([0, "otherwise"]);
    expect(rows.map((r) => branchRowMeta(dev(f), r))).toEqual([`→ «${scene(f, "form-confirm").title}»`, "нет перехода"]);
    expect(moveExitSource(f, a, { zone: "form-save" })).toBeNull();
    const into = moveExitSource(f, a, { zone: "form-save" }, "otherwise")!;
    expect(zone(into, "form", "form-save").otherwise!.at(-1)).toEqual({ goto: "list" });
    // A branch with a transition: the moved one replaces its target, two transitions never share a branch.
    const first = moveExitSource(f, a, { zone: "form-save" }, 0)!;
    expect(zone(first, "form", "form-save").branches![0].effects).toEqual([{ goto: "list" }]);
    expect(branchRowMeta(dev(f), { at: 0, when: undefined, exit: { finish: {} } })).toBe("Завершить прогон");
    expect(branchRowMeta(dev(f), { at: 0, when: undefined, exit: { fail: {} } })).toBe("Провал");
  });

  it("событие сочетания клавиш называется только клавишами (К1)", () => {
    const s = fresh();
    const esc = deviceTransitions(s, dev(s)).all.find((t) => t.from === "form-confirm" && t.source.kind === "key")!;
    expect(esc.source).toMatchObject({ kind: "key", title: "Escape" });
  });

  it("сцены без этапа при открытии — в конец первого этапа; без этапов и когда все разложены — ничего (К6)", () => {
    const s = fresh();
    expect(withStagedScenes({ ...s, stages: undefined })).toBeNull();
    for (const x of dev(s).scenes) x.stage = "fill";
    expect(withStagedScenes(s)).toBeNull();
    scene(s, "home").stage = "find";
    delete scene(s, "list").stage;
    scene(s, "form").stage = "gone";
    const r = withStagedScenes(s)!;
    expect(r.moved).toBe(2);
    expect(r.stage.id).toBe("find");
    const order = dev(r.scenario).scenes.map((x) => [x.id, x.stage]);
    expect(order.slice(0, 3)).toEqual([["home", "find"], ["list", "find"], ["form", "find"]]);
    expect(dev(r.scenario).scenes.every((x) => x.stage === "find" || x.stage === "fill")).toBe(true);
    expect(stagedNotice(r)).toBe("Сцен без этапа: 2 — помещены в этап «Найти раздел»");
  });

  it("каждая правка — одна правка истории; Ctrl+Z возвращает её целиком; выделение связи живёт, пока есть реакция", () => {
    const s = fresh();
    const t = tr(s, "form", fromZone("form-cancel"));
    const sel = exitSelection(MON, t);
    expect(selectionExists(s, sel)).toBe(true);
    let st = editorReducer(initEditorState(s), { type: "select", where: sel });
    st = editorReducer(st, { type: "apply", label: "Убрать переход", run: (d) => removeExit(d, exitAddr(MON, t)!), select: { kind: "scene", device: MON, scene: "form" } });
    expect(selectionExists(st.history.present, sel)).toBe(false);
    st = editorReducer(st, { type: "undo" });
    expect(st.history.present).toEqual(s);
  });
});

describe("выделенный выход", () => {
  it("заголовок и свойства: событие, ветка, условие, задержка, куда; «Открыть реакцию» ведёт в реакции события", () => {
    const s = fresh();
    zone(s, "form", "form-save-close").branches![0].effects = [{ goto: "form-confirm", delayMs: 300 }];
    const t = tr(s, "form", fromZone("form-save-close"));
    const sel = exitSelection(MON, t);
    expect(exitTitle(s, dev(s), t)).toBe(`«Сохранить и закрыть» → ${scene(s, "form-confirm").title}`);
    expect(inspectorHead(s, sel).parent).toBe("Карточка документа › Выход");
    const onSelect = vi.fn();
    const onOpen = vi.fn();
    render(<ExitPanel scenario={s} device={dev(s)} transition={t} onSelect={onSelect} onOpenScene={onOpen} />);
    expect(screen.getByText("Клик «Сохранить и закрыть»")).toBeTruthy();
    expect(screen.getByText("0,3 с")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Открыть реакцию" }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "event", device: MON, scene: "form", event: "zone:form-save-close", branch: 0 });
    fireEvent.click(screen.getByRole("button", { name: /Открыть сцену/ }));
    expect(onOpen).toHaveBeenCalledWith("form-confirm");
  });

  it("строка «Выходы со сцены» выделяет связь первого события, событие под ней — свою", () => {
    const s = fresh();
    const onSelect = vi.fn();
    const { container } = render(<SceneTransitions scenario={s} device={dev(s)} scene="list" onSelect={onSelect} />);
    const rows = container.querySelectorAll<HTMLElement>(".tb-simed-exitrow[role=button]");
    fireEvent.click(rows[0]);
    const first = onSelect.mock.calls[0][0] as Selection;
    expect(first.kind).toBe("exit");
    const events = container.querySelectorAll<HTMLElement>(".tb-simed-exitevent");
    expect(events.length).toBeGreaterThan(1);
    fireEvent.click(events[1]);
    expect(onSelect.mock.calls[1][0]).not.toEqual(first);
  });
});

/** The layer on the canvas with editing: a fixed box so the pointer maps to scene units 1:1 at scale 0.5. */
function layer(s: Scenario, sc: string, edit: Partial<ExitsEdit>) {
  const ed: ExitsEdit = { selection: null, port: null, onSelect: vi.fn(), apply: vi.fn(), ...edit };
  const out = render(
    <ExitsLayer scenario={s} device={dev(s)} scene={scene(s, sc)} size={{ w: 1920, h: 1200 }} scale={0.5} style={{}} gutter={{ left: 192, right: 192, bottom: 56 }} openOn="dblclick" onOpenScene={vi.fn()} edit={ed} />,
  );
  const holder = out.container.querySelector<HTMLElement>(".tb-simed-exits")!;
  holder.getBoundingClientRect = () => ({ left: 0, top: 0, width: 960, height: 600, right: 960, bottom: 600, x: 0, y: 0, toJSON: () => ({}) });
  return { ...out, ed };
}

/** Puts the pointer over an element: the layer finds the plaque under it by `elementFromPoint`. */
function over(el: Element | null) {
  document.elementFromPoint = (() => el) as typeof document.elementFromPoint;
}

describe("слой выходов: правка на холсте", () => {
  it("клик по связи выделяет выход; у выделенной — маркеры, плашка цели обведена", () => {
    const s = fresh();
    const { container, ed } = layer(s, "list", {});
    fireEvent.click(container.querySelector(".tb-simed-exitlink__hit")!);
    const sel = (ed.onSelect as ReturnType<typeof vi.fn>).mock.calls[0][0] as Selection;
    expect(sel.kind).toBe("exit");
    const { container: c2 } = layer(s, "list", { selection: sel });
    expect(c2.querySelector(".tb-simed-exitlink.is-selected")).toBeTruthy();
    expect(c2.querySelectorAll(".tb-simed-exits__end")).toHaveLength(2);
    expect(c2.querySelector(".tb-simed-exit.is-linked")).toBeTruthy();
    // The mark of a link selects that link too.
    const f = fresh();
    const { container: c3, ed: e3 } = layer(f, "form", {});
    fireEvent.click(c3.querySelector(".tb-simed-exitmark")!);
    expect((e3.onSelect as ReturnType<typeof vi.fn>).mock.calls[0][0].kind).toBe("exit");
  });

  it("новая связь от точки зоны на плашку — одна правка «Добавить переход»; мимо плашек — ничего; Esc отменяет", () => {
    const s = fresh();
    withPlain(s);
    const { container, ed } = layer(s, "list", { port: { zone: "list-plain" } });
    const port = container.querySelector(".tb-simed-exitport")!;
    expect(port).toBeTruthy();
    const home = Array.from(container.querySelectorAll(".tb-simed-exit--goto")).find((e) => e.textContent?.includes(scene(s, "home").title!))!;
    fireEvent.pointerDown(port, { button: 0, clientX: 10, clientY: 10 });
    expect(container.querySelector(".tb-simed-exit--new")?.textContent).toBe("Выход на сцену…");
    over(home);
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { clientX: 900, clientY: 100 })); });
    expect(home.classList.contains("is-drop")).toBe(true);
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", { clientX: 900, clientY: 100 })); });
    const apply = ed.apply as ReturnType<typeof vi.fn>;
    expect(apply).toHaveBeenCalledTimes(1);
    const [label, run] = apply.mock.calls[0] as [string, (d: Scenario) => Scenario | null];
    expect(label).toBe("Добавить переход");
    expect(zone(run(s)!, "list", "list-plain").branches).toEqual([{ effects: [{ goto: "home" }] }]);
    // Esc while pulling drops the pull and nothing is applied.
    fireEvent.pointerDown(container.querySelector(".tb-simed-exitport")!, { button: 0 });
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    over(home);
    act(() => { window.dispatchEvent(new MouseEvent("pointerup")); });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".tb-simed-exit--new")).toBeNull();
  });

  it("на плашке провала — «Провал» с этой ошибкой; у события с условиями — «В какую ветку»", () => {
    const s = fresh();
    const cancel = zone(s, "form", "form-cancel");
    cancel.branches = [{ when: { filled: ["num"] }, effects: [{ fail: { error: "Отменил заполненную карточку" } }] }, ...cancel.branches!];
    const { container, ed } = layer(s, "form", { port: { zone: "form-save" } });
    const fail = container.querySelector(".tb-simed-exit--fail")!;
    fireEvent.pointerDown(container.querySelector(".tb-simed-exitport")!, { button: 0 });
    over(fail);
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { clientX: 900, clientY: 100 })); });
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", { clientX: 900, clientY: 100 })); });
    expect(ed.apply).not.toHaveBeenCalled();
    const menu = screen.getByRole("menu", { name: "В какую ветку" });
    expect(menu.textContent).toContain("Иначе");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Иначе/ }));
    const [, run] = (ed.apply as ReturnType<typeof vi.fn>).mock.calls[0] as [string, (d: Scenario) => Scenario | null];
    const last = zone(run(s)!, "form", "form-save").otherwise!.at(-1) as Effect;
    expect(last).toEqual({ fail: { error: "Отменил заполненную карточку" } });
  });

  it("«Выход на сцену…» — сцены по этапам, «эта сцена» погашена, «уже выход» помечен; конец связи — та же реакция", () => {
    const s = fresh();
    scene(s, "home").stage = "find";
    scene(s, "list").stage = "find";
    scene(s, "form").stage = "fill";
    const t = tr(s, "list", fromZone("list-create"));
    const { container, ed } = layer(s, "list", { selection: exitSelection(MON, t) });
    const end = container.querySelectorAll(".tb-simed-exits__end")[1];
    fireEvent.pointerDown(end, { button: 0 });
    const plus = container.querySelector(".tb-simed-exit--new")!;
    over(plus);
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { clientX: 1000, clientY: 590 })); });
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", { clientX: 1000, clientY: 590 })); });
    const menu = screen.getByRole("menu", { name: "Перейти на сцену" });
    expect(menu.textContent).toContain("Найти раздел");
    expect(menu.textContent).toContain("эта сцена");
    expect(menu.textContent).toContain("уже выход");
    fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(scene(s, "outgoing").title!) }));
    const [label, run, select] = (ed.apply as ReturnType<typeof vi.fn>).mock.calls[0] as [string, (d: Scenario) => Scenario | null, Selection];
    expect(label).toBe("Изменить сцену перехода");
    expect(zone(run(s)!, "list", "list-create").branches![0].effects).toEqual([{ goto: "outgoing" }]);
    expect(select).toEqual(exitSelection(MON, t));
  });

  it("у зоны копирования и у поля без ввода точки нет; у места поля — есть, на его правом краю (К3, К4)", () => {
    const s = fresh();
    expect(layer(s, "list", { port: { zone: "list-copy-number" } }).container.querySelector(".tb-simed-exitport")).toBeNull();
    expect(layer(s, "form", { port: { field: "corr" } }).container.querySelector(".tb-simed-exitport")).toBeNull();
    const port = layer(s, "form", { port: { field: "num" } }).container.querySelector<HTMLElement>(".tb-simed-exitport")!;
    const b = frameOf(s, scene(s, "form"), { kind: "field", id: "num" })!;
    expect(port.style.left).toBe(`${((b.x + b.w) / 1920) * 100}%`);
  });

  it("клик по связи над зоной выделяет связь, не зону (К2)", () => {
    const s = fresh();
    const { container, ed } = layer(s, "list", {});
    const hit = container.querySelector(".tb-simed-exitlink__hit")!;
    const down = new MouseEvent("pointerdown", { bubbles: true, cancelable: true });
    const stop = vi.spyOn(down, "stopPropagation");
    hit.dispatchEvent(down);
    expect(stop).toHaveBeenCalled();
    // The start of the link lies on its zone: the click there still picks the link.
    const b = frameOf(s, scene(s, "list"), { kind: "zone", id: "list-create" })!;
    fireEvent.click(hit, { clientX: (b.x + b.w / 2) / 2, clientY: (b.y + b.h / 2) / 2 });
    expect((ed.onSelect as ReturnType<typeof vi.fn>).mock.calls[0][0].kind).toBe("exit");
  });

  it("место поля внутри зоны важнее зоны; зона копирования и поле без ввода — «нельзя»", () => {
    const s = fresh();
    const form = scene(s, "form");
    const num = frameOf(s, form, { kind: "field", id: "num" })!;
    form.zones = [...form.zones!, { id: "form-wide", x: num.x - 10, y: num.y - 10, w: num.w + 20, h: num.h + 20 } as Zone];
    expect(sourceAt(s, form, [num.x + 5, num.y + 5])).toEqual({ src: { field: "num" }, ok: true });
    expect(sourceAt(s, form, [num.x - 5, num.y - 5])).toEqual({ src: { zone: "form-wide" }, ok: true });
    const corr = frameOf(s, form, { kind: "field", id: "corr" })!;
    expect(sourceAt(s, form, [corr.x + 5, corr.y + 5])).toEqual({ src: { field: "corr" }, ok: false });
    const copy = frameOf(s, scene(s, "list"), { kind: "zone", id: "list-copy-number" })!;
    expect(sourceAt(s, scene(s, "list"), [copy.x + 1, copy.y + 1])?.ok).toBe(false);
    expect(sourceAt(s, form, [1919, 1199])).toBeNull();
  });

  it("начало связи тянется на место поля: поле обведено, одна правка, выделена связь у поля (К3)", () => {
    const s = fresh();
    const t = tr(s, "form", fromZone("form-corr"));
    const { container, ed } = layer(s, "form", { selection: exitSelection(MON, t) });
    const start = container.querySelectorAll(".tb-simed-exits__end")[0];
    expect(start.classList.contains("is-movable")).toBe(true);
    fireEvent.pointerDown(start, { button: 0 });
    const b = frameOf(s, scene(s, "form"), { kind: "field", id: "num" })!;
    const at = { clientX: (b.x + 10) / 2, clientY: (b.y + 10) / 2 };
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", at)); });
    const drop = container.querySelector(".tb-simed-exits__zonedrop")!;
    expect(drop.getAttribute("x")).toBe(String(b.x));
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", at)); });
    const [label, run, select] = (ed.apply as ReturnType<typeof vi.fn>).mock.calls[0] as [string, (d: Scenario) => Scenario | null, Selection];
    expect(label).toBe("Перенести начало перехода");
    expect(scene(run(s)!, "form").fields!.find((p) => p.field === "num")!.onCommit?.branches).toEqual([{ effects: [{ goto: "form-dir" }] }]);
    expect(select).toMatchObject({ kind: "exit", source: "field:num" });
  });

  it("начало связи от сочетания клавиш не переносится: подсказка «Источник меняется в реакции»", () => {
    const s = fresh();
    const t = deviceTransitions(s, dev(s)).all.find((x) => x.from === "list" && x.source.kind === "key")!;
    const { container } = layer(s, "list", { selection: exitSelection(MON, t) });
    const start = container.querySelectorAll(".tb-simed-exits__end")[0];
    expect(start.classList.contains("is-movable")).toBe(false);
    expect(start.textContent).toBe("Источник меняется в реакции");
  });

  it("перенос начала на событие с условиями — «В какую ветку» с целями строк, связь видна, пока меню открыто (К7, К8)", () => {
    const s = fresh();
    const t = tr(s, "form", fromZone("form-cancel"));
    const { container, ed } = layer(s, "form", { selection: exitSelection(MON, t) });
    fireEvent.pointerDown(container.querySelectorAll(".tb-simed-exits__end")[0], { button: 0 });
    const b = frameOf(s, scene(s, "form"), { kind: "zone", id: "form-save" })!;
    const at = { clientX: (b.x + 10) / 2, clientY: (b.y + 10) / 2 };
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", at)); });
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", at)); });
    expect(ed.apply).not.toHaveBeenCalled();
    const menu = screen.getByRole("menu", { name: "В какую ветку" });
    expect(menu.textContent).toContain(`→ «${scene(s, "form-confirm").title}»`);
    expect(menu.textContent).toContain("нет перехода");
    expect(container.querySelector(".tb-simed-exitlink.is-drag")).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /Иначе/ }));
    const [label, run] = (ed.apply as ReturnType<typeof vi.fn>).mock.calls[0] as [string, (d: Scenario) => Scenario | null];
    expect(label).toBe("Перенести начало перехода");
    expect(zone(run(s)!, "form", "form-save").otherwise!.at(-1)).toEqual({ goto: "list" });
  });

  it("при выборе сцены пунктир к «Выход на сцену…» остаётся; группы «Без этапа» нет (К6, К8)", () => {
    const s = withPlain(fresh());
    for (const x of dev(s).scenes) x.stage = "fill";
    delete scene(s, "home").stage;
    const { container } = layer(s, "list", { port: { zone: "list-plain" } });
    fireEvent.pointerDown(container.querySelector(".tb-simed-exitport")!, { button: 0 });
    over(container.querySelector(".tb-simed-exit--new"));
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { clientX: 1000, clientY: 590 })); });
    act(() => { window.dispatchEvent(new MouseEvent("pointerup", { clientX: 1000, clientY: 590 })); });
    const menu = screen.getByRole("menu", { name: "Перейти на сцену" });
    expect(menu.textContent).not.toContain("Без этапа");
    expect(container.querySelector(".tb-simed-exitlink.is-drag")).toBeTruthy();
    expect(container.querySelector(".tb-simed-exit--new")).toBeTruthy();
  });

  it("концы связей у одной плашки разведены; лишние делят разброс (К10)", () => {
    expect(endOffsets(1, 7, 10)).toEqual([0]);
    expect(endOffsets(3, 7, 10)).toEqual([-7, 0, 7]);
    const many = endOffsets(5, 7, 10);
    expect(many[0]).toBe(-10);
    expect(many[4]).toBe(10);
  });

  it("меню у столбца: справа, без места — слева; по высоте в окне (К8)", () => {
    const win = { w: 1000, h: 600 };
    const r = { width: 200, height: 300 };
    expect(menuPlace(r, { x: 0, y: 0 }, { left: 600, right: 700, y: 100 }, win)).toEqual({ x: 708, y: 100 });
    expect(menuPlace(r, { x: 0, y: 0 }, { left: 800, right: 900, y: 100 }, win)).toEqual({ x: 592, y: 100 });
    // Long rows: narrowed to the room on the right while it holds a menu.
    expect(menuPlace({ width: 600, height: 300 }, { x: 0, y: 0 }, { left: 500, right: 600, y: 100 }, win)).toEqual({ x: 608, y: 100, maxW: 384 });
    expect(menuPlace(r, { x: 0, y: 0 }, { left: 600, right: 700, y: 500 }, win)).toEqual({ x: 708, y: 292 });
    expect(menuPlace(r, { x: 990, y: 10 }, undefined, win)).toEqual({ x: 792, y: 10 });
  });

  it("поле поиска наверху меню: фокус в нём, набор сужает, пусто — «Ничего не найдено», Enter выбирает первое (К5)", () => {
    const entries = [
      { kind: "label" as const, label: "Этап" },
      { kind: "item" as const, command: "exitScene" as const, label: "Входящие", arg: "list" },
      { kind: "item" as const, command: "exitScene" as const, label: "Карточка документа", arg: "form" },
    ];
    const onCommand = vi.fn();
    render(<PopupMenu label="Перейти на сцену" entries={entries} at={{ x: 0, y: 0 }} search onCommand={onCommand} onClose={vi.fn()} />);
    const input = screen.getByRole("combobox", { name: "Поиск: Перейти на сцену" }) as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(screen.queryByText(/Поиск:/)).toBeNull();
    fireEvent.change(input, { target: { value: "zz" } });
    expect(screen.getByText("Ничего не найдено")).toBeTruthy();
    fireEvent.change(input, { target: { value: "док" } });
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Карточка документа"]);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommand).toHaveBeenCalledWith("exitScene", "form");
  });

  it("набор сужает список сцен", () => {
    const entries = [
      { kind: "label" as const, label: "Этап" },
      { kind: "item" as const, command: "exitScene" as const, label: "Входящие", arg: "list" },
      { kind: "item" as const, command: "exitScene" as const, label: "Карточка документа", arg: "form" },
    ];
    expect(narrowEntries(entries, "док").map((e) => (e.kind === "item" ? e.arg : e.kind))).toEqual(["label", "form"]);
    expect(narrowEntries(entries, "zz")).toEqual([]);
  });
});

describe("модель: событие связи", () => {
  it("ключ события и поиск перехода по выделению", () => {
    const s = fresh();
    const t = tr(s, "list", fromZone("list-home"));
    expect(sourceKey(t.source)).toBe("zone:list-home");
    expect(findTransition(s, dev(s), "list", "zone:list-home", 0, 0)).toEqual(t);
    expect(reactionsOfEvent(scene(s, "list"), { zone: "list-home" }, s)?.branches).toHaveLength(1);
  });
});
