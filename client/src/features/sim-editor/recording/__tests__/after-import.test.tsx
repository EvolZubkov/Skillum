/**
 * @module features/sim-editor/recording/__tests__/after-import
 * @description Plan of the recording import, stage И2, task Р19 «После импорта» (decision 19; cards 19.49–19.55): the
 * report over the canvas — what was made and the facts to read once; the line of a draft in the properties with
 * «Границы верны», «Место верно», «Переход верен»; «Из записи» of the route and of a device the import made; the
 * zone of the scenario the pass went elsewhere from in «Проверки»; «заготовок N» on the cards of the map; the drafts
 * the result of a test run names.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { analyseRecording, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { draftCount, draftNote, draftsByScene, ROUTE_DRAFT_TEXT } from "../draft-note";
import { DraftBanner, ImportReportBanner } from "../draft-view";
import { applyImport, routeTwinOf, type ApplyResult, type StoredFrame } from "../import-apply";
import { importReport } from "../import-report";
import { ImportWindow } from "../import-window";
import { layerFields, nameField, sceneSelect, treeRows, type RowView } from "../import-rows";
import { firstRow, initialSession, planOf, sessionReducer, type ImportModel } from "../import-session";
import { existingScenes, importTarget, newScenarioDevices } from "../import-target";
import { framesToUpload } from "../import-upload";
import { seriesTiles, tileKey, tileRect } from "../import-scroll";
import { confirmMark, markIssues, readMarks, type ImportMark } from "../marks";
import { NameBook } from "../names";
import { summaryLines, type ImportPlan } from "../plan";
import { cropPixels } from "../../fragment/cut";
import { decodePng, encodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);
const MB = 1024 * 1024;

/** A sample recording, analysed. */
async function sample(name: string) {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", `${name}.skrec`))));
  if (!o.ok) throw new Error(name);
  return o.archive;
}

/** Imports a recording: every frame of the plan stored, and the tiles of its panoramas (task Р27). */
function importOf(a: Analysis, model: ImportModel, s0: Scenario, file: string) {
  const session = sessionReducer(initialSession(firstRow(model)), { type: "stage", stage: "st2" });
  const plan: ImportPlan = planOf(model, session);
  const order = a.passage.visits.filter((v) => v.first).map((v) => v.frame);
  const size = new Map(a.rec.frames.map((f) => [f.id, f.size]));
  const stored = new Map<number, StoredFrame>(
    framesToUpload(plan, order).map((f) => [f, { file: `/api/media/f${f}`, ...size.get(f)! }]),
  );
  for (const e of plan.elements) {
    const s = e.kind === "scroll" && !e.existing ? a.roles.series[e.source] : undefined;
    if (!s) continue;
    seriesTiles(s).forEach((span, i) => stored.set(tileKey(s.index, i), { file: `/api/media/t${i}`,
      ...tileRect(s, span) }));
  }
  const r: ApplyResult = applyImport(s0, { model, session, plan, stored, file });
  return { plan, r, session };
}

/** A new scenario from a sample. */
async function newImport(name: string) {
  const archive = await sample(name);
  const a = await analyseRecording({ archive, decode });
  const s0 = emptyScenario({ title: name, task: "Задание" });
  const model: ImportModel = { analysis: a, names: new NameBook(), devices: newScenarioDevices(s0) };
  return { a, model, ...importOf(a, model, s0, `${name}.skrec`) };
}

/** A scenario with a zone «Входящие» that leads elsewhere than the pass went (card 19.53). */
function builtScenario(): Scenario {
  return {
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
    }],
  } as unknown as Scenario;
}

const NO_UPLOAD = { compression: new Map(), refused: new Map() };

