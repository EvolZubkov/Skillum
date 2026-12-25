/**
 * @module features/sim-editor/recording/__tests__/import-focus-run
 * @description Plan of the recording import, stage И5, task Р31 «Приёмка И5»: right after the import of `tab` — a form
 * filled from the keyboard — the checks find no error, and a run of the draft done from the keyboard only repeats the
 * recorded pass: the focus goes from field to field by Tab in the order the import found, every field takes its text,
 * Enter ends on the final with «успех».
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { createRun } from "@shared/sim/engine";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { analyseRecording } from "../analyse";
import { openRecording } from "../archive";
import { applyImport, type StoredFrame } from "../import-apply";
import { firstRow, initialSession, planOf, type ImportModel } from "../import-session";
import { newScenarioDevices } from "../import-target";
import { framesToUpload } from "../import-upload";
import { NameBook } from "../names";
import { decodePng } from "./png";

/** The `tab` sample imported into a new scenario, every frame of the plan stored. */
async function importTab(): Promise<Scenario> {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "tab.skrec"))));
  if (!o.ok) throw new Error("tab");
  const a = await analyseRecording({ archive: o.archive, decode: async (b) => decodePng(b) });
  const s0 = emptyScenario({ title: "Приёмка", task: "Задание" });
  const model: ImportModel = { analysis: a, names: new NameBook(), devices: newScenarioDevices(s0) };
  const session = initialSession(firstRow(model));
  const plan = planOf(model, session);
  const order = a.passage.visits.filter((v) => v.first).map((v) => v.frame);
  const stored = new Map<number, StoredFrame>(framesToUpload(plan, order).map((f) => {
    const size = a.rec.frames.find((x) => x.id === f)!.size;
    return [f, { file: `/api/media/f${f}`, w: size.w, h: size.h }];
  }));
  return applyImport(s0, { model, session, plan, stored }).scenario;
}

describe("приёмка И5", () => {
  it("tab: ошибок проверок нет, прогон с клавиатуры идёт по найденному порядку и кончается успехом", async () => {
    const scenario = await importTab();
    expect(validateScenario(scenario, { mode: "stored" }).errors).toEqual([]);
    let now = 1000;
    const run = createRun(scenario, { now: () => now });
    const form = run.scene();
    expect(form.focus?.order).toEqual(["field:field-1", "field:field-2", "field:field-3"]);
    // The participant clicked into the first field; then only the keyboard.
    run.focusField("field-1");
    const walked: (string | null)[] = [run.focused()];
    for (const text of ["ivan", "petr", "otdel"]) {
      now += 500;
      const at = run.focused()!.slice("field:".length);
      run.commitField(at, text);
      run.key("Tab");
      walked.push(run.focused());
    }
    // Past the last field the walk comes round: the button the recording reached is no place of the scene.
    expect(walked).toEqual(["field:field-1", "field:field-2", "field:field-3", "field:field-1"]);
    expect(run.scene().id).toBe(form.id);
    now += 500;
    run.key("Enter");
    expect(run.done()).toBe(true);
    expect(run.result().outcome).toBe("success");
  });
});
