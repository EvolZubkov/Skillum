/**
 * @module gen-simed/lib
 * @description Shared data and markup helpers for the scenario-editor wireframe generator.
 * Reads the reference scenario and lucide icon data from the repository, exposes DS markup
 * helpers (buttons, fields, tree rows, canvas with zones) used by the state builders.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Repository root, passed as the first CLI argument. */
export const ROOT = process.argv[2];

/**
 * The illustration data of the sketch: the reference scenario as the accepted states were drawn from it (version 2,
 * owner 2026-12-12). It is the sketch's own data, not the contract: the contract example of version 3 lives in
 * `docs/specs/sim-scenario/example/scenario.json` and models the same screens by menus and hidden elements, so drawing
 * from it would change accepted states. Images are shared with the contract example.
 */
export const SC = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/wireframes/tools/gen-simed/example-illustration.json'), 'utf8'));
// Roles of zones and key bindings are gone (decision 71): the example file may still carry them, the sketch ignores them.
for (const v of SC.variants) for (const sc of v.scenes) for (const a of [...(sc.zones ?? []), ...(sc.keys ?? [])]) delete a.role;
/** Desktop variant. */
export const V = SC.variants[0];
/** Scenes by id. */
export const S = Object.fromEntries(V.scenes.map((s) => [s.id, s]));

// Illustrative (owner, 2026-10-18, variant «Б»): fields of the kinds «Выбор» and «Флажок» on the document card.
// The example has neither, so the sketch adds them and draws the matching piece of the form over the screenshot.
SC.fields.push(
  { id: 'delivery', title: 'Способ доставки', kind: 'choice', fill: 'keyboard', initial: 'post', correct: 'email',
    options: [{ label: 'Почта', value: 'post' }, { label: 'Электронно', value: 'email' }, { label: 'Курьер', value: 'courier' }] },
  // No right value (decision 99): nothing reads it — the field is not in the goal and has no milestones or branches.
  { id: 'urgent', title: 'Срочный', kind: 'check', fill: 'keyboard', initial: 'нет', correct: null },
  { id: 'doctype', title: 'Вид документа', kind: 'choice', fill: 'keyboard', initial: 'letter', correct: 'request',
    options: [{ label: 'Письмо', value: 'letter' }, { label: 'Запрос', value: 'request' }, { label: 'Договор', value: 'contract' }] },
);
S.form.fields.push(
  { field: 'delivery', editable: true, x: 422, y: 800, w: 28, h: 124,
    // A click lands on the circle and on the option's label (hit), the mark is drawn in the circle only (x, y, w, h).
    options: [{ value: 'post', x: 422, y: 800, w: 28, h: 28, hit: [416, 794, 200, 40] }, { value: 'email', x: 422, y: 848, w: 28, h: 28, hit: [416, 842, 240, 40] }, { value: 'courier', x: 422, y: 896, w: 28, h: 28, hit: [416, 890, 210, 40] }] },
  { field: 'urgent', editable: true, x: 422, y: 960, w: 28, h: 28, hit: [160, 954, 296, 40] },
  // «Список»: the closed frame shows the chosen variant; the open list is an image at `list`; a row is an option's hit.
  { field: 'doctype', editable: true, view: 'list', x: 422, y: 1010, w: 448, h: 36, list: [422, 1046, 448, 114],
    options: [{ value: 'letter', hit: [424, 1048, 444, 36] }, { value: 'request', hit: [424, 1084, 444, 36] }, { value: 'contract', hit: [424, 1120, 444, 36] }] },
);
// Ends are reactions (owner, 2026-10-18): «Завершить прогон» — the goal checks judge the outcome; «Провал» — at once.
for (const sc of Object.values(S)) {
  if (!sc.end) continue;
  const e = sc.end.outcome === 'fail' ? { fail: true, error: 'Удалил документ', message: sc.end.message } : { finish: true };
  sc.onEnter = [e, ...(sc.onEnter ?? [])];
  delete sc.end;
}
{
  // «Отмена» with typed data fails the run at once: what was entered is lost; an empty card just goes back.
  const fc = S.form.zones.find((z) => z.id === 'form-cancel');
  // With an empty card nothing is lost: the way back is an extra step, not an error; the fail is the other branch.
  delete fc.error;
  fc.reaction = { branches: [{ when: { filled: ['num', 'topic'] }, effects: [{ fail: true, error: 'Отменил заполненную карточку', message: 'Введённые данные потеряны' }] }], otherwise: fc.effects };
}
// Operations (decision 86): common to every device, as fields are; a device marks one by a reaction in a branch of an event
// of its own scene. «Зарегистрировать документ» is marked by «ОК» of the confirmation and checked by the goal;
// «Отправить на согласование» is declared and used nowhere — allowed, neither an error nor a warning.
/** Operations of the scenario. */
export const OPERATIONS = [
  { id: 'register', title: 'Зарегистрировать документ' },
  { id: 'approve', title: 'Отправить на согласование' },
];
/** Operation titles by id. */
export const OT = Object.fromEntries(OPERATIONS.map((x) => [x.id, x.title]));
{
  const ok = S['form-confirm'].zones.find((z) => z.id === 'confirm-ok');
  ok.effects = [{ operation: 'register' }, ...ok.effects];
  SC.goal.checks.push({ operation: 'register', done: true, critical: true, weight: 1 });
}
/**
 * Conditions of a goal check (decision 89): a check is always a list — `all` or `any`, or a single condition in the
 * check itself.
 * @param {object} c goal check
 * @returns {object[]}
 */
