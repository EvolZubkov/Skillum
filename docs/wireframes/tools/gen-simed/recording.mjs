/**
 * @module gen-simed/recording
 * @description Import of a pass recording into the scenario editor (plan PLAN_sim_recording_import.md, stage И0,
 * section 19 of editor-screens.md). Holds the illustration recording — ten frames a recorder of version 0.3.0 took on
 * Windows while registering an incoming document — and the markup of the import window: the frame list in the order of
 * the pass, with the roles the parser proposed, the scenes the frames make and the order the author may change; the
 * selected frame with its clicks, windows, the found difference and the frame of a fragment; the properties of the frame
 * with the visits and the image of its scene; a candidate beside the image of its scene. The states themselves are
 * registered in gen.mjs.
 *
 * A frame gets one of the roles that answer what the author does with it (decisions 3 and 4 of the plan): a new scene;
 * a candidate to replace the image of a scene taken earlier — the same screen, a variant of that scene; a fragment over
 * a scene taken earlier — a part of the frame cut by a frame the author fits; a frame of a wheel series; skipped. A
 * scene of the recording is a group of frames that show one screen of the system: the first frame of the group is its
 * head, the candidates point at it with `joins`.
 */
import { IMG, ic, btn, ibtn, tag, txt, row, col, grow, ff, inp, sel, box, esc, HANDLES } from './lib.mjs';
import { node } from './shell.mjs';

/** The recording of the illustration: what `recording.json` tells about the pass. */
export const REC = {
  file: 'регистрация-входящего.skrec',
  name: 'регистрация-входящего',
  os: 'Windows 11',
  target: 'окно «СЭД · Рабочий стол»',
  recorder: '0.3.0',
  duration: '0:42',
  size: '1920 × 1200',
};

/**
 * Roles of a frame (decision 3 of the plan): the label of the role select, the tag tone, the short label of the tags and
 * the counts. The roles answer what the author does with a frame: start a new scene from it, consider it a candidate to
 * replace the image of a scene taken earlier, take a part of it as a fragment over a scene taken earlier, a frame of a
 * wheel series, or skip it. `return` is no role of the select: a return to an image already saved keeps the role of
 * its first visit and is counted apart in the strip of the window.
 */
export const ROLES = {
  scene: ['Новая сцена', 'accent', 'Новая сцена'],
  // Warning tone: a candidate waits for a decision of the author, so it stands out in the list.
  variant: ['Кандидат на замену', 'warning', 'Кандидат'],
  return: ['Возврат', 'neutral', 'Возврат'],
  layer: ['Фрагмент на сцену', 'info', 'Фрагмент'],
  scroll: ['Прокрутка', 'info', 'Прокрутка'],
  skip: ['Пропустить', 'neutral', 'Пропустить'],
};
/** Order of the roles in the role select. */
export const ROLE_ORDER = ['scene', 'variant', 'layer', 'scroll', 'skip'];
/** Order of the counts in the strip of the window. */
// A return is no row of the list (decision 4, 2026-12-25): it is counted in «Посещения», not in the strip.
const COUNT_ORDER = ['scene', 'variant', 'layer', 'scroll', 'skip'];
/** What each role does with the frame, the second line of an option of the role select. */
const ROLE_HINT = {
  scene: 'экрана в записи ещё не было: кадр начнёт свою сцену',
  variant: 'тот же экран, что у снятой сцены: кадр можно использовать в сцене вместо её кадра',
  layer: 'часть кадра станет элементом поверх снятой сцены: меню, окно, сообщение',
  scroll: 'кадр серии колеса: часть панорамы',
  skip: 'кадра не было: переход ведёт на следующий кадр',
};

/**
 * Frames of the recording in `frames` order. `media` is the screenshot of the example the frame stands for; `layer` —
 * an image drawn over it at its rectangle, `extra` — one more image over that one; `win` — a window of the target
 * family from `frames[].windows`; `obscured` — a foreign window over the frame; `modal` — a window drawn inside the
 * page, found by the dimming around one closed rectangle of new content (no window from the recorder); `diff` — where
 * the frame differs from the frame it is most like; `title` — the window title the recorder writes at the frame
 * (`frames[].title`, decision 16 of the plan); `joins` — the head of the scene a variant belongs to, as the parser
 * proposed it (decision 4), or, at a fragment, the first frame of the element whose window is still open over the same
 * scene: the frame is a candidate of that element and makes no element of its own. Events carry the frame they
 * happened on, as `events[].frame` does; a click's `snap` is the control found around its point by the image (decision
 * 15), a text series' `place` — the area the text changed (decision 13).
 */
export const FRAMES = [
  { n: 1, t: '0:00', trig: 'старт', media: 'home', role: 'scene', title: 'СЭД · Рабочий стол',
    events: [{ k: 'click', n: 1, x: 130, y: 368, label: '«Входящие»', to: 2, snap: { x: 0, y: 336, w: 346, h: 60 } }] },
  { n: 2, t: '0:04', trig: 'клик', media: 'list', role: 'scene', title: 'СЭД · Входящие документы',
    events: [{ k: 'wheel', x: 1100, y: 520, count: 3, t: '0:06', frames: [3, 4] }, { k: 'click', n: 2, x: 67, y: 104, label: '«Файл»', show: 5, snap: { x: 19, y: 72, w: 96, h: 60 } }] },
  { n: 3, t: '0:07', trig: 'прокрутка', media: 'list', role: 'scroll', series: [2, 3, 4], title: 'СЭД · Входящие документы' },
  { n: 4, t: '0:08', trig: 'прокрутка', media: 'list', role: 'scroll', series: [2, 3, 4], title: 'СЭД · Входящие документы' },
  { n: 5, t: '0:11', trig: 'клик', media: 'list', role: 'layer', over: 2, title: 'СЭД · Входящие документы',
    layer: { media: 'file-menu', x: 19, y: 132, w: 402, h: 276 }, win: { kind: 'меню', x: 19, y: 132, w: 402, h: 276 },
    events: [{ k: 'click', n: 3, x: 150, y: 168, label: '«Создать»', to: 6 }] },
  { n: 6, t: '0:14', trig: 'клик', media: 'form', role: 'scene', title: 'СЭД · Входящий документ (новый)',
    events: [{ k: 'focus', t: '0:16', x: 640, y: 276 }, { k: 'text', t: '0:17', len: 12, place: { x: 422, y: 240, w: 960, h: 72 } }, { k: 'outside', t: '0:25' }, { k: 'click', n: 4, x: 192, y: 128, label: '«Сохранить и закрыть»', show: 7, snap: { x: 29, y: 96, w: 326, h: 60 } }] },
  // The confirmation is drawn inside the page: no window from the recorder, but the frame is the form dimmed around
  // one closed rectangle of new content — a window over the scene, so the parser makes it a fragment of the form.
  { n: 7, t: '0:29', trig: 'клик', media: 'confirm-dialog', role: 'layer', over: 6, modal: { x: 596, y: 360, w: 730, h: 408 }, title: 'СЭД · Входящий документ (новый)',
    events: [{ k: 'click', n: 5, x: 1210, y: 700, label: '«Отмена»', to: 6, snap: { x: 1160, y: 668, w: 156, h: 66 } }] },
  { n: 8, t: '0:35', trig: 'клавиша', media: 'done', role: 'scene', title: 'СЭД · Документ зарегистрирован' },
  { n: 9, t: '0:36', trig: 'экран успокоился', media: 'done', role: 'scene', joins: 8, obscured: { x: 1496, y: 88, w: 400, h: 120 }, title: 'СЭД · Документ зарегистрирован',
    events: [{ k: 'click', n: 7, x: 147, y: 296, label: '«Рабочий стол»', to: 10, snap: { x: 0, y: 264, w: 346, h: 60 } }] },
  { n: 10, t: '0:39', trig: 'клик', media: 'home', role: 'scene', joins: 1, diff: { x: 1776, y: 20, w: 120, h: 32, of: 1 }, title: 'СЭД · Рабочий стол' },
];
/** Frame by number. */
export const FR = Object.fromEntries(FRAMES.map((f) => [f.n, f]));

/**
 * Visits of the pass in time order, the rows of the frame list (decision 4): every arrival on a screen. A frame is saved
 * once — the recorder drops an image it already holds, and the events after a return point at the saved frame — so the
 * order of the pass comes from the events. A return to a screen pixel for pixel the same is a visit with the frame
 * number of the first one: no row of the list (decision 4, 2026-12-25) — it lives in «Посещения» of its scene or element. In the illustration the author pressed «Отмена» in the confirmation, came back
 * to the form (frame 6) and saved again (frame 7); click 6 hits the same button as click 4.
 */
