/**
 * @module gen-simed/exits
 * @description Exits of a scene on the scene canvas (decision 126): every reaction that leaves the scene — «Перейти на
 * сцену», «Завершить прогон», «Провал» — drawn as a plaque beyond the right edge of the screenshot with a link from the
 * source of its event (a zone, a field place, a key binding plaque under the frame, the entry of the scene). Plaques and
 * links are derived from the reactions and never written to the scenario. Entries mirror them beyond the left edge: a
 * plaque per scene whose reactions lead here, with a short arrow into the frame, and the start of the run on the starting
 * scene. Also the «Входы на сцену» and «Выходы со сцены» sections of the scene properties and the inspector of a selected
 * exit link.
 */
import { S, V, SCENE_TITLE, FT, ic, txt, row, grow, btn, box, esc, ff } from './lib.mjs';
import { reactionOf, condText, exprText, delayText } from './panels.mjs';
import { phead } from './shell.mjs';

/** Scene units of the canvas. */
const W = 1920;
const H = 1200;
/** Where the plaques start, in scene units beyond the right edge of the frame; links end a little before. */
const PLAQUE_X = 1968;
const LINK_END_X = 1956;
/** Key binding plaques stand under the frame, from the right part leftwards (as on the second level of the map). */
const KEY_Y = 1256;
const keyAt = (i) => [1600 - i * 240, KEY_Y];

/**
 * @typedef {object} Exit
 * @property {'goto'|'finish'|'fail'} kind
 * @property {string} target scene id for `goto`, the error for `fail`, `finish` for the finale
 * @property {string} source zone or key id, `field:<поле>` or `scene:<сцена>`
 * @property {string} event title of the event («Клик «Сохранить»», «Ctrl+S»)
 * @property {object} [when] condition of the branch
 * @property {boolean} [otherwise] the effect stands in the branch «Иначе»
 * @property {number} [delayMs]
 * @property {number} branch number of the branch, from 1; 0 — «Иначе»
 */

/**
 * Every exit of a scene, in the order of its sources (entry, zones, keys, fields).
 * @param {string} sceneId
 * @param {Record<string, object>} [over] illustrative overrides of reactions, as in `reactionOf`
 * @param {object[]} [extraZones] zones added by one state only, with their reactions
 * @returns {Exit[]}
 */
export function exitsOf(sceneId, over = {}, extraZones = []) {
  const sc = S[sceneId];
  const sources = [`scene:${sceneId}`, ...(sc.zones ?? []).map((z) => z.id), ...(sc.keys ?? []).map((k) => k.id), ...(sc.fields ?? []).map((p) => `field:${p.field}`)];
  const out = [];
  const scan = (r, source) => {
    const push = (effects, branch, when, otherwise) => (effects ?? []).forEach((e) => {
      const base = { source, event: r.title, when, otherwise, delayMs: e.delayMs, branch };
      if (e.goto) out.push({ ...base, kind: 'goto', target: e.goto });
      if (e.finish) out.push({ ...base, kind: 'finish', target: 'finish' });
      if (e.fail) out.push({ ...base, kind: 'fail', target: e.error ?? 'Провал' });
    });
    r.branches.forEach((b, i) => push(b.effects, i + 1, b.when, false));
    push(r.otherwise, 0, undefined, true);
  };
  for (const src of sources) {
    const r = reactionOf(sceneId, src, over);
    if (r) scan(r, src);
  }
  for (const z of extraZones) scan({ title: `Клик «${z.title}»`, branches: [{ effects: z.effects }], otherwise: null }, z.id);
  return out;
}

/** Key of a plaque: one per target scene, one per fail error, one for the finale. */
const plaqueKey = (e) => `${e.kind}:${e.target}`;
/** Text of a plaque. */
const plaqueText = (e) => (e.kind === 'goto' ? SCENE_TITLE[e.target] : e.kind === 'finish' ? 'Завершить прогон' : `Провал: ${e.target}`);
const PLAQUE_ICON = { goto: 'arrow-right', finish: 'circle-stop', fail: 'circle-x' };
/**
 * Colour of a link: transitions are neutral, the finale neutral too, a fail is red — as on the map (decision 87). Links run
 * over a screenshot of the system, which stays light in both themes, so they take palette steps that do not flip.
 */
