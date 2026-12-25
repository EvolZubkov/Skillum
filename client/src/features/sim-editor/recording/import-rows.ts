/**
 * @module features/sim-editor/recording/import-rows
 * @description What the parts of the import window show, plan of the recording import, stage И2, tasks Р14 and Р15
 * (decisions 3, 4, 16; cards 19.6, 19.8, 19.19–19.23, 19.26, 19.31, 19.35, 19.40, 19.41). Pure: works on the model and
 * the session of the window (`./import-session`) and on the plan (`./plan`).
 *
 * - **Tree of the list.** A scene row stands at the first visit of the scene and shows the frame used in it; under it
 *   hang its elements (a fragment over it, a wheel series begun on it) and its candidates — the other frames of the
 *   scene, «Кадр N» with the tag «Кандидат». A return is no row: the row of its scene or element carries «посещений N».
 * - **«Посещения».** Every visit of the scene of the row, or of its element, in the order of the pass: time, «сцена»,
 *   «возврат» or «кандидат · кадр N», what was done; the selected visit opens its events and what each becomes.
 * - **Scene block.** Which frame gives the image of the scene and what tells the selected frame from it; «Использовать
 *   в сцене» and «Вырезать элемент» at a candidate.
 * - **Roles.** The options of the role select with what each gives, and why one is unavailable; the scenes a candidate
 *   or a fragment can belong to.
 */
import { BUTTON, type Outcome } from "./actions";
import { difference, type Difference, type Rect } from "./compare";
import type { ImportModel, ImportSession } from "./import-session";
import { blocksOf, frameRow, nameOfKey } from "./import-session";
import { nameOrTemplate, titleHints } from "./names";
import { clock, plural, type ImportPlan } from "./plan";
import type { FrameRole, RecScene, RoleChoice, SceneKey, SceneRef } from "./roles";
import type { RecFrame, Recording } from "./schema";
import type { Visit } from "./visits";

/** The role of a row, as its tag and the counts of the strip name it. */
export type RowRole = "scene" | "candidate" | "fragment" | "scroll" | "skip" | "existing" | "visit";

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

/** The roles of the select, in its order (card 19.19). */
export type RoleKind = "scene" | "candidate" | "fragment" | "scroll" | "skip";

/** The order of the role select and of the counts of the strip. */
export const ROLE_ORDER: readonly RoleKind[] = ["scene", "candidate", "fragment", "scroll", "skip"];

/** What each role does with the frame, the second line of an option of the role select (card 19.19). */
export const ROLE_HINT: Record<RoleKind, string> = {
  scene: "экрана в записи ещё не было: кадр начнёт свою сцену",
  candidate: "тот же экран, что у снятой сцены: кадр можно использовать в сцене вместо её кадра",
  fragment: "часть кадра станет элементом поверх снятой сцены: меню, окно, сообщение",
  scroll: "кадр серии колеса: часть панорамы",
  skip: "кадра не было: переход ведёт на следующий кадр",
};

