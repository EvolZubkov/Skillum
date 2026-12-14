/**
 * @module gen-simed/menus
 * @description Menus on the model of decision 58 and 60 (owner, 2026-10-18): the DESCRIPTION of a menu is a property of
 * the scenario (items, access keys, submenus, reactions, look), the PLACE of a menu is on a scene (frames of the items on
 * the screenshot, the picture of every expanded level with its own frames, overrides of a reaction). A context menu is
 * a third kind of description; its place names the objects it opens on and its picture appears at the pointer.
 * Everything menu-shaped that several states share lives here: data, canvas overlays, tree nodes and inspector panels.
 */
import {
  SCENE_TITLE, IMG, ic, btn, ibtn, seg, tag, sel, inp, sw, row, col, grow, txt, grid, ff, box, HANDLES, xywh, acc, accItem, zt,
} from './lib.mjs';
import { phead, node } from './shell.mjs';
import { lookBlock } from './panels.mjs';

/** Where the menus of «Входящие» stand on the screenshot, in scene pixels. */
export const BAR_RECTS = [[19, 72, 96, 60], [133, 72, 100, 60], [245, 72, 88, 60], [354, 72, 98, 60]];
/** The picture of the expanded level «Файл» and the frames of its items on it. */
export const LEVEL = { x: 19, y: 132, w: 402, h: 276, media: 'file-menu' };
export const DROP_RECTS = [138, 204, 270, 336].map((y) => [29, y, 384, 60]);
/** The sample point of the context menu in the editor (the pointer) and its picture; the frames lie inside the picture. */
// Sized as a real context menu of this system (owner, 2026-12-12): items 44 px high, the text as large as in the table rows.
export const CTX = { x: 800, y: 450, w: 320, h: 148, name: 'context-row.png' };
export const CTX_RECTS = [0, 1, 2].map((i) => [CTX.x + 4, CTX.y + 8 + i * 44, 312, 44]);

/** Descriptions of the three menus of the example scenario. */
export const MENUS = {
  bar: {
    title: 'Строка меню', kind: 'bar', icon: 'panel-top', rects: BAR_RECTS,
    items: [{ t: 'Файл', k: 'Ф', sub: 'Меню «Файл»' }, { t: 'Правка', k: 'П' }, { t: 'Вид', k: 'В' }, { t: 'Сервис', k: 'С' }],
  },
  drop: {
    title: 'Меню «Файл»', kind: 'drop', icon: 'square-menu', rects: DROP_RECTS,
    items: [{ t: 'Создать входящий', k: 'С', fx: `Перейти на сцену: ${SCENE_TITLE.form}` }, { t: 'Создать исходящий', k: 'И' }, { t: 'Импорт', k: 'М' }, { t: 'Печать списка', k: 'П' }],
  },
  context: {
    title: 'Меню строки списка', kind: 'context', icon: 'square-mouse-pointer', rects: CTX_RECTS,
    items: [{ t: 'Открыть', k: 'О', fx: `Перейти на сцену: ${SCENE_TITLE.form}` }, { t: 'Копировать номер', k: 'К' }, { t: 'Удалить', k: 'У', fx: `Перейти на сцену: ${SCENE_TITLE['list-delete']}` }],
  },
};
/** The override of a reaction on the scene «Входящие»: «Создать исходящий» leads to «Исходящие» here only. */
export const OVERRIDE = { menu: 'drop', item: 1, fx: `Перейти на сцену: ${SCENE_TITLE.outgoing}` };

/**
 * Frames of the items of a menu place on the canvas.
 * @param {keyof MENUS} key menu
 * @param {{cur?: number, hot?: number, nums?: boolean, skip?: number[], quiet?: boolean, noTag?: boolean}} [o] cur: the frame being edited, with
 *   handles and a name tag; hot: the item the highlight stands on (the look preview); nums: numbered by the order of the
 *   description; skip: items that have no frame yet; quiet: plain dashed frames (the second level of the map); noTag: the
 *   current frame without its name tag
 * @returns {string}
 */
