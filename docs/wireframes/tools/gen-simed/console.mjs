/**
 * @module gen-simed/console
 * @description Consoles on the model of decisions 127–139 (plan К0, 2026-12-22): the DESCRIPTION of a console is a
 * property of the scenario (prompt, banner, parsing switches, look and its own dictionary of commands), the PLACE of a
 * console is on a scene (the window, «принимает ввод», hidden, the element that holds it, reactions to a parsed line).
 * The player draws the console window itself over the screenshot. Everything console-shaped that several states share
 * lives here: the illustration data, the console window on the canvas, tree nodes and inspector panels.
 */
import {
  SC, FD, SCENE_TITLE, ic, btn, ibtn, seg, tag, sel, inp, area, ff, sw, swBare, row, col, grow, txt, acc, accItem, box,
  HANDLES, xywh, esc, grid,
} from './lib.mjs';
import { phead, node } from './shell.mjs';
import { rulesBlock } from './panels.mjs';

/**
 * The look of the console of the illustration: the scenario's data, passed to the canvas as custom properties.
 * Consolas is in the base set of Windows, so the check «шрифта нет у участника» stays quiet.
 */
export const CON_LOOK = {
  font: 'Consolas', fallback: 'Courier New', size: 22,
  bg: '#0F172A', color: '#E2E8F0', ok: '#4ADE80', warn: '#FACC15', err: '#F87171', accent: '#38BDF8', caret: '#E2E8F0',
};

/** Where the console stands on «Рабочий стол»: over the «Лента событий» frame of the screenshot, in scene pixels. */
export const CON_PLACE = { scene: 'home', x: 404, y: 553, w: 1477, h: 526 };

/**
 * The console of the illustration (decision 134: its own dictionary). Commands are the ones a support engineer of the
 * document system would type; `ping` is parsed by a regular expression, the fallback of decision 129.
 */
export const CON = {
  id: 'admin', title: 'Консоль администратора', prompt: 'admin@sed-app:~$', caseSensitive: true, parseFault: true, completion: 'commands',
  banner: 'СЭД 4.2 · сервер sed-app\nВведите [b]help[/] — список команд',
  commands: [
    { id: 'help', name: 'help', summary: 'Список команд' },
    { id: 'ls', name: 'ls', aliases: ['dir'], summary: 'Файлы каталога', flags: 2, args: 1 },
    {
      id: 'systemctl', name: 'systemctl', summary: 'Управление службами', flags: 1,
      sub: [{ id: 'status', name: 'status', summary: 'Состояние службы' }, { id: 'restart', name: 'restart', summary: 'Перезапустить службу' }],
    },
    { id: 'journalctl', name: 'journalctl', summary: 'Журнал службы', flags: 3 },
    { id: 'sudo', name: 'sudo', summary: 'Выполнить от имени администратора', args: 1 },
    { id: 'ping', name: 'ping', summary: 'Проверить связь с узлом', pattern: true },
  ],
};

/** Usage of `journalctl` as the player assembles it from the declaration (exchange-format.md, 3.9). */
export const USAGE_JOURNAL = [
  'Журнал службы',
  'Использование: journalctl -u <служба> [-n <строк>] [-f]',
  '  -u, --unit <служба>   sed-mail | sed-web',
  '  -n, --lines <строк>   целое число от 1 до 1000',
  '  -f, --follow          следить за журналом',
];
/** Usage of `systemctl restart`. */
export const USAGE_RESTART = [
  'Перезапустить службу',
  'Использование: systemctl restart <служба>',
];

/** Text fields of the scenario: the only fields a captured value can be written into. */
const TEXT_FIELDS = SC.fields.filter((f) => !['choice', 'check'].includes(f.kind)).map((f) => f.title);

/* ───────────────────────── Console window ───────────────────────── */

/**
 * Print markup (decision 132) to HTML: `[ok]`, `[warn]`, `[err]`, `[accent]`, `[b]`, closed by `[/]`.
 * @param {string} s
 * @returns {string}
 */
export function conMarkup(s) {
  return esc(s).replace(/\[(ok|warn|err|accent|b)\]([\s\S]*?)\[\/\]/g, (_, k, t) => `<span class="tb-simed-console__${k}">${t}</span>`);
}

