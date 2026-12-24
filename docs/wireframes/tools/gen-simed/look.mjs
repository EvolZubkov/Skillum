/**
 * @module gen-simed/look
 * @description «Вид информационной системы» of the scenario editor (decisions 48-49, v2-design.md 1.6): the look of everything inside
 * the frame that imitates the information system — field text, field frame and background, caret, selection and the
 * player's focus frame — and the fonts carried by the scenario. Builds the inspector sections of the scenario root,
 * the colour rows with a pipette, the open font list and the canvas overlay that shows fields drawn in that look.
 */
import { ic, ibtn, sel, inp, ff, col, row, grow, txt, box, esc, IMG, acc, accItem } from './lib.mjs';
import { phead } from './shell.mjs';
import { uploadReport } from './gallery.mjs';

/** Two fields side by side, DS form group that can shrink. */
const two = (a, b) => `<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr));--ou-select-min-width:0">${a}${b}</div>`;

/** Fonts of the scenario: family, faces with their files, size and use. */
export const FONTS = [
  { family: 'Golos Text', face: 'обычный', file: 'golos-text-regular.woff2', kb: 74, used: 'текст полей' },
  { family: 'Golos Text', face: 'полужирный', file: 'golos-text-semibold.woff2', kb: 76, used: '' },
];
/** «Системные» of every font list: the Windows base set (decision 54); any other name is typed into the search. */
export const SYSTEM_FONTS = ['Arial', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel', 'Courier New', 'Georgia',
  'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana'];

/** The look of the example IS (the form screenshot): what the scenario root holds. */
export const LOOK = {
  font: 'Golos Text', fallback: 'Arial', size: '24', color: '#111827', pad: '20',
  // «Цвет текста в пустом поле» (track «Поле поверх скриншота», 2026-12-23): the text of an empty field.
  phColor: '#9CA3AF',
  border: '#B8BDC6', bg: '#FFFFFF', borderFocus: '#7C3AED', bgFocus: '#FFFFFF', width: '2',
  caret: '#111827', selBg: '#EDE9FE', selFg: '#4C1D95', ring: '#7C3AED', ringW: '3', ringGap: '2',
  // Shadow of elements with «Тень» (decision 109): one for the scenario, as windows of one system cast alike.
  shadow: '#000000', shadowAlpha: '25', shadowX: '0', shadowY: '8', shadowBlur: '24',
};

/**
 * Colour row: DS colour trigger and the pipette that takes the colour from the scene.
 * @param {string} label
 * @param {string} value hex colour
 * @param {{picking?: boolean, inherited?: boolean, reset?: boolean, go?: string}} [o] picking — the pipette of this row
 *   is on; inherited — the value comes from the scenario; reset — an own value with «Вернуть как в сценарии»
 * @returns {string}
 */
export function colorRow(label, value, o = {}) {
  // The colour is the IS look, data of the scenario rather than a design value: `data-wf-demo` lets it be a raw hex.
  const trigger = `<button class="ou-color-trigger" type="button" aria-label="${esc(label)}" data-wf-demo><span class="ou-color-trigger__swatch" style="--swatch: ${value};"></span><span class="ou-color-trigger__value${o.inherited ? ' ou-text--tone-muted' : ''}">${value}</span></button>`;
  return ff(label, row(`${trigger}${ibtn('pipette', 'Взять цвет со сцены', { active: o.picking, go: o.go })}${o.reset ? ibtn('rotate-ccw', 'Вернуть как в сценарии') : ''}`));
}

/**
 * Bold/italic and alignment toggles of the field text.
 * @returns {string}
 */
export function textToggles() {
  const toggles = `<div class="ou-iconbtn-group">${ibtn('bold', 'Полужирный (Ctrl+B)', { s: 'm' })}${ibtn('italic', 'Курсив (Ctrl+I)', { s: 'm' })}</div>`;
  const align = `<div class="ou-iconbtn-group">${ibtn('text-align-start', 'По левому краю', { s: 'm', active: true })}${ibtn('text-align-center', 'По центру', { s: 'm' })}${ibtn('text-align-end', 'По правому краю', { s: 'm' })}</div>`;
  return ff('Начертание и выравнивание', row(`${toggles}${align}`, 'ou-stack--gap-2'));
}

