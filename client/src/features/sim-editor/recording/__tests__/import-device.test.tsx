/**
 * @module features/sim-editor/recording/__tests__/import-device
 * @description Plan of the recording import, stage И2, task Р17 «Устройство и сценарий»: a recording into a scenario —
 * its frames become candidates of its scenes, a click on its zone gives no new zone and a differing transition goes to
 * the report, «Этап новых сцен» (card 19.42); frames that fit no device — a new device or fitted into one (card 19.44);
 * a Wayland recording — the banner and the scale (card 19.45); two parts — the later one fitted into the device of the
 * first, skipped, or a device of its own with the transition between them reported (card 19.46).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { analyseRecording, reanalyse, type Analysis } from "../analyse";
import { openRecording, type RecordingArchive } from "../archive";
import {
  closeText,
  initialSession,
  firstRow,
  planOf,
  sessionEdits,
  sessionReducer,
  type ImportModel,
} from "../import-session";
import { importBanners, partHead, partNodes, partOptions, scaleLine, showParts, stageField } from "../import-parts";
import { existingScenes, importTarget, type ImportTarget } from "../import-target";
import { eventLines } from "../import-rows";
import { NameBook } from "../names";
import { reportLines, summaryLines } from "../plan";
import { ImportWindow } from "../import-window";
import { decodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);

async function archiveOf(name: string): Promise<RecordingArchive> {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", `${name}.skrec`))));
  if (!o.ok) throw new Error(name);
  return o.archive;
}

/** A scenario with one device: its first scene shows frame 1 of the recording and has a zone over click 1. */
function scenarioOf(screenSize: { w: number; h: number }): Scenario {
  return {
    format: "skillum.sim-scenario", version: "3.0.0", kind: "control", meta: { title: "Пример" },
    media: [{ id: "m1", title: "Рабочий стол", file: "frame-1.png", w: 480, h: 300 }],
    stages: [{ id: "st1", title: "Начало работы" }, { id: "st2", title: "Регистрация" }],
    variants: [{
      id: "v1", title: "Монитор", preset: "custom", type: "desktop", screen: screenSize, start: "s1",
      scenes: [
        { id: "s1", title: "Рабочий стол", stage: "st1", elements: [{ id: "bg", media: "m1", x: 0, y: 0 }],
          zones: [{ id: "z1", title: "Входящие", x: 21, y: 41, w: 98, h: 22, otherwise: [{ goto: "s2" }] }] },
        { id: "s2", title: "Входящие", stage: "st2" },
      ],
      routes: [{ id: "r1", title: "Записанный проход", rating: 1, milestones: [] }],
    }],
  } as unknown as Scenario;
}

let main: RecordingArchive;
let frame1: Uint8Array;

beforeAll(async () => {
  main = await archiveOf("main");
  const got = await main.frame(main.description.frames[0].file);
  if (!got.ok) throw new Error("frame 1");
  frame1 = got.bytes;
});

/** The analysis of main into a scenario whose device has the given screen. */
async function into(screenSize: { w: number; h: number }): Promise<{ a: Analysis; target: ImportTarget }> {
  const target = importTarget(scenarioOf(screenSize))!;
  const device = target.variants[0];
  const existing = screenSize.w === 480
    ? await existingScenes(target, device, 1, { decode, read: async () => frame1 })
    : undefined;
  const a = await analyseRecording({ archive: main, decode, existing });
  return { a, target };
}

const modelOf = (a: Analysis, target: ImportTarget | null): ImportModel => ({
  analysis: a, names: new NameBook(), target,
});