const LINK_COLOR = { goto: 'var(--ou-neutral-900)', finish: 'var(--ou-neutral-500)', fail: 'var(--ou-error-default)' };

/**
 * The condition of a link in a few words: «если …», «иначе», plus the delay — for the section and the inspector.
 * @param {Exit} e
 * @returns {string}
 */
export function linkLabel(e) {
  const parts = [];
  if (e.otherwise) parts.push('иначе');
  else if (e.when?.all) parts.push(`если ${e.when.all.length} условия`);
  else if (e.when?.any) parts.push(`если любое из ${e.when.any.length} условий`);
  else if (e.when) parts.push(`если ${condText(e.when)}`);
  if (e.delayMs) parts.push(`через ${delayText(e)}`);
  return parts.join(', ');
}

/**
 * Short mark on the link itself: links of neighbouring zones run close, so the canvas carries only the kind of the
 * condition and the delay; the condition itself is in the tooltip, the section and the inspector.
 * @param {Exit} e
 * @returns {string}
 */
const linkMark = (e) => [e.otherwise ? 'иначе' : e.when ? 'если' : '', e.delayMs ? delayText(e) : ''].filter(Boolean).join(' · ');

/**
 * Condition of a branch in full words, for the inspector of an exit.
 * @param {object} w
 * @returns {string}
 */
const condFull = (w) => (w.filled ? `заполнены поля ${w.filled.map((f) => `«${FT[f]}»`).join(', ')}` : exprText(w));

/**
 * Point a link starts from: the right edge of a zone, the right edge of a field place, a key plaque, the entry marker.
 * @param {string} sceneId
 * @param {string} source
 * @param {string[]} keys ids of the key bindings that have a plaque
 * @param {object[]} extraZones
 * @returns {number[]}
 */
function fromPoint(sceneId, source, keys, extraZones) {
  const sc = S[sceneId];
  if (source.startsWith('scene:')) return [-40, 600];
  if (source.startsWith('field:')) {
    const p = (sc.fields ?? []).find((x) => x.field === source.slice(6));
    return [p.x + p.w, p.y + p.h / 2];
  }
  const z = [...(sc.zones ?? []), ...extraZones].find((x) => x.id === source);
  if (z) return [z.x + z.w, z.y + z.h / 2];
  return keyAt(keys.indexOf(source)).map((v, i) => (i === 1 ? v - 28 : v));
}

/**
 * Vertical places of the plaques: in the order of the mean height of their sources, so links cross as little as they
 * can, spread to keep a minimum gap and to stay inside the frame.
 * @param {Array<{key: string, y: number}>} items
 * @returns {Record<string, number>}
 */
function placeY(items) {
  const GAP = 112;
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const ys = [];
  sorted.forEach((it, i) => { ys[i] = Math.max(it.y, i ? ys[i - 1] + GAP : 56); });
  const over = ys.length ? ys[ys.length - 1] - (H - 56) : 0;
  if (over > 0) for (let i = ys.length - 1; i >= 0; i -= 1) ys[i] = Math.min(ys[i] - over, i < ys.length - 1 ? ys[i + 1] - GAP : Infinity);
  return Object.fromEntries(sorted.map((it, i) => [it.key, ys[i]]));
}

/**
 * @typedef {object} Entry
 * @property {string} from scene the run comes from; `start` for the start of the run
 * @property {Exit[]} exits the exits of that scene that lead here
 */

/**
 * Entries of a scene: the start of the run, then every other scene of the device whose reactions lead here, in the order
 * of the scenes. A move to the scene itself is an exit of it, not an entry.
 * @param {string} sceneId
 * @returns {Entry[]}
 */
export function entriesOf(sceneId) {
  const out = V.start === sceneId ? [{ from: 'start', exits: [] }] : [];
  for (const sc of V.scenes) {
    if (sc.id === sceneId) continue;
    const exits = exitsOf(sc.id).filter((e) => e.kind === 'goto' && e.target === sceneId);
    if (exits.length) out.push({ from: sc.id, exits });
  }
  return out;
}

