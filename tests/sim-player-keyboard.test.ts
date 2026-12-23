/**
 * @module tests/sim-player-keyboard
 * @description The DOM player of stage Э6 (`shared/sim/player`; PLAN_sim_e6_model.md, task 10) in
 * jsdom, on the full reference example: Tab and Enter from the document and from a text input, the
 * player's focus ring and a zone's own image in focus, Alt and access keys of the menu bar, the open
 * level and the highlighted item (selection colours or a recolouring canvas), a submenu opened by
 * resting the pointer on its item, the × of the hint, and the device and scale chosen for the area.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import type { Scenario } from "@shared/sim/contract";
import { exampleFull, exampleTwoDevices } from "./helpers/sim-example";

let mounted: MountedPlayer | null = null;
let root: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  root.remove();
  vi.useRealTimers();
});

function mount(s: Scenario): MountedPlayer {
  mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => `/m/${f}` });
  return mounted;
}

const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
const $$ = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];
const scaleOf = () => Number(/scale\(([^)]+)\)/.exec($(".tbsim__canvas")!.style.transform)?.[1] ?? "1");

/** A mouse event at a stage point: the canvas maps client coordinates through its scale. */
function atStage(type: string, x: number, y: number): void {
  const k = scaleOf();
  $(".tbsim__canvas")!.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x * k, clientY: y * k }));
}

function clickZone(player: MountedPlayer, id: string): void {
  const z = (player.run!.scene().zones ?? []).find((x) => x.id === id) as { x: number; y: number; w: number; h: number };
  atStage("click", z.x + z.w / 2, z.y + z.h / 2);
}

/** A key pressed on the document (or on the given target) and released. */
function press(init: KeyboardEventInit, target: EventTarget = document): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  target.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, cancelable: true, ...init }));
}

/** Pretend an element has a size: jsdom lays nothing out. */
function sized(el: Element, w: number, h: number): void {
  el.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h, toJSON: () => ({}) });
}

const inputOf = (label: string) => $<HTMLInputElement>(`.tbsim__input[aria-label="${label}"]`)!;

