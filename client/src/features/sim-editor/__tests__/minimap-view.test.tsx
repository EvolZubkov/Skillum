/**
 * @module features/sim-editor/__tests__/minimap-view
 * @description The minimap over the map (card 10.11, PLAN_sim_minimap.md, task 2): a block per scene and the frame of
 * the visible area; a click off the frame moves the view there, dragging the frame moves the view after it, the scale
 * stays; a press on the minimap never pans the map; the optimum lights its scenes; the «Переходы» view draws blocks of
 * its taller cards; the minimap is out of the tab order (general rules: no keyboard replacement of dragging). The window
 * keeps the toggle in the browser for every scenario, on by default (point 10 of the plan).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";
import { CARD_H, MapView } from "../map/map-view";
import { minimapSize } from "../map/minimap";
import { exampleFull } from "../../../../../tests/helpers/sim-example";
import { readShowMinimap, writeShowMinimap } from "../window/editor-window";

const BOX = { w: 800, h: 500 };

/** Gives every element of the test a field of {@link BOX}: jsdom lays nothing out. */
function sizeElements() {
  const w = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
  const h = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => BOX.w });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => BOX.h });
  return () => {
    if (w) Object.defineProperty(HTMLElement.prototype, "clientWidth", w);
    if (h) Object.defineProperty(HTMLElement.prototype, "clientHeight", h);
  };
}

let restore: () => void = () => {};
beforeEach(() => { restore = sizeElements(); });
afterEach(() => restore());

/**
 * Renders the map of the example with the minimap.
 *
 * @param extra - Props over the defaults.
 * @returns The container, the minimap drawing, the map size and a reader of the view.
 */
function mount(extra: Partial<React.ComponentProps<typeof MapView>> = {}) {
  const s = exampleFull();
  const v = s.variants[0];
  const r = render(
    <MapView scenario={s} device={v} selection={null} route={null} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} minimap {...extra} />,
  );
  const layer = r.container.querySelector<HTMLElement>(".tb-simed-map__layer")!;
  const map = { w: parseFloat(layer.style.width), h: parseFloat(layer.style.height) };
  const svg = r.container.querySelector<SVGSVGElement>(".tb-simed-minimap svg");
  const size = minimapSize(map);
  if (svg) vi.spyOn(svg, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: size.w, height: size.h, right: size.w, bottom: size.h, x: 0, y: 0, toJSON: () => ({}) } as DOMRect);
  const view = () => {
    const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\(([\d.]+)\)/.exec(layer.style.transform)!;
    return { x: +m[1], y: +m[2], scale: +m[3] };
  };
  const frame = () => {
    const f = r.container.querySelector(".tb-simed-minimap__view")!;
    return { x: +f.getAttribute("x")!, y: +f.getAttribute("y")!, w: +f.getAttribute("width")!, h: +f.getAttribute("height")! };
  };
  return { ...r, v, svg: svg!, map, k: size.w / map.w, view, frame };
}