export const checkTerms = (c) => c.all ?? c.any ?? [c];
/**
 * Key of a goal check in the tree and in state ids: its title, else its first condition.
 * @param {object} c goal check
 * @returns {string}
 */
export const checkKey = (c) => {
  if (c.title) return `t:${c.title}`;
  const t = checkTerms(c)[0];
  return t.field ?? `op:${t.operation}`;
};
/**
 * Name of a goal check (decision 89): the author's title, else the first condition, «и ещё N» for the rest.
 * @param {object} c goal check
 * @returns {string}
 */
export const checkName = (c) => {
  if (c.title) return c.title;
  const terms = checkTerms(c);
  const first = terms[0].field ? FT[terms[0].field] : `${OT[terms[0].operation]}: ${terms[0].done ? 'выполнена' : 'не выполнена'}`;
  return terms.length > 1 ? `${first} и ещё ${terms.length - 1}` : first;
};
/** How a run ends on entering a scene: `finish`, `fail` or nothing. */
export const endOf = (id) => ((S[id]?.onEnter ?? []).find((e) => e.fail) ? 'fail' : (S[id]?.onEnter ?? []).find((e) => e.finish) ? 'finish' : '');
/**
 * Ends of a scene on any of its events (decision 87): every reaction «Завершить прогон» or «Провал» with its source —
 * `scene` for entering, a zone or key id otherwise — and the condition of its branch, if any.
 * @param {string} id scene id
 * @param {object[]} [extraKeys] illustrative key bindings added by one state only
 * @returns {{kind: 'finish'|'fail', source: string, error?: string, when?: object}[]}
 */
export const endsOf = (id, extraKeys = []) => {
  const sc = S[id];
  if (!sc) return [];
  const out = [];
  const scan = (effects, source, when) => (effects ?? []).forEach((e) => {
    if (e.finish) out.push({ kind: 'finish', source, when });
    if (e.fail) out.push({ kind: 'fail', source, error: e.error, when });
  });
  scan(sc.onEnter, 'scene');
  for (const a of [...(sc.zones ?? []), ...(sc.keys ?? []), ...extraKeys]) {
    if (a.reaction) {
      a.reaction.branches.forEach((b) => scan(b.effects, a.id, b.when));
      scan(a.reaction.otherwise, a.id);
    } else scan(a.effects, a.id, a.when);
  }
  return out;
};
/**
 * Declared routes of the reference (owner, 2026-10-18): a colour each — categorical DS tokens, not the role colours;
 * scenes the route passes through; milestones inside the card with order links.
 */
export const ROUTES = [
  { id: 'create', title: 'Кнопка «+ Создать»', rating: '1', color: 'var(--ou-cat-bti)', scenes: ['home', 'list', 'form', 'form-confirm', 'done'], marks: 5, fails: [{ scene: 'form', label: 'Сохранить, если «Исполнитель» пуст' }] },
  { id: 'file', title: 'Меню «Файл»', rating: '0,8', color: 'var(--ou-cat-b2o)', scenes: ['home', 'list', 'list-menu', 'form', 'form-confirm', 'done'], marks: 3 },
  { id: 'keys', title: 'Сохранение клавишами', rating: '0,9', color: 'var(--ou-cat-b2c)', scenes: ['home', 'list', 'form', 'form-confirm', 'done'], marks: 3 },
];
/** Field definitions by id. */
export const FD = Object.fromEntries(SC.fields.map((f) => [f.id, f]));
/** Media by id. */
export const MEDIA = Object.fromEntries(SC.media.map((m) => [m.id, m]));
/** Stage size. */
export const W = 1920;
export const H = 1200;

/**
 * Root-relative URL of a media image.
 * @param {string} id media id
 * @returns {string}
 */
export const IMG = (id) => `/docs/specs/sim-scenario/example/${MEDIA[id].file}`;

/** Human titles for scenes, as an author would name them. */
export const SCENE_TITLE = {
  home: 'Рабочий стол', outgoing: 'Исходящие', list: 'Входящие', 'list-menu': 'Входящие · меню «Файл»',
  'list-delete': 'Входящие · удалить?', deleted: 'Документ удалён', form: 'Карточка документа',
  'form-dir': 'Карточка · справочник', 'form-dir-sel-0': 'Справочник · строка 1', 'form-dir-sel-1': 'Справочник · строка 2',
  'form-dir-sel-2': 'Справочник · строка 3', 'form-dir-sel-3': 'Справочник · строка 4', 'form-dir-sel-4': 'Справочник · строка 5',
  'form-exec': 'Карточка · исполнители', 'form-confirm': 'Карточка · подтверждение', done: 'Документ зарегистрирован',
};