export const VISITS = [
  ...FRAMES.filter((f) => f.n <= 7),
  { ...FR[6], t: '0:31', trig: 'клик', ret: true, events: [{ k: 'click', n: 6, x: 194, y: 126, label: '«Сохранить и закрыть»', show: 7, snap: FR[6].events.find((e) => e.n === 4).snap, merge: 4 }] },
  { ...FR[7], t: '0:33', trig: 'клик', ret: true, events: [{ k: 'key', keys: 'Enter', t: '0:34', to: 8 }] },
  ...FRAMES.filter((f) => f.n >= 8),
].map((f, i) => ({ ...f, v: i + 1 }));
/** The visits that are rows of the list: the returns are not (decision 4, 2026-12-25). */
const LIST_ROWS = VISITS.filter((f) => !f.ret);
/** Visit by its row number. */
export const VR = Object.fromEntries(VISITS.map((r) => [r.v, r]));
/**
 * Rows of a frame list: the visits of the illustration, or one row per frame of another recording.
 * @param {object[]} [frames]
 * @returns {object[]}
 */
const rowsOf = (frames) => (frames ? frames.map((f) => ({ ...f, v: f.v ?? f.n })) : VISITS);
/**
 * Visits of the scene a frame belongs to, in time order: its first frame, its variants, the returns to them.
 * @param {number} head frame number of the head
 * @param {object[]} [rows]
 * @returns {object[]}
 */
export const sceneVisits = (head, rows = VISITS) => rows.filter((f) => f.role === 'scene' && headOf(f) === head);

/** The part common to every window title of the recording (decision 16): it is dropped from the scene names. */
const TITLE_PREFIX = 'СЭД · ';

/**
 * Head of the scene a frame belongs to: the frame itself, or the earlier frame it joins as a variant.
 * @param {{n: number, joins?: number}} f frame
 * @param {Record<number, number|null>} [joins] joins changed by the author (`null` — a new scene)
 * @returns {number}
 */
export const headOf = (f, joins = {}) => (f.n in joins ? (joins[f.n] ?? f.n) : (f.joins ?? f.n));

/**
 * Frames of the scene a frame belongs to, in time order.
 * @param {number} head frame number of the head
 * @param {object[]} [frames]
 * @param {Record<number, number|null>} [joins]
 * @returns {object[]}
 */
export const sceneFrames = (head, frames = FRAMES, joins = {}) => frames.filter((f) => f.role === 'scene' && headOf(f, joins) === head);

/** Heads of the scenes of the illustration, in time order. */
const HEADS = FRAMES.filter((f) => f.role === 'scene' && !f.joins).map((f) => f.n);
/** The name a scene gets when the author gave none (decision 16): «Сцена» and its number of three digits. */
export const sceneDefault = (i) => `Сцена ${String(i).padStart(3, '0')}`;

/**
 * Name of the scene of a frame as the parser gives it (decision 16): «Сцена 00#», numbered by the order of the new scenes
 * in the recording, so a move of a row does not rename it.
 * @param {number} n frame number
 * @returns {string}
 */
export const sceneName = (n) => sceneDefault(HEADS.indexOf(headOf(FR[n])) + 1);

/**
 * The window title of the head of a scene without the common part, a repeat numbered «2»: the name the author takes
 * with one click instead of «Сцена 00#»; none without a title.
 * @param {number} n frame number
 * @returns {string|undefined}
 */
export const titleName = (n) => {
  const head = headOf(FR[n]);
  const f = FR[head];
  if (!f.title) return undefined;
  const base = f.title.replace(TITLE_PREFIX, '');
  const same = HEADS.filter((h) => FR[h].title === f.title);
  const i = same.indexOf(head);
  return i > 0 ? `${base} ${i + 1}` : base;
};

/**
 * The final frame (decision 11): the head of the last new scene. A variant of a scene made earlier is no new scene, so
 * the return to the desktop at the end leaves the final on the result.
 * @param {Record<number, number|null>} [joins] joins changed by the author
 * @param {object[]} [frames]
 * @returns {number|undefined}
 */
export function finalFrame(joins = {}, frames = FRAMES) {
  let last;
  for (const f of frames) if (f.role === 'scene' && headOf(f, joins) === f.n) last = f.n;
  return last;
}

/** Start and final marks of a frame row and a scene, the icons of the tree (decision 101). */
export const START_MARK = `<span role="img" aria-label="Старт" title="Старт: первая сцена записи" style="display:inline-flex;color:var(--ou-accent-default)">${ic('circle-play', 16)}</span>`;
export const FINAL_MARK = `<span role="img" aria-label="Финал" title="Финал: последняя новая сцена записи, «Завершить прогон» на входе" style="display:inline-flex;color:var(--ou-fg-muted)">${ic('circle-stop', 16)}</span>`;
/** Mark of the frame the image of its scene comes from, in a scene of several frames. */
export const IMAGE_MARK = `<span role="img" aria-label="Кадр сцены" title="Этот кадр используется в сцене" style="display:inline-flex;color:var(--ou-fg-muted)">${ic('image', 14)}</span>`;

/** Draft zone of a click (decision 5): about 80 × 28 CSS px around the point, × DPR on the scene (DPR 1 here). */
const DRAFT = { w: 80, h: 28 };
const draftOf = (e) => e.snap ?? { x: e.x - DRAFT.w / 2, y: e.y - DRAFT.h / 2, w: DRAFT.w, h: DRAFT.h };
/**
 * How the frame of a draft zone was found, for the properties and the frame rows.
 * @param {{snap?: object}} e click
 * @returns {string}
 */
export const boundsOf = (e) => (e.snap ? `рамка ${e.snap.w} × ${e.snap.h} по изображению` : `кнопку не нашли — рамка ${DRAFT.w} × ${DRAFT.h}`);

/**
 * Role tag of a frame.
 * @param {string} role key of ROLES
 * @returns {string}
 */
export const roleTag = (role) => tag(ROLES[role][2], ROLES[role][1]);

/**
 * Visits of the row a visit stands for: of its scene, or of its element (the same frame shown again).
 * @param {object} f visit
 * @param {object[]} rows
 * @returns {object[]}
 */
export const visitsOf = (f, rows = VISITS) => (f.role === 'scene' ? sceneVisits(headOf(f), rows) : rows.filter((x) => x.n === f.n && x.role === f.role));

/**
 * Tag «посещений N» of a row visited more than once: the returns are no rows, the count says they are in «Посещения».
 * @param {number} count
 * @returns {string}
 */
const visitsTag = (count) => (count < 2 ? '' : tag(`посещений ${count}`, 'neutral').replace('<span ', `<span title="Посещений: ${count} — по порядку прохода в «Посещениях» справа" `));

/**
 * Tag of a row in the list: the role of a frame that is no scene; «Кандидат» at a frame of the scene that is not the one
 * used in it; «посещений N» at a scene or an element visited several times; none for a scene of one visit (the row names
 * the scene).
 * @param {object} f row
 * @param {object[]} rows
 * @param {Record<number, number>} [image] the frame used in the scene, by head, when the author changed it
 * @returns {string}
 */
function frameTag(f, rows, image = {}) {
  if (f.role !== 'scene') return `${roleTag(f.role)}${visitsTag(visitsOf(f, rows).length)}`;
  const head = headOf(f);
  // A frame of the scene that is not the one used in it waits for the author's decision: the list marks it.
  const cand = (image[head] ?? head) !== f.n ? roleTag('variant') : '';
  return `${cand}${visitsTag(sceneVisits(head, rows).length)}`;
}

/** The file of a frame in the archive of the recording, `frames/0001.png` without the folder. */
export const frameFile = (n) => `${String(n).padStart(4, '0')}.png`;

/**
 * Two lines of a row of the frame list: the name the row stands for — the name of the scene, the author's or the one
 * proposed by the window title, or «Элемент» — and under it, smaller, the files of the recording it is made of with the
 * time.
 * @param {string} name
 * @param {string} files
 * @returns {string}
 */
const twoLines = (name, files) => `<span class="tb-simed-reclabel"><span>${name}</span><span class="ou-text ou-text--caption ou-text--tone-muted">${files}</span></span>`;

/**
 * The rows as a tree: an element (a fragment, a wheel series) hangs under the last scene row before it; the frames of
 * one wheel series make one element.
 * @param {object[]} rows the rows of the list, in the order they stand
 * @returns {Array<{f: object, kids: object[][]}>}
 */
function treeOf(rows) {
  const tops = [];
  for (const f of rows) {
    const parent = tops.length ? tops[tops.length - 1] : undefined;
    // A candidate of an element (a frame of a window already open) makes no element of its own.
    if (f.role === 'layer' && f.joins) continue;
    if ((f.role === 'layer' || f.role === 'scroll') && parent?.f.role === 'scene') {
      const last = parent.kids[parent.kids.length - 1];
      if (f.role === 'scroll' && last?.[0].role === 'scroll' && !f.ret) last.push(f);
      else parent.kids.push([f]);
    } else tops.push({ f, kids: [] });
  }
  return tops;
}

/** The name an element gets when the author gave none: «Элемент» and its number of three digits. */
export const elementName = (i) => `Элемент ${String(i).padStart(3, '0')}`;

