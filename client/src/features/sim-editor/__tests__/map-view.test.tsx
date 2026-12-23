/**
 * @module features/sim-editor/__tests__/map-view
 * @description Stage Э8 (PLAN_sim_e8_map.md, tasks 2, 4 and 5): the map draws a card per scene and the lines of the
 * routes, a click on a line selects the milestone that makes it, a double click opens the second level; the second
 * level puts and takes milestones by a click on a zone, a field place or the entry; a recorded run becomes a route that
 * the same run then walks. «Ещё веха входа» puts a second entry milestone (decision 98). The end of a selected line drags to another card (card 10.7). On the second level (finding 7 of the Э8 acceptance) the legend names the marks, the field
 * places look as fields, a zone of an element hidden on entering is a dotted target, Esc goes from a milestone back to «Вехи в сцене», and that panel lists the milestones of the scene.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { analyzeRun } from "@shared/sim/analysis";
import { validateScenario } from "@shared/sim/validate";
import { addRoute } from "../document/routes";
import { mergeRecorded, routeIn, routeLines, toggleMilestone } from "../document/route-edit";
import { MapView } from "../map/map-view";
import { SceneLevel } from "../map/scene-level";
import { MilestonePanel, SceneMilestones, SceneRoutes, sceneMarksText } from "../inspector/route-panels";
import { recordedSteps, recordingScenario } from "../run/record";
import { archiveFilesOf, exampleFull } from "../../../../../tests/helpers/sim-example";
import { fillCard, saveAndConfirm, startRun, toCardByButton } from "../../../../../tests/helpers/sim-drive";

const MON = "monitor-wuxga";

describe("карта", () => {
  it("карточка на каждую сцену, линии маршрута; клик по линии выделяет веху, двойной клик открывает сцену", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const onSelect = vi.fn();
    const onOpen = vi.fn();
    const { container } = render(
      <MapView scenario={s} device={v} selection={null} route="toolbar" pending={null} onSelect={onSelect} onOpenScene={onOpen} onLink={vi.fn()} />,
    );
    expect(container.querySelectorAll("[data-scene]")).toHaveLength(v.scenes.length);
    const hits = container.querySelectorAll(".tb-simed-mapline__hit");
    expect(hits.length).toBeGreaterThan(0);
    fireEvent.click(hits[0]);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ kind: "milestone", device: MON, route: "toolbar" }));
    fireEvent.doubleClick(screen.getByRole("button", { name: "Сцена «Карточка документа»" }));
    expect(onOpen).toHaveBeenCalledWith("form");
    // The route drawn alone: the legend over the map names it and no other route (finding 6 of the Э8 acceptance).
    const legend = container.querySelector(".tb-simed-maplegend");
    expect(legend?.closest(".tb-simed-map")).toBeTruthy();
    expect(legend?.querySelectorAll(".tb-simed-legend")).toHaveLength(1);
    expect(legend?.textContent).toContain(v.routes!.find((r) => r.id === "toolbar")!.title);
  });

  it("выделенная сцена получает точку для стрелки нового перехода", () => {
    const s = exampleFull();
    const { container } = render(
      <MapView scenario={s} device={s.variants[0]} selection={{ kind: "scene", device: MON, scene: "home" }} route={null} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} />,
    );
    expect(container.querySelectorAll("[data-link-from]")).toHaveLength(1);
    expect(container.querySelector("[data-link-from]")?.getAttribute("data-link-from")).toBe("home");
  });
});

describe("слои маршрутов на карте (10.13)", () => {
  it("скрытый маршрут не рисуется и пропадает из легенды", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const all = v.routes!;
    const hidden = all.find((r) => r.id === "toolbar")!;
    const { container } = render(
      <MapView scenario={s} device={v} selection={null} route={null} off={[hidden.id]} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} />,
    );
    const legend = container.querySelector(".tb-simed-maplegend")!;
    expect(legend.querySelectorAll(".tb-simed-legend")).toHaveLength(all.length - 1);
    expect(legend.textContent).not.toContain(hidden.title);
    const drawn = container.querySelectorAll(".tb-simed-mapline__hit").length;
    const expected = all.filter((r) => r.id !== hidden.id).reduce((n, r) => n + routeLines(s, MON, r).length, 0);
    expect(drawn).toBe(expected);
  });
});

describe("оптимум на карте (10.10)", () => {
  it("маршрут-оптимум выделен, другие маршруты и сцены вне его пути бледнеют, легенда называет оптимум", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const opt = v.routes!.find((r) => r.id === "toolbar")!;
    const scenes = v.scenes.slice(0, 3).map((x) => x.id);
    const { container } = render(
      <MapView scenario={s} device={v} selection={null} route={null} optimum={{ route: opt.id, scenes }} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} />,
    );
    const hl = container.querySelectorAll(".tb-simed-mapline.is-hl").length;
    expect(hl).toBe(routeLines(s, MON, opt).length);
    expect(container.querySelectorAll(".tb-simed-mapline.is-faded").length).toBeGreaterThan(0);
    const faded = [...container.querySelectorAll(".tb-simed-mapcard.is-faded")].map((c) => c.getAttribute("data-scene"));
    expect(faded).toHaveLength(v.scenes.length - scenes.length);
    expect(faded.some((id) => scenes.includes(id!))).toBe(false);
    const legend = container.querySelector(".tb-simed-maplegend")!.textContent;
    expect(legend).toContain(`оптимум — маршрут «${opt.title}»`);
    expect(legend).toContain("другие маршруты");
  });
});

describe("конец выделенной линии (10.7)", () => {
  it("у выделенной линии есть конец; отпущенный на другой сцене, он просит действие для новой пары", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const route = routeIn(s, MON, "toolbar")!;
    const line = routeLines(s, MON, route)[0];
    const onRelink = vi.fn();
    const { container } = render(
      <MapView scenario={s} device={v} selection={{ kind: "milestone", device: MON, route: route.id, milestone: line.milestone }} route={route.id} pending={null} onSelect={vi.fn()} onOpenScene={vi.fn()} onLink={vi.fn()} onRelink={onRelink} />,
    );
    const ends = container.querySelectorAll<HTMLElement>("[data-relink]");
    expect(ends).toHaveLength(1);
    const other = v.scenes.find((x) => x.id !== line.from && x.id !== line.to)!;
    const card = container.querySelector<HTMLElement>(`[data-scene="${other.id}"]`)!;
    const map = container.querySelector<HTMLElement>(".tb-simed-map")!;
    const was = document.elementFromPoint;
    document.elementFromPoint = () => card;
    try {
      fireEvent.pointerDown(ends[0], { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
      fireEvent.pointerMove(map, { pointerId: 1, clientX: 50, clientY: 50 });
      fireEvent.pointerUp(map, { pointerId: 1, clientX: 50, clientY: 50 });
    } finally {
      document.elementFromPoint = was;
    }
    expect(onRelink).toHaveBeenCalledWith(route.id, line.milestone, line.from, other.id, { x: 50, y: 50 });
  });
});

describe("вторая веха входа (решение 98)", () => {
  it("«Ещё веха входа» в свойствах вехи входа ставит новую и выделяет её", () => {
    const base = addRoute(exampleFull(), MON)!;
    const put = toggleMilestone(base.scenario, MON, base.id, "form", "enter")!;
    const v = put.scenario.variants[0];
    const route = routeIn(put.scenario, MON, base.id)!;
    const m = route.milestones.find((x) => x.id === put.id)!;
    let doc = put.scenario;
    const apply = vi.fn((_label: string, run: (d: Scenario) => Scenario | null) => { doc = run(doc) ?? doc; });
    const onSelect = vi.fn();
    render(<MilestonePanel scenario={put.scenario} device={v} route={route} milestone={m} apply={apply} onSelect={onSelect} />);
    fireEvent.click(screen.getByRole("button", { name: "Ещё веха входа" }));
    const after = routeIn(doc, MON, base.id)!;
    expect(after.milestones.filter((x) => x.scene === "form" && x.on === "enter")).toHaveLength(2);
    const added = after.milestones.find((x) => x.on === "enter" && x.id !== m.id)!;
    expect(onSelect).toHaveBeenCalledWith({ kind: "milestone", device: MON, route: base.id, milestone: added.id });
  });
});

describe("вехи всех маршрутов на втором уровне (10.23)", () => {
  it("флажки всех показанных маршрутов своими цветами, на одной цели — рядом; клик по цели спрашивает маршрут", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const routes = v.routes!.filter((r) => r.milestones.some((m) => m.scene === "form"));
    expect(routes.length).toBeGreaterThan(1);
    const colors = ["red", "blue", "green", "orange", "purple"];
    const others = routes.map((r, i) => ({ route: r, color: colors[i] }));
    const onAsk = vi.fn();
    const onToggle = vi.fn();
    const { container } = render(
      <SceneLevel scenario={s} device={v} scene="form" route={null} color="red" others={others} onAsk={onAsk} selection={null} onSelect={vi.fn()} onToggle={onToggle} onLink={vi.fn()} onBack={vi.fn()} />,
    );
    const flags = [...container.querySelectorAll<HTMLElement>(".tb-simed-level__flag")];
    const expected = routes.reduce((n, r) => n + r.milestones.filter((m) => m.scene === "form").length, 0);
    expect(flags).toHaveLength(expected);
    expect(new Set(flags.map((f) => f.style.getPropertyValue("--tb-route"))).size).toBe(routes.length);
    // No two flags stand on one spot.
    const spots = flags.map((f) => `${f.style.left}/${f.style.top}`);
    expect(new Set(spots).size).toBe(spots.length);
    // The legend names every route shown.
    const legend = container.querySelector(".tb-simed-scenelegend")!.textContent;
    for (const r of routes) expect(legend).toContain(r.title);
    const target = container.querySelector<HTMLButtonElement>(".tb-simed-level__target")!;
    expect(target.disabled).toBe(false);
    fireEvent.click(target);
    expect(onAsk).toHaveBeenCalledWith(expect.anything(), target.getAttribute("aria-label"), expect.anything());
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("панель «Вехи маршрутов в сцене»: строка на маршрут с числом вех, клик открывает маршрут", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const shown = v.routes!.map((r) => r.id);
    const onSelect = vi.fn();
    render(<SceneRoutes scenario={s} device={v} scene="form" shown={shown.slice(1)} onSelect={onSelect} />);
    expect(screen.queryByRole("button", { name: `Маршрут «${v.routes![0].title}»` })).toBeNull();
    const r = v.routes![1];
    const row = screen.getByRole("button", { name: `Маршрут «${r.title}»` });
    const n = r.milestones.filter((m) => m.scene === "form").length;
    expect(row.textContent).toContain(sceneMarksText(n, (r.traps ?? []).filter((t) => t.scene === "form").length));
    fireEvent.click(row);
    expect(onSelect).toHaveBeenCalledWith({ kind: "route", device: MON, route: r.id });
    expect(screen.getByText("Клик по зоне или полю ставит веху: сначала редактор спросит, для какого маршрута.")).toBeTruthy();
  });

  it("число вех словами", () => {
    expect(sceneMarksText(0, 0)).toBe("вех нет");
    expect(sceneMarksText(1, 0)).toBe("1 веха");
    expect(sceneMarksText(3, 0)).toBe("3 вехи");
    expect(sceneMarksText(5, 1)).toBe("5 вех и провал");
    expect(sceneMarksText(11, 2)).toBe("11 вех и 2 провала");
    expect(sceneMarksText(21, 5)).toBe("21 веха и 5 провалов");
  });
});

describe("второй уровень", () => {
  it("клик по зоне, полю и входу ставит веху выбранного маршрута; без маршрута и показанных маршрутов цели погашены", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const route = routeIn(s, MON, "toolbar")!;
    const onToggle = vi.fn();
    const { rerender } = render(
      <SceneLevel scenario={s} device={v} scene="form" route={route} color="red" selection={null} onSelect={vi.fn()} onToggle={onToggle} onLink={vi.fn()} onBack={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Сохранить и закрыть" }));
    expect(onToggle).toHaveBeenLastCalledWith({ zone: "form-save-close" });
    // The milestones of the route on the card stand as flags: «Рег. номер», «Тема», «Исполнитель», «Сохранить и закрыть».
    expect(screen.getAllByRole("button", { name: /^Веха «/ })).toHaveLength(route.milestones.filter((m) => m.scene === "form").length);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Вход на сцену" }), { button: 0, pointerId: 1 });
    fireEvent.pointerUp(screen.getByRole("button", { name: "Вход на сцену" }), { button: 0, pointerId: 1 });
    expect(onToggle).toHaveBeenLastCalledWith("enter");
    rerender(
      <SceneLevel scenario={s} device={v} scene="form" route={null} color="red" selection={null} onSelect={vi.fn()} onToggle={onToggle} onLink={vi.fn()} onBack={vi.fn()} />,
    );
    expect((screen.getByRole("button", { name: "Сохранить и закрыть" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Маршруты скрыты слоями карты/)).toBeTruthy();
  });

  it("Esc и «Карта» в крошках возвращают на карту", () => {
    const s = exampleFull();
    const onBack = vi.fn();
    render(
      <SceneLevel scenario={s} device={s.variants[0]} scene="form" route={null} color="red" selection={null} onSelect={vi.fn()} onToggle={vi.fn()} onLink={vi.fn()} onBack={onBack} />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Карта"));
    expect(onBack).toHaveBeenCalledTimes(2);
  });
});

describe("второй уровень: легенда, поля и «Вехи в сцене»", () => {
  it("легенда меток, места полей как поля холста; Esc с выделенной вехой возвращает к маршруту", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const route = routeIn(s, MON, "toolbar")!;
    const m = route.milestones.find((x) => x.scene === "form")!;
    const onSelect = vi.fn();
    const onBack = vi.fn();
    const { container } = render(
      <SceneLevel scenario={s} device={v} scene="form" route={route} color="red" selection={{ kind: "milestone", device: MON, route: route.id, milestone: m.id }} onSelect={onSelect} onToggle={vi.fn()} onLink={vi.fn()} onBack={onBack} />,
    );
    const legend = container.querySelector(".tb-simed-scenelegend")!;
    for (const word of [route.title, "веха", "вход в сцену", "выход из сцены", "следующая веха"]) expect(legend.textContent).toContain(word);
    expect(container.querySelectorAll(".tb-simed-level__target--field").length).toBeGreaterThan(0);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onSelect).toHaveBeenCalledWith({ kind: "route", device: MON, route: route.id });
    expect(onBack).not.toHaveBeenCalled();
  });

  it("место поля под окном, нарисованным после формы, — не цель, пока на нём нет вехи (карточка 5.4)", () => {
    const s = exampleFull();
    const route = routeIn(s, MON, "toolbar")!;
    const fieldsOf = (c: HTMLElement) => [...c.querySelectorAll(".tb-simed-level__target--field")].map((b) => b.getAttribute("aria-label"));
    const level = (sc: Scenario, r: typeof route) => render(
      <SceneLevel scenario={sc} device={sc.variants[0]} scene="form-dir" route={r} color="red" selection={null} onSelect={vi.fn()} onToggle={vi.fn()} onLink={vi.fn()} onBack={vi.fn()} />,
    ).container;
    // The dialog of the directory covers every field of the card.
    expect(fieldsOf(level(s, route))).toEqual([]);
    // A milestone already on a covered place keeps it on the map, or the milestone would be lost from sight.
    const marked = toggleMilestone(s, MON, route.id, "form-dir", { field: "corr" })!.scenario;
    const title = s.fields!.find((f) => f.id === "corr")!.title;
    expect(fieldsOf(level(marked, routeIn(marked, MON, "toolbar")!))).toEqual([title]);
  });

  it("зона скрытого при входе элемента — цель с точечной рамкой, подсказкой и пунктом легенды", () => {
    const base = exampleFull();
    const v0 = base.variants[0];
    const form = v0.scenes.find((x) => x.id === "form")!;
    const media = form.elements?.[0]?.media ?? base.media[0].id;
    const scene = {
      ...form,
      elements: [...(form.elements ?? []), { id: "popup", media, x: 100, y: 100, w: 200, h: 100, hidden: true }],
      zones: [...(form.zones ?? []), { id: "popup-ok", title: "Выбрать", x: 120, y: 120, w: 60, h: 30, element: "popup" }],
    };
    const s: Scenario = { ...base, variants: [{ ...v0, scenes: v0.scenes.map((x) => (x.id === "form" ? scene : x)) }, ...base.variants.slice(1)] };
    const route = routeIn(s, MON, "toolbar")!;
    const onToggle = vi.fn();
    const { container } = render(
      <SceneLevel scenario={s} device={s.variants[0]} scene="form" route={route} color="red" selection={null} onSelect={vi.fn()} onToggle={onToggle} onLink={vi.fn()} onBack={vi.fn()} />,
    );
    const later = container.querySelectorAll<HTMLButtonElement>(".tb-simed-level__target--later");
    expect(later).toHaveLength(1);
    expect(later[0].title).toContain("элемент «popup» скрыт при входе на сцену");
    expect(container.querySelector(".tb-simed-scenelegend")?.textContent).toContain("зона скрытого элемента");
    fireEvent.click(later[0]);
    expect(onToggle).toHaveBeenCalledWith({ zone: "popup-ok" });
  });

  it("«Вехи в сцене» перечисляет вехи сцены с их видом; клик по строке выделяет веху", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const route = routeIn(s, MON, "toolbar")!;
    const mine = route.milestones.filter((x) => x.scene === "form");
    const onSelect = vi.fn();
    render(<SceneMilestones scenario={s} device={v} route={route} scene="form" onSelect={onSelect} />);
    expect(screen.getByText("Вехи в сцене")).toBeTruthy();
    const rows = screen.getAllByRole("button");
    expect(rows).toHaveLength(mine.length);
    expect(screen.getAllByText("ввод в поле").length).toBeGreaterThan(0);
    fireEvent.click(rows[0]);
    expect(onSelect).toHaveBeenCalledWith({ kind: "milestone", device: MON, route: route.id, milestone: mine[0].id });
  });
});

describe("запись маршрута", { timeout: 60_000 }, () => {
  it("прогон без маршрутов, его действия — вехи нового маршрута; тот же прогон этот маршрут проходит", () => {
    const base = addRoute(exampleFull(), MON)!;
    const rec: Scenario = recordingScenario(base.scenario, MON);
    const { run } = startRun(rec);
    toCardByButton(run);
    fillCard(run);
    saveAndConfirm(run);
    const result = run.result();
    const steps = recordedSteps(result.events, base.scenario.variants[0]);
    const merged = mergeRecorded(base.scenario, MON, base.id, steps)!;
    expect(merged.added).toBe(steps.length);
    const out = validateScenario(merged.scenario, { mode: "archive", files: archiveFilesOf(merged.scenario) });
    expect(out.issues.filter((x) => x.level === "error" && x.where.kind === "route" && x.where.route === base.id)).toEqual([]);
    // The same run on the scenario with only the new route: the run walks it.
    const only: Scenario = { ...merged.scenario, variants: merged.scenario.variants.map((v) => ({ ...v, routes: v.routes!.filter((r) => r.id === base.id) })) };
    const { run: again } = startRun(only);
    toCardByButton(again);
    fillCard(again);
    saveAndConfirm(again);
    const replay = again.result();
    expect(replay.outcome).toBe("success");
    expect(analyzeRun(only, replay).route?.id).toBe(base.id);
  });
});
