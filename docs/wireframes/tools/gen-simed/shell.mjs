/**
 * @module gen-simed/shell
 * @description Window chrome of the scenario editor wireframe: header, scene tree, bottom checks
 * dock and the per-state layout wrapper. The chrome is the same in every state, so the window
 * structure does not change between editor steps R1-R4.
 */
import { endOf, ROUTES, SC, V, S, MEDIA, SCENE_TITLE, ZONE_ROUTES, FT, FD, IMG, OPERATIONS, checkKey, checkName, zt, ic, ibtn, seg, sel, tag, txt, row, grow, sw, esc } from './lib.mjs';

/** Stages used from step R2 on (illustrative: the reference scenario has none). */
export const STAGES = [
  { id: 'start', title: 'Начало работы', scenes: ['home', 'outgoing', 'list', 'list-menu', 'list-delete', 'deleted'] },
  { id: 'reg', title: 'Регистрация', scenes: ['form', 'form-dir', 'form-dir-sel-0', 'form-dir-sel-1', 'form-dir-sel-2', 'form-dir-sel-3', 'form-dir-sel-4', 'form-exec'] },
  { id: 'save', title: 'Сохранение', scenes: ['form-confirm', 'done'] },
];

/**
 * Russian plural of «ошибка» for a count: 1 ошибка, 2–4 ошибки, 5–20 ошибок.
 * @param {number} n
 * @returns {string}
 */
const errWord = (n) => {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return 'ошибка';
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return 'ошибки';
  return 'ошибок';
};

/**
 * Top of the editor window: the menu bar, the toolbar and the status bar contents.
 * @param {object} o
 * @param {string} [o.sub] kind, device and scene count, shown at the right end of the status bar
 * @param {'scene'|'map'} [o.mode]
 * @param {number} [o.err] errors count
 * @param {number} [o.warn] warnings count
 * @param {boolean} [o.empty] nothing to check or save yet
 * @param {boolean} [o.noCanvas] the center has no scene canvas, so the toolbar has no zoom (the context goes with the center)
 * @param {'ok'|'dirty'|'fresh'|'unpublished'|'offline'} [o.save] save and publication state (decision 102): «ok» saved and
 *   published; «dirty» unsaved edits; «fresh» a new scenario never saved nor published; «unpublished» saved but not
 *   published; «offline» no connection to the server
 * @param {boolean} [o.compact] a narrow window (owner, 2026-12-22): zoom without the select of the presets, the device of the
 *   run as an icon
 * @param {Array<'view'|'next'|'panels'>} [o.over] groups moved into «Ещё»; the panel toggles leave first
 * @param {boolean} [o.moreOpen] the «Ещё» menu is open
 * @param {object} [o.moreView] state of the toggles shown in «Ещё», as `moreItems` takes it
 * @param {string} [o.sceneGo] state the button «Сцена» opens instead of `scene`
 * @param {string} [o.mapGo] state the button «Карта» opens instead of the default map state
 * @returns {string}
 */