/**
 * The names the parser gives to the elements of a recording: «Элемент 001», «Элемент 002» and so on, in the order of
 * the recording. A frame shown again on a return keeps the name of its element.
 * @param {object[]} rows the rows of the recording, in its order
 * @param {number} [from=1] the first free number: an import into a scenario continues its numbering
 * @returns {Record<number, string>} the name by the first frame of an element
 */
export function elementNames(rows, from = 1) {
  const names = {};
  let i = from;
  for (const t of treeOf(rows)) for (const k of t.kids) if (!names[k[0].n]) names[k[0].n] = elementName(i++);
  return names;
}

/**
 * The name the parser gives to the element of a frame, as the list shows it.
 * @param {number} n the first frame of the element
 * @param {{frames?: object[], roles?: Record<number, string>}} [o] frames other than the illustration ones; roles the
 *   author changed, by frame
 * @returns {string|undefined}
 */
export const autoElementName = (n, o = {}) => elementNames(rowsOf(o.frames).map((f) => (o.roles?.[f.n] ? { ...f, role: o.roles[f.n] } : f)))[n];

/**
 * The frame list of the import window, a tree. The top rows are the scenes in the order of the pass, each at its first
 * visit: a row of a scene is named by its scene, the file of the frame with the time goes to the second line; a frame
 * skipped keeps «Кадр N». A return to a saved image is no row (decision 4, 2026-12-25): the row of its scene or element
 * carries «посещений N», the visits are in «Посещения»; a visit selected there selects the row it belongs to.
 * The elements the parse made of frames — a fragment, the panorama of a wheel series — are child rows of the visit they
 * were taken on: «Элемент» with the role tag, the files in the second line; they fold and unfold under their scene, so
 * the pass still reads in order. The rows of the scene of the selected row are marked by a stripe; the row giving the
 * image of a scene of several rows has its mark. The selected row carries the grip: rows are dragged to another place
 * of the pass, Alt+↑↓ moves them by one; after a move a bar over the list says what follows from the order and returns
 * the order of the recording.
 * @param {{sel?: number, status?: Record<number, string>, parts?: Array<{title: string, meta: string, frames: number[], open?: boolean, sel?: boolean}>, go?: Record<number, string>, frames?: object[], image?: Record<number, number>, names?: Record<number, string>, roles?: Record<number, string>, order?: number[], moved?: number[], collapsed?: number[], rename?: Record<number, string>, elNames?: Record<number, string>}} [o]
 *   the selected row; a status tag instead of the role (the upload), by row; the parts of a recording of frames of
 *   different sizes; the state a row leads to; frames other than the illustration ones; the frame of the image by
 *   scene; the names of the scenes of another recording by head; roles the author changed, by frame; the order of the
 *   rows the author set, as row numbers of the recording; the rows the author moved; the scene rows whose elements are
 *   folded; names the author gave to scenes, by head; names the author gave to elements, by their first frame
 * @param {Record<number, {name: string, media: string, meta: string}>} [o.into] an import into an existing scenario: the
 *   scenes of the scenario the parser matched, by the head of the recording. Such a scene is the parent row, with its
 *   name, its image and the tag «в сценарии»; every frame of the recording that shows it hangs under it as a candidate
 * @param {Record<number, true>} [o.known] elements the parser matched with an element of the scenario, by first frame
 * @param {number[]} [o.also] more selected rows, by row: a selection made with Ctrl or Shift
 * @param {object[]} [o.rows] visits of a variant of the illustration recording, in place of `VISITS`: the rows keep
 *   the names, the start and the final of the illustration
 * @param {number} [o.fin] the head of the final scene, where it is not the one the rule gives; `0` — no scene row is
 *   the final, a return made the final is
 * @param {Record<number, {name: string}>} [o.retAs] returns the author made the final, by row: each is a new scene of
 *   its own, with the image of the scene it returns to
 * @param {string} [o.gripGo] the state a click on the grip of the selected row opens (the drag of the row)
 * @param {string} [o.moreGo] the state the «…» of the selected row opens
 * @param {string} [o.moreMenu] the menu open under the «…» of the selected row
 * @param {Record<number, string>} [o.pauses] pauses of the recording (`pause` and `resume` events), by the row they
 *   follow: the label of the separator line the list shows there
 * @returns {string}
 */