/** Human titles for zones and key bindings. */
export const ZT = {
  'home-inbox': 'Входящие', 'home-outgoing': 'Исходящие', 'home-cards': 'Карточки сводки',
  'out-inbox': 'Входящие', 'out-home': 'Рабочий стол',
  'list-create': '+ Создать', 'list-new': '+ Новый', 'list-file': 'Файл', 'list-delete': 'Удалить',
  'list-home': 'Рабочий стол', 'list-outgoing': 'Исходящие', 'list-copy-number': 'Номер ВХ-1182', 'list-table': 'Таблица',
  'menu-create': 'Создать входящий', 'menu-other': 'Другие пункты', 'list-menu-esc': 'Escape',
  'delete-yes': 'Да', 'delete-no': 'Нет', 'list-delete-esc': 'Escape',
  'form-corr': '… корреспондент', 'form-exec': 'Исполнитель', 'form-exec-arrow': '▾ исполнитель',
  'form-save-close': 'Сохранить и закрыть', 'form-save': 'Сохранить', 'form-cancel': 'Отмена', 'form-ctrl-s': 'Ctrl+S',
  'dir-search': 'Поиск', 'dir-0': 'АО «Север»', 'dir-1': 'ООО «Альфа»', 'dir-2': 'ООО «Ромашка»', 'dir-3': 'ООО «Вектор»',
  'dir-4': 'ИП Соколов', 'dir-choose': 'Выбрать', 'dir-cancel': 'Отмена', 'dir-esc': 'Escape',
  'exec-0': 'Иванов И. И.', 'exec-1': 'Петрова А. В.', 'exec-2': 'Сидоров П. П.', 'exec-3': 'Смирнова Е. Н.', 'exec-esc': 'Escape',
  'confirm-ok': 'ОК', 'confirm-cancel': 'Отмена', 'confirm-esc': 'Escape',
};

/**
 * Milestones that stand on a zone: zone id to [route id, milestone number] (illustrative). A zone is in a route only through
 * a milestone and needs none (owner, 2026-10-19): the other zones simply have no milestone.
 */
export const ZONE_ROUTES = { 'list-create': [['create', 1]], 'list-file': [['file', 1]], 'menu-create': [['file', 2]], 'form-ctrl-s': [['keys', 1]] };

/** Field titles. */
export const FT = Object.fromEntries(SC.fields.map((f) => [f.id, f.title]));

/**
 * Zone title with a fallback for the generated directory rows.
 * @param {string} id zone id
 * @returns {string}
 */
export function zt(id) {
  if (ZT[id]) return ZT[id];
  const m = id.match(/^sel(\d)-(choose|pick|search|cancel|row-(\d))$/);
  if (m) {
    const names = ['АО «Север»', 'ООО «Альфа»', 'ООО «Ромашка»', 'ООО «Вектор»', 'ИП Соколов'];
    if (m[2] === 'choose') return 'Выбрать';
    if (m[2] === 'pick') return `${names[m[1]]} · двойной клик`;
    if (m[2] === 'search') return 'Поиск';
    if (m[2] === 'cancel') return 'Отмена';
    return names[m[3]];
  }
  if (/-esc$/.test(id)) return 'Escape';
  return id;
}

/** Icons actually referenced; the sprite is built from this set. */
export const USED = new Set();

/**
 * Lucide symbol for the sprite, read from the installed lucide-react package.
 * @param {string} name lucide icon name
 * @returns {string}
 */
export function iconSymbol(name) {
  const f = path.join(ROOT, 'node_modules/lucide-react/dist/esm/icons', `${name}.mjs`);
  let t = fs.readFileSync(f, 'utf8');
  const alias = t.match(/export \{ default \} from '\.\/([a-z0-9-]+)\.mjs'/);
  if (alias) t = fs.readFileSync(path.join(path.dirname(f), `${alias[1]}.mjs`), 'utf8');
  const m = t.match(/const __iconData = (\{[\s\S]*?\});/);
  if (!m) throw new Error(`icon data not found: ${name}`);
  const data = Function(`return ${m[1]}`)();
  const kids = data.node.map(([tag, attrs]) => `<${tag}${Object.entries(attrs).filter(([k]) => k !== 'key').map(([k, v]) => ` ${k}="${v}"`).join('')}/>`).join('');
  return `<symbol id="i-${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${kids}</symbol>`;
}

/**
 * Inline icon reference.
 * @param {string} n icon name
 * @param {number} [s=16] size
 * @returns {string}
 */
