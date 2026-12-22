/**
 * @module gen-simed/cgraph
 * @description The graph of a console session (owner, 2026-12-22, variant «А», refined the same day). A node is a MODE
 * of the console — where the participant is: its own prompt and its own commands. An arrow is a command of the
 * console's dictionary that moves the session to another mode. A command that keeps the mode («на месте») is listed
 * inside its node. The RESULT of a configuration is not a node: commands write it into attributes of the system (fields
 * without a place on any scene, the tree group «Атрибуты системы»), the last input wins, and the goal checks the
 * attributes. Which object a command inside a mode changes is itself an attribute: `interface eth0` writes «Текущий
 * интерфейс», and `ip address` picks the attribute of that interface by a condition. A command for which the current mode has neither an arrow nor a command
 * on the spot falls into the trap of undefined commands. The screen of the console grows across modes until it is
 * cleared. The illustration is a second console of the scenario, «Консоль маршрутизатора».
 */
import {
  ic, btn, ibtn, seg, tag, sel, inp, area, ff, sw, row, col, grow, txt, acc, accItem, esc, grid,
} from './lib.mjs';
import { phead, node } from './shell.mjs';
import { rulesBlock } from './panels.mjs';
import { full, mono, termRow, fx, mark, popover, EFFECTS, conPre } from './console.mjs';

/** Size of the graph plane: node and arrow coordinates are in these units, the plane keeps the ratio. */
const GW = 1200;
const GH = 720;
const pctX = (v) => `${(v / GW) * 100}%`;
const pctY = (v) => `${(v / GH) * 100}%`;
const gbox = (x, y, w, h) => `left:${pctX(x)};top:${pctY(y)};width:${pctX(w)};height:${pctY(h)}`;

/** The console of the graph states. */
export const ROUTER = { id: 'router', title: 'Консоль маршрутизатора' };

/**
 * Attributes of the system the router console writes: the state of the router, the result of the configuration.
 * Illustrative, shown in the tree of the graph states only. `init` — the value at the start of a run.
 */
export const RATTRS = [
  { id: 'hostname', title: 'Имя устройства', kind: 'text', init: 'router' },
  { id: 'cur', title: 'Текущий интерфейс', kind: 'text', init: '' },
  { id: 'ip0', title: 'eth0: IP-адрес', kind: 'text', init: '' },
  { id: 'mask0', title: 'eth0: Маска', kind: 'text', init: '' },
  { id: 'up0', title: 'eth0: включён', kind: 'check', init: 'нет' },
  { id: 'ip1', title: 'eth1: IP-адрес', kind: 'text', init: '' },
  { id: 'mask1', title: 'eth1: Маска', kind: 'text', init: '' },
  { id: 'up1', title: 'eth1: включён', kind: 'check', init: 'нет' },
  { id: 'saved', title: 'Конфигурация сохранена', kind: 'check', init: 'нет' },
];
const RA = Object.fromEntries(RATTRS.map((f) => [f.id, f.title]));

/**
 * Modes of the session: position on the plane, prompt, commands on the spot with the attributes they write (`w`) and
 * whether they print (`p`). `start` — the mode the session begins in.
 */
export const GSTATES = [
  { id: 'user', title: 'Пользователь', prompt: 'router>', x: 40, y: 60, start: true, here: [{ c: 'show version', p: true }, { c: 'ping', p: true }] },
  { id: 'priv', title: 'Привилегированный', prompt: 'router#', x: 470, y: 60, here: [{ c: 'show running-config', p: true }, { c: 'write memory', w: 'Конфигурация сохранена', p: true }] },
  { id: 'conf', title: 'Настройка', prompt: 'router(config)#', x: 470, y: 470, here: [{ c: 'hostname', w: 'Имя устройства' }] },
  { id: 'if', title: 'Интерфейс', prompt: 'router(config-if)#', x: 900, y: 470, here: [{ c: 'ip address', w: 'IP-адрес и маска текущего интерфейса' }, { c: 'no shutdown', w: '«включён» текущего интерфейса', p: true }, { c: 'shutdown', w: '«включён» текущего интерфейса' }, { c: 'description', w: 'описание текущего интерфейса' }] },
];
const NW = 260;
const NH = 200;
/** Commands available in every mode: the card «Во всех режимах». */
const GLOBAL = { x: 900, y: 60, w: 260, h: 150, here: [{ c: 'clear', clears: true }, { c: 'show history', p: true }] };

/**
 * Arrows: command, from, to, the points of the line on the plane and where its label stands.
 * `ask` — the arrow asks a password before it is taken; `w` — the attribute the arrow writes.
 */
export const GEDGES = [
  { id: 'enable', cmd: 'enable', from: 'user', to: 'priv', pts: [[300, 120], [470, 120]], lbl: [385, 96], ask: true },
  { id: 'disable', cmd: 'disable', from: 'priv', to: 'user', pts: [[470, 190], [300, 190]], lbl: [385, 214] },
  { id: 'conf-t', cmd: 'configure terminal', from: 'priv', to: 'conf', pts: [[530, 260], [530, 470]], lbl: [530, 330] },
  { id: 'conf-exit', cmd: 'exit · end', from: 'conf', to: 'priv', pts: [[680, 470], [680, 260]], lbl: [680, 410] },
  { id: 'interface', cmd: 'interface', from: 'conf', to: 'if', pts: [[730, 530], [900, 530]], lbl: [815, 506], w: 'Текущий интерфейс' },
  { id: 'if-exit', cmd: 'exit', from: 'if', to: 'conf', pts: [[900, 620], [730, 620]], lbl: [815, 644] },
  { id: 'if-end', cmd: 'end', from: 'if', to: 'priv', pts: [[1030, 470], [1030, 240], [730, 240]], lbl: [1030, 340] },
];

