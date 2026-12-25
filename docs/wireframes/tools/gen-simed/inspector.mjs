/**
 * @module gen-simed/inspector
 * @description Inspector panels for the scenario-level nodes of the structure tree: the scenario
 * root (task, kind, settings), a field definition, an operation, a goal check and a stage. They replace the
 * former «Параметры сценария» window: the whole model is edited as tree + inspector.
 */
import { SC, FT, FD, OT, OPERATIONS, checkKey, checkName, checkTerms, grow, ic, btn, ibtn, seg, sel, inp, area, ff, sw, col, txt, acc, accItem, grid } from './lib.mjs';
import { phead, STAGES } from './shell.mjs';
import { PLACEHOLDER } from './look.mjs';

/** Under «Вид поля» (decision 95): what a change of the kind does to the rules and places of the field. */
const KIND_NOTE = 'Правила и места прежнего вида сохраняются до конца сеанса: вернёте прежний вид — вернутся и они';

/**
 * Who reads the right value of a field (decision 99): the goal, milestones, branches «Значение верное/неверное», the
 * input fault and the hint. Illustrative per field of the example.
 * @type {Object<string, string>}
 */
const READERS = {
  num: 'Читают: проверка цели «рег. номер»; вехи маршрутов «Кнопка „+ Создать“», «Меню „Файл“», «Сохранение клавишами»',
  delivery: 'Никто не читает: поля нет в цели, вех и веток «Значение верное / неверное» на нём нет. Значение можно не задавать',
  urgent: 'Не задано — поле никогда не бывает неверным. Никто не читает: поля нет в цели, вех и веток на нём нет',
};

/**
 * The input fault switch (decision 99): replaces «Когда проверяется»; without a right value it is unavailable.
 * @param {boolean} has the field has a right value
 * @param {boolean} on the switch is on
 * @returns {string}
 */
/**
 * When the hint shows (owner, 2026-12-12): the count of steps without progress, with what such a step is, so the number
 * reads without the specification (decision 98).
 */
export const HINT_STALLS = ff('Подсказка после шагов без продвижения подряд', inp('3', { label: 'Подсказка после шагов без продвижения подряд', w: 'var(--wf-size-72)' }), { desc: 'Шаг без продвижения — действие, которое не засчитало веху маршрута: промах, лишний шаг, отказ системы, уход с маршрута. Tab и прокрутка не считаются. Счётчик сбрасывают пройденная веха и закрытая подсказка' });

/**
 * The «Я закончил» button, with what it does (owner, 2026-12-12; plan P4b, decision P4b-6): any scenario has the switch,
 * the player shows the button only in a run the test does not grade.
 */
export const DONE_BUTTON = sw('Кнопка «Я закончил»', true, { desc: 'Кнопка на панели плеера, когда тест использует сценарий как симуляцию: участник сам заявляет, что задание выполнено, — прогон завершается с исходом «Закончил сам». В оцениваемом прогоне кнопки нет: конец прогона решают проверки цели. Выключена — прогон кончается финалом, лимитом времени или «Выйти досрочно»' });

const faultSwitch = (has, on) => sw('Неверный ввод — сбой', has && on, { dis: !has, desc: has ? 'Неверное значение при фиксации — сбой: штраф точности, шаг без продвижения. Выключен — значение судят только проверка цели, вехи и ветки' : 'Нужно верное значение' });

/** Two fields side by side, DS form group that can shrink. */
const two = (a, b) => `<div class="ou-formgroup ou-formgroup--two" style="grid-template-columns:repeat(2,minmax(0,1fr));--ou-select-min-width:0">${a}${b}</div>`;

/**
 * Scenario root: task and the settings sections. There is no kind of scenario (plan P4b, decision P4b-13): whether a run
 * is graded is decided by the test.
 * @param {{open?: string}} [o] open: which settings section is expanded
 * @returns {string}
 */
