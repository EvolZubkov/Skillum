/**
 * @module features/sim-editor/__tests__/map-view
 * @description Stage Э8 (PLAN_sim_e8_map.md, tasks 2, 4 and 5): the map draws a card per scene and the lines of the
 * routes, a click on a line selects the milestone that makes it, a double click opens the second level; the second
 * level puts and takes milestones by a click on a zone, a field place or the entry; a recorded run becomes a route that
 * the same run then walks.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { analyzeRun } from "@shared/sim/analysis";
import { validateScenario } from "@shared/sim/validate";
import { addRoute } from "../document/routes";
import { mergeRecorded, routeIn } from "../document/route-edit";
import { MapView } from "../map/map-view";
import { SceneLevel } from "../map/scene-level";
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

describe("второй уровень", () => {
  it("клик по зоне, полю и входу ставит веху выбранного маршрута; без маршрута цели погашены", () => {
    const s = exampleFull();
    const v = s.variants[0];
    const route = routeIn(s, MON, "toolbar")!;
    const onToggle = vi.fn();
    const { rerender } = render(
      <SceneLevel scenario={s} device={v} scene="form" route={route} color="red" selection={null} onSelect={vi.fn()} onToggle={onToggle} onLink={vi.fn()} onBack={vi.fn()} onEdit={vi.fn()} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Сохранить и закрыть" }));
    expect(onToggle).toHaveBeenLastCalledWith({ zone: "form-save-close" });
    // The milestones of the route on the card stand as flags: «Рег. номер», «Тема», «Исполнитель», «Сохранить и закрыть».
    expect(screen.getAllByRole("button", { name: /^Веха «/ })).toHaveLength(route.milestones.filter((m) => m.scene === "form").length);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Вход на сцену" }), { button: 0, pointerId: 1 });
    fireEvent.pointerUp(screen.getByRole("button", { name: "Вход на сцену" }), { button: 0, pointerId: 1 });
    expect(onToggle).toHaveBeenLastCalledWith("enter");
    rerender(
      <SceneLevel scenario={s} device={v} scene="form" route={null} color="red" selection={null} onSelect={vi.fn()} onToggle={onToggle} onLink={vi.fn()} onBack={vi.fn()} onEdit={vi.fn()} />,
    );
    expect((screen.getByRole("button", { name: "Сохранить и закрыть" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Выберите маршрут в дереве/)).toBeTruthy();
  });

  it("Esc и «Карта» в крошках возвращают на карту", () => {
    const s = exampleFull();
    const onBack = vi.fn();
    render(
      <SceneLevel scenario={s} device={s.variants[0]} scene="form" route={null} color="red" selection={null} onSelect={vi.fn()} onToggle={vi.fn()} onLink={vi.fn()} onBack={onBack} onEdit={vi.fn()} />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onBack).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Карта"));
    expect(onBack).toHaveBeenCalledTimes(2);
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