describe("миникарта (10.11)", () => {
  it("блок на каждую сцену и рамка видимой области; выключена — её нет", () => {
    const { container, v, unmount } = mount();
    const mini = container.querySelector(".tb-simed-minimap");
    expect(mini?.getAttribute("aria-label")).toBe("Миникарта");
    expect(mini?.closest(".tb-simed-map")).toBeTruthy();
    expect(container.querySelectorAll(".tb-simed-minimap__node")).toHaveLength(v.scenes.length);
    expect(container.querySelectorAll(".tb-simed-minimap__view")).toHaveLength(1);
    unmount();
    const off = mount({ minimap: false });
    expect(off.container.querySelector(".tb-simed-minimap")).toBeNull();
  });

  it("клик мимо рамки ставит туда центр вида, масштаб тот же", () => {
    const { svg, view, frame, k, map } = mount();
    const before = view();
    // Fitted: the frame is the whole map; a scale of 100 % makes it a part of the map.
    expect(frame()).toEqual({ x: 0, y: 0, w: map.w, h: map.h });
    fireEvent.pointerDown(svg, { button: 0, clientX: map.w * k * 0.9, clientY: map.h * k * 0.9 });
    fireEvent.pointerUp(svg, { button: 0 });
    const after = view();
    expect(after.scale).toBe(before.scale);
    // The point of the map under the click stands in the centre of the field.
    expect((BOX.w / 2 - after.x) / after.scale).toBeCloseTo(map.w * 0.9, 3);
    expect((BOX.h / 2 - after.y) / after.scale).toBeCloseTo(map.h * 0.9, 3);
  });

  it("рамку тянут — вид идёт за ней, масштаб тот же; карта при этом не сдвигается", () => {
    const { container, svg, view, frame, k } = mount();
    // Into the map first, so the frame is a part of it.
    fireEvent.pointerDown(svg, { button: 0, clientX: 40, clientY: 30 });
    fireEvent.pointerUp(svg, { button: 0 });
    const start = view();
    const f = frame();
    const cx = (f.x + f.w / 2) * k;
    const cy = (f.y + f.h / 2) * k;
    fireEvent.pointerDown(svg, { button: 0, clientX: cx, clientY: cy });
    expect(view()).toEqual(start);
    // A move over the field of the map is not a pan: the press stayed on the minimap.
    fireEvent.pointerMove(container.querySelector(".tb-simed-map")!, { clientX: 500, clientY: 400 });
    expect(view()).toEqual(start);
    fireEvent.pointerMove(svg, { clientX: cx + 10, clientY: cy + 5 });
    fireEvent.pointerUp(svg, { button: 0 });
    const moved = view();
    expect(moved.scale).toBe(start.scale);
    expect(moved.x).toBeCloseTo(start.x - (10 / k) * start.scale, 3);
    expect(moved.y).toBeCloseTo(start.y - (5 / k) * start.scale, 3);
  });

  it("«Подсветить оптимум» подсвечивает сцены оптимума", () => {
    const { container } = mount({ optimum: { route: "toolbar", scenes: ["home", "form"] } });
    expect(container.querySelectorAll(".tb-simed-minimap__node.is-hl")).toHaveLength(2);
  });

  it("вид «Переходы»: блоки высотой карточек этого вида", () => {
    const { container } = mount({ transitions: { hidden: [] } });
    const card = container.querySelector<HTMLElement>("[data-scene]")!;
    expect(parseFloat(card.style.height)).toBeGreaterThan(CARD_H);
    expect(container.querySelector(".tb-simed-minimap__node")!.getAttribute("height")).toBe(String(parseFloat(card.style.height)));
  });

  it("миникарта вне порядка обхода", () => {
    const { container } = mount();
    const mini = container.querySelector(".tb-simed-minimap")!;
    expect(mini.querySelector("[tabindex], button, a, input")).toBeNull();
    expect(mini.hasAttribute("tabindex")).toBe(false);
  });
});

describe("миникарта в узком поле (10.38)", () => {
  /**
   * Gives the legend and the minimap widths: jsdom lays nothing out.
   *
   * @param legend - The width of the legend.
   * @returns The restore.
   */
  function widths(legend: number) {
    const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
      configurable: true,
      get(this: HTMLElement) { return this.classList.contains("tb-simed-maplegend") ? legend : this.classList.contains("tb-simed-minimap") ? 240 : 0; },
    });
    return () => { if (was) Object.defineProperty(HTMLElement.prototype, "offsetWidth", was); };
  }

  it("легенда и миникарта помещаются рядом в поле 800 px — миникарта внизу", () => {
    const back = widths(442);
    const { container } = mount({ transitions: { hidden: [] } });
    expect(container.querySelector(".tb-simed-minimap")!.classList.contains("tb-simed-minimap--top")).toBe(false);
    back();
  });

  it("не помещаются — миникарта в правом верхнем углу, легенда на месте", () => {
    const back = widths(600);
    const { container } = mount({ transitions: { hidden: [] } });
    expect(container.querySelector(".tb-simed-minimap")!.classList.contains("tb-simed-minimap--top")).toBe(true);
    expect(container.querySelector(".tb-simed-maplegend")?.closest(".tb-simed-map")).toBeTruthy();
    back();
  });

  it("поле карты без рамки, карточки не обрезаются: слой карты — в своей обрезке", () => {
    const { container } = mount();
    const map = container.querySelector(".tb-simed-map")!;
    expect(map.classList.contains("tb-simed-map--device")).toBe(true);
    expect(container.querySelector(".tb-simed-map__clip > .tb-simed-map__layer")).toBeTruthy();
    expect(container.querySelector(".tb-simed-map__clip .tb-simed-minimap, .tb-simed-map__clip .tb-simed-maplegend")).toBeNull();
  });
});

describe("память переключателя «Миникарта»", () => {
  it("по умолчанию включена, выключение переживает перезагрузку", () => {
    localStorage.removeItem("tb.simEditor.showMinimap");
    expect(readShowMinimap()).toBe(true);
    writeShowMinimap(false);
    expect(readShowMinimap()).toBe(false);
    writeShowMinimap(true);
    expect(readShowMinimap()).toBe(true);
  });
});
