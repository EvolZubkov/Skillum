/**
 * @module features/sim-editor/recording/__tests__/import-layers-run
 * @description Plan of the recording import, stage И3, task Р24 «Приёмка И3»: right after the import of `main` the
 * checks find no error, and a run of the draft repeats the recorded pass — the milestones of «Записанный проход» in
 * their order, through «Показать» and «Скрыть» of the menu and of the dialog — and ends with «успех». Without the
 * windows of the recorder (`main` and `wayland` with the windows taken out) a dialog is found by the dimming, a menu
 * the author makes a fragment gets its frame by the difference from the scene, and the draft still runs to «успех».
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { createRun, type SimRun } from "@shared/sim/engine";
import { boundsOf } from "@shared/sim/geometry";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { analyseRecording, reanalyse, type Analysis } from "../analyse";
import { openRecording, type RecordingArchive } from "../archive";
import { applyImport, type StoredFrame } from "../import-apply";
import { firstRow, initialSession, planOf, type ImportModel } from "../import-session";
import { framesToUpload } from "../import-upload";
import { newScenarioDevices } from "../import-target";
import { NameBook } from "../names";
import type { RoleChoice } from "../roles";
import { decodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);

/** A sample recording, its windows taken out when asked. */
async function sample(name: string, noWindows = false): Promise<RecordingArchive> {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", `${name}.skrec`))));
  if (!o.ok) throw new Error(name);
  if (noWindows) for (const f of o.archive.description.frames) f.windows = [];
  return o.archive;
}

/** A new scenario from an analysed recording, every frame of the plan stored, a cut by the size of its frame. */
function importOf(a: Analysis): { scenario: Scenario; values: Map<string, string> } {
  const s0 = emptyScenario({ title: "Приёмка", task: "Задание" });
  const model: ImportModel = { analysis: a, names: new NameBook(), devices: newScenarioDevices(s0) };
  const session = initialSession(firstRow(model));
  const plan = planOf(model, session);
  const order = a.passage.visits.filter((v) => v.first).map((v) => v.frame);
  const stored = new Map<number, StoredFrame>(framesToUpload(plan, order).map((f) => {
    const r = a.roles.roles.get(f);
    const size = a.rec.frames.find((x) => x.id === f)!.size;
    const box = r?.kind === "fragment" ? r.rect : { w: size.w, h: size.h };
    return [f, { file: `/api/media/f${f}`, w: box.w, h: box.h }];
  }));
  const r = applyImport(s0, { model, session, plan, stored });
  // The typed strings by field title: the run types what the participant typed.
  const values = new Map<string, string>();
  for (const f of plan.fields) {
    const d = a.actions.fields[f.index];
    if (d.value !== null) values.set(f.name, d.value);
  }
  return { scenario: r.scenario, values };
}

/** Walks the milestones of the first route in order: a zone is clicked in its middle, a key pressed, a field typed. */
function walk(s: Scenario, values: Map<string, string>): { run: SimRun; steps: string[] } {
  let at = 1000;
  const run = createRun(s, { now: () => at });
  const v = s.variants[0];
  const steps: string[] = [];
  for (const m of v.routes![0].milestones) {
    at += 500;
    while (run.nextDue() !== null && run.nextDue()! <= at) run.tick();
    expect(run.scene().id).toBe(m.scene);
    const on = m.on as { zone?: string; key?: string; field?: string };
    if (on.zone) {
      const z = run.scene().zones!.find((x) => x.id === on.zone)!;
      expect(run.isActive(z)).toBe(true);
      const b = boundsOf(z);
      const kind = z.action === "dblclick" || z.action === "rightclick" ? z.action : "click";
      run.click(b.x + b.w / 2, b.y + b.h / 2, kind);
      steps.push(z.title ?? z.id);
    } else if (on.key) {
      const k = run.scene().keys!.find((x) => x.id === on.key)!;
      run.key(k.keys);
      steps.push(k.keys);
    } else if (on.field) {
      const title = s.fields!.find((f) => f.id === on.field)!.title ?? "";
      run.commitField(on.field, values.get(title) ?? "текст");
      steps.push(title);
    }
  }
  return { run, steps };
}

