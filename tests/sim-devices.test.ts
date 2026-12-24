/**
 * @module tests/sim-devices
 * @description The device a participant plays and its scale (`shared/sim/devices`; PLAN_sim_e6_model.md,
 * task 8, decisions Э6-9 — Э6-11): a table of choices over the two-device example, the limits, the
 * fallbacks when nothing fits, and the second device played to the end with its id in the result.
 */
import { describe, it, expect } from "vitest";
import { chooseDevice, deviceFit, fitScale, limitsOf, narrowScreen } from "@shared/sim/devices";
import { createRun } from "@shared/sim/engine";
import { optimumOf } from "@shared/sim/optimum";
import { playable } from "@shared/sim/variant";
import { validateScenario } from "@shared/sim/validate";
import type { Scenario } from "@shared/sim/contract";
import { archiveFilesOf, exampleTwoDevices } from "./helpers/sim-example";

describe("масштаб", () => {
  it("под область целиком, одним множителем по меньшей стороне", () => {
    expect(fitScale({ w: 1920, h: 1200 }, { w: 1920, h: 1080 })).toBeCloseTo(0.9);
    expect(fitScale({ w: 1920, h: 1200 }, { w: 3840, h: 3000 })).toBe(2);
    expect(fitScale({ w: 1920, h: 1200 }, { w: 0, h: 600 })).toBe(0);
  });

  it("пределы по умолчанию 0,6 и 1,5; очищенный предел — без предела", () => {
    expect(limitsOf({})).toEqual({ min: 0.6, max: 1.5 });
    expect(limitsOf({ scale: { min: null, max: 2 } })).toEqual({ min: null, max: 2 });
  });

  it("ниже нижнего предела — на пределе с прокруткой, выше верхнего — на пределе без неё", () => {
    const d = { id: "d", screen: { w: 1000, h: 1000 } };
    expect(deviceFit(d, { w: 500, h: 500 })).toEqual({ deviceId: "d", fit: 0.5, scale: 0.6, fits: false, scroll: true });
    expect(deviceFit(d, { w: 2000, h: 2000 })).toEqual({ deviceId: "d", fit: 2, scale: 1.5, fits: false, scroll: false });
    expect(deviceFit({ ...d, scale: { min: null, max: null } }, { w: 500, h: 500 })).toMatchObject({ scale: 0.5, fits: true, scroll: false });
  });
});

describe("узкое окно (PLAN_sim_narrow_screen.md, Н-1 — Н-3)", () => {
  const desktop = (id: string, w: number, h: number, scale?: { min?: number | null; max?: number | null }) =>
    ({ id, type: "desktop", screen: { w, h }, ...(scale ? { scale } : {}) }) as unknown as Scenario["variants"][number];
  const of = (...variants: Scenario["variants"]) => ({ variants });

  it.each<[string, Scenario["variants"], number, { need: number } | null]>([
    ["одно устройство, ширины не хватает", [desktop("a", 1920, 1080)], 1151, { need: 1152 }],
    ["граница включительно", [desktop("a", 1920, 1080)], 1152, null],
    ["два устройства — по меньшему", [desktop("a", 1920, 1200), desktop("b", 1280, 800)], 767, { need: 768 }],
    ["два устройства, меньшее помещается", [desktop("a", 1920, 1200), desktop("b", 1280, 800)], 800, null],
    ["дробная ширина — вверх", [desktop("a", 1366, 768)], 500, { need: 820 }],
    ["свой нижний предел", [desktop("a", 1440, 900, { min: 0.8 })], 1000, { need: 1152 }],
    ["очищенный нижний предел — помещается всегда", [desktop("a", 1920, 1080, { min: null })], 100, null],
    ["ширина не измерена", [desktop("a", 1920, 1080)], 0, null],
    ["нет компьютерных устройств", [{ ...desktop("t", 820, 1180), type: "tablet" } as Scenario["variants"][number]], 300, null],
  ])("%s", (_name, variants, width, expected) => {
    expect(narrowScreen(of(...variants), width)).toEqual(expected);
  });
});

describe("автовыбор (подраздел 1.3, Э6-9 — Э6-11)", () => {
  // «Монитор WUXGA» 1920 × 1200 и «Ноутбук» 1600 × 1000, пределы 0,6–1,5 у обоих.
  it.each<[string, number, number, string, number, boolean]>([
    ["окно WUXGA — подходят оба, больше монитор", 1920, 1200, "monitor-wuxga", 1, false],
    ["окно ноутбука WXGA — подходят оба, больше монитор", 1280, 800, "monitor-wuxga", 2 / 3, false],
    ["монитор ниже предела, ноутбук подходит", 1100, 690, "laptop", 0.6875, false],
    ["оба ниже предела — ближайший к пределу, с прокруткой", 900, 560, "laptop", 0.6, true],
    ["монитор на верхнем пределе, ноутбук выше", 2880, 1800, "monitor-wuxga", 1.5, false],
    ["оба выше предела — больший, на верхнем пределе", 3840, 2400, "monitor-wuxga", 1.5, false],
  ])("%s", (_name, w, h, device, scale, scroll) => {
    const choice = chooseDevice(exampleTwoDevices(), { w, h })!;
    expect(choice.deviceId).toBe(device);
    expect(choice.scale).toBeCloseTo(scale);
    expect(choice.scroll).toBe(scroll);
  });

  it("при равной площади — первое по порядку «Устройства»", () => {
    const s = exampleTwoDevices();
    s.variants[1].screen = { w: 1200, h: 1920 };
    expect(chooseDevice(s, { w: 3000, h: 3000 })!.deviceId).toBe("monitor-wuxga");
    s.variants.reverse();
    expect(chooseDevice(s, { w: 3000, h: 3000 })!.deviceId).toBe("laptop");
  });

  it("порядок не перебивает площадь: подходящий больший выигрывает и вторым", () => {
    const s = exampleTwoDevices();
    s.variants.reverse();
    expect(chooseDevice(s, { w: 1920, h: 1200 })!.deviceId).toBe("monitor-wuxga");
  });

  it("сценарий без устройств — выбора нет", () => {
    expect(chooseDevice({ variants: [] } as unknown as Scenario, { w: 1000, h: 1000 })).toBeNull();
  });
});

describe("второе устройство примера", () => {
  it("проходит проверки; сцена та же 1920 × 1200; оптимум свой", { timeout: 60_000 }, () => {
    const s = exampleTwoDevices();
    expect(validateScenario(s, { mode: "archive", files: archiveFilesOf(s) })).toMatchObject({ errors: [], warnings: [] });
    const laptop = playable(s, "laptop");
    expect(laptop).toMatchObject({ deviceId: "laptop", stage: { w: 1920, h: 1200 }, start: "home-l" });
    expect(optimumOf(laptop).best).toMatchObject({ route: "keys-l", cost: optimumOf(playable(s, "monitor-wuxga")).best!.cost });
  });

  it("прогон на ноутбуке пишет его в результат", () => {
    const run = createRun(exampleTwoDevices(), { device: "laptop", now: () => 1000 });
    expect(run.scene().id).toBe("home-l");
    run.exit();
    expect(run.result().device).toBe("laptop");
  });
});