/** A row of the list. */
export interface RowView {
  /** The stable key of the row (`./import-session`). */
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

/** A row of the tree of the list. */
export interface TreeRow extends RowView {
  /** The rows under it: the elements and the candidates of a scene. */
  kids: TreeRow[];
  /** The stable key of the scene whose frames it shows (a scene row and its candidates), for the stripe. */
  scene: string | null;
  /** The row shows the frame used in a scene of several frames. */
  imageMark: boolean;
  /** The visits of the row, «посещений N» from two on; 0 — no tag. */
  visits: number;
  /** The author moved it (card 19.40). */
  moved: boolean;
  /** Why the row does not move, or null. */
  fixed: string | null;
  /** Its number in the order of the recording, from 1: «в записи — строка N». */
  passNo: number;
}

/** The file of a frame without its folder: `frames/0001.png` — `0001.png`. */
export const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The kind and the id of a row key: `scene:3` — `["scene", "3"]`. */
export function splitKey(key: string): [string, string] {
  const at = key.search(/[:@]/);
  return [key.slice(0, at), key.slice(at + 1)];
}

/** Whether two scene references name one scene. */
export function sameRef(a: SceneRef, b: SceneRef): boolean {
  return a.kind === b.kind && (a.kind === "new" ? a.index === (b as typeof a).index : a.key === (b as typeof a).key);
}

/** The scene of the recording a stable key or a frame belongs to: a scene row, a candidate, the first frame. */
export function sceneOfKey(m: ImportModel, key: string): RecScene | null {
  const { roles } = m.analysis;
  const [kind, id] = splitKey(key);
  if (kind === "scene") return roles.scenes.find((s) => s.first === Number(id)) ?? null;
  if (kind === "frame") return roles.scenes.find((s) => s.frames.includes(Number(id))) ?? null;
  return null;
}

/** The frames of a wheel series, the start first. */
const seriesFrames = (m: ImportModel, i: number) => {
  const s = m.analysis.roles.series[i];
  return s ? [s.start, ...s.frames] : [];
};

/** The first frame of an element row: its frame, or the first of its series. */
function elementFrame(m: ImportModel, key: string): number {
  const [kind, id] = splitKey(key);
  if (kind === "series") return seriesFrames(m, Number(id))[0] ?? 0;
  return Number(id);
}

/**
 * The visits a row stands for: of its scene (a scene row and its candidates), of its frame, of the frames of its
 * series.
 *
 * @param m - The model.
 * @param key - The stable key.
 * @returns The visits in the order of the pass.
 */
export function visitsOf(m: ImportModel, key: string): Visit[] {
  const { passage } = m.analysis;
  const [kind, id] = splitKey(key);
  const sc = sceneOfKey(m, key);
  if (sc) return passage.visits.filter((v) => sc.frames.includes(v.frame));
  if (kind === "series") {
    const s = m.analysis.roles.series[Number(id)];
    return s ? passage.visits.filter((v) => s.frames.includes(v.frame)) : [];
  }
  if (kind === "element" || kind === "frame") return passage.visits.filter((v) => v.frame === Number(id));
  return [];
}

/**
 * The row a visit is shown by: the frame used in a scene — the scene row; another frame of the scene — its candidate
 * row; anything else — the row itself.
 *
 * @param m - The model.
 * @param key - The stable key of the row the visits are of.
 * @param v - The visit.
 * @returns The stable key.
 */
export function rowOfVisit(m: ImportModel, key: string, v: Visit): string {
  const sc = sceneOfKey(m, key);
  if (!sc) return key;
  return v.frame === sc.image ? `scene@${sc.first}` : `frame:${v.frame}`;
}

/** The frame a row shows: the image of a scene, the frame of a candidate or a fragment, the first of a series. */
export function frameOfKey(m: ImportModel, key: string): number {
  const [kind, id] = splitKey(key);
  if (kind === "scene") return sceneOfKey(m, key)?.image ?? Number(id);
  if (kind === "existing") return 0;
  if (kind === "series") return seriesFrames(m, Number(id))[0] ?? 0;
  return Number(id);
}

/**
 * The selected visit of a row: the one picked in «Посещения» when it belongs to the row, else the first visit of the
 * frame the row shows.
 *
 * @param m - The model.
 * @param s - The session.
 * @param key - The stable key.
 * @returns The visit, or null for a row without visits.
 */
export function selectedVisit(m: ImportModel, s: Pick<ImportSession, "visit">, key: string): Visit | null {
  const visits = visitsOf(m, key);
  if (s.visit !== null) {
    const v = visits.find((x) => x.index === s.visit);
    if (v && rowOfVisit(m, key, v) === key) return v;
  }
  const frame = frameOfKey(m, key);
  return visits.find((v) => v.frame === frame && v.first) ?? visits.find((v) => v.frame === frame) ?? visits[0] ?? null;
}

/** The facts of a frame by id. */
const frameMap = (rec: Recording) => new Map(rec.frames.map((f) => [f.id, f]));

/**
 * The tree of the list in the author's order (cards 19.6, 19.8, 19.40).
 *
 * @param m - The model.
 * @param s - The session.
 * @param plan - The plan of the session.
 * @returns The top rows with their kids.
 */
export function treeRows(
  m: ImportModel,
  s: Pick<ImportSession, "own" | "order" | "moved">,
  plan: ImportPlan,
): TreeRow[] {
  const { rec, roles } = m.analysis;
  const frames = frameMap(rec);
  const fileOf = (id: number) => fileName(frames.get(id)?.file ?? "");
  const timeOf = (id: number) => clock(frames.get(id)?.t ?? 0);
  const at = (id: number) => `${fileOf(id)} · ${timeOf(id)}`;
  const isStart = (ref: SceneRef) => plan.start !== null && sameRef(plan.start, ref);
  const isFinal = (ref: SceneRef) => plan.final !== null && plan.final.of === null && sameRef(plan.final.scene, ref);
  const passNo = new Map<string, number>();
  for (const k of flatKeys(m, null)) passNo.set(k, passNo.size + 1);
  const base = (key: string) => ({ key, kids: [] as TreeRow[], scene: null, imageMark: false, visits: 0,
    moved: s.moved.has(key), fixed: null, passNo: passNo.get(key) ?? 0, start: false, final: false });
  const elementName = (key: string) => plan.elements.find((e) => e.row === key)?.name ?? nameOfKey(m, s, key);

  const element = (key: string): TreeRow => {
    const [kind, id] = splitKey(key);
    const visits = visitsOf(m, key);
    const count = visits.length > 1 ? visits.length : 0;
    if (kind === "series") {
      const all = seriesFrames(m, Number(id));
      const first = all[0];
      const last = all[all.length - 1];
      const files = all.length > 2 ? `${fileOf(first)}–${fileOf(last)}` : all.map(fileOf).join(", ");
      const time = first === last ? timeOf(first) : `${timeOf(first)}–${timeOf(last)}`;
      return { ...base(key), role: "scroll", name: elementName(key), files: `${files} · ${time}`, frame: first,
        visits: count };
    }
    const frame = Number(id);
    return { ...base(key), role: "fragment", name: elementName(key), files: at(frame), frame, visits: count };
  };

  const sceneRow = (key: string, elements: readonly string[]): TreeRow => {
    const sc = sceneOfKey(m, key)!;
    const ref: SceneRef = { kind: "new", index: sc.index };
    const visits = visitsOf(m, key);
    const many = sc.frames.length > 1;
    const kids = elements.map(element);
    for (const f of sc.frames.filter((x) => x !== sc.image)) {
      const k = `frame:${f}`;
      const fixed = `Кадр ${f} — кандидат сцены «${plan.sceneName(ref)}»: он стоит после неё`;
      const row: TreeRow = { ...base(k), role: "candidate", name: `Кадр ${f}`, files: at(f), frame: f, scene: key,
        fixed };
      const before = kids.findIndex((x) => x.role !== "candidate" && elementFrame(m, x.key) > f);
      kids.splice(before < 0 ? kids.length : before, 0, row);
    }
    return { ...base(key), role: "scene", name: plan.sceneName(ref), files: at(sc.image), frame: sc.image,
      start: isStart(ref), final: isFinal(ref), kids, scene: key, imageMark: many,
      visits: visits.length > 1 ? visits.length : 0 };
  };

  const plain = (key: string): TreeRow => {
    const [kind, id] = splitKey(key);
    if (kind === "existing") {
      const ref: SceneRef = { kind: "existing", key: id };
      return { ...base(key), role: "existing", name: plan.sceneName(ref), files: "", frame: 0,
        final: isFinal(ref) };
    }
    if (kind === "element" || kind === "series") return element(key);
    const frame = Number(id);
    const r = roles.roles.get(frame);
    const count = visitsOf(m, key).length;
    return { ...base(key), role: r?.kind === "skip" ? "skip" : "candidate", name: `Кадр ${frame}`, files: at(frame),
      frame, visits: count > 1 ? count : 0 };
  };

  return blocksOf(m, s.order).map((b) => (b.top.startsWith("scene@") ? sceneRow(b.top, b.elements) : plain(b.top)));
}

/** The keys of the blocks and of their candidates in the order of the list. */
function flatKeys(m: ImportModel, order: readonly string[] | null): string[] {
  const out: string[] = [];
  for (const b of blocksOf(m, order)) {
    out.push(b.top, ...b.elements);
    const sc = b.top.startsWith("scene@") ? sceneOfKey(m, b.top) : null;
    if (sc) out.push(...sc.frames.filter((f) => f !== sc.image).map((f) => `frame:${f}`));
  }
  return out;
}

/**
 * The rows of the tree one after another, the kids after their parent.
 *
 * @param tree - The tree.
 * @param collapsed - Folded rows: their kids are left out.
 * @returns The rows.
 */
export function flatRows(tree: readonly TreeRow[], collapsed: ReadonlySet<string> = new Set()): TreeRow[] {
  const out: TreeRow[] = [];
  const walk = (rows: readonly TreeRow[]) => {
    for (const r of rows) {
      out.push(r);
      if (!collapsed.has(r.key)) walk(r.kids);
    }
  };
  walk(tree);
  return out;
}

/**
 * The rows of the list one after another, as the plan names them (card 19.6).
 *
 * @param m - The model.
 * @param s - The session.
 * @param plan - The plan.
 * @returns The rows.
 */
export function rowViews(
  m: ImportModel,
  s: Pick<ImportSession, "own" | "order" | "moved">,
  plan: ImportPlan,
): RowView[] {
  return flatRows(treeRows(m, s, plan)).map(({ key, role, name, files, frame, start, final }) => (
    { key, role, name, files, frame, start, final }
  ));
}

/**
 * The counts of the strip: frames by role (card 19.6). A frame of a scene that is not the one used in it counts as a
 * candidate.
 *
 * @param m - The model.
 * @returns The counts in the order of the strip, the roles without frames left out.
 */
export function roleCounts(m: ImportModel): { role: RowRole; count: number }[] {
  const by = new Map<RowRole, number>();
  for (const frame of m.analysis.roles.roles.keys()) {
    const k = kindOf(m, frame);
    by.set(k, (by.get(k) ?? 0) + 1);
  }
  return (ROLE_ORDER as readonly RowRole[]).filter((r) => by.get(r)).map((role) => ({ role, count: by.get(role)! }));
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
  /** «Запись › Строка 3 из 10». */
  path: string;
  /** «Кадр 1», «Кадр 6 · возврат». */
  title: string;
  /** «0:00 · старт · 1920 × 1200». */
  meta: string;
  /** «Заголовок окна: «СЭД · Рабочий стол»», or null without one. */
  windowTitle: string | null;
}

/**
 * The head of the properties of a row: its place in the list, the frame, when it was taken, how the screen came, its
 * size and its title.
 *
 * @param m - The model.
 * @param row - The row.
 * @param rows - The rows of the list, one after another.
 * @param visit - The selected visit of the row, or null.
 * @returns The head.
 */
export function rowHead(m: ImportModel, row: RowView, rows: readonly RowView[], visit: Visit | null): RowHead {
  const { rec, passage } = m.analysis;
  const frame = visit?.frame ?? row.frame;
  const f = rec.frames.find((x) => x.id === frame);
  const v = visit ?? passage.visits.find((x) => x.frame === frame && x.first);
  const parts = [clock(v?.t ?? f?.t ?? 0)];
  if (v) parts.push(causeText(rec, v));
  if (f) parts.push(`${f.size.w} × ${f.size.h}`);
  return {
    path: `Запись › Строка ${rows.findIndex((r) => r.key === row.key) + 1} из ${rows.length}`,
    title: `Кадр ${frame}${v && !v.first ? " · возврат" : ""}`,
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
  const frames = frameMap(rec);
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
      label: "Название элемента", value: nameOrTemplate(own, template), template, hint: null, own: own !== undefined,
      desc: own !== undefined ? `Своё название · по шаблону — «${template}»` : "По шаблону «Элемент 00#»",
      taken: null,
    };
  }
  if (row.role !== "scene" && row.role !== "visit") return null;
  const sc = sceneOfKey(m, row.key);
  const template = m.names.name("scene", sc ? String(sc.first) : row.key);
  const hint = sc ? sceneTitleHints(m)[sc.index] : null;
  const value = nameOrTemplate(own, template);
  const desc = own !== undefined
    ? `Своё название · по шаблону — «${template}»`
    : hint
      ? `По шаблону «Сцена 00#» · заголовок окна — «${hint}»`
      : "По шаблону «Сцена 00#» · заголовка окна у кадра нет";
  const mine = sc ? `scene:${sc.index}` : row.key;
  const other = plan.scenes.find((x) => x.row !== mine && x.name === value);
  const taken = other ? `Такое название уже у сцены кадра ${other.image}` : null;
  return { label: "Название сцены", value, template, hint, own: own !== undefined, desc, taken };
}

