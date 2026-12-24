/**
 * @module features/sim-editor/__tests__/transitions-view
 * @description Step 1 of PLAN_sim_transitions.md (decision 126; cards 6.16, 10.31–10.37): the «Переходы» view of the map
 * — lines per pair, counters of the cards, warnings of the checks, the filter that hides transitions and never the
 * counters, the selected scene and the selected pair; the panel of a pair; the sections «Входы на сцену» and «Выходы со
 * сцены»; the layer of entries and exits on the canvas and on the second level of the map; the memory of the view.
 */
import { describe, expect, it, vi } from "vitest";
import { act, createRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { deviceTransitions } from "@shared/sim/transitions";
import { MapView, type MapViewHandle } from "../map/map-view";
import { SceneLevel } from "../map/scene-level";
import { TransitionsLevel } from "../map/transitions-level";
import {
  cardFacts, cardTexts, filterTransitions, hiddenChips, HIDE_COND, HIDE_PLAIN, hideStage, liveHidden, toggleHidden, transitionLines,
} from "../map/transition-view";
import { ExitsLayer, placeRows } from "../canvas/exits-layer";
import { PairPanel, SceneTransitions, transitionCondition, transitionMark } from "../inspector/transition-panels";
import { inspectorHead } from "../inspector/inspector";
import { selectionExists } from "../document/editor-state";
import { readMapViews, writeMapViews } from "../window/editor-window";
import { exampleFull } from "../../../../../tests/helpers/sim-example";

const MON = "monitor-wuxga";
const fresh = (): Scenario => structuredClone(exampleFull());
const dev = (s: Scenario) => s.variants[0];
const scene = (s: Scenario, id: string) => dev(s).scenes.find((x) => x.id === id)!;

/** The reference scenario with «Входящие · удалить?» without transitions and nothing leading to «Исходящие» (card 10.37). */
function broken(): Scenario {
  const s = fresh();
  const del = scene(s, "list-delete");
  for (const z of del.zones ?? []) { z.branches = []; delete z.otherwise; }
  for (const k of del.keys ?? []) { k.branches = []; delete k.otherwise; }
  for (const sc of dev(s).scenes) {
    const drop = (r?: { branches?: { effects: unknown[] }[]; otherwise?: unknown[] }) => {
      if (!r) return;
      for (const b of r.branches ?? []) b.effects = b.effects.filter((e) => (e as { goto?: string }).goto !== "outgoing");
      if (r.otherwise) r.otherwise = r.otherwise.filter((e) => (e as { goto?: string }).goto !== "outgoing");
    };
    drop(sc.onEnter);
    (sc.zones ?? []).forEach(drop);
    (sc.keys ?? []).forEach(drop);
    (sc.fields ?? []).forEach((f) => drop(f.onCommit));
    (sc.menus ?? []).forEach((m) => Object.values(m.override ?? {}).forEach(drop));
  }
  for (const m of s.menus ?? []) m.items.forEach(drop2);
  return s;
  function drop2(i: { branches?: { effects: unknown[] }[]; otherwise?: unknown[] }) {
    for (const b of i.branches ?? []) b.effects = b.effects.filter((e) => (e as { goto?: string }).goto !== "outgoing");
    if (i.otherwise) i.otherwise = i.otherwise.filter((e) => (e as { goto?: string }).goto !== "outgoing");
  }
}

describe("модель вида «Переходы»", () => {
  it("линия на пару, направления и пунктир; фильтр отбирает переходы, а не пары", () => {
    const s = fresh();
    const v = dev(s);
    const dt = deviceTransitions(s, v);
    const lines = transitionLines(dt.all, v);
    expect(lines.every((l) => l.a !== l.b)).toBe(true);
    const pairs = new Set(lines.map((l) => `${l.a}>${l.b}`));
    expect(pairs.size).toBe(lines.length);
    const both = lines.find((l) => l.forward && l.back);
    expect(both).toBeTruthy();
    // Hiding the conditional transitions keeps only solid lines and drops pairs that had nothing else.
    const plain = transitionLines(filterTransitions(dt.all, [HIDE_COND], v), v);
    expect(plain.every((l) => !l.dashed)).toBe(true);
    expect(plain.length).toBeLessThanOrEqual(lines.length);
    expect(transitionLines(filterTransitions(dt.all, [HIDE_COND, HIDE_PLAIN], v), v)).toEqual([]);
  });

  it("снятый этап скрывает линии с его сценами; плашки «Скрыто:» в порядке меню, пропавший этап выпадает", () => {
    const s = fresh();
    s.stages = [{ id: "st1", title: "Начало работы" }, { id: "st2", title: "Регистрация" }];
    scene(s, "home").stage = "st1";
    scene(s, "list").stage = "st1";
    const v = dev(s);
    const dt = deviceTransitions(s, v);
    const kept = transitionLines(filterTransitions(dt.all, [hideStage("st1")], v), v);
    expect(kept.some((l) => [l.a, l.b].some((id) => id === "home" || id === "list"))).toBe(false);
    expect(kept.length).toBeGreaterThan(0);
    expect(hiddenChips([hideStage("st1"), HIDE_COND, "stage:gone"], s).map((c) => c.label)).toEqual([
      "переходы с условием, «иначе», задержкой", "этап «Начало работы»",
    ]);
    expect(liveHidden(["stage:gone", HIDE_PLAIN], s)).toEqual([HIDE_PLAIN]);
    expect(toggleHidden([HIDE_PLAIN], HIDE_PLAIN)).toEqual([]);
    expect(toggleHidden([], HIDE_COND)).toEqual([HIDE_COND]);
  });

  it("счётчики карточки: входов · выходов, финал и провал при входе", () => {
    const s = fresh();
    const dt = deviceTransitions(s, dev(s));
    expect(cardTexts(cardFacts(dt, "done"))).toEqual({ ins: expect.stringMatching(/^входов [1-9]/), outs: "финал" });
    expect(cardTexts(cardFacts(dt, "deleted")).outs).toBe("провал при входе");
    const home = cardFacts(dt, "home");
    expect(home.unreachable).toBe(false);
    expect(home.deadEnd).toBe(false);
    expect(home.outs).toBeGreaterThan(0);
  });

  it("тупик и недостижимая — по проверкам, а не по нулям (10.37)", () => {
    const s = broken();
    const dt = deviceTransitions(s, dev(s));
    expect(cardFacts(dt, "list-delete").deadEnd).toBe(true);
    expect(cardFacts(dt, "outgoing").unreachable).toBe(true);
    expect(cardFacts(dt, "home").unreachable).toBe(false);
  });
});

describe("карта в виде «Переходы»", () => {
  it("нейтральные линии вместо маршрутов, счётчики на карточках, своя легенда; клик по линии выделяет пару", () => {
    const s = fresh();
    const v = dev(s);
    const onSelect = vi.fn();
    const { container } = render(
      <MapView scenario={s} device={v} selection={null} route={null} pending={null} onSelect={onSelect} onOpenScene={vi.fn()} onLink={vi.fn()} transitions={{ hidden: [] }} />,
    );
    expect(container.querySelectorAll(".tb-simed-mapline")).toHaveLength(0);
    const lines = container.querySelectorAll(".tb-simed-transline");
    expect(lines.length).toBe(transitionLines(deviceTransitions(s, v).all, v).length);
    const done = screen.getByRole("button", { name: "Сцена «Документ зарегистрирован»" });
    expect(done.querySelector(".tb-simed-mapcard__meta")?.textContent).toMatch(/входов \d+·финал/);
    expect(container.querySelector(".tb-simed-maplegend")?.textContent).toContain("тупик или недостижимая сцена");
    fireEvent.click(container.querySelectorAll(".tb-simed-mapline__hit")[0]);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ kind: "scenePair", device: MON }));
  });

  it("выделенная сцена приглушает несвязанные; выделенная пара — акцент; скрытая фильтром теряет выделение", () => {
    const s = fresh();
    const v = dev(s);
    const { container, rerender } = render(
      <MapView scenario={s} device={v} selection={{ kind: "scene", device: MON, scene: "done" }} route={null} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} transitions={{ hidden: [] }} />,
    );
    expect(container.querySelectorAll(".tb-simed-mapcard.is-faded").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(".tb-simed-transline.is-hl").length).toBeGreaterThan(0);
    const line = transitionLines(deviceTransitions(s, v).all, v)[0];
    const onClear = vi.fn();
    rerender(
      <MapView scenario={s} device={v} selection={{ kind: "scenePair", device: MON, a: line.a, b: line.b }} route={null} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} transitions={{ hidden: [] }} onClearSelection={onClear} />,
    );
    expect(container.querySelectorAll(".tb-simed-transline.is-selected")).toHaveLength(1);
    expect(onClear).not.toHaveBeenCalled();
    rerender(
      <MapView scenario={s} device={v} selection={{ kind: "scenePair", device: MON, a: line.a, b: line.b }} route={null} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} transitions={{ hidden: [HIDE_COND, HIDE_PLAIN] }} onClearSelection={onClear} />,
    );
    expect(onClear).toHaveBeenCalled();
  });

  it("тупик и недостижимая сцена — счётчик в цвете предупреждения с подсказкой", () => {
    const s = broken();
    render(<MapView scenario={s} device={dev(s)} selection={null} route={null} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} transitions={{ hidden: [] }} />);
    const del = screen.getByRole("button", { name: `Сцена «${scene(s, "list-delete").title}»` });
    expect(del.querySelector(".tb-simed-mapcard__warn")?.getAttribute("title")).toBe("Тупик: отсюда не дойти ни до финала, ни до провала");
    const out = screen.getByRole("button", { name: `Сцена «${scene(s, "outgoing").title}»` });
    expect(out.querySelector(".tb-simed-mapcard__warn")?.getAttribute("title")).toBe("Недостижима: от старта сюда не ведёт ни один путь");
  });
});

