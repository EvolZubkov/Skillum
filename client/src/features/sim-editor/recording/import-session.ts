/**
 * @module features/sim-editor/recording/import-session
 * @description The state of the import window and what its parts show, plan of the recording import, stage И2, task
 * Р14 (decision 3, cards 19.6, 19.7, 19.12). Pure: works on the analysis (`./analyse`) and the plan (`./plan`).
 *
 * - **Session.** The window keeps what the author did in it and nothing else: the names given to scenes and elements
 *   by row, and the selected row. The plan is computed from the analysis and the session on every change; the book of
 *   names lives as long as the window, so a number given stays (decision 16).
 * - **Rows.** A row of the list stands for a scene, an element (a fragment, a wheel series) or a frame that is no
 *   scene (a candidate, a skipped frame), in the order of the plan. The tree of the list, the visits and the change of
 *   roles are task Р15.
 * - **Edits.** Closing the window with edits asks first (card 19.12); the text names the edits by kind and count, a
 *   single one directly.
 */
import type { Analysis } from "./analyse";
import { NameBook, nameOrTemplate, titleHints } from "./names";
import { buildPlan, clock, type ImportPlan } from "./plan";
import type { FrameRole, SceneRef } from "./roles";
import type { RecFrame, Recording } from "./schema";
import type { Visit } from "./visits";

/** What the author did in the window. */
export interface ImportSession {
  /** The names the author gave, by row key. */
  own: ReadonlyMap<string, string>;
  /** The selected row. */
  selected: string;
}

/** A change of the session. */
export type SessionAction =
  | { type: "select"; row: string }
  | { type: "name"; row: string; name: string };

/** The role of a row, as its tag and the counts of the strip name it. */
export type RowRole = "scene" | "candidate" | "fragment" | "scroll" | "skip" | "existing" | "visit";

/** A row of the list. */
export interface RowView {
  key: string;
  role: RowRole;
  /** The first line: the name of the scene or of the element, «Кадр N» for a frame. */
  name: string;
  /** The second line: the files of the recording it is made of and their time. */
  files: string;
  /** The frame its miniature and the middle of the window show. */
  frame: number;
  /** The start and the final of the run. */
  start: boolean;
  final: boolean;
}

/** The tone of the tag of a role. */
export type RoleTone = "accent" | "warning" | "info" | "neutral";

/** The words of the roles: the select, the tag, the tone (cards 19.6, 19.19). */
export const ROLE_TEXT: Record<RowRole, { name: string; tag: string; tone: RoleTone }> = {
  scene: { name: "Новая сцена", tag: "Новая сцена", tone: "accent" },
  candidate: { name: "Кандидат на замену", tag: "Кандидат", tone: "warning" },
  fragment: { name: "Фрагмент на сцену", tag: "Фрагмент", tone: "info" },
  scroll: { name: "Прокрутка", tag: "Прокрутка", tone: "info" },
  skip: { name: "Пропустить", tag: "Пропустить", tone: "neutral" },
  existing: { name: "Сцена сценария", tag: "в сценарии", tone: "neutral" },
  visit: { name: "Новая сцена", tag: "Новая сцена", tone: "accent" },
};

/** The order of the counts of the strip (card 19.6). */
const COUNT_ORDER: readonly RowRole[] = ["scene", "candidate", "fragment", "scroll", "skip"];

/**
 * The session the window opens with: no edits, the first row selected.
 *
 * @param rows - The rows of the plan.
 * @returns The session.
 */
export function initialSession(rows: readonly string[]): ImportSession {
  return { own: new Map(), selected: rows[0] ?? "" };
}

/**
 * Apply a change to the session.
 *
 * @param s - The session.
 * @param a - The change.
 * @returns The new session.
 */
export function sessionReducer(s: ImportSession, a: SessionAction): ImportSession {
  if (a.type === "select") return s.selected === a.row ? s : { ...s, selected: a.row };
  const own = new Map(s.own);
  const name = a.name.trim();
  if (name) own.set(a.row, name);
  else own.delete(a.row);
  return { ...s, own };
}

/** The window state: the analysis, the book of names and the session. */
export interface ImportModel {
  analysis: Analysis;
  names: NameBook;
}

/**
 * The model of the window: the book of names is made once, so the numbers stay through every recomputation.
 *
 * @param analysis - The analysis.
 * @returns The model.
 */
export function importModel(analysis: Analysis): ImportModel {
  return { analysis, names: new NameBook() };
}

/**
 * The plan of the window for the session.
 *
 * @param m - The model.
 * @param s - The session.
 * @returns The plan.
 */
export function planOf(m: ImportModel, s: Pick<ImportSession, "own">): ImportPlan {
  const { rec, passage, roles, actions, dpr } = m.analysis;
  return buildPlan({ rec, passage, roles, actions, names: m.names, dpr, own: s.own });
}