export function ic(n, s = 16) {
  USED.add(n);
  return `<svg width="${s}" height="${s}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
}

/**
 * Escapes text for attributes and content.
 * @param {unknown} s
 * @returns {string}
 */
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/**
 * DS button.
 * @param {string} label
 * @param {{v?: string, s?: string, icon?: string, dis?: boolean, go?: string}} [o]
 * @returns {string}
 */
export function btn(label, o = {}) {
  const { v = 'secondary', s = 'm', icon, dis, go } = o;
  return `<button type="button" class="ou-btn ou-btn--${v} ou-btn--${s}"${dis ? ' disabled' : ''}${go ? ` onclick="showState(null,'${go}')"` : ''}>${icon ? `<span class="ou-btn__ico">${ic(icon, s === 's' ? 14 : 16)}</span>` : ''}<span>${label}</span></button>`;
}

/**
 * DS icon button.
 * @param {string} icon
 * @param {string} label accessible name
 * @param {{v?: string, s?: string, active?: boolean, dis?: boolean, go?: string}} [o]
 * @returns {string}
 */
export function ibtn(icon, label, o = {}) {
  const { v = 'ghost', s = 's', active, dis, go } = o;
  return `<button type="button" class="ou-iconbtn ou-iconbtn--${v} ou-iconbtn--${s}${active ? ' is-active' : ''}" aria-label="${label}" title="${label}"${dis ? ' disabled' : ''}${go ? ` onclick="showState(null,'${go}')"` : ''}>${ic(icon, s === 's' ? 14 : 16)}</button>`;
}

/**
 * DS segmented control.
 * @param {Array<string|{label?: string, icon?: string, aria?: string, go?: string, dis?: boolean}>} items
 * @param {number} active index of the active item, -1 for none
 * @param {{s?: string, stretch?: boolean, label?: string, iconOnly?: boolean}} [o]
 * @returns {string}
 */
export function seg(items, active, o = {}) {
  const { s = 's', stretch, label = '', iconOnly } = o;
  const cls = `ou-seg${s === 'm' ? '' : ` ou-seg--${s}`}${stretch ? ' ou-seg--stretch' : ''}${iconOnly ? ' ou-seg--icon' : ''}`;
  return `<div class="${cls}" role="group" aria-label="${label}">${items.map((it, i) => {
    const x = typeof it === 'string' ? { label: it } : it;
    return `<button type="button" class="ou-seg__item${i === active ? ' is-active' : ''}" aria-pressed="${i === active}"${x.aria ? ` aria-label="${x.aria}" title="${x.aria}"` : ''}${x.dis ? ' disabled' : ''}${x.go ? ` onclick="showState(null,'${x.go}')"` : ''}>${x.icon ? ic(x.icon, 14) : ''}${x.label ?? ''}</button>`;
  }).join('')}</div>`;
}

/**
 * DS tag.
 * @param {string} text
 * @param {string} [tone]
 * @returns {string}
 */
export const tag = (text, tone = 'neutral') => `<span class="ou-tag ou-tag--${tone} ou-tag--s">${text}</span>`;

/**
 * DS select (closed trigger).
 * @param {string} value
 * @param {string[]} [opts]
 * @param {{s?: string, label?: string, dis?: boolean}} [o]
 * @returns {string}
 */
export function sel(value, opts = [], o = {}) {
  const { s = 's', label = '', dis } = o;
  USED.add('chevron-down');
  const options = opts.length ? ` data-ou-options="${esc(opts.join('|'))}"` : '';
  return `<div class="ou-select ou-field--${s}"${options}><button type="button" class="ou-select__trigger" aria-label="${label}"${dis ? ' disabled' : ''}><span class="ou-select__value">${value}</span><svg class="ou-select__chev" width="14" height="14"><use href="#i-chevron-down"/></svg></button></div>`;
}

/**
 * DS text input.
 * @param {string} value
 * @param {{s?: string, label?: string, affix?: string, ph?: string, w?: string, dis?: boolean, mono?: boolean, err?: boolean}} [o]
 * @returns {string}
 */
export function inp(value, o = {}) {
  const { s = 's', label = '', affix, ph, w, dis, err } = o;
  return `<div class="ou-field ou-field--${s}${err ? ' ou-field--error' : ''}"${w ? ` style="width:${w}"` : ''}><div class="ou-field__box">${affix ? `<span class="ou-field__affix">${affix}</span>` : ''}<input class="ou-field__input" type="text" value="${esc(value)}"${ph ? ` placeholder="${esc(ph)}"` : ''} aria-label="${esc(label)}"${dis ? ' disabled' : ''} /></div></div>`;
}

/**
 * DS textarea.
 * @param {string} value
 * @param {{label?: string, rows?: number}} [o]
 * @returns {string}
 */
export function area(value, o = {}) {
  const { label = '', rows = 2 } = o;
  return `<div class="ou-textarea ou-textarea--s ou-textarea--full"><div class="ou-textarea__box"><textarea class="ou-textarea__input" rows="${rows}" aria-label="${esc(label)}">${esc(value)}</textarea></div></div>`;
}

/**
 * DS form field: label over control.
 * @param {string} label
 * @param {string} control
 * @param {{desc?: string, msg?: string, msgTone?: string}} [o]
 * @returns {string}
 */
export function ff(label, control, o = {}) {
  const { desc, msg, msgTone = 'error' } = o;
  return `<div class="ou-formfield"><span class="ou-formfield__lbl">${label}</span>${control}${desc ? `<div class="ou-formfield__desc">${desc}</div>` : ''}${msg ? `<div class="ou-formfield__msg ou-formfield__msg--${msgTone}">${msg}</div>` : ''}</div>`;
}

/**
 * DS switch with a label.
 * @param {string} label
 * @param {boolean} on
 * @param {{dis?: boolean, desc?: string}} [o]
 * @returns {string}
 */
export function sw(label, on, o = {}) {
  const { dis, desc } = o;
  return `<label class="ou-switch-field"><span class="ou-switch ou-switch--s${on ? ' is-on' : ''}${dis ? ' is-disabled' : ''}"><input class="ou-switch__input" type="checkbox"${on ? ' checked' : ''}${dis ? ' disabled' : ''} /><span class="ou-switch__track"><span class="ou-switch__thumb"></span></span></span><span class="ou-switch-field__text"><span class="ou-switch-field__label">${label}</span>${desc ? `<span class="ou-switch-field__desc">${desc}</span>` : ''}</span></label>`;
}

/**
 * DS checkbox with a label (`ou-check`, as Checkbox.tsx renders it).
 * @param {string} label
 * @param {boolean} on
 * @param {{dis?: boolean, desc?: string}} [o]
 * @returns {string}
 */
export function chk(label, on, o = {}) {
  const { dis, desc } = o;
  return `<label class="ou-check${dis ? ' is-disabled' : ''}"><input class="ou-check__input" type="checkbox"${on ? ' checked' : ''}${dis ? ' disabled' : ''} /><span class="ou-check__box"><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6.2l2 2 4-5" /></svg></span><span class="ou-check__text"><span class="ou-check__lbl">${label}</span>${desc ? `<span class="ou-check__desc">${desc}</span>` : ''}</span></label>`;
}