export function frameList(o = {}) {
  const base = (o.rows ?? rowsOf(o.frames)).map((f) => (o.roles?.[f.n] ? { ...f, role: o.roles[f.n] } : f));
  const rows = o.order ? o.order.map((v) => base.find((f) => f.v === v)) : base;
  const named = !o.frames;
  const fin = o.fin ?? (named ? finalFrame() : undefined);
  const cur = rows.find((f) => f.v === o.sel);
  // A return the author did not make a scene is shown by the row of its first visit: that row is the selected one.
  const isRet = (f) => f.ret && !o.retAs?.[f.v];
  const selV = cur && isRet(cur) ? rows.find((x) => !x.ret && x.n === cur.n && x.role === cur.role)?.v : o.sel;
  const isSel = (v) => v === selV || !!o.also?.includes(v);
  // The group of the selected row: its scene, or the element a selected candidate of an element belongs to.
  const selHead = cur?.role === 'scene' ? headOf(cur) : cur?.role === 'layer' && cur.joins ? `el${cur.joins}` : undefined;
  // The grip of the selected row: drag it to another place of the pass; Alt+↑↓ moves it by one row.
  const grip = (sel) => (sel && !o.status ? `<span class="tb-simed-recgrip" title="Перетащите строку на другое место прохода · Alt+↑↓ — на одну строку"${o.gripGo ? ` onclick="event.stopPropagation();showState(null,'${o.gripGo}')"` : ''}>${ic('grip-vertical', 14)}</span>` : '');
  // A moved row is marked by an icon, not a tag: the row keeps room for its name and its role.
  const moved = (v) => (o.moved?.includes(v) ? `<span role="img" aria-label="Перенесена" title="Строка перенесена · в записи — строка ${v}" style="display:inline-flex;color:var(--ou-warning-default)">${ic('arrow-up-down', 14)}</span>` : '');
  // The tree of the list. A scene row stands at the place of the first visit of the scene and shows the frame used in
  // it; the other frames of the scene — its candidates — hang under it with the elements; returns are no rows.
  const usedOf = (head) => o.image?.[head] ?? head;
  const tops = [];
  const parents = {};
  for (const f of rows) {
    if (isRet(f)) continue;
    const last = tops.length ? tops[tops.length - 1] : undefined;
    // A frame of a window already open over the same scene is a candidate of its element: it hangs under the element.
    if (f.role === 'layer' && f.joins) {
      const group = tops.flatMap((t) => t.kids).find((k) => k[0].n === f.joins);
      if (group) {
        group.push(f);
        continue;
      }
    }
    // A fragment cut from a frame of a scene of the scenario hangs under that scene, wherever the row stands.
    if (f.role === 'layer' && f.over && o.into?.[f.over]) {
      if (!parents[f.over]) tops.push((parents[f.over] = { f: { ...f, role: 'scene' }, kids: [], at: f, into: o.into[f.over] }));
      parents[f.over].kids.push([f]);
    } else if ((f.role === 'layer' || f.role === 'scroll') && last?.f.role === 'scene') {
      const prev = last.kids[last.kids.length - 1];
      if (f.role === 'scroll' && prev?.[0].role === 'scroll' && !f.ret) prev.push(f);
      else last.kids.push([f]);
    } else if (f.role === 'scene' && !f.ret) {
      const head = headOf(f);
      if (o.into?.[head]) {
        // A scene of the scenario: its image stays until the author uses a frame of the recording in it.
        if (!parents[head]) tops.push((parents[head] = { f, kids: [], at: f, into: o.into[head] }));
        parents[head].kids.push([f]);
        continue;
      }
      if (!parents[head]) {
        const used = rows.find((x) => x.role === 'scene' && !x.ret && x.n === usedOf(head)) ?? f;
        parents[head] = { f: used, kids: [], at: f };
        tops.push(parents[head]);
      }
      if (usedOf(head) !== f.n) parents[head].kids.push([f]);
    } else tops.push({ f, kids: [] });
  }
  // The new scenes of another recording, in its order: «Сцена 00#» when it names none.
  const otherHeads = base.filter((f) => f.role === 'scene' && !f.ret && headOf(f) === f.n && !o.into?.[f.n]).map((f) => f.n);
  // Elements are numbered in the order of the recording, not of the list: a move does not rename them.
  const auto = elementNames(base);
  const sceneRow = (f, kids, at, into) => {
    const head = f.role === 'scene' ? headOf(f) : undefined;
    if (into) {
      const childSel = kids.some((k) => k.some((x) => x.v === selV));
      return node({
        label: twoLines(into.name, into.meta), thumb: IMG(into.media), tags: tag('в сценарии', 'neutral'), noAdd: true,
        kids: kids.map((k) => (k[0].role === 'scene' ? candidateRow(k[0], head) : elementRow(k))).join(''), open: childSel || !o.collapsed?.includes(f.v),
      });
    }
    // A scene of several frames: the frame giving its image is marked, its other frames are candidates under it.
    const many = head !== undefined && new Set(sceneVisits(head, rows).filter((x) => !x.ret).map((x) => x.n)).size > 1;
    const img = many && !f.ret && (o.image?.[head] ?? head) === f.n ? IMAGE_MARK : '';
    // A return the author made the final is a new scene of its own: the image of the scene it returns to, its own name.
    const own = f.ret ? o.retAs?.[f.v] : undefined;
    const mark = own ? FINAL_MARK : named && !f.ret && head !== undefined ? `${head === 1 ? START_MARK : ''}${head === fin ? FINAL_MARK : ''}` : '';
    const tags = `${mark}${img}${moved(f.v)}${o.status?.[f.v] ?? (own ? roleTag('scene') : frameTag(f, rows, o.image))}`;
    const sib = many && head === selHead && selV !== f.v ? 'tb-simed-recsib' : '';
    const name = own ? own.name : f.role === 'scene' ? (o.rename?.[head] ?? (named ? sceneName(f.n) : o.into?.[head]?.name ?? o.names?.[head] ?? sceneDefault(otherHeads.indexOf(head) + 1))) : `Кадр ${f.n}`;
    const childSel = kids.some((k) => k.some((x) => x.v === selV));
    return node({
      label: twoLines(name, `${frameFile(f.n)} · ${f.t}`), thumb: IMG(f.media), tags, sel: isSel(f.v), noAdd: true,
      go: o.go?.[f.v], cls: sib, trail: grip(isSel(f.v)), moreGo: o.moreGo, moreMenu: o.moreMenu,
      kids: kids.length ? kids.map((k) => (k[0].role === 'scene' ? candidateRow(k[0], head) : elementRow(k))).join('') : undefined, open: kids.length && (childSel || !o.collapsed?.includes(f.v)),
    });
  };
  // An element row: its name (the author's or «Элемент 00#»), the role tag, the files it is made of and their time.
  const elementRow = (all) => {
    // The candidates of an element hang under its row; the files and the time of the row are of its own frames.
    const cands = all.filter((x) => x.role === 'layer' && x.joins);
    const group = all.filter((x) => !cands.includes(x));
    const f = group[0];
    const sel = group.some((x) => isSel(x.v));

    const tags = `${moved(f.v)}${o.known?.[f.n] ? tag('в сценарии', 'neutral') : ''}${o.status?.[f.v] ?? frameTag(f, rows)}`;
    // A wheel series starts on the frame of its scene: the panorama is made of that frame and the frames of the series.
    const time0 = group.length > 1 ? group[group.length - 1].t : '';
    const files = f.role === 'scroll' && f.series ? f.series.map(frameFile) : group.map((x) => x.n).map(frameFile);
    const from = f.role === 'scroll' && f.series ? rows.find((x) => x.n === f.series[0])?.t ?? f.t : f.t;
    const time = time0 || from !== f.t ? `${from}–${time0 || f.t}` : f.t;
    return node({
      label: twoLines(o.elNames?.[f.n] ?? auto[f.n], `${files.length > 2 ? `${files[0]}–${files[files.length - 1]}` : files.join(', ')} · ${time}`), thumb: IMG(f.layer?.media ?? f.media), tags, sel, noAdd: true, go: o.go?.[f.v], trail: grip(sel), moreGo: o.moreGo, moreMenu: o.moreMenu,
      kids: cands.length ? cands.map((c) => candidateRow(c, `el${f.n}`)).join('') : undefined, open: cands.length > 0,
    });
  };
  // A candidate row: «Кадр N», its file and time, the tag «Кандидат»; the frames of the scene of the selected row are
  // marked with the stripe, as the visits of the scene are.
  const candidateRow = (f, head) => {
    const sel = isSel(f.v);
    const sib = head === selHead && !sel ? 'tb-simed-recsib' : '';
    return node({ label: twoLines(`Кадр ${f.n}`, `${frameFile(f.n)} · ${f.t}`), thumb: IMG(f.layer?.media ?? f.media), tags: `${moved(f.v)}${o.status?.[f.v] ?? roleTag('variant')}`, sel, noAdd: true, go: o.go?.[f.v], cls: sib, trail: grip(sel), moreGo: o.moreGo, moreMenu: o.moreMenu });
  };
  // A pause of the recording is a line of the list where it happened: what the participant did then is unknown.
  const pause = (v) => (o.pauses?.[v] ? node({ label: o.pauses[v], icon: 'circle-pause', noAdd: true, cls: 'tb-simed-recpause' }) : '');
  const tree = (list) => list.map((x) => `${sceneRow(x.f, x.kids, x.at, x.into)}${pause(x.f.v)}`).join('');
  const body = o.parts
    ? o.parts.map((p) => node({ label: p.title, meta: p.meta, open: p.open !== false, sel: p.sel, noAdd: true, icon: 'monitor', kids: tree(tops.filter((x) => p.frames.includes(x.f.n))) })).join('')
    : tree(tops);
  // After a move the order is the author's: the bar says what follows from it and returns the order of the recording.
  const bar = o.order ? `<div class="tb-simed-recorder">${col(`${txt('Порядок строк изменён', 'body-s')}${txt('По нему — старт, финал и порядок вех маршрута; переходы — как в записи', 'caption tone-muted')}<a class="ou-text ou-text--caption" href="?state=rec-reorder-many" onclick="showState(null,'rec-reorder-many');return false">Ctrl или Shift — перенести несколько строк</a>`, 0)}${ibtn('rotate-ccw', 'Вернуть порядок записи', { s: 's', go: 'rec-import' })}</div>` : '';
  return `${bar}<ul class="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Кадры записи">${body}</ul>`;
}

/**
 * The selected frame as the recording has it: the screenshot, numbered clicks with their draft zones, the wheel point,
 * the windows of the target family, a foreign window over the frame, the found difference.
 * @param {object} f frame
 * @param {{zones?: boolean, scrollArea?: number[], layerFrom?: {x: number, y: number, w: number, h: number}, cut?: {x: number, y: number, w: number, h: number}, selZone?: number, zoneAt?: {x: number, y: number, w: number, h: number}, selField?: boolean, added?: Array<{x: number, y: number, w: number, h: number}>, addedFields?: Array<{x: number, y: number, w: number, h: number}>, selAddedField?: boolean, addedFieldGo?: string, addedFieldTagAbove?: boolean, cutPlain?: boolean, zoneGo?: Object<number, string>, fieldGo?: string, drawing?: {x: number, y: number, w: number, h: number, kind: string}, extraPlaces?: Array<{x: number, y: number, w: number, h: number}>, selAdded?: boolean, addedGo?: string}} [o]
 *   `added` — zones the author drew in the import window: no click behind them, so no number and no point;
 *   `selAdded` selects the first of them, with the handles; `addedGo` — the state a click on it opens;
 *   `addedFields` — places of fields the author drew there: no text series behind them; `selAddedField` selects the
 *   first of them, with the handles; `addedFieldGo` — the state a click on it opens;
 *   `addedFieldTagAbove` puts its tag over it, where the space below is taken by buttons; `cutPlain` draws the frame of
 *   the fragment without its handles, while something inside it is selected; `zoneGo` — the state a click on a draft zone
 *   opens, by the number of its click; `fieldGo` — the state a click on the found place of a field opens; `drawing` — a
 *   zone or a place of a field being drawn: the outline under the pointer, its size and the crosshair at its corner,
 *   `drawing.go` — the state a click on it opens (the release of the drag);
 *   `extraPlaces` — found places of fields of the same scene from another visit (a return shows the whole scene);
 *   `crop` — the fragment is cut: only the part inside `cut` is shown, fitted into the column, and what is drawn on it
 *   (zones and places of fields added on the fragment) stands in its place on that part
 *   draw the draft zones; the scroll area found by the series; a layer found by the difference of frames (Wayland);
 *   the frame of a fragment, selected with its handles: the author moves and resizes it on the frame (the scroll area
 *   carries the same handles); the click whose
 *   draft zone is selected — it gets the handles, the author fits its outline before the import; the outline the
 *   author gave that zone; the place of the field of the text series is selected, with the handles
 * @returns {string}
 */
