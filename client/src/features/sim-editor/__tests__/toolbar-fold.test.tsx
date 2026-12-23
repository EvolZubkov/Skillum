/**
 * @module features/sim-editor/__tests__/toolbar-fold
 * @description The toolbar in a narrow window (owner, 2026-12-22; cards 3.25–3.28): the choice of the fold from the
 * measured widths, the compact form of the scale, the device and the route layers, and the groups moved into «Ещё» with
 * their icons, check marks and shortcuts.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FOLD, Toolbar, moreEntries, nextFold, type ToolbarProps } from "../window/toolbar";

const base: ToolbarProps = {
  save: { icon: "cloud-check", text: "Сохранено", canSave: false, saveHint: "", canPublish: false, publishHint: "" },
  canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, canDelete: false,
  view: "scene", sceneOpen: true, errors: 0, warnings: 0, checksOpen: false,
  devices: [
    { id: "mon", title: "Монитор WUXGA", scenes: 4, size: "1920 × 1200" },
    { id: "lap", title: "Ноутбук", scenes: 2, size: "1366 × 768" },
  ],
  runDevice: "mon", leftPanel: true, rightPanel: false, onCommand: vi.fn(),
  showFields: true, showZones: true, showOrder: false, showFocus: false, scale: 0.62,
};

describe("выбор свёртки по ширине", () => {
  it("сворачивается, пока не поместится, и разворачивается, когда окно шире", () => {
    const needs: number[] = [];
    expect(nextFold(0, 1538, 1366, needs)).toBe(1);
    expect(nextFold(1, 1352, 1366, needs)).toBe(1);
    // The window grew: the full bar fits again.
    expect(nextFold(1, 1352, 1600, needs)).toBe(0);
    expect(nextFold(0, 1538, 1600, needs)).toBe(0);
  });

  it("не прыгает туда-обратно и пробует снова, когда содержимое изменилось", () => {
    const needs: number[] = [];
    expect(nextFold(0, 1538, 1280, needs)).toBe(1);
    expect(nextFold(1, 1352, 1280, needs)).toBe(2);
    expect(nextFold(2, 1310, 1280, needs)).toBe(3);
    expect(nextFold(3, 1310, 1280, needs)).toBe(4);
    expect(nextFold(4, 1088, 1280, needs)).toBe(4);
    // The content got narrower at the same fold (another view): the fold before is tried again.
    expect(nextFold(4, 900, 1280, needs)).toBe(3);
    expect(nextFold(3, 1200, 1280, needs)).toBe(2);
    expect(nextFold(2, 1300, 1280, needs)).toBe(3);
    expect(nextFold(3, 1200, 1280, needs)).toBe(3);
  });

  it("дальше последней свёртки не идёт", () => {
    expect(nextFold(FOLD.view, 1500, 1000, [])).toBe(FOLD.view);
  });
});

describe("панель в узком окне", () => {
  it("сжатая: масштаб без списка, устройство значком со списком", () => {
    const onRunDevice = vi.fn();
    render(<Toolbar {...base} fold={FOLD.compact} onRunDevice={onRunDevice} />);
    expect(screen.queryByRole("button", { name: /Масштаб/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Уменьшить" }).getAttribute("title")).toBe("Уменьшить · 62 %");
    const device = screen.getByRole("button", { name: "Устройство прогона: Монитор WUXGA" });
    expect(device.textContent).toBe("");
    fireEvent.click(device);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Ноутбук/ }));
    expect(onRunDevice).toHaveBeenCalledWith("lap");
    // Nothing has left the bar yet.
    expect(screen.queryByRole("button", { name: "Ещё" })).toBeNull();
    expect(screen.getByRole("button", { name: /Панель свойств/ })).toBeTruthy();
  });

  it("переключатели панелей и вида холста уходят в «Ещё» со значками, галочками и клавишами", () => {
    const onCommand = vi.fn();
    render(<Toolbar {...base} fold={FOLD.view} onCommand={onCommand} />);
    expect(screen.queryByRole("button", { name: /Панель свойств/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Показывать поля" })).toBeNull();
    // The drawing tools never leave.
    expect(screen.getByRole("button", { name: "Прямоугольная зона (R)" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ещё" }));
    const items = screen.getAllByRole("menuitemcheckbox");
    expect(items.map((i) => i.textContent?.replace(/Ctrl.*/, ""))).toEqual([
      "Показывать поля", "Показывать зоны действий", "Показывать выходы со сцены", "Показывать порядок обхода",
      "Показывать вид в фокусе", "Панель «Структура»", "Панель свойств",
    ]);
    expect(items.map((i) => i.getAttribute("aria-checked"))).toEqual(["true", "true", "false", "false", "false", "true", "false"]);
    expect(items.every((i) => i.querySelector(".ou-menu__item-ico svg"))).toBe(true);
    expect(screen.getByRole("menuitemcheckbox", { name: /Панель свойств/ }).textContent).toContain("Ctrl+Alt+B");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: /Показывать порядок обхода/ }));
    expect(onCommand).toHaveBeenCalledWith("showOrder", undefined);
    // A toggle keeps the menu open.
    expect(screen.getByRole("menu", { name: "Ещё" })).toBeTruthy();
  });

  it("на карте: «Миникарта» в «Ещё» — рабочий флажок, «Упорядочить автоматически» погашена, слои — только цвета", () => {
    const routes = [{ id: "r1", title: "Маршрут 1", color: "red" }, { id: "r2", title: "Маршрут 2", color: "blue" }];
    const map = { routes, route: null, off: ["r2"], onLayers: vi.fn(), scale: 1, onZoom: vi.fn() };
    const onCommand = vi.fn();
    const props: ToolbarProps = { ...base, view: "map", sceneOpen: false, map, onCommand };
    render(<Toolbar {...props} fold={FOLD.next} />);
    expect(screen.queryByRole("button", { name: "Миникарта" })).toBeNull();
    const layers = screen.getByRole("button", { name: "Маршруты на карте: 1 из 2" });
    expect(layers.textContent).toBe("");
    expect(layers.querySelectorAll(".tb-simed-layer__swatch")).toHaveLength(1);
    const entries = moreEntries(props, FOLD.next);
    expect(entries.filter((e) => e.kind === "item").map((e) => (e.kind === "item" ? [e.label, !!e.disabled] : []))).toEqual([
      ["Миникарта", false], ["Упорядочить автоматически", true], ["Панель «Структура»", false], ["Панель свойств", false],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Ещё" }));
    const mini = screen.getByRole("menuitemcheckbox", { name: /Миникарта/ });
    expect(mini.getAttribute("aria-checked")).toBe("true");
    // The menu opens with the keyboard on its first item (card 3.28): Enter and Space toggle it.
    expect(document.activeElement?.textContent).toContain("Миникарта");
    fireEvent.click(mini);
    expect(onCommand).toHaveBeenCalledWith("showMinimap", undefined);
    // A toggle keeps the menu open.
    expect(screen.getByRole("menu", { name: "Ещё" })).toBeTruthy();
  });

  it("на карте с выключенной миникартой флажок в «Ещё» снят", () => {
    const map = { routes: [], route: null, off: [], onLayers: vi.fn(), scale: 1, onZoom: vi.fn(), minimap: false };
    const entries = moreEntries({ ...base, view: "map", sceneOpen: false, map }, FOLD.next);
    const mini = entries.find((e) => e.kind === "item" && e.label === "Миникарта");
    expect(mini && mini.kind === "item" ? [mini.checked, mini.command, !!mini.keepOpen] : null).toEqual([false, "showMinimap", true]);
  });
});

describe("переключатель темы (карточка 3.8)", () => {
  it("стоит последним при любой свёртке и показывает, куда ведёт клик", () => {
    for (const fold of [0, FOLD.compact, FOLD.panels, FOLD.view]) {
      const onCommand = vi.fn();
      const { container, unmount } = render(<Toolbar {...base} fold={fold} onCommand={onCommand} />);
      const last = container.querySelector(".tb-simed-toolbar")?.lastElementChild;
      expect(last?.getAttribute("aria-label")).toBe("Включить тёмную тему");
      fireEvent.click(last as Element);
      expect(onCommand).toHaveBeenCalledWith("toggleTheme");
      unmount();
    }
    render(<Toolbar {...base} darkTheme />);
    expect(screen.getByRole("button", { name: "Включить светлую тему" })).toBeTruthy();
  });
});