/** The file of a frame without its folder: `frames/0001.png` — `0001.png`. */
export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The name of a template-named thing or the author's, by its row. */
function elementName(m: ImportModel, s: Pick<ImportSession, "own">, row: string): string {
  return nameOrTemplate(s.own.get(row), m.names.name("element", row));
}

/**
 * The rows of the list in the order of the plan.
 *
 * @param m - The model.
 * @param s - The session.
 * @param plan - The plan of the session.
 * @returns The rows.
 */
export function rowViews(m: ImportModel, s: Pick<ImportSession, "own">, plan: ImportPlan): RowView[] {
  const { rec, roles } = m.analysis;
  const frames = new Map(rec.frames.map((f) => [f.id, f]));
  const fileOf = (id: number) => fileName(frames.get(id)?.file ?? "");
  const timeOf = (id: number) => clock(frames.get(id)?.t ?? 0);
  const at = (id: number) => `${fileOf(id)} · ${timeOf(id)}`;
  const isStart = (ref: SceneRef) => plan.start !== null && sameRef(plan.start, ref);
  const isFinal = (ref: SceneRef) => plan.final !== null && sameRef(plan.final.scene, ref);
  const out: RowView[] = [];
  for (const key of plan.rows) {
    const [kind, id] = splitKey(key);
    if (kind === "scene") {
      const sc = roles.scenes[Number(id)];
      const ref: SceneRef = { kind: "new", index: sc.index };
      out.push({ key, role: "scene", name: plan.sceneName(ref), files: at(sc.image), frame: sc.image,
        start: isStart(ref), final: isFinal(ref) });
    } else if (kind === "element") {
      const frame = Number(id);
      out.push({ key, role: "fragment", name: elementName(m, s, key), files: at(frame), frame, start: false,
        final: false });
    } else if (kind === "series") {
      const sr = roles.series[Number(id)];
      const all = [sr.start, ...sr.frames];
      const first = all[0];
      const last = all[all.length - 1];
      const files = all.length > 2
        ? `${fileOf(first)}–${fileOf(last)}`
        : all.map(fileOf).join(", ");
      const time = first === last ? timeOf(first) : `${timeOf(first)}–${timeOf(last)}`;
      out.push({ key, role: "scroll", name: elementName(m, s, key), files: `${files} · ${time}`, frame: first,
        start: false, final: false });
    } else if (kind === "frame") {
      const frame = Number(id);
      const r = roles.roles.get(frame);
      out.push({ key, role: r?.kind === "skip" ? "skip" : "candidate", name: `Кадр ${frame}`, files: at(frame),
        frame, start: false, final: false });
    } else if (kind === "existing") {
      const ref: SceneRef = { kind: "existing", key: id };
      out.push({ key, role: "existing", name: plan.sceneName(ref), files: "", frame: 0, start: false,
        final: isFinal(ref) });
    } else if (kind === "visit") {
      const v = m.analysis.passage.visits[Number(id)];
      const sc = plan.scenes.find((x) => x.row === key);
      out.push({ key, role: "visit", name: sc?.name ?? key, files: `${fileOf(v.frame)} · ${clock(v.t)}`,
        frame: v.frame, start: false, final: sc ? isFinal(sc.ref) : false });
    }
  }
  return out;
}

/** The kind and the id of a row key: `scene:3` — `["scene", "3"]`. */
export function splitKey(key: string): [string, string] {
  const at = key.indexOf(":");
  return [key.slice(0, at), key.slice(at + 1)];
}

/** Whether two scene references name one scene. */
function sameRef(a: SceneRef, b: SceneRef): boolean {
  return a.kind === b.kind && (a.kind === "new" ? a.index === (b as typeof a).index : a.key === (b as typeof a).key);
}

/**
 * The counts of the strip: frames by role (card 19.6).
 *
 * @param roles - The roles of the frames.
 * @returns The counts in the order of the strip, the roles without frames left out.
 */
export function roleCounts(roles: ReadonlyMap<number, FrameRole>): { role: RowRole; count: number }[] {
  const by = new Map<RowRole, number>();
  const kind: Record<FrameRole["kind"], RowRole> = {
    scene: "scene", candidate: "candidate", fragment: "fragment", scroll: "scroll", skip: "skip",
  };
  for (const r of roles.values()) by.set(kind[r.kind], (by.get(kind[r.kind]) ?? 0) + 1);
  return COUNT_ORDER.filter((r) => by.get(r)).map((role) => ({ role, count: by.get(role)! }));
}

/** The words of how the recorder took a frame, when the pass does not say how the screen came. */
const TRIGGER_TEXT: Record<RecFrame["trigger"], string> = {
  start: "старт",
  settle: "экран успокоился",
  timer: "по таймеру",
  click: "клик",
  key: "клавиша",
  scroll: "прокрутка",
  hotkey: "клавиша рекордера",
};

