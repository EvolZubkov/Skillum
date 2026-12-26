/**
 * @module features/sim-editor/recording/__tests__/import-layers
 * @description Plan of the recording import, stage И3, task Р23 «Слой одной правкой» (cards 19.24, 19.29, 19.43,
 * 19.49): a fragment becomes a hidden element of the scene it opened over — its image the cut of its frame, «Показать»
 * on the click that opened it, «Скрыть» on a zone of it that closed it, «Скрыть» and the transition on a zone of it
 * that led on, a key pressed on it a branch «если элемент виден»; zones carry `element`; the milestones fall on the
 * click that opened it and on the item in it; a hidden element of the scenario that shows the same is that element,
 * nothing is uploaded; a cut of another size stored before is cut again. On the sample `main` frame 5 is the menu over
 * «Сцена 002», frame 8 the dialog over «Сцена 003».
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { Scenario, Scene } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { whereLabel } from "../../problems/where";
import { analyseRecording, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import type { Pixels } from "../compare";
import { applyImport, type StoredFrame } from "../import-apply";
import { firstRow, initialSession, planOf, type ImportModel } from "../import-session";
import { existingScenes, importTarget, newScenarioDevices } from "../import-target";
import { framesToUpload, keepCuts, startUpload } from "../import-upload";
import { NameBook } from "../names";
import { sameLayer } from "../roles";
import { decodePng, encodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);

let analysis: Analysis;

beforeAll(async () => {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "main.skrec"))));
  if (!o.ok) throw new Error("main");
  analysis = await analyseRecording({ archive: o.archive, decode });
});

const MENU = { x: 10, y: 32, w: 260, h: 100 };
const DIALOG = { x: 140, y: 90, w: 200, h: 120 };

/** A new scenario from `main`, every frame of the plan stored; a cut by the size of its frame. */
function importMain(s0: Scenario = emptyScenario({ title: "main", task: "Задание" })) {
  const model: ImportModel = { analysis, names: new NameBook(), devices: newScenarioDevices(s0) };
  const session = initialSession(firstRow(model));
  const plan = planOf(model, session);
  const order = analysis.passage.visits.filter((v) => v.first).map((v) => v.frame);
  const cut = new Map([[5, MENU], [8, DIALOG]]);
  const stored = new Map<number, StoredFrame>(framesToUpload(plan, order).map((f) => {
    const r = cut.get(f);
    return [f, { file: `/api/media/f${f}`, w: r?.w ?? 480, h: r?.h ?? 300 }];
  }));
  return { plan, r: applyImport(s0, { model, session, plan, stored, file: "main.skrec" }) };
}

/** The pixels of a solid colour. */
function solid(w: number, h: number, rgb: [number, number, number]): Pixels {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([...rgb, 255], i * 4);
  return { data, width: w, height: h };
}

