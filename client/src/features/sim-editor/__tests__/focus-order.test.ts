/**
 * @module features/sim-editor/__tests__/focus-order
 * @description Plan Э7, task 4: the commands of the Tab order of a scene (card 7.2) — the derived order is written down
 * by the first change, «Фокус при входе» and «Кнопка по умолчанию» stay inside the order, a removed target clears them,
 * and the result passes the checks.
 */
import { describe, it, expect } from "vitest";
import type { Scenario, Scene } from "@shared/sim/contract";
import { focusOrder } from "@shared/sim/focus";
import { validateScenario } from "@shared/sim/validate";
import { archiveFilesOf, exampleFull } from "../../../../../tests/helpers/sim-example";
import {
  addToFocus, focusCandidates, focusItems, moveFocus, removeFromFocus, setFocusDefault, setFocusInitial, setFocusOrder,
} from "../document/focus-order";

/** The first scene with at least two targets of the order. */
function sceneWithOrder(s: Scenario): { device: string; scene: string } {
  for (const v of s.variants) {
    for (const x of v.scenes) if (focusOrder(x).length >= 2) return { device: v.id, scene: x.id };
  }
  throw new Error("no scene");
}

const sceneIn = (s: Scenario, at: { device: string; scene: string }): Scene =>
  s.variants.find((v) => v.id === at.device)!.scenes.find((x) => x.id === at.scene)!;

const errors = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) }).issues.filter((i) => i.level === "error");

// The first validation loads the whole checker: under a loaded run it can pass the default 5 s.
describe("порядок обхода (7.2)", { timeout: 20_000 }, () => {
  it("перестановка записывает выведенный порядок и проходит проверки", () => {
    const s = exampleFull();
    const at = sceneWithOrder(s);
    const before = focusOrder(sceneIn(s, at));
    const a = moveFocus(s, at.device, at.scene, 0, 1)!;
    expect(sceneIn(a, at).focus?.order).toEqual([before[1], before[0], ...before.slice(2)]);
    expect(moveFocus(s, at.device, at.scene, 1, 1)).toBeNull();
    expect(errors(a)).toEqual(errors(s));
  });

  it("убрать и добавить: кандидат появляется и уходит", () => {
    const s = exampleFull();
    const at = sceneWithOrder(s);
    const first = focusOrder(sceneIn(s, at))[0];
    const a = removeFromFocus(s, at.device, at.scene, first)!;
    expect(focusItems(a, sceneIn(a, at)).map((i) => i.target)).not.toContain(first);
    expect(focusCandidates(a, sceneIn(a, at)).map((i) => i.target)).toContain(first);
    const b = addToFocus(a, at.device, at.scene, first)!;
    expect(focusOrder(sceneIn(b, at)).at(-1)).toBe(first);
    expect(addToFocus(b, at.device, at.scene, first)).toBeNull();
  });

  it("фокус при входе и кнопка по умолчанию — только из порядка; убранный пункт их очищает", () => {
    const s = exampleFull();
    const at = sceneWithOrder(s);
    const order = focusOrder(sceneIn(s, at));
    const zone = order.find((t) => t.startsWith("zone:"))!;
    const a = setFocusDefault(setFocusInitial(s, at.device, at.scene, zone)!, at.device, at.scene, zone.slice(5))!;
    expect(sceneIn(a, at).focus).toMatchObject({ initial: zone, default: zone.slice(5) });
    expect(setFocusInitial(s, at.device, at.scene, "zone:нет-такой")).toBeNull();
    const b = removeFromFocus(a, at.device, at.scene, zone)!;
    expect(sceneIn(b, at).focus?.initial).toBeUndefined();
    expect(sceneIn(b, at).focus?.default).toBeUndefined();
  });

  it("повтор в порядке не принимается", () => {
    const s = exampleFull();
    const at = sceneWithOrder(s);
    const order = focusOrder(sceneIn(s, at));
    expect(setFocusOrder(s, at.device, at.scene, [order[0], order[0]])).toBeNull();
  });
});
