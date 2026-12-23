/**
 * @module gen-simed/map2
 * @description The scene map laid out as a process diagram (owner remark 2026-10-17: «мешанина»): the main path is
 * one straight line left to right, loops of the document card sit above it, branches below. The map has two views
 * that never mix (decision 126, addendum 2026-12-14): «Маршруты» — a line between two cards is a transition of a
 * declared route (decision 81); «Переходы» — a line is every move between two scenes the reactions make, neutral,
 * derived from the reactions, without route colours.
 */
import { S, V, SCENE_TITLE, IMG, MEDIA, ic, txt, zt, endOf, endsOf, ROUTES } from './lib.mjs';
import { exitsOf, entriesOf } from './exits.mjs';

const COLW = 280;
const ROWH = 248;
const NW = 208;
const NH = 184;
const X0 = 32;
const Y0 = 48;
/** Map size in px. */
// Room to the right of the last column for the finale of the device (decision 87).
export const MAP2_W = X0 * 2 + COLW * 10 + NW + 240;
export const MAP2_H = Y0 + ROWH * 2 + NH + 40;

/** Rows: 0 — loops above the main path, 1 — the main path, 2 — branches. */
const POS = {
  'form-exec': [2, 0], 'form-dir': [3, 0],
  'form-dir-sel-0': [4, 0], 'form-dir-sel-1': [5, 0], 'form-dir-sel-2': [6, 0], 'form-dir-sel-3': [7, 0], 'form-dir-sel-4': [8, 0],
  home: [0, 1], list: [1, 1], form: [2, 1], 'form-confirm': [9, 1], done: [10, 1],
  outgoing: [0, 2], 'list-menu': [1, 2], 'list-delete': [3, 2], deleted: [4, 2],
};
const x0 = (id) => X0 + POS[id][0] * COLW;
const y0 = (id) => Y0 + POS[id][1] * ROWH;
const L = (id, off = 0) => [x0(id), y0(id) + NH / 2 + off];
const R = (id, off = 0) => [x0(id) + NW, y0(id) + NH / 2 + off];
const T = (id, off = 0) => [x0(id) + NW / 2 + off, y0(id)];
const B = (id, off = 0) => [x0(id) + NW / 2 + off, y0(id) + NH];
/**
 * Ports of a transition between two cards: down when the cards share a column, otherwise right to left.
 * @param {string} a
 * @param {string} b
 * @param {number} [off]
 * @returns {{pa: number[], pb: number[], sa: string, sb: string}}
 */
const ports = (a, b, off = 0) => (POS[a][0] === POS[b][0]
  ? { pa: B(a, off), pb: T(b, off), sa: 'b', sb: 't' }
  : { pa: R(a, off), pb: L(b, off), sa: 'r', sb: 'l' });
/** Unit direction out of a port side. */
const DIR = { r: [1, 0], l: [-1, 0], t: [0, -1], b: [0, 1] };

/**
 * A straight line when the ports face each other on one axis, otherwise a smooth curve that leaves and enters
 * perpendicular to the card sides — never a hook or an angled polyline.
 * @returns {{d: string, mid: number[], horiz: boolean}}
 */
function curve(a, sa, b, sb) {
  if ((a[1] === b[1] && sa === 'r' && sb === 'l') || (a[0] === b[0] && 'tb'.includes(sa) && 'tb'.includes(sb) && sa !== sb)) {
    return { d: `M ${a[0]} ${a[1]} L ${b[0]} ${b[1]}`, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], horiz: a[1] === b[1] };
  }
  const k = Math.max(48, Math.min(160, (Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1])) / 2.5));
  const c1 = [a[0] + DIR[sa][0] * k, a[1] + DIR[sa][1] * k];
  const c2 = [b[0] + DIR[sb][0] * k, b[1] + DIR[sb][1] * k];
  const mid = [(a[0] + 3 * c1[0] + 3 * c2[0] + b[0]) / 8, (a[1] + 3 * c1[1] + 3 * c2[1] + b[1]) / 8];
  return { d: `M ${a[0]} ${a[1]} C ${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${b[0]} ${b[1]}`, mid, horiz: true };
}
let mapSeq = 0;
/** The optimum is the cheapest declared route (decision 82): «Сохранение клавишами», C(r) = 10,5. */
const OPT_ROUTE = ROUTES.find((r) => r.id === 'keys');
const OPT_NODES = new Set(OPT_ROUTE.scenes);

/**
 * End tags of a scene card.
 * @param {string} id
 * @returns {string}
 */
function tags(id) {
  if (id === 'home') return '<span class="ou-tag ou-tag--accent ou-tag--s">старт</span>';
  return '';
}