export function frames(key, o = {}) {
  const m = MENUS[key];
  return m.rects.map((r, i) => {
    if (o.skip?.includes(i)) return '';
    const cls = `tb-simed-hit${o.hot === i ? ' tb-simed-hit--row is-on' : ''}${o.quiet ? '' : ' is-selected'}${o.cur === i ? ' is-current' : ''}`;
    // Inside an open level the numbers stand outside the right edge of the frame (owner, 2026-12-12): at the corner they
    // covered the item names of the picture, and the left edge of the level touches the edge of the canvas.
    const out = o.numsOut ? ' style="top:50%;transform:translateY(-50%);left:calc(100% + var(--ou-space-1))"' : '';
    const num = o.nums ? `<span class="tb-simed-num tb-simed-num--focus"${out}>${i + 1}</span>` : '';
    // Inside an open level the frames stand row to row: a name tag above the current one would cover the item above it.
    const name = o.cur === i ? `${o.noTag ? '' : `<span class="tb-simed-zone__tag">${tag(m.items[i].t, 'accent')}</span>`}${HANDLES}` : '';
    return `<div class="${cls}" style="${box(...r)}" title="${m.items[i].t}" aria-hidden="true">${num}${name}</div>`;
  }).join('');
}

/**
 * The picture of the expanded level «Файл» at its place on the scene.
 * @returns {string}
 */
export function levelPicture() {
  return `<img class="tb-simed-el" src="${IMG(LEVEL.media)}" alt="" style="${box(LEVEL.x, LEVEL.y, LEVEL.w, LEVEL.h)}" />`;
}

/**
 * The highlighted item of the open level in the look «Перекраска»: the same picture through the recolour filter, cut to
 * the frame of the item — a real recolour of the screenshot, as the player does it (canvas in the product).
 * @param {number} i item of «Меню «Файл»»
 * @returns {string}
 */
export function recolored(i) {
  const [x, y, w, h] = DROP_RECTS[i];
  const pct = (v, t) => ((v / t) * 100).toFixed(2);
  return `<img src="${IMG(LEVEL.media)}" alt="" style="${box(LEVEL.x, LEVEL.y, LEVEL.w, LEVEL.h)};filter:url(#tb-recolor-demo);clip-path:inset(${pct(y - LEVEL.y, LEVEL.h)}% ${pct(LEVEL.x + LEVEL.w - x - w, LEVEL.w)}% ${pct(LEVEL.y + LEVEL.h - y - h, LEVEL.h)}% ${pct(x - LEVEL.x, LEVEL.w)}%)" />`;
}

/**
 * The picture of the context menu: a stand-in drawn as a context menu of the system itself (the sketch has no such
 * screenshot): white, a thin grey border and a shadow, the text of the table rows in scene pixels, the access key of an
 * item underlined.
 * @param {number} [x] left edge in scene pixels, the click point
 * @param {number} [y] top edge in scene pixels, the click point
 * @returns {string}
 */
export function contextPicture(x = CTX.x, y = CTX.y) {
  const rows = MENUS.context.items.map((it) => {
    const i = it.k ? it.t.toUpperCase().indexOf(it.k) : -1;
    const label = i < 0 ? it.t : `${it.t.slice(0, i)}<u>${it.t[i]}</u>${it.t.slice(i + 1)}`;
    return `<span>${label}</span>`;
  }).join('');
  return `<div class="tb-simed-ctxmenu" style="${box(x, y, CTX.w, CTX.h)}" aria-hidden="true">${rows}</div>`;
}

/**
 * The pointer at the click point: the context menu opens with its top left corner here. It lies on the screenshot of
 * the system, which is light in both themes, so it takes the fixed dark primitive, not a theme colour.
 * @param {number} [x]
 * @param {number} [y]
 * @returns {string}
 */
export function pointer(x = CTX.x, y = CTX.y) {
  return `<span style="${box(x - 8, y - 8, 56, 56)};position:absolute;display:flex;color:var(--ou-neutral-900);z-index:6" role="img" aria-label="Указатель: точка правого клика" title="Точка правого клика">${ic('mouse-pointer-2', 20)}</span>`;
}

/**
 * Expand markers of the menu bar items that have a submenu (the second level of the map), above the item; the open one is
 * pressed. An item without a submenu has nothing to expand and no marker.
 * @param {number} [open] index of the expanded item, -1 — all folded
 * @param {string} [go] wireframe state a click on the marker leads to
 * @returns {string}
 */
