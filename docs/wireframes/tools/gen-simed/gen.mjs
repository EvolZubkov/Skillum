/**
 * @module gen-simed/gen
 * @description Builds docs/wireframes/sim-scenario-editor.html: one desktop editor window of the
 * «Сценарий в ИС» track with every state of steps R1-R4 on the v2 model (with focus, П1б).
 * Usage: node gen.mjs <repo-root>
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, SC, V, S, MEDIA, ROUTES, SCENE_TITLE, FT, IMG, endsOf, checkKey, zt, USED, iconSymbol, ic, btn, ibtn, seg, tag, sel, inp, sw, row, col, grow,
  txt, grid, kpi, canvas, box, HANDLES, ff, area, OT,
} from './lib.mjs';
import { mapView2, transitionPairs } from './map2.mjs';
import {
  MENUS, OVERRIDE, CTX, frames, levelPicture, recolored, contextPicture, pointer, expanders, menuDescNodes, placeNodes, menuDescPanel,
  barPlacePanel, dropPlacePanel, pickPanel, contextPlacePanel,
} from './menus.mjs';
import { galleryTiles, galleryImagePanel, galleryPreview, imagesPane, uploadReport, folderTree, TITLES } from './gallery.mjs';
import { scenarioPanel, fieldDefPanel, goalPanel, goalCheckPanel, operationPanel, stagePanel } from './inspector.mjs';
import { deviceProps, devicesPanel, stageDevicePanel, deviceCopyBody, customDeviceBody } from './devices.mjs';
import { DEVICES } from './shell.mjs';
import { ACCEPTED } from './acceptance.mjs';
import { lookOverlay, pipetteOverlay, lookPanel, lookField, PLACEHOLDER } from './look.mjs';
import { exitsLayer, exitsSection, entriesSection, exitsOf, exitPanel, exitsLegend, linkLabel } from './exits.mjs';
import { header, tree, left, dock, state, tools, caption, endTags, STAGES, zoomCtl, phead, node } from './shell.mjs';
import { consoleGraph, consoleDict, graphCenter, routerNodes, routerAttrNodes, RATTRS, gstatePanel, gedgePanel, ghere, gprintPanel, gaskPanel, groutePanel, gmsPanel, gattrPanel, gdictPanel } from './cgraph.mjs';
import { PANO, MAX_POS, ROWS, ROW_H, ROMASHKA, TRADE, SZONES, ROW_MENU, SCROLL_ICON, withScroll, scrollEl, scrollCanvas, shot, panoColumn, rowMenu as scrollRowMenu, markScrollRow, tileUrl } from './scroll.mjs';
import { xywh, chk, card, radios } from './lib.mjs';
import { FOLDERS, TITLES as MEDIA_TITLES } from './gallery.mjs';
import { CON, CON_PLACE, BANNER, USAGE_JOURNAL, consoleView, consoleNodes, consolePlaceNodes, consolePanel, commandPanel, subcommandPanel, patternPanel, placePanel } from './console.mjs';
import {
  scenePanel, startFinale, zonePanel, elementPanel, fieldPanel, fieldNewPanel, keyPanel, routePanel, routesPanel, orderPanel,
  imagePanel, dialog, reactionsTree, eventPanel, conditionRows, exprTerms,
} from './panels.mjs';

const R2SUB = 'Монитор WUXGA · 16 сцен · 3 этапа · 3 маршрута';
const routeChip = (name) => `<span class="ou-chip ou-chip--s ou-chip--removable"><span class="ou-chip__icon">${ic('route', 14)}</span><button type="button" class="ou-chip__action">Маршрут: ${name}</button><button type="button" class="ou-chip__close" aria-label="Снять маршрут">${ic('x', 10)}</button></span>`;
const sceneCenter = (id, canvasOpts = {}, toolOpts = {}, capExtra = '') => `${tools(toolOpts)}<div class="wf-simed__view">${canvas(id, canvasOpts)}</div>${caption(id, (toolOpts.route ? routeChip(toolOpts.route) : '') + capExtra, toolOpts.drawn ?? 0, canvasOpts.fieldList?.length)}`;

/* ───────────────────────── Map ───────────────────────── */
/**
 * Route layers button of the toolbar (decisions 84, 85): a dropdown with «Все» and a checkbox per route. The label
 * tells what is drawn: «Все маршруты», the colours of the shown routes and «N из M», «Маршруты скрыты», or the colour
 * and the name of the route selected in the tree. It always works: checking other routes or «Все» while a route is
 * selected moves the tree selection to «Маршруты».
 * In a narrow window (`compact`, owner 2026-12-22) the label keeps only the colours of the shown routes; the words go to
 * the hint of the button.
 * @param {{off?: string[], open?: boolean, single?: {title: string, color: string}, compact?: boolean}} [o]
 * @returns {string}
 */
function routeLayers(o = {}) {
  const { off = [], open = false, single, compact } = o;
  const swatch = (r) => `<span class="tb-simed-layer__swatch" style="background:${r.color}"></span>`;
  const shown = single ? [single] : ROUTES.filter((r) => !off.includes(r.id));
  const label = single ? `${swatch(single)}<span>${single.title}</span>`
    : !ROUTES.length ? '<span>Маршрутов нет</span>'
    : !off.length ? '<span>Все маршруты</span>'
    : shown.length ? `${shown.map(swatch).join('')}<span>${shown.length} из ${ROUTES.length}</span>` : '<span>Маршруты скрыты</span>';
  const words = label.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const shortLabel = shown.length ? shown.map(swatch).join('') : '';
  const check = (on, inner, role = 'menuitemcheckbox') => `<button type="button" class="ou-menu__item${on ? ' is-selected' : ''}" role="${role}" aria-checked="${on}"><span class="ou-menu__check">${ic('check', 14)}</span>${inner}</button>`;
  const menu = open ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Показывать маршруты" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:30;min-width:var(--wf-size-280)">${check(!single && !off.length, '<span class="ou-menu__item-text"><span class="ou-menu__item-title">Все</span></span>')}<div class="ou-menu__divider" role="separator"></div>${ROUTES.map((r) => check(single ? r.id === single.id : !off.includes(r.id), `${swatch(r)}<span class="ou-menu__item-text"><span class="ou-menu__item-title">${r.title}</span></span>`)).join('')}</div>` : '';
  return `<span style="position:relative;display:inline-flex"><button type="button" class="ou-btn ou-btn--ghost ou-btn--m" aria-haspopup="menu"${open ? ' aria-expanded="true"' : ''} title="${compact ? `Маршруты на карте: ${words}` : 'Маршруты на карте'}"><span class="ou-btn__ico">${ic('layers', 16)}</span>${compact ? shortLabel : label}<span class="ou-btn__ico">${ic('chevron-down', 14)}</span></button>${menu}</span>`;
}

/**
 * Map toolbar (decision 84): minimap and auto layout, then the route layers and «Подсветить оптимум».
 * @param {{off?: string[], open?: boolean, single?: {title: string, color: string}, opt?: boolean, view?: 'transitions', compact?: boolean, over?: string[]}} [o]
 * @returns {string}
 */
function mapTools(o = {}) {
  // Everything of the map mode lives in the toolbar (owner decision 2026-10-17); the field above the map is gone.
  const vsep = '<span class="ou-separator ou-separator--vertical" role="separator"></span>';
  // A narrow window moves the tools of the next stage into «Ещё» (owner, 2026-12-22).
  const toggles = (o.over ?? []).includes('next') ? '' : `<div class="ou-iconbtn-group">${ibtn('map', 'Миникарта', { s: 'l', active: true })}${ibtn('layout-grid', 'Упорядочить автоматически', { s: 'l' })}</div>${vsep}`;
  // A toggle: pressed while the optimum is highlighted; off with one route shown or the optimum layer hidden.
  const shown = o.single ? 1 : ROUTES.length - (o.off ?? []).length;
  const optHidden = (o.off ?? []).includes('keys');
  const optTip = shown < 2 ? 'Подсветить оптимум — нужно больше одного маршрута на карте' : optHidden ? 'Подсветить оптимум — маршрут-оптимум скрыт' : 'Подсветить оптимум';
  const opt = ibtn('sparkles', optTip, { s: 'l', active: o.opt, dis: shown < 2 || optHidden }).replace('<button ', `<button aria-pressed="${!!o.opt}" `);
  // Two views of the map, never mixed (decision 126, addendum 2026-12-14): «Маршруты» and «Переходы». The route layers and
  // the optimum belong to «Маршруты» only.
  const views = seg([{ label: 'Маршруты', icon: 'route', go: 'map' }, { label: 'Переходы', icon: 'arrow-right-left', go: 'map-transitions' }], o.view === 'transitions' ? 1 : 0, { label: 'Вид карты' });
  const routesPart = o.view === 'transitions' ? `${transFilterBtn(o.filter)}${vsep}` : `${routeLayers(o)}${opt}${vsep}`;
  return `<!--wf-ctx:${encodeURIComponent(`${toggles}${views}${vsep}${routesPart}`)}-->`;
}

/**
 * Filter of the lines of the «Переходы» view (owner, 2026-12-14), the usual «filter button + applied conditions» pattern
 * of the DS filter bar. The button is a funnel and «Фильтр»; with a filter on it carries the count of hidden conditions,
 * the menu keeps the check boxes. Hiding a stage hides every line that has a scene in it; the counters on the cards stay
 * whole.
 * @param {{plain?: boolean, cond?: boolean, hiddenStages?: string[], open?: boolean}} [o]
 * @returns {string}
 */
function transFilterBtn(o = {}) {
  const { plain = true, cond = true, hiddenStages = [], open = false } = o;
  const n = transHidden(o).length;
  const check = (on, title, sample = '') => `<button type="button" class="ou-menu__item${on ? ' is-selected' : ''}" role="menuitemcheckbox" aria-checked="${on}"><span class="ou-menu__check">${ic('check', 14)}</span>${sample}<span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span></button>`;
  const sample = (dashed) => `<span class="tb-simed-legend" style="border-top-color:var(--ou-fg-default)${dashed ? ';border-top-style:dashed' : ''}"></span>`;
  const group = (title) => `<div class="ou-menu__label" style="position:static">${title}</div>`;
  const menu = open ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Фильтр переходов" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:30;min-width:var(--wf-size-360)"><div class="ou-menu__group">${group('Переходы')}${check(plain, 'Без условия', sample(false))}${check(cond, 'С условием, «иначе» или задержкой', sample(true))}</div><div class="ou-menu__divider" role="separator"></div><div class="ou-menu__group">${group('Сцены этапов')}${STAGES.map((st) => check(!hiddenStages.includes(st.id), st.title)).join('')}</div></div>` : '';
  return `<span style="position:relative;display:inline-flex"><button type="button" class="ou-btn ou-btn--${n ? 'secondary' : 'ghost'} ou-btn--m" aria-haspopup="menu"${open ? ' aria-expanded="true"' : ''} title="Какие переходы показывать на карте" onclick="showState(null,'map-transitions-filter')"><span class="ou-btn__ico">${ic('funnel', 16)}</span><span>Фильтр</span>${n ? `<span class="ou-chip__count">${n}</span>` : ''}<span class="ou-btn__ico">${ic('chevron-down', 14)}</span></button>${menu}</span>`;
}
/** Hidden conditions of a filter, each as the label of its chip. */
const transHidden = (o = {}) => [
  ...(o.plain === false ? ['переходы без условия'] : []),
  ...(o.cond === false ? ['переходы с условием, «иначе», задержкой'] : []),
  ...STAGES.filter((st) => (o.hiddenStages ?? []).includes(st.id)).map((st) => `этап «${st.title}»`),
];
/**
 * The strip of applied conditions above the map, only while the filter hides something: what is NOT on the map now,
 * each condition a chip whose cross brings it back, and «Сбросить» for the whole filter.
 * @param {{plain?: boolean, cond?: boolean, hiddenStages?: string[]}} [o]
 * @returns {string}
 */
function transApplied(o = {}) {
  const list = transHidden(o);
  if (!list.length) return '';
  const chip = (label) => `<span class="ou-chip ou-chip--s ou-chip--removable"><button type="button" class="ou-chip__action" aria-pressed="false">${label}</button><button type="button" class="ou-chip__close" aria-label="Снять условие: ${label}">${ic('x', 12)}</button></span>`;
  return `<div class="ou-filterbar__applied tb-simed-filterstrip" aria-label="Скрыто фильтром">${txt('Скрыто:', 'body-s tone-muted')}${list.map(chip).join('')}<button type="button" class="ou-btn ou-btn--ghost ou-btn--s ou-filterbar__reset">Сбросить</button></div>`;
}
/** The map filter of a filter button state. */
const transFilterOf = (o = {}) => ({ plain: o.plain ?? true, cond: o.cond ?? true, hiddenScenes: STAGES.filter((st) => (o.hiddenStages ?? []).includes(st.id)).flatMap((st) => st.scenes) });

/* ───────────────────────── Run («Проверить») ───────────────────────── */
const TASK = 'Зарегистрируйте входящее письмо от ООО «Ромашка» с номером ВХ-1183 и темой «Запрос коммерческого предложения», исполнитель — Петрова.';
const VALUES = { corr: 'ООО «Ромашка»', num: 'ВХ-1183', topic: 'Запрос коммерческого предложения', exec: '' };

/**
 * Field values typed by the author during the run.
 * @param {string} id scene id
 * @param {Record<string,string>} vals
 * @returns {string}
 */
const values = (id, vals) => (S[id].fields ?? []).filter((p) => vals[p.field]).map((p) => `<span class="ou-text ou-text--body-s" style="${box(p.x, p.y, p.w, p.h)};display:flex;align-items:center;padding-left:1.2%">${vals[p.field]}</span>`).join('');

/**
 * Protocol rows of the author's run.
 * @param {number} n how many rows
 * @returns {string[][]}
 */
function protocol(n) {
  const all = [
    ['0:00', 'Вход: Рабочий стол', '', '', ''],
    ['0:03', '«Входящие»', tag('путь', 'accent'), 'мышь', '1'],
    ['0:06', 'Мимо зон', tag('промах', 'error'), 'мышь', '—'],
    ['0:08', '«Файл»', tag('веха маршрута', 'accent'), 'мышь', '1'],
    ['0:10', '«Создать входящий»', tag('веха маршрута', 'accent'), 'клавиатура', '0,5'],
    ['0:15', '«… корреспондент»', tag('путь', 'accent'), 'мышь', '1'],
    ['0:19', '«ООО «Ромашка»» · двойной клик', tag('путь', 'accent'), 'мышь', '1'],
    ['0:31', 'рег. номер = ВХ-1183', tag('верно', 'success'), 'вставка', '1'],
    ['0:52', 'тема = Запрос коммерческого…', tag('верно', 'success'), 'набор', '1'],
    ['1:01', '«Исполнитель»', tag('путь', 'accent'), 'мышь', '1'],
    ['1:04', '«Петрова А. В.»', tag('путь', 'accent'), 'мышь', '1'],
    ['1:09', 'Ctrl+S', tag('веха маршрута', 'accent'), 'клавиатура', '0,5'],
    ['1:12', '«ОК»', tag('путь', 'accent'), 'мышь', '1'],
  ];
  return all.slice(0, n);
}

/**
 * Run window over the editor.
 * @param {object} o
 * @param {string} o.id
 * @param {string} o.scene scene shown in the player
 * @param {number} o.rows protocol rows
 * @param {string} [o.result] result block markup
 * @param {boolean} [o.research]
 * @param {string} [o.clock]
 * @param {string} [o.title] window title instead of «Тестовый прогон»
 * @param {string} [o.sub] line under the title
 * @param {string} [o.controls] header controls instead of the start point, «Показать зоны» and «Начать заново»
 * @param {string} [o.extra] overlay over the player's scene
 * @param {Array<string[]>} [o.protocolRows] protocol rows instead of the common demo run
 * @param {number} [o.actions] number of actions in the protocol heading
 * @param {string} [o.misses] the misses tile
 * @param {object} [o.canvasOpts] more options of the player's canvas: the elements and their overlay (a scrolling element)
 * @param {string} [o.bar] the player's bar instead of the task, the clock and «Выйти досрочно» (the replay, step П6)
 * @param {string} [o.below] markup under the player's scene (the replay timeline, step П6)
 * @param {number} [o.current] index of the protocol row the replay stands on
 * @returns {string}
 */
function runState(o) {
  const vals = o.scene === 'done' ? {} : o.vals ?? { corr: 'ООО «Ромашка»', num: 'ВХ-1183', topic: '' };
  const head = `<header class="wf-simed__bar">
  ${btn('К редактированию', { v: 'ghost', s: 's', icon: 'arrow-left', go: 'scene' })}
  <div class="wf-simed__title"><h1 class="ou-text ou-text--heading-s">${o.title ?? 'Тестовый прогон'}</h1>${txt(o.sub ?? `Регистрация входящего письма · Монитор WUXGA 1920 × 1200${o.research ? ' · без цели' : ''}`, 'body-s tone-muted')}</div>
  ${grow}
  ${o.controls ?? `${row(`${txt('Начать', 'body-s')}${sel('С начала', ['С начала', 'С выбранной сцены: Карточка документа'], { label: 'Откуда начать' })}`)}
  ${sw('Показать зоны', false)}
  ${btn('Начать заново', { icon: 'rotate-ccw' })}`}
</header>`;
  const bar = o.bar ?? `<div class="wf-runplayer__bar">${txt(o.task ?? TASK, 'body-s')}${grow}${row(`${ic('clock', 16)}${txt(o.clock ?? '0:52', 'body-s w-semibold')}`)}${o.research ? btn('Я закончил', { s: 's', icon: 'flag' }) : ''}${btn('Выйти досрочно', { v: 'ghost', s: 's', icon: 'log-out' })}</div>`;
  const player = `<div class="wf-runplayer">${bar}<div class="wf-runplayer__stage wf-simed__view">${canvas(o.scene, { zones: false, ...(o.canvasOpts ?? {}), extra: values(o.scene, vals) + (o.canvasOpts?.extra ?? '') + (o.extra ?? '') })}</div>${o.below ?? ''}</div>`;
  let prot = grid(['Время', 'Действие', 'Способ', 'Цена'], (o.protocolRows ?? protocol(o.rows)).map(([a, b, c, d, e]) => [a, row(b + c, 'ou-stack--wrap'), d, e]), { center: [0, 3] });
  if (o.current !== undefined) { let k = -1; prot = prot.replace(/<tr>/g, (m) => (++k === o.current + 1 ? '<tr class="is-selected">' : m)); }
  const right = `${o.result ?? ''}${row(`<h2 class="ou-text ou-text--heading-s">Протокол</h2>${grow}${txt(`действий ${o.actions ?? Math.max(0, o.rows - 2)}`, 'body-s tone-muted')}${ibtn('file-spreadsheet', 'Выгрузить протокол в Excel', { s: 'm' })}`)}${prot}<div class="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-1">${kpi('время', o.clock ?? '0:52')}${kpi('промахов', o.misses ?? '1')}${kpi('подсказок', o.hints ?? '0')}</div>`;
  return `<div id="wf-${o.id}" class="wf-state"><div class="wf-simed">${head}<div class="wf-simed__body wf-simed__body--run"><section class="wf-simed__center">${player}</section><aside class="wf-simed__right">${right}</aside></div></div></div>`;
}

/* ───────────────────────── Checks list ───────────────────────── */
/** Severity of a problem in the problems panel: an icon, as in the status bar, not a chip. */
const ERR_I = `<span role="img" aria-label="Ошибка" title="Ошибка" style="display:inline-flex;color:var(--ou-error-default)">${ic('circle-x', 16)}</span>`;
const WARN_I = `<span role="img" aria-label="Предупреждение" title="Предупреждение" style="display:inline-flex;color:var(--ou-warning-default)">${ic('triangle-alert', 16)}</span>`;
/**
 * Problems list: a narrow severity icon column, then what is wrong and where.
 * @param {string[][]} rows
 * @returns {string}
 */
// A compact list, as the problems panel of an IDE (owner, 2026-12-12): rows are dense, the place is a link with an arrow,
// not a button — it leads to the place, it does not act.
const toGoto = (c) => c.replace(/<button type="button" class="ou-btn ou-btn--ghost ou-btn--s"( onclick="[^"]*")?><span>([\s\S]*?)<\/span><\/button>/g,
  (_, on = '', label) => `<a class="tb-simed-goto" href="#"${on ? on.replace(/\)"$/, ');return false"') : ' onclick="return false"'}>${label}${ic('arrow-right', 14)}</a>`);
// A long message wraps in its cell, the place stays on one line (card 18.11): no horizontal scrollbar hides «Где».
const problems = (rows) => grid(['', 'Что не так', 'Где'], rows.map(([lvl, msg, at]) => [lvl, `<span class="ou-grid__cell-wrap">${msg}</span>`, toGoto(at)]), { cols: ['var(--wf-size-36)', '', ''] });
// Only checks of subsection 2.6 of the spec (owner, 2026-10-19). The goal checks «Отправить на согласование:
// выполнена», but no reaction marks that operation (decision 86) — so no route can pass every goal check either.
const ROUTE_GOAL_ERR = (r) => [ERR_I, `Маршрут «${r.title.replace(/«/g, '„').replace(/»/g, '“')}» не доходит до финала так, чтобы прошли все проверки цели`, btn(`Маршруты › ${r.title}`, { v: 'ghost', s: 's', go: 'routes' })];
// The two warnings the example data gives by subsection 2.6: the default «2 предупр.» of the status bar.
const WARN_ROWS = [
  [WARN_I, 'Шрифта «PT Sans» нет в базовом наборе Windows: он есть не у всех участников, поле напишет запасным шрифтом Arial', btn('Карточка документа › рег. номер', { v: 'ghost', s: 's', go: 'look-font-custom' })],
  [WARN_I, 'Шрифт «Golos Text — полужирный» нигде не используется', btn('Вид информационной системы › Шрифты', { v: 'ghost', s: 's', go: 'look-fonts' })],
];
const CHECKS_ROWS = [
  [ERR_I, `Операция «${OT.approve}» из условий цели не отмечается ни одной реакцией на устройстве «Монитор WUXGA»: цель на нём не выполнить`, btn(`Операции › ${OT.approve}`, { v: 'ghost', s: 's' })],
  ...ROUTES.map(ROUTE_GOAL_ERR),
  ...WARN_ROWS,
];
const CHECKS = problems(CHECKS_ROWS);
const CHECKS_ERR = CHECKS_ROWS.filter((r) => r[0] === ERR_I).length;
const CHECKS_WARN = CHECKS_ROWS.length - CHECKS_ERR;
const WARN_ONLY = problems(WARN_ROWS);

/* ───────────────────────── States ───────────────────────── */
const FOCUS_ORDER = ['form-corr', 'field:num', 'field:topic', 'form-exec', 'form-exec-arrow', 'field:delivery', 'field:urgent', 'form-save-close', 'form-save', 'form-cancel'];

/**
 * Focus order overlay: numbers and the polyline through centers.
 * @returns {{nums: Record<string, {n: string, kind: string}>, extra: string}}
 */
let focusUid = 0;
function focusOverlay() {
  const nums = {};
  const pts = FOCUS_ORDER.map((id, i) => {
    nums[id] = { n: String(i + 1), kind: 'focus' };
    const g = id.startsWith('field:') ? S.form.fields.find((p) => p.field === id.slice(6)) : S.form.zones.find((z) => z.id === id);
    return [g.x + g.w / 2, g.y + g.h / 2];
  });
  // Every state is its own subtree of one page: a shared marker id would resolve to the first state's marker.
  const mid = `fo-end-${(focusUid += 1)}`;
  const [sx, sy] = pts[0];
  const extra = `<svg class="tb-simed-overlay" viewBox="0 0 1920 1200" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="${mid}" markerUnits="userSpaceOnUse" markerWidth="44" markerHeight="44" viewBox="0 0 10 10" refX="8" refY="5" orient="auto"><path class="tb-simed-line__end" d="M0,0 L10,5 L0,10 z"/></marker></defs><polyline class="tb-simed-line tb-simed-line--focus" points="${pts.map((p) => p.join(',')).join(' ')}" marker-end="url(#${mid})"/><circle class="tb-simed-line__start" cx="${sx}" cy="${sy}" r="12"/></svg>`;
  return { nums, extra };
}

// The dialog of «Входящие · удалить?» casts the shadow of the IS look (decision 109, owner 2026-12-12).
S['list-delete'].elements.find((e) => e.id === 'dialog').shadow = true;
const STATES = [];
/**
 * Label-value pairs.
 * @param {string[][]} rows
 * @returns {string}
 */
const kv = (rows) => `<div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:auto minmax(0,1fr);column-gap:var(--ou-space-4)">${rows.map(([a, b]) => txt(a, 'body-s tone-muted') + txt(b, 'body-s')).join('')}</div>`;
/**
 * Registers a state.
 * @param {string} id
 * @param {string} step Р1..Р4
 * @param {string} label nav label
 * @param {string} html
 */
/** Р2 display toggles are not part of Р1 states. */
const R2_ONLY = /<button type="button" class="ou-iconbtn[^"]*" aria-label="Показывать (порядок обхода|вид в фокусе)"[^>]*>[\s\S]*?<\/button>/g;
// A toolbar group left empty by R2_ONLY goes away with its separator.
const EMPTY_GROUP = /<div class="ou-iconbtn-group"><\/div><span class="ou-separator ou-separator--vertical" role="separator"><\/span>/g;
const add = (id, step, label, html) => STATES.push({ id, step, label, html: step === "Р1" ? html.replace(R2_ONLY, "").replace(EMPTY_GROUP, "") : html });

/* Р1 */
// A new scenario: the images part is open and empty, so the author sees where dropped screenshots go — into the
// library, each of them also a scene (decision 39, the exception for a scenario without scenes).
const IMAGES_EMPTY = `<ul class="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Изображения">${node({ label: '<span class="ou-text ou-text--body-s ou-text--tone-muted">Изображений пока нет</span>' })}</ul>`;
/** The canvas of a scenario without scenes: the drop area of the screenshots. */
const EMPTY_CENTER = `<!--wf-ctx:--><div class="ou-uploader" role="button" tabindex="0" aria-label="Загрузить изображения" onclick="showState(null,'empty-loaded')"><span class="ou-uploader__icon">${ic('upload', 24)}</span><span class="ou-uploader__title">Перетащите скриншоты системы</span><span class="ou-uploader__sub">PNG, JPEG или WebP · до 2 МБ и 3840 px по стороне, тяжёлый PNG сжимается без потери качества · скриншоты лягут в галерею, и каждый станет сценой</span><span class="ou-uploader__cta" aria-hidden="true">Выбрать файлы</span></div>`;
add('empty', 'Р1', 'новый', state({
  // Checks per decision 97: errors — no scenes, no «Завершить прогон» reaction, no goal checks.
  id: 'empty', head: header({ sub: 'Монитор WUXGA · сцен нет', empty: true, noCanvas: true, warn: 0, err: 3, save: 'fresh' }),
  left: left(tree({ sel: { kind: 'device', id: 'wuxga' }, only: [] }), 'scenes', true, { images: IMAGES_EMPTY, imagesCount: 0 }),
  center: EMPTY_CENTER,
  right: deviceProps({ empty: true }),
  dock: dock({ err: 3, warn: 0 }),
}));
// After the drop on the empty canvas (owner, 2026-10-18): scenes follow the file names in natural order, the first
// one is the start scene and opens on the canvas; a scene and its image take the file name without the extension.
// The images lie at the library root (a new scenario has no folders yet); a refused file makes no scene and is listed
// only in the upload report above the canvas (decision 50).
const LOADED = [['01 Рабочий стол', 'home'], ['02 Входящие документы', 'list'], ['03 Карточка документа', 'form'], ['04 Документ зарегистрирован', 'done']];
// Decision 51 (owner, 2026-12-12): a heavy PNG is first recompressed to WebP losslessly; refused only if still too heavy.
const LOADED_REFUSED = { name: '05 Архив документов.png', kb: '2,6 МБ', err: 'Тяжелее 2 МБ и после сжатия без потери качества' };
// The first scene is the start one: the tree marks it, as any start scene (owner, 2026-10-20); no finale yet.
const loadedScenes = LOADED.map(([t, m], i) => node({ label: t, thumb: IMG(m), sel: i === 0, canAdd: true, tags: i === 0 ? endTags(V.start) : '' })).join('');
const loadedTree = tree({ sel: {}, only: [], sceneCount: LOADED.length }).replace(node({ label: '<span class="ou-text ou-text--body-s ou-text--tone-muted">Сцен пока нет</span>' }), loadedScenes);
const loadedImages = `<ul class="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Изображения">${LOADED.map(([t, m]) => node({ label: t, thumb: IMG(m), meta: 'сцен 1' })).join('')}</ul>`;
add('empty-loaded', 'Р1', 'новый: после загрузки', state({
  // Checks per decision 97: errors — no «Завершить прогон» reaction, no goal checks; warnings — scenes 02–04 are not
  // reachable from the start. With errors the run and «Опубликовать» are disabled, «Сохранить» works (decision 102).
  id: 'empty-loaded', head: header({ sub: `Монитор WUXGA · ${LOADED.length} сцены`, warn: LOADED.length - 1, err: 2, save: 'fresh' }),
  left: left(loadedTree, 'scenes', true, { images: loadedImages, imagesCount: LOADED.length }),
  center: `${tools({})}${uploadReport({ uploads: [...LOADED.map(([t]) => ({ name: `${t}.png`, kb: '' })), LOADED_REFUSED], done: LOADED.length, scenes: LOADED.length })}<div class="wf-simed__view">${canvas('home', { elList: [{ id: 'bg', media: 'home', x: 0, y: 0 }], zoneList: [] })}</div>${row(`${txt(`${LOADED[0][0]} · <span class="ou-text ou-text--mono-s">scene-1</span> · 1920 × 1200 · зон 0 · полей 0 · сочетаний 0`, 'body-s tone-muted')}`)}`,
  right: `${phead('Монитор WUXGA › Сцена', LOADED[0][0])}
${ff('Название', inp(LOADED[0][0], { label: 'Название' }))}
${ff('Идентификатор', inp('scene-1', { label: 'Идентификатор' }))}
${ff('Размер сцены', txt('1920 × 1200', 'body-s'), { desc: 'Размер задаёт устройство «Монитор WUXGA»; здесь он только показан' })}
${ff('Положение в сценарии', startFinale('home', { start: true, finale: null }))}
${ff('Реакции', col(`${txt('Реакций нет', 'body-s')}${btn('Добавить реакцию', { v: 'ghost', s: 's', icon: 'plus', go: 'reactions-add' })}`, 1), { desc: 'Здесь — реакции на вход в сцену. Реакции зон, клавиш и полей — в их свойствах или во вкладке «Реакции»' })}`,
  dock: dock({ err: 2, warn: LOADED.length - 1 }),
}));

const fileRow = (name, meta, pct, err) => `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--img">${pct === 100 ? `<img class="tb-simed-thumb" src="/docs/specs/sim-scenario/example/media/${name}" alt="" />` : 'IMG'}</div><div class="ou-file__main"><div class="ou-file__name">${name}</div><div class="ou-file__meta">${meta}</div>${err ? `<div class="ou-formfield__msg ou-formfield__msg--error">${err}</div>` : (pct < 100 ? `<span class="ou-progress ou-progress--s"><span class="ou-progress__track"><span class="ou-progress__fill" style="width:${pct}%"></span></span></span>` : '')}</div><div class="ou-file__actions">${ibtn(err ? 'x' : (pct < 100 ? 'x' : 'circle-check'), err ? 'Убрать' : (pct < 100 ? 'Отменить' : 'Загружено'))}</div></div>`;


add('scene', 'Р1', 'сцена', state({
  id: 'scene', left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: scenePanel('form'),
}));

add('zone', 'Р1', 'зона', state({
  id: 'zone', left: left(tree({ sel: { scene: 'list', kind: 'zone', id: 'list-create' } })),
  center: sceneCenter('list', { selZone: 'list-create' }),
  right: zonePanel('list', 'list-create'),
}));

// Illustrative overrides of the example: the refusal of «Сохранить и закрыть» hides itself 3 s later; entering the
// registration number has a branch per typical mistake; Ctrl+S has three conditions (owner sketches of 2026-10-17/18).
// Several reactions on one condition: the message from an earlier refusal goes away, then the move (owner, 2026-10-18).
const SAVE_OVER = { 'form-save-close': { effects: [{ hide: 'save-error' }, { goto: 'form-confirm', delayMs: 300 }], otherwise: [{ show: 'save-error' }, { hide: 'save-error', delayMs: 3000 }] } };
const NUM_COMMIT = { 'field:num': { onCommit: { branches: [{ when: { valid: true }, effects: [{ hide: 'num-error' }, { hide: 'num-hint-prefix' }] }, { when: { matches: '^\\d{4}$' }, effects: [{ show: 'num-hint-prefix' }] }, { when: { empty: true }, effects: [] }], otherwise: [{ show: 'num-error' }] } } };
// Ctrl+S with two branches (decision 31): everything right — save; the number typed without «ВХ-» — a hint; else refuse.
const CTRL_OVER = { 'form-ctrl-s': { reaction: {
  branches: [
    { when: { all: [{ filled: ['corr', 'num', 'topic', 'exec'] }, { field: 'num', rule: '^ВХ-\\d{4}$', ruleKind: 'Регулярное выражение' }, { not: { visible: 'save-error' } }] }, effects: [{ goto: 'form-confirm' }] },
    { when: { field: 'num', rule: '^\\d{4}$', ruleKind: 'Регулярное выражение' }, effects: [{ refuse: true }, { show: 'num-hint-prefix' }] },
  ],
  otherwise: [{ refuse: true }, { show: 'save-error' }],
} } };
// Choosing «Курьер» shows the courier block; any other choice hides it (illustrative element «courier-note»).
const DELIVERY_COMMIT = { 'field:delivery': { onCommit: { branches: [{ when: { field: 'delivery', equals: 'courier' }, effects: [{ show: 'courier-note' }] }], otherwise: [{ hide: 'courier-note' }] } } };
const ALL_OVER = { ...SAVE_OVER, ...NUM_COMMIT, ...CTRL_OVER, ...DELIVERY_COMMIT };
const rLeft = (sel, extra = {}) => left(reactionsTree({ sel, over: ALL_OVER, ...extra }), 'reactions');
add('zone-cond', 'Р1', 'реакции: условие и «иначе»', state({
  id: 'zone-cond', left: rLeft({ scene: 'form', source: 'form-save-close' }),
  center: sceneCenter('form', { selZone: 'form-save-close', fields: true, showHidden: true }, { fields: true }),
  right: eventPanel('form', 'form-save-close', ALL_OVER),
}));
add('reactions', 'Р1', 'реакции: сочетание клавиш', state({
  id: 'reactions', left: rLeft({ scene: 'form', source: 'form-ctrl-s' }),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: eventPanel('form', 'form-ctrl-s', ALL_OVER),
}));
// The «Что проверяем» list opened: the whole set of condition kinds.
add('reactions-kinds', 'Р1', 'реакции: виды условия', state({
  id: 'reactions-kinds', left: rLeft({ scene: 'form', source: 'form-ctrl-s' }),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: eventPanel('form', 'form-ctrl-s', ALL_OVER, { openKinds: true }),
}));
// Editing a reaction: a new condition, a label and a reaction opened in their editors.
// Hover: what can be clicked shows it — a label, the word between labels, a reaction line, the handle of a condition.
add('reactions-choice', 'Р1', 'реакции: выбор', state({
  id: 'reactions-choice', left: rLeft({ scene: 'form', source: 'field:delivery' }),
  center: sceneCenter('form', { selField: 'delivery', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }),
  right: eventPanel('form', 'field:delivery', ALL_OVER),
}));
add('reactions-hover', 'Р1', 'реакции: наведение', state({
  id: 'reactions-hover', left: rLeft({ scene: 'form', source: 'form-ctrl-s' }),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: eventPanel('form', 'form-ctrl-s', ALL_OVER, { hoverFx: 2, hoverCase: 1 }),
}));
add('reactions-add-case', 'Р1', 'реакции: добавить условие', state({
  id: 'reactions-add-case', left: rLeft({ scene: 'form', source: 'form-ctrl-s' }),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: eventPanel('form', 'form-ctrl-s', ALL_OVER, { addCase: true }),
}));
add('reactions-edit-fx', 'Р1', 'реакции: настройка реакции', state({
  id: 'reactions-edit-fx', left: rLeft({ scene: 'form', source: 'form-ctrl-s' }),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: eventPanel('form', 'form-ctrl-s', ALL_OVER, { editFx: 0 }),
}));
add('field-commit', 'Р1', 'реакции: ввод в поле', state({
  id: 'field-commit', left: rLeft({ scene: 'form', source: 'field:num' }),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }),
  right: eventPanel('form', 'field:num', ALL_OVER),
}));
// The «Реакции» tab lists every event of a scene (owner, 2026-12-12, decision 28 revised): an event without reactions is
// a muted row; a click opens it empty, «Добавить реакцию» in the properties of a source leads here too.
const EMPTY_EV = { 'field:topic': { onCommit: { branches: [{ effects: [] }], otherwise: null } } };
add('reactions-add', 'Р1', 'реакции: событие без реакций', state({
  id: 'reactions-add', left: rLeft({ scene: 'form', source: 'field:topic' }),
  center: sceneCenter('form', { selField: 'topic', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }),
  right: eventPanel('form', 'field:topic', EMPTY_EV),
}));
const POLY = [[0, 264], [346, 264], [346, 324], [0, 324]];
// Four vertices are set; the fifth is only the pointer: the dashed segment is not a vertex yet, the contour is open, so
// there is no line from the last vertex to the first, and the fill takes in the pointer (owner, 2026-10-19).
// The shape (owner, 2026-10-19): the rows of the table under its header, the lower right corner cut by a slanted side.
const POLY_DRAFT = [[365, 330], [1882, 330], [1882, 560], [1100, 700]];
const POLY_PTR = [365, 700];
const POLY_NAME = `Зона ${S.list.zones.length + 1}`;
add('polygon', 'Р1', 'многоугольник', state({
  id: 'polygon', left: left(tree({ sel: { scene: 'list', kind: 'zone', id: '__new' } })),
  center: sceneCenter('list', {
    faded: new Set(S.list.zones.map((z) => z.id)),
    extra: `<svg class="tb-simed-overlay" viewBox="0 0 1920 1200" preserveAspectRatio="none" aria-hidden="true"><polygon class="tb-simed-poly tb-simed-poly--open" points="${[...POLY_DRAFT, POLY_PTR].map((p) => p.join(',')).join(' ')}"/><polyline class="tb-simed-line tb-simed-line--set" points="${POLY_DRAFT.map((p) => p.join(',')).join(' ')}"/><polyline class="tb-simed-line tb-simed-line--draft" points="${POLY_DRAFT[3].join(',')} ${POLY_PTR.join(',')}"/></svg>${POLY_DRAFT.map(([x, y], i) => `<span class="tb-simed-handle"${i === 0 ? ` title="Замкнуть фигуру" onclick="showState(null,'polygon-edit')"` : ''} style="left:${x / 19.2}%;top:${y / 12}%"></span>`).join('')}`,
  }, { tool: 3, drawn: 1, status: 'Вершин 4 · чтобы замкнуть: двойной клик, Enter или клик по первой вершине · Esc — отменить' }),
  right: zonePanel('list', 'list-table', { shapeIdx: 2, points: POLY_DRAFT, title: POLY_NAME, over: { effects: [] } }).replace('Таблица', POLY_NAME),
}));
void POLY;

// Editing a closed polygon (decision 79): a marker on every vertex, a smaller translucent one on the middle of every
// side; a vertex is dragged, a side's middle adds a vertex, Delete or a double click removes one, never below three.
const POLY_DONE = [...POLY_DRAFT, POLY_PTR];
const POLY_DRAG = 3;
const POLY_MENU = 4;
const POLY_DRAG_TO = [1260, 724];
const POLY_TRI = POLY_DONE.slice(0, 3);
const pct = ([x, y]) => `left:${x / 19.2}%;top:${y / 12}%`;
/**
 * Overlay of a closed polygon being edited.
 * @param {Array<number[]>} pts vertices
 * @param {object} [o]
 * @param {number} [o.active] index of the selected or dragged vertex
 * @param {string} [o.tip] DS tooltip at the active vertex
 * @param {boolean} [o.menu] the context menu of the active vertex is open (decision 80)
 * @param {Object<number, string[]>} [o.go] [state, title] each vertex marker leads to on click
 * @returns {string}
 */
const polyEdit = (pts, o = {}) => {
  const mids = pts.map((p, i) => {
    const q = pts[(i + 1) % pts.length];
    return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  });
  const handle = (p, i) => {
    const go = o.go?.[i] ? ` title="${o.go[i][1]}" onclick="showState(null,'${o.go[i][0]}')"` : '';
    const cls = `tb-simed-handle${i === o.active ? ' is-active' : ''}`;
    // Right click on a vertex (decision 80): a DS context menu with the one command «Удалить вершину».
    if (i === o.active && o.menu) {
      return `<span class="tb-simed-pin" style="${pct(p)}"><span class="${cls}"></span><div class="ou-menu ou-menu--sm" role="menu" aria-label="Вершина ${i + 1}" style="position:absolute;left:var(--ou-space-2);top:var(--ou-space-2);white-space:nowrap"><button type="button" class="ou-menu__item ou-menu__item--danger" role="menuitem"><span class="ou-menu__item-ico">${ic('trash-2', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Удалить вершину</span></span><span class="ou-menu__item-meta">Delete</span></button></div></span>`;
    }
    return i === o.active && o.tip
      ? `<span class="tb-simed-pin ou-tip is-open" data-placement="top" style="${pct(p)}"><span class="${cls}"${go}></span><span class="ou-tip__bubble" role="tooltip">${o.tip}</span></span>`
      : `<span class="${cls}"${go} style="${pct(p)}"></span>`;
  };
  return `<svg class="tb-simed-overlay" viewBox="0 0 1920 1200" preserveAspectRatio="none" aria-hidden="true"><polygon class="tb-simed-poly" points="${pts.map((p) => p.join(',')).join(' ')}"/></svg>${mids.map((p) => `<span class="tb-simed-handle tb-simed-handle--mid" title="Тянуть или кликнуть — новая вершина" style="${pct(p)}"></span>`).join('')}${pts.map(handle).join('')}`;
};
const polyTree = () => left(tree({ sel: { scene: 'list', kind: 'zone', id: '__poly' } }));
const polyPanel = (pts) => zonePanel('list', 'list-table', { shapeIdx: 2, points: pts, title: POLY_NAME, over: { effects: [] } }).replace('Таблица', POLY_NAME);
add('polygon-edit', 'Р1', 'многоугольник: правка вершин', state({
  id: 'polygon-edit', left: polyTree(),
  center: sceneCenter('list', { faded: new Set(S.list.zones.map((z) => z.id)), extra: polyEdit(POLY_DONE, { go: { [POLY_DRAG]: ['polygon-vertex-drag', `Тянуть вершину ${POLY_DRAG + 1}`], [POLY_MENU]: ['polygon-vertex-menu', `Правый клик — меню вершины ${POLY_MENU + 1}`] } }) },
    { drawn: 1, status: 'Вершин 5 · тяните вершину, с Shift — строго по горизонтали или вертикали; середина стороны — новая вершина · убрать вершину — Delete, двойной клик или «Удалить вершину» в меню по правому клику' }),
  right: polyPanel(POLY_DONE),
}));
const dragged = POLY_DONE.map((p, i) => (i === POLY_DRAG ? POLY_DRAG_TO : p));
add('polygon-vertex-drag', 'Р1', 'многоугольник: тянуть вершину', state({
  id: 'polygon-vertex-drag', left: polyTree(),
  center: sceneCenter('list', { faded: new Set(S.list.zones.map((z) => z.id)), extra: polyEdit(dragged, { active: POLY_DRAG, tip: POLY_DRAG_TO.join(', ') }) },
    { drawn: 1, status: `Вершина ${POLY_DRAG + 1} · ${POLY_DRAG_TO.join(', ')} · с Shift — строго по горизонтали или вертикали · стрелки — на 1 px, с Shift — на 10 px` }),
  right: polyPanel(dragged),
}));
add('polygon-vertex-menu', 'Р1', 'многоугольник: меню вершины', state({
  id: 'polygon-vertex-menu', left: polyTree(),
  center: sceneCenter('list', { faded: new Set(S.list.zones.map((z) => z.id)), extra: polyEdit(POLY_DONE, { active: POLY_MENU, menu: true }) },
    { drawn: 1, status: `Вершина ${POLY_MENU + 1} · правый клик — меню вершины · Esc — закрыть меню` }),
  right: polyPanel(POLY_DONE),
}));
add('polygon-vertex-min', 'Р1', 'многоугольник: три вершины', state({
  id: 'polygon-vertex-min', left: polyTree(),
  center: sceneCenter('list', { faded: new Set(S.list.zones.map((z) => z.id)), extra: polyEdit(POLY_TRI, { active: 0, tip: 'У зоны не может быть меньше трёх вершин' }) },
    { drawn: 1, status: 'Вершин 3 · убрать вершину нельзя: у зоны не может быть меньше трёх вершин' }),
  right: polyPanel(POLY_TRI),
}));

// A zone held by an element (decision 58): under the element in the tree, moves, shows and hides with it — the buttons of
// a dialog belong to the dialog.
const dlg = S['list-delete'].elements.find((e) => e.id === 'dialog');
add('zone-element', 'Р2', 'зона: принадлежит элементу', state({
  id: 'zone-element', head: header({ sub: 'Монитор WUXGA · 16 сцен · 3 этапа · 3 маршрута' }),
  left: left(tree({ sel: { scene: 'list-delete', kind: 'zone', id: 'delete-yes' }, stages: true, focus: true, owners: { 'delete-yes': 'dialog', 'delete-no': 'dialog' } })),
  center: sceneCenter('list-delete', { selZone: 'delete-yes', faded: new Set(['delete-no']), extra: `<div class="tb-simed-group" style="${box(dlg.x - 4, dlg.y - 4, dlg.w + 8, dlg.h + 8)}"><span class="tb-simed-group__tag">${tag('Элемент: dialog', 'info')}</span></div>` }),
  right: zonePanel('list-delete', 'delete-yes', { r2: true, owner: 'dialog' }),
}));
// Deleting an element deletes the zones and field places bound to it (decision 77); the editor names them first, as the
// scene deletion does (decision 65).
add('element-delete', 'Р2', 'элемент: удалить с привязанными', state({
  id: 'element-delete', head: header({ sub: 'Монитор WUXGA · 16 сцен · 3 этапа · 3 маршрута' }),
  left: left(tree({ sel: { scene: 'list-delete', kind: 'el', id: 'dialog' }, stages: true, focus: true, owners: { 'delete-yes': 'dialog', 'delete-no': 'dialog' } })),
  center: sceneCenter('list-delete', { selEl: 'dialog' }),
  right: elementPanel('list-delete', 'dialog'),
  overlay: dialog({
    size: 'm', icon: 'trash-2', tone: 'warning', title: 'Удалить элемент «dialog»?',
    desc: 'Вместе с элементом удалятся привязанные к нему 2 зоны: «Да» и «Нет». Мест полей у элемента нет. Действие отменяется Ctrl+Z.',
    foot: `${btn('Отмена', { go: 'zone-element' })}${btn('Удалить', { v: 'destructive', icon: 'trash-2' })}`,
  }),
}));
// Canvas context menu (decision 104). Right click selects the object first; the menu holds only what applies to it.
/**
 * One item of a canvas context menu.
 * @param {string} icon lucide icon name
 * @param {string} title item title, may carry <u> for the access key
 * @param {object} [o]
 * @param {string} [o.meta] shortcut
 * @param {boolean} [o.sub] the item opens a submenu
 * @param {boolean} [o.hover] the item is highlighted
 * @param {boolean} [o.danger] destructive item
 * @param {string} [o.go] state the item leads to
 * @returns {string}
 */
const cmItem = (icon, title, o = {}) => `<button type="button" class="ou-menu__item${o.danger ? ' ou-menu__item--danger' : ''}" role="menuitem"${o.dis ? ` aria-disabled="true" title="${o.dis}"` : ''}${o.sub ? ' aria-haspopup="menu"' : ''}${o.hover ? ' style="background:var(--ou-bg-hover)"' : ''}${o.go ? ` onclick="showState(null,'${o.go}')"` : ''}><span class="ou-menu__item-ico">${ic(icon, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span>${o.sub ? `<span class="ou-menu__chevron">${ic('chevron-right', 14)}</span>` : `<span class="ou-menu__item-meta">${o.meta ?? ''}</span>`}</button>`;
const cmDiv = '<div class="ou-menu__divider" role="separator"></div>';
/**
 * Canvas context menu at the right-click point. It is a window overlay, not part of the canvas: the canvas clips its
 * content, a real context menu does not. The point is in screen pixels of the 1536 px review width at 62 % zoom.
 * @param {number[]} p screen point: left in px, top in px below the review navigation
 * @param {string} label accessible name of the menu
 * @param {string} body menu items
 * @returns {string}
 */
const cmAt = (p, label, body) => `<div class="ou-menu ou-menu--sm" role="menu" aria-label="${label}" style="position:fixed;left:${p[0]}px;top:calc(var(--wf-nav-offset) + ${p[1]}px);z-index:50;white-space:nowrap;min-width:var(--wf-size-280);max-width:none">${body}</div>`;
/**
 * Layer order of an element (owner, 2026-12-12, decision 120): four commands, as in Office and Figma. The screenshot of
 * the scene stays the bottom layer, so «назад» stops right above it; a command that cannot move the element is disabled.
 * @param {{front?: boolean, back?: boolean}} [o] front: the element is the top layer; back: it lies right above the screenshot
 * @returns {string[]}
 */
const layerItems = (o = {}) => [
  cmItem('bring-to-front', 'На передний план', { meta: 'Ctrl+Shift+]', dis: o.front ? 'Элемент уже верхний' : '' }),
  cmItem('arrow-up', 'Переместить вперёд', { meta: 'Ctrl+]', dis: o.front ? 'Элемент уже верхний' : '' }),
  cmItem('arrow-down', 'Переместить назад', { meta: 'Ctrl+[', dis: o.back ? 'Ниже только скриншот сцены' : '' }),
  cmItem('send-to-back', 'На задний план', { meta: 'Ctrl+Shift+[', dis: o.back ? 'Ниже только скриншот сцены' : '' }),
];
const CM_OBJ = cmAt([538, 200], 'Зона «+ Создать»', [
  cmItem('scissors', 'Вырезать', { meta: 'Ctrl+X' }), cmItem('copy', 'Копировать', { meta: 'Ctrl+C' }),
  cmItem('clipboard-paste', 'Вставить', { meta: 'Ctrl+V' }), cmItem('copy-plus', 'Дублировать', { meta: 'Ctrl+D' }), cmDiv,
  `<button type="button" class="ou-menu__item" role="menuitemcheckbox" aria-checked="false"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Скрыто</span></span><span class="ou-menu__item-meta"></span></button>`,
  cmItem('link', 'Привязать к элементу', { sub: true }), cmDiv,
  cmItem('zap', 'Реакции…', { go: 'zone-cond' }), cmDiv,
  cmItem('trash-2', 'Удалить', { meta: 'Delete', danger: true }),
].join(''));
const CM_EMPTY = cmAt([760, 363], 'Сцена «Входящие»', [
  cmItem('clipboard-paste', 'Вставить', { meta: 'Ctrl+V' }),
  `<div style="position:relative">${cmItem('plus', 'Вставка', { sub: true, hover: true })}<div class="ou-menu ou-menu--sm ou-menu__sub" style="position:absolute;left:100%;top:-6px;margin-left:4px;min-width:var(--wf-size-220)" role="menu" aria-label="Вставка">${[
    cmItem('image', 'Элемент'), cmItem('square-dashed', 'Зона'), cmItem('rectangle-ellipsis', 'Поле на сцене…', { go: 'field-pick' }),
    cmItem('keyboard', 'Сочетание клавиш'), cmItem('square-menu', 'Меню', { sub: true, go: 'menu-bar' }),
  ].join('')}</div></div>`, cmDiv,
  cmItem('square-dashed-mouse-pointer', 'Выделить всё на сцене', { meta: 'Ctrl+A' }), cmDiv,
  cmItem('square-play', 'Тестовый прогон с этой сцены', { meta: 'Ctrl+Shift+Enter' }),
  cmItem('scan', 'Вписать в окно', { meta: 'Ctrl+0' }),
].join(''));
add('canvas-menu-object', 'Р1', 'холст: меню объекта', state({
  id: 'canvas-menu-object', left: left(tree({ sel: { scene: 'list', kind: 'zone', id: 'list-create' } })),
  center: sceneCenter('list', { selZone: 'list-create' }, { status: 'Зона «+ Создать» · правый клик — меню объекта · Esc — закрыть меню' }),
  right: zonePanel('list', 'list-create'), overlay: CM_OBJ,
}));
add('canvas-menu-empty', 'Р1', 'холст: меню пустого места', state({
  id: 'canvas-menu-empty', left: left(tree({ sel: { scene: 'list', kind: 'scene' } })),
  center: sceneCenter('list', {}, { status: 'Сцена «Входящие» · правый клик по пустому месту · Esc — закрыть меню' }),
  right: scenePanel('list'), overlay: CM_EMPTY,
}));
// Right click on an element that overlaps another (owner, 2026-12-12, decision 120): the highlighted row lies over the
// «Справочник» window; it is the top layer, so it can only go back — «Переместить назад» would hide it under the window.
const CM_EL = (p) => cmAt(p, 'Элемент «row-sel»', [
  cmItem('scissors', 'Вырезать', { meta: 'Ctrl+X' }), cmItem('copy', 'Копировать', { meta: 'Ctrl+C' }),
  cmItem('clipboard-paste', 'Вставить', { meta: 'Ctrl+V' }), cmItem('copy-plus', 'Дублировать', { meta: 'Ctrl+D' }), cmDiv,
  ...layerItems({ front: true }), cmDiv,
  `<button type="button" class="ou-menu__item" role="menuitemcheckbox" aria-checked="false"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Скрыто</span></span><span class="ou-menu__item-meta"></span></button>`,
  cmItem('replace', 'Заменить изображение', { sub: true }), cmDiv,
  cmItem('trash-2', 'Удалить', { meta: 'Delete', danger: true }),
].join(''));
add('canvas-menu-element', 'Р1', 'холст: порядок элементов', state({
  id: 'canvas-menu-element', left: left(tree({ sel: { scene: 'form-dir-sel-2', kind: 'el', id: 'row-sel' }, scrollToSel: true })),
  center: sceneCenter('form-dir-sel-2', { selEl: 'row-sel' }, { status: 'Элемент «row-sel» над окном «Справочник» · правый клик — меню объекта · Esc — закрыть меню' }),
  right: elementPanel('form-dir-sel-2', 'row-sel'), overlay: CM_EL([760, 110]),
}));
// Right click on a side of the selected polygon (decision 80, extended 2026-12-12): «Добавить вершину» puts a vertex at
// the clicked point of the side, then the usual object menu of the zone (decision 104).
const EDGE_AT = [POLY_DONE[0][0] + (POLY_DONE[1][0] - POLY_DONE[0][0]) / 3, POLY_DONE[0][1] + (POLY_DONE[1][1] - POLY_DONE[0][1]) / 3].map(Math.round);
const EDGE_MENU = cmAt([724, 245], `Контур: ${POLY_NAME}`, [
  cmItem('plus', 'Добавить вершину'), cmDiv,
  cmItem('scissors', 'Вырезать', { meta: 'Ctrl+X' }), cmItem('copy', 'Копировать', { meta: 'Ctrl+C' }),
  cmItem('clipboard-paste', 'Вставить', { meta: 'Ctrl+V' }), cmItem('copy-plus', 'Дублировать', { meta: 'Ctrl+D' }), cmDiv,
  `<button type="button" class="ou-menu__item" role="menuitemcheckbox" aria-checked="false"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Скрыто</span></span><span class="ou-menu__item-meta"></span></button>`,
  cmItem('link', 'Привязать к элементу', { sub: true }), cmDiv,
  cmItem('zap', 'Реакции…', { go: 'zone-cond' }), cmDiv,
  cmItem('trash-2', 'Удалить', { meta: 'Delete', danger: true }),
].join(''));
add('polygon-edge-menu', 'Р1', 'многоугольник: меню контура', state({
  id: 'polygon-edge-menu', left: polyTree(),
  center: sceneCenter('list', { faded: new Set(S.list.zones.map((z) => z.id)), extra: `${polyEdit(POLY_DONE)}<span class="tb-simed-handle tb-simed-handle--mid is-active" style="${pct(EDGE_AT)}"></span>` },
    { drawn: 1, status: `Сторона 1–2 · правый клик — меню контура · Esc — закрыть меню` }),
  right: polyPanel(POLY_DONE), overlay: EDGE_MENU,
}));
add('element-affects', 'Р1', 'элемент: что на него влияет', state({
  id: 'element-affects', left: left(tree({ sel: { scene: 'form', kind: 'el', id: 'save-error' } })),
  center: sceneCenter('form', { selEl: 'save-error', showHidden: true, fields: true }, { fields: true }),
  right: elementPanel('form', 'save-error', { over: SAVE_OVER }),
}));
// Scrolling is drawn as a whole by the wireframes of step 10, not as a lone switch here (owner, 2026-12-12).
// Marquee (plan Э3, вид 2 of 2026-12-13): a drag from an empty place of the scene draws a selection frame; the zones
// and elements it touches are highlighted at once, the selection itself changes on release.
add('canvas-marquee', 'Р1', 'холст: рамка выделения', state({
  id: 'canvas-marquee', left: left(tree({ sel: { scene: 'list', kind: 'scene' } })),
  center: sceneCenter('list', { selSet: new Set(['list-create', 'list-delete']), extra: `<div class="tb-simed-marquee" style="${box(8, 140, 682, 80)}"></div>` },
    { status: 'Выделится: 2 зоны · Shift — добавить к выделению · Esc — отменить' }),
  right: scenePanel('list'),
}));
// «Вставка ▸ Элемент ▸» of the empty-place menu (4.13): the element takes its image from a file, the gallery or the
// clipboard; «Зона ▸» offers the three shapes.
const CM_INSERT = cmAt([760, 363], 'Сцена «Входящие»', [
  cmItem('clipboard-paste', 'Вставить', { meta: 'Ctrl+V' }),
  `<div style="position:relative">${cmItem('plus', 'Вставка', { sub: true, hover: true })}<div class="ou-menu ou-menu--sm ou-menu__sub" style="position:absolute;left:100%;top:-6px;margin-left:4px;min-width:var(--wf-size-220)" role="menu" aria-label="Вставка">${[
    `<div style="position:relative">${cmItem('image', 'Элемент', { sub: true, hover: true })}<div class="ou-menu ou-menu--sm ou-menu__sub" style="position:absolute;left:100%;top:-6px;margin-left:4px;min-width:var(--wf-size-220);white-space:nowrap" role="menu" aria-label="Элемент">${[
      cmItem('upload', 'Из файла…'), cmItem('images', 'Из галереи…', { go: 'insert-gallery' }), cmItem('clipboard-paste', 'Из буфера обмена', { meta: 'Ctrl+V' }),
    ].join('')}</div></div>`,
    cmItem('square-dashed', 'Зона', { sub: true }), cmItem('rectangle-ellipsis', 'Поле на сцене…', { go: 'field-pick' }),
    cmItem('keyboard', 'Сочетание клавиш'), cmItem('square-menu', 'Меню', { sub: true, go: 'menu-bar' }),
  ].join('')}</div></div>`, cmDiv,
  cmItem('square-dashed-mouse-pointer', 'Выделить всё на сцене', { meta: 'Ctrl+A' }), cmDiv,
  cmItem('square-play', 'Тестовый прогон с этой сцены', { meta: 'Ctrl+Shift+Enter' }),
  cmItem('scan', 'Вписать в окно', { meta: 'Ctrl+0' }),
].join(''));
add('canvas-menu-insert', 'Р1', 'холст: вставка элемента', state({
  id: 'canvas-menu-insert', left: left(tree({ sel: { scene: 'list', kind: 'scene' } })),
  center: sceneCenter('list', {}, { status: 'Сцена «Входящие» · правый клик по пустому месту · Esc — закрыть меню' }),
  right: scenePanel('list'), overlay: CM_INSERT,
}));
// A wrong number in «Место и размер» (plan Э3, task 7): the typed text stays with the message under the field, the
// element keeps its last right frame.
const W_OK = inp('403', { affix: 'Ш', label: 'Ш' });
const W_ERR = inp('0', { affix: 'Ш', label: 'Ш', err: true }).replace(/<\/div>$/, '<div class="ou-field__msg ou-field__msg--error">Введите число больше нуля</div></div>');
const elErrPanel = elementPanel('list-menu', 'menu');
if (!elErrPanel.includes(W_OK)) throw new Error('element-error: no «Ш» field');
add('element-error', 'Р1', 'элемент: неверный размер', state({
  id: 'element-error', left: left(tree({ sel: { scene: 'list-menu', kind: 'el', id: 'menu' } })),
  center: sceneCenter('list-menu', { selEl: 'menu', faded: new Set(S['list-menu'].zones.map((z) => z.id)) }),
  right: elErrPanel.replace(W_OK, W_ERR),
}));
// A file from the disk dragged over an element (plan Э3, task 9): the element under the pointer is outlined, the status
// line says what the release does.
add('canvas-drop-file', 'Р1', 'холст: файл над элементом', state({
  id: 'canvas-drop-file', left: left(tree({ sel: { scene: 'list-menu', kind: 'scene' } })),
  center: sceneCenter('list-menu', { faded: new Set(S['list-menu'].zones.map((z) => z.id)), extra: `<div class="tb-simed-droptarget" style="${box(19, 132, 403, 276)}"></div>` },
    { status: 'Отпустите — изображение заменит элемент «menu»' }),
  right: scenePanel('list-menu'),
}));
add('element', 'Р1', 'элемент', state({
  id: 'element', left: left(tree({ sel: { scene: 'list-menu', kind: 'el', id: 'menu' } })),
  center: sceneCenter('list-menu', { selEl: 'menu', faded: new Set(S['list-menu'].zones.map((z) => z.id)) }),
  right: elementPanel('list-menu', 'menu'),
}));

add('field', 'Р1', 'поле на сцене', state({
  id: 'field', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'num' } })),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'num'),
}));

// The placement takes its text, frame and background from «Вид информационной системы» (decision 48): inherited values read «как в
// сценарии», an own value has «Вернуть как в сценарии».
add('look-font-pick', 'Р1', 'поле на сцене: список шрифтов', state({
  id: 'look-font-pick', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'num' } })),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'num', { fontOpen: true }),
}));
// A font outside the Windows base set is typed into the search and taken as is (decision 54); the checks then warn.
add('look-font-custom', 'Р1', 'поле на сцене: шрифт не из списка', state({
  id: 'look-font-custom', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'num' } })),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'num', { fontOpen: true, fontQuery: 'PT Sans' }),
}));
add('field-inherit', 'Р1', 'поле на сцене: рамка и фон', state({
  id: 'field-inherit', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'num' } })),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'num', { look: 'frame' }),
}));

// The frame just drawn over «Рег. номер» of the screenshot: the author places «рег. номер» on the scene for the first
// time, so it is the one field to choose; the others already stand here, and a field stands on a scene once (decision 100).
const PICK = { x: 422, y: 348, w: 480, h: 72 };
const pickItem = (title, meta, o = {}) => `<button type="button" class="ou-menu__item" role="menuitem"${o.dis ? ' disabled aria-disabled="true"' : ''}${o.go ? ` onclick="showState(null,'${o.go}')"` : ''}>${o.icon ? `<span class="ou-menu__item-ico">${ic(o.icon, 16)}</span>` : ''}<span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span>${meta ? `<span class="ou-menu__item-meta">${meta}</span>` : ''}</button>`;
const pickMenu = `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Какое поле" style="left:${PICK.x / 19.2}%;top:calc(${(PICK.y + PICK.h) / 12}% + var(--ou-space-2));width:var(--wf-size-280);z-index:5">
<div class="ou-menu__label">Поля сценария</div>
${pickItem('рег. номер', '')}
${pickItem('корреспондент', 'уже на сцене', { dis: true })}
${pickItem('тема', 'уже на сцене', { dis: true })}
${pickItem('исполнитель', 'уже на сцене', { dis: true })}
${pickItem('Способ доставки', 'уже на сцене', { dis: true })}
${pickItem('Срочный', 'уже на сцене', { dis: true })}
${pickItem('Вид документа', 'уже на сцене', { dis: true })}
<div class="ou-menu__divider" role="separator"></div>
<div style="position:relative"><button type="button" class="ou-menu__item" aria-haspopup="menu" role="menuitem" style="background:var(--ou-bg-hover)"><span class="ou-menu__item-ico">${ic('plus', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Новое поле</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><div class="ou-menu ou-menu--sm ou-menu__sub" style="position:absolute;left:100%;top:auto;bottom:calc(var(--ou-space-1) * -1);margin-left:4px;min-width:var(--wf-size-180)" role="menu" aria-label="Новое поле">${pickItem('Текст', '', { icon: 'text-cursor-input', go: 'field-new' })}${pickItem('Флажок', '', { icon: 'square-check' })}${pickItem('Выбор', '', { icon: 'circle-dot' })}</div></div>
</div>`;
add('field-pick', 'Р1', 'место поля: выбор поля', state({
  id: 'field-pick', left: left(tree({ sel: { scene: 'form', kind: 'scene' }, unplaced: ['num'] })),
  center: sceneCenter('form', {
    fields: true, fieldList: S.form.fields.filter((p) => p.field !== 'num'), faded: new Set(S.form.zones.map((z) => z.id)),
    extra: `<div class="tb-simed-field is-selected" style="${box(PICK.x, PICK.y, PICK.w, PICK.h)}">${HANDLES}</div>${pickMenu}`,
  }, { tool: 4, fields: true, status: 'Место поля · 480 × 72' }),
  right: fieldNewPanel('form', [PICK.x, PICK.y, PICK.w, PICK.h]),
}));

add('key', 'Р1', 'сочетание клавиш', state({
  id: 'key', left: left(tree({ sel: { scene: 'form', kind: 'key', id: 'form-ctrl-s' } })),
  center: sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }),
  right: keyPanel('form', 'form-ctrl-s'),
}));
// «Записать» (decision Э4-21): the box waits for the keys; Esc is recorded like any key, «Отмена» or a click outside
// keeps Ctrl+S.
add('key-record', 'Р1', 'сочетание клавиш: запись', state({
  id: 'key-record', left: left(tree({ sel: { scene: 'form', kind: 'key', id: 'form-ctrl-s' } })),
  center: sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true, status: 'Нажмите сочетание · клик мимо или «Отмена» — оставить прежнее' }),
  right: keyPanel('form', 'form-ctrl-s', { recording: true }),
}));

// Ends are reactions (owner, 2026-10-18): «Провал» on entering the scene «Документ удалён», and under a condition of
// «Отмена»; «Завершить прогон» on entering «Документ зарегистрирован».
add('end', 'Р1', 'реакции: провал при входе на сцену', state({
  id: 'end', left: rLeft({ scene: 'deleted', source: 'scene:deleted' }),
  center: sceneCenter('deleted'),
  right: eventPanel('deleted', 'scene:deleted', ALL_OVER, { editFx: 0 }),
}));
add('end-cond', 'Р1', 'реакции: провал по условию', state({
  id: 'end-cond', left: rLeft({ scene: 'form', source: 'form-cancel' }),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: eventPanel('form', 'form-cancel', ALL_OVER, { editFx: 0 }),
}));
add('end-finish', 'Р1', 'реакции: завершить прогон', state({
  id: 'end-finish', left: rLeft({ scene: 'done', source: 'scene:done' }),
  center: sceneCenter('done'),
  right: eventPanel('done', 'scene:done', ALL_OVER, { editFx: 0 }),
}));

add('scenario', 'Р1', 'сценарий', state({
  id: 'scenario', left: left(tree({ sel: { kind: 'scenario' } })),
  center: sceneCenter('home'), right: scenarioPanel(),
}));
add('scenario-settings', 'Р1', 'сценарий: настройки', state({
  id: 'scenario-settings', left: left(tree({ sel: { kind: 'scenario' } })),
  center: sceneCenter('home'), right: scenarioPanel({ open: 'all' }),
}));
// «Я закончил» (plan P4b, decision P4b-6): the switch belongs to any scenario, the button exists only in an ungraded run.
add('scenario-settings-research', 'Р2', 'сценарий: «Я закончил»', state({
  id: 'scenario-settings-research', left: left(tree({ sel: { kind: 'scenario' } })),
  center: sceneCenter('home'), right: scenarioPanel({ open: 'learner' }),
}));
// «Вид информационной системы» (decisions 48-49, 2026-10-18): the look of everything inside the frame is the scenario's, set at its root;
// the canvas shows the form's text fields drawn in that look. Outside the frame the test's design template rules.
const LOOK_CENTER = (extra = '', cap = '') => sceneCenter('form', { zones: false, extra: lookOverlay() + extra }, {}, cap);
add('look', 'Р1', 'вид информационной системы', state({
  id: 'look', left: left(tree({ sel: { kind: 'look' } })),
  center: LOOK_CENTER(), right: lookPanel(),
}));
// «Цвет текста в пустом поле» of the scenario (track «Поле поверх скриншота»): «тема» is empty and shows its text in it.
add('look-placeholder', 'Р1', 'вид информационной системы: текст в пустом поле', state({
  id: 'look-placeholder', left: left(tree({ sel: { kind: 'look' } })),
  center: sceneCenter('form', { zones: false, extra: lookOverlay({ empty: true }) }), right: lookPanel({ ph: true }),
}));
// The pipette of «Цвет текста»: the cursor on a stroke of the date «06.10.2026», the loupe shows the pixels under it.
add('look-pick', 'Р1', 'вид информационной системы: цвет пипеткой', state({
  id: 'look-pick', left: left(tree({ sel: { kind: 'look' } })),
  center: LOOK_CENTER(pipetteOverlay('form', 446, 494, '#111827'), txt('Клик — взять цвет · Esc — отмена', 'body-s tone-muted')),
  right: lookPanel({ picking: 'Цвет текста' }),
}));
// Fonts of the scenario after an upload: two faces loaded, two files refused; the semibold face is used nowhere yet —
// the checks warn about it (state «checks»).
add('look-fonts', 'Р1', 'вид информационной системы: шрифты', state({
  id: 'look-fonts', head: header({ warn: WARN_ROWS.length }), left: left(tree({ sel: { kind: 'look' } })),
  center: LOOK_CENTER(), right: lookPanel({ open: 'fonts', rejected: true }),
  dock: dock({ err: 0, warn: WARN_ROWS.length }),
}));
add('device', 'Р1', 'устройство', state({
  id: 'device', left: left(tree({ sel: { kind: 'device', id: 'wuxga' } })),
  center: sceneCenter('home'), right: deviceProps(),
}));
// A new preset for a device with scenes (decision Э4-19): the screenshots stop matching the screen, the markup stays.
add('device-preset', 'Р1', 'устройство: сменить предустановку', state({
  id: 'device-preset', left: left(tree({ sel: { kind: 'device', id: 'wuxga' } })),
  center: sceneCenter('home'), right: deviceProps(),
  overlay: dialog({
    size: 'm', icon: 'monitor', tone: 'warning', title: 'Сменить экран на 1920 × 1080?',
    desc: `Скриншоты ${Object.keys(SCENE_TITLE).length} сцен сделаны для 1920 × 1200 и перестанут совпадать с экраном. Зоны, элементы и места полей останутся на месте: замените скриншоты и проверьте разметку. Действие отменяется Ctrl+Z.`,
    foot: `${btn('Отмена', { go: 'device' })}${btn('Сменить', { v: 'primary' })}`,
  }),
}));
// A reference a destructive change removes: what, and where it stands.
const refItem = (what, src) => `<div class="ou-stack ou-stack--gap-0">${txt(what, 'body-s w-semibold')}${txt(src, 'body-s')}</div>`;
// «Своё устройство…» (card 9.11, decision Э4-20): a desktop device with a screen not in the presets.
add('device-custom', 'Р2', 'устройство: своё', state({
  id: 'device-custom', head: header({ sub: R2SUB }), left: left(tree({ sel: { kind: 'devices' }, stages: true, focus: true })),
  center: sceneCenter('home'), right: devicesPanel(),
  overlay: dialog({
    size: 'm', icon: 'monitor', tone: 'info', title: 'Своё устройство',
    desc: 'Компьютер с экраном, которого нет в предустановках. Скриншоты для него снимаются в размере экрана, умноженном на DPR.',
    body: customDeviceBody(),
    foot: `${btn('Отмена', { go: 'devices' })}${btn('Добавить устройство', { v: 'primary', icon: 'plus' })}`,
  }),
}));
add('field-def', 'Р1', 'поле сценария', state({
  id: 'field-def', left: left(tree({ sel: { kind: 'field-def', id: 'num' } })),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }), right: fieldDefPanel('num'),
}));
// Fields of the kinds «Выбор» and «Флажок» (owner, 2026-10-18, variant «Б»).
add('field-def-choice', 'Р1', 'поле сценария: выбор', state({
  id: 'field-def-choice', left: left(tree({ sel: { kind: 'field-def', id: 'delivery' } })),
  center: sceneCenter('form', { selField: 'delivery', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }), right: fieldDefPanel('delivery'),
}));
// Removing an option the scenario refers to (decision 96): the dialog names every reference and what becomes of it.
add('field-option-delete', 'Р1', 'поле сценария: удалить вариант со ссылками', state({
  id: 'field-option-delete', left: left(tree({ sel: { kind: 'field-def', id: 'delivery' } })),
  center: sceneCenter('form', { selField: 'delivery', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }), right: fieldDefPanel('delivery'),
  overlay: dialog({
    size: 'm', icon: 'trash-2', tone: 'warning', title: 'Удалить вариант «Курьер»?',
    desc: 'На вариант ссылаются 2 объекта сценария. После удаления ссылки очистятся. Действие отменяется Ctrl+Z.',
    body: col(`${refItem('Место поля на сцене «Карточка документа»', 'Рамки отметки и зоны нажатия варианта удалятся')}${refItem('Ветка «Курьер» события «Выбор в „Способ доставки“»', 'Условие очистится — ветка без условия станет ошибкой проверок; реакция «Показать courier-note» останется')}`, 3),
    foot: `${btn('Отмена', { go: 'field-def-choice' })}${btn('Удалить', { v: 'destructive', icon: 'trash-2' })}`,
  }),
}));
add('field-def-check', 'Р1', 'поле сценария: флажок', state({
  id: 'field-def-check', left: left(tree({ sel: { kind: 'field-def', id: 'urgent' } })),
  center: sceneCenter('form', { selField: 'urgent', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }), right: fieldDefPanel('urgent'),
}));
add('field-choice', 'Р1', 'поле на сцене: выбор', state({
  id: 'field-choice', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'delivery' } })),
  center: sceneCenter('form', { selField: 'delivery', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'delivery'),
}));
add('field-check', 'Р1', 'поле на сцене: флажок', state({
  id: 'field-check', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'urgent' } })),
  center: sceneCenter('form', { selField: 'urgent', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'urgent'),
}));
add('field-list', 'Р1', 'поле на сцене: список', state({
  id: 'field-list', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'doctype' } })),
  center: sceneCenter('form', { selField: 'doctype', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'doctype'),
}));
// Track «Поле поверх скриншота» (2026-12-23). A closed list gets the «Рамка и фон» of a text field: the fill covers
// the screenshot's own text («Письмо»), the band «Кнопка справа» leaves its arrow visible; an empty field shows
// «Текст в пустом поле». These states supersede the «Закрытое поле» part of 5.7 and the frame part of 8.12.
const FADED_FORM = () => new Set(S.form.zones.map((z) => z.id));
add('field-list-frame', 'Р1', 'поле на сцене: рамка и фон списка', state({
  id: 'field-list-frame', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'doctype' } })),
  center: sceneCenter('form', { selField: 'doctype', fields: true, faded: FADED_FORM(), listLook: { text: PLACEHOLDER.doctype, keep: 36 } }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'doctype', { ph: true }),
}));
// A place just drawn over the screenshot: the editor took the background inside the frame and made the normal frame
// transparent; Ctrl+Z returns the values of the scenario.
add('field-new-look', 'Р1', 'поле на сцене: вид взят со скриншота', state({
  id: 'field-new-look', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'topic' } })),
  center: sceneCenter('form', {
    selField: 'topic', fields: true, faded: FADED_FORM(),
    extra: lookField([422, 564, 1056, 72], PLACEHOLDER.topic, { empty: true, border: 'transparent' }),
  }, { tool: 4, fields: true }, txt('Вид поля взят со скриншота · Ctrl+Z — вернуть как в сценарии', 'body-s tone-muted')),
  right: fieldPanel('form', 'topic', { ph: true, sampled: true, look: 'frame' }),
}));
// «Текст в пустом поле» in the field description: «рег. номер» in focus shows the template of its mask instead,
// «тема» without a mask shows its own text until the first character.
add('field-def-placeholder', 'Р1', 'поле сценария: текст в пустом поле', state({
  id: 'field-def-placeholder', left: left(tree({ sel: { kind: 'field-def', id: 'num' } })),
  center: sceneCenter('form', {
    zones: false,
    extra: lookField([422, 348, 480, 72], 'ВХ-____', { focus: true, empty: true }) + lookField([422, 564, 1056, 72], PLACEHOLDER.topic, { empty: true }),
  }, {}, txt('«рег. номер» в фокусе: шаблон маски · «тема»: текст в пустом поле', 'body-s tone-muted')),
  right: fieldDefPanel('num', { ph: true }),
}));
// Track «Отметка по скриншоту» (2026-12-23): «Подогнать отметки по скриншоту» found the circle drawn at the left of
// each option and put the mark on it; dashed — where the guessed mark stood (a square of the row's height).
const MARK_WAS = [[432, 792, 36, 36], [432, 840, 36, 36], [432, 888, 36, 36]];
add('field-mark-fit', 'Р1', 'поле на сцене: отметки подогнаны по скриншоту', state({
  id: 'field-mark-fit', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'delivery' } })),
  center: sceneCenter('form', {
    selField: 'delivery', fields: true, faded: FADED_FORM(),
    extra: MARK_WAS.map((b) => `<span class="tb-simed-field__was" style="${box(...b)}" aria-hidden="true"></span>`).join(''),
  }, { tool: 4, fields: true }, txt('Отметки подогнаны по скриншоту: 3 из 3 · Ctrl+Z — вернуть прежние рамки', 'body-s tone-muted')),
  right: fieldPanel('form', 'delivery', { fit: true }),
}));
// The node «Цель» itself (decisions 86, 89): the outcome rule, the weights, where each device's finale is.
add('goal', 'Р1', 'цель', state({
  id: 'goal', left: left(tree({ sel: { kind: 'goal' } })),
  center: sceneCenter('done'), right: goalPanel(),
}));
add('goal-check', 'Р1', 'проверка цели', state({
  id: 'goal-check', left: left(tree({ sel: { kind: 'check', id: 'corr' } })),
  center: sceneCenter('done'), right: goalCheckPanel('corr'),
}));
// Operations (decision 86): «Зарегистрировать документ» is marked by «ОК» of the confirmation and checked by the goal.
add('operation-def', 'Р1', 'операция', state({
  id: 'operation-def', left: left(tree({ sel: { kind: 'operation', id: 'register' } })),
  center: sceneCenter('form-confirm'), right: operationPanel('register'),
}));
// Removing an operation the scenario refers to (decision Э4-17, as with an option — decision 96): the dialog names every
// reference and what becomes of it; without references the operation goes at once.
add('operation-delete', 'Р1', 'операция: удалить со ссылками', state({
  id: 'operation-delete', left: left(tree({ sel: { kind: 'operation', id: 'register' } })),
  center: sceneCenter('form-confirm'), right: operationPanel('register'),
  overlay: dialog({
    size: 'm', icon: 'trash-2', tone: 'warning', title: 'Удалить операцию «Зарегистрировать документ»?',
    desc: 'На операцию ссылаются 2 объекта сценария. После удаления ссылки уберутся. Действие отменяется Ctrl+Z.',
    body: col(`${refItem('Клик «ОК» на сцене «Карточка · подтверждение»', 'Реакция «Отметить операцию» уберётся; реакция «Перейти: Документ зарегистрирован» останется')}${refItem('Проверка цели «Зарегистрировать документ: выполнена»', 'Условие с операцией уберётся — проверка без условий станет ошибкой проверок')}`, 3),
    foot: `${btn('Отмена', { go: 'operation-def' })}${btn('Удалить', { v: 'destructive', icon: 'trash-2' })}`,
  }),
}));
add('reactions-op', 'Р1', 'реакции: отметить операцию', state({
  id: 'reactions-op', left: rLeft({ scene: 'form-confirm', source: 'confirm-ok' }),
  center: sceneCenter('form-confirm'),
  right: eventPanel('form-confirm', 'confirm-ok', ALL_OVER, { editFx: 0 }),
}));
// «Новая операция…» names a new operation right in the reaction (decision 86).
add('reactions-op-new', 'Р1', 'реакции: новая операция', state({
  id: 'reactions-op-new', left: rLeft({ scene: 'form-confirm', source: 'confirm-ok' }),
  center: sceneCenter('form-confirm'),
  right: eventPanel('form-confirm', 'confirm-ok', ALL_OVER, { editFx: 0, newOp: 'Проверить дубликат' }),
}));
// A goal check of several conditions (decisions 86, 89): «Зарегистрирован с исполнителем» — the operation is done and the
// field «исполнитель» is right; the author named it. Added to this state only: the other states keep five checks.
{
  const multi = { title: 'Зарегистрирован с исполнителем', all: [{ operation: 'register', done: true }, { field: 'exec' }], critical: false, weight: 1 };
  SC.goal.checks.push(multi);
  try {
    add('goal-check-multi', 'Р1', 'проверка цели: несколько условий', state({
      id: 'goal-check-multi', left: left(tree({ sel: { kind: 'check', id: checkKey(multi) } })),
      center: sceneCenter('done'), right: goalCheckPanel(checkKey(multi)),
    }));
  } finally {
    SC.goal.checks.pop();
  }
}

add('menu-file', 'Р1', 'меню «Файл»', state({
  id: 'menu-file', head: header({ menu: 'Файл', save: 'dirty' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Файл" style="position:fixed;left:var(--ou-space-4);top:calc(var(--wf-nav-offset) + var(--wf-size-36));z-index:50;min-width:var(--wf-size-280)"><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('save', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title"><u>С</u>охранить</span></span><span class="ou-menu__item-meta">Ctrl+S</span></button><button type="button" class="ou-menu__item" role="menuitem" aria-disabled="true" title="Неопубликованных изменений нет"><span class="ou-menu__item-ico">${ic('upload', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title"><u>О</u>публиковать</span></span><span class="ou-menu__item-meta">Ctrl+Shift+S</span></button><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'save-revert')"><span class="ou-menu__item-ico">${ic('history', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title"><u>В</u>ернуть опубликованную версию…</span></span><span class="ou-menu__item-meta"></span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('download', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Вы<u>г</u>рузить</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'load-confirm')"><span class="ou-menu__item-ico">${ic('upload', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title"><u>З</u>агрузить…</span></span><span class="ou-menu__item-meta"></span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'save-close')"><span class="ou-menu__item-ico">${ic('x', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">За<u>к</u>рыть</span></span><span class="ou-menu__item-meta"></span></button></div>`,
}));
add('pane-collapsed', 'Р1', 'окно: сценарий свёрнут', state({
  id: 'pane-collapsed', left: left('', 'scenes', true, { topCollapsed: true, images: imagesPane({ open: ['screens', 'dialogs', 'dir'] }) }),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
}));
add('menu-view', 'Р1, Р2', 'меню «Вид»', state({
  id: 'menu-view', head: header({ menu: 'Вид' }), dock: dock({ open: true, err: 0, warn: 2, list: WARN_ONLY }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Вид" style="position:fixed;left:calc(var(--ou-space-6) + var(--wf-size-120));top:calc(var(--wf-nav-offset) + var(--wf-size-36));z-index:50;min-width:var(--wf-size-280)"><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('square-mouse-pointer', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Сцена</span></span><span class="ou-menu__item-meta">Alt+1</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('waypoints', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Карта</span></span><span class="ou-menu__item-meta">Alt+2</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('layout-grid', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Галерея изображений</span></span><span class="ou-menu__item-meta">Alt+3</span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item is-selected" role="menuitemcheckbox" aria-checked="true"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Показывать поля</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item is-selected" role="menuitemcheckbox" aria-checked="true"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Показывать зоны действий</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item" role="menuitemcheckbox" aria-checked="false"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Показывать выходы со сцены</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item" role="menuitemcheckbox" aria-checked="false"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Показывать порядок обхода</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item" role="menuitemcheckbox" aria-checked="false"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Показывать вид в фокусе</span></span><span class="ou-menu__item-meta"></span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('maximize', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Вписать в окно</span></span><span class="ou-menu__item-meta">Ctrl+0</span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item is-selected" role="menuitemcheckbox" aria-checked="true"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Левая панель</span></span><span class="ou-menu__item-meta">Ctrl+B</span></button><button type="button" class="ou-menu__item is-selected" role="menuitemcheckbox" aria-checked="true"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Панель свойств</span></span><span class="ou-menu__item-meta">Ctrl+Alt+B</span></button><button type="button" class="ou-menu__item is-selected" role="menuitemcheckbox" aria-checked="true"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Проверки</span></span><span class="ou-menu__item-meta"></span></button><div class="ou-menu__divider" role="separator"></div><div style="position:relative"><button type="button" class="ou-menu__item" role="menuitem" aria-haspopup="menu" style="background:var(--ou-bg-hover)"><span class="ou-menu__item-ico">${ic('sun-moon', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Тема</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><div class="ou-menu ou-menu--sm ou-menu__sub" style="position:absolute;left:100%;top:-6px;margin-left:4px;min-width:var(--wf-size-180)" role="menu" aria-label="Тема"><button type="button" class="ou-menu__item" role="menuitemradio" aria-checked="false" onclick="toggleTheme(null)"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Тёмная</span></span></button><button type="button" class="ou-menu__item is-selected" role="menuitemradio" aria-checked="true"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Светлая</span></span></button></div></div></div>`,
}));
// Objects of the scenario follow the objects of the scene (decision 40: the same types as «+» in the tree). A new route, check or
// device goes to the end of its only branch; a scene and a stage go next to the selection, or the tree asks for the place.
add('menu-insert', 'Р1', 'меню «Вставка»', state({
  id: 'menu-insert', head: header({ menu: 'Вставка' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Вставка" style="position:fixed;left:calc(var(--ou-space-4) + var(--wf-size-180));top:calc(var(--wf-nav-offset) + var(--wf-size-36));z-index:50;min-width:var(--wf-size-240)"><button type="button" class="ou-menu__item" aria-haspopup="menu" role="menuitem"><span class="ou-menu__item-ico">${ic('image', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Элемент</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><button type="button" class="ou-menu__item" aria-haspopup="menu" role="menuitem"><span class="ou-menu__item-ico">${ic('square-dashed', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Зона</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'field-pick')"><span class="ou-menu__item-ico">${ic('rectangle-ellipsis', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Поле на сцене…</span></span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('keyboard', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Сочетание клавиш</span></span></button><button type="button" class="ou-menu__item" aria-haspopup="menu" role="menuitem" onclick="showState(null,'menu-bar')"><span class="ou-menu__item-ico">${ic('square-menu', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Меню</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'insert-place-scene')"><span class="ou-menu__item-ico">${ic('square-mouse-pointer', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Сцена</span></span></button><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'insert-place-stage')"><span class="ou-menu__item-ico">${ic('layers', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Этап</span></span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('route', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Маршрут</span></span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('circle-check', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Проверка цели</span></span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('monitor-smartphone', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Устройство</span></span></button></div>`,
}));
add('menu-edit', 'Р1', 'меню «Правка»', state({
  id: 'menu-edit', head: header({ menu: 'Правка' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Правка" style="position:fixed;left:calc(var(--ou-space-4) + var(--wf-size-56));top:calc(var(--wf-nav-offset) + var(--wf-size-36));z-index:50"><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('undo-2', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Отменить</span></span><span class="ou-menu__item-meta">Ctrl+Z</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('redo-2', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Повторить</span></span><span class="ou-menu__item-meta">Ctrl+Shift+Z</span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('scissors', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Вырезать</span></span><span class="ou-menu__item-meta">Ctrl+X</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('copy', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Копировать</span></span><span class="ou-menu__item-meta">Ctrl+C</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('clipboard-paste', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Вставить</span></span><span class="ou-menu__item-meta">Ctrl+V</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('copy-plus', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Дублировать</span></span><span class="ou-menu__item-meta">Ctrl+D</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('trash-2', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Удалить</span></span><span class="ou-menu__item-meta">Delete</span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('square-dashed-mouse-pointer', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Выделить всё на сцене</span></span><span class="ou-menu__item-meta">Ctrl+A</span></button></div>`,
}));
// The «Сценарий» menu (decision 103, 2026-12-12): commands over the whole scenario that no other menu has — runs, the
// run device, recording a route, the optimum, going through the problems of the checks, the scenario's properties.
// The run shortcut is Ctrl+Enter: F5 and Shift+F5 belong to the browser (decision 68).
add('menu-scenario', 'Р1, Р3', 'меню редактора: Сценарий', state({
  id: 'menu-scenario', head: header({ menu: 'Сценарий', devices: DEVICES, sub: '2 устройства · 16 сцен' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Сценарий" style="position:fixed;left:calc(var(--ou-space-4) + var(--wf-size-240) + var(--ou-space-3));top:calc(var(--wf-nav-offset) + var(--wf-size-36));z-index:50;min-width:var(--wf-size-420);max-width:none"><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'run')"><span class="ou-menu__item-ico">${ic('monitor-play', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Тестовый <u>п</u>рогон с начала</span></span><span class="ou-menu__item-meta">Ctrl+Enter</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('square-play', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Тестовый прогон с <u>т</u>екущей сцены</span></span><span class="ou-menu__item-meta">Ctrl+Shift+Enter</span></button><div style="position:relative"><button type="button" class="ou-menu__item" role="menuitem" aria-haspopup="menu" style="background:var(--ou-bg-hover)"><span class="ou-menu__item-ico">${ic('monitor-smartphone', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title"><u>У</u>стройство прогона</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><div class="ou-menu ou-menu--sm ou-menu__sub" style="position:absolute;left:100%;top:-6px;margin-left:4px;min-width:var(--wf-size-220)" role="menu" aria-label="Устройство прогона">${DEVICES.map((d, i) => `<button type="button" class="ou-menu__item${i === 0 ? ' is-selected' : ''}" role="menuitemradio" aria-checked="${i === 0}"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${d.title}</span></span><span class="ou-menu__item-meta">${d.size}</span></button>`).join('')}</div></div><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem" aria-disabled="true" title="Выделите маршрут в дереве"><span class="ou-menu__item-ico">${ic('circle-dot', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title"><u>З</u>аписать маршрут…</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'map-opt')"><span class="ou-menu__item-ico">${ic('sparkles', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Показать <u>о</u>птимум на карте</span></span><span class="ou-menu__item-meta"></span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'checks')"><span class="ou-menu__item-ico">${ic('arrow-down', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Сле<u>д</u>ующая проблема</span></span><span class="ou-menu__item-meta">F8</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('arrow-up', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Пр<u>е</u>дыдущая проблема</span></span><span class="ou-menu__item-meta">Shift+F8</span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'scenario')"><span class="ou-menu__item-ico">${ic('settings-2', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title"><u>С</u>войства сценария</span></span><span class="ou-menu__item-meta">Alt+Enter</span></button></div>`,
}));
add('panels-hidden', 'Р1', 'панели свёрнуты', state({
  id: 'panels-hidden', hide: ['left', 'right'],
  left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
}));
// «+» of a row with children of several types opens a menu of those types (owner, 2026-10-18).
add('tree-add', 'Р1', 'дерево: меню «+» у сцены', state({
  id: 'tree-add', left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Добавить в сцену" style="position:fixed;left:258px;top:calc(var(--wf-nav-offset) + 465px);transform:translateY(-100%);z-index:50;min-width:var(--wf-size-220)"><button type="button" class="ou-menu__item" aria-haspopup="menu" role="menuitem"><span class="ou-menu__item-ico">${ic('image', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Элемент</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><div style="position:relative"><button type="button" class="ou-menu__item" aria-haspopup="menu" role="menuitem" style="background:var(--ou-bg-hover)"><span class="ou-menu__item-ico">${ic('square-dashed', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Зона</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><div class="ou-menu ou-menu--sm ou-menu__sub" style="position:absolute;left:100%;top:-6px;margin-left:4px;min-width:var(--wf-size-180)" role="menu" aria-label="Зона"><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('square', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Прямоугольник</span></span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('circle', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Эллипс</span></span></button><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'polygon')"><span class="ou-menu__item-ico">${ic('pentagon', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Многоугольник</span></span></button></div></div><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'field-pick')"><span class="ou-menu__item-ico">${ic('rectangle-ellipsis', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Поле на сцене…</span></span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('keyboard', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Сочетание клавиш</span></span></button><button type="button" class="ou-menu__item" aria-haspopup="menu" role="menuitem" onclick="showState(null,'menu-bar')"><span class="ou-menu__item-ico">${ic('square-menu', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Меню</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button></div>`,
}));
add('tree-menu', 'Р1, Р2', 'меню строки дерева', state({
  id: 'tree-menu', left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Действия со сценой" style="position:fixed;left:288px;top:calc(var(--wf-nav-offset) + 465px);transform:translateY(-100%);z-index:50"><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('plus', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Добавить сцену</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('copy-plus', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Дублировать</span></span><span class="ou-menu__item-meta">Ctrl+D</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('scissors', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Вырезать</span></span><span class="ou-menu__item-meta">Ctrl+X</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('copy', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Копировать</span></span><span class="ou-menu__item-meta">Ctrl+C</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('clipboard-paste', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Вставить</span></span><span class="ou-menu__item-meta">Ctrl+V</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('pencil', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Переименовать</span></span><span class="ou-menu__item-meta">F2</span></button><div class="ou-menu__divider"></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('arrow-up', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Переместить вверх</span></span><span class="ou-menu__item-meta">Alt+Shift+↑</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('arrow-down', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Переместить вниз</span></span><span class="ou-menu__item-meta">Alt+Shift+↓</span></button><button type="button" class="ou-menu__item" aria-haspopup="menu" role="menuitem"><span class="ou-menu__item-ico">${ic('layers', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Переместить в этап</span></span><span class="ou-menu__chevron">${ic('chevron-right', 14)}</span></button><div class="ou-menu__divider"></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('circle-play', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Сделать стартовой</span></span></button><div class="ou-menu__divider"></div><button type="button" class="ou-menu__item ou-menu__item--danger" role="menuitem"><span class="ou-menu__item-ico">${ic('trash-2', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Удалить</span></span><span class="ou-menu__item-meta">Delete</span></button></div>`,
}));
add('checks', 'Р1', 'проверки: ошибки', state({
  id: 'checks', head: header({ err: CHECKS_ERR, warn: CHECKS_WARN, save: 'dirty' }),
  left: left(tree({ sel: { kind: 'operation', id: 'approve' }, goalOps: ['approve'] })),
  center: sceneCenter('form-confirm'),
  right: operationPanel('approve', { inGoal: true, errMsg: 'Проверка цели требует эту операцию, а её не отмечает ни одна реакция' }),
  dock: dock({ open: true, err: CHECKS_ERR, warn: CHECKS_WARN, list: CHECKS }),
}));

add('checks-clean', 'Р1', 'проверки: проблем нет', state({
  id: 'checks-clean', head: header({ err: 0, warn: 0 }),
  left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  dock: dock({ open: true, err: 0, warn: 0, list: '<div class="ou-empty ou-empty--inline ou-empty--tone-success"><div class="ou-empty__content"><h2 class="ou-empty__title">Проблем не найдено</h2><p class="ou-empty__desc">Сценарий проходит все проверки; опубликовать его можно</p></div></div>' }),
}));
add('run', 'Р1', 'тестовый прогон', runState({ id: 'run', scene: 'form', rows: 9 }));
add('run-done', 'Р1', 'тестовый прогон: итог', runState({
  id: 'run-done', scene: 'done', rows: 13, clock: '1:12',
  result: `<div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__header">${row(`<h2 class="ou-text ou-text--heading-s">Прогон завершён</h2>${grow}${tag('цель достигнута частично', 'warning')}${btn('Воспроизвести', { v: 'secondary', s: 's', icon: 'play', go: 'run-replay' })}`)}</div><div class="ou-card__body">${col(`${grid(['Проверка', 'Значение', ''], [
    ['корреспондент', 'ООО «Ромашка»', ic('circle-check', 16)], ['рег. номер', 'ВХ-1183', ic('circle-check', 16)],
    ['тема', 'Запрос коммерческого…', ic('circle-check', 16)], ['исполнитель', '—', ic('circle-x', 16)],
  ], { center: [2] })}
${txt('Доля по весам 0,8', 'body-s')}`, 4)}</div></div>`,
}));

add('conflict', 'Р1', 'конфликт 409', state({
  id: 'conflict', left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: dialog({
    size: 'm', icon: 'triangle-alert', tone: 'warning', title: 'Сценарий сохранён другим автором',
    desc: 'Иванова А. В. сохранила сценарий в 14:32, пока вы его правили. Ваши изменения не сохранены: скачайте их архивом или загрузите сохранённую версию.',
    between: true,
    foot: `${btn('Скачать мою версию', { v: 'ghost', icon: 'download' })}<span>${btn('Загрузить сохранённую версию', { v: 'primary', icon: 'rotate-ccw' })}</span>`,
  }),
}));

// Saving and publishing (decision 102, 2026-12-12): unsaved edits, a saved draft that errors keep from publishing, the
// question on close, going back to the published version.
add('save-dirty', 'Р1', 'сохранение: есть несохранённые изменения', state({
  id: 'save-dirty', head: header({ save: 'dirty' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
}));
add('save-unpublished', 'Р1', 'сохранение: сохранено, не опубликовано', state({
  id: 'save-unpublished', head: header({ err: CHECKS_ERR, warn: CHECKS_WARN, save: 'unpublished' }),
  left: left(tree({ sel: { kind: 'operation', id: 'approve' }, goalOps: ['approve'] })),
  center: sceneCenter('form-confirm'),
  right: operationPanel('approve', { inGoal: true, errMsg: 'Проверка цели требует эту операцию, а её не отмечает ни одна реакция' }),
  dock: dock({ open: true, err: CHECKS_ERR, warn: CHECKS_WARN, list: CHECKS }),
}));
add('save-close', 'Р1', 'сохранение: закрыть с несохранённым', state({
  id: 'save-close', head: header({ save: 'dirty' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: dialog({
    size: 'm', icon: 'circle-help', tone: 'info', title: 'Сохранить изменения в сценарии?',
    desc: 'Изменения после 14:05 не сохранены. Сохранить можно и с ошибками: сохранённое остаётся черновиком, участники получат его после «Опубликовать».',
    between: true,
    foot: `${btn('Не сохранять', { v: 'ghost' })}<span class="ou-stack ou-stack--row ou-stack--gap-2">${btn('Отмена', { go: 'save-dirty' })}${btn('Сохранить', { v: 'primary', icon: 'save' })}</span>`,
  }),
}));
add('save-revert', 'Р1', 'сохранение: вернуть опубликованную версию', state({
  id: 'save-revert', head: header({ save: 'dirty' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: dialog({
    size: 'm', icon: 'history', tone: 'warning', title: 'Вернуть опубликованную версию?',
    desc: 'Все изменения после публикации в 14:05, сохранённые и несохранённые, будут отброшены. История правок останется: Ctrl+Z вернёт их, пока окно открыто.',
    foot: `${btn('Отмена', { go: 'save-dirty' })}${btn('Вернуть версию от 14:05', { v: 'destructive', icon: 'history' })}`,
  }),
}));
add('restore', 'Р1', 'правки не дошли до сервера', state({
  id: 'restore', head: header({ save: 'ok' }),
  banner: `<div class="wf-simed__banner"><div class="ou-banner ou-banner--warning"><span class="ou-banner__ico">${ic('triangle-alert', 18)}</span><div class="ou-banner__body"><div class="ou-banner__title">Есть несохранённые изменения от 17.10, 14:07</div><div class="ou-banner__desc">Редактор закрылся, не сохранив их; они остались в автокопии. Восстановленные изменения вернутся несохранёнными — их можно проверить и сохранить.</div></div><div class="ou-banner__actions">${btn('Удалить', { v: 'ghost', s: 's' })}${btn('Восстановить', { v: 'primary', s: 's' })}</div></div></div>`,
  left: left(tree({ sel: { scene: 'home', kind: 'scene' } })),
  center: sceneCenter('home'), right: scenePanel('home'),
}));

/* Р2 */
const r2head = (o = {}) => header({ sub: R2SUB, ...o });
// A finale in a scenario with a goal (plan P4b, decision P4b-13): optional, it names the end of a run the test does not grade.
add('research', 'Р2', 'завершить прогон: финал', state({
  id: 'research', head: r2head(),
  left: left(tree({ sel: { scene: 'done', kind: 'scene' }, stages: true, focus: true })),
  center: sceneCenter('done'), right: eventPanel('done', 'scene:done', ALL_OVER, { editFx: 0, finale: true }),
}));
// «Удалить этап» (decision Э7-3): the scenes of «Регистрация» moved to the end of «Начало работы» on every device.
const STAGES_LEFT = [{ ...STAGES[0], scenes: [...STAGES[0].scenes, ...STAGES[1].scenes] }, STAGES[2]];
add('stage-delete', 'Р2', 'этап: удалён', state({
  id: 'stage-delete', head: r2head({ save: 'dirty', sub: R2SUB.replace('3 этапа', '2 этапа') }), left: left(tree({ sel: { kind: 'stage', id: 'start' }, stages: true, focus: true, stageList: STAGES_LEFT, collapsed: ['save'] })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: stagePanel('start'),
  overlay: `<div class="ou-toast-stack" style="bottom:calc(var(--ou-space-5) + var(--wf-size-36))"><div class="ou-toast ou-toast--success" role="status"><span class="ou-toast__ico">${ic('circle-check', 20)}</span><div class="ou-toast__body"><div class="ou-toast__title">Этап «Регистрация» удалён</div><div class="ou-toast__desc">8 сцен перенесены в конец этапа «Начало работы»</div></div><button type="button" class="ou-toast__action" onclick="showState(null,'stage')">Отменить</button><button type="button" class="ou-toast__close" aria-label="Закрыть">${ic('x', 20)}</button></div></div>`,
}));
// «Новый финал…» picked in «Завершить прогон» (card 8.20): the field becomes the name of a new finale.
add('research-finale-new', 'Р2', 'без цели: новый финал', state({
  id: 'research-finale-new', head: r2head({ sub: 'Без цели · Монитор WUXGA · 16 сцен · 3 этапа · 2 финала' }),
  left: left(tree({ sel: { scene: 'done', kind: 'scene' }, stages: true, research: true, focus: true })),
  center: sceneCenter('done'), right: eventPanel('done', 'scene:done', ALL_OVER, { editFx: 0, research: true, newFinale: true }),
}));
add('stage', 'Р2', 'этап', state({
  id: 'stage', head: r2head(), left: left(tree({ sel: { kind: 'stage', id: 'reg' }, stages: true, focus: true })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: stagePanel('reg'),
}));
// Dragging «Карточка · подтверждение» from «Сохранение» into «Регистрация», in front of «Карточка · исполнители».
add('tree-drag', 'Р2', 'дерево: перетаскивание', state({
  id: 'tree-drag', head: r2head(), left: left(tree({ sel: {}, stages: true, focus: true, collapsed: ['start'], drag: { id: 'form-confirm', before: 'form-exec' } })),
  center: sceneCenter('form-confirm', { fields: true }, { fields: true }), right: scenePanel('form-confirm'),
}));
// Selecting «Маршруты» in the tree shows the map with every route; selecting a route — with that route only.
add('routes', 'Р2', 'маршруты: все на карте', state({
  id: 'routes', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'routes' }, stages: true, focus: true })),
  center: `${mapTools()}${mapView2()}`, right: routesPanel(),
}));
// «Вставка › Сцена» with «Маршруты» selected: nothing tells where the scene goes, so the tree asks (owner, 2026-10-18).
add('insert-place-scene', 'Р2', 'вставка: место сцены', state({
  id: 'insert-place-scene', head: r2head({ mode: 'map' }),
  left: left(`<div class="tb-simed-placehint" role="status">${ic('mouse-pointer-click', 16)}${txt('Выберите место для новой сцены · Esc — отмена', 'body-s')}</div>${tree({ sel: { kind: 'routes' }, stages: true, focus: true, place: { kind: 'scene', before: 'form' } })}`),
  center: `${mapTools()}${mapView2()}`, right: routesPanel(),
}));
// «Вставка › Этап» with «Маршруты» selected: lines stand only between stages, the stages are folded.
add('insert-place-stage', 'Р2', 'вставка: место этапа', state({
  id: 'insert-place-stage', head: r2head({ mode: 'map' }),
  left: left(`<div class="tb-simed-placehint" role="status">${ic('mouse-pointer-click', 16)}${txt('Выберите место для нового этапа · Esc — отмена', 'body-s')}</div>${tree({ sel: { kind: 'routes' }, stages: true, focus: true, collapsed: STAGES.map((st) => st.id), place: { kind: 'stage', before: 'save' } })}`),
  center: `${mapTools()}${mapView2()}`, right: routesPanel(),
}));
add('devices', 'Р2', 'устройства: список', state({
  id: 'devices', head: r2head(), left: left(tree({ sel: { kind: 'devices' }, stages: true, focus: true })),
  // The presets menu opens from the «+» of the «Устройства» row in the tree.
  center: sceneCenter('home'), right: devicesPanel(),
  // The menu is taller than the room above or below the row: it opens beside the «+», shifted up to fit the window.
  overlay: `<div style="position:fixed;left:286px;top:calc(var(--wf-nav-offset) + 288px);z-index:50">${devicesPanel({ menu: 'only' }).replace('top:calc(100% + var(--ou-space-1))', 'top:0')}</div>`,
}));
// A device without scenes, by subsection 2.6: no scenes in each stage, no «Завершить прогон», and the goal operation
// is marked by no reaction on it (decision 86); the scenario-wide font warnings stay.
const LAPTOP_ROWS = [
  ...['Начало работы', 'Регистрация', 'Сохранение'].map((s) => [ERR_I, `У устройства «Ноутбук» нет сцен в этапе «${s}»`, btn(`${s} › Ноутбук`, { v: 'ghost', s: 's' })]),
  [ERR_I, 'У устройства «Ноутбук» нет реакции «Завершить прогон»', btn('Устройства › Ноутбук', { v: 'ghost', s: 's' })],
  [ERR_I, `Операция «${OT.register}» из условий цели не отмечается ни одной реакцией на устройстве «Ноутбук»: цель на нём не выполнить`, btn(`Операции › ${OT.register}`, { v: 'ghost', s: 's', go: 'operation-def' })],
  ...WARN_ROWS,
];
const LAPTOP_ERR = LAPTOP_ROWS.filter((r) => r[0] === ERR_I).length;
add('devices-two', 'Р2', 'два устройства', state({
  id: 'devices-two', head: r2head({ sub: '2 устройства · 16 сцен · 3 этапа', err: LAPTOP_ERR, warn: WARN_ROWS.length, save: 'dirty', devices: DEVICES, noCanvas: true }),
  left: left(tree({ sel: { kind: 'stage-device', id: 'reg:laptop' }, stages: true, focus: true, devices: DEVICES, routesOpen: true, collapsed: ['start', 'save'], devFold: ['reg:wuxga'] })),
  center: `<!--wf-ctx:--><div class="ou-uploader" role="button" tabindex="0" aria-label="Загрузить скриншоты"><span class="ou-uploader__icon">${ic('upload', 24)}</span><span class="ou-uploader__title">Скриншоты этапа «Регистрация» для устройства «Ноутбук»</span><span class="ou-uploader__sub">1366 × 768 px · PNG, JPEG или WebP · до 2 МБ</span><span class="ou-uploader__cta" aria-hidden="true">Выбрать файлы</span></div>`,
  right: stageDevicePanel(),
  dock: dock({ open: false, err: LAPTOP_ERR, warn: WARN_ROWS.length, list: problems(LAPTOP_ROWS) }),
}));
// A device is added (decision 114): its folders stand in every stage and in «Маршруты» at once, the window asks what to
// start from.
const TREE_NEW_DEVICE = { stages: true, focus: true, devices: DEVICES, routesOpen: true, collapsed: ['start', 'save'], devFold: ['reg:wuxga'] };
add('device-start', 'Р2', 'новое устройство: с чего начать', state({
  id: 'device-start', head: r2head({ sub: '2 устройства · 16 сцен · 3 этапа', err: LAPTOP_ERR, warn: WARN_ROWS.length, save: 'dirty', devices: DEVICES, noCanvas: true }),
  left: left(tree({ ...TREE_NEW_DEVICE, sel: { kind: 'device', id: 'laptop' } })),
  center: sceneCenter('home'), right: deviceProps({ id: 'laptop' }),
  overlay: dialog({
    size: 'm', icon: 'monitor-smartphone', tone: 'info', title: 'Устройство «Ноутбук» добавлено. С чего начать?',
    desc: 'В каждом этапе и в «Маршрутах» у него уже есть своя папка, пока пустая. Сцены можно скопировать у другого устройства и поправить разметку или собрать заново из своих скриншотов.',
    foot: `${btn('Начать с пустого', { go: 'devices-two' })}${btn('Скопировать из устройства…', { v: 'primary', go: 'device-copy' })}`,
  }),
}));
add('device-copy', 'Р2', 'скопировать из устройства', state({
  id: 'device-copy', head: r2head({ sub: '2 устройства · 16 сцен · 3 этапа', err: LAPTOP_ERR, warn: WARN_ROWS.length, save: 'dirty', devices: DEVICES, noCanvas: true }),
  left: left(tree({ ...TREE_NEW_DEVICE, sel: { kind: 'stage-device', id: 'reg:laptop' } })),
  center: sceneCenter('home'), right: stageDevicePanel(),
  overlay: dialog({
    size: 'l', icon: 'copy', tone: 'info', title: 'Скопировать в «Ноутбук» из устройства',
    body: deviceCopyBody(),
    foot: `${btn('Отмена')}${btn('Скопировать 16 сцен', { v: 'primary', go: 'device-copied' })}`,
  }),
}));
// After the copy: the laptop holds the scenes and routes of the monitor; a screenshot of a foreign size is a warning.
add('device-copied', 'Р2', 'устройство: сцены скопированы', state({
  id: 'device-copied', head: r2head({ sub: '2 устройства · 32 сцены · 3 этапа', err: 0, warn: 16 + WARN_ROWS.length, save: 'dirty', devices: DEVICES }),
  left: left(tree({ ...TREE_NEW_DEVICE, routesOpen: false, devicesFolded: true, sceneFolded: true, sceneCount: 32, copied: ['laptop'], sel: { scene: 'form', kind: 'scene', device: 'laptop' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: scenePanel('form', { stage: 'Регистрация', copy: true }),
}));
add('route-edit', 'Р2', 'маршрут: один на карте', state({
  id: 'route-edit', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'file' }, stages: true, focus: true })),
  center: `${mapTools({ single: ROUTES.find((r) => r.id === 'file') })}${mapView2({ routes: true, routesOff: ['create', 'keys'] })}`, right: routeSummary(),
}));
add('cost', 'Р2', 'стоимость и клавиатура', state({
  id: 'cost', head: r2head(), left: left(tree({ sel: { scene: 'list', kind: 'zone', id: 'list-create' }, stages: true, focus: true })),
  center: sceneCenter('list', { selZone: 'list-create' }),
  right: zonePanel('list', 'list-create', { r2: true, costOpen: true, cost: '', focusN: '1 из 6', inRoutes: 'Входит в маршрут «Кнопка „+ Создать“» · веха 1' }),
}));
const fo = focusOverlay();
add('focus-order', 'Р2', 'порядок обхода', state({
  id: 'focus-order', head: r2head(), left: left(tree({ sel: { scene: 'form', kind: 'order' }, stages: true, focus: true })),
  center: sceneCenter('form', { fields: true, nums: fo.nums, extra: fo.extra, faded: new Set() }, { fields: true, order: true }),
  right: orderPanel(),
}));
/* Menus on the model of decisions 58 and 60 (owner, 2026-10-18): the description is the scenario's, the scene holds its
   place — frames of the items on the screenshot, the picture of an expanded level with its frames, overrides. The zone
   «Файл» of the example is replaced by the frame of the menu bar item, so the menu states draw «Входящие» without it. */
const LIST_ZONES = S.list.zones.filter((z) => z.id !== 'list-file');
const LIST_FADED = new Set(LIST_ZONES.map((z) => z.id));
const menuLeft = (place, o = {}) => left(tree({ sel: { scene: 'list', kind: 'place' }, stages: true, focus: true, scrollToSel: o.scrollToSel, menus: menuDescNodes(), menuPlaces: placeNodes(place, o), menuPlacesCount: o.context ? 3 : 2 }));
const listCenter = (extra, toolOpts = {}) => sceneCenter('list', { zoneList: LIST_ZONES, faded: LIST_FADED, extra }, toolOpts);
// The place of the menu bar: a frame per item of the description, numbered in its order; Alt puts the highlight on «Файл».
add('menu-bar', 'Р2', 'меню: место строки меню', state({
  id: 'menu-bar', head: r2head(), left: menuLeft('bar'),
  center: listCenter(frames('bar', { hot: 0, nums: true }), { focusPreview: true, status: 'Alt нажат · выделен «Файл» · рамки 4 из 4 пунктов описания' }),
  right: barPlacePanel(),
}));
// The place of the expanded level «Файл»: its picture where the player shows it, a frame per item; one item has its own
// reaction on this scene.
add('group', 'Р2', 'меню: место выпадающего уровня', state({
  id: 'group', head: r2head(), left: menuLeft('drop'),
  center: listCenter(`${levelPicture()}${recolored(0)}${frames('drop', { cur: OVERRIDE.item, noTag: true })}`, { focusPreview: true, status: 'Уровень «Файл» раскрыт для правки · выделен «Создать входящий»' }),
  right: dropPlacePanel(),
}));
// Frames are set item by item of the description, not by clicks on zones: the author pulls the frame of the item named in
// the panel, Tab goes to the next one.
add('menu-pick', 'Р2', 'меню: рамки пунктов', state({
  id: 'menu-pick', head: r2head(), left: menuLeft('drop'),
  center: listCenter(`${levelPicture()}${frames('drop', { nums: true, numsOut: true, cur: 2, skip: [3], noTag: true })}`, { status: 'Рамка пункта «Импорт» · тяните по картинке · Tab — следующий пункт · Enter — готово · Esc — отмена' }),
  right: pickPanel(2),
}));
// A drawn frame is corrected as a zone is (owner, 2026-12-12): a click selects it, it is dragged and resized by handles,
// Delete removes the frame and leaves the item of the description without one.
add('menu-frame-edit', 'Р2', 'меню: правка рамки пункта', state({
  id: 'menu-frame-edit', head: r2head(), left: menuLeft('drop'),
  center: listCenter(`${levelPicture()}${frames('drop', { nums: true, numsOut: true, cur: 1, skip: [3], noTag: true })}`, { status: 'Выделена рамка «Создать исходящий» · тяните — сдвинуть · маркеры — размер · стрелки — 1 px, Shift — 10 px · Delete — убрать рамку' }),
  right: pickPanel(1, { edit: true }),
}));
// «Задать кликами» of the focus order (card 7.11): four objects clicked, the order is built from the clicks.
const foClicks = Object.fromEntries(FOCUS_ORDER.slice(0, 4).map((id, i) => [id, { n: String(i + 1), kind: 'focus' }]));
add('focus-order-clicks', 'Р2', 'порядок обхода: задать кликами', state({
  id: 'focus-order-clicks', head: r2head(), left: left(tree({ sel: { scene: 'form', kind: 'order' }, stages: true, focus: true })),
  center: sceneCenter('form', { fields: true, nums: foClicks, faded: new Set() }, { fields: true, order: true, status: 'Задать кликами: кликните объект номер 5 · Enter — готово · Esc — отмена' }),
  right: orderPanel({ clicks: true }),
}));
// The description of a menu at the scenario root; the canvas shows the scene where it stands.
add('menu-desc', 'Р2', 'меню: описание', state({
  id: 'menu-desc', head: r2head(), left: left(tree({ sel: { kind: 'menu' }, stages: true, focus: true, menus: menuDescNodes('bar') })),
  center: listCenter(frames('bar', { nums: true }), { status: 'Строка меню стоит на 1 сцене: Входящие' }),
  right: menuDescPanel('bar', { open: 0 }),
}));
// The place of the context menu (decision 60): the object it opens on, the picture at a sample click point, its frames.
const tbl = S.list.zones.find((z) => z.id === 'list-table');
add('menu-context', 'Р2', 'меню: место контекстного меню', state({
  id: 'menu-context', head: r2head(), left: menuLeft('context', { context: true }),
  center: listCenter(`<div class="tb-simed-group" style="${box(tbl.x, tbl.y, tbl.w, tbl.h)}"><span class="tb-simed-group__tag">${tag('Открывается на: Таблица', 'info')}</span></div>${contextPicture()}${frames('context')}${pointer()}`, { status: `Образец: правый клик в точке ${CTX.x}, ${CTX.y} · в плеере меню открывается у указателя` }),
  right: contextPlacePanel(),
}));
// «Добавить объект» of a context menu place (card 7.12): a menu of the scene's objects, not a click on the canvas — the
// table is already an object, the screenshot and the whole scene are offered too.
add('menu-context-object', 'Р2', 'меню: добавить объект контекстного меню', state({
  id: 'menu-context-object', head: r2head(), left: menuLeft('context', { context: true }),
  center: listCenter(`<div class="tb-simed-group" style="${box(tbl.x, tbl.y, tbl.w, tbl.h)}"><span class="tb-simed-group__tag">${tag('Открывается на: Таблица', 'info')}</span></div>${contextPicture()}${frames('context')}`, { status: 'Выберите объект в списке · Esc — закрыть список' }),
  right: contextPlacePanel({ addMenu: true }),
}));
add('run-axes', 'Р2', 'прогон: оси и оптимум', runState({
  id: 'run-axes', scene: 'done', rows: 13, clock: '1:12',
  result: `<div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__header">${row(`<h2 class="ou-text ou-text--heading-s">Прогон завершён</h2>${grow}${tag('цель достигнута', 'success')}${btn('Воспроизвести', { v: 'secondary', s: 's', icon: 'play', go: 'run-replay' })}`)}</div><div class="ou-card__body">${col(`<div class="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">${kpi('Результат', '1,00')}${kpi('Эффективность', '0,71')}${kpi('Точность', '0,95')}${kpi('Время', 'выкл.')}</div>
${kv([['Маршрут', 'Меню «Файл» · оценка 0,8'], ['Стоимость прогона', '13'], ['Стоимость маршрута', '11,5'], ['Оптимум', '10,5']])}
${btn('Показать оптимум на карте', { v: 'ghost', s: 's', icon: 'waypoints', go: 'map-opt' })}`, 4)}</div></div>`,
}));
// «Записать маршрут» (decision 59): a test run where every accepted action becomes a milestone of the route; opening the
// menu is a step, the engaged item is the milestone. The moment before the click on «Создать входящий».
add('route-record', 'Р3', 'маршрут: записать', runState({
  id: 'route-record', scene: 'list', clock: '0:05', vals: {}, actions: 2, misses: '0',
  title: 'Запись маршрута', sub: 'Маршрут «Меню „Файл“» · Регистрация входящего письма · Монитор WUXGA 1920 × 1200',
  controls: `${tag('идёт запись', 'error')}${btn('Остановить запись', { v: 'primary', icon: 'circle-stop', go: 'scene-ms-menu' })}${btn('Отменить запись', { v: 'ghost', icon: 'x', go: 'route-edit' })}`,
  extra: `${levelPicture()}${pointer(220, 168)}`,
  protocolRows: [
    ['0:00', 'Вход: Рабочий стол', '', '', ''],
    ['0:03', '«Входящие»', tag('веха 1', 'accent'), 'мышь', '1'],
    ['0:05', 'Alt+Ф: раскрыто меню «Файл»', tag('шаг', 'neutral'), 'клавиатура', '0,5'],
  ],
  result: `<div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__header">${row(`<h2 class="ou-text ou-text--heading-s">Маршрут «Меню „Файл“»</h2>${grow}${tag('вех 1', 'accent')}`)}</div><div class="ou-card__body">${col(`${kv([['Записывается', 'каждое принятое действие — веха, по порядку'], ['Не вехи', 'раскрытие и закрытие меню, промахи'], ['Вехи до записи', 'остаются, записанные добавляются']])}
${txt('После остановки маршрут открывается на карте: лишние вехи и стрелки — например, между полями, которые заполняются в любом порядке, — снимаются там', 'caption tone-muted')}`, 4)}</div></div>`,
}));
// The context menu in the run (decision 60): a right click on «Таблица» opens the picture at the pointer, its top left
// corner at the click point; the protocol keeps the point, so a replay puts the menu at the same place.
add('run-context', 'Р2', 'прогон: контекстное меню', runState({
  id: 'run-context', scene: 'list', clock: '0:07', vals: {}, actions: 2, misses: '0',
  extra: `${contextPicture()}${pointer()}`,
  protocolRows: [
    ['0:00', 'Вход: Рабочий стол', '', '', ''],
    ['0:03', '«Входящие»', tag('путь', 'accent'), 'мышь', '1'],
    ['0:07', 'Правый клик: «Таблица»', tag(`открыто: ${MENUS.context.title}`, 'info'), 'мышь', '1'],
  ],
}));
add('run-research', 'Р2', 'прогон: сценарий без цели', runState({
  id: 'run-research', scene: 'done', rows: 13, clock: '1:20', research: true,
  result: `<div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__header">${row(`<h2 class="ou-text ou-text--heading-s">Прогон завершён</h2>${grow}${tag('финал: Зарегистрировал документ', 'success')}${btn('Воспроизвести', { v: 'secondary', s: 's', icon: 'play', go: 'run-replay' })}`)}</div><div class="ou-card__body">${col(`<div class="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-1">${kpi('Эффективность', '0,79')}${kpi('Потерянность', '0,19')}${kpi('Входов в сцены', '12<span class="ou-kpi__value-unit"> · лучший путь 10</span>')}</div>
${kv([['Финал', 'Зарегистрировал документ · целевой'], ['Маршрут', 'Кнопка «+ Создать» · оценка 1'], ['C(прогон)', '14'], ['C* оптимум', '10,5']])}`, 4)}</div></div>`,
}));

// Step П6 (plan PLAN_sim_trace_analytics.md, decisions П6-9 and П6-10): the author replays the run just played. The trace
// is recorded in memory and never sent; the replay is the same view as on the analytics page — the scene with the
// pointer, its tail, the click and the keys over it, the timeline with event marks and the speeds under it, the protocol
// at the right with the current row. «Закрыть воспроизведение» returns to the result.
const TL_MARKS = [[0, 'act'], [3, 'act'], [6, 'miss'], [8, 'act'], [10, 'act'], [15, 'act'], [19, 'act'], [31, 'act'], [40, 'away'], [52, 'act'], [61, 'act'], [64, 'act'], [69, 'act'], [72, 'act']];
const tlPct = (t) => `${(t / 72 * 100).toFixed(2)}%`;
const replayTimeline = (pos) => `<div class="tb-simreplay-tl" role="slider" aria-label="Время прогона" aria-valuemin="0" aria-valuemax="72" aria-valuenow="${pos}"><span class="tb-simreplay-tl__track"><span class="tb-simreplay-tl__fill" style="width:${tlPct(pos)}"></span></span>${TL_MARKS.map(([t, k]) => `<span class="tb-simreplay-tl__mark tb-simreplay-tl__mark--${k}" style="left:${tlPct(t)}"></span>`).join('')}<span class="tb-simreplay-tl__thumb" style="left:${tlPct(pos)}"></span></div>`;
const replayLegend = row([['act', 'действие'], ['miss', 'промах или ошибка'], ['hint', 'подсказка'], ['away', 'ушёл со вкладки']].map(([k, t]) => row(`<span class="tb-simreplay-tl__key tb-simreplay-tl__mark--${k}"></span>${txt(t, 'caption tone-muted')}`, 'ou-stack--gap-1')).join(''), 'ou-stack--wrap ou-stack--gap-4');
const SPEED = seg(['1×', '2×', '4×', '8×'], 1, { s: 's', label: 'Скорость' });
const replayControls = (clock) => row(`${ibtn('skip-back', 'Предыдущее событие')}${ibtn('pause', 'Пауза', { v: 'primary', s: 'm' })}${ibtn('skip-forward', 'Следующее событие')}${txt(`${clock} / 1:12`, 'body-s w-semibold')}${grow}${SPEED}${sw('Пропускать паузы', true)}${sw('Траектория', true)}`, 'ou-stack--gap-3');
add('run-replay', 'П6', 'прогон: воспроизведение', runState({
  id: 'run-replay', scene: 'form', rows: 13, clock: '1:12', current: 7, vals: { corr: 'ООО «Ромашка»', num: 'ВХ-1183', topic: '' },
  title: 'Воспроизведение прогона', sub: 'Тестовый прогон 1:12 · Регистрация входящего письма · Монитор WUXGA 1920 × 1200',
  controls: btn('Закрыть воспроизведение', { v: 'ghost', icon: 'x', go: 'run-done' }),
  bar: `<div class="wf-runplayer__bar">${txt(TASK, 'body-s')}${grow}${tag('воспроизведение', 'info')}</div>`,
  extra: `<svg class="tb-simreplay-trail" viewBox="0 0 1920 1200" preserveAspectRatio="none" aria-hidden="true"><polyline points="1434,276 1180,330 900,372 700,390 640,384" /></svg><span class="tb-simreplay-ripple" style="left:${(640 / 1920 * 100).toFixed(2)}%;top:${(384 / 1200 * 100).toFixed(2)}%"></span><span class="tb-simreplay-cursor" style="left:${(640 / 1920 * 100).toFixed(2)}%;top:${(384 / 1200 * 100).toFixed(2)}%">${ic('mouse-pointer-2', 28)}</span><span class="tb-simreplay-keys">${tag('Ctrl')}${tag('V')}</span>`,
  below: `<div class="ou-stack ou-stack--gap-2" style="padding:var(--ou-space-3) var(--ou-space-6);border-top:var(--wf-border-w) solid var(--ou-border-soft)">${replayTimeline(31)}${replayLegend}${replayControls('0:31')}</div>`,
}));

/* Р3 */
add('map', 'Р3', 'карта', state({
  id: 'map', head: r2head({ mode: 'map' }),
  left: left(tree({ sel: { kind: 'device', id: 'wuxga' }, stages: true, focus: true })),
  center: `${mapTools()}${mapView2()}`, right: deviceProps(),
}));
// The optimum alone (2026-10-18 audit): highlighting and its figures; choosing a transition action belongs to the route mode.
add('map-opt', 'Р3', 'карта: оптимум', state({
  id: 'map-opt', head: r2head({ mode: 'map' }),
  left: left(tree({ sel: { kind: 'routes' }, stages: true, focus: true })),
  center: `${mapTools({ opt: true })}${mapView2({ opt: true })}`, right: routesPanel(),
}));
// A narrow screen (owner, 2026-12-22): the toolbar first gets compact — zoom without its select, the device of the run and
// the route layers without words — then moves whole groups into «Ещё» at its end, right to left: the panel toggles, the
// tools of the next stage, the view toggles of the canvas. Saving, undo, the views, the drawing tools, «Проверки» and
// «Тестовый прогон» never leave. The window width is set on the state, so the review page shows the real fit.
const NARROW = {
  scene1366: { over: [] },
  map1366: { over: ['panels', 'next'] },
  scene1280: { over: ['panels', 'view'] },
};
add('toolbar-narrow', 'Р2', 'панель инструментов: окно 1366 px', state({
  id: 'toolbar-narrow', fit: 1366, head: r2head({ compact: true, over: NARROW.scene1366.over }),
  left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true })),
  center: sceneCenter('form', { fields: true }, { fields: true, over: NARROW.scene1366.over }), right: scenePanel('form'),
}));
add('toolbar-narrow-map', 'Р3', 'панель инструментов: карта в окне 1366 px', state({
  id: 'toolbar-narrow-map', fit: 1366, head: r2head({ mode: 'map', compact: true, over: NARROW.map1366.over }),
  left: left(tree({ sel: { kind: 'routes' }, stages: true, focus: true })),
  center: `${mapTools({ compact: true, over: NARROW.map1366.over })}${mapView2()}`, right: routesPanel(),
}));
// The minimap in a narrow field (owner, 2026-12-23; card 10.38): 1280 px with both panels open, the «Переходы» legend
// in two columns at the bottom, the minimap in the upper right corner of the field.
add('map-mini-narrow', 'Р3', 'карта: миникарта в узком поле', state({
  id: 'map-mini-narrow', fit: 1280, head: r2head({ mode: 'map', compact: true, over: NARROW.map1366.over }),
  left: left(tree({ sel: { kind: 'device', id: 'wuxga' }, stages: true, focus: true })),
  center: `${mapTools({ view: 'transitions', compact: true, over: NARROW.map1366.over })}${mapView2({ view: 'transitions', miniTop: true })}`, right: deviceProps(),
}));
add('toolbar-narrow-1280', 'Р2', 'панель инструментов: окно 1280 px', state({
  id: 'toolbar-narrow-1280', fit: 1280, head: r2head({ compact: true, over: NARROW.scene1280.over }),
  left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true })),
  center: sceneCenter('form', { fields: true }, { fields: true, over: NARROW.scene1280.over }), right: scenePanel('form'),
}));
add('toolbar-more', 'Р2', 'панель инструментов: меню «Ещё»', state({
  id: 'toolbar-more', fit: 1280, head: r2head({ compact: true, over: NARROW.scene1280.over, moreOpen: true, moreView: { fields: true } }),
  left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true })),
  center: sceneCenter('form', { fields: true }, { fields: true, over: NARROW.scene1280.over }), right: scenePanel('form'),
}));
add('map-select', 'Р3', 'карта: выделена сцена', state({
  id: 'map-select', head: r2head({ mode: 'map' }),
  left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true, sceneFolded: true })),
  center: `${mapTools()}${mapView2({ sel: 'form' })}`, right: scenePanel('form'),
}));
add('map-link', 'Р3', 'карта: новая связь', state({
  id: 'map-link', head: r2head({ mode: 'map' }),
  left: left(tree({ sel: { scene: 'list-menu', kind: 'scene' }, stages: true, focus: true, sceneFolded: true, collapsed: ['reg', 'save'], scrollToSel: true })),
  center: `${mapTools()}${mapView2({ link: { from: 'list-menu', to: 'list-delete' } })}`, right: scenePanel('list-menu'),
}));
// A new arrow on the whole map belongs to a route (decision 81): released, it first asks which route.
add('map-link-menu', 'Р3', 'карта: маршрут новой стрелки', state({
  id: 'map-link-menu', head: r2head({ mode: 'map' }),
  left: left(tree({ sel: { scene: 'list-menu', kind: 'scene' }, stages: true, focus: true, sceneFolded: true, collapsed: ['reg', 'save'], scrollToSel: true })),
  center: `${mapTools()}${mapView2({ link: { from: 'list-menu', to: 'list-delete' }, linkRouteMenu: true })}`, right: scenePanel('list-menu'),
}));
// The route chosen: the map switches to that route, the arrow keeps its colour and asks for its action.
add('map-link-action', 'Р3', 'карта: действие для перехода', state({
  id: 'map-link-action', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'file' }, stages: true, focus: true })),
  center: `${mapTools({ single: ROUTES.find((r) => r.id === 'file') })}${mapView2({ routes: true, routesOff: ['create', 'keys'], link: { from: 'list-menu', to: 'list-delete', route: 'file' }, linkMenu: true })}`, right: routeSummary(),
}));
// A selected line is a transition of a route (decision 81): the inspector names the route and the action.
add('map-link-sel', 'Р3', 'карта: выделена связь', state({
  id: 'map-link-sel', head: r2head({ mode: 'map' }),
  left: left(tree({ sel: { kind: 'route', id: 'file' }, stages: true, focus: true })),
  // The selected transition belongs to a route: the map shows that route, the way a route selected in the tree does.
  center: `${mapTools({ single: ROUTES.find((r) => r.id === 'file') })}${mapView2({ routes: true, routesOff: ['create', 'keys'], selEdge: { key: 'list>list-menu', route: 'file' } })}`, right: transitionPanel(),
}));
add('map-zoom', 'Р3', 'карта: 100 %, миникарта', state({
  id: 'map-zoom', head: r2head({ mode: 'map' }).replace('42 %', '100 %'),
  left: left(tree({ sel: { kind: 'device', id: 'wuxga' }, stages: true, focus: true })),
  center: `${mapTools()}${mapView2({ zoom100: true })}`, right: deviceProps(),
}));
// The second level of the map (owner, 2026-10-18): the card from inside, milestones of the switched-on routes as
// flags in the route colour, each route at its own spot of the target (never one on another); order links as arrows of the route.
const MS = {
  // [id, flag x, flag y] in scene pixels; «in» and «out» are the entry and exit of the scene, outside the frame.
  create: [['in', -120, 560], ['corr', 422, 240], ['corr-btn', 1392, 240], ['num', 422, 348], ['topic', 422, 564], ['exec', 422, 672], ['fail:Сохранить, если «Исполнитель» пуст', 500, 96], ['out', 1976, 560]],
  file: [['in', -120, 700], ['num', 582, 348], ['topic', 582, 564], ['save', 420, 96], ['out', 1976, 700]],
  keys: [['in', -120, 840], ['corr', 742, 240], ['num', 742, 348], ['exec', 742, 672], ['out', 1976, 840]],
};
// From the entry two arrows: the first milestone is the correspondent, by the field or by «…» («или»); «рег. номер»
// and «тема» have no arrows — any order; «Исполнитель» is the last one before leaving.
const LINKS = { create: [['in', 'corr'], ['in', 'corr-btn'], ['exec', 'out']], file: [['topic', 'save'], ['save', 'out']], keys: [['exec', 'out']] };
/** Titles of the milestone targets for the flag tooltips; «in#2» is a second milestone on entering the scene. */
const MS_TITLE = { in: 'вход на сцену', 'in#2': 'вход на сцену', out: 'выход из сцены', corr: 'Корреспондент', 'corr-btn': '«…» корреспондента', num: 'рег. номер', topic: 'Тема', exec: 'Исполнитель', save: 'Сохранить' };
const msLayer = (o = {}) => {
  const on = ROUTES.filter((r) => MS[r.id] && !(o.off ?? []).includes(r.id));
  const at = (r, id) => { const m = MS[r.id].find((x) => x[0] === id); return [m[1] + 32, m[2] - 40 + 32]; };
  // The tooltip of a flag names its condition and its links (decision 98): flags of one target carry no numbers, the
  // arrows tell them apart.
  const links = (r, id) => {
    const name = (x) => `«${MS_TITLE[x] ?? x}»`;
    const before = (LINKS[r.id] ?? []).filter(([, b]) => b === id).map(([a]) => name(a));
    const after = (LINKS[r.id] ?? []).filter(([a]) => a === id).map(([, b]) => name(b));
    return `${before.length ? ` · после: ${before.join(' или ')}` : ''}${after.length ? ` · дальше: ${after.join(' или ')}` : ''}`;
  };
  const node = (r, id, x, y, kind) => {
    const sel = o.sel === `${r.id}:${id}` ? ' is-selected' : '';
    const entry = id === 'in' || id.startsWith('in#');
    // A trap of the route: the fail symbol in the route colour, its condition decoded beside it.
    if (id.startsWith('fail:')) return `<span class="tb-simed-msfailnode${sel}" style="${box(x + 16, y - 24, 32, 32)};--rc:${r.color}" role="img" aria-label="${r.title}: провал — ${id.slice(5)}" title="${r.title}: провал — ${id.slice(5)}">${ic('x', 16)}</span><span class="tb-simed-mscond" style="left:${((x + 56) / 1920) * 100}%;top:${((y - 24) / 1200) * 100}%;--rc:${r.color}">${id.slice(5)}</span>`;
    if (entry || id === 'out') return `<span class="tb-simed-msnode${id === 'out' ? ' is-out' : ''}${kind === 'ms' ? ' is-ms' : ''}${sel}" style="${box(x + 16, y - 24, 32, 32)};--rc:${r.color}" title="${r.title}: ${kind === 'ms' ? 'веха «вход на сцену»' : entry ? 'вход в сцену' : 'выход из сцены'}${links(r, id)}">${kind === 'ms' ? ic('flag', 14) : ''}</span>`;
    return `<span class="tb-simed-msflag${sel}" style="${box(x + 16, y - 24, 32, 32)};--rc:${r.color}" title="${r.title}: веха «${MS_TITLE[id] ?? id}»${links(r, id)}">${ic('flag', 14)}</span>`;
  };
  const flagsHtml = on.map((r) => MS[r.id].map(([id, x, y, kind]) => node(r, id, x, y, kind)).join('')).join('');
  const ids = on.map((r) => `ms-${r.id}-${(msSeq += 1)}`);
  const defs = on.map((r, i) => `<marker id="${ids[i]}" markerUnits="userSpaceOnUse" markerWidth="24" markerHeight="24" viewBox="0 0 10 10" refX="9" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:${r.color}"/></marker>`).join('');
  const failMarks = [];
  const arrows = on.map((r, i) => (LINKS[r.id] ?? []).map(([a, b, fail]) => {
    const [ax, ay] = at(r, a);
    const [bx, by] = at(r, b);
    const len = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
    const sel = o.selLink === `${r.id}:${a}>${b}`;
    // A fail on a broken order is the fail icon on the arrow itself, as fails look everywhere on the map.
    if (fail) { const [mx, my] = [(ax + bx) / 2, (ay + by) / 2]; failMarks.push(`<span class="tb-simed-msfail" style="${box(mx - 28, my - 28, 56, 56)}" role="img" aria-label="Если нарушен порядок — провал: Сохранил без темы" title="Если нарушен порядок — провал: Сохранил без темы">${ic('circle-x', 20)}</span>`); }
    const lbl = '';
    // A selected link looks like a selected link of the scene map: thicker, a glow, and a handle at each end to drag the
    // end onto another milestone. Handles are small and stand just outside the milestone discs (radius 16 + ring).
    const [x1, y1, x2, y2] = [ax + ux * 22, ay + uy * 22, bx - ux * 26, by - uy * 26];
    const handles = sel ? `<circle class="tb-simed-mslink__end" cx="${ax + ux * 28}" cy="${ay + uy * 28}" r="7" style="stroke:${r.color}"/><circle class="tb-simed-mslink__end" cx="${bx - ux * 28}" cy="${by - uy * 28}" r="7" style="stroke:${r.color}"/>` : '';
    return `<line class="tb-simed-mslink${sel ? ' is-selected' : ''}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" style="stroke:${r.color};--rc:${r.color}" marker-end="url(#${ids[i]})"/>${lbl}${handles}`;
  }).join('')).join('');
  // An arrow being pulled (o.drag = [from, to]): dashed, in the route colour, its head at the target milestone.
  const drag = o.drag ? on.filter((r) => MS[r.id].some((m) => m[0] === o.drag[0])).map((r) => {
    const i = on.indexOf(r);
    const [ax, ay] = at(r, o.drag[0]);
    const [bx, by] = at(r, o.drag[1]);
    const len = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
    return `<line class="tb-simed-mslink is-drag" x1="${ax + ux * 22}" y1="${ay + uy * 22}" x2="${bx - ux * 26}" y2="${by - uy * 26}" style="stroke:${r.color}" marker-end="url(#${ids[i]})"/>`;
  }).join('') : '';
  const ends = endsLayer(o.scene ?? 'form', o.ends);
  return `<svg class="tb-simed-overlay" viewBox="0 0 1920 1200" preserveAspectRatio="none" aria-hidden="true"><defs>${defs}</defs>${arrows}${drag}</svg>${flagsHtml}${failMarks.join('')}${ends}`;
};
let msSeq = 0;
/** Colours of the ends: the finale is common to every route, so neutral; a fail is red. */
const END_COLOR = { finish: 'var(--ou-fg-muted)', fail: 'var(--ou-error-default)' };
/**
 * A condition of a branch in a few words, for the label on a link of an end.
 * @param {object} [when]
 * @returns {string}
 */
const whenText = (when) => (when?.filled ? `если заполнены: ${when.filled.map((f) => FT[f]).join(', ')}` : '');
/**
 * Ends of a scene on the second level of the map (decision 87): to the right of the frame the finale (under the exit
 * circles) and a red icon per fail error; a derived link to it from every event with that reaction — from a zone, from a
 * plaque of a key binding under the frame, or from the entry circle when the end is on entering the scene. A link is not
 * dragged: a click selects it and opens the reaction.
 * @param {string} sceneId
 * @param {{extraKeys?: object[], sel?: string, entry?: number[]}} [o] sel — `<finish|fail>:<source>` of a selected link
 * @returns {string}
 */
function endsLayer(sceneId, o = {}) {
  const ends = endsOf(sceneId, o.extraKeys);
  if (!ends.length) return '';
  const sc = S[sceneId];
  const keys = [...(sc.keys ?? []), ...(o.extraKeys ?? [])];
  const plaques = [...new Set(ends.map((e) => e.source).filter((s) => keys.some((k) => k.id === s)))];
  // Plaques stand under the right part of the frame, next to the exit and the end icons: their links stay short.
  const plaqueAt = (id) => [1680 - plaques.indexOf(id) * 240, 1256];
  const from = (src) => {
    if (src === 'scene') return o.entry ?? [-88, 600];
    const z = (sc.zones ?? []).find((x) => x.id === src);
    return z ? [z.x + z.w / 2, z.y + z.h / 2] : plaqueAt(src);
  };
  const errors = [...new Set(ends.filter((e) => e.kind === 'fail').map((e) => e.error))];
  const target = (e) => (e.kind === 'finish' ? [2008, 980] : [2008, 220 + errors.indexOf(e.error) * 160]);
  const uid = `end-${(msSeq += 1)}`;
  const defs = Object.entries(END_COLOR).map(([k, c]) => `<marker id="${uid}-${k}" markerUnits="userSpaceOnUse" markerWidth="24" markerHeight="24" viewBox="0 0 10 10" refX="9" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:${c}"/></marker>`).join('');
  const labels = [];
  const lines = ends.map((e) => {
    const [ax, ay] = from(e.source);
    const [bx, by] = target(e);
    const len = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / len, (by - ay) / len];
    const sel = o.sel === `${e.kind}:${e.source}`;
    // The condition ends at the middle of its link: a link runs to the right edge, a label starting there would leave the view.
    if (e.when) labels.push(`<span class="tb-simed-mscond" style="right:${((1920 - (ax + bx) / 2) / 1920) * 100}%;top:${(((ay + by) / 2 - 56) / 1200) * 100}%;--rc:${END_COLOR[e.kind]}">${whenText(e.when)}</span>`);
    return `<line class="tb-simed-mslink${sel ? ' is-selected' : ''}" x1="${ax + ux * 24}" y1="${ay + uy * 24}" x2="${bx - ux * 40}" y2="${by - uy * 40}" style="stroke:${END_COLOR[e.kind]};--rc:${END_COLOR[e.kind]}" marker-end="url(#${uid}-${e.kind})"/>`;
  }).join('');
  const icon = (cx, cy, name, color, tip) => `<span class="tb-simed-msfail" style="${box(cx - 32, cy - 32, 64, 64)};color:${color}" role="img" aria-label="${tip}" title="${tip}">${ic(name, 40)}</span>`;
  const finale = ends.some((e) => e.kind === 'finish') ? icon(2008, 980, 'circle-stop', END_COLOR.finish, 'Финал устройства: исход решают проверки цели') : '';
  // The name of a fail error stands under its icon, ending at the frame edge.
  const fails = errors.map((err, i) => `${icon(2008, 220 + i * 160, 'circle-x', END_COLOR.fail, `Провал: ${err}`)}<span class="tb-simed-mscond" style="right:${((1920 - 1960) / 1920) * 100}%;top:${((220 + i * 160 + 40) / 1200) * 100}%;--rc:${END_COLOR.fail}">Провал: ${err}</span>`).join('');
  const plaqueHtml = plaques.map((id) => {
    const [cx, cy] = plaqueAt(id);
    return `<span class="tb-simed-msplaque" style="${box(cx - 96, cy - 28, 192, 56)}" title="Сочетание клавиш сцены"><span class="ou-kbd">${keys.find((k) => k.id === id).keys}</span></span>`;
  }).join('');
  return `<svg class="tb-simed-overlay" viewBox="0 0 1920 1200" preserveAspectRatio="none" aria-hidden="true"><defs>${defs}</defs>${lines}</svg>${finale}${fails}${labels.join('')}${plaqueHtml}`;
}
/**
 * Legend rows of the ends a scene shows on the second level (decision 87).
 * @param {string} sceneId
 * @param {object[]} [extraKeys]
 * @returns {string}
 */
const endsLegend = (sceneId, extraKeys) => {
  const ends = endsOf(sceneId, extraKeys);
  const item = (icon, color, label) => `<span class="tb-simed-maplegend__item"><span class="tb-simed-maplegend__sample"><span class="tb-simed-legend tb-simed-legend--short" style="border-top-color:${color}"></span><span style="display:inline-flex;color:${color}">${ic(icon, 14)}</span></span>${label}</span>`;
  return `${ends.some((e) => e.kind === 'finish') ? item('circle-stop', END_COLOR.finish, 'финал: связь от события с реакцией «Завершить прогон»') : ''}${ends.some((e) => e.kind === 'fail') ? item('circle-x', END_COLOR.fail, 'провал сцены: значок на каждую ошибку') : ''}${extraKeys?.length ? `<span class="tb-simed-maplegend__item"><span class="ou-kbd">${extraKeys[0].keys}</span>сочетание клавиш сцены</span>` : ''}`;
};
// «Карта» in the crumbs goes back to the map as it was (step 2 of the 10.x plan): the route that is selected, or every route.
const CRUMB_MAP = { new: 'route-first-path', file: 'route-edit' };
const layersRow = (off = [], scene = 'Карточка документа', single = ROUTES.filter((r) => !off.includes(r.id)).length === 1 ? ROUTES.find((r) => !off.includes(r.id)) : undefined, extraKeys = undefined) => `<!--wf-ctx-ms:${encodeURIComponent(`<div class="ou-iconbtn-group">${ibtn('pencil', 'Редактировать сцену (Alt+1)', { s: 'l', go: 'scene' })}</div>`)}--><!--wf-ctx-extra:${encodeURIComponent(`${seg([{ label: 'Маршруты', icon: 'route', go: 'scene-ms-all' }, { label: 'Переходы', icon: 'arrow-right-left', go: 'scene-ms-transitions' }], 0, { label: 'Вид карты' })}<span class="ou-separator ou-separator--vertical" role="separator"></span>${routeLayers({ off, single })}`)}-->${row(`<nav class="ou-crumbs" aria-label="Хлебные крошки"><ol class="ou-crumbs__list"><li class="ou-crumbs__item"><a class="ou-crumbs__crumb" href="#" onclick="showState(null,'${CRUMB_MAP[single?.id] ?? 'routes'}');return false"><span class="ou-crumbs__label">Карта</span></a></li><li aria-hidden="true" class="ou-crumbs__sep">${ic('chevron-right', 12)}</li><li class="ou-crumbs__item is-current"><span class="ou-crumbs__crumb" aria-current="page"><span class="ou-crumbs__label">${scene}</span></span></li></ol></nav>`)}<div class="tb-simed-scenelegend" aria-label="Легенда">${ROUTES.filter((r) => !off.includes(r.id)).map((r) => `<span class="tb-simed-maplegend__item"><span class="tb-simed-legend" style="border-top-color:${r.color}"></span>${r.title}</span>`).join('')}<span class="tb-simed-maplegend__item"><span class="tb-simed-scenelegend__disc">${ic('flag', 10)}</span>веха</span><span class="tb-simed-maplegend__item"><span class="tb-simed-scenelegend__disc">${ic('x', 10)}</span>провал маршрута</span><span class="tb-simed-maplegend__item"><span class="tb-simed-routedot-sample"></span>вход в сцену</span><span class="tb-simed-maplegend__item"><span class="tb-simed-routedot-sample is-filled"></span>выход из сцены</span><span class="tb-simed-maplegend__item"><span class="tb-simed-legend tb-simed-legend--arrow"></span>следующая веха</span>${endsLegend(Object.keys(SCENE_TITLE).find((k) => SCENE_TITLE[k] === scene), extraKeys)}</div>`;
const msPanel = `${phead('Маршрут «Кнопка „+ Создать“» › Веха', 'Ввод в «рег. номер»')}
${ff('Засчитана, если', sel('Значение верное', ['Значение верное', 'Любое значение', 'Совпадает с правилом'], { label: 'Засчитана, если' }))}
${txt('По правилам поля «рег. номер»: шаблон ^вх[-\\s]?1183$', 'caption tone-muted')}
${btn('Изменить правила поля', { v: 'ghost', s: 's', icon: 'pencil', go: 'field-def' })}
${row(`${txt('Способ:', 'body-s')}<span style="--ou-select-min-width:var(--wf-size-120)">${sel('вставка', ['любой', 'набор', 'вставка'], { label: 'Способ ввода' })}</span>`, 'ou-stack--gap-2')}
${ff('Что дальше', txt('Любая веха: стрелок из этой вехи нет', 'body-s'))}
${txt('Протяните стрелку к вехе, которая должна идти следующей; несколько стрелок — любая из них; стрелка к выходу — после этой вехи сцена заканчивается', 'caption tone-muted')}
${btn('Убрать веху', { v: 'ghost', s: 's', icon: 'trash-2' })}`;
const linkPanel = `${phead('Маршрут «Меню „Файл“» › Порядок', 'тема → Сохранить')}
${ff('Название ошибки', inp('Сохранил без темы', { label: 'Название ошибки' }))}
${ff('Сообщение участнику', area('', { label: 'Сообщение участнику' }))}
${btn('Убрать связь', { v: 'ghost', s: 's', icon: 'trash-2' })}`;
const failPanel = `${phead('Маршрут «Кнопка „+ Создать“» › Провал', 'Клик «Сохранить»')}
${ff('Провал, если', conditionRows(exprTerms({ not: { filled: ['exec'] } })))}
${ff('Название ошибки', inp('Сохранил без исполнителя', { label: 'Название ошибки' }))}
${ff('Сообщение участнику', area('', { label: 'Сообщение участнику' }))}
${btn('Убрать провал', { v: 'ghost', s: 's', icon: 'trash-2' })}`;
add('scene-ms-fail', 'Р3', 'карта: провал маршрута в сцене', state({
  id: 'scene-ms-fail', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'create' }, stages: true, focus: true })),
  center: `${layersRow(['file', 'keys'])}${sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)), extra: msLayer({ off: ['file', 'keys'], sel: 'create:fail:Сохранить, если «Исполнитель» пуст' }) }, { fields: true })}`,
  right: failPanel,
}));
/**
 * Route drawer as a summary (owner, 2026-10-18): the route is edited on the map; here — its name and rating, how it
 * counts in the score, the scenes it passes with their milestones (a click opens the scene), errors.
 * @returns {string}
 */
/**
 * Inspector of a selected route transition on the map (decision 81).
 * @returns {string}
 */
function transitionPanel() {
  const r = ROUTES.find((x) => x.id === 'file');
  return `${phead(`Сценарий › Маршруты › ${r.title}`, 'Входящие → Входящие · меню «Файл»')}
${kv([['Маршрут', row(`<span class="tb-simed-layer__swatch" style="background:${r.color}"></span>${txt(r.title, 'body-s')}`)], ['Действие', 'Клик по зоне «Файл» на сцене «Входящие»']])}
${btn('Реакции зоны «Файл»', { v: 'ghost', s: 's', icon: 'square-dashed-mouse-pointer', go: 'reactions' })}
${txt('Переход — веха маршрута на этом действии: линия на карте выводится из неё. Конец стрелки, перетащенный на другую сцену, снова открывает выбор действия; реакции не меняются. Delete убирает веху из маршрута, зона и её реакция остаются.', 'caption tone-muted')}`;
}

function routeSummary() {
  const r = ROUTES.find((x) => x.id === 'file');
  const scenes = [['Рабочий стол', '—'], ['Входящие', '—'], ['Входящие · меню «Файл»', '—'], ['Карточка документа', '3 вехи'], ['Карточка · подтверждение', '—'], ['Документ зарегистрирован', 'конец']];
  return `${phead('Сценарий › Маршруты', r.title)}
${ff('Название', inp(r.title, { label: 'Название' }))}
${ff('Оценка', inp(r.rating, { label: 'Оценка', w: 'var(--wf-size-100)' }))}
<h3 class="ou-text ou-text--heading-s">Как влияет на балл</h3>
${kv([['Потолок балла', '80 % — при идеальном прохождении'], ['Стоимость', '11,5 · оптимум 10,5 (+1)'], ['При пороге эффективности 0,7', 'не дороже 13,1 действий']])}
<h3 class="ou-text ou-text--heading-s">Сцены маршрута</h3>
<div class="ou-list">${scenes.map(([s, m]) => `<div class="tb-simed-routescene"${s === 'Карточка документа' ? ` onclick="showState(null,'scene-ms-link')" role="button" tabindex="0"` : ''}><span class="tb-simed-layer__swatch" style="background:${r.color}"></span>${txt(s, 'body-s')}${grow}${txt(m, 'caption tone-muted')}${s === 'Карточка документа' ? ic('chevron-right', 14) : ''}</div>`).join('')}</div>
${txt('Ошибок нет', 'body-s tone-muted')}
${btn('Записать маршрут', { v: 'secondary', s: 's', icon: 'circle-dot', go: 'route-record' })}`;
}
add('map-routes-off', 'Р3', 'карта: слой маршрута выключен', state({
  id: 'map-routes-off', head: r2head({ mode: 'map' }),
  left: left(tree({ sel: { kind: 'routes' }, stages: true, focus: true })),
  center: `${mapTools({ off: ['keys'], open: true })}${mapView2({ routesOff: ['keys'] })}`, right: routesPanel(),
}));
add('scene-ms', 'Р3', 'карта: вехи в сцене', state({
  id: 'scene-ms', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'create' }, stages: true, focus: true })),
  center: `${layersRow(['file', 'keys'])}${sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)), extra: msLayer({ off: ['file', 'keys'], sel: 'create:num' }) }, { fields: true })}`,
  right: msPanel,
}));
// Every route on the second level (owner, 2026-10-19): entered from the whole map, the layers button reads «Все маршруты».
const msAllPanel = () => {
  const n = { create: '5 вех и провал', file: '3 вехи', keys: '3 вехи' };
  return `${phead('Карта › Карточка документа', 'Вехи маршрутов в сцене')}
<div>${ROUTES.map((r) => `<div class="tb-simed-routescene"${r.id === 'create' ? ` onclick="showState(null,'scene-ms')" role="button" tabindex="0"` : ''}><span class="tb-simed-layer__swatch" style="background:${r.color}"></span>${txt(r.title, 'body-s')}${grow}${txt(n[r.id], 'caption tone-muted')}${ic('chevron-right', 14)}</div>`).join('')}</div>
${txt('Клик по зоне или полю ставит веху: сначала редактор спросит, для какого маршрута.', 'caption tone-muted')}`;
};
add('scene-ms-all', 'Р3', 'карта: вехи всех маршрутов в сцене', state({
  id: 'scene-ms-all', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'routes' }, stages: true, focus: true })),
  center: `${layersRow([])}${sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)), extra: msLayer({ off: [] }) }, { fields: true })}`,
  right: msAllPanel(),
}));
add('scene-ms-link', 'Р3', 'карта: выделена стрелка вех', state({
  id: 'scene-ms-link', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'file' }, stages: true, focus: true })),
  center: `${layersRow(['create', 'keys'])}${sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)), extra: msLayer({ off: ['create', 'keys'], selLink: 'file:topic>save' }) }, { fields: true })}`,
  right: linkPanel,
}));
// The finale on the second level (decision 87): «Документ зарегистрирован» ends the run on entering, so the link goes from
// the entry circle to the finale icon, and the scene has no exit circle — nothing happens after the end.
{
  const keep = [MS.create, LINKS.create];
  MS.create = [['in', -120, 988]];
  LINKS.create = [];
  const layer = msLayer({ off: ['file', 'keys'], scene: 'done', ends: { entry: [-88, 980], sel: 'finish:scene' } });
  [MS.create, LINKS.create] = keep;
  add('scene-ms-final', 'Р3', 'карта: финал в сцене', state({
    id: 'scene-ms-final', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'create' }, stages: true, focus: true })),
    center: `${layersRow(['file', 'keys'], 'Документ зарегистрирован')}${sceneCenter('done', { extra: layer })}`,
    right: `${phead('Документ зарегистрирован › Финал', 'Вход на сцену → финал')}
${kv([['Событие', 'Вход на сцену'], ['Реакция', 'Завершить прогон'], ['Условие', 'нет']])}
${txt('Финал устройства «Монитор WUXGA»: все реакции «Завершить прогон» стоят на этой сцене. Исход решают проверки цели.', 'body-s')}
${btn('Открыть реакцию', { v: 'ghost', s: 's', icon: 'zap', go: 'end-finish' })}
${txt('Связь следует из реакции: её не перетаскивают и не удаляют — меняют или убирают саму реакцию.', 'caption tone-muted')}`,
  }));
}
// A key binding with an end (decision 87): it has no place on the screenshot, so its plaque stands under the frame and the
// link starts there. Escape with a filled card is illustrative — the example has no such key; together with «Отмена» it
// shows a fail icon per error.
const ESC_KEY = { id: 'form-esc', keys: 'Escape', reaction: { branches: [{ when: { filled: ['num', 'topic'] }, effects: [{ fail: true, error: 'Закрыл карточку без сохранения' }] }], otherwise: [{ goto: 'list' }] } };
add('scene-ms-key', 'Р3', 'карта: сочетание клавиш и провал сцены', state({
  id: 'scene-ms-key', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'create' }, stages: true, focus: true })),
  center: `${layersRow(['file', 'keys'], 'Карточка документа', undefined, [ESC_KEY])}${sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)), extra: msLayer({ off: ['file', 'keys'], ends: { extraKeys: [ESC_KEY], sel: 'fail:form-esc' } }) }, { fields: true })}`,
  right: `${phead('Карточка документа › Провал', 'Escape → провал')}
${kv([['Событие', 'Сочетание Escape'], ['Реакция', 'Провал: Закрыл карточку без сохранения'], ['Условие', 'если заполнены: рег. номер, тема']])}
${btn('Открыть реакцию', { v: 'ghost', s: 's', icon: 'zap', go: 'reactions' })}
${txt('Места на скриншоте у сочетания нет, поэтому связь идёт от его плашки под кадром. Провал сцены — значок на каждую ошибку: у «Отмены» своя ошибка и свой значок.', 'caption tone-muted')}`,
}));
// The finale on an event inside the scene (decision 87). Illustrative: the example ends on entering «Документ
// зарегистрирован»; here the device's finale is «Карточка · подтверждение» — the click «ОК» and Enter are one point with
// two ways to reach it. The route's last arrow goes to the source of the end and is dashed: the finale is an implicit
// milestone (subsection 2.3).
{
  const ok = S['form-confirm'].zones.find((z) => z.id === 'confirm-ok');
  const keep = [ok.effects, MS.create, LINKS.create];
  ok.effects = [{ operation: 'register' }, { finish: true }];
  const ENTER_KEY = { id: 'confirm-enter', keys: 'Enter', effects: [{ operation: 'register' }, { finish: true }] };
  MS.create = [['in', -120, 600]];
  LINKS.create = [];
  const route = ROUTES.find((r) => r.id === 'create');
  const layer = msLayer({ off: ['file', 'keys'], scene: 'form-confirm', ends: { extraKeys: [ENTER_KEY], entry: [-88, 592], sel: 'finish:confirm-ok' } });
  const lr = layersRow(['file', 'keys'], 'Карточка · подтверждение', undefined, [ENTER_KEY]);
  [ok.effects, MS.create, LINKS.create] = keep;
  const [cx, cy] = [ok.x + ok.w / 2, ok.y + ok.h / 2];
  const implicit = `<svg class="tb-simed-overlay" viewBox="0 0 1920 1200" preserveAspectRatio="none" aria-hidden="true"><line class="tb-simed-mslink is-implicit" x1="-64" y1="592" x2="${cx - 24}" y2="${cy}" style="stroke:${route.color}"/></svg>`;
  const at = lr.lastIndexOf('</div>');
  const legend = `<span class="tb-simed-maplegend__item"><span class="tb-simed-legend tb-simed-legend--short" style="border-top-color:${route.color};border-top-style:dashed"></span>последняя стрелка к финалу: неявная веха</span>`;
  add('scene-ms-final-event', 'Р3', 'карта: финал на событии сцены', state({
    id: 'scene-ms-final-event', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'create' }, stages: true, focus: true })),
    center: `${lr.slice(0, at)}${legend}${lr.slice(at)}${sceneCenter('form-confirm', { extra: `${implicit}${layer}` })}`,
    right: `${phead('Карточка · подтверждение › Финал', 'Клик «ОК» → финал')}
${kv([['Событие', 'Клик «ОК»'], ['Реакции', 'Отметить операцию «Зарегистрировать документ», Завершить прогон'], ['Условие', 'нет']])}
${txt('Финал устройства — сцена «Карточка · подтверждение»: клик «ОК» и Enter — одна точка, два способа её задействовать.', 'body-s')}
${btn('Открыть реакцию', { v: 'ghost', s: 's', icon: 'zap', go: 'reactions-op' })}
${txt('Маршрут доходит до источника завершения. Источник не объявлен вехой маршрута — последняя стрелка пунктирная. Связь с финалом следует из реакции: её не перетаскивают и не удаляют.', 'caption tone-muted')}`,
  }));
}


/* ── Stage A of the wireframe-gaps plan (2026-10-18): creating a route and its milestones, comparing routes. ── */
// A new route takes a categorical token of the DS: slate is lost on the dark theme, purple next to the accent, red-orange
// next to a fail — so yellow, though it is close to the orange of «Сохранение клавишами».
const NEW_ROUTE = { id: 'new', title: 'Маршрут 4', rating: '1', color: 'var(--ou-cat-digital)', scenes: [], marks: 0 };
const R4SUB = R2SUB.replace('3 маршрута', '4 маршрута');
const OTHERS = ROUTES.map((r) => r.id);
/**
 * Builds states with the fourth route present in the tree, the layers menu and the map.
 * @param {() => void} fn adds the states
 */
const withNewRoute = (fn) => { ROUTES.push(NEW_ROUTE); try { fn(); } finally { ROUTES.pop(); } };
// Milestones of the new route on «Карточка документа», each step of the demo adding to the previous one.
const NEW_MS = {
  place: [['in', -120, 840], ['corr', 742, 240], ['num', 742, 348], ['out', 1976, 840]],
  draw: [['in', -120, 840], ['corr', 742, 240], ['num', 742, 348], ['save', 440, 96], ['out', 1976, 840]],
  // Two milestones on entering the card (decision 98): the first entry and the return from the directory opened by «…»;
  // they stand in a row without numbers, the arrow from «…» tells the return apart.
  enter: [['in', -120, 840, 'ms'], ['in#2', -56, 840, 'ms'], ['corr-btn', 1456, 240], ['num', 742, 348], ['save', 440, 96], ['out', 1976, 840]],
};
const newLayer = (step, o = {}) => {
  MS.new = NEW_MS[step];
  LINKS.new = o.links ?? [];
  const html = msLayer({ off: OTHERS, ...o });
  delete MS.new;
  delete LINKS.new;
  return html;
};
const msRow = (icon, title, kind) => `<div class="tb-simed-routescene"><span class="tb-simed-routescene__ico" style="color:${NEW_ROUTE.color}">${ic(icon, 14)}</span>${txt(title, 'body-s')}${grow}${txt(kind, 'caption tone-muted')}</div>`;
const newScenePanel = (rows, hint) => `${phead(`Маршрут «${NEW_ROUTE.title}»`, 'Карточка документа')}
<h3 class="ou-text ou-text--heading-s">Вехи в сцене</h3>
<div class="ou-stack ou-stack--gap-0">${rows.join('')}</div>
${txt(hint, 'caption tone-muted')}`;
const MS_STATUS = `Вехи маршрута «${NEW_ROUTE.title}»: клик по зоне, полю или кружку входа — веха, повторный клик убирает её · от вехи тяните стрелку к следующей · Esc — готово`;
const sceneMsCenter = (layer, status = MS_STATUS, extraLegend = '') => {
  const lr = layersRow(OTHERS, 'Карточка документа', NEW_ROUTE);
  const at = lr.lastIndexOf('</div>');
  return `${lr.slice(0, at)}${extraLegend}${lr.slice(at)}${sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)), extra: layer }, { fields: true, status })}`;
};
withNewRoute(() => {
  // «+» of the device folder in «Маршруты» adds a route to that device at once (decision 113): the map shows the new,
  // still empty layer.
  add('route-new', 'Р2', 'маршрут: новый', state({
    id: 'route-new', head: r2head({ mode: 'map', sub: R4SUB }), left: left(tree({ sel: { kind: 'route', id: 'new' }, stages: true, focus: true })),
    center: `${mapTools({ single: NEW_ROUTE })}${mapView2({ routes: true, routesOff: OTHERS })}`,
    right: `${phead('Маршруты › Монитор WUXGA', NEW_ROUTE.title)}
${ff('Название', inp(NEW_ROUTE.title, { label: 'Название' }))}
${ff('Оценка', inp(NEW_ROUTE.rating, { label: 'Оценка', w: 'var(--wf-size-100)' }))}
<div class="ou-empty ou-empty--inline"><div class="ou-empty__art">${ic('route', 24)}</div><div class="ou-empty__content"><h3 class="ou-empty__title">Маршрут пока пуст</h3><p class="ou-empty__desc">Протяните стрелку от сцены к сцене на карте, начиная со старта, — каждый переход станет вехой маршрута. Или пройдите путь сами: запись расставит вехи по вашим действиям.</p></div><div class="ou-empty__actions">${btn('Записать прогоном', { v: 'secondary', s: 's', icon: 'circle-dot', go: 'route-record' })}</div></div>
${txt('Вехи внутри сцены — поля, кнопки без перехода — ставят на её втором уровне: двойной клик по сцене на карте.', 'caption tone-muted')}`,
  }));
  // The first transition of the new route (decision 116): an arrow pulled from the start scene to «Входящие» asks for the
  // action that makes it; «Входящие документы» already leads there.
  add('route-first-link', 'Р3', 'маршрут: первый переход', state({
    id: 'route-first-link', head: r2head({ mode: 'map', sub: R4SUB }), left: left(tree({ sel: { kind: 'route', id: 'new' }, stages: true, focus: true })),
    center: `${mapTools({ single: NEW_ROUTE })}${mapView2({ routes: true, routesOff: OTHERS, link: { from: 'home', to: 'list', route: 'new' }, linkMenu: { lead: [['mouse-pointer-click', 'Входящие документы', 'зона · клик', 'route-first-path']] } })}`,
    right: `${phead('Маршруты › Монитор WUXGA', NEW_ROUTE.title)}
${ff('Название', inp(NEW_ROUTE.title, { label: 'Название' }))}
${ff('Оценка', inp(NEW_ROUTE.rating, { label: 'Оценка', w: 'var(--wf-size-100)' }))}
${txt('Стрелка «Рабочий стол → Входящие» ждёт действия: выберите его в меню на карте, Esc — отмена.', 'caption tone-muted')}`,
  }));
  // The route drawn to the finale: every transition is a milestone on its action, the line follows from them.
  NEW_ROUTE.scenes = ['home', 'list', 'form', 'form-confirm', 'done'];
  NEW_ROUTE.marks = 1;
  const PATH = [['Рабочий стол', 'клик «Входящие документы»'], ['Входящие', 'клик «+ Создать»'], ['Карточка документа', 'клик «Сохранить и закрыть»'], ['Карточка · подтверждение', 'клик «ОК»'], ['Документ зарегистрирован', 'финал']];
  add('route-first-path', 'Р3', 'маршрут: путь по карте', state({
    id: 'route-first-path', head: r2head({ mode: 'map', sub: R4SUB }), left: left(tree({ sel: { kind: 'route', id: 'new' }, stages: true, focus: true })),
    center: `${mapTools({ single: NEW_ROUTE })}${mapView2({ routes: true, routesOff: OTHERS })}`,
    right: `${phead('Маршруты › Монитор WUXGA', NEW_ROUTE.title)}
${ff('Название', inp(NEW_ROUTE.title, { label: 'Название' }))}
${ff('Оценка', inp(NEW_ROUTE.rating, { label: 'Оценка', w: 'var(--wf-size-100)' }))}
<h3 class="ou-text ou-text--heading-s">Сцены маршрута</h3>
<div class="ou-list">${PATH.map(([sc, m]) => `<div class="tb-simed-routescene"${sc === 'Карточка документа' ? ` onclick="showState(null,'scene-ms-place')" role="button" tabindex="0"` : ''}><span class="tb-simed-layer__swatch" style="background:${NEW_ROUTE.color}"></span>${txt(sc, 'body-s')}${grow}${txt(m, 'caption tone-muted')}${sc === 'Карточка документа' ? ic('chevron-right', 14) : ''}</div>`).join('')}</div>
${txt('Каждый переход — веха на действии, которое его делает. Вехи внутри сцены — поля, кнопки без перехода — ставят на её втором уровне: двойной клик по сцене на карте или клик по строке.', 'caption tone-muted')}
${txt('Ошибок нет', 'body-s tone-muted')}`,
  }));
  NEW_ROUTE.scenes = [];
  NEW_ROUTE.marks = 0;
  // The second level with the route selected in the tree: a click on a zone or a field puts a flag of the route colour.
  const save = S.form.zones.find((z) => z.id === 'form-save');
  const hover = `<div class="tb-simed-mshover" style="${box(save.x, save.y, save.w, save.h)};--rc:${NEW_ROUTE.color}" aria-hidden="true"></div><span class="tb-simed-msflag is-ghost" style="${box(456, 72, 32, 32)};--rc:${NEW_ROUTE.color}" title="Клик — веха «Сохранить» · правый клик — меню зоны" oncontextmenu="showState(null,'scene-ms-trap');return false">${ic('flag', 14)}</span>`;
  add('scene-ms-place', 'Р3', 'карта: поставить веху', state({
    id: 'scene-ms-place', head: r2head({ mode: 'map', sub: R4SUB }), left: left(tree({ sel: { kind: 'route', id: 'new' }, stages: true, focus: true })),
    center: sceneMsCenter(`${newLayer('place')}${hover}`),
    right: newScenePanel([msRow('flag', 'Корреспондент', 'ввод в поле'), msRow('flag', 'рег. номер', 'ввод в поле')], 'Вехи ставятся маршруту, выделенному в дереве. Стрелок нет — вехи засчитываются в любом порядке.'),
  }));
  // A route trap is put by the context menu of the object (owner, 2026-12-12): a click stays a milestone, a right click
  // offers the milestone or «Провал маршрута…», which puts the fail icon and opens its conditions. A field has no such
  // item: a trap stands on an action, a field only takes part in its condition.
  const trapMenu = `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Зона «Сохранить»" style="position:absolute;left:${((save.x + save.w) / 1920) * 100}%;top:${((save.y + save.h) / 1200) * 100}%;z-index:6;min-width:var(--wf-size-240)"><div class="ou-menu__head"><div class="ou-menu__head-text"><div class="ou-menu__head-title">Сохранить</div><div class="ou-menu__head-meta">зона · маршрут «${NEW_ROUTE.title}»</div></div></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico" style="color:${NEW_ROUTE.color}">${ic('flag', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Поставить веху</span></span><span class="ou-menu__item-meta">клик</span></button><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'scene-ms-fail')"><span class="ou-menu__item-ico" style="color:${NEW_ROUTE.color}">${ic('circle-x', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Провал маршрута…</span></span></button></div>`;
  const trapHover = `<div class="tb-simed-mshover" style="${box(save.x, save.y, save.w, save.h)};--rc:${NEW_ROUTE.color}" aria-hidden="true"></div>`;
  add('scene-ms-trap', 'Р3', 'карта: поставить провал', state({
    id: 'scene-ms-trap', head: r2head({ mode: 'map', sub: R4SUB }), left: left(tree({ sel: { kind: 'route', id: 'new' }, stages: true, focus: true })),
    center: sceneMsCenter(`${newLayer('place')}${trapHover}${trapMenu}`, `Меню зоны «Сохранить» · «Провал маршрута…» — действие, которое в маршруте «${NEW_ROUTE.title}» ведёт к провалу · Esc — закрыть меню`),
    right: newScenePanel([msRow('flag', 'Корреспондент', 'ввод в поле'), msRow('flag', 'рег. номер', 'ввод в поле')], 'Клик по зоне ставит веху. Правый клик или Shift+F10 открывает меню зоны: веха или провал маршрута с условием.'),
  }));
  // An arrow is pulled from a milestone; dropped on another milestone it makes that one obligatory next.
  add('scene-ms-draw', 'Р3', 'карта: протянуть стрелку вех', state({
    id: 'scene-ms-draw', head: r2head({ mode: 'map', sub: R4SUB }), left: left(tree({ sel: { kind: 'route', id: 'new' }, stages: true, focus: true })),
    center: sceneMsCenter(newLayer('draw', { drag: ['num', 'save'], sel: 'new:save' }), 'Отпустите на вехе — она станет обязательной следующей после «рег. номер» · на кружке выхода — после этой вехи сцена заканчивается · Esc — отмена'),
    right: newScenePanel([msRow('flag', 'Корреспондент', 'ввод в поле'), msRow('flag', 'рег. номер', 'ввод в поле'), msRow('flag', 'Сохранить', 'клик')], 'Стрелка задаёт обязательную следующую веху; из вехи без стрелок следующей может быть любая.'),
  }));
  // A click on the entry circle makes entering the scene a milestone: the route must pass this scene.
  add('scene-ms-enter', 'Р3', 'карта: веха входа на сцену', state({
    id: 'scene-ms-enter', head: r2head({ mode: 'map', sub: R4SUB }), left: left(tree({ sel: { kind: 'route', id: 'new' }, stages: true, focus: true })),
    center: sceneMsCenter(newLayer('enter', { sel: 'new:in#2', links: [['corr-btn', 'in#2']] }), MS_STATUS, `<span class="tb-simed-maplegend__item"><span class="tb-simed-msnode-sample">${ic('flag', 10)}</span>веха «вход на сцену»</span>`),
    right: `${phead(`Маршрут «${NEW_ROUTE.title}» › Веха`, 'Вход на сцену «Карточка документа»')}
${ff('Засчитана', txt('Когда участник попал на сцену', 'body-s'))}
${ff('После', txt('Веха «…» корреспондента — стрелка: возврат из справочника', 'body-s'))}
${ff('Что дальше', txt('Любая веха: стрелок из этой вехи нет', 'body-s'))}
${txt('У маршрута две вехи на входе в эту сцену. Каждая засчитывается один раз: первый вход засчитывает первую, вход после «…» — эту; следующие входы — обычные шаги', 'caption tone-muted')}
${btn('Убрать веху', { v: 'ghost', s: 's', icon: 'trash-2' })}`,
  }));
});

// «Маршруты» of a device that has none yet (step 2 of the 10.x gaps plan, 2026-12-12): the map without lines, the panel
// explains what a route is and offers the first one.
{
  const keep = ROUTES.splice(0);
  try {
    add('routes-empty', 'Р2', 'маршруты: пусто', state({
      id: 'routes-empty', head: r2head({ mode: 'map', sub: R2SUB.replace('3 маршрута', 'маршрутов нет') }), left: left(tree({ sel: { kind: 'routes' }, stages: true, focus: true })),
      center: `${mapTools()}${mapView2()}`,
      right: `${phead('Сценарий', 'Маршруты')}
<div class="ou-empty ou-empty--inline"><div class="ou-empty__art">${ic('route', 24)}</div><div class="ou-empty__content"><h3 class="ou-empty__title">Маршрутов пока нет</h3><p class="ou-empty__desc">Маршрут — путь к цели, который вы считаете правильным: переходы между сценами и вехи внутри них. Самый дешёвый маршрут — лучший путь до цели, с ним сравнивают прогон участника. Маршруты у каждого устройства свои.</p></div><div class="ou-empty__actions">${btn('Новый маршрут', { v: 'primary', s: 's', icon: 'plus', go: 'route-new' })}</div></div>`,
    }));
  } finally {
    ROUTES.push(...keep);
  }
}

/**
 * Adds a click (or a double click) to the first element of a state that starts with the needle.
 * @param {string} id state
 * @param {string} needle start of the element, up to and including the class attribute
 * @param {string} go target state
 * @param {string} [attr] onclick or ondblclick
 */
const wire = (id, needle, go, attr = 'onclick') => {
  const st = STATES.find((x) => x.id === id);
  const at = st.html.indexOf(needle);
  if (at < 0) throw new Error(`wire: ${id}: ${needle}`);
  st.html = `${st.html.slice(0, at + needle.length)} ${attr}="showState(null,'${go}')"${st.html.slice(at + needle.length)}`;
};
// «+» of the selected «Маршруты» row → a new route; a double click on «Карточка документа» → its milestones; the hovered
// «Сохранить» → the milestone is there and an arrow is pulled from «рег. номер»; the entry circle → entry milestone.
wire('routes', '<button type="button" class="ou-iconbtn ou-iconbtn--ghost ou-iconbtn--xs" aria-label="Добавить"', 'route-new');
/**
 * Adds a click (or a double click) to the map card of a scene.
 * @param {string} id state
 * @param {string} title scene title on the card
 * @param {string} go target state
 * @param {string} [attr] onclick or ondblclick
 */
const wireCard = (id, title, go, attr = 'onclick') => {
  // The card is not the first card of the map: insert the handler into that very card.
  const st = STATES.find((x) => x.id === id);
  const t = st.html.indexOf(`<div class="tb-simed-card__title">${title}</div>`);
  const open = '<div class="ou-card ou-card--outlined tb-simed-node tb-simed-card"';
  const c = st.html.lastIndexOf(open, t);
  if (t < 0 || c < 0) throw new Error(`wireCard: ${id}: ${title}`);
  st.html = `${st.html.slice(0, c + open.length)} ${attr}="showState(null,'${go}')"${st.html.slice(c + open.length)}`;
};
wireCard('route-new', 'Карточка документа', 'scene-ms-place', 'ondblclick');
wireCard('route-first-path', 'Карточка документа', 'scene-ms-place', 'ondblclick');
// The empty «Маршрут 4» starts from an arrow pulled out of the start card: in the sketch a click on «Рабочий стол».
wireCard('route-new', 'Рабочий стол', 'route-first-link');
wire('routes-empty', '<button type="button" class="ou-iconbtn ou-iconbtn--ghost ou-iconbtn--xs" aria-label="Добавить"', 'route-new');
// The second level of the map on «Входящие» (decision 58): the screenshot has no open menu, so a marker on an item of
// the menu bar expands its level on the canvas, as the player would; a click on an item of the open level is a milestone.
{
  const route = ROUTES.find((r) => r.id === 'file');
  const keep = [MS.file, LINKS.file];
  MS.file = [['in', -120, 700], ['item', 340, 176], ['out', 1976, 700]];
  LINKS.file = [['in', 'item'], ['item', 'out']];
  const layer = msLayer({ off: ['create', 'keys'], sel: 'file:item', scene: 'list' });
  // Folded, the milestone of «Создать входящий» gathers at the visible ancestor «Файл», signed with its path; the arrows
  // go to that flag.
  MS.file = [['in', -120, 700], ['item', 83, 140], ['out', 1976, 700]];
  const foldedLayer = msLayer({ off: ['create', 'keys'], scene: 'list' });
  [MS.file, LINKS.file] = keep;
  const foldedPath = `<span class="tb-simed-mscond" style="left:${(24 / 1920) * 100}%;top:${(184 / 1200) * 100}%;--rc:${route.color}">Файл › Создать входящий</span>`;
  const path = `<span class="tb-simed-mscond" style="left:${(452 / 1920) * 100}%;top:${(148 / 1200) * 100}%;--rc:${route.color}">Файл › Создать входящий</span>`;
  // The object with a context menu carries its own marker (decision 60).
  const ctxMarker = `<span style="${box(tbl.x + tbl.w - 56, tbl.y + 8, 48, 48)};position:absolute;display:flex;z-index:5">${ibtn('square-menu', 'Раскрыть контекстное меню «Меню строки списка»', { s: 'xs' })}</span>`;
  const lr = layersRow(['create', 'keys'], 'Входящие');
  const at = lr.lastIndexOf('</div>');
  const legend = `<span class="tb-simed-maplegend__item">${ic('chevron-down', 12)}раскрыть меню на холсте</span>`;
  add('scene-ms-menu', 'Р3', 'карта: веха на пункте меню', state({
    id: 'scene-ms-menu', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'file' }, stages: true, focus: true })),
    center: `${lr.slice(0, at)}${legend}${lr.slice(at)}${sceneCenter('list', { zoneList: LIST_ZONES, faded: LIST_FADED, extra: `${frames('bar', { quiet: true })}${levelPicture()}${frames('drop', { quiet: true })}${expanders(0, 'scene-ms-menu-folded')}${ctxMarker}${path}${layer}` }, { status: 'Вехи маршрута «Меню „Файл“»: клик по пункту раскрытого меню — веха · маркер у пункта строки меню раскрывает уровень, веха при этом не ставится · Esc — готово' })}`,
    right: `${phead('Маршрут «Меню „Файл“» › Веха', 'Пункт «Файл › Создать входящий»')}
${ff('Засчитана, если', txt('Пункт задействован: клик, Enter или клавиша доступа', 'body-s'))}
${ff('Пункт меню', sel('Меню › Файл › Создать входящий', ['Меню › Файл › Создать входящий', 'Меню › Файл › Создать исходящий', 'Меню › Файл › Импорт', 'Меню › Файл › Печать списка', 'Меню строки списка › Открыть'], { label: 'Пункт меню' }), { desc: 'Веху-пункт можно выбрать и без холста — списком пунктов описаний' })}
${ff('Сцена', sel('Любая, где стоит меню', ['Любая, где стоит меню', 'Входящие'], { label: 'Сцена' }))}
${ff('Что дальше', txt('Выход из сцены: после этой вехи сцена заканчивается', 'body-s'))}
${txt('Когда меню свёрнуто, флажки вех его пунктов собираются у пункта строки меню с подписью пути; выделение вехи раскрывает меню до её пункта', 'caption tone-muted')}
${btn('Убрать веху', { v: 'ghost', s: 's', icon: 'trash-2' })}`,
  }));
  // The same scene with the menu folded: nothing is selected (a selected milestone would expand its menu); the panel is
  // the route's milestones on this scene.
  add('scene-ms-menu-folded', 'Р3', 'карта: вехи свёрнутого меню', state({
    id: 'scene-ms-menu-folded', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'file' }, stages: true, focus: true })),
    center: `${lr.slice(0, at)}${legend}${lr.slice(at)}${sceneCenter('list', { zoneList: LIST_ZONES, faded: LIST_FADED, extra: `${frames('bar', { quiet: true })}${expanders(-1, 'scene-ms-menu')}${ctxMarker}${foldedPath}${foldedLayer}` }, { status: 'Вехи маршрута «Меню „Файл“»: вехи свёрнутого меню собраны у «Файл» · клик по флажку выделяет веху и раскрывает меню до её пункта · Esc — готово' })}`,
    right: `${phead('Маршрут «Меню „Файл“»', 'Входящие')}
<h3 class="ou-text ou-text--heading-s">Вехи в сцене</h3>
<div class="ou-stack ou-stack--gap-0"><div class="tb-simed-routescene" onclick="showState(null,'scene-ms-menu')" role="button" tabindex="0"><span class="tb-simed-routescene__ico" style="color:${route.color}">${ic('flag', 14)}</span>${txt('Файл › Создать входящий', 'body-s')}${grow}${txt('пункт меню', 'caption tone-muted')}${ic('chevron-right', 14)}</div></div>
${txt('Меню свёрнуто: флажки вех его пунктов стоят у пункта строки меню с подписью пути, стрелки идут к этому флажку. Маркер над «Файл» раскрывает меню на холсте', 'caption tone-muted')}`,
  }));
}
wire('scene-ms-place', '<span class="tb-simed-msflag is-ghost"', 'scene-ms-draw');
wire('scene-ms-draw', '<span class="tb-simed-msnode"', 'scene-ms-enter');


/* Р4 */
const tiles = Object.values(MEDIA).map((m) => {
  const used = Object.values(S).filter((s) => s.elements.some((e) => e.media === m.id)).length;
  return `<div class="ou-file"${m.id === 'list' ? ' aria-current="true"' : ''}><div class="ou-file__thumb ou-file__thumb--img"><img class="tb-simed-thumb" src="${IMG(m.id)}" alt="" /></div><div class="ou-file__main"><div class="ou-file__name">${m.file.replace('media/', '')}</div><div class="ou-file__meta">${m.w} × ${m.h} · сцен ${used}</div></div></div>`;
}).join('');
const libLeftLinked = left(tree({ sel: { scene: 'list', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ folder: 'screens', banner: `<div class="ou-banner ou-banner--info ou-banner--sm"><span class="ou-banner__ico">${ic('folder-sync', 16)}</span><div class="ou-banner__body"><div class="ou-banner__title">Связана с папкой «Регистрация письма»</div><div class="ou-banner__desc">13 файлов</div></div><div class="ou-banner__actions">${btn('Завершить', { v: 'ghost', s: 's', go: 'library' })}</div></div>` }) });
const libLeft = left(tree({ sel: { scene: 'list', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ folder: 'screens', sel: 'list' }) });
// The images part expanded beside the tree, and an image dragged from it onto the canvas.
add('images-open', 'Р1', 'изображения: развёрнуты', state({
  id: 'images-open', left: left(tree({ sel: { scene: 'form', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ open: ['screens', 'dialogs'] }) }),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
}));
const cd = MEDIA['file-menu'];
const dropGhost = `<div class="tb-simed-dropghost" style="${box(640, 320, cd.w, cd.h)}"><img src="${IMG('file-menu')}" alt="" /><span class="tb-simed-zone__tag">${tag('Новый элемент: Меню «Файл»', 'accent')}</span></div>`;
add('images-drag', 'Р1', 'изображения: перетаскивание на холст', state({
  id: 'images-drag', left: left(tree({ sel: { scene: 'form', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ open: ['dialogs'], sel: 'file-menu' }) }),
  center: sceneCenter('form', { fields: true, extra: dropGhost }, { fields: true, status: 'Отпустите — изображение станет элементом сцены «Карточка документа» в точке отпускания' }), right: scenePanel('form'),
}));
const LIST_KB = Math.round(fs.statSync(path.join(ROOT, 'docs/specs/sim-scenario/example/media/list.png')).size / 1024);
add('library', 'Р1', 'галерея', state({
  id: 'library', head: r2head({ mode: 'gallery' }), left: libLeft,
  center: galleryTiles('screens', 'list'),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
}));
// Uploading belongs to the library (owner, 2026-10-18): the files become tiles of the open folder and rows of the
// images part; refused ones are only listed in the upload report (decision 50), so the selected image stays.
const UPLOADS = [{ name: 'reestr.png', kb: '214 КБ', pct: 64 }, { name: 'journal.png', kb: '3,4 МБ → 1,7 МБ, сжат без потери качества', pct: 40 }, { name: 'report.png', kb: '160 КБ', pct: 12 }, { name: 'archive-full.png', kb: '2,6 МБ', err: 'Тяжелее 2 МБ и после сжатия без потери качества' }, { name: 'wide-report.png', kb: '820 КБ', err: 'Шире 3840 px' }];
add('upload', 'Р1', 'галерея: загрузка', state({
  id: 'upload', head: r2head({ mode: 'gallery' }),
  left: left(tree({ sel: { scene: 'list', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ folder: 'screens', sel: 'list', uploads: UPLOADS }) }),
  center: galleryTiles('screens', 'list', { uploads: UPLOADS }),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
}));
add('upload-drop', 'Р1', 'галерея: файлы над папкой', state({
  id: 'upload-drop', head: r2head({ mode: 'gallery' }), left: libLeft,
  center: galleryTiles('screens', null, { drop: true }),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
}));
add('library-view', 'Р1', 'галерея: размер превью', state({
  id: 'library-view', head: r2head({ mode: 'gallery' }), left: libLeft,
  center: galleryTiles('screens', 'list', { viewMenu: true }),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
}));
// A nested folder: three crumbs, small icons — rows with a thumbnail.
const DIR_KB = Math.round(fs.statSync(path.join(ROOT, 'docs/specs/sim-scenario/example', MEDIA['dir-dialog'].file)).size / 1024);
add('library-small', 'Р1', 'галерея: вложенная папка, мелкие значки', state({
  id: 'library-small', head: r2head({ mode: 'gallery' }),
  left: left(tree({ sel: { scene: 'list', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ folder: 'dir', sel: 'dir-dialog', open: ['dialogs', 'dir'] }) }),
  center: galleryTiles('dir', 'dir-dialog', { view: 's' }),
  right: galleryImagePanel('dir-dialog', 'Справочник', DIR_KB),
}));
add('library-menu', 'Р1', 'галерея: меню изображения', state({
  id: 'library-menu', head: r2head({ mode: 'gallery' }), left: libLeft,
  center: galleryTiles('screens', 'list'),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
  overlay: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Действия с изображением" style="position:fixed;left:calc(var(--wf-size-760) + var(--ou-space-6));top:calc(var(--wf-nav-offset) + var(--wf-size-300));z-index:50"><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('maximize', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Просмотр</span></span><span class="ou-menu__item-meta">Пробел</span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('pencil', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Переименовать</span></span><span class="ou-menu__item-meta">F2</span></button><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'library-move')"><span class="ou-menu__item-ico">${ic('folder-input', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Переместить в папку…</span></span><span class="ou-menu__item-meta"></span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('crop', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Вырезать фрагмент…</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('replace', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Заменить файл…</span></span><span class="ou-menu__item-meta"></span></button><button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('copy', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Копировать</span></span><span class="ou-menu__item-meta">Ctrl+C</span></button><div class="ou-menu__divider" role="separator"></div><button type="button" class="ou-menu__item" role="menuitem" disabled><span class="ou-menu__item-ico">${ic('trash-2', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Удалить</span></span><span class="ou-menu__item-meta">Delete</span></button></div>`,
}));
add('library-preview', 'Р1', 'галерея: просмотр', state({
  id: 'library-preview', head: r2head({ mode: 'gallery' }), left: libLeft,
  center: galleryTiles('screens', 'list'),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
  overlay: galleryPreview('list', 3, 6),
}));
/**
 * Settings column of the fragment dialog: name, cut shape, frame, transparent colour and the result preview.
 * @param {object} o
 * @param {string} o.name
 * @param {number[]} o.rect frame x, y, w, h; of a polygon — the box around its vertices
 * @param {number} [o.shape] 0 rectangle, 1 ellipse, 2 polygon
 * @param {string} [o.key] transparent colour; absent — none picked yet
 * @param {string} o.size caption under the preview
 * @param {string} [o.preview] preview markup (checkerboard)
 * @param {string} [o.note] a line under the size: what the cut is compared with, or a warning
 * @returns {string}
 */
function fragSide(o) {
  const key = o.key
    ? `${row(`<button class="ou-color-trigger" type="button" aria-label="Прозрачный цвет"><span class="ou-color-trigger__swatch" style="--swatch: ${o.key};"></span><span class="ou-color-trigger__value">${o.key}</span></button>${ibtn('pipette', 'Взять цвет пипеткой')}${grow}${ibtn('x', 'Убрать прозрачный цвет')}`)}
<div class="ou-slider ou-slider--h" aria-label="Допуск">
  <div class="ou-slider__header"><span class="ou-slider__lbl">Допуск</span><span class="ou-slider__val"><strong>12</strong></span></div>
  <div class="ou-slider__rail"><div class="ou-slider__fill" style="left:0%;right:76%"></div><div role="slider" tabindex="0" class="ou-slider__thumb" style="left:24%" aria-valuemin="0" aria-valuemax="50" aria-valuenow="12" aria-label="Допуск"></div></div>
</div>${sw('Только фон, соединённый с краем', true)}`
    : btn('Взять цвет пипеткой', { v: 'ghost', s: 's', icon: 'pipette' });
  return col(`${ff2('Имя', inp(o.name, { s: 'm', label: 'Имя' }))}${ff2('Форма', seg([{ icon: 'square', aria: 'Прямоугольник' }, { icon: 'circle', aria: 'Эллипс' }, { icon: 'pentagon', aria: 'Многоугольник' }], o.shape ?? 0, { label: 'Форма', iconOnly: true }))}${ff2('Рамка', `<div class="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">${['X', 'Y', 'Ш', 'В'].map((a, i) => inp(String(o.rect[i]), { affix: a, label: a })).join('')}</div>`)}${ff2('Прозрачный цвет', col(key, 2))}${ff2('Результат', o.preview ?? txt('Появится, когда фигура замкнута', 'body-s tone-muted'))}${col(`${txt(o.size, 'body-s tone-muted')}${o.note ?? ''}`, 1)}`, 4);
}

/** The eight markers of a cut frame. */
const CROP_HANDLES = ['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'].map((h) => `<span class="tb-simed-crop__h tb-simed-crop__h--${h}"></span>`).join('');

/**
 * Position of a rectangle of the source inside the visible part of the source.
 * @param {number[]} v visible part x, y, w, h in source pixels (16 : 10, as the view)
 * @returns {(x: number, y: number, w: number, h: number) => string}
 */
const inView = (v) => (x, y, w, h) => `left:${((x - v[0]) / v[2]) * 100}%;top:${((y - v[1]) / v[3]) * 100}%;width:${(w / v[2]) * 100}%;height:${(h / v[3]) * 100}%`;

/**
 * The zoom of the dialog, as on the canvas (decision Э9-4): «−», the value with its presets, «+» and «Вписать».
 * @param {string} value the scale, a percent; the fitted scale is a percent too, as on the canvas
 * @returns {string}
 */
function fragZoom(value) {
  return row(`${ibtn('minus', 'Уменьшить (Ctrl + −)')}<span style="display:inline-flex;--ou-select-min-width:var(--wf-size-100)">${sel(value, ['Вписать в окно', '50 %', '100 %', '200 %', '400 %', '800 %'], { label: 'Масштаб' })}</span>${ibtn('plus', 'Увеличить (Ctrl + +)')}${ibtn('maximize', 'Вписать в окно (Ctrl + 0)')}`, 'ou-stack--gap-1');
}

/**
 * The source of the dialog with its cut frame and the zoom under it.
 * @param {object} o
 * @param {Array<[string, number, number, number, number]>} o.layers images of the source: id, x, y, w, h
 * @param {number[]} o.view the visible part of the source, x, y, w, h (16 : 10)
 * @param {string} o.zoom the scale shown
 * @param {number[]} [o.rect] a rectangle or ellipse frame
 * @param {boolean} [o.ellipse] the frame is an ellipse: its box is drawn dashed around it
 * @param {string} [o.extra] more markup over the source (a polygon being drawn)
 * @param {string} [o.hint] a line under the zoom
 * @returns {string}
 */
function fragView(o) {
  const at = inView(o.view);
  const imgs = o.layers.map(([id, x, y, w, h]) => `<img class="tb-simed-el" src="${IMG(id)}" alt="" style="${at(x, y, w, h)}" />`).join('');
  const frame = o.rect
    ? o.ellipse
      ? `<div class="tb-simed-crop tb-simed-crop--ppt tb-simed-crop--ellipse" style="${at(...o.rect)}"></div><div class="tb-simed-crop__bounds" style="${at(...o.rect)}">${HANDLES}</div>`
      : `<div class="tb-simed-crop tb-simed-crop--ppt" style="${at(...o.rect)}">${CROP_HANDLES}</div>`
    : '';
  return col(`<div class="tb-simed-canvas">${imgs}${frame}${o.extra ?? ''}</div>${row(`${fragZoom(o.zoom)}${grow}${o.hint ? txt(o.hint, 'caption tone-muted') : ''}`, 'ou-stack--gap-2')}`, 2);
}

/**
 * The result on a checkerboard: the part of the source under the frame, at the size of the preview.
 * @param {Array<[string, number, number, number, number]>} layers images of the source: id, x, y, w, h
 * @param {number[]} r the frame, x, y, w, h
 * @returns {string}
 */
function fragPreview(layers, r) {
  const at = inView(r);
  return `<div class="tb-simed-cutview" style="aspect-ratio:${r[2]} / ${r[3]}">${layers.map(([id, x, y, w, h]) => `<img class="tb-simed-el" src="${IMG(id)}" alt="" style="${at(x, y, w, h)}" />`).join('')}</div>`;
}

/** The dialog body: the source on the left, the settings on the right. */
const fragBody = (view, side) => `<div class="ou-lgrid ou-lgrid--gap-6" style="grid-template-columns:minmax(0,1fr) var(--wf-size-240);align-items:start">${view}
${side}</div>`;

// From the gallery (owner, 2026-12-22): the source is the image selected in the gallery — «Справочник корреспондентов»
// in its folder, as in `library-small`; the new image lands in the same folder and is selected there.
const DIR_LAYERS = [['dir-dialog', 0, 0, 1920, 1200]];
const DIR_CUT = [480, 168, 960, 888];
add('fragment', 'Р4', 'вырезка фрагмента', state({
  id: 'fragment', head: r2head({ mode: 'gallery' }),
  left: left(tree({ sel: { scene: 'list', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ folder: 'dir', sel: 'dir-dialog', open: ['dialogs', 'dir'] }) }),
  center: galleryTiles('dir', 'dir-dialog', { view: 's' }),
  right: galleryImagePanel('dir-dialog', 'Справочник', DIR_KB),
  overlay: dialog({
    size: 'xl', title: 'Вырезать фрагмент', desc: 'Источник: «Справочник корреспондентов» · 1920 × 1200 · новое изображение в папке «Справочник»',
    body: fragBody(fragView({ layers: DIR_LAYERS, view: [0, 0, 1920, 1200], zoom: '36 %', rect: DIR_CUT }),
      fragSide({ name: 'Окно справочника', rect: DIR_CUT, size: 'PNG · 960 × 888 · около 96 КБ', preview: fragPreview(DIR_LAYERS, DIR_CUT) })),
    foot: `${btn('Отмена', { go: 'library-small' })}${btn('Создать изображение', { v: 'primary', icon: 'crop' })}`,
  }),
}));
// At a slot (owner, 2026-12-22): the element «menu» holds the full screenshot with the open menu «Файл»; the cut takes
// its place, and the element moves by the frame offset and takes its size, so the menu stays where it was on the scene.
// The source is shown at 100 % around the menu (problem 1 of 12.14): fitted, a 400 px menu is too small to set by pixel.
const MENU_LAYERS = [['list', 0, 0, 1920, 1200], ['file-menu', 19, 132, 402, 276]];
const MENU_VIEW = [0, 40, 704, 440];
const MENU_CUT = [19, 132, 403, 276];
const menuSlot = elementPanel('list-menu', 'menu', { media: { src: IMG('list'), name: 'Входящие с меню «Файл»', w: 1920, h: 1200 }, rect: [0, 0, 1920, 1200] });
add('fragment-menu', 'Р4', 'вырезка: у слота, раскрытое меню', state({
  id: 'fragment-menu', left: left(tree({ sel: { scene: 'list-menu', kind: 'el', id: 'menu' } })),
  center: sceneCenter('list-menu', { faded: new Set(S['list-menu'].zones.map((z) => z.id)) }),
  right: menuSlot,
  overlay: dialog({
    size: 'xl', title: 'Вырезать фрагмент', desc: 'Источник: «Входящие с меню „Файл“» · 1920 × 1200 · изображение элемента «menu»',
    body: fragBody(fragView({ layers: MENU_LAYERS, view: MENU_VIEW, zoom: '100 %', rect: MENU_CUT }),
      fragSide({
        name: 'Меню «Файл»', rect: MENU_CUT, size: 'PNG · 403 × 276 · около 18 КБ', preview: fragPreview(MENU_LAYERS, MENU_CUT),
        note: txt('Встанет в элемент «menu»: элемент сдвинется на 19, 132 и примет размер 403 × 276 — меню останется на месте', 'caption tone-muted'),
      })),
    foot: `${btn('Отмена', { go: 'element' })}${btn('Создать изображение', { v: 'primary', icon: 'crop' })}`,
  }),
}));
// A polygon (decision 42, owner 2026-12-22): the open menu together with its highlighted item «Файл» of the menu bar —
// an L-shaped figure no rectangle cuts without a corner of the table. Drawn as a polygon zone is (decision 79): five
// vertices are set, the sixth is the pointer; a click on the first vertex, a double click or Enter closes the figure.
const POLY_CUT = [[19, 72], [115, 72], [115, 132], [421, 132], [421, 408]];
const POLY_CUT_PTR = [19, 408];
const polyAt = (x, y) => `left:${((x - MENU_VIEW[0]) / MENU_VIEW[2]) * 100}%;top:${((y - MENU_VIEW[1]) / MENU_VIEW[3]) * 100}%`;
const polyPts = (pts) => pts.map(([x, y]) => `${x - MENU_VIEW[0]},${y - MENU_VIEW[1]}`).join(' ');
const polyDraft = `<svg class="tb-simed-overlay" viewBox="0 0 ${MENU_VIEW[2]} ${MENU_VIEW[3]}" preserveAspectRatio="none" aria-hidden="true"><polygon class="tb-simed-poly tb-simed-poly--open" points="${polyPts([...POLY_CUT, POLY_CUT_PTR])}"/><polyline class="tb-simed-line tb-simed-line--set" points="${polyPts(POLY_CUT)}"/><polyline class="tb-simed-line tb-simed-line--draft" points="${polyPts([POLY_CUT[4], POLY_CUT_PTR])}"/></svg>${POLY_CUT.map(([x, y], i) => `<span class="tb-simed-handle"${i === 0 ? ' title="Замкнуть фигуру"' : ''} style="${polyAt(x, y)}"></span>`).join('')}`;
add('fragment-polygon', 'Р4', 'вырезка: многоугольник', state({
  id: 'fragment-polygon', left: left(tree({ sel: { scene: 'list-menu', kind: 'el', id: 'menu' } })),
  center: sceneCenter('list-menu', { faded: new Set(S['list-menu'].zones.map((z) => z.id)) }),
  right: menuSlot,
  overlay: dialog({
    size: 'xl', title: 'Вырезать фрагмент', desc: 'Источник: «Входящие с меню „Файл“» · 1920 × 1200 · изображение элемента «menu»',
    body: fragBody(fragView({ layers: MENU_LAYERS, view: MENU_VIEW, zoom: '100 %', extra: polyDraft, hint: 'Вершин 5 · замкнуть: клик по первой вершине, двойной клик или Enter · Esc — отменить фигуру' }),
      fragSide({ name: 'Меню «Файл» с пунктом', rect: [19, 72, 402, 336], shape: 2, size: 'PNG · 402 × 336' })),
    foot: `${btn('Отмена', { go: 'element' })}${btn('Создать изображение', { v: 'primary', icon: 'crop', dis: true })}`,
  }),
}));
// The mark of a choice field cut from the scene's own screenshot (owner, 2026-10-18): an ellipse around the checked
// radio button, white around it made transparent. A 28 px mark is cut at a magnified view; the frame opens on the mark
// frame of the option selected in the drawer, so the image is not scaled (owner, 2026-12-22).
const ZR = [396, 784, 192, 120];
const zb = inView(ZR);
const MARK = [422, 800, 28, 28];
/**
 * The magnified view of the mark: the options drawn by the sketch, the ellipse frame and the zoom.
 * @param {number[]} r the ellipse frame
 * @returns {string}
 */
const zoomView = (r) => col(`<div class="tb-simed-canvas tb-simed-zoomview">
<span class="tb-simed-zoomview__radio is-on" style="${zb(...MARK)}"></span><span class="tb-simed-zoomview__opt" style="${zb(466, 800, 122, 28)}">Почта</span>
<span class="tb-simed-zoomview__radio" style="${zb(422, 848, 28, 28)}"></span><span class="tb-simed-zoomview__opt" style="${zb(466, 848, 122, 28)}">Электронно</span>
<div class="tb-simed-crop tb-simed-crop--ppt tb-simed-crop--ellipse" style="${zb(...r)}"></div>
<div class="tb-simed-crop__bounds" style="${zb(...r)}">${HANDLES}</div>
</div>${fragZoom('600 %')}`, 2);
const markPreview = `<div class="ou-stack ou-stack--row ou-stack--gap-3" style="align-items:center"><span class="tb-simed-checker"><span class="tb-simed-zoomview__radio is-on is-cut"></span></span>${txt('на прозрачном фоне', 'caption tone-muted')}</div>`;
const markDialog = (r, note) => dialog({
  size: 'xl', title: 'Вырезать фрагмент', desc: 'Источник: «Карточка документа» · 1920 × 1200 · изображение отмеченного для поля «Способ доставки»',
  body: fragBody(zoomView(r), fragSide({ name: 'Способ доставки — отмечено', rect: r, shape: 1, key: '#FFFFFF', size: `PNG · ${r[2]} × ${r[3]} · около 1 КБ`, preview: markPreview, note })),
  foot: `${btn('Отмена', { go: 'field-choice' })}${btn('Создать изображение', { v: 'primary', icon: 'crop' })}`,
});
const markBack = {
  left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'delivery' } })),
  center: sceneCenter('form', { selField: 'delivery', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'delivery'),
};
add('fragment-mark', 'Р4', 'вырезка: отметка, эллипс', state({
  id: 'fragment-mark', ...markBack,
  overlay: markDialog(MARK, txt('Как рамка отметки варианта «Почта»: 28 × 28', 'caption tone-muted')),
}));
// The frame differs from the mark frame (owner, 2026-12-22): the player fits the image into the mark frame, so the
// dialog warns before the image is made; nothing is blocked.
const MARK_BIG = [418, 796, 36, 36];
add('fragment-mark-size', 'Р4', 'вырезка: отметка не по рамке', state({
  id: 'fragment-mark-size', ...markBack,
  overlay: markDialog(MARK_BIG, `<div class="ou-banner ou-banner--warning ou-banner--sm" role="status"><span class="ou-banner__ico">${ic('triangle-alert', 16)}</span><div class="ou-banner__body"><div class="ou-banner__desc">Рамка отметки 28 × 28: изображение будет сжато</div></div></div>`),
}));
/**
 * Form field shorthand for dialog bodies.
 * @param {string} l
 * @param {string} c
 * @returns {string}
 */
function ff2(l, c) { return `<div class="ou-formfield"><span class="ou-formfield__lbl">${l}</span>${c}</div>`; }
add('replace-menu', 'Р1', 'заменить скриншот', state({
  id: 'replace-menu', left: left(tree({ sel: { scene: 'form', kind: 'el', id: 'bg' } })),
  center: sceneCenter('form', { selEl: 'bg', fields: true }, { fields: true }),
  right: elementPanel('form', 'bg', { after: `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Заменить изображение">
<button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'replace-done')"><span class="ou-menu__item-ico">${ic('upload', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Из файла…</span></span></button>
<button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'replace-gallery')"><span class="ou-menu__item-ico">${ic('images', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Из галереи…</span></span></button>
<button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic('clipboard-paste', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Из буфера обмена</span></span><span class="ou-menu__item-meta">Ctrl+V</span></button>
</div>` }),
}));
add('replace-size', 'Р1', 'скриншот другого размера', state({
  id: 'replace-size', left: left(tree({ sel: { scene: 'form', kind: 'el', id: 'bg' } })),
  center: sceneCenter('form', { selEl: 'bg', fields: true }, { fields: true }), right: elementPanel('form', 'bg'),
  overlay: dialog({
    size: 'l', icon: 'triangle-alert', tone: 'warning', title: 'Размер не совпадает со сценой', desc: 'form-2026-10.png — 1920 × 1080, сцена — 1920 × 1200',
    body: `${col(`${seg(['Вписать с полями', 'Растянуть с обрезкой'], 0, { stretch: true, label: 'Как вписать' })}
<div class="tb-simed-canvas"><img class="tb-simed-el" src="${IMG('form')}" alt="" style="${box(0, 60, 1920, 1080)}" /><div class="tb-simed-margin" style="${box(0, 0, 1920, 60)}"></div><div class="tb-simed-margin" style="${box(0, 1140, 1920, 60)}"></div></div>
${txt('Поля: сверху 60 px, снизу 60 px', 'body-s tone-muted')}
<div class="ou-banner ou-banner--warning ou-banner--sm" role="status"><span class="ou-banner__ico">${ic('triangle-alert', 16)}</span><div class="ou-banner__body"><div class="ou-banner__title">Зоны и элементы останутся на месте: проверьте разметку</div></div></div>`, 4)}`,
    foot: `${btn('Отмена', { go: 'scene' })}${btn('Заменить', { v: 'primary', icon: 'replace' })}`,
  }),
}));
add('library-folder', 'Р1', 'галерея связана с папкой', state({
  id: 'library-folder', head: header({ mode: 'gallery' }), left: libLeftLinked,
  center: galleryTiles('screens', 'list'),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
}));
add('paste-recalc', 'Р2', 'вставка: пересчёт', state({
  id: 'paste-recalc', head: r2head({ sub: '2 устройства · 16 сцен · 3 этапа', devices: DEVICES }),
  left: left(tree({ sel: { kind: 'stage-device', id: 'reg:laptop' }, stages: true, focus: true, devices: DEVICES })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: stageDevicePanel(),
  overlay: dialog({
    size: 'm', icon: 'info', tone: 'info', title: 'Пересчитать координаты?',
    desc: 'Вставляется 8 сцен с «Монитор WUXGA» (1920 × 1200) в «Ноутбук» (1366 × 768). Зоны, места полей и элементы можно пересчитать под новый размер.',
    foot: `${btn('Не пересчитывать', { go: 'paste-clear' })}${btn('Пересчитать', { v: 'primary' })}`,
  }),
}));
add('paste-clear', 'Р2', 'вставка: очистить?', state({
  id: 'paste-clear', head: r2head({ sub: '2 устройства · 16 сцен · 3 этапа', devices: DEVICES }),
  left: left(tree({ sel: { kind: 'stage-device', id: 'reg:laptop' }, stages: true, focus: true, devices: DEVICES })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: stageDevicePanel(),
  overlay: dialog({
    size: 'm', icon: 'triangle-alert', tone: 'warning', title: 'Очистить разметку в копиях?',
    desc: 'Координаты не пересчитаны и не совпадут со скриншотами 1366 × 768. В 8 сценах: 42 зоны, 4 места полей, 23 элемента, 9 сочетаний клавиш.',
    foot: `${btn('Оставить как есть')}${btn('Очистить', { v: 'primary' })}`,
  }),
}));
add('scene-mirror', 'Р2', 'новая сцена: у других устройств', state({
  id: 'scene-mirror', head: r2head({ sub: '2 устройства · 17 сцен · 3 этапа', devices: DEVICES }),
  left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true, devices: DEVICES, routesOpen: true, collapsed: ['start', 'save'] })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form', { stage: 'Регистрация' }),
  overlay: dialog({
    size: 'm', icon: 'info', tone: 'info', title: 'Создать такую же сцену у «Ноутбук»?',
    desc: 'Сцена «Карточка · архив» добавлена в этап «Регистрация» устройства «Монитор WUXGA».',
    foot: `${btn('Не создавать')}${btn('Создать', { v: 'primary' })}`,
  }),
}));
// The device to run on is chosen in the select left of «Тестовый прогон»; here its list is opened.
add('run-device', 'Р2', 'прогон: выбор устройства', state({
  id: 'run-device', head: r2head({ sub: '2 устройства · 16 сцен · 3 этапа', devices: DEVICES, devicesOpen: true }),
  left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true, devices: DEVICES })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form', { stage: 'Регистрация' }),
}));

/* ───────────────────────── Notes ───────────────────────── */
const NOTES = [
  ['Ширина панелей', 'Р1', '—', 'Панели сворачиваются переключателями в конце панели инструментов («Панель „Структура“» Ctrl+B, «Панель свойств» Ctrl+Alt+B; кнопка нажата, пока панель видна) и пунктами меню «Вид»; свёрнутая панель исчезает, холст занимает место. Границы левой панели и инспектора перетаскиваются, как боковые панели IDE: инспектор 400–640 px, левая панель 320–560 px; ширина запоминается в браузере. Разделы инспектора — во всю ширину панели, без вкладок.'],
  ['Окно', 'Все', '/author/questions/:id/scenario', 'Слева в шапке — меню редактора: выгрузить и загрузить сценарий (файл .scenario.zip), закрыть; справа в конце шапки — × «Закрыть», как у отладочного плеера PRD-18; закрытие возвращает в ящик вопроса. Полноэкранное, без AuthorLayout, по образцу approved/prd18-debug-player.html. Модель инспектора, как IDE. Каркас wf-simed — леса эскиза; в продукте Stack / Grid и модульный CSS фичи.'],
  ['Меню «Вставка»', 'Р1', '—', 'Между «Вид» и «Сценарий»; «Вставка», а не «Вставить» — «Вставить» уже команда буфера обмена в «Правке». Вставляет в сцену на холсте: «Элемент ▸» (из галереи, из файла), «Зона ▸» (прямоугольник, эллипс, многоугольник — включает инструмент рисования), «Поле ▸» (текст, флажок, выбор, список — включает рисование рамки этого вида, затем выбор поля сценария этого вида или «Новое поле…»), «Сочетание клавиш» (новая строка с включённой записью), «Меню ▸» (строка меню, выпадающее). Новое меню сразу открывается в режиме «Задать кликами»: пункты — зоны в порядке кликов. Те же типы — в меню «+» у сцены в дереве.'],
  ['Конец прогона — реакция', 'Р1, Р2', 'Effect { finish: true, message? } | { fail: true, error?, message? }; в исследовательском { finish: true, finale }; scene.end снят', 'Поля «Конец прогона» у сцены нет. «Завершить прогон» заканчивает прогон, исход решают проверки цели: все прошли — успех, не прошли только некритичные — частичный успех, иначе провал; «Успеха» без проверок нет. «Провал» заканчивает прогон провалом сразу, проверки не смотрятся; название ошибки — в протокол и аналитику. Обе реакции ставятся на любое событие и под условие; реакции, стоящие в ветке перед ними, выполняются (с задержкой), после — нет: проверка предупреждает. Сцена успеха — обычная сцена с «Завершить прогон» на входе; экран провала — сцена с «Провал» на входе. В исследовательском сценарии у «Завершить прогон» — выбор финала и «Целевой финал». В дереве у сцены с концом на входе — значок: circle-stop серый — завершить, ⊗ красный — провал. На карте конец при входе на сцену — значок в правом верхнем углу карточки: ⊗ красный — провал, circle-stop серый — конец по проверкам. Провал по реакции на действие внутри сцены — значок провала вдвое крупнее углового рядом с карточкой и красная стрелка к нему от карточки, подписанная источником и условием («Отмена, если поля заполнены»).'],
  ['Сохранение и публикация', 'Р1', 'черновик, опубликованная версия и автокопия (v2-design 5.1, решение 102)', '«Сохранить» (пиктограмма первой в панели инструментов, «Файл › Сохранить», Ctrl+S) пишет черновик на сервер и работает всегда, в том числе с ошибками проверки: прерваться можно в любой момент. «Опубликовать» (кнопка рядом, «Файл › Опубликовать», Ctrl+Shift+S) делает сохранённый черновик версией, которую получают тесты; доступна, только если черновик сохранён, не опубликован и без ошибок, подсказка говорит почему. Строка состояния: «Сохранено · 14:05 · опубликовано · 14:05», «Сохранено · 14:30 · не опубликовано — участники видят версию от 14:05», «Есть несохранённые изменения»; у сценария, который ни разу не публиковали, — «не опубликовано». Правки сами пишутся в автокопию — страховка между сохранениями от закрытой вкладки и пропавшей связи, «сохранением» она не называется; при следующем входе с непустой автокопией — плашка «восстановить или удалить». «Файл › Вернуть опубликованную версию…» отбрасывает всё после публикации, с подтверждением. Закрытие с несохранённым — «Сохранить изменения в сценарии?»: «Не сохранять» (автокопия удаляется), «Отмена», «Сохранить» (доступна всегда). Неопубликованный черновик закрытие не останавливает. Отмена отдельных правок — история правок окна (Ctrl+Z).'],
  ['Дерево «Структура»', 'Р1, Р2', 'сценарий → этап → устройство → сцена', 'Уровень устройства скрыт при одном устройстве; без этапов сцены сразу под сценарием; добавление этапа переносит всё в «Этап 0» и создаёт «Этап 1». На выделенной строке «+» и «…», то же меню по правому клику; перетаскивание в пределах допустимой вложенности. Кнопка «+» у выделенной строки: детей одного типа — добавляет сразу («Зоны» — включает инструмент «Прямоугольник» на холсте, «Сочетания клавиш» — новая строка с включённой записью, «Маршруты» — новый маршрут, этап — новая сцена); нескольких типов — открывает меню типов, как «Создать ▸» в проводнике: у сцены — элемент (из галереи или файла), зона (прямоугольник, эллипс, многоугольник), поле на сцене, сочетание клавиш, меню (строка меню или выпадающее); у сценария при одном устройстве — сцена и этап; у «Действий» — зона и сочетание клавиш. В меню только то, что можно положить в этот узел. Где добавлять нечего — у листьев, «Порядка обхода», устройства в «Устройствах» — кнопки «+» нет. Перетаскивание: сцена — между сценами и между этапами (целевой этап подсвечивается, линия вставки — куда встанет, у линии призрак — миниатюра сцены над колонкой миниатюр, названия строк он не закрывает); элемент — внутри «Элементов» (порядок слоёв); зона и поле на сцене — внутри своих веток; изображение из части «Изображения» — на сцену (новый элемент) или на строку bg (замена скриншота). В недопустимое место — курсор «запрещено», линии вставки нет; отпускание ничего не меняет.'],
  ['Устройства', 'Р1, Р2', 'variants: preset, type, screen, dpr, scale, порядок', 'Предустановки как в DevTools; пределы масштаба по умолчанию 60–150 % с образцом; порядок в списке — приоритет при равных размерах. Каждое устройство в каждом этапе, пустое — ошибка. Несколько устройств — Р2, планшеты и телефоны — Р5.'],
  ['Копирование и вставка', 'Р1, Р2', 'новые уникальные id', 'Сцены, зоны, места полей. Вставка в устройство другого размера спрашивает про пересчёт, при отказе — про очистку разметки; новая сцена при нескольких устройствах — «создать такую же у …?».'],
  ['Левая панель: сценарий и изображения', 'Р1', '—', 'Две сворачиваемые части, как боковая панель VS Code. Сверху — сценарий: вкладки «Структура» и «Реакции». Снизу — «Изображения»: ресурс, из которого собирают сцены, поэтому видны одновременно с деревом. По умолчанию изображения свёрнуты до заголовка (счётчик, «Загрузить», «Открыть галерею»); развёрнутые — папки деревом, изображение — строка с миниатюрой и числом сцен. Высоту задаёт разделитель над изображениями; раскладка (свёрнуто, высота) запоминается у автора. Свёрнутый сценарий — одна строка: шеврон, «Сценарий», число сцен; вкладок в ней нет, изображения забирают всю высоту, разделителя нет; разворачивается шевроном или кликом по заголовку — на той вкладке, где свернули. Обе части сразу не сворачиваются: свернуть вторую — развернуть первую, как в VS Code; убрать панель целиком — Ctrl+B. Развёрнутый сценарий отдельной строки названия не имеет: заголовок — шеврон и вкладки. Строку изображения перетаскивают: на холст — новый элемент в точке отпускания, на сцену в дереве — новая сцена с этим скриншотом, на строку bg — замена скриншота. Клик по строке показывает свойства изображения справа. Изображения вне папок лежат в корне.'],
  ['Загрузка изображений', 'Р1', 'media[], media[].folder', 'Часть библиотеки, отдельного экрана нет. Файлы бросают на галерею (вся область плиток подсвечивается: «Отпустите — загрузить в „папку“»), на папку в части «Изображения» или выбирают кнопкой «Загрузить» в её заголовке; Ctrl+V вставляет картинку из буфера в открытую папку под именем «Изображение N» (файл «Изображение N.png»). Файлы ложатся в открытую папку: в галерее — плитками с полосой загрузки в начале папки, пока идёт загрузка, в части «Изображения» — строками с процентом. Над плитками сводка: сколько загружается и отклонено, «Отменить загрузку». Ограничения — PNG, JPEG или WebP, до 2 МБ и 3840 px по стороне; отклонённый файл остаётся плиткой и строкой с причиной, пока его не убрать; его свойства справа — причина, «Выбрать другой файл», «Убрать». Загрузка в библиотеку сцен не создаёт: сцену делают перетаскиванием изображения на дерево или «+» у строки сценария, этапа или устройства в дереве — там, где лежат сцены. Исключение — новый сценарий без сцен: скриншоты, брошенные на пустой холст, ложатся в «Все изображения» и сразу становятся сценами по одной на файл.'],
  ['Галерея', 'Р1', 'media[].folder, mediaFolders', 'Входы: третья кнопка переключателя вида на панели инструментов («Сцена», «Карта», «Галерея изображений» — те же три вида, что в меню «Вид»), кнопка «Открыть галерею» в заголовке изображений, меню «Вид» → «Галерея изображений», Alt+3 — галерея открывается на папке, выбранной в изображениях; двойной клик по папке в изображениях — на этой папке. Выход: × над плитками или Esc — возврат к холсту. Над плитками: «Назад» (Alt+←), «На уровень вверх» (Alt+↑), хлебные крошки пути папки (DS Breadcrumbs, клик по крошке — переход в папку), число изображений, размер превью и ×. Размер превью — как «Вид» проводника Windows: огромные, крупные (по умолчанию), обычные значки (без строки размера) и мелкие значки (строки с миниатюрой в колонках); Ctrl + колесо мыши — крупнее или мельче; размер запоминается у автора. Вложенная папка открывается двойным кликом по её плитке. Как файловый менеджер: папки — в части «Изображения» слева («Новая папка», загрузка, связь с папкой в её заголовке), в центре плитки крупных превью папки, справа свойства изображения с полем «Папка». Двойной клик или пробел — окно просмотра: картинка вписана, масштаб, ← → листают папку, Esc закрывает. Перенос в папку — перетаскиванием плитки на папку или полем «Папка». При связи с папкой на диске папки галереи — подпапки.'],
  ['Скриншоты', 'Р1', 'media, element.media', 'Вставка и замена: Ctrl+V и «Правка › Вставить» работают на холсте сцены и в открытой галерее; вставленное изображение параллельно загружается в библиотеку под именем «Изображение N». Замена: Ctrl+V, перетаскивание файла, «Заменить» — из файла, галереи, буфера. Не тот размер — выбор, как вписать, поля видны на предпросмотре. Правка во внешнем редакторе — через связанную папку галереи (отдельной кнопки нет: открыть файл в другой программе браузер не может); File System Access API (Chrome, Edge, Яндекс), в остальных браузерах пункты погашены. Лимиты: 2 МБ, 3840 px; тяжёлый PNG — в WebP без потерь.'],
  ['Холст', 'Р1', 'scene.elements, zones, fields', 'По умолчанию сцена вписана в окно целиком, без искажения пропорций; «−» и «+», выбор масштаба и «Вписать в окно» над холстом, Ctrl + колесо мыши — масштаб, Ctrl+0 — вписать. Цвет зоны — роль: путь — сплошная акцентная, дополнительный путь — пунктир, лишний шаг — серый пунктир, ошибочный путь — красная, нейтральная — точки. Изображения — настоящие из docs/specs/sim-scenario/example/media.'],
  ['«Проверки»', 'Р1', 'shared/sim/validate.ts', 'Валидация всего сценария, живой список внизу; клик по «Где» ведёт к месту. С ошибками недоступен тестовый прогон.'],
  ['Тестовый прогон', 'Р1, Р2', 'mountPlayer, SimResult', 'Протокол выгружается в Excel значком над ним (в ходе прогона и после): лист «Протокол» — событие за строкой, лист «Итог» — исход, время, стоимость, оси; файл собирает сервер библиотекой exceljs, как прочие выгрузки. Так же называется в ящике вопроса (вместо «Сыграть»). Настоящий плеер поверх редактора (вид — approved sim-scenario-learner). При нескольких устройствах — выбор устройства перед запуском. Протокол: действие, роль, способ, цена. Балла нет; оси с Р2.'],
  ['Конфликт 409', 'Р1', 'черновик вопроса', '«Скачать мою версию» выгружает .scenario.zip из памяти окна; «Загрузить сохранённую версию» берёт черновик с сервера; × оставляет правки в окне несохранёнными.'],
  ['Правки не дошли', 'Р1', 'localStorage', 'Копия правок, не дошедших до сервера; при следующем входе — «Отправить» или «Отбросить».'],
  ['Вид информационной системы', 'Р1', 'look: текст поля, рамка и фон, курсор, выделение, рамка фокуса; fonts[{ id, family, weight, style, file }]', 'Вид всего, что внутри кадра и изображает информационную систему; вне кадра — шаблон теста (решение 48). Умолчание ядра → look сценария → свойства места поля и зоны; у места поля значение из сценария подписано «как в сценарии», своё сбрасывается «Вернуть как в сценарии». Цвет — пипеткой со сцены: лупа у указателя, клик берёт цвет, Esc отменяет. Шрифты — файлы WOFF2, WOFF, TTF, OTF до 1 МБ, все до 4 МБ; формат проверяется по содержимому; неиспользуемый — предупреждение проверок (решение 49).'],
  ['Маршрут и вехи', 'Р2, Р3', 'variant.routes[]: rating, milestones[{ id, on: event, when?, via? }], links[{ from, to, fail? }]', 'Маршрут — слой карты своего цвета (категориальные токены DS), слои включаются в легенде. В дереве «Структура» у маршрута значок его цвета; выделен маршрут — центр показывает карту только с ним, выделен узел «Маршруты» — со всеми; остальные слои можно включить в легенде. На карте сцен маршрут входит в сцену у пустого кружка и выходит у закрашенного; на сцене — счётчик его вех, двойной клик открывает сцену (второй уровень, крошки «Карта › сцена»). Внутри сцены веха — флажок цвета маршрута на зоне или поле; вход и выход сцены — тоже вехи, кружки за границами кадра сцены: вход слева, выход справа. Стрелки — порядок: из вехи без стрелок дальше может идти любая веха; стрелка — следующая веха задана; несколько стрелок — любая из них («или»); стрелка из входа — какая веха обязана быть первой; стрелка к выходу — после этой вехи сцена заканчивается. Флажки и стрелки разных маршрутов не накладываются — у каждого маршрута своё место у цели. Веха засчитана по условию: у поля по умолчанию «Значение верное» по правилам поля, у вехи можно переопределить («Любое значение», «Совпадает с правилом»); у зоны — действие выполнено, можно добавить условие. Стрелка — обязательная последовательность, её нарушение — провал (если прогон не подходит ни под один другой маршрут); у стрелки — название ошибки и сообщение участнику. Выделенная стрелка вех выглядит как выделенная связь карты сцен: толще, со свечением и с маркерами на концах — их перетаскивают на другую веху, вход или выход, чтобы перебазировать связь; Delete удаляет её. У маршрута могут быть свои ловушки в сцене: внутри сцены это веха со значком провала цвета маршрута и расшифровкой условия рядом («Сохранить, если „Исполнитель“ пуст»); в её ящике — условия провала (тот же редактор условий, что у реакций), название ошибки, сообщение. На карте сцен стрелка к значку провала такого маршрута — в его цвете и видна, пока включён его слой; провал самой сцены (реакция) — красный и виден всегда.'],

  ['Проверка цели', 'Р1', 'goal.checks[]: { field, check } | { operation, done } | { all | any, title? }', 'Всегда список условий над полями и операциями (решения 86, 89): значение поля (правила PRD-57) или состояние операции — выполнена или не выполнена; несколько — через «Все условия» или «Любое условие». Название необязательно: пустое — имя по первому условию. На сцены проверка не ссылается, поэтому одна для всех устройств. Критичная и вес — у каждой.'],
  ['Операция', 'Р1', 'operations[]: { id, title }; реакция { operation }', 'Общее для всех устройств описание значимого шага задачи (решение 86). Устройство отмечает операцию реакцией в ветке события своей сцены. Операцию можно объявить и нигде не задействовать — это не ошибка. Идентификатор новой — op-<номер>, автор может изменить; название уникально (решение 88).'],
  ['Поле на сцене', 'Р1', 'fields[] сцены и fields[] сценария', 'Все свойства поля — в свойствах его места на сцене, без отдельных «общих свойств»: «Основное» (какое поле, место и размер, «Редактируется пользователем»), «Значение» (начальное значение, маска, проба), «Проверка» (как заполняется, когда проверяется, вставка), «Верное значение» (блок правил PRD-57), «Подсказка»; «Текст в поле» — своё у каждого места: шрифт (системные), размер, кнопки B и I, выравнивание, цвет, отступ слева. Узел «Поля» в дереве — те же свойства списком полей.'],
  ['Маска ввода', 'Р1', 'fields[].mask', '0 — цифра, А — буква, * — буква или цифра, \\ — следующий символ как есть, остальное — постоянные символы; пусто — без маски. «Проба» показывает набранное так, как оно ляжет в поле: «1183» при маске «ВХ-0000» — «ВХ-1183».'],
  ['Имя изображения', 'Р1', 'media[].title', 'Так изображение называется в галерее, в списках и как файл при выгрузке («Входящие документы.png»). Переименовать на плитке — F2.'],
  ['Вырезка фрагмента', 'Р4', 'media[] (новое изображение)', 'Рамку тянут за маркеры или вводят числа. Форма вырезки — прямоугольник, эллипс или многоугольник, те же три, что у зоны; всё за пределами формы прозрачно, габарит изображения — по форме. «Прозрачный цвет» берут пипеткой с фрагмента; «Допуск» захватывает полутона сглаженного края, иначе вокруг остаётся ореол; «Только фон, соединённый с краем» убирает цвет заливкой от краёв и не трогает замкнутые области внутри. «Результат» — на шахматной подложке. Без прозрачного цвета допуска и переключателя нет. Новое изображение ложится в папку источника; на сцену его ставят элементом поверх скриншота. Из раздела «Отметка» поля окно открывается на скриншоте этой сцены, крупно — отметка мелкая, — и созданное изображение сразу встаёт в свой слот.'],
  ['Вписать с полями', 'Р1', 'scene.elements[0]', 'Скриншот другого размера вписывается с полями или растягивается с обрезкой; зоны и места полей остаются на своих координатах.'],
  ['Строка состояния при рисовании', 'Р1', '—', 'Многоугольник: двойной клик или Enter замыкает, Escape отменяет. Замыкается только при трёх вершинах не на одной прямой.'],
  ['Веха маршрута без места на сцене', 'Р3', 'routes[].keys: {scene, action}', 'Сочетание клавиш (Ctrl+S) места на холсте не имеет: выделяется в дереве и в списке вех. На втором уровне карты сочетание с реакцией конца — плашка за нижней границей кадра, от неё идёт связь к значку финала или провала (решение 87).'],
  ['Порядок Tab: «Задать кликами»', 'Р2', 'scene.focus.order', 'Режим, в котором по зонам и полям кликают по порядку; номера появляются на холсте.'],
  ['Стоимость маршрута, прогона, оптимум', 'Р3', 'C(r), C(прогон), C*', 'Стоимость — сумма цен действий (клик 1, фокус 0,5 и т. д.); оптимум — самый дешёвый путь к цели. В интерфейсе — словами, без обозначений формул.'],
  ['Проверки цели', 'Р1', 'goal.checks', 'Проверяются в момент финала: реакции «Завершить прогон», которая у устройства стоит на одной сцене (решение 86).'],
  ['Галерея, связанная с папкой', 'Р1', 'mediaFolders', 'Папки галереи соответствуют подпапкам связанной папки.'],
  ['Условие действия', 'Р1', 'when: filled | field+check | visible | all | any | not', 'Список условий одного уровня; при двух и больше — «Все условия» (all) или «Любое условие» (any). Отрицание — в виде условия («Поля не заполнены» — not filled, «Элемент скрыт» — not visible). Значение поля проверяется в момент действия теми же правилами, что «Верное значение». Без условий — «Действие выполняется всегда», ветки «Иначе» нет. Вложенное условие из импорта — строкой «Сложное условие».'],
  ['Место поля: выбор поля', 'Р1', 'scene.fields[]: {field, x, y, w, h}', 'Инструмент «Место поля»: рамку обводят по полю ввода на скриншоте; у рамки открывается список «Какое поле»: «Новое поле…» (строка для названия, Enter создаёт поле в ветке «Поля» сценария) или поле сценария с числом сцен, где оно стоит. Поле, которое уже стоит на этой сцене, недоступно — одно поле на сцену дважды не ставится. Escape отменяет рамку. Ctrl+C и Ctrl+V места на другую сцену ставят то же поле в те же координаты; поле из ветки «Поля» можно перетащить на холст. Зона так не работает: она принадлежит своей сцене, вставка зоны — копия.'],
  ['Меню строки сцены: «Сделать стартовой»', 'Р1', 'variant.start', 'Делает сцену стартовой для её устройства: значок circle-play переходит на неё в дереве и на карте. У стартовой сцены пункт недоступен. То же значение — «Стартовая сцена» в свойствах устройства.'],
  ['Перетаскивание в дереве', 'Р2', 'порядок массивов; stage сцены', 'Строка-источник приглушена, «призрак» у указателя, акцентная линия с кружком — куда ляжет. Сцена — между этапами одного устройства; элемент — слой; зона и сочетание — порядок в своей ветке; поле сценария — на холст (ставит место). Нельзя: сцену в другое устройство, действие или место поля на другую сцену, объект в чужую ветку — линии нет, указатель not-allowed. Escape отменяет, Ctrl+Z возвращает.'],
  ['Редактируется пользователем', 'Р1', 'scene.fields[].editable; FieldDef.fill выводится', 'Единственный признак поля про ввод: может ли участник вводить в это место поля сам. Отдельного «как заполняется» нет: fill редактор выводит сам — keyboard, если поле редактируемо хотя бы на одной сцене, иначе effect. Вписать значение действием («Вписать значение») можно в любое поле. В дереве признак «ввод» — только у мест поля, где участник вводит.'],
  ['Видимость — реакция на события', 'Р1', 'scene.onEnter, Effect.delayMs, show/hide/toggle: элемент или field:<поле>', 'Элемент и место поля видимы или скрыты; меняет это только реакция на событие: действие участника или вход на сцену («При входе на сцену» в свойствах сцены). У любой реакции — «Задержка, мс»: пусто — сразу. «Показать», «Скрыть», «Переключить видимость» — для элементов и мест поля. Начальное состояние — переключатель «Скрыто» в свойствах и глаз в дереве, у элемента, зоны и места поля (решение 75). Плавного появления, очереди «после предыдущего» и «Скрывается сам через» нет: сообщение, которое гаснет само, — «Скрыть … через 3000» в той же реакции, что его показывает.'],
  ['При вводе (поле на сцене)', 'Р1', 'scene.fields[].onCommit: branches[{when, effects}], otherwise', 'Ввод значения — событие (Enter, Tab, уход из поля). Ветки сверху вниз, срабатывает первая подходящая: «Значение верное» / «Значение неверное» — по правилам поля; «Совпадает с правилом» — своё правило блоком PRD-57 (типичная ошибка); «Поле пустое»; «По условию». Ни одна не подошла — «Иначе». Ветки меняют экран, на оценку не влияют: ошибку считает только проверка поля. Порядок — перетаскиванием за номер. В протоколе — какая ветка сработала. num-error и num-hint-prefix — условные элементы примера.'],
  ['Вкладка «Реакции»', 'Р1', 'scene.onEnter, zones[]/keys[] when·effects·otherwise, fields[].onCommit', 'Только события, которые добавил автор: сцена → событие → ветки со списком реакций. «+» на строке сцены — меню возможных событий (вход на сцену, клик по каждой зоне, сочетания, ввод в каждое редактируемое место), добавленные недоступны. Реакции правятся только здесь; в свойствах зоны, сочетания, места поля и сцены — раздел «Реакции» со ссылками. Модель не меняется: вкладка — представление тех же данных.'],
  ['Реакция события — как switch', 'Р1', 'reaction: { branches: [{ when, effects }], otherwise }; when — дерево all / any / not', 'Условия сверху вниз, срабатывает первое подошедшее, иначе — «иначе». Условие — строка меток с «и» / «или» (клик переключает слово) и «не» (из меню метки); «и» сильнее «или», скобок нет. Клик по метке — «Что проверяем» и настройка; у ввода в поле есть виды по введённому значению. Реакция — одна строка «→ …», клик открывает вид, с чем и задержку. «+ и / или» добавляет метку, «+ Добавить реакцию» — строку, «+ Добавить условие» — новое условие перед «иначе».'],
  ['Блок правил: текст и проба', 'Р1', 'AnswerRuleSet (PRD-57)', 'При «Текст» правила сравнивают слова, при «Число» — числа. «Проверить ответ» — проба: что ввести и какое правило сработало; проба не сохраняется и на статистику не влияет. Эти пояснения в интерфейс не выносятся.'],
  ['Поле «Выбор» с видом «Список»', 'Р1', 'scene.fields[].view: list; list[x, y, w, h]; options[{value, hit}]', 'Выпадающий список значений — поле «Выбор»; вид задаётся у поля на сцене («Варианты» или «Список»), значения и проверка — у поля сценария. Закрытое поле — рамка, в ней плеер пишет выбранный вариант поверх «Фона под текстом», который закрывает текст скриншота. Раскрытый список — изображение (вырезка со скриншота с раскрытым списком); плеер показывает его сам: клик по полю, Alt+↓ или F4 — открыть, Esc или клик мимо — закрыть без изменения. Строка — зона нажатия варианта; выбранная строка рисуется «Видом выделения», общим с меню. Клавиатура как у списка Windows: в закрытом поле ↑↓ сразу меняют значение; в раскрытом ↑↓ ведут выделение, Enter или клик фиксирует и закрывает. «Выбор в» срабатывает на фиксации. Стоимость: открыть кликом — 1, выбрать строку кликом — 1 (фиксация); Alt+↓, стрелка, Enter — по 0,5. «Значение пункта» у зоны и реакция «вписать выделенное» сняты: их работу делает это поле. Вложенное меню (подменю) — не список: пункты — команды, значения нет; это меню с пунктом «Подменю», а само подменю — элемент, который открывают → или наведение с задержкой и закрывают ← или Esc. Вид выделения у них общий. Подпись, рамка и раскрытый список «Вида документа» дорисованы эскизом: в примере их нет.'],
  ['Поля «Флажок» и «Выбор»', 'Р1', 'fields[].kind: text | check | choice; options[{label, value}]; scene.fields[].options[{value, x, y, w, h, hit}]', 'Вид поля задаётся у поля сценария. Флажок — значение «да» / «нет», одна рамка на сцене. Выбор — список вариантов; у варианта одно имя: им вариант назван в условиях и на холсте («Способ доставки: Почта»). Плеер подписей не рисует — они уже есть на скриншоте; value — внутренний ключ, автору не показывается. Клик по рамке — ввод: срабатывает событие «Отметка» / «Выбор в» во вкладке «Реакции». У варианта две рамки: «Отметка» — где рисуется отметка (любая форма и размер), «Зона нажатия» — отметка вместе с подписью, как у настоящей радиокнопки и флажка; Пробел выбирает вариант в фокусе. Обе рамки правятся только на холсте: клик выделяет вариант, маркеры есть у отметки и у зоны нажатия, стрелки двигают на 1 px, с Shift — на 10 px. Рамки не обязаны вкладываться одна в другую, но связаны: перетаскивание варианта двигает обе. В ящике координаты справочные, без полей ввода, и кнопки «Выровнять отметку по зоне нажатия» — по левому краю, центру, правому краю, верху, середине, низу; при выделении нескольких вариантов выравнивается каждый по своей зоне. У флажка то же, только рамок одна пара. Клавиатура (решение 35): группа вариантов — один пункт порядка обхода, Tab входит на отмеченный вариант или на первый; стрелки переводят фокус на соседний вариант и сразу выбирают его, с последнего — на первый, и «Выбор в» срабатывает на каждом пройденном варианте; Пробел выбирает вариант в фокусе и ставит или снимает флажок; Enter значения не меняет. Фокус рисуется на зоне нажатия. Стоимость: клик по варианту или флажку — 1 (это и есть фиксация), стрелка и пробел — 0,5, Tab — 0,5 как шаг фокуса. Вид отметки — два изображения, вырезанные из скриншота, одни на все варианты: отмеченного и неотмеченного. Плеер рисует одно из них поверх каждого варианта: скриншот уже несёт чью-то отметку («Почта» на «Карточке документа»), и стереть её можно только картинкой неотмеченного. Поэтому у неотмеченного прозрачны только углы вокруг кружка, середина непрозрачна. Запасной — значок плеера (точка, галочка, заливка рамки; размер в % рамки, цвет, форма рамки) на заливке рамки, которая так же закрывает отметку скриншота. Верное и начальное значение выбираются, а не описываются правилами; в условии — выбор варианта или «да / нет». Подписи «Способ доставки», «Срочный» и кружки на скриншоте «Карточки документа» дорисованы эскизом: в примере их нет.'],
  ['Устройство тестового прогона', 'Р1, Р2', 'variants[] (порядок — приоритет)', 'Выпадающий список справа от «Тестового прогона», во всех состояниях с этой кнопкой. Кнопка «Проверки» (значок жука и счётчики) — отдельной секцией панели инструментов перед прогоном: красная при ошибках, жёлтая при предупреждениях, блеклая (fg-subtle), когда проблем нет. Пока автор ничего не выбрал, в нём приоритетное устройство — первое в узле «Устройства». Кнопка «Тестовый прогон» запускает прогон на устройстве из списка, своего меню у неё нет. При одном устройстве список показывает его и другого выбора не даёт.'],
  ['Верное значение поля', 'Р1', 'fields[].check: AnswerRuleSet (shared/answer-check)', 'Те же правила, что у короткого ответа и пропуска (PRD-57): текст или число, любое или все правила, обычное сравнение или регулярное выражение, проба. Разметка — как в approved/prd57-blanks-editor.html, в продукте — компонент AnswerRulesBlock.'],
  ['Порядок обхода, меню', 'Р2', 'scene.focus; menus[{ id, kind: bar | drop | context, items[{ label, key, submenu, effects }], wrap, look }] в корне; scene.menus[{ menu, items, levels, override, close, on }] (решения 58, 60; было scene.menus с пунктами-зонами, решение 36)', 'Меню устроено как поле: описание — собственность сценария (узел «Меню» в корне дерева), на сцене стоит его место (ветка «Меню» сцены). Описание: вид, пункты с подписью и клавишей доступа, подменю — ссылка на выпадающее меню, реакции пункта, переход с последнего на первый, вид выделения; меняется пункт — меняется на всех сценах. Место: рамки пунктов на скриншоте, для каждого выпадающего уровня — картинка раскрытого уровня и рамки пунктов на ней, переопределение реакции пункта на этой сцене. Рамки ставятся по пунктам описания: панель называет пункт, автор тянет его рамку по картинке, Tab — следующий пункт. Раскрывает и закрывает меню плеер: пункт с подменю — кликом, ↓, Enter, →, клавишей доступа или наведением с задержкой; Esc — один уровень, Alt и задействованный пункт — всё меню, клик вне раскрытых картинок — всё меню, дальше клик не проходит. Закрытие — лишний шаг (Esc и Alt — 0,5, клик мимо — 1), не промах. Контекстное меню — третий вид описания; его место называет объекты, на которых оно открывается (зоны, места полей, элементы, вся сцена), картинка появляется у указателя левым верхним углом в точке клика, Shift+F10 — у левого нижнего угла объекта. Меню в порядок обхода не входит. Сцена-дубль раскрытого меню остаётся допустимой. Перекраска на холсте — настоящая (SVG-фильтр), в продукте — canvas. Вид выделения — общий с полем «Список».'],
  ['Карта', 'Р3', 'граф одного устройства', 'По умолчанию граф вписан в поле карты целиком; масштаб — как у холста: «−», «+», выбор, «Вписать в окно». Раскладка как схема процесса: путь маршрута с оценкой 1 — одна линия слева направо, петли — над ним, ответвления — под ним; рёбра — прямые или плавные кривые, входят в сторону карточки по прямой; однотипные сцены — одна стопка («Справочник · строки ×5»), раскрывается кликом. Лишние шаги скрыты переключателем; сцена, куда ведут только они, подписана «↳ лишний шаг из …». Связи рисуются на карте, как связи прототипа в Figma: у выделенной карточки точки по краям, от точки тянут стрелку к другой карточке; по отпусканию — меню «Действие для перехода»: «Создать» (новая зона — рисуется на сцене-источнике, новое сочетание клавиш) и «Перенаправить сюда» (существующая зона, сочетание или «клик мимо всех зон»). Выделенная связь — инспектор действия, которое её делает; конец стрелки перетаскивается на другую карточку (сменить цель), Delete удаляет переход, зона остаётся. Миникарта — в правом нижнем углу: все сцены и рамка видимой области, рамку тянут, клик переносит обзор; показ — кнопкой со значком map на панели инструментов. Дорожки — этапы. Рёбра с ⌨ — сочетания клавиш. При нескольких устройствах над картой выбор устройства (в эскизе устройство одно, выбор не нарисован). «Уложить заново» пересчитывает раскладку. Легенда: линии (переход маршрута, лишний шаг, ошибочный путь, провал по действию на сцене — красная стрелка к значку провала), затем значки (⌨ переход сочетанием клавиш, старт, провал при входе на сцену, конец — исход по проверкам цели); образец в легенде такой же, как на карте.'],
  ['Фрагмент', 'Р4', 'media', 'Вырезка — canvas в браузере, PNG с прозрачностью, новым изображением галереи: форма — путь отсечения (clip), прозрачный цвет — пиксели в пределах допуска по расстоянию в RGB; «соединённый с краем» — заливка от краевых пикселей. Без новых зависимостей.'],
];
const MAPPING = [
  ['Шапка, колонки, нижняя панель', 'Stack / Grid + модульный CSS фичи', '--ou-space-4, --ou-space-6', 'wf-simed* — каркас эскиза'],
  ['Режимы, инструменты, роли', 'SegmentedControl (ou-seg)', '', ''],
  ['Дерево', 'Tree (ou-tree, is-selected на узле)', '', 'Миниатюра — tb-simed-thumb'],
  ['Цвет вида информационной системы, шрифты, список шрифтов', 'ColorPicker (ou-color-trigger) + IconButton «пипетка»; FileItem (ou-file), FileUploader (ou-uploader); Select (ou-select__menu, ou-select__optgroup)', '', 'Поле информационной системы на холсте — tb-simed-lookfield, значения сценария custom properties; лупа — tb-simed-loupe'],
  ['Свойства', 'Accordion (ou-acc), FormField, Input, Select, Switch, Textarea', '', ''],
  ['Холст, зоны, поля, номера', 'tb-simed-canvas, tb-simed-zone, tb-simed-field, tb-simed-num', '--ou-accent-default, --ou-error-default', 'Предложение в tb-components.css'],
  ['Карта', 'Card (ou-card) + tb-simed-map, tb-simed-node, tb-simed-edge', '', 'Предложение в tb-components.css'],
  ['Маршрут', 'tb-simed-route + Select', '', 'Предложение в tb-components.css'],
  ['Перекраска', 'ColorTrigger (ou-color-trigger), Slider (ou-slider), tb-simed-recolor', '', ''],
  ['Проверки', 'DataGrid (ou-grid), Tag (ou-tag)', '', ''],
  ['Инспектор общей части', 'Accordion (ou-acc), FormField, FormGroup, SegmentedControl', '', 'Разделы настроек — аккордеон'],
  ['Загрузка', 'Uploader (ou-uploader), File (ou-file), ProgressBar (ou-progress)', '', ''],
  ['Библиотека', 'FileTile (ou-file-tile)', '', ''],
  ['Конфликт, фрагмент, замена', 'Modal (ou-modal--m, --xl)', '', ''],
  ['Выбор действия ребра', 'Menu (ou-menu)', '', ''],
];
const notes = `<div id="wf-docs" class="wf-state"><div class="wf-docs">
<section class="wf-notes"><h3 class="wf-notes-title">Пояснения — Wireframe</h3><table><thead><tr><th>Элемент</th><th>Шаг</th><th>Поле API / условие</th><th>Примечание</th></tr></thead><tbody>${NOTES.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></section>
<section class="wf-mapping"><h2 class="wf-mapping-title">DS Mapping</h2><table><thead><tr><th>Элемент</th><th>DS-компонент</th><th>Токены</th><th>Источник / примечания</th></tr></thead><tbody>${MAPPING.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></section>
</div></div>`;

/* ───────────────────────── Page ───────────────────────── */
// Navigation by subject (owner, 2026-10-18): sections, the states of the active one, search across all; the step
// Р1–Р4 is a mark on a state's button, not the grouping. Every state belongs to exactly one section.
/* ───────────── Transitions of the Р1 core drawn 2026-12-12 (plan of the editor, stage Э0; editor-screens.md §15) ───────────── */

/**
 * A menu opened by «…» of a tree row. It stands to the right of the selected row at run time (`data-wf-at-sel`): the tree
 * scrolls to the selection, so a fixed point would miss the row.
 * @param {string} label accessible name of the menu
 * @param {string[]} items menu items
 * @returns {string}
 */
const rowMenu = (label, items) => `<div class="ou-menu ou-menu--sm" role="menu" aria-label="${label}" data-wf-at-sel style="position:fixed;left:300px;top:200px;z-index:50;white-space:nowrap;min-width:var(--wf-size-280);max-width:none">${items.join('')}</div>`;
/**
 * A checkbox item of a menu.
 * @param {string} title
 * @param {boolean} on
 * @returns {string}
 */
const cmCheck = (title, on) => `<button type="button" class="ou-menu__item${on ? ' is-selected' : ''}" role="menuitemcheckbox" aria-checked="${on}"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span><span class="ou-menu__item-meta"></span></button>`;
/**
 * A disabled item with the reason in its hint.
 * @param {string} icon
 * @param {string} title
 * @param {string} why
 * @param {string} [meta]
 * @returns {string}
 */
const cmOff = (icon, title, why, meta = '') => `<button type="button" class="ou-menu__item" role="menuitem" aria-disabled="true" title="${why}"><span class="ou-menu__item-ico">${ic(icon, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span><span class="ou-menu__item-meta">${meta}</span></button>`;
const CLIP = [
  cmItem('scissors', 'Вырезать', { meta: 'Ctrl+X' }), cmItem('copy', 'Копировать', { meta: 'Ctrl+C' }),
  cmItem('clipboard-paste', 'Вставить', { meta: 'Ctrl+V' }),
];
const MOVE = [cmItem('arrow-up', 'Переместить вверх', { meta: 'Alt+Shift+↑' }), cmItem('arrow-down', 'Переместить вниз', { meta: 'Alt+Shift+↓' })];

// «…» of a zone row: the canvas menu of the object (decision 104) plus what only the tree does — rename and order.
add('tree-menu-zone', 'Р1', 'дерево: меню строки зоны', state({
  id: 'tree-menu-zone', left: left(tree({ sel: { scene: 'list', kind: 'zone', id: 'list-create' }, scrollToSel: true })),
  center: sceneCenter('list', { selZone: 'list-create' }), right: zonePanel('list', 'list-create'),
  overlay: rowMenu('Действия с зоной «+ Создать»', [
    ...CLIP, cmItem('copy-plus', 'Дублировать', { meta: 'Ctrl+D' }), cmItem('pencil', 'Переименовать', { meta: 'F2' }), cmDiv,
    ...MOVE, cmDiv,
    cmCheck('Скрыто', false), cmItem('link', 'Привязать к элементу', { sub: true }), cmDiv,
    cmItem('zap', 'Реакции…', { go: 'zone-cond' }), cmDiv,
    cmItem('trash-2', 'Удалить', { meta: 'Delete', danger: true }),
  ]),
}));
// «…» of an element row: the layer order, visibility, the shadow and the image (decisions 75, 104, 109).
add('tree-menu-element', 'Р1', 'дерево: меню строки элемента', state({
  id: 'tree-menu-element', head: header({ sub: R2SUB }),
  left: left(tree({ sel: { scene: 'list-delete', kind: 'el', id: 'dialog' }, stages: true, focus: true, owners: { 'delete-yes': 'dialog', 'delete-no': 'dialog' }, scrollToSel: true })),
  center: sceneCenter('list-delete', { selEl: 'dialog' }), right: elementPanel('list-delete', 'dialog'),
  overlay: rowMenu('Действия с элементом «dialog»', [
    ...CLIP, cmItem('copy-plus', 'Дублировать', { meta: 'Ctrl+D' }), cmItem('pencil', 'Переименовать', { meta: 'F2' }), cmDiv,
    ...layerItems({ front: true, back: true }), cmDiv,
    cmCheck('Скрыто', false), cmCheck('Тень', true), cmItem('replace', 'Заменить изображение', { sub: true }), cmDiv,
    cmItem('trash-2', 'Удалить', { meta: 'Delete', danger: true, go: 'element-delete' }),
  ]),
}));
// «…» of a field place row: the place, not the field of the scenario (decision 100). The field stands on a scene once, so
// there is nothing to duplicate; removing the place keeps the field.
add('tree-menu-field', 'Р1', 'дерево: меню строки места поля', state({
  id: 'tree-menu-field', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'num' }, scrollToSel: true })),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { tool: 4, fields: true }),
  right: fieldPanel('form', 'num'),
  overlay: rowMenu('Действия с местом поля «рег. номер»', [
    ...CLIP, cmOff('copy-plus', 'Дублировать', 'Поле стоит на сцене не больше одного раза', 'Ctrl+D'), cmDiv,
    cmCheck('Скрыто', false), cmItem('link', 'Привязать к элементу', { sub: true }), cmDiv,
    cmItem('zap', 'Реакции на ввод…', { go: 'field-commit' }), cmItem('rectangle-ellipsis', 'Открыть поле сценария', { go: 'field-def' }), cmDiv,
    cmItem('trash-2', 'Убрать со сцены', { meta: 'Delete', danger: true }),
  ]),
}));
// «…» of an event in the «Реакции» tab (owner, 2026-12-13): what its panel does, and its source; «Убрать все реакции» empties
// the event in one edit.
add('reactions-event-menu', 'Р1', 'реакции: меню строки события', state({
  id: 'reactions-event-menu', left: rLeft({ scene: 'form', source: 'form-ctrl-s' }, { scrollToSel: true }),
  center: sceneCenter('form', { fields: true }, { fields: true }),
  right: eventPanel('form', 'form-ctrl-s', ALL_OVER),
  overlay: rowMenu('Действия с событием «Ctrl+S»', [
    cmOff('plus', 'Добавить реакцию', 'У события уже есть реакции: добавляйте их в ветку'), cmItem('split', 'Добавить условие'), cmDiv,
    cmItem('arrow-right', 'Перейти к источнику', { go: 'key' }), cmDiv,
    cmItem('trash-2', 'Убрать все реакции', { danger: true }),
  ]),
}));
// Exits of a scene on the scene canvas (decision 126): every «Перейти на сцену», «Завершить прогон» and «Провал» of the
// scene's events is a plaque beyond the right edge of the frame with a link from its source; conditions, «иначе» and
// delays are written on the link. Illustrative: «Сохранить и закрыть» moves to the confirmation 0,3 s later.
const EXIT_OVER = { 'form-save-close': { when: { filled: ['corr', 'num', 'topic', 'exec'] }, effects: [{ hide: 'save-error' }, { goto: 'form-confirm', delayMs: 300 }], otherwise: [{ refuse: true }, { show: 'save-error' }] } };
const withExits = (panel, sceneId, over, go) => `${panel}\n${entriesSection(sceneId)}\n${exitsSection(sceneId, over, go)}`;
add('scene-exits', 'Р1', 'холст: входы и выходы сцены', state({
  id: 'scene-exits', left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true, extra: exitsLayer('form', { over: EXIT_OVER }) }, { fields: true, exits: true }) + exitsLegend(),
  right: withExits(scenePanel('form'), 'form', EXIT_OVER, 'scene-exit-sel'),
}));
{
  const e = exitsOf('form', EXIT_OVER).find((x) => x.source === 'form-save-close' && x.kind === 'goto');
  add('scene-exit-sel', 'Р1', 'холст: выделен выход', state({
    id: 'scene-exit-sel', left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
    center: sceneCenter('form', { fields: true, extra: exitsLayer('form', { over: EXIT_OVER, sel: 'form-save-close>goto:form-confirm' }) }, { fields: true, exits: true }) + exitsLegend(),
    right: exitPanel('form', e, 'zone-cond'),
  }));
}
// A new exit from the canvas: the selected zone shows a port on its right edge; pulled onto a plaque, the link adds
// «Перейти на сцену» of that plaque; onto «Выход на сцену…» — a menu of the scenes.
add('scene-exit-drag', 'Р1', 'холст: новый выход', state({
  id: 'scene-exit-drag', left: left(tree({ sel: { scene: 'list', kind: 'zone', id: 'list-table' } })),
  center: sceneCenter('list', { selZone: 'list-table', extra: exitsLayer('list', { port: 'list-table', drag: { from: 'list-table', to: 'goto:form' }, drop: 'goto:form', newPlaque: true }) }, { exits: true }) + exitsLegend(),
  right: zonePanel('list', 'list-table'),
}));
{
  const item = (id, o = {}) => `<button type="button" class="ou-menu__item" role="menuitem"${o.dis ? ` aria-disabled="true" title="${o.dis}"` : ''}><span class="ou-menu__item-text"><span class="ou-menu__item-title">${SCENE_TITLE[id]}</span></span><span class="ou-menu__item-meta">${o.meta ?? ''}</span></button>`;
  const already = new Set(exitsOf('list').filter((x) => x.kind === 'goto').map((x) => x.target));
  // The search row of a searchable Select (owner, 2026-12-22): the author sees what is typed; «спр» narrows the list to
  // the scenes with a word starting so.
  const QUERY = 'спр';
  const hit = (id) => SCENE_TITLE[id].toLocaleLowerCase('ru').split(/[\s«»·"(,]+/).some((w) => w.startsWith(QUERY));
  const groups = STAGES.map((st) => ({ st, ids: st.scenes.filter(hit) })).filter((g) => g.ids.length).map(({ st, ids }) => `<div class="ou-menu__group"><div class="ou-menu__label" style="position:static">${st.title}</div>${ids.map((id) => item(id, id === 'list' ? { dis: 'Это текущая сцена', meta: 'эта сцена' } : { meta: already.has(id) ? 'уже выход' : '' })).join('')}</div>`).join('');
  const search = `<div class="ou-select__search"><svg class="ou-select__search-ico" width="16" height="16" aria-hidden="true"><use href="#i-search"/></svg><input type="text" class="ou-select__search-input" value="${QUERY}" placeholder="Поиск…" aria-label="Поиск сцены" role="combobox" aria-expanded="true" /></div>`;
  const menu = `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Перейти на сцену" style="left:auto;right:calc(-1 * var(--wf-size-240));top:0;width:var(--wf-size-280);max-width:none;max-height:calc(100% - var(--ou-space-8));overflow:auto;z-index:20"><div class="ou-menu__head"><div class="ou-menu__head-text"><span class="ou-menu__head-title">Перейти на сцену</span><span class="ou-menu__head-meta">Клик «Таблица»</span></div></div>${search}${groups}</div>`;
  add('scene-exit-pick', 'Р1', 'холст: выход на сцену', state({
    id: 'scene-exit-pick', left: left(tree({ sel: { scene: 'list', kind: 'zone', id: 'list-table' } })),
    center: sceneCenter('list', { selZone: 'list-table', extra: exitsLayer('list', { port: 'list-table', drag: { from: 'list-table', to: 'new' }, drop: 'new', newPlaque: true }) + menu }, { exits: true }) + exitsLegend(),
    right: zonePanel('list', 'list-table'),
  }));
}
// The start of a selected link moved to a field place (owner, 2026-12-22): starts move between zones and the places
// of fields the participant commits, both ways; the place under the pointer is outlined. Illustrative: the directory of
// correspondents opens on input into the field, not on the «…» button beside it.
{
  const e = exitsOf('form').find((x) => x.source === 'form-corr' && x.kind === 'goto');
  add('scene-exit-move', 'Р1', 'холст: перенос начала связи', state({
    id: 'scene-exit-move', left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
    center: sceneCenter('form', { fields: true, extra: exitsLayer('form', { dragStart: { sel: 'form-corr>goto:form-dir', at: [880, 276], over: 'field:corr' } }) }, { fields: true, exits: true }) + exitsLegend(),
    right: exitPanel('form', e, 'zone-cond'),
  }));
}
// «В какую ветку» (owner, 2026-12-22): a new link or a moved start on an event with conditions asks for the branch; each
// row says where the branch leads now, so the author sees what a pick replaces. Illustrative: input into «рег. номер»
// moves to the confirmation when the fields are filled; a new link from its port is dropped on «Входящие».
{
  const NUM_OVER = { 'field:num': { onCommit: { branches: [{ when: { filled: ['corr', 'num'] }, effects: [{ goto: 'form-confirm' }] }], otherwise: [{ show: 'save-error' }] } } };
  const bItem = (title, meta) => `<button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span><span class="ou-menu__item-meta">${meta}</span></button>`;
  const menu = `<div class="ou-menu ou-menu--sm" role="menu" aria-label="В какую ветку" style="left:auto;right:calc(-1 * var(--wf-size-240));top:0;width:max-content;max-width:none;z-index:20"><div class="ou-menu__head"><div class="ou-menu__head-text"><span class="ou-menu__head-title">В какую ветку</span><span class="ou-menu__head-meta">Ввод в «рег. номер» → «${SCENE_TITLE.list}»</span></div></div>${bItem('Ветка 1: если заполнены «корреспондент», «рег. номер»', `→ «${SCENE_TITLE['form-confirm']}»`)}${bItem('Иначе', 'нет перехода')}</div>`;
  add('scene-exit-branch', 'Р1', 'холст: в какую ветку', state({
    id: 'scene-exit-branch', left: left(tree({ sel: { scene: 'form', kind: 'field', id: 'num' } })),
    center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)), extra: exitsLayer('form', { over: NUM_OVER, port: 'field:num', drag: { from: 'field:num', to: 'goto:list' }, drop: 'goto:list' }) + menu }, { fields: true, exits: true }) + exitsLegend(),
    right: fieldPanel('form', 'num', { over: NUM_OVER }),
  }));
}
// The «Переходы» view of the map (decision 126, addendum 2026-12-14): the moves the reactions make, never mixed with the
// routes — the author switches the views in the toolbar, the routes stay in «Маршруты».
{
  const pairTitle = (a, b) => `${SCENE_TITLE[a]} ⇄ ${SCENE_TITLE[b]}`;
  const moveRow = (from, e) => `<div class="tb-simed-routescene tb-simed-exitrow"><span class="tb-simed-routescene__ico">${ic('arrow-right', 16)}</span><span class="ou-stack ou-stack--gap-0">${txt(`${e.event} → «${SCENE_TITLE[e.target]}»`, 'body-s')}${txt(linkLabel(e) || 'без условия', 'caption tone-muted')}</span></div>`;
  const pairPanel = (a, b) => {
    const ab = exitsOf(a).filter((e) => e.kind === 'goto' && e.target === b);
    const ba = exitsOf(b).filter((e) => e.kind === 'goto' && e.target === a);
    const part = (from, list) => (list.length ? ff(`Из «${SCENE_TITLE[from]}»`, `<div>${list.map((e) => moveRow(from, e)).join('')}</div>`) : '');
    return `${phead('Карта › Переход', pairTitle(a, b))}
${part(a, ab)}
${part(b, ba)}
${txt('Переход задаёт реакция события: изменить его можно на сцене, в разделе «Выходы со сцены» или в инспекторе реакции.', 'caption tone-muted')}
${row(`${btn(`Открыть «${SCENE_TITLE[a]}»`, { v: 'ghost', s: 's', icon: 'pencil', go: 'scene-exits' })}`, 'ou-stack--gap-2')}`;
  };
  add('map-transitions', 'Р3', 'карта: вид «Переходы»', state({
    id: 'map-transitions', head: r2head({ mode: 'map' }),
    left: left(tree({ sel: { kind: 'device', id: 'wuxga' }, stages: true, focus: true })),
    center: `${mapTools({ view: 'transitions' })}${mapView2({ view: 'transitions' })}`, right: deviceProps(),
  }));
  // The filter open: conditional moves and the stage «Начало работы» hidden; the strip above the map names both.
  const F = { cond: false, hiddenStages: ['start'], open: true };
  add('map-transitions-filter', 'Р3', 'карта: фильтр переходов', state({
    id: 'map-transitions-filter', head: r2head({ mode: 'map' }),
    left: left(tree({ sel: { kind: 'device', id: 'wuxga' }, stages: true, focus: true })),
    center: `${mapTools({ view: 'transitions', filter: F })}${transApplied(F)}${mapView2({ view: 'transitions', transFilter: transFilterOf(F) })}`, right: deviceProps(),
  }));
  // The same filter with the menu closed: the strip says what the map does not show now.
  const F2 = { cond: false, hiddenStages: ['start'] };
  add('map-transitions-filtered', 'Р3', 'карта: переходы под фильтром', state({
    id: 'map-transitions-filtered', head: r2head({ mode: 'map' }),
    left: left(tree({ sel: { kind: 'device', id: 'wuxga' }, stages: true, focus: true })),
    center: `${mapTools({ view: 'transitions', filter: F2 })}${transApplied(F2)}${mapView2({ view: 'transitions', transFilter: transFilterOf(F2) })}`, right: deviceProps(),
  }));
  // A check of the map (owner, 2026-12-14): the reactions of «Входящие · удалить?» are not written yet — a dead end;
  // nothing leads to «Исходящие» — unreachable. Both counters in the warning colour.
  const BROKEN = { drop: [['list-delete', '*'], ['*', 'outgoing']] };
  add('map-transitions-check', 'Р3', 'карта: тупик и недостижимая сцена', state({
    id: 'map-transitions-check', head: r2head({ mode: 'map' }),
    left: left(tree({ sel: { kind: 'device', id: 'wuxga' }, stages: true, focus: true })),
    center: `${mapTools({ view: 'transitions' })}${mapView2({ view: 'transitions', transFilter: BROKEN })}`, right: deviceProps(),
  }));
  add('map-transitions-scene', 'Р3', 'карта: переходы выделенной сцены', state({
    id: 'map-transitions-scene', head: r2head({ mode: 'map' }),
    left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true, sceneFolded: true })),
    center: `${mapTools({ view: 'transitions' })}${mapView2({ view: 'transitions', selScene: 'form' })}`,
    right: withExits(scenePanel('form'), 'form', {}, 'scene-exit-sel'),
  }));
  add('map-transitions-sel', 'Р3', 'карта: выделен переход', state({
    id: 'map-transitions-sel', head: r2head({ mode: 'map' }),
    left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true, sceneFolded: true })),
    center: `${mapTools({ view: 'transitions' })}${mapView2({ view: 'transitions', selPair: ['form', 'form-confirm'].sort().join('|') })}`,
    right: pairPanel(...['form', 'form-confirm'].sort()),
  }));
  // The second level in «Переходы»: the scene with its entries and exits, no milestones. The pencil goes to the scene, the
  // views switch the same way as on the whole map.
  const views2 = seg([{ label: 'Маршруты', icon: 'route', go: 'scene-ms-all' }, { label: 'Переходы', icon: 'arrow-right-left', go: 'scene-ms-transitions' }], 1, { label: 'Вид карты' });
  const crumbs = `<!--wf-ctx-ms:${encodeURIComponent(`<div class="ou-iconbtn-group">${ibtn('pencil', 'Редактировать сцену (Alt+1)', { s: 'l', go: 'scene-exits' })}</div>`)}--><!--wf-ctx-extra:${encodeURIComponent(views2)}-->${row(`<nav class="ou-crumbs" aria-label="Хлебные крошки"><ol class="ou-crumbs__list"><li class="ou-crumbs__item"><a class="ou-crumbs__crumb" href="#" onclick="showState(null,'map-transitions-scene');return false"><span class="ou-crumbs__label">Карта</span></a></li><li aria-hidden="true" class="ou-crumbs__sep">${ic('chevron-right', 12)}</li><li class="ou-crumbs__item is-current"><span class="ou-crumbs__crumb" aria-current="page"><span class="ou-crumbs__label">${SCENE_TITLE.form}</span></span></li></ol></nav>`)}`;
  add('scene-ms-transitions', 'Р3', 'карта: переходы в сцене', state({
    id: 'scene-ms-transitions', head: r2head({ mode: 'map' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' }, stages: true, focus: true, sceneFolded: true })),
    center: `${crumbs}${sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)), extra: exitsLayer('form') }, { fields: true })}${exitsLegend()}`,
    right: withExits(scenePanel('form'), 'form', {}, 'scene-exit-sel'),
  }));
}
// «…» of a key binding (owner, 2026-12-13): record the keys again, its reactions, remove it. Nothing to duplicate: the same
// keys twice on a scene are an error.
add('tree-menu-key', 'Р1', 'дерево: меню строки сочетания', state({
  id: 'tree-menu-key', left: left(tree({ sel: { scene: 'form', kind: 'key', id: 'form-ctrl-s' }, scrollToSel: true })),
  center: sceneCenter('form', { fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }),
  right: keyPanel('form', 'form-ctrl-s'),
  overlay: rowMenu('Действия с сочетанием «Ctrl+S»', [
    cmItem('keyboard', 'Записать сочетание', { go: 'key-record' }), cmItem('zap', 'Реакции…', { go: 'reactions' }), cmDiv,
    cmItem('trash-2', 'Удалить', { meta: 'Delete', danger: true }),
  ]),
}));
// «…» of an operation and of a goal check (owner, 2026-12-13): one item each; an operation the scenario refers to asks first.
add('tree-menu-operation', 'Р1', 'дерево: меню строки операции', state({
  id: 'tree-menu-operation', left: left(tree({ sel: { kind: 'operation', id: 'register' }, scrollToSel: true })),
  center: sceneCenter('form-confirm'), right: operationPanel('register'),
  overlay: rowMenu('Действия с операцией «Зарегистрировать документ»', [cmItem('trash-2', 'Удалить операцию', { meta: 'Delete', danger: true, go: 'operation-delete' })]),
}));
add('tree-menu-check', 'Р1', 'дерево: меню строки проверки цели', state({
  id: 'tree-menu-check', left: left(tree({ sel: { kind: 'check', id: 'corr' }, scrollToSel: true })),
  center: sceneCenter('done'), right: goalCheckPanel('corr'),
  overlay: rowMenu('Действия с проверкой «корреспондент»', [cmItem('trash-2', 'Удалить проверку', { meta: 'Delete', danger: true })]),
}));
// «…» of the rows of menus (plan Э7, discrepancy 9, 2026-12-14): the level place shows the richest menu; the card names
// the menus of a description, of a place and of an item frame.
add('tree-menu-menu', 'Р2', 'дерево: меню строки места уровня', state({
  id: 'tree-menu-menu', head: r2head(), left: menuLeft('drop', { scrollToSel: true }),
  center: listCenter(`${levelPicture()}${frames('drop', { noTag: true })}`, { focusPreview: true, status: 'Уровень «Файл» раскрыт для правки' }),
  right: dropPlacePanel(),
  overlay: rowMenu('Действия с уровнем «Меню „Файл“»', [
    cmItem('arrow-right', 'Открыть описание', { go: 'menu-desc' }), cmDiv,
    cmItem('square-dashed-mouse-pointer', 'Расставить рамки', { go: 'menu-pick' }), cmItem('image', 'Заменить картинку…', { go: 'replace-menu' }), cmDiv,
    cmItem('trash-2', 'Удалить уровень', { meta: 'Delete', danger: true }),
  ]),
}));
// A new scenario: a goal check has nothing to name yet, so «+» of «Цель» is unavailable and says why (owner, 2026-12-13).
add('goal-empty', 'Р1', 'цель: проверять нечего', state({
  id: 'goal-empty', head: header({ sub: 'Монитор WUXGA · сцен нет', empty: true, noCanvas: true, warn: 0, err: 3, save: 'fresh' }),
  left: left(tree({ sel: { kind: 'goal' }, only: [] }), 'scenes', true, { images: IMAGES_EMPTY, imagesCount: 0 }),
  center: EMPTY_CENTER, right: goalPanel({ empty: true }),
  dock: dock({ err: 3, warn: 0 }),
}));
// A font row open for correction (decision Э4-23): the family and the face come from the file name and are fixed here.
add('look-font-edit', 'Р1', 'вид информационной системы: семейство и начертание шрифта', state({
  id: 'look-font-edit', head: header({ warn: WARN_ROWS.length }), left: left(tree({ sel: { kind: 'look' } })),
  center: LOOK_CENTER(), right: lookPanel({ open: 'fonts', fontEdit: 1, fontFamily: 'GolosText' }),
  dock: dock({ err: 0, warn: WARN_ROWS.length }),
}));
// «…» of a route row (Р2): rename, copy, order of the list, the map and recording (decision 103).
add('tree-menu-route', 'Р2', 'дерево: меню строки маршрута', state({
  id: 'tree-menu-route', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'file' }, stages: true, focus: true, scrollToSel: true })),
  center: `${mapTools({ single: ROUTES.find((r) => r.id === 'file') })}${mapView2({ routes: true, routesOff: ['create', 'keys'] })}`, right: routeSummary(),
  overlay: rowMenu('Действия с маршрутом «Меню „Файл“»', [
    cmItem('pencil', 'Переименовать', { meta: 'F2' }), cmItem('copy-plus', 'Дублировать', { meta: 'Ctrl+D' }), cmDiv,
    ...MOVE, cmDiv,
    cmItem('map', 'Показать на карте', { go: 'route-edit' }), cmItem('circle-dot', 'Записать маршрут…', { go: 'route-record' }), cmDiv,
    cmItem('trash-2', 'Удалить', { meta: 'Delete', danger: true }),
  ]),
}));

// The «Справка» menu and the window's shortcut list (owner, 2026-12-12; v2-design 5.3 «Клавиатура окна»).
const MENU_HELP = `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Справка" data-wf-under="Справка" style="position:fixed;left:400px;top:calc(var(--wf-nav-offset) + var(--wf-size-36));z-index:50;min-width:var(--wf-size-280)">${[
  cmItem('keyboard', 'Сочетания <u>к</u>лавиш', { meta: 'Ctrl+/', go: 'keys-help' }),
  cmItem('book-open', '<u>Р</u>уководство автора'),
].join('')}</div>`;
add('menu-help', 'Р1', 'меню редактора: Справка', state({
  id: 'menu-help', head: header({ menu: 'Справка' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'), overlay: MENU_HELP,
}));
/**
 * Keys of a shortcut as DS key caps: «Ctrl+Shift+S» → Ctrl + Shift + S.
 * @param {string} keys
 * @returns {string}
 */
const caps = (keys) => keys.split(' или ').map((alt) => alt.split('+').map((k) => `<span class="ou-kbd">${k}</span>`).join(txt('+'))).join(txt(' или ', 'body-s tone-muted'));
const KEY_GROUPS = [
  ['Файл', [['Сохранить', 'Ctrl+S'], ['Опубликовать', 'Ctrl+Shift+S']]],
  ['Правка', [['Отменить', 'Ctrl+Z'], ['Повторить', 'Ctrl+Shift+Z'], ['Вырезать', 'Ctrl+X'], ['Копировать', 'Ctrl+C'], ['Вставить', 'Ctrl+V'], ['Дублировать', 'Ctrl+D'], ['Переименовать', 'F2'], ['Удалить', 'Delete'], ['Выделить всё на сцене', 'Ctrl+A']]],
  ['Вид', [['Сцена', 'Alt+1'], ['Карта', 'Alt+2'], ['Галерея изображений', 'Alt+3'], ['Вписать в окно', 'Ctrl+0'], ['Левая панель', 'Ctrl+B'], ['Панель свойств', 'Ctrl+Alt+B']]],
  ['Сценарий', [['Тестовый прогон с начала', 'Ctrl+Enter'], ['Тестовый прогон с текущей сцены', 'Ctrl+Shift+Enter'], ['Следующая проблема', 'F8'], ['Предыдущая проблема', 'Shift+F8'], ['Свойства сценария', 'Alt+Enter']]],
  ['Холст и дерево', [['Сдвинуть выделенное', '←→↑↓'], ['Сдвинуть крупнее', 'Shift+←→↑↓'], ['Масштаб холста', 'Ctrl+колесо мыши'], ['Элемент вперёд на слой', 'Ctrl+]'], ['Элемент назад на слой', 'Ctrl+['], ['Элемент на передний план', 'Ctrl+Shift+]'], ['Элемент на задний план', 'Ctrl+Shift+['], ['Меню выделенного', 'Shift+F10'], ['Переместить строку дерева', 'Alt+Shift+↑↓'], ['Снять выделение, закрыть меню', 'Esc']]],
  ['Справка', [['Сочетания клавиш', 'Ctrl+/']]],
];
/**
 * One group of the shortcut list: a heading and compact rows «action … key caps».
 * @param {[string, Array<[string, string]>]} group title and rows
 * @returns {string}
 */
const keyTable = ([title, rows]) => col(`<h3 class="ou-text ou-text--heading-s">${title}</h3>${rows.map(([a, k]) => row(`${txt(a, 'body-s')}${grow}<span class="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">${caps(k)}</span>`)).join('')}`, 1);
add('keys-help', 'Р1', 'справка: сочетания клавиш', state({
  id: 'keys-help', head: header({ menu: 'Справка' }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: dialog({
    size: 'xl', title: 'Сочетания клавиш', desc: 'Работают, когда фокус на холсте, в дереве или на карте; в поле ввода работает само поле, кроме Ctrl+S, Ctrl+B и Ctrl+Alt+B',
    body: col(`${inp('', { s: 'm', label: 'Найти сочетание', ph: 'Найти действие или клавишу' })}
<div class="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-6" style="align-items:start">${col([KEY_GROUPS[0], KEY_GROUPS[2], KEY_GROUPS[3]].map(keyTable).join(''), 4)}${col([KEY_GROUPS[1], KEY_GROUPS[5]].map(keyTable).join(''), 4)}${col([KEY_GROUPS[4]].map(keyTable).join(''), 4)}</div>
${txt('Сочетания браузера и системы — Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+Tab, F5, F11, F12, Alt+F4 и другие — редактор не перехватывает и сочетанием участника не принимает.', 'body-s tone-muted')}`, 4),
    foot: btn('Закрыть', { v: 'primary', go: 'scene' }),
  }),
}));

// «Новое поле ▸ Текст» in the field pick (5.8): the field of the scenario is created and stands in the drawn frame.
add('field-new', 'Р1', 'поле на сцене: новое поле', state({
  id: 'field-new', left: left(tree({ sel: { scene: 'form', kind: 'scene' }, unplaced: ['num'] })),
  center: sceneCenter('form', {
    fields: true, fieldList: S.form.fields.filter((p) => p.field !== 'num'), faded: new Set(S.form.zones.map((z) => z.id)),
    extra: `<div class="tb-simed-field is-selected" style="${box(PICK.x, PICK.y, PICK.w, PICK.h)}">${HANDLES}</div>`,
  }, { tool: 4, fields: true, status: 'Место поля · 480 × 72' }),
  right: fieldNewPanel('form', [PICK.x, PICK.y, PICK.w, PICK.h]),
  overlay: dialog({
    size: 'm', title: 'Новое поле: текст', desc: 'Поле станет общим для сценария и встанет в нарисованную рамку на сцене «Карточка документа»',
    body: col(`${ff2('Название', inp('дата регистрации', { s: 'm', label: 'Название' }))}
${ff2('Кто заполняет', seg(['Участник с клавиатуры', 'Реакция сценария'], 0, { stretch: true, label: 'Кто заполняет' }))}
${txt('Верное значение, маску ввода и подсказку задают потом в свойствах поля.', 'body-s tone-muted')}`, 4),
    foot: `${btn('Отмена', { go: 'field-pick' })}${btn('Создать', { v: 'primary', icon: 'plus' })}`,
  }),
}));
// «+» of the «Поля» branch (owner, 2026-12-13): the kinds of a new field; the field is created in the scenario only, its
// places are put on the scenes afterwards with the tool «Место поля».
const FIELDS_SEL = { kind: 'fields' };
const fieldsPanel = phead('Сценарий', 'Поля');
add('tree-add-field', 'Р1', 'дерево: «+» у ветки «Поля»', state({
  id: 'tree-add-field', left: left(tree({ sel: FIELDS_SEL, scrollToSel: true })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: fieldsPanel,
  overlay: rowMenu('Новое поле', [
    cmItem('text-cursor-input', 'Текст', { go: 'field-new-tree' }), cmItem('square-check', 'Флажок', { go: 'field-new-tree' }),
    cmItem('circle-dot', 'Выбор', { go: 'field-new-tree' }),
  ]),
}));
// The window «Новое поле» opened from the tree: no frame was drawn, so the line under the title says where the place comes
// from; a «Флажок» has no «Кто заполняет», its note names what is set later (owner, 2026-12-13: a text per kind).
add('field-new-tree', 'Р1', 'поле сценария: новое из дерева', state({
  id: 'field-new-tree', left: left(tree({ sel: FIELDS_SEL, scrollToSel: true })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: fieldsPanel,
  overlay: dialog({
    size: 'm', title: 'Новое поле: флажок', desc: 'Поле станет общим для сценария. На сцену его ставит инструмент «Место поля»',
    body: col(`${ff2('Название', inp('с уведомлением', { s: 'm', label: 'Название' }))}
${txt('Верное значение и подсказку задают потом в свойствах поля.', 'body-s tone-muted')}`, 4),
    foot: `${btn('Отмена', { go: 'tree-add-field' })}${btn('Создать', { v: 'primary', icon: 'plus' })}`,
  }),
}));
// «…» of a field of the scenario (owner, 2026-12-13): removing it, as an operation is removed (8.16).
add('tree-menu-field-def', 'Р1', 'дерево: меню строки поля сценария', state({
  id: 'tree-menu-field-def', left: left(tree({ sel: { kind: 'field-def', id: 'num' }, scrollToSel: true })),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }),
  right: fieldDefPanel('num'),
  overlay: rowMenu('Действия с полем «рег. номер»', [cmItem('trash-2', 'Удалить поле', { meta: 'Delete', danger: true, go: 'field-delete' })]),
}));
// Removing a field the scenario refers to (owner, 2026-12-13): the references are listed and cleaned up in the same edit,
// as with an option (5.9) and an operation (8.16).
add('field-delete', 'Р1', 'поле сценария: удалить со ссылками', state({
  id: 'field-delete', left: left(tree({ sel: { kind: 'field-def', id: 'num' }, scrollToSel: true })),
  center: sceneCenter('form', { selField: 'num', fields: true, faded: new Set(S.form.zones.map((z) => z.id)) }, { fields: true }),
  right: fieldDefPanel('num'),
  overlay: dialog({
    size: 'm', icon: 'trash-2', tone: 'warning', title: 'Удалить поле «рег. номер»?',
    desc: 'На поле ссылаются 3 объекта сценария. После удаления ссылки уберутся. Действие отменяется Ctrl+Z.',
    body: col(`${refItem('Место поля на сцене «Карточка документа»', 'Место уберётся со сцены')}${refItem('Ctrl+S на сцене «Карточка документа», ветка 1', 'Строка условия с полем уберётся; ветка и её реакции останутся')}${refItem('Проверка цели «рег. номер»', 'Условие с полем уберётся — проверка без условий станет ошибкой проверок')}`, 3),
    foot: `${btn('Отмена', { go: 'tree-menu-field-def' })}${btn('Удалить', { v: 'destructive', icon: 'trash-2' })}`,
  }),
}));

// «Переместить в папку…» of an image in the gallery (12.8): the folder tree of the gallery and a new folder.
add('library-move', 'Р1', 'галерея: переместить в папку', state({
  id: 'library-move', head: r2head({ mode: 'gallery' }), left: libLeft,
  center: galleryTiles('screens', 'list'), right: galleryImagePanel('list', 'Экраны', LIST_KB),
  overlay: dialog({
    size: 'm', title: 'Переместить в папку', desc: 'Изображение «Входящие документы» сейчас в папке «Экраны»',
    body: col(`<div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__body">${folderTree('dialogs')}</div></div>
${row(btn('Новая папка', { v: 'ghost', s: 's', icon: 'folder-plus' }))}`, 3),
    foot: `${btn('Отмена', { go: 'library-menu' })}${btn('Переместить', { v: 'primary', icon: 'folder-input' })}`,
  }),
}));

// After «Заменить ▸ Из файла…» (12.11) the scene shows the new screenshot; the message offers to undo it.
add('replace-done', 'Р1', 'скриншот: заменён', state({
  id: 'replace-done', head: header({ save: 'dirty' }), left: left(tree({ sel: { scene: 'form', kind: 'el', id: 'bg' } })),
  center: sceneCenter('form', { selEl: 'bg', fields: true }, { fields: true }), right: elementPanel('form', 'bg'),
  overlay: `<div class="ou-toast-stack" style="bottom:calc(var(--ou-space-5) + var(--wf-size-36))"><div class="ou-toast ou-toast--success" role="status"><span class="ou-toast__ico">${ic('circle-check', 20)}</span><div class="ou-toast__body"><div class="ou-toast__title">Изображение заменено</div><div class="ou-toast__desc">Скриншот сцены «Карточка документа» — «Карточка документа, декабрь»</div></div><button type="button" class="ou-toast__action" onclick="showState(null,'replace-menu')">Отменить</button><button type="button" class="ou-toast__close" aria-label="Закрыть">${ic('x', 16)}</button></div></div>`,
}));

// «Заменить ▸ Из галереи…» (12.11, plan Э3-18): the image chooser — folders of the gallery on the left, the images of
// the open folder as tiles; the current screenshot is marked and cannot be chosen again. Same size — «Заменить» goes to
// 12.17; another size — to 12.12.
const pickTile = (id, o = {}) => {
  const m = MEDIA[id];
  const meta = o.current ? 'Сейчас на сцене' : `${m.w} × ${m.h}`;
  return `<div class="ou-file-tile tb-simed-tile${o.sel ? ' is-selected' : ''}"${o.sel ? ' aria-selected="true"' : ''}${o.current ? ' aria-disabled="true"' : ''} title="${o.current ? 'Этот скриншот уже на сцене' : `Двойной клик — ${o.verb ?? 'заменить'}`}"><div class="ou-file-tile__preview"><img src="${IMG(id)}" alt="" /></div><div class="ou-file-tile__name">${TITLES[id]}</div><div class="ou-file-tile__meta">${meta}</div></div>`;
};
add('replace-gallery', 'Р1', 'скриншот: из галереи', state({
  id: 'replace-gallery', left: left(tree({ sel: { scene: 'form', kind: 'el', id: 'bg' } })),
  center: sceneCenter('form', { selEl: 'bg', fields: true }, { fields: true }), right: elementPanel('form', 'bg'),
  overlay: dialog({
    size: 'l', title: 'Заменить скриншот из галереи', desc: 'Сцена «Карточка документа» · 1920 × 1200',
    body: `<div class="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-3"><div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__body">${folderTree('screens')}</div></div><div style="grid-column:span 2">${col(`<div class="tb-simed-tiles tb-simed-tiles--s">${['home', 'outgoing', 'list', 'form', 'done', 'deleted'].map((id) => pickTile(id, { sel: id === 'done', current: id === 'form' })).join('')}</div>
${txt('«Документ зарегистрирован» — 1920 × 1200, размер совпадает со сценой: скриншот заменится сразу', 'body-s tone-muted')}`, 3)}</div></div>`,
    foot: `${btn('Отмена', { go: 'replace-menu' })}${btn('Заменить', { v: 'primary', icon: 'replace', go: 'replace-done' })}`,
  }),
}));
// Firefox and Safari have no File System Access API (subsection 5.2): «Связать с папкой…» stays in place, disabled,
// and its tooltip says why and what is left instead (plan Э3-18).
add('library-folder-off', 'Р1', 'изображения: связь с папкой недоступна', state({
  id: 'library-folder-off',
  left: left(tree({ sel: { scene: 'form', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ open: ['screens', 'dialogs'] }), linkOff: 'Связь с папкой работает в Chrome, Edge и Яндекс Браузере. Здесь изображение можно заменить из файла или из буфера обмена' }),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
}));
// A file saved in the linked folder replaced the image in every scene (12.10, plan Э3-18): the message names the image
// and how many scenes show it, and offers to undo; it does not take the focus and goes away by itself.
add('library-folder-synced', 'Р1', 'галерея: обновлено из папки', state({
  id: 'library-folder-synced', head: header({ mode: 'gallery', save: 'dirty' }), left: libLeftLinked,
  center: galleryTiles('screens', 'list'),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
  overlay: `<div class="ou-toast-stack" style="bottom:calc(var(--ou-space-5) + var(--wf-size-36))"><div class="ou-toast ou-toast--info" role="status"><span class="ou-toast__ico">${ic('folder-sync', 20)}</span><div class="ou-toast__body"><div class="ou-toast__title">Изображение обновлено из папки</div><div class="ou-toast__desc">«Входящие документы» — во всех сценах, где оно стоит: 3</div></div><button type="button" class="ou-toast__action" onclick="showState(null,'library-folder')">Отменить</button><button type="button" class="ou-toast__close" aria-label="Закрыть">${ic('x', 16)}</button></div></div>`,
}));

// «Вставка ▸ Элемент ▸ Из галереи…» (4.17): the same chooser as 12.18; the chosen image becomes a new element at the
// point of the right click.
add('insert-gallery', 'Р1', 'вставка: элемент из галереи', state({
  id: 'insert-gallery', left: left(tree({ sel: { scene: 'list', kind: 'scene' } })),
  center: sceneCenter('list'), right: scenePanel('list'),
  overlay: dialog({
    size: 'l', title: 'Вставить элемент из галереи', desc: 'Сцена «Входящие»',
    body: `<div class="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-3"><div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__body">${folderTree('dialogs')}</div></div><div style="grid-column:span 2">${col(`<div class="tb-simed-tiles tb-simed-tiles--s">${['file-menu', 'delete-dialog', 'confirm-dialog'].map((id) => pickTile(id, { sel: id === 'file-menu', verb: 'вставить' })).join('')}</div>
${txt('«Меню „Файл“» — 402 × 276: встанет на сцену в точке клика, в своём размере', 'body-s tone-muted')}`, 3)}</div></div>`,
    foot: `${btn('Отмена', { go: 'canvas-menu-insert' })}${btn('Вставить', { v: 'primary', icon: 'plus', go: 'element' })}`,
  }),
}));
// Renaming an image in place (F2 on a tile, 12.3): the name already used in the folder is refused under the field.
const renameField = `<div class="ou-field ou-field--s ou-field--error tb-simed-rename"><div class="ou-field__box"><input class="ou-field__input" type="text" value="Исходящие" aria-label="Имя изображения" /></div><div class="ou-field__msg ou-field__msg--error">В папке уже есть изображение с таким именем</div></div>`;
const renameTiles = galleryTiles('screens', 'list');
const RENAME_NAME = '<div class="ou-file-tile__name">Входящие документы</div>';
if (renameTiles.split(RENAME_NAME).length !== 2) throw new Error('library-rename: tile name not unique');
add('library-rename', 'Р1', 'галерея: переименовать', state({
  id: 'library-rename', head: r2head({ mode: 'gallery' }), left: libLeft,
  center: renameTiles.replace(RENAME_NAME, renameField),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
}));
// «Новая папка» in the images part: the folder is made inside the selected folder, its name edited in place.
add('images-folder-new', 'Р1', 'изображения: новая папка', state({
  id: 'images-folder-new',
  left: left(tree({ sel: { scene: 'form', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ folder: 'dialogs', open: ['screens', 'dialogs'], newFolder: { parent: 'dialogs', value: 'Новая папка' } }) }),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
}));
// Right click on a folder row of the images part: what is done with a folder. A folder with images or subfolders is
// not deleted (as an image in use, decision Э3-16).
add('images-folder-menu', 'Р1', 'изображения: меню папки', state({
  id: 'images-folder-menu',
  left: left(tree({ sel: { scene: 'form', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ folder: 'dialogs', open: ['screens', 'dialogs'] }) }),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: cmAt([180, 852], 'Папка «Меню и окна»', [
    cmItem('layout-grid', 'Открыть в галерее', { go: 'library' }), cmDiv,
    cmItem('folder-plus', 'Новая папка', { go: 'images-folder-new' }), cmItem('upload', 'Загрузить изображения…', { go: 'upload' }), cmDiv,
    cmItem('pencil', 'Переименовать', { meta: 'F2' }), cmDiv,
    cmItem('trash-2', 'Удалить', { meta: 'Delete', danger: true, dis: 'В папке изображения, которые стоят в сценах: 6' }),
  ].join('')),
}));
// «Удалить» of a folder with images none of which stands in a scene (owner, 2026-12-13): the folder and its images go
// only after the author types the folder's name; a folder with an image in use is not deleted at all (decision Э3-16).
add('images-folder-delete', 'Р1', 'изображения: удалить папку', state({
  id: 'images-folder-delete',
  left: left(tree({ sel: { scene: 'form', kind: 'scene' } }), 'scenes', true, { images: imagesPane({ open: ['screens'], extra: { title: 'Черновики', count: 4, sel: true } }) }),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: dialog({
    size: 'm', icon: 'trash-2', tone: 'error', title: 'Удалить папку «Черновики»?',
    desc: 'В папке 4 изображения, ни одно не стоит в сценах. Они удалятся вместе с папкой.',
    body: ff('Чтобы подтвердить, введите имя папки', inp('Черн', { s: 'm', label: 'Имя папки' })),
    foot: `${btn('Отмена', { go: 'images-folder-menu' })}${btn('Удалить', { v: 'destructive', icon: 'trash-2', dis: true })}`,
  }),
}));
// «Заменить файл…» of an image (12.8): the file of the image is replaced in every scene that shows it; the message
// says how many and offers to undo.
add('library-replaced', 'Р1', 'галерея: файл заменён', state({
  id: 'library-replaced', head: header({ mode: 'gallery', save: 'dirty' }), left: libLeft,
  center: galleryTiles('screens', 'list'),
  right: galleryImagePanel('list', 'Экраны', LIST_KB),
  overlay: `<div class="ou-toast-stack" style="bottom:calc(var(--ou-space-5) + var(--wf-size-36))"><div class="ou-toast ou-toast--success" role="status"><span class="ou-toast__ico">${ic('circle-check', 20)}</span><div class="ou-toast__body"><div class="ou-toast__title">Файл изображения заменён</div><div class="ou-toast__desc">«Входящие документы» — во всех сценах, где оно стоит: 3</div></div><button type="button" class="ou-toast__action" onclick="showState(null,'library-menu')">Отменить</button><button type="button" class="ou-toast__close" aria-label="Закрыть">${ic('x', 16)}</button></div></div>`,
}));

// The link to the folder survived a reload, the browser's permission did not (owner, 2026-12-13): the editor remembers
// the folder and offers to resume; the browser asks for the permission on the click.
add('library-folder-paused', 'Р1', 'изображения: связь приостановлена', state({
  id: 'library-folder-paused',
  left: left(tree({ sel: { scene: 'list', kind: 'scene' } }), 'scenes', true, { linkPaused: true, images: imagesPane({ open: ['screens'], banner: `<div class="ou-banner ou-banner--warning ou-banner--sm" role="status"><span class="ou-banner__ico">${ic('folder-sync', 16)}</span><div class="ou-banner__body"><div class="ou-banner__title">Связь с папкой «Регистрация письма» приостановлена</div><div class="ou-banner__desc">Браузер просит заново разрешить доступ к папке</div>${row(`${btn('Возобновить', { v: 'secondary', s: 's', go: 'library-folder' })}${btn('Завершить', { v: 'ghost', s: 's', go: 'images-open' })}`, 'ou-stack--wrap')}</div></div>` }) }),
  center: sceneCenter('list'), right: scenePanel('list'),
}));

// «Файл › Загрузить…» (3.6): the file chooser of the system, then the question; a file the editor cannot read changes nothing.
add('load-confirm', 'Р1', 'загрузка: заменить сценарий', state({
  id: 'load-confirm', head: header({ save: 'unpublished', err: 0, warn: 2 }), left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: dialog({
    size: 'm', icon: 'file-up', tone: 'warning', title: 'Заменить сценарий содержимым файла?',
    desc: '«Регистрация входящего письма.scenario.zip» · 16 сцен · 13 изображений · 1 устройство',
    body: col(`${txt('Всё, что сейчас в окне, заменится сценарием из файла; изображения и шрифты файла добавятся в галерею.', 'body-s')}
${txt('Загруженное станет несохранёнными изменениями: участники получат его только после «Сохранить» и «Опубликовать». Вернуть прежний сценарий — Ctrl+Z.', 'body-s tone-muted')}`, 3),
    foot: `${btn('Отмена', { go: 'menu-file' })}${btn('Заменить', { v: 'primary', icon: 'replace' })}`,
  }),
}));
add('load-error', 'Р1', 'загрузка: файл не прочитан', state({
  id: 'load-error', left: left(tree({ sel: { scene: 'form', kind: 'scene' } })),
  center: sceneCenter('form', { fields: true }, { fields: true }), right: scenePanel('form'),
  overlay: dialog({
    size: 'm', icon: 'circle-x', tone: 'error', title: 'Файл не загружен',
    desc: '«Регистрация письма, октябрь.scenario.zip»',
    body: col(`<div class="ou-banner ou-banner--error ou-banner--sm"><span class="ou-banner__ico">${ic('circle-x', 16)}</span><div class="ou-banner__body"><div class="ou-banner__title">Сценарий старого формата, загрузите его заново</div><div class="ou-banner__desc">Файл выгружен из прежней версии редактора, и прочитать его нельзя. Соберите сценарий заново или выберите файл, выгруженный из этого окна.</div></div></div>
${txt('Сценарий в окне не изменился.', 'body-s tone-muted')}`, 3),
    foot: `${btn('Выбрать другой файл', { icon: 'upload' })}${btn('Закрыть', { v: 'primary', go: 'scene' })}`,
  }),
}));

/* ───────────────────────── Консоли (plan К0, decisions 127–139, 2026-12-22) ───────────────────────── */
// The console of the illustration stands on «Рабочий стол» over the «Лента событий» frame of the screenshot. Every state
// of the section draws the scenario tree with the «Консоли» node after «Поля» (decision 139).
const conLeft = (selCon, o = {}) => left(tree({ sel: o.sel ?? { kind: 'console' }, stages: true, focus: true, consoles: consoleNodes(selCon), consolePlaces: consolePlaceNodes(o.place), scrollToSel: o.scrollToSel }));
const HOME_FADED = new Set(S.home.zones.map((z) => z.id));
const homeCenter = (extra, toolOpts = {}) => sceneCenter('home', { faded: HOME_FADED, extra }, toolOpts);
const conIdle = (o = {}) => consoleView(BANNER, o);
add('consoles', 'К1', 'консоль: описание', state({
  id: 'consoles', head: r2head(), left: conLeft({ kind: 'console' }),
  center: homeCenter(conIdle(), { status: `Консоль «${CON.title}» стоит на 1 сцене: ${SCENE_TITLE.home}` }),
  right: consolePanel(),
}));
add('console-commands', 'К1', 'консоль: словарь команд', state({
  id: 'console-commands', head: r2head(), left: conLeft({ kind: 'console' }),
  center: homeCenter(conIdle(), { status: 'Наведена команда journalctl · справка — ниже списка' }),
  right: consolePanel({ open: 'commands', hover: 'journalctl' }),
}));
add('console-command', 'К1', 'консоль: команда с флагами', state({
  id: 'console-command', head: r2head(), left: conLeft({ kind: 'command', id: 'journalctl' }),
  center: homeCenter(consoleView([...BANNER, { in: 'journalctl -u sed-mail -n все' }, { err: 'journalctl: значение -n «все» не подходит: целое число от 1 до 1000' }, ...USAGE_JOURNAL]), { status: 'Образец: так плеер ответит на ошибку в команде' }),
  right: commandPanel(),
}));
add('console-subcommand', 'К1', 'консоль: подкоманда с аргументом', state({
  id: 'console-subcommand', head: r2head(), left: conLeft({ kind: 'command', id: 'systemctl/restart' }),
  center: homeCenter(conIdle(), { status: `Консоль «${CON.title}» стоит на 1 сцене: ${SCENE_TITLE.home}` }),
  right: subcommandPanel(),
}));
add('console-pattern', 'К1', 'консоль: команда по выражению', state({
  id: 'console-pattern', head: r2head(), left: conLeft({ kind: 'command', id: 'ping' }),
  center: homeCenter(conIdle(), { status: `Консоль «${CON.title}» стоит на 1 сцене: ${SCENE_TITLE.home}` }),
  right: patternPanel(),
}));
add('console-place', 'К1', 'консоль: место на сцене', state({
  id: 'console-place', head: r2head(), left: conLeft({}, { sel: { scene: 'home', kind: 'console-place' }, place: true }),
  // A selected place of a console adds «Открыть граф» to the toolbar (owner, 2026-12-22): the logic of the console is one
  // click away from the window that shows it.
  center: `<!--wf-ctx-extra:${encodeURIComponent(btn('Открыть граф', { v: 'ghost', icon: 'workflow', go: 'console-graph' }))}-->${homeCenter(conIdle({ selected: true }), { status: 'Выделено место консоли · тяните — сдвинуть · маркеры — размер · стрелки — 1 px, Shift — 10 px' })}`,
  right: placePanel(),
}));
const CON_CHECK_ROWS = [
  [ERR_I, 'Консоль «Консоль администратора», команда «systemctl»: имя подкоманды «restart» повторяется', btn('Консоли › systemctl › restart', { v: 'ghost', s: 's', go: 'console-subcommand' })],
  [ERR_I, 'Консоль «Консоль администратора», команда «journalctl»: у флага «-n, --lines» заданы и список значений, и правило — оставьте одно', btn('Консоли › journalctl', { v: 'ghost', s: 's', go: 'console-command' })],
  [ERR_I, 'Консоль «Консоль маршрутизатора», режим «Интерфейс»: у команды «exit» две стрелки без условий — оставьте одну или разведите условиями', btn('Консоли › Консоль маршрутизатора', { v: 'ghost', s: 's', go: 'console-graph' })],
  [ERR_I, 'Приглашение консоли «Консоль администратора»: поля «user» в сценарии нет', btn('Консоли › Консоль администратора', { v: 'ghost', s: 's', go: 'consoles' })],
  ...WARN_ROWS,
];
add('console-checks', 'К1', 'консоль: ошибки в проверках', state({
  id: 'console-checks', head: header({ sub: R2SUB, err: 4, warn: WARN_ROWS.length, save: 'dirty' }), left: conLeft({ kind: 'console' }),
  center: homeCenter(conIdle()),
  right: consolePanel(),
  dock: dock({ open: true, err: 4, warn: WARN_ROWS.length, list: problems(CON_CHECK_ROWS) }),
}));
/* The test run is the player (decision 127: the player draws the console): the states of the player live here. */
const CON_TASK = 'Почтовая служба СЭД не принимает письма. Найдите причину в журнале и перезапустите службу.';
const conRun = (o) => runState({ scene: 'home', vals: {}, task: CON_TASK, misses: '0', ...o });
const P0 = ['0:00', 'Вход: Рабочий стол', '', '', ''];
const cmdRow = (t, line, note, tone = 'accent', cost = '1') => [t, `Команда: ${line}`, tag(note, tone), 'клавиатура', cost];
/* An attribute the command changed: a row of its own under the command, only when the value became another one
   (owner, 2026-12-23); a fault — a line the console did not parse — costs nothing (result-format.md, section 9). */
const attrRow = (t, title, value) => [t, `Атрибут «${title}»: ${value}`, tag('записано', 'success'), '', ''];
add('run-console', 'К1', 'прогон: консоль', conRun({
  id: 'run-console', clock: '0:31', actions: 2,
  extra: consoleView([...BANNER, { in: 'systemctl status sed-mail' }, '[b]● sed-mail.service[/] — почтовая служба СЭД', '   Active: [err]failed[/] (код выхода 1) с 09:12', { in: 'journalctl -u sed-mail -n 3' }, '09:12:01 sed-mail[812]: [warn]очередь писем переполнена[/]', '09:12:02 sed-mail[812]: [err]не удалось открыть порт 25[/]', '09:12:02 systemd[1]: sed-mail.service: [err]failed[/]']),
  protocolRows: [P0, cmdRow('0:12', 'systemctl status sed-mail', 'Оболочка', 'neutral'), cmdRow('0:31', 'journalctl -u sed-mail -n 3', 'Оболочка', 'neutral')],
}));
add('run-console-usage', 'К1', 'прогон: консоль, ошибка в команде', conRun({
  id: 'run-console-usage', clock: '0:44', actions: 2,
  extra: consoleView([...BANNER, { in: 'systemclt status sed-mail' }, { err: 'systemclt: команда не найдена' }, { in: 'journalctl -u sed-mail -n все' }, { err: 'journalctl: значение -n «все» не подходит: целое число от 1 до 1000' }, ...USAGE_JOURNAL]),
  protocolRows: [P0, cmdRow('0:17', 'systemclt status sed-mail', 'не разобрана: команды нет', 'error', '—'), cmdRow('0:44', 'journalctl -u sed-mail -n все', 'не разобрана: правило', 'error', '—')],
}));
add('run-console-ask', 'К1', 'прогон: консоль, запрос пароля', conRun({
  id: 'run-console-ask', clock: '1:05', actions: 3,
  extra: consoleView([...BANNER, { in: 'sudo systemctl restart sed-mail' }, { ask: '[sudo] пароль для admin: ', value: '^C' }, { in: 'sudo systemctl restart sed-mail' }], { ask: '[sudo] пароль для admin: ' }),
  protocolRows: [P0, cmdRow('0:48', 'sudo systemctl restart sed-mail', 'Оболочка', 'neutral'), ['0:55', 'Ответ на запрос: отменён', tag('Ctrl+C', 'neutral'), 'клавиатура', '—'], cmdRow('1:05', 'sudo systemctl restart sed-mail', 'Оболочка', 'neutral')],
}));
add('run-console-tab', 'К1', 'прогон: консоль, дополнение по Tab', conRun({
  id: 'run-console-tab', clock: '0:09', actions: 3,
  extra: consoleView([...BANNER, { in: 'systemctl ' }, 'restart   status'], { typed: 'systemctl ' }),
  protocolRows: [P0, ['0:06', 'Клавиша: Tab', tag('дополнение', 'neutral'), 'клавиатура', '0,5'], ['0:08', 'Клавиша: Tab', tag('дополнение', 'neutral'), 'клавиатура', '0,5'], ['0:09', 'Клавиша: Tab', tag('дополнение', 'neutral'), 'клавиатура', '0,5']],
}));
add('run-console-busy', 'К1', 'прогон: консоль, идёт вывод', conRun({
  id: 'run-console-busy', clock: '1:31', actions: 4,
  extra: consoleView([...BANNER, { in: 'sudo systemctl restart sed-mail' }, { ask: '[sudo] пароль для admin: ' }, '[ok]служба sed-mail перезапущена[/]', { in: 'journalctl -u sed-mail -f' }, '09:14:00 sed-mail[901]: запуск службы', '09:14:01 sed-mail[901]: [ok]порт 25 открыт[/]'], { caret: false }),
  protocolRows: [P0, cmdRow('1:05', 'sudo systemctl restart sed-mail', 'Оболочка', 'neutral'), ['1:12', 'Ответ на запрос: скрыт', tag('верный', 'success'), 'клавиатура', '1'], attrRow('1:12', 'Служба перезапущена', 'да'), cmdRow('1:30', 'journalctl -u sed-mail -f', 'Оболочка', 'neutral')],
}));

/* The graph of a console session (owner, 2026-12-22, variant «А»): modes are nodes, commands that change the mode are
   arrows, commands on the spot write the result into fields of the scenario; the goal checks the fields. */
const gLeft = (sel, attr) => left(tree({ sel: { kind: 'console' }, stages: true, focus: true, consoles: consoleNodes() + routerNodes(sel), consolesCount: 2, attrs: routerAttrNodes(attr), attrsCount: RATTRS.length }));
add('console-graph', 'К1', 'консоль: граф сессии', state({
  id: 'console-graph', head: r2head(), left: gLeft({ kind: 'gstate', id: 'if' }),
  center: graphCenter(consoleGraph({ selState: 'if' }), { status: 'Выделен режим «Интерфейс» · двойной клик по пустому месту — новый режим · тяните от края режима — новый переход' }),
  right: gstatePanel(),
}));
// The same console read by command (owner, 2026-12-22): «Словарь» in the view switch of the console.
add('console-dict', 'К1', 'консоль: вид «Словарь»', state({
  id: 'console-dict', head: r2head({ noCanvas: true }), left: gLeft({ kind: 'gcmd', id: 'interface' }),
  center: graphCenter(consoleDict('interface'), { dict: true, status: 'Выделена команда «interface» · клик по режиму в строке — к стрелке или команде на графе' }),
  right: gdictPanel(),
}));
add('console-dict-scope', 'К1', 'консоль: добавить область действия', state({
  id: 'console-dict-scope', head: r2head({ noCanvas: true }), left: gLeft({ kind: 'gcmd', id: 'interface' }),
  center: graphCenter(consoleDict('interface'), { dict: true, status: 'Открыт список «Добавить область действия» команды «interface»' }),
  right: gdictPanel({ menu: true }),
}));
add('console-graph-edge', 'К1', 'консоль: переход по команде', state({
  id: 'console-graph-edge', head: r2head(), left: gLeft({ kind: 'gedge', id: 'interface' }),
  center: graphCenter(consoleGraph({ selEdge: 'interface' }), { status: 'Выделен переход «interface» · тяните конец стрелки на другой режим' }),
  right: gedgePanel(),
}));
add('console-graph-here', 'К1', 'консоль: команда пишет в поля', state({
  id: 'console-graph-here', head: r2head(), left: gLeft({ kind: 'ghere', id: 'if:ip address' }),
  center: graphCenter(consoleGraph({ selHere: 'if:ip address' }), { status: 'Выделена команда «ip address» в режиме «Интерфейс»' }),
  right: ghere(),
}));
add('console-attr', 'К1', 'консоль: атрибут системы', state({
  id: 'console-attr', head: r2head(), left: gLeft({}, 'ip0'),
  center: graphCenter(consoleGraph({ selHere: 'if:ip address' }), { status: 'Выделен атрибут «eth0: IP-адрес» · подсвечена команда, которая его пишет' }),
  right: gattrPanel(),
}));
add('console-print', 'К1', 'консоль: команда выводит текст', state({
  id: 'console-print', head: r2head(), left: gLeft({ kind: 'ghere', id: 'priv:show running-config' }),
  center: graphCenter(consoleGraph({ selHere: 'priv:show running-config' }), { status: 'Выделена команда «show running-config» в режиме «Привилегированный»' }),
  right: gprintPanel(),
}));
add('console-ask', 'К1', 'консоль: переход спрашивает пароль', state({
  id: 'console-ask', head: r2head(), left: gLeft({ kind: 'gedge', id: 'enable' }),
  center: graphCenter(consoleGraph({ selEdge: 'enable' }), { status: 'Выделен переход «enable» · он спрашивает пароль' }),
  right: gaskPanel(),
}));
add('console-graph-route', 'К1', 'консоль: цепочка маршрутом', state({
  id: 'console-graph-route', head: r2head(), left: gLeft({ kind: 'router' }),
  center: graphCenter(consoleGraph({ route: true }), { route: true, status: 'Слой маршрута «Настройка через консоль» · вехи 1–7 по порядку · остальное приглушено' }),
  right: groutePanel(),
}));
add('console-graph-route-ms', 'К2', 'консоль: условие вехи', state({
  id: 'console-graph-route-ms', head: r2head(), left: gLeft({ kind: 'router' }),
  center: graphCenter(consoleGraph({ route: true, selEdge: 'interface' }), { route: true, status: 'Слой маршрута «Настройка через консоль» · выделена веха 3 — interface, с условием' }),
  right: gmsPanel(),
}));
/* The run of the router console: the screen grows across modes, each line keeps the prompt it was typed under. */
const ROUTER_TASK = 'Настройте интерфейс eth0 маршрутизатора: адрес 10.0.0.1/24, включите его и сохраните конфигурацию.';
add('run-console-graph', 'К1', 'прогон: консоль, смена режимов', runState({
  id: 'run-console-graph', scene: 'home', vals: {}, task: ROUTER_TASK, misses: '1', clock: '1:18', actions: 8,
  extra: consoleView([
    'User Access Verification',
    { in: 'enable', p: 'router>' }, { ask: 'Password: ' },
    { in: 'configure terminal', p: 'router#' }, 'Enter configuration commands, one per line.  End with CNTL/Z.',
    { in: 'interface eth0', p: 'router(config)#' },
    { in: 'ip address 10.0.0.1 255.255.255.0', p: 'router(config-if)#' },
    { in: 'no shutdown', p: 'router(config-if)#' }, '[ok]%LINK-5-CHANGED: Interface eth0, changed state to up[/]',
    { in: 'write memory', p: 'router(config-if)#' }, { err: "% Invalid input detected at '^' marker." },
    { in: 'end', p: 'router(config-if)#' },
  ], { prompt: 'router#' }),
  protocolRows: [P0,
    // The mode changes on the answer, not on the command: a wrong password or Ctrl+C keeps the mode (owner, 2026-12-23).
    cmdRow('0:08', 'enable', 'Пользователь', 'neutral'), ['0:12', 'Ответ на запрос: скрыт → Привилегированный', tag('верный', 'success'), 'клавиатура', '1'],
    cmdRow('0:21', 'configure terminal', 'Привилегированный → Настройка'), cmdRow('0:30', 'interface eth0', 'Настройка → Интерфейс'), attrRow('0:30', 'Текущий интерфейс', 'eth0'),
    cmdRow('0:44', 'ip address 10.0.0.1 255.255.255.0', 'Интерфейс', 'neutral'), attrRow('0:44', 'eth0: IP-адрес', '10.0.0.1'), attrRow('0:44', 'eth0: Маска', '255.255.255.0'),
    cmdRow('0:52', 'no shutdown', 'Интерфейс', 'neutral'), attrRow('0:52', 'eth0: включён', 'да'),
    cmdRow('1:05', 'write memory', 'нет в режиме «Интерфейс»', 'error', '—'), cmdRow('1:18', 'end', 'Интерфейс → Привилегированный')],
}));


/* ───────────────────────── Step 10: scrolling (v2-design.md, subsection 1.4; decisions 108 and 111) ───────────────────────── */
// The directory of correspondents on «Карточка · справочник» is the illustration: in the system it is a long list in a
// dialog, so the element `dir-rows` scrolls inside the frame of the list, its panorama is 60 rows in two tiles, and the
// rows the task needs are zones inside it. Every state is built inside `withScroll`, which puts the element into the
// scene for the time of the build only (the accepted states drawing the same scene do not change).
const SCN = 'form-dir';
const SCROLL_HEAD = () => r2head();
const scrollTree = (sel, o = {}) => markScrollRow(tree({ sel: { scene: SCN, ...sel }, stages: true, focus: true, owners: { 'dir-romashka': PANO.id, 'dir-trade': PANO.id }, collapsed: ['start', 'save'], scrollToSel: true, ...o }));
const scrollLeft = (sel, o = {}) => left(scrollTree(sel, o));
/** Position at which «ООО «Ромашка»» stands whole at the bottom of the frame. */
const POS_ROM = rowY_(ROMASHKA) + ROW_H - PANO.frame[3];
function rowY_(i) { return i * ROW_H; }
const posText = (pos) => `${pos} из ${MAX_POS} px`;
/** Caption of the canvas with the scroll state of the element: the editor scrolls the frame by the wheel, as the player. */
const scrollCap = (pos, more = '') => row(`${ic(SCROLL_ICON, 14)}${txt(`Прокрутка «${PANO.id}»: ${posText(pos)}`, 'body-s tone-muted')}${ibtn('arrow-up-to-line', 'В начало панорамы', { s: 'xs' })}${btn('Развернуть панораму', { v: 'ghost', s: 's', icon: 'unfold-vertical', go: 'scroll-panorama' })}${more}`);
const scrollCenter = (pos, o = {}, toolOpts = {}) => sceneCenter(SCN, { ...scrollCanvas(pos, o), ...(o.canvas ?? {}) }, toolOpts, scrollCap(pos));
const tileRow = (t, i) => `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--img"><img class="tb-simed-thumb" src="${tileUrl(t)}" alt="" /></div><div class="ou-file__main"><div class="ou-file__name">${MEDIA_TITLES_SCROLL[t.id]}</div><div class="ou-file__meta">плитка ${i + 1} из ${PANO.tiles.length} · ${PANO.w} × ${t.h} · ${t.kb} КБ</div></div></div>`;
const MEDIA_TITLES_SCROLL = Object.fromEntries(PANO.tiles.map((t, i) => [t.id, `${PANO.name} · ${i + 1}`]));

/**
 * Properties of the scrolling element: the panorama instead of one image, the axis, the frame (the window of the scroll),
 * the position at the first show, the tiles, the zones inside.
 * @param {object} [o]
 * @param {number[]} [o.frame]
 * @param {string} [o.frameMsg]
 * @returns {string}
 */
function scrollElPanel(o = {}) {
  const pano = `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--img"><img class="tb-simed-thumb" src="${tileUrl(PANO.tiles[0])}" alt="" /></div><div class="ou-file__main"><div class="ou-file__name">${PANO.name}</div><div class="ou-file__meta">панорама ${PANO.w} × ${PANO.h} · плиток ${PANO.tiles.length}</div></div></div><div class="ou-stack ou-stack--gap-1 ou-stack--ai-start">${btn('Заменить панораму', { v: 'secondary', s: 's', icon: 'replace' })}${btn('Собрать панораму…', { v: 'ghost', s: 's', icon: 'images', go: 'scroll-stitch-pick' })}</div>`;
  const inside = SZONES.map((z) => row(`${ic('mouse-pointer-click', 14)}${txt(zt(z.id), 'body-s')}${grow}${txt(`y ${z.y}`, 'caption tone-muted')}${ibtn('arrow-right', 'Выделить зону', { s: 'xs', go: z.id === 'dir-romashka' ? 'scroll-zone' : undefined })}`)).join('');
  return `${phead(`${SCENE_TITLE[SCN]} › Элемент`, PANO.id)}
${ff('Изображение', pano)}
${ff('Прокрутка', seg(['Нет', 'По вертикали', 'По горизонтали'], 1, { stretch: true, label: 'Прокрутка' }), { desc: 'Изображение прокручивается внутри рамки по одной оси. В прогоне прокрутка — действие участника: колесо, полоса и клавиши до паузы 0,5 с — одна серия' })}
${ff('Рамка — окно прокрутки', xywh(o.frame ?? PANO.frame), { desc: 'Видимая часть панорамы на сцене. Маркеры рамки на холсте меняют её, не трогая панораму', msg: o.frameMsg, msgTone: 'warn' })}
${ff('Положение при первом показе', row(`${inp('0', { affix: 'Y', label: 'Положение при первом показе', w: 'var(--wf-size-120)' })}${txt('px панорамы · в начале', 'body-s tone-muted')}`), { desc: 'Сколько панорамы прокручено, когда элемент впервые появляется в прогоне. Дальше положение помнится до конца прогона, как видимость, и на соседних сценах с тем же элементом' })}
${ff('Плитки', col(PANO.tiles.map(tileRow).join(''), 1), { desc: 'Панорама хранится частями не длиннее 3840 px — лимит изображения. Плитки лежат в галерее, плеер подгружает их по мере прокрутки' })}
${ff(`Зоны внутри прокрутки: ${SZONES.length}`, col(inside, 1), { desc: 'Координаты зон — в панораме. Зона задействуется, только когда видна в рамке' })}
${sw('Скрыто', false, { desc: 'Скрытый элемент не виден участнику, пока его не покажет реакция' })}
${sw('Тень', false, { desc: 'Окно или меню поверх скриншота отбрасывает тень. Какую — задаёт «Вид информационной системы › Тень элементов»' })}`;
}

/**
 * Properties of a zone inside the scroll: the zone panel with the element it lies in and the positions it is seen at.
 * @param {string} id
 * @returns {string}
 */
function scrollZonePanel(id) {
  const z = SZONES.find((x) => x.id === id);
  const whole = [z.y + z.h - PANO.frame[3], z.y];
  const base = zonePanel(SCN, id, { owner: PANO.id, r2: true });
  return base
    .replace(`Зона двигается, показывается и скрывается вместе с элементом «${PANO.id}». Если элемент удалить, зона удалится с ним`,
      `Зона внутри прокрутки «${PANO.id}»: координаты — в панораме ${PANO.w} × ${PANO.h}, зона прокручивается с ней и задействуется, только когда видна в рамке. Целиком видна при положении ${whole[0]}–${whole[1]} px`)
    .replace('<span class="ou-formfield__lbl">Принадлежит элементу</span>', '<span class="ou-formfield__lbl">Лежит в элементе</span>');
}

withScroll(() => {
  // 18.1. A long image pasted onto the scene: the scroll is the first offer (decision 10 of the plan).
  const PASTE_FRAME = [PANO.frame[0], PANO.frame[1], PANO.frame[2], 1200 - PANO.frame[1]];
  const pasteView = canvas(SCN, { zones: false, ...scrollCanvas(0, { frame: PASTE_FRAME, beyond: true, zones: false, sel: true, tagText: 'Рамка: от точки вставки до края сцены' }) });
  add('scroll-paste-long', 'Ш10', 'прокрутка: вставка длинного изображения', state({
    id: 'scroll-paste-long', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'scene' }),
    center: sceneCenter(SCN, { ...scrollCanvas(0, { zones: false, bar: false }), elList: S[SCN].elements.filter((e) => e.id !== PANO.id), extra: '' }),
    right: scenePanel(SCN),
    overlay: dialog({
      size: 'l', icon: 'arrow-down-up', tone: 'info', title: 'Изображение длиннее сцены', desc: `Строки справочника.png — ${PANO.w} × ${PANO.h}, сцена — 1920 × 1200`,
      body: col(`${seg(['Прокручиваемый элемент', 'Вписать с полями', 'Растянуть с обрезкой'], 0, { stretch: true, label: 'Как вставить' })}
${pasteView}
${kv([['Прокрутка', 'по вертикали — изображение длиннее сцены по высоте'], ['Рамка', `${PASTE_FRAME[2]} × ${PASTE_FRAME[3]} от точки вставки до нижнего края сцены; подгоните её маркерами на холсте`], ['Плитки', `${PANO.tiles.length}: ${PANO.tiles.map((t) => `${PANO.w} × ${t.h}`).join(' и ')} — изображение длиннее 3840 px и ляжет в галерею частями`], ['Папка', 'Справочник']])}`, 4),
      foot: `${btn('Отмена', { go: 'scene' })}${btn('Вставить', { v: 'primary', icon: 'clipboard-paste', go: 'scroll-element' })}`,
    }),
  }));

  // 18.2. The scrolling element selected: the frame, the panorama faded past it, the bar of the player.
  add('scroll-element', 'Ш10', 'прокрутка: элемент', state({
    id: 'scroll-element', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'el', id: PANO.id }),
    center: scrollCenter(0, { sel: true, beyond: true, faded: new Set(SZONES.map((z) => z.id)) }),
    right: scrollElPanel(),
  }));

  // 18.4. A zone inside: the frame scrolled to «ООО «Ромашка»», the zone selected, its coordinates in the panorama.
  add('scroll-zone', 'Ш10', 'прокрутка: зона внутри', state({
    id: 'scroll-zone', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'zone', id: 'dir-romashka' }),
    center: scrollCenter(POS_ROM, { selZone: 'dir-romashka' }),
    right: scrollZonePanel('dir-romashka'),
  }));

  // 18.5. The panorama at full length: the editor shows it whole to mark many rows at once.
  const panoCrumbs = `<nav class="ou-crumbs" aria-label="Хлебные крошки"><ol class="ou-crumbs__list"><li class="ou-crumbs__item"><a class="ou-crumbs__crumb" href="#" onclick="showState(null,'scroll-zone');return false"><span class="ou-crumbs__label">${SCENE_TITLE[SCN]}</span></a></li><li aria-hidden="true" class="ou-crumbs__sep">${ic('chevron-right', 12)}</li><li class="ou-crumbs__item is-current"><span class="ou-crumbs__crumb" aria-current="page"><span class="ou-crumbs__label">Панорама «${PANO.id}»</span></span></li></ol></nav>`;
  add('scroll-panorama', 'Ш10', 'прокрутка: панорама целиком', state({
    id: 'scroll-panorama', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'zone', id: 'dir-romashka' }),
    center: `${tools({ tool: 1 })}${row(`${panoCrumbs}${grow}${btn('Вернуться к сцене', { v: 'ghost', s: 's', icon: 'arrow-left', go: 'scroll-zone' })}`)}<div class="wf-simed__view tb-simed-panoview">${panoColumn({ pos: POS_ROM, selZone: 'dir-romashka' })}</div>${row(`${txt(`Панорама ${PANO.w} × ${PANO.h} · плиток ${PANO.tiles.length} · рамкой отмечено, что видно на холсте · зоны рисуются здесь в координатах панорамы`, 'body-s tone-muted')}`)}`,
    right: scrollZonePanel('dir-romashka'),
  }));

  // 18.6. Screenshots of a stitching series: picked from files or the gallery, ordered by name.
  const SHOTS = [...Array(11).keys()].map((k) => k * 360).concat([MAX_POS]);
  const shotName = (i) => `Справочник ${String(i + 1).padStart(2, '0')}.png`;
  const shotRow = (i, o = {}) => `<div class="ou-file${o.off ? ' tb-simed-file--off' : ''}"><div class="ou-file__thumb ou-file__thumb--img"><img class="tb-simed-thumb" src="/docs/specs/sim-scenario/example/media/dir-dialog.png" alt="" /></div><div class="ou-file__main"><div class="ou-file__name">${o.name ?? shotName(i)}</div><div class="ou-file__meta">1920 × 1200${o.meta ? ` · ${o.meta}` : ''}</div>${o.warn ? tag(o.warn, 'warning') : ''}</div><div class="ou-file__actions">${o.warn ? ibtn('replace', 'Переснять: заменить файл кадра', { s: 'xs' }) : ''}${o.check === undefined ? ibtn('x', 'Убрать из серии') : chk('', o.check)}</div></div>`;
  add('scroll-stitch-pick', 'Ш10', 'прокрутка: скриншоты для склейки', state({
    id: 'scroll-stitch-pick', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'el', id: PANO.id }),
    center: scrollCenter(0, { sel: true }), right: scrollElPanel(),
    overlay: dialog({
      size: 'l', icon: 'images', tone: 'info', title: 'Собрать панораму из скриншотов', desc: `Для элемента «${PANO.id}» на сцене «${SCENE_TITLE[SCN]}»`,
      body: col(`${txt('Скриншоты одного экрана, снятые с прокруткой: каждый следующий — после прокрутки списка на часть, так, чтобы соседние кадры перекрывались. В сценарий попадёт только собранная панорама, сами скриншоты — нет', 'body-s')}
<div class="ou-banner ou-banner--info ou-banner--sm" role="note"><span class="ou-banner__ico">${ic('info', 16)}</span><div class="ou-banner__body"><div class="ou-banner__desc">Перед съёмкой уведите указатель со списка и отключите уведомления: что попало на кадр внутри списка, попадёт в панораму</div></div></div>
${row(`${btn('Добавить файлы', { v: 'secondary', s: 's', icon: 'upload' })}${btn('Из галереи', { v: 'ghost', s: 's', icon: 'images' })}${grow}${txt('порядок найдёт склейка по содержимому · перетащите, чтобы задать свой', 'caption tone-muted')}`)}
<div class="tb-simed-shotlist">${SHOTS.map((_, i) => shotRow(i)).join('')}</div>
${kv([['Скриншотов', String(SHOTS.length)], ['Ось склейки', 'определится по кадрам: по вертикали или по горизонтали']])}`, 4),
      foot: `${btn('Отмена', { go: 'scroll-element' })}${btn('Склеить', { v: 'primary', icon: 'arrow-right', go: 'scroll-stitch' })}`,
    }),
  }));

  // 18.7–18.8. The stitching window: the frames, the panorama with its seams, the found area and the selected seam.
  const seamsOf = (list, o = {}) => list.slice(1).map((p, i) => {
    const prev = list[i];
    const gap = p > prev + PANO.frame[3];
    const y = prev + PANO.frame[3];
    return { y: gap ? prev + PANO.frame[3] : y, label: `${o.names?.[i + 1] ?? `кадр ${i + 2}`}${gap ? ` · разрыв ${p - prev - PANO.frame[3]} px` : ` · сдвиг ${p - prev}`}`, tone: gap ? 'error' : o.warn === i + 1 ? 'warning' : undefined, sel: o.sel === i + 1 };
  });
  const stitchSide = (o) => col(`${ff('Имя панорамы', inp(PANO.name, { label: 'Имя панорамы' }))}
${ff('Ось', seg(['По вертикали', 'По горизонтали'], 0, { label: 'Ось склейки' }), { desc: 'Найдена по кадрам; по двум осям сразу склейки нет' })}
${ff('Прокручиваемая область', `${xywh(PANO.frame)}${o.noShot ? '' : `<div class="tb-simed-stitchshot">${shot(0, { marks: true })}</div>`}<div class="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--wrap">${tag('полоса прокрутки · меняется', 'warning')}${tag('заголовок таблицы · закреплён', 'info')}</div>`, { desc: 'Найдена по сдвигу строк, станет рамкой элемента. Полоса, закреплённый заголовок и мелкие изменения вне списка в склейку не входят' })}
${o.seam}`, 4);
  const stitchBody = (o) => `<div class="ou-lgrid ou-lgrid--gap-6 tb-simed-stitch" style="grid-template-columns:var(--wf-size-264) minmax(0,1fr) var(--wf-size-280);align-items:start">
${col(`${txt(`Кадры · ${o.count}`, 'body-s w-semibold')}${txt('по положению в панораме · перетащите, чтобы изменить порядок', 'caption tone-muted')}<div class="tb-simed-shotlist tb-simed-shotlist--tall">${o.frames}</div>`, 2)}
${col(`<div class="tb-simed-panoview tb-simed-panoview--dialog">${panoColumn({ seams: o.seams, zones: false, tilesCut: false, extra: o.extra })}</div>${row(`${zoomCtl('24 %', true)}${grow}${txt('швы тянут мышью', 'caption tone-muted')}`)}${txt(o.result, 'body-s w-semibold')}`, 2)}
${stitchSide(o)}
</div>`;
  const allFrames = SHOTS.map((p, i) => shotRow(i, { check: true, meta: i === 0 ? 'первый' : `сдвиг ${p - SHOTS[i - 1]}` })).join('');
  add('scroll-stitch', 'Ш10', 'прокрутка: склейка панорамы', state({
    id: 'scroll-stitch', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'el', id: PANO.id }),
    center: scrollCenter(0, { sel: true }), right: scrollElPanel(),
    overlay: dialog({
      size: 'xl', title: 'Склейка панорамы', desc: `${SHOTS.length} скриншотов · ${SCENE_TITLE[SCN]} · элемент «${PANO.id}»`,
      body: stitchBody({
        count: SHOTS.length, frames: allFrames, seams: seamsOf(SHOTS, { sel: 6 }),
        seam: ff('Шов кадров 6 и 7', col(`${row(`${inp('360', { affix: 'Сдвиг', label: 'Сдвиг шва', w: 'var(--wf-size-130)' })}${txt('px', 'body-s tone-muted')}${grow}${ibtn('rotate-ccw', 'Вернуть найденный сдвиг')}`)}${txt('перекрытие 72 px · совпадение строк 99 %', 'caption tone-muted')}`, 1)),
        result: `Панорама ${PANO.w} × ${PANO.h} · плиток ${PANO.tiles.length} · около ${PANO.tiles.reduce((n, t) => n + t.kb, 0)} КБ`,
      }),
      foot: `${btn('Отмена', { go: 'scroll-element' })}${btn('Создать элемент', { v: 'primary', icon: 'check', go: 'scroll-element' })}`,
    }),
  }));
  // The author skipped a position: frames 7 and 9 do not overlap; seam 3 → 4 matches two shifts equally.
  const GAPPED = SHOTS.filter((_, i) => i !== 7);
  const gapNames = GAPPED.map((p) => `кадр ${SHOTS.indexOf(p) + 1}`);
  const SPOT = { frame: 4, x: 600, y: SHOTS[4] + 160, w: 24, h: 24 };
  const gapFrames = GAPPED.map((p, i) => shotRow(SHOTS.indexOf(p), { check: true, warn: SHOTS.indexOf(p) === SPOT.frame ? `пятно ${SPOT.w} × ${SPOT.h} px` : undefined, meta: i === 0 ? 'первый' : p - GAPPED[i - 1] > PANO.frame[3] ? 'не перекрывается с предыдущим' : i === 3 ? 'сдвиг неоднозначен' : `сдвиг ${p - GAPPED[i - 1]}` })).join('');
  const gapY = GAPPED[6] + PANO.frame[3];
  const gapH = GAPPED[7] - gapY;
  const gapMark = `<div class="tb-simed-pano__gap" style="top:${((gapY / PANO.h) * 100).toFixed(3)}%;height:${((gapH / PANO.h) * 100).toFixed(3)}%" title="Нет кадра: ${gapH} px списка не сняты"></div><div class="tb-simed-pano__spot" style="left:${((SPOT.x / PANO.w) * 100).toFixed(3)}%;top:${((SPOT.y / PANO.h) * 100).toFixed(3)}%;width:${((SPOT.w / PANO.w) * 100).toFixed(3)}%;height:${((SPOT.h / PANO.h) * 100).toFixed(3)}%" title="Кадр 5: пятно ${SPOT.w} × ${SPOT.h} px не совпадает с соседними кадрами"><span>${tag('кадр 5 · пятно', 'warning')}</span></div>`;
  add('scroll-stitch-problem', 'Ш10', 'прокрутка: разрыв и неоднозначный шов', state({
    id: 'scroll-stitch-problem', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'el', id: PANO.id }),
    center: scrollCenter(0, { sel: true }), right: scrollElPanel(),
    overlay: dialog({
      size: 'xl', title: 'Склейка панорамы', desc: `${GAPPED.length} скриншотов · ${SCENE_TITLE[SCN]} · элемент «${PANO.id}»`,
      body: `<div class="ou-banner ou-banner--error ou-banner--sm" role="alert"><span class="ou-banner__ico">${ic('circle-x', 16)}</span><div class="ou-banner__body"><div class="ou-banner__title">Кадры 7 и 9 не перекрываются: ${gapH} px списка не сняты</div><div class="ou-banner__desc">Добавьте скриншот между ними. Шов 3 и 4 неоднозначен; на кадре 5 пятно вне перекрытия — курсор? Переснимите кадр</div></div><div class="ou-banner__actions">${btn('Добавить файлы', { v: 'ghost', s: 's', icon: 'upload' })}</div></div>
${stitchBody({
        count: GAPPED.length, frames: gapFrames, noShot: true, seams: seamsOf(GAPPED, { names: gapNames, warn: 3, sel: 3 }), extra: gapMark,
        seam: ff('Шов кадров 3 и 4', seg(['360 px · 97 %', '432 px · 96 %', 'Вручную'], 0, { label: 'Сдвиг шва' }), { msg: 'Два сдвига совпадают почти одинаково (похожие строки или сжатие JPEG): выберите верный по панораме', msgTone: 'warn' }),
        result: 'Панорама не собрана: разрыв между кадрами 7 и 9',
      })}`,
      foot: `${btn('Отмена', { go: 'scroll-element' })}<span title="Сначала устраните разрыв между кадрами 7 и 9">${btn('Создать элемент', { v: 'primary', icon: 'check', dis: true })}</span>`,
    }),
  }));

  // 18.15. A recorded series: file names do not follow the scroll, one frame was taken while the list was repainting —
  // an extra frame between 0002 and 0004, which overlap without it. The window counts the frames in the stitch.
  // The list stands in the order the content gives; the torn frame keeps its found place but stays out of the stitch.
  const REC = [1, 2, 4, 6, 5, 7, 8, 9, 10, 11, 13, 12];
  const TORN = { after: 1, name: '0003.png' };
  const recName = (n) => `${String(n).padStart(4, '0')}.png`;
  const recFrames = SHOTS.map((p, i) => shotRow(i, { check: true, name: recName(REC[i]), meta: i === 0 ? 'первый' : `сдвиг ${p - SHOTS[i - 1]}` })
    + (i === TORN.after ? shotRow(i, { off: true, check: false, name: TORN.name, warn: 'снят посреди перерисовки' }) : '')).join('');
  add('scroll-stitch-order', 'Ш10', 'прокрутка: порядок по содержимому и рваный кадр', state({
    id: 'scroll-stitch-order', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'el', id: PANO.id }),
    center: scrollCenter(0, { sel: true }), right: scrollElPanel(),
    overlay: dialog({
      size: 'xl', title: 'Склейка панорамы', desc: `${SHOTS.length} скриншотов · ${SCENE_TITLE[SCN]} · элемент «${PANO.id}»`,
      body: `<div class="ou-banner ou-banner--info ou-banner--sm" role="note"><span class="ou-banner__ico">${ic('info', 16)}</span><div class="ou-banner__body"><div class="ou-banner__desc">Кадры расставлены по содержимому: 0005 и 0006, 0012 и 0013 названы не в том порядке, в каком снимался список. Кадр 0003 снят посреди перерисовки — в склейку не взят</div></div></div>
${stitchBody({
        count: SHOTS.length + 1, frames: recFrames, seams: seamsOf(SHOTS, { names: REC.map((n) => `кадр ${recName(n).slice(0, 4)}`) }),
        seam: ff(`Кадр ${TORN.name.slice(0, 4)}`, col(`${txt('Части кадра сдвинуты по-разному: слева — на 180 px от кадра 0002, справа — на 144 px. Система перерисовывала список, пока снимался кадр, и в панораме строки разошлись бы', 'body-s')}${txt('Кадр не в склейке; отметка вернёт его, если он нужен', 'caption tone-muted')}`, 1)),
        result: `Панорама ${PANO.w} × ${PANO.h} · плиток ${PANO.tiles.length} · около ${PANO.tiles.reduce((n, t) => n + t.kb, 0)} КБ`,
      })}`,
      foot: `${btn('Отмена', { go: 'scroll-element' })}${btn('Создать элемент', { v: 'primary', icon: 'check', go: 'scroll-element' })}`,
    }),
  }));

  // 18.9. The tiles in the gallery: ordinary images of the folder, parts of one panorama.
  const dir = FOLDERS.find((f) => f.id === 'dir');
  const savedItems = dir.items;
  dir.items = [...dir.items, ...PANO.tiles.map((t) => t.id)];
  Object.assign(MEDIA_TITLES, MEDIA_TITLES_SCROLL);
  try {
    const t0 = PANO.tiles[0];
    const tilePanel = `${phead('Изображения › Справочник', MEDIA_TITLES_SCROLL[t0.id])}
${txt(`${PANO.w} × ${t0.h} · ${t0.kb} КБ · PNG`, 'body-s tone-muted')}
${ff('Имя', inp(MEDIA_TITLES_SCROLL[t0.id], { label: 'Имя' }))}
${ff('Папка', sel('Меню и окна › Справочник', ['Без папки', 'Экраны', 'Меню и окна', 'Меню и окна › Справочник'], { label: 'Папка' }))}
${ff('Часть панорамы', col(`${row(`${ic(SCROLL_ICON, 14)}${txt(`Плитка 1 из ${PANO.tiles.length} элемента «${PANO.id}», сцена «${SCENE_TITLE[SCN]}»`, 'body-s')}`)}${btn('Открыть элемент', { v: 'ghost', s: 's', icon: 'arrow-right', go: 'scroll-element' })}`, 1), { desc: 'Плитки не вырезают и не заменяют по одной: панорама меняется целиком — «Заменить панораму» или «Собрать панораму…» в свойствах элемента' })}
${row(`${btn('Вырезать фрагмент', { v: 'secondary', s: 's', icon: 'crop', dis: true })}${btn('Заменить файл', { v: 'ghost', s: 's', icon: 'replace', dis: true })}`)}
<span title="Плитка удаляется вместе со своим элементом">${btn('Удалить', { v: 'ghost', s: 's', icon: 'trash-2', dis: true })}</span>`;
    add('scroll-tiles', 'Ш10', 'прокрутка: плитки в галерее', state({
      id: 'scroll-tiles', head: r2head({ mode: 'gallery' }),
      left: left(scrollTree({ kind: 'scene' }), 'scenes', true, { images: imagesPane({ folder: 'dir', sel: t0.id, open: ['dialogs', 'dir'] }) }),
      center: galleryTiles('dir', t0.id, { view: 'm' }), right: tilePanel,
    }));
  } finally {
    dir.items = savedItems;
    for (const k of Object.keys(MEDIA_TITLES_SCROLL)) delete MEDIA_TITLES[k];
  }

  // 18.10. A context menu on the scrolling list (decision 111): one place on the element for every row, an override at
  // the row the task needs.
  const zStage = (z, pos) => PANO.frame[1] + z.y - pos;
  const romY = zStage(SZONES[0], POS_ROM);
  const MENU_AT = [900, romY + 36];
  const ctxPanel = `${phead(`${SCENE_TITLE[SCN]} › Место меню`, ROW_MENU.title)}
${ff('Описание', row(`${txt(`${ROW_MENU.title} · пунктов ${ROW_MENU.items.length}`, 'body-s')}${grow}${btn('Открыть описание', { v: 'ghost', s: 's', icon: 'arrow-right' })}`))}
${ff('Открывается на', `<div class="ou-stack ou-stack--row ou-stack--gap-1 ou-stack--wrap"><span class="ou-chip ou-chip--s ou-chip--removable"><span class="ou-chip__icon">${ic(SCROLL_ICON, 14)}</span><button type="button" class="ou-chip__action">${PANO.id} · все строки</button><button type="button" class="ou-chip__close" aria-label="Убрать объект">${ic('x', 10)}</button></span></div>${btn('Добавить объект', { v: 'ghost', s: 's', icon: 'plus' })}`, { desc: 'Меню на прокручиваемом элементе действует на все его строки. Открывается у указателя и ограничено краем сцены, а не рамкой' })}
${ff('Реакции пунктов на всех строках', grid(['Пункт', 'Реакция'], ROW_MENU.items.map((it) => [txt(it.t, 'body-s'), txt(it.fx ?? 'по описанию: только закрывает меню', it.fx ? 'body-s' : 'body-s tone-muted')])))}
${ff('Своё у строк', card(row(`${ic('mouse-pointer-click', 14)}${txt(zt('dir-romashka'), 'body-s w-semibold')}${grow}${ibtn('x', 'Убрать переопределение', { s: 'xs' })}`), col(`${row(`${txt('Выбрать', 'body-s w-semibold')}${grow}${ibtn('arrow-right', 'Открыть во вкладке «Реакции»', { s: 'xs' })}`)}${txt(`Вписать: Корреспондент = ООО «Ромашка», перейти: ${SCENE_TITLE.form}`, 'body-s')}${txt('Остальные пункты — как на всех строках', 'caption tone-muted')}`, 1)) + btn('Переопределить у строки', { v: 'ghost', s: 's', icon: 'plus' }), { desc: 'Строка-зона внутри прокрутки переопределяет реакции пунктов; остальные строки ведут себя по месту на элементе' })}
${ff('Выделение строки', txt('Правый клик выделяет строку её видом в фокусе — «Своё изображение» в свойствах зоны. Нет своего изображения — строка не выделяется', 'body-s'))}
${ff('Открытие и закрытие', txt('Правый клик — 1; Shift+F10 на строке в фокусе — 0,5. Колесо и любая прокрутка при открытом меню закрывают его — лишний шаг, 0,5', 'body-s'))}`;
  add('scroll-context', 'Ш10', 'прокрутка: контекстное меню строк', state({
    id: 'scroll-context', head: SCROLL_HEAD(), left: scrollLeft({ kind: 'place' }, { menuPlaces: node({ label: `${ROW_MENU.title} · на «${PANO.id}»`, icon: 'square-mouse-pointer', sel: true }), menuPlacesCount: 1 }),
    center: scrollCenter(POS_ROM, { faded: new Set(['dir-trade']), extra: `<div class="tb-simed-group" style="${box(...PANO.frame)}"><span class="tb-simed-group__tag">${tag(`Открывается на: ${PANO.id} · все строки`, 'info')}</span></div>${scrollRowMenu(...MENU_AT)}${pointer(...MENU_AT)}` }, { status: `Образец: правый клик по строке «ООО «Ромашка»» · в плеере меню открывается у указателя` }),
    right: ctxPanel,
  }));

  // 18.11. Checks of scrolling.
  const SCROLL_PROBLEMS = problems([
    [ERR_I, `Зона «${zt('dir-trade')}» на сцене «${SCENE_TITLE[SCN]}» выходит за край панорамы «${PANO.id}»: панорама ${PANO.w} × ${PANO.h}, зона до y ${PANO.h + 48}`, btn(`${SCENE_TITLE[SCN]} › ${zt('dir-trade')}`, { v: 'ghost', s: 's', go: 'scroll-zone' })],
    [ERR_I, `Элемент «${PANO.id}» на сцене «${SCENE_TITLE[SCN]}»: плитка 2 шириной 880 px — у всех плиток панорамы одна ширина, ${PANO.w} px`, btn(`${SCENE_TITLE[SCN]} › ${PANO.id}`, { v: 'ghost', s: 's', go: 'scroll-element' })],
    [ERR_I, `Поле «Корреспондент» на сцене «${SCENE_TITLE[SCN]}» лежит в прокручиваемом элементе «${PANO.id}»: внутри прокрутки бывают только зоны`, btn(`${SCENE_TITLE[SCN]} › Корреспондент`, { v: 'ghost', s: 's' })],
    [WARN_I, `Элемент «list» на сцене «${SCENE_TITLE['form-exec']}»: изображение не длиннее рамки — прокручивать нечего`, btn(`${SCENE_TITLE['form-exec']} › list`, { v: 'ghost', s: 's', go: 'scroll-element-short' })],
    [WARN_I, `Зона «Выбрать строку» на сцене «${SCENE_TITLE[SCN]}» лежит на прокручиваемом элементе «${PANO.id}», но не внутри него: список под ней прокрутится, а зона останется на месте. Положите её в прокрутку: «Принадлежит элементу» в свойствах зоны`, btn(`${SCENE_TITLE[SCN]} › Выбрать строку`, { v: 'ghost', s: 's' })],
  ]);
  add('scroll-checks', 'Ш10', 'прокрутка: проверки', state({
    id: 'scroll-checks', head: header({ sub: R2SUB, err: 3, warn: 2, save: 'dirty' }), left: scrollLeft({ kind: 'el', id: PANO.id }),
    center: scrollCenter(0, { sel: true }), right: scrollElPanel(),
    dock: dock({ open: true, err: 3, warn: 2, list: SCROLL_PROBLEMS }),
  }));

  // 18.12–18.13. The test run: the player scrolls the list; a series is one action with its length and cost.
  // The element is named by its id, as in the checks (card 18.11): an element has no title of its own, and the name
  // of the panorama is only the prefix of its tiles' titles (card 18.12).
  const series = (t, dir, screens, via, cost) => [t, `Прокрутка «${PANO.id}» ${dir} · ${screens} экрана`, tag('прокрутка', 'neutral'), via, cost];
  const RUN_ROWS = [
    ['0:00', `Вход: ${SCENE_TITLE.home}`, '', '', ''],
    ['0:03', '«Входящие»', tag('путь', 'accent'), 'мышь', '1'],
    ['0:08', '«Файл»', tag('веха маршрута', 'accent'), 'мышь', '1'],
    ['0:10', '«Создать входящий»', tag('веха маршрута', 'accent'), 'клавиатура', '0,5'],
    ['0:15', '«… корреспондент»', tag('путь', 'accent'), 'мышь', '1'],
    series('0:18', 'вниз', '3,3', 'колесо', '1,33'),
    series('0:22', 'вверх', '0,6', 'колесо', '0,64'),
    series('0:25', 'вниз', '1,6', 'полоса', '0,89'),
  ];
  add('run-scroll', 'Ш10', 'прогон: прокрутка списка', runState({
    id: 'run-scroll', scene: SCN, vals: {}, clock: '0:27', protocolRows: RUN_ROWS, actions: 7, misses: '0',
    canvasOpts: scrollCanvas(POS_ROM, { zones: false, barActive: true }),
    result: `<div class="ou-banner ou-banner--info ou-banner--sm" role="note"><span class="ou-banner__ico">${ic(SCROLL_ICON, 16)}</span><div class="ou-banner__body"><div class="ou-banner__title">Серия прокрутки — одно действие</div><div class="ou-banner__desc">Колесо, полоса и клавиши до паузы 0,5 с или до другого действия. Цена — 0,5 за серию и 0,25 за экран пройденного пути</div></div></div>`,
  }));
  const hintBox = `<div class="tb-simed-runhint" style="${box(...PANO.frame)}" aria-hidden="true"></div><div class="tb-simed-runhint__bubble" style="${box(1430, PANO.frame[1], 460, 220)}"><b>Подсказка</b><span>${SZONES[0].hint}. Строка ниже — прокрутите список</span></div>`;
  add('run-scroll-hint', 'Ш10', 'прогон: подсказка к строке за прокруткой', runState({
    // Misses and the hint are not actions (`isRunAction`): four steps of the path and «Поиск»; two misses in the rows (card 18.13).
    id: 'run-scroll-hint', scene: SCN, vals: {}, clock: '0:34', actions: 5, misses: '2', hints: '1',
    protocolRows: [...RUN_ROWS.slice(0, 5), ['0:19', 'Мимо зон', tag('промах', 'error'), 'мышь', '1'], ['0:24', '«Поиск»', tag('лишний шаг', 'neutral'), 'мышь', '1'], ['0:30', 'Мимо зон', tag('промах', 'error'), 'мышь', '1'], ['0:30', 'Подсказка', tag('подсказка', 'warning'), '', '']],
    canvasOpts: scrollCanvas(0, { zones: false }), extra: hintBox,
  }));

  // 18.14. The second level of the map: a milestone on a zone inside the scroll; the frame is scrolled to it.
  const create = ROUTES.find((r) => r.id === 'create');
  const flagAt = [PANO.frame[0] + PANO.frame[2] - 64, romY + 20];
  const msFlag = `<span class="tb-simed-msflag is-selected" style="${box(flagAt[0], flagAt[1], 32, 32)};--rc:${create.color}" title="${create.title}: веха «${zt('dir-romashka')}»">${ic('flag', 14)}</span>`;
  const msScrollPanel = `${phead(`Маршрут «${create.title}» › Веха`, `Клик «${zt('dir-romashka')}»`)}
${ff('Засчитана, если', txt('Событие произошло', 'body-s'))}
${ff('Способ', sel('Любой', ['Любой', 'Мышь', 'Клавиатура'], { label: 'Способ' }))}
${ff('Где', col(`${row(`${ic(SCROLL_ICON, 14)}${txt(`Зона внутри прокрутки «${PANO.id}»`, 'body-s')}`)}${txt('Рамка на карте прокручивается к вехе, когда её выделяют. Колесо над рамкой и полоса листают панораму, вехи других строк видны при прокрутке', 'caption tone-muted')}`, 1))}
${ff('Цена в оптимуме', txt('Прямая прокрутка до строки: 0,5 за серию и 0,25 за экран — с начала списка 4,3 экрана, 1,58', 'body-s'))}`;
  // The map has no panorama laid whole (card 18.5 is a mode of the scene canvas): its caption gives the position of the
  // frame with «В начало панорамы», and the milestones the frame hides, when there are any (card 18.14).
  const mapScrollCap = (pos, hidden = 0) => row(`${ic(SCROLL_ICON, 14)}${txt(`Прокрутка «${PANO.id}»: ${posText(pos)}${hidden ? ` · вех за краем рамки: ${hidden}` : ''}`, 'body-s tone-muted')}${ibtn('arrow-up-to-line', 'В начало панорамы', { s: 'xs' })}`);
  add('scene-ms-scroll', 'Ш10', 'карта: веха внутри прокрутки', state({
    id: 'scene-ms-scroll', head: r2head({ mode: 'map' }), left: left(tree({ sel: { kind: 'route', id: 'create' }, stages: true, focus: true })),
    center: `${layersRow(['file', 'keys'], SCENE_TITLE[SCN])}${sceneCenter(SCN, { ...scrollCanvas(POS_ROM, { faded: new Set(['dir-trade']), extra: msFlag }) }, {}, mapScrollCap(POS_ROM))}`,
    right: msScrollPanel,
  }));
});

// 18.3. Scroll switched on at an element whose image is not longer than its frame: nothing to scroll.
{
  const ex = S['form-exec'].elements.find((e) => e.id === 'list');
  const after = ff('Прокрутка', seg(['Нет', 'По вертикали', 'По горизонтали'], 1, { stretch: true, label: 'Прокрутка' }), { msg: `Изображение ${MEDIA[ex.media].w} × ${MEDIA[ex.media].h} не длиннее рамки — прокручивать нечего. Уменьшите рамку маркерами на холсте или замените изображение панорамой`, msgTone: 'warn' });
  add('scroll-element-short', 'Ш10', 'прокрутка: прокручивать нечего', state({
    id: 'scroll-element-short', head: r2head(), left: left(tree({ sel: { scene: 'form-exec', kind: 'el', id: 'list' }, stages: true, focus: true, collapsed: ['start', 'save'], scrollToSel: true })),
    center: sceneCenter('form-exec', { selEl: 'list', faded: new Set(S['form-exec'].zones.map((z) => z.id)) }),
    right: elementPanel('form-exec', 'list', { after: `${btn('Собрать панораму…', { v: 'ghost', s: 's', icon: 'images' })}${after}` }),
  }));
}

const SECTIONS = [
  ['Начало', ['empty', 'empty-loaded']],
  ['Окно и дерево', ['panels-hidden', 'pane-collapsed', 'tree-add', 'tree-menu', 'tree-drag', 'menu-file', 'menu-edit', 'menu-view', 'menu-insert', 'insert-place-scene', 'insert-place-stage', 'menu-scenario', 'tree-menu-zone', 'tree-menu-element', 'tree-menu-field', 'tree-menu-route', 'menu-help', 'keys-help', 'tree-add-field', 'tree-menu-field-def', 'tree-menu-key', 'tree-menu-operation', 'tree-menu-check', 'tree-menu-menu', 'toolbar-narrow', 'toolbar-narrow-map', 'toolbar-narrow-1280', 'toolbar-more']],
  ['Холст', ['scene', 'zone', 'polygon', 'element', 'element-affects', 'zone-element', 'polygon-edit', 'polygon-vertex-drag', 'polygon-vertex-min', 'polygon-vertex-menu', 'element-delete', 'canvas-menu-object', 'canvas-menu-empty', 'polygon-edge-menu', 'canvas-menu-element', 'canvas-marquee', 'canvas-menu-insert', 'insert-gallery', 'element-error', 'canvas-drop-file']],
  ['Поля', ['field-def', 'field-def-choice', 'field-option-delete', 'field-def-check', 'field', 'field-choice', 'field-check', 'field-list', 'field-pick', 'field-new', 'field-new-tree', 'field-delete', 'field-list-frame', 'field-new-look', 'field-def-placeholder', 'field-mark-fit']],
  ['Реакции', ['reactions-add', 'zone-cond', 'reactions-kinds', 'reactions-add-case', 'reactions-edit-fx', 'reactions', 'field-commit', 'reactions-choice', 'reactions-hover', 'end-finish', 'end', 'end-cond', 'reactions-op', 'reactions-op-new', 'reactions-event-menu', 'scene-exits', 'scene-exit-sel', 'scene-exit-drag', 'scene-exit-pick', 'scene-exit-move', 'scene-exit-branch']],
  ['Клавиатура', ['key', 'focus-order', 'menu-bar', 'group', 'menu-pick', 'cost', 'menu-desc', 'menu-context', 'menu-frame-edit', 'key-record', 'focus-order-clicks', 'menu-context-object']],
  ['Сценарий и цель', ['scenario', 'scenario-settings', 'scenario-settings-research', 'goal-check', 'research', 'stage', 'look', 'look-pick', 'look-fonts', 'look-font-pick', 'look-font-custom', 'field-inherit', 'operation-def', 'goal-check-multi', 'goal', 'operation-delete', 'goal-empty', 'look-font-edit', 'stage-delete', 'research-finale-new', 'look-placeholder']],
  ['Устройства', ['device', 'devices', 'device-start', 'devices-two', 'device-copy', 'device-copied', 'scene-mirror', 'paste-recalc', 'paste-clear', 'device-preset', 'device-custom']],
  ['Маршруты и карта', ['routes', 'routes-empty', 'route-new', 'route-first-link', 'route-first-path', 'route-edit', 'map', 'map-select', 'map-link-sel', 'map-link', 'map-link-menu', 'map-opt', 'map-zoom', 'map-routes-off', 'scene-ms', 'scene-ms-place', 'scene-ms-trap', 'scene-ms-draw', 'scene-ms-enter', 'scene-ms-link', 'scene-ms-fail', 'scene-ms-menu', 'scene-ms-menu-folded', 'map-link-action', 'scene-ms-all', 'scene-ms-final', 'scene-ms-key', 'scene-ms-final-event', 'map-transitions', 'map-transitions-scene', 'map-transitions-sel', 'scene-ms-transitions', 'map-transitions-filter', 'map-transitions-filtered', 'map-transitions-check', 'map-mini-narrow']],
  ['Прогон', ['run-device', 'run', 'run-done', 'run-axes', 'run-research', 'run-replay', 'route-record', 'run-context']],
  ['Изображения', ['images-open', 'images-drag', 'library', 'upload-drop', 'upload', 'library-view', 'library-small', 'library-menu', 'library-preview', 'library-folder', 'replace-menu', 'replace-size', 'fragment', 'fragment-menu', 'fragment-mark', 'library-move', 'replace-done', 'replace-gallery', 'library-folder-off', 'library-folder-synced', 'library-rename', 'images-folder-new', 'images-folder-menu', 'library-replaced', 'images-folder-delete', 'library-folder-paused', 'fragment-polygon', 'fragment-mark-size']],
  ['Консоли', ['consoles', 'console-commands', 'console-command', 'console-subcommand', 'console-pattern', 'console-graph', 'console-dict', 'console-dict-scope', 'console-graph-edge', 'console-graph-here', 'console-attr', 'console-print', 'console-ask', 'console-graph-route', 'console-graph-route-ms', 'console-place', 'console-checks', 'run-console-graph', 'run-console', 'run-console-usage', 'run-console-ask', 'run-console-tab', 'run-console-busy']],
  ['Прокрутка', ['scroll-paste-long', 'scroll-element', 'scroll-element-short', 'scroll-zone', 'scroll-panorama', 'scroll-stitch-pick', 'scroll-stitch', 'scroll-stitch-problem', 'scroll-stitch-order', 'scroll-tiles', 'scroll-context', 'scroll-checks', 'run-scroll', 'run-scroll-hint', 'scene-ms-scroll']],
  ['Проверки и сохранение', ['checks', 'checks-clean', 'save-dirty', 'save-unpublished', 'save-close', 'save-revert', 'restore', 'conflict', 'load-confirm', 'load-error']],
];
const LABEL = {
  'panels-hidden': 'окно: панели свёрнуты', 'tree-menu': 'дерево: меню строки', 'menu-file': 'меню редактора: Файл',
  'menu-edit': 'меню редактора: Правка', 'menu-view': 'меню редактора: Вид', 'menu-insert': 'меню редактора: Вставка', 'insert-place-scene': 'вставка: место сцены', 'insert-place-stage': 'вставка: место этапа', polygon: 'зона: многоугольник',
  'field-def': 'поле сценария: текст', 'field-option-delete': 'поле сценария: удалить вариант', field: 'поле на сцене: текст', 'field-pick': 'поле на сцене: какое поле',
  cost: 'зона: цена клика и клавиатура', 'devices-two': 'устройства: два', 'scene-mirror': 'устройства: новая сцена у других',
  'paste-recalc': 'устройства: вставка, пересчёт', 'paste-clear': 'устройства: вставка, очистить?',
  'route-canvas': 'маршрут: на холсте', run: 'прогон', 'run-done': 'прогон: итог', 'replace-menu': 'скриншот: заменить',
  'replace-size': 'скриншот: другого размера', library: 'галерея: плиткой', fragment: 'вырезка: прямоугольник', conflict: 'сохранение: конфликт версий',
  restore: 'сохранение: восстановить автокопию',
};
{
  const seen = SECTIONS.flatMap(([, ids]) => ids);
  const missing = STATES.filter((s) => !seen.includes(s.id)).map((s) => s.id);
  const unknown = seen.filter((id) => !STATES.some((s) => s.id === id));
  const twice = seen.filter((id, i) => seen.indexOf(id) !== i);
  if (missing.length || unknown.length || twice.length) throw new Error(`nav: missing ${missing} unknown ${unknown} twice ${twice}`);
}
const byId = Object.fromEntries(STATES.map((s) => [s.id, s]));
{
  const unknown = Object.keys(ACCEPTED).filter((id) => !byId[id]);
  if (unknown.length) throw new Error(`acceptance: unknown states ${unknown}`);
}
// Card numbers of editor-screens.md («### 7.3. Title (`id`)»): the nav shows them so a state leads to its description.
// A state without a card stops the build — the numbers never drift from the file. An accepted card carries « — Принято»
// after the id; the mark and acceptance.mjs must agree, otherwise the build stops too.
const CARD_HEADS = [...fs.readFileSync(path.join(ROOT, 'docs/specs/sim-scenario/editor-screens.md'), 'utf8')
  .matchAll(/^### (\d+\.\d+)\. .*\(`([a-z0-9-]+)`\)( — Принято)?\s*$/gm)];
const CARD = Object.fromEntries(CARD_HEADS.map((m) => [m[2], m[1]]));
{
  const noCard = STATES.filter((s) => !CARD[s.id]).map((s) => s.id);
  if (noCard.length) throw new Error(`no card in editor-screens.md: ${noCard}`);
  const marked = CARD_HEADS.filter((m) => m[3]).map((m) => m[2]);
  const drift = [...new Set([...marked.filter((id) => !ACCEPTED[id]), ...Object.keys(ACCEPTED).filter((id) => !marked.includes(id))])];
  if (drift.length) throw new Error(`card heading and acceptance.mjs disagree on «Принято»: ${drift}`);
}
/** Buttons of a section follow the card numbers, so the nav reads in the order of the file. */
const byCard = (a, b) => CARD[a].split('.').map(Number)[1] - CARD[b].split('.').map(Number)[1];
// Preamble of every state (owner rule 2026-12-12, all projects): the task of the screen and the author's path through it
// — where the author comes from, what they do here, where they go next. It is read from the card of the state in
// editor-screens.md, so the preamble and the description never drift; a card without these items stops the build.
const CARD_TEXT = fs.readFileSync(path.join(ROOT, 'docs/specs/sim-scenario/editor-screens.md'), 'utf8').replace(/\r\n/g, '\n');
const PRE_ITEMS = { step: 'Шаг и требование', task: 'Сценарий пользователя', from: 'Как попадает', here: 'Действия на экране', next: 'Куда ведёт' };
const CARDINFO = {};
for (const m of CARD_TEXT.matchAll(/^### (\d+\.\d+)\. (.*?) \(`([a-z0-9-]+)`\)(?: — Принято)?\s*\n([\s\S]*?)(?=^#{2,3} |(?![\s\S]))/gm)) {
  const [, num, title, id, body] = m;
  const items = {};
  for (const [key, name] of Object.entries(PRE_ITEMS)) {
    const r = new RegExp(`^- \\*\\*${name}\\.\\*\\* ([\\s\\S]*?)(?=\\n- \\*\\*|\\n\\n|(?![\\s\\S]))`, 'm').exec(body);
    items[key] = r ? r[1].replace(/\n\s+/g, ' ').trim() : '';
  }
  CARDINFO[id] = { num, title, ...items };
}
{
  const lacking = STATES.filter((s) => !CARDINFO[s.id] || !CARDINFO[s.id].task || !CARDINFO[s.id].from || !CARDINFO[s.id].next).map((s) => s.id);
  if (lacking.length) throw new Error(`preamble: card lacks «Сценарий пользователя», «Как попадает» or «Куда ведёт»: ${lacking}`);
}
/** The author's path from an empty scenario to a published one; a section of the sketch is a step of it. */
const JOURNEY = [
  ['Загрузить скриншоты', ['Начало', 'Изображения'], 'Скриншоты системы становятся сценами; галерея хранит изображения сценария'],
  ['Разметить сцены', ['Холст', 'Прокрутка'], 'На скриншоте отмечают зоны — куда можно кликнуть — и элементы: окна, сообщения, раскрытые меню, прокручиваемые списки'],
  ['Поставить поля', ['Поля', 'Консоли'], 'Поля, которые участник заполняет: текст, флажок, выбор; консоли, где он вводит команды; описание общее, место — на каждой сцене'],
  ['Задать реакции', ['Реакции', 'Клавиатура'], 'Что происходит на клик, клавиши, ввод и вход на сцену: переходы, показ и скрытие, отметка операции, конец прогона'],
  ['Задать цель', ['Сценарий и цель'], 'Задание, настройки, операции и проверки цели — по ним решается исход прогона'],
  ['Проложить маршруты', ['Маршруты и карта'], 'Правильные пути к цели с оценкой: вехи и порядок на карте сцен; самый дешёвый маршрут — оптимум'],
  ['Тестовый прогон', ['Прогон'], 'Автор играет сценарий как участник и видит оси оценки, распознанный маршрут и протокол'],
  ['Сохранить и опубликовать', ['Проверки и сохранение'], 'Проверки показывают ошибки; «Сохранить» пишет черновик всегда, «Опубликовать» отдаёт его тестам'],
];
const ACROSS = { 'Окно и дерево': 'Окно редактора: меню, панели и дерево — на всех шагах пути', 'Устройства': 'Устройства: второй вариант сценария для другого экрана — после того как сценарий собран на первом' };
const pathStep = (sec) => {
  const i = JOURNEY.findIndex(([, secs]) => secs.includes(sec));
  return i >= 0 ? `Шаг пути ${i + 1} из ${JOURNEY.length}: ${JOURNEY[i][0]}` : ACROSS[sec];
};
const secOf = Object.fromEntries(SECTIONS.flatMap(([t, ids]) => ids.map((id) => [id, t])));
const stateLink = (id) => `<a href="?state=${id}" onclick="showState(null,'${id}');return false">${CARDINFO[id].num} ${CARDINFO[id].title}</a>`;
/** Card text to HTML: a state id in backticks becomes a link to that state, other code stays code. */
const preText = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/`([^`]+)`/g, (all, code) => (CARDINFO[code] && byId[code] ? stateLink(code) : `<code>${code}</code>`));
/**
 * Preamble of one state.
 * @param {string} id state id
 * @param {boolean} [open] a link that opens the sketch, for the explanations page
 * @param {boolean} [accept] the owner's «Утверждаю» switch, for the strip above the sketch
 * @returns {string}
 */
function preamble(id, open, accept) {
  const c = CARDINFO[id];
  const rows = [['Задача экрана', c.task], ['Откуда', c.from], ['Что делает здесь', c.here], ['Куда дальше', c.next], ['Основание', c.step]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${preText(v)}</dd>`).join('');
  return `<div class="wf-pre__head"><b>${c.num} ${c.title}</b><span>${pathStep(secOf[id])}</span>${open ? stateLink(id).replace(/>[^<]*<\/a>$/, '>Открыть эскиз</a>') : ''}${accept ? acceptSwitch(id) : ''}</div><dl class="wf-pre__body">${rows}</dl>`;
}
/**
 * The owner's «Утверждаю» switch of one state: it asks the review server (serve.mjs) to accept the state or to return
 * it to review; the server edits acceptance.mjs and the card heading and rebuilds the sketch.
 * @param {string} id state id
 * @returns {string}
 */
function acceptSwitch(id) {
  const on = Boolean(ACCEPTED[id]);
  return `<label class="ou-switch-field wf-pre__accept" title="${on ? `Принято ${ACCEPTED[id]}. Выключить — вернуть на рецензию` : 'Включить — перенести в принятые'}"><span class="ou-switch ou-switch--s${on ? ' is-on' : ''}"><input class="ou-switch__input" type="checkbox"${on ? ' checked' : ''} data-accept="${id}" onchange="acceptState(this)" /><span class="ou-switch__track"><span class="ou-switch__thumb"></span></span></span><span class="ou-switch-field__text"><span class="ou-switch-field__label">Утверждаю</span>${on ? `<span class="ou-switch-field__desc">${ACCEPTED[id]}</span>` : ''}</span></label>`;
}
const PRE_STRIP = `<div class="wf-nav__pre">${STATES.map((s) => `<div class="wf-pre" data-for="${s.id}"${s.id === 'scene' ? '' : ' hidden'}>${preamble(s.id, false, true)}</div>`).join('')}<button type="button" class="wf-pre__toggle" onclick="togglePre(this)">Свернуть контекст</button></div>`;
const PRE_DOC = `<section class="wf-preamble"><h2>Редактор сценария: задача и путь автора</h2>
<p>Автор — методист или разработчик тренажёра — собирает из скриншотов информационной системы сценарий, в котором участник выполняет задание: кликает, заполняет поля, пользуется меню и клавишами. Редактор — отдельное окно, устроенное как настольная программа: слева структура сценария и изображения, в центре холст сцены, карта или галерея, справа свойства выделенного, внизу проверки и состояние сохранения. Путь автора от пустого сценария до опубликованного:</p>
<ol>${JOURNEY.map(([t, secs, d]) => `<li><b>${t}</b> — ${d}. Разделы эскиза: ${secs.map((s) => `«${s}»`).join(', ')}.</li>`).join('')}</ol>
<p>Сквозные разделы: ${Object.entries(ACROSS).map(([s, d]) => `«${s}» — ${d}`).join('; ')}.</p>
${SECTIONS.map(([t, ids]) => `<h3>${t}</h3><p class="wf-pre__sec">${pathStep(t)}</p>${[...ids].sort(byCard).map((id) => `<div class="wf-pre wf-pre--doc">${preamble(id, true)}</div>`).join('')}`).join('')}
</section>`;
const notesDoc = notes.replace('<div class="wf-docs">', `<div class="wf-docs">${PRE_DOC}`);
const START = 'scene';
const startSec = SECTIONS.findIndex(([, ids]) => ids.includes(START));
const nav = `<nav class="wf-nav" aria-label="Wireframe state switcher">
<div class="wf-nav__row">${SECTIONS.map(([t, ids], i) => `<button type="button" class="wf-nav-sec${i === startSec ? ' active' : ''}" title="Приняты ${ids.filter((id) => ACCEPTED[id]).length} из ${ids.length}" onclick="showSection(${i})">${t}<span class="wf-nav-cnt">${ids.filter((id) => ACCEPTED[id]).length}/${ids.length}</span></button>`).join('')}
<span class="wf-nav__grow"></span><input class="wf-nav-search" type="search" placeholder="Найти состояние · Ctrl+K" aria-label="Найти состояние" oninput="searchStates(this.value)" />
<span class="wf-nav-seg" role="group" aria-label="Показывать состояния"><button type="button" data-flt="review" onclick="setNavFilter('review')">На рецензии</button><button type="button" data-flt="accepted" onclick="setNavFilter('accepted')">Приняты</button><button type="button" data-flt="all" onclick="setNavFilter('all')">Все</button></span>
<button type="button" onclick="showState(this,'docs')">Пояснения</button>
<span class="wf-nav-sep"></span>
<button type="button" onclick="toggleTheme(this)">Dark</button>
<button type="button" onclick="toggleDensity(this)">Compact</button>
<button type="button" onclick="toggleAnnots(this)">Аннотации</button></div>
<div class="wf-nav__row wf-nav__states">${SECTIONS.map(([t, ids], i) => {
  const btn = (id) => `<button type="button" data-sec="${i}"${ACCEPTED[id] ? ' data-acc="1"' : ''} data-name="${CARD[id]} ${(LABEL[id] ?? byId[id].label).toLowerCase()} ${t.toLowerCase()}"${i === startSec ? '' : ' hidden'}${id === START ? ' class="active"' : ''} onclick="showState(this,'${id}')"><span class="wf-nav-found">${t} · </span><span class="wf-nav-num">${CARD[id]}</span>${LABEL[id] ?? byId[id].label}${ACCEPTED[id] ? `<span class="wf-nav-ok" title="Принято ${ACCEPTED[id]}">${ic('circle-check', 14)}</span>` : ''}<span class="wf-nav-step">${byId[id].step}</span></button>`;
  const review = [...ids].filter((id) => !ACCEPTED[id]).sort(byCard);
  const done = [...ids].filter((id) => ACCEPTED[id]).sort(byCard);
  const cap = (text) => `<span class="wf-nav-grp" data-sec="${i}" hidden>${text}</span>`;
  return `${done.length ? cap('На рецензии') : ''}${review.map(btn).join('')}${done.length ? cap('Приняты') : ''}${done.map(btn).join('')}`;
}).join('')}<span class="wf-nav-empty" hidden>Нет состояний: в этом разделе или в поиске таких нет</span></div>
${PRE_STRIP}
</nav>`;
const body = STATES.map((s) => s.html.replace('class="wf-state"', `class="wf-state${s.id === 'scene' ? ' active' : ''}"`)).join('\n');
const sprite = `<svg class="wf-sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${[...USED].sort().map(iconSymbol).join('')}
<filter id="tb-recolor-demo" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="-0.893 0 0 0 1.077  -0.618 0 0 0 1.053  -0.078 0 0 0 1.007  0 0 0 1 0"/></filter></svg>`;

const html = `<!doctype html>
<html lang="ru" class="light">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <!--
    Wireframe: редактор сценария «Сценарий в ИС», десктоп, шаги Р1–Р4 на модели v2 с фокусом (П1б).
    Файл: docs/wireframes/sim-scenario-editor.html
    Статус: на согласовании. Основание: docs/specs/sim-scenario/v2-design.md, разделы 1.1–1.2, 2, 5.
    Сгенерирован из эталона docs/specs/sim-scenario/example/scenario.json генератором в scratch сессии;
    правки после согласования — вручную. Этапы и маршруты эталону добавлены только здесь.

    Окно одно для всех шагов: шапка, дерево сцен, холст, свойства справа, проверки внизу; режим
    «Карта» заменяет дерево и холст; общая часть сценария — в инспекторе корня дерева; «Проверить» — слой поверх.
  -->
  <title>Редактор сценария</title>
  <link rel="stylesheet" href="/docs/wireframes/ds/skillum-ds.css?v=4" />
  <link rel="stylesheet" href="/docs/wireframes/prd7-shared.css?v=4" />
  <script defer src="/docs/wireframes/prd7-shared.js?v=2"></script>
  <link rel="stylesheet" href="/docs/wireframes/ds/wf-utils.css?v=4" />
  <link rel="stylesheet" href="/docs/wireframes/tb-components.css?v=120" />
  <style>
    /* ─── Эскизный фрейм ─── */
    body { --wf-nav-offset: var(--wf-size-52); }
    .wf-sprite { display: none; }
    /* A select drawn open: prd7-shared.js drops is-open on any click, so the state keeps its own class. */
    .ou-select.wf-open-static .ou-select__menu { display: flex; }
    .wf-open-static .ou-select__trigger { border-color: var(--ou-accent-default); box-shadow: var(--ou-shadow-focus); }
    .wf-open-static .ou-select__chev { transform: rotate(180deg); }
    .wf-state { display: none; padding-top: var(--wf-nav-offset); }
    .wf-state.active { display: block; }
    .wf-state > .ou-modal-root { top: var(--wf-nav-offset); }
    .wf-c { text-align: center; }
    .wf-c .ou-grid__th { justify-content: center; }
    .wf-docs { padding: var(--ou-space-6); }

    /* ─── Faux-chrome окна редактора: ЛЕСА эскиза (прецедент — wf-player в prd18-debug-player.html).
       В продукте окно собирается из Stack / Grid и модульного CSS фичи; wf-* в прод-код не переносятся. */
    .wf-simed { height: calc(100vh - var(--wf-nav-offset)); display: flex; flex-direction: column; background: var(--ou-bg-page); font-family: var(--ou-font-family-base); }
    .wf-simed__bar { display: flex; align-items: center; gap: var(--ou-space-4); padding: var(--ou-space-4) var(--ou-space-6); background: var(--ou-bg-elevated); border-bottom: var(--wf-border-w) solid var(--ou-border-soft); }
    .wf-simed__bar > * { flex: none; }
    .tb-simed-menubar { display: flex; gap: 0; padding: var(--ou-space-1) var(--ou-space-4); background: var(--ou-bg-elevated); }
    .tb-simed-toolbar { display: flex; align-items: center; gap: var(--ou-space-1); padding: var(--ou-space-1) var(--ou-space-6); background: var(--ou-bg-elevated); border-bottom: var(--wf-border-w) solid var(--ou-border-soft); }
    .tb-simed-toolbar > * { flex: none; }
    .tb-simed-toolbar .ou-iconbtn { font-size: var(--wf-size-24); }
    .tb-simed-toolbar > .ou-separator--vertical { align-self: stretch; margin: var(--ou-space-1) 0; }
    .wf-simed__sep { align-self: stretch; width: var(--wf-border-w); background: var(--ou-border-soft); }
    .wf-simed__bar > .wf-simed__title { flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--ou-space-1); min-width: 0; }
    .wf-simed__title > * { min-width: 0; }
    .wf-simed__banner { padding: var(--ou-space-4) var(--ou-space-6) 0; }
    .wf-simed__body { flex: 1; min-height: 0; display: grid; grid-template-columns: var(--wf-size-360) minmax(0, 1fr) var(--wf-size-400); }
    .wf-simed__body--map { grid-template-columns: minmax(0, 1fr) var(--wf-size-400); }
    .wf-simed__body--noleft { grid-template-columns: minmax(0, 1fr) var(--wf-size-400); }
    .wf-simed__body--noright { grid-template-columns: var(--wf-size-360) minmax(0, 1fr); }
    .wf-simed__body--nopanels { grid-template-columns: minmax(0, 1fr); }
    .wf-simed__body--run { grid-template-columns: minmax(0, 1fr) var(--wf-size-560); }
    .wf-simed__left, .wf-simed__right { min-height: 0; overflow: auto; background: var(--ou-bg-elevated); padding: var(--ou-space-6); display: flex; flex-direction: column; gap: var(--ou-space-4); }
    .wf-simed__left > *, .wf-simed__right > *, .wf-simed__center > * { flex: none; }
    .wf-simed__left { border-right: var(--wf-border-w) solid var(--ou-border-soft); }
    .wf-simed__left--panes { padding: 0; gap: 0; overflow: hidden; }
    .wf-simed__right { border-left: var(--wf-border-w) solid var(--ou-border-soft); }
    .wf-simed__center { min-width: 0; min-height: 0; overflow: auto; padding: var(--ou-space-6); display: flex; flex-direction: column; gap: var(--ou-space-4); }
    .wf-simed__tools { display: flex; align-items: center; gap: var(--ou-space-4); flex-wrap: wrap; }
    .wf-simed__dock { background: var(--ou-bg-elevated); border-top: var(--wf-border-w) solid var(--ou-border-soft); }
    /* Bottom panel: its height is the author's (the splitter on top); one scroll inside — a DS grid scrolls itself and keeps its header. */
    .tb-simed-problems { position: relative; display: flex; flex-direction: column; gap: var(--ou-space-1); height: var(--tb-dock-h, var(--wf-size-280)); padding: var(--ou-space-1) var(--ou-space-6) var(--ou-space-4); border-top: var(--wf-border-w) solid var(--ou-border-soft); border-bottom: var(--wf-border-w) solid var(--ou-border-soft); box-sizing: border-box; }
    .tb-simed-statusbar { display: flex; align-items: center; gap: var(--ou-space-1); padding: 0 var(--ou-space-4); min-height: var(--wf-size-36); }
    .tb-simed-statusbar > .ou-separator--vertical { align-self: stretch; margin: var(--ou-space-2) var(--ou-space-1); }
    .wf-simed__docklist { flex: 1; min-height: 0; overflow: auto; }
    /* An (i) next to a field label opens a DS tip; at the right edge of the inspector the bubble aligns to its end. */
    .ou-formfield__lbl .ou-tip { margin-left: var(--ou-space-1); vertical-align: -2px; color: var(--ou-fg-muted); cursor: help; }
    .wf-tip-end[data-placement="bottom"] .ou-tip__bubble { left: auto; right: 0; --ou-tip-tx: 0; }
    .ou-formfield__lbl .ou-tip__bubble { width: var(--wf-size-240); font-weight: 400; }
    .wf-simed__docklist:has(> .ou-grid) { display: flex; flex-direction: column; gap: var(--ou-space-1); overflow: hidden; }
    .wf-simed__docklist > .ou-grid { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .wf-simed__docklist > .ou-grid > .ou-grid__scroll { max-height: none; }
    .tb-simed-problems .ou-grid__th { padding: var(--ou-space-1) var(--ou-space-3); }
    .tb-simed-problems .ou-grid__table tbody td { padding: var(--ou-space-1) var(--ou-space-3); }
    .tb-simed-goto { display: inline-flex; align-items: center; gap: var(--ou-space-1); color: var(--ou-accent-default); text-decoration: none; }
    .tb-simed-goto:hover { text-decoration: underline; }
    .tb-simed-phead__ico { display: inline-flex; flex: none; color: var(--ou-fg-muted); }
    /* LOOK.shadow at the canvas scale (about 0.28), a bit stronger so the wireframe shows it at review zoom. */
    .tb-simed-el--shadow { box-shadow: 0 3px 10px rgb(0 0 0 / 35%); }
    /* Stand-in of the context menu picture: scene pixels are 100cqw / 1920 of the canvas. */
    .tb-simed-canvas:has(.tb-simed-ctxmenu) { container-type: inline-size; }
    .tb-simed-ctxmenu { display: flex; flex-direction: column; box-sizing: border-box; padding: calc(8 * 100cqw / 1920) calc(4 * 100cqw / 1920); border: 1px solid #c4c9d0; background: #fff; box-shadow: 0 3px 10px rgb(0 0 0 / 35%); }
    .tb-simed-ctxmenu > span { position: static !important; height: calc(44 * 100cqw / 1920); display: flex; align-items: center; padding-left: calc(20 * 100cqw / 1920); font-size: calc(22 * 100cqw / 1920); color: #1f2329; }
    /* Step 10, scrolling: the frame of a scrolling element clips its panorama; scene pixels are 100cqw / 1920. */
    .tb-simed-canvas:has(.tb-simed-scroll, .tb-simed-shotbar) { container-type: inline-size; }
    .tb-simed-scroll { overflow: hidden; background: var(--ou-neutral-0); }
    .tb-simed-scroll > * { position: absolute; box-sizing: border-box; }
    .tb-simed-scroll.is-selected { outline: calc(var(--wf-border-w) * 2) solid var(--ou-accent-default); }
    .tb-simed-scroll__tile { display: block; left: 0; width: 100%; user-select: none; }
    .tb-simed-scroll__sel { pointer-events: none; z-index: 3; }
    .tb-simed-scroll__beyond { opacity: .3; outline: calc(var(--wf-border-w) * 2) dashed var(--ou-fg-muted); }
    .tb-simed-scroll__beyond > * { position: absolute; }
    .tb-simed-scroll__bar { right: 0; top: 0; width: calc(14 * 100cqw / 1920); height: 100%; background: var(--ou-neutral-100); z-index: 2; }
    .tb-simed-scroll__thumb { position: absolute; left: 20%; width: 60%; border-radius: var(--ou-radius-pill); background: var(--ou-neutral-400); }
    .tb-simed-scroll__thumb.is-active { background: var(--ou-neutral-600); }
    .tb-simed-thumb--icon { display: inline-flex; align-items: center; justify-content: center; color: var(--ou-fg-muted); }
    .tb-simed-shotbar { background: var(--ou-neutral-100); }
    .tb-simed-shotbar > span { position: absolute; left: 15%; width: 70%; border-radius: var(--ou-radius-pill); background: var(--ou-neutral-300); }
    .tb-simed-stitch__area { border: calc(var(--wf-border-w) * 2) solid var(--ou-accent-default); }
    .tb-simed-stitch__cut { background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--ou-warning-default) 45%, transparent) 0 var(--ou-space-1), transparent var(--ou-space-1) var(--ou-space-2)); outline: var(--wf-border-w) dashed var(--ou-warning-default); }
    .tb-simed-stitch__fixed { background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--ou-info-default) 35%, transparent) 0 var(--ou-space-1), transparent var(--ou-space-1) var(--ou-space-2)); outline: var(--wf-border-w) dashed var(--ou-info-default); }
    .tb-simed-stitchshot { margin-top: var(--ou-space-1); }
    .tb-simed-shotlist { display: flex; flex-direction: column; gap: var(--ou-space-1); max-height: var(--wf-size-240); overflow: auto; }
    .tb-simed-shotlist--tall { max-height: calc(var(--wf-size-120) * 4); }
    .tb-simed-file--off { opacity: .5; }
    .tb-simed-panoview { display: flex; justify-content: center; padding: var(--ou-space-4); max-height: calc(var(--wf-size-240) * 3); overflow: auto; background: var(--ou-bg-surface-2); border-radius: var(--ou-radius-s); }
    .tb-simed-panoview > .tb-simed-pano { width: calc(var(--wf-size-240) * 2); flex: none; }
    .tb-simed-panoview--dialog { max-height: calc(var(--wf-size-120) * 4); }
    .tb-simed-panoview--dialog > .tb-simed-pano { width: calc(var(--wf-size-120) * 3); }
    .tb-simed-pano { position: relative; overflow: hidden; background: var(--ou-neutral-0); border: var(--wf-border-w) solid var(--ou-border-soft); }
    .tb-simed-pano > * { position: absolute; box-sizing: border-box; }
    .tb-simed-pano > .tb-simed-zone { left: 0; }
    .tb-simed-pano__cut { left: 0; right: 0; border-top: calc(var(--wf-border-w) * 2) dashed var(--ou-info-default); z-index: 3; }
    .tb-simed-pano__cut > span { position: absolute; right: var(--ou-space-1); top: var(--ou-space-1); }
    .tb-simed-pano__band { left: 0; right: 0; outline: calc(var(--wf-border-w) * 2) solid var(--ou-accent-default); background: color-mix(in srgb, var(--ou-accent-default) 6%, transparent); z-index: 1; }
    .tb-simed-pano__seam { left: 0; right: 0; border-top: calc(var(--wf-border-w) * 2) solid var(--ou-fg-muted); z-index: 3; }
    .tb-simed-pano__seam > span { position: absolute; left: var(--ou-space-1); top: var(--ou-space-1); }
    .tb-simed-pano__seam.is-warning { border-top-color: var(--ou-warning-default); }
    .tb-simed-pano__seam.is-error { border-top-color: var(--ou-error-default); }
    .tb-simed-pano__seam.is-selected { border-top-width: calc(var(--wf-border-w) * 4); box-shadow: 0 0 0 var(--wf-border-w) var(--ou-bg-elevated); }
    .tb-simed-pano__grip { position: absolute; left: 50%; top: 0; width: var(--ou-space-6); height: var(--ou-space-3); transform: translate(-50%, -50%); background: var(--ou-bg-elevated); border: calc(var(--wf-border-w) * 2) solid var(--ou-accent-default); border-radius: var(--ou-radius-pill); }
    .tb-simed-pano__spot { outline: calc(var(--wf-border-w) * 2) solid var(--ou-warning-default); outline-offset: var(--ou-space-1); background: var(--ou-fg-default); z-index: 3; }
    .tb-simed-pano__spot > span { position: absolute; left: calc(100% + var(--ou-space-2)); top: 50%; transform: translateY(-50%); white-space: nowrap; }
    .tb-simed-pano__gap { left: 0; right: 0; background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--ou-error-default) 40%, transparent) 0 var(--ou-space-1), var(--ou-neutral-0) var(--ou-space-1) var(--ou-space-2)); outline: var(--wf-border-w) solid var(--ou-error-default); z-index: 2; }
    /* The hint of the player (shared/sim/player.ts, .tbsim__hintbox and .tbsim__hint) over the scrolling frame. */
    .tb-simed-runhint { border: calc(4 * 100cqw / 1920) solid var(--ou-warning-default); border-radius: calc(8 * 100cqw / 1920); background: color-mix(in srgb, var(--ou-warning-default) 18%, transparent); z-index: 4; }
    .tb-simed-runhint__bubble { display: flex; flex-direction: column; gap: calc(6 * 100cqw / 1920); padding: calc(16 * 100cqw / 1920) calc(20 * 100cqw / 1920); border-radius: calc(12 * 100cqw / 1920); background: var(--ou-neutral-0); box-shadow: var(--ou-shadow-lg); font-size: calc(20 * 100cqw / 1920); color: var(--ou-neutral-800); z-index: 5; }
    .tb-simed-canvas:has(.tb-simed-runhint) { container-type: inline-size; }
    .wf-runplayer { border: var(--wf-border-w) solid var(--ou-border-soft); border-radius: var(--ou-radius-m); overflow: hidden; background: var(--ou-bg-elevated); }
    .wf-runplayer__bar { display: flex; align-items: center; gap: var(--ou-space-4); padding: var(--ou-space-4) var(--ou-space-6); border-bottom: var(--wf-border-w) solid var(--ou-border-soft); }
    .wf-runplayer__bar > * { flex: none; }
    .wf-runplayer__bar > :first-child { flex: 1 1 auto; min-width: 0; }
    .wf-runplayer__stage { padding: var(--ou-space-6); }
    .wf-simed__body { position: relative; }
    .wf-simed__right .ou-acc--plain, .wf-simed__left .ou-acc--plain { margin-inline: calc(-1 * var(--ou-space-5)); }
    /* Buttons in a column of the inspector keep their own width and stand at the left edge, as DS forms do. */
    .wf-simed__right .ou-stack:not(.ou-stack--row) > .ou-btn { align-self: flex-start; }
    .wf-simed__right .ou-formgroup > .ou-btn { justify-self: start; }
    /* The product resets buttons in preflight.css; the wireframe has no preflight, as in approved/prd18-debug-player.html. */
    .ou-tree__toggle { border: 0; background: transparent; padding: 0; cursor: pointer; }
    .tb-simed-preview { width: calc(100vw - var(--ou-space-12)); max-width: none; height: calc(100vh - var(--wf-nav-offset) - var(--ou-space-12)); display: flex; flex-direction: column; }
    .tb-simed-preview__body { flex: 1 1 0; min-height: 0; display: flex; }
    .tb-simed-preview__body > .wf-simed__view { flex: 1 1 0; min-height: 0; }
    .wf-simed__center > .wf-simed__view { flex: 1 1 0; min-height: var(--wf-size-220); }
    .wf-simed__view { container-type: size; display: flex; align-items: center; justify-content: center; }
    .wf-simed__view > .tb-simed-canvas { width: min(100cqw, 160cqh); flex: none; }
    .wf-simed__center:has(> .wf-simed__view) { overflow: hidden; }
    .wf-runplayer:has(.wf-simed__view) { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
    .wf-runplayer__stage.wf-simed__view { flex: 1 1 0; min-height: 0; }
    .wf-simed__mapfit { display: block; width: 100%; height: 100%; }
    .wf-simed__mapfit .tb-simed-map { border: 0; }
    .wf-modal-tall { height: calc(100vh - var(--wf-nav-offset) - var(--ou-space-12)); }
    .wf-modal-scroll { flex: 1; padding-top: var(--ou-space-6); }
  </style>
  <style data-wf-template-overrides>
    .wf-nav { position: fixed; top: 0; left: 0; right: 0; z-index: 9999; display: flex; align-items: center; gap: var(--ou-space-1); padding: var(--ou-space-1) var(--ou-space-4); background: var(--ou-bg-elevated); border-bottom: var(--wf-border-w) solid var(--ou-border-soft); box-shadow: var(--ou-shadow-xs); color: var(--ou-fg-default); flex-wrap: wrap; }
    .wf-nav-title { font: var(--ou-text-body-s); font-weight: 600; color: var(--ou-fg-muted); margin-left: var(--ou-space-1); white-space: nowrap; }
    .wf-nav { flex-direction: column; align-items: stretch; gap: var(--ou-space-1); }
    .wf-nav__row { display: flex; align-items: center; gap: var(--ou-space-1); flex-wrap: wrap; }
    .wf-nav__grow { flex: 1; }
    .wf-nav__states { padding-top: var(--ou-space-1); border-top: var(--wf-border-w) solid var(--ou-border-soft); }
    .wf-nav button.wf-nav-sec { border-color: transparent; font-weight: 600; }
    .wf-nav button.wf-nav-sec.active { background: transparent; color: var(--ou-accent-default); border-color: transparent; box-shadow: inset 0 calc(var(--wf-border-w) * -2) 0 var(--ou-accent-default); border-radius: 0; }
    .wf-nav-num { margin-right: var(--ou-space-1); font-variant-numeric: tabular-nums; font-weight: 600; }
    .wf-nav-step { margin-left: var(--ou-space-1); font: var(--ou-text-caption); color: var(--ou-fg-muted); }
    .wf-nav button.active .wf-nav-step { color: inherit; opacity: 0.8; }
    .wf-nav-found { display: none; color: var(--ou-fg-muted); }
    .wf-nav.is-searching .wf-nav-found { display: inline; }
    .wf-nav button.active .wf-nav-found { color: inherit; }
    .wf-nav-search { width: var(--wf-size-240); padding: var(--ou-space-1) var(--ou-space-2); border: var(--wf-border-w) solid var(--ou-border-soft); border-radius: var(--ou-radius-s); background: var(--ou-bg-page); color: var(--ou-fg-default); font: var(--ou-text-body-s); }
    .wf-nav-empty { font: var(--ou-text-body-s); color: var(--ou-fg-muted); }
    .wf-nav-cnt { margin-left: var(--ou-space-1); font: var(--ou-text-caption); font-weight: 400; color: var(--ou-fg-muted); font-variant-numeric: tabular-nums; }
    .wf-nav button.wf-nav-sec.active .wf-nav-cnt { color: inherit; opacity: 0.8; }
    .wf-nav-seg { display: inline-flex; gap: var(--ou-space-1); }
    .wf-nav-grp { flex-basis: 100%; font: var(--ou-text-caption); font-weight: 600; color: var(--ou-fg-muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .wf-nav-grp[hidden] { display: none; }
    .wf-nav button[data-acc]:not(.active) { color: var(--ou-fg-muted); }
    .wf-nav-ok { display: inline-flex; margin-left: var(--ou-space-1); vertical-align: middle; color: var(--ou-success-default); }
    .wf-nav button.active .wf-nav-ok { color: inherit; }
    /* Preamble of the active state (owner rule 2026-12-12): the task of the screen and the author's path, above the sketch. */
    .wf-nav__pre { display: flex; align-items: flex-start; gap: var(--ou-space-4); padding: var(--ou-space-2) var(--ou-space-4); border-top: var(--wf-border-w) solid var(--ou-border-soft); background: var(--ou-bg-subtle); }
    .wf-nav__pre .wf-pre { flex: 1; min-width: 0; }
    .wf-nav__pre:not(:has(.wf-pre:not([hidden]))) { display: none; }
    .wf-pre__head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--ou-space-1) var(--ou-space-4); font: var(--ou-text-body-s); color: var(--ou-fg-muted); }
    .wf-pre__head b { color: var(--ou-fg-default); font-weight: 600; }
    .wf-pre__body { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--ou-space-1) var(--ou-space-4); margin: var(--ou-space-2) 0 0; font: var(--ou-text-body-s); }
    .wf-pre__body dt { color: var(--ou-fg-muted); }
    .wf-pre__body dd { margin: 0; color: var(--ou-fg-default); }
    .wf-pre code { font: var(--ou-text-mono-s); }
    .wf-nav.is-pre-folded .wf-pre__body { display: none; }
    .wf-pre__toggle { flex: none; }
    .wf-pre__accept { margin-left: auto; align-self: center; }
    .wf-pre__accept.is-busy { opacity: 0.6; pointer-events: none; }
    .wf-preamble { max-width: var(--wf-size-960, 960px); margin-bottom: var(--ou-space-8); }
    .wf-preamble h2 { font: var(--ou-text-heading-m); margin: 0 0 var(--ou-space-3); }
    .wf-preamble h3 { font: var(--ou-text-heading-s); margin: var(--ou-space-6) 0 var(--ou-space-1); }
    .wf-preamble p, .wf-preamble li { font: var(--ou-text-body-m); }
    .wf-pre--doc { padding: var(--ou-space-3) 0; border-bottom: var(--wf-border-w) solid var(--ou-border-soft); }
    .wf-pre__sec { color: var(--ou-fg-muted); margin: 0 0 var(--ou-space-2); }
  </style>
</head>
<body class="ou ou--light ou--normal">
${sprite}
${nav}
${body}
${notesDoc}
<script>
  (function () {
    function navOffset() {
      var nav = document.querySelector('.wf-nav');
      if (nav) document.body.style.setProperty('--wf-nav-offset', nav.offsetHeight + 'px');
    }
    window.addEventListener('resize', navOffset);
    document.addEventListener('DOMContentLoaded', function () {
      navOffset();
      var want = new URLSearchParams(location.search).get('state');
      if (want) showState(null, want);
      if (new URLSearchParams(location.search).get('theme') === 'dark') toggleTheme(null);
    });
  }());
  function navStates() { return document.querySelectorAll('.wf-nav__states button'); }
  // Which states the row shows: the active section, narrowed by the status filter; a search looks through everything.
  var navFilter = 'review';
  try { navFilter = localStorage.getItem('wf-nav-filter') || 'review'; } catch (err) { /* storage is blocked */ }
  function refreshNav() {
    var nav = document.querySelector('.wf-nav');
    var search = document.querySelector('.wf-nav-search');
    var words = search.value.trim().toLowerCase().split(/\\s+/).filter(Boolean);
    var cur = document.querySelector('.wf-nav-sec.active');
    var idx = String(Array.prototype.indexOf.call(document.querySelectorAll('.wf-nav-sec'), cur));
    var shown = 0;
    nav.classList.toggle('is-searching', words.length > 0);
    navStates().forEach(function (b) {
      var hit;
      if (words.length) {
        var name = b.getAttribute('data-name');
        hit = words.every(function (w) { return name.indexOf(w) >= 0; });
      } else {
        hit = b.getAttribute('data-sec') === idx && (navFilter === 'all' || (navFilter === 'accepted') === b.hasAttribute('data-acc'));
      }
      b.hidden = !hit;
      if (hit) shown += 1;
    });
    document.querySelectorAll('.wf-nav-grp').forEach(function (g) { g.hidden = words.length > 0 || navFilter !== 'all' || g.getAttribute('data-sec') !== idx; });
    document.querySelectorAll('.wf-nav-seg button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-flt') === navFilter); });
    document.querySelector('.wf-nav-empty').hidden = shown > 0;
    document.body.style.setProperty('--wf-nav-offset', nav.offsetHeight + 'px');
  }
  window.setNavFilter = function setNavFilter(value, keep) {
    navFilter = value;
    if (keep !== false) { try { localStorage.setItem('wf-nav-filter', value); } catch (err) { /* storage is blocked */ } }
    refreshNav();
  };
  window.showSection = function showSection(i) {
    var search = document.querySelector('.wf-nav-search');
    if (search && search.value) search.value = '';
    document.querySelectorAll('.wf-nav-sec').forEach(function (b, k) { b.classList.toggle('active', k === i); });
    refreshNav();
  };
  window.searchStates = function searchStates() { refreshNav(); };
  document.addEventListener('keydown', function (e) {
    var search = document.querySelector('.wf-nav-search');
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'л')) { e.preventDefault(); search.focus(); search.select(); }
    if (e.key === 'Escape' && document.activeElement === search) { search.value = ''; searchStates(''); search.blur(); }
  });
  window.showState = function showState(btn, id) {
    var target = document.getElementById('wf-' + id);
    if (!target) return;
    document.querySelectorAll('.wf-state').forEach(function (el) { el.classList.toggle('active', el === target); });
    var own = null;
    document.querySelectorAll('.wf-nav button[onclick*="showState"]').forEach(function (b) {
      var on = btn ? b === btn : (b.getAttribute('onclick') || '').indexOf("'" + id + "'") >= 0;
      b.classList.toggle('active', on);
      if (on && b.hasAttribute('data-sec')) own = b;
    });
    // Opened by address or found by search: the state's own section becomes the active one.
    var search = document.querySelector('.wf-nav-search');
    if (own && navFilter !== 'all' && (navFilter === 'accepted') !== own.hasAttribute('data-acc')) navFilter = 'all';
    if (own && !(search && search.value)) showSection(Number(own.getAttribute('data-sec')));
    else if (own && btn) { var sec = Number(own.getAttribute('data-sec')); search.value = ''; searchStates(''); showSection(sec); }
    try { history.replaceState(null, '', '?state=' + id + location.hash); } catch (err) { /* file: or sandbox */ }
    document.querySelectorAll('.wf-nav__pre .wf-pre').forEach(function (p) { p.hidden = p.getAttribute('data-for') !== id; });
    var nav = document.querySelector('.wf-nav');
    if (nav) document.body.style.setProperty('--wf-nav-offset', nav.offsetHeight + 'px');
    window.scrollTo(0, 0);
    // A tree marked so opens scrolled to its selected row: the nearest scrolling ancestor moves, the page does not.
    target.querySelectorAll('[data-wf-scrollsel]').forEach(function (t) {
      var row = t.querySelector('.is-selected > .ou-tree__row');
      var box = t;
      while (box && box.scrollHeight <= box.clientHeight) box = box.parentElement;
      if (!row || !box || box === document.body || box === document.documentElement) return;
      box.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2;
    });
    // An element marked so (an editor opened in the properties) opens scrolled to the top of its scrolling panel.
    target.querySelectorAll('[data-wf-scrollto]').forEach(function (el) {
      var box = el.parentElement;
      while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
      if (!box || box === document.body || box === document.documentElement) return;
      box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top - 16;
    });
    // A menu of the menu bar stands under its button.
    target.querySelectorAll('[data-wf-under]').forEach(function (m) {
      var name = m.getAttribute('data-wf-under');
      var b = [].slice.call(target.querySelectorAll('.tb-simed-menubar button')).filter(function (x) { return x.textContent.trim() === name; })[0];
      if (!b) return;
      var r = b.getBoundingClientRect();
      m.style.left = r.left + 'px';
      m.style.top = (r.bottom + 4) + 'px';
    });
    // A row menu opened by «…» stands right of its row, as high as the row, moved up when it does not fit below.
    target.querySelectorAll('[data-wf-at-sel]').forEach(function (m) {
      var row = target.querySelector('[data-wf-scrollsel] .is-selected > .ou-tree__row');
      if (!row) return;
      var r = row.getBoundingClientRect();
      var navEl = document.querySelector('.wf-nav');
      var floor = (navEl ? navEl.getBoundingClientRect().bottom : 0) + 8;
      m.style.left = (r.right + 4) + 'px';
      m.style.top = Math.max(floor, Math.min(r.top, window.innerHeight - 8 - m.offsetHeight)) + 'px';
    });
  };
  // «Утверждаю»: the review server (tools/gen-simed/serve.mjs) moves the state between review and accepted, rebuilds
  // the sketch, and the page reloads on the same state. Served any other way the switch springs back with a hint.
  window.acceptState = function acceptState(input) {
    var on = input.checked;
    var label = input.closest('.wf-pre__accept');
    var sw = input.closest('.ou-switch');
    sw.classList.toggle('is-on', on);
    label.classList.add('is-busy');
    fetch('/__wf/accept', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: input.getAttribute('data-accept'), on: on }) })
      .then(function (r) { return r.json().catch(function () { return { error: 'HTTP ' + r.status }; }).then(function (b) { if (!r.ok) throw new Error(b.error || ('HTTP ' + r.status)); return b; }); })
      .then(function () { location.reload(); })
      .catch(function (err) {
        input.checked = !on;
        sw.classList.toggle('is-on', !on);
        label.classList.remove('is-busy');
        alert('Статус не изменён: ' + err.message + '\\n\\nПереключатель работает, когда эскиз открыт через сервер эскиза: node docs/wireframes/tools/gen-simed/serve.mjs <корень worktree>');
      });
  };
  // The preamble folds to its title line; the choice is kept in the browser.
  window.togglePre = function togglePre(btn) {
    var nav = document.querySelector('.wf-nav');
    var folded = nav.classList.toggle('is-pre-folded');
    if (btn) btn.textContent = folded ? 'Развернуть контекст' : 'Свернуть контекст';
    try { localStorage.setItem('wf-pre-folded', folded ? '1' : ''); } catch (err) { /* storage is blocked */ }
    document.body.style.setProperty('--wf-nav-offset', nav.offsetHeight + 'px');
  };
  try { if (localStorage.getItem('wf-pre-folded')) document.addEventListener('DOMContentLoaded', function () { togglePre(document.querySelector('.wf-pre__toggle')); }); } catch (err) { /* storage is blocked */ }
  window.toggleTheme = function toggleTheme(btn) {
    var dark = document.body.classList.toggle('ou--dark');
    document.body.classList.toggle('ou--light', !dark);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.classList.toggle('light', !dark);
    if (btn) { btn.textContent = dark ? 'Light' : 'Dark'; btn.classList.toggle('active', dark); }
  };
  window.toggleDensity = function toggleDensity(btn) {
    var compact = document.body.classList.toggle('ou--compact');
    document.body.classList.toggle('ou--normal', !compact);
    btn.textContent = compact ? 'Normal' : 'Compact';
    btn.classList.toggle('active', compact);
  };
  window.toggleAnnots = function toggleAnnots(btn) {
    var on = document.body.classList.toggle('wf-annots-on');
    btn.classList.toggle('active', on);
  };
</script>
</body>
</html>
`;
fs.writeFileSync(path.join(ROOT, 'docs/wireframes/sim-scenario-editor.html'), html);
console.log(`states: ${STATES.length}, bytes: ${html.length}, icons: ${USED.size}`);
void [FT, ibtn, STAGES];
