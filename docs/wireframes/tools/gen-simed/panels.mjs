/**
 * @module gen-simed/panels
 * @description Right-panel and overlay builders of the scenario editor wireframe: scene, zone,
 * element, field, key binding, variant, route, focus order, arrow group, image; the scenario
 * parameters window and the modal dialogs.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, S, V, endOf, endsOf, MEDIA, ZONE_ROUTES, ROUTES as MAP_ROUTES, SCENE_TITLE, FT, FD, IMG, zt, ic, btn, ibtn, seg, tag, sel, inp, area, ff, sw, swBare, xywh,
  row, col, grow, txt, acc, accItem, grid, card, esc, OT, OPERATIONS,
} from './lib.mjs';
import { phead, STAGES, node, fieldIcon } from './shell.mjs';
import { deviceProps } from './devices.mjs';
import { RULES_BLOCK, HINT_STALLS, DONE_BUTTON } from './inspector.mjs';
import { LOOK, PLACEHOLDER, colorRow, textToggles, fontMenu } from './look.mjs';

const SCENE_OPTS = Object.values(SCENE_TITLE);
// Show, hide and toggle reach elements and field placements alike (decision 25 of 2026-10-18).
// No «Отказ системы» here (owner, 2026-12-13, decision 29 revised): the refusal is «иначе» of an action of a zone or a key
// binding, a fixed line «→ отказ системы», not a reaction to pick.
const EFFECTS = ['Перейти на сцену', 'Показать', 'Скрыть', 'Переключить видимость', 'Вписать значение', 'Очистить поле', 'Отметить операцию', 'Завершить прогон', 'Провал'];
const ACTIONS = ['Клик', 'Двойной клик', 'Правый клик', 'Наведение', 'Перетаскивание'];
const ACT = { click: 'Клик', dblclick: 'Двойной клик', rightclick: 'Правый клик', hover: 'Наведение', drag: 'Перетаскивание' };

/**
 * Effect row: what to do and with what.
 * @param {string} a effect kind
 * @param {string} b target
 * @param {string[]} [bOpts]
 * @param {number} [delayMs] delay of the effect; absent — at once
 * @returns {string}
 */
/**
 * Header of a reaction card: what to do and the remove button.
 * @param {string} a kind
 * @returns {string}
 */
const fxHead = (a) => `<div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:minmax(0,1fr) auto;align-items:center;flex:1;min-width:0;--ou-select-min-width:0"><div>${sel(a, EFFECTS, { label: 'Реакция' }).replace('ou-field--s', 'ou-field--s ou-field--full')}</div>${ibtn('x', 'Убрать реакцию')}</div>`;

// Every reaction is its own card, as a condition is (owner, 2026-10-18): the header holds what to do and the remove
// button, the body — with what and the delay, each at full width so a long target is not squeezed.
const fx = (a, b, bOpts = SCENE_OPTS, delayMs) => card(fxHead(a), col(`${sel(b, bOpts, { label: 'С чем' }).replace('ou-field--s', 'ou-field--s ou-field--full')}${row(`${txt('Задержка, мс', 'body-s')}${inp(delayMs ? String(delayMs) : '', { label: 'Задержка, мс', ph: 'нет', w: 'var(--wf-size-100)' })}`)}`, 2));

/** Target name of a show, hide or toggle: an element id, or «поле: …» for a field placement. */
const target = (t) => (t.startsWith('field:') ? `поле: ${FT[t.slice(6)]}` : t);

/**
 * Effects list of an action or of entering a scene.
 * @param {Array<object>} effects
 * @returns {string}
 */
function effectsList(effects) {
  return (effects ?? []).map((e) => {
    const d = e.delayMs;
    if (e.goto) return fx('Перейти на сцену', SCENE_TITLE[e.goto], SCENE_OPTS, d);
    if (e.show) return fx('Показать', target(e.show), [], d);
    if (e.hide) return fx('Скрыть', target(e.hide), [], d);
    if (e.toggle) return fx('Переключить видимость', target(e.toggle), [], d);
    if (e.set) return fx('Вписать значение', `${FT[e.set]} = ${e.value}`, [], d);
    if (e.clear) return fx('Очистить поле', FT[e.clear], [], d);
    // The refusal counts a miss and has no target and no delay: a card with its header only.
    if (e.refuse) return `<div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__header">${fxHead('Отказ системы')}</div></div>`;
    return '';
  }).join('');
}

/**
 * Condition editor of an action.
 * @param {object|undefined} when
 * @returns {string}
 */