export function scenarioPanel(o = {}) {
  // Every ActionKind of the contract: the five zone actions, keys and committing a field; the focus step comes with P1b.
  const costs = [['Клик', '1'], ['Двойной клик', '1'], ['Правый клик', '1'], ['Наведение', '0,5'], ['Перетаскивание', '1,5'], ['Клавиши, Enter на зоне', '0,5'], ['Шаг фокуса', '0,5'], ['Фиксация поля', '1']];
  const time = two(ff('Норма', inp('2:30', { label: 'Норма времени' })), ff('Лимит', inp('5:00', { label: 'Лимит', ph: 'без лимита' })));
  const all = o.open === 'all';
  const learner = col(`${sw('Подсказки, если застрял', true)}${HINT_STALLS}${sw('Счётчик действий', false, { desc: 'Участник видит число принятых действий' })}${sw('Счётчик ошибок', false, { desc: 'Отказы системы и неверные значения. Клик мимо зон — не ошибка, он в лишних шагах' })}${sw('Счётчик лишних шагов', false, { desc: 'Шаги без продвижения: промахи, действия без вехи, возврат на пройденную веху, закрытие меню. Без маршрутов недоступен' })}${DONE_BUTTON}`, 1);
  // The pass threshold of the «Эффективность» axis (owner, 2026-12-12; v2-design, «Порог прохождения по эффективности»):
  // the author sets a share, the editor reads it as a cost against the optimum of the routes.
  const efficiency = ff('Порог эффективности', inp('0,7', { label: 'Порог эффективности', ph: 'нет', w: 'var(--wf-size-100)' }), { desc: 'Прогон с эффективностью ниже порога не засчитывается в тесте. Оптимум сейчас 10,5 шага: при пороге 0,7 — не дороже 15 шагов. Пусто — порога нет' });
  const costGrid = grid(['Действие', 'Шагов'], costs.map(([a, v]) => [a, inp(v, { label: a, w: 'var(--wf-size-72)' })]), { center: [1] });
  return `${phead('Сценарий', 'Регистрация входящего письма')}
${ff('Название', inp('Регистрация входящего письма', { label: 'Название' }))}
${ff('Задание участнику', area('Зарегистрируйте входящее письмо от ООО «Ромашка» с номером ВХ-1183 и темой «Запрос коммерческого предложения», исполнитель — Петрова.', { label: 'Задание', rows: 4 }))}
${two(ff('Система', inp('СЭД', { label: 'Система', ph: 'название системы' }), { desc: 'Видна в сводке сценария в вопросе' }), ff('Язык системы', sel('Русский', ['Русский', 'English'], { label: 'Язык системы' })))}
${acc(`${accItem('Время', time, { open: all || o.open === 'time' })}${accItem('Участнику', learner, { open: all || o.open === 'learner' })}${accItem('Стоимость действий', costGrid, { open: all || o.open === 'cost' })}${accItem('Эффективность', efficiency, { open: all || o.open === 'efficiency' })}`)}`;
}

/**
 * Field definition (common part).
 * @param {string} id field id
 * @returns {string}
 */
/** The approved short-answer rule block (PRD-57), shared by the field definition and the field placement panels. */
export const RULES_BLOCK = `<div class="ou-formgroup ou-formgroup--one">
<div class="ou-formfield"><span class="ou-formfield__lbl">Ответ участника — это</span><div class="ou-seg ou-seg--s" role="group" aria-label="Что проверяем"><button type="button" class="ou-seg__item is-active" aria-pressed="true">Текст</button><button type="button" class="ou-seg__item" aria-pressed="false">Число</button></div></div>
<div class="ou-formfield"><span class="ou-formfield__lbl">Ответ засчитывается, если выполнено</span><div class="ou-seg ou-seg--s" role="group" aria-label="Как объединять правила"><button type="button" class="ou-seg__item is-active" aria-pressed="true">Любое правило</button><button type="button" class="ou-seg__item" aria-pressed="false">Все правила</button></div></div>
<div class="ou-formfield"><span class="ou-formfield__lbl">Правила</span><div class="ou-acc ou-acc--bordered"><div class="ou-acc__item"><button type="button" class="ou-acc__trigger" aria-expanded="false" aria-controls="sim-r1"><span class="ou-acc__trigger-text"><span class="ou-acc__title">ВХ-1183</span><span class="ou-acc__subtitle">Обычное сравнение</span></span><span class="ou-acc__chev"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span></button><div class="ou-acc__body" role="region" id="sim-r1"><!-- поля правила --></div></div><div class="tb-rules__join">или</div><div class="ou-acc__item"><button type="button" class="ou-acc__trigger" aria-expanded="false" aria-controls="sim-r2"><span class="ou-acc__trigger-text"><span class="ou-acc__title">^вх[-\\s]?1183$</span><span class="ou-acc__subtitle">Регулярное выражение</span></span><span class="ou-acc__chev"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></span></button><div class="ou-acc__body" role="region" id="sim-r2"><!-- поля правила --></div></div></div><div class="ou-stack ou-stack--row ou-stack--gap-2 ou-stack--wrap"><button type="button" class="ou-btn ou-btn--ghost ou-btn--s"><span class="ou-btn__ico" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#i-plus"/></svg></span>Добавить правило</button></div></div>
<div class="ou-formfield"><span class="ou-formfield__lbl">Проверить ответ</span><div class="tb-probe"><div class="ou-field ou-field--m ou-field--full"><div class="ou-field__box"><input class="ou-field__input" type="text" value="вх 1183" aria-label="Проверить ответ" /></div></div><span class="ou-tag ou-tag--success">Зачтено</span></div><span class="ou-formfield__desc">Выполнено правило «^вх[-\\s]?1183$».</span></div>
</div>`;

