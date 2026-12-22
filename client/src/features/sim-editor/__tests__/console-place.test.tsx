/**
 * @module features/sim-editor/__tests__/console-place
 * @description Stage К2, task 9 (PLAN_sim_console_k2.md; card 17.15): a console place is an object of its scene on the
 * canvas — moved, resized, hidden, bound to an element, taken off the scene; hit under the pointer over the elements;
 * drawn with the banner and the prompt of the start mode; its menu and its properties.
 */
import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario, Scene } from "@shared/sim/contract";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { addConsole, setPlaceConsole } from "../document/consoles";
import { deleteObjects, frameOf, moveObjects, objectsInFrame, sceneOf, setFrame, setHidden } from "../document/objects";
import { boxesIntersect } from "../canvas/geometry";
import { hasHandles, hitAt, statusLine } from "../canvas/gesture";
import { canvasSelection, selectionOf } from "../canvas/scene-canvas";
import { objectMenu } from "../canvas/menus";
import { consoleIdle } from "../canvas/console-place-view";
import { CONSOLE_DEF_TEXT, ConsolePlacePanel } from "../inspector/console-place-panel";
import type { MenuEntry } from "../window/menus";

/** The fixture with a second element over the screenshot. */
function fixture(mutate: (s: Scenario, sc: Scene) => void = () => {}): { s: Scenario; dev: string; sc: string } {
  const s = withConsole((x) => {
    const v = x.variants[0];
    const scene = v.scenes.find((y) => y.id === v.start)!;
    const shot = scene.elements?.[0];
    scene.elements = [...(scene.elements ?? []), { id: "panel", media: shot?.media ?? x.media[0].id, x: 0, y: 0, w: 100, h: 100 }];
    mutate(x, scene);
  });
  return { s, dev: s.variants[0].id, sc: s.variants[0].start };
}
const placeOf = (s: Scenario, dev: string, sc: string) => sceneOf(s, dev, sc)!.consoles?.[0];
const ref = { kind: "console" as const, id: "router" };
const labels = (e: (MenuEntry | { kind: "divider" })[]) => e.map((x) => (x.kind === "divider" ? "—" : x.label));

describe("К2, task 9: a console place is an object of its scene", () => {
  it("its frame is the place; it moves, resizes and hides", () => {
    const { s, dev, sc } = fixture();
    expect(frameOf(s, sceneOf(s, dev, sc)!, ref)).toEqual({ x: 10, y: 10, w: 600, h: 300 });
    const moved = moveObjects(s, dev, sc, [ref], -20, 5)!;
    // The window may stand past the edge of the scene, as a field does.
    expect(placeOf(moved, dev, sc)).toMatchObject({ x: -10, y: 15, w: 600, h: 300 });
    const sized = setFrame(s, dev, sc, ref, { x: 1, y: 2, w: 300, h: 200 })!;
    expect(placeOf(sized, dev, sc)).toMatchObject({ x: 1, y: 2, w: 300, h: 200, editable: true });
    expect(setFrame(sized, dev, sc, ref, { x: 1, y: 2, w: 300, h: 200 })).toBeNull();
    const hidden = setHidden(s, dev, sc, [ref], true)!;
    expect(placeOf(hidden, dev, sc)?.hidden).toBe(true);
    expect(placeOf(setHidden(hidden, dev, sc, [ref], false)!, dev, sc)).not.toHaveProperty("hidden");
  });

  it("a place bound to an element moves and goes with it; taken off, the console stays", () => {
    const { s, dev, sc } = fixture((_x, scene) => { scene.consoles![0].element = "panel"; });
    const moved = moveObjects(s, dev, sc, [{ kind: "element", id: "panel" }], 5, 5)!;
    expect(placeOf(moved, dev, sc)).toMatchObject({ x: 15, y: 15 });
    expect(sceneOf(deleteObjects(s, dev, sc, [{ kind: "element", id: "panel" }])!, dev, sc)).not.toHaveProperty("consoles");
    const off = deleteObjects(s, dev, sc, [ref])!;
    expect(sceneOf(off, dev, sc)).not.toHaveProperty("consoles");
    expect(off.consoles?.map((c) => c.id)).toEqual(["router"]);
  });

  it("the marquee takes it; the selection maps both ways", () => {
    const { s, dev, sc } = fixture();
    expect(objectsInFrame(s, sceneOf(s, dev, sc)!, { x: 500, y: 200, w: 20, h: 20 }, boxesIntersect)).toContainEqual(ref);
    const w = selectionOf(dev, sc, ref);
    expect(w).toEqual({ kind: "consolePlace", device: dev, scene: sc, console: "router" });
    expect(canvasSelection([w], dev, sc)).toEqual({ objects: [ref], single: ref });
  });

  it("the pointer hits the window over the elements; a hidden one only while selected; it has markers", () => {
    const { s, dev, sc } = fixture((_x, scene) => { scene.zones = []; scene.fields = []; });
    const scene = sceneOf(s, dev, sc)!;
    const none = { objects: [], single: null };
    expect(hitAt(s, scene, [50, 50], 4, none)).toEqual({ kind: "object", ref });
    expect(hasHandles(scene, ref)).toBe(true);
    const hidden = setHidden(s, dev, sc, [ref], true)!;
    const hs = sceneOf(hidden, dev, sc)!;
    expect(hitAt(hidden, hs, [50, 50], 4, none)).toEqual({ kind: "object", ref: { kind: "element", id: "panel" } });
    expect(hitAt(hidden, hs, [50, 50], 4, { objects: [ref], single: ref })).toEqual({ kind: "object", ref });
    expect(hitAt(s, scene, [610, 310], 4, { objects: [ref], single: ref })).toEqual({ kind: "handle", ref, handle: "se" });
    expect(statusLine({ kind: "consolePlace" })).toBe("Выделено место консоли · тяните — сдвинуть · маркеры — размер · стрелки — 1 px, Shift — 10 px");
  });

  it("the window shows the banner and the prompt of the start mode; a place without input shows no prompt", () => {
    const { s, dev, sc } = fixture();
    const place = placeOf(s, dev, sc)!;
    expect(consoleIdle(s, place)).toEqual({ banner: ["[b]Router[/]"], prompt: "router>" });
    expect(consoleIdle(s, { ...place, editable: false })).toEqual({ banner: ["[b]Router[/]"], prompt: null });
  });

  it("another console in the place takes its Tab order and the reactions showing it", () => {
    const { s, dev, sc } = fixture((_x, scene) => {
      scene.focus = { initial: "console:router", order: ["console:router"] };
      scene.onEnter = { branches: [{ effects: [{ show: "console:router" }] }] };
    });
    const r = addConsole(s);
    const out = setPlaceConsole(r.scenario, dev, sc, "router", r.id)!;
    const scene = sceneOf(out, dev, sc)!;
    expect(scene.consoles?.[0].console).toBe(r.id);
    expect(scene.focus).toEqual({ initial: `console:${r.id}`, order: [`console:${r.id}`] });
    expect(scene.onEnter?.branches?.[0].effects).toEqual([{ show: `console:${r.id}` }]);
    expect(setPlaceConsole(out, dev, sc, r.id, r.id)).toBeNull();
  });

  it("the menu of the place: the description, the graph, hidden, the element, off the scene", () => {
    const { s, dev, sc } = fixture();
    expect(labels(objectMenu(sceneOf(s, dev, sc)!, [ref], { canPaste: false }))).toEqual([
      "Открыть описание", "Открыть граф", "—", "Скрыто", "Привязать к элементу", "—", "Убрать со сцены",
    ]);
  });
});