/** How a scene is entered, for the tooltip and the section: «Клик «ОК» — если …; Escape». */
const entryHow = (en) => (en.from === 'start' ? 'Прогон начинается с этой сцены' : en.exits.map((x) => `${x.event}${linkLabel(x) ? ` — ${linkLabel(x)}` : ''}`).join('; '));
const entryText = (en) => (en.from === 'start' ? 'Старт прогона' : SCENE_TITLE[en.from]);

/**
 * Plaques of the entries beyond the left edge of the frame, each with a short arrow into the frame at its height. An arrow
 * is dashed when every way in from that scene is under a condition, in «Иначе» or delayed.
 * @param {string} sceneId
 * @param {string} uid marker id prefix of the layer
 * @returns {{svg: string, html: string}}
 */
function entriesPart(sceneId, uid) {
  const list = entriesOf(sceneId);
  if (!list.length) return { svg: '', html: '' };
  const GAP = Math.min(112, (H - 112) / Math.max(list.length - 1, 1));
  const top = Math.max(56, (H - GAP * (list.length - 1)) / 2);
  let svg = '';
  let html = '';
  list.forEach((en, i) => {
    const y = top + i * GAP;
    const cond = en.exits.length && en.exits.every((x) => x.when || x.otherwise || x.delayMs);
    svg += `<line class="tb-simed-exitlink__halo" x1="-44" y1="${y}" x2="-6" y2="${y}"/><line class="tb-simed-exitlink${cond ? ' is-cond' : ''}" x1="-44" y1="${y}" x2="-6" y2="${y}" style="stroke:var(--ou-neutral-900)" marker-end="url(#${uid}-goto)"/>`;
    const n = en.exits.length;
    const kind = en.from === 'start' ? ' tb-simed-entry--start' : '';
    html += `<span class="tb-simed-entry${kind}" style="right:${(1 + 52 / W) * 100}%;top:${(y / H) * 100}%" title="${esc(`${entryText(en)}: ${entryHow(en)}`)}"${en.from === 'start' ? '' : ' role="button" tabindex="0"'}><span class="tb-simed-exit__ico">${ic(en.from === 'start' ? 'circle-play' : 'log-in', 14)}</span><span class="tb-simed-exit__text">${entryText(en)}</span>${n > 1 ? `<span class="tb-simed-exit__count">${n}</span>` : ''}</span>`;
  });
  return { svg, html };
}

let seq = 0;

/**
 * The box of a zone or of a field place (`field:<поле>`) of a scene.
 * @param {string} sceneId
 * @param {string} id
 * @param {object[]} extraZones
 * @returns {{x: number, y: number, w: number, h: number}}
 */
function boxOf(sceneId, id, extraZones) {
  const sc = S[sceneId];
  if (id.startsWith('field:')) return (sc.fields ?? []).find((x) => x.field === id.slice(6));
  return [...(sc.zones ?? []), ...extraZones].find((x) => x.id === id);
}

/** Step between the ends of links that meet at one plaque, and the most they spread from its middle, in scene units. */
const END_STEP = 14;
const END_SPREAD = 21;

/**
 * The «Переходы» layer of the scene canvas.
 * @param {string} sceneId
 * @param {object} [o]
 * @param {Record<string, object>} [o.over] reaction overrides
 * @param {object[]} [o.extraZones] zones added by one state only
 * @param {string} [o.sel] selected link: `<source>><plaque key>`
 * @param {string} [o.port] zone id or `field:<поле>` of a field place that shows the port to pull a new exit from
 * @param {{from: string, to?: string, at?: number[]}} [o.drag] a link being pulled: from a zone or a field place to a plaque
 *   key, or to a point
 * @param {{sel: string, at: number[], over?: string}} [o.dragStart] the start of the selected link `sel` being pulled to
 *   the point `at`; `over` — the zone or `field:<поле>` under it, outlined as the drop target (card 6.20)
 * @param {boolean} [o.newPlaque] show the plaque «Выход на сцену…» a link can be dropped on
 * @param {string} [o.drop] plaque key highlighted as the drop target
 * @param {boolean} [o.entries=true] draw the entries beyond the left edge
 * @returns {string}
 */