export function header(o = {}) {
  const { sub = 'Контрольный · Монитор WUXGA · 16 сцен', mode = 'scene', err = 0, warn = 2, empty, save = 'ok', runGo = 'run', menu, runMenu, devices = DEVICES.slice(0, 1), devicesOpen, noCanvas, compact, over = [], moreOpen, moreView = {}, sceneGo, mapGo } = o;
  // The device to run on: a select right of «Тестовый прогон», in every state with that button; the button just runs
  // (owner, 2026-10-18). With one device the select shows it and offers nothing else.
  // In a narrow window the select of the device becomes an icon button with the same list (owner, 2026-12-22).
  const runDevice = devices && devices.length && compact
    ? `<button type="button" class="ou-btn ou-btn--ghost ou-btn--m" aria-haspopup="listbox" aria-label="Устройство прогона: ${devices[0].title}" title="Устройство прогона: ${devices[0].title}"><span class="ou-btn__ico">${ic(devices[0].icon, 16)}</span><span class="ou-btn__ico">${ic('chevron-down', 14)}</span></button>`
    : devices && devices.length
    ? `<span style="position:relative;display:inline-flex;--ou-select-min-width:var(--wf-size-150)">${sel(devices[0].title, devices.map((d) => d.title), { label: 'Устройство прогона' })}${devicesOpen ? `<div class="ou-menu ou-menu--sm" role="listbox" aria-label="Устройство прогона" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:50;white-space:nowrap">${devices.map((d, i) => `<button type="button" class="ou-menu__item${i === 0 ? ' is-selected' : ''}" role="option" aria-selected="${i === 0}"><span class="ou-menu__item-ico">${ic(d.icon, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${d.title}</span></span><span class="ou-menu__item-meta">${d.size}</span></button>`).join('')}</div>` : ''}</span>`
    : '';
  // Decision 102 (2026-12-12, replaces decision 37): «Сохранить» writes the draft and works always, errors included, so the
  // author can stop at any moment; «Опубликовать» turns the saved draft into the version the tests deliver and needs a
  // scenario without errors. The automatic write between saves stays an autocopy against lost work.
  const saveText = {
    ok: [ic('cloud-check', 16), 'Сохранено · 14:05 · опубликовано · 14:05'],
    dirty: [ic('circle-dot', 16), 'Есть несохранённые изменения'],
    fresh: [ic('circle-dot', 16), 'Есть несохранённые изменения · не опубликовано'],
    unpublished: [ic('cloud-upload', 16), 'Сохранено · 14:30 · не опубликовано — участники видят версию от 14:05'],
    offline: [ic('cloud-off', 16), 'Нет связи: сохранить нельзя, изменения в автокопии этого браузера'],
  }[save];
  const canSave = save === 'dirty' || save === 'fresh';
  const saveHint = canSave ? 'Сохранить (Ctrl+S)' : (save === 'offline' ? 'Нет связи с сервером' : 'Изменений нет');
  // «Сохранить» is the first button of the toolbar, an icon only (owner, 2026-10-19); the hint says why it is disabled.
  const saveBtn = ibtn('save', 'Сохранить', { s: 'l', dis: !canSave }).replace('title="Сохранить"', `title="${saveHint}"`);
  // «Опубликовать» publishes what lies on the server: it is open only for a saved, unpublished draft without errors.
  const canPublish = save === 'unpublished' && !err;
  const publishHint = canPublish ? 'Опубликовать (Ctrl+Shift+S)'
    : (save === 'unpublished' || save === 'fresh') && err ? 'Исправьте ошибки, чтобы опубликовать'
      : save === 'fresh' || save === 'dirty' ? 'Сначала сохраните изменения' : save === 'offline' ? 'Нет связи с сервером' : 'Неопубликованных изменений нет';
  // An icon like «Сохранить»: a labelled button pushed the toolbar past the window at 1536 px.
  const publishBtn = ibtn('upload', 'Опубликовать', { s: 'l', dis: !canPublish }).replace('title="Опубликовать"', `title="${publishHint}"`);
  const checks = `<span class="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">${ibtn('bug', 'Проверки', { s: 'l', go: 'checks' }).replace('<button ', err ? '<button style="color:var(--ou-error-default)" ' : (warn ? '<button style="color:var(--ou-warning-default)" ' : '<button style="color:var(--ou-fg-subtle)" '))}${err ? tag(String(err), 'error') : ''}${warn ? tag(String(warn), 'warning') : ''}</span>`;
  const errBtn = `<button type="button" class="ou-btn ou-btn--ghost ou-btn--s" onclick="showState(null,'checks')"><span class="ou-btn__ico">${ic('circle-x', 14)}</span><span>${err ? `${err} ${errWord(err)}` : 'Ошибок нет'}</span></button>`;
  const warnBtn = `<button type="button" class="ou-btn ou-btn--ghost ou-btn--s" onclick="showState(null,'checks')"><span class="ou-btn__ico">${ic('triangle-alert', 14)}</span><span>${warn ? `${warn} предупр.` : 'Предупреждений нет'}</span></button>`;
  // Counters appear only when there is something to count; a clean scenario leaves the status bar to the save state.
  const counters = `${err ? errBtn : ''}${warn ? warnBtn : ''}`;
  // The window has no header (decision 90): the scenario name is the window title, the kind, device and scene count
  // stand at the right end of the status bar.
  const status = `${counters}${counters ? '<span class="ou-separator ou-separator--vertical" role="separator"></span>' : ''}${row(`${saveText[0]}${txt(saveText[1], 'body-s tone-muted')}`)}${grow}${txt(sub, 'body-s tone-muted truncate')}`;
  const menus = [['Файл', 'menu-file'], ['Правка', 'menu-edit'], ['Вид', 'menu-view'], ['Вставка', 'menu-insert'], ['Сценарий', 'menu-scenario'], ['Справка', 'menu-help']]
    .map(([l, go]) => `<button type="button" class="ou-btn ou-btn--${menu === l ? 'secondary' : 'ghost'} ou-btn--s"${go ? ` onclick="showState(null,'${go}')"` : ''}><span>${l}</span></button>`).join('');
  const vsep = '<span class="ou-separator ou-separator--vertical" role="separator"></span>';
  const group = (h) => `<div class="ou-iconbtn-group">${h}</div>`;
  // «Ещё» ends the toolbar when groups did not fit (owner, 2026-12-22); it is not there while everything fits.
  const moreMenu = moreOpen ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Ещё" style="position:absolute;right:0;top:calc(100% + var(--ou-space-1));z-index:50;min-width:var(--wf-size-280);white-space:nowrap">${moreItems(over, { ...moreView, map: mode === 'map' })}</div>` : '';
  const more = over.length ? `${vsep}<span style="position:relative;display:inline-flex">${ibtn('ellipsis', 'Ещё', { s: 'l', active: moreOpen }).replace('<button ', `<button aria-haspopup="menu"${moreOpen ? ' aria-expanded="true"' : ''} `)}${moreMenu}</span>` : '';
  // From the scene, «Карта» opens the second level of the scene on the canvas, in the map view chosen last (owner,
  // 2026-12-14); the sketch shows it with «Маршруты» as that view.
  const modeBtns = group(`${ibtn('square-mouse-pointer', 'Сцена (Alt+1)', { s: 'm', active: mode !== 'map' && mode !== 'gallery', go: sceneGo ?? 'scene' })}${ibtn('waypoints', 'Карта (Alt+2)', { s: 'm', active: mode === 'map', go: mapGo ?? (mode === 'map' || mode === 'gallery' ? 'map' : 'scene-ms-all') })}${ibtn('layout-grid', 'Галерея изображений (Alt+3)', { s: 'm', active: mode === 'gallery', go: 'library' })}`);
  // Only the menu bar on top (decision 90): the name goes to the window title, the window closes with its own × or
  // «Файл › Закрыть» — a header with a title and a × would repeat the window frame.
  // The theme switch at the right edge of the toolbar (owner, 2026-12-23): apart from the groups, pushed by its margin,
  // and it never moves into «Ещё». The sketch draws the light theme, so the button shows the moon.
  const theme = ibtn('moon', 'Включить тёмную тему', { s: 'l' }).replace('<button ', '<button style="margin-left:auto" onclick="toggleTheme(null)" ');
  return `<nav class="tb-simed-menubar" aria-label="Меню редактора">${menus}</nav>
<!--wf-status:${encodeURIComponent(status)}-->
<div class="tb-simed-toolbar" role="toolbar" aria-label="Панель инструментов">
  ${group(`${saveBtn}${publishBtn}`)}
  ${vsep}
  ${group(`${ibtn('undo-2', 'Отменить (Ctrl+Z)', { s: 'l', dis: empty })}${ibtn('redo-2', 'Повторить (Ctrl+Shift+Z)', { s: 'l', dis: true })}`)}
  ${vsep}
  ${group(`${ibtn('scissors', 'Вырезать (Ctrl+X)', { s: 'l', dis: empty })}${ibtn('copy', 'Копировать (Ctrl+C)', { s: 'l', dis: empty })}${ibtn('clipboard-paste', 'Вставить (Ctrl+V)', { s: 'l', dis: empty })}${ibtn('trash-2', 'Удалить (Delete)', { s: 'l', dis: empty })}`)}
  ${vsep}
  ${modeBtns}
  ${vsep}
  <!--wf-ctx-->
  ${empty || noCanvas || mode === 'gallery' ? '' : zoomCtl(mode === 'map' ? '42 %' : '62 %', compact)}
  ${vsep}
  ${checks}
  ${vsep}
  ${runMenu ? `<span style="position:relative;display:inline-flex">${ibtn('monitor-play', 'Тестовый прогон', { s: 'l', active: true })}${runMenu}</span>` : ibtn('monitor-play', 'Тестовый прогон', { s: 'l', dis: empty || err > 0, go: runGo })}${runDevice}
  ${over.includes('panels') ? '' : `${vsep}
  ${group(`${ibtn('panel-left', 'Панель «Структура» (Ctrl+B)', { s: 'l', active: true })}${ibtn('panel-right', 'Панель свойств (Ctrl+Alt+B)', { s: 'l', active: true })}`)}`}
  ${more}
  ${theme}
</div>`;
}

/**
 * Tree node.
 * @param {object} o go: wireframe state a click on the row leads to; moreGo: the state the «…» of a selected row opens;
 *   moreMenu: a menu open under that «…»
 * @returns {string}
 */
/**
 * Icon of a field by its kind: text, «Выбор», «Флажок»; a «Выбор» shown as a list has its own (the chevron in a square read as a check box).
 * @param {string} id field id
 * @returns {string}
 */
export const fieldIcon = (id) => (Object.values(S).some((s) => (s.fields ?? []).some((p) => p.field === id && p.view === 'list'))
  ? 'list-chevrons-up-down'
  : ({ choice: 'circle-dot', check: 'square-check' }[FD[id]?.kind] ?? 'text-cursor-input'));

