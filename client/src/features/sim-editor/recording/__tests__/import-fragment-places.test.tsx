/**
 * @module features/sim-editor/recording/__tests__/import-fragment-places
 * @description Plan of the recording import, stage И3, task Р22: zones and fields on a fragment (cards 19.24, 19.27,
 * 19.29, 19.30) — a place drawn on the cut part counts from the corner of the fragment and stays inside its frame,
 * moving the frame carries the places inside it along, a place the frame left outside goes onto the scene under it
 * and says so, in the window and in the import. On the sample `main` frame 5 is the menu over «Сцена 002».
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { emptyScenario } from "@shared/sim/presets";
import { analyseRecording, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { applyImport, type StoredFrame } from "../import-apply";
import { placeSurface, placesOutside } from "../import-fragment";
import { objectView, overlaysOf } from "../import-places";
import { visitsOf } from "../import-rows";
import {
  firstRow, importModel, initialSession, planOf, sessionReducer, type ImportModel, type ImportSession,
} from "../import-session";
import { newScenarioDevices } from "../import-target";
import { ImportWindow } from "../import-window";
import type { RoleChoice } from "../roles";
import { NameBook } from "../names";
import type { Rect } from "../compare";
import { decodePng } from "./png";

let analysis: Analysis;
let m: ImportModel;
let menuVisit: number;

beforeAll(async () => {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "main.skrec"))));
  if (!o.ok) throw new Error("main");
  analysis = await analyseRecording({ archive: o.archive, decode: async (b) => decodePng(b) });
  m = importModel(analysis);
  menuVisit = analysis.passage.visits.findIndex((v) => v.frame === 5);
});

afterEach(() => vi.restoreAllMocks());

const MENU = { x: 10, y: 32, w: 260, h: 100 };
const INNER = { x: 30, y: 40, w: 60, h: 30 };
/** The frame of the menu narrowed from the left: the zone at 30, 40 is left outside. */
const NARROW = { ...MENU, x: 100, w: 170 };
const scene2: Extract<RoleChoice, { kind: "fragment" }>["scene"] = { kind: "new", first: 2 };

/** The session with a zone drawn on the menu. */
function withZone(rect: Rect = INNER): ImportSession {
  return sessionReducer(initialSession(firstRow(m)), {
    type: "add", place: { kind: "zone", owner: "element:5", visit: menuVisit, rect },
  });
}

/** The session with the frame of the menu fitted to `rect`. */
function fitted(s: ImportSession, rect: Rect, from: Rect = MENU): ImportSession {
  return sessionReducer(s, { type: "fragment", frame: 5, from, to: rect,
    choice: { kind: "fragment", scene: scene2, rect } });
}

