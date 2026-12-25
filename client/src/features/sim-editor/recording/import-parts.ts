/**
 * @module features/sim-editor/recording/import-parts
 * @description The device and the scenario in the import window, plan of the recording import, stage И2, task Р17
 * (decision 6; cards 19.42, 19.44–19.46): pure, on the model and the plan.
 *
 * - **Parts in the list.** The rows are grouped under their parts when there are several, or when the frames of the
 *   only one fit no device of the scenario: «Кадры 1–6 · 1920 × 1080» with «устройство?», «Часть 2 · 1280 × 900» with
 *   «вписать».
 * - **«Куда лягут кадры».** For the selected part: a device of the same screen, a new device, fit into a device of
 *   another screen, skip the part (of several); what each gives.
 * - **Banners.** A recording without mouse and keyboard (Wayland), the frames fit no device, the target changed to a
 *   window of another size, the frames went to scenes of the scenario.
 * - **Scale** of a recording the recorder could not tell the scale of: 100 % to 200 %.
 * - **«Этап новых сцен»** on an import into a scenario.
 */
import type { ImportModel } from "./import-session";
import { defaultStage, deviceFor } from "./import-target";
import { screenOf, type ImportPlan, type PartChoice, type PlannedPart } from "./plan";
import type { Part } from "./visits";

/** The scales a Wayland recording offers (card 19.45). */
export const SCALES: readonly number[] = [1, 1.25, 1.5, 1.75, 2];

/** «125 %». */
export const percent = (dpr: number) => `${Math.round(dpr * 100)} %`;

/** The frames of a part: the first visits within it, by frame id. */
export function partFrames(m: ImportModel, part: Part): number[] {
  const out: number[] = [];
  for (const v of m.analysis.passage.visits) {
    if (v.part === part.index && v.first) out.push(v.frame);
  }
  return out;
}

/** «1–6», «5–6», «4». */
function span(frames: readonly number[]): string {
  if (!frames.length) return "";
  const a = Math.min(...frames);
  const b = Math.max(...frames);
  return a === b ? String(a) : `${a}–${b}`;
}

/**
 * Whether the list groups its rows under the parts: several parts, or one whose frames fit no device of the scenario
 * — it stays shown after the author chose for it.
 */
export function showParts(plan: ImportPlan): boolean {
  if (plan.parts.length > 1) return true;
  const p = plan.parts[0];
  return !!p && plan.into === "scenario" && (p.own || p.choice.kind === "new");
}

/** A part as the list shows it. */
export interface PartNode {
  index: number;
  title: string;
  meta: string;
  /** The top rows of the list in it, by stable key. */
  rows: string[];
}

/** The devices of the scenario: of the one imported into, or of a new one. */
const modelDevices = (m: ImportModel) => m.target?.scenario.devices ?? m.devices ?? [];

/** The name of a device of the plan or the scenario by key. */
function deviceName(m: ImportModel, plan: ImportPlan, key: string): string {
  return plan.devices.find((d) => d.key === key)?.name ?? modelDevices(m).find((d) => d.id === key)?.name ?? key;
}

/** The size of a device of the plan or the scenario by key. */
function deviceScreen(m: ImportModel, plan: ImportPlan, key: string): { w: number; h: number } | null {
  return plan.devices.find((d) => d.key === key)?.screen ?? modelDevices(m).find((d) => d.id === key)?.scene ?? null;
}

/**
 * The meta of a part in the list: the device, «устройство?», «вписать», «пропущена».
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param p - The part.
 * @returns The meta.
 */
export function partMeta(m: ImportModel, plan: ImportPlan, p: PlannedPart): string {
  const c = p.choice;
  if (c.kind === "skip") return "пропущена";
  if (c.kind === "fit") return "вписать";
  if (c.kind === "device") return deviceName(m, plan, c.device);
  return plan.into === "scenario" && !p.own ? "устройство?" : "новое устройство";
}

/**
 * The parts of the list with the top rows in each (cards 19.44, 19.46).
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param tops - The top rows of the list with the visit each starts at.
 * @returns The parts.
 */
