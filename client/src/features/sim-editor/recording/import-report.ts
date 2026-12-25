/**
 * @module features/sim-editor/recording/import-report
 * @description The report of an import over the canvas, plan of the recording import, stage И2, task Р19 (decision 19;
 * cards 19.49, 19.53, 19.54): what was made, in the title, and the facts to read once, a line each — the frames
 * compressed with losses or not uploaded, the candidates not used, the zones whose clicks led to different scenes, the
 * steps of the pass left out of the route, the wheel series that made no panorama (stage И4, card 19.38), then the
 * lines of the analysis ({@link reportLines}). The report is not
 * stored: × closes it for good.
 */
import type { Scenario } from "@shared/sim/contract";
import type { ApplyResult } from "./import-apply";
import type { ImportModel } from "./import-session";
import { quietFrame } from "./import-rows";
import { seriesProblems, seriesStitches } from "./import-scroll";
import { uploadName, weight, type UploadState } from "./import-upload";
import { plural, reportLines, type ImportPlan } from "./plan";

/** A line of the report: the fact and, under it, what became of it. */
export interface ReportLine {
  text: string;
  detail?: string;
}

/** The report of an import. */
export interface ImportReport {
  title: string;
  lines: ReportLine[];
}

/** What {@link importReport} reads. */
export interface ImportReportInput {
  model: ImportModel;
  plan: ImportPlan;
  upload: Pick<UploadState, "compression" | "refused" | "names">;
  result: ApplyResult;
}

/** «Кадр 6», «Кадры 9 и 10», «Кадры 1, 2 и 3». */
function framesText(frames: readonly number[]): string {
  if (frames.length === 1) return `Кадр ${frames[0]}`;
  return `Кадры ${frames.slice(0, -1).join(", ")} и ${frames[frames.length - 1]}`;
}

/** «маршрут «Записанный проход» из 8 вех». */
function routeText(r: { title: string }, n: number): string {
  return `маршрут «${r.title}» из ${n} ${plural(n, ["вехи", "вех", "вех"])}`;
}

/**
 * The report of an import.
 *
 * @param input - The model, the plan, the upload and what the import made.
 * @returns The title and the lines.
 */
