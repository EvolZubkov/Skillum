/**
 * @module features/sim-editor/recording/__tests__/roles.test
 * @description Task Р6 of the recording import: the role the analysis proposes for each frame — new scene, candidate,
 * fragment by the recorder's window and by the dimming, wheel series through the stitching core, skip, `overflow`,
 * a foreign window over the frame — and the frame of a fragment the author asks for (cards 19.19–19.29, 19.38, 19.43).
 */
import { describe, expect, it } from "vitest";
import type { Pixels } from "../compare";
import { fingerprint } from "../compare";
import { assignRoles, chooseImages, fragmentRect, type FrameRole, type Roles } from "../roles";
import type { RecEvent, RecFrame, Recording } from "../schema";
import { passageOf } from "../visits";
import { sampleRecording } from "./sample";
import { LIST_AREA, SCREEN, dimmedWith, listScreen, longList, paint, plain } from "./screens";

type Spec = { id: number; px: Pixels | null; trigger?: RecFrame["trigger"]; patch?: Partial<RecFrame> };

/** A recording of frames one second apart, a click on each frame leading to the next unless events are given. */
function recordingOf(specs: Spec[], events?: RecEvent[]): { rec: Recording; pixels: Map<number, Pixels | null> } {
  const base = sampleRecording();
  const frames: RecFrame[] = specs.map((s, i) => ({
    ...base.frames[0],
    id: s.id,
    t: i * 1000,
    file: `frames/${s.id}.png`,
    trigger: s.trigger ?? (i === 0 ? "start" : "click"),
    size: { w: SCREEN.w, h: SCREEN.h },
    windows: [],
    obscured: [],
    ...s.patch,
  }));
  const ev: RecEvent[] =
    events ??
    specs.slice(0, -1).map((s, i) => ({
      t: i * 1000 + 500, type: "click", button: "left", double: false, x: 10, y: 10, inside: true, frame: s.id,
    }));
  return { rec: { ...base, frames, events: ev }, pixels: new Map(specs.map((s) => [s.id, s.px])) };
}

async function rolesOf(specs: Spec[], events?: RecEvent[]): Promise<Roles> {
  const { rec, pixels } = recordingOf(specs, events);
  return assignRoles({ rec, passage: passageOf(rec), pixels: async (id) => pixels.get(id) ?? null });
}

const kinds = (r: Roles) => [...r.roles.entries()].map(([id, role]) => [id, role.kind]);

const desk = plain(200);
const form = paint(plain(245), { x: 40, y: 40, w: 200, h: 20 }, [120, 120, 120]);
const clock = (px: Pixels, v: number) => paint(px, { x: 370, y: 4, w: 24, h: 10 }, [v, v, v]);

