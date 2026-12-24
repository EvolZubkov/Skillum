/**
 * @module features/sim-editor/__tests__/inspector
 * @description Plan Э3, task 7: what the inspector reads from the document — the heading of a zone and an element, the
 * reactions of a zone, the milestones on it, «Что на него влияет» of an element — and the check of a typed number.
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addElement, addZone, sceneOf } from "../document/objects";
import { affectsOf, milestoneText, numberError, zoneEvents, zoneMilestones, NO_MILESTONES } from "../inspector/facts";
import { inspectorHead } from "../inspector/inspector";
import { imageName } from "../inspector/object-panels";

const D = "monitor-wuxga";
const S1 = "scene-1";

/** A scene with a dialog element and two zones; zone-1 shows the dialog, zone-2 hides it with a delay in «Иначе». */
function doc(): Scenario {
  let s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [{ title: "Входящие", file: "/f/1", w: 1920, h: 1200 }], {}).scenario;
  s = { ...s, media: [...s.media, { id: "img-dlg", title: "dialog.png", file: "/f/d", w: 700, h: 400 }] };
  s = addElement(s, D, S1, "img-dlg", [600, 400])!.scenario;
  s = addZone(s, D, S1, { shape: "rect", x: 29, y: 150, w: 211, h: 60 })!.scenario;
  s = addZone(s, D, S1, { shape: "rect", x: 650, y: 700, w: 100, h: 40 })!.scenario;
  const v = s.variants[0];
  const scene = v.scenes[0];
  const zones = scene.zones!.map((z) => (z.id === "zone-1"
    ? { ...z, title: "Создать", branches: [{ effects: [{ show: "el-1" }] }] }
    : { ...z, title: "Закрыть", action: "dblclick" as const, branches: [{ when: { visible: "el-1" }, effects: [] }], otherwise: [{ hide: "el-1", delayMs: 3000 }] }));
  const routes = [{ id: "r1", title: "Кнопка", rating: 1, milestones: [{ id: "m1", scene: S1, on: "enter" as const }, { id: "m2", scene: S1, on: { zone: "zone-1" } }] }];
  return { ...s, variants: [{ ...v, routes, scenes: [{ ...scene, zones }] }] };
}

describe("инспектор: что прочитано из документа", () => {
  it("заголовок зоны и элемента: сцена › вид, название", () => {
    const s = doc();
    expect(inspectorHead(s, { kind: "zone", device: D, scene: S1, zone: "zone-1" })).toEqual({ parent: "Входящие › Зона", title: "Создать" });
    expect(inspectorHead(s, { kind: "element", device: D, scene: S1, element: "el-1" })).toEqual({ parent: "Входящие › Элемент", title: "el-1" });
  });

  it("реакции зоны — событие с действием зоны; без реакций — пусто", () => {
    const s = doc();
    const sc = sceneOf(s, D, S1)!;
    expect(zoneEvents(s, sc, "zone-1").map((e) => e.title)).toEqual(["Клик «Создать»"]);
    expect(zoneEvents(s, sc, "zone-2").map((e) => e.title)).toEqual(["Двойной клик «Закрыть»"]);
    expect(zoneEvents(s, { ...sc, zones: [{ id: "z", x: 0, y: 0, w: 1, h: 1 }] }, "z")).toEqual([]);
  });

  it("вехи маршрутов на зоне", () => {
    const s = doc();
    const v = s.variants[0];
    expect(zoneMilestones(v, S1, "zone-1").map(milestoneText)).toEqual(["Кнопка · веха 2"]);
    expect(zoneMilestones(v, S1, "zone-2")).toEqual([]);
    expect(NO_MILESTONES).toBe("Ни одна веха маршрута на этой зоне не стоит");
  });

  it("«Что на него влияет»: показывает, скрывает с задержкой в «Иначе», проверяет в условии", () => {
    const s = doc();
    const lines = affectsOf(s, sceneOf(s, D, S1)!, "el-1");
    expect(lines.map((l) => [l.what, l.from])).toEqual([
      ["Показывает", "Клик «Создать»"],
      ["Скрывает, задержка 3 с", "Двойной клик «Закрыть», ветка «Иначе»"],
      ["Проверяет в условии", "Двойной клик «Закрыть»"],
    ]);
    expect(lines[0].source).toEqual({ kind: "zone", zone: "zone-1" });
    expect(affectsOf(s, sceneOf(s, D, S1)!, "bg")).toEqual([]);
  });

  it("число в поле координат и размера; имя изображения без расширения", () => {
    expect(numberError("12")).toBeNull();
    expect(numberError("-5")).toBeNull();
    expect(numberError("1,5")).toBe("Введите целое число");
    expect(numberError("")).toBe("Введите целое число");
    expect(numberError("0", true)).toBe("Введите число больше нуля");
    expect(imageName("media/save-error.png")).toBe("save-error");
  });
});
