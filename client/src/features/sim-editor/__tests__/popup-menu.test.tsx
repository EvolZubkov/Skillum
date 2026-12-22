/**
 * @module features/sim-editor/__tests__/popup-menu
 * @description The popup menu of the editor window with the parts of card 10.22 (finding 4 of the Э8 acceptance): a
 * head with a title and a line under it, captions of item groups and a note; only items take the focus and run. A
 * route item of card 10.9 (finding 5) shows the colour swatch of its layer in place of an icon.
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PopupMenu } from "../window/popup-menu";

describe("всплывающее меню", () => {
  it("рисует заголовок с подписью, подписи групп и пояснение; команды — только у пунктов", () => {
    const onCommand = vi.fn();
    render(
      <PopupMenu
        label="Действие для перехода"
        head={{ title: "Действие для перехода", meta: "Рабочий стол → Входящие · маршрут «Маршрут 4»" }}
        at={{ x: 10, y: 10 }}
        onCommand={onCommand}
        onClose={vi.fn()}
        entries={[
          { kind: "label", label: "Ведут в «Входящие»" },
          { kind: "item", command: "linkAction", label: "Входящие", meta: "зона · клик", arg: "0" },
          { kind: "divider" },
          { kind: "label", label: "Создать" },
          { kind: "item", command: "linkAction", label: "Новая зона…", disabled: "Появится на следующих этапах редактора" },
          { kind: "divider" },
          { kind: "note", text: "Действия, которые ведут в другие сцены, здесь не предлагаются" },
        ]}
      />,
    );
    expect(screen.getByText("Рабочий стол → Входящие · маршрут «Маршрут 4»")).toBeTruthy();
    expect(screen.getByText("Ведут в «Входящие»")).toBeTruthy();
    expect(screen.getByText("Создать")).toBeTruthy();
    expect(screen.getByText("Действия, которые ведут в другие сцены, здесь не предлагаются")).toBeTruthy();
    expect(screen.getAllByRole("menuitem")).toHaveLength(2);
    fireEvent.click(screen.getByRole("menuitem", { name: /Входящие/ }));
    expect(onCommand).toHaveBeenCalledWith("linkAction", "0");
  });

  it("рисует у пункта маршрута цветной квадратик слоя вместо значка (10.9)", () => {
    render(
      <PopupMenu
        label="Для какого маршрута"
        at={{ x: 10, y: 10 }}
        onCommand={vi.fn()}
        onClose={vi.fn()}
        entries={[{ kind: "item", command: "linkRoute", label: "Маршрут 4", swatch: "rgb(1, 2, 3)", arg: "route-1" }]}
      />,
    );
    // The menu renders into a portal on the page body.
    const swatch = document.body.querySelector<HTMLElement>(".tb-simed-layer__swatch");
    expect(swatch?.style.background).toBe("rgb(1, 2, 3)");
  });
});
