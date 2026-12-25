/**
 * @module features/sim-editor/recording/__tests__/import-scroll-apply
 * @description Plan of the recording import, stage И4, task Р27 «Прокручиваемый элемент одной правкой» (card 19.38):
 * the panorama of the wheel series of `main` goes into the upload as tiles beside the frames; the import makes a
 * scrolling element on the scene of the start frame at the place of the area, its tiles in the folder of the recording,
 * and the frames of the series make no scenes; a click inside the area on a frame of the stitch is a zone in the
 * element, in panorama coordinates; a field place there stays on the scene and its draft mark says it lies over the
 * list until it moves;
 * a tile not stored makes no element; the same recording imported into the scenario it made finds the element.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { stitchSeries } from "../../media/stitch";
import { analyseRecording, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { applyImport, type StoredFrame } from "../import-apply";
import { importReport } from "../import-report";
import {
  offsetOf, panoramaLength, seriesSignature, seriesTiles, tileKey, tileOf, tileRect,
} from "../import-scroll";
import { firstRow, initialSession, planOf, type ImportModel } from "../import-session";
import { existingScenes, importTarget, newScenarioDevices } from "../import-target";
import { dropStale, framesToUpload, startUpload, uploadLine } from "../import-upload";
import { markIssues } from "../marks";
import { NameBook } from "../names";
import { summaryLines } from "../plan";
import { scrollOfScenario, type RecSeries } from "../roles";
import { decodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);

async function archiveOf() {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "main.skrec"))));
  if (!o.ok) throw new Error("main");
  return o.archive;
}

/** Imports an analysed `main`: the frames of the plan stored, and the tiles unless told not to. */
function importOf(a: Analysis, model: ImportModel, s0: Scenario, o: { tiles?: boolean } = {}) {
  const session = initialSession(firstRow(model));
  const plan = planOf(model, session);
  const order = a.passage.visits.filter((v) => v.first).map((v) => v.frame);
  const stored = new Map<number, StoredFrame>(framesToUpload(plan, order).map((f) => {
    const r = a.roles.roles.get(f);
    const size = a.rec.frames.find((x) => x.id === f)!.size;
    const box = r?.kind === "fragment" ? r.rect : size;
    return [f, { file: `/api/media/f${f}`, w: box.w, h: box.h }];
  }));
  if (o.tiles !== false) {
    for (const e of plan.elements) {
      const s = e.kind === "scroll" && !e.existing ? a.roles.series[e.source] : undefined;
      if (!s) continue;
      seriesTiles(s).forEach((span, i) => {
        const r = tileRect(s, span);
        stored.set(tileKey(s.index, i), { file: `/api/media/t${s.index}-${i}`, w: r.w, h: r.h });
      });
    }
  }
  return { plan, session, stored, r: applyImport(s0, { model, session, plan, stored, file: "main.skrec" }) };
}

async function newImport(o: { tiles?: boolean; edit?: (a: Analysis) => void } = {}) {
  const a = await analyseRecording({ archive: await archiveOf(), decode });
  o.edit?.(a);
  const s0 = emptyScenario({ title: "main", task: "Задание" });
  const model: ImportModel = { analysis: a, names: new NameBook(), devices: newScenarioDevices(s0) };
  return { a, model, ...importOf(a, model, s0, o) };
}