export function expanders(open = 0, go) {
  return BAR_RECTS.map(([x, y, w], i) => (MENUS.bar.items[i].sub ? `<span style="${box(x + w / 2 - 24, y - 48, 48, 48)};position:absolute;display:flex;z-index:5">${ibtn('chevron-down', i === open ? 'Свернуть меню на холсте' : 'Раскрыть меню на холсте', { s: 'xs', active: i === open, go })}</span>` : '')).join('');
}

/* ───────────────────────── Tree ───────────────────────── */

/**
 * Descriptions of menus under the scenario root.
 * @param {keyof MENUS} [selKey] the selected description
 * @returns {string} children of the «Меню» node
 */
export function menuDescNodes(selKey) {
  return Object.entries(MENUS).map(([k, m]) => node({ label: m.title, icon: m.icon, meta: `пунктов ${m.items.length}`, sel: k === selKey, go: k === selKey ? undefined : 'menu-desc' })).join('');
}

/**
 * Places of menus under a scene: the place of a level is a picture with the frames of its items, as an element holds its zones.
 * @param {string} [selPlace] the selected place: 'bar', 'drop', 'context' or 'drop:<n>' for the frame of an item
 * @param {{context?: boolean}} [o] context: the place of the context menu is listed too
 * @returns {string} children of the scene's «Меню» node
 */
export function placeNodes(selPlace, o = {}) {
  const [place, idx] = (selPlace ?? '').split(':');
  const frameNodes = (key) => MENUS[key].items.map((it, i) => node({ label: it.t, icon: 'square-dashed-mouse-pointer', sel: place === key && idx === String(i) })).join('');
  const bar = node({ label: MENUS.bar.title, icon: MENUS.bar.icon, meta: 'рамок 4', open: place === 'bar', sel: place === 'bar' && idx === undefined, kids: frameNodes('bar'), go: 'menu-bar' });
  const drop = node({
    label: `${MENUS.drop.title} · уровень 1`, icon: MENUS.drop.icon, open: place === 'drop', sel: place === 'drop' && idx === undefined, go: 'group',
    kids: node({ label: 'file-menu', mono: true, thumb: IMG(LEVEL.media), open: true, kids: frameNodes('drop') }),
  });
  const ctx = o.context ? node({
    label: `${MENUS.context.title} · на «Таблица»`, icon: MENUS.context.icon, open: place === 'context', sel: place === 'context' && idx === undefined, go: 'menu-context',
    kids: node({ label: CTX.name.replace('.png', ''), mono: true, icon: 'image', open: true, kids: frameNodes('context') }),
  }) : '';
  return `${bar}${drop}${ctx}`;
}

/* ───────────────────────── Panels ───────────────────────── */

const reactionLine = (text, go) => row(`${ic('zap', 14)}${txt(text, 'body-s')}${grow}${go ? ibtn('arrow-right', 'Открыть во вкладке «Реакции»', { s: 'xs', go }) : ''}`);
const fxOf = (it) => (it.fx ? reactionLine(it.fx, 'reactions') : txt('Реакций нет — пункт только закрывает меню', 'body-s tone-muted'));

/**
 * Inspector of the description of a menu (scenario level): kind, look, items with their keys, submenus and reactions, and
 * the scenes where the menu stands.
 * @param {keyof MENUS} [key]
 * @param {{open?: number}} [o] open: the item whose card is expanded
 * @returns {string}
 */