export function node(o) {
  const { label, meta = '', tags = '', thumb, sel, open, kids, icon, mono } = o;
  const leaf = !kids;
  return `<li class="ou-tree__node${leaf ? ' is-leaf' : ''}${open ? ' is-open' : ''}${sel ? ' is-selected' : ''}${o.cls ? ` ${o.cls}` : ''}" role="treeitem"><div class="ou-tree__row"${o.go ? ` onclick="showState(null,'${o.go}')"` : ''}><button type="button" class="ou-tree__toggle"${open ? ' aria-expanded="true"' : ''} aria-label="${open ? 'Свернуть' : 'Развернуть'}">${ic('chevron-right', 12)}</button>${thumb ? `<img class="tb-simed-thumb" src="${thumb}" alt="" />` : ''}${icon ? `<span class="ou-tree__ico"${o.iconColor ? ` style="color:${o.iconColor}"` : ''}>${ic(icon, 16)}</span>` : ''}<span class="ou-tree__label" title="${String(label).replace(/<[^>]*>/g, '').replace(/"/g, '&quot;')}">${mono ? `<span class="ou-text ou-text--mono-s">${label}</span>` : label}</span>${tags}${meta && !sel ? `<span class="ou-tree__meta">${meta}</span>` : ''}${o.trail ?? ''}${sel ? `${o.addOff ? `<span class="ou-tip is-open" data-placement="left">${ibtn('plus', 'Добавить', { s: 'xs', dis: true })}<span class="ou-tip__bubble ou-tip__bubble--wrap" role="tooltip" style="width:var(--wf-size-240)">${o.addOff}</span></span>` : (!leaf || o.canAdd) && !o.noAdd ? ibtn('plus', 'Добавить', { s: 'xs' }) : ''}${o.moreMenu ? `<span style="position:relative;display:inline-flex">${ibtn('ellipsis', 'Действия', { s: 'xs', active: true })}${o.moreMenu}</span>` : o.moreGo ? ibtn('ellipsis', 'Действия', { s: 'xs', go: o.moreGo }).replace('onclick="', 'onclick="event.stopPropagation();') : ibtn('ellipsis', 'Действия', { s: 'xs' })}` : ''}</div>${kids ? `<ul class="ou-tree__children" role="group">${kids}</ul>` : ''}</li>`;
}

/**
 * End mark of a scene for the tree and the map.
 * @param {string} id scene id
 * @param {boolean} research research kind
 * @returns {string}
 */
export function endTags(id, research) {
  let t = '';
  if (id === V.start) t += `<span role="img" aria-label="Старт" title="Старт" style="display:inline-flex;color:var(--ou-accent-default)">${ic('circle-play', 16)}</span>`;
  if (research) {
    if (id === 'done') t += tag('финал', 'success');
    if (id === 'deleted') t += tag('финал', 'neutral');
    return t;
  }
  const end = endOf(id);
  if (end === 'finish') t += `<span role="img" aria-label="Завершить прогон: исход по проверкам цели" title="Завершить прогон: исход по проверкам цели" style="display:inline-flex;color:var(--ou-fg-muted)">${ic('circle-stop', 16)}</span>`;
  if (end === 'fail') t += `<span role="img" aria-label="Провал" title="Провал" style="display:inline-flex;color:var(--ou-error-default)">${ic('circle-x', 16)}</span>`;
  return t;
}

/**
 * Tree note of a zone: how many route milestones stand on it. A zone is in a route only through a milestone and needs none.
 * @param {{id: string}} z
 * @returns {string}
 */
const zoneMeta = (z) => (ZONE_ROUTES[z.id] ? `вех ${ZONE_ROUTES[z.id].length}` : '');

/**
 * Children of an expanded scene: elements, zones, fields, keys, focus order and groups.
 * @param {string} id scene id
 * @param {object} sel selection {kind, id}
 * @param {object} o tree options
 * @returns {string}
 */
function sceneKids(id, sel, o) {
  const sc = S[id];
  // The «Элементы» branch is the layers panel: the top row is the top layer, as in graphics editors. The eye is
  // «Скрыто»; the scene screenshot (first element) always stays at the bottom and is locked.
  const els = sc.elements.map((e, i) => {
    const base = i === 0;
    const trail = base
      ? `<span class="ou-tree__meta" role="img" aria-label="Скриншот сцены — всегда внизу" title="Скриншот сцены — всегда внизу" style="display:inline-flex">${ic('lock', 14)}</span>`
      : ibtn(e.hidden ? 'eye-off' : 'eye', e.hidden ? 'Скрыто — показать' : 'Видно — скрыть', { s: 'xs' });
    // A zone held by an element lies under it in the tree and moves, shows and hides with it (decision 58).
    const owned = (sc.zones ?? []).filter((z) => o.owners?.[z.id] === e.id);
    const kids = owned.map((z) => node({ label: zt(z.id), icon: 'mouse-pointer-click', meta: zoneMeta(z), trail: ibtn(z.hidden ? 'eye-off' : 'eye', z.hidden ? 'Скрыто — показать' : 'Видно — скрыть', { s: 'xs' }), sel: sel.kind === 'zone' && sel.id === z.id })).join('');
    return node({ label: e.id, mono: true, thumb: IMG(e.media), sel: sel.kind === 'el' && sel.id === e.id, trail, meta: owned.length ? `зон ${owned.length}` : '', kids: kids || undefined, open: !!kids });
  }).reverse().join('');
  const zones = (sc.zones ?? []).filter((z) => !o.owners?.[z.id]).map((z) => node({ label: zt(z.id), icon: 'mouse-pointer-click', meta: o.research ? '' : zoneMeta(z), trail: ibtn(z.hidden ? 'eye-off' : 'eye', z.hidden ? 'Скрыто — показать' : 'Видно — скрыть', { s: 'xs' }), sel: sel.kind === 'zone' && sel.id === z.id })).join('')
    // A zone being drawn is already a node of the tree, selected, as on the canvas.
    + (sel.kind === 'zone' && sel.id === '__new' && sel.scene === id ? node({ label: `Зона ${(sc.zones ?? []).length + 1}`, icon: 'mouse-pointer-click', meta: 'рисуется', sel: true }) : '')
    // A polygon just closed (decision 79): an ordinary zone of the tree, selected, with its eye.
    + (sel.kind === 'zone' && sel.id === '__poly' && sel.scene === id ? node({ label: `Зона ${(sc.zones ?? []).length + 1}`, icon: 'mouse-pointer-click', trail: ibtn('eye', 'Видно — скрыть', { s: 'xs' }), sel: true }) : '');
  // A field placement can be hidden at first and shown by an effect, as an element: the same eye.
  // A field not yet placed in this state (o.unplaced) is left out, as on the canvas.
  const placed = (sc.fields ?? []).filter((p) => !o.unplaced?.includes(p.field));
  const fields = placed.map((p) => node({ label: FT[p.field], icon: fieldIcon(p.field), sel: sel.kind === 'field' && sel.id === p.field, trail: (p.editable ? '<span class="ou-tree__meta" role="img" title="Редактируется пользователем" aria-label="Редактируется пользователем">' + ic('user-pen', 14) + '</span>' : '') + ibtn(p.hidden ? 'eye-off' : 'eye', p.hidden ? 'Скрыто — показать' : 'Видно — скрыть', { s: 'xs' }) })).join('');
  const keys = (sc.keys ?? []).map((k) => node({ label: k.keys, icon: 'keyboard', sel: sel.kind === 'key' && sel.id === k.id })).join('');
  // Zones and key bindings are actions (one ActionBase in the model); focus order and arrow groups only move the focus.
  let out = '';
  out += node({ label: 'Элементы', meta: String(sc.elements.length), open: true, kids: els });
  if (fields) out += node({ label: 'Поля', meta: String(placed.length), open: sel.kind === 'field', kids: fields });
  // Places of consoles (decision 139): next to «Поля», only when the scene holds one.
  if (o.consolePlaces && sel.scene === id) out += node({ label: 'Консоли', icon: 'square-terminal', meta: '1', open: true, kids: o.consolePlaces });
  let acts = '';
  // A zone being drawn or just closed is already a node of the tree, so the counters take it in.
  const drawn = sel.kind === 'zone' && (sel.id === '__new' || sel.id === '__poly') && sel.scene === id ? 1 : 0;
  if (zones) acts += node({ label: 'Зоны', meta: String(sc.zones.length + drawn), open: sel.kind !== 'field' && sel.kind !== 'key', kids: zones });
  if (keys) acts += node({ label: 'Сочетания клавиш', meta: String(sc.keys.length), open: sel.kind === 'key', kids: keys });
  const nActs = (sc.zones ?? []).length + drawn + (sc.keys ?? []).length;
  if (acts) out += node({ label: 'Действия', meta: String(nActs), open: sel.kind !== 'field' && sel.kind !== 'order' && sel.kind !== 'place', kids: acts });
  if (o.focus) {
    const nav = node({ label: 'Порядок обхода', icon: 'list-ordered', meta: id === 'form' ? '10' : '—', sel: sel.kind === 'order' });
    out += node({ label: 'Навигация клавиатурой', open: sel.kind === 'order', kids: nav });
  }
  // Places of menus on the scene (decision 58): the description is the scenario's, the scene holds where it stands.
  if (o.menuPlaces && sel.scene === id) out += node({ label: 'Меню', icon: 'square-menu', meta: String(o.menuPlacesCount ?? 2), open: true, kids: o.menuPlaces });
  return out;
}