function condition(when, o = {}) {
  const add = btn('Добавить условие', { v: 'ghost', s: 's', icon: 'plus' });
  if (!when) return col(`${txt('Действие выполняется всегда', 'body-s')}${add}`, 2);
  // One level only: a list joined by «все» or «любое»; negation is part of the kind («не заполнены», «скрыт»).
  const list = when.all ?? when.any ?? [when];
  const full = (html) => html.replace('ou-field--s', 'ou-field--s ou-field--full');
  const chip = (t) => `<span class="ou-chip ou-chip--s ou-chip--removable"><button type="button" class="ou-chip__action">${t}</button><button type="button" class="ou-chip__close" aria-label="Убрать">${ic('x', 10)}</button></span>`;
  const rule = (title, sub) => `<div class="ou-acc ou-acc--bordered"><div class="ou-acc__item"><button type="button" class="ou-acc__trigger" aria-expanded="false"><span class="ou-acc__trigger-text"><span class="ou-acc__title">${title}</span><span class="ou-acc__subtitle">${sub}</span></span><span class="ou-acc__chev">${ic('chevron-down', 18)}</span></button></div></div>`;
  // The opened «Что проверяем» list: every kind, with what is chosen next (no «Выбран пункт» — decision 36). An event
  // of entering a value adds the kinds over the value just entered (decision 31).
  const FIELD_MENU = [['circle-check', 'Значение верное', 'по правилам поля'], ['circle-x', 'Значение неверное', 'по правилам поля'], ['regex', 'Совпадает с правилом', 'правило'], ['circle-dashed', 'Поле пустое', '']];
  const KIND_MENU = [...(o.field ? FIELD_MENU : []), ['list-checks', 'Поля заполнены', 'поля'], ['list-x', 'Поля не заполнены', 'поля'], ['text-cursor-input', 'Значение поля', 'поле и правила'], ['eye', 'Элемент виден', 'элемент'], ['eye-off', 'Элемент скрыт', 'элемент']];
  const KINDS = KIND_MENU.map((k) => k[1]);
  const kindMenu = (cur) => `<div class="ou-menu ou-menu--sm" role="listbox" aria-label="Что проверяем" style="position:absolute;left:0;right:0;top:calc(100% + var(--ou-space-1));z-index:20">${KIND_MENU.map(([i, t, m]) => `<button type="button" class="ou-menu__item${t === cur ? ' is-selected' : ''}" role="option" aria-selected="${t === cur}"><span class="ou-menu__item-ico">${ic(i, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${t}</span></span><span class="ou-menu__item-meta">${m}</span></button>`).join('')}</div>`;
  let first = true;
  const item = (c) => {
    let kind;
    let body;
    if (c.filled) {
      kind = 'Поля заполнены';
      body = `<div class="ou-chip-group">${c.filled.map((f) => chip(FT[f])).join('')}</div>${btn('Добавить поле', { v: 'ghost', s: 's', icon: 'plus' })}`;
    } else if (c.field) {
      kind = 'Значение поля';
      body = `${full(sel(FT[c.field], Object.values(FT), { label: 'Поле' }))}${rule(c.rule, c.ruleKind)}${btn('Добавить правило', { v: 'ghost', s: 's', icon: 'plus' })}`;
    } else if (c.valid !== undefined || c.empty) {
      kind = c.empty ? 'Поле пустое' : c.valid ? 'Значение верное' : 'Значение неверное';
      body = '';
    } else if (c.matches) {
      kind = 'Совпадает с правилом';
      body = rule(c.matches, 'Регулярное выражение');
    } else {
      const el = c.visible ?? c.not.visible;
      kind = c.visible ? 'Элемент виден' : 'Элемент скрыт';
      body = full(sel(el, [el], { label: 'Элемент' }));
    }
    const open = o.openKinds && first;
    first = false;
    const head = `<div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:minmax(0,1fr) auto;align-items:center;flex:1;min-width:0"><div style="position:relative">${full(sel(kind, KINDS, { label: 'Что проверяем' }))}${open ? kindMenu(kind) : ''}</div>${ibtn('x', 'Убрать условие')}</div>`;
    // An opened list lies over the next cards: its card must not clip it.
    const attrs = open ? { attrs: ' style="overflow:visible;position:relative;z-index:5"' } : {};
    // A kind with nothing to choose («Значение верное», «Поле пустое») is a card with its header only.
    return body ? card(head, col(body, 2), attrs) : `<div class="ou-card ou-card--outlined ou-card--sm"${attrs.attrs ?? ''}><div class="ou-card__header">${head}</div></div>`;
  };
  const joiner = list.length > 1 ? ff('Выполняется, если', seg(['Все условия', 'Любое условие'], when.any ? 1 : 0, { stretch: true, label: 'Выполняется, если' })) : '';
  return col(`${joiner}${col(list.map(item).join(''), 2)}${add}`, 2);
}

/**
 * Start and finale of a scene in its properties (decision 101). The start is passed, never removed: the start scene
 * reads so, any other offers «Сделать стартовой». The finale is the reaction «Завершить прогон» (decision 86): with no
 * finale on the device «Сделать финальной» puts it on entering the scene; the finale scene reads so; while the finale
 * stands on another scene the button is unavailable — a device has one finale.
 * @param {string} id scene id
 * @param {{start?: boolean, finale?: string|null}} [o] overrides for a state outside the example: start — the scene is
 *   the start one; finale — id of the scene holding the finale, null for none
 * @returns {string}
 */
export function startFinale(id, o = {}) {
  const isStart = o.start ?? id === V.start;
  const finale = 'finale' in o ? o.finale : Object.keys(S).find((s) => endsOf(s).some((x) => x.kind === 'finish')) ?? null;
  const start = isStart
    ? row(`${ic('circle-play', 16)}${txt('Стартовая сцена устройства «Монитор WUXGA»', 'body-s')}`, 'ou-stack--gap-2')
    : row(btn('Сделать стартовой', { v: 'secondary', s: 's', icon: 'circle-play' }));
  const fin = finale === id
    ? row(`${ic('circle-stop', 16)}${txt('Финал устройства: здесь стоит «Завершить прогон»', 'body-s')}`, 'ou-stack--gap-2')
    : col(`${row(btn('Сделать финальной', { v: 'secondary', s: 's', icon: 'circle-stop', dis: !!finale }))}${txt(finale ? `Финал устройства — сцена «${SCENE_TITLE[finale]}»: финал у устройства один` : 'Ставит реакцию «Завершить прогон» на вход в сцену', 'caption tone-muted')}`, 1);
  return col(`${start}${fin}`, 2);
}

/**
 * Scene properties.
 * @param {string} id
 * @param {{stage?: string, research?: boolean, copy?: boolean}} [o] `copy`: the scene is a copy on «Ноутбук» whose
 *   screenshot kept the size of «Монитор WUXGA» (decision 114)
 * @returns {string}
 */
export function scenePanel(id, o = {}) {
  const sc = S[id];
  const end = endOf(id);
  const trapRoutes = MAP_ROUTES.filter((r) => (r.fails ?? []).some((f) => f.scene === id));
  // Facts set elsewhere are «name — value» rows with a link to where they are set (owner, 2026-12-12), not disabled
  // switches: a switch promises a click that changes something.
  const goto = (label, to) => `<a class="tb-simed-goto" href="#" onclick="showState(null,'${to}');return false">${label}${ic('arrow-right', 14)}</a>`;
  const fact = (label, value) => row(`${txt(label, 'body-s tone-muted')}${grow}${value}`);
  const entryFail = endsOf(id).find((x) => x.kind === 'fail' && x.source === 'scene');
  const failRow = fact('Провал при входе', end === 'fail' ? goto(entryFail?.error ? `«${entryFail.error}»` : 'есть', 'end') : txt('нет', 'body-s'));
  // A trap is named by itself, its route follows in muted text (owner, 2026-12-12): the route is not the trap.
  const traps = trapRoutes.flatMap((r) => r.fails.filter((f) => f.scene === id).map((f) => col(`<div class="ou-text ou-text--body-s">${goto(`«${f.label}»`, 'scene-ms-fail').replace('class="tb-simed-goto"', 'class="tb-simed-goto" style="display:inline"').replace('<svg', ' <svg style="vertical-align:-2px"')}</div>${txt(`маршрут «${r.title.replace(/«/g, '„').replace(/»/g, '“')}»`, 'caption tone-muted')}`, 0)));
  const trapRow = traps.length ? col(`${txt('Ловушки маршрутов', 'body-s tone-muted')}${traps.join('')}`, 1) : fact('Ловушки маршрутов', txt('нет', 'body-s'));
  // No «Конец прогона» on the scene (owner, 2026-10-18): a run ends by the reaction «Завершить прогон» or «Провал».
  const size = o.copy
    ? ff('Размер сцены', col(`${txt('1366 × 768', 'body-s')}${row(`<span style="display:inline-flex;color:var(--ou-warning-default)">${ic('triangle-alert', 16)}</span>${txt('Скриншот 1920 × 1200 — скопирован с «Монитор WUXGA»', 'body-s')}`)}${row(btn('Заменить скриншот', { v: 'secondary', s: 's', icon: 'upload' }))}`, 1), { desc: 'Разметка уже пересчитана под 1366 × 768 и встанет на место, когда скриншот заменят' })
    : ff('Размер сцены', txt('1920 × 1200', 'body-s'), { desc: 'Размер задаёт устройство «Монитор WUXGA»; здесь он только показан' });
  return `${phead(`${o.copy ? 'Ноутбук' : 'Монитор WUXGA'} › Сцена`, SCENE_TITLE[id])}
${ff('Название', inp(SCENE_TITLE[id], { label: 'Название' }))}
${ff('Идентификатор', inp(id, { label: 'Идентификатор' }), { desc: 'Назначается при добавлении сцены, его можно изменить. Должен быть уникальным в сценарии: повтор система не принимает. При смене ссылки на сцену переписываются сами' })}
${size}
${ff('Положение в сценарии', col(`<!--wf-stage-row-->${row(`${txt('Этап', 'body-s tone-muted')}${grow}${txt(STAGES.find((st) => st.scenes.includes(id))?.title ?? 'вне этапов', 'body-s')}`)}<!--/wf-stage-row-->
${startFinale(id)}
${failRow}
${trapRow}`, 2))}
${ff('Реакции', reactionsLink(id, `scene:${id}`, o.over), { desc: 'Здесь — реакции на вход в сцену. Реакции зон, клавиш и полей — в их свойствах или во вкладке «Реакции»' })}`;
}

/**
 * «Вехи маршрутов» of a zone: the routes with the milestone number and a link to the routes, or the plain statement that no
 * milestone stands on the zone (a zone needs none).
 * @param {string} zoneId
 * @returns {string}
 */
function inRoutes(zoneId) {
  const list = ZONE_ROUTES[zoneId] ?? [];
  if (!list.length) return txt('Ни одна веха маршрута на этой зоне не стоит', 'body-s tone-muted');
  const names = list.map(([id, n]) => `${txt(`${MAP_ROUTES.find((r) => r.id === id).title} · веха ${n}`, 'body-s')}`).join('');
  return col(`${col(names, 1)}${btn('К маршрутам', { v: 'ghost', s: 's', icon: 'route', go: 'routes' })}`, 1);
}

/**
 * Price of an action in the score with the inherited value shown as «1 · как в сценарии» (decision 48): an own value has
 * «Вернуть как в сценарии»; the settings of the scenario are one click away.
 * @param {string} label field label
 * @param {string|undefined} own own value, empty — inherited
 * @param {string} inherited the price from the settings of the scenario
 * @param {string} desc what the price means
 * @returns {string}
 */
function priceField(label, own, inherited, desc) {
  const reset = own ? ibtn('rotate-ccw', 'Вернуть как в сценарии') : '';
  const link = `<a class="tb-simed-goto" href="#" onclick="showState(null,'scenario-settings');return false">Цены действий в настройках сценария${ic('arrow-right', 14)}</a>`;
  return col(`${ff(label, row(`${inp(own ?? '', { label, ph: `${inherited} · как в сценарии`, w: 'var(--wf-size-200)' })}${reset}`), { desc })}${link}`, 2);
}

/**
 * Zone properties.
 * @param {string} sceneId
 * @param {string} zoneId
 * @param {object} [o]
 * @param {boolean} [o.costOpen] open the «Оценка» and «Клавиатура» sections
 * @param {boolean} [o.research] role is optional
 * @param {object} [o.over] override zone fields
 * @param {string} [o.shapeIdx] shape index 0..2
 * @param {string} [o.errMsg] error message under effects
 * @param {string} [o.owner] id of the element that holds the zone (decision 58)
 * @param {Array<number[]>} [o.points] polygon vertices; at three there are no «Убрать вершину» buttons (decision 79)
 * @returns {string}
 */
export function zonePanel(sceneId, zoneId, o = {}) {
  const z = { ...(S[sceneId].zones ?? []).find((x) => x.id === zoneId), ...(o.over ?? {}) };
  const shapeIdx = o.shapeIdx ?? 0;
  const minPts = (o.points ?? []).length === 3;
  const geom = shapeIdx === 2
    // Vertices as rows of shrinkable fields, not a table: a table of inputs does not fit the inspector and scrolls.
    // At three vertices there is nothing to remove (owner, 2026-10-19): no «Убрать вершину» buttons at all.
    ? `<div class="ou-formfield"><span class="ou-formfield__lbl">Вершины</span><div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:auto minmax(0,1fr) minmax(0,1fr)${minPts ? '' : ' auto'};align-items:center">${(o.points ?? []).map((pt, i) => `${txt(String(i + 1), 'body-s tone-muted')}${inp(String(pt[0]), { affix: 'X', label: `X вершины ${i + 1}` })}${inp(String(pt[1]), { affix: 'Y', label: `Y вершины ${i + 1}` })}${minPts ? '' : ibtn('x', 'Убрать вершину')}`).join('')}</div>${minPts ? '<div class="ou-formfield__desc">У зоны не может быть меньше трёх вершин</div>' : ''}</div>`
    : `${xywh([z.x, z.y, z.w, z.h])}${shapeIdx === 0 ? ff('Скругление углов', inp(String(z.radius ?? 0), { label: 'Скругление', w: 'var(--wf-size-120)' })) : ''}`;
  const basics = col(`
${ff('Название', inp(zt(zoneId), { label: 'Название' }))}
${ff('Принадлежит элементу', sel(o.owner ?? 'Сцене', ['Сцене', ...S[sceneId].elements.slice(1).map((e) => e.id)], { label: 'Принадлежит элементу' }), o.owner ? { desc: `Зона двигается, показывается и скрывается вместе с элементом «${o.owner}». Если элемент удалить, зона удалится с ним` } : { desc: 'Зона на сцене сама. Привяжите к элементу — окну или диалогу, — чтобы она двигалась и скрывалась вместе с ним' })}
${ff('Форма', seg([{ icon: 'square', aria: 'Прямоугольник' }, { icon: 'circle', aria: 'Эллипс' }, { icon: 'pentagon', aria: 'Многоугольник' }], shapeIdx, { label: 'Форма', iconOnly: true }))}
${geom}
${ff('Вехи маршрутов', inRoutes(z.id))}
${ff('Действие', sel(ACT[z.action ?? 'click'], ACTIONS, { label: 'Действие' }))}
${sw('Скрыто', !!z.hidden, { desc: 'Скрытая зона не видна участнику и не ловит клики; показать её может реакция' })}`, 4);
  // Condition, effects and «Иначе» are edited in the «Реакции» tab; here only the links to them (decision 28).
  const reactions = reactionsLink(sceneId, zoneId, o.over ? { [zoneId]: o.over } : {}, o.errMsg);
  const hint = area(z.hint ?? '', { label: 'Подсказка' });
  // «Оценка» and «Клавиатура» are two sections (owner, 2026-12-12): the price in the score and the look in focus are
  // different things. The inherited price reads «1 · как в сценарии», as the inherited look does (decision 48).
  const cost = priceField('Цена клика', o.cost, '1', 'Сколько стоит клик по этой зоне при оценке эффективности: прогон сравнивают с самым дешёвым маршрутом до цели. Пусто — цена клика из настроек сценария. С клавиатуры зона стоит как нажатие клавиши');
  const keyboard = ff('Вид в фокусе', row(`${txt(o.focusLook ?? 'как в сценарии', 'body-s')}${grow}${btn('Своё изображение', { v: 'ghost', s: 's', icon: 'image' })}`), { desc: 'Как зона выглядит, когда до неё дошли клавишей Tab. По умолчанию — рамка фокуса из «Вида информационной системы»' });
  return `${phead(`${SCENE_TITLE[sceneId]} › Зона`, o.title ?? zt(zoneId))}
${acc(`${accItem('Основное', basics)}${accItem('Реакции', reactions, { open: true })}${accItem('Подсказка', hint, { open: !!z.hint && !o.costOpen })}${o.r2 ? `${accItem('Оценка', cost, { open: !!o.costOpen })}${accItem('Клавиатура', keyboard, { open: !!o.costOpen })}` : ''}`)}`;
}

/**
 * Element properties.
 * @param {string} sceneId
 * @param {string} elId
 * @param {{after?: string, over?: object, media?: {src: string, name: string, w: number, h: number}, rect?: number[]}} [o]
 *   markup after the image; the overrides of «Что на него влияет»; another image in the slot and its place (the slot
 *   before a fragment is cut of it)
 * @returns {string}
 */
export function elementPanel(sceneId, elId, o = {}) {
  const e = S[sceneId].elements.find((x) => x.id === elId);
  const m0 = MEDIA[e.media];
  const m = o.media ?? { src: IMG(e.media), name: m0.file.replace('media/', '').replace(/\.[^.]+$/, ''), w: m0.w, h: m0.h };
  return `${phead(`${SCENE_TITLE[sceneId]} › Элемент`, elId)}
${ff('Изображение', `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--img"><img class="tb-simed-thumb" src="${m.src}" alt="" /></div><div class="ou-file__main"><div class="ou-file__name">${m.name}</div><div class="ou-file__meta">${m.w} × ${m.h}</div></div></div>${row(`${btn('Заменить', { v: 'secondary', s: 's', icon: 'replace', go: 'replace-menu' })}${btn('Вырезать фрагмент', { v: 'ghost', s: 's', icon: 'crop', go: 'fragment-menu' })}`, 'ou-stack--wrap')}`)}
${o.after ?? ''}
${ff('Место и размер', xywh(o.rect ?? [e.x, e.y, e.w ?? m.w, e.h ?? m.h]))}
${sw('Скрыто', !!e.hidden, { desc: 'Скрытый элемент не виден участнику, пока его не покажет реакция' })}
${sw('Тень', !!e.shadow, { desc: 'Окно или меню поверх скриншота отбрасывает тень. Какую — задаёт «Вид информационной системы › Тень элементов»' })}
<h3 class="ou-text ou-text--heading-s">Что на него влияет</h3>
${affectsSection(sceneId, elId, !!e.hidden, o.over, { noSwitch: true })}`;
}

/**
 * Place of a field just drawn on the scene, before the field is chosen (the frame is already a node of the scene): only the
 * choice of the field and the frame; the rest of the properties open once the field is chosen.
 * @param {string} sceneId
 * @param {number[]} frame x, y, width, height of the drawn frame
 * @returns {string}
 */
export function fieldNewPanel(sceneId, frame) {
  const basics = col(`
${ff('Поле', sel('Не выбрано', Object.values(FT), { label: 'Поле' }))}
${ff('Место и размер', xywh(frame))}
${txt('Выберите поле в списке у рамки или в этом списке: остальные свойства места откроются после выбора', 'caption tone-muted')}`, 4);
  return `${phead(`${SCENE_TITLE[sceneId]} › Поле на сцене`, 'Новое место поля')}
${acc(accItem('Основное', basics, { open: true }))}`;
}

/** Field definition state per field id: where «Изменить в описании поля» leads (only the drawn ones). */
const DEF_STATE = { num: 'field-def', delivery: 'field-def-choice', urgent: 'field-def-check' };

/** Hints of the example fields, as their definitions show them. */
const HINTS = { num: 'Номер указан в задании. Ввод подтверждается клавишей Enter', delivery: 'Способ доставки указан в задании' };

/**
 * Description of a field as its placement shows it (decision 100): what is common to every scene that places the field.
 * The initial value and the mask are edited here too (decision 18), with a note that the edit changes the field on every
 * scene; the right value, the input fault, paste and the hint are read-only, edited in the field definition.
 * @param {string} fieldId
 * @param {{ph?: boolean}} [o] ph — the track «Поле поверх скриншота»: «Текст в пустом поле» of a text field and a list
 * @returns {{title: string, sub: string, body: string}} accordion section parts
 */
function sharedSection(fieldId, o = {}) {
  const def = FD[fieldId] ?? {};
  const scenes = Object.values(S).filter((s) => (s.fields ?? []).some((p) => p.field === fieldId)).length;
  const label = (v) => def.options?.find((x) => x.value === v)?.label ?? v;
  const ro = (what, value) => `<div class="ou-stack ou-stack--gap-0">${txt(what, 'body-s w-semibold')}${txt(value, 'body-s')}</div>`;
  const note = 'Меняет поле на всех сценах, где оно стоит';
  const empty = o.ph && def.kind !== 'check' ? ff('Текст в пустом поле', inp(PLACEHOLDER[fieldId] ?? '', { label: 'Текст в пустом поле', ph: 'нет' }), { desc: note }) : '';
  const edit = empty + (def.kind === 'choice'
    ? ff('Начальное значение', `<div style="--ou-select-min-width:0">${sel(label(def.initial), def.options.map((x) => x.label), { label: 'Начальное значение' }).replace('ou-field--s', 'ou-field--s ou-field--full')}</div>`, { desc: note })
    : def.kind === 'check'
      ? ff('Начальное значение', seg(['да', 'нет'], def.initial === 'да' ? 0 : 1, { label: 'Начальное значение' }), { desc: note })
      : `${ff('Начальное значение', inp('', { label: 'Начальное значение', ph: 'пусто' }))}
${ff('Маска ввода', inp('ВХ-0000', { label: 'Маска ввода' }))}
${ff('Проба', `<div class="ou-field ou-field--m ou-field--full"><div class="ou-field__box"><input class="ou-field__input" type="text" value="ВХ-1183" aria-label="Проба маски" /></div></div>`, { desc: note })}`);
  const right = def.kind ? (def.correct ? label(def.correct) : 'не задано') : '«ВХ-1183» или ^вх[-\\s]?1183$';
  const fault = def.kind ? (def.correct ? 'выключен' : 'недоступен: нет верного значения') : 'включён';
  const readOnly = col(`${ro('Верное значение', right)}${ro('Неверный ввод — сбой', fault)}${def.kind ? '' : ro('Вставка', 'разрешена')}${ro('Подсказка', HINTS[fieldId] ?? 'нет')}`, 3);
  return {
    title: `Поле «${FT[fieldId]}»`,
    sub: `Общее для всех сцен: ${scenes}`,
    body: col(`${edit}
${readOnly}
${btn('Изменить в описании поля', { v: 'ghost', s: 's', icon: 'arrow-right', go: DEF_STATE[fieldId] })}`, 4),
  };
}

/**
 * «Рамка и фон» of a field place in the track «Поле поверх скриншота» (2026-12-23): the frame and background of a text
 * field, and of a closed list once it is turned on; «Кнопка справа» — a band at the right edge the background leaves
 * open; «Взять вид со скриншота» — the background from the screenshot inside the frame, the frame transparent.
 * @param {{list?: boolean, sampled?: boolean}} [o] list — the closed field of a list: the switch that turns frame and
 *   background on, and a button band of the field's height; sampled — values just taken from the screenshot
 * @returns {string}
 */
function frameSection(o = {}) {
  const two = (a, b) => `<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr));--ou-select-min-width:0">${a}${b}</div>`;
  const inherited = (value) => `${value} · как в сценарии`;
  const own = (label, value) => colorRow(label, value, o.sampled ? { reset: true } : { inherited: true });
  // Taken from the screenshot, the frame of the normal state is transparent rather than 0 px thick: the width is one for
  // both states, and the frame in focus has to stay visible.
  const width = ff('Толщина рамки, px', inp('', { label: 'Толщина рамки', ph: inherited(LOOK.width) }));
  const band = o.list
    ? ff('Кнопка справа, px', inp('', { label: 'Кнопка справа', ph: '36 · по высоте поля' }), { desc: 'Фон не закрывает полосу у правого края: стрелка списка остаётся со скриншота' })
    : ff('Кнопка справа, px', inp('', { label: 'Кнопка справа', ph: '0' }), { desc: 'Полоса у правого края, которую фон не закрывает: кнопка поля остаётся со скриншота' });
  return col(`${o.list ? sw('Закрывать скриншот под полем', true, { desc: 'Фон и рамка рисуются поверх того, что написано в поле на скриншоте' }) : ''}
${two(own('Фон', '#FFFFFF'), o.sampled ? colorRow('Рамка', 'прозрачная', { reset: true }) : colorRow('Рамка', LOOK.border, { inherited: true }))}
${two(colorRow('Фон в фокусе', LOOK.bgFocus, { inherited: true }), colorRow('Рамка в фокусе', LOOK.borderFocus, { inherited: true }))}
${two(width, band)}
${btn('Взять вид со скриншота', { v: 'secondary', s: 's', icon: 'scan-eye' })}`, 4);
}