export function frameView(f, o = {}) {
  const { zones = true } = o;
  const at = (x, y, inner) => `<span class="tb-simed-recat" style="${box(x, y, 0, 0)}">${inner}</span>`;
  const img = `<img class="tb-simed-el" src="${IMG(f.media)}" alt="" style="${box(0, 0, 1920, 1200)}" />`;
  const layer = [f.layer, f.extra].filter(Boolean).map((l) => `<img class="tb-simed-el" src="${IMG(l.media)}" alt="" style="${box(l.x, l.y, l.w, l.h)}" />`).join('');
  const modal = f.modal && !o.cut ? `<div class="tb-simed-recwin" style="${box(f.modal.x, f.modal.y, f.modal.w, f.modal.h)}"><span class="tb-simed-zone__tag">${tag(`окно по затемнению · ${f.modal.w} × ${f.modal.h}`, 'info')}</span></div>` : '';
  const win = f.win && !o.cut ? `<div class="tb-simed-recwin" style="${box(f.win.x, f.win.y, f.win.w, f.win.h)}"><span class="tb-simed-zone__tag">${tag(`${f.win.kind} · ${f.win.w} × ${f.win.h}`, 'info')}</span></div>` : '';
  const found = o.layerFrom ? `<div class="tb-simed-recwin tb-simed-recwin--diff" style="${box(o.layerFrom.x, o.layerFrom.y, o.layerFrom.w, o.layerFrom.h)}"><span class="tb-simed-zone__tag">${tag(`отличие от кадра ${o.layerFrom.of} · ${o.layerFrom.w} × ${o.layerFrom.h}`, 'warning')}</span></div>` : '';
  const obscured = f.obscured ? `<div class="tb-simed-stitch__cut" style="${box(f.obscured.x, f.obscured.y, f.obscured.w, f.obscured.h)}"><span class="tb-simed-zone__tag">${tag(`чужое окно поверх · ${f.obscured.w} × ${f.obscured.h}`, 'warning')}</span></div>` : '';
  const diff = f.diff && o.diff !== false ? `<div class="tb-simed-recwin tb-simed-recwin--diff" style="${box(f.diff.x, f.diff.y, f.diff.w, f.diff.h)}"><span class="tb-simed-zone__tag tb-simed-recwin__tag--below">${tag(`отличие от кадра ${f.diff.of} · ${f.diff.w} × ${f.diff.h}`, 'warning')}</span></div>` : '';
  const cut = o.cut ? `<div class="tb-simed-recwin tb-simed-recwin--cut" style="${box(o.cut.x, o.cut.y, o.cut.w, o.cut.h)}">${o.cutPlain ? '' : HANDLES}<span class="tb-simed-zone__tag">${tag(`фрагмент · ${o.cut.w} × ${o.cut.h}`, 'accent')}</span></div>` : '';
  // The scroll area found by the series carries the handles: the author fits it before the import, as a fragment.
  const area = o.scrollArea ? `<div class="tb-simed-stitch__area" style="${box(...o.scrollArea)}">${HANDLES}<span class="tb-simed-zone__tag">${tag(`Прокручиваемая область · ${o.scrollArea[2]} × ${o.scrollArea[3]}`, 'accent')}</span></div>` : '';
  const added = (o.added ?? []).map((z, i) => {
    const sel = o.selAdded && i === 0;
    const label = sel ? tag(`зона · ${z.w} × ${z.h}`, 'accent') : tag('Зона · добавлена', 'neutral');
    const go = o.addedGo ? ` onclick="showState(null,'${o.addedGo}')"` : '';
    return `<div class="tb-simed-zone${sel ? ' is-selected' : ''}"${go} style="${box(z.x, z.y, z.w, z.h)}" title="Зона, добавленная автором: без реакции, реакция — после импорта">${sel ? HANDLES : ''}<span class="tb-simed-zone__tag tb-simed-recwin__tag--below">${label}</span></div>`;
  }).join('');
  const addedFields = (o.addedFields ?? []).map((z, i) => {
    const sel = o.selAddedField && i === 0;
    const label = sel ? tag(`Поле 2 · ${z.w} × ${z.h}`, 'accent') : tag('Поле 2 · добавлено', 'neutral');
        const go = o.addedFieldGo ? ` onclick="showState(null,'${o.addedFieldGo}')"` : '';
    return `<div class="tb-simed-field${sel ? ' is-selected' : ''}"${go} style="${box(z.x, z.y, z.w, z.h)}" title="Место поля, добавленное автором: вид «Текст», значение — после импорта">${sel ? HANDLES : ''}<span class="tb-simed-zone__tag${o.addedFieldTagAbove ? '' : ' tb-simed-recwin__tag--below'}">${label}</span></div>`;
  }).join('');
  const dr = o.drawing;
  const drawing = dr ? `<div class="${dr.kind === 'field' ? 'tb-simed-field' : 'tb-simed-zone'} is-selected" style="${box(dr.x, dr.y, dr.w, dr.h)}"${dr.go ? ` onclick="showState(null,'${dr.go}')" title="Отпустите — рамка готова"` : ''}><span class="tb-simed-zone__tag tb-simed-recwin__tag--below">${tag(`${dr.w} × ${dr.h}`, 'accent')}</span></div>${at(dr.x + dr.w, dr.y + dr.h, `<span class="tb-simed-num tb-simed-num--derived" title="Указатель: тянется рамка">${ic('crosshair', 12)}</span>`)}` : '';
  const extraPlaces = (o.extraPlaces ?? []).map((p) => `<div class="tb-simed-field tb-simed-field--draft"${o.fieldGo ? ` onclick="showState(null,'${o.fieldGo}')"` : ''} style="${box(p.x, p.y, p.w, p.h)}" title="Место поля той же сцены, найденное на первом посещении"></div>`).join('');
  const ev = (f.events ?? []).map((e) => {
    if (e.k === 'click') {
      const sel = o.selZone === (e.merge ?? e.n);
      const d = sel && o.zoneAt ? o.zoneAt : draftOf(e);
      // The number stands at the corner of the draft zone, as on any zone; the point of the click is a dot inside it.
      const num = `<span class="tb-simed-num" title="Клик ${e.n}: ${esc(e.label)}">${e.n}</span>`;
      // The selected draft zone carries the handles: its outline is fitted here, before the import.
      const handles = sel ? `${HANDLES}<span class="tb-simed-zone__tag tb-simed-recwin__tag--below">${tag(`зона ${e.merge ?? e.n} · ${d.w} × ${d.h}`, 'accent')}</span>` : '';
      return zones
        ? `<div class="tb-simed-zone tb-simed-zone--draft${sel ? ' is-selected' : ''}"${!sel && o.zoneGo?.[e.merge ?? e.n] ? ` onclick="showState(null,'${o.zoneGo[e.merge ?? e.n]}')"` : ''} style="${box(d.x, d.y, d.w, d.h)}" title="Заготовка зоны ${e.n}: ${boundsOf(e)}">${num}${handles}</div>${at(e.x, e.y, '<span class="tb-simed-recdot"></span>')}`
        : at(e.x, e.y, num);
    }
    // A click into a field just before a text series is its focus: no zone, only the point the place is searched from.
    // A click before the series outside the changed area: not a hint, a draft zone of its own without a reaction.
    if (e.k === 'focusMiss') return zones ? `<div class="tb-simed-zone tb-simed-zone--draft" style="${box(e.snap.x, e.snap.y, e.snap.w, e.snap.h)}" title="Заготовка зоны: клик в подпись поля перед вводом"><span class="tb-simed-zone__tag tb-simed-recwin__tag--below">${tag('клик вне поля', 'warning')}</span></div>${at(e.x, e.y, '<span class="tb-simed-recdot"></span>')}` : '';
    // An autocomplete list (decision 13, addendum 2026-12-24): the area that appeared after a text series and went
    // away after the next click; the click on it picks a value — a point, no zone.
    if (e.k === 'pick') return `${e.area ? `<div class="tb-simed-recwin tb-simed-recwin--diff" style="${box(e.area.x, e.area.y, e.area.w, e.area.h)}"><span class="tb-simed-zone__tag">${tag(`автодополнение · ${e.area.w} × ${e.area.h}`, 'warning')}</span></div>` : ''}${at(e.x, e.y, '<span class="tb-simed-recdot" title="Клик по автодополнению: выбор значения, зоны нет"></span>')}`;
    if (e.k === 'focus') return zones ? at(e.x, e.y, '<span class="tb-simed-recdot" title="Клик в поле перед вводом: от этой точки искали место поля"></span>') : '';
    if (e.k === 'wheel') return at(e.x, e.y, `<span class="tb-simed-num tb-simed-num--derived" title="Колесо: ${e.count} деления">${ic('mouse', 12)}</span>`);
    // The selected place of a field carries the handles, as a draft zone does.
    if (e.k === 'text' && e.place && zones) return `<div class="tb-simed-field tb-simed-field--draft${o.selField ? ' is-selected' : ''}"${!o.selField && o.fieldGo ? ` onclick="showState(null,'${o.fieldGo}')"` : ''} style="${box(e.place.x, e.place.y, e.place.w, e.place.h)}" title="Место поля по разнице кадров: ввод ${e.len} символов">${o.selField ? `${HANDLES}<span class="tb-simed-zone__tag tb-simed-recwin__tag--below">${tag(`Поле 1 · ${e.place.w} × ${e.place.h}`, 'accent')}</span>` : ''}</div>`;
    return '';
  }).join('');
  const inner = `${img}${layer}${area}${modal}${win}${found}${obscured}${diff}${extraPlaces}${ev}${added}${addedFields}${drawing}`;
  if (o.crop && o.cut) {
    // The whole frame stays under a window of the size of the cut: the part outside is clipped, not dropped, so
    // «Полный кадр» shows the same frame again.
    const c = o.cut;
    const p = (v) => `${(v * 100).toFixed(3)}%`;
    return `<div class="wf-simed__view"><div class="tb-simed-canvas tb-simed-canvas--cut" style="--tb-cut-ar:${(c.w / c.h).toFixed(4)};--tb-cut-w:${c.w}px"><div class="tb-simed-cut__frame" style="left:${p(-c.x / c.w)};top:${p(-c.y / c.h)};width:${p(1920 / c.w)};height:${p(1200 / c.h)}">${inner}</div></div></div>`;
  }
  return `<div class="wf-simed__view"><div class="tb-simed-canvas">${inner}${cut}</div></div>`;
}