export function partNodes(
  m: ImportModel,
  plan: ImportPlan,
  tops: readonly { key: string; visit: number }[],
): PartNode[] {
  const parts = m.analysis.passage.parts;
  const many = parts.length > 1;
  return plan.parts.map((pp) => {
    const part = parts[pp.index];
    const size = `${part.size.w} × ${part.size.h}`;
    return {
      index: pp.index,
      title: many ? `Часть ${pp.index + 1} · ${size}` : `Кадры ${span(partFrames(m, part))} · ${size}`,
      meta: partMeta(m, plan, pp),
      rows: tops.filter((t) => m.analysis.passage.visits[t.visit]?.part === pp.index).map((t) => t.key),
    };
  });
}

/** The head of the properties of a part. */
export interface PartHead {
  path: string;
  title: string;
  meta: string;
}

/**
 * The head of a part (cards 19.44, 19.46).
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param index - The part.
 * @returns The head.
 */
export function partHead(m: ImportModel, plan: ImportPlan, index: number): PartHead {
  const { passage, dpr } = m.analysis;
  const part = passage.parts[index];
  const frames = span(partFrames(m, part));
  const screen = screenOf(part.size, dpr);
  const bits = [`${part.size.w} × ${part.size.h}`];
  if (dpr !== 1) bits.push(`экран ${screen.w} × ${screen.h} при ${percent(dpr)}`);
  const c = plan.parts.find((p) => p.index === index)?.choice;
  if (c?.kind === "fit") {
    const to = deviceScreen(m, plan, c.device);
    if (to) bits.push(`вписан в сцену ${to.w} × ${to.h} ${c.how === "pad" ? "с полями" : "с обрезкой"}`);
  }
  return {
    path: "Запись › Часть",
    title: passage.parts.length > 1 ? `Часть ${index + 1} · кадры ${frames}` : `Кадры ${frames}`,
    meta: bits.join(" · "),
  };
}

/** An option of «Куда лягут кадры». */
export interface PartOption {
  /** `device:<key>`, `new`, `fit:<key>`, `skip`. */
  value: string;
  label: string;
  desc: string;
}

/** The choice of a part by the value of its option. */
export function choiceOfOption(value: string, how: "pad" | "crop", name?: string): PartChoice {
  if (value === "skip") return { kind: "skip" };
  if (value === "new") return { kind: "new", ...(name ? { name } : {}) };
  if (value.startsWith("device:")) return { kind: "device", device: value.slice(7) };
  return { kind: "fit", device: value.slice(4), how };
}

/** The value of the option of a choice. */
export function optionOfChoice(c: PartChoice): string {
  if (c.kind === "skip") return "skip";
  if (c.kind === "new") return "new";
  return c.kind === "device" ? `device:${c.device}` : `fit:${c.device}`;
}

/**
 * The options of «Куда лягут кадры» of a part (cards 19.44, 19.46).
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param index - The part.
 * @returns The options.
 */