describe("свойства: входы и выходы, пара сцен", () => {
  it("разделы сцены: старт прогона, входы со счётом событий, выходы с условиями", () => {
    const s = fresh();
    const v = dev(s);
    render(<SceneTransitions scenario={s} device={v} scene="home" />);
    expect(screen.getByText("Старт прогона")).toBeTruthy();
    expect(screen.getByText("Выходы со сцены")).toBeTruthy();
    expect(screen.queryByText("Выходов нет: со сцены нельзя уйти")).toBeNull();
  });

  it("пустые разделы называют, чего нет", () => {
    const s = broken();
    render(<SceneTransitions scenario={s} device={dev(s)} scene="outgoing" />);
    expect(screen.getByText("Входов нет: на сцену нельзя попасть")).toBeTruthy();
    const s2 = broken();
    render(<SceneTransitions scenario={s2} device={dev(s2)} scene="list-delete" />);
    expect(screen.getByText("Выходов нет: со сцены нельзя уйти")).toBeTruthy();
  });

  it("пара: раздел на направление, «Открыть …» ведёт на холст первой сцены; заголовок и проверка выделения", () => {
    const s = fresh();
    const v = dev(s);
    const line = transitionLines(deviceTransitions(s, v).all, v).find((l) => l.forward && l.back)!;
    const onOpen = vi.fn();
    render(<PairPanel scenario={s} device={v} a={line.a} b={line.b} onOpenScene={onOpen} />);
    const title = (id: string) => v.scenes.find((x) => x.id === id)!.title!;
    expect(screen.getByText(`Из «${title(line.a)}»`)).toBeTruthy();
    expect(screen.getByText(`Из «${title(line.b)}»`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `Открыть «${title(line.a)}»` }));
    expect(onOpen).toHaveBeenCalledWith(line.a);
    const sel = { kind: "scenePair" as const, device: MON, a: line.a, b: line.b };
    expect(inspectorHead(s, sel)).toEqual({ parent: "Карта › Переход", title: `${title(line.a)} ⇄ ${title(line.b)}` });
    expect(selectionExists(s, sel)).toBe(true);
    expect(selectionExists(s, { ...sel, b: "nope" })).toBe(false);
  });

  it("условие и пометка связи: «иначе», «если», задержка", () => {
    const s = fresh();
    const t = deviceTransitions(s, dev(s)).all.find((x) => x.from === "deleted")!;
    expect(transitionCondition(s, t)).toBe("через 0,8 с");
    expect(transitionMark(t)).toBe("0,8 с");
    expect(transitionMark({ ...t, branch: "otherwise", delayMs: undefined })).toBe("иначе");
    expect(transitionMark({ ...t, when: { filled: ["x"] }, delayMs: 300 })).toBe("если · 0,3 с");
  });
});