describe("обход с клавиатуры", () => {
  it("Tab ведёт фокус по сцене и рисует рамку; Enter задействует зону; поле при входе получает фокус", () => {
    const s = exampleFull();
    s.look = { ...s.look, focusRing: { color: "#FF0000", width: 4, offset: 1 } };
    const p = mount(s);
    clickZone(p, "home-inbox");
    expect($(".tbsim__focus")).toBeNull();
    press({ key: "Tab", code: "Tab" });
    expect(p.run!.focused()).toBe("zone:list-create");
    const ring = $(".tbsim__focus")!;
    expect(ring.style.outlineColor).toBe("rgb(255, 0, 0)");
    expect(ring.style.outlineWidth).toBe("4px");
    press({ key: "Enter", code: "Enter" });
    expect(p.run!.scene().id).toBe("form");
    // focus.initial of the card is the number field: the player puts the caret there.
    expect(p.run!.focused()).toBe("field:num");
    expect(document.activeElement).toBe(inputOf("Рег. номер"));
    expect($(".tbsim__focus")).toBeNull();
  });

  it("Tab в поле фиксирует набранное и переводит фокус по порядку сцены", () => {
    const p = mount(exampleFull());
    clickZone(p, "home-inbox");
    clickZone(p, "list-create");
    const num = inputOf("Рег. номер");
    num.value = "ВХ-1183";
    press({ key: "Tab", code: "Tab" }, num);
    expect(p.run!.value("num")).toBe("ВХ-1183");
    expect(p.run!.focused()).toBe("field:topic");
    expect(document.activeElement).toBe(inputOf("Тема"));
    press({ key: "Tab", code: "Tab", shiftKey: true }, inputOf("Тема"));
    expect(p.run!.focused()).toBe("field:num");
    const focusEvents = p.run!.result().events.filter((e) => e.type === "focus");
    expect(focusEvents.map((e) => e.type === "focus" && e.key)).toEqual(["Tab", "Shift+Tab"]);
  });

  it("фокус на выборе — рамка вокруг места; стрелка выбирает вариант", () => {
    const p = mount(exampleFull());
    clickZone(p, "home-inbox");
    clickZone(p, "list-create");
    inputOf("Тема").focus();
    press({ key: "Tab", code: "Tab" }, inputOf("Тема"));
    expect(p.run!.focused()).toBe("field:exec");
    expect($(".tbsim__focus")).not.toBeNull();
    press({ key: "ArrowDown", code: "ArrowDown" });
    expect(p.run!.result().events.filter((e) => e.type === "value").pop()).toMatchObject({ field: "exec", via: "key" });
  });

  it("фокус на группе вариантов — рамка у варианта в фокусе и идёт за стрелками (решение 35)", () => {
    const s = exampleFull();
    const form = s.variants[0].scenes.find((x) => x.id === "form")!;
    const place = form.fields!.find((f) => f.field === "exec")!;
    delete place.list;
    delete place.x; delete place.y; delete place.w; delete place.h;
    place.view = "options";
    place.options = [
      { value: "ivanov", mark: [430, 690, 24, 24], hit: [422, 680, 200, 44] },
      { value: "petrova", mark: [650, 690, 24, 24], hit: [642, 680, 200, 44] },
    ];
    const p = mount(s);
    clickZone(p, "home-inbox");
    clickZone(p, "list-create");
    inputOf("Тема").focus();
    press({ key: "Tab", code: "Tab" }, inputOf("Тема"));
    expect(p.run!.focused()).toBe("field:exec");
    expect($(".tbsim__focus")!.style.left).toBe("422px");
    press({ key: "ArrowDown", code: "ArrowDown" });
    expect($(".tbsim__focus")!.style.left).toBe("642px");
    press({ key: "ArrowUp", code: "ArrowUp" });
    expect($(".tbsim__focus")!.style.left).toBe("422px");
  });

  it("своё изображение зоны в фокусе вместо рамки", () => {
    const s = exampleFull();
    s.variants[0].scenes.find((x) => x.id === "list")!.zones!.find((z) => z.id === "list-create")!.focusMedia = "row-selected";
    const p = mount(s);
    clickZone(p, "home-inbox");
    press({ key: "Tab", code: "Tab" });
    expect($(".tbsim__focus")).toBeNull();
    expect($<HTMLImageElement>(".tbsim__focusimg")!.getAttribute("src")).toMatch(/row-selected/);
  });
});