export function partOptions(m: ImportModel, plan: ImportPlan, index: number): PartOption[] {
  const { passage, dpr, rec } = m.analysis;
  const part = passage.parts[index];
  const screen = screenOf(part.size, dpr);
  const frames = partFrames(m, part);
  const prev = index > 0 ? passage.visits[part.firstVisit - 1] : undefined;
  const first = passage.visits[part.firstVisit];
  const same = (a: { w: number; h: number }) => Math.abs(a.w - screen.w) <= 1 && Math.abs(a.h - screen.h) <= 1;
  // The devices to go into: those of the scenario and the new ones of the other parts.
  const devices = [
    ...modelDevices(m).map((d) => ({ key: d.id, name: d.name, screen: d.scene })),
    ...plan.devices.filter((d) => d.existing === null && d.key !== `new:${index}`)
      .map((d) => ({ key: d.key, name: d.name, screen: d.screen })),
  ];
  const out: PartOption[] = [];
  const cause = first?.cause.kind === "action" ? rec.events[first.cause.event] : undefined;
  const who = cause?.type === "click" ? "клик" : cause?.type === "key" ? "клавиша" : "действие";
  const fitDesc = (d: { key: string; screen: { w: number; h: number } }) => {
    if (prev && first && partDeviceKey(plan, index - 1) === d.key) {
      return `Переход с кадра ${prev.frame} на кадр ${first.frame} сохранится`;
    }
    return d.screen.w < screen.w && d.screen.h < screen.h
      ? "Кадр уменьшится; заготовки зон пересчитаются"
      : "Как скриншот другого размера: с полями или с обрезкой";
  };
  const fitting = devices.filter((d) => !same(d.screen));
  const sameScreen = devices.filter((d) => same(d.screen));
  // A later part: fitting into the device of the earlier one keeps the transition, so it goes first.
  const lead = index > 0 ? fitting.filter((d) => d.key === partDeviceKey(plan, index - 1)) : [];
  for (const d of sameScreen) {
    out.push({ value: `device:${d.key}`, label: `В «${d.name}» · ${d.screen.w} × ${d.screen.h}`,
      desc: `Сцена ${d.screen.w} × ${d.screen.h} — кадры встанут как есть` });
  }
  for (const d of lead) {
    out.push({
      value: `fit:${d.key}`, label: `Вписать в «${d.name}» · ${d.screen.w} × ${d.screen.h}`, desc: fitDesc(d),
    });
  }
  const own = plan.parts.find((p) => p.index === index);
  const name = own?.choice.kind === "new" && own.choice.name ? own.choice.name : `Экран ${screen.w} × ${screen.h}`;
  out.push({
    value: "new",
    label: `Новое устройство «${name}»`,
    desc: index > 0 && prev
      ? `Сцены части — у нового устройства; ${who} на кадре ${prev.frame} перехода не даст и попадёт в отчёт`
      : `Масштаб ${percent(dpr)}, сцена ${part.size.w} × ${part.size.h} — кадры встанут как есть. Его сцены — только `
        + "из этой записи",
  });
  for (const d of fitting.filter((x) => !lead.includes(x))) {
    out.push({
      value: `fit:${d.key}`, label: `Вписать в «${d.name}» · ${d.screen.w} × ${d.screen.h}`, desc: fitDesc(d),
    });
  }
  if (passage.parts.length > 1) {
    out.push({ value: "skip", label: "Пропустить часть", desc: `Кадры ${span(frames)} сцен не дадут` });
  }
  return out;
}

/** The device key a part goes into in the plan, or null when skipped. */
export function partDeviceKey(plan: ImportPlan, index: number): string | null {
  return plan.devices.find((d) => d.parts.includes(index))?.key ?? null;
}

/** A banner over the list of the import window. */
export interface ImportBanner {
  tone: "info" | "warning";
  title: string | null;
  desc: string;
}

/** «двух», «трёх», «четырёх», else the number. */
const partsWord = (n: number) => (["двух", "трёх", "четырёх"][n - 2] ?? String(n));

/** ««А», «Б» и «В»». */
function quoted(names: readonly string[]): string {
  const q = names.map((n) => `«${n}»`);
  return q.length < 2 ? q.join("") : `${q.slice(0, -1).join(", ")} и ${q[q.length - 1]}`;
}

/** «1–3», «1, 4, 6». */
function frameList(frames: readonly number[]): string {
  const s = [...frames].sort((a, b) => a - b);
  const consecutive = s.every((f, i) => i === 0 || f === s[i - 1] + 1);
  return consecutive && s.length > 2 ? `${s[0]}–${s[s.length - 1]}` : s.join(", ");
}

/**
 * The banners of the window (cards 19.42, 19.44–19.46).
 *
 * @param m - The model.
 * @param plan - The plan.
 * @returns The banners, top down.
 */