describe("зоны и поля на фрагменте: модель", () => {
  it("сдвиг рамки несёт места внутри неё; рамка другого размера их не трогает", () => {
    let s = sessionReducer(withZone(), {
      type: "add",
      place: { kind: "field", owner: "element:5", visit: menuVisit, rect: { x: 300, y: 200, w: 40, h: 20 } },
    });
    s = fitted(s, { ...MENU, x: 30, y: 42 });
    expect(s.added.map((p) => p.rect)).toEqual([{ ...INNER, x: 50, y: 50 }, { x: 300, y: 200, w: 40, h: 20 }]);
    s = fitted(s, { ...MENU, x: 30, y: 42, w: 200 }, { ...MENU, x: 30, y: 42 });
    expect(s.added[0].rect).toEqual({ ...INNER, x: 50, y: 50 });
    // One edit: Ctrl+Z returns the frame and the places together.
    s = sessionReducer(s, { type: "undo" });
    s = sessionReducer(s, { type: "undo" });
    expect(s.added[0].rect).toEqual(INNER);
    expect(s.choices.has(5)).toBe(false);
  });

  it("место, которое рамка оставила снаружи, уходит на сцену и видно и там", () => {
    let s = withZone();
    expect(placeSurface(m, s, s.added[0])).toBe("element:5");
    expect(placesOutside(m, s, 5)).toEqual([]);
    s = fitted(s, NARROW);
    expect(placeSurface(m, s, s.added[0])).toBe("scene@2");
    expect(placesOutside(m, s, 5).map((p) => p.id)).toEqual([1]);
    const plan = planOf(m, s);
    const onScene = overlaysOf(m, s, plan, "scene@2", visitsOf(m, "scene@2")[0]).places;
    expect(onScene.some((p) => p.key === "added:1")).toBe(true);
    const onFragment = overlaysOf(m, s, plan, "element:5", visitsOf(m, "element:5")[0]).places;
    expect(onFragment.find((p) => p.key === "added:1")?.box).toBeUndefined();
  });

  it("свойства места на фрагменте: путь через слой, числа от угла, строка о выходе", () => {
    let s = withZone();
    let plan = planOf(m, s);
    const visit = visitsOf(m, "element:5")[0];
    expect(overlaysOf(m, s, plan, "element:5", visit).places.find((p) => p.key === "added:1")?.box).toEqual(MENU);
    const v = objectView(m, s, plan, "added:1", visit)!;
    expect(v.path).toMatch(/ › «[^»]+» › Зона$/);
    expect(v.origin).toEqual({ x: 10, y: 32 });
    expect(v.corner).toMatch(/^От угла фрагмента «[^»]+»: на кадре — 30, 40$/);
    s = fitted(s, NARROW);
    plan = planOf(m, s);
    const out = objectView(m, s, plan, "added:1", visit)!;
    expect(out.origin).toBeUndefined();
    expect(out.line).toBe("Добавлена автором · вышла из фрагмента — будет на сцене");
    expect(out.path).not.toMatch(/«/);
  });

  it("импорт: место внутри рамки — на фрагменте, снаружи — на сцене под ним", () => {
    const s0 = emptyScenario({ title: "Р22", task: "Задание" });
    const model: ImportModel = { analysis, names: new NameBook(), devices: newScenarioDevices(s0) };
    let s = sessionReducer(initialSession(firstRow(model)), {
      type: "add", place: { kind: "zone", owner: "element:5", visit: menuVisit, rect: INNER },
    });
    s = sessionReducer(s, {
      type: "add",
      place: { kind: "zone", owner: "element:5", visit: menuVisit, rect: { x: 300, y: 200, w: 40, h: 20 } },
    });
    const plan = planOf(model, s);
    const size = new Map(analysis.rec.frames.map((f) => [f.id, f.size]));
    const stored = new Map<number, StoredFrame>(analysis.rec.frames.map((f) => [f.id,
      { file: `/api/media/f${f.id}`, ...size.get(f.id)! }]));
    const r = applyImport(s0, { model, session: s, plan, stored });
    const scenes = r.scenario.variants[0].scenes;
    const zoneAt = (rect: Rect) => {
      for (const sc of scenes) {
        const z = (sc.zones ?? []).find((x) => "x" in x && x.x === rect.x && x.y === rect.y && x.w === rect.w);
        if (z) return [sc.title, z.element ?? null];
      }
      return null;
    };
    // Both on «Сцена 002»: the one inside the frame on the element of the menu, the one outside on the scene itself.
    expect(zoneAt({ x: 300, y: 200, w: 40, h: 20 })).toEqual(["Сцена 002", null]);
    expect(zoneAt(INNER)).toEqual(["Сцена 002", "element-002"]);
  });
});

describe("зоны и поля на фрагменте в окне", () => {
  const row = (key: string) => document.querySelector(`.tb-simed-recimport__list [data-key="${key}"]`)!;
  const canvas = () => document.querySelector(".tb-simed-recedit .tb-simed-canvas") as HTMLElement;
  const inputs = () => [...document.querySelectorAll(".tb-simed-recimport__props input")] as HTMLInputElement[];
  const fit = (width: number, height: number) => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, width, height, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
  };

  it("зона на вырезке: числа от угла фрагмента, рамка не выходит за вырезку", () => {
    fit(260, 100);
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("element:5"));
    fireEvent.keyDown(document.body, { key: "r", code: "KeyR" });
    fireEvent.pointerDown(canvas(), { button: 0, clientX: 20, clientY: 8 });
    fireEvent.pointerMove(canvas(), { clientX: 400, clientY: 300 });
    fireEvent.pointerUp(canvas());
    expect(screen.getByRole("heading", { name: "Зона · добавлена" })).toBeTruthy();
    expect(inputs().slice(0, 4).map((e) => e.value)).toEqual(["20", "8", "240", "92"]);
    expect(screen.getByText(/^От угла фрагмента «[^»]+»: на кадре — 30, 40$/)).toBeTruthy();
  });

  it("на полном кадре рисование внутри рамки фрагмента остаётся в ней; суженная рамка выводит зону на сцену", () => {
    fit(480, 300);
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("element:5"));
    fireEvent.click(screen.getByRole("button", { name: /Полный кадр/ }));
    fireEvent.keyDown(document.body, { key: "r", code: "KeyR" });
    fireEvent.pointerDown(canvas(), { button: 0, clientX: 200, clientY: 100 });
    fireEvent.pointerMove(canvas(), { clientX: 470, clientY: 290 });
    fireEvent.pointerUp(canvas());
    expect(inputs().slice(0, 4).map((e) => e.value)).toEqual(["190", "68", "70", "32"]);
    fireEvent.keyDown(document.body, { key: "Escape" });
    const w = inputs()[2];
    fireEvent.change(w, { target: { value: "100" } });
    fireEvent.keyDown(w, { key: "Enter" });
    const line = screen.getByRole("button", { name: "Зона вышла из фрагмента — будет на сцене" });
    fireEvent.click(line);
    expect(screen.getByText("Добавлена автором · вышла из фрагмента — будет на сцене")).toBeTruthy();
  });
});