/** Why a Tab gave no step of the order (stage И5, task Р30). */
const TAB_MISS = {
  unknown: 'рамка ушла на место, где не кликали и не вводили, его нет среди мест сцены',
  ambiguous: 'изменилось несколько мест сцены, куда ушёл фокус — не ясно',
  screen: 'изменился почти весь кадр, куда ушёл фокус — не видно',
  unchanged: 'кадр после нажатия тот же, куда ушёл фокус — не видно',
};

/**
 * What happens on a frame, as rows of the properties: an event, what it becomes in the scenario.
 * @param {object} f frame
 * @param {{fin?: number, finRow?: number}} [o] a final other than the rule gives: the head of the final scene and the
 *   row the final is reached on (a return the author made the final). A key event names its target with `toName` when
 *   the target is no scene the parser named
 * @returns {string}
 */
export function eventRows(f, o = {}) {
  const target = (n) => `«${sceneName(n)}»`;
  // Actions on the final scene and after it give no zones (decision 11); a variant of the final scene is the final.
  const fin = o.fin ?? finalFrame();
  const finRow = o.finRow ?? VISITS.find((x) => x.n === fin && !x.ret).v;
  const afterFinal = (f.v ?? f.n) >= finRow;
  const finalWhy = headOf(f) === fin && (f.n !== fin || f.ret) ? 'на финальной сцене' : 'после финала';
  const line = (icon, what, becomes) => row(`<span class="tb-simed-phead__ico">${ic(icon, 16)}</span>${col(`${txt(what, 'body-s')}${txt(becomes, 'caption tone-muted')}`, 0)}`, 'ou-stack--ai-start');
  const rows = (f.events ?? []).map((e) => {
    if (e.k === 'click') {
      if (afterFinal) return line('mouse-pointer-click', `Клик ${e.n} · ${e.label}`, `${finalWhy}: в сценарий не входит, строка отчёта`);
      // A click shows an element, hides the element it was made on (back to the scene under it) or leads to a scene.
      const el = (n) => `«${autoElementName(n) ?? `слой кадра ${n}`}»`;
      const act = e.show ? `реакция «Показать» ${el(e.show)}` : f.role === 'layer' && e.to === f.over ? `реакция «Скрыть» ${el(f.n)}` : `переход на сцену ${target(e.to)}`;
      const goes = e.merge
        ? `та же рамка, что у клика ${e.merge}: одна зона · ${act} · вторая веха маршрута`
        : `зона ${e.n}${f.role === 'layer' ? ' на фрагменте' : ''} · ${act} · ${boundsOf(e)} · веха маршрута`;
      return line('mouse-pointer-click', `Клик ${e.n} · ${e.label}`, goes);
    }
    if (e.k === 'wheel') return line('mouse', `Колесо · ${e.count} деления, ${e.t}`, `серия прокрутки: кадры ${e.frames.join(', ')} · панорама на этой сцене`);
    // A control key gives what a click with the same result gives (decision 8, addendum 2026-12-24). A key has no place
    // on the frame, so a key pressed on a window over the scene is a binding of the scene with the condition «the
    // element is visible»: without it the key would act on the scene without the window too.
    if (e.k === 'key') {
      if (afterFinal) return line('keyboard', `Клавиша ${e.keys}, ${e.t}`, `${finalWhy}: в сценарий не входит, строка отчёта`);
      const on = f.role === 'layer' ? ` на сцене «${sceneName(f.over)}» · условие: виден «${autoElementName(f.n)}»` : '';
      return line('keyboard', `Клавиша ${e.keys}, ${e.t}`, `сочетание ${e.keys}${on} · переход на сцену ${e.toName ? `«${e.toName}»` : target(e.to)} · веха маршрута`);
    }
    if (e.k === 'focusMiss') return line('mouse-pointer-click', `Клик в подпись поля, ${e.t}`, 'вне изменившейся области: подсказкой поиска не стал · заготовка зоны без реакции — экран не сменился');
    if (e.k === 'focus') return line('mouse-pointer-click', `Клик в поле, ${e.t}`, 'фокус поля перед вводом: зоны не даёт · от этой точки искали место поля');
    if (e.k === 'text') return line('text-cursor-input', `Ввод текста · ${e.len} символов, ${e.t}`, e.place ? `место поля «${e.name ?? 'Поле 1'}» ${e.by ?? 'по разнице кадров вокруг клика в поле'} · значения нет: запись без --text · веха «Любое значение»` : 'в отчёт: область ввода не нашлась');
    // Tab inside one form (decision 8, addendum 2026-12-24): only the focus ring moved, so no binding, no milestone.
    // Where the ring went is matched to the known places of the scene (stage И5, task Р30); a miss says why.
    if (e.k === 'tab') {
      const step = e.to ? `порядок обхода: «${e.from}» → «${e.to}»` : `шаг порядка обхода не найден: ${TAB_MISS[e.miss]}`;
      return line('keyboard', `Клавиша Tab, ${e.t}`, `экран не сменился, сдвинулась только рамка фокуса: сочетания и вехи нет · ${step}`);
    }
    if (e.k === 'suggest') return line('list', `Автодополнение, ${e.t}`, `область ${e.area.w} × ${e.area.h} под полем появилась после ввода и исчезла после клика: слоем не становится`);
    if (e.k === 'pick') return line('mouse-pointer-click', `Клик по автодополнению, ${e.t}`, `выбор значения: зоны не даёт, конец ввода в «${e.field}» · в отчёт: выбор из автодополнения не импортируется`);
    if (e.k === 'outside') return line('mouse-pointer-2', `Клик вне окна системы, ${e.t}`, 'в отчёт: зоны не даёт');
    return '';
  }).join('');
  return rows || txt('Событий на кадре нет', 'body-s tone-muted');
}

/**
 * The role select of a frame; open — the list of the roles with the current one marked.
 * @param {string} role current role
 * @param {boolean} [open]
 * @param {Object<string, string>} [go] state a click on a role option opens, by role key
 * @returns {string}
 */
export function roleSelect(role, open, go = {}) {
  const opt = (k) => `<li role="option" aria-selected="${k === role}" class="ou-select__opt${k === role ? ' is-selected' : ''}"${go[k] ? ` onclick="showState(null,'${go[k]}')"` : ''}>${col(`${txt(ROLES[k][0], 'body-s')}${txt(ROLE_HINT[k], 'caption tone-muted')}`, 0)}</li>`;
  const menu = open ? `<div class="ou-select__menu"><ul class="ou-select__list" role="listbox" aria-label="Роль кадра">${ROLE_ORDER.map(opt).join('')}</ul></div>` : '';
  return `<div class="ou-select ou-field--s ou-field--full${open ? ' wf-open-static' : ''}"><button type="button" class="ou-select__trigger" aria-label="Роль кадра"${open ? ' aria-expanded="true"' : ''}><span class="ou-select__value">${ROLES[role][0]}</span><svg class="ou-select__chev" width="14" height="14"><use href="#i-chevron-down"/></svg></button>${menu}</div>`;
}

/**
 * Two-column key-value list.
 * @param {Array<[string, string]>} rows
 * @returns {string}
 */
export const kv = (rows) => `<div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:auto minmax(0,1fr);column-gap:var(--ou-space-4)">${rows.map(([a, b]) => txt(a, 'body-s tone-muted') + txt(b, 'body-s')).join('')}</div>`;

/**
 * The import window (decision 3): a full-size modal, as the image preview of the gallery. Three columns — the frame
 * list, the selected frame, its properties — under a strip with the device; the foot sums up what «Импортировать» makes.
 * @param {{desc?: string, strip?: string, list: string, center: string, side: string, sum: string, foot?: string, close?: string, banner?: string, importGo?: string, narrow?: boolean}} o — `importGo`: the state «Импортировать» leads to, `rec-progress` by default;
 *   `narrow`: the window of 1280 px, the list folded to a rail of miniatures with role tags
 * @returns {string}
 */
