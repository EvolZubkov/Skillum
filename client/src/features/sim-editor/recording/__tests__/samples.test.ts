/**
 * @module features/sim-editor/recording/__tests__/samples.test
 * @description Task Р10 of the recording import: the whole analysis — archive, description, pass, roles, drafts and
 * plan — on recordings the recorder wrote from scripted passes (`fixtures/make_fixtures.py`, fake backend). The main
 * sample repeats the recording of the wireframes and must give the summary of card 19.6.
 *
 * Real recordings of the acceptance of the recorder show real screens and are not kept in the repository: put them in
 * a folder and name it in `SIM_RECORDINGS_DIR` to run the analysis on each (`.skrec` and the older `.recording.zip`,
 * the format is the same).
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { draftActions } from "../actions";
import { openRecording, type RecordingArchive } from "../archive";
import { NameBook } from "../names";
import { buildPlan, reportLines, summaryLines, type ImportPlan, type PlanInput } from "../plan";
import { assignRoles } from "../roles";
import { passageOf } from "../visits";
import { decodePng } from "./png";

const FIXTURES = join(__dirname, "fixtures");

/** Read a sample and run the whole analysis on it. */
async function analyse(name: string, more: Partial<PlanInput> = {}, path = join(FIXTURES, `${name}.skrec`)) {
  const opened = await openRecording(new Uint8Array(readFileSync(path)));
  if (!opened.ok) throw new Error(`${name}: ${JSON.stringify(opened.refusal)}`);
  const archive: RecordingArchive = opened.archive;
  const rec = archive.description;
  const files = new Map(rec.frames.map((f) => [f.id, f.file]));
  const pixels = async (id: number) => {
    const file = files.get(id);
    const got = file ? await archive.frame(file) : null;
    return got && got.ok ? decodePng(got.bytes) : null;
  };
  const dpr = more.dpr ?? rec.capture.dpr ?? 1;
  const passage = passageOf(rec);
  const roles = await assignRoles({ rec, passage, pixels });
  const actions = await draftActions({ rec, passage, roles, pixels, dpr });
  const plan: ImportPlan = buildPlan({ rec, passage, roles, actions, names: new NameBook(), dpr, ...more });
  return { archive, rec, passage, roles, actions, plan, summary: summaryLines(plan, rec.name) };
}

describe("главная запись эскизов", () => {
  it("сводка карточки 19.6", async () => {
    const { plan, summary } = await analyse("main");
    expect(summary).toEqual([
      "Будет создано: сцен 4, зон 5, полей 1, слоёв 2, сочетаний 1, прокручиваемых элементов 1 · кадры лягут в папку " +
        "галереи „main“",
      "Старт «Сцена 001» · финал «Сцена 004» · цель: операция «Сцена 004» выполнена · маршрут «Записанный проход», " +
        "вех 8 · на финальной сцене 1 клик — в отчёт",
    ]);
    expect(plan.devices).toEqual([
      { key: "new:0", screen: { w: 480, h: 300 }, parts: [0], existing: null, name: "Экран 480 × 300", fit: [] },
    ]);
  });

  it("роли кадров, вехи и отчёт", async () => {
    const { roles, actions, plan, ...rest } = await analyse("main");
    expect([...roles.roles].map(([id, r]) => [id, r.kind])).toEqual([
      [1, "scene"], [2, "scene"], [3, "scroll"], [4, "scroll"], [5, "fragment"], [6, "scene"], [7, "candidate"],
      [8, "fragment"], [9, "scene"], [10, "candidate"], [11, "candidate"],
    ]);
    expect(actions.absorbed).toEqual(new Map([[7, "typing"]]));
    expect(plan.route?.steps.map((s) => s.kind)).toEqual([
      "zone", "zone", "zone", "field", "zone", "zone", "zone", "key",
    ]);
    // Clicks 4 and 6 «Сохранить и закрыть» are one zone and two milestones.
    const save = actions.zones.find((z) => z.clicks.length === 2);
    expect(save?.clicks.map((c) => rest.rec.events[c.event].t)).toEqual([8000, 10000]);
    expect(reportLines({ ...rest, roles, actions, plan })).toEqual([
      "Клик в 0:07 вне окна системы",
      "После финала: 1 клик",
    ]);
  });
});

describe("варианты", () => {
  it("много посещений: две сцены и кадр формы, вехи на каждом клике", async () => {
    const { passage, plan } = await analyse("many");
    expect(passage.visits).toHaveLength(13);
    expect(plan.counts).toMatchObject({ scenes: 3, zones: 2, milestones: 12 });
    expect(plan.final).toMatchObject({ scene: { kind: "new", index: 2 }, visit: 12, source: "rule" });
  });

  it("экран сменился сам и пауза: переход по времени и заготовка через паузу", async () => {
    const { plan, rec } = await analyse("self-pause");
    expect(plan.times).toEqual([
      { from: { kind: "new", index: 1 }, to: { kind: "new", index: 2 }, visit: 2, delayMs: 2000, draft: false },
      { from: { kind: "new", index: 2 }, to: { kind: "new", index: 3 }, visit: 3, delayMs: 1000, draft: true },
    ]);
    expect(rec.events.filter((e) => e.type === "pause")).toHaveLength(1);
  });

  it("Wayland: без кликов и масштаба — сцены есть, зон и переходов по времени нет", async () => {
    const { rec, passage, plan } = await analyse("wayland");
    expect([rec.capture.mode, rec.capture.dpr, passage.timeRule]).toEqual(["reduced", null, false]);
    expect(plan.counts).toMatchObject({ zones: 0, times: 0 });
    expect(plan.counts.scenes).toBeGreaterThanOrEqual(3);
  });

  it("кадр без файла: пропущен, клик на нём — в отчёт, остальное как в главной записи", async () => {
    const r = await analyse("missing-frame");
    expect(r.archive.missing).toEqual(["frames/0010.png"]);
    expect(r.roles.roles.get(10)).toEqual({ kind: "skip", reason: "broken" });
    expect(reportLines(r)).toEqual([
      "Кадр 10 пропущен: файла нет или он не PNG",
      "Клик в 0:07 вне окна системы",
      "Клик в 0:13 на пропущенном кадре 10: не импортируется",
    ]);
    expect(r.summary[1]).toBe(
      "Старт «Сцена 001» · финал «Сцена 004» · цель: операция «Сцена 004» выполнена · маршрут «Записанный проход», " +
        "вех 8",
    );
  });
});

const REAL = process.env.SIM_RECORDINGS_DIR;

describe.skipIf(!REAL)("настоящие записи", () => {
  const files = REAL ? readdirSync(REAL).filter((f) => f.endsWith(".skrec") || f.endsWith(".recording.zip")) : [];
  it.each(files)("%s: разбор без сбоев, сцены, сводка и отчёт", async (file) => {
    const r = await analyse(file, {}, join(REAL!, file));
    expect(r.plan.counts.scenes).toBeGreaterThan(0);
    expect(r.summary.length).toBeGreaterThanOrEqual(2);
    expect(reportLines(r).every((l) => typeof l === "string" && l.length > 0)).toBe(true);
  }, 120_000);
});