/**
 * Description of a field of the scenario.
 * @param {string} id field id
 * @param {{ph?: boolean}} [o] ph — the track «Поле поверх скриншота» (2026-12-23): «Текст в пустом поле»
 * @returns {string}
 */
export function fieldDefPanel(id, o = {}) {
  const def = FD[id] ?? {};
  if (def.kind === 'choice' || def.kind === 'check') return choiceDefPanel(id);
  return `${phead('Сценарий › Поля', FT[id])}
${ff('Название', inp(FT[id], { label: 'Название' }))}
${ff('Идентификатор', inp(id, { label: 'Идентификатор' }))}
${ff('Вид поля', seg(['Текст', 'Флажок', 'Выбор'], { check: 1, choice: 2 }[FD[id]?.kind] ?? 0, { stretch: true, label: 'Вид поля' }), { desc: KIND_NOTE })}
${acc(accItem('Верное значение', `${RULES_BLOCK}${txt(READERS[id] ?? '', 'caption tone-muted')}`, { open: !o.ph }))}
${faultSwitch(true, true)}
${ff('Начальное значение', inp('', { label: 'Начальное', ph: 'пусто' }))}
${o.ph ? ff('Текст в пустом поле', inp(PLACEHOLDER[id] ?? '', { label: 'Текст в пустом поле', ph: 'нет' }), { desc: 'Виден, пока поле пустое. В фокусе поле с маской показывает вместо него шаблон маски' }) : ''}
${ff('Маска ввода', inp('ВХ-0000', { label: 'Маска ввода' }))}
${ff('Проба маски', `<div class="tb-probe"><div class="ou-field ou-field--m ou-field--full"><div class="ou-field__box"><input class="ou-field__input" type="text" value="ВХ-1183" aria-label="Проба маски" /></div></div></div>`)}
${sw('Разрешить вставку', true)}
${ff('Подсказка к полю', area('Номер указан в задании. Ввод подтверждается клавишей Enter', { label: 'Подсказка' }))}`;
}

/**
 * Goal check (decisions 86, 89): always a list of conditions over the fields and the operations of the scenario, one for
 * every device — one condition or several joined by «Все условия» or «Любое условие», the same list of one level as a
 * branch of a reaction has. Negation is part of the kind of a condition («не выполнена», «Значение неверное»), there is no
 * separate «не». The title is optional: empty, the check is named after its first condition.
 * @param {string} key key of the check, as `checkKey` gives it
 * @returns {string}
 */
export function goalCheckPanel(key) {
  const c = SC.goal.checks.find((x) => checkKey(x) === key);
  const terms = checkTerms(c);
  const total = SC.goal.checks.reduce((s, x) => s + x.weight, 0);
  const kinds = ['Операция', 'Значение поля', 'Значение неверное', 'Поле пустое'];
  const termRow = (t) => {
    const kind = t.operation ? 'Операция' : 'Значение поля';
    const params = t.operation
      ? `${sel(OT[t.operation], OPERATIONS.map((x) => x.title), { label: 'Операция' })}${seg(['выполнена', 'не выполнена'], t.done ? 0 : 1, { label: 'Состояние операции' })}`
      : `${sel(FT[t.field], Object.values(FT), { label: 'Поле' })}${sel('Проверка поля', ['Проверка поля', 'Своя проверка'], { label: 'Проверка' })}`;
    return `<div class="tb-simed-sw__row"><div class="tb-simed-sw__rowhead"><div style="flex:1;min-width:0;--ou-select-min-width:0">${sel(kind, kinds, { label: 'Что проверяем' }).replace('ou-field--s', 'ou-field--s ou-field--full')}</div>${ibtn('x', 'Убрать из условия', { s: 'xs' })}</div><div class="tb-simed-sw__params" style="--ou-select-min-width:0">${params}</div></div>`;
  };
  // «Все условия» / «Любое условие» means something only with two conditions and more.
  const join = terms.length > 1 ? ff('Засчитана, если выполнены', seg(['Все условия', 'Любое условие'], c.any ? 1 : 0, { stretch: true, label: 'Как объединять условия' })) : '';
  return `${phead('Сценарий › Цель', checkName(c))}
${ff('Название проверки', inp(c.title ?? '', { label: 'Название проверки', ph: checkName({ ...c, title: undefined }) }), { desc: 'Необязательно. Пустое — проверка называется по первому условию: так в дереве, в итоге прогона и в аналитике' })}
${join}
<div class="tb-simed-sw__terms">${terms.map(termRow).join('')}</div>
${btn('Добавить условие', { v: 'ghost', s: 's', icon: 'plus' })}
${sw('Критичная', !!c.critical)}
${ff('Вес', inp(String(c.weight), { label: 'Вес', w: 'var(--wf-size-120)' }))}
${txt(`Вес всех проверок ${total} · проверки одни для всех устройств и выполняются в момент финала · финал «Монитор WUXGA» — вход на сцену «Документ зарегистрирован»`, 'body-s tone-muted')}`;
}