/**
 * DS radio group (`ou-radio-group`, as Radio.tsx renders it).
 * @param {string} legend
 * @param {Array<[string, boolean, string?]>} items label, checked, description
 * @param {{dis?: boolean, hint?: string}} [o]
 * @returns {string}
 */
export function radios(legend, items, o = {}) {
  const opts = items.map(([label, on, desc]) => `<label class="ou-radio-field${o.dis ? ' is-disabled' : ''}"><span class="ou-radio ou-radio--m${on ? ' is-on' : ''}"><input class="ou-radio__input" type="radio"${on ? ' checked' : ''}${o.dis ? ' disabled' : ''} /><span class="ou-radio__ring"><span class="ou-radio__dot"></span></span></span><span class="ou-radio-field__text"><span class="ou-radio-field__label">${label}</span>${desc ? `<span class="ou-radio-field__desc">${desc}</span>` : ''}</span></label>`).join('');
  return `<fieldset class="ou-radio-group ou-radio-group--vertical"><legend class="ou-radio-group__legend">${legend}</legend>${o.hint ? `<p class="ou-radio-group__hint">${o.hint}</p>` : ''}<div class="ou-radio-group__items">${opts}</div></fieldset>`;
}

/**
 * Bare switch (for table cells).
 * @param {boolean} on
 * @param {string} label
 * @returns {string}
 */
export const swBare = (on, label) => `<span class="ou-switch ou-switch--s${on ? ' is-on' : ''}"><input class="ou-switch__input" type="checkbox"${on ? ' checked' : ''} aria-label="${label}" /><span class="ou-switch__track"><span class="ou-switch__thumb"></span></span></span>`;

/**
 * Row of four coordinate fields.
 * @param {number[]} v x, y, w, h
 * @returns {string}
 */
export const xywh = (v) => `<div class="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">${["X", "Y", "Ш", "В"].map((a, i) => inp(String(v[i]), { affix: a, label: a })).join('')}</div>`;

/**
 * Horizontal stack.
 * @param {string} inner
 * @param {string} [extra] extra classes
 * @returns {string}
 */
export const row = (inner, extra = '') => `<div class="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1${inner.includes('ou-grow') ? ' ou-stack--full' : ''} ${extra}">${inner}</div>`;

/**
 * Vertical stack.
 * @param {string} inner
 * @param {number} [gap=4]
 * @returns {string}
 */
export const col = (inner, gap = 4) => (gap === 4 ? `<div class="ou-formgroup ou-formgroup--one" style="grid-template-columns:minmax(0,1fr)">${inner}</div>` : `<div class="ou-stack ou-stack--gap-${gap}">${inner}</div>`);