/**
 * What a row is in the scenario, under the field «Роль»: «Старт — первая сцена записи», «Финал — последняя новая
 * сцена записи», the scene a fragment lies over, what a skipped frame does.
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
  if (row.role === "fragment" && r?.kind === "fragment") return `Ляжет поверх сцены «${plan.sceneName(r.scene)}»`;
  if (row.role === "skip") {
    return "Кадра не было: переход ведёт на следующий кадр. Чтобы вернуть кадр, выберите другую роль";
  }
  return null;
}

/** The line of the field «Роль» at a return (card 19.31): the role is that of the first visit. */
export function returnRole(m: ImportModel, plan: ImportPlan, row: RowView, v: Visit): { text: string; desc: string } {
  const first = m.analysis.passage.visits.find((x) => x.frame === v.frame && x.first);
  const ref = m.analysis.roles.visitScene[v.index];
  const what = row.role === "fragment" || row.role === "scroll"
    ? `Возврат на «${row.name}», кадр ${v.frame}`
    : `Возврат на сцену «${ref ? plan.sceneName(ref) : row.name}», кадр ${v.frame}`;
  return {
    text: what,
    desc: `Изображение то же, что в ${clock(first?.t ?? v.t)}: кадр не загружается заново. `
      + "Роль задаёт первое посещение",
  };
}