export function importWindow(o) {
  const desc = o.desc ?? `${REC.file} · ${REC.os}, ${REC.target} · кадров ${FRAMES.length} · ${REC.duration} · рекордер ${REC.recorder}`;
  const close = o.close ?? 'rec-start';
  const foot = o.foot ?? `${btn('Отмена', { go: close })}${btn('Импортировать', { v: 'primary', icon: 'check', go: o.importGo ?? 'rec-progress' })}`;
  // The column of a scene frame has three places: the properties of the row stand still, the visits take the free
  // height and scroll, the image of the scene with what tells the selected frame from it stands at the foot. Without a
  // scene block the column is the properties alone and scrolls as a whole.
  const at = o.side.indexOf(PART.visits);
  const cut = (a, b) => o.side.slice(o.side.indexOf(a) + a.length, o.side.indexOf(b));
  const block = at >= 0;
  const props = block ? o.side.slice(0, at) + o.side.slice(o.side.indexOf(PART.end) + PART.end.length) : o.side;
  const visits = block ? cut(PART.visits, PART.scene) : '';
  const scene = block ? cut(PART.scene, PART.end) : '';
  return `<div class="ou-modal-root"><div class="ou-modal__backdrop"></div><div class="ou-modal ou-modal--xl tb-simed-preview tb-simed-recmodal" role="dialog" aria-label="Импорт записи прохода">
<div class="ou-modal__head ou-modal__head--icon"><span class="ou-modal__icon ou-modal__icon--info">${ic('film', 20)}</span><div class="ou-modal__head-text"><h2 class="ou-modal__title">Импорт записи прохода</h2><p class="ou-modal__desc">${desc}</p></div><button type="button" class="ou-modal__close" aria-label="Закрыть (Esc)" onclick="showState(null,'${close}')">${ic('x', 18)}</button></div>
<div class="ou-modal__body tb-simed-preview__body"><div class="tb-simed-recimport">${o.banner ?? ''}${o.strip ?? ''}<div class="tb-simed-recimport__cols"><div class="tb-simed-recimport__grid${o.narrow ? ' is-narrow' : ''}">
<div class="tb-simed-recimport__list">${o.narrow ? `<div class="tb-simed-recrailhead">${ibtn('panel-left-open', 'Развернуть список поверх кадра', { s: 's' })}${txt('Строк 10', 'caption tone-muted')}</div>` : ''}${o.list}</div>
<div class="tb-simed-recimport__frame">${o.center}</div>
<div class="tb-simed-recimport__side${block ? ' has-block' : ''}"><div class="tb-simed-recimport__props">${props}</div>${block ? `<div class="tb-simed-recimport__visits">${visits}</div><div class="tb-simed-recimport__scene">${scene}</div>` : ''}</div>
</div></div></div></div>
<div class="ou-modal__foot ou-modal__foot--between">${o.sum.startsWith('<') ? o.sum : txt(o.sum, 'body-s tone-muted')}${row(foot)}</div>
</div></div>`;
}

/**
 * Strip of the device the frames go to (decision 6), with the counts of the scenes and the roles.
 * @param {string} device markup of the device part
 * @param {Record<string, number>} counts counts by key of ROLES
 * @returns {string}
 */
export function deviceStrip(device, counts) {
  const tags = COUNT_ORDER.filter((k) => counts[k]).map((k) => tag(`${ROLES[k][2]} · ${counts[k]}`, ROLES[k][1])).join('');
  return row(`${device}${grow}<span class="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--wrap">${tags}</span>`, 'ou-stack--wrap');
}

/**
 * Counts of the rows: scenes (heads), variants of scenes made earlier, returns to a saved image, layers, scroll frames,
 * skipped frames.
 * @param {object[]} [frames]
 * @param {Record<number, string>} [roles] roles the author changed, by frame
 * @returns {Record<string, number>}
 */