/** Under «Скрыто» of a field placement, as under the element's switch (decision 75). */
const HIDDEN_DESC = 'Скрытое место не видно участнику и не принимает ввод, пока его не покажет реакция';

/**
 * Field placement properties. The text, frame and background of the placement come from «Вид информационной системы» of the scenario
 * (decision 48): an inherited value reads «как в сценарии», an own value has «Вернуть как в сценарии».
 * @param {string} sceneId
 * @param {string} fieldId
 * @param {{over?: object, look?: string, fontOpen?: boolean, fontQuery?: string, ph?: boolean, sampled?: boolean}} [o] look: which
 *   look section is open — 'text' (default) or 'frame'; fontOpen: the font list is open; fontQuery: a name typed into its
 *   search; ph — the track «Поле поверх скриншота» (2026-12-23): «Цвет текста в пустом поле», «Кнопка справа»,
 *   «Взять вид со скриншота» and «Текст в пустом поле» of the field; sampled — the frame and background were just taken
 *   from the screenshot: own values with «Вернуть как в сценарии»
 * @returns {string}
 */
export function fieldPanel(sceneId, fieldId, o = {}) {
  const p = S[sceneId].fields.find((x) => x.field === fieldId);
  if (FD[fieldId]?.kind === 'choice' || FD[fieldId]?.kind === 'check') return choicePanel(sceneId, fieldId, o);
  const two = (a, b) => `<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr));--ou-select-min-width:0">${a}${b}</div>`;
  const color = (label, value) => `<button class="ou-color-trigger" type="button" aria-label="${label}"><span class="ou-color-trigger__swatch" style="--swatch: ${value};"></span><span class="ou-color-trigger__value">${value}</span></button>`;
  const basics = col(`
${ff('Поле', `<div style="--ou-select-min-width:0">${sel(FT[fieldId], Object.values(FT), { label: 'Поле' }).replace('ou-field--s', 'ou-field--s ou-field--full')}</div>`)}
${ff('Место и размер', xywh([p.x, p.y, p.w, p.h]))}
${sw('Редактируется пользователем', !!p.editable)}
${sw('Скрыто', !!p.hidden, { desc: HIDDEN_DESC })}`, 4);
  const shared = sharedSection(fieldId, { ph: o.ph });
  const inherited = (value) => `${value} · как в сценарии`;
  const reset = ibtn('rotate-ccw', 'Вернуть как в сценарии');
  const fontSel = `<div class="ou-select ou-field--s ou-field--full${o.fontOpen ? ' wf-open-static' : ''}"><button type="button" class="ou-select__trigger" aria-label="Шрифт"${o.fontOpen ? ' aria-expanded="true"' : ''}${sceneId === 'form' && fieldId === 'num' ? ` onclick="showState(null,'${o.fontOpen ? 'field' : 'look-font-pick'}')"` : ''}><span class="ou-select__value is-placeholder">${inherited(LOOK.font)}</span><svg class="ou-select__chev" width="14" height="14"><use href="#i-chevron-down"/></svg></button>${o.fontOpen ? fontMenu('Как в сценарии', { field: true, query: o.fontQuery }) : ''}</div>`;
  const look = col(`
${ff('Шрифт', fontSel)}
${ff('Размер, px', inp('', { label: 'Размер', ph: inherited(LOOK.size) }))}
${textToggles()}
${o.ph ? two(colorRow('Цвет текста', LOOK.color, { inherited: true }), colorRow('Цвет текста в пустом поле', LOOK.phColor, { inherited: true })) : colorRow('Цвет текста', LOOK.color, { inherited: true })}
${ff('Отступ слева, px', row(`${inp('12', { label: 'Отступ слева' })}${reset}`))}`, 4);
  const frame = o.ph ? frameSection({ sampled: o.sampled }) : col(`
${two(colorRow('Рамка', LOOK.border, { inherited: true }), colorRow('Фон', LOOK.bg, { inherited: true }))}
${two(colorRow('Рамка в фокусе', LOOK.borderFocus, { inherited: true }), colorRow('Фон в фокусе', '#FEF3C7', { reset: true }))}
${ff('Толщина рамки, px', inp('', { label: 'Толщина рамки', ph: inherited(LOOK.width) }))}`, 4);
  const lookOpen = o.look ?? 'text';
  // States about the look fold the other sections, so the look of the placement is in view.
  const rest = !o.look && !o.fontOpen;
  // Clicks lead between the states of «рег. номер» only: other placements reuse the panel without wireframe links.
  const linked = sceneId === 'form' && fieldId === 'num';
  return `${phead(`${SCENE_TITLE[sceneId]} › Поле на сцене`, FT[fieldId])}
${acc(`${accItem('Основное', basics, { open: rest })}${accItem('Реакции', reactionsLink(sceneId, `field:${fieldId}`, o.over), { open: rest })}${accItem('Текст в поле', look, { open: lookOpen === 'text', go: linked && lookOpen !== 'text' ? 'field' : undefined })}${accItem('Рамка и фон', frame, { open: lookOpen === 'frame', go: linked && lookOpen !== 'frame' ? 'field-inherit' : undefined })}${accItem('Что на него влияет', affectsSection(sceneId, `field:${fieldId}`, !!p.hidden, o.over, { noSwitch: true }), { open: rest })}${accItem(shared.title, shared.body, { open: rest, sub: shared.sub })}`)}`;
}

/**
 * Key binding properties. Recording (decision Э4-21): the combination box waits for the keys, «Записать» becomes «Отмена».
 * @param {string} sceneId
 * @param {string} keyId
 * @param {{recording?: boolean}} [o]
 * @returns {string}
 */
export function keyPanel(sceneId, keyId, o = {}) {
  const k = { ...S[sceneId].keys.find((x) => x.id === keyId), title: 'Сохранить' };
  const combo = o.recording
    ? row(`<div class="ou-field ou-field--s" style="flex:1 1 auto"><div class="ou-field__box" style="border-color:var(--ou-accent-default);box-shadow:var(--ou-shadow-focus)"><input class="ou-field__input" type="text" value="" placeholder="Нажмите сочетание клавиш…" aria-label="Сочетание" readonly /></div></div>${btn('Отмена', { v: 'secondary', s: 's', go: 'key' })}`)
    : row(`<span class="ou-kbd">Ctrl</span>${txt('+')}<span class="ou-kbd">S</span>${grow}${btn('Записать', { v: 'secondary', s: 's', icon: 'keyboard', go: 'key-record' })}`);
  return `${phead(`${SCENE_TITLE[sceneId]} › Сочетание клавиш`, k.keys)}
${ff('Сочетание', combo, o.recording ? { desc: 'Нажмите клавиши так, как их нажмёт участник. Записывается первое нажатие с клавишей, кроме Ctrl, Shift и Alt, — в том числе Esc' } : {})}
${ff('Название', inp(k.title ?? k.keys, { label: 'Название' }))}
${acc(`${accItem('Реакции', reactionsLink(sceneId, keyId), { open: true })}${accItem('Подсказка', area('', { label: 'Подсказка' }), { open: false })}${accItem('Оценка', priceField('Цена нажатия', '', '0,5', 'Сколько стоит нажатие этого сочетания при оценке эффективности: прогон сравнивают с самым дешёвым маршрутом до цели. Пусто — цена нажатия клавиши из настроек сценария'), { open: true })}`)}`;
}

/** Declared routes of the desktop variant (illustrative). */
export const ROUTES = [
  { id: 'create', title: 'Кнопка «+ Создать»', rating: '1', cost: '11', n: 11, keys: 2 },
  { id: 'file-menu', title: 'Меню «Файл»', rating: '0,8', cost: '11,5', n: 12, keys: 4 },
  { id: 'kbd', title: 'Сохранение клавишами', rating: '0,9', cost: '10,5', n: 11, keys: 1 },
];

/**
 * Inspector of the «Маршруты» branch: the best path to the goal, the declared routes of the device in order, a new
 * route, and how a run outside every route is judged. The best path (the optimum C*, decision 82: the cheapest declared
 * route) moved here from the device properties (owner, 2026-12-12): it is a fact about the routes, read beside them.
 * @returns {string}
 */
export function routesPanel() {
  // Comparison of the routes (stage A of the wireframe-gaps plan): numbers are right-aligned, headers with them.
  const COST = { create: '11', file: '11,5', keys: '10,5' };
  const R = 'style="text-align:right"';
  const rows = MAP_ROUTES.map((r) => `<tr${r.id === 'file' ? ` onclick="showState(null,'route-edit')" style="cursor:pointer"` : ''}><td class="name"><span class="tb-simed-routecell"><span class="tb-simed-layer__swatch" style="background:${r.color}"></span>${r.title}</span></td><td ${R}>${r.rating}</td><td ${R}>${r.marks}</td><td ${R}>${COST[r.id] ?? '—'}</td></tr>`).join('');
  return `${phead('Сценарий', 'Маршруты')}
${ff('Лучший путь до цели', `${txt('Маршрут «Сохранение клавишами»', 'body-m w-semibold')}${txt('Цена 10,5 · действий 11', 'body-s')}`, { desc: 'Самый дешёвый из маршрутов этого устройства, при котором проходят проверки цели. С ним сравнивают прогон участника: эффективность = цена этого пути / цена прогона. У каждого устройства свои маршруты, поэтому и лучший путь свой. Шаг с клавиатуры стоит 0,5, поэтому действий больше, чем цена. На карте его подсвечивает кнопка в тулбаре карты' })}
<hr class="ou-separator ou-separator--horizontal" />
<div class="ou-tbl ou-tbl--compact"><table><thead><tr><th>Маршрут</th><th ${R}>Оценка</th><th ${R}>Вех</th><th ${R}>Стоимость</th></tr></thead><tbody>${rows}</tbody></table></div>
${txt('Стоимость — цена самого дешёвого пути до цели через вехи маршрута. Клик по строке открывает маршрут.', 'caption tone-muted')}
${ff(`Оценка, если путь не совпал с маршрутами<span class="ou-tip wf-tip-end" data-placement="bottom" tabindex="0" aria-label="Пояснение">${ic('info', 14)}<span class="ou-tip__bubble ou-tip__bubble--wrap">Участник дошёл до цели путём, которого нет среди маршрутов. Его эффективность умножается на эту оценку от 0 до 1 — так же, как на оценку маршрута. Пусто — без снижения: считается только, насколько путь длиннее самого короткого.</span></span>`, inp('', { label: 'Оценка, если путь не совпал с маршрутами', ph: 'без снижения' }))}`;
}