/**
 * The console window drawn by the player over the screenshot.
 * @param {Array<string|{in: string, p?: string}|{err: string}|{ask: string, value?: string}>} lines output lines (with
 *   print markup), input lines `{in}` after the prompt (`p` — the prompt of the mode the line was typed in), lines of the `err` stream, the line of a request `{ask}`
 * @param {object} [o]
 * @param {boolean} [o.caret] the input line with the caret is drawn last (`false` while output with a delay runs)
 * @param {string} [o.typed] text typed on the input line before the caret
 * @param {string} [o.ask] an open request: its text stands instead of the prompt, the answer is not echoed
 * @param {boolean} [o.selected] selected on the canvas: an outline and handles
 * @param {object} [o.place] window in scene pixels, CON_PLACE by default
 * @param {string} [o.prompt] the prompt of the current mode, the console's own by default
 * @returns {string}
 */
export function consoleView(lines, o = {}) {
  const p = o.place ?? CON_PLACE;
  const L = CON_LOOK;
  const vars = `--con-font:'${L.font}';--con-fallback:'${L.fallback}';--con-size:${L.size};--con-bg:${L.bg};--con-color:${L.color};--con-ok:${L.ok};--con-warn:${L.warn};--con-err:${L.err};--con-accent:${L.accent};--con-caret:${L.caret}`;
  const pr = (p) => `<span class="tb-simed-console__prompt">${esc(p ?? o.prompt ?? CON.prompt)}</span> `;
  const prompt = pr();
  const lineHtml = (l) => {
    if (typeof l === 'string') return `<div class="tb-simed-console__line">${conMarkup(l)}</div>`;
    if (l.in !== undefined) return `<div class="tb-simed-console__line">${pr(l.p)}${esc(l.in)}</div>`;
    if (l.err !== undefined) return `<div class="tb-simed-console__line tb-simed-console__err">${esc(l.err)}</div>`;
    return `<div class="tb-simed-console__line">${esc(l.ask)}${esc(l.value ?? '')}</div>`;
  };
  const caret = '<span class="tb-simed-console__caret"></span>';
  const input = o.ask !== undefined ? `<div class="tb-simed-console__line">${esc(o.ask)}${caret}</div>`
    : o.caret === false ? '' : `<div class="tb-simed-console__line">${prompt}${esc(o.typed ?? '')}${caret}</div>`;
  const win = `<div class="tb-simed-console${o.selected ? ' is-selected' : ''}" data-wf-demo style="${box(p.x, p.y, p.w, p.h)};${vars}" role="img" aria-label="${CON.title}">${lines.map(lineHtml).join('')}${input}</div>`;
  return o.selected ? `${win}<span class="tb-simed-console__frame" style="${box(p.x, p.y, p.w, p.h)}"><span class="tb-simed-zone__tag">${tag(`Консоль: ${CON.title}`, 'accent')}</span>${HANDLES}</span>` : win;
}

/** The banner lines of the illustration console. */
export const BANNER = CON.banner.split('\n');

/* ───────────────────────── Tree nodes ───────────────────────── */

/**
 * Children of the scenario's «Консоли» node (decision 139): the console, its «Режимы» and «Команды» under it,
 * subcommands under their command.
 * @param {{kind?: string, id?: string}} [sel] selection: `console`, or `command` with the id `<команда>` or
 *   `<команда>/<подкоманда>`
 * @returns {string}
 */
export function consoleNodes(sel = {}) {
  const cmdNode = (c) => {
    const subs = (c.sub ?? []).map((s) => node({
      label: s.name, mono: true, icon: 'terminal', sel: sel.kind === 'command' && sel.id === `${c.id}/${s.id}`,
      go: s.id === 'restart' ? 'console-subcommand' : undefined,
    })).join('');
    const go = { journalctl: 'console-command', ping: 'console-pattern' }[c.id];
    return node({
      label: c.name, mono: true, icon: c.pattern ? 'regex' : 'terminal', meta: c.sub ? `подкоманд ${c.sub.length}` : '',
      sel: sel.kind === 'command' && sel.id === c.id, open: !!subs && sel.id?.startsWith(`${c.id}/`), kids: subs || undefined,
      go: sel.kind === 'command' && sel.id === c.id ? undefined : go,
    });
  };
  const open = sel.kind === 'console' || sel.kind === 'command';
  // Every console has a graph of modes (owner, 2026-12-22); a shell without modes has one, the start one.
  const modes = node({ label: 'Режимы', icon: 'workflow', meta: '1', open: sel.kind === 'console', kids: node({ label: 'Оболочка', icon: 'circle-play', meta: CON.prompt }) });
  const cmds = node({ label: 'Команды', icon: 'book-open', meta: String(CON.commands.length), open: sel.kind === 'command', kids: CON.commands.map(cmdNode).join('') });
  return node({
    // No «+» on the console row (owner, 2026-12-23): modes and commands are added on their own rows.
    label: CON.title, icon: 'square-terminal', meta: 'режим 1', open, sel: sel.kind === 'console', noAdd: true,
    kids: modes + cmds, go: sel.kind === 'console' ? undefined : 'consoles',
  });
}