export function exitsLayer(sceneId, o = {}) {
  const extraZones = o.extraZones ?? [];
  const exits = exitsOf(sceneId, o.over, extraZones);
  const sc = S[sceneId];
  const keys = (sc.keys ?? []).map((k) => k.id).filter((id) => exits.some((e) => e.source === id));
  const from = (src) => fromPoint(sceneId, src, keys, extraZones);
  const groups = new Map();
  for (const e of exits) {
    const k = plaqueKey(e);
    if (!groups.has(k)) groups.set(k, { key: k, first: e, ys: [] });
    groups.get(k).ys.push(Math.min(from(e.source)[1], H - 56));
  }
  const items = [...groups.values()].map((g) => ({ key: g.key, y: g.ys.reduce((a, b) => a + b, 0) / g.ys.length }));
  if (o.newPlaque) items.push({ key: 'new', y: H });
  const Y = placeY(items);
  const uid = `exit-${(seq += 1)}`;
  const defs = Object.entries(LINK_COLOR).map(([k, c]) => `<marker id="${uid}-${k}" markerUnits="userSpaceOnUse" markerWidth="20" markerHeight="20" viewBox="0 0 10 10" refX="9" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" style="fill:${c}"/></marker>`).join('');
  // Links that meet at one plaque come to their own points of its left edge, in the order of the events top to bottom
  // (owner, 2026-12-22): a click near the plaque picks the link it means. More links than fit with a sensible step
  // share the spread.
  const endY = new Map();
  for (const g of groups.values()) {
    const list = exits.filter((e) => plaqueKey(e) === g.key);
    const n = list.length;
    const step = n > 1 ? Math.min(END_STEP, (END_SPREAD * 2) / (n - 1)) : 0;
    list.forEach((e, i) => endY.set(e, Y[g.key] + (i - (n - 1) / 2) * step));
  }
  const labels = [];
  const lines = exits.map((e, idx) => {
    const k = plaqueKey(e);
    const pulled = o.dragStart?.sel === `${e.source}>${k}`;
    const [ax, ay] = pulled ? o.dragStart.at : from(e.source);
    const [bx, by] = [LINK_END_X, endY.get(e)];
    const sel = o.sel === `${e.source}>${k}` || pulled;
    const dashed = e.when || e.otherwise || e.delayMs ? ' is-cond' : '';
    const lbl = linkMark(e);
    // The mark stands near the middle of its link: links converge on a plaque and start close to each other.
    if (lbl && !pulled) {
      // Neighbouring links alternate the place of their marks, so the marks of close links do not touch.
      const t = idx % 2 ? 0.58 : 0.42;
      const [lx, ly] = [ax + (bx - ax) * t, ay + (by - ay) * t];
      labels.push(`<span class="tb-simed-mscond tb-simed-exitmark" style="left:${(lx / W) * 100}%;top:${(ly / H) * 100}%;--rc:${LINK_COLOR[e.kind]}" title="${esc(`${e.event}: ${linkLabel(e)}`)}">${lbl}</span>`);
    }
    const handles = pulled ? `<circle class="tb-simed-mslink__end" cx="${ax}" cy="${ay}" r="9" style="stroke:var(--ou-accent-default)"/>` : sel ? `<circle class="tb-simed-mslink__end" cx="${ax}" cy="${ay}" r="9" style="stroke:${LINK_COLOR[e.kind]}"/><circle class="tb-simed-mslink__end" cx="${bx - 4}" cy="${by}" r="9" style="stroke:${LINK_COLOR[e.kind]}"/>` : '';
    return `<line class="tb-simed-exitlink__halo" x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}"/><line class="tb-simed-exitlink${pulled ? ' is-drag' : `${dashed}${sel ? ' is-selected' : ''}`}" x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" style="stroke:${pulled ? 'var(--ou-accent-default)' : LINK_COLOR[e.kind]};--rc:${LINK_COLOR[e.kind]}" marker-end="url(#${uid}-${e.kind})"/>${handles}`;
  }).join('');
  // A link being pulled from the port of a zone: dashed, in the accent colour, its head at the plaque it is over.
  let drag = '';
  if (o.drag) {
    const z = boxOf(sceneId, o.drag.from, extraZones);
    const [ax, ay] = [z.x + z.w + 28, z.y + z.h / 2];
    const [bx, by] = o.drag.to ? [LINK_END_X, Y[o.drag.to]] : o.drag.at;
    drag = `<line class="tb-simed-exitlink is-drag" x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" marker-end="url(#${uid}-goto)"/>`;
  }
  const plaques = [...groups.values()].map((g) => {
    const e = g.first;
    const n = g.ys.length;
    const tip = `${plaqueText(e)} · событий: ${n}`;
    const drop = o.drop === g.key ? ' is-drop' : '';
    const selP = (o.sel ?? o.dragStart?.sel)?.endsWith(`>${g.key}`) ? ' is-linked' : '';
    return `<span class="tb-simed-exit tb-simed-exit--${e.kind}${drop}${selP}" style="left:${(PLAQUE_X / W) * 100}%;top:${(Y[g.key] / H) * 100}%" title="${esc(tip)}"${e.kind === 'goto' ? ' role="button" tabindex="0"' : ''}><span class="tb-simed-exit__ico">${ic(PLAQUE_ICON[e.kind], 14)}</span><span class="tb-simed-exit__text">${plaqueText(e)}</span>${n > 1 ? `<span class="tb-simed-exit__count">${n}</span>` : ''}</span>`;
  }).join('');
  const newPlaque = o.newPlaque ? `<span class="tb-simed-exit tb-simed-exit--new${o.drop === 'new' ? ' is-drop' : ''}" style="left:${(PLAQUE_X / W) * 100}%;top:${(Y.new / H) * 100}%"><span class="tb-simed-exit__ico">${ic('plus', 14)}</span><span class="tb-simed-exit__text">Выход на сцену…</span></span>` : '';
  const keyPlaques = keys.map((id, i) => {
    const [cx, cy] = keyAt(i);
    return `<span class="tb-simed-msplaque" style="${box(cx - 96, cy - 28, 192, 56)}" title="Сочетание клавиш сцены"><span class="ou-kbd">${sc.keys.find((k) => k.id === id).keys}</span></span>`;
  }).join('');
  const startDrop = o.dragStart?.over ? (() => {
    const b = boxOf(sceneId, o.dragStart.over, extraZones);
    return `<span class="tb-simed-exits__zonedrop" style="${box(b.x, b.y, b.w, b.h)}"></span>`;
  })() : '';
  const port = o.port ? (() => {
    const z = boxOf(sceneId, o.port, extraZones);
    return `<span class="tb-simed-exitport" style="left:${((z.x + z.w + 28) / W) * 100}%;top:${((z.y + z.h / 2) / H) * 100}%" title="Потяните к выходу, чтобы добавить реакцию «Перейти на сцену»"></span>`;
  })() : '';
  const ent = o.entries === false ? { svg: '', html: '' } : entriesPart(sceneId, uid);
  return `<svg class="tb-simed-overlay" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs>${defs}</defs>${ent.svg}${lines}${drag}</svg>${ent.html}${labels.join('')}${plaques}${newPlaque}${keyPlaques}${startDrop}${port}`;
}