/**
 * Scene tree of the left column.
 * @param {object} [o]
 * @param {{scene?: string, kind?: string, id?: string}} [o.sel] selection
 * @param {boolean} [o.stages] group by stages (R2+)
 * @param {boolean} [o.research] research kind marks
 * @param {boolean} [o.focus] focus order branch (R2+)
 * @param {string[]} [o.only] limit to these scenes (upload)
 * @param {string} [o.menus] children of the scenario's «Меню» node: descriptions of menus (decision 58)
 * @param {string} [o.consoles] children of the scenario's «Консоли» node: descriptions of consoles (decision 139)
 * @param {string} [o.attrs] children of the «Атрибуты системы» node: fields without a place, written by consoles
 * @param {number} [o.attrsCount] how many attributes `attrs` holds
 * @param {string} [o.consolePlaces] children of the expanded scene's «Консоли» node: places of consoles
 * @param {string} [o.menuPlaces] children of the expanded scene's «Меню» node: places of menus
 * @param {number} [o.menuPlacesCount] how many places the scene holds
 * @param {Record<string, string>} [o.owners] zone id → id of the element that holds it
 * @param {string[]} [o.unplaced] fields not yet placed on their scene in this state (`field-pick`)
 * @param {string[]} [o.goalOps] operations the goal checks in this state on top of the example data (the error of `checks`)
 * @param {boolean} [o.folded] directory folded into one scene by a group (R2)
 * @param {{id: string, before: string}} [o.drag] a scene being dragged and the scene it will land in front of
 * @param {boolean} [o.routesOpen] «Маршруты» stands open on its device level although nothing in it is selected
 * @param {boolean} [o.scrollToSel] the tree opens scrolled to its selected row
 * @param {boolean} [o.sceneFolded] the selected scene stands folded, so the rows after it stay in view
 * @param {boolean} [o.devicesFolded] «Устройства» stands folded although there are several devices
 * @param {string[]} [o.copied] devices past the first that already hold copies of its scenes and routes
 * @param {Object<string, Object<string, {n: number, html: string}>>} [o.extraScenes] scene rows a recording import put
 *   under a device of a stage, by stage id and device id: they replace the rows of that device folder
 * @param {Object<string, string>} [o.extraRoutes] route rows a recording import added, by device id
 * @param {string[]} [o.devFold] device folders of stages that stand folded, as `stageId:deviceId`
 * @param {number} [o.sceneCount] count of «Сцены» when a state puts its own scene rows in (`empty-loaded`)
 * @param {{kind: 'scene'|'stage', before: string}} [o.place] «Вставка» picks the place of a new scene or stage: the
 *   insertion line stands in front of `before` (a scene or a stage id), branches that cannot take the object are dimmed
 * @returns {string}
 */