/**
 * Inspector of the «Вид информационной системы» node: field text, frame and background, selection, the player's focus frame, fonts.
 * @param {{open?: string, picking?: string, rejected?: boolean, fontEdit?: number, fontFamily?: string, ph?: boolean}} [o] open:
 *   'look' — the look sections, 'fonts' — only «Шрифты»; picking: label of the colour row whose pipette is on; rejected:
 *   «Шрифты» show the report of an upload with refused files; fontEdit, fontFamily — a font row open for correction (see
 *   fontsBody); ph — the track «Поле поверх скриншота»: «Цвет текста в пустом поле» under the text colour
 * @returns {string}
 */
export function lookPanel(o = {}) {
  const look = (o.open ?? 'look') === 'look';
  const c = (label, value) => colorRow(label, value, { picking: o.picking === label, go: o.picking === label ? 'look' : 'look-pick' });
  const text = col(`${two(ff('Шрифт', sel(LOOK.font, ['Как в плеере', ...FONTS.map((f) => f.family), ...SYSTEM_FONTS], { label: 'Шрифт' })), ff('Размер, px', inp(LOOK.size, { label: 'Размер', ph: 'по высоте поля' })))}
${ff('Запасной шрифт', sel(LOOK.fallback, SYSTEM_FONTS, { label: 'Запасной шрифт' }).replace('ou-field--s', 'ou-field--s ou-field--full'))}
${textToggles()}
${two(c('Цвет текста', LOOK.color), ff('Отступ слева, px', inp(LOOK.pad, { label: 'Отступ слева' })))}
${o.ph ? c('Цвет текста в пустом поле', LOOK.phColor) : ''}`, 4);
  const frame = col(`${two(c('Рамка', LOOK.border), c('Фон', LOOK.bg))}
${two(c('Рамка в фокусе', LOOK.borderFocus), c('Фон в фокусе', LOOK.bgFocus))}
${two(ff('Толщина рамки, px', inp(LOOK.width, { label: 'Толщина рамки' })), c('Курсор ввода', LOOK.caret))}`, 4);
  const selection = col(two(c('Заливка', LOOK.selBg), c('Текст', LOOK.selFg)), 4);
  const ring = col(`${c('Цвет', LOOK.ring)}
${two(ff('Толщина, px', inp(LOOK.ringW, { label: 'Толщина рамки фокуса' })), ff('Отступ от зоны, px', inp(LOOK.ringGap, { label: 'Отступ рамки фокуса от зоны' })))}`, 4);
  const shadow = col(`${two(c('Цвет', LOOK.shadow), ff('Непрозрачность, %', inp(LOOK.shadowAlpha, { label: 'Непрозрачность тени' })))}
${two(ff('Смещение по X, px', inp(LOOK.shadowX, { label: 'Смещение тени по X' })), ff('Смещение по Y, px', inp(LOOK.shadowY, { label: 'Смещение тени по Y' })))}
${ff('Размытие, px', inp(LOOK.shadowBlur, { label: 'Размытие тени' }), { desc: 'Тень отбрасывают элементы с включённой «Тенью» — окна и меню поверх скриншота' })}`, 4);
  const back = look ? undefined : 'look';
  return `${phead('Сценарий', 'Вид информационной системы')}
${acc(`${accItem('Текст поля', text, { open: look, go: back })}${accItem('Рамка и фон поля', frame, { open: look, go: back })}${accItem('Выделение строки и пункта меню', selection, { open: look, go: back })}${accItem('Рамка фокуса плеера', ring, { open: look, go: back })}${accItem('Тень элементов', shadow, { open: look, go: back })}${accItem('Шрифты', fontsBody({ rejected: o.rejected, edit: o.fontEdit, family: o.fontFamily }), { open: !look, sub: '1 семейство · 2 начертания', go: look ? 'look-fonts' : undefined })}`)}`;
}

/**
 * Body of the «Шрифты» section: the report of the last upload, files of the scenario's fonts, the uploader.
 * @param {{rejected?: boolean, edit?: number, family?: string}} [o] rejected — the report of an upload that refused two
 *   files; edit — index of the row whose family and face are open for correction (decision Э4-23), family — the family
 *   that row carries, as the file name gave it
 * @returns {string}
 */
