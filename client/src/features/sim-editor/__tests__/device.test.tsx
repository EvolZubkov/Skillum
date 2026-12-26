/**
 * @module features/sim-editor/__tests__/device
 * @description Stage Э4, task 8: the properties of a device (card 9.1) and the confirmation of a new preset (card 9.10,
 * decision Э4-19) — the preset list without tablets and phones (Р-8) and with «Своё устройство…» disabled (Э4-20),
 * the scale limits in percent with «от» above «до» as an error of the field, the start scene from the device's scenes,
 * the text of the confirmation and the warning of the checks about a screenshot smaller than the screen.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { loadScreenshots } from "../document/commands";
import { presetChange, setDevicePreset } from "../document/scenario-props";
import { DevicePanel, LATER_HINT, presetChangeText, PresetDialog } from "../inspector/device-panel";

const D = "monitor-wuxga";

/** Two scenes from screenshots of the WUXGA screen: «Карточка» (the start) and «Рабочий стол», in natural order. */
function example(): Scenario {
  return loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [
    { title: "Рабочий стол", file: "/api/media/a1", w: 1920, h: 1200 },
    { title: "Карточка", file: "/api/media/a2", w: 1920, h: 1200 },
  ], {}).scenario;
}

/** Renders the panel of the first device; `apply` runs the command on the scenario. */
function panel(s: Scenario) {
  const out: { doc: Scenario | null; label?: string } = { doc: null };
  const apply = vi.fn((label: string, run: (d: Scenario) => Scenario | null) => { out.label = label; out.doc = run(s); });
  const onPreset = vi.fn();
  render(<DevicePanel scenario={s} device={s.variants[0]} apply={apply} onPreset={onPreset} />);
  return { out, apply, onPreset };
}

describe("свойства устройства (9.1)", () => {
  it("предустановка, тип, экран, размер скриншотов, масштаб, приоритет, стартовая сцена", () => {
    panel(example());
    expect(screen.getByText("Монитор WUXGA · 1920 × 1200")).toBeTruthy();
    expect(screen.getByText("Компьютер: мышь и клавиатура")).toBeTruthy();
    expect(screen.getByText("1920 × 1200 CSS px · DPR 1")).toBeTruthy();
    expect((screen.getByLabelText("Масштаб от") as HTMLInputElement).value).toBe("60");
    expect((screen.getByLabelText("Масштаб до") as HTMLInputElement).value).toBe("150");
    expect(screen.getByText("60 %")).toBeTruthy();
    expect(screen.getByText("150 %")).toBeTruthy();
    expect(screen.getByText("1 из 1 в списке «Устройства»")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Карточка" })).toBeTruthy();
  });

  it("список предустановок: только компьютеры, «Своё устройство…» погашено (Р-8, Э4-20); выбор уходит окну", () => {
    const { onPreset } = panel(example());
    fireEvent.click(screen.getByRole("button", { name: "Монитор WUXGA · 1920 × 1200" }));
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual([
      "Ноутбук WXGA · 1280 × 800", "Ноутбук · 1366 × 768", "Ноутбук WXGA+ · 1440 × 900", "Ноутбук HD+ · 1536 × 864", "Монитор Full HD · 1920 × 1080", "Монитор WUXGA · 1920 × 1200",
      "Монитор QHD · 2560 × 1440", "Своё устройство…",
    ]);
    const custom = screen.getByRole("option", { name: "Своё устройство…" });
    expect(custom.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByTitle(LATER_HINT)).toBeTruthy();
    fireEvent.click(screen.getByRole("option", { name: "Ноутбук · 1366 × 768" }));
    expect(onPreset).toHaveBeenCalledWith("laptop");
  });

  it("предел «от» больше «до» — ошибка поля, сценарий не меняется; пустой предел — «без предела»", () => {
    const { out, apply } = panel(example());
    const from = screen.getByLabelText("Масштаб от");
    fireEvent.change(from, { target: { value: "160" } });
    fireEvent.keyDown(from, { key: "Enter" });
    expect(screen.getByText("Больше предела «до»")).toBeTruthy();
    expect(apply).not.toHaveBeenCalled();
    fireEvent.change(from, { target: { value: "5" } });
    fireEvent.keyDown(from, { key: "Enter" });
    expect(screen.getByText("Целое число от 10 до 400")).toBeTruthy();
    const to = screen.getByLabelText("Масштаб до");
    fireEvent.change(to, { target: { value: "" } });
    fireEvent.keyDown(to, { key: "Enter" });
    expect(out.doc!.variants[0].scale).toEqual({ min: 0.6, max: null });
  });

  it("стартовая сцена — из сцен устройства; без сцен список погашен", () => {
    const { out } = panel(example());
    fireEvent.click(screen.getByRole("button", { name: "Карточка" }));
    fireEvent.click(screen.getByRole("option", { name: "Рабочий стол" }));
    expect(out.label).toBe("Сделать сцену стартовой");
    expect(out.doc!.variants[0].start).toBe("scene-2");
  });

  it("устройство без сцен: «Сцен пока нет», образцов нет", () => {
    panel(emptyScenario({ title: "С", task: "З" }));
    expect(screen.getByText("Сцен пока нет")).toBeTruthy();
    expect(screen.queryByText("60 %")).toBeNull();
  });
});

describe("смена предустановки (9.10, Э4-19)", () => {
  it("текст подтверждения: число сцен, прежний размер; «Сменить» и «Отмена»", () => {
    const change = presetChange(example(), D, "monitor-full-hd")!;
    expect(presetChangeText(change)).toBe("Скриншоты 2 сцен сделаны для 1920 × 1200 и перестанут совпадать с экраном. "
      + "Зоны, элементы и места полей останутся на месте: замените скриншоты и проверьте разметку. Действие отменяется Ctrl+Z.");
    expect(presetChangeText({ ...change, scenes: 21 })).toContain("Скриншоты 21 сцены");
    const onChange = vi.fn();
    const onClose = vi.fn();
    render(<PresetDialog preset="monitor-full-hd" change={change} onChange={onChange} onClose={onClose} />);
    expect(screen.getByText("Сменить экран на 1920 × 1080?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Сменить" }));
    expect(onChange).toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("проверки: скриншот чужого размера, больший или меньший, — предупреждение (Э4-19, решение 114)", () => {
    const check = (s: Scenario) => validateScenario(s, { mode: "stored" });
    const qhd = check(setDevicePreset(example(), D, "monitor-qhd")!);
    expect(qhd.warnings).toContain("Скриншот на сцене «Карточка»: 1920 × 1200 не совпадает с экраном 2560 × 1440 — замените скриншот");
    const fullHd = check(setDevicePreset(example(), D, "monitor-full-hd")!);
    expect(fullHd.errors.join("\n")).not.toContain("выходит за пределы сцены");
    expect(fullHd.warnings).toContain("Скриншот на сцене «Карточка»: 1920 × 1200 не совпадает с экраном 1920 × 1080 — замените скриншот");
    expect(check(example()).warnings.join("\n")).not.toContain("не совпадает с экраном");
  });
});