/** A visit in «Посещения» (cards 19.31, 19.35). */
export interface VisitLine {
  visit: Visit;
  /** «0:31». */
  time: string;
  /** «сцена», «возврат», «кандидат · кадр 10», «первое». */
  tag: string;
  tone: "accent" | "neutral";
  /** What was done: «клик, клавиша Enter», «без действий». */
  done: string;
  /** The row a click on it selects. */
  row: string;
}

/** What was done on a visit, short. */
export function doneOn(rec: Recording, v: Visit): string {
  const words: string[] = [];
  for (const i of v.events) {
    const e = rec.events[i];
    const w = e.type === "click" ? "клик" : e.type === "key" ? `клавиша ${e.keys}` : e.type === "wheel" ? "колесо"
      : e.type === "text" ? "ввод текста" : "";
    if (w && words[words.length - 1] !== w) words.push(w);
  }
  return words.join(", ") || "без действий";
}

/**
 * The lines of «Посещения» of a row.
 *
 * @param m - The model.
 * @param key - The stable key.
 * @returns The lines in the order of the pass.
 */
export function visitLines(m: ImportModel, key: string): VisitLine[] {
  const sc = sceneOfKey(m, key);
  return visitsOf(m, key).map((v) => {
    const tag = !v.first ? "возврат" : !sc ? "первое" : v.frame === sc.image ? "сцена" : `кандидат · кадр ${v.frame}`;
    return { visit: v, time: clock(v.t), tag, tone: tag === "сцена" ? "accent" : "neutral",
      done: doneOn(m.analysis.rec, v), row: rowOfVisit(m, key, v) };
  });
}