describe("прокручиваемый элемент из серии записи (Р27, карточка 19.38)", () => {
  it("длина панорамы, плитки, место кадров в ней, ключи плиток в загрузке", async () => {
    const a = await analyseRecording({ archive: await archiveOf(), decode });
    const s = a.roles.series[0];
    const px = await Promise.all(s.stitch.map(a.pixels));
    const pano = stitchSeries(px.map((x) => x!), s.area, s.axis, s.seams.map((x) => x.shift));
    expect(panoramaLength(s)).toBe(pano.pixels.height);
    expect(seriesTiles(s)).toEqual([{ from: 0, length: 260 }]);
    expect(tileRect(s, seriesTiles(s)[0])).toEqual({ x: 0, y: 0, w: 440, h: 260 });
    expect([2, 3, 4].map((f) => offsetOf(s, f))).toEqual([0, 20, 40]);
    expect(offsetOf(s, 5)).toBeNull();
    expect(tileOf(tileKey(3, 7))).toEqual({ series: 3, tile: 7 });
    expect(tileOf(4)).toBeNull();
    const up = startUpload([2, tileKey(0, 0)], null, new Map([[tileKey(0, 0), "Элемент 001 · 1"]]));
    expect(uploadLine({ ...up, current: tileKey(0, 0) }).text).toBe("Загрузка кадров: 0 из 2 · Элемент 001 · 1");
    // A tile stored for another stitch of its series is cut again; a frame stays.
    const done = { ...up,
      stored: new Map([[2, { file: "a", w: 1, h: 1 }], [tileKey(0, 0), { file: "b", w: 1, h: 1 }]]) };
    expect([...dropStale(done, (k) => tileOf(k) !== null)!.stored.keys()]).toEqual([2]);
    expect(seriesSignature(s)).not.toBe(seriesSignature({ ...s, stitch: [2, 4] }));
  });

  it("элемент на сцене первого кадра на месте области, плитки в папке записи, кадры серии сцен не дают", async () => {
    const { a, model, plan, r } = await newImport();
    const scene = r.scenario.variants[0].scenes[1];
    expect(scene.elements?.[0].media).toBe(r.scenario.media.find((m) => m.title === "Кадр 2")!.id);
    const el = scene.elements!.find((e) => e.scroll)!;
    const tile = r.scenario.media.find((m) => m.title === "Элемент 001 · 1")!;
    expect(el).toEqual({ id: "element-001", scroll: "y", tiles: [tile.id], x: 20, y: 60, w: 440, h: 220 });
    expect(tile).toMatchObject({ file: "/api/media/t0-0", w: 440, h: 260, folder: r.folder });
    // The tile lies after the frame the series starts on.
    const titles = r.scenario.media.map((m) => m.title);
    expect(titles.indexOf("Элемент 001 · 1")).toBe(titles.indexOf("Кадр 2") + 1);
    expect(r.counts).toMatchObject({ scenes: 4, scrolls: 1 });
    expect(r.scenario.media.some((m) => m.title === "Кадр 3" || m.title === "Кадр 4")).toBe(false);
    expect(validateScenario(r.scenario, { mode: "stored" }).errors).toEqual([]);
    expect(summaryLines(plan, "main")[0]).toContain("прокручиваемых элементов 1");
    const rep = importReport({ model, plan, upload: { compression: new Map(), refused: new Map() }, result: r });
    expect(rep.title).toContain("сочетаний 1, прокручиваемых элементов 1");
    expect(a.roles.series[0].element).toBeUndefined();
  });

  it("плитка не загружена — элемента нет, строка отчёта называет плитку", async () => {
    const { model, plan, r } = await newImport({ tiles: false });
    expect(r.counts.scrolls).toBe(0);
    expect(r.scenario.variants[0].scenes.flatMap((x) => x.elements ?? []).some((e) => e.scroll)).toBe(false);
    const upload = { compression: new Map(), refused: new Map([[tileKey(0, 0), "Тяжелее 2 МБ"]]),
      names: new Map([[tileKey(0, 0), "Элемент 001 · 1"]]) };
    expect(importReport({ model, plan, upload, result: r }).lines).toContainEqual(
      { text: "Элемент 001 · 1 не загружен", detail: "Тяжелее 2 МБ · панорама не создана" });
  });

  it("клик в области на кадре серии — зона в элементе в координатах панорамы; поле там — строка «Проверок»",
    async () => {
      const { r } = await newImport({ edit: (a) => {
        // The click on frame 4 (after two wheel steps) put into the list; a field typed over the list of frame 2.
        a.actions.zones[1].rect = { x: 100, y: 150, w: 60, h: 20 };
        a.actions.fields[0].owner = { scene: { kind: "new", index: 1 }, fragment: null };
        a.actions.fields[0].visit = 1;
        a.actions.fields[0].rect = { x: 100, y: 100, w: 200, h: 22 };
      } });
      const scene = r.scenario.variants[0].scenes[1];
      const zone = scene.zones!.find((z) => z.in === "element-001")!;
      expect(zone).toMatchObject({ x: 80, y: 130, w: 60, h: 20 });
      const place = scene.fields!.find((p) => p.x === 100)!;
      expect(place.element).toBeUndefined();
      const v = validateScenario(r.scenario, { mode: "stored" });
      // The edited pass no longer reaches the goal in its order: only the route says so.
      expect(v.errors.filter((e) => !e.startsWith("Маршрут «Записанный проход»"))).toEqual([]);
      const mark = r.marks.find((m) => m.kind === "field" && m.field === place.field);
      expect(mark).toMatchObject({ over: "element-001" });
      expect(markIssues(r.scenario, r.marks).map((x) => x.message)).toContain(
        "Поле из записи лежит на прокручиваемом элементе element-001: проверьте место и задайте верное значение");
      // Moved off the list, the place says nothing more.
      const moved = structuredClone(r.scenario);
      moved.variants[0].scenes[1].fields!.find((p) => p.field === place.field)!.y = 10;
      expect(markIssues(moved, r.marks).some((x) => x.message.includes("прокручиваемом"))).toBe(false);
    });

  it("та же запись в собранный из неё сценарий: прокручиваемый элемент сценария, плитки не загружаются", async () => {
    const first = await newImport();
    const s0 = first.r.scenario;
    const archive = await archiveOf();
    const target = importTarget(s0)!;
    const byFile = new Map(first.a.rec.frames.map((f) => [`/api/media/f${f.id}`, f.file]));
    const read = async (url: string) => {
      const file = byFile.get(url);
      const got = file ? await archive.frame(file) : null;
      return got?.ok ? got.bytes : null;
    };
    const existing = await existingScenes(target, target.variants[0], 1, { decode, read });
    expect(existing.flatMap((e) => e.scrolls ?? [])).toEqual([
      { id: "element-001", axis: "y", rect: { x: 20, y: 60, w: 440, h: 220 } },
    ]);
    const a = await analyseRecording({ archive, decode, existing });
    expect(a.roles.series[0].element).toBe("element-001");
    const model: ImportModel = { analysis: a, names: new NameBook(), target };
    const { plan, r } = importOf(a, model, s0);
    expect(plan.elements.find((e) => e.kind === "scroll")).toMatchObject({ existing: "element-001",
      name: "element-001" });
    expect(plan.counts.scrolls).toBe(0);
    expect(r.counts.scrolls).toBe(0);
    expect(r.scenario.variants[0].scenes.flatMap((x) => x.elements ?? []).filter((e) => e.scroll)).toHaveLength(1);
  });

  it("элемент сценария — той же оси и покрывает большую часть области", () => {
    const s: Pick<RecSeries, "axis" | "area"> = { axis: "y", area: { x: 20, y: 60, w: 440, h: 220 } };
    expect(scrollOfScenario([{ id: "a", axis: "x", rect: s.area }], s)).toBeUndefined();
    expect(scrollOfScenario([{ id: "a", axis: "y", rect: { x: 20, y: 200, w: 440, h: 220 } }], s)).toBeUndefined();
    expect(scrollOfScenario([{ id: "a", axis: "y", rect: { x: 24, y: 64, w: 430, h: 200 } }], s)).toBe("a");
  });
});