/**
 * How the screen of a visit came, as the head of the properties says it: «старт», «клик», «клавиша», «прокрутка»,
 * «ввод текста», «экран сменился сам», «после паузы».
 *
 * @param rec - The description.
 * @param v - The visit.
 * @returns The words.
 */
export function causeText(rec: Recording, v: Visit): string {
  const c = v.cause;
  if (c.kind === "start") return "старт";
  if (c.kind === "time") return "экран сменился сам";
  if (c.kind === "pause") return "после паузы";
  if (c.kind === "action") {
    const e = rec.events[c.event];
    if (e.type === "click") return "клик";
    if (e.type === "key") return "клавиша";
    if (e.type === "wheel") return "прокрутка";
    if (e.type === "text") return "ввод текста";
  }
  const f = rec.frames.find((x) => x.id === v.frame);
  return f ? TRIGGER_TEXT[f.trigger] : "";
}

/** What the recorder recorded, as the head of the window names it: «окно «СЭД»», «область экрана», «весь экран». */
export function targetText(rec: Recording): string {
  if (rec.capture.target === "region") return "область экрана";
  if (rec.capture.target === "screen") return "весь экран";
  const titles = [...new Set(rec.frames.map((f) => f.title ?? "").filter(Boolean))];
  const common = commonTitle(titles.length ? titles : [rec.capture.title ?? ""]);
  return common ? `окно «${common}»` : "окно";
}

/** The part every title starts with up to a separator, or the one title as it is. */
function commonTitle(titles: readonly string[]): string {
  if (titles.length === 1) {
    const t = titles[0].trim();
    const cut = t.indexOf(" · ");
    return cut > 0 ? t.slice(0, cut) : t;
  }
  let head = titles[0];
  for (const t of titles) {
    let i = 0;
    while (i < head.length && i < t.length && head[i] === t[i]) i++;
    head = head.slice(0, i);
  }
  const sep = [" · ", " — ", " – ", " - ", " | ", ": "].reduce((m, s) => Math.max(m, head.lastIndexOf(s)), -1);
  return sep > 0 ? head.slice(0, sep).trim() : "";
}

/**
 * The line under the title of the window: «регистрация-входящего.skrec · Windows 11, окно «СЭД» · кадров 10 · 0:42 ·
 * рекордер 0.3.0» (cards 19.5, 19.6).
 *
 * @param file - The name of the file.
 * @param rec - The description.
 * @returns The line.
 */
export function windowDesc(file: string, rec: Recording): string {
  const end = Math.max(0, ...rec.frames.map((f) => f.t), ...rec.events.map((e) => e.t));
  return `${file} · ${rec.platform.os}, ${targetText(rec)} · кадров ${rec.frames.length} · ${clock(end)} · `
    + `рекордер ${rec.recorder}`;
}

/** The facts of the head of the properties of a row. */
export interface RowHead {
  /** «Кадр 1». */
  title: string;
  /** «0:00 · старт · 1920 × 1200». */
  meta: string;
  /** «Заголовок окна: «СЭД · Рабочий стол»», or null without one. */
  windowTitle: string | null;
}

/**
 * The head of the properties of a row: the frame, when it was taken, how the screen came, its size and its title.
 *
 * @param m - The model.
 * @param row - The row.
 * @returns The head.
 */
export function rowHead(m: ImportModel, row: RowView): RowHead {
  const { rec, passage } = m.analysis;
  const f = rec.frames.find((x) => x.id === row.frame);
  const v = passage.visits.find((x) => x.frame === row.frame && x.first);
  const parts = [clock(f?.t ?? 0)];
  if (v) parts.push(causeText(rec, v));
  if (f) parts.push(`${f.size.w} × ${f.size.h}`);
  return {
    title: `Кадр ${row.frame}`,
    meta: parts.filter(Boolean).join(" · "),
    windowTitle: f?.title ? `Заголовок окна: «${f.title}»` : null,
  };
}

/**
 * The hint of the name of every new scene from the title of the window that starts it, the common part of the titles
 * cut off (decision 16).
 *
 * @param m - The model.
 * @returns The hint by scene index, null without a title.
 */
export function sceneTitleHints(m: ImportModel): (string | null)[] {
  const { rec, roles } = m.analysis;
  const frames = new Map(rec.frames.map((f) => [f.id, f]));
  return titleHints(roles.scenes.map((s) => frames.get(s.first)?.title ?? null));
}

/** What the field «Название сцены» or «Название элемента» shows. */
export interface NameField {
  label: "Название сцены" | "Название элемента";
  value: string;
  /** The template name the row has without the author's. */
  template: string;
  /** The name the window title offers, or null. */
  hint: string | null;
  /** Whether the author named it. */
  own: boolean;
  /** The line under the field. */
  desc: string;
  /** «Такое название уже у сцены кадра 6», or null. */
  taken: string | null;
}