describe("К2, task 9: the properties of a console place", () => {
  function Host(p: { s: Scenario; dev: string; sc: string; onDef: () => void; onGraph: () => void }) {
    const [s, setS] = useState(p.s);
    const scene = sceneOf(s, p.dev, p.sc)!;
    return (
      <ConsolePlacePanel
        scenario={s}
        device={p.dev}
        scene={scene}
        place={scene.consoles![0]}
        apply={(_l, run) => { const n = run(s); if (n) setS(n); }}
        onOpenDef={p.onDef}
        onOpenGraph={p.onGraph}
      />
    );
  }

  it("«Принимает ввод» and «Скрыто» switch; the description opens", () => {
    const { s, dev, sc } = fixture();
    const onDef = vi.fn();
    const onGraph = vi.fn();
    render(<Host s={s} dev={dev} sc={sc} onDef={onDef} onGraph={onGraph} />);
    const input = screen.getByRole("checkbox", { name: /^Принимает ввод/ });
    expect(input).toBeChecked();
    fireEvent.click(input);
    expect(screen.getByRole("checkbox", { name: /^Принимает ввод/ })).not.toBeChecked();
    const hidden = screen.getByRole("checkbox", { name: /^Скрыто/ });
    expect(hidden).not.toBeChecked();
    fireEvent.click(hidden);
    expect(screen.getByRole("checkbox", { name: /^Скрыто/ })).toBeChecked();
    expect(screen.getByText(CONSOLE_DEF_TEXT)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Открыть описание" }));
    fireEvent.click(screen.getByRole("button", { name: "Открыть граф" }));
    expect(onDef).toHaveBeenCalledTimes(1);
    expect(onGraph).toHaveBeenCalledTimes(1);
  });
});

describe("К2, task 13: a selected console shows its scenes over the canvas (card 17.1)", () => {
  it("the line names the scenes it stands on, or says it stands on none", () => {
    expect(statusLine({ kind: "consoleScenes", console: "Консоль администратора", scenes: ["Рабочий стол"] }))
      .toBe("Консоль «Консоль администратора» стоит на 1 сцене: Рабочий стол");
    expect(statusLine({ kind: "consoleScenes", console: "К", scenes: ["А", "Б"] })).toBe("Консоль «К» стоит на 2 сценах: А, Б");
    expect(statusLine({ kind: "consoleScenes", console: "К", scenes: [] })).toBe("Консоль «К» не стоит ни на одной сцене устройства");
  });
});