describe("assignRoles", () => {
  it("новая сцена, кандидат по часам в углу, финал на снятой сцене", async () => {
    const r = await rolesOf([{ id: 1, px: desk }, { id: 2, px: form }, { id: 3, px: clock(desk, 0) }]);
    expect(kinds(r)).toEqual([[1, "scene"], [2, "scene"], [3, "candidate"]]);
    const c = r.roles.get(3) as Extract<FrameRole, { kind: "candidate" }>;
    expect(c.scene).toEqual({ kind: "new", index: 0 });
    expect(c.obscured).toBe(false);
    expect(c.difference.regions).toEqual([{ x: 368, y: 0, w: 32, h: 16 }]);
    expect(r.scenes.map((s) => s.frames)).toEqual([[1, 3], [2]]);
    expect(r.visitScene).toEqual([{ kind: "new", index: 0 }, { kind: "new", index: 1 }, { kind: "new", index: 0 }]);
  });

  it("окно меню от рекордера — фрагмент на сцену, над которой оно открылось", async () => {
    const menu = { x: 60, y: 60, w: 120, h: 90 };
    const r = await rolesOf([
      { id: 1, px: desk },
      { id: 2, px: form },
      { id: 3, px: paint(form, menu, [255, 255, 255]), patch: { windows: [{ kind: "menu", rect: menu }] } },
    ]);
    expect(r.roles.get(3)).toEqual({
      kind: "fragment",
      scene: { kind: "new", index: 1 },
      rect: menu,
      source: "window",
      found: { rect: menu, source: "window", window: "menu" },
    });
    expect(r.visitScene[2]).toEqual({ kind: "new", index: 1 });
  });

  it("подсказка и окно, вышедшее за край, фрагмента не дают", async () => {
    const tip = { x: 60, y: 60, w: 120, h: 30 };
    const r = await rolesOf([
      { id: 1, px: form },
      { id: 2, px: paint(form, tip, [255, 255, 200]), patch: { windows: [{ kind: "tooltip", rect: tip }] } },
      {
        id: 3,
        px: paint(form, { x: 300, y: 200, w: 100, h: 100 }, [255, 255, 255]),
        patch: { overflow: true, windows: [{ kind: "menu", rect: { x: 300, y: 200, w: 160, h: 100 } }] },
      },
    ]);
    expect(kinds(r)).toEqual([[1, "scene"], [2, "candidate"], [3, "scene"]]);
    expect(r.notes).toEqual([{ kind: "overflow", frame: 3 }]);
  });

  it("окно внутри страницы по затемнению — фрагмент с рамкой точно по краю окна", async () => {
    const win = { x: 103, y: 77, w: 150, h: 90 };
    const r = await rolesOf([{ id: 1, px: desk }, { id: 2, px: form }, { id: 3, px: dimmedWith(form, win, 0.5) }]);
    expect(r.roles.get(3)).toEqual({ kind: "fragment", scene: { kind: "new", index: 1 }, rect: win, source: "dim",
      found: { rect: win, source: "dim" } });
  });

  it("чужое окно поверх — кандидат сцены предыдущего кадра, хоть и отличается сильно", async () => {
    const foreign = { x: 0, y: 0, w: 300, h: 200 };
    const r = await rolesOf([
      { id: 1, px: desk },
      { id: 2, px: form },
      { id: 3, px: paint(form, foreign, [10, 80, 10]), patch: { obscured: [foreign] } },
    ]);
    const c = r.roles.get(3) as Extract<FrameRole, { kind: "candidate" }>;
    expect(c.kind).toBe("candidate");
    expect(c.scene).toEqual({ kind: "new", index: 1 });
    expect(c.obscured).toBe(true);
    expect(r.scenes[1].frames).toEqual([2, 3]);
  });

  it("кадр без файла — «Пропустить» и строка отчёта; следующий кадр видит сцену перед ним", async () => {
    const r = await rolesOf([{ id: 1, px: desk }, { id: 2, px: null }, { id: 3, px: clock(desk, 0) }]);
    expect(kinds(r)).toEqual([[1, "scene"], [2, "skip"], [3, "candidate"]]);
    expect(r.notes).toEqual([{ kind: "broken", frame: 2 }]);
    expect(r.visitScene[1]).toEqual({ kind: "new", index: 0 });
  });

  it("первый кадр сцены с подсказкой — изображением становится кандидат", async () => {
    const r = await rolesOf([
      { id: 1, px: desk, patch: { windows: [{ kind: "tooltip", rect: { x: 1, y: 1, w: 9, h: 9 } }] } },
      { id: 2, px: clock(desk, 0) },
    ]);
    expect(r.scenes[0]).toMatchObject({ first: 1, frames: [1, 2], image: 2 });
  });

  it("кандидат сцены существующего сценария", async () => {
    const { rec, pixels } = recordingOf([{ id: 1, px: clock(desk, 50) }, { id: 2, px: form }]);
    const r = await assignRoles({
      rec,
      passage: passageOf(rec),
      pixels: async (id) => pixels.get(id) ?? null,
      existing: [{ key: "desk", print: fingerprint(desk), pixels: async () => desk }],
    });
    expect(r.roles.get(1)).toMatchObject({ kind: "candidate", scene: { kind: "existing", key: "desk" } });
    expect(r.roles.get(2)).toEqual({ kind: "scene", index: 0 });
  });

  describe("серия колеса", () => {
    const list = longList(LIST_AREA.w, 800, 3);
    const wheel = (t: number, frame: number): RecEvent => ({
      t, type: "wheel", dx: 0, dy: 120, x: 100, y: 100, inside: true, frame,
    });

    it("кадры серии — «Прокрутка», кадр начала остаётся сценой, область — по сдвигу строк", async () => {
      const r = await rolesOf(
        [
          { id: 1, px: listScreen(list, 0, 0) },
          { id: 2, px: listScreen(list, 120, 1), trigger: "scroll" },
          { id: 3, px: listScreen(list, 240, 2), trigger: "scroll" },
          { id: 4, px: form, trigger: "click" },
        ],
        [
          wheel(500, 1),
          wheel(1500, 2),
          { t: 2500, type: "click", button: "left", double: false, x: 9, y: 9, inside: true, frame: 3 },
        ],
      );
      expect(kinds(r)).toEqual([[1, "scene"], [2, "scroll"], [3, "scroll"], [4, "scene"]]);
      expect(r.series).toHaveLength(1);
      expect(r.series[0]).toMatchObject({ start: 1, frames: [2, 3], axis: "y", gap: false });
      expect(r.series[0].area).toEqual(LIST_AREA);
      expect(r.visitScene).toEqual([
        { kind: "new", index: 0 },
        { kind: "new", index: 0 },
        { kind: "new", index: 0 },
        { kind: "new", index: 1 },
      ]);
    });

    it("колесо над окном без прокрутки — серии нет, кадры пропускаются", async () => {
      const r = await rolesOf(
        [
          { id: 1, px: clock(desk, 0) },
          { id: 2, px: clock(desk, 90), trigger: "scroll" },
        ],
        [wheel(500, 1)],
      );
      expect(kinds(r)).toEqual([[1, "scene"], [2, "skip"]]);
      expect(r.notes).toEqual([{ kind: "no-scroll", frames: [2] }]);
    });
  });
});

