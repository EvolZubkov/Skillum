/**
 * @module features/sim-editor/recording/__tests__/import-apply
 * @description Plan of the recording import, stage И2, task Р18 «Импорт одной правкой»: the frames go to the media
 * library one request each, compressed by the steps of decision 7, a failure of the server stops the upload and
 * «Повторить» goes on (cards 19.47, 19.48); after the last frame the scenario is made in one edit — scenes, zones with
 * reactions, keys, fields, the start, the final with the operation and the goal, the route, the gallery folder and the
 * draft marks — and the checks find no error in it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Scenario, Scene } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { analyseRecording, type Analysis } from "../analyse";
import { openRecording, type RecordingArchive } from "../archive";
import { applyImport, type StoredFrame } from "../import-apply";
import { importReport } from "../import-report";
import {
  fieldKey, firstRow, initialSession, planOf, sessionReducer, zoneKey, type ImportModel, type ImportSession,
} from "../import-session";
import { existingScenes, importTarget, newScenarioDevices } from "../import-target";
import {
  framesToUpload, prepareFrame, runUpload, startUpload, uploadDone, uploadLine, type FrameCodec, type UploadState,
} from "../import-upload";
import { ImportWindow, type ImportReady } from "../import-window";
import type { Rect } from "../compare";
import { NameBook } from "../names";
import { decodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);

let main: RecordingArchive;
let analysis: Analysis;

beforeAll(async () => {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "main.skrec"))));
  if (!o.ok) throw new Error("main");
  main = o.archive;
  analysis = await analyseRecording({ archive: main, decode });
});

/** Every frame of the plan stored as `/api/media/f<N>`. */
function storedAll(a: Analysis, frames: readonly number[]): Map<number, StoredFrame> {
  const size = new Map(a.rec.frames.map((f) => [f.id, f.size]));
  return new Map(frames.map((f) => [f, { file: `/api/media/f${f}`, ...size.get(f)! }]));
}

/** The model, the session and the plan of a new scenario. */
function newModel(s: Scenario, a = analysis, edit?: (x: ImportSession) => ImportSession) {
  const model: ImportModel = { analysis: a, names: new NameBook(), devices: newScenarioDevices(s) };
  const session = (edit ?? ((x) => x))(initialSession(firstRow(model)));
  const plan = planOf(model, session);
  const order = a.passage.visits.filter((v) => v.first).map((v) => v.frame);
  return { model, session, plan, frames: framesToUpload(plan, order) };
}

const scenesOf = (s: Scenario): Scene[] => s.variants.flatMap((v) => v.scenes);
const errorsOf = (s: Scenario) => validateScenario(s, { mode: "stored" }).errors;