describe("импорт в собранный сценарий", () => {
  it("цель импорта: пустой сценарий — новый, со сценой с изображением — собранный", () => {
    const empty = { ...scenarioOf({ w: 480, h: 300 }), media: [], variants: [{
      ...scenarioOf({ w: 480, h: 300 }).variants[0], scenes: [{ id: "s1" }],
    }] } as unknown as Scenario;
    expect(importTarget(empty)).toBeNull();
    const t = importTarget(scenarioOf({ w: 480, h: 300 }))!;
    expect(t.scenario.devices).toEqual([{ id: "v1", name: "Монитор", scene: { w: 480, h: 300 } }]);
    expect(t.scenario.sceneNames.get("s1")).toBe("Рабочий стол");
    expect(t.scenario.routes).toEqual(["Записанный проход"]);
  });

  it("кадр сцены сценария — её кандидат; клик по её зоне — без новой зоны, расхождение — в отчёт", async () => {
    const { a, target } = await into({ w: 480, h: 300 });
    const m = modelOf(a, target);
    const s = initialSession(firstRow(m));
    const plan = planOf(m, s);
    expect(plan.into).toBe("scenario");
    expect(a.roles.roles.get(1)).toMatchObject({ kind: "candidate", scene: { kind: "existing", key: "s1" } });
    const zone = a.actions.zones.find((z) => z.scenario)!;
    expect(zone.scenario).toMatchObject({ id: "z1", name: "Входящие", goto: "s2" });
    expect(plan.zones.includes(zone.index)).toBe(false);
    const line = eventLines(m, plan, a.passage.visits[0])[0];
    expect(line.becomes).toMatch(
      /^зона сценария «Входящие»: рамки совпадают больше чем наполовину — новой зоны нет · в /,
    );
    expect(line.becomes).toContain("у зоны — на «Входящие»: реакция не меняется, расхождение — в отчёт");
    const report = reportLines({ ...a, plan });
    expect(report.some((l) => /у зоны сценария «Входящие» — на «Входящие»: реакция не меняется$/.test(l))).toBe(true);
    expect(plan.route?.name).toBe("Записанный проход 2");
    expect(importBanners(m, plan).map((b) => b.title))
      .toContain("Запись идёт по сценам сценария: кадры 1, 11 — его «Рабочий стол»");
  });

  it("«Этап новых сцен»: по умолчанию этап последней сцены устройства, выбор автора — правка", async () => {
    const { a, target } = await into({ w: 480, h: 300 });
    const m = modelOf(a, target);
    let s = initialSession(firstRow(m));
    expect(stageField(m, planOf(m, s), s.stage)).toMatchObject({
      value: "st2", desc: "Новые сцены встанут в конец этапа в порядке записи",
    });
    s = sessionReducer(s, { type: "stage", stage: "st1" });
    expect(stageField(m, planOf(m, s), s.stage)?.value).toBe("st1");
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: этап новых сцен.");
  });
});