export function tree(o = {}) {
  const sel = o.sel ?? {};
  let ids = o.only ?? V.scenes.map((s) => s.id);
  if (o.folded) ids = ids.filter((id) => !/^form-dir-sel-/.test(id));
  // A scene row belongs to one device: the selection names its device, the first one when it does not (decision 113).
  const devs0 = o.devices ?? DEVICES.slice(0, 1);
  const sceneNode = (id, devId = devs0[0].id) => {
    const sc = S[id];
    const mine = (sel.device ?? devs0[0].id) === devId;
    const expanded = mine && sel.scene === id && sel.kind !== 'device' && !o.sceneFolded;
    const zones = (sc.zones ?? []).length;
    const title = o.folded && id === 'form-dir' ? 'Справочник корреспондентов' : SCENE_TITLE[id];
    return node({
      label: title, thumb: IMG(sc.elements[sc.elements.length - 1].media === 'save-error' ? 'form' : sc.elements[0].media),
      // A copy whose screenshot kept the size of the source device is marked in the tree (decision 114).
      tags: `${endTags(id, o.research)}${(o.copied ?? []).includes(devId) ? `<span role="img" aria-label="Скриншот другого размера: нужен 1366 × 768" title="Скриншот другого размера: нужен 1366 × 768" style="display:inline-flex;color:var(--ou-warning-default)">${ic('triangle-alert', 16)}</span>` : ''}`, meta: zones ? `${zones}` : '', open: expanded,
      sel: mine && sel.scene === id && sel.kind === 'scene', kids: expanded ? sceneKids(id, sel, o) : '',
      cls: o.drag?.id === id ? 'is-dragging' : '',
    });
  };
  // Drag in progress: the insertion line stands before the scene the dragged one will land in front of.
  // The ghost of the dragged row rides on the line, only the thumbnail, over the thumbnails column, so it hides no row name; the stage
  // that receives the scene is highlighted.
  const dropline = o.drag ? `<li class="tb-simed-dropline" role="presentation" aria-hidden="true"><span class="tb-simed-dragghost" title="${SCENE_TITLE[o.drag.id]}"><img class="tb-simed-thumb" src="${IMG(S[o.drag.id].elements[0].media)}" alt="" /></span></li>` : '';
  // Picking a place for «Вставка» (owner, 2026-10-18): the same line as a drop, without a ghost — nothing is carried yet.
  const placeline = '<li class="tb-simed-dropline" role="presentation" aria-hidden="true"></li>';
  const lineBefore = (id) => (o.drag?.before === id ? dropline : '') + (o.place?.kind === 'scene' && o.place.before === id ? placeline : '');
  const noPlace = o.place ? 'is-noplace' : '';
  const empty = !ids.length;
  const devs = o.devices ?? DEVICES.slice(0, 1);
  // Devices that already hold copies of the first device's scenes and routes (`device-copied`).
  const filled = (d) => (o.copied ?? []).includes(d.id);
  const emptyRow = node({ label: '<span class="ou-text ou-text--body-s ou-text--tone-muted">Сцен пока нет</span>' });
  /**
   * Scenes of one stage, always under a device folder, one device included (owner, 2026-12-12, decision 113): the
   * device of a scenario is explicit in the tree, and a new device gets its folder in every stage at once.
   * @param {string[]} list scene ids of the stage on the first device
   * @param {string} stageId
   * @returns {string}
   */
  const stageBody = (list, stageId) => devs.map((d, i) => {
    const extra = o.extraScenes?.[stageId]?.[d.id];
    const has = i === 0 || filled(d) || !!extra;
    const scenes = extra ? extra.html : list.length ? list.map((id) => `${i === 0 ? lineBefore(id) : ''}${sceneNode(id, d.id)}`).join('') : emptyRow;
    return node({
      label: d.title, icon: d.icon, meta: extra ? `сцен ${extra.n}` : has ? `сцен ${list.length}` : 'сцен 0', open: !(o.devFold ?? []).includes(`${stageId}:${d.id}`),
      sel: sel.kind === 'stage-device' && sel.id === `${stageId}:${d.id}`,
      tags: has ? '' : tag('нет сцен', 'error'), kids: has ? scenes : emptyRow,
    });
  }).join('');
  let stageNodes;
  if (o.stages) {
    stageNodes = (o.stageList ?? STAGES).map((st) => {
      const list = st.scenes.filter((id) => ids.includes(id));
      const stageLine = o.place?.kind === 'stage' && o.place.before === st.id ? placeline : '';
      return stageLine + node({ label: st.title, icon: 'layers', meta: `сцен ${list.length}`, open: !(o.collapsed ?? []).includes(st.id), sel: sel.kind === 'stage' && sel.id === st.id, kids: stageBody(list, st.id), cls: o.drag && list.includes(o.drag.before) ? 'is-droptarget' : '' });
    }).join('');
  } else {
    stageNodes = stageBody(ids, 'all');
  }
  const fieldKids = empty ? '' : SC.fields.map((f) => node({ label: f.title, icon: fieldIcon(f.id), sel: sel.kind === 'field-def' && sel.id === f.id })).join('');
  // «+» of «Поля» opens the kinds of a new field (owner, 2026-12-13): the field is created in the scenario, without a place.
  const fields = node({ label: 'Поля', icon: 'text-cursor-input', meta: String(empty ? 0 : SC.fields.length), open: sel.kind === 'field-def', sel: sel.kind === 'fields', canAdd: true, kids: fieldKids, cls: noPlace });
  // «Атрибуты системы» (owner, 2026-12-22): fields without a place on any scene — the state of the system that commands
  // of a console write and the goal checks. One object with a field in the contract, a group of its own in the tree.
  const attrs = o.attrs ? node({ label: 'Атрибуты системы', icon: 'database', meta: String(o.attrsCount ?? 0), open: true, sel: sel.kind === 'attrs', canAdd: true, kids: o.attrs, cls: noPlace }) : '';
  // «Консоли» (decision 139): after «Поля», only when the scenario has a console; the commands lie under the console.
  const consoles = o.consoles ? node({ label: 'Консоли', icon: 'square-terminal', meta: String(o.consolesCount ?? 1), open: true, sel: sel.kind === 'consoles', kids: o.consoles, cls: noPlace }) : '';
  const menus = o.menus ? node({ label: 'Меню', icon: 'square-menu', meta: '3', open: true, sel: sel.kind === 'menus', kids: o.menus, cls: noPlace }) : '';
  // Operations (decision 86): common to every device, under the fields; the meta says whether the goal checks one.
  const goalOps = o.goalOps ?? [];
  const inGoal = (id) => goalOps.includes(id) || SC.goal.checks.some((c) => c.operation === id);
  const opKids = empty ? '' : OPERATIONS.map((x) => node({ label: x.title, icon: 'list-checks', meta: inGoal(x.id) ? 'в цели' : 'не задействована', sel: sel.kind === 'operation' && sel.id === x.id })).join('');
  const operations = o.research ? '' : node({ label: 'Операции', icon: 'list-checks', meta: String(empty ? 0 : OPERATIONS.length), open: sel.kind === 'operation', kids: opKids, cls: noPlace });
  // A goal check is a condition over fields and operations (decision 86): named after its field or operation.
  const checkKids = empty ? '' : SC.goal.checks.map((c) => node({ label: checkName(c), icon: 'circle-check', meta: `${c.critical ? 'критичная · ' : ''}вес ${c.weight}`, sel: sel.kind === 'check' && sel.id === checkKey(c) })).join('');
  // With neither fields nor operations a goal check has nothing to name: «+» is unavailable and says why (owner, 2026-12-13).
  const goal = o.research ? '' : node({ label: 'Цель', icon: 'target', meta: `проверок ${empty ? 0 : SC.goal.checks.length + goalOps.length}`, open: sel.kind === 'check' || sel.kind === 'goal', sel: sel.kind === 'goal', canAdd: true, addOff: empty && sel.kind === 'goal' ? 'Сначала добавьте поле или операцию: условию проверки нужно, что проверять' : undefined, kids: checkKids, cls: noPlace });
  // «Вид информационной системы» (decision 48): the look inside the frame and the scenario's fonts, one node of the common part.
  const look = node({ label: 'Вид информационной системы', icon: 'palette', meta: empty ? '' : 'Golos Text', sel: sel.kind === 'look', go: sel.kind === 'look' || o.place ? undefined : 'look', cls: noPlace });
  const deviceKids = devs.map((d) => node({ label: d.title, icon: d.icon, meta: d.size, sel: sel.kind === 'device' && sel.id === d.id })).join('');
  const devices = node({ label: 'Устройства', icon: 'monitor-smartphone', meta: String(devs.length), open: sel.kind === 'device' || sel.kind === 'devices' || (devs.length > 1 && !o.devicesFolded), sel: sel.kind === 'devices', kids: deviceKids, cls: noPlace });
  // A route carries its map colour into the tree (owner, 2026-10-18).
  const routeNodes = ROUTES.map((r) => node({ label: r.title, icon: 'route', iconColor: r.color, meta: `оценка ${r.rating}`, sel: sel.kind === 'route' && sel.id === r.id })).join('');
  const routesOpen = sel.kind === 'route' || sel.kind === 'routes';
  // Routes lie under their device too, one device included (decision 113).
  const xr = o.extraRoutes ?? {};
  const own = (d, i) => (i === 0 || filled(d) ? ROUTES.length : 0);
  const routeKids = devs.map((d, i) => node({ label: d.title, icon: d.icon, meta: String(own(d, i) + (xr[d.id] ? 1 : 0)), open: (i === 0 && routesOpen) || !!xr[d.id], kids: (i === 0 ? routeNodes : filled(d) ? ROUTES.map((x) => node({ label: x.title, icon: 'route', iconColor: x.color, meta: `оценка ${x.rating}` })).join('') : '') + (xr[d.id] ?? '') })).join('');
  const nRoutes = ROUTES.length + Object.keys(xr).length;
  const routes = (o.routes ?? !!o.focus) && !empty ? node({ label: 'Маршруты', icon: 'route', meta: String(nRoutes), open: routesOpen || !!o.routesOpen || !!Object.keys(xr).length, sel: sel.kind === 'routes', kids: routeKids, cls: noPlace }) : '';
  // «Сцены» (owner, 2026-12-12): the scenes, or the stages holding them, are a section of the root like «Поля» and
  // «Маршруты», not a run of rows among the sections. Without stages the scenes lie straight in it.
  const nScenes = o.sceneCount ?? (empty ? 0 : ids.length);
  const scenes = node({ label: 'Сцены', icon: 'app-window', meta: o.stages ? `сцен ${nScenes} · этапов ${(o.stageList ?? STAGES).length}` : String(nScenes), open: true, sel: sel.kind === 'scenes', kids: stageNodes });
  const root = node({ label: 'Регистрация входящего письма', icon: 'clipboard-list', open: true, sel: sel.kind === 'scenario', kids: `${fields}${attrs}${consoles}${operations}${menus}${goal}${look}${devices}${routes}${scenes}` });
  // While the tree waits for a place, row actions are hidden: «+» and «…» would start another action (owner, 2026-10-19).
  const rows = o.place ? root.replace(/<button type="button" class="ou-iconbtn[^"]*" aria-label="(Добавить|Действия)"[^>]*>[\s\S]*?<\/button>/g, '') : root;
  // The tree scrolls to its selected row when the state opens, as the editor does on selection (decision 2026-10-17).
  return `<ul class="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Структура сценария"${o.scrollToSel ? ' data-wf-scrollsel' : ''}>${rows}</ul>`;
}