export function roleCounts(frames, roles = {}) {
  const out = {};
  for (const f of rowsOf(frames)) {
    const role = roles[f.n] ?? f.role;
    const k = f.ret ? 'return' : (role === 'scene' || (role === 'layer' && f.joins)) && headOf(f) !== f.n ? 'variant' : role;
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

/**
 * A select whose options carry a thumbnail: the scenes a frame is compared with or laid over are picked by their image,
 * not by name alone; open — the list with the current one marked.
 * @param {string} value the shown value
 * @param {Array<{label: string, caption: string, media: string, on?: boolean}>} options
 * @param {{open?: boolean, label: string}} o open; the accessible name of the select
 * @returns {string}
 */
export function thumbSelect(value, options, o) {
  const opt = (x) => `<li role="option" aria-selected="${!!x.on}" class="ou-select__opt${x.on ? ' is-selected' : ''}">${row(`<img class="tb-simed-thumb" src="${IMG(x.media)}" alt="" />${col(`${txt(x.label, 'body-s')}${txt(x.caption, 'caption tone-muted')}`, 0)}`)}</li>`;
  const menu = o.open ? `<div class="ou-select__menu"><ul class="ou-select__list" role="listbox" aria-label="${o.label}">${options.map(opt).join('')}</ul></div>` : '';
  return `<div class="ou-select ou-field--s ou-field--full${o.open ? ' wf-open-static' : ''}"><button type="button" class="ou-select__trigger" aria-label="${o.label}"${o.open ? ' aria-expanded="true"' : ''}><span class="ou-select__value">${value}</span><svg class="ou-select__chev" width="14" height="14"><use href="#i-chevron-down"/></svg></button>${menu}</div>`;
}

/**
 * The field «Сцена» of a candidate to replace and of a fragment (decisions 3 and 4): the scene taken earlier in the
 * recording the frame is compared with, or the fragment lies over. Only scenes begun before the frame are offered; each
 * option shows the image of the scene, its frames and what the frame becomes for it.
 * @param {number} n frame number
 * @param {{kind: 'variant'|'layer', cur?: number, open?: boolean}} o the role of the frame; the head of the current
 *   scene; open
 * @param {string} [o.go] state a click on the select opens in the wireframe
 * @returns {string}
 */
export function baseSelect(n, o) {
  const cur = o.cur ?? headOf(FR[n]);
  const heads = HEADS.filter((h) => h < n);
  const frames = (h) => sceneFrames(h).map((f) => f.n).filter((k) => k !== n);
  const what = o.kind === 'layer' ? 'фрагмент ляжет поверх' : `кадр ${n} — кандидат на её изображение`;
  const options = heads.map((h) => ({ label: sceneName(h), caption: `${frames(h).length > 1 ? 'кадры' : 'кадр'} ${frames(h).join(', ')} · ${what}`, media: FR[h].media, on: h === cur }));
  const html = thumbSelect(sceneName(cur), options, { open: o.open, label: 'Сцена' });
  return o.go ? `<div onclick="showState(null,'${o.go}')">${html}</div>` : html;
}

/**
 * What was done on a visit, short: the clicks, keys, wheel and text of its events.
 * @param {{events?: object[]}} f row
 * @returns {string}
 */
const doneOn = (f) => (f.events ?? []).map((e) => (e.k === 'click' ? `клик ${e.label}` : e.k === 'key' ? `клавиша ${e.keys}` : e.k === 'wheel' ? 'колесо' : e.k === 'text' ? 'ввод текста' : '')).filter(Boolean).join(', ') || 'без действий';

/** Marks of the two parts of the scene block in the properties: the window gives each its own place in the column. */
const PART = { visits: '<!--rec-visits-->', scene: '<!--rec-scene-->', end: '<!--/rec-block-->' };

/**
 * The block of the scene of a row (decision 4), two parts. «Посещения» — every visit of the scene in the order of the
 * pass, one line each: time, first visit, return or candidate, what was done; the selected visit opens its events
 * under its line, the part takes the free height of the column and scrolls. Under it — the image of the scene: which
 * frame gives it and what tells the selected frame from it. A candidate is shown in the middle side by side with the
 * image of the scene, so the part has no preview of its own: it names the difference and holds «Использовать в сцене»
 * and «Вырезать элемент» — a part of the candidate becomes a hidden element of the scene. The frame giving the image
 * names its candidates; a scene of one image says there is nothing to choose. The returns are no rows of the list
 * (decision 4, 2026-12-25), so this part is where the author picks one: a click on a visit selects it. An element shown
 * again — the same window over the scene — has the part «Посещения» alone: its image is its frame.
 * @param {number} n the selected visit
 * @param {{image?: number, go?: string, cropGo?: string, diffs?: Record<number, string>, groups?: {frames: number[], note: string}[],
 *   rows?: object[], events?: string, visitGo?: Record<number, string>, actions?: string}} [o] the frame of the image;
 *   the state «Использовать в сцене» leads to; the state «Вырезать элемент» leads to; how a frame differs from the
 *   image; frames that differ from the image in the same area; rows of another recording; the events of the selected
 *   visit, when its rows are not of the main recording; the state a click on a visit leads to, by visit; commands of
 *   the selected visit under its events («Сделать финалом» of a return)
 * @returns {string}
 */
export function variantsBlock(n, o = {}) {
  const rows = o.rows ?? VISITS;
  const row0 = rows.find((f) => f.v === n);
  const head = headOf(row0);
  const image = o.image ?? head;
  const visits = visitsOf(row0, rows);
  const isScene = row0.role === 'scene';
  const imageRow = visits.find((f) => f.n === image && !f.ret);
  const single = visits.every((f) => f.n === image);
  // Two statuses of a frame of the scene: «сцена» — the frame used in the scene, «кандидат» — any other; a return
  // shows a frame already met.
  const kind = (f) => (f.ret ? tag('возврат', 'neutral') : !isScene ? tag('первое', 'neutral') : f.n === image ? tag('сцена', 'accent') : tag(`кандидат · кадр ${f.n}`, 'neutral'));
  // The events belong to a visit, not to the scene: the selected visit opens them under its line.
  const line = (f) => {
    const go = f.v !== n && o.visitGo?.[f.v] ? ` onclick="showState(null,'${o.visitGo[f.v]}')"` : '';
    const btnRow = `<button type="button" class="tb-simed-recvisit${f.v === n ? ' is-current' : ''}"${f.v === n ? ' aria-expanded="true" data-wf-scrollto' : ''}${go}>${txt(f.t, 'body-s')}${kind(f)}${txt(doneOn(f), 'body-s tone-muted')}</button>`;
    return f.v === n ? `${btnRow}<div class="tb-simed-recvisit__events">${o.events ?? eventRows(f)}${o.actions ? row(o.actions) : ''}</div>` : btnRow;
  };
  // Every visit is a line; the part takes the free height of the column and scrolls, the selected visit is kept in view.
  const list = ff(`Посещения · ${visits.length}`, `<div class="tb-simed-recvisits">${visits.map(line).join('')}</div>`);
  if (!isScene) return `${PART.visits}${list}${PART.scene}${PART.end}`;
  // What tells the selected frame from the image of the scene; frames that differ in the same area are named together,
  // so a long pass with the clock moving on every return reads as one kind of difference, not as many frames.
  const groups = (o.groups ?? []).filter((g) => !g.frames.includes(row0.n));
  const own = (o.groups ?? []).find((g) => g.frames.includes(row0.n));
  const same = row0.n === image;
  const candidates = [...new Set(visits.filter((f) => f.n !== image).map((f) => f.n))];
  // The frames of the other groups are a hint, not the choice: on a low screen it goes first.
  const others = groups.map((g) => `<span class="tb-simed-recscene__more">${txt(`Кадры ${g.frames.join(', ')} отличаются от первого кадра сцены, кадра ${head}, только одним: ${g.note}`, 'caption tone-muted')}</span>`).join('');
  const body = same
    ? single
      ? txt('У сцены одно изображение: возвраты показывают тот же экран, выбирать нечего', 'caption')
      : `${row(tag('В сцене', 'accent'))}${txt(`Кандидаты на замену: ${candidates.length > 1 ? 'кадры' : 'кадр'} ${candidates.join(', ')}`, 'caption')}`
    // Two lines and one button: the part stays short enough for a 768 px screen.
    : `${txt(`Кадр ${row0.n} отличается от него ${o.diffs?.[row0.n] ?? 'одной областью'}${own ? `; то же отличие — ${own.note} — у кадров ${own.frames.filter((k) => k !== row0.n).join(', ')}` : ''}`, 'caption')}${others}${row(`${btn('Использовать в сцене', { v: 'secondary', s: 's', icon: 'image', go: o.go })}${btn('Вырезать элемент', { v: 'secondary', s: 's', icon: 'crop', go: o.cropGo })}`, 'ou-stack--wrap')}${txt(`Кадр ${row0.n} станет кадром сцены, кадр ${image} — кандидатом · или часть кадра станет элементом сцены`, 'caption tone-muted')}`;
  const scene = ff(`В сцене — кадр ${image} · ${imageRow.t}`, col(body, 2));
  return `${PART.visits}${list}${PART.scene}${scene}${PART.end}`;
}

/**
 * A candidate to replace beside the frame used in its scene (decision 4): the two frames, each with its caption; the
 * areas where they differ are outlined on both. The middle of the window shows it at once for every frame of the role
 * «Кандидат на замену». Over the pair stands the switch of the loupe: while it is on, the loupe follows the pointer on
 * one frame and stands at the same point of the other, so a small difference is compared enlarged.
 * @param {object} a the frame used in the scene
 * @param {object} b the selected frame
 * @param {{x: number, y: number, w: number, h: number}} d the difference
 * @param {{loupe?: {x: number, y: number, k: number}, inLabel?: string}} [o] the loupe: its point on the frames, in pixels
 *   of the scene, and the enlargement; the caption of the frame in use, «в элементе» for a candidate of an element
 * @returns {string}
 */
export function compareView(a, b, d, o = {}) {
  const L = o.loupe;
  // The loupe of the pipette (tb-simed-loupe), reused: a crosshair at the point, the lens beside it with the frame
  // enlarged k times around the point; on the left of the point near the right edge, above it near the bottom.
  const S = 640;
  const lens = (f) => {
    if (!L) return '';
    const lx = L.x + 24 + S > 1920 ? L.x - 24 - S : L.x + 24;
    const ly = L.y + 24 + S > 1200 ? L.y - 24 - S : L.y + 24;
    return `<div class="tb-simed-pickpoint" style="${box(L.x - 1, L.y - 1, 2, 2)}" aria-hidden="true"></div><div class="tb-simed-loupe" style="${box(lx, ly, S, S)};background-image:url('${IMG(f.media)}');background-size:${(1920 * L.k / S) * 100}% auto;background-position:${((L.x * L.k - S / 2) / (1920 * L.k - S)) * 100}% ${((L.y * L.k - S / 2) / (1200 * L.k - S)) * 100}%" aria-hidden="true"><span class="tb-simed-loupe__cross"></span></div>`;
  };
  const over = (f) => [f.layer, f.extra].filter(Boolean).map((l) => `<img class="tb-simed-el" src="${IMG(l.media)}" alt="" style="${box(l.x, l.y, l.w, l.h)}" />`).join('');
  const one = (f, label) => col(`<div class="wf-simed__view"><div class="tb-simed-canvas"><img class="tb-simed-el" src="${IMG(f.media)}" alt="" style="${box(0, 0, 1920, 1200)}" />${over(f)}<div class="tb-simed-recwin tb-simed-recwin--diff" style="${box(d.x, d.y, d.w, d.h)}"><span class="tb-simed-zone__tag tb-simed-recwin__tag--below">${tag(`отличие · ${d.w} × ${d.h}`, 'warning')}</span></div>${f.obscured ? `<div class="tb-simed-stitch__cut" style="${box(f.obscured.x, f.obscured.y, f.obscured.w, f.obscured.h)}"></div>` : ''}${lens(f)}</div></div>${txt(`Кадр ${f.n} · ${f.t} · ${label}`, 'body-s tone-muted')}`, 1);
  const tools = row(`${ibtn('zoom-in', 'Лупа · Z', { active: !!L })}${txt(L ? `Лупа × ${L.k} · идёт за мышью по обоим кадрам · колесо — увеличение · Z — выключить` : 'Лупа · Z', 'caption tone-muted')}`);
  return `${tools}<div class="tb-simed-reccompare">${one(a, o.inLabel ?? 'в сцене')}${one(b, 'кандидат')}</div>`;
}

/**
 * Head of the properties of a frame.
 * @param {object} f frame
 * @param {string} [size]
 * @returns {string}
 */
export const frameHead = (f, total = LIST_ROWS.length, size = REC.size) => col(`${txt(`Запись › Строка ${LIST_ROWS.findIndex((x) => x.v === f.v) + 1 || f.v || f.n} из ${total}`, 'caption tone-muted')}<h2 class="ou-text ou-text--heading-s">Кадр ${f.n}${f.ret ? ' · возврат' : ''}</h2>${txt(`${f.t} · ${f.trig} · ${size}`, 'body-s tone-muted')}${f.title ? txt(`Заголовок окна: «${esc(f.title)}»`, 'body-s tone-muted') : ''}`, 1);

/**
 * Head of the properties of a scene frame, two lines: the frame with its time, trigger and size, the window title. It
 * is short so that the standing properties, the visits and the image of the scene fit the column on a 768 px screen;
 * the place of the row is the selected line of the visits.
 * @param {object} f frame
 * @param {string} [size]
 * @returns {string}
 */
export const frameHeadShort = (f, size = REC.size) => col(`${row(`<h2 class="ou-text ou-text--heading-s">Кадр ${f.n}${f.ret ? ' · возврат' : ''}</h2>${txt(`${f.t} · ${f.trig} · ${size}`, 'body-s tone-muted')}`, 'ou-stack--ai-baseline')}${f.title ? txt(`Заголовок окна: «${esc(f.title)}»`, 'caption tone-muted') : ''}`, 0);

export { ff, inp, sel };
