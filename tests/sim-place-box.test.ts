/**
 * @module tests/sim-place-box
 * @description The bounding box of a field place in the player and the engine (`placeBox`): the editor frames a
 * place the same way (`placeFrame`), so «Показать зоны», the hint, the context menu and the form a field belongs to
 * see the whole place — every option of a choice, not only the first, and the hit area of a check box.
 */
import { describe, it, expect, afterEach, beforeEach } from "vitest";
import type { FieldPlacement, Scenario } from "@shared/sim/contract";
import { placeBox } from "@shared/sim/hints";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import { exampleE1 } from "./helpers/sim-example";

describe("рамка места поля", () => {
  it("выбор вариантами — все варианты целиком, а не первый", () => {
    const p: FieldPlacement = {
      field: "t",
      options: [
        { value: "a", mark: [360, 406, 30, 31], hit: [361, 403, 238, 35] },
        { value: "b", mark: [360, 442, 30, 31], hit: [361, 438, 238, 35] },
        { value: "c", mark: [360, 478, 30, 31], hit: [361, 474, 238, 35] },
      ],
    };
    expect(placeBox(p)).toEqual({ x: 360, y: 403, w: 239, h: 106 });
  });

  it("флажок — отметка и зона нажатия, даже при собственной рамке", () => {
    expect(placeBox({ field: "u", x: 422, y: 780, w: 48, h: 48, mark: [430, 788, 32, 32], hit: [422, 780, 300, 48] }))
      .toEqual({ x: 422, y: 780, w: 300, h: 48 });
  });

  it("текстовое поле и список — своя рамка; выбор без вариантов — рамка, в которой нарисован", () => {
    expect(placeBox({ field: "n", x: 1, y: 2, w: 3, h: 4 })).toEqual({ x: 1, y: 2, w: 3, h: 4 });
    expect(placeBox({ field: "e", x: 10, y: 20, w: 300, h: 40, view: "list", options: [{ value: "a", mark: [0, 0, 5, 5], hit: [0, 0, 500, 5] }] }))
      .toEqual({ x: 10, y: 20, w: 300, h: 40 });
    expect(placeBox({ field: "c", x: 5, y: 6, w: 7, h: 8, options: [] })).toEqual({ x: 5, y: 6, w: 7, h: 8 });
    expect(placeBox({ field: "z" })).toBeNull();
  });
});

describe("«Показать зоны»: контур места поля", () => {
  let root: HTMLElement;
  let mounted: MountedPlayer | null = null;
  beforeEach(() => { root = document.createElement("div"); document.body.append(root); });
  afterEach(() => { mounted?.destroy(); mounted = null; root.remove(); });

  it("у выбора вариантами контур обводит все варианты", () => {
    const s: Scenario = exampleE1();
    s.fields.push({ id: "way", title: "Способ", kind: "choice", options: [{ label: "Почта", value: "post" }, { label: "Курьер", value: "courier" }] });
    const form = s.variants[0].scenes.find((x) => x.id === "form")!;
    form.fields!.push({
      field: "way",
      options: [
        { value: "post", mark: [1500, 300, 30, 30], hit: [1500, 300, 300, 30] },
        { value: "courier", mark: [1500, 350, 30, 30], hit: [1500, 350, 300, 30] },
      ],
    });
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => `/m/${f}`, startScene: "form", showZones: true });
    const boxes = [...root.querySelectorAll<HTMLElement>(".tbsim__zonebox")]
      .map((n) => [n.style.left, n.style.top, n.style.width, n.style.height].join(" "));
    expect(boxes).toContain("1500px 300px 300px 80px");
  });
});