describe("устройство", () => {
  it("кадры не подходят ни к одному устройству: часть в списке, новое устройство или вписать", async () => {
    const { a, target } = await into({ w: 1920, h: 1200 });
    const m = modelOf(a, target);
    let s = initialSession(firstRow(m));
    let plan = planOf(m, s);
    expect(showParts(plan)).toBe(true);
    expect(importBanners(m, plan)[0]).toMatchObject({
      tone: "warning", title: "Кадры 480 × 300 не подходят ни к одному устройству сценария",
      desc: "Сцена «Монитор» — 1920 × 1200",
    });
    const nodes = partNodes(m, plan, [{ key: "scene@1", visit: 0 }]);
    expect(nodes[0]).toMatchObject({ title: "Кадры 1–11 · 480 × 300", meta: "устройство?", rows: ["scene@1"] });
    expect(partHead(m, plan, 0)).toEqual({ path: "Запись › Часть", title: "Кадры 1–11", meta: "480 × 300" });
    expect(partOptions(m, plan, 0).map((o) => o.label)).toEqual([
      "Новое устройство «Экран 480 × 300»", "Вписать в «Монитор» · 1920 × 1200",
    ]);
    expect(summaryLines(plan, "main")[0]).toMatch(/^Будет создано: устройство 1, сцен 4/);
    s = sessionReducer(s, { type: "part", part: 0, choice: { kind: "fit", device: "v1", how: "crop" } });
    plan = planOf(m, s);
    expect(plan.devices).toEqual([
      expect.objectContaining({ key: "v1", existing: "v1", fit: [{ part: 0, how: "crop" }] }),
    ]);
    expect(partHead(m, plan, 0).meta).toBe("480 × 300 · вписан в сцену 1920 × 1200 с обрезкой");
    expect(summaryLines(plan, "main")[0]).toMatch(/^Будет создано: сцен 4/);
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: устройство части.");
  });

  it("запись без масштаба (Wayland): баннер, строка масштаба, другой масштаб — другой экран", async () => {
    const way = await archiveOf("wayland");
    const a = await analyseRecording({ archive: way, decode });
    const m = modelOf(a, null);
    const s = initialSession(firstRow(m));
    const plan = planOf(m, s);
    expect(importBanners(m, plan)[0]).toMatchObject({ tone: "warning",
      title: "Запись без мыши и клавиатуры: кликов и клавиш в ней нет" });
    const before = scaleLine(m, plan)!;
    const next = await reanalyse(a, { choices: a.choices, images: a.images, dpr: 2 });
    const after = scaleLine(modelOf(next, null), planOf(modelOf(next, null), s))!;
    const size = way.description.frames[0].size;
    expect(before.screen).toBe(`экран ${size.w} × ${size.h}`);
    expect(after.screen).toBe(`экран ${size.w / 2} × ${size.h / 2}`);
  });

  it("две части: вторая вписана в устройство первой; своё устройство — переход в отчёт; пропуск", async () => {
    const a0 = await analyseRecording({ archive: main, decode });
    // The second part from visit 5 (frame 6) on, in a window of another size.
    const visits = a0.passage.visits.map((v) => ({ ...v, part: v.index >= 5 ? 1 : 0 }));
    const parts = [
      { index: 0, size: { w: 480, h: 300 }, firstVisit: 0, lastVisit: 4, target: false },
      { index: 1, size: { w: 320, h: 200 }, firstVisit: 5, lastVisit: visits.length - 1, target: true },
    ];
    const a = { ...a0, passage: { ...a0.passage, visits, parts } };
    const m = modelOf(a, null);
    let s = initialSession(firstRow(m));
    let plan = planOf(m, s);
    expect(plan.devices).toHaveLength(1);
    expect(plan.parts[1].choice).toEqual({ kind: "fit", device: "new:0", how: "pad" });
    expect(importBanners(m, plan)[0].desc)
      .toBe("Запись из двух частей: на кадре 6 сменилась цель — окно 320 × 200 вместо 480 × 300");
    const opts = partOptions(m, plan, 1);
    expect(opts.map((o) => o.value)).toEqual(["fit:new:0", "new", "skip"]);
    expect(opts[0].desc).toBe("Переход с кадра 5 на кадр 6 сохранится");
    expect(opts[1].desc).toMatch(/^Сцены части — у нового устройства; клик на кадре 5 перехода не даст/);
    s = sessionReducer(s, { type: "part", part: 1, choice: { kind: "new", name: "Окно карточки" } });
    plan = planOf(m, s);
    expect(plan.devices.map((d) => d.name)).toEqual(["Экран 480 × 300", "Окно карточки"]);
    expect(reportLines({ ...a, plan }).some((l) => l.endsWith("ведёт на другое устройство — не импортируется")))
      .toBe(true);
    s = sessionReducer(s, { type: "part", part: 1, choice: { kind: "skip" } });
    plan = planOf(m, s);
    expect(plan.devices.map((d) => d.parts)).toEqual([[0]]);
    expect(plan.parts[1]).toMatchObject({ choice: { kind: "skip" }, own: true });
  });
});

describe("окно импорта: часть записи", () => {
  it("клик по части — «Куда лягут кадры»; «Вписать» меняет подпись части", async () => {
    const { a, target } = await into({ w: 1920, h: 1200 });
    render(<ImportWindow file="main.skrec" analysis={a} target={target} onClose={() => {}} />);
    expect(screen.getByText("Кадры 480 × 300 не подходят ни к одному устройству сценария")).toBeTruthy();
    const part = () => document.querySelector('[data-key="part:0"]') as HTMLElement;
    expect(part().textContent).toContain("устройство?");
    fireEvent.click(part());
    expect(screen.getByRole("heading", { name: "Кадры 1–11" })).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/^Вписать в «Монитор»/));
    expect(part().textContent).toContain("вписать");
    expect(screen.getByText("С обрезкой")).toBeTruthy();
    expect(within(document.body).getByText("Этап новых сцен")).toBeTruthy();
  });
});