export function importReport(input: ImportReportInput): ImportReport {
  const { model, plan, upload, result } = input;
  const c = result.counts;
  const s: Scenario = result.scenario;
  const route = result.route ? routeText(result.route, c.milestones) : null;
  const lines: ReportLine[] = [];
  let title: string;
  const made = `сцен ${c.scenes}, зон ${c.zones}`;
  // The panoramas of the wheel series, when the import made any (task Р27).
  const scrolls = c.scrolls ? `, прокручиваемых элементов ${c.scrolls}` : "";
  if (plan.into === "new") {
    const parts = [`${made}, полей ${c.fields}, слоёв ${c.layers}, сочетаний ${c.keys}${scrolls}`];
    const v = s.variants.find((x) => x.id === result.device);
    const finals = plan.final && plan.operation;
    if (v?.start) parts.push(finals ? "старт и финал" : "старт");
    if (finals) parts.push("цель");
    if (route) parts.push(route);
    title = `Черновик собран: ${parts.join(", ")}`;
  } else if (c.devices > 0) {
    const v = s.variants.find((x) => x.id === result.device);
    title = `Черновик собран на новом устройстве «${v?.title ?? result.device}»: ${made}, слоёв ${c.layers}${scrolls}`
      + (route ? ` · ${route}` : "");
    const start = v?.scenes.find((x) => x.id === v.start);
    lines.push({ text: "Старт, финал и цель сценария — прежние",
      detail: start ? `у устройства своя стартовая сцена «${start.title ?? start.id}»` : undefined });
  } else {
    title = `Запись добавлена в сценарий: ${made}, слоёв ${c.layers}${scrolls}${route ? ` · ${route}` : ""} · `
      + "старт, финал и цель прежние";
  }

  for (const [frame, z] of [...upload.compression].sort((a, b) => a[0] - b[0])) {
    if (z.kind !== "lossy") continue;
    const lossless = z.lossless !== null ? " и в WebP без потерь" : "";
    lines.push({ text: `${uploadName(upload, frame)} сжат с потерями`,
      detail: `PNG ${weight(z.png)} тяжелее 2 МБ${lossless} · загружен WebP качества ${Math.round(z.quality * 100)}, `
        + weight(z.size) });
  }
  for (const [frame, why] of [...upload.refused].sort((a, b) => a[0] - b[0])) {
    // A tile not stored leaves its panorama without an element (task Р27).
    const what = upload.names?.has(frame) ? "панорама не создана" : "его сцены не созданы";
    lines.push({ text: `${uploadName(upload, frame)} не загружен`, detail: `${why} · ${what}` });
  }
  const used = new Set(plan.scenes.map((x) => x.image));
  const candidates = [...model.analysis.roles.roles]
    .filter(([f, r]) => r.kind === "candidate" && !used.has(f) && !quietFrame(model, f)).map(([f]) => f)
    .sort((a, b) => a - b);
  if (candidates.length) {
    const one = candidates.length === 1;
    // Into the scenario (card 19.53) a candidate stands for a scene of the scenario, whose image stays.
    const existing = plan.into !== "new" && c.devices === 0;
    const what = existing ? (one ? "кандидат сцены" : "кандидаты сцен")
      : `${one ? "кандидат" : "кандидаты"} на замену`;
    const detail = [`в сценах не ${one ? "использован" : "использованы"}`];
    if (existing) detail.push("изображения прежние");
    if (existing && result.folder === null) detail.push("в галерею кадры не легли");
    lines.push({ text: `${framesText(candidates)} — ${what}`, detail: detail.join(", ") });
  }
  // The frames of an element other than its image (card 19.60): the element took one of them.
  const ofElements = model.analysis.roles.elements.flatMap((e) => e.frames.filter((f) => f !== e.image))
    .sort((a, b) => a - b);
  if (ofElements.length) {
    const one = ofElements.length === 1;
    lines.push({ text: `${framesText(ofElements)} — ${one ? "кандидат" : "кандидаты"} элементов`,
      detail: `в элементах не ${one ? "использован" : "использованы"}` });
  }
  for (const m of result.mixed) {
    const v = s.variants.find((x) => x.id === m.device);
    const zone = v?.scenes.find((x) => x.id === m.scene)?.zones?.find((z) => z.id === m.zone);
    const to = v?.scenes.find((x) => x.id === m.to);
    lines.push({ text: `«${zone?.title ?? m.zone}»: клики вели на разные сцены`,
      detail: `одна зона, реакция — как у последнего клика: переход на «${to?.title ?? m.to}»` });
  }
  // The same pass imported again: its route is there already (card 19.53).
  if (result.routeTwin) {
    lines.push({ text: `Маршрут не создан: такой же уже есть — «${result.routeTwin.title}»`,
      detail: "те же вехи и стрелки, второй такой маршрут проверки назвали бы ошибкой" });
  }
  if (result.routeCut > 0 && result.route) {
    const n = result.routeCut;
    lines.push({ text: `Маршрут «${result.route.title}»: ${n} ${plural(n, ["шаг", "шага", "шагов"])} прохода не вехи`,
      detail: "проход ушёл с пути сценария и вернулся" });
  }
  // A series with a gap or nothing moving in its area: its frames go to the report, not into a panorama (card 19.38).
  const problems = seriesProblems(model);
  model.analysis.roles.series.filter((x) => !seriesStitches(x)).forEach((x, i) => {
    const n = x.frames.length;
    lines.push({ text: problems[i], detail: `${n > 1 ? "кадры" : "кадр"} ${x.frames.join(", ")} в сценарий не `
      + `${n > 1 ? "вошли" : "вошёл"}, прокручиваемого элемента нет` });
  });
  const { rec, passage, roles, actions } = model.analysis;
  for (const text of reportLines({ rec, passage, roles, actions, plan })) lines.push({ text });
  return { title, lines };
}