export function menuDescPanel(key = 'bar', o = {}) {
  const m = MENUS[key];
  const subs = ['нет', MENUS.drop.title];
  const items = m.items.map((it, i) => accItem(
    it.t,
    col(`
${ff('Подпись', inp(it.t, { label: 'Подпись' }))}
${ff('Клавиша доступа', inp(it.k, { label: 'Клавиша доступа', w: 'var(--wf-size-72)', ph: '—' }))}
${m.kind === 'context' ? '' : ff('Подменю', sel(it.sub ?? 'нет', subs, { label: 'Подменю' }), { desc: 'Выпадающее меню этого описания; раскрывается кликом, ↓, Enter, → или клавишей доступа' })}
${ff('Реакции пункта', `${fxOf(it)}${it.fx || it.sub ? '' : btn('Добавить реакцию', { v: 'ghost', s: 's', icon: 'plus', go: 'reactions-add' })}`)}
${btn('Убрать пункт', { v: 'ghost', s: 's', icon: 'trash-2' })}`, 4),
    { open: o.open === i, sub: `клавиша «${it.k}»${it.sub ? ` · подменю «${it.sub}»` : ''}` },
  )).join('');
  const places = key === 'bar' ? [['Входящие', 'рамок 4 из 4', 'menu-bar']] : key === 'drop' ? [['Входящие', 'рамок 4 из 4 · один пункт свой', 'group'], ['Входящие · меню «Файл»', 'сцена-дубль: без картинки уровня', '']]
    : [['Входящие', 'на «Таблица» · рамок 3 из 3', 'menu-context']];
  const where = places.map(([s, meta, go]) => `<div class="tb-simed-routescene"${go ? ` onclick="showState(null,'${go}')" role="button" tabindex="0"` : ''}>${ic('square-mouse-pointer', 14)}${txt(s, 'body-s')}${grow}${txt(meta, 'caption tone-muted')}${go ? ic('chevron-right', 14) : ''}</div>`).join('');
  return `${phead('Сценарий › Меню', m.title)}
${ff('Название', inp(m.title, { label: 'Название' }))}
${ff('Вид меню', seg(['Строка меню', 'Выпадающее', 'Контекстное'], ['bar', 'drop', 'context'].indexOf(key), { stretch: true, label: 'Вид меню' }))}
${m.kind === 'bar' ? '' : sw('С последнего пункта на первый', true)}
${lookBlock(1)}
<h3 class="ou-text ou-text--heading-s">Пункты</h3>
${acc(items)}
${btn('Добавить пункт', { v: 'ghost', s: 's', icon: 'plus' })}
<h3 class="ou-text ou-text--heading-s">Где стоит</h3>
<div class="ou-stack ou-stack--gap-0">${where}</div>
${txt('Меняется пункт или его реакция — меняется на всех сценах; на сцене реакцию пункта можно переопределить', 'caption tone-muted')}`;
}

/** A table of the items of a place: the name and whatever the second column says. */
const placeGrid = (head2, cells, o = {}) => grid(['Пункт', head2], cells, { center: o.center ?? [] });

/**
 * Inspector of the place of the menu bar on the scene.
 * @returns {string}
 */
export function barPlacePanel() {
  const m = MENUS.bar;
  // An item with a submenu leads to the place of its level (decision 124, 2026-12-14).
  const rows = m.items.map((it) => [it.sub ? row(`${txt(it.t, 'body-s')}${grow}${btn('Открыть уровень', { v: 'ghost', s: 's', icon: 'arrow-right', go: 'group' })}`) : txt(it.t, 'body-s'), tag('нарисована', 'success')]);
  return `${phead(`${SCENE_TITLE.list} › Место меню`, m.title)}
${ff('Описание', row(`${txt(`${m.title} · пунктов ${m.items.length}`, 'body-s')}${grow}${btn('Открыть описание', { v: 'ghost', s: 's', icon: 'arrow-right', go: 'menu-desc' })}`))}
${ff('Рамки пунктов на скриншоте', placeGrid('Рамка', rows))}
${txt('Рамки ставятся по пунктам описания; пункт без рамки — ошибка проверок. Alt или F10 ставит выделение на первый пункт, меню ещё не открыто', 'caption tone-muted')}
${btn('Расставить рамки', { v: 'secondary', s: 's', icon: 'square-dashed-mouse-pointer' })}`;
}

/**
 * Inspector of the place of an expanded level on the scene.
 * @param {{item?: number}} [o] item: the selected frame
 * @returns {string}
 */