describe("слой одной правкой", () => {
  it("скрытый элемент на сцене под фрагментом: вырезка, «Показать», «Скрыть», переход, сочетание, вехи", () => {
    const { plan, r } = importMain();
    const s = r.scenario;
    expect(validateScenario(s, { mode: "stored" }).errors).toEqual([]);
    const v = s.variants[0];
    const scene = (t: string) => v.scenes.find((x) => x.title === t)!;
    const media = (id: string | undefined) => s.media.find((m) => m.id === id);
    // The menu: a hidden element of «Сцена 002» at its frame, its image the cut «Кадр 5 · меню».
    const s2 = scene("Сцена 002");
    const menu = s2.elements![1];
    expect(menu).toMatchObject({ id: "element-002", ...MENU, hidden: true });
    expect(media(menu.media)).toMatchObject({ title: "Кадр 5 · меню", w: 260, h: 100 });
    const s3 = scene("Сцена 003");
    expect(s3.elements![1]).toMatchObject({ id: "element-003", ...DIALOG, hidden: true });
    expect(media(s3.elements![1].media)?.title).toBe("Кадр 8 · окно");
    const effects = (sc: Scene, element: string | null) => (sc.zones ?? [])
      .filter((z) => (z.element ?? null) === element).map((z) => z.branches?.[0]?.effects);
    // The click that opened the menu shows it; the item in it hides it and leads on.
    expect(effects(s2, null)).toEqual([[{ show: "element-002" }]]);
    expect(effects(s2, "element-002")).toEqual([[{ hide: "element-002" }, { goto: s3.id }]]);
    // The dialog: shown by its click, «Отмена» on it hides it.
    expect(effects(s3, "element-003")).toContainEqual([{ hide: "element-003" }]);
    expect(effects(s3, null)).toContainEqual([{ show: "element-003" }]);
    // Enter pressed on the dialog: a key of the scene, while the dialog is seen.
    expect(s3.keys).toEqual([{ id: "key-1", keys: "Enter", branches: [{ when: { visible: "element-003" },
      effects: [{ hide: "element-003" }, { goto: scene("Сцена 004").id }] }] }]);
    // Milestones on the click that opened the menu and on the item in it; a scene is counted without the layers.
    const zoneOf = (sc: Scene, element: string | null) => sc.zones!.find((z) => (z.element ?? null) === element)!.id;
    const on = v.routes![0].milestones.map((m) => (typeof m.on === "object" && "zone" in m.on ? m.on.zone : null));
    expect(on).toContain(zoneOf(s2, null));
    expect(on).toContain(zoneOf(s2, "element-002"));
    // «Проверки» name the element of a zone on a layer (card 19.49).
    expect(whereLabel(s, { kind: "zone", device: v.id, scene: s2.id, zone: zoneOf(s2, "element-002") }))
      .toBe("Сцена 002 · элемент «element-002» › Клик 3");
    expect(r.counts).toMatchObject({ scenes: 4, layers: 2 });
    expect(plan.counts.layers).toBe(2);
  });

  it("имя элемента занято в сценарии — свой номер с суффиксом: видимость элемента общая на весь прогон", () => {
    const s0 = emptyScenario({ title: "main", task: "Задание" });
    s0.media.push({ id: "m0", title: "Старый", file: "/api/media/m0", w: 10, h: 10 });
    s0.variants[0].scenes.push({ id: "scene-1", title: "Старая", elements: [{ id: "bg", media: "m0", x: 0, y: 0 },
      { id: "element-002", media: "m0", x: 0, y: 0 }] });
    const { r } = importMain(s0);
    const ids = r.scenario.variants.flatMap((v) => v.scenes)
      .flatMap((x) => (x.elements ?? []).slice(1).map((e) => e.id));
    expect(ids).toEqual(["element-002", "element-002-2", "element-003"]);
  });

  it("скрытый элемент сценария: место в пределах 4 px и та же картинка — тот же элемент", async () => {
    const own = solid(480, 300, [200, 200, 200]);
    const layer = (rect: typeof MENU, rgb: [number, number, number]) =>
      ({ id: "el-9", rect, pixels: async () => solid(rect.w / 2, rect.h / 2, rgb) });
    expect(await sameLayer(own, MENU, layer({ ...MENU, x: 13 }, [204, 198, 200]))).toBe(true);
    expect(await sameLayer(own, MENU, layer({ ...MENU, x: 15 }, [200, 200, 200]))).toBe(false);
    expect(await sameLayer(own, MENU, layer(MENU, [0, 0, 0]))).toBe(false);
  });

  it("скрытые элементы сцены сценария — в пикселях кадров; видимые и фон — нет", async () => {
    const s0 = importMain().r.scenario;
    const v = s0.variants[0];
    v.scenes[0].elements!.push({ id: "shown", media: v.scenes[0].elements![0].media, x: 0, y: 0, w: 4, h: 4 });
    const png = encodePng(solid(480, 300, [255, 255, 255]));
    const layers = (await existingScenes(importTarget(s0)!, v, 2, { decode, read: async () => png }))
      .map((e) => [e.key, (e.layers ?? []).map((l) => [l.id, l.rect])]);
    // The frames are twice as dense as the device: the places double.
    expect(layers).toEqual([["scene-1", []], ["scene-2", [["element-002", { x: 20, y: 64, w: 520, h: 200 }]]],
      ["scene-3", [["element-003", { x: 280, y: 180, w: 400, h: 240 }]]], ["scene-4", []]]);
  });

  it("загрузка: вырезка другого размера уходит заново, совпавший слой не грузится", () => {
    const before = { ...startUpload([5, 6, 8]), stored: new Map([[5, { file: "a", w: 260, h: 100 }],
      [6, { file: "b", w: 480, h: 300 }], [8, { file: "c", w: 200, h: 120 }]]) };
    const kept = keepCuts(before, new Map([[5, MENU], [8, { ...DIALOG, w: 190 }]]))!;
    expect([...kept.stored.keys()]).toEqual([5, 6]);
    expect(keepCuts(before, new Map([[5, MENU]]))).toBe(before);
    const { plan } = importMain();
    const matched = { ...plan, elements: plan.elements.map((e) => (e.source === 5 ? { ...e, existing: "el-3" } : e)) };
    expect(framesToUpload(matched, [1, 2, 5, 6, 8, 9])).toEqual([1, 2, 6, 8, 9]);
  });
});