/** Devices of the illustrative scenario, in priority order. */
export const DEVICES = [
  { id: 'wuxga', title: 'Монитор WUXGA', size: '1920 × 1200', icon: 'monitor' },
  { id: 'laptop', title: 'Ноутбук', size: '1366 × 768', icon: 'laptop' },
];

/**
 * Left column in two collapsible parts, as the side bar of VS Code (owner, 2026-10-18): the scenario on top —
 * «Структура» and «Реакции» — and the images below, a resource the scenes are built from; the splitter between
 * them sets the height. Collapsed, the images part keeps only its header.
 * @param {string} inner content of the scenario part under its tabs
 * @param {'scenes'|'reactions'} [tab]
 * @param {boolean} [actions=true] show create actions under the tree
 * @param {{images?: string, topCollapsed?: boolean, imagesCount?: number, linkOff?: string, linkPaused?: boolean}} [o] content of the expanded images part (absent — collapsed); the
 *   scenario part collapsed to its header — the images part then takes the whole height; `imagesCount` overrides the
 *   number of images in its header (a new scenario has none); `linkOff` — «Связать с папкой…» is disabled, its
 *   tooltip open with this text (a browser without the File System Access API); `linkPaused` — it is disabled, the
 *   folder is still chosen and the link waits for the browser's permission
 * @returns {string}
 */
export function left(inner, tab = 'scenes', actions = true, o = {}) {
  const tabs = `<nav class="ou-tabs ou-tabs--underline ou-tabs--s ou-tabs--stretch"><div class="ou-tabs__list" role="tablist" aria-label="Сценарий">
    <button type="button" class="ou-tabs__tab${tab === 'scenes' ? ' is-active' : ''}" role="tab" aria-selected="${tab === 'scenes'}" onclick="showState(null,'scene')">Структура</button>
    <button type="button" class="ou-tabs__tab${tab === 'reactions' ? ' is-active' : ''}" role="tab" aria-selected="${tab === 'reactions'}" onclick="showState(null,'reactions')">Реакции</button>
  </div></nav>`;
  const top = `<div class="tb-simed-pane__head">${ibtn('chevron-down', 'Свернуть сценарий', { s: 'xs', go: 'pane-collapsed' })}${tabs}</div>`;
  // Collapsed, the scenario part is one header row: no tabs without content under them.
  const topCollapsed = `<section class="tb-simed-pane is-collapsed" aria-label="Сценарий"><div class="tb-simed-pane__head">${ibtn('chevron-right', 'Развернуть сценарий', { s: 'xs', go: 'images-open' })}${txt('Сценарий', 'body-s w-semibold')}<span class="ou-tree__meta">${Object.keys(S).length} сцен</span></div></section>`;
  // No «+ Сцена» above the tree (decision 21): the «+» of the row that holds scenes («Сцены», stage or device) adds one.
  const act = '';
  const open = !!o.images;
  const imgHead = `<div class="tb-simed-pane__head">${ibtn(open ? 'chevron-down' : 'chevron-right', open ? 'Свернуть изображения' : 'Развернуть изображения', { s: 'xs', go: open ? 'scene' : 'images-open' })}${txt('Изображения', 'body-s w-semibold')}<span class="ou-tree__meta">${o.imagesCount ?? Object.keys(MEDIA).length}</span>${grow}${open ? `${ibtn('folder-plus', 'Новая папка', { s: 'xs' })}${o.linkOff ? `<span class="ou-tip is-open" data-placement="left">${ibtn('folder-sync', 'Связать с папкой…', { s: 'xs', dis: true })}<span class="ou-tip__bubble ou-tip__bubble--wrap" role="tooltip" style="width:var(--wf-size-240)">${o.linkOff}</span></span>` : ibtn('folder-sync', 'Связать с папкой…', { s: 'xs', go: 'library-folder', dis: o.linkPaused })}` : ''}${ibtn('upload', 'Загрузить изображения', { s: 'xs', go: 'upload' })}${ibtn('layout-grid', 'Открыть галерею (Alt+3)', { s: 'xs', go: 'library' })}</div>`;
  const images = `<section class="tb-simed-pane tb-simed-pane--images${open ? ' is-open' : ''}${o.topCollapsed ? ' is-full' : ''}" aria-label="Изображения">${open && !o.topCollapsed ? '<div class="tb-simed-splitter tb-simed-splitter--top" role="separator" aria-orientation="horizontal" aria-label="Высота панели изображений" tabindex="0"></div>' : ''}${imgHead}${open ? `<div class="tb-simed-pane__body">${o.images}</div>` : ''}</section>`;
  const scenario = o.topCollapsed ? topCollapsed : `<section class="tb-simed-pane" aria-label="Сценарий">${top}<div class="tb-simed-pane__body">${act}${inner}</div></section>`;
  return `<aside class="wf-simed__left wf-simed__left--panes">${scenario}${images}</aside>`;
}

/**
 * Bottom dock with live checks.
 * @param {object} [o]
 * @param {boolean} [o.open] expanded
 * @param {number} [o.err]
 * @param {number} [o.warn]
 * @param {string} [o.list] expanded list markup
 * @returns {string}
 */
export function dock(o = {}) {
  const { open, err = 0, warn = 2, list = '', title = 'Проверки' } = o;
  const sum = `${err ? tag(`${err} ${errWord(err)}`, 'error') : txt('Ошибок нет', 'body-s tone-muted')}${warn ? tag(`${warn} предупр.`, 'warning') : ''}`;
  void sum;
  const panel = open ? `<section class="tb-simed-problems" aria-label="${title}"><div class="tb-simed-splitter tb-simed-splitter--top" role="separator" aria-orientation="horizontal" aria-label="Высота панели" tabindex="0"></div>${row(`${txt(title, 'body-s w-semibold')}${grow}${ibtn('x', 'Закрыть панель', { go: 'scene' })}`)}<div class="wf-simed__docklist">${list}</div></section>` : '';
  return `<div class="wf-simed__dock">${panel}<footer class="tb-simed-statusbar" role="status" aria-label="Строка состояния"><!--wf-statusbar--></footer></div>`;
}

/**
 * Icon of the object kind by the last step of the panel path, the same icon the tree gives the object. The title of an
 * object named after a button of the system («+ Создать») then reads as a name, not as a command (owner, 2026-12-12).
 * Kinds the tree draws without an icon (the scenario root, a milestone) get none.
 */