export function dropPlacePanel(o = {}) {
  const m = MENUS.drop;
  const rows = m.items.map((it, i) => [txt(it.t, 'body-s'), i === OVERRIDE.item ? row(`${tag('своя', 'accent')}${grow}${ibtn('rotate-ccw', 'Вернуть как в описании', { s: 'xs' })}`) : txt('по описанию', 'body-s tone-muted')]);
  const picked = o.item ?? OVERRIDE.item;
  const it = m.items[picked];
  const own = picked === OVERRIDE.item;
  return `${phead(`${SCENE_TITLE.list} › Место меню`, `${m.title} · уровень 1`)}
${ff('Описание', row(`${txt(`${m.title} · пунктов ${m.items.length}`, 'body-s')}${grow}${btn('Открыть описание', { v: 'ghost', s: 's', icon: 'arrow-right', go: 'menu-desc' })}`))}
${ff('Картинка уровня', `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--img"><img class="tb-simed-thumb" src="${IMG(LEVEL.media)}" alt="" /></div><div class="ou-file__main"><div class="ou-file__name">file-menu.png</div><div class="ou-file__meta">${LEVEL.w} × ${LEVEL.h}</div></div></div>${row(`${btn('Заменить', { v: 'secondary', s: 's', icon: 'replace', go: 'replace-menu' })}${btn('Вырезать фрагмент', { v: 'ghost', s: 's', icon: 'crop', go: 'fragment-menu' })}`, 'ou-stack--wrap')}`)}
${ff('Место и размер', xywh([LEVEL.x, LEVEL.y, LEVEL.w, LEVEL.h]))}
${ff('Реакции пунктов на этой сцене', placeGrid('Реакция', rows))}
${ff(`Пункт «${it.t}»`, col(`${own ? `${reactionLine(OVERRIDE.fx, 'reactions')}${txt(`В описании: ${it.fx ?? 'реакций нет'}`, 'caption tone-muted')}` : `${fxOf(it)}${btn('Переопределить на этой сцене', { v: 'ghost', s: 's', icon: 'pencil' })}`}`, 1))}
${txt('Закрывает меню плеер: Esc — один уровень, Alt и клик вне картинок — всё меню; закрытие — лишний шаг, не промах', 'caption tone-muted')}
${col(`${btn('Расставить рамки', { v: 'secondary', s: 's', icon: 'square-dashed-mouse-pointer', go: 'menu-pick' })}${txt('Или двойной клик по картинке уровня на холсте', 'caption tone-muted')}`, 1)}`;
}

/**
 * Inspector while the frames of a level are being set: the items of the description in order with their state and the
 * action of the row (owner, 2026-12-12): an item without a frame — «Нарисовать рамку», an item with one — «Убрать рамку».
 * A click on a row picks the item: without a frame the pointer draws it, with a frame the frame is selected for edits.
 * @param {number} cur index of the picked item
 * @param {{edit?: boolean}} [o] edit: the picked item has a frame and it is selected (not being drawn)
 * @returns {string}
 */
export function pickPanel(cur, o = {}) {
  const m = MENUS.drop;
  // Items before the picked one and, while editing, the picked one have frames; the last item has none yet.
  const has = (i) => i < (o.edit ? 3 : cur);
  const status = (i) => (i === cur ? (o.edit ? ['square-dashed-mouse-pointer', 'var(--ou-accent-default)', 'выделена'] : ['pencil', 'var(--ou-accent-default)', 'рисуется'])
    : has(i) ? ['circle-check', 'var(--ou-success-default)', 'рамка есть'] : ['circle-dashed', 'var(--ou-fg-muted)', 'рамки нет']);
  const rows = m.items.map((it, i) => {
    const [icon, color, text] = status(i);
    const act = i === cur && !o.edit ? '' : has(i) ? ibtn('x', 'Убрать рамку', { s: 'xs' }) : ibtn('square-dashed-mouse-pointer', 'Нарисовать рамку', { s: 'xs' });
    return [row(`<span style="display:inline-flex;color:${color}">${ic(icon, 14)}</span>${txt(it.t, i === cur ? 'body-s w-semibold' : 'body-s')}`), row(`${txt(text, 'body-s tone-muted')}${grow}${act}`)];
  });
  const hint = o.edit
    ? `Рамка пункта «${m.items[cur].t}» выделена: тяните её, чтобы сдвинуть, за маркеры — чтобы изменить размер; стрелки — на 1 px, с Shift — на 10 px. Delete или × в строке убирает рамку, пункт остаётся без неё`
    : `Тяните по картинке уровня рамку пункта «${m.items[cur].t}»; когда она готова, выделение переходит к следующему пункту без рамки (Tab — то же вручную). Клик по рамке на картинке или по строке с рамкой выделяет её для правки. Рамка в пределах картинки уровня`;
  return `${phead(`${SCENE_TITLE.list} › Место меню`, `${m.title} · уровень 1`)}
${ff('Рамки пунктов описания', placeGrid('Состояние', rows))}
${txt(hint, 'caption tone-muted')}
${btn('Готово (Enter)', { v: 'primary', s: 's', icon: 'check', go: 'group' })}`;
}

/**
 * Inspector of the place of the context menu on the scene.
 * @param {{addMenu?: boolean}} [o] addMenu: the menu of «Добавить объект» is open (card 7.12)
 * @returns {string}
 */
export function contextPlacePanel(o = {}) {
  const m = MENUS.context;
  const rows = m.items.map((it) => [txt(it.t, 'body-s'), txt('по описанию', 'body-s tone-muted')]);
  const chips = `<span class="ou-chip ou-chip--s ou-chip--removable"><span class="ou-chip__icon">${ic('mouse-pointer-click', 14)}</span><button type="button" class="ou-chip__action">Таблица</button><button type="button" class="ou-chip__close" aria-label="Убрать объект">${ic('x', 10)}</button></span>`;
  return `${phead(`${SCENE_TITLE.list} › Место меню`, m.title)}
${ff('Описание', row(`${txt(`${m.title} · пунктов ${m.items.length}`, 'body-s')}${grow}${btn('Открыть описание', { v: 'ghost', s: 's', icon: 'arrow-right', go: 'menu-desc' })}`))}
${ff('Открывается на', `<div class="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--wrap">${chips}</div><div style="position:relative">${btn('Добавить объект', { v: 'ghost', s: 's', icon: 'plus', go: 'menu-context-object' })}${o.addMenu ? contextObjectMenu() : ''}</div>`, { desc: 'Зона, место поля, элемент или вся сцена; правый клик по объекту открывает меню' })}
${ff('Картинка меню', `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--img"><span class="tb-simed-thumb" role="img" aria-label="Картинка меню">${ic('square-mouse-pointer', 16)}</span></div><div class="ou-file__main"><div class="ou-file__name">${CTX.name}</div><div class="ou-file__meta">${CTX.w} × ${CTX.h}</div></div></div>${btn('Заменить', { v: 'secondary', s: 's', icon: 'replace', go: 'replace-menu' })}`)}
${ff('Образец в редакторе: точка клика', `<div class="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">${inp(String(CTX.x), { affix: 'X', label: 'X точки клика' })}${inp(String(CTX.y), { affix: 'Y', label: 'Y точки клика' })}</div>`)}
${txt('В плеере картинка появляется у указателя, левым верхним углом в точке клика; не помещается в сцену — открывается в другую сторону, затем сдвигается внутрь', 'caption tone-muted')}
${ff('Реакции пунктов на этой сцене', placeGrid('Реакция', rows))}
${ff('Открытие', txt('Правый клик — 1 шаг; Shift+F10 или клавиша меню на объекте в фокусе — 0,5, выделен первый пункт. Закрытие — лишний шаг', 'body-s'))}`;
}
/**
 * The menu of «Добавить объект» of a context menu place (card 7.12): the objects of the scene the menu can open on —
 * zones, elements and the whole scene. An object the place already holds stays in the list, checked and disabled.
 * @returns {string}
 */
function contextObjectMenu() {
  const it = (icon, title, meta = '', dis = false) => `<button type="button" class="ou-menu__item" role="menuitem"${dis ? ' disabled aria-disabled="true"' : ''}><span class="ou-menu__item-ico">${ic(icon, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span>${meta ? `<span class="ou-menu__item-meta">${meta}</span>` : ''}</button>`;
  const zones = ['list-table', 'list-create', 'list-delete', 'list-copy-number'].map((id) => (id === 'list-table' ? it('check', zt(id), 'уже добавлена', true) : it('square-mouse-pointer', zt(id))));
  return `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Добавить объект" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:50;white-space:nowrap"><div class="ou-menu__label">Зоны</div>${zones.join('')}<div class="ou-menu__label">Элементы</div>${it('image', 'Входящие документы', 'скриншот')}<div class="ou-menu__divider"></div>${it('scan', 'Вся сцена')}</div>`;
}
