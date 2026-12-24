/**
 * @module gen-simed/devices
 * @description Inspector panels for devices: one device (preset, type, screen, screenshot size, scale limits, start),
 * the «Устройства» list with priority and the preset menu, and a device folder inside a stage.
 */
import { SCENE_TITLE, ic, btn, ibtn, sel, inp, ff, row, col, grow, txt, grid, tag, chk, radios } from './lib.mjs';
import { STAGES } from './shell.mjs';
import { phead, DEVICES } from './shell.mjs';

/** Presets grouped by device type, as in the DevTools device list. */
export const PRESETS = [
  ['Компьютер', [['Ноутбук', '1366 × 768', 1], ['Ноутбук HD+', '1536 × 864', 1.25], ['Монитор Full HD', '1920 × 1080', 1], ['Монитор WUXGA', '1920 × 1200', 1], ['Монитор QHD', '2560 × 1440', 1]]],
  ['Планшет', [['iPad Mini', '768 × 1024', 2], ['iPad Air', '820 × 1180', 2], ['iPad Pro 12,9', '1024 × 1366', 2]]],
  ['Телефон', [['iPhone SE', '375 × 667', 2], ['iPhone 14 Pro', '393 × 852', 3], ['Pixel 7', '412 × 915', 2.625]]],
];

/**
 * Scale sample: a fragment of the list screenshot at the given scale.
 * @param {number} k scale factor
 * @returns {string}
 */
const sample = (k) => `<div class="ou-stack ou-stack--gap-1"><div class="tb-simed-sample"><img src="/docs/specs/sim-scenario/example/media/list.png" alt="" style="width:${Math.round(1920 * k)}px;left:${-Math.round(372 * k)}px;top:${-Math.round(330 * k)}px" /></div>${txt(`${Math.round(k * 100)} %`, 'caption tone-muted')}</div>`;

const PRESET_OPTS = PRESETS.flatMap(([, list]) => list.map(([n, s]) => `${n} · ${s}`)).concat(['Своё устройство']);

/**
 * Device properties (the part before optimum and routes).
 * @param {{id?: string, empty?: boolean}} [o]
 * @returns {string}
 */
export function deviceProps(o = {}) {
  const d = DEVICES.find((x) => x.id === (o.id ?? 'wuxga'));
  const start = o.empty ? sel('Сцен пока нет', [], { label: 'Старт', dis: true }) : sel('Рабочий стол', Object.values(SCENE_TITLE), { label: 'Старт' });
  return `${phead('Сценарий › Устройства', d.title)}
${ff('Предустановка', sel(`${d.title} · ${d.size}`, PRESET_OPTS, { label: 'Предустановка' }))}
<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr))">${ff('Тип', txt('Компьютер: мышь и клавиатура', 'body-s'))}${ff('Экран', txt(`${d.size} CSS px · DPR 1`, 'body-s'))}</div>
${ff('Размер скриншотов, px', txt(d.size, 'body-m'))}
${ff('Масштаб в плеере, %', `<div class="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">${inp('60', { affix: 'от', label: 'Масштаб от', ph: 'без предела' })}${inp('150', { affix: 'до', label: 'Масштаб до', ph: 'без предела' })}</div>`)}
<div class="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">${sample(0.6)}${sample(1.5)}</div>
${ff('Приоритет', txt(o.prio ?? '1 из 1 в списке «Устройства»', 'body-s'))}
${ff('Стартовая сцена', start)}`;
}

/**
 * «Устройства» list in priority order, with the preset menu open.
 * @param {{menu?: boolean, two?: boolean}} [o]
 * @returns {string}
 */