export function fontsBody(o = {}) {
  const item = (f0, i) => {
    const editing = o.edit === i;
    const f = editing && o.family ? { ...f0, family: o.family } : f0;
    const meta = f.used
      ? `WOFF2 · ${f.kb} КБ · ${f.used}`
      : `WOFF2 · ${f.kb} КБ · <span class="ou-text ou-text--tone-warning">не используется</span>`;
    return `<div class="ou-file"><div class="ou-file__thumb ou-file__thumb--default">${ic('type', 16)}</div><div class="ou-file__main"><div class="ou-file__name" title="${f.file}">${f.family} — ${f.face}</div><div class="ou-file__meta"><span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${meta}</span></div></div><div class="ou-file__actions"><button type="button" class="ou-file__btn"${editing ? ' aria-pressed="true" style="background:var(--ou-bg-hover);color:var(--ou-fg-default)"' : ''} aria-label="Семейство и начертание" title="Семейство и начертание">${ic('pencil', 14)}</button><button type="button" class="ou-file__btn" aria-label="Заменить файл">${ic('refresh-cw', 14)}</button><button type="button" class="ou-file__btn ou-file__btn--danger" aria-label="Удалить шрифт">${ic('trash-2', 14)}</button></div></div>${editing ? `<div class="ou-stack ou-stack--gap-2">${two(ff('Семейство', inp(f.family, { label: 'Семейство' })), ff('Начертание', sel(f.face, ['обычный', 'курсив', 'полужирный', 'полужирный курсив'], { label: 'Начертание' }).replace('ou-field--s', 'ou-field--s ou-field--full')))}</div>` : ''}`;
  };
  // Refused files live only in the upload report, as in the gallery (decision 50): they are not fonts of the scenario.
  const rejected = o.rejected
    ? uploadReport({
      done: 2,
      uploads: [
        { name: 'golos-text-regular.woff2', kb: '74 КБ' }, { name: 'golos-text-semibold.woff2', kb: '76 КБ' },
        { name: 'golos-ui.eot', kb: '48 КБ', err: 'Формат EOT не поддерживается' },
        { name: 'PT-Astra-Sans-Full.ttf', kb: '1,8 МБ', err: 'Больше 1 МБ на файл' },
      ],
    })
    : '';
  const uploader = `<div class="ou-uploader" role="button" tabindex="0" aria-label="Загрузить шрифты"><span class="ou-uploader__icon">${ic('upload', 20)}</span><span class="ou-uploader__title">Перетащите файлы шрифтов или выберите</span><span class="ou-uploader__sub">WOFF2, WOFF, TTF, OTF · до 1 МБ файл · занято 150 КБ из 4 МБ</span></div>`;
  return col(`${rejected}<div class="ou-stack ou-stack--gap-2">${FONTS.map((f, i) => `<div class="ou-stack ou-stack--gap-2">${item(f, i)}</div>`).join('')}</div>
<div class="ou-formfield">${uploader}<div class="ou-formfield__desc">Встраивайте шрифт, только если его лицензия разрешает передавать его участникам</div></div>`, 4);
}

/**
 * Open font list of a DS select with search: «как в сценарии» (or «как в плеере» at the scenario root), the
 * scenario's fonts, then the Windows base set. A name found nowhere is offered as is (decision 54): the empty result
 * of the search carries «Использовать «…»».
 * @param {string} current selected option
 * @param {{field?: boolean, query?: string}} [o] field — the list of a field placement; query — text typed into search
 * @returns {string}
 */
export function fontMenu(current, o = {}) {
  const search = `<div class="ou-select__search"><svg class="ou-select__search-ico" width="16" height="16" aria-hidden="true"><use href="#i-search"/></svg><input type="text" class="ou-select__search-input" value="${esc(o.query ?? '')}" placeholder="Поиск…" aria-label="Поиск…" role="combobox" aria-expanded="true" /></div>`;
  ic('search');
  if (o.query) {
    return `<div class="ou-select__menu">${search}<div class="ou-select__empty" aria-live="polite"><div class="ou-stack ou-stack--gap-2 ou-stack--ai-center">${txt('Такого шрифта нет в списке', 'body-s tone-muted')}<button type="button" class="ou-btn ou-btn--ghost ou-btn--s"><span>Использовать «${esc(o.query)}»</span></button></div></div></div>`;
  }
  const opt = (label, extra = '') => `<li role="option" aria-selected="${label === current}" class="ou-select__opt${label === current ? ' is-selected' : ''}">${label}${extra}</li>`;
  const first = o.field ? opt('Как в сценарии', ` <span class="ou-text ou-text--tone-muted">· ${LOOK.font}</span>`) : opt('Как в плеере');
  const families = [...new Set(FONTS.map((f) => f.family))];
  return `<div class="ou-select__menu">${search}<ul class="ou-select__list" role="listbox" aria-label="Шрифт">${first}
<li role="presentation" class="ou-select__optgroup">Шрифты сценария</li>${families.map((f) => opt(f)).join('')}
<li role="presentation" class="ou-select__optgroup">Системные</li>${SYSTEM_FONTS.map((f) => opt(f)).join('')}</ul></div>`;
}

