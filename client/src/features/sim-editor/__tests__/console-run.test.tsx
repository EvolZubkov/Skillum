/**
 * @module features/sim-editor/__tests__/console-run
 * @description Stage К2, task 12 (PLAN_sim_console_k2.md; cards 17.17–17.22): the author's test run with a console.
 * The run layer plays the console with the participant's player, and its keys — Enter, the arrows, Tab, Ctrl+C,
 * Ctrl+L — stay the console's: the views left mounted under the layer (the dictionary, the second level of the map)
 * leave them alone. «Тестовый прогон с текущей сцены» from the description, the graph or the dictionary of a console
 * starts on a scene the console stands on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { consoleOf, consoleRunScene } from "../document/consoles";
import { inTestRun } from "../keymap";
import { DictView } from "../console/dict-view";
import { RunLayer } from "../run/run-layer";

/** A stand-in for the run layer in the document, as the window renders it over the editor. */
function runLayerStandIn(): () => void {
  const el = document.createElement("div");
  el.className = "tb-simed-run";
  document.body.appendChild(el);
  return () => el.remove();
}

describe("К2, task 12: the keys under a test run", () => {
  it("inTestRun follows the run layer in the document", () => {
    expect(inTestRun()).toBe(false);
    const drop = runLayerStandIn();
    expect(inTestRun()).toBe(true);
    drop();
    expect(inTestRun()).toBe(false);
  });

  it("the dictionary under a run leaves Ctrl+F alone", () => {
    const s = withConsole();
    render(<DictView scenario={s} console={consoleOf(s, "router")!} onOpen={vi.fn()} onDelete={vi.fn()} />);
    const search = screen.getByLabelText("Найти команду");
    const drop = runLayerStandIn();
    const passed = fireEvent.keyDown(window, { key: "f", code: "KeyF", ctrlKey: true });
    expect(passed).toBe(true);
    expect(document.activeElement).not.toBe(search);
    drop();
    fireEvent.keyDown(window, { key: "f", code: "KeyF", ctrlKey: true });
    expect(document.activeElement).toBe(search);
  });
});

describe("К2, task 12: the console in the run layer", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const mount = () => {
    const s = withConsole();
    const view = render(
      <RunLayer scenario={s} device={s.variants[0].id} start="start" mediaUrl={(f) => f} onBack={vi.fn()} onExport={vi.fn()} />,
    );
    const field = view.container.querySelector<HTMLInputElement>(".tbsim__con-field");
    return { ...view, field: field! };
  };
  const protocol = () => within(screen.getByRole("complementary", { name: "Протокол прогона" }));
  const enter = (field: HTMLInputElement, line: string) => {
    act(() => {
      fireEvent.change(field, { target: { value: line } });
      fireEvent.input(field, { target: { value: line } });
    });
    act(() => { fireEvent.keyDown(field, { key: "Enter", code: "Enter" }); });
  };

  it("the console of the start scene is played: a command reaches the screen and the protocol", () => {
    const { container, field } = mount();
    expect(field).toBeTruthy();
    enter(field, "enable");
    expect(container.querySelector(".tbsim__con")?.textContent).toContain("Password:");
    expect(protocol().getByText(/enable/)).toBeTruthy();
    // A console line is an action of the run; its keys are not.
    expect(protocol().getByText("действий 1")).toBeTruthy();
    act(() => { fireEvent.keyDown(field, { key: "c", code: "KeyC", ctrlKey: true }); });
    expect(protocol().getByText("действий 1")).toBeTruthy();
  });

  it("Tab, Ctrl+L, Ctrl+C and the arrows are the console's: the browser default is cancelled", () => {
    const { field } = mount();
    for (const key of [
      { key: "Tab", code: "Tab" },
      { key: "l", code: "KeyL", ctrlKey: true },
      { key: "c", code: "KeyC", ctrlKey: true },
      { key: "ArrowUp", code: "ArrowUp" },
      { key: "ArrowDown", code: "ArrowDown" },
    ]) {
      expect(fireEvent.keyDown(field, key), key.code).toBe(false);
    }
  });
});

describe("К2, task 12: «с текущей сцены» from a console view", () => {
  const s = withConsole((x) => {
    const v = x.variants[0];
    // A second place of the console on a scene after the start.
    const other = v.scenes.find((sc) => sc.id !== v.start)!;
    other.consoles = [{ console: "router", x: 0, y: 0, w: 400, h: 200, editable: true }];
  });
  const v = s.variants[0];
  const other = v.scenes.find((sc) => sc.id !== v.start)!.id;
  const bare = v.scenes.find((sc) => sc.id !== v.start && sc.id !== other)!.id;

  it("the scene shown last counts when the console stands on it", () => {
    expect(consoleRunScene(s, v.id, "router", other)).toBe(other);
  });

  it("otherwise the start scene, when the console stands there", () => {
    expect(consoleRunScene(s, v.id, "router", bare)).toBe(v.start);
  });

  it("otherwise its first place on the device", () => {
    const off = withConsole((x) => {
      const w = x.variants[0];
      w.scenes.find((sc) => sc.id === w.start)!.consoles = undefined;
      w.scenes.find((sc) => sc.id === other)!.consoles = [{ console: "router", x: 0, y: 0, w: 400, h: 200 }];
    });
    expect(consoleRunScene(off, v.id, "router", bare)).toBe(other);
  });

  it("a console without a place on the device keeps the scene shown last", () => {
    const none = withConsole((x) => { x.variants[0].scenes.forEach((sc) => { sc.consoles = undefined; }); });
    expect(consoleRunScene(none, v.id, "router", bare)).toBe(bare);
  });
});