/** Flexible spacer. */
export const grow = '<span class="ou-grow"></span>';

/**
 * Text span.
 * @param {string} t
 * @param {string} [cls] ou-text modifiers without prefix, e.g. 'body-s tone-muted'
 * @returns {string}
 */
export const txt = (t, cls = 'body-s') => `<span class="ou-text ${cls.split(' ').map((c) => `ou-text--${c}`).join(' ')}">${t}</span>`;

/**
 * Accordion section.
 * @param {string} title
 * @param {string} body
 * @param {{open?: boolean, sub?: string, go?: string}} [o] go: wireframe state a click on the header leads to
 * @returns {string}
 */
export function accItem(title, body, o = {}) {
  const { open = true, sub, go } = o;
  USED.add('chevron-down');
  return `<div class="ou-acc__item${open ? ' is-open' : ''}"><button type="button" class="ou-acc__trigger" aria-expanded="${open}"${go ? ` onclick="showState(null,'${go}')"` : ''}><span class="ou-acc__trigger-text"><span class="ou-acc__title">${title}</span>${sub ? `<span class="ou-acc__subtitle">${sub}</span>` : ''}</span><svg class="ou-acc__chev" width="16" height="16" aria-hidden="true"><use href="#i-chevron-down"/></svg></button><div class="ou-acc__body">${body}</div></div>`;
}

/**
 * Accordion wrapper.
 * @param {string} items
 * @returns {string}
 */
export const acc = (items) => `<div class="ou-acc ou-acc--plain">${items}</div>`;

/**
 * DS grid table.
 * @param {Array<string|{t: string, c?: boolean}>} heads
 * @param {string[][]} rows
 * @param {{center?: number[]}} [o] centered column indexes
 * @returns {string}
 */
export function grid(heads, rows, o = {}) {
  const center = new Set(o.center ?? []);
  const th = heads.map((h, i) => `<th${center.has(i) ? ' class="wf-c"' : ''}><div class="ou-grid__th${center.has(i) ? ' ou-grid__th--center' : ''}">${h}</div></th>`).join('');
  const tr = rows.map((r) => `<tr>${r.map((c, i) => `<td${center.has(i) ? ' class="wf-c"' : ''}>${c}</td>`).join('')}</tr>`).join('');
  const cols = o.cols ? `<colgroup>${o.cols.map((w) => (w ? `<col style="width:${w}" />` : '<col />')).join('')}</colgroup>` : '';
  return `<div class="ou-grid"><div class="ou-grid__scroll"><table class="ou-grid__table">${cols}<thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div></div>`;
}

/**
 * DS outlined card with header and body.
 * @param {string} head header markup
 * @param {string} body body markup
 * @param {{tag?: string, attrs?: string}} [o] root tag and extra attributes
 * @returns {string}
 */
export function card(head, body, o = {}) {
  const t = o.tag ?? 'div';
  return `<${t} class="ou-card ou-card--outlined ou-card--sm"${o.attrs ?? ''}><div class="ou-card__header">${head}</div><div class="ou-card__body">${body}</div></${t}>`;
}

/**
 * DS KPI tile.
 * @param {string} head
 * @param {string} value
 * @returns {string}
 */
export const kpi = (head, value) => `<div class="ou-kpi"><div class="ou-kpi__head">${head}</div><div class="ou-kpi__value">${value}</div></div>`;

/**
 * Percent of the stage size.
 * @param {number} v
 * @param {number} t
 * @returns {string}
 */
const pct = (v, t) => `${+(v / t * 100).toFixed(3)}%`;

/**
 * Inline box style in stage percents.
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @returns {string}
 */
export const box = (x, y, w, h) => `left:${pct(x, W)};top:${pct(y, H)};width:${pct(w, W)};height:${pct(h, H)}`;

/** Eight resize handles of a selected box. */
export const HANDLES = [[0, 0], [50, 0], [100, 0], [0, 50], [100, 50], [0, 100], [50, 100], [100, 100]]
  .map(([l, t]) => `<span class="tb-simed-handle" style="left:${l}%;top:${t}%"></span>`).join('');

/**
 * Scene canvas with elements, zones, fields and overlays.
 * @param {string} sceneId
 * @param {object} [o]
 * @param {string} [o.selZone] selected zone id
 * @param {string} [o.selEl] selected element id
 * @param {string} [o.selField] selected field id
 * @param {boolean} [o.zones=true] show zones
 * @param {boolean} [o.fields=false] show field frames
 * @param {boolean} [o.showHidden=false] show hidden elements dimmed
 * @param {Record<string, {n: string, kind?: string}>} [o.nums] badges on zones/fields
 * @param {Set<string>} [o.faded] zone ids drawn faded
 * @param {string} [o.errZone] zone drawn as an error
 * @param {Set<string>} [o.selSet] zones drawn selected without a tag and handles: a selection of several objects
 * @param {boolean} [o.free] research: zones without role
 * @param {string} [o.extra] extra overlay markup
 * @param {Array<object>} [o.zoneList] override zone list
 * @param {Array<object>} [o.elList] override element list
 * @param {Array<object>} [o.fieldList] override field placement list
 * @param {number} [o.selOption] index of the current option of the selected field
 * @param {{text: string, keep: number}} [o.listLook] the selected list drawn closed: «Текст в пустом поле» and the
 *   width of «Кнопка справа», px of the scene
 * @returns {string}
 */
