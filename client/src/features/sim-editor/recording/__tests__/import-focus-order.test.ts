/**
 * @module features/sim-editor/recording/__tests__/import-focus-order.test
 * @description Task Р30 of the recording import: the Tab order of a scene in one edit (cards 19.9, 19.61). The walk of
 * the presses becomes the order of the plan, the summary and the report name the found presses, the line of a press
 * says where the focus went or why that is not known, and the import writes `focus.order`: the found chain, then the
 * other places of the scene in their order so far.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario } from "@shared/sim/validate";
import { analyseRecording, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { applyImport, type StoredFrame } from "../import-apply";
import { eventLines } from "../import-rows";
import { firstRow, initialSession, planOf, type ImportModel } from "../import-session";
import { newScenarioDevices } from "../import-target";
import { framesToUpload } from "../import-upload";
import { NameBook } from "../names";
import { reportLines, summaryLines, type ImportPlan } from "../plan";
import { decodePng } from "./png";

/** The `tab` sample analysed, its model and plan for a new scenario. */
async function tabImport() {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "tab.skrec"))));
  if (!o.ok) throw new Error("tab");
  const a: Analysis = await analyseRecording({ archive: o.archive, decode: async (b) => decodePng(b) });
  const s0 = emptyScenario({ title: "Приёмка", task: "Задание" });
  const model: ImportModel = { analysis: a, names: new NameBook(), devices: newScenarioDevices(s0) };
  const session = initialSession(firstRow(model));
  const plan = planOf(model, session);
  return { a, s0, model, session, plan };
}

const scene = { kind: "new", index: 0 } as const;
const field = (index: number) => ({ kind: "field", index }) as const;

describe("порядок обхода одной правкой", () => {
  it("план: найденная цепочка сцены, нажатий 3, найдено 2", async () => {
    const { plan } = await tabImport();
    expect(plan.focus).toEqual([{ scene, order: [field(0), field(1), field(2)], presses: 3, found: 2 }]);
  });

  it("сводка и отчёт называют найденные нажатия (19.61)", async () => {
    const { a, plan } = await tabImport();
    expect(summaryLines(plan, "tab")[0]).toBe(
      "Будет создано: сцен 2, зон 0, полей 3, слоёв 0, сочетаний 1 · порядок обхода «Сцены 001» по Tab: найдены 2 "
        + "нажатия из 3 — проверьте его после импорта · кадры лягут в папку галереи „tab“",
    );
    const report = reportLines({ rec: a.rec, passage: a.passage, roles: a.roles, actions: a.actions, plan });
    expect(report).toEqual([
      "Tab × 3 на «Сцене 001»: порядок обхода найден по 2 нажатиям из 3, остальные места сцены стоят за найденными "
        + "— проверьте «Порядок обхода»",
    ]);
  });

  it("все нажатия найдены — строки отчёта нет; ни одного — порядок по умолчанию (19.9, 19.61)", async () => {
    const { a, plan } = await tabImport();
    const input = (focus: ImportPlan["focus"]) => ({ rec: a.rec, passage: a.passage, roles: a.roles,
      actions: a.actions, plan: { ...plan, focus } });
    const all = [{ scene, order: [field(0), field(1)], presses: 2, found: 2 }];
    expect(summaryLines({ ...plan, focus: all }, "tab")[0]).toContain("порядок обхода «Сцены 001» по Tab: найдены 2 "
      + "нажатия из 2 · кадры");
    expect(reportLines(input(all))).toEqual([]);
    const none = [{ scene, order: [], presses: 3, found: 0 }];
    expect(summaryLines({ ...plan, focus: none }, "tab")[0]).toContain("по Tab: найдено 0 нажатий из 3 · кадры");
    expect(reportLines(input(none))).toEqual([
      "Tab × 3 на «Сцене 001»: порядок обхода не найден, сцена обходится в порядке по умолчанию",
    ]);
  });

  it("строка нажатия: куда ушёл фокус или почему не известно", async () => {
    const { a, model, plan } = await tabImport();
    const lines = a.passage.visits.flatMap((v) => eventLines(model, plan, v)).filter((l) => l.what.startsWith(
      "Клавиша Tab"));
    const tail = "экран не сменился, сдвинулась только рамка фокуса: сочетания и вехи нет · ";
    expect(lines.map((l) => l.becomes)).toEqual([
      `${tail}порядок обхода: «Поле 1» → «Поле 2»`,
      `${tail}порядок обхода: «Поле 2» → «Поле 3»`,
      `${tail}шаг порядка обхода не найден: рамка ушла на место, где не кликали и не вводили, его нет среди мест сцены`,
    ]);
  });

  it("импорт пишет порядок обхода сцены, проверки без ошибок", async () => {
    const { a, s0, model, session, plan } = await tabImport();
    const order = a.passage.visits.filter((v) => v.first).map((v) => v.frame);
    const stored = new Map<number, StoredFrame>(framesToUpload(plan, order).map((f) => {
      const size = a.rec.frames.find((x) => x.id === f)!.size;
      return [f, { file: `/api/media/f${f}`, w: size.w, h: size.h }];
    }));
    const { scenario } = applyImport(s0, { model, session, plan, stored });
    const sc = scenario.variants[0].scenes.find((x) => x.title === "Сцена 001")!;
    const ids = (sc.fields ?? []).map((p) => `field:${p.field}`);
    expect(ids).toHaveLength(3);
    expect(sc.focus?.order).toEqual(ids);
    expect(validateScenario(scenario, { mode: "stored" }).errors).toEqual([]);
  });
});