describe("импорт одной правкой", () => {
  it.each(["many", "self-pause"])("образец %s: сразу после импорта ошибок проверок нет", async (name) => {
    const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", `${name}.skrec`))));
    if (!o.ok) throw new Error(name);
    const a = await analyseRecording({ archive: o.archive, decode });
    const s0 = emptyScenario({ title: name, task: "Задание" });
    const { model, session, plan, frames } = newModel(s0, a);
    const r = applyImport(s0, { model, session, plan, stored: storedAll(a, frames) });
    expect(errorsOf(r.scenario)).toEqual([]);
    const milestones = r.scenario.variants[0].routes?.[0]?.milestones.length ?? 0;
    expect(milestones + r.routeCut).toBe(plan.route?.steps.length);
    if (plan.times.some((t) => t.draft)) expect(r.marks.some((m) => m.kind === "pause")).toBe(true);
    if (name === "many") {
      // The second scene led back five times and on the sixth to the final: the reaction is the last one, the round
      // trips are no milestones — the scenario does not go back from there.
      expect(r.mixed.map((x) => x.to)).toEqual([r.scenario.variants[0].scenes[2].id]);
      expect([milestones, r.routeCut]).toEqual([2, 10]);
    } else {
      expect(r.routeCut).toBe(0);
    }
  });

  it("новый сценарий: сцены, зоны, поле, сочетание, старт, финал, цель, маршрут — без ошибок проверок", () => {
    const s0 = emptyScenario({ title: "Регистрация", task: "Зарегистрируйте письмо" });
    const { model, session, plan, frames } = newModel(s0);
    // The images of the four scenes and the two fragments; candidates and the frames of the list are not uploaded.
    expect(frames).toEqual([1, 2, 5, 6, 8, 9]);
    const r = applyImport(s0, { model, session, plan, stored: storedAll(analysis, frames) });
    const s = r.scenario;
    // The empty «Монитор WUXGA» did not fit the frames 480 × 300: a device of their screen took its place.
    expect(s.variants.map((v) => [v.title, v.screen, v.preset])).toEqual([
      ["Экран 480 × 300", { w: 480, h: 300 }, "custom"],
    ]);
    const v = s.variants[0];
    // A fragment is a hidden element of the scene it opened over (stage И3): no scene of its own.
    expect(plan.elements.filter((e) => e.kind === "layer").map((e) => e.name)).toEqual(["Элемент 002", "Элемент 003"]);
    expect(v.scenes.map((x) => x.title)).toEqual(["Сцена 001", "Сцена 002", "Сцена 003", "Сцена 004"]);
    expect(v.start).toBe(v.scenes[0].id);
    expect(s.mediaFolders).toEqual([{ id: "folder-1", title: "main" }]);
    const titleOf = (f: number) => (f === 5 ? "Кадр 5 · меню" : f === 8 ? "Кадр 8 · окно" : `Кадр ${f}`);
    expect(s.media.map((m) => [m.title, m.folder, m.file])).toEqual(
      frames.map((f) => [titleOf(f), "folder-1", `/api/media/f${f}`]),
    );
    // Zones: one per draft, the clicks 4 and 6 «Сохранить и закрыть» one zone; each leads to the next scene.
    const zones = scenesOf(s).flatMap((x) => x.zones ?? []);
    expect(zones).toHaveLength(plan.zones.length);
    expect(zones.every((z) => z.title?.startsWith("Клик "))).toBe(true);
    const ids = new Set(v.scenes.map((x) => x.id));
    for (const z of zones) {
      const to = z.branches?.[0]?.effects[0];
      if (to && "goto" in to) expect(ids.has(to.goto)).toBe(true);
    }
    expect(s.fields?.map((f) => [f.title, f.kind, f.fill])).toEqual([["Поле 1", "text", "keyboard"]]);
    expect(scenesOf(s).flatMap((x) => x.keys ?? []).map((k) => k.keys)).toEqual(["Enter"]);
    // The final: the operation named after it and «Завершить прогон» on entry; the goal checks the operation.
    const fin = v.scenes[3];
    expect(s.operations).toEqual([{ id: "op-1", title: "Сцена 004" }]);
    expect(fin.onEnter).toEqual({ branches: [{ effects: [{ operation: "op-1" }, { finish: {} }] }] });
    expect(s.goal?.checks).toEqual([{ when: { operation: "op-1", done: true } }]);
    // The route: a milestone per step, arrows in their order.
    const route = v.routes![0];
    expect(route).toMatchObject({ title: "Записанный проход", rating: 1 });
    expect(route.milestones).toHaveLength(8);
    expect(route.links).toHaveLength(7);
    expect(route.milestones.filter((m) => typeof m.on === "object" && "zone" in m.on)).toHaveLength(6);
    // Drafts: every zone and the field without a right value.
    expect(r.marks.filter((m) => m.kind === "zone")).toHaveLength(zones.length);
    expect(r.marks.filter((m) => m.kind === "field")).toHaveLength(1);
    expect(r.scene).toBe(v.scenes[0].id);
    expect(errorsOf(s)).toEqual([]);
  });

  it("устройство нового сценария того же экрана — кадры ложатся в него; подогнанная зона — без признака", () => {
    const s0 = emptyScenario({ title: "Регистрация", task: "Задание" });
    s0.variants[0] = { ...s0.variants[0], id: "laptop", title: "Ноутбук", screen: { w: 480, h: 300 }, dpr: 1 };
    const z0 = analysis.actions.zones[0];
    const key = zoneKey({ analysis, names: new NameBook() }, z0.index);
    const fitted = { x: z0.rect.x + 2, y: z0.rect.y + 2, w: z0.rect.w, h: z0.rect.h };
    const fk = fieldKey({ analysis, names: new NameBook() }, 0);
    const { model, session, plan, frames } = newModel(s0, analysis, (x) => {
      const a = sessionReducer(x, { type: "rect", key, rect: fitted });
      return sessionReducer(a, { type: "confirm", key: fk });
    });
    const r = applyImport(s0, { model, session, plan, stored: storedAll(analysis, frames) });
    expect(r.scenario.variants.map((v) => v.id)).toEqual(["laptop"]);
    const zones = scenesOf(r.scenario).flatMap((x) => x.zones ?? []);
    const first = zones.find((z) => z.title === "Клик 1")!;
    expect(first).toMatchObject(fitted);
    expect(r.marks.some((m) => m.kind === "zone" && m.zone === first.id)).toBe(false);
    // The place confirmed: the mark is left only for the right value.
    expect(r.marks.filter((m) => m.kind === "field")).toEqual([expect.objectContaining({ pin: null })]);
  });

  it("кадр не загрузился по весу — его сцены нет, переход ведёт на сцену следующего посещения", () => {
    const s0 = emptyScenario({ title: "Регистрация", task: "Задание" });
    const { model, session, plan, frames } = newModel(s0);
    const stored = storedAll(analysis, frames);
    stored.delete(2);
    const r = applyImport(s0, { model, session, plan, stored });
    expect(r.dropped).toEqual([2]);
    const v = r.scenario.variants[0];
    expect(v.scenes.map((x) => x.title)).not.toContain("Сцена 002");
    const firstZone = v.scenes[0].zones![0];
    const to = firstZone.branches?.[0]?.effects[0] as { goto: string };
    expect(v.scenes.find((x) => x.id === to.goto)?.title).not.toBe("Сцена 001");
    expect(r.scenario.media.map((m) => m.title)).not.toContain("Кадр 2");
  });

  it("кадры вписаны в устройство другого экрана с полями: фон и рамки зон в масштабе сцены", () => {
    const s0 = emptyScenario({ title: "Регистрация", task: "Задание" });
    s0.variants[0] = { ...s0.variants[0], id: "big", title: "Большой", screen: { w: 960, h: 700 }, dpr: 1 };
    const { model, session, plan, frames } = newModel(s0, analysis, (x) =>
      sessionReducer(x, { type: "part", part: 0, choice: { kind: "fit", device: "big", how: "pad" } }));
    expect(plan.devices.map((d) => [d.key, d.fit])).toEqual([["big", [{ part: 0, how: "pad" }]]]);
    const r = applyImport(s0, { model, session, plan, stored: storedAll(analysis, frames) });
    const sc = r.scenario.variants[0].scenes[0];
    // 480 × 300 into 960 × 700: twice as large, 50 px margins above and below.
    expect(sc.elements![0]).toMatchObject({ x: 0, y: 50, w: 960, h: 600 });
    const z = sc.zones![0];
    const d = analysis.actions.zones.find((x) => x.owner.scene.kind === "new" && x.owner.scene.index === 0)!;
    expect(z).toMatchObject({ x: d.rect.x * 2, y: d.rect.y * 2 + 50, w: d.rect.w * 2, h: d.rect.h * 2 });
  });

  it("в собранный сценарий: этап новых сцен, второй маршрут, веха на зоне сценария", async () => {
    const s0 = {
      format: "skillum.sim-scenario", version: 3, kind: "control", meta: { title: "Пример", task: "Задание" },
      media: [{ id: "m1", title: "Рабочий стол", file: "/api/media/m1", w: 480, h: 300 }],
      fields: [], operations: [], goal: { checks: [] },
      stages: [{ id: "st1", title: "Начало" }, { id: "st2", title: "Регистрация" }],
      variants: [{
        id: "v1", title: "Монитор", preset: "custom", type: "desktop", screen: { w: 480, h: 300 }, start: "s1",
        scenes: [
          { id: "s1", title: "Рабочий стол", stage: "st1", elements: [{ id: "bg", media: "m1", x: 0, y: 0 }],
            zones: [{ id: "z1", title: "Входящие", x: 21, y: 41, w: 98, h: 22, otherwise: [{ goto: "s2" }] }] },
          { id: "s2", title: "Входящие", stage: "st1", elements: [{ id: "bg", media: "m1", x: 0, y: 0 }],
            onEnter: { branches: [{ effects: [{ finish: {} }] }] } },
        ],
        routes: [{ id: "route-1", title: "Записанный проход", rating: 1, milestones: [] }],
      }],
    } as unknown as Scenario;
    const target = importTarget(s0)!;
    const got = await main.frame(main.description.frames[0].file);
    if (!got.ok) throw new Error("frame 1");
    const existing = await existingScenes(target, target.variants[0], 1, { decode, read: async () => got.bytes });
    const a = await analyseRecording({ archive: main, decode, existing });
    const model: ImportModel = { analysis: a, names: new NameBook(), target };
    const session = sessionReducer(initialSession(firstRow(model)), { type: "stage", stage: "st2" });
    const plan = planOf(model, session);
    const order = a.passage.visits.filter((v) => v.first).map((v) => v.frame);
    const r = applyImport(s0, { model, session, plan, stored: storedAll(a, framesToUpload(plan, order)) });
    const v = r.scenario.variants[0];
    expect(v.start).toBe("s1");
    expect(v.scenes.slice(0, 2).map((x) => x.id)).toEqual(["s1", "s2"]);
    expect(v.scenes.slice(2).every((x) => x.stage === "st2")).toBe(true);
    expect(v.routes!.map((x) => x.title)).toEqual(["Записанный проход", "Записанный проход 2"]);
    // The click on «Входящие» of the scenario: no new zone on s1, its milestone is on z1.
    expect(v.scenes[0].zones!.map((z) => z.id)).toEqual(["z1"]);
    // The milestone of z1 stays, but no arrow goes from it: z1 leads to «Входящие», the pass went elsewhere.
    expect(v.routes![1].milestones[0]).toMatchObject({ id: "m1", scene: "s1", on: { zone: "z1" } });
    expect(v.routes![1].links!.some((l) => l.from === "m1")).toBe(false);
    // The scenario has its final: no operation is added.
    expect(r.scenario.operations).toEqual([]);
    // Without the author's choice the stage is that of the last scene of the device.
    const s1 = initialSession(firstRow(model));
    const p1 = planOf(model, s1);
    const r1 = applyImport(s0, { model, session: s1, plan: p1, stored: storedAll(a, framesToUpload(p1, order)) });
    expect(r1.scenario.variants[0].scenes.slice(2).every((x) => x.stage === "st1")).toBe(true);
    expect(r.routeTwin).toBeNull();
    // The same pass again over a device that has its route already: no twin, the report names the one there.
    const made = v.routes![1];
    const s2 = structuredClone(s0) as Scenario;
    s2.variants[0].routes = [...s2.variants[0].routes!, made];
    const r2 = applyImport(s2, { model, session, plan, stored: storedAll(a, framesToUpload(plan, order)) });
    expect(r2.scenario.variants[0].routes!.map((x) => x.title)).toEqual(["Записанный проход", "Записанный проход 2"]);
    expect(r2.route).toBeNull();
    expect(r2.routeTwin).toEqual({ device: "v1", id: made.id, title: "Записанный проход 2" });
    const report = importReport({ model, plan, result: r2,
      upload: { compression: new Map(), refused: new Map(), names: new Map() } });
    expect(report.lines.map((l) => l.text)).toContain("Маршрут не создан: такой же уже есть — «Записанный проход 2»");
    expect(report.title).not.toContain("маршрут");
  });
});

