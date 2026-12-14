/**
 * @module features/sim-editor/__tests__/devices-edit
 * @description Device commands of the scenario editor (step Р2; cards 9.2 – 9.9; decisions 114, Э7-5): adding a device
 * from a preset, the device priority, copying scenes and routes between devices with recalculated, kept or cleared
 * markup, and the menu overrides the copies get.
 */
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { validateScenario } from "@shared/sim/validate";
import {
  addDevice, clearLayout, copyFromDevice, copyScenesTo, layoutCount, moveDevice, presetChoices, sameStage,
} from "../document/devices";
import { archiveFilesOf, exampleFull } from "../../../../../tests/helpers/sim-example";
import { deviceRowMenu } from "../tree/row-menus";

const MON = "monitor-wuxga";

/** The example with a «Ноутбук» 1366 × 768 added. */
function withLaptop(): Scenario {
  return addDevice(exampleFull(), "laptop")!.scenario;
}

const issues = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) }).issues;
const errors = (s: Scenario) => issues(s).filter((i) => i.level === "error").map((i) => i.message);

// The first validation loads the whole checker: under a loaded run it can pass the default 5 s.
describe("устройства (9.2)", { timeout: 20_000 }, () => {
  it("новое устройство из предустановки; занятая предустановка погашена и не добавляется", () => {
    const s = withLaptop();
    const laptop = s.variants[1];
    expect(laptop).toMatchObject({ id: "laptop", title: "Ноутбук", preset: "laptop", screen: { w: 1366, h: 768 }, scenes: [] });
    expect(addDevice(s, "laptop")).toBeNull();
    expect(addDevice(s, MON)).toBeNull();
    expect(presetChoices(s).filter((p) => p.used).map((p) => p.key)).toEqual(["laptop", MON]);
    expect(errors(s).some((m) => m.includes("«Ноутбук»: нет сцен"))).toBe(true);
  });

  it("приоритет — порядок списка", () => {
    const s = moveDevice(withLaptop(), "laptop", 0)!;
    expect(s.variants.map((v) => v.id)).toEqual(["laptop", MON]);
    expect(moveDevice(s, "laptop", 0)).toBeNull();
  });
});