/**
 * One key of a route.
 * @param {object} k
 * @returns {string}
 */
function routeKey(k) {
  const kinds = { goto: ['arrow-right', 'переход'], field: ['text-cursor-input', 'поле'], key: ['keyboard', 'сочетание'], step: ['mouse-pointer-click', 'шаг в сцене'] };
  const [icon, kindLabel] = kinds[k.kind];
  const via = k.kind === 'field' ? ['любой', 'набор', 'вставка'] : ['любой', 'мышь', 'клавиатура'];
  const viaSel = k.kind === 'key' ? '<span></span>' : sel(k.via, via, { label: 'Способ' }).replace('ou-field--s', 'ou-field--s ou-field--full');
  return `<div class="tb-simed-route__key${k.sel ? ' is-selected' : ''}"><span class="tb-simed-route__n${k.sub ? ' tb-simed-route__n--sub' : ''}">${k.n}</span>${ic(icon, 16)}<span class="ou-stack ou-stack--gap-0">${txt(k.title, 'body-s')}${txt(`${kindLabel}${k.to ? ` → ${k.to}` : ''}`, 'caption tone-muted')}</span>${viaSel}${ibtn('x', 'Убрать веху')}</div>`;
}

/**
 * Derived actions between keys.
 * @param {string} t
 * @returns {string}
 */
const derived = (t) => `<div class="tb-simed-route__derived">${ic('corner-down-right', 12)}<span>${t}</span></div>`;

/**
 * Route editor. Keys go by scene (owner, 2026-10-18): inside a scene the steps count in ANY order unless the author
 * switches the block to «По порядку»; the transition that leaves the scene closes the block, after «затем». A block
 * with fewer than two steps has nothing to order and no switch.
 * @param {object} [o]
 * @param {boolean} [o.picking] map edge picking in progress
 * @param {boolean} [o.ordered] the card block is switched to «По порядку»
 * @returns {string}
 */
export function routePanel(o = {}) {
  const block = (scene, body, sw) => `<div class="tb-simed-route__block"><div class="tb-simed-route__blockhead">${txt(scene, 'body-s w-semibold')}${grow}${sw ?? ''}</div>${body}</div>`;
  const then = `<div class="tb-simed-route__then">${txt('затем', 'caption tone-muted')}</div>`;
  const ordered = !!o.ordered;
  const orderSw = seg(['В любом порядке', 'По порядку'], ordered ? 1 : 0, { label: 'Порядок шагов на сцене' });
  const orderHint = txt(ordered ? 'Шаги засчитываются только в этом порядке; участник, сделавший их иначе, в маршрут не попадёт' : 'Шаги засчитываются в любом порядке; переход — после них', 'caption tone-muted');
  const list = `<div class="tb-simed-route">
${block('Рабочий стол', derived('+1 действие: «Входящие»'))}
${block('Входящие', routeKey({ n: 1, kind: 'goto', title: 'Файл', to: 'Входящие · меню «Файл»', via: 'мышь' }))}
${block('Входящие · меню «Файл»', routeKey({ n: 2, kind: 'goto', title: 'Создать входящий', to: 'Карточка документа', via: 'любой' }))}
${block('Карточка документа', `${orderHint}${routeKey({ n: ordered ? '1' : '•', kind: 'field', title: 'рег. номер', via: 'вставка', sel: true, sub: true })}${routeKey({ n: ordered ? '2' : '•', kind: 'field', title: 'тема', via: 'любой', sub: true })}${derived('+5 действий: «… корреспондент» → строка 3 → «Выбрать» → «Исполнитель» → «Петрова А. В.»')}${then}${routeKey({ n: 3, kind: 'key', title: 'Ctrl+S', to: 'Карточка · подтверждение' })}`, orderSw)}
${block('Карточка · подтверждение', derived('+1 действие: «ОК»'))}
</div>`;
  const pick = o.picking
    ? `<div class="ou-banner ou-banner--info ou-banner--sm"><span class="ou-banner__ico">${ic('waypoints', 16)}</span><div class="ou-banner__body"><div class="ou-banner__title">Выбор на карте: веха 4</div></div><div class="ou-banner__actions">${btn('Готово', { v: 'secondary', s: 's' })}</div></div>`
    : '';
  return `${phead('Сценарий › Маршруты', 'Меню «Файл»')}
${ff('Название', inp('Меню «Файл»', { label: 'Название' }))}
<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr))">${ff('Оценка', inp('0,8', { label: 'Оценка' }))}${ff('Стоимость маршрута', txt('11,5 · действий 12', 'body-m'))}</div>
<h3 class="ou-text ou-text--heading-s">Вехи</h3>
${pick}
${list}
${btn('Добавить веху', { v: 'ghost', s: 's', icon: 'plus' })}`;
}

/**
/** The objects clicked so far in «Задать кликами» (card 7.11), in the order of the clicks. */
const CLICKED = ['… корреспондент', 'рег. номер', 'тема', 'Исполнитель'];

/**
 * Focus order of the form scene; with `clicks` — the mode «Задать кликами» (card 7.11).
 * @param {{clicks?: boolean}} [o]
 * @returns {string}
 */
export function orderPanel(o = {}) {
  const items = [
    ['… корреспондент', 'зона'], ['рег. номер', 'поле'], ['тема', 'поле'], ['Исполнитель', 'зона'],
    ['▾ исполнитель', 'зона'], ['Способ доставки', 'поле'], ['Срочный', 'поле'], ['Сохранить и закрыть', 'зона'], ['Сохранить', 'зона'], ['Отмена', 'зона'],
  ];
  return `${phead('Карточка документа', 'Порядок обхода')}
${ff('Фокус при входе', sel('Нет фокуса', ['Нет фокуса', ...items.map((i) => i[0])], { label: 'Фокус при входе' }))}
${ff('Кнопка по умолчанию', sel('Сохранить и закрыть', ['Нет', 'Сохранить и закрыть', 'Сохранить'], { label: 'Кнопка по умолчанию' }))}
${o.clicks
    // «Задать кликами» (card 7.11): the order is built anew from the clicks; the objects not clicked yet wait below.
    ? `${row(`<h3 class="ou-text ou-text--heading-s">Порядок Tab · задаётся кликами</h3>`)}
${grid(['№', 'Что', 'Вид'], [
    ...CLICKED.map((t, i) => [String(i + 1), t, items.find((x) => x[0] === t)[1]]),
    ...items.filter(([t]) => !CLICKED.includes(t)).map(([t, k]) => [txt('—', 'body-s tone-muted'), txt(t, 'body-s tone-muted'), txt(k, 'body-s tone-muted')]),
  ], { center: [0] })}
${txt(`Задано ${CLICKED.length} из ${items.length}. Кликните следующий объект на сцене; повторный клик по объекту с номером убирает его и всё после него. Объекты без номера в обход не войдут`, 'caption tone-muted')}
${row(`${btn('Готово (Enter)', { v: 'primary', s: 's', icon: 'check', go: 'focus-order' })}${btn('Отмена (Esc)', { v: 'ghost', s: 's', go: 'focus-order' })}`)}`
    : `${row(`<h3 class="ou-text ou-text--heading-s">Порядок Tab</h3>${grow}${btn('Задать кликами', { v: 'secondary', s: 's', icon: 'mouse-pointer-click', go: 'focus-order-clicks' })}`)}
${grid(['', '№', 'Что', 'Вид', ''], items.map(([t, k], i) => [ic('grip-vertical', 14), String(i + 1), t, k, ibtn('x', 'Убрать из обхода')]), { center: [1] })}
${btn('Добавить в обход', { v: 'ghost', s: 's', icon: 'plus' })}`}`;
}

/**
 * Look of the highlighted item — one setting for an arrow group (the item in focus) and for a «Список» field (the
 * chosen row): the player's frame, recolouring of the screenshot, or an image.
 * @param {number} active 0 frame, 1 recolour, 2 image
 * @returns {string}
 */
export function lookBlock(active) {
  const pair = (a, b, label) => `<div class="tb-simed-recolor"><button class="ou-color-trigger" type="button" aria-label="${label}: было"><span class="ou-color-trigger__swatch" data-wf-demo style="--swatch: ${a};"></span><span class="ou-color-trigger__value">${a}</span></button>${ic('arrow-right', 14)}<button class="ou-color-trigger" type="button" aria-label="${label}: стало"><span class="ou-color-trigger__swatch" data-wf-demo style="--swatch: ${b};"></span><span class="ou-color-trigger__value">${b}</span></button>${grow}${ibtn('x', 'Убрать пару')}</div>`;
  const recolor = `${col(`${pair('#FFFFFF', '#2F6FED', 'Фон')}${pair('#16181D', '#FFFFFF', 'Текст')}`, 1)}
${row(`${btn('Взять цвет со сцены', { v: 'ghost', s: 's', icon: 'pipette' })}${grow}${btn('Пара', { v: 'ghost', s: 's', icon: 'plus', dis: true })}`)}
<div class="ou-slider ou-slider--h" aria-label="Допуск">
  <div class="ou-slider__header"><span class="ou-slider__lbl">Допуск</span><span class="ou-slider__val"><strong>12</strong></span></div>
  <div class="ou-slider__rail"><div class="ou-slider__fill" style="left:0%;right:76%"></div><div role="slider" tabindex="0" class="ou-slider__thumb" style="left:24%" aria-valuemin="0" aria-valuemax="50" aria-valuenow="12" aria-label="Допуск"></div></div>
</div>`;
  return `${ff('Вид выделения', seg(['Рамка плеера', 'Перекраска', 'Изображение'], active, { stretch: true, label: 'Вид выделения' }))}
${active === 1 ? recolor : ''}`;
}

/**
 * Library image properties.
 * @param {string} mediaId
 * @returns {string}
 */
export function imagePanel(mediaId) {
  const m = MEDIA[mediaId];
  const kb = Math.round(fs.statSync(path.join(ROOT, 'docs/specs/sim-scenario/example', m.file)).size / 1024);
  const used = Object.values(S).filter((s) => s.elements.some((e) => e.media === mediaId));
  return `${phead('Изображения', m.file.replace('media/', ''))}
<img class="tb-simed-node__img" src="${IMG(mediaId)}" alt="" />
${txt(`${m.w} × ${m.h} · ${kb} КБ · PNG`, 'body-s tone-muted')}
${ff('Название', inp('Входящие документы', { label: 'Название' }))}
${ff(`Используется: ${used.length} ${used.length === 1 ? 'сцена' : 'сцены'}`, `<div class="ou-stack ou-stack--gap-1 ou-stack--ai-start">${used.map((s) => btn(SCENE_TITLE[s.id], { v: 'ghost', s: 's', icon: 'square-mouse-pointer' })).join('')}</div>`)}
${row(`${btn('Вырезать фрагмент', { v: 'secondary', s: 's', icon: 'crop', go: 'fragment' })}${btn('Заменить файл', { v: 'ghost', s: 's', icon: 'replace' })}`)}
${btn('Удалить', { v: 'ghost', s: 's', icon: 'trash-2', dis: true })}`;
}

/**
 * Scenario parameters window.
 * @param {'main'|'fields'|'goal'|'stages'|'settings'} section
 * @param {{research?: boolean}} [o]
 * @returns {string}
 */
