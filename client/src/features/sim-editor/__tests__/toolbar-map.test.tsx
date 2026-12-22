/**
 * @module features/sim-editor/__tests__/toolbar-map
 * @description The tools of the map on the toolbar of the window (finding 6 of the Э8 acceptance, owner decision
 * 2026-10-17; card 10.5): the tools of the next step stand disabled, the list names the route shown and picks another,
 * the scale drives the map through the commands of the window. On the second level: «Редактировать сцену», the view
 * toggles and the scale disabled, the route list.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Toolbar, type ToolbarProps } from "../window/toolbar";

const base: ToolbarProps = {
  save: { icon: "cloud-check", text: "Сохранено", canSave: false, saveHint: "", canPublish: false, publishHint: "" },
  canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, canDelete: false,
  view: "map", sceneOpen: false, errors: 0, warnings: 0, checksOpen: false,
  devices: [{ id: "mon", title: "Монитор WUXGA", scenes: 4, size: "1920 × 1200" }],
  runDevice: "mon", leftPanel: true, rightPanel: true, onCommand: vi.fn(),
};

describe("инструменты карты на панели", () => {
  it("погашенные инструменты следующего шага, список маршрута и масштаб", () => {
    const onRoute = vi.fn();
    const onCommand = vi.fn();
    render(
      <Toolbar
        {...base}
        onCommand={onCommand}
        map={{
          routes: [{ id: "r1", title: "Маршрут 4", color: "red" }, { id: "r2", title: "Маршрут 5", color: "blue" }],
          route: "r2",
          onRoute,
          scale: 1,
          onZoom: vi.fn(),
        }}
      />,
    );
    for (const name of ["Миникарта", "Упорядочить автоматически", "Подсветить оптимум"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByRole("button", { name: /Переходы/ }) as HTMLButtonElement).disabled).toBe(true);
    const list = screen.getByRole("button", { name: /Маршрут 5/ });
    fireEvent.click(list);
    fireEvent.click(screen.getByRole("option", { name: /Все маршруты/ }));
    expect(onRoute).toHaveBeenCalledWith(null);
    fireEvent.click(screen.getByRole("button", { name: "Увеличить" }));
    expect(onCommand).toHaveBeenCalledWith("zoomIn");
    // The canvas tools stay off the map.
    expect(screen.queryByRole("button", { name: /Прямоугольная зона/ })).toBeNull();
  });

  it("второй уровень: «Редактировать сцену», погашенные переключатели и масштаб, список маршрута", () => {
    const onEdit = vi.fn();
    render(
      <Toolbar
        {...base}
        map={{ routes: [{ id: "r1", title: "Маршрут 4", color: "red" }], route: "r1", onRoute: vi.fn(), scale: 1, onZoom: vi.fn(), level: { onEdit } }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Редактировать сцену (Alt+1)" }));
    expect(onEdit).toHaveBeenCalled();
    for (const name of ["Показывать поля", "Показывать зоны действий", "Увеличить"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect(screen.getByRole("button", { name: /Маршрут 4/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Миникарта" })).toBeNull();
  });
});