/** A line of the events of a visit: the event and what it becomes in the scenario. */
export interface EventLine {
  icon: string;
  what: string;
  becomes: string;
}

/** Ordinals of the milestones of one zone. */
const ORDINAL = ["первая", "вторая", "третья", "четвёртая", "пятая", "шестая", "седьмая", "восьмая", "девятая"];

/**
 * The events of a visit, as rows of the properties: an event and what it becomes in the scenario (cards 19.6, 19.31).
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param v - The visit.
 * @returns The lines; empty when nothing was done.
 */
export function eventLines(m: ImportModel, plan: ImportPlan, v: Visit): EventLine[] {
  const { rec, actions, roles } = m.analysis;
  const clicks = new Map<number, number>();
  rec.events.forEach((e, i) => { if (e.type === "click") clicks.set(i, clicks.size + 1); });
  const milestone = (i: number) => (plan.route && actions.steps.some((s) => s.event === i) ? " · веха маршрута" : "");
  const elName = (frame: number) =>
    plan.elements.find((e) => e.kind === "layer" && e.source === frame)?.name ?? `слой кадра ${frame}`;
  const act = (o: Outcome) => (o.kind === "goto" ? `переход на сцену «${plan.sceneName(o.scene)}»`
    : o.kind === "show" ? `реакция «Показать» «${elName(o.fragment)}»`
      : o.kind === "hide" ? `реакция «Скрыть» «${elName(o.fragment)}»` : "экран не сменился: реакции нет");
  const fin = plan.final;
  const after = fin !== null && v.index >= fin.visit;
  const finalWhy = fin !== null && v.index === fin.visit ? "на финальной сцене" : "после финала";
  const late = `${finalWhy}: в сценарий не входит, строка отчёта`;
  const out: EventLine[] = [];
  for (let n = 0; n < v.events.length; n++) {
    const i = v.events[n];
    const e = rec.events[i];
    const t = clock(e.t);
    if (e.type === "click") {
      const no = clicks.get(i) ?? 0;
      const what = e.button === "right" ? `Клик правой кнопкой ${no}, ${t}` : e.double ? `Двойной клик ${no}, ${t}`
        : `Клик ${no}, ${t}`;
      if (!e.inside) {
        out.push({ icon: "mouse-pointer-2", what: `Клик вне окна системы, ${t}`, becomes: "в отчёт: зоны не даёт" });
        continue;
      }
      if (after) { out.push({ icon: "mouse-pointer-click", what, becomes: late }); continue; }
      const zone = actions.zones.find((z) => z.clicks.some((c) => c.event === i));
      if (zone) {
        const click = zone.clicks.find((c) => c.event === i)!;
        const kept = plan.zones.indexOf(zone.index);
        const num = (kept >= 0 ? kept : zone.index) + 1;
        const bounds = zone.found === "image"
          ? `рамка ${zone.rect.w} × ${zone.rect.h} по изображению`
          : `кнопку не нашли — рамка ${BUTTON.w} × ${BUTTON.h}`;
        const at = zone.clicks.indexOf(click);
        const becomes = at > 0
          ? `та же рамка, что у клика ${clicks.get(zone.clicks[0].event)}: одна зона · ${act(click.outcome)}`
            + (milestone(i) ? ` · ${ORDINAL[at] ?? `${at + 1}-я`} веха маршрута` : "")
          : `зона ${num}${zone.owner.fragment !== null ? " на фрагменте" : ""} · ${act(click.outcome)} · ${bounds}`
            + milestone(i);
        out.push({ icon: "mouse-pointer-click", what, becomes });
        continue;
      }
      if (actions.fields.some((f) => f.focus === i)) {
        out.push({ icon: "mouse-pointer-click", what: `Клик в поле, ${t}`,
          becomes: "фокус поля перед вводом: зоны не даёт · от этой точки искали место поля" });
        continue;
      }
      const note = actions.notes.find((x) => "event" in x && x.event === i);
      const becomes = note?.kind === "on-skipped" ? "кадр пропущен: в сценарий не входит, строка отчёта"
        : note?.kind === "middle" ? "средняя кнопка: зоны не даёт, строка отчёта" : "в сценарий не входит";
      out.push({ icon: "mouse-pointer-click", what, becomes });
    } else if (e.type === "key") {
      const what = `Клавиша ${e.keys}, ${t}`;
      if (after) { out.push({ icon: "keyboard", what, becomes: late }); continue; }
      const k = actions.keys.find((x) => x.event === i);
      const becomes = k
        ? `сочетание ${k.keys}${k.visible !== null ? ` · условие: виден «${elName(k.visible)}»` : ""}`
          + ` · ${act(k.outcome)}${milestone(i)}`
        : e.keys === "Tab"
          ? "экран не сменился, сдвинулась только рамка фокуса: сочетания и вехи нет"
          : "экран не сменился: сочетания и вехи нет";
      out.push({ icon: "keyboard", what, becomes });
    } else if (e.type === "text") {
      const what = `Ввод текста · ${e.length} ${plural(e.length, ["символ", "символа", "символов"])}, ${t}`;
      if (after) { out.push({ icon: "text-cursor-input", what, becomes: late }); continue; }
      const f = actions.fields.find((x) => x.event === i);
      const name = f ? plan.fields.find((x) => x.index === f.index)?.name ?? `Поле ${f.index + 1}` : "";
      const by = f?.source === "click" ? "по разнице кадров вокруг клика в поле" : "по разнице кадров по всему кадру";
      const value = f?.value !== null && f?.value !== undefined
        ? `значение «${f.value}»` : "значения нет: запись без --text";
      out.push({ icon: "text-cursor-input", what,
        becomes: f ? `место поля «${name}» ${by} · ${value}${milestone(i)}` : "в отчёт: область ввода не нашлась" });
    } else if (e.type === "wheel") {
      // The notches of one turn come as one event each: the run of them is one line.
      let count = 1;
      while (n + 1 < v.events.length && rec.events[v.events[n + 1]].type === "wheel") { n++; count++; }
      const next = m.analysis.passage.visits[v.index + 1];
      const series = roles.series.find((s) => s.start === v.frame || s.frames.includes(v.frame)
        || (next && s.frames.includes(next.frame)));
      out.push({ icon: "mouse", what: `Колесо · ${count} ${plural(count, ["деление", "деления", "делений"])}, ${t}`,
        becomes: series
          ? `серия прокрутки: кадры ${[series.start, ...series.frames].join(", ")} · панорама на этой сцене`
          : "кадры не сдвинулись: прокрутки нет" });
    }
  }
  return out;
}

