/**
 * @module features/sim-editor/recording/__tests__/import-scroll-run
 * @description Plan of the recording import, stage И4, task Р28 «Приёмка И4»: right after the import of `main` and of
 * `scroll` (two notches of the wheel, then a click on a row below the first view of the list) the checks find no
 * error; a run of the `scroll` draft scrolls the list until the zone of the row is in view, clicks it on the stage and
 * ends with «успех». A series with a gap makes no panorama: no scrolling element, its frames stay out of the
 * scenario, and the summary and the report say so (card 19.38).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { createRun } from "@shared/sim/engine";
import { boundsOf } from "@shared/sim/geometry";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { analyseRecording, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { applyImport, type StoredFrame } from "../import-apply";
import { importReport } from "../import-report";
import { seriesProblems, seriesTiles, tileKey, tileRect } from "../import-scroll";
import { firstRow, initialSession, planOf, type ImportModel } from "../import-session";
import { newScenarioDevices } from "../import-target";
import { framesToUpload } from "../import-upload";
import { NameBook } from "../names";
import { summaryLines } from "../plan";
import { decodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);

async function analysed(name: string, edit?: (a: Analysis) => void) {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", `${name}.skrec`))));
  if (!o.ok) throw new Error(name);
  const a = await analyseRecording({ archive: o.archive, decode });
  edit?.(a);
  return a;
}

/** A new scenario from an analysed recording: every frame of the plan and every tile of a panorama stored. */
function importOf(a: Analysis, file: string) {
  const s0 = emptyScenario({ title: file, task: "Задание" });
  const model: ImportModel = { analysis: a, names: new NameBook(), devices: newScenarioDevices(s0) };
  const session = initialSession(firstRow(model));
  const plan = planOf(model, session);
  const order = a.passage.visits.filter((v) => v.first).map((v) => v.frame);
  const stored = new Map<number, StoredFrame>(framesToUpload(plan, order).map((f) => {
    const r = a.roles.roles.get(f);
    const size = a.rec.frames.find((x) => x.id === f)!.size;
    const box = r?.kind === "fragment" ? r.rect : size;
    return [f, { file: `/api/media/f${f}`, w: box.w, h: box.h }];
  }));
  for (const e of plan.elements) {
    const s = e.kind === "scroll" && !e.existing ? a.roles.series[e.source] : undefined;
    if (!s) continue;
    seriesTiles(s).forEach((span, i) => {
      const r = tileRect(s, span);
      stored.set(tileKey(s.index, i), { file: `/api/media/t${s.index}-${i}`, w: r.w, h: r.h });
    });
  }
  const r = applyImport(s0, { model, session, plan, stored, file: `${file}.skrec` });
  // The typed strings by field title: the run types what the participant typed.
  const values = new Map<string, string>();
  for (const f of plan.fields) {
    const d = a.actions.fields[f.index];
    if (d.value !== null) values.set(f.name, d.value);
  }
  return { model, plan, r, values };
}

/**
 * Walks the milestones of the first route: a zone inside a scrolling element is first brought into view by the
 * wheel (the least scroll that shows it whole), then clicked in its middle on the stage; a key is pressed, a field
 * typed.
 */
function walk(s: Scenario, values = new Map<string, string>()) {
  let at = 1000;
  const run = createRun(s, { now: () => at });
  const scrolled: number[] = [];
  const pause = () => {
    at += 600;
    while (run.nextDue() !== null && run.nextDue()! <= at) run.tick();
  };
  for (const m of s.variants[0].routes![0].milestones) {
    pause();
    expect(run.scene().id).toBe(m.scene);
    const on = m.on as { zone?: string; key?: string; field?: string };
    if (on.zone) {
      const z = run.scene().zones!.find((x) => x.id === on.zone)!;
      if (z.in) {
        const el = run.scene().elements!.find((e) => e.id === z.in)!;
        const zb = boundsOf(z);
        const to = Math.max(0, zb.y + zb.h - (el.h ?? 0));
        run.scroll(el.id, to, "wheel");
        pause();
        scrolled.push(run.scrollPos(el.id));
      }
      expect(run.isActive(z)).toBe(true);
      const b = boundsOf(run.stageShape(z));
      run.click(b.x + b.w / 2, b.y + b.h / 2);
    } else if (on.key) {
      run.key(run.scene().keys!.find((x) => x.id === on.key)!.keys);
    } else if (on.field) {
      run.commitField(on.field, values.get(s.fields!.find((f) => f.id === on.field)!.title ?? "") ?? "текст");
    }
  }
  return { run, scrolled };
}

describe("приёмка И4", () => {
  it("scroll: серия 2→3, 4, ошибок проверок нет, зона строки — в элементе ниже первого вида списка", async () => {
    const a = await analysed("scroll");
    expect(a.roles.series.map((x) => [x.start, ...x.frames])).toEqual([[2, 3, 4]]);
    expect(a.roles.series[0]).toMatchObject({ gap: false, still: false });
    const { r } = importOf(a, "scroll");
    expect(validateScenario(r.scenario, { mode: "stored" }).errors).toEqual([]);
    const scene = r.scenario.variants[0].scenes[1];
    const el = scene.elements!.find((e) => e.scroll)!;
    expect(el).toMatchObject({ id: "element-001", scroll: "y", x: 20, y: 60, w: 440, h: 220 });
    const zone = scene.zones!.find((z) => z.in === el.id)!;
    expect(boundsOf(zone).y + boundsOf(zone).h).toBeGreaterThan(el.h ?? 0);
  });

  it("scroll: тестовый прогон прокручивает до зоны в панораме и кончается успехом", async () => {
    const { r } = importOf(await analysed("scroll"), "scroll");
    const { run, scrolled } = walk(r.scenario);
    expect(scrolled).toHaveLength(1);
    expect(scrolled[0]).toBeGreaterThan(0);
    expect(run.done()).toBe(true);
    expect(run.result().outcome).toBe("success");
  });

  it("main с панорамой: ошибок проверок нет, прогон кончается успехом", async () => {
    const { r, values } = importOf(await analysed("main"), "main");
    expect(r.counts.scrolls).toBe(1);
    expect(validateScenario(r.scenario, { mode: "stored" }).errors).toEqual([]);
    expect(walk(r.scenario, values).run.result().outcome).toBe("success");
  });

  it("серия с разрывом — строка отчёта и сводки, не панорама", async () => {
    const a = await analysed("scroll", (x) => {
      // The second seam found no overlap, as on a recording whose wheel jumped past the height of the area.
      const s = x.roles.series[0];
      s.seams[1] = { ...s.seams[1], gap: true };
      s.gap = true;
    });
    const { model, plan, r } = importOf(a, "scroll");
    expect(seriesProblems(model)).toEqual(["Серия кадров 2–4: разрыв, панорама не собрана"]);
    expect(r.counts.scrolls).toBe(0);
    expect(r.scenario.variants[0].scenes.flatMap((x) => x.elements ?? []).some((e) => e.scroll)).toBe(false);
    expect(summaryLines(plan, "scroll")[0]).not.toContain("прокручиваемых элементов 1");
    const rep = importReport({ model, plan, upload: { compression: new Map(), refused: new Map() }, result: r });
    expect(rep.lines).toContainEqual({ text: "Серия кадров 2–4: разрыв, панорама не собрана",
      detail: "кадры 3, 4 в сценарий не вошли, прокручиваемого элемента нет" });
  });
});