const KIND_ICON = {
  Зона: 'mouse-pointer-click', Элемент: 'image', Сцена: 'app-window', 'Поле на сцене': 'text-cursor-input', Поля: 'text-cursor-input',
  'Сочетание клавиш': 'keyboard', 'Место меню': 'square-menu', Меню: 'square-menu', Операции: 'list-checks', Маршруты: 'route',
  Этапы: 'layers', Цель: 'target', Консоли: 'square-terminal', 'Место консоли': 'square-terminal', Команда: 'terminal', Подкоманда: 'terminal', Устройства: 'monitor-smartphone', Провал: 'circle-x', Финал: 'circle-stop',
};

/**
 * Right-panel heading: parent path and object title, with the icon of the object kind before the title.
 * @param {string} parent
 * @param {string} title
 * @param {string} [actions] extra actions markup
 * @returns {string}
 */
export function phead(parent, title, actions = '') {
  const kind = KIND_ICON[parent.split(' › ').pop()];
  const icon = kind ? `<span class="tb-simed-phead__ico" role="img" aria-hidden="true">${ic(kind, 20)}</span>` : '';
  return `<div class="ou-stack ou-stack--gap-1">${txt(parent, 'caption tone-muted')}${row(`${icon}<h2 class="ou-text ou-text--heading-s">${title}</h2>${grow}${actions}${ibtn('ellipsis', 'Действия')}`)}</div>`;
}

/**
 * Complete editor state.
 * @param {object} p
 * @param {string} p.id state id
 * @param {string} [p.head] header markup
 * @param {string} [p.banner] banner under the header
 * @param {string} [p.left] left column markup (omitted in map mode)
 * @param {string} p.center center markup
 * @param {string} [p.right] right column markup
 * @param {string} [p.dock] dock markup
 * @param {string} [p.overlay] modal or popover over the window
 * @param {boolean} [p.map] map mode layout
 * @param {number} [p.fit] width of the editor window in pixels, for the states of a narrow screen (owner, 2026-12-22)
 *   — with it the overlay lies inside the window frame, so a modal is as wide as that window
 * @returns {string}
 */
export function state(p) {
  // The stage of a scene is shown only where the scenario has stages (owner, 2026-12-12): a tree without stages next to
  // «Этап: Регистрация» in the properties contradicts itself. The tree with stages counts them in «Сцены».
  if (p.left && p.right && !p.left.includes(' · этапов ')) p = { ...p, right: p.right.replace(/<!--wf-stage-row-->[\s\S]*?<!--\/wf-stage-row-->/g, '') };
  else if (p.right) p = { ...p, right: p.right.replace(/<!--\/?wf-stage-row-->/g, '') };
  if (p.hide?.length) {
    const hideL = p.hide.includes('left');
    const hideR = p.hide.includes('right');
    const body = !hideL && hideR ? 'wf-simed__body--noright' : hideL && !hideR ? 'wf-simed__body--noleft' : 'wf-simed__body--nopanels';
    const inner = state({ ...p, hide: undefined });
    let out = inner.replace('<div class="wf-simed__body">', `<div class="wf-simed__body ${body}">`);
    if (hideL) {
      out = out.replace(/<aside class="wf-simed__left[^"]*">[\s\S]*?<\/aside>/, '').replace(/<div class="tb-simed-splitter tb-simed-splitter--left"[^>]*><\/div>/, '')
        .replace(/class="(ou-iconbtn[^"]*) is-active"( aria-label="Панель «Структура»)/, 'class="$1"$2');
    }
    if (hideR) {
      out = out.replace(/<aside class="wf-simed__right">[\s\S]*?<\/aside>/, '').replace(/<div class="tb-simed-splitter tb-simed-splitter--right"[^>]*><\/div>/, '')
        .replace(/class="(ou-iconbtn[^"]*) is-active"( aria-label="Панель свойств)/, 'class="$1"$2');
    }
    return out;
  }
  const body = p.map
    ? `<div class="wf-simed__body wf-simed__body--map"><div class="tb-simed-splitter tb-simed-splitter--right" role="separator" aria-orientation="vertical" aria-label="Ширина панели свойств" tabindex="0"></div><section class="wf-simed__center">${p.center}</section><aside class="wf-simed__right"><div class="ou-formgroup ou-formgroup--one" style="grid-template-columns:minmax(0,1fr)">${p.right ?? ''}</div></aside></div>`
    : `<div class="wf-simed__body"><div class="tb-simed-splitter tb-simed-splitter--left" role="separator" aria-orientation="vertical" aria-label="Ширина левой панели" tabindex="0"></div><div class="tb-simed-splitter tb-simed-splitter--right" role="separator" aria-orientation="vertical" aria-label="Ширина панели свойств" tabindex="0"></div>${p.left ?? ''}<section class="wf-simed__center">${p.center}</section><aside class="wf-simed__right"><div class="ou-formgroup ou-formgroup--one" style="grid-template-columns:minmax(0,1fr)">${p.right ?? ''}</div></aside></div>`;
  const m = /<!--wf-ctx:([^>]*)-->/.exec(p.center ?? '');
  const mapCtx = `${ibtn('map', 'Миникарта', { s: 'l', active: p.minimap !== false })}<span class="ou-separator ou-separator--vertical" role="separator"></span>`;
  // A state may add to its toolbar (the route layers on the second level of the map, decision 84).
  const ex = /<!--wf-ctx-extra:([^>]*)-->/.exec(p.center ?? '');
  // The second level of the map has no drawing tools: zones are drawn in the scene editor (decision 85).
  const ms = /<!--wf-ctx-ms:([^>]*)-->/.exec(p.center ?? '');
  const base = m ? decodeURIComponent(m[1]) : (p.map ? mapCtx : sceneTools());
  // Nor the layer of entries and exits: routes and that layer never share a canvas (decision 126, addendum 2026-12-14).
  const noExits = (h) => h.replace(/<button type="button" class="ou-iconbtn[^"]*" aria-label="Показывать выходы со сцены"[^>]*>[\s\S]*?<\/button>/, '');
  const ctx = (ms ? noExits(base).replace(/^<div class="ou-iconbtn-group">[\s\S]*?<\/div>/, decodeURIComponent(ms[1])) : base) + (ex ? `${decodeURIComponent(ex[1])}<span class="ou-separator ou-separator--vertical" role="separator"></span>` : '');
  const vsepRe = /(<span class="ou-separator ou-separator--vertical" role="separator"><\/span>\s*){2,}/g;
  const rawHead = (p.head ?? header()).replace('<!--wf-ctx-->', ctx).replace(vsepRe, '<span class="ou-separator ou-separator--vertical" role="separator"></span>\n  ');
  const sm = /<!--wf-status:([^>]*)-->/.exec(rawHead);
  const head = rawHead.replace(/<!--wf-status:[^>]*-->/, '');
  const statusHtml = sm ? decodeURIComponent(sm[1]) : '';
  const dockHtml = (p.dock ?? dock()).replace('<!--wf-statusbar-->', statusHtml);
  // The «Проверки» button is a toggle of the problems panel: pressed while the panel is open.
  // «Проверки» and «Реакции» are toggles of the bottom panel: pressed while their panel is open.
  const docked = /<section class="tb-simed-problems" aria-label="([^"]+)"/.exec(dockHtml)?.[1];
  const headOut = docked ? head.replace(new RegExp(`class="(ou-iconbtn[^"]*)"( aria-label="${docked}")`), 'class="$1 is-active" aria-pressed="true"$2') : head;
  return `<div id="wf-${p.id}" class="wf-state">
<div class="wf-simed"${p.fit ? ` data-wf-demo style="width:${p.fit}px;margin-inline:auto;outline:var(--wf-border-w) solid var(--ou-border-strong)"` : ''}>
${headOut}
${p.banner ?? ''}
${body}
${dockHtml}
${p.fit ? p.overlay ?? '' : ''}</div>
${p.fit ? '' : p.overlay ?? ''}
</div>`;
}