/** The words of a difference: «одной областью 120 × 32 px», «2 областями», «во многих местах». */
export function differenceWords(d: Difference): string {
  if (!d.sameSize) return "размером";
  if (d.many) return "во многих местах";
  if (!d.regions.length) return "ничем: кадры совпадают";
  if (d.regions.length === 1) return `одной областью ${d.regions[0].w} × ${d.regions[0].h} px`;
  return `${d.regions.length} областями`;
}

/** The difference of two frames by their fingerprints, or null when one does not decode. */
export function frameDifference(m: ImportModel, a: number, b: number): Difference | null {
  const pa = m.analysis.prints.get(a);
  const pb = m.analysis.prints.get(b);
  return pa && pb ? difference(pa, pb) : null;
}

/** The outlines of a difference on the frames: its regions, or the box around them when there are many. */
export function differenceRects(d: Difference | null): Rect[] {
  if (!d) return [];
  if (d.regions.length) return d.regions;
  return d.bounds ? [d.bounds] : [];
}

/** The part «В сцене» of the scene block (cards 19.21, 19.22, 19.35). */
export interface SceneBlock {
  /** «В сцене — кадр 6 · 0:05». */
  title: string;
  /** `single` — one image; `image` — the selected frame gives it; `candidate` — another frame is selected. */
  kind: "single" | "image" | "candidate";
  /** The other frames of the scene. */
  candidates: number[];
  /** «Кадр 10 отличается от него одной областью 120 × 32 px; то же отличие — у кадров 11». */
  text: string;
  /** Other frames that differ from the image in one and the same way. */
  others: string[];
  /** «Кадр 10 станет кадром сцены, кадр 6 — кандидатом · или часть кадра станет элементом сцены». */
  tip: string;
  /** The selected frame. */
  frame: number;
  /** The frame used in the scene. */
  image: number;
  /** Whether «Вырезать элемент» applies: only at a frame whose role is a candidate. */
  canCrop: boolean;
}

/**
 * The part «В сцене» of the scene block of a row, or null for a row of no scene of the recording.
 *
 * @param m - The model.
 * @param key - The stable key.
 * @param frame - The selected frame.
 * @returns The part.
 */