/**
 * Filter of the «Переходы» view: which moves stay on the map. A move is plain (no condition, not in «Иначе», not delayed)
 * or conditional; a line stays when both its scenes are in shown stages and it keeps at least one move.
 * `drop` takes moves out as if their reactions were not written yet — only to draw a dead end and an unreachable scene
 * in the sketch: `[from, to]`, `'*'` for any scene.
 * @typedef {{plain?: boolean, cond?: boolean, hiddenScenes?: string[], drop?: string[][]}} TransFilter
 */

/** True when a move survives `drop` of a filter. */
const kept = (drop = [], from, to) => !drop.some(([f, t]) => (f === '*' || f === from) && (t === '*' || t === to));

/** A scene ends the run with the finale: «Завершить прогон» on entering or on any event of it. */
const isFinale = (id) => endsOf(id).some((x) => x.kind === 'finish') || exitsOf(id).some((x) => x.kind === 'finish');

/**
 * Reachability of the device, the same the checks of subsection 2.6 compute: `reach` — scenes reachable from the start;
 * `live` — scenes from which the run reaches an end (the finale, a fail on entering, a fail by an action).
 * @param {string[][]} [drop] moves taken out, see {@link TransFilter}
 * @returns {{reach: Set<string>, live: Set<string>}}
 */
function flow(drop) {
  const next = new Map(V.scenes.map((sc) => [sc.id, exitsOf(sc.id).filter((e) => e.kind === 'goto' && kept(drop, sc.id, e.target)).map((e) => e.target)]));
  const reach = new Set([V.start]);
  for (const q = [V.start]; q.length;) for (const t of next.get(q.shift()) ?? []) if (!reach.has(t)) { reach.add(t); q.push(t); }
  const ends = (id) => endOf(id) || isFinale(id) || exitsOf(id).some((e) => e.kind === 'fail');
  const live = new Set(V.scenes.map((sc) => sc.id).filter(ends));
  for (let grew = true; grew;) {
    grew = false;
    for (const [id, ts] of next) if (!live.has(id) && ts.some((t) => live.has(t))) { live.add(id); grew = true; }
  }
  return { reach, live };
}

/** True when a move is under a condition, in «Иначе» or delayed. */
const isCond = (e) => !!(e.when || e.otherwise || e.delayMs);

/**
 * Moves between scenes made by the reactions, one line per pair of scenes: `a→b`, `b→a` or both ways. A line is dashed
 * when every move of the pair is under a condition, in «Иначе» or delayed. Moves of a scene to itself are not lines.
 * @param {TransFilter} [f]
 * @returns {Array<{a: string, b: string, ab: object[], ba: object[]}>}
 */
export function transitionPairs(f = {}) {
  const { plain = true, cond = true, hiddenScenes = [], drop = [] } = f;
  const map = new Map();
  for (const sc of V.scenes) {
    if (hiddenScenes.includes(sc.id)) continue;
    for (const e of exitsOf(sc.id).filter((x) => x.kind === 'goto' && x.target !== sc.id && !hiddenScenes.includes(x.target) && kept(drop, sc.id, x.target) && (isCond(x) ? cond : plain))) {
      const [a, b] = [sc.id, e.target].sort();
      const key = `${a}|${b}`;
      if (!map.has(key)) map.set(key, { a, b, ab: [], ba: [] });
      map.get(key)[sc.id === a ? 'ab' : 'ba'].push(e);
    }
  }
  return [...map.values()];
}

/**
 * A polyline with rounded corners: right angles only, so a line never hooks into a card.
 * @param {number[][]} pts
 * @returns {string}
 */
function roundPath(pts) {
  const p = pts.filter((pt, i) => i === 0 || pt[0] !== pts[i - 1][0] || pt[1] !== pts[i - 1][1]);
  let d = `M ${p[0][0]} ${p[0][1]}`;
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]];
    const r = Math.min(12, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2, Math.hypot(c[0] - b[0], c[1] - b[1]) / 2);
    const u = (q) => { const l = Math.hypot(q[0], q[1]) || 1; return [q[0] / l, q[1] / l]; };
    const i1 = u([b[0] - a[0], b[1] - a[1]]);
    const o1 = u([c[0] - b[0], c[1] - b[1]]);
    d += ` L ${b[0] - i1[0] * r} ${b[1] - i1[1] * r} Q ${b[0]} ${b[1]} ${b[0] + o1[0] * r} ${b[1] + o1[1] * r}`;
  }
  const z = p[p.length - 1];
  return `${d} L ${z[0]} ${z[1]}`;
}

/**
 * Lines of the «Переходы» view, drawn at right angles with rounded corners. Neighbours in a row meet side to side.
 * Every other line leaves the bottom of the upper card, runs along its own lane in the gap under that row and enters
 * the other card from the bottom (the same row) or from the top (the row below). Lanes are shared by lines whose spans
 * do not overlap; lines within one row take the lanes nearer to it, lines to the row below the deeper ones. Ends on a
 * side are ordered by direction and lane, so the lines nest instead of crossing.
 * @param {string} uid marker id prefix
 * @param {{selScene?: string, selPair?: string, transFilter?: TransFilter}} o
 * @returns {string}
 */
