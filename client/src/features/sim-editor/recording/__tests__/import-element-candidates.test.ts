/**
 * @module features/sim-editor/recording/__tests__/import-element-candidates.test
 * @description Candidates of an element (card 19.60): while a window drawn inside the page stays open over the same
 * scene, a frame that differs only inside it is a candidate of its element, not an element of its own. Its clicks go to
 * the element, a key that only changed the inside of the window has no outcome, the click that closed the window hides
 * the element; the plan makes one layer, the author may take its image from a candidate or cut the frame out as an
 * element of its own.
 */
import { describe, expect, it } from "vitest";
import { draftActions } from "../actions";
import type { Pixels, Rect } from "../compare";
import { NameBook } from "../names";
import { buildPlan, defaultRows, summaryLines } from "../plan";
import { assignRoles, type FrameRole, type RoleChoice } from "../roles";
import type { RecEvent, RecFrame, Recording } from "../schema";
import { passageOf } from "../visits";
import { sampleRecording } from "./sample";
import { SCREEN, dimmedWith, paint, plain } from "./screens";

const WIN: Rect = { x: 103, y: 77, w: 190, h: 150 };
/** A row of the list inside the window, selected: `i` from 0. */
const row = (i: number): Rect => ({ x: WIN.x + 10, y: WIN.y + 40 + i * 24, w: WIN.w - 20, h: 20 });
/** The button «Выбрать» inside the window. */
const CHOOSE: Rect = { x: WIN.x + 100, y: WIN.y + 120, w: 70, h: 22 };

const desk = plain(200);
const form = paint(plain(245), { x: 40, y: 40, w: 200, h: 20 }, [120, 120, 120]);
const dialog = paint(dimmedWith(form, WIN, 0.5), CHOOSE, [90, 90, 200]);
const selected = (i: number) => paint(dialog, row(i), [200, 220, 255]);
/** The form after the choice: the field got its value. */
const filled = paint(form, { x: 44, y: 44, w: 80, h: 12 }, [20, 20, 20]);

const click = (t: number, frame: number, x: number, y: number): RecEvent =>
  ({ t, type: "click", button: "left", double: false, x, y, inside: true, frame }) as RecEvent;
const key = (t: number, frame: number, keys: string): RecEvent => ({ t, type: "key", keys, frame });

/** The registered document: the final scene. */
const done = paint(plain(250), { x: 50, y: 50, w: 300, h: 40 }, [0, 120, 0]);

/**
 * The pass: desk → form, a click opens the window, ↓ ↓ move the selection, «Выбрать» closes it, a click saves the form
 * and the final scene comes.
 */
const SPECS: { id: number; px: Pixels }[] = [
  { id: 1, px: desk }, { id: 2, px: form }, { id: 3, px: dialog }, { id: 4, px: selected(0) },
  { id: 5, px: selected(1) }, { id: 6, px: filled }, { id: 7, px: done },
];
const EVENTS: RecEvent[] = [
  click(500, 1, 10, 10), click(1500, 2, 60, 50), key(2500, 3, "ArrowDown"), key(3500, 4, "ArrowDown"),
  click(4500, 5, CHOOSE.x + 30, CHOOSE.y + 10), click(5500, 6, 300, 250),
];

/** The analysis and the plan of the pass, with the author's choices and images. */
async function build(o: { choices?: Map<number, RoleChoice>; images?: Map<number, number> } = {}) {
  const base = sampleRecording();
  const frames: RecFrame[] = SPECS.map((s, i) => ({
    ...base.frames[0], id: s.id, t: i * 1000, file: `frames/${s.id}.png`, trigger: i === 0 ? "start" : "click",
    size: { w: SCREEN.w, h: SCREEN.h }, windows: [], obscured: [],
  }));
  const rec: Recording = { ...base, frames, events: EVENTS };
  const map = new Map(SPECS.map((s) => [s.id, s.px]));
  const pixels = async (id: number) => map.get(id) ?? null;
  const passage = passageOf(rec);
  const roles = await assignRoles({ rec, passage, pixels, choices: o.choices, images: o.images });
  const actions = await draftActions({ rec, passage, roles, pixels, dpr: 1 });
  const plan = buildPlan({ rec, passage, roles, actions, names: new NameBook(), dpr: 1 });
  return { rec, passage, roles, actions, plan };
}

