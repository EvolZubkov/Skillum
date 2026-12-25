/**
 * @module features/sim-editor/__tests__/tree-model
 * @description Plan Э2, task 6: the rows of the «Структура» tree — sections of the root, counters,
 * the device folder in «Сцены» (decision 113), the start mark (decision 101), what «+» does on each row
 * (decision 40), the visible rows the keyboard walks.
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { selectionKey } from "../document/selection";
import { ancestorsOf, buildTree, defaultExpanded, rowOf, visibleRows, type TreeItem } from "../tree/tree-model";

const DEVICE = "monitor-wuxga";
const base = () => emptyScenario({ title: "Регистрация письма", task: "Задание" });
const withScenes = (...names: string[]): Scenario =>
  loadScreenshots(base(), DEVICE, names.map((n, i) => ({ title: n, file: `/api/media/f${i}`, w: 1920, h: 1200 })), {}).scenario;
const labels = (it: TreeItem) => (it.children ?? []).map((c) => [c.label, c.meta ?? ""]);

describe("дерево «Структура»", () => {
  it("новый сценарий: разделы корня по порядку эскиза, в «Сценах» — папка устройства и «Сцен пока нет»", () => {
    const root = buildTree(base());
    expect(root.label).toBe("Регистрация письма");
    expect(labels(root)).toEqual([
      ["Поля", "0"], ["Атрибуты системы", "0"], ["Консоли", "0"], ["Операции", "0"], ["Меню", "0"], ["Цель", "проверок 0"],
      ["Вид информационной системы", ""], ["Устройства", "1"], ["Сцены", "0"],
    ]);
    const scenes = root.children!.at(-1)!;
    expect(labels(scenes)).toEqual([["Монитор WUXGA", "сцен 0"]]);
    expect(scenes.children![0].children![0]).toMatchObject({ label: "Сцен пока нет", placeholder: true });
    expect(root.children![7].children![0]).toMatchObject({ label: "Монитор WUXGA", meta: "1920 × 1200" });
  });

  it("сцены по порядку, у стартовой — значок, миниатюра — первое изображение сцены", () => {
    const root = buildTree(withScenes("01 Рабочий стол", "02 Входящие"));
    const folder = root.children!.at(-1)!.children![0];
    expect(folder.meta).toBe("сцен 2");
    expect(folder.children!.map((c) => [c.label, !!c.start, c.thumb])).toEqual([
      ["01 Рабочий стол", true, "/api/media/f0"], ["02 Входящие", false, "/api/media/f1"],
    ]);
    expect(root.children!.at(-1)!.meta).toBe("2");
  });

  it("«+»: у «Сцен» и папки устройства — сцена, у сцены — меню типов, у «Полей» — виды поля, у «Операций» — операция (Э4), у «Устройств» — предустановки (Э7)", () => {
    const root = buildTree(withScenes("a"));
    const byLabel = Object.fromEntries(root.children!.map((c) => [c.label, c.add]));
    expect(byLabel).toMatchObject({ Поля: "fieldMenu", Операции: "operation", Устройства: "deviceMenu", Сцены: "scene" });
    // No operation and no field: a goal check has nothing to name, «+» stands disabled with a tip (card 8.17).
    expect(byLabel["Цель"]).toBe("goalCheck");
    expect(root.children!.find((c) => c.label === "Цель")?.addOff).toMatch(/^Сначала добавьте поле или операцию/);
    expect(byLabel["Вид информационной системы"]).toBeUndefined();
    const folder = root.children!.at(-1)!.children![0];
    expect(folder.add).toBe("scene");
    expect(folder.children![0].add).toBe("sceneMenu");
  });

  it("шаг П4б: «Операции» и «Цель» есть и у сценария без цели — цель появляется с первой проверкой", () => {
    const s = base();
    delete (s as Partial<Scenario>).goal;
    const kids = buildTree(s).children!;
    expect(kids.map((c) => c.label)).toEqual(["Поля", "Атрибуты системы", "Консоли", "Операции", "Меню", "Цель", "Вид информационной системы", "Устройства", "Сцены"]);
    expect(kids.find((c) => c.label === "Цель")!.meta).toBe("проверок 0");
  });

  it("этапы: «Сцены» считает сцены и этапы, у каждого этапа папка устройства", () => {
    const s = withScenes("a", "b");
    s.stages = [{ id: "st-1", title: "Начало" }, { id: "st-2", title: "Конец" }];
    s.variants[0].scenes[0].stage = "st-1";
    s.variants[0].scenes[1].stage = "st-2";
    const scenes = buildTree(s).children!.at(-1)!;
    expect(scenes.meta).toBe("сцен 2 · этапов 2");
    expect(labels(scenes)).toEqual([["Начало", "сцен 1"], ["Конец", "сцен 1"]]);
    expect(scenes.children![0].children![0].children!.map((c) => c.label)).toEqual(["a"]);
  });

  it("видимые строки, предки, строка выделения", () => {
    const root = buildTree(withScenes("a", "b"));
    const open = new Set(defaultExpanded(root));
    expect(visibleRows(root, open).map((r) => r.label)).toEqual([
      "Регистрация письма", "Поля", "Атрибуты системы", "Консоли", "Операции", "Меню", "Цель", "Вид информационной системы", "Устройства", "Маршруты",
      "Сцены", "Монитор WUXGA", "a", "b",
    ]);
    const b = selectionKey({ kind: "scene", device: DEVICE, scene: "scene-2" });
    expect(ancestorsOf(root, b).length).toBe(3);
    expect(rowOf(root, { kind: "scene", device: DEVICE, scene: "scene-2" })!.label).toBe("b");
    expect(rowOf(root, { kind: "scene", device: DEVICE, scene: "nope" })).toBeNull();
  });
});