describe("меню", () => {
  it("Alt подсвечивает строку меню, Alt+Ф раскрывает «Файл», Enter задействует пункт", () => {
    const p = mount(exampleFull());
    clickZone(p, "home-inbox");
    press({ key: "Alt", code: "AltLeft", altKey: true });
    expect(p.run!.menuView()).toMatchObject({ menu: "main", root: "file", levels: [] });
    expect($(".tbsim__menusel")!.textContent).toBe("Файл");
    press({ key: "Escape", code: "Escape" });
    expect(p.run!.menuView()).toBeNull();
    press({ key: "ф", code: "KeyA", altKey: true });
    const view = p.run!.menuView()!;
    expect(view.levels.map((l) => l.item)).toEqual(["file"]);
    expect($$("img.tbsim__menu").map((i) => i.getAttribute("src"))).toEqual(["/m/media/file-menu.png"]);
    // From the keyboard the first item of the level is highlighted: «Создать входящий».
    expect($$(".tbsim__menusel").map((n) => n.textContent)).toContain("Создать входящий");
    press({ key: "Enter", code: "Enter" });
    expect(p.run!.scene().id).toBe("form");
    expect($("img.tbsim__menu")).toBeNull();
  });

  it("раскрытое меню лежит над контурами зон", () => {
    const p = mount(exampleFull());
    clickZone(p, "home-inbox");
    p.setShowZones(true);
    press({ key: "ф", code: "KeyA", altKey: true });
    const menu = $("img.tbsim__menu")!;
    const layer = $(".tbsim__zonebox")!.parentElement!;
    expect(layer.parentElement).toBe(menu.parentElement!.parentElement);
    expect(Number(layer.style.zIndex)).toBeLessThan(Number(menu.parentElement!.style.zIndex));
  });

  it("клик по пункту строки меню раскрывает уровень; перекраска рисуется на canvas", () => {
    const s = exampleFull();
    s.menus!.find((m) => m.id === "file")!.look = { recolor: [{ from: "#FFFFFF", to: "#2563EB" }] };
    const p = mount(s);
    clickZone(p, "home-inbox");
    atStage("click", 67, 102);
    expect(p.run!.menuView()!.levels).toHaveLength(1);
    press({ key: "ArrowDown", code: "ArrowDown" });
    expect(p.run!.menuView()!.levels[0].highlight).not.toBeNull();
    expect($("canvas.tbsim__menu")).not.toBeNull();
  });

  it("указатель на пункте с подменю раскрывает его, когда меню уже открыто", () => {
    const s = exampleFull();
    s.menus!.find((m) => m.id === "main")!.items.push({ id: "edit", title: "Правка", key: "П", submenu: "edit" });
    s.menus!.push({ id: "edit", title: "Правка", kind: "drop", items: [{ id: "undo", title: "Отменить" }] });
    const bar = s.variants[0].scenes.find((x) => x.id === "list")!.menus![0];
    bar.items!.push({ item: "edit", x: 115, y: 72, w: 96, h: 60 });
    bar.levels!.push({ item: "edit", media: "file-menu", x: 115, y: 132, items: [{ item: "undo", x: 125, y: 138, w: 384, h: 60 }] });
    const p = mount(s);
    clickZone(p, "home-inbox");
    atStage("mousemove", 163, 102);
    expect(p.run!.menuView()).toBeNull();
    atStage("click", 67, 102);
    atStage("mousemove", 163, 102);
    expect(p.run!.menuView()!.levels.map((l) => l.item)).toEqual(["edit"]);
    const opens = p.run!.result().events.filter((e) => e.type === "menu");
    expect(opens.map((e) => e.type === "menu" && [e.item, e.via])).toEqual([["file", "pointer"], ["edit", "pointer"]]);
  });
});

describe("подсказка", () => {
  it("× закрывает подсказку: событие hintclose, окошко исчезает", () => {
    const p = mount(exampleFull());
    for (let i = 0; i < 3; i += 1) atStage("click", 1800, 1150);
    expect(p.run!.hint()).not.toBeNull();
    const x = $<HTMLButtonElement>(".tbsim__hintx")!;
    expect(x.getAttribute("aria-label")).toBe("Закрыть подсказку");
    x.click();
    expect(p.run!.hint()).toBeNull();
    expect($(".tbsim__hint")).toBeNull();
    expect(p.run!.result().events.at(-1)).toMatchObject({ type: "hintclose" });
  });
});

describe("устройство и масштаб", () => {
  it("без устройства — выбрано под контейнер: в узком окне — ноутбук", () => {
    sized(root, 1148, 690 + 72 + 48);
    const p = mount(exampleTwoDevices());
    expect(p.run!.scene().id).toBe("home-l");
    p.run!.exit();
    expect(p.run!.result().device).toBe("laptop");
  });

  it("без размеров контейнера — первое устройство", () => {
    const p = mount(exampleTwoDevices());
    expect(p.run!.scene().id).toBe("home");
  });

  it("ниже нижнего предела — сцена на пределе, область прокручивается; выше верхнего — не растёт", () => {
    mount(exampleFull());
    const wrap = $(".tbsim__wrap")!;
    sized(wrap, 900 + 48, 560 + 48);
    window.dispatchEvent(new Event("resize"));
    expect(scaleOf()).toBeCloseTo(0.6);
    expect(wrap.classList.contains("is-scroll")).toBe(true);
    sized(wrap, 4000, 3000);
    window.dispatchEvent(new Event("resize"));
    expect(scaleOf()).toBeCloseTo(1.5);
    expect(wrap.classList.contains("is-scroll")).toBe(false);
  });
});