describe("слой входов и выходов", () => {
  it("плашки раскладываются по высоте источников, не ближе ряда, и уходят ниже кадра, когда не помещаются", () => {
    const rows = placeRows([{ key: "a", y: 500 }, { key: "b", y: 505 }, { key: "c", y: 10 }], 1200, 60, 20);
    expect([rows.get("c"), rows.get("a"), rows.get("b")]).toEqual([20, 500, 560]);
    const many = placeRows(Array.from({ length: 30 }, (_, i) => ({ key: String(i), y: 1100 })), 1200, 60, 20);
    expect(many.get("0")).toBe(20);
    expect(many.get("29")).toBe(20 + 29 * 60);
  });

  it("на холсте: выходы справа со счётчиком, входы слева, двойной клик по плашке открывает сцену", () => {
    const s = fresh();
    const v = dev(s);
    const onOpen = vi.fn();
    const { container } = render(
      <ExitsLayer scenario={s} device={v} scene={scene(s, "list")} size={{ w: 1920, h: 1200 }} scale={0.5} style={{}} gutter={{ left: 192, right: 192, bottom: 56 }} openOn="dblclick" onOpenScene={onOpen} />,
    );
    const exits = container.querySelectorAll(".tb-simed-exit");
    expect(exits).toHaveLength(4);
    const form = Array.from(exits).find((e) => e.textContent?.startsWith(scene(s, "form").title!))!;
    expect(form.querySelector(".tb-simed-exit__count")?.textContent).toBe("4");
    fireEvent.doubleClick(form);
    expect(onOpen).toHaveBeenCalledWith("form");
    expect(container.querySelectorAll(".tb-simed-entry").length).toBeGreaterThan(0);
    expect(container.querySelectorAll(".tb-simed-exits__key")).toHaveLength(1);
  });

  it("стартовая сцена — «Старт прогона» первой плашкой слева; провал — красная плашка", () => {
    const s = fresh();
    const v = dev(s);
    const { container } = render(
      <ExitsLayer scenario={s} device={v} scene={scene(s, "home")} size={{ w: 1920, h: 1200 }} scale={0.5} style={{}} gutter={{ left: 192, right: 192, bottom: 56 }} openOn="dblclick" onOpenScene={vi.fn()} />,
    );
    expect(container.querySelector(".tb-simed-entry")?.textContent).toBe("Старт прогона");
    const { container: c2 } = render(
      <ExitsLayer scenario={s} device={v} scene={scene(s, "deleted")} size={{ w: 1920, h: 1200 }} scale={0.5} style={{}} gutter={{ left: 192, right: 192, bottom: 56 }} openOn="dblclick" onOpenScene={vi.fn()} />,
    );
    expect(c2.querySelector(".tb-simed-exit--fail")).toBeTruthy();
    expect(c2.querySelector(".tb-simed-exitmark")?.textContent).toBe("0,8 с");
  });

  it("второй уровень в виде «Переходы»: клик по плашке выхода — та сцена, «Карта» — назад", () => {
    const s = fresh();
    const onOpen = vi.fn();
    const onBack = vi.fn();
    const { container } = render(<TransitionsLevel scenario={s} device={dev(s)} scene="list" onOpenScene={onOpen} onBack={onBack} />);
    const exit = container.querySelector<HTMLElement>(".tb-simed-exit--goto")!;
    fireEvent.click(exit);
    expect(onOpen).toHaveBeenCalled();
    expect(container.querySelector(".tb-simed-level__flag")).toBeNull();
    fireEvent.click(within(container.querySelector("nav")!).getByText("Карта"));
    expect(onBack).toHaveBeenCalled();
  });

  it("легенда — внизу, под строкой сцены, строки подсказки нет (10.34, К9)", () => {
    const s = fresh();
    const { container } = render(<TransitionsLevel scenario={s} device={dev(s)} scene="list" onOpenScene={vi.fn()} onBack={vi.fn()} />);
    const level = container.querySelector(".tb-simed-level")!;
    expect(level.lastElementChild?.classList.contains("tb-simed-scenelegend")).toBe(true);
    expect(level.textContent).not.toContain("Esc — к карте");
  });

  it("масштаб обоих вторых уровней: вписано, «+» и «−» шагают, «Вписать» возвращает, панель узнаёт масштаб (К9)", () => {
    const s = fresh();
    for (const view of ["transitions", "routes"] as const) {
      const handle = createRef<MapViewHandle>();
      const onScale = vi.fn();
      const { container, unmount } = view === "transitions"
        ? render(<TransitionsLevel scenario={s} device={dev(s)} scene="list" onOpenScene={vi.fn()} onBack={vi.fn()} handle={handle} onScale={onScale} />)
        : render(<SceneLevel scenario={s} device={dev(s)} scene="list" route={null} color="red" selection={null} onSelect={vi.fn()} onToggle={vi.fn()} onLink={vi.fn()} onBack={vi.fn()} handle={handle} onScale={onScale} />);
      const fitted = onScale.mock.calls.at(-1)![0] as number;
      act(() => handle.current!.zoom(1));
      const bigger = onScale.mock.calls.at(-1)![0] as number;
      expect(bigger).toBeGreaterThan(fitted);
      expect(container.querySelector(".tb-simed-level__stage.is-zoomed")).toBeTruthy();
      act(() => handle.current!.zoomTo(1.5));
      expect(onScale.mock.calls.at(-1)![0]).toBe(1.5);
      expect((container.querySelector(".tb-simed-level__frame") as HTMLElement).style.width).toBe(`${1920 * 1.5}px`);
      act(() => handle.current!.fit());
      expect(onScale.mock.calls.at(-1)![0]).toBe(fitted);
      expect(container.querySelector(".tb-simed-level__stage.is-zoomed")).toBeNull();
      unmount();
    }
  });
});

describe("память вида карты", () => {
  it("вид и фильтр — по вопросу и устройству; мусор отбрасывается", () => {
    localStorage.clear();
    writeMapViews("q1", { [MON]: { kind: "transitions", hidden: [HIDE_COND] } });
    writeMapViews("q2", { [MON]: { kind: "routes", hidden: [] } });
    expect(readMapViews("q1")).toEqual({ [MON]: { kind: "transitions", hidden: [HIDE_COND] } });
    localStorage.setItem("tb.simEditor.mapView", JSON.stringify({ q3: { d: { kind: "x", hidden: [1, "plain"] } } }));
    expect(readMapViews("q3")).toEqual({ d: { kind: "routes", hidden: ["plain"] } });
    expect(readMapViews("none")).toEqual({});
  });
});