/**
 * The node «Цель» (decisions 86, 89): what the tree does not show — how the outcome is decided, the weights in total,
 * where each device's finale is and so where the checks run («Проверка достижения»). The checks themselves are the node's children in the
 * tree and are not repeated here (decision 21).
 * @param {{empty?: boolean}} [o] empty — a new scenario: no checks and no finale yet
 * @returns {string}
 */
export function goalPanel(o = {}) {
  const checks = o.empty ? [] : SC.goal.checks;
  const sum = (list) => list.reduce((s, x) => s + x.weight, 0);
  const crit = checks.filter((x) => x.critical);
  const rest = checks.filter((x) => !x.critical);
  const finale = o.empty ? txt('Монитор WUXGA: реакции «Завершить прогон» нет', 'body-s') : `<div class="tb-simed-routescene" onclick="showState(null,'scene-ms-final')" role="button" tabindex="0"><span class="tb-simed-routescene__ico">${ic('monitor', 14)}</span>${txt('Монитор WUXGA: вход на сцену «Документ зарегистрирован»', 'body-s')}${grow}${ic('chevron-right', 14)}</div>`;
  return `${phead('Сценарий', 'Цель')}
${ff('Исход прогона', col(`${txt('Все проверки прошли — успех', 'body-s')}${txt('Не прошли только некритичные — частичный успех', 'body-s')}${txt('Не прошла критичная — провал', 'body-s')}`, 1), { desc: 'Проверки выполняются в момент финала. «Провал» по реакции заканчивает прогон сразу, без проверок' })}
${ff('Проверки', kvRows([['Всего', `${checks.length} · вес ${sum(checks)}`], ['Критичные', `${crit.length} · вес ${sum(crit)}`], ['Некритичные', `${rest.length} · вес ${sum(rest)}`]]), { desc: 'При частичном успехе балл — доля веса прошедших проверок. Засчитывать ли частичное выполнение, решают настройки оценки теста' })}
${ff('Проверка достижения', `<div class="ou-stack ou-stack--gap-0">${finale}</div>`, { desc: 'Достижение цели проверяется, когда прогон доходит до финала устройства — сцены, на которой стоят его реакции «Завершить прогон». Финал у каждого устройства свой, проверки одни для всех' })}`;
}

/** Label and value rows, two columns. */
const kvRows = (rows) => `<div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:auto minmax(0,1fr);column-gap:var(--ou-space-4)">${rows.map(([a, b]) => txt(a, 'body-s tone-muted') + txt(b, 'body-s')).join('')}</div>`;

/**
 * Operation (decision 86): common to every device; where each device marks it, and whether the goal checks it.
 * @param {string} id operation id
 * @param {object} [o]
 * @param {boolean} [o.inGoal] the goal checks the operation although no reaction marks it (the error of `checks`)
 * @param {string} [o.errMsg] error message under «Где отмечается»
 * @returns {string}
 */
