/**
 * @module features/sim-editor/recording/__tests__/focus-walk.test
 * @description Task Р29 of the recording import: the Tab order of a recording from the difference of the frames
 * before and after each press, matched to the known places of the scene (`../focus-walk`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { draftActions } from "../actions";
import { openRecording } from "../archive";
import { ordersOf, placesOf, walkFocus, type FocusStep } from "../focus-walk";
import { assignRoles, type ExistingScene } from "../roles";
import { passageOf } from "../visits";
import { decodePng } from "./png";

/** Read a sample and walk its Tab presses. */
async function walk(name: string) {
  const opened = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", `${name}.skrec`))));
  if (!opened.ok) throw new Error(name);
  const rec = opened.archive.description;
  const files = new Map(rec.frames.map((f) => [f.id, f.file]));
  const pixels = async (id: number) => {
    const got = await opened.archive.frame(files.get(id)!);
    return got.ok ? decodePng(got.bytes) : null;
  };
  const passage = passageOf(rec);
  const roles = await assignRoles({ rec, passage, pixels });
  const actions = await draftActions({ rec, passage, roles, pixels, dpr: 1 });
  return { rec, roles, actions, walk: await walkFocus({ rec, passage, roles, actions, pixels }) };
}

const scene = { kind: "new", index: 0 } as const;
const field = (index: number) => ({ kind: "field", index }) as const;

/** A press of the walk for {@link ordersOf}. */
function press(from: FocusStep["from"], to: FocusStep["to"], back = false): FocusStep {
  return { event: 0, visit: 0, scene, back, from, to, reason: to ? "found" : "unknown", region: null };
}

describe("порядок обхода по серии Tab", () => {
  it("клик в поле только рисует рамку фокуса: он фокус поля, а не зона", async () => {
    const { roles, actions } = await walk("tab");
    expect([...roles.roles].map(([id, r]) => [id, r.kind])).toEqual([
      [1, "scene"], [2, "candidate"], [3, "candidate"], [4, "candidate"], [5, "candidate"], [6, "candidate"],
      [7, "candidate"], [8, "candidate"], [9, "scene"],
    ]);
    expect(actions.zones).toEqual([]);
    expect(actions.fields.map((f) => [f.rect, f.source, f.focus])).toEqual([
      [{ x: 101, y: 71, w: 198, h: 22 }, "click", 0],
      [{ x: 101, y: 121, w: 198, h: 22 }, "frame", null],
      [{ x: 101, y: 171, w: 198, h: 22 }, "frame", null],
    ]);
    expect(actions.keys.map((k) => [k.keys, k.outcome.kind])).toEqual([["Enter", "goto"]]);
  });

  it("Tab переводит фокус с поля на поле; рамка на месте без заготовки — не найдено", async () => {
    const { walk: w } = await walk("tab");
    expect(w.steps.map((s) => [s.event, s.from, s.to, s.reason])).toEqual([
      [2, field(0), field(1), "found"],
      [4, field(1), field(2), "found"],
      [6, field(2), null, "unknown"],
    ]);
    // The ring around «Сохранить», the button no click fell on.
    expect(w.steps[2].region).toEqual({ x: 296, y: 240, w: 152, h: 48 });
    expect(w.orders).toEqual([{ scene, order: [field(0), field(1), field(2)], steps: [0, 1, 2], missed: 1 }]);
  });

  it("Shift+Tab ставит место перед тем, с которого ушёл фокус", () => {
    const zone = { kind: "zone", index: 0 } as const;
    const [o] = ordersOf([press(field(0), field(1)), press(field(0), zone, true)]);
    expect(o.order).toEqual([zone, field(0), field(1)]);
    expect(o.missed).toBe(0);
  });

  it("ненайденное нажатие рвёт цепочку: следующее дописывает найденное в конец", () => {
    const [o] = ordersOf([press(field(0), field(1)), press(field(1), null), press(null, field(2)),
      press(field(2), field(0))]);
    expect(o.order).toEqual([field(0), field(1), field(2)]);
    expect(o.missed).toBe(1);
  });

  it("на сцене сценария места — заготовки и зоны и поля сцены, которых заготовки не повторяют", () => {
    const rect = { x: 0, y: 0, w: 10, h: 10 };
    const owner = { scene: { kind: "existing", key: "s1" } as const, fragment: null };
    const places = placesOf({
      actions: {
        zones: [{ index: 0, owner, rect, found: "image", clicks: [], scenario: { id: "z1", name: "z1", rect } }],
        fields: [],
      } as unknown as Parameters<typeof placesOf>[0]["actions"],
      existing: [{ key: "s1", zones: [{ id: "z1", name: "z1", rect }, { id: "z2", name: "z2", rect }],
        fields: [{ id: "f1", name: "f1", rect }] }] as unknown as ExistingScene[],
    }, owner.scene);
    expect(places.map((p) => p.target)).toEqual([
      { kind: "zone", index: 0 }, { kind: "scenario-zone", id: "z2" }, { kind: "scenario-field", id: "f1" },
    ]);
  });
});