/** A codec that «encodes» to a blob of a size given by the quality. */
function codecOf(sizes: Record<number, number | null>): FrameCodec {
  return {
    decode: async (b) => {
      const px = decodePng(b);
      return { width: px.width, height: px.height, source: {} as CanvasImageSource };
    },
    encode: async (_img, q) => (sizes[q] === null ? null : new Blob([new Uint8Array(sizes[q] ?? 10)])),
  };
}

/** The PNG of frame 1, padded past the limit of 2 MB. */
async function heavyPng(): Promise<Uint8Array> {
  const got = await main.frame(main.description.frames[0].file);
  if (!got.ok) throw new Error("frame 1");
  const out = new Uint8Array(2.3 * 1024 * 1024);
  out.set(got.bytes);
  return out;
}

describe("загрузка кадров", () => {
  it("лёгкий PNG — как есть; тяжёлый — WebP без потерь, затем с потерями до 70, иначе — не загружен", async () => {
    const got = await main.frame(main.description.frames[0].file);
    if (!got.ok) throw new Error("frame 1");
    const light = await prepareFrame(1, got.bytes, codecOf({}));
    expect(light).toMatchObject({ ok: true, w: 480, h: 300, compression: { kind: "none" } });
    expect(light.ok && light.file.name).toBe("Кадр 1.png");
    const heavy = await heavyPng();
    const mb = 1024 * 1024;
    const kb600 = 600 * 1024;
    const lossless = await prepareFrame(6, heavy, codecOf({ 1: 1.5 * mb }));
    expect(lossless).toMatchObject({ ok: true, compression: { kind: "lossless" } });
    expect(lossless.ok && lossless.file.name).toBe("Кадр 6.webp");
    const lossy = await prepareFrame(6, heavy, codecOf({ 1: 2.1 * mb, 0.9: 2.05 * mb, 0.85: kb600 }));
    expect(lossy).toMatchObject({ ok: true, compression: { kind: "lossy", quality: 0.85, size: kb600 } });
    const all = Object.fromEntries([1, 0.9, 0.85, 0.8, 0.75, 0.7].map((q) => [q, 3 * mb]));
    expect(await prepareFrame(6, heavy, codecOf(all)))
      .toEqual({ ok: false, reason: "Тяжелее 2 МБ и в WebP качества 70" });
  });

  it("сбой сервера останавливает загрузку; «Повторить» продолжает с кадра, загруженные не шлются снова", async () => {
    const sent: string[] = [];
    let fail = true;
    const deps = {
      read: async () => new Uint8Array([1]),
      prepare: async (f: number) => ({ ok: true as const, file: new File(["x"], `Кадр ${f}.png`), w: 1, h: 1,
        compression: { kind: "none" as const, png: 1 } }),
      store: async (file: File) => {
        if (file.name === "Кадр 7.png" && fail) { fail = false; throw new Error("timeout"); }
        sent.push(file.name);
        return `/api/media/${sent.length}`;
      },
    };
    const states: UploadState[] = [];
    const first = await runUpload(startUpload([1, 2, 7, 10]), deps, (s) => states.push(s));
    expect(first.error).toEqual({ frame: 7, text: "Сервер не ответил за 30 с" });
    expect(uploadLine(first).text).toBe("Загрузка остановлена: 2 из 4 · Кадр 7 не загружен");
    expect(states.some((s) => uploadLine(s).text === "Загрузка кадров: 2 из 4 · Кадр 7")).toBe(true);
    const again = await runUpload(startUpload([1, 2, 7, 10], first), deps, () => {});
    expect(uploadDone(again)).toBe(true);
    expect(sent).toEqual(["Кадр 1.png", "Кадр 2.png", "Кадр 7.png", "Кадр 10.png"]);
  });

  it("окно: «Импортировать» — ход загрузки, сбой — баннер и «Повторить», затем передача редактору", async () => {
    const s0 = emptyScenario({ title: "Регистрация", task: "Задание" });
    let fail = true;
    const ready: ImportReady[] = [];
    const cuts: [number, Rect][] = [];
    const tiles: [number, Rect][] = [];
    render(
      <ImportWindow
        file="main.skrec"
        analysis={analysis}
        devices={newScenarioDevices(s0)}
        onClose={() => {}}
        onImport={(r) => ready.push(r)}
        uploadDeps={{
          // A tile of the panorama of the wheel series (task Р27) is 440 × 260, the frames 480 × 300.
          prepare: async (f) => ({ ok: true, file: new File(["x"], `Кадр ${f}.png`), w: f < 0 ? 440 : 480,
            h: f < 0 ? 260 : 300, compression: { kind: "none", png: 1 } }),
          store: async (file) => {
            if (file.name === "Кадр 5.png" && fail) { fail = false; throw new Error("HTTP 502"); }
            return `/api/media/f${/\d+/.exec(file.name)![0]}`;
          },
          cut: async (f, rect) => {
            cuts.push([f, rect]);
            return new Uint8Array([f]);
          },
          tile: async (s, rect) => {
            tiles.push([s.index, rect]);
            return new Uint8Array([9]);
          },
        }}
      />,
    );
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Импортировать" })); });
    expect(await screen.findByText("Загрузка остановлена: 2 из 7 · Кадр 5 не загружен")).toBeTruthy();
    expect(screen.getAllByText("не загружен").length).toBeGreaterThan(0);
    expect(screen.getAllByText("загружен").length).toBeGreaterThanOrEqual(2);
    expect(ready).toHaveLength(0);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Повторить" })); });
    await waitFor(() => expect(ready).toHaveLength(1));
    // The panorama goes after the frames, as one tile.
    expect([...ready[0].stored.keys()]).toEqual([1, 2, 5, 6, 8, 9, -1]);
    expect(tiles).toEqual([[0, { x: 0, y: 0, w: 440, h: 260 }]]);
    // The fragments go as the cuts of their frames; the cut that failed is cut again on «Повторить».
    expect(cuts).toEqual([[5, { x: 10, y: 32, w: 260, h: 100 }], [5, { x: 10, y: 32, w: 260, h: 100 }],
      [8, { x: 140, y: 90, w: 200, h: 120 }]]);
    const r = applyImport(s0, ready[0]);
    expect(errorsOf(r.scenario)).toEqual([]);
    expect(r.counts.scrolls).toBe(1);
  });
});