describe("приёмка И3", () => {
  it("main: ошибок проверок нет, прогон проходит через «Показать» и «Скрыть» и кончается успехом", async () => {
    const a = await analyseRecording({ archive: await sample("main"), decode });
    const { scenario, values } = importOf(a);
    expect(validateScenario(scenario, { mode: "stored" }).errors).toEqual([]);
    const { run, steps } = walk(scenario, values);
    // Every milestone in order, the item of the menu and «Отмена» of the dialog among them; Enter ends on the final.
    expect(steps).toHaveLength(8);
    expect(steps[steps.length - 1]).toBe("Enter");
    expect(run.done()).toBe(true);
    expect(run.result().outcome).toBe("success");
  });

  it("main: после клика «Файл» меню видно, пункт в нём скрывает его и ведёт на «Сцена 003»", async () => {
    const a = await analyseRecording({ archive: await sample("main"), decode });
    const { scenario } = importOf(a);
    const v = scenario.variants[0];
    const s2 = v.scenes.find((x) => x.title === "Сцена 002")!;
    let at = 1000;
    const run = createRun(scenario, { now: () => at });
    const click = (id: string) => {
      const z = run.scene().zones!.find((x) => x.id === id)!;
      const b = boundsOf(z);
      at += 300;
      return run.click(b.x + b.w / 2, b.y + b.h / 2);
    };
    click(v.scenes[0].zones![0].id);
    expect(run.scene().id).toBe(s2.id);
    const item = s2.zones!.find((z) => z.element === "element-002")!;
    expect(run.isActive(item)).toBe(false);
    click(s2.zones!.find((z) => !z.element)!.id);
    expect(run.isVisible("element-002")).toBe(true);
    expect(run.isActive(item)).toBe(true);
    click(item.id);
    expect(run.isVisible("element-002")).toBe(false);
    expect(run.scene().title).toBe("Сцена 003");
  });

  it("main без окон рекордера: диалог — по затемнению, меню автор делает фрагментом — рамка по отличию", async () => {
    const base = await analyseRecording({ archive: await sample("main", true), decode });
    expect(base.roles.roles.get(8)).toMatchObject({ kind: "fragment", source: "dim" });
    // Without the window of the recorder the menu is a frame of its own until the author says «Фрагмент на сцену».
    expect(base.roles.roles.get(5)?.kind).not.toBe("fragment");
    const choices = new Map<number, RoleChoice>([[5, { kind: "fragment", scene: { kind: "new", first: 2 } }]]);
    const a = await reanalyse(base, { choices, images: new Map() });
    const menu = a.roles.roles.get(5);
    expect(menu?.kind).toBe("fragment");
    if (menu?.kind === "fragment") expect(["boundary", "difference", "wide"]).toContain(menu.found.source);
    const { scenario, values } = importOf(a);
    expect(validateScenario(scenario, { mode: "stored" }).errors).toEqual([]);
    const layers = scenario.variants[0].scenes.flatMap((x) => (x.elements ?? []).filter((e) => e.hidden));
    expect(layers.map((e) => e.id)).toEqual(["element-002", "element-003"]);
    const { run } = walk(scenario, values);
    expect(run.result().outcome).toBe("success");
  });

  it("wayland без окон рекордера: окно по затемнению — скрытый элемент, Enter — «Скрыть» и переход", async () => {
    const a = await analyseRecording({ archive: await sample("wayland", true), decode });
    expect(a.roles.roles.get(7)).toMatchObject({ kind: "fragment", source: "dim" });
    const { scenario } = importOf(a);
    const sc = scenario.variants[0].scenes.find((x) => x.elements?.some((e) => e.hidden))!;
    const id = sc.elements!.find((e) => e.hidden)!.id;
    expect(sc.keys).toEqual([expect.objectContaining({ keys: "Enter", branches: [{ when: { visible: id },
      effects: [{ hide: id }, { goto: expect.any(String) }] }] })]);
    // The sample has no clicks: its first scene is a dead end, the layer adds no error of its own.
    expect(validateScenario(scenario, { mode: "stored" }).errors).toEqual([
      "Сцена «Сцена 001»: тупик — отсюда не попасть ни на финал, ни в «Провал»",
    ]);
  });
});