/**
 * Children of the scene's «Консоли» node: the place of the console on the scene, with its eye, as a field placement.
 * @param {boolean} [selected]
 * @returns {string}
 */
export function consolePlaceNodes(selected) {
  return node({ label: CON.title, icon: 'square-terminal', sel: !!selected, go: selected ? undefined : 'console-place', trail: ibtn('eye', 'Видно — скрыть', { s: 'xs' }) });
}

/* ───────────────────────── Panels ───────────────────────── */

export const full = (html) => html.replace('ou-field--s', 'ou-field--s ou-field--full');
const two = (a, b) => `<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr));--ou-select-min-width:0">${a}${b}</div>`;
const color = (label, value) => ff(label, `<button class="ou-color-trigger" type="button" aria-label="${label}"><span class="ou-color-trigger__swatch" data-wf-demo style="--swatch: ${value};"></span><span class="ou-color-trigger__value">${value}</span></button>`);
export const mono = (value, o = {}) => inp(value, o).replace('ou-field__input"', 'ou-field__input tb-simed-mono"');
/** A preview in the console font: usage of a command, a sample line. */
export const conPre = (lines) => `<pre class="tb-simed-conpre">${lines.map(conMarkup).join('\n')}</pre>`;

/**
 * Inspector of the description of the console (scenario level).
 * @param {{open?: 'main'|'commands', hover?: string}} [o] open: which sections stand open; hover: the command whose
 *   usage the preview shows
 * @returns {string}
 */
export function consolePanel(o = {}) {
  const L = CON_LOOK;
  const isCmd = o.open === 'commands';
  const main = col(`
${ff('Название', inp(CON.title, { label: 'Название' }))}
${ff('Приглашение', mono(CON.prompt, { label: 'Приглашение' }), { desc: '{{поле}} подставляет значение поля сценария в момент показа приглашения' })}
${ff('Приветствие', area(CON.banner, { label: 'Приветствие', rows: 2 }), { desc: 'Консоль показывает его, когда появляется в прогоне впервые. Разметка — как у реакции «Вывести»' })}
${sw('Регистр имён различается', CON.caseSensitive, { desc: 'Имена команд, подкоманд и флагов: LS и ls — разные' })}
${sw('Неразобранная строка — сбой', CON.parseFault, { desc: 'Неизвестная команда и ошибка в синтаксисе — отказ системы. Выключено — лишний шаг со стоимостью команды' })}
${ff('Дополнение по Tab', seg(['Выключено', 'Команды', 'Всё'], 1, { stretch: true, label: 'Дополнение по Tab' }), { desc: 'Команды — имена команд и подкоманд; всё — ещё флаги и значения из списков' })}`, 4);
  const look = col(`
${two(ff('Шрифт', full(sel(L.font, ['Consolas', 'Courier New', 'Lucida Console'], { label: 'Шрифт' }))), ff('Размер, px', inp(String(L.size), { label: 'Размер' })))}
${two(color('Фон', L.bg), color('Текст', L.color))}
${two(color('[ok] Успех', L.ok), color('[warn] Предупреждение', L.warn))}
${two(color('[err] Ошибка', L.err), color('[accent] Акцент', L.accent))}
${two(color('Курсор', L.caret), '')}
${txt('Нет своего вида — консоль берёт вид консолей из «Вида информационной системы»', 'caption tone-muted')}`, 4);
  const hover = o.hover ?? 'journalctl';
  const cmdRow = (c) => `<div class="tb-simed-conrow${c.id === hover ? ' is-hover' : ''}" role="button" tabindex="0"><span class="tb-simed-conrow__grip" aria-hidden="true">${ic('grip-vertical', 14)}</span><span class="tb-simed-conrow__ico">${ic(c.pattern ? 'regex' : 'terminal', 14)}</span>${txt(c.name, 'mono-s')}${txt(c.summary, 'caption tone-muted')}${grow}${c.sub ? tag(`подкоманд ${c.sub.length}`, 'neutral') : ''}${ic('chevron-right', 14)}</div>`;
  const commands = col(`
${inp('', { label: 'Найти команду', ph: 'Найти команду', affix: ic('search', 14) })}
<div class="ou-stack ou-stack--gap-0">${CON.commands.map(cmdRow).join('')}</div>
${btn('Добавить команду', { v: 'ghost', s: 's', icon: 'plus' })}
${ff(`Справка «${hover}»`, conPre(USAGE_JOURNAL), { desc: 'Её печатает плеер при ошибке в команде: собрана из описания, вручную не пишется' })}`, 4);
  const modes = col(`<div class="tb-simed-routescene" onclick="showState(null,'console-graph')" role="button" tabindex="0">${ic('circle-play', 14)}${txt('Оболочка', 'body-s')}${grow}${txt(`начальный · ${CON.prompt}`, 'caption tone-muted')}${ic('chevron-right', 14)}</div>
${txt('Что делает каждая команда и куда она переводит — на графе консоли. У этой консоли режим один: все команды выполняются на месте', 'caption tone-muted')}
${btn('Открыть граф', { v: 'ghost', s: 's', icon: 'workflow', go: 'console-graph' })}`, 2);
  const where = `<div class="tb-simed-routescene" onclick="showState(null,'console-place')" role="button" tabindex="0">${ic('square-terminal', 14)}${txt(SCENE_TITLE.home, 'body-s')}${grow}${txt('принимает ввод', 'caption tone-muted')}${ic('chevron-right', 14)}</div>`;
  return `${phead('Сценарий › Консоли', CON.title)}
${acc(`${accItem('Основное', main, { open: !isCmd })}${accItem('Вид', look, { open: !isCmd })}${accItem('Команды', commands, { open: isCmd, sub: `${CON.commands.length} · свой словарь консоли`, go: isCmd ? undefined : 'console-commands' })}${accItem('Режимы', modes, { open: !isCmd, sub: '1 · граф сессии' })}${accItem('Где стоит', where, { open: true, sub: '1 сцена' })}`)}
${txt('Описание общее для всех сцен и устройств. Экран, история команд и режим консоли — одни на весь прогон: на другой сцене та же консоль показывает тот же экран', 'caption tone-muted')}`;
}