export function paramsModal(section, o = {}) {
  const rail = [['main', 'Основное'], ['fields', 'Поля'], ['goal', 'Цель'], ['stages', 'Этапы'], ['settings', 'Настройки']]
    .map(([k, t]) => `<button type="button" class="ou-modal__rail-item${k === section ? ' is-active' : ''}" onclick="showState(null,'params-${k}')">${t}</button>`).join('');
  let body = '';
  if (section === 'main') {
    body = col(`
${ff('Название', inp('Регистрация входящего письма', { s: 'm', label: 'Название' }))}
${ff('Задание участнику', area('Зарегистрируйте входящее письмо от ООО «Ромашка» с номером ВХ-1183 и темой «Запрос коммерческого предложения», исполнитель — Петрова.', { label: 'Задание', rows: 3 }))}
<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr))">${ff('Система', inp('СЭД', { s: 'm', label: 'Система' }))}${ff('Язык', sel('Русский', ['Русский', 'English'], { s: 'm', label: 'Язык' }))}</div>`, 4);
  }
  if (section === 'fields') {
    const rows = [
      ['корреспондент', 'выбор', '—', 'текст: ООО «Ромашка»', 'в цели', '—', '9'],
      ['рег. номер', 'ввод', '—', 'шаблон: ^вх[-\\s]?1183$', 'при вводе', swBare(true, 'Вставка'), '9'],
      ['тема', 'ввод', '—', 'текст: Запрос коммерческого…', 'при вводе', swBare(true, 'Вставка'), '9'],
      ['исполнитель', 'выбор', '—', 'текст: Петрова А. В.', 'в цели', '—', '9'],
    ];
    body = col(`${row(`${txt('4 поля', 'body-s tone-muted')}${grow}${btn('Поле', { v: 'secondary', s: 's', icon: 'plus' })}`)}
${grid(['Поле', 'Заполняется', 'Начальное', 'Проверка', 'Когда', 'Вставка', 'Сцен'], rows, { center: [5, 6] })}
<div class="ou-card ou-card--outlined ou-card--sm"><div class="ou-card__header">${row(`<h3 class="ou-text ou-text--heading-s">рег. номер</h3>${grow}${ibtn('trash-2', 'Удалить поле')}`)}</div><div class="ou-card__body">${col(`<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr))">${ff('Как заполняется', seg(['Ввод с клавиатуры', 'Выбор эффектом'], 0, { stretch: true, label: 'Как заполняется' }))}${ff('Когда проверяется', seg(['При вводе', 'Только в цели'], 0, { stretch: true, label: 'Когда' }))}</div>
${ff('Верное значение', `<div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:var(--wf-size-160) var(--wf-size-160) minmax(0,1fr) auto">${sel('Текст', ['Текст', 'Число'], { label: 'Тип' })}${sel('Шаблон', ['Шаблон', 'Маска * и ?'], { label: 'Сравнение' })}${inp('^вх[-\\s]?1183$', { label: 'Значение' })}${ibtn('x', 'Убрать правило')}</div>`)}
${btn('Ещё правило', { v: 'ghost', s: 's', icon: 'plus' })}
<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr))">${ff('Начальное значение', inp('', { s: 'm', label: 'Начальное', ph: 'пусто' }))}${sw('Разрешить вставку', true)}</div>
${ff('Подсказка к полю', area('Номер указан в задании. Ввод подтверждается клавишей Enter', { label: 'Подсказка' }))}`, 4)}</div></div>`, 4);
  }
  if (section === 'goal') {
    const rows = [
      ['корреспондент', sel('Проверка поля', ['Проверка поля', 'Своя проверка'], { label: 'Проверка' }), swBare(true, 'Критичная'), inp('2', { label: 'Вес', w: 'var(--wf-size-72)' }), ibtn('x', 'Убрать')],
      ['рег. номер', sel('Проверка поля', ['Проверка поля', 'Своя проверка'], { label: 'Проверка' }), swBare(true, 'Критичная'), inp('1', { label: 'Вес', w: 'var(--wf-size-72)' }), ibtn('x', 'Убрать')],
      ['тема', sel('Проверка поля', ['Проверка поля', 'Своя проверка'], { label: 'Проверка' }), swBare(false, 'Критичная'), inp('1', { label: 'Вес', w: 'var(--wf-size-72)' }), ibtn('x', 'Убрать')],
      ['исполнитель', sel('Проверка поля', ['Проверка поля', 'Своя проверка'], { label: 'Проверка' }), swBare(false, 'Критичная'), inp('1', { label: 'Вес', w: 'var(--wf-size-72)' }), ibtn('x', 'Убрать')],
    ];
    body = col(`${row(`${grow}${btn('Проверка', { v: 'secondary', s: 's', icon: 'plus' })}`)}
${grid(['Поле', 'Проверка', 'Критичная', 'Вес', ''], rows, { center: [2, 3] })}
${txt('Вес всех проверок: 5 · частичный исход: от 0,6 до 0,8', 'body-s tone-muted')}`, 4);
  }
  if (section === 'stages') {
    const rows = STAGES.map((s) => [ic('grip-vertical', 14), inp(s.title, { label: 'Этап' }), String(s.scenes.length), ibtn('trash-2', 'Удалить этап')]);
    body = col(`${row(`${txt('3 этапа · сцен без этапа: 0', 'body-s tone-muted')}${grow}${btn('Этап', { v: 'secondary', s: 's', icon: 'plus' })}`)}
${grid(['', 'Этап', 'Сцен', ''], rows, { center: [2] })}`, 4);
  }
  if (section === 'settings') {
    const costs = [['Клик, правый, двойной', '1'], ['Наведение', '0,5'], ['Перетаскивание', '1,5'], ['Сочетание клавиш, Enter на зоне', '0,5'], ['Шаг фокуса: Tab, стрелка', '0,5'], ['Фиксация поля', '1']];
    body = col(`
<section class="ou-formsection"><h3 class="ou-formsection__title">Время</h3><div class="ou-formsection__body"><div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr))">${ff('Норма', inp('2:30', { s: 'm', label: 'Норма' }))}${ff('Лимит', inp('5:00', { s: 'm', label: 'Лимит', ph: 'без лимита' }))}</div></div></section>
<section class="ou-formsection"><h3 class="ou-formsection__title">Участнику</h3><div class="ou-formsection__body">${col(`${sw('Подсказки, если застрял', true)}${HINT_STALLS}${sw('Счётчик действий', false)}${sw('Счётчик ошибок', false)}${sw('Счётчик лишних шагов', false)}${DONE_BUTTON}`, 1)}</div></section>
<section class="ou-formsection"><h3 class="ou-formsection__title">Стоимость действий</h3><div class="ou-formsection__body">${grid(['Действие', 'Шагов', 'Умолчание системы'], costs.map(([a, v]) => [a, inp(v, { label: a, w: 'var(--wf-size-72)' }), v]), { center: [1, 2] })}</div></section>
<section class="ou-formsection"><h3 class="ou-formsection__title">Эффективность</h3><div class="ou-formsection__body">${ff('Оценка прогона вне маршрутов', inp('', { s: 'm', label: 'Оценка вне маршрутов', ph: 'по оптимуму', w: 'var(--wf-size-200)' }))}</div></section>`, 6);
  }
  return `<div class="ou-modal-root">
<div class="ou-modal__backdrop"></div>
<div class="ou-modal ou-modal--xl wf-modal-tall" role="dialog" aria-label="Параметры сценария">
  <div class="ou-modal__head"><div class="ou-modal__head-text"><h2 class="ou-modal__title">Параметры сценария</h2><p class="ou-modal__desc">Общие для всех вариантов устройства</p></div><button type="button" class="ou-modal__close" aria-label="Закрыть" onclick="showState(null,'scene')">${ic('x', 18)}</button></div>
  <div class="ou-modal__split"><nav class="ou-modal__rail">${rail}</nav><div class="ou-modal__body wf-modal-scroll">${body}</div></div>
</div>
</div>`;
}

/**
 * Simple dialog.
 * @param {object} o
 * @returns {string}
 */
export function dialog(o) {
  const { size = 'm', icon, tone = 'warning', title, desc, body = '', foot, between } = o;
  return `<div class="ou-modal-root"><div class="ou-modal__backdrop"></div><div class="ou-modal ou-modal--${size}" role="dialog" aria-label="${esc(title)}">
<div class="ou-modal__head${icon ? ' ou-modal__head--icon' : ''}">${icon ? `<span class="ou-modal__icon ou-modal__icon--${tone}">${ic(icon, 20)}</span>` : ''}<div class="ou-modal__head-text"><h2 class="ou-modal__title">${title}</h2>${desc ? `<p class="ou-modal__desc">${desc}</p>` : ''}</div><button type="button" class="ou-modal__close" aria-label="Закрыть" onclick="showState(null,'scene')">${ic('x', 18)}</button></div>
${body ? `<div class="ou-modal__body">${body}</div>` : ''}
<div class="ou-modal__foot${between ? ' ou-modal__foot--between' : ''}">${foot}</div></div></div>`;
}

/* ───────────── Reactions (decision 31): every event — ordered branches «condition → reactions», then «Иначе» ───────────── */

/**
 * The reaction of an event in one shape, whatever the source: entering the scene, a zone, a key binding or entering a
 * value into a field. Legacy actions (`when`, `effects`, `otherwise`) read as one branch and «Иначе», as the upgrade does.
 * @param {string} sceneId
 * @param {string} source zone or key id, `field:<поле>` or `scene:<сцена>`
 * @param {Record<string, object>} [over]
 * @returns {{kind: 'enter'|'zone'|'key'|'field', title: string, branches: Array<{when?: object, effects: object[]}>, otherwise: object[]|null}|null}
 */
export function reactionOf(sceneId, source, over = {}) {
  const sc = S[sceneId];
  if (source.startsWith('scene:')) {
    const enter = over[source]?.onEnter ?? sc.onEnter;
    return enter?.length ? { kind: 'enter', title: 'Вход на сцену', branches: [{ effects: enter }], otherwise: null } : null;
  }
  if (source.startsWith('field:')) {
    const fid = source.slice(6);
    const p = (sc.fields ?? []).find((x) => x.field === fid);
    const on = over[source]?.onCommit ?? p?.onCommit;
    return on ? { kind: 'field', title: fieldEventTitle(fid), branches: on.branches, otherwise: on.otherwise ?? [] } : null;
  }
  const a0 = [...(sc.zones ?? []).map((z) => ({ ...z, kind: 'zone' })), ...(sc.keys ?? []).map((k) => ({ ...k, kind: 'key' }))].find((x) => x.id === source);
  if (!a0) return null;
  const a = { ...a0, ...(over[source] ?? {}) };
  const title = a.kind === 'key' ? a.keys : `${ACT[a.action ?? 'click']} «${zt(a.id)}»`;
  if (a.reaction) return { kind: a.kind, title, branches: a.reaction.branches, otherwise: a.reaction.otherwise ?? null };
  if (!(a.effects ?? []).length && !(a.otherwise ?? []).length) return null;
  return a.when
    ? { kind: a.kind, title, branches: [{ when: a.when, effects: a.effects ?? [] }], otherwise: otherwiseOf(a) }
    : { kind: a.kind, title, branches: [{ effects: a.effects ?? [] }], otherwise: null };
}

/**
 * Sources of a scene in tree order: entering the scene, zones, key bindings, editable field placements.
 * @param {string} sceneId
 * @returns {string[]}
 */
const sourcesOf = (sceneId) => {
  const sc = S[sceneId];
  return [`scene:${sceneId}`, ...(sc.zones ?? []).map((z) => z.id), ...(sc.keys ?? []).map((k) => k.id), ...(sc.fields ?? []).map((p) => `field:${p.field}`)];
};

/**
 * Short text of a branch condition: for the tree, the titles of branches and the links.
 * @param {object|undefined} w
 * @returns {string}
 */
export function condText(w) {
  if (!w) return '';
  if (w.all) return `все условия (${w.all.length})`;
  if (w.any) return `любое условие (${w.any.length})`;
  if (w.filled) return `поля заполнены (${w.filled.length})`;
  if (w.field) return `значение «${FT[w.field]}»`;
  if (w.visible) return `${w.visible} виден`;
  if (w.not?.visible) return `${w.not.visible} скрыт`;
  if (w.valid === true) return 'значение верное';
  if (w.valid === false) return 'значение неверное';
  if (w.matches) return `совпадает с ${w.matches}`;
  if (w.empty) return 'поле пустое';
  return 'условие';
}

/**
 * Every reaction of a scene as rows «event, branch, effect»: the source of «Что на него влияет».
 * @param {string} sceneId
 * @param {Record<string, object>} [over]
 * @returns {Array<{event: string, source: string, branch: string, effect: object}>}
 */
export function reactionsOf(sceneId, over = {}) {
  const rows = [];
  for (const src of sourcesOf(sceneId)) {
    const r = reactionOf(sceneId, src, over);
    if (!r) continue;
    r.branches.forEach((b, i) => {
      for (const e of b.effects) rows.push({ event: r.title, source: src, branch: r.branches.length > 1 ? `ветка ${i + 1}` : '', effect: e });
    });
    for (const e of r.otherwise ?? []) rows.push({ event: r.title, source: src, branch: 'ветка «Иначе»', effect: e });
  }
  return rows;
}

/**
 * Text of an effect for tables.
 * @param {object} e
 * @returns {string}
 */
export function effectText(e) {
  const t = (x) => (x.startsWith('field:') ? `поле «${FT[x.slice(6)]}»` : x);
  if (e.goto) return `Перейти: ${SCENE_TITLE[e.goto]}`;
  if (e.show) return `Показать ${t(e.show)}`;
  if (e.hide) return `Скрыть ${t(e.hide)}`;
  if (e.toggle) return `Переключить ${t(e.toggle)}`;
  if (e.set) return `Вписать: ${FT[e.set]} = ${e.value}`;
  if (e.clear) return `Очистить: ${FT[e.clear]}`;
  if (e.refuse) return 'Отказ системы';
  if (e.operation) return `Отметить операцию «${OT[e.operation]}»`;
  if (e.finish) return 'Завершить прогон';
  if (e.fail) return `Провал${e.error ? `: ${e.error}` : ''}`;
  return '';
}