/**
 * «Выходы со сцены» of the scene properties: a row per plaque with the events that lead there and their conditions.
 * @param {string} sceneId
 * @param {Record<string, object>} [over]
 * @param {string} [go] state a click on the first row opens
 * @returns {string}
 */
export function exitsSection(sceneId, over = {}, go = '') {
  const exits = exitsOf(sceneId, over);
  const groups = new Map();
  for (const e of exits) {
    const k = plaqueKey(e);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(e);
  }
  const rows = [...groups.values()].map((list, i) => {
    const e = list[0];
    const how = list.map((x) => `${x.event}${linkLabel(x) ? ` — ${linkLabel(x)}` : ''}`).join('; ');
    const click = i === 0 && go ? ` onclick="showState(null,'${go}')" role="button" tabindex="0"` : '';
    return `<div class="tb-simed-routescene tb-simed-exitrow"${click}><span class="tb-simed-routescene__ico" style="color:${LINK_COLOR[e.kind]}">${ic(PLAQUE_ICON[e.kind], 16)}</span><span class="ou-stack ou-stack--gap-0">${txt(plaqueText(e), 'body-s')}${txt(how, 'caption tone-muted')}</span></div>`;
  }).join('');
  return ff('Выходы со сцены', `<div>${rows || txt('Выходов нет: со сцены нельзя уйти', 'body-s')}</div>`, { desc: 'Выводятся из реакций «Перейти на сцену», «Завершить прогон» и «Провал» событий сцены. Клик по строке выделяет её связь на холсте' });
}