export function operationPanel(id, o = {}) {
  const marked = id === 'register';
  const used = marked || !!o.inGoal;
  const msg = o.errMsg ? `<div class="ou-formfield__msg ou-formfield__msg--error">${o.errMsg}</div>` : '';
  const where = marked
    ? `<div class="tb-simed-routescene" onclick="showState(null,'reactions-op')" role="button" tabindex="0"><span class="tb-simed-routescene__ico">${ic('monitor', 14)}</span>${txt('Монитор WUXGA: «Карточка · подтверждение» › клик «ОК»', 'body-s')}${grow}${ic('chevron-right', 14)}</div>`
    : `${txt('Ни одна реакция не отмечает операцию', 'body-s tone-muted')}${msg}`;
  const goal = used ? txt(`«${OT[id]}: выполнена» — критичная, вес 1`, 'body-s') : txt('Не участвует', 'body-s tone-muted');
  return `${phead('Сценарий › Операции', OT[id])}
${ff('Название', inp(OT[id], { label: 'Название' }))}
${ff('Идентификатор', inp(id, { label: 'Идентификатор' }))}
${ff('Где отмечается', `<div class="ou-stack ou-stack--gap-0">${where}</div>`, { desc: 'Отмечает реакция «Отметить операцию» в ветке события сцены' })}
${ff('В условиях цели', goal)}
${txt(used ? 'Операция в условиях цели должна отмечаться на каждом устройстве, иначе цель там не выполнить' : 'Операцию можно объявить и нигде не задействовать — это не ошибка', 'caption tone-muted')}
${btn('Удалить операцию', { v: 'ghost', s: 's', icon: 'trash-2', go: marked ? 'operation-delete' : undefined })}`;
}

/**
 * Stage.
 * @param {string} id stage id
 * @returns {string}
 */
export function stagePanel(id) {
  const st = STAGES.find((s) => s.id === id);
  return `${phead('Сценарий › Этапы', st.title)}
${ff('Название', inp(st.title, { label: 'Название' }))}
${btn('Удалить этап', { v: 'ghost', s: 's', icon: 'trash-2', go: 'stage-delete' })}
${txt('Сцены этапа на всех устройствах перейдут в конец предыдущего этапа, у первого — в начало следующего', 'caption tone-muted')}`;
}

void ic;

/**
 * Field definition of the kinds «Выбор» and «Флажок» (owner, 2026-10-18, variant «Б»): options with labels and
 * values, or a yes/no value; the right value is chosen, not described by rules.
 * @param {string} id field id
 * @returns {string}
 */
function choiceDefPanel(id) {
  const def = FD[id];
  const choice = def.kind === 'choice';
  const labelOf = (v) => (choice ? def.options.find((o) => o.value === v)?.label ?? '' : v);
  // «Курьер» is referenced by a placement and a branch: its removal asks first (decision 96, state `field-option-delete`).
  const options = choice
    ? ff('Варианты', `<div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:auto minmax(0,1fr) auto;align-items:center;--ou-select-min-width:0">${def.options.map((o) => `<span class="tb-simed-rx__if" title="Перетащите, чтобы изменить порядок">${ic('grip-vertical', 16)}</span>${inp(o.label, { label: 'Вариант' })}${ibtn('x', 'Убрать вариант', { s: 'xs', go: id === 'delivery' && o.value === 'courier' ? 'field-option-delete' : undefined })}`).join('')}</div>${btn('Добавить вариант', { v: 'ghost', s: 's', icon: 'plus' })}`)
    : '';
  // The right value may be «не задано» (decision 99); the initial value of a choice may be «не выбрано» (decision Э4-15).
  const pick = (v, label, unset, none) => (choice
    ? sel(v == null ? (none ?? 'не задано') : labelOf(v), [...(unset ? ['не задано'] : []), ...(none ? [none] : []), ...def.options.map((o) => o.label)], { label })
    : seg(unset ? ['да', 'нет', 'не задано'] : ['да', 'нет'], v == null ? 2 : v === 'да' ? 0 : 1, { label }));
  return `${phead('Сценарий › Поля', FT[id])}
${ff('Название', inp(FT[id], { label: 'Название' }))}
${ff('Идентификатор', inp(id, { label: 'Идентификатор' }))}
${ff('Вид поля', seg(['Текст', 'Флажок', 'Выбор'], choice ? 2 : 1, { stretch: true, label: 'Вид поля' }), { desc: KIND_NOTE })}
${options}
${ff('Начальное значение', pick(def.initial, 'Начальное значение', false, 'не выбрано'))}
${ff('Верное значение', pick(def.correct, 'Верное значение', true), { desc: READERS[id] })}
${faultSwitch(def.correct != null, false)}
${ff('Подсказка к полю', area(choice ? 'Способ доставки указан в задании' : '', { label: 'Подсказка' }))}`;
}