/**
 * Delay of an effect for tables.
 * @param {object} e
 * @returns {string}
 */
export const delayText = (e) => (e.delayMs ? `${String(e.delayMs / 1000).replace('.', ',')} с` : 'нет');

/**
 * Read-only «Что на него влияет»: what shows, hides, toggles or checks an element or a field placement.
 * @param {string} sceneId
 * @param {string} target element id or `field:<поле>`
 * @param {boolean} hidden initially hidden
 * @param {Record<string, object>} [over]
 * @returns {string}
 */
export function affectsSection(sceneId, target, hidden, over = {}, o = {}) {
  const rows = reactionsOf(sceneId, over);
  const link = (r) => `${r.event}${r.branch ? `, ${r.branch}` : ''}`;
  const pick = (k) => rows.filter((r) => r.effect[k] === target);
  const checks = sourcesOf(sceneId)
    .map((src) => reactionOf(sceneId, src, over))
    .filter((r) => r && r.branches.some((b) => JSON.stringify(b.when ?? {}).includes(`"${target}"`)))
    .map((r) => r.title);
  const when = (e) => (e.delayMs ? `, задержка ${delayText(e)}` : '');
  const lines = [
    ...pick('show').map((r) => [`Показывает${when(r.effect)}`, link(r)]),
    ...pick('hide').map((r) => [`Скрывает${when(r.effect)}`, link(r)]),
    ...pick('toggle').map((r) => [`Переключает${when(r.effect)}`, link(r)]),
    ...checks.map((n) => ['Проверяет в условии', n]),
  ];
  // A list, not a table: the inspector is narrow and must not scroll sideways.
  const item = ([what, src]) => `<div class="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2"><div class="ou-stack ou-stack--gap-0" style="flex:1;min-width:0">${txt(what, 'body-s w-semibold')}${txt(src, 'body-s')}</div>${ibtn('arrow-right', 'Перейти к источнику', { s: 'xs' })}</div>`;
  const body = lines.length ? col(lines.map(item).join(''), 3) : txt('Никакие реакции его не меняют', 'body-s');
  return col(`${o.noSwitch ? '' : sw('Скрыто', hidden)}${body}`, 2);
}

/**
 * Events the author added on a scene, for the tab: each with its branches as rows «condition, reactions».
 * @param {string} sceneId
 * @param {Record<string, object>} [over]
 * @returns {Array<{source: string, kind: string, title: string, rows: Array<{cond: string, icon?: string, tip?: string, act: string[]}>}>}
 */
export function eventsOf(sceneId, over = {}) {
  // One line per reaction: «→ скрыть num-error»; with a delay — «через 3 с».
  const fxs = (list) => {
    const lines = (list ?? []).map((e) => `${effectText(e).replace(/^./, (c) => c.toLowerCase())}${e.delayMs ? `, через ${delayText(e)}` : ''}`);
    return lines.length ? lines : ['ничего'];
  };
  return sourcesOf(sceneId).map((src) => {
    const r = reactionOf(sceneId, src, over);
    if (!r) return null;
    const rows = r.branches.map((b) => (b.when ? { cond: exprText(b.when), icon: 'split', tip: 'Если', act: fxs(b.effects) } : { cond: '', act: fxs(b.effects) }));
    if (r.otherwise) rows.push({ cond: 'иначе', icon: 'corner-down-right', tip: 'Иначе', act: fxs(r.otherwise) });
    return { source: src, kind: r.kind, title: r.title, rows };
  }).filter(Boolean);
}

/**
 * The «Реакции» tab: scenes, under each the events the author added, under each event its branches.
 * @param {object} [o]
 * @param {{scene?: string, source?: string}} [o.sel]
 * @param {Record<string, object>} [o.over]
 * @param {string} [o.sceneSel] scene row selected (its «+» shown)
 * @param {boolean} [o.scrollToSel] the tree opens scrolled to its selected row (a row menu stands at it)
 * @returns {string}
 */
export function reactionsTree(o = {}) {
  const sel = o.sel ?? {};
  const scenes = Object.keys(S).map((id) => {
    const evs = eventsOf(id, o.over);
    const open = sel.scene === id || o.sceneSel === id;
    // Every event of the scene is listed (owner, 2026-12-12, decision 28 revised), grouped as in the scene: entering,
    // zones, keys, fields. An event without reactions is a muted row «нет реакций»; a click opens it to add some.
    const has = new Map(evs.map((e) => [e.source, e]));
    const sc = S[id];
    const empty = (src, title) => node({
      label: `<span style="color:var(--ou-fg-muted)">${title}</span>`, icon: 'zap', meta: 'нет реакций',
      sel: sel.scene === id && sel.source === src,
    });
    const evNode = (src, title) => (has.has(src) ? evNodes(has.get(src)) : empty(src, title));
    const groupNode = (label, icon, items) => (items.length ? node({ label, icon, open: true, meta: `${items.filter(([src]) => has.has(src)).length} из ${items.length}`, kids: items.map(([src, t]) => evNode(src, t)).join('') }) : '');
    const evNodes = (e) => node({
      // «+» of an event adds a branch (decision 31): every event can have several.
      label: e.title, icon: 'zap', sel: sel.scene === id && sel.source === e.source, open: true,
      kids: e.rows.map((r) => {
        const mark = r.icon ? `<span class="tb-simed-rx__if" role="img" aria-label="${r.tip}" title="${r.tip}">${ic(r.icon, 14)}</span>` : '';
        const acts = r.act.map((a) => `<span class="tb-simed-rx__act">→ ${a}</span>`).join('');
        // «Иначе» has no text of its own: with one reaction that reaction stands on the icon's line.
        if (r.icon === 'corner-down-right') {
          return node({ label: `<span class="tb-simed-rx">${r.act.length === 1 ? `<span>${mark}<span class="tb-simed-rx__act">→ ${r.act[0]}</span></span>` : `<span>${mark}</span>${acts}`}</span>` });
        }
        return node({ label: `<span class="tb-simed-rx">${r.cond ? `<span>${mark}${r.cond}</span>` : ''}${acts}</span>` });
      }).join(''),
    });
    const kids = [
      evNode(`scene:${id}`, 'Вход на сцену'),
      groupNode('Зоны', 'mouse-pointer-click', (sc.zones ?? []).map((z) => [z.id, `${ACT[z.action ?? 'click']} «${zt(z.id)}»`])),
      groupNode('Клавиши', 'keyboard', (sc.keys ?? []).map((k) => [k.id, k.keys])),
      groupNode('Поля', 'text-cursor-input', (sc.fields ?? []).filter((x) => x.editable).map((x) => [`field:${x.field}`, fieldEventTitle(x.field)])),
      // Events a state adds to the scene on top of the example data: the console of plan К0.
      o.sceneExtra?.[id] ?? '',
    ].join('');
    // No «+» on a scene row: every event is already in the tree.
    return node({
      label: SCENE_TITLE[id], thumb: IMG(S[id].elements[0].media), meta: evs.length ? String(evs.length) : '',
      open, sel: o.sceneSel === id, noAdd: true, kids: open ? kids : ' ',
    });
  }).join('');
  // The tab shows the device whose scene is on the canvas (owner, 2026-12-13): its name heads the tree, so the author
  // knows whose reactions these are; another device's scene on the canvas switches the tab to it.
  const device = row(`<span class="ou-tree__ico">${ic('monitor', 16)}</span>${txt('Монитор WUXGA', 'body-s w-semibold')}${txt('1920 × 1200', 'caption tone-muted')}`, 'ou-stack--gap-2');
  return `<div class="ou-stack ou-stack--gap-1">${device}<ul class="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Реакции сценария"${o.scrollToSel ? ' data-wf-scrollsel' : ''}>${scenes}</ul></div>`;
}

/**
 * Name of the event of a field placement, by the field kind: a text field is typed into, a choice is chosen, a check
 * box is ticked.
 * @param {string} fid field id
 * @returns {string}
 */
export function fieldEventTitle(fid) {
  return `${{ choice: 'Выбор в', check: 'Отметка' }[FD[fid]?.kind] ?? 'Ввод в'} «${FT[fid]}»`;
}

/**
 * Terms of a condition expression in reading order: each with its «не» and the operator before it. «И» binds tighter
 * than «или», as in JavaScript, so a flat line reads without brackets (owner, 2026-10-18: a switch with и / или / не).
 * @param {object|undefined} w
 * @returns {Array<{not: boolean, text: string, op: string}>}
 */
export function exprTerms(w) {
  if (!w) return [];
  const term = (c) => {
    const not = !!c.not;
    const x = c.not ?? c;
    let text = 'условие';
    if (x.filled) text = `поля заполнены: ${x.filled.length}`;
    else if (x.field && x.equals !== undefined) text = `${FT[x.field]} = ${FD[x.field].kind === 'choice' ? FD[x.field].options.find((v) => v.value === x.equals).label : x.equals}`;
    else if (x.field) text = `${FT[x.field]} ~ ${x.rule}`;
    else if (x.visible) text = `${x.visible} виден`;
    else if (x.valid === true) text = 'значение верное';
    else if (x.valid === false) text = 'значение неверное';
    else if (x.matches) text = `~ ${x.matches}`;
    else if (x.empty) text = 'поле пустое';
    return { not, text, raw: x };
  };
  if (w.all) return w.all.map((c, i) => ({ ...term(c), op: i ? 'и' : '' }));
  if (w.any) return w.any.map((c, i) => ({ ...term(c), op: i ? 'или' : '' }));
  return [{ ...term(w), op: '' }];
}

/**
 * Text of a condition expression for the tree: «поля заполнены: 4 и рег. номер ~ … и не save-error виден».
 * @param {object|undefined} w
 * @returns {string}
 */
export const exprText = (w) => exprTerms(w).map((t) => `${t.op ? `${t.op} ` : ''}${t.not ? 'не ' : ''}${t.text}`).join(' ');

/**
 * The opened «Что проверяем» list under a condition label: every kind; the kinds over the value just entered only for
 * an event of entering a value.
 * @param {string} cur current kind
 * @param {boolean} field event of entering a value
 * @returns {string}
 */