export function importBanners(m: ImportModel, plan: ImportPlan): ImportBanner[] {
  const { rec, passage, roles } = m.analysis;
  const out: ImportBanner[] = [];
  if (rec.capture.mode === "reduced") {
    const session = rec.platform.session ? rec.platform.session[0].toUpperCase() + rec.platform.session.slice(1) : "";
    out.push({ tone: "warning", title: "Запись без мыши и клавиатуры: кликов и клавиш в ней нет",
      desc: `${rec.platform.os}${session ? `, сеанс ${session}` : ""} — рекордер снимал только кадры. Переходы между `
        + "сценами поставьте сами" });
  }
  const target = m.target;
  if (target) {
    const lost = plan.parts.filter((p) => p.choice.kind === "new" && !p.own);
    if (lost.length) {
      const sizes = [...new Set(lost.map((p) => {
        const s = passage.parts[p.index].size;
        return `${s.w} × ${s.h}`;
      }))];
      out.push({ tone: "warning",
        title: `Кадры ${sizes.join(", ")} не подходят ни к одному устройству сценария`,
        desc: target.scenario.devices.map((d, i) => `${i ? "" : "Сцена "}«${d.name}» — ${d.scene.w} × ${d.scene.h}`)
          .join(", ") });
    }
  }
  if (passage.parts.length > 1) {
    const changes = passage.parts.slice(1).filter((p) => p.target).map((p) => {
      const prev = passage.parts[p.index - 1];
      const frame = passage.visits[p.firstVisit]?.frame;
      return `на кадре ${frame} сменилась цель — окно ${p.size.w} × ${p.size.h} вместо ${prev.size.w} × ${prev.size.h}`;
    });
    out.push({ tone: "info", title: null,
      desc: `Запись из ${partsWord(passage.parts.length)} частей${changes.length ? `: ${changes.join("; ")}` : ""}` });
  }
  if (target) {
    const frames: number[] = [];
    const names: string[] = [];
    for (const [frame, r] of roles.roles) {
      if (r.kind !== "candidate" || r.scene.kind !== "existing") continue;
      frames.push(frame);
      const name = plan.sceneName(r.scene);
      if (!names.includes(name)) names.push(name);
    }
    if (frames.length) {
      out.push({ tone: "info",
        title: `Запись идёт по сценам сценария: ${frames.length > 1 ? "кадры" : "кадр"} ${frameList(frames)} — его `
          + quoted(names),
        desc: "Кадры стали кандидатами этих сцен, их изображения не меняются. Старт, финал и цель сценария остаются "
          + "прежними" });
    }
  }
  return out;
}

/** The scale line of the strip for a recording the recorder could not tell the scale of (card 19.45), or null. */
export function scaleLine(m: ImportModel, plan: ImportPlan): { screen: string; device: string; fits: boolean } | null {
  if (m.analysis.rec.capture.dpr !== null) return null;
  const d = plan.devices[0];
  if (!d) return null;
  return { screen: `экран ${d.screen.w} × ${d.screen.h}`, device: d.name, fits: d.existing !== null };
}

/**
 * The field «Этап новых сцен» on an import into a scenario (card 19.42), or null.
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param stage - The author's stage, or null.
 * @returns The value, the options and the line under it.
 */
export function stageField(
  m: ImportModel,
  plan: ImportPlan,
  stage: string | null,
): { value: string; options: { value: string; label: string }[]; desc: string } | null {
  const target = m.target;
  if (!target || !target.stages.length) return null;
  const first = m.analysis.passage.parts[0];
  const device = first ? deviceFor(target, screenOf(first.size, m.analysis.dpr)) : null;
  const value = stage && target.stages.some((s) => s.id === stage) ? stage : defaultStage(target, device);
  return {
    value: value ?? target.stages[0].id,
    options: target.stages.map((s) => ({ value: s.id, label: s.title })),
    desc: plan.scenes.length
      ? "Новые сцены встанут в конец этапа в порядке записи"
      : "Новых сцен в разборе нет. Кадр, которому дадут роль «Новая сцена», встанет в конец этапа, новые сцены — "
        + "в порядке записи",
  };
}