function transitionLines(uid, o) {
  const cx = (id) => x0(id) + NW / 2;
  const geo = transitionPairs(o.transFilter).map((p) => {
    const [ca, ra] = POS[p.a];
    const [cb, rb] = POS[p.b];
    if (ra === rb && Math.abs(ca - cb) === 1) {
      const [from, to] = ca < cb ? [p.a, p.b] : [p.b, p.a];
      return { p, from, to, sa: 'r', sb: 'l' };
    }
    const [from, to] = ra < rb || (ra === rb && ca < cb) ? [p.a, p.b] : [p.b, p.a];
    return { p, from, to, sa: 'b', sb: ra === rb ? 'b' : 't', row: POS[from][1] };
  });
  // Lanes per gap: the gap is under the upper row of a line.
  const gaps = new Map();
  for (const g of geo.filter((x) => x.sa === 'b')) {
    g.lo = Math.min(cx(g.from), cx(g.to)) - NW / 2;
    g.hi = Math.max(cx(g.from), cx(g.to)) + NW / 2;
    if (!gaps.has(g.row)) gaps.set(g.row, []);
    gaps.get(g.row).push(g);
  }
  for (const [row, list] of gaps) {
    const lanes = [];
    const place = (items, base) => {
      items.sort((a, b) => (a.hi - a.lo) - (b.hi - b.lo));
      for (const g of items) {
        let i = base;
        while (lanes[i]?.some((h) => !(g.hi <= h.lo || g.lo >= h.hi))) i++;
        (lanes[i] ??= []).push(g);
        g.lane = i;
      }
    };
    place(list.filter((g) => g.sb === 'b'), 0);
    place(list.filter((g) => g.sb === 't'), lanes.length);
    const top = Y0 + row * ROWH + NH;
    const h = row === 2 ? 36 : ROWH - NH;
    list.forEach((g) => { g.laneY = top + (h * (g.lane + 1)) / (lanes.length + 1); });
  }
  // Ends on each side of a card.
  const sides = new Map();
  const put = (id, side, other, g, end) => {
    const k = `${id}:${side}`;
    if (!sides.has(k)) sides.set(k, []);
    sides.get(k).push({ id, other, g, end });
  };
  geo.forEach((g) => { put(g.from, g.sa, g.to, g, 'a'); put(g.to, g.sb, g.from, g, 'b'); });
  for (const [k, list] of sides) {
    const side = k.split(':')[1];
    const key = (it) => {
      if (side === 'l' || side === 'r') return POS[it.other][1];
      const dir = Math.sign(cx(it.other) - cx(it.id));
      // A deeper lane is the outer one: leftmost among the lines going left, rightmost among those going right.
      return dir < 0 ? -1000 - it.g.lane : dir > 0 ? 1000 + it.g.lane : 0;
    };
    list.sort((x, y) => key(x) - key(y));
    const span = Math.min((side === 'l' || side === 'r' ? NH : NW) - 48, 20 * (list.length - 1));
    list.forEach((it, i) => { it.g[`off${it.end}`] = list.length > 1 ? -span / 2 + (span * i) / (list.length - 1) : 0; });
  }
  const point = (id, side, off) => ({ r: R, l: L, t: T, b: B })[side](id, off);
  return geo.map((g) => {
    const pa = point(g.from, g.sa, g.offa);
    const pb = point(g.to, g.sb, g.offb);
    const mx = (pa[0] + pb[0]) / 2;
    const d = g.sa === 'r' ? roundPath([pa, [mx, pa[1]], [mx, pb[1]], pb]) : roundPath([pa, [pa[0], g.laneY], [pb[0], g.laneY], pb]);
    const { p } = g;
    const all = [...p.ab, ...p.ba];
    const cond = all.every(isCond);
    // Arrowheads tell the direction: at the end for moves from→to, at the start for moves back.
    const fwd = (g.from === p.a ? p.ab : p.ba).length;
    const back = (g.from === p.a ? p.ba : p.ab).length;
    const key = `${p.a}|${p.b}`;
    const touches = o.selScene && (p.a === o.selScene || p.b === o.selScene);
    const state = o.selPair ? (key === o.selPair ? ' is-selected' : ' is-faded') : o.selScene ? (touches ? ' is-hl' : ' is-faded') : '';
    const tip = `${SCENE_TITLE[p.a]} ⇄ ${SCENE_TITLE[p.b]}: ${all.length} ${all.length === 1 ? 'событие' : all.length < 5 ? 'события' : 'событий'}`;
    return `<path class="tb-simed-transline${cond ? ' is-cond' : ''}${state}" d="${d}"${fwd ? ` marker-end="url(#tb-arr2-${uid}-trans)"` : ''}${back ? ` marker-start="url(#tb-arr2-${uid}-trans)"` : ''}><title>${tip}</title></path>`;
  }).join('');
}