/**
 * One flag of a command, as an accordion item.
 * @param {object} f
 * @param {boolean} open
 * @returns {string}
 */
function flagItem(f, open) {
  const valueKind = f.choices ? 1 : f.rule ? 2 : f.value ? 0 : -1;
  const body = col(`
${two(ff('Короткий', mono(f.short ?? '', { label: 'Короткий', affix: '-' })), ff('Длинный', mono(f.long ?? '', { label: 'Длинный', affix: '--' })))}
${sw('Со значением', !!f.value, { desc: f.value ? 'Значение — следующим словом, после «=» или слитно: -n5' : '' })}
${f.value ? ff('Значение', seg(['Любое', 'Из списка', 'По правилу'], valueKind, { stretch: true, label: 'Значение' })) : ''}
${f.choices ? ff('Допустимые значения', `<div class="ou-combo ou-combo--s ou-combo--full"><div class="ou-combo__control">${f.choices.map((v) => `<span class="ou-combo__chip"><span class="ou-combo__chip-label">${v}</span><button type="button" class="ou-combo__chip-x" aria-label="Убрать: ${v}">${ic('x', 12)}</button></span>`).join('')}<input class="ou-combo__input" aria-label="Добавить значение" placeholder="Добавить" /></div></div>`) : ''}
${f.rule ? ff('Правило значения', rulesBlock([{ title: f.rule, kind: 'Число' }])) : ''}
${sw('Обязательный', !!f.required)}
${btn('Убрать флаг', { v: 'ghost', s: 's', icon: 'trash-2' })}`, 4);
  const name = [f.short ? `-${f.short}` : '', f.long ? `--${f.long}` : ''].filter(Boolean).join(', ');
  const sub = [f.value ? (f.choices ? 'из списка' : f.rule ? 'по правилу' : 'со значением') : 'без значения', f.required ? 'обязательный' : ''].filter(Boolean).join(' · ');
  return accItem(`<span class="tb-simed-mono">${name}</span>`, body, { open, sub });
}

/**
 * Inspector of a command with flags: `journalctl` of the illustration.
 * @returns {string}
 */