describe("кандидаты элемента", () => {
  it("кадры открытого окна — кандидаты элемента, а не свои элементы", async () => {
    const { roles, passage } = await build();
    const frag = roles.roles.get(3) as Extract<FrameRole, { kind: "fragment" }>;
    expect(frag.kind).toBe("fragment");
    expect(frag.element).toBeUndefined();
    expect(frag.rect).toEqual(WIN);
    for (const f of [4, 5]) {
      expect(roles.roles.get(f)).toEqual({ ...frag, element: 3 });
    }
    expect(roles.roles.get(6)?.kind).toBe("candidate");
    expect(roles.elements).toEqual([{ first: 3, frames: [3, 4, 5], image: 3 }]);
    expect(defaultRows(passage, roles))
      .toEqual(["scene:0", "scene:1", "element:3", "frame:4", "frame:5", "frame:6", "scene:2"]);
  });

  it("клик на кандидате — зона элемента и «Скрыть» его; клавиши внутри окна реакции не дают", async () => {
    const { actions } = await build();
    expect(actions.keys).toEqual([]);
    const zone = actions.zones.find((z) => z.clicks.some((c) => c.event === 4))!;
    expect(zone.owner.fragment).toBe(3);
    expect(zone.clicks[0].outcome).toEqual({ kind: "hide", fragment: 3 });
    const open = actions.zones.find((z) => z.clicks.some((c) => c.event === 1))!;
    expect(open.clicks[0].outcome).toEqual({ kind: "show", fragment: 3 });
  });

  it("план: один слой, кандидаты элемента названы в сводке", async () => {
    const { plan } = await build();
    expect(plan.elements.map((e) => [e.row, e.source, e.image])).toEqual([["element:3", 3, 3]]);
    expect(plan.counts.layers).toBe(1);
    expect(plan.counts.elementCandidates).toEqual([4, 5]);
    expect(summaryLines(plan, "запись")[0]).toContain("кадры 4, 5 — кандидаты элементов, в сценарий не попадут");
  });

  it("«Использовать в элементе» — изображение слоя из кандидата, первый кадр становится кандидатом", async () => {
    const { roles, plan } = await build({ images: new Map([[3, 5]]) });
    expect(roles.elements[0].image).toBe(5);
    expect(plan.elements[0].image).toBe(5);
    expect(plan.counts.elementCandidates).toEqual([3, 4]);
  });

  it("«Фрагмент на сцену» у кандидата — свой элемент, следующий кадр окна — его кандидат", async () => {
    const choices = new Map<number, RoleChoice>([[4, { kind: "fragment", scene: { kind: "new", first: 2 } }]]);
    const { roles, plan } = await build({ choices });
    expect((roles.roles.get(4) as Extract<FrameRole, { kind: "fragment" }>).element).toBeUndefined();
    expect(roles.elements.map((e) => [e.first, e.frames])).toEqual([[3, [3]], [4, [4, 5]]]);
    expect(plan.counts.layers).toBe(2);
  });

  it("выбор элемента автором — кандидат того элемента", async () => {
    const choices = new Map<number, RoleChoice>([
      [4, { kind: "fragment", scene: { kind: "new", first: 2 } }],
      [5, { kind: "candidate", scene: { kind: "new", first: 2 }, element: 3 }],
    ]);
    const { roles } = await build({ choices });
    expect(roles.elements.map((e) => [e.first, e.frames])).toEqual([[3, [3, 5]], [4, [4]]]);
  });
});