/** Milestones of the route «Настройка через консоль» in their order: on arrows (`edge`) or on commands in a node. */
const ROUTE_MS = [
  { n: 1, edge: 'enable' }, { n: 2, edge: 'conf-t' }, { n: 3, edge: 'interface' },
  { n: 4, state: 'if', cmd: 'ip address' }, { n: 5, state: 'if', cmd: 'no shutdown' }, { n: 6, edge: 'if-end' },
  { n: 7, state: 'priv', cmd: 'write memory' },
];
const ROUTE_COLOR = 'var(--ou-info-default)';

let markerSeq = 0;

/** A small icon with a tooltip inside a command chip. */
const hint = (icon, tip) => `<span role="img" aria-label="${tip}" title="${tip}" style="display:inline-flex">${ic(icon, 12)}</span>`;

/** The numbered disc of a route milestone. */
const disc = (n) => `<span class="tb-simed-cgraph__ms" style="--rc:${ROUTE_COLOR}" title="Веха ${n} маршрута «Настройка через консоль»">${n}</span>`;

/**
 * One command on the spot inside a card: the name, a pencil when it writes attributes, a line when it prints.
 * @param {{c: string, w?: string, p?: boolean, clears?: boolean}} h
 * @param {{sel?: boolean, faded?: boolean, ms?: number}} o
 * @returns {string}
 */
function hereChip(h, o) {
  const writes = h.w ? hint('pen-line', `Пишет: ${h.w}`) : '';
  const prints = h.p ? hint('text', 'Выводит текст') : '';
  const clears = h.clears ? hint('eraser', 'Очищает экран') : '';
  return `<span class="tb-simed-cgraph__cmd${o.sel ? ' is-selected' : ''}${o.faded ? ' is-faded' : ''}">${o.ms ? disc(o.ms) : ''}${ic('corner-down-left', 12)}<span class="tb-simed-mono">${esc(h.c)}</span>${writes}${prints}${clears}</span>`;
}

/**
 * The graph of the console session.
 * @param {object} [o]
 * @param {string} [o.selState] selected mode
 * @param {string} [o.selEdge] selected arrow
 * @param {string} [o.selHere] selected command inside a node, as `mode:command`
 * @param {boolean} [o.route] the layer of the route: numbered milestones on arrows and commands, other arrows faded
 * @returns {string}
 */