export function commandPanel() {
  const flags = [
    { short: 'u', long: 'unit', value: true, choices: ['sed-mail', 'sed-web'], required: true },
    { short: 'n', long: 'lines', value: true, rule: 'Целое число от 1 до 1000' },
    { short: 'f', long: 'follow' },
  ];
  const main = col(`
${ff('Имя', mono('journalctl', { label: 'Имя' }))}
${ff('Другие имена', `<div class="ou-combo ou-combo--s ou-combo--full"><div class="ou-combo__control"><input class="ou-combo__input" aria-label="Другие имена" placeholder="Например, journal" /></div></div>`)}
${ff('Описание', inp('Журнал службы', { label: 'Описание' }), { desc: 'Первая строка справки и подпись в списке по Tab' })}
${ff('Разбор строки', seg(['Флаги и аргументы', 'Регулярное выражение'], 0, { stretch: true, label: 'Разбор строки' }))}`, 4);
  const conflicts = col(`${row(`${tag('-f, --follow', 'neutral')}${txt('и', 'body-s')}${tag('-n, --lines', 'neutral')}${grow}${ibtn('x', 'Убрать пару', { s: 'xs' })}`)}
${btn('Добавить пару', { v: 'ghost', s: 's', icon: 'plus' })}`, 2);
  return `${phead(`${CON.title} › Команда`, '<span class="tb-simed-mono">journalctl</span>')}
${acc(`${accItem('Основное', main, { open: true })}
${accItem('Флаги', `${acc(flags.map((f, i) => flagItem(f, i === 0)).join(''))}${btn('Добавить флаг', { v: 'ghost', s: 's', icon: 'plus' })}`, { open: true, sub: '3' })}
${accItem('Аргументы', col(`${txt('Аргументов нет', 'body-s tone-muted')}${btn('Добавить аргумент', { v: 'ghost', s: 's', icon: 'plus' })}`, 2), { open: true })}
${accItem('Подкоманды', col(`${txt('Подкоманд нет', 'body-s tone-muted')}${btn('Добавить подкоманду', { v: 'ghost', s: 's', icon: 'plus' })}`, 2), { open: false })}
${accItem('Несовместимые флаги', conflicts, { open: true, sub: '1 пара' })}
${accItem('Справка', conPre(USAGE_JOURNAL), { open: true, sub: 'собрана из описания' })}`)}`;
}

/**
 * Inspector of a subcommand with an argument: `systemctl › restart` of the illustration.
 * @returns {string}
 */
export function subcommandPanel() {
  const arg = col(`
${ff('Имя в справке', mono('служба', { label: 'Имя в справке', affix: '&lt;' }))}
${sw('Обязательный', true)}
${ff('Правило значения', rulesBlock([{ title: '^sed-(mail|web)$', kind: 'Регулярное выражение' }]))}
${ff('Записать в поле', full(sel('Не записывать', ['Не записывать', ...TEXT_FIELDS], { label: 'Записать в поле' })), { desc: 'Только текстовое поле. Значение пишется, как реакция «Вписать значение», до реакций на команду' })}
${sw('Забирает остаток строки', false, { desc: 'Только у последнего аргумента: всё, что осталось после него, — одно значение' })}
${btn('Убрать аргумент', { v: 'ghost', s: 's', icon: 'trash-2' })}`, 4);
  const main = col(`
${ff('Имя', mono('restart', { label: 'Имя' }))}
${ff('Описание', inp('Перезапустить службу', { label: 'Описание' }))}`, 4);
  return `${phead(`${CON.title} › systemctl › Подкоманда`, '<span class="tb-simed-mono">restart</span>')}
${acc(`${accItem('Основное', main, { open: true })}
${accItem('Аргументы', `${acc(accItem('<span class="tb-simed-mono">&lt;служба&gt;</span>', arg, { open: true, sub: 'обязательный · по правилу' }))}${btn('Добавить аргумент', { v: 'ghost', s: 's', icon: 'plus' })}`, { open: true, sub: '1' })}
${accItem('Флаги', col(`${txt('Флагов нет', 'body-s tone-muted')}${btn('Добавить флаг', { v: 'ghost', s: 's', icon: 'plus' })}`, 2), { open: false })}
${accItem('Справка', conPre(USAGE_RESTART), { open: true, sub: 'собрана из описания' })}`)}
${txt('Адрес подкоманды в условиях и вехах — systemctl/restart', 'caption tone-muted')}`;
}