/** «Текст в пустом поле» of the example fields (track «Поле поверх скриншота», 2026-12-23). */
export const PLACEHOLDER = { num: 'Номер из штампа', topic: 'Кратко: о чём документ', doctype: 'Выберите вид документа' };

/**
 * One text field drawn in the IS look on the canvas.
 * @param {number[]} f frame `[x, y, w, h]`
 * @param {string} text the value, or the text of the empty field when `empty`
 * @param {{focus?: boolean, empty?: boolean, border?: string, width?: string}} [o] focus — with the caret; empty — the
 *   value is empty and the field shows its «Текст в пустом поле»; border, width — an own frame of the place
 * @returns {string}
 */
export function lookField([x, y, w, h], text, o = {}) {
  const border = o.border ?? (o.focus ? LOOK.borderFocus : LOOK.border);
  return `<div class="tb-simed-lookfield${o.focus ? ' is-focus' : ''}" data-wf-demo style="${box(x, y, w, h)};--look-font:'${LOOK.font}';--look-fallback:'${LOOK.fallback}';--look-size:${LOOK.size};--look-color:${o.empty ? LOOK.phColor : LOOK.color};--look-pad:${LOOK.pad};--look-border:${border};--look-bg:${o.focus ? LOOK.bgFocus : LOOK.bg};--look-width:${o.width ?? LOOK.width};--look-caret:${LOOK.caret}">${o.focus ? '<span class="tb-simed-lookfield__caret"></span>' : ''}<span class="tb-simed-lookfield__text">${text}</span></div>`;
}

/**
 * Canvas overlay: the form's text fields drawn in the IS look — «рег. номер» focused with the caret, «тема» filled.
 * @param {{empty?: boolean}} [o] empty — «тема» is empty and shows its «Текст в пустом поле»
 * @returns {string}
 */
export function lookOverlay(o = {}) {
  // The caret stands after the text: the old markup put it last, and it keeps that order for a field with a value.
  const f = (x, y, w, h, text, focus) => `<div class="tb-simed-lookfield${focus ? ' is-focus' : ''}" data-wf-demo style="${box(x, y, w, h)};--look-font:'${LOOK.font}';--look-fallback:'${LOOK.fallback}';--look-size:${LOOK.size};--look-color:${LOOK.color};--look-pad:${LOOK.pad};--look-border:${focus ? LOOK.borderFocus : LOOK.border};--look-bg:${focus ? LOOK.bgFocus : LOOK.bg};--look-width:${LOOK.width};--look-caret:${LOOK.caret}"><span class="tb-simed-lookfield__text">${text}</span>${focus ? '<span class="tb-simed-lookfield__caret"></span>' : ''}</div>`;
  return f(422, 348, 480, 72, 'ВХ-1183', true) + (o.empty ? lookField([422, 564, 1056, 72], PLACEHOLDER.topic, { empty: true }) : f(422, 564, 1056, 72, 'Запрос коммерческого предложения', false));
}

/**
 * Canvas overlay of the pipette: a crosshair at the picked pixel and a loupe with the magnified screenshot under it.
 * @param {string} media screenshot id
 * @param {number} x picked pixel, scene coordinates
 * @param {number} y
 * @param {string} hex colour under the crosshair
 * @returns {string}
 */
export function pipetteOverlay(media, x, y, hex) {
  const Z = 8;
  return `<div class="tb-simed-pickpoint" style="${box(x - 1, y - 1, 2, 2)}" aria-hidden="true"></div>
<div class="tb-simed-loupe" style="${box(x + 24, y + 24, 240, 240)};background-image:url('${IMG(media)}');background-size:${1920 * Z / 2.4}% auto;background-position:${((x * Z - 120) / (1920 * Z - 240)) * 100}% ${((y * Z - 120) / (1200 * Z - 240)) * 100}%" aria-hidden="true"><span class="tb-simed-loupe__cross"></span></div>
<span class="tb-simed-loupe__hex" style="left:${((x + 24) / 1920) * 100}%;top:${((y + 272) / 1200) * 100}%">${tagHex(hex)}</span>`;
}

/**
 * Colour chip under the loupe.
 * @param {string} hex
 * @returns {string}
 */
const tagHex = (hex) => `<span class="ou-tag ou-tag--neutral ou-tag--s">${hex}</span>`;

void grow;
void txt;