describe("скопировать из устройства (9.5, 9.6)", { timeout: 20_000 }, () => {
  it("все этапы с маршрутами и пересчётом: новые id, разметка под новый экран; ошибки — только больший скриншот (Э4-19)", () => {
    const s = withLaptop();
    const r = copyFromDevice(s, { from: MON, to: "laptop", stages: ["find", "fill"], routes: true, layout: "recalc", replace: false })!;
    const laptop = r.scenario.variants[1];
    expect(r.scenes).toHaveLength(9);
    expect(laptop.scenes.map((x) => x.id)).toEqual(r.scenes);
    expect(laptop.start).toBe("home-2");
    expect(laptop.routes!.map((x) => x.id)).toEqual(["toolbar-2", "menu-2", "keys-2"]);
    const src = s.variants[0].scenes.find((x) => x.id === "list")!;
    const copy = laptop.scenes.find((x) => x.id === "list-2")!;
    const z0 = src.zones![0] as { x: number; y: number };
    const z1 = copy.zones![0] as { x: number; y: number };
    expect(z1.x).toBe(Math.round(z0.x * 1366 / 1920));
    expect(z1.y).toBe(Math.round(z0.y * 768 / 1200));
    expect(copy.elements!.find((e) => e.id === "bg")).toEqual(src.elements!.find((e) => e.id === "bg"));
    // A screenshot larger than the screen is a warning, as card 9.6 shows (decision 114; plan Э7, discrepancy 11).
    expect(errors(r.scenario)).toEqual([]);
  });

  it("пункт меню, ведущий на сцену-источник, получает переопределение на копию (Э7-5)", () => {
    const r = copyFromDevice(withLaptop(), { from: MON, to: "laptop", stages: ["find", "fill"], routes: false, layout: "keep", replace: false })!;
    const place = r.scenario.variants[1].scenes.find((x) => x.id === "list-2")!.menus![0];
    expect(place.override?.create).toEqual({ branches: [{ effects: [{ goto: "form-2" }] }] });
    expect(r.scenario.variants[0].scenes.find((x) => x.id === "list")!.menus![0].override).toBeUndefined();
  });

  it("без этапа с целью пункта: копия пункта без пары — ошибка с местом меню; маршрут без вех на неотмеченных сценах", () => {
    const r = copyFromDevice(withLaptop(), { from: MON, to: "laptop", stages: ["find"], routes: true, layout: "keep", replace: false })!;
    const laptop = r.scenario.variants[1];
    expect(laptop.scenes).toHaveLength(5);
    const kept = new Set(laptop.scenes.map((x) => x.id));
    for (const route of laptop.routes!) for (const m of route.milestones) if (m.scene) expect(kept.has(m.scene)).toBe(true);
    const foreign = issues(r.scenario).filter((i) => i.message.includes("другого устройства"));
    expect(foreign.length).toBeGreaterThan(0);
    expect(foreign[0].where).toMatchObject({ kind: "menuPlace", device: "laptop", menu: "main" });
  });

  it("«Заменить» убирает сцены этапа у получателя; «Добавить» — к имеющимся", () => {
    const plan = { from: MON, to: "laptop", stages: ["find"], routes: false, layout: "keep" as const, replace: false };
    const once = copyFromDevice(withLaptop(), plan)!.scenario;
    expect(copyFromDevice(once, plan)!.scenario.variants[1].scenes).toHaveLength(10);
    const replaced = copyFromDevice(once, { ...plan, replace: true })!.scenario.variants[1];
    expect(replaced.scenes).toHaveLength(5);
    expect(replaced.scenes.filter((x) => x.stage === "find")).toHaveLength(5);
    expect(replaced.start).toBe(replaced.scenes[0].id);
  });

  it("«Очистить» оставляет в копиях только скриншоты; счёт разметки", () => {
    const s = withLaptop();
    const r = copyFromDevice(s, { from: MON, to: "laptop", stages: ["find", "fill"], routes: false, layout: "clear", replace: false })!;
    for (const sc of r.scenario.variants[1].scenes) {
      expect(sc.zones).toBeUndefined();
      expect(sc.elements!.map((e) => e.id)).toEqual(["bg"]);
    }
    expect(layoutCount(r.scenario.variants[1].scenes)).toEqual({ zones: 0, fields: 0, elements: 0, keys: 0 });
    expect(layoutCount(s.variants[0].scenes).zones).toBeGreaterThan(0);
    expect(clearLayout({ id: "x" })).toEqual({ id: "x" });
  });

  it("одинаковый экран — без пересчёта", () => {
    const s = withLaptop();
    expect(sameStage(s.variants[0], s.variants[1])).toBe(false);
    expect(sameStage(s.variants[0], { screen: { w: 960, h: 600 }, dpr: 2 })).toBe(true);
  });
});

describe("сцены в другое устройство (9.7, 9.8)", { timeout: 20_000 }, () => {
  it("копия встаёт в этап оригинала; перед указанной сценой — в её этап", () => {
    const first = copyFromDevice(withLaptop(), { from: MON, to: "laptop", stages: ["find"], routes: false, layout: "keep", replace: false })!.scenario;
    const end = copyScenesTo(first, MON, ["form"], "laptop", "keep")!;
    expect(end.scenario.variants[1].scenes.at(-1)).toMatchObject({ id: end.scenes[0], stage: "fill" });
    const front = copyScenesTo(first, MON, ["form"], "laptop", "keep", "outgoing-2")!;
    const list = front.scenario.variants[1].scenes;
    expect(list[1]).toMatchObject({ id: front.scenes[0], stage: "find" });
    expect(copyScenesTo(first, MON, ["nope"], "laptop", "keep")).toBeNull();
  });
});

describe("меню строки устройства (9.5; расхождение 13 плана Э7)", () => {
  it("«Удалить устройство» подписано Delete и погашено у единственного устройства", () => {
    const del = (s: Scenario, d: string) => deviceRowMenu(s, d).find((e) => e.kind === "item" && e.command === "deleteDevice");
    expect(del(withLaptop(), MON)).toMatchObject({ shortcut: "Delete", danger: true, disabled: false });
    expect(del(exampleFull(), MON)).toMatchObject({ disabled: "Единственное устройство удалить нельзя" });
  });
});