/**
 * Inspector of a command parsed by a regular expression (decision 129, the fallback): `ping` of the illustration.
 * @returns {string}
 */
export function patternPanel() {
  const groups = grid(['Группа', 'Записать в поле'], [
    [txt('host', 'mono-s'), full(sel('Не записывать', ['Не записывать', ...TEXT_FIELDS], { label: 'Поле группы host' }))],
    [txt('count', 'mono-s'), full(sel('Не записывать', ['Не записывать', ...TEXT_FIELDS], { label: 'Поле группы count' }))],
  ]);
  const probe = col(`${row(`<div style="flex:1;min-width:0">${mono('ping mail.sed.local -c 3', { label: 'Строка для проверки' })}</div>${tag('совпало', 'success')}`)}
${grid(['Группа', 'Значение'], [[txt('host', 'mono-s'), txt('mail.sed.local', 'mono-s')], [txt('count', 'mono-s'), txt('3', 'mono-s')]])}`, 2);
  const main = col(`
${ff('Имя', mono('ping', { label: 'Имя' }))}
${ff('Описание', inp('Проверить связь с узлом', { label: 'Описание' }))}
${ff('Разбор строки', seg(['Флаги и аргументы', 'Регулярное выражение'], 1, { stretch: true, label: 'Разбор строки' }), { desc: 'Для команды, которую не описать флагами и аргументами. Флагов, аргументов и подкоманд у неё нет' })}
${ff('Выражение', mono('^ping (?<host>[a-z0-9.-]+)(?: -c (?<count>\\d{1,2}))?$', { label: 'Выражение' }), { desc: 'По всей строке. Именованная группа (?<имя>…) может писать значение в поле' })}`, 4);
  return `${phead(`${CON.title} › Команда`, '<span class="tb-simed-mono">ping</span>')}
${acc(`${accItem('Основное', main, { open: true })}
${accItem('Группы', groups, { open: true, sub: '2 из выражения' })}
${accItem('Проверка на примере', probe, { open: true })}
${accItem('Справка', conPre(['Проверить связь с узлом', 'Использование: ping …']), { open: false, sub: 'только описание: выражение в справку не попадает' })}`)}
${txt('Строка не совпала с выражением — ошибка «не подходит по правилу»: плеер печатает описание команды', 'caption tone-muted')}`;
}

/**
 * Inspector of the place of the console on «Рабочий стол».
 * @returns {string}
 */
export function placePanel() {
  const p = CON_PLACE;
  const basics = col(`
${ff('Консоль', `<div style="--ou-select-min-width:0">${full(sel(CON.title, [CON.title], { label: 'Консоль' }))}</div>`)}
${ff('Место и размер', xywh([p.x, p.y, p.w, p.h]))}
${sw('Принимает ввод', true, { desc: 'Выключено — консоль только показывает экран: здесь участник смотрит, вводит на другой сцене' })}
${sw('Скрыто', false, { desc: 'Изначально не видно: показывает реакция «Показать»' })}
${ff('Принадлежит элементу', full(sel('Нет — лежит на сцене', ['Нет — лежит на сцене', 'bg'], { label: 'Принадлежит элементу' })))}`, 4);
  const look = col(`${txt('Приглашение, приветствие, вид, команды и граф режимов — в описании консоли, общем для всех сцен. Своих реакций у места нет: что делает команда, задаёт граф', 'body-s')}${row(`${btn('Открыть описание', { v: 'ghost', s: 's', icon: 'arrow-right', go: 'consoles' })}${btn('Открыть граф', { v: 'ghost', s: 's', icon: 'workflow', go: 'console-graph' })}`)}`, 2);
  return `${phead(`${SCENE_TITLE.home} › Место консоли`, CON.title)}
${acc(`${accItem('Основное', basics, { open: true })}${accItem('Описание консоли', look, { open: true })}`)}
${txt('Клик по консоли в прогоне ставит в неё фокус, как в поле. Tab в консоли — дополнение, Shift+Tab — шаг обхода назад', 'caption tone-muted')}`;
}

/* ───────────────────────── Reactions ───────────────────────── */

export const mark = (icon, tip) => `<span class="tb-simed-rx__if" role="img" aria-label="${tip}" title="${tip}">${ic(icon, 16)}</span>`;

