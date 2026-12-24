/**
 * @module features/sim-editor/__tests__/toolbar-run-device
 * @description The list «Устройство прогона» on the toolbar (card `run-device`; plan Э7, discrepancy 21): the closed
 * field names the device only, the open list adds the device icon and the screen size; a device without scenes stands
 * disabled.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Toolbar, type ToolbarProps } from "../window/toolbar";

const props: ToolbarProps = {
  save: { icon: "cloud-check", text: "Сохранено", canSave: false, saveHint: "", canPublish: false, publishHint: "" },
  canUndo: false, canRedo: false, undoLabel: null, redoLabel: null, canDelete: false,
  view: "scene", sceneOpen: false, errors: 0, warnings: 0, checksOpen: false,
  devices: [
    { id: "mon", title: "Монитор WUXGA", scenes: 4, size: "1920 × 1200" },
    { id: "lap", title: "Ноутбук", scenes: 0, size: "1366 × 768" },
  ],
  runDevice: "mon", leftPanel: true, rightPanel: true, onCommand: vi.fn(),
};

describe("устройство прогона на панели", () => {
  it("закрытый список — только название, открытый — пиктограмма и размер экрана", () => {
    render(<Toolbar {...props} />);
    const field = screen.getByRole("button", { name: /Монитор WUXGA/ });
    expect(field.textContent).not.toContain("1920 × 1200");
    fireEvent.click(field);
    const mon = screen.getByRole("option", { name: /Монитор WUXGA/ });
    expect(mon.textContent).toContain("1920 × 1200");
    expect(mon.querySelector(".ou-select__opt-ico svg")).not.toBeNull();
    // The menu grows to its content instead of cutting the titles at the field width.
    expect(mon.closest(".ou-select__menu")?.classList.contains("ou-select__menu--rich")).toBe(true);
    const lap = screen.getByRole("option", { name: /Ноутбук/ });
    expect(lap.textContent).toContain("1366 × 768");
    expect(lap.getAttribute("aria-disabled")).toBe("true");
  });
});
