/**
 * @module features/sim-editor/__tests__/toolbar-map
 * @description The tools of the map on the toolbar of the window (finding 6 of the Э8 acceptance, owner decision
 * 2026-10-17; card 10.5): «Миникарта» is a toggle, pressed by default (card 10.11), «Упорядочить автоматически» stands
 * disabled, the layers button names the routes shown and its
 * check boxes hide and show them (card 10.13), the scale drives the map through the commands of the window. On the second
 * level: «Редактировать сцену», the view toggles and the scale disabled, the layers.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Toolbar, type MapTools, type ToolbarProps } from "../window/toolbar";
import { shownRoutes, toggleLayer } from "../map/layers";

const ROUTES: MapTools["routes"] = [
  { id: "r1", title: "Маршрут 4", color: "red" },
  { id: "r2", title: "Маршрут 5", color: "blue" },
  { id: "r3", title: "Маршрут 6", color: "green" },
];

const base: ToolbarProps = {
  save: { icon: "cloud-check", text: "Сохранено", canSave: false, saveHint: "", canPublish: false, publishHint: "" },
  canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, canDelete: false,
  view: "map", sceneOpen: false, errors: 0, warnings: 0, checksOpen: false,
  devices: [{ id: "mon", title: "Монитор WUXGA", scenes: 4, size: "1920 × 1200" }],
  runDevice: "mon", leftPanel: true, rightPanel: true, onCommand: vi.fn(),
};

describe("инструменты карты на панели", () => {
  it("вид «Переходы»: переключатель, «Фильтр» вместо слоёв и оптимума, меню с флажками остаётся открытым", () => {
    const onKind = vi.fn();
    const onHidden = vi.fn();
    const { rerender } = render(
      <Toolbar {...base} map={{ routes: ROUTES, route: null, off: [], onLayers: vi.fn(), scale: 1, onZoom: vi.fn(), kind: "routes", onKind }} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Переходы" }));
    expect(onKind).toHaveBeenCalledWith("transitions");
    const filter = { stages: [{ id: "s1", title: "Начало работы" }, { id: "s2", title: "Регистрация" }], hidden: ["cond", "stage:s1"], onHidden };
    rerender(<Toolbar {...base} map={{ routes: ROUTES, route: null, off: [], onLayers: vi.fn(), scale: 1, onZoom: vi.fn(), kind: "transitions", onKind, filter }} />);
    expect(screen.queryByRole("button", { name: "Подсветить оптимум" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Маршруты на карте|Все маршруты/ })).toBeNull();
    const btn = screen.getByRole("button", { name: /Фильтр/ });
    expect(btn.textContent).toContain("2");
    fireEvent.click(btn);
    const checks = screen.getAllByRole("menuitemcheckbox");
    expect(checks.map((c) => [c.textContent, c.getAttribute("aria-checked")])).toEqual([
      ["Без условия", "true"], ["С условием, «иначе» или задержкой", "false"], ["Начало работы", "false"], ["Регистрация", "true"],
    ]);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Регистрация/ }));
    expect(onHidden).toHaveBeenCalledWith(["cond", "stage:s1", "stage:s2"]);
    expect(screen.getByRole("menu", { name: "Фильтр переходов" })).toBeTruthy();
  });

  it("второй уровень в виде «Переходы»: переключатель видов без слоёв маршрутов", () => {
    render(<Toolbar {...base} map={{ routes: ROUTES, route: null, off: [], onLayers: vi.fn(), scale: 1, onZoom: vi.fn(), kind: "transitions", onKind: vi.fn(), level: { onEdit: vi.fn() } }} />);
    expect(screen.getByRole("button", { name: "Переходы" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /Все маршруты/ })).toBeNull();
  });

  it("«Миникарта» — переключатель, нажат по умолчанию; «Упорядочить автоматически» погашена; слои маршрутов и масштаб", () => {
    const onLayers = vi.fn();
    const onCommand = vi.fn();
    render(
      <Toolbar
        {...base}
        onCommand={onCommand}
        map={{ routes: ROUTES, route: "r2", off: [], onLayers, scale: 1, onZoom: vi.fn() }}
      />,
    );
    const mini = screen.getByRole("button", { name: "Миникарта" }) as HTMLButtonElement;
    expect(mini.disabled).toBe(false);
    expect(mini.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(mini);
    expect(onCommand).toHaveBeenCalledWith("showMinimap");
    for (const name of ["Упорядочить автоматически", "Подсветить оптимум"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    expect((screen.getByRole("button", { name: "Переходы" }) as HTMLButtonElement).disabled).toBe(false);
    // A route selected in the tree: the button names it, the menu checks it alone.
    fireEvent.click(screen.getByRole("button", { name: /Маршрут 5/ }));
    const checks = screen.getAllByRole("menuitemcheckbox");
    expect(checks.map((c) => c.getAttribute("aria-checked"))).toEqual(["false", "false", "true", "false"]);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Маршрут 4/ }));
    expect(onLayers).toHaveBeenCalledWith(["r3"]);
    // The menu stays open for the next check box.
    expect(screen.getByRole("menu", { name: "Показывать маршруты" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Увеличить" }));
    expect(onCommand).toHaveBeenCalledWith("zoomIn");
    // The canvas tools stay off the map.
    expect(screen.queryByRole("button", { name: /Прямоугольная зона/ })).toBeNull();
  });

  it("«Миникарта» выключена — кнопка отжата и снова доступна с клавиатуры", () => {
    render(<Toolbar {...base} map={{ routes: ROUTES, route: null, off: [], onLayers: vi.fn(), scale: 1, onZoom: vi.fn(), minimap: false }} />);
    const mini = screen.getByRole("button", { name: "Миникарта" });
    expect(mini.getAttribute("aria-pressed")).toBe("false");
    // A native button: Tab reaches it, Enter and Space press it.
    expect(mini.tagName).toBe("BUTTON");
    mini.focus();
    expect(document.activeElement).toBe(mini);
  });

  it("вид «Переходы»: «Миникарта» на месте", () => {
    render(<Toolbar {...base} map={{ routes: ROUTES, route: null, off: [], onLayers: vi.fn(), scale: 1, onZoom: vi.fn(), kind: "transitions", onKind: vi.fn() }} />);
    expect((screen.getByRole("button", { name: "Миникарта" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("второй уровень: «Редактировать сцену», погашенные переключатели, рабочий масштаб уровня, список маршрута", () => {
    const onEdit = vi.fn();
    render(
      <Toolbar
        {...base}
        map={{ routes: [ROUTES[0]], route: "r1", off: [], onLayers: vi.fn(), scale: 0.37, onZoom: vi.fn(), level: { onEdit } }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Редактировать сцену (Alt+1)" }));
    expect(onEdit).toHaveBeenCalled();
    for (const name of ["Показывать поля", "Показывать зоны действий"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true);
    }
    // The scale of the level works (decision К9): its real value, «−» and «+» enabled.
    for (const name of ["Уменьшить", "Увеличить", "Вписать в окно"]) {
      expect((screen.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(false);
    }
    expect(screen.getAllByText("37 %").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /Маршрут 4/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Миникарта" })).toBeNull();
  });
});

describe("слои маршрутов (10.13)", () => {
  const label = (route: string | null, off: string[]) => {
    const { unmount } = render(<Toolbar {...base} map={{ routes: ROUTES, route, off, onLayers: vi.fn(), scale: 1, onZoom: vi.fn() }} />);
    const text = screen.getByTitle("Маршруты на карте").textContent;
    unmount();
    return text;
  };

  it("надпись кнопки называет показанное", () => {
    expect(label(null, [])).toBe("Все маршруты");
    expect(label(null, ["r2"])).toBe("2 из 3");
    expect(label(null, ["r1", "r2", "r3"])).toBe("Маршруты скрыты");
    expect(label("r3", ["r3"])).toBe("Маршрут 6");
  });

  it("флажки: «Все» показывает всё или прячет всё, маршрут переключается", () => {
    expect(toggleLayer(ROUTES, null, ["r2"], null)).toEqual([]);
    expect(toggleLayer(ROUTES, null, [], null)).toEqual(["r1", "r2", "r3"]);
    expect(toggleLayer(ROUTES, null, [], "r2")).toEqual(["r2"]);
    expect(toggleLayer(ROUTES, null, ["r2"], "r2")).toEqual([]);
    // From a route selected in the tree, the check boxes start from that route alone.
    expect(toggleLayer(ROUTES, "r1", [], "r3")).toEqual(["r2"]);
    expect(toggleLayer(ROUTES, "r1", [], null)).toEqual([]);
  });

  it("новый маршрут показан, выделенный в дереве рисуется один", () => {
    expect(shownRoutes(ROUTES, null, ["r1"]).map((r) => r.id)).toEqual(["r2", "r3"]);
    expect(shownRoutes(ROUTES, "r1", ["r1"]).map((r) => r.id)).toEqual(["r1"]);
    expect(shownRoutes(ROUTES, "gone", ["r1"]).map((r) => r.id)).toEqual(["r2", "r3"]);
  });

  it("без маршрутов кнопка погашена", () => {
    render(<Toolbar {...base} map={{ routes: [], route: null, off: [], onLayers: vi.fn(), scale: 1, onZoom: vi.fn() }} />);
    const b = screen.getByTitle("Маршруты на карте") as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(b.textContent).toBe("Маршрутов нет");
  });
});

describe("«Подсветить оптимум» (10.10)", () => {
  const tool = (optimum: MapTools["optimum"]) => {
    render(<Toolbar {...base} map={{ routes: ROUTES, route: null, off: [], onLayers: vi.fn(), scale: 1, onZoom: vi.fn(), optimum }} />);
    return screen.getByRole("button", { name: "Подсветить оптимум" }) as HTMLButtonElement;
  };

  it("переключатель: нажат, отжимается кликом", () => {
    const onToggle = vi.fn();
    const b = tool({ pressed: true, hint: null, onToggle });
    expect(b.disabled).toBe(false);
    expect(b.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(b);
    expect(onToggle).toHaveBeenCalled();
  });

  it("погашен с причиной в подсказке", () => {
    const b = tool({ pressed: false, hint: "Подсветить оптимум — маршрут-оптимум скрыт", onToggle: vi.fn() });
    expect(b.disabled).toBe(true);
    expect(b.title).toBe("Подсветить оптимум — маршрут-оптимум скрыт");
  });
});