/**
 * The map.
 * @param {{opt?: boolean, chooser?: boolean}} [o]
 * @returns {string}
 */
export function mapView2(o = {}) {
  // Marker ids are unique per map: a reference into a hidden state of the page draws no arrowhead.
  const uid = `m${++mapSeq}`;
  // The map always draws route layers (decisions 81, 84): there is no other view of it any more.
  const trans = o.view === 'transitions';
  o = { routes: !trans, ...o };
  const lanes = [[0, 2, 'Начало работы'], [2, 7, 'Регистрация'], [9, 2, 'Сохранение']]
    .map(([c, n, t]) => `<div class="tb-simed-lane" style="left:${X0 + c * COLW - 16}px;width:${n * COLW}px">${txt(t, 'caption w-semibold tone-muted')}</div>`).join('');
  const colors = { path: 'var(--ou-accent-default)', alt: 'var(--ou-accent-default)', trap: 'var(--ou-error-default)', finish: 'var(--ou-fg-muted)', trans: 'var(--ou-fg-default)' };
  // A marker per route colour too: a route's own fail arrow ends in its colour.
  for (const r of ROUTES) colors[`route-${r.id}`] = r.color;
  const markers = Object.entries(colors).map(([r, c]) => `<marker id="tb-arr2-${uid}-${r}" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="14" markerHeight="14" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" style="fill:${c}"/></marker>`).join('');
  // Every line is a transition of a route (decision 81) and the route layers draw them; only a new arrow is extra.
  const es = ''
    // A new arrow being drawn: in the colour of its route once the route is known.
    + (o.link ? (() => {
      const r = ROUTES.find((x) => x.id === o.link.route);
      const { d } = curve(R(o.link.from), 'r', L(o.link.to), 'l');
      return `<path class="tb-simed-edge tb-simed-edge--draft"${r ? ` style="stroke:${r.color}"` : ''} d="${d}" marker-end="url(#tb-arr2-${uid}-${r ? `route-${r.id}` : 'path'})"/>`;
    })() : '');
  // Stage of each scene, as the lanes show it (illustrative).
  const STAGE = (id) => ({ home: 1, outgoing: 1, list: 1, 'list-menu': 1, 'form-confirm': 3, done: 3 })[id] === 1 ? 'Начало работы' : ({ 'form-confirm': 3, done: 3 })[id] ? 'Сохранение' : 'Регистрация';
  // Milestones of the shown routes inside a scene: a line of the card text, a dot of the route colour and the count.
  const marksLine = (id) => {
    // «Переходы»: how many scenes lead here and where the scene leads, instead of the milestones of the routes.
    // The ends of the run are named instead of «выходов 0»: the finale (a «Завершить прогон» reaction) and a fail on
    // entering. The warning colour marks the same scenes as the checks of subsection 2.6 (owner, 2026-12-14): a dead end —
    // from a scene reachable from the start the run reaches neither the finale nor a fail; unreachable — no way from the
    // start. Reachability, not a zero: a loop of two scenes with no way out is a dead end too.
    if (trans) {
      const drop = o.transFilter?.drop;
      const ins = entriesOf(id).filter((x) => x.from !== 'start' && kept(drop, x.from, id)).length;
      const outs = new Set(exitsOf(id).filter((x) => x.kind === 'goto' && x.target !== id && kept(drop, id, x.target)).map((x) => x.target)).size;
      const end = endOf(id) === 'fail' ? 'провал при входе' : isFinale(id) ? 'финал' : '';
      const { reach, live } = flow(drop);
      const warn = (t, tip) => `<span class="tb-simed-card__warn" title="${tip}">${ic('triangle-alert', 12)}${t}</span>`;
      const inText = `входов ${ins}`;
      const outText = end && !outs ? end : `выходов ${outs}${end ? ` · ${end}` : ''}`;
      const inPart = reach.has(id) ? inText : warn(inText, 'Недостижима: от старта сюда не ведёт ни один путь');
      const outPart = !reach.has(id) || live.has(id) ? outText : warn(outText, 'Тупик: отсюда не дойти ни до финала, ни до провала');
      return `<div class="tb-simed-card__meta" title="Сцены, откуда приходят, и сцены, куда ведут реакции">${inPart} · ${outPart}</div>`;
    }
    if (!o.routes || id !== 'form') return '';
    const shown = ROUTES.filter((r) => !(o.routesOff ?? []).includes(r.id));
    return shown.length ? `<div class="tb-simed-card__meta tb-simed-card__marks" title="Вехи маршрутов в сцене. Двойной клик — открыть сцену">вехи:${shown.map((r) => `<span class="tb-simed-card__mark"><span style="background:${r.color}"></span>${r.marks}</span>`).join('')}</div>` : '';
  };
  const node = (id) => {
    const faded = o.opt && !OPT_NODES.has(id);
    const sc = S[id];
    const title = SCENE_TITLE[id];
    // The preview is the scene as the participant sees it: the topmost full-screen layer (a dialog over the base).
    const full = sc.elements.filter((e) => MEDIA[e.media].w >= 1920 && !e.hidden);
    const img = IMG((full[full.length - 1] ?? sc.elements[0]).media);
    // An end on entering the scene is an icon in the top right corner of the card (owner, 2026-10-18).
    const end = endOf(id);
    const status = end === 'fail' ? `<span class="tb-simed-card__status" role="img" aria-label="Провал при входе" title="Провал при входе" style="color:var(--ou-error-default)">${ic('circle-x', 20)}</span>`
      // The finale is a reaction «Завершить прогон» on any event of the scene, not only on entering (decision 87).
      : endsOf(id).some((x) => x.kind === 'finish') ? `<span class="tb-simed-card__status" role="img" aria-label="Финал устройства: исход по проверкам цели" title="Финал устройства: исход по проверкам цели" style="color:var(--ou-fg-muted)">${ic('circle-stop', 20)}</span>`
      : id === 'home' ? `<span class="tb-simed-card__status" role="img" aria-label="Старт" title="Старт" style="color:var(--ou-accent-default)">${ic('circle-play', 20)}</span>` : '';
    const counts = [[(sc.zones ?? []).length, 'зон'], [(sc.fields ?? []).length, 'полей'], [(sc.keys ?? []).length, 'сочетаний']].filter(([n]) => n).map(([n, w]) => `${w} ${n}`).join(' · ');
    const details = counts || 'нет зон';
    const start = '';
    const cls = `ou-card ou-card--outlined tb-simed-node tb-simed-card${faded ? ' is-faded' : ''}${o.sel === id || o.link?.from === id || (trans && o.selScene === id) ? ' is-selected' : ''}${trans && o.selScene && o.selScene !== id && !transitionPairs().some((p) => (p.a === id && p.b === o.selScene) || (p.b === id && p.a === o.selScene)) ? ' is-faded' : ''}${o.link?.to === id ? ' is-drop' : ''}`;
    const ports = o.link?.from === id || o.sel === id ? '<span class="tb-simed-port tb-simed-port--t"></span><span class="tb-simed-port tb-simed-port--r"></span><span class="tb-simed-port tb-simed-port--b"></span><span class="tb-simed-port tb-simed-port--l"></span>' : '';
    return `<div class="${cls}" style="left:${x0(id)}px;top:${y0(id)}px;width:${NW}px;height:${NH}px"><div class="tb-simed-card__preview"><img class="tb-simed-card__img" src="${img}" alt="" />${status}</div>${ports}<div class="tb-simed-card__body"><div class="tb-simed-card__title">${title}</div><div class="tb-simed-card__sub">${start}<span>${STAGE(id)}</span></div><div class="tb-simed-card__meta">${details}</div>${marksLine(id)}</div></div>`;
  };
  const nodes = Object.keys(POS).map(node).join('');
  // A fail by an action inside the scene (owner, 2026-10-18): the fail icon twice the size of the card corner one, a red
  // arrow to it from the card, labelled with where the fail comes from. A fail on entering is the corner icon only.
  const failOut = (id, label, off = 0, len = 200, route) => {
    const [px, py] = R(id, off);
    const [mx, my] = [px + len + 20, py];
    const tip = route ? `Провал в маршруте «${route.title}» · ${label}` : `Провал · ${label}`;
    const color = route ? ` style="stroke:${route.color}"` : '';
    const arrow = `<path class="tb-simed-edge tb-simed-edge--trap"${color} d="M ${px} ${py} L ${mx - 22} ${my}" marker-end="url(#tb-arr2-${uid}-${route ? `route-${route.id}` : 'trap'})"/><text class="tb-simed-edge__lbl" x="${px + 8}" y="${py - 8}" text-anchor="start">${label}</text>`;
    return { svg: arrow, html: `<span class="tb-simed-failout${o.opt ? ' is-faded' : ''}" style="left:${mx}px;top:${my}px${route ? `;color:${route.color}` : ''}" role="img" aria-label="${tip}" title="${tip}">${ic('circle-x', 40)}</span>` };
  };
  // Fails stay on every map view, routes mode included: they are not a property of a route (owner, 2026-10-18).
  // A route's own trap: the arrow in the route colour, only while its layer is on.
  const routeFails = o.routes ? ROUTES.filter((r) => !(o.routesOff ?? []).includes(r.id)).flatMap((r) => (r.fails ?? []).map((f) => failOut(f.scene, f.label, 56, 200, r))) : [];
  // The finale of the device (decision 87): one per device, so one such arrow on the map — the pair of the start; neutral,
  // shown with any layers. Its label names the events that end the run.
  const finaleScene = Object.keys(POS).find((id) => endsOf(id).some((x) => x.kind === 'finish'));
  const finaleOut = (() => {
    if (!finaleScene) return null;
    const src = endsOf(finaleScene).filter((x) => x.kind === 'finish').map((x) => (x.source === 'scene' ? 'при входе на сцену' : zt(x.source))).join(', ');
    const [px, py] = R(finaleScene);
    const [mx, my] = [px + 200, py];
    const tip = `Финал устройства · ${src}`;
    return { svg: `<path class="tb-simed-edge" style="stroke:var(--ou-fg-muted)" d="M ${px} ${py} L ${mx - 22} ${my}" marker-end="url(#tb-arr2-${uid}-finish)"/><text class="tb-simed-edge__lbl" x="${px + 8}" y="${py - 8}" text-anchor="start">${src}</text>`, html: `<span class="tb-simed-failout" data-wf-demo style="left:${mx}px;top:${my}px;color:var(--ou-fg-muted)" role="img" aria-label="${tip}" title="${tip}">${ic('circle-stop', 40)}</span>` };
  })();
  // A fail is an outcome of an action, not a move between scenes (owner, 2026-12-14): the «Переходы» view has no fail
  // arrows; a fail on entering stays a mark of the card, as a property of the scene.
  // «Переходы» shows the ends of the run as marks of the cards only: an arrow out of a card reads as a move.
  const ends = trans ? [] : [failOut('form', 'Отмена, если поля заполнены', -56), ...routeFails, ...(finaleOut ? [finaleOut] : [])];
  // Route layers (owner, 2026-10-18): each switched-on route in its colour, side by side with a fixed offset so two
  // routes never lie on one line; a hollow circle where the route enters a scene, a filled one where it leaves.
  const on = o.routes ? ROUTES.filter((r) => !(o.routesOff ?? []).includes(r.id)) : [];
  const routeSvg = on.map((r, i) => {
    const off = (i - (on.length - 1) / 2) * 14;
    // «Подсветить оптимум» (decision 84): the optimum route stands out, every other route fades.
    const state = o.opt ? (r.id === OPT_ROUTE.id ? ' is-hl' : ' is-faded') : '';
    return r.scenes.slice(1).map((b, k) => {
      const a = r.scenes[k];
      const { pa, pb, sa, sb } = ports(a, b, off);
      const { d } = curve(pa, sa, pb, sb);
      // A selected transition of a route: thicker, its ends can be dragged to another card.
      const sel = o.selEdge?.route === r.id && o.selEdge.key === `${a}>${b}`;
      const ends = sel ? `<circle class="tb-simed-edge__end" cx="${pa[0]}" cy="${pa[1]}" r="14" style="stroke:${r.color}"/><circle class="tb-simed-edge__end" cx="${pb[0]}" cy="${pb[1]}" r="14" style="stroke:${r.color}"/>` : '';
      // The rest of the route keeps its full strength while a transition is selected (owner, 2026-12-12): a faded route
      // is barely visible at the fitted scale; the selection stands out by its width and end markers alone.
      const dim = state;
      return `<path class="tb-simed-routeline${dim}${sel ? ' is-selected' : ''}" style="stroke:${r.color}" d="${d}"/><circle class="tb-simed-routedot${state}" cx="${pa[0]}" cy="${pa[1]}" r="6" style="fill:${r.color};stroke:${r.color}"/><circle class="tb-simed-routedot${state}" cx="${pb[0]}" cy="${pb[1]}" r="6" style="fill:var(--ou-bg-elevated);stroke:${r.color}"/>${ends}`;
    }).join('');
  }).join('');
  // Milestones inside a scene: a counter per route on the card, in the route colour; double click opens the scene.
  const routeMarks = '';
  const endSvg = ends.map((e) => e.svg).join('');
  const endHtml = ends.map((e) => e.html).join('');
  const chooser = o.chooser ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Какое действие" style="position:absolute;left:${x0('form') + NW + 40}px;top:${Y0 + ROWH + NH / 2 + 16}px;z-index:5">
<div class="ou-menu__head"><div class="ou-menu__head-text"><div class="ou-menu__head-title">Карточка → подтверждение</div><div class="ou-menu__head-meta">5 действий · переход маршрута «Меню „Файл“»</div></div></div>
${[['mouse-pointer-click', 'Сохранить и закрыть', 'мышь'], ['keyboard', 'Сохранить и закрыть', 'клавиатура'], ['mouse-pointer-click', 'Сохранить', 'мышь'], ['keyboard', 'Сохранить', 'клавиатура'], ['keyboard', 'Ctrl+S', 'сочетание']]
    .map(([i, t, m]) => `<button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic(i, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${t}</span></span><span class="ou-menu__item-meta">${m}</span></button>`).join('')}
</div>` : '';
  const map = `<div class="tb-simed-map" style="width:${MAP2_W}px;height:${MAP2_H}px">${lanes}<svg class="tb-simed-map__edges" width="${MAP2_W}" height="${MAP2_H}" viewBox="0 0 ${MAP2_W} ${MAP2_H}" aria-hidden="true"><defs>${markers}</defs>${es}${endSvg}${routeSvg}${trans ? transitionLines(uid, o) : ''}</svg>${nodes}${endHtml}${routeMarks}${o.zoom100 ? chooser : ''}</div>`;
  // Minimap: every scene as a block, the visible area as a frame; drag the frame or click to move the view.
  const vp = o.zoom100 ? [0, 0, 1120, 500] : [0, 0, MAP2_W, MAP2_H];
  const blocks = Object.keys(POS).map((id) => `<rect x="${x0(id)}" y="${y0(id)}" width="${NW}" height="${NH}" rx="8" class="tb-simed-minimap__node${OPT_NODES.has(id) && o.opt ? ' is-hl' : ''}"/>`).join('');
  // A narrow field (card 10.38): the legend in two columns and the minimap do not fit side by side — the minimap goes up.
  const mini = o.minimap === false ? '' : `<div class="ou-card ou-card--outlined tb-simed-minimap${o.miniTop ? ' tb-simed-minimap--top' : ''}" aria-label="Миникарта"><svg viewBox="0 0 ${MAP2_W} ${MAP2_H}" preserveAspectRatio="xMidYMid meet">${blocks}<rect class="tb-simed-minimap__view" x="${vp[0]}" y="${vp[1]}" width="${vp[2]}" height="${vp[3]}"/></svg></div>`;
  const view = o.zoom100
    ? `<div class="tb-simed-mapscroll">${map}</div>`
    : `<svg class="wf-simed__mapfit tb-simed-mapfit--overlays" viewBox="-24 -24 ${MAP2_W + 48} ${MAP2_H + 48}" preserveAspectRatio="xMidYMid meet"><foreignObject style="overflow:visible" x="0" y="0" width="${MAP2_W}" height="${MAP2_H}">${map}</foreignObject></svg>`;
  // Legend (owner, 2026-10-18): lines, then marks; every row is a sample and a word, the same sample as on the map.
  const mark = (icon, color, label) => `<span class="tb-simed-maplegend__item"><span class="tb-simed-maplegend__ico" style="color:${color}">${ic(icon, 14)}</span>${label}</span>`;
  const failLeg = `<span class="tb-simed-maplegend__item"><span class="tb-simed-maplegend__sample"><span class="tb-simed-legend tb-simed-legend--trap tb-simed-legend--short"></span><span style="display:inline-flex;color:var(--ou-error-default)">${ic('circle-x', 14)}</span></span>провал по действию на сцене</span>`;
  // Legends explain what is drawn and nothing else — no switches, no ratings (owner, 2026-10-18).
  const line = (cls, label, style = '') => `<span class="tb-simed-maplegend__item"><span class="tb-simed-legend ${cls}"${style}></span>${label}</span>`;
  const corner = `${mark('circle-play', 'var(--ou-accent-default)', 'старт')}${mark('circle-x', 'var(--ou-error-default)', 'провал при входе на сцену')}${mark('circle-stop', 'var(--ou-fg-muted)', 'сцена финала')}`;
  const shownRoutes = ROUTES.filter((r) => !(o.routesOff ?? []).includes(r.id));
  // The optimum is the cheapest declared route (decision 82); the other routes fade while it is highlighted.
  const optLeg = o.opt ? line('tb-simed-legend--opt', `оптимум — маршрут «${OPT_ROUTE.title}»`, ` style="border-top-color:${OPT_ROUTE.color}"`) + line('tb-simed-legend--faded', 'другие маршруты') : '';
  // Lines on the map are route transitions only (decision 81): no «лишний шаг», no «ошибочный путь».
  const legend = `<div class="ou-card ou-card--outlined tb-simed-maplegend tb-simed-maplegend--cols" aria-label="Легенда">${optLeg}${shownRoutes.map((r) => line('', r.title, ` style="border-top-color:${r.color}"`)).join('')}<span class="tb-simed-maplegend__item"><span class="tb-simed-routedot-sample"></span>вход маршрута в сцену</span><span class="tb-simed-maplegend__item"><span class="tb-simed-routedot-sample is-filled"></span>выход маршрута из сцены</span>${failLeg.replace('провал по действию на сцене', 'провал по действию')}<span class="tb-simed-maplegend__item"><span class="tb-simed-maplegend__sample"><span class="tb-simed-legend tb-simed-legend--short" style="border-top-color:var(--ou-fg-muted)"></span><span style="display:inline-flex;color:var(--ou-fg-muted)">${ic('circle-stop', 14)}</span></span>финал устройства: исход по проверкам цели</span><span class="tb-simed-maplegend__item"><span class="tb-simed-maplegend__ico"><span class="tb-simed-card__mark"><span style="background:var(--ou-fg-muted)"></span>3</span></span>вехи: число вех маршрута в сцене</span>${corner}</div>`;
  // The legend of «Переходы»: its own marks only, nothing of the routes (decision 126, addendum).
  const transLegend = `<div class="ou-card ou-card--outlined tb-simed-maplegend tb-simed-maplegend--cols" aria-label="Легенда">${line('tb-simed-legend--arrow', 'переход реакции: стрелка — куда')}${line('', 'с условием, «иначе» или задержкой', ' style="border-top-color:var(--ou-fg-default);border-top-style:dashed"')}<span class="tb-simed-maplegend__item"><span class="tb-simed-maplegend__ico">${txt('1 · 2', 'caption')}</span>входов · выходов сцены; у конца прогона — «финал» или «провал при входе»</span><span class="tb-simed-maplegend__item"><span class="tb-simed-maplegend__ico"><span class="tb-simed-card__warn">${ic('triangle-alert', 12)}0</span></span>тупик или недостижимая сцена</span>${corner}</div>`;
  // A menu is chrome, not part of the diagram: at a fitted scale it is drawn over the map at its own size.
  const item = (icon, title, meta = '') => `<button type="button" class="ou-menu__item" role="menuitem"><span class="ou-menu__item-ico">${ic(icon, 16)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${title}</span></span><span class="ou-menu__item-meta">${meta}</span></button>`;
  // A new arrow on the whole map (decision 81): first the route it belongs to; the map then switches to that route.
  const routeMenu = o.linkRouteMenu ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Для какого маршрута" style="position:absolute;left:30%;top:36%;z-index:5;min-width:var(--wf-size-280)"><div class="ou-menu__head"><div class="ou-menu__head-text"><div class="ou-menu__head-title">Для какого маршрута</div><div class="ou-menu__head-meta">Входящие · меню «Файл» → Входящие · удалить?</div></div></div>${ROUTES.map((r) => `<button type="button" class="ou-menu__item" role="menuitem"${r.id === 'file' ? ` onclick="showState(null,'map-link-action')"` : ''}><span class="tb-simed-layer__swatch" style="background:${r.color}"></span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${r.title}</span></span></button>`).join('')}</div>` : '';
  const linkRoute = ROUTES.find((r) => r.id === o.link?.route);
  // Actions whose reaction already leads into the target (decision 116): `o.linkMenu.lead` lists them as
  // [icon, title, meta, go]; without them the group says there are none.
  const lead = o.linkMenu?.lead ?? [];
  const leadHtml = lead.length
    ? lead.map(([icon, title, meta, go]) => item(icon, title, meta).replace('role="menuitem"', `role="menuitem"${go ? ` onclick="showState(null,'${go}')"` : ''}`)).join('')
    : '<div class="ou-menu__item is-disabled" role="menuitem" aria-disabled="true"><span class="ou-menu__item-text"><span class="ou-menu__item-title">Таких действий на сцене нет</span></span></div>';
  const linkTo = SCENE_TITLE[o.link?.to];
  const linkMenu = o.linkMenu ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Действие для перехода" style="position:absolute;left:30%;top:4%;z-index:5"><div class="ou-menu__head"><div class="ou-menu__head-text"><div class="ou-menu__head-title">Действие для перехода</div><div class="ou-menu__head-meta">${SCENE_TITLE[o.link.from]} → ${linkTo}${linkRoute ? ` · маршрут «${linkRoute.title}»` : ''}</div></div></div><div class="ou-menu__label">Ведут в «${linkTo}»</div>${leadHtml}<div class="ou-menu__divider" role="separator"></div><div class="ou-menu__label">Создать</div>${item('square-dashed-mouse-pointer', 'Новая зона…')}${item('keyboard', 'Новое сочетание клавиш…')}<div class="ou-menu__divider" role="separator"></div><div style="white-space:normal;max-width:var(--wf-size-280);padding:var(--ou-space-1) var(--ou-space-3)"><span class="ou-text ou-text--caption ou-text--tone-muted">Действия, которые ведут в другие сцены, здесь не предлагаются: их переход меняют в реакциях сцены</span></div></div>` : '';
  const overMenu = !o.zoom100 && o.chooser ? chooser.replace(/style="position:absolute;left:[^"]*"/, 'style="position:absolute;left:46%;top:44%;z-index:5"') : '';
  // With the minimap up (card 10.38) the legend takes the width of the field: two columns side by side.
  const leg = (trans ? transLegend : legend).replace('tb-simed-maplegend--cols"', `tb-simed-maplegend--cols${o.miniTop ? ' tb-simed-maplegend--wide' : ''}"`);
  return `<div class="wf-simed__view wf-simed__view--map">${view}${overMenu}${routeMenu}${linkMenu}${leg}${mini}</div>`;
}