export function consoleGraph(o = {}) {
  const msOf = (pred) => (o.route ? ROUTE_MS.find(pred) : undefined);
  const nodes = GSTATES.map((s) => {
    const here = s.here.map((h) => {
      const ms = msOf((m) => m.state === s.id && m.cmd === h.c);
      return hereChip(h, { sel: o.selHere === `${s.id}:${h.c}`, faded: o.route && !ms, ms: ms?.n });
    }).join('');
    const start = s.start ? `<span class="tb-simed-cgraph__start" role="img" aria-label="Начальный режим" title="Начальный режим">${ic('circle-play', 16)}</span>` : '';
    return `<div class="tb-simed-cgraph__node${o.selState === s.id ? ' is-selected' : ''}" style="${gbox(s.x, s.y, NW, NH)}">
<div class="tb-simed-cgraph__head">${start}${txt(s.title, 'body-s w-semibold')}</div>
<span class="tb-simed-cgraph__prompt tb-simed-mono">${esc(s.prompt)}</span>
<div class="tb-simed-cgraph__here">${here}</div></div>`;
  }).join('');
  const global = `<div class="tb-simed-cgraph__node tb-simed-cgraph__node--global" style="${gbox(GLOBAL.x, GLOBAL.y, GLOBAL.w, GLOBAL.h)}">
<div class="tb-simed-cgraph__head">${ic('layers-2', 14)}${txt('Во всех режимах', 'body-s w-semibold')}</div>
<div class="tb-simed-cgraph__here">${GLOBAL.here.map((h) => hereChip(h, { faded: o.route })).join('')}</div></div>`;
  const mid = `cg-${(markerSeq += 1)}`;
  const midSel = `${mid}-sel`;
  const lines = GEDGES.map((e) => {
    const isSel = o.selEdge === e.id;
    const ms = msOf((m) => m.edge === e.id);
    const faded = o.route && !ms;
    const d = e.pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y}`).join(' ');
    return `<path class="tb-simed-cgraph__edge${isSel ? ' is-selected' : ''}${faded ? ' is-faded' : ''}${ms ? ' is-route' : ''}" d="${d}" marker-end="url(#${isSel ? midSel : mid})"/>`;
  }).join('');
  const labels = GEDGES.map((e) => {
    const ms = msOf((m) => m.edge === e.id);
    const isSel = o.selEdge === e.id;
    return `<span class="tb-simed-cgraph__label${isSel ? ' is-selected' : ''}${o.route && !ms ? ' is-faded' : ''}" style="left:${pctX(e.lbl[0])};top:${pctY(e.lbl[1])}">${ms ? disc(ms.n) : ''}<span class="tb-simed-mono">${e.cmd}</span>${e.ask ? hint('key-round', 'Спрашивает пароль') : ''}${e.w ? hint('pen-line', `Пишет: ${e.w}`) : ''}</span>`;
  }).join('');
  const svg = `<svg class="tb-simed-cgraph__svg" viewBox="0 0 ${GW} ${GH}" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="${mid}" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" viewBox="0 0 10 10" refX="9" refY="5" orient="auto"><path class="tb-simed-cgraph__head-mark" d="M0,0 L10,5 L0,10 z"/></marker><marker id="${midSel}" markerUnits="userSpaceOnUse" markerWidth="16" markerHeight="16" viewBox="0 0 10 10" refX="9" refY="5" orient="auto"><path class="tb-simed-cgraph__head-mark is-selected" d="M0,0 L10,5 L0,10 z"/></marker></defs>${lines}</svg>`;
  return `<div class="tb-simed-cgraph" role="img" aria-label="Граф сессии: ${ROUTER.title}">${svg}${nodes}${global}${labels}</div>`;
}

/**
 * The centre of a graph state: tools in the header toolbar, the crumbs and the legend above the plane. With `dict` the
 * centre shows the dictionary view instead: the same console, the commands as a table.
 * @param {string} graph markup of {@link consoleGraph}, or of {@link consoleDict} with `dict`
 * @param {{route?: boolean, dict?: boolean, status?: string}} [o]
 * @returns {string}
 */
export function graphCenter(graph, o = {}) {
  const vsep = '<span class="ou-separator ou-separator--vertical" role="separator"></span>';
  const add = o.dict ? ibtn('square-plus', 'Добавить команду', { s: 'l' }) : `${ibtn('square-plus', 'Добавить режим', { s: 'l' })}${ibtn('layout-grid', 'Упорядочить автоматически', { s: 'l' })}`;
  const toolsHtml = `<div class="ou-iconbtn-group">${add}</div>${vsep}${seg([{ label: 'Граф', icon: 'workflow', go: o.dict ? 'console-graph' : undefined }, { label: 'Словарь', icon: 'book-open', go: o.dict ? undefined : 'console-dict' }], o.dict ? 1 : 0, { label: 'Вид консоли' })}${vsep}${o.route ? `${tag('Маршрут: Настройка через консоль', 'info')}` : btn('Маршрут', { v: 'ghost', icon: 'route', go: 'console-graph-route' })}`;
  const crumbs = `<nav class="ou-crumbs" aria-label="Хлебные крошки"><ol class="ou-crumbs__list"><li class="ou-crumbs__item"><span class="ou-crumbs__crumb"><span class="ou-crumbs__label">Консоли</span></span></li><li aria-hidden="true" class="ou-crumbs__sep">${ic('chevron-right', 12)}</li><li class="ou-crumbs__item is-current"><span class="ou-crumbs__crumb" aria-current="page"><span class="ou-crumbs__label">${ROUTER.title}</span></span></li></ol></nav>`;
  const li = (inner) => `<span class="tb-simed-maplegend__item">${inner}</span>`;
  const legend = `<div class="tb-simed-scenelegend" aria-label="Легенда">${li(`${ic('circle-play', 12)}начальный режим`)}${li('<span class="tb-simed-legend tb-simed-legend--arrow"></span>команда меняет режим')}${li(`${ic('corner-down-left', 12)}команда на месте`)}${li(`${ic('pen-line', 12)}пишет в атрибуты`)}${li(`${ic('text', 12)}выводит текст`)}${li(`${ic('key-round', 12)}спрашивает пароль`)}${o.route ? li('<span class="tb-simed-cgraph__ms">1</span>веха маршрута по порядку') : ''}</div>`;
  if (o.dict) return `<!--wf-ctx:${encodeURIComponent(toolsHtml)}-->${row(crumbs)}${graph}${o.status ? row(txt(o.status, 'body-s tone-muted')) : ''}`;
  return `<!--wf-ctx:${encodeURIComponent(toolsHtml)}-->${row(crumbs)}${legend}<div class="wf-simed__view">${graph}</div>${o.status ? row(txt(o.status, 'body-s tone-muted')) : ''}`;
}

/**
 * The console in the scenario tree: «Режимы» and «Команды» under it.
 * @param {{kind?: string, id?: string}} [s] selection: `gstate` with a mode id, or `router`
 * @returns {string}
 */
export function routerNodes(s = {}) {
  const st = GSTATES.map((x) => node({
    label: x.title, icon: x.start ? 'circle-play' : 'circle-dot', meta: x.prompt, sel: s.kind === 'gstate' && s.id === x.id,
    go: s.kind === 'gstate' && s.id === x.id ? undefined : 'console-graph',
  })).join('');
  const cmds = DICT.slice(0, 9).map((d) => node({ label: d.c, mono: true, icon: 'terminal', sel: s.kind === 'gcmd' && s.id === d.c })).join('') + node({ label: '…', icon: 'ellipsis' });
  return node({
    label: ROUTER.title, icon: 'square-terminal', meta: 'режимов 4', open: true, sel: s.kind === 'router', noAdd: true,
    kids: `${node({ label: 'Режимы', icon: 'workflow', meta: '4', open: s.kind !== 'gcmd', kids: st })}${node({ label: 'Команды', icon: 'book-open', meta: String(DICT.length), open: s.kind === 'gcmd', kids: cmds, go: s.kind === 'gcmd' ? undefined : 'console-dict' })}`,
  });
}

/**
 * Rows of the «Атрибуты системы» tree node: the attributes the router console writes.
 * @param {string} [selId] the selected attribute
 * @returns {string}
 */
export const routerAttrNodes = (selId) => RATTRS.map((f) => node({
  label: f.title, icon: f.kind === 'check' ? 'square-check' : 'text-cursor-input', meta: f.init ? `= ${f.init}` : '',
  sel: f.id === selId, go: f.id === selId ? undefined : (f.id === 'ip0' ? 'console-attr' : undefined),
})).join('');

const stateLine = (icon, label, meta, go) => `<div class="tb-simed-routescene"${go ? ` onclick="showState(null,'${go}')" role="button" tabindex="0"` : ''}>${ic(icon, 14)}<span style="white-space:nowrap">${label}</span>${grow}${txt(meta, 'caption tone-muted')}${go ? ic('chevron-right', 14) : ''}</div>`;

/**
 * Inspector of a mode of the session: «Интерфейс».
 * @returns {string}
 */
export function gstatePanel() {
  const s = GSTATES.find((x) => x.id === 'if');
  const here = col([
    ['ip address', 'пишет: адрес и маску', 'console-graph-here'],
    ['no shutdown', 'пишет: «включён» = да', ''],
    ['shutdown', 'пишет: «включён» = нет', ''],
    ['description', 'пишет: описание', ''],
  ].map(([c, m, go]) => stateLine('corner-down-left', txt(c, 'mono-s'), m, go)).join(''), 0);
  const out = col([
    ['exit', 'в «Настройка»', ''],
    ['end', 'в «Привилегированный»', ''],
  ].map(([c, m]) => stateLine('arrow-right', txt(c, 'mono-s'), m, '')).join(''), 0);
  const incoming = col(stateLine('arrow-left', txt('interface &lt;имя&gt;', 'mono-s'), 'из «Настройка»', 'console-graph-edge'), 0);
  const trap = col(`
${ff('Команда, которой нет в этом режиме', seg(['Как у консоли', 'Своё'], 0, { stretch: true, label: 'Неопределённая команда' }), { desc: 'Как у консоли — печатает «% Invalid input detected» и засчитывает сбой или лишний шаг, как задано в описании консоли. Своё — свой текст, переход в другой режим или «Провал»' })}
${txt('Режим при этом не меняется', 'caption tone-muted')}`, 2);
  return `${phead(`${ROUTER.title} › Режим`, s.title)}
${acc(`${accItem('Основное', col(`
${ff('Название', inp(s.title, { label: 'Название' }))}
${ff('Приглашение', mono(s.prompt, { label: 'Приглашение' }), { desc: 'Консоль показывает его, пока сессия в этом режиме. {{атрибут}} подставляет значение: router — из «Имя устройства»' })}
${sw('Начальный режим', false, { desc: 'С него начинается сессия консоли в прогоне; начальный — один' })}`, 4), { open: true })}
${accItem('Команды на месте', `${here}${btn('Добавить команду на месте', { v: 'ghost', s: 's', icon: 'plus' })}`, { open: true, sub: 'режим не меняют' })}
${accItem('Переходы', `${out}${btn('Добавить переход', { v: 'ghost', s: 's', icon: 'plus' })}`, { open: true, sub: 'выход из режима' })}
${accItem('Входы', incoming, { open: true, sub: 'откуда попадают сюда' })}
${accItem('Неопределённая команда', trap, { open: true, sub: 'как у консоли' })}`)}
${txt('Смена режима экран не очищает: вывод копится до clear или Ctrl+L, на новой строке — приглашение нового режима', 'caption tone-muted')}`;
}

/**
 * The block «Выполняется, если — реакции — иначе» of an arrow or a command on the spot.
 * @param {{terms?: string, whenTitle?: string, effects: string, elseWhere?: string, otherwise?: string}} p
 * @returns {string}
 */
function commandBody(p) {
  const terms = p.terms ? `<div class="tb-simed-sw__terms">${p.terms}</div>` : txt('Без условия — всегда, когда строка разобрана', 'body-s tone-muted');
  const main = `<div class="tb-simed-sw__case"><div class="tb-simed-sw__when">${mark('split', 'Если')}<span class="ou-text ou-text--body-s ou-text--w-semibold" style="flex:1">${p.whenTitle ?? 'Выполняется, если'}</span></div>
<div class="tb-simed-sw__body">${terms}${btn('Добавить условие', { v: 'ghost', s: 's', icon: 'plus' })}
<span class="ou-formfield__lbl">Реакции</span>${p.effects}${btn('Добавить реакцию', { v: 'ghost', s: 's', icon: 'plus' })}</div></div>`;
  const otherwise = p.otherwise === undefined ? '' : `<div class="tb-simed-sw__case"><div class="tb-simed-sw__when">${mark('corner-down-right', 'Иначе')}<span class="ou-text ou-text--body-s ou-text--w-semibold">иначе — ${p.elseWhere}</span></div>
<div class="tb-simed-sw__body">${p.otherwise}${btn('Добавить реакцию', { v: 'ghost', s: 's', icon: 'plus' })}</div></div>`;
  return `<div class="tb-simed-sw">${main}${otherwise}</div>`;
}

const STATES = GSTATES.map((x) => x.title);
const fromTo = (from, to) => `<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr));--ou-select-min-width:0">${ff('Из режима', full(sel(from, STATES, { label: 'Из режима' })))}${ff('В режим', full(sel(to, STATES, { label: 'В режим' })))}</div>`;

/**
 * Inspector of an arrow: `interface <имя>` from «Настройка» to «Интерфейс».
 * @returns {string}
 */
export function gedgePanel() {
  return `${phead(`${ROUTER.title} › Переход`, '<span class="tb-simed-mono">interface</span>')}
${ff('Команда', full(sel('interface', ['enable', 'configure terminal', 'interface', 'exit', 'end'], { label: 'Команда' })), { desc: 'Из словаря консоли: флаги, аргументы и справка — там' })}
${fromTo('Настройка', 'Интерфейс')}
${commandBody({
    terms: termRow('Значение аргумента', `${full(sel('имя', ['имя'], { label: 'Аргумент' }))}${rulesBlock([{ title: '^(eth0|eth1)$', kind: 'Регулярное выражение' }])}`),
    effects: fx('вписать: Текущий интерфейс ← {{arg.имя}}'),
    elseWhere: 'остаётся в «Настройка»',
    otherwise: fx('вывести, ошибки: % Invalid interface {{arg.имя}}'),
  })}
${txt('Стрелка запоминает, какой интерфейс настраивается: команды внутри режима берут его из атрибута «Текущий интерфейс». Условие — те же виды, что у команды: флаг, значение аргумента, строка, режим консоли, поля и атрибуты', 'caption tone-muted')}`;
}

/**
 * Inspector of a command on the spot that writes the result of the configuration into attributes: `ip address`. The
 * attribute is picked by the interface the mode was entered with.
 * @returns {string}
 */
export function ghere() {
  const ifCase = (name, ip, mask) => `<div class="tb-simed-sw__case"><div class="tb-simed-sw__when">${mark('split', 'Если')}<span class="ou-text ou-text--body-s ou-text--w-semibold" style="flex:1">Если</span></div>
<div class="tb-simed-sw__body"><div class="tb-simed-sw__terms">${termRow('Значение атрибута', `${full(sel('Текущий интерфейс', RATTRS.map((a) => a.title), { label: 'Атрибут' }))}<div style="display:grid;grid-template-columns:auto minmax(0,1fr);gap:var(--ou-space-2)">${sel('равно', ['равно', 'не равно', 'по правилу'], { label: 'Сравнение' })}${full(mono(name, { label: 'Значение' }))}</div>`)}</div>
<span class="ou-formfield__lbl">Реакции</span>${fx(`вписать: ${ip} ← {{arg.адрес}}`)}${fx(`вписать: ${mask} ← {{arg.маска}}`)}${btn('Добавить реакцию', { v: 'ghost', s: 's', icon: 'plus' })}</div></div>`;
  const otherwise = `<div class="tb-simed-sw__case"><div class="tb-simed-sw__when">${mark('corner-down-right', 'Иначе')}<span class="ou-text ou-text--body-s ou-text--w-semibold">иначе</span></div>
<div class="tb-simed-sw__body">${txt('Реакций нет: других интерфейсов стрелка interface не пускает', 'body-s tone-muted')}</div></div>`;
  return `${phead(`${ROUTER.title} › Интерфейс › Команда на месте`, '<span class="tb-simed-mono">ip address</span>')}
${ff('Команда', full(sel('ip address', ['ip address', 'no shutdown', 'shutdown', 'description'], { label: 'Команда' })))}
${ff('Режим', txt('Интерфейс — не меняется', 'body-s'))}
<div class="tb-simed-sw">${ifCase('eth0', RA.ip0, RA.mask0)}${ifCase('eth1', RA.ip1, RA.mask1)}${otherwise}</div>
${btn('Добавить условие', { v: 'ghost', s: 's', icon: 'plus' })}
${txt('Атрибут хранит последний ввод: адрес на интерфейсе можно задавать сколько угодно раз, цель смотрит на значение при проверке. Ошибка в синтаксисе — например, адрес без маски — до записи не доходит', 'caption tone-muted')}`;
}

/** The running configuration printed by `show running-config`: attributes of the system in place of the values. */
const RUN_CFG = 'hostname {{Имя устройства}}\n!\ninterface eth0\n ip address {{eth0: IP-адрес}} {{eth0: Маска}}\n!\ninterface eth1\n ip address {{eth1: IP-адрес}} {{eth1: Маска}}\n!\nend';

/**
 * Inspector of a command on the spot that prints: `show running-config` in «Привилегированный», with the editor of the
 * reaction «Вывести в консоль» open.
 * @returns {string}
 */
export function gprintPanel() {
  const editor = popover('Реакция', `${ff('Что сделать', full(sel('Вывести в консоль', EFFECTS, { label: 'Реакция' })))}
${ff('Текст', area(RUN_CFG, { label: 'Текст', rows: 6 }), { desc: '{{атрибут}} — его значение: вывод показывает то, что участник уже настроил. Разметка: [ok] [warn] [err] [accent] [b] … [/]' })}
${row(`${ibtn('bold', 'Жирный [b]', { s: 'xs' })}${ibtn('circle-check', 'Успех [ok]', { s: 'xs' })}${ibtn('triangle-alert', 'Предупреждение [warn]', { s: 'xs' })}${ibtn('circle-x', 'Ошибка [err]', { s: 'xs' })}${ibtn('highlighter', 'Акцент [accent]', { s: 'xs' })}${ibtn('braces', 'Вставить поле или аргумент', { s: 'xs' })}`)}
${ff('Как выглядит сейчас', conPre(['hostname router', '!', 'interface eth0', ' ip address 10.0.0.1 255.255.255.0', '!', 'interface eth1', ' ip address', '!', 'end']), { desc: 'С текущими значениями атрибутов тестового прогона' })}
${ff('Поток', seg(['Вывод', 'Ошибки'], 0, { stretch: true, label: 'Поток' }))}
${ff('Задержка', inp('нет', { label: 'Задержка' }), { desc: 'Пока вывод с задержкой не закончился, ввод закрыт; Ctrl+C прерывает остаток' })}`, 'Убрать реакцию');
  return `${phead(`${ROUTER.title} › Привилегированный › Команда на месте`, '<span class="tb-simed-mono">show running-config</span>')}
${ff('Режим', txt('Привилегированный — не меняется', 'body-s'))}
${commandBody({ effects: fx('вывести: hostname {{Имя устройства}} …', editor) })}`;
}

/**
 * Inspector of an arrow that asks a password first: `enable` from «Пользователь» to «Привилегированный», with the
 * editor of the reaction «Спросить в консоли» open. The answer decides whether the session moves.
 * @returns {string}
 */
export function gaskPanel() {
  const branches = `<div class="tb-simed-sw">
<div class="tb-simed-sw__case"><div class="tb-simed-sw__when">${mark('split', 'Если')}<span class="ou-text ou-text--body-s ou-text--w-semibold" style="flex:1">Если ответ</span></div>
<div class="tb-simed-sw__body">${full(sel('Совпадает с правилом', ['Совпадает с правилом', 'Ответ пустой'], { label: 'Что проверяем' }))}${full(mono('^cisco$', { label: 'Правило ответа' }))}
<span class="ou-formfield__lbl">Тогда</span>${txt('Переход в «Привилегированный»', 'body-s')}</div></div>
<div class="tb-simed-sw__case"><div class="tb-simed-sw__when">${mark('corner-down-right', 'Иначе')}<span class="ou-text ou-text--body-s ou-text--w-semibold">иначе — остаётся в «Пользователь»</span></div>
<div class="tb-simed-sw__body">${fx('вывести, ошибки: % Bad secrets')}</div></div>
<div class="tb-simed-sw__case"><div class="tb-simed-sw__when">${mark('octagon-x', 'Отмена')}<span class="ou-text ou-text--body-s ou-text--w-semibold">Ctrl+C — остаётся в «Пользователь»</span></div>
<div class="tb-simed-sw__body">${txt('Консоль печатает ^C и возвращает приглашение', 'body-s tone-muted')}</div></div></div>`;
  const editor = popover('Реакция', `${ff('Что сделать', full(sel('Спросить в консоли', EFFECTS, { label: 'Реакция' })))}
${ff('Текст запроса', mono('Password: ', { label: 'Текст запроса' }))}
${sw('Скрытый ввод', true, { desc: 'Ответ не виден и никуда не записывается: протокол хранит только ветку' })}
<span class="ou-formfield__lbl">Ветки ответа</span>
${branches}`, 'Убрать реакцию');
  return `${phead(`${ROUTER.title} › Переход`, '<span class="tb-simed-mono">enable</span>')}
${fromTo('Пользователь', 'Привилегированный')}
${commandBody({ effects: fx('спросить, скрытый ввод: Password:', editor) })}
${txt('Запрос на стрелке решает, состоится ли переход: верный ответ — смена режима, иначе режим прежний', 'caption tone-muted')}`;
}

/**
 * Inspector of the route over the graph: its milestones in order and the fields the goal checks.
 * @returns {string}
 */
export function groutePanel() {
  const where = (m) => {
    if (m.edge) {
      const e = GEDGES.find((x) => x.id === m.edge);
      return [e.cmd, `${GSTATES.find((x) => x.id === e.from).title} → ${GSTATES.find((x) => x.id === e.to).title}`];
    }
    return [esc(m.cmd), `в «${GSTATES.find((x) => x.id === m.state).title}»`];
  };
  const list = ROUTE_MS.map((m) => {
    const [c, s] = where(m);
    // Milestone 3 carries a condition: its row opens the milestone inspector (console-graph-route-ms).
    const open = m.n === 3 ? ` role="button" tabindex="0" onclick="showState(null,'console-graph-route-ms')"` : '';
    const cond = m.n === 3 ? hint('split', 'С условием: имя = eth0') : '';
    return `<div class="tb-simed-routescene"${open}>${disc(m.n)}<span class="tb-simed-mono">${c}</span>${cond}${grow}${txt(s, 'caption tone-muted')}</div>`;
  }).join('');
  const goal = [[RA.ip0, '= 10.0.0.1'], [RA.mask0, '= 255.255.255.0'], [RA.up0, '= да'], [RA.saved, '= да']]
    .map(([f, v]) => row(`${ic('circle-check', 14)}${txt(`${f} ${v}`, 'body-s')}`)).join('');
  return `${phead('Маршруты', 'Настройка через консоль')}
${ff('Вехи по порядку', `<div class="ou-stack ou-stack--gap-0">${list}</div>`, { desc: 'Клик по переходу или команде на графе ставит следующую веху; порядок — номер' })}
${ff('Цель проверяет атрибуты', col(goal, 1), { desc: 'Результат настройки — значения атрибутов системы, которые пишут команды. Режим консоли цель тоже может проверить — например, «вышел из режима настройки»' })}
${txt('Порядок команд держит граф: команда доступна только в своём режиме. Маршрут — эталонный путь для оценки: участник, который дошёл до цели другим путём, тоже выполнил задание', 'caption tone-muted')}
${ff('Оценка маршрута', inp('1', { label: 'Оценка маршрута', w: 'var(--wf-size-72)' }))}`;
}

/**
 * Inspector of one milestone of the route over the graph (owner, 2026-12-23): milestone 3 — the arrow `interface` from
 * «Настройка» to «Интерфейс», counted only for the interface eth0. The condition takes the same kinds as a command of
 * the graph; without one, any parsed line of the command counts.
 * @returns {string}
 */
export function gmsPanel() {
  const cond = termRow('Значение аргумента', `${full(sel('имя', ['имя'], { label: 'Аргумент' }))}${rulesBlock([{ title: '^eth0$', kind: 'Регулярное выражение' }])}`);
  return `${phead('Маршрут «Настройка через консоль» › Веха 3', '<span class="tb-simed-mono">interface</span>')}
${ff('Где', row(`${txt('Переход «Настройка → Интерфейс»', 'body-s')}${grow}${btn('Открыть переход', { v: 'ghost', s: 's', icon: 'arrow-right', go: 'console-graph-edge' })}`), { desc: 'Веха стоит на стрелке или на команде на месте; поменять место — снять веху и поставить на другой команде' })}
${ff('Засчитана, если', `<div class="tb-simed-sw__terms">${cond}</div>${btn('Добавить условие', { v: 'ghost', s: 's', icon: 'plus' })}`, { desc: 'Без условия — на любой строке этой команды, которую консоль разобрала' })}
${txt('Условие — те же виды, что у команды: флаг, значение аргумента, строка, режим консоли, поля и атрибуты. Здесь участник должен войти в настройку именно eth0: interface eth1 переводит в «Интерфейс», но веху не засчитывает', 'caption tone-muted')}
${btn('Убрать веху', { v: 'ghost', s: 's', icon: 'trash-2' })}`;
}

/**
 * Inspector of an attribute of the system: «eth0: IP-адрес». An attribute is a field without a place on any scene: the
 * participant sees it only through the output of commands.
 * @returns {string}
 */
export function gattrPanel() {
  const line = (icon, label, meta, go) => stateLine(icon, label, meta, go);
  const writers = col([
    line('pen-line', txt('ip address', 'mono-s'), 'в «Интерфейс» при eth0', 'console-graph-here'),
  ].join(''), 0);
  const readers = col([
    line('text', txt('show running-config', 'mono-s'), 'вывод в «Привилегированный»', 'console-print'),
    line('target', txt('Цель', 'body-s'), '= 10.0.0.1', 'console-graph-route'),
  ].join(''), 0);
  return `${phead('Сценарий › Атрибуты системы', RA.ip0)}
${acc(`${accItem('Основное', col(`
${ff('Название', inp(RA.ip0, { label: 'Название' }), { desc: 'По названию атрибут подставляется в текст: {{eth0: IP-адрес}}' })}
${ff('Тип', seg(['Текст', 'Признак', 'Выбор'], 0, { stretch: true, label: 'Тип' }))}
${ff('Значение в начале прогона', inp('', { label: 'Значение в начале прогона', ph: 'пусто' }), { desc: 'Так система выглядит до первой команды участника' })}`, 4), { open: true })}
${accItem('Кто пишет', writers, { open: true, sub: '1 команда' })}
${accItem('Кто читает', readers, { open: true, sub: 'вывод и цель' })}`)}
${txt('Атрибут — поле без места на сцене: участник не видит его прямо, только через вывод команд. Пишет последняя команда, цель проверяет значение в момент проверки', 'caption tone-muted')}`;
}

/**
 * The dictionary of the router console: how each command is written and what it does in every mode that holds it.
 * `where` — per mode: `to` a mode for an arrow, `here` for a command on the spot; `any` — the card «Во всех режимах».
 */
const DICT = [
  { c: 'interface', syn: 'interface <имя>', sum: 'Войти в настройку интерфейса', where: [['Настройка', 'переход в «Интерфейс»']] },
  { c: 'ip address', syn: 'ip address <адрес> <маска>', sum: 'Задать адрес интерфейса', where: [['Интерфейс', 'на месте · пишет адрес и маску']] },
  { c: 'enable', syn: 'enable', sum: 'Привилегированный режим', where: [['Пользователь', 'переход · спрашивает пароль']] },
  { c: 'disable', syn: 'disable', sum: 'Выйти из привилегированного режима', where: [['Привилегированный', 'переход в «Пользователь»']] },
  { c: 'configure terminal', syn: 'configure terminal', sum: 'Режим настройки', where: [['Привилегированный', 'переход в «Настройка»']] },
  { c: 'exit', syn: 'exit', sum: 'На уровень выше', where: [['Настройка', 'переход в «Привилегированный»'], ['Интерфейс', 'переход в «Настройка»']] },
  { c: 'end', syn: 'end', sum: 'Выйти из настройки', where: [['Настройка', 'переход в «Привилегированный»'], ['Интерфейс', 'переход в «Привилегированный»']] },
  { c: 'no shutdown', syn: 'no shutdown', sum: 'Включить интерфейс', where: [['Интерфейс', 'на месте · пишет «включён» = да']] },
  { c: 'clear', syn: 'clear', sum: 'Очистить экран', any: true, where: [] },
  { c: 'shutdown', syn: 'shutdown', sum: 'Выключить интерфейс', where: [['Интерфейс', 'на месте · пишет «включён» = нет']] },
  { c: 'description', syn: 'description <текст…>', sum: 'Описание интерфейса', where: [['Интерфейс', 'на месте · пишет описание']] },
  { c: 'hostname', syn: 'hostname <имя>', sum: 'Имя устройства', where: [['Настройка', 'на месте · пишет «Имя устройства»']] },
  { c: 'show version', syn: 'show version', sum: 'Версия системы', where: [['Пользователь', 'на месте · выводит']] },
  { c: 'ping', syn: 'ping <адрес>', sum: 'Проверить связь', where: [['Пользователь', 'на месте · выводит']] },
  { c: 'show running-config', syn: 'show running-config', sum: 'Текущая конфигурация', where: [['Привилегированный', 'на месте · выводит']] },
  { c: 'write memory', syn: 'write memory', sum: 'Сохранить конфигурацию', where: [['Привилегированный', 'на месте · пишет «Конфигурация сохранена»']] },
  { c: 'show history', syn: 'show history', sum: 'История команд', any: true, where: [] },
];

/**
 * The dictionary view of the router console: a table of commands — how each is written, what it is for and what it
 * does in every mode that holds it. The same data as the graph, read by command instead of by mode.
 * @param {string} [selCmd] the selected command
 * @returns {string}
 */
export function consoleDict(selCmd) {
  const where = (d) => (d.any ? tag('во всех режимах', 'info') : d.where.map(([m, what]) => `<div class="ou-stack ou-stack--row ou-stack--wrap ou-stack--gap-1" style="align-items:baseline">${tag(m, 'neutral')}${txt(what, 'caption tone-muted')}</div>`).join(''));
  const rows = DICT.map((d) => [
    `<span class="tb-simed-mono" style="white-space:nowrap">${esc(d.syn)}</span>`,
    txt(d.sum, 'body-s'),
    `<div class="ou-stack ou-stack--gap-1" style="align-items:flex-start">${where(d)}</div>`,
    // A row ends with its delete command (owner, 2026-12-22); scopes are added in the drawer only.
    ibtn('x', `Удалить команду ${d.c}`, { s: 'xs' }),
  ]);
  const table = grid(['Команда', 'Описание', 'Где действует и что делает', ''], rows, { cols: ['', '', '', 'var(--wf-size-36)'], center: [3] });
  // Columns take the width of their content and wrap (owner, 2026-12-22): in a narrow window the table fits the
  // centre, and the delete cross of a row stays in sight instead of sliding past the edge.
  const sel = selCmd ? DICT.findIndex((d) => d.c === selCmd) : -1;
  // The selected row is marked as the grid marks a selection.
  let n = -1;
  const marked = table.replace(/<tr>/g, (m) => { n += 1; return n - 1 === sel ? '<tr class="is-selected" aria-selected="true">' : m; });
  return `${row(`${inp('', { label: 'Найти команду', ph: 'Найти команду', affix: ic('search', 14) })}${grow}${txt(`команд ${DICT.length} · режимов ${GSTATES.length}`, 'body-s tone-muted')}`)}<div class="tb-simed-cdict">${marked}</div>`;
}

/**
 * Inspector of a command of the router dictionary seen from the dictionary view: `interface`. How the command is
 * written lives here, and its scopes: the modes where it acts and whether it changes the mode there. A scope added here
 * becomes an arrow or a command on the spot of the graph; its conditions and reactions are edited on the graph.
 * @param {{menu?: boolean}} [o] menu: the list of «Добавить область действия» is open
 * @returns {string}
 */
export function gdictPanel(o = {}) {
  const MODES = GSTATES.map((x) => x.title);
  const scope = (mode, what, go) => `<div class="ou-stack ou-stack--row ou-stack--gap-1" style="align-items:center;--ou-select-min-width:0"><div style="flex:1;min-width:0">${full(sel(mode, MODES, { label: 'Режим' }))}</div><div style="flex:1;min-width:0">${full(sel(what, ['На месте', ...MODES.map((m) => `→ ${m}`)], { label: 'Что делает' }))}</div>${ibtn('workflow', 'Открыть на графе', { s: 'xs', go })}${ibtn('x', 'Убрать область действия', { s: 'xs' })}</div>`;
  const item = (icon, title, meta, dis) => `<button type="button" class="ou-menu__item" role="menuitem"${dis ? ' aria-disabled="true"' : ''}><span class="ou-menu__item-ico">${ic(icon, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span><span class="ou-menu__item-meta">${meta}</span></button>`;
  const menu = o.menu ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Добавить область действия" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:20;min-width:var(--wf-size-280)">${GSTATES.map((x) => item(x.start ? 'circle-play' : 'circle-dot', x.title, x.id === 'conf' ? 'уже есть' : x.prompt, x.id === 'conf')).join('')}<div class="ou-menu__divider" role="separator"></div>${item('layers-2', 'Во всех режимах', '')}</div>` : '';
  const add = `<div style="position:relative"${o.menu ? ' data-wf-scrollto' : ''}>${btn('Добавить область действия', { v: 'ghost', s: 's', icon: 'plus' })}${menu}</div>`;
  const where = col(`${scope('Настройка', '→ Интерфейс', 'console-graph-edge')}${add}`, 2);
  return `${phead(`${ROUTER.title} › Команды`, '<span class="tb-simed-mono">interface</span>')}
${acc(`${accItem('Основное', col(`
${ff('Имя', mono('interface', { label: 'Имя' }))}
${ff('Другие имена', mono('int', { label: 'Другие имена' }), { desc: 'Сокращение, которое система тоже понимает' })}
${ff('Описание', inp('Войти в настройку интерфейса', { label: 'Описание' }))}`, 4), { open: true })}
${accItem('Аргументы', col(`${ff('<span class="tb-simed-mono">&lt;имя&gt;</span>', txt('обязательный · правило ^(eth0|eth1)$', 'body-s'))}`, 2), { open: true, sub: '1' })}
${accItem('Где действует', where, { open: true, sub: '1 режим' })}
${accItem('Справка', conPre(['Войти в настройку интерфейса', 'Использование: interface <имя>']), { open: false, sub: 'собирается из описания' })}`)}
${txt('Область действия — режим, где команда доступна, и меняет ли она там режим. Добавленная здесь, она появляется на графе стрелкой или командой на месте; условия и реакции правятся на графе. В режиме без области действия команда попадает в ловушку неопределённых', 'caption tone-muted')}`;
}