describe("fragmentRect", () => {
  const frame = (patch: Partial<RecFrame> = {}): RecFrame => ({
    ...sampleRecording().frames[0],
    size: { w: SCREEN.w, h: SCREEN.h },
    windows: [],
    obscured: [],
    ...patch,
  });
  const scene = { print: fingerprint(form), pixels: form };

  it("по окну, по затемнению, по отличию, по центру", () => {
    const menu = { x: 60, y: 60, w: 120, h: 90 };
    const withMenu = paint(form, menu, [255, 255, 255]);
    expect(fragmentRect(frame({ windows: [{ kind: "menu", rect: menu }] }), scene, withMenu)).toEqual({
      rect: menu,
      source: "window",
      window: "menu",
    });
    const win = { x: 103, y: 77, w: 150, h: 90 };
    expect(fragmentRect(frame(), scene, dimmedWith(form, win, 0.6))).toEqual({ rect: win, source: "dim" });
    expect(fragmentRect(frame(), scene, withMenu)).toEqual({
      rect: { x: 56, y: 56, w: 128, h: 96 },
      source: "difference",
      regions: 1,
    });
    expect(fragmentRect(frame(), scene, form)).toEqual({ rect: { x: 100, y: 75, w: 200, h: 150 }, source: "center" });
  });

  it("отличие почти во весь кадр — замкнутая граница вокруг середины; нет границы — вся область отличия", () => {
    const page = paint(plain(0), { x: 0, y: 0, w: SCREEN.w, h: SCREEN.h }, [100, 140, 100]);
    const border = paint(page, { x: 120, y: 90, w: 160, h: 120 }, [40, 40, 40]);
    const dialog = paint(border, { x: 122, y: 92, w: 156, h: 116 }, [255, 255, 255]);
    expect(fragmentRect(frame(), scene, dialog)).toEqual({
      rect: { x: 122, y: 92, w: 156, h: 116 },
      source: "boundary",
    });
    expect(fragmentRect(frame(), scene, page)).toEqual({
      rect: { x: 0, y: 0, w: SCREEN.w, h: SCREEN.h },
      source: "wide",
    });
  });
});

describe("chooseImages", () => {
  it("пересчитывает изображение по кадрам сцены", () => {
    const rec = sampleRecording();
    const scenes = [{ index: 0, first: 2, frames: [2, 1], image: 2 }];
    chooseImages(rec, scenes);
    expect(scenes[0].image).toBe(1);
  });
});