/**
 * One row of a condition, in the markup of the condition editor (panels.mjs, conditionRows).
 * @param {string} kind what is checked
 * @param {string} params markup of its parameters
 * @param {{op?: string, open?: boolean}} [o] op: «и» / «или» before the row; open: the «Что проверяем» list is open
 * @returns {string}
 */
export function termRow(kind, params, o = {}) {
  const KINDS = ['Флаг дан', 'Значение аргумента', 'Строка совпала', 'Режим консоли', 'Поля заполнены', 'Значение поля', 'Значение атрибута', 'Элемент виден'];
  const list = o.open ? kindMenu(kind) : '';
  const head = `<div class="tb-simed-sw__rowhead"><label class="tb-simed-sw__neg">${swBare(false, 'Не')}<span class="ou-text ou-text--body-s">не</span></label><div style="position:relative;flex:1;min-width:0;--ou-select-min-width:0">${full(sel(kind, KINDS, { label: 'Что проверяем' }))}${list}</div>${ibtn('x', 'Убрать из условия', { s: 'xs' })}</div>`;
  const op = o.op ? `<div class="tb-simed-sw__join">${sel(o.op, ['и', 'или'], { label: 'И или или' })}</div>` : '';
  return `${op}<div class="tb-simed-sw__row">${head}<div class="tb-simed-sw__params">${params}</div></div>`;
}

/**
 * The opened «Что проверяем» list of a command of the graph: the console kinds first, then the common ones.
 * @param {string} cur
 * @returns {string}
 */
function kindMenu(cur) {
  const MENU = [['flag', 'Флаг дан', 'флаг команды'], ['brackets', 'Значение аргумента', 'аргумент или флаг и правила'], ['regex', 'Строка совпала', 'регулярное выражение'], ['workflow', 'Режим консоли', 'консоль и режим'],
    ['list-checks', 'Поля заполнены', 'поля'], ['text-cursor-input', 'Значение поля', 'поле и правила'], ['database', 'Значение атрибута', 'атрибут системы и правила'], ['eye', 'Элемент виден', 'элемент']];
  return `<div class="ou-menu ou-menu--sm" role="listbox" aria-label="Что проверяем" style="position:absolute;right:0;top:calc(100% + var(--ou-space-1));z-index:20;min-width:var(--wf-size-280)">${MENU.map(([i, t, m], n) => `${n === 4 ? '<div class="ou-menu__divider" role="separator"></div>' : ''}<button type="button" class="ou-menu__item${t === cur ? ' is-selected' : ''}" role="option" aria-selected="${t === cur}"><span class="ou-menu__item-ico">${ic(i, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${t}</span></span><span class="ou-menu__item-meta">${m}</span></button>`).join('')}</div>`;
}

/**
 * A reaction line of a branch: «→ what», the pencil and the cross; `editor` is the popover opened under it.
 * @param {string} text
 * @param {string} [editor]
 * @returns {string}
 */
export const fx = (text, editor = '') => `<div class="tb-simed-sw__fx${editor ? ' is-editing' : ''}" role="button" tabindex="0"${editor ? ' style="position:relative" data-wf-scrollto' : ''}><span class="tb-simed-sw__arrow" aria-hidden="true">→</span>${txt(text, 'body-s')}<span class="tb-simed-sw__edit">${ibtn('pencil', 'Изменить реакцию', { s: 'xs' })}</span>${ibtn('x', 'Убрать реакцию', { s: 'xs' })}${editor}</div>`;

export const popover = (title, body, removeLabel) => `<div class="ou-popover ou-popover--sm ou-popover--no-arrow" role="dialog" aria-label="${title}" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:20;width:var(--wf-size-320)"><div class="ou-popover__header"><div class="ou-popover__header-text"><p class="ou-popover__title">${title}</p></div><button type="button" class="ou-popover__close" aria-label="Закрыть">${ic('x', 16)}</button></div><div class="ou-popover__body">${col(body, 2)}</div><div class="ou-popover__footer">${btn(removeLabel, { v: 'ghost', s: 's', icon: 'trash-2' })}</div></div>`;

/** Reactions «Что сделать» of a command of the graph: the three of the console, then the common ones. */
export const EFFECTS = ['Вывести в консоль', 'Спросить в консоли', 'Очистить экран консоли', 'Перейти на сцену', 'Показать', 'Скрыть', 'Переключить видимость', 'Вписать значение', 'Очистить поле', 'Отказ системы', 'Отметить операцию', 'Завершить прогон', 'Провал'];