function kindList(cur, field) {
  const FIELD_MENU = [['circle-check', 'Значение верное', 'по правилам поля'], ['circle-x', 'Значение неверное', 'по правилам поля'], ['regex', 'Совпадает с правилом', 'правило'], ['circle-dashed', 'Поле пустое', '']];
  const MENU = [...(field ? FIELD_MENU : []), ['list-checks', 'Поля заполнены', 'поля'], ['text-cursor-input', 'Значение поля', 'поле и правила'], ['eye', 'Элемент виден', 'элемент']];
  return `<div class="ou-menu ou-menu--sm" role="listbox" aria-label="Что проверяем" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:20;min-width:var(--wf-size-280)">${MENU.map(([i, t, m]) => `<button type="button" class="ou-menu__item${t === cur ? ' is-selected' : ''}" role="option" aria-selected="${t === cur}"><span class="ou-menu__item-ico">${ic(i, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${t}</span></span><span class="ou-menu__item-meta">${m}</span></button>`).join('')}</div>`;
}

/**
 * Rows of one condition, the single editor of a reaction branch and of a route trap (owner, 2026-12-12): each row —
 * «не», what is checked and its parameters; between rows «и» / «или», «и» binds tighter (decisions 32, 33).
 * @param {Array<{not: boolean, text: string, op: string, raw?: object, empty?: boolean}>} terms rows from {@link exprTerms}
 * @param {{field?: boolean, openKinds?: boolean}} [o] field: an event of entering a value (adds the kinds over the value);
 *   openKinds: the «Что проверяем» list of the first row is opened
 * @returns {string}
 */
export function conditionRows(terms, o = {}) {
  const full = (html) => html.replace('ou-field--s', 'ou-field--s ou-field--full');
  // A condition is rows of plain DS fields, no popovers (owner, 2026-10-18, variant «В»): each row — «не», what is
  // checked and its parameters; between rows «и» / «или» as a select. The tab tree keeps the compact one-line reading.
  const FIELD_KINDS = ['Значение верное', 'Значение неверное', 'Совпадает с правилом', 'Поле пустое'];
  const KINDS = [...(o.field ? FIELD_KINDS : []), 'Поля заполнены', 'Значение поля', 'Элемент виден'];
  let rowIdx = 0;
  const termRow = (t) => {
    const i = rowIdx;
    rowIdx += 1;
    const x = t.raw ?? {};
    const kind = x.filled ? 'Поля заполнены' : x.field ? 'Значение поля' : x.visible ? 'Элемент виден' : x.valid === true ? 'Значение верное' : x.valid === false ? 'Значение неверное' : x.matches ? 'Совпадает с правилом' : x.empty ? 'Поле пустое' : '';
    const list = (o.openKinds && i === 0) || t.empty ? kindList(kind, o.field) : '';
    // Several fields — the DS multi-select Combobox (chips in the control, search, a list to add from).
    const multi = (vals, label) => `<div class="ou-combo ou-combo--s ou-combo--full"><div class="ou-combo__control">${vals.map((v) => `<span class="ou-combo__chip"><span class="ou-combo__chip-label">${v}</span><button type="button" class="ou-combo__chip-x" aria-label="Убрать: ${v}">${ic('x', 12)}</button></span>`).join('')}<input class="ou-combo__input" type="text" value="" autocomplete="off" role="combobox" aria-expanded="false" aria-haspopup="listbox" aria-label="${label}" /><span class="ou-combo__trail">${ic('chevron-down', 14)}</span></div></div>`;
    const params = x.filled ? multi(x.filled.map((f) => FT[f]), 'Поля')
      // A choice or a check box is compared with an option or yes/no, not with text rules.
      : x.field && FD[x.field].kind === 'choice' ? `${full(sel(FT[x.field], Object.values(FT), { label: 'Поле' }))}${full(sel(FD[x.field].options.find((v) => v.value === x.equals).label, FD[x.field].options.map((v) => v.label), { label: 'Вариант' }))}`
      : x.field && FD[x.field].kind === 'check' ? `${full(sel(FT[x.field], Object.values(FT), { label: 'Поле' }))}${seg(['да', 'нет'], x.equals === 'да' ? 0 : 1, { label: 'Флажок' })}`
      : x.field ? `${full(sel(FT[x.field], Object.values(FT), { label: 'Поле' }))}${rulesBlock([{ title: x.rule, kind: x.ruleKind }])}`
        : x.visible ? full(sel(x.visible, [x.visible], { label: 'Элемент' }))
          : x.matches ? rulesBlock([{ title: x.matches, kind: 'Регулярное выражение' }]) : '';
    const head = `<div class="tb-simed-sw__rowhead"><label class="tb-simed-sw__neg">${swBare(t.not, 'Не')}<span class="ou-text ou-text--body-s">не</span></label><div style="position:relative;flex:1;min-width:0;--ou-select-min-width:0">${full(sel(kind || 'Что проверяем', KINDS, { label: 'Что проверяем' }))}${list}</div>${ibtn('x', 'Убрать из условия', { s: 'xs' })}</div>`;
    const op = t.op ? `<div class="tb-simed-sw__join">${sel(t.op, ['и', 'или'], { label: 'И или или' })}</div>` : '';
    return `${op}<div class="tb-simed-sw__row">${head}${params ? `<div class="tb-simed-sw__params">${params}</div>` : ''}</div>`;
  };
  return `<div class="tb-simed-sw__terms">${terms.map(termRow).join('')}</div>${btn('и / или', { v: 'ghost', s: 's', icon: 'plus' })}`;
}

/**
 * Properties of an event selected in the «Реакции» tab, read like a switch: conditions top to bottom, each a line of
 * labels joined by «и» / «или» with «не», its reactions one line each; then «иначе»; «+ Добавить условие».
 * @param {string} sceneId
 * @param {string} source
 * @param {Record<string, object>} [over]
 * @param {{openKinds?: boolean}} [o]
 * @returns {string}
 */
export function eventPanel(sceneId, source, over = {}, o = {}) {
  const r = reactionOf(sceneId, source, over);
  const head = phead(`${SCENE_TITLE[sceneId]} › Реакции`, r.title);
  const src = r.kind === 'enter' ? '' : ff('Источник', row(`${txt(r.kind === 'field' ? `Поле «${FT[source.slice(6)]}» на сцене` : r.kind === 'key' ? `Сочетание ${r.title}` : `Зона «${zt(source)}»`, 'body-s')}${grow}${ibtn('arrow-right', 'Перейти к источнику', { s: 'xs' })}`));
  const mark = (icon, tip) => `<span class="tb-simed-rx__if" role="img" aria-label="${tip}" title="${tip}">${ic(icon, 16)}</span>`;
  const full = (html) => html.replace('ou-field--s', 'ou-field--s ou-field--full');
  // An editor of a label or a reaction: a DS popover under it, with live fields — no «Сохранить», as in the inspector.
  const popover = (title, body, removeLabel) => `<div class="ou-popover ou-popover--sm ou-popover--no-arrow" role="dialog" aria-label="${title}" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:20;width:var(--wf-size-320)"><div class="ou-popover__header"><div class="ou-popover__header-text"><p class="ou-popover__title">${title}</p></div><button type="button" class="ou-popover__close" aria-label="Закрыть">${ic('x', 16)}</button></div><div class="ou-popover__body">${col(body, 2)}</div><div class="ou-popover__footer">${btn(removeLabel, { v: 'ghost', s: 's', icon: 'trash-2' })}</div></div>`;
  // «Отметить операцию»: the operation is chosen from the list of the scenario; «Новая операция…» names a new one right
  // here — it appears in the tree node «Операции» and becomes the chosen one (decision 86).
  const opEditor = (e) => (o.newOp
    ? `${ff('Операция', full(sel('Новая операция…', [...OPERATIONS.map((x) => x.title), 'Новая операция…'], { label: 'Операция' })))}${ff('Название новой операции', inp(o.newOp, { label: 'Название новой операции' }), { desc: 'Операция общая для всех устройств: появится в узле «Операции» с идентификатором op-3 и сразу станет выбранной. Название должно быть уникальным, идентификатор меняют в свойствах операции' })}${row(`${btn('Создать', { v: 'primary', s: 's' })}${btn('Отмена', { v: 'ghost', s: 's' })}`, 'ou-stack--gap-2')}`
    : `${ff('Операция', full(sel(OT[e.operation], [...OPERATIONS.map((x) => x.title), 'Новая операция…'], { label: 'Операция' })))}${txt('Операция общая для всех устройств. В условиях цели она «выполнена», если отмечена хоть раз за прогон', 'caption tone-muted')}`);
  let fxIdx = 0;
  // A reaction is one line «→ what: with what», a click opens its kind, target and delay.
  const fxLine = (e) => {
    const open = o.editFx === fxIdx;
    fxIdx += 1;
    const KIND = { goto: 'Перейти на сцену', show: 'Показать', hide: 'Скрыть', toggle: 'Переключить видимость', set: 'Вписать значение', clear: 'Очистить поле', refuse: 'Отказ системы', operation: 'Отметить операцию', finish: 'Завершить прогон', fail: 'Провал' };
    const k = Object.keys(KIND).find((x) => e[x] !== undefined);
    const tgt = e.goto ? SCENE_TITLE[e.goto] : e.set ? FT[e.set] : e.clear ? FT[e.clear] : (e.show ?? e.hide ?? e.toggle ?? '');
    const editor = open ? popover('Реакция', `${ff('Что сделать', full(sel(KIND[k], EFFECTS, { label: 'Реакция' })))}${k === 'fail' ? `${ff('Название ошибки', inp(e.error ?? '', { label: 'Название ошибки', ph: 'для протокола и аналитики' }))}${ff('Сообщение участнику', area(e.message ?? '', { label: 'Сообщение участнику' }))}${txt('Прогон заканчивается провалом сразу, проверки цели не смотрятся', 'caption tone-muted')}` : k === 'finish' ? (o.research ? `${o.newFinale ? ff('Финал', inp('', { label: 'Название нового финала', ph: 'Название финала' }), { desc: 'Enter — добавить, Esc — вернуть прежний. Финал появится в списке у всех реакций «Завершить прогон»' }) : ff('Финал', sel('Зарегистрировал документ', ['Зарегистрировал документ', 'Удалил документ', 'Новый финал…'], { label: 'Финал' }))}${sw('Целевой финал', !o.newFinale)}${ff('Сообщение участнику', area('Документ зарегистрирован в журнале входящих.', { label: 'Сообщение участнику' }))}` : `${ff('Финал', sel(o.finale ? 'Зарегистрировал документ' : 'Нет', ['Нет', 'Зарегистрировал документ', 'Новый финал…'], { label: 'Финал' }), { desc: 'Необязателен: исход оцениваемого прогона решают проверки цели. Финал называет конец прогона, когда тест использует сценарий как симуляцию' })}${o.finale ? sw('Целевой финал', true) : ''}${ff('Сообщение участнику', area(o.finale ? 'Документ зарегистрирован в журнале входящих.' : (e.message ?? ''), { label: 'Сообщение участнику' }))}${txt('Исход решают проверки цели: успех, частичный успех, иначе провал. Все реакции «Завершить прогон» устройства стоят на одной сцене — это его финал', 'caption tone-muted')}`) : k === 'operation' ? opEditor(e) : k === 'refuse' ? '' : `${ff('С чем', full(sel(tgt, e.goto ? SCENE_OPTS : [tgt], { label: 'С чем' })))}${ff('Задержка, мс', inp(e.delayMs ? String(e.delayMs) : '', { label: 'Задержка, мс', ph: 'нет', w: 'var(--wf-size-100)' }))}`}`, 'Убрать реакцию') : '';
    // The line is a button: on hover its background lights up and a pencil shows next to the remove button.
    const hover = o.hoverFx === fxIdx - 1;
    return `<div class="tb-simed-sw__fx${open ? ' is-editing' : ''}${hover ? ' is-hover' : ''}" role="button" tabindex="0"${open ? ' style="position:relative"' : ''}><span class="tb-simed-sw__arrow" aria-hidden="true">→</span>${txt(`${effectText(e).replace(/^./, (c) => c.toLowerCase())}${e.delayMs ? `, через ${delayText(e)}` : ''}`, 'body-s')}<span class="tb-simed-sw__edit">${ibtn('pencil', 'Изменить реакцию', { s: 'xs' })}</span>${ibtn('x', 'Убрать реакцию', { s: 'xs' })}${hover ? `<span class="tb-simed-sw__cursor" aria-hidden="true">${ic('mouse-pointer-2', 16)}</span>` : ''}${editor}</div>`;
  };
  const fxBlock = (effects) => `${effects.map(fxLine).join('')}${btn('Добавить реакцию', { v: 'ghost', s: 's', icon: 'plus' })}`;
  // Only the first condition of the event may show its «Что проверяем» list opened.
  let firstBox = true;
  const termsBox = (terms) => {
    const html = conditionRows(terms, { field: r.kind === 'field', openKinds: !!o.openKinds && firstBox });
    firstBox = false;
    return html;
  };
  let caseIdx = 0;
  const caseBlock = (b) => {
    const grab = o.hoverCase === caseIdx;
    caseIdx += 1;
    // The ⑂ of a condition is also its handle: on hover it turns into a grip, the condition can be dragged.
    return `<div class="tb-simed-sw__case${grab ? ' is-hover' : ''}">
<div class="tb-simed-sw__when"><span class="tb-simed-sw__handle" title="Перетащите, чтобы изменить порядок условий">${mark('split', 'Если')}<span class="tb-simed-rx__if tb-simed-sw__grip">${ic('grip-vertical', 16)}</span></span><span class="ou-text ou-text--body-s ou-text--w-semibold" style="flex:1">Если</span>${ibtn('x', 'Убрать условие', { s: 'xs' })}</div>
<div class="tb-simed-sw__body">
${termsBox(exprTerms(b.when))}
<span class="ou-formfield__lbl">Реакции</span>
${fxBlock(b.effects)}</div></div>`;
  };
  // «+ Добавить условие» puts a new condition before «иначе»: one empty row with «Что проверяем» opened.
  const added = o.addCase ? `<div class="tb-simed-sw__case">
<div class="tb-simed-sw__when">${mark('split', 'Если')}<span class="ou-text ou-text--body-s ou-text--w-semibold" style="flex:1">Если</span>${ibtn('x', 'Убрать условие', { s: 'xs' })}</div>
<div class="tb-simed-sw__body">
${termsBox([{ not: false, text: '', op: '', raw: {}, empty: true }])}
<span class="ou-formfield__lbl">Реакции</span>
${fxBlock([])}</div></div>` : '';
  const cases = r.branches.filter((b) => b.when).map(caseBlock).join('') + added;
  const always = r.branches.find((b) => !b.when);
  const otherwise = r.otherwise ?? always?.effects;
  const tail = otherwise
    ? `<div class="tb-simed-sw__case">${cases ? `<div class="tb-simed-sw__when">${mark('corner-down-right', 'Иначе')}<span class="ou-text ou-text--body-s ou-text--w-semibold">иначе</span></div>` : ''}${cases ? `<div class="tb-simed-sw__body">${fxBlock(otherwise)}</div>` : fxBlock(otherwise)}</div>`
    : '';
  return `${head}
${src}
<div class="tb-simed-sw">${cases}${tail}</div>
${btn('Добавить условие', { v: 'ghost', s: 's', icon: 'plus' })}`;
}

/**
 * «Реакции» in the properties of a zone, key binding, field placement or scene: links to its events in the tab, or
 * «Добавить реакцию». Reactions are edited only in the tab (decision 28).
 * @param {string} sceneId
 * @param {string} source
 * @param {Record<string, object>} [over]
 * @param {string} [errMsg] a problem of the source shown under the links
 * @returns {string}
 */
export function reactionsLink(sceneId, source, over = {}, errMsg = '') {
  const evs = eventsOf(sceneId, over).filter((e) => e.source === source);
  // The arrow leads to the sample of the «Реакции» tab for this kind of source (owner, 2026-12-12): a zone to a click
  // with a condition, a key binding to a key, a field to a commit, a scene to its entering.
  const isKey = (S[sceneId]?.keys ?? []).some((k) => k.id === source);
  const go = source.startsWith('scene:') ? 'end' : source.startsWith('field:') ? 'field-commit' : isKey ? 'reactions' : 'zone-cond';
  const items = evs.map((e) => row(`${ic('zap', 14)}${txt(e.title, 'body-s')}${grow}${ibtn('arrow-right', 'Открыть во вкладке «Реакции»', { s: 'xs', go })}`)).join('');
  const msg = errMsg ? `<div class="ou-formfield__msg ou-formfield__msg--error">${errMsg}</div>` : '';
  // From the properties the event is known (owner, 2026-12-12): «Добавить реакцию» opens it in the tab, still empty.
  return col(`${items || txt('Реакций нет', 'body-s')}${msg}${evs.length ? '' : btn('Добавить реакцию', { v: 'ghost', s: 's', icon: 'plus', go: 'reactions-add' })}`, 1);
}

/**
 * Effects of «иначе» of an action, as the upgrade reads a legacy scenario: the refusal is an effect, the first one.
 * @param {object} a zone or key binding
 * @returns {Array<object>}
 */
export function otherwiseOf(a) {
  const list = a.otherwise ?? [];
  return list.some((e) => e.refuse) ? list : [{ refuse: true }, ...list];
}

/**
 * The approved PRD-57 rules block (RULES_BLOCK) with the rules of a condition: the markup stays as approved, only the
 * rule titles change; the probe starts empty, so its verdict line is not shown.
 * @param {Array<{title: string, kind: string}>} rules
 * @returns {string}
 */
export function rulesBlock(rules) {
  const accStart = RULES_BLOCK.indexOf('<div class="ou-acc ou-acc--bordered">');
  const accEnd = RULES_BLOCK.indexOf('<div class="ou-stack ou-stack--row', accStart);
  const itemStart = RULES_BLOCK.indexOf('<div class="ou-acc__item">', accStart);
  const itemEnd = RULES_BLOCK.indexOf('<div class="tb-rules__join">', itemStart);
  const item = RULES_BLOCK.slice(itemStart, itemEnd);
  const items = rules.map((r, i) => item
    .replace(/<span class="ou-acc__title">[^<]*<\/span>/, `<span class="ou-acc__title">${r.title}</span>`)
    .replace(/<span class="ou-acc__subtitle">[^<]*<\/span>/, `<span class="ou-acc__subtitle">${r.kind}</span>`)
    .replace(/sim-r1/g, `sim-c${i}`)).join('<div class="tb-rules__join">или</div>');
  return (RULES_BLOCK.slice(0, accStart) + `<div class="ou-acc ou-acc--bordered">${items}</div>` + RULES_BLOCK.slice(accEnd))
    // In a condition of a reaction nothing is answered or credited: the labels are parameters of AnswerRulesBlock.
    .replace('>Ответ участника — это<', '>Значение — это<')
    .replace('>Ответ засчитывается, если выполнено<', '>Условие выполнено, если подходит<')
    .replace('>Проверить ответ<', '>Проверить значение<')
    .replace('aria-label="Проверить ответ"', 'aria-label="Проверить значение"')
    .replace(/value="вх 1183"/, 'value=""')
    .replace('<span class="ou-tag ou-tag--success">Зачтено</span>', '')
    .replace(/<span class="ou-formfield__desc">Выполнено правило «[^»]*»\.<\/span>/, '');
}

/**
 * A placement of a «Выбор» or «Флажок» field on a scene: a frame per option (one frame for a check box) and how
 * the chosen state is drawn — the player's mark, or an image cut from a screenshot of the checked state.
 * @param {string} sceneId
 * @param {string} fieldId
 * @param {object} [o]
 * @returns {string}
 */
function choicePanel(sceneId, fieldId, o = {}) {
  const p = S[sceneId].fields.find((x) => x.field === fieldId);
  const def = FD[fieldId];
  const full = (html) => html.replace('ou-field--s', 'ou-field--s ou-field--full');
  const basics = col(`
${ff('Поле', `<div style="--ou-select-min-width:0">${full(sel(FT[fieldId], Object.values(FT), { label: 'Поле' }))}</div>`)}
${sw('Редактируется пользователем', !!p.editable)}
${sw('Скрыто', !!p.hidden, { desc: HIDDEN_DESC })}
${def.kind === 'choice' ? ff('Вид на сцене', seg(['Варианты', 'Список'], p.view === 'list' ? 1 : 0, { stretch: true, label: 'Вид на сцене' })) : ''}`, 4);
  const ref = (t, v) => txt(`${t}: ${v[0]}, ${v[1]} · ${v[2]} × ${v[3]}`, 'caption tone-muted');
  const two = (a, b) => `<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr));--ou-select-min-width:0">${a}${b}</div>`;
  // The common part of the field is folded here (decision 100): these states are about the frames and the mark.
  const shared = sharedSection(fieldId, { ph: o.ph });
  const tail = `${accItem('Реакции', reactionsLink(sceneId, `field:${fieldId}`, o.over))}${accItem('Что на него влияет', affectsSection(sceneId, `field:${fieldId}`, !!p.hidden, o.over, { noSwitch: true }))}${accItem(shared.title, shared.body, { open: !!o.ph, sub: shared.sub })}`;
  // «Список» (owner, 2026-10-18): a drop-down list is a «Выбор» field. The closed frame shows the chosen variant as
  // text over a fill that hides the screenshot's own text; the open list is an image; a row is an option's hit area,
  // and the chosen row is drawn with the same highlight look as an arrow group.
  if (p.view === 'list') {
    const colorBtn = (label, value) => `<button class="ou-color-trigger" type="button" aria-label="${label}"><span class="ou-color-trigger__swatch" style="--swatch: ${value};"></span><span class="ou-color-trigger__value">${value}</span></button>`;
    const cur = o.selOption ?? p.options.findIndex((x) => x.value === def.initial);
    const closed = col(`${ref('Рамка', [p.x, p.y, p.w, p.h])}
${ff('Шрифт', `<div class="ou-select ou-field--s ou-field--full"><button type="button" class="ou-select__trigger" aria-label="Шрифт"><span class="ou-select__value is-placeholder">${LOOK.font} · как в сценарии</span><svg class="ou-select__chev" width="14" height="14"><use href="#i-chevron-down"/></svg></button></div>`)}
${two(ff('Размер, px', inp('20', { label: 'Размер' })), ff('Отступ слева, px', inp('12', { label: 'Отступ слева' })))}
${o.ph ? two(ff('Цвет текста', colorBtn('Цвет текста', '#1F2329')), colorRow('Цвет текста в пустом поле', LOOK.phColor, { inherited: true })) : two(ff('Цвет текста', colorBtn('Цвет текста', '#1F2329')), ff('Фон под текстом', colorBtn('Фон под текстом', '#FFFFFF')))}`, 4);
    const list = col(`${ff('Изображение списка', `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--img">${ic('list', 16)}</div><div class="ou-file__main"><div class="ou-file__name">doctype-list.png</div><div class="ou-file__meta">${p.list[2]} × ${p.list[3]}</div></div></div>${row(`${btn('Выбрать', { v: 'secondary', s: 's', icon: 'image' })}${btn('Вырезать фрагмент', { v: 'ghost', s: 's', icon: 'crop', go: 'fragment-menu' })}`, 'ou-stack--wrap')}`)}
${ref('Место', p.list)}
${ff('Строки', col(p.options.map((op, i) => `<div class="tb-simed-optrow${i === cur ? ' is-selected' : ''}">${col(`${txt(def.options.find((x) => x.value === op.value).label, `body-s${i === cur ? ' w-semibold' : ''}`)}${ref('Строка', op.hit)}`, 1)}</div>`).join(''), 1))}
${btn('Разложить строки по высоте списка', { v: 'ghost', s: 's', icon: 'align-vertical-space-around' })}`, 4);
    return `${phead(`${SCENE_TITLE[sceneId]} › Поле на сцене`, FT[fieldId])}
${o.ph
    // The track «Поле поверх скриншота»: the closed field gets «Рамка и фон» of a text field; the open list folds.
    ? acc(`${accItem('Основное', basics, { open: false })}${accItem('Закрытое поле', closed, { open: true })}${accItem('Рамка и фон', frameSection({ list: true, sampled: true }), { open: true })}${accItem('Раскрытый список', list, { open: false })}${accItem('Выделенная строка', col(lookBlock(1), 4), { open: false })}${tail}`)
    : acc(`${accItem('Основное', basics, { open: true })}${accItem('Закрытое поле', closed, { open: true })}${accItem('Раскрытый список', list, { open: true })}${accItem('Выделенная строка', col(lookBlock(1), 4), { open: true })}${tail}`)}`;
  }
  // Two places per option (owner, 2026-10-18): where the mark is drawn and where a click selects the option — the
  // mark with its label, as a real radio button or check box reacts.
  // Both frames are edited on the canvas only (owner, 2026-10-18): the drawer shows their coordinates for reference
  // and offers a quick alignment of the mark to its hit area along either axis.
  const align = ff('Выровнять отметку по зоне нажатия', row(`${ibtn('align-start-vertical', 'По левому краю')}${ibtn('align-center-vertical', 'По центру')}${ibtn('align-end-vertical', 'По правому краю')}<span class="ou-separator ou-separator--vertical" aria-hidden="true"></span>${ibtn('align-start-horizontal', 'По верхнему краю')}${ibtn('align-center-horizontal', 'По середине')}${ibtn('align-end-horizontal', 'По нижнему краю')}`, 'ou-stack--gap-1'));
  const cur = o.selOption ?? 0;
  // The track «Отметка по скриншоту» (2026-12-23): the editor finds the circle or the box drawn on the screenshot at
  // the left of each option and puts the mark on it; laying options out by rows does the same by itself.
  const fit = row(btn(p.options ? 'Подогнать отметки по скриншоту' : 'Подогнать отметку по скриншоту', { v: 'ghost', s: 's', icon: 'scan' }));
  const frames = p.options
    ? col(`${col(p.options.map((op, i) => `<div class="tb-simed-optrow${i === cur ? ' is-selected' : ''}">${col(`${txt(def.options.find((x) => x.value === op.value).label, `body-s${i === cur ? ' w-semibold' : ''}`)}${ref('Отметка', [op.x, op.y, op.w, op.h])}${ref('Зона нажатия', op.hit)}${i === cur ? align : ''}`, 1)}</div>`).join(''), 1)}${fit}`, 2)
    : col(`${ref('Отметка', [p.x, p.y, p.w, p.h])}${ref('Зона нажатия', p.hit)}${align}${fit}`, 1);
  // A mark has any shape and size (owner, 2026-10-18): the main way is an image of the checked state cut from a
  // screenshot, one for all options; the player's icon is a fallback with its kind, size, colour and frame shape.
  const icon = o.markIcon;
  const look = col(`
${ff('Вид отметки', seg(['Изображение', 'Значок плеера'], icon ? 1 : 0, { stretch: true, label: 'Вид отметки' }))}
${icon
    ? `${two(ff('Значок', sel(p.options ? 'Точка' : 'Галочка', ['Точка', 'Галочка', 'Заливка рамки'], { label: 'Значок' })), ff('Размер, % рамки', inp('45', { label: 'Размер, % рамки' })))}${two(ff('Цвет', `<button class="ou-color-trigger" type="button" aria-label="Цвет значка"><span class="ou-color-trigger__swatch" style="--swatch: #2F6FED;"></span><span class="ou-color-trigger__value">#2F6FED</span></button>`), ff('Форма рамки', sel(p.options ? 'Круг' : 'Скругление', ['Круг', 'Прямоугольник', 'Скругление'], { label: 'Форма рамки' })))}`
    : ['on', 'off'].map((st) => ff(st === 'on' ? 'Изображение отмеченного' : 'Изображение неотмеченного', `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--img"><span class="tb-simed-markthumb${p.options ? '' : ' is-check'}${st === 'off' ? ' is-off' : ''}"></span></div><div class="ou-file__main"><div class="ou-file__name">${p.options ? 'radio' : 'check'}-${st}.png</div><div class="ou-file__meta">32 × 32</div></div></div>${row(`${btn('Выбрать', { v: 'secondary', s: 's', icon: 'image' })}${btn('Вырезать фрагмент', { v: 'ghost', s: 's', icon: 'crop', go: 'fragment-mark' })}`, 'ou-stack--wrap')}`)).join('')}`, 4);
  return `${phead(`${SCENE_TITLE[sceneId]} › Поле на сцене`, FT[fieldId])}
${acc(`${accItem('Основное', basics, { open: !o.fit })}${accItem(p.options ? 'Варианты на сцене' : 'Рамки', frames, { open: true })}${accItem('Отметка', look, { open: true })}${tail}`)}`;
}