/**
 * Legend of the layer under the canvas. Its marks are deliberately not those of the routes (decision 126, addendum): the
 * routes have colours, flags and entry and exit discs on the second level of the map; the layer of entries and exits is
 * neutral — plaques with scene names, thin grey links, red only for a fail — and lives in the «Сцена» mode only.
 * @returns {string}
 */
export function exitsLegend() {
  const item = (sample, label) => `<span class="tb-simed-maplegend__item">${sample}${label}</span>`;
  const plaque = (icon, cls = '') => `<span class="tb-simed-maplegend__sample"><span style="display:inline-flex;color:${cls || 'var(--ou-fg-default)'}">${ic(icon, 14)}</span></span>`;
  const line = (style) => `<span class="tb-simed-legend" style="border-top-color:var(--ou-neutral-900);${style}"></span>`;
  return `<div class="tb-simed-scenelegend" aria-label="Легенда слоя «Входы и выходы»">${[
    item(plaque('log-in'), 'вход: сцена, откуда приходят'),
    item(plaque('circle-play', 'var(--ou-accent-default)'), 'старт прогона'),
    item(plaque('arrow-right'), 'выход: сцена назначения'),
    item(plaque('circle-x', 'var(--ou-error-default)'), 'провал'),
    item(line(''), 'переход без условия'),
    item(line('border-top-style:dashed'), 'с условием, «иначе» или задержкой'),
  ].join('')}</div>`;
}

/**
 * «Входы на сцену» of the scene properties: a row per scene the run comes from, with its events and their conditions.
 * @param {string} sceneId
 * @returns {string}
 */
export function entriesSection(sceneId) {
  const rows = entriesOf(sceneId).map((en) => `<div class="tb-simed-routescene tb-simed-exitrow"><span class="tb-simed-routescene__ico">${ic(en.from === 'start' ? 'circle-play' : 'log-in', 16)}</span><span class="ou-stack ou-stack--gap-0">${txt(entryText(en), 'body-s')}${txt(entryHow(en), 'caption tone-muted')}</span></div>`).join('');
  return ff('Входы на сцену', `<div>${rows || txt('Входов нет: на сцену нельзя попасть', 'body-s')}</div>`, { desc: 'Сцены, реакции которых ведут сюда. Двойной клик по плашке входа на холсте открывает эту сцену' });
}

/**
 * Inspector of a selected exit link.
 * @param {string} sceneId
 * @param {Exit} e
 * @param {string} [reactionState] state that opens the reaction
 * @returns {string}
 */
export function exitPanel(sceneId, e, reactionState = 'zone-cond') {
  const kvRow = (a, b) => `${txt(a, 'body-s tone-muted')}${txt(b, 'body-s')}`;
  const cond = e.otherwise ? 'ветка «Иначе»: ни одно условие не выполнено' : e.when ? condFull(e.when) : 'нет';
  const rows = [['Событие', e.event], ['Ветка', e.otherwise ? '«Иначе»' : `${e.branch}`], ['Условие', cond], ['Задержка', e.delayMs ? delayText(e) : 'нет'], ['Куда', plaqueText(e)]];
  return `${phead(`${SCENE_TITLE[sceneId]} › Выход`, `${e.event.replace(/^Клик /, '')} → ${plaqueText(e)}`)}
<div class="ou-lgrid ou-lgrid--gap-1" style="grid-template-columns:auto minmax(0,1fr);column-gap:var(--ou-space-4)">${rows.map(([a, b]) => kvRow(a, b)).join('')}</div>
${row(`${btn('Открыть реакцию', { v: 'secondary', s: 's', icon: 'zap', go: reactionState })}${e.kind === 'goto' ? btn(`Открыть сцену «${SCENE_TITLE[e.target]}»`, { v: 'ghost', s: 's', icon: 'arrow-right' }) : ''}${grow}`, 'ou-stack--gap-2 ou-stack--wrap')}
${txt('Связь выводится из реакции. Конец связи, перетащенный на другой выход, меняет сцену назначения в этой же реакции; Delete убирает реакцию «Перейти на сцену» из ветки, остальные реакции ветки остаются.', 'caption tone-muted')}`;
}