/**
 * The name field of a row, or null for a row whose name is not edited here (a candidate, a skipped frame, a scene of
 * the scenario).
 *
 * @param m - The model.
 * @param s - The session.
 * @param plan - The plan.
 * @param row - The row.
 * @returns The field.
 */
export function nameField(
  m: ImportModel,
  s: Pick<ImportSession, "own">,
  plan: ImportPlan,
  row: RowView,
): NameField | null {
  const own = s.own.get(row.key);
  if (row.role === "fragment" || row.role === "scroll") {
    const template = m.names.name("element", row.key);
    return {
      label: "Название элемента", value: own ?? template, template, hint: null, own: own !== undefined,
      desc: own !== undefined ? `Своё название · по шаблону — «${template}»` : "По шаблону «Элемент 00#»",
      taken: null,
    };
  }
  if (row.role !== "scene" && row.role !== "visit") return null;
  const [kind, id] = splitKey(row.key);
  const key = kind === "scene" ? String(m.analysis.roles.scenes[Number(id)].first) : row.key;
  const template = m.names.name("scene", key);
  const hint = kind === "scene" ? sceneTitleHints(m)[Number(id)] : null;
  const value = own ?? template;
  const desc = own !== undefined
    ? `Своё название · по шаблону — «${template}»`
    : hint
      ? `По шаблону «Сцена 00#» · заголовок окна — «${hint}»`
      : "По шаблону «Сцена 00#» · заголовка окна у кадра нет";
  const other = plan.scenes.find((x) => x.row !== row.key && x.name === value);
  const taken = other ? `Такое название уже у сцены кадра ${other.image}` : null;
  return { label: "Название сцены", value, template, hint, own: own !== undefined, desc, taken };
}

/**
 * What a row is in the scenario, under the field «Роль»: «Старт — первая сцена записи», «Финал — последняя новая
 * сцена записи», the scene a candidate or a fragment belongs to.
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param row - The row.
 * @returns The line, or null.
 */
export function roleDesc(m: ImportModel, plan: ImportPlan, row: RowView): string | null {
  if (row.start) return "Старт — первая сцена записи";
  if (row.final) return "Финал — последняя новая сцена записи";
  const r = m.analysis.roles.roles.get(row.frame);
  if (row.role === "candidate" && r?.kind === "candidate") {
    return `Кандидат на изображение сцены «${plan.sceneName(r.scene)}»`;
  }
  if (row.role === "fragment" && r?.kind === "fragment") return `Ляжет поверх сцены «${plan.sceneName(r.scene)}»`;
  if (row.role === "skip") return "Кадр в сценарий не идёт";
  return null;
}

/** The edits of the session, by kind. */
export interface SessionEdits {
  /** Names of scenes and of elements the author gave: the row and the name. */
  sceneNames: { row: string; name: string }[];
  elementNames: { row: string; name: string }[];
}

/**
 * The edits of the session (card 19.12): what closing the window would lose.
 *
 * @param s - The session.
 * @returns The edits by kind.
 */
export function sessionEdits(s: Pick<ImportSession, "own">): SessionEdits {
  const sceneNames: SessionEdits["sceneNames"] = [];
  const elementNames: SessionEdits["elementNames"] = [];
  for (const [row, name] of s.own) {
    const [kind] = splitKey(row);
    (kind === "element" || kind === "series" ? elementNames : sceneNames).push({ row, name });
  }
  return { sceneNames, elementNames };
}

/** Whether the session has edits. */
export const hasEdits = (e: SessionEdits) => e.sceneNames.length + e.elementNames.length > 0;

/**
 * The text of the question before closing (card 19.12): one edit named directly — «название сцены «Карточка
 * входящего документа»», several by kind and count — «названия сцен 2, названия элементов 1».
 *
 * @param e - The edits.
 * @returns «Правки в окне пропадут: …».
 */
export function closeText(e: SessionEdits): string {
  const total = e.sceneNames.length + e.elementNames.length;
  if (total === 1) {
    const one = e.sceneNames[0]
      ? `название сцены «${e.sceneNames[0].name}»`
      : `название элемента «${e.elementNames[0].name}»`;
    return `Правки в окне пропадут: ${one}.`;
  }
  // Several edits are counted as the summary counts: «названия сцен 2», the word of many whatever the count.
  const parts: string[] = [];
  if (e.sceneNames.length) parts.push(`названия сцен ${e.sceneNames.length}`);
  if (e.elementNames.length) parts.push(`названия элементов ${e.elementNames.length}`);
  return `Правки в окне пропадут: ${parts.join(", ")}.`;
}