describe("отчёт над холстом", () => {
  it("новый сценарий: что собрано, кадр с потерями, кадр не загружен, кандидаты, после финала", async () => {
    const { model, plan, r } = await newImport("main");
    const upload = {
      compression: new Map([[2, { kind: "lossy" as const, png: 2.3 * MB, lossless: 2.1 * MB, quality: 0.9,
        size: 0.6 * MB }]]),
      refused: new Map([[9, "Шире 3840 px"]]),
    };
    const rep = importReport({ model, plan, upload, result: r });
    expect(rep.title).toBe("Черновик собран: сцен 4, зон 5, полей 1, слоёв 2, сочетаний 1, прокручиваемых элементов 1, "
      + "старт и финал, цель, "
      + "маршрут «Записанный проход» из 8 вех");
    expect(rep.lines.slice(0, 3)).toEqual([
      { text: "Кадр 2 сжат с потерями",
        detail: "PNG 2,3 МБ тяжелее 2 МБ и в WebP без потерь · загружен WebP качества 90, 614 КБ" },
      { text: "Кадр 9 не загружен", detail: "Шире 3840 px · его сцены не созданы" },
      { text: "Кадры 10 и 11 — кандидаты на замену", detail: "в сценах не использованы" },
    ]);
    expect(rep.lines.map((l) => l.text)).toContain("После финала: 1 клик");
  });

  it("зона, чьи клики вели на разные сцены, и шаги вне маршрута — строки отчёта", async () => {
    const { model, plan, r } = await newImport("many");
    const rep = importReport({ model, plan, upload: NO_UPLOAD, result: r });
    expect(rep.lines).toEqual([
      { text: "«Клик 2»: клики вели на разные сцены",
        detail: "одна зона, реакция — как у последнего клика: переход на «Сцена 003»" },
      { text: "Маршрут «Записанный проход»: 10 шагов прохода не вехи",
        detail: "проход ушёл с пути сценария и вернулся" },
    ]);
    // A point clicked again is named once.
    const z = r.marks.find((m) => m.kind === "zone" && m.zone === "zone-1");
    expect(z).toMatchObject({ note: "клики 1, 3, 5, 7, 9 и 11 в точке 70, 52, рамка 98 × 22 найдена по изображению" });
  });

  it("в собранный сценарий: старт, финал и цель прежние; зона сценария, что ведёт иначе, — в «Проверках»", async () => {
    const archive = await sample("main");
    const s0 = builtScenario();
    const target = importTarget(s0)!;
    const got = await archive.frame(archive.description.frames[0].file);
    if (!got.ok) throw new Error("frame 1");
    const existing = await existingScenes(target, target.variants[0], 1, { decode, read: async () => got.bytes });
    const a = await analyseRecording({ archive, decode, existing });
    const model: ImportModel = { analysis: a, names: new NameBook(), target };
    const { plan, r } = importOf(a, model, s0, "main.skrec");
    expect(importReport({ model, plan, upload: NO_UPLOAD, result: r }).title).toBe("Запись добавлена в сценарий: "
      + "сцен 3, зон 5, слоёв 2, прокручиваемых элементов 1 · маршрут «Записанный проход» из 9 вех · старт, финал и "
      + "цель прежние");
    const leads = r.marks.find((m) => m.kind === "leads")!;
    const text = "Маршрут «Записанный проход»: после вехи 1 «Входящие» запись ведёт на «Сцена 001», "
      + "зона — на «Входящие»";
    expect(leads).toMatchObject({ device: "v1", scene: "s1", zone: "z1", text });
    expect(markIssues(r.scenario, r.marks)).toContainEqual({ level: "warning", message: text,
      where: { kind: "zone", device: "v1", scene: "s1", zone: "z1" } });
    // The device was there before: «Из записи» only of the route.
    expect(r.marks.find((m) => m.kind === "origin")).toMatchObject({ device: "v1", route: r.route!.id,
      routeFacts: [["Файл", "main.skrec"], ["Проход", "0:00–0:13"]], deviceFacts: null });
    // The zone of the scenario: the line and «Переход верен»; the reactions changed — the line is spent.
    const note = draftNote(r.scenario, r.marks, { kind: "zone", device: "v1", scene: "s1", zone: "z1" });
    expect(note).toMatchObject({ text: `${text}. Реакция зоны не изменена`, confirm: { label: "Переход верен" } });
    const s = structuredClone(r.scenario);
    s.variants[0].scenes[0].zones![0].otherwise = [{ goto: "s1" }];
    expect(markIssues(s, r.marks).some((x) => x.message === text)).toBe(false);
  });

  it("та же запись в собранный из неё сценарий: ни сцен, ни зон, ни полей, ни сочетаний, ни пустой папки", async () => {
    const first = await newImport("main");
    const archive = await sample("main");
    const s0 = first.r.scenario;
    const target = importTarget(s0)!;
    const byFile = new Map(first.a.rec.frames.map((f) => [`/api/media/f${f.id}`, f.file]));
    // The image of a layer is the cut of its frame, as the window uploads it (stage И3).
    const layers = new Map(s0.variants[0].scenes.flatMap((x) => (x.elements ?? []).slice(1)).filter((e) => e.media)
      .map((e) => [s0.media.find((m) => m.id === e.media)!.file, { x: e.x, y: e.y, w: e.w!, h: e.h! }]));
    const read = async (url: string) => {
      const got = await archive.frame(byFile.get(url)!);
      if (!got.ok) return null;
      const box = layers.get(url);
      return box ? encodePng(cropPixels(decodePng(got.bytes), box)) : got.bytes;
    };
    const existing = await existingScenes(target, target.variants[0], 1, { decode, read });
    const a = await analyseRecording({ archive, decode, existing });
    const model: ImportModel = { analysis: a, names: new NameBook(), target };
    const { plan, r, session } = importOf(a, model, s0, "main.skrec");
    expect(plan.counts).toMatchObject({ scenes: 0, zones: 0, fields: 0, keys: 0 });
    // The summary of the window knows it before «Импортировать»: no route, the one already there named (card 19.53).
    expect(routeTwinOf(s0, { model, session, plan })).toBe("Записанный проход");
    expect(summaryLines(plan, "main", "Записанный проход")[1]).toMatch(
      /^Маршрут не создаётся: такой же уже есть — «Записанный проход» · /);
    expect(summaryLines(plan, "main")[1]).toMatch(/^Маршрут «Записанный проход 2», вех 8/);
    const empty = structuredClone(s0);
    empty.variants[0].routes = [];
    expect(routeTwinOf(empty, { model, session, plan })).toBeNull();
    const view = render(
      <ImportWindow file="main.skrec" analysis={a} target={target} scenario={s0} onClose={() => {}} />,
    );
    expect(screen.getByText(/^Маршрут не создаётся: такой же уже есть — «Записанный проход»/)).toBeTruthy();
    view.unmount();
    expect(r.counts).toMatchObject({ scenes: 0, zones: 0, fields: 0, keys: 0, layers: 0 });
    // The menu and the dialog are the hidden elements the first import made: no new one, nothing uploaded.
    expect(plan.elements.filter((e) => e.kind === "layer").map((e) => e.existing))
      .toEqual(["element-002", "element-003"]);
    expect(framesToUpload(plan, a.passage.visits.map((v) => v.frame))).toEqual([]);
    // The field «Сцена» of the menu names the scene of the scenario it lies on (Р24).
    const menu = a.roles.roles.get(5);
    const host = menu?.kind === "fragment" && menu.scene.kind === "existing" ? menu.scene.key : null;
    const field = sceneSelect(model, plan, 5, "fragment");
    expect(field.value).toBe(`existing:${host}`);
    expect(field.options.find((o) => o.value === field.value)?.name).toBe("Сцена 002");
    expect(layerFields(model, plan, 5)).toEqual({ scene: "«Сцена 002»", element: "element-002",
      desc: "Рамка и изображение совпали со скрытым элементом сцены: нового элемента нет, кадр не загружается. "
        + "Клик 2, показавший его, — веха маршрута" });
    expect(layerFields(model, plan, 2)).toBeNull();
    // Rows of the scenes already there nest under those scenes (card 19.42), as the rows of new scenes do.
    const tops = treeRows(model, initialSession(firstRow(model)), plan);
    expect(tops.every((t) => t.key.startsWith("existing:"))).toBe(true);
    const owner = tops.find((t) => t.kids.some((k) => k.key === "element:5"))!;
    expect(owner.key).toBe(`existing:${host}`);
    expect(owner.kids.find((k) => k.key === "element:5")?.fixed)
      .toBe(`element-002 — сцены сценария «Сцена 002»: строка стоит под ней`);
    const rows = tops.flatMap((t) => [t, ...t.kids]);
    expect(rows.find((x) => x.key === "element:5")?.status[0]).toEqual({ text: "в сценарии", tone: "neutral" });
    const layer = plan.elements.find((e) => e.existing)!;
    expect(layer.name).toBe(layer.existing);
    const layerRow = layer.row;
    expect(nameField(model, { own: new Map() }, plan, { key: layerRow, role: "fragment" } as RowView)).toBeNull();
    expect(r.scenario.variants[0].scenes.map((x) => x.elements?.length)).toEqual(s0.variants[0].scenes
      .map((x) => x.elements?.length));
    expect(r.scenario.fields).toEqual(s0.fields);
    expect(r.scenario.mediaFolders).toEqual(s0.mediaFolders);
    expect(r.folder).toBeNull();
    // The same pass: its route is there already, with the milestone on «Поле 1» of the scenario; no twin is made.
    expect(r.route).toBeNull();
    expect(r.scenario.variants[0].routes).toEqual(s0.variants[0].routes);
    const route = r.scenario.variants[0].routes!.find((x) => x.id === r.routeTwin!.id)!;
    expect(route.milestones.some((m) => typeof m.on === "object" && "field" in m.on && m.on.field === "field-1"))
      .toBe(true);
    expect(r.marks.filter((m) => m.kind === "zone" || m.kind === "field")).toEqual([]);
    expect(summaryLines(plan, "main")[0]).toMatch(/· в галерею кадры не ложатся: ни один не использован в сцене$/);
    const rep = importReport({ model, plan, upload: { compression: new Map(), refused: new Map() }, result: r });
    expect(rep.title).toBe("Запись добавлена в сценарий: сцен 0, зон 0, слоёв 0 · старт, финал и цель прежние");
    expect(rep.lines).toContainEqual({ text: "Маршрут не создан: такой же уже есть — «Записанный проход»",
      detail: "те же вехи и стрелки, второй такой маршрут проверки назвали бы ошибкой" });
    const cand = rep.lines.find((x) => x.text.includes("кандидат"));
    expect(cand?.text).toMatch(/кандидаты? сцен/);
    expect(cand?.detail).toMatch(/изображения прежние, в галерею кадры не легли$/);
  });

  it("× закрывает отчёт", () => {
    const onClose = vi.fn();
    render(<ImportReportBanner report={{ title: "Черновик собран: сцен 1", lines: [{ text: "Кадр 6", detail: "d" }] }}
      onClose={onClose} />);
    expect(screen.getByText("Черновик собран: сцен 1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Закрыть отчёт" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe("заготовки в свойствах", () => {
  it("зона: что сказала запись и «Границы верны» — признак уходит, рамка та же", async () => {
    const { r } = await newImport("main");
    const z = r.marks.find((m): m is Extract<ImportMark, { kind: "zone" }> => m.kind === "zone")!;
    const sel = { kind: "zone" as const, device: z.device, scene: z.scene, zone: z.zone };
    const note = draftNote(r.scenario, r.marks, sel)!;
    expect(note.text).toBe("Заготовка из записи: клик 1 в точке 70, 52, рамка 98 × 22 найдена по изображению — "
      + "проверьте её");
    expect(note.confirm?.label).toBe("Границы верны");
    const onConfirm = vi.fn();
    render(<DraftBanner note={note} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Границы верны" }));
    expect(onConfirm).toHaveBeenCalledWith(z);
    const after = confirmMark(r.marks, z);
    expect(draftNote(r.scenario, after, sel)).toBeNull();
    expect(markIssues(r.scenario, after)).toHaveLength(markIssues(r.scenario, r.marks).length - 1);
  });

  it("место поля: «Место верно» — остаётся «задайте верное значение»", async () => {
    const { r } = await newImport("main");
    const f = r.marks.find((m): m is Extract<ImportMark, { kind: "field" }> => m.kind === "field")!;
    const sel = { kind: "fieldPlace" as const, device: f.device, scene: f.scene, field: f.field };
    expect(draftNote(r.scenario, r.marks, sel)).toMatchObject({
      text: "Заготовка из записи: место найдено по разнице кадров вокруг клика в поле — проверьте его",
      confirm: { label: "Место верно" },
    });
    const after = confirmMark(r.marks, f);
    expect(draftNote(r.scenario, after, sel)).toEqual({
      text: "Заготовка из записи: задайте верное значение поля", confirm: null, facts: [],
    });
  });

  it("переход через паузу: «Переход верен» на входе на сцену", async () => {
    const { r } = await newImport("self-pause");
    const p = r.marks.find((m) => m.kind === "pause")!;
    const note = draftNote(r.scenario, r.marks, { kind: "event", device: p.device, scene: p.scene, event: "enter" });
    expect(note).toMatchObject({
      text: "Заготовка из записи: переход через паузу записи 0:04–0:07. Что делал участник, неизвестно — замените "
        + "переход зоной или сочетанием",
      confirm: { label: "Переход верен", mark: p },
    });
    expect(markIssues(r.scenario, confirmMark(r.marks, p)).some((x) => x.where.kind === "event")).toBe(false);
  });

  it("маршрут и устройство: «Маршрут из записи» и «Из записи»; без заготовок — только факты", async () => {
    const { r } = await newImport("main");
    const route = { kind: "route" as const, device: r.route!.device, route: r.route!.id };
    expect(draftNote(r.scenario, r.marks, route)).toEqual({ text: ROUTE_DRAFT_TEXT, confirm: null,
      facts: [["Файл", "main.skrec"], ["Проход", "0:00–0:11, до финала"]] });
    const plain = r.marks.filter((m) => m.kind === "origin");
    expect(draftNote(r.scenario, plain, route)?.text).toBeNull();
    expect(draftNote(r.scenario, r.marks, { kind: "device", device: r.route!.device })?.facts).toEqual([
      ["Файл", "main.skrec"], ["Сцены", "4"], ["Маршрут", "Записанный проход, вех 8"],
    ]);
  });

  it("карта и прогон: заготовки по сценам и их число; происхождение — не заготовка, но хранится", async () => {
    const { r } = await newImport("main");
    const by = draftsByScene(r.scenario, r.marks, r.device);
    expect([...by.values()].reduce((a, b) => a + b, 0)).toBe(6);
    // The zones of the dialog over «Сцена 003» lie on that scene, on its element (stage И3).
    expect(by.get("scene-3")).toBe(3);
    expect(draftCount(r.scenario, r.marks)).toBe(6);
    expect(readMarks(JSON.parse(JSON.stringify(r.marks)))).toEqual(r.marks);
    expect(confirmMark(r.marks, r.marks.find((m) => m.kind === "origin")!)).toBe(r.marks);
  });
});