/**
 * Canvas toolbar of the scene mode.
 * @param {object} [o]
 * @param {number} [o.tool] active tool index: 0 select, 1 rect, 2 ellipse, 3 polygon, 4 field
 * @param {boolean} [o.fields]
 * @param {boolean} [o.order] focus order view
 * @param {boolean} [o.focusPreview]
 * @param {string} [o.route] active route chip
 * @param {string} [o.status] status line on the right
 * @returns {string}
 */
/**
 * Zoom control of the canvas and the map: out, current value with presets, in, fit to the window.
 * @param {string} value current zoom, e.g. «62 %»
 * @returns {string}
 */
export function zoomCtl(value, compact = false) {
  // A narrow window drops the select of the presets (owner, 2026-12-22): «−», «+» and «Вписать» stay, the value moves into
  // the hints of the buttons.
  if (compact) return row(`${ibtn('minus', `Уменьшить · ${value}`, { s: 'l' })}${ibtn('plus', `Увеличить · ${value}`, { s: 'l' })}${ibtn('maximize', 'Вписать в окно', { s: 'l' })}`, 'ou-stack--gap-1');
  return row(`${ibtn('minus', 'Уменьшить', { s: 'l' })}<span style="display:inline-flex;--ou-select-min-width:var(--wf-size-100)">${sel(value, ['Вписать в окно', '50 %', '100 %', '150 %', '200 %'], { label: 'Масштаб' })}</span>${ibtn('plus', 'Увеличить', { s: 'l' })}${ibtn('maximize', 'Вписать в окно', { s: 'l' })}`, 'ou-stack--gap-1');
}

/**
 * Menu items of the toolbar groups that a narrow window moved into «Ещё» (owner, 2026-12-22). Each item keeps its icon,
 * label and shortcut; a toggle shows its check. The items stand in the order of the toolbar, left to right.
 * @param {Array<'view'|'next'|'panels'>} over groups moved into the menu
 * @param {{fields?: boolean, order?: boolean, focusPreview?: boolean, exits?: boolean, map?: boolean}} [v] state of the toggles
 * @returns {string}
 */
export function moreItems(over, v = {}) {
  const item = (icon, title, o = {}) => {
    const check = o.on !== undefined;
    const role = check ? 'menuitemcheckbox' : 'menuitem';
    return `<button type="button" class="ou-menu__item${o.on ? ' is-selected' : ''}" role="${role}"${check ? ` aria-checked="${o.on}"` : ''}${o.dis ? ' aria-disabled="true"' : ''}${o.tip ? ` title="${o.tip}"` : ''}>${check ? `<span class="ou-menu__check">${ic('check', 14)}</span>` : ''}<span class="ou-menu__item-ico">${ic(icon, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span><span class="ou-menu__item-meta">${o.keys ?? ''}</span></button>`;
  };
  const parts = [];
  // «Миникарта» works (card 10.11, PLAN_sim_minimap.md, point 2): a check box like the other toggles of the menu.
  if (over.includes('next') && v.map) parts.push(item('map', 'Миникарта', { on: true }) + item('layout-grid', 'Упорядочить автоматически', { dis: true, tip: 'Следующий этап' }));
  if (over.includes('view') && !v.map) {
    parts.push(item('rectangle-ellipsis', 'Показывать поля', { on: !!v.fields }) + item('square-dashed', 'Показывать зоны действий', { on: true }) + item('log-out', 'Показывать выходы со сцены', { on: !!v.exits }));
    parts.push(item('list-ordered', 'Показывать порядок обхода', { on: !!v.order }) + item('focus', 'Показывать вид в фокусе', { on: !!v.focusPreview }));
  }
  if (over.includes('panels')) parts.push(item('panel-left', 'Панель «Структура»', { on: !v.map, dis: v.map, keys: 'Ctrl+B' }) + item('panel-right', 'Панель свойств', { on: true, keys: 'Ctrl+Alt+B' }));
  return parts.join('<div class="ou-menu__divider" role="separator"></div>');
}

export function tools(o = {}) {
  const { tool = 0, fields = false, order = false, focusPreview = false, exits = false, status, over } = o;
  return `<!--wf-ctx:${encodeURIComponent(sceneTools({ tool, fields, order, focusPreview, exits, over }))}-->${status ? row(txt(status, 'body-s tone-muted')) : ''}`;
}

/**
 * Drawing tools and display toggles of the scene mode, as toolbar buttons.
 * @param {{tool?: number, fields?: boolean, order?: boolean, focusPreview?: boolean, exits?: boolean}} [o] `exits` — the
 *   layer of the exits of the scene (decision 126); the states drawn before it show the layer switched off
 * @returns {string}
 */
export function sceneTools(o = {}) {
  const { tool = 0, fields = false, order = false, focusPreview = false, exits = false, over = [] } = o;
  const vsep = '<span class="ou-separator ou-separator--vertical" role="separator"></span>';
  const drawing = [['mouse-pointer-2', 'Выбор (V)'], ['square', 'Прямоугольная зона (R)'], ['circle', 'Эллипс (E)'], ['pentagon', 'Многоугольник (P)'], ['text-cursor-input', 'Место поля (F)']]
    .map(([i, l], n) => ibtn(i, l, { s: 'l', active: n === tool })).join('');
  // Two groups, as in the tree: what is on the scene (fields, action zones) and how the keyboard focus moves.
  const show = [['rectangle-ellipsis', 'Показывать поля', fields], ['square-dashed', 'Показывать зоны действий', true], ['log-out', 'Показывать выходы со сцены', exits]]
    .map(([i, l, on]) => ibtn(i, l, { s: 'l', active: on })).join('');
  const nav = [['list-ordered', 'Показывать порядок обхода', order], ['focus', 'Показывать вид в фокусе', focusPreview]]
    .map(([i, l, on]) => ibtn(i, l, { s: 'l', active: on })).join('');
  // A narrow window moves the view toggles into «Ещё» (owner, 2026-12-22); the drawing tools always stay.
  if (over.includes('view')) return `<div class="ou-iconbtn-group">${drawing}</div>${vsep}`;
  return `<div class="ou-iconbtn-group">${drawing}</div>${vsep}<div class="ou-iconbtn-group">${show}</div>${vsep}<div class="ou-iconbtn-group">${nav}</div>${vsep}`;
}

/**
 * Caption under the canvas.
 * @param {string} id scene id
 * @param {string} [extra]
 * @param {number} [drawn] zones being drawn, not yet in the scene's list
 * @param {number} [fields] field places shown in this state, when the canvas draws a subset (`field-pick`)
 * @returns {string}
 */
export function caption(id, extra = '', drawn = 0, fields) {
  const sc = S[id];
  const z = (sc.zones ?? []).length + drawn; const f = fields ?? (sc.fields ?? []).length; const k = (sc.keys ?? []).length;
  return row(`${txt(`${SCENE_TITLE[id]} · <span class="ou-text ou-text--mono-s">${id}</span> · 1920 × 1200 · зон ${z} · полей ${f} · сочетаний ${k}`, 'body-s tone-muted')}${grow}${extra}`);
}

export { esc };