export function canvas(sceneId, o = {}) {
  const sc = S[sceneId];
  const { zones = true, fields = false, showHidden = false, nums = {}, faded = new Set(), free } = o;
  const elList = o.elList ?? sc.elements;
  // As the player (shared/sim/diff.ts, fieldStacking): a field belongs to the SMALLEST element that holds it and is
  // drawn right after it, so an element drawn later — a dialog — covers the field instead of showing it through.
  const hostOf = (p) => {
    let host = -1;
    let area = Infinity;
    elList.forEach((e, i) => {
      const m = MEDIA[e.media];
      const w = e.w ?? m.w;
      const h = e.h ?? m.h;
      if (e.x <= p.x && e.y <= p.y && e.x + w >= p.x + p.w && e.y + h >= p.y + p.h && w * h < area) { host = i; area = w * h; }
    });
    return host;
  };
  const fieldFrame = (p) => {
    const isSel = p.field === o.selField;
    const n = nums[`field:${p.field}`];
    const badge = n ? `<span class="tb-simed-num${n.kind ? ` tb-simed-num--${n.kind}` : ''}">${n.n}</span>` : '';
    const def = FD[p.field] ?? {};
    // «Список»: the closed frame with the chosen variant's text; selected, the open list image with its rows — the
    // chosen row highlighted, the current one with handles to fit it to the image.
    if (p.view === 'list') {
      const labelOf = (v) => def.options.find((x) => x.value === v).label;
      // The selected row is the one the closed frame shows (the initial value): the tag and the frame tell the same text.
      const selIdx = o.selOption ?? p.options.findIndex((x) => x.value === def.initial);
      // The track «Поле поверх скриншота» (2026-12-23): `listLook` draws the closed frame alone, with «Текст в пустом
      // поле» muted over the fill and the band «Кнопка справа» left to the screenshot, hatched so the band reads.
      const lk = isSel ? o.listLook : null;
      const keepPct = lk ? (lk.keep / p.w) * 100 : 0;
      const value = lk
        ? `<span class="tb-simed-field__value tb-simed-field__value--ph" style="width:${100 - keepPct}%">${esc(lk.text)}</span><span class="tb-simed-field__keep" style="width:${keepPct}%" aria-hidden="true"></span>`
        : `<span class="tb-simed-field__value">${labelOf(def.initial)}</span>`;
      const tagText = lk ? `${FT[p.field]}: пусто` : `${FT[p.field]}: ${labelOf(p.options[selIdx].value)}`;
      const closed = `<div class="tb-simed-field tb-simed-field--list${isSel ? ' is-selected' : ''}" style="${box(p.x, p.y, p.w, p.h)}" title="${esc(FT[p.field])}">${badge}${value}${isSel ? `<span class="tb-simed-zone__tag">${tag(tagText, 'success')}</span>${lk ? HANDLES : ''}` : ''}</div>`;
      if (!isSel || lk) return closed;
      const cur = selIdx;
      const img = `<div class="tb-simed-listimg" style="${box(...p.list)}" aria-hidden="true">${p.options.map((op) => `<span>${labelOf(op.value)}</span>`).join('')}</div>`;
      const rows = p.options.map((op, i) => `<div class="tb-simed-hit tb-simed-hit--row is-selected${i === cur ? ' is-current' : ''}${op.value === def.initial ? ' is-on' : ''}" style="${box(...op.hit)}" title="${esc(`${FT[p.field]}: ${labelOf(op.value)}`)}">${i === cur ? HANDLES : ''}</div>`).join('');
      return closed + img + rows;
    }
    // «Выбор»: a frame per option, the chosen one carries the player's mark; «Флажок»: one frame with a check.
    if (p.options) {
      // A click on an option selects that option: its mark and its hit area get handles, to fit them to the screenshot.
      const cur = isSel ? (o.selOption ?? 0) : -1;
      const hits = p.options.map((op, i) => (op.hit ? `<div class="tb-simed-hit${isSel ? ' is-selected' : ''}${i === cur ? ' is-current' : ''}" style="${box(...op.hit)}" aria-hidden="true">${i === cur ? HANDLES : ''}</div>` : '')).join('');
      return hits + p.options.map((op, i) => `<div class="tb-simed-field tb-simed-field--choice${isSel ? ' is-selected' : ''}${op.value === def.initial ? ' is-on' : ''}" style="${box(op.x, op.y, op.w, op.h)}" title="${esc(`${FT[p.field]}: ${def.options.find((x) => x.value === op.value).label}`)}">${i === 0 ? badge : ''}${i === cur ? `<span class="tb-simed-zone__tag">${tag(`${FT[p.field]}: ${def.options.find((x) => x.value === op.value).label}`, 'success')}</span>${HANDLES}` : ''}</div>`).join('');
    }
    const check = def.kind === 'check' ? ' tb-simed-field--check' : '';
    const hit = p.hit ? `<div class="tb-simed-hit${isSel ? ' is-selected is-current' : ''}" style="${box(...p.hit)}" aria-hidden="true">${isSel ? `<span class="tb-simed-zone__tag">${tag(FT[p.field], 'success')}</span>${HANDLES}` : ''}</div>` : '';
    return `${hit}<div class="tb-simed-field${check}${isSel ? ' is-selected' : ''}${def.kind === 'check' && def.initial === 'да' ? ' is-on' : ''}" style="${box(p.x, p.y, p.w, p.h)}" title="${esc(FT[p.field])}">${badge}${isSel ? `${p.hit ? '' : `<span class="tb-simed-zone__tag">${tag(`Поле: ${FT[p.field]}`, 'success')}</span>`}${HANDLES}` : ''}</div>`;
  };
  // The example screenshot has no radio buttons or check box: the sketch draws that piece of the form under the frames.
  const patch = sceneId === 'form' || sceneId === 'form-confirm'
    ? `<div class="tb-simed-shotpatch" aria-hidden="true">${[['Способ доставки', 800], ['', 848], ['', 896], ['Срочный', 960]].map(([l, y]) => (l ? `<span class="tb-simed-shotpatch__lbl" style="${box(160, y, 240, 28)}">${l}</span>` : '')).join('')}${[['Почта', 800], ['Электронно', 848], ['Курьер', 896]].map(([l, y]) => `<span class="tb-simed-shotpatch__radio${l === 'Почта' ? ' is-on' : ''}" style="${box(422, y, 28, 28)}"></span><span class="tb-simed-shotpatch__opt" style="${box(466, y, 300, 28)}">${l}</span>`).join('')}<span class="tb-simed-shotpatch__box" style="${box(422, 960, 28, 28)}"></span><span class="tb-simed-shotpatch__lbl" style="${box(160, 1010, 240, 36)}">Вид документа</span><span class="tb-simed-shotpatch__combo" style="${box(422, 1010, 448, 36)}">Письмо</span></div>`
    : '';
  const placed = fields ? (o.fieldList ?? sc.fields ?? []) : [];
  const els = elList.map((e, i) => {
    const own = placed.filter((p) => hostOf(p) === i).map(fieldFrame).join('');
    if (e.hidden && !showHidden && e.id !== o.selEl) return own;
    const m = MEDIA[e.media];
    // «Тень» of an element (decision 109): the look of the shadow is one for the scenario, the element only turns it on.
    const cls = `tb-simed-el${e.id === o.selEl ? ' is-selected' : ''}${e.hidden ? ' is-hidden-el' : ''}${e.shadow ? ' tb-simed-el--shadow' : ''}`;
    const inner = `<img class="${cls}" src="${IMG(e.media)}" alt="" style="${box(e.x, e.y, e.w ?? m.w, e.h ?? m.h)}" />`;
    return `${e.id === o.selEl ? `${inner}<span style="${box(e.x, e.y, e.w ?? m.w, e.h ?? m.h)}">${HANDLES}</span>` : inner}${i === 0 ? patch : ''}${own}`;
  }).join('');
  const zs = zones ? (o.zoneList ?? sc.zones ?? []).map((z) => {
    const isSel = z.id === o.selZone;
    const cls = `tb-simed-zone${free ? ' tb-simed-zone--free' : ''}${z.shape === 'ellipse' ? ' tb-simed-zone--ellipse' : ''}${isSel || o.selSet?.has(z.id) ? ' is-selected' : ''}${faded.has(z.id) ? ' is-faded' : ''}${z.id === o.errZone ? ' is-error' : ''}`;
    const n = nums[z.id];
    const badge = n ? `<span class="tb-simed-num${n.kind ? ` tb-simed-num--${n.kind}` : ''}">${n.n}</span>` : '';
    const tg = isSel ? `<span class="tb-simed-zone__tag">${tag(zt(z.id), z.id === o.errZone ? 'error' : 'accent')}</span>${HANDLES}` : '';
    return `<div class="${cls}" style="${box(z.x, z.y, z.w, z.h)}" title="${esc(zt(z.id))}">${badge}${tg}</div>`;
  }).join('') : '';
  // Fields held by no element lie above every element.
  const fs_ = placed.filter((p) => hostOf(p) < 0).map(fieldFrame).join('');
  return `<div class="tb-simed-canvas">${els}${fs_}${zs}${o.extra ?? ''}</div>`;
}