export function devicesPanel(o = {}) {
  // Order in the list is the priority; the screen size sits under the name, so the list fits the inspector.
  const list = (o.two ? DEVICES : DEVICES.slice(0, 1)).map((d) => [ic('grip-vertical', 14), `<div class="ou-stack ou-stack--gap-0">${txt(d.title, 'body-s')}${txt(d.size, 'caption tone-muted')}</div>`, ibtn('trash-2', 'Убрать устройство')]);
  const menu = o.menu ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Предустановки" style="position:absolute;left:0;top:calc(100% + var(--ou-space-1));z-index:50;white-space:nowrap">${PRESETS.map(([t, items]) => `<div class="ou-menu__label">${t}</div>${items.map(([n, s]) => `<button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-text"><span class="ou-menu__item-title">${n}</span></span><span class="ou-menu__item-meta">${s}</span></button>`).join('')}`).join('')}<div class="ou-menu__divider"></div><button type="button" class="ou-menu__item" role="menuitem" onclick="showState(null,'device-custom')"><span class="ou-menu__item-ico">${ic('plus', 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">Своё устройство…</span></span></button></div>` : '';
  // Adding is the «+» of the «Устройства» row; its presets menu opens there (o.menu returns only the menu).
  if (o.menu === 'only') return menu;
  return phead('Сценарий', 'Устройства');
}

/**
 * Device folder inside a stage: its scenes or an empty placeholder with actions.
 * @returns {string}
 */
export function stageDevicePanel() {
  // An empty device folder starts either from its own screenshots or from copies of another device (decision 114).
  return `${phead('Регистрация', 'Ноутбук')}
${col(`${btn('Загрузить скриншоты 1366 × 768', { v: 'secondary', s: 's', icon: 'upload' })}${btn('Скопировать из устройства…', { v: 'ghost', s: 's', icon: 'copy', go: 'device-copy' })}`, 1)}`;
}

/**
 * Body of «Скопировать из устройства» (decision 114): the source, the stages, the routes, what to do with the markup
 * on a screen of another size and with scenes the target already holds. Screenshots are copied as they are.
 * @returns {string}
 */
export function deviceCopyBody() {
  const stages = STAGES.map((st) => chk(`${st.title} · сцен ${st.scenes.length}`, true)).join('');
  // Two columns, so the window fits the screen: what is copied on the left, how on the right.
  const what = col(`${ff('Откуда', sel('Монитор WUXGA · 1920 × 1200', ['Монитор WUXGA · 1920 × 1200'], { label: 'Откуда' }))}
${ff('Этапы', col(stages, 1))}
${chk('Маршруты · 3', true, { desc: 'Вехи переносятся вместе со сценами и зонами, на которых стоят' })}`);
  const how = col(`${radios('Разметка на экране другого размера', [['Пересчитать под 1366 × 768', true, 'Зоны, места полей и элементы масштабируются под новый размер'], ['Оставить как есть', false, 'Координаты остаются от 1920 × 1200'], ['Очистить', false, 'Сцены копируются только со скриншотами: зоны, места полей, сочетания клавиш и другие элементы ставите заново']])}
${radios('Если в этапе уже есть сцены', [['Добавить к имеющимся', true], ['Заменить', false]], { dis: true, hint: 'У «Ноутбук» сцен пока нет' })}`);
  return col(`<div class="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-4">${what}${how}</div>
${txt('Сцены копируются целиком: скриншоты, зоны, места полей, элементы, реакции. Скриншоты остаются 1920 × 1200 — пока их не заменят на 1366 × 768, каждая такая сцена даёт предупреждение проверки', 'caption tone-muted')}`);
}

void grow;
/**
 * Body of «Своё устройство» (card 9.11): a desktop device with a screen not in the presets. The screen is in CSS
 * pixels, the screenshots are the screen times the DPR; the type is fixed until step Р5.
 * @returns {string}
 */
export function customDeviceBody() {
  return col(`${ff('Название', inp('Монитор 2560 × 1080', { label: 'Название' }))}
${ff('Тип', txt('Компьютер: мышь и клавиатура', 'body-s'))}
<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr))">${ff('Ширина экрана, CSS px', inp('2560', { label: 'Ширина экрана' }))}${ff('Высота экрана, CSS px', inp('1080', { label: 'Высота экрана' }))}</div>
${ff('DPR', sel('1', ['1', '1,25', '1,5', '2'], { label: 'DPR' }), { desc: 'Сколько пикселей скриншота приходится на пиксель экрана' })}
${ff('Размер скриншотов, px', txt('2560 × 1080', 'body-m'))}
${txt('Экран — целое от 320 до 7680 по каждой стороне. Своё устройство нельзя добавить дважды с тем же экраном и DPR', 'caption tone-muted')}`);
}