export function sceneBlock(m: ImportModel, key: string, frame: number): SceneBlock | null {
  const sc = sceneOfKey(m, key);
  if (!sc) return null;
  const f = m.analysis.rec.frames.find((x) => x.id === sc.image);
  const title = `В сцене — кадр ${sc.image} · ${clock(f?.t ?? 0)}`;
  const candidates = sc.frames.filter((x) => x !== sc.image);
  const tip = `Кадр ${frame} станет кадром сцены, кадр ${sc.image} — кандидатом`
    + " · или часть кадра станет элементом сцены";
  const canCrop = m.analysis.roles.roles.get(frame)?.kind === "candidate";
  const base = { title, candidates, tip, frame, image: sc.image, canCrop, others: [] as string[] };
  if (frame === sc.image) {
    if (!candidates.length) {
      const text = "У сцены одно изображение: возвраты показывают тот же экран, выбирать нечего";
      return { ...base, kind: "single", text };
    }
    return { ...base, kind: "image",
      text: `Кандидаты на замену: ${candidates.length > 1 ? "кадры" : "кадр"} ${candidates.join(", ")}` };
  }
  // Frames that differ from the image by the same box are named together: a clock in the corner on every return
  // reads as one kind of difference, not as many frames.
  const diffs = new Map(candidates.map((c) => [c, frameDifference(m, sc.image, c)]));
  const sig = (d: Difference | null | undefined) => (d ? JSON.stringify(d.bounds) : "");
  const own = diffs.get(frame);
  const same = candidates.filter((c) => c !== frame && own && sig(diffs.get(c)) === sig(own));
  const text = `Кадр ${frame} отличается от него ${own ? differenceWords(own) : "чем-то, что не сравнить"}`
    + (same.length ? `; то же отличие — у ${same.length > 1 ? "кадров" : "кадра"} ${same.join(", ")}` : "");
  const groups = new Map<string, number[]>();
  for (const c of candidates) {
    if (c === frame || same.includes(c)) continue;
    const k = sig(diffs.get(c));
    if (k) groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  const others = [...groups.values()].filter((g) => g.length > 1).map((g) => {
    const d = diffs.get(g[0])!;
    return `Кадры ${g.join(", ")} отличаются от кадра сцены, кадра ${sc.image}, только одним: ${differenceWords(d)}`;
  });
  return { ...base, kind: "candidate", text, others };
}

/** An option of the role select. */
export interface RoleOption {
  value: RoleKind;
  name: string;
  hint: string;
  /** Why it is unavailable, or null. */
  disabled: string | null;
}

/** The role of a row as the select shows it, and the options. */
export interface RoleSelect {
  value: RoleKind;
  options: RoleOption[];
  /** The frames a choice applies to. */
  frames: number[];
}

/** The role of the frame as the role select names it. */
function kindOf(m: ImportModel, frame: number): RoleKind {
  const r = m.analysis.roles.roles.get(frame);
  if (!r) return "skip";
  if (r.kind === "scene") {
    const sc = m.analysis.roles.scenes[r.index];
    return sc.image === frame ? "scene" : "candidate";
  }
  if (r.kind === "candidate" && r.scene.kind === "new" && m.analysis.roles.scenes[r.scene.index]?.image === frame) {
    return "scene";
  }
  return r.kind;
}

/**
 * The scenes a frame can be a candidate or a fragment of: those begun before it in the pass, of its size, other than
 * the one it starts.
 *
 * @param m - The model.
 * @param frame - The frame.
 * @returns The scenes.
 */
export function earlierScenes(m: ImportModel, frame: number): RecScene[] {
  const { rec, roles, passage } = m.analysis;
  const frames = frameMap(rec);
  const size = frames.get(frame)?.size;
  const at = passage.visits.find((v) => v.frame === frame && v.first)?.index ?? Infinity;
  const firstAt = (id: number) => passage.visits.find((v) => v.frame === id && v.first)?.index ?? Infinity;
  return roles.scenes.filter((s) => {
    if (s.first === frame || firstAt(s.first) >= at) return false;
    const z = frames.get(s.first)?.size;
    return !!z && !!size && z.w === size.w && z.h === size.h;
  });
}

/**
 * The role select of a row (card 19.19), or null for a row whose role is not chosen here (a scene of the scenario).
 *
 * @param m - The model of the analysis the window shows.
 * @param base - The model of the first analysis, without the author's choices: what the rules gave.
 * @param key - The stable key.
 * @returns The select.
 */
export function roleSelect(m: ImportModel, base: ImportModel, key: string): RoleSelect | null {
  const [kind, id] = splitKey(key);
  if (kind === "existing") return null;
  const options = (value: RoleKind, off: Partial<Record<RoleKind, string>>, frames: number[]): RoleSelect => ({
    value, frames,
    options: ROLE_ORDER.map((k) => (
      { value: k, name: ROLE_TEXT[k].name, hint: ROLE_HINT[k], disabled: off[k] ?? null }
    )),
  });
  const noSeries = "Кадр не из серии колеса";
  if (kind === "series") {
    const frames = m.analysis.roles.series[Number(id)]?.frames ?? [];
    const off = "Серия колеса: её кадры идут в панораму или пропускаются";
    return options("scroll", { scene: off, candidate: off, fragment: off }, frames);
  }
  const sc = sceneOfKey(m, key);
  const frame = kind === "scene" ? sc!.first : Number(id);
  const value = kindOf(m, frame);
  const wasScroll = base.analysis.roles.roles.get(frame)?.kind === "scroll";
  const off: Partial<Record<RoleKind, string>> = wasScroll ? {} : { scroll: noSeries };
  const earlier = earlierScenes(m, frame);
  if (!earlier.length) {
    off.candidate = "Раньше в записи нет сцены того же размера";
    off.fragment = off.candidate;
  }
  if (sc && sc.frames.length > 1) {
    const busy = "У сцены есть кандидаты: роль её кадра не меняется, пока они под ней";
    if (frame === sc.first) {
      off.candidate = busy;
      off.fragment = busy;
      if (frame === sc.image) off.skip = busy;
      if (value === "candidate") off.scene = "Кадр начинает сцену: верните его в сцену — «Использовать в сцене»";
    }
  }
  return options(value, off, [frame]);
}

/**
 * The choice of a role for the frames of a row: the author's choice, or null where the rules give the same.
 *
 * @param base - The model of the first analysis.
 * @param frame - The frame.
 * @param value - The role picked.
 * @param scene - The scene of a candidate or a fragment, by its first frame.
 * @returns The choice, or null.
 */
export function choiceOf(base: ImportModel, frame: number, value: RoleKind, scene: number | null): RoleChoice | null {
  const r: FrameRole | undefined = base.analysis.roles.roles.get(frame);
  const firstOf = (ref: SceneRef) => (ref.kind === "new" ? base.analysis.roles.scenes[ref.index]?.first : null);
  const key: SceneKey | null = scene === null ? null : { kind: "new", first: scene };
  if (value === "scene") return r?.kind === "scene" ? null : { kind: "scene" };
  if (value === "scroll") return r?.kind === "scroll" ? null : { kind: "scroll" };
  if (value === "skip") return r?.kind === "skip" && r.reason !== "author" ? null : { kind: "skip" };
  if (!key) return null;
  if (r && r.kind === value && firstOf(r.scene) === scene) return null;
  return value === "candidate" ? { kind: "candidate", scene: key } : { kind: "fragment", scene: key };
}

/** An option of the field «Сцена» of a candidate or a fragment (card 19.23). */
export interface SceneOption {
  /** The first frame of the scene. */
  first: number;
  name: string;
  /** «кадры 1, 10 · кадр 11 — кандидат на её изображение». */
  caption: string;
  /** The frame of its image, for the miniature. */
  image: number;
}

/**
 * The field «Сцена» of a candidate or a fragment: the scenes begun before the frame, of its size.
 *
 * @param m - The model.
 * @param plan - The plan.
 * @param frame - The frame.
 * @param kind - The role of the frame.
 * @returns The current scene by first frame and the options.
 */
export function sceneSelect(
  m: ImportModel,
  plan: ImportPlan,
  frame: number,
  kind: "candidate" | "fragment",
): { value: number | null; options: SceneOption[] } {
  const { roles } = m.analysis;
  const r = roles.roles.get(frame);
  const inScene = roles.scenes.find((s) => s.frames.includes(frame) && s.first !== frame);
  const value = r && (r.kind === "candidate" || r.kind === "fragment") && r.scene.kind === "new"
    ? roles.scenes[r.scene.index].first : inScene?.first ?? null;
  const what = kind === "fragment" ? "фрагмент ляжет поверх" : `кадр ${frame} — кандидат на её изображение`;
  const options = earlierScenes(m, frame).map((s) => {
    const fs = s.frames.filter((k) => k !== frame);
    return { first: s.first, name: plan.sceneName({ kind: "new", index: s.index }), image: s.image,
      caption: `${fs.length > 1 ? "кадры" : "кадр"} ${fs.join(", ")} · ${what}` };
  });
  return { value, options };
}

/** The line of a selected row in the panel of several rows (card 19.41). */
export function multiLine(row: RowView): string {
  const role = row.role === "scene" ? "сцена" : ROLE_TEXT[row.role].tag.toLocaleLowerCase("ru");
  const time = row.files.includes(" · ") ? row.files.slice(row.files.lastIndexOf(" · ") + 3) : "";
  return [`«${row.name}»`, role, time].filter(Boolean).join(" · ");
}

/** «Запись › Строки 3 и 5 из 10», «Запись › Строки 3, 5 и 7 из 10». */
export function multiPath(numbers: readonly number[], total: number): string {
  const sorted = [...numbers].sort((a, b) => a - b);
  const list = sorted.length > 1 ? `${sorted.slice(0, -1).join(", ")} и ${sorted[sorted.length - 1]}` : `${sorted[0]}`;
  return `Запись › Строки ${list} из ${total}`;
}

/** Why a row cannot be skipped from the menu, or null. */
export function skipBlocked(m: ImportModel, base: ImportModel, key: string): string | null {
  const sel = roleSelect(m, base, key);
  if (!sel) return "Сцена сценария не пропускается";
  return sel.options.find((o) => o.value === "skip")?.disabled ?? null;
}

/** The row of a frame in the current roles, as the list has it. */
export function rowOfFrame(m: ImportModel, frame: number): string {
  return frameRow(m.analysis.roles, frame);
}
