/**
 * @module gen-simed/scroll
 * @description Step 10 of the «Сценарий в ИС» track: scrolling (v2-design.md, subsection 1.4; decisions 108 and 111).
 * Illustration data and markup of a scrolling element for the editor sketch: the list of the correspondents' directory
 * on the scene «Карточка · справочник» becomes a frame over a panorama of 60 rows stored as two tiles, with zones inside
 * in panorama coordinates. The states themselves are built in `gen.mjs`; this module draws the element, its scroll bar,
 * the panorama, the screenshots of a stitching series and the context menu of a row.
 *
 * The illustration does not change the shared example data: {@link withScroll} puts the element, its zones and its
 * tiles into the scene and the media list for the time a state is built and takes them out after, so the accepted
 * states that draw the same scene stay byte for byte as they were.
 */
import { S, MEDIA, ZT, W, H, box, HANDLES, tag, ic, esc } from './lib.mjs';

/** Where the sketch's own images of step 10 lie. */
const ASSETS = '/docs/wireframes/assets/sim-scroll';

/** Names and taxpayer numbers of the 60 rows of the panorama, in its order. */
export const ROWS = [
  ['АО «Альфа-Строй»', '7701000011'], ['АО «Балтика-Сервис»', '7802000022'], ['АО «Восток»', '7703000033'], ['АО «Гранит»', '7704000044'],
  ['АО «Дельта»', '7705000055'], ['АО «Енисей»', '2406000066'], ['АО «Заря»', '7707000077'], ['АО «Импульс»', '7708000088'],
  ['АО «Каскад»', '7709000099'], ['АО «Север»', '7701234567'], ['ГБУ «Центр закупок»', '7710000101'], ['ЗАО «Меридиан»', '7711000112'],
  ['ИП Андреев', '772300011223'], ['ИП Борисова', '772300022334'], ['ИП Соколов', '772345678901'], ['Минфин региона', '7712000123'],
  ['Минэкономразвития', '7713000134'], ['МУП «Водоканал»', '7714000145'], ['НКО «Развитие»', '7715000156'], ['ООО «Агат»', '7716000167'],
  ['ООО «Азимут»', '7717000178'], ['ООО «Альфа»', '7712345678'], ['ООО «Антей»', '7718000189'], ['ООО «Бриз»', '7719000190'],
  ['ООО «Вектор»', '7734567890'], ['ООО «Гамма»', '7720000201'], ['ООО «Горизонт»', '7721000212'], ['ООО «Лотос»', '7722000223'],
  ['ООО «Магистраль»', '7723000234'], ['ООО «Нева»', '7824000245'], ['ООО «Орион»', '7725000256'], ['ООО «Ромашка»', '7723456789'],
  ['ООО «Ромашка-Трейд»', '7726000267'], ['ООО «Рубин»', '7727000278'], ['ООО «Сатурн»', '7728000289'], ['ООО «Сигма»', '7729000290'],
  ['ООО «Спектр»', '7730000301'], ['ООО «Стимул»', '7731000312'], ['ООО «Техно»', '7732000323'], ['ООО «Транзит»', '7733000334'],
  ['ООО «Феникс»', '7734000345'], ['ООО «Форум»', '7735000356'], ['ООО «Эталон»', '7736000367'], ['ООО «Юпитер»', '7737000378'],
  ['ООО «Янтарь»', '7738000389'], ['ПАО «Связь»', '7739000390'], ['ПАО «Энергия»', '7740000401'], ['СПАО «Гарант»', '7741000412'],
  ['ТСЖ «Уют»', '7742000423'], ['ФГУП «Почта»', '7743000434'], ['ФКУ «Казначейство»', '7744000445'], ['ФНС России', '7707329152'],
  ['ЧОУ «Учебный центр»', '7745000456'], ['ЧУ «Клиника»', '7746000467'], ['ЭКО «Зелёный город»', '7747000478'], ['ЮЛ «Партнёр»', '7748000489'],
  ['ЮЛ «Перспектива»', '7749000490'], ['ЯО «Ярмарка»', '7650000501'], ['ООО «Ясень»', '7751000512'], ['ООО «Яхонт»', '7752000523'],
];

/** Height of a row of the directory, stage pixels. */
export const ROW_H = 72;

/**
 * The scrolling element: the frame on the scene and the panorama behind it, cut into tiles along the axis within the
 * common image limits (side up to 3840 px). The first tile is the longest allowed, the last one takes the rest.
 */
export const PANO = {
  id: 'dir-rows', name: 'Строки справочника', frame: [518, 445, 884, 432], w: 884, h: ROWS.length * ROW_H,
  tiles: [{ id: 'dir-rows_01', file: 'dir-rows_01.png', h: 3840, kb: 263 }, { id: 'dir-rows_02', file: 'dir-rows_02.png', h: 480, kb: 35 }],
};
/** The farthest position of the panorama: its length less the frame. */
export const MAX_POS = PANO.h - PANO.frame[3];

/** Panorama y of a row by its index. */
export const rowY = (i) => i * ROW_H;
/** Index of «ООО «Ромашка»» — the row the task needs — and of the look-alike right under it. */
export const ROMASHKA = 31;
export const TRADE = 32;

/** Zones inside the scroll: rows the author marked, coordinates in the panorama (`in`). */
export const SZONES = [
  { id: 'dir-romashka', in: PANO.id, x: 0, y: rowY(ROMASHKA), w: PANO.w, h: ROW_H, title: 'ООО «Ромашка»', hint: 'Найдите в справочнике ООО «Ромашка» и выделите строку' },
  { id: 'dir-trade', in: PANO.id, x: 0, y: rowY(TRADE), w: PANO.w, h: ROW_H, title: 'ООО «Ромашка-Трейд»' },
];

/** Zone titles of the scroll states, for the tree, the tags and the reactions. */
const TITLES = { 'dir-romashka': 'Строка «ООО «Ромашка»»', 'dir-trade': 'Строка «ООО «Ромашка-Трейд»»' };

/** URL of a tile. */
export const tileUrl = (t) => `${ASSETS}/${t.file}`;

/**
 * Build part of the sketch with the scroll illustration in the example data: the scene «Карточка · справочник» holds
 * the scrolling element instead of the five row zones of the screenshot, the media list holds its tiles.
 * @template T
 * @param {() => T} fn
 * @returns {T}
 */
export function withScroll(fn) {
  const sc = S['form-dir'];
  const saved = { elements: sc.elements, zones: sc.zones };
  const zt = Object.keys(TITLES).filter((k) => !(k in ZT));
  sc.elements = [...sc.elements, { id: PANO.id, media: PANO.tiles[0].id, x: PANO.frame[0], y: PANO.frame[1], w: PANO.frame[2], h: PANO.frame[3], scroll: 'y', tiles: PANO.tiles.map((t) => t.id) }];
  sc.zones = [...sc.zones.filter((z) => !/^dir-\d$/.test(z.id)).slice(0, 1), ...SZONES, ...sc.zones.filter((z) => z.id === 'dir-choose' || z.id === 'dir-cancel')];
  for (const t of PANO.tiles) MEDIA[t.id] = { id: t.id, file: `../../../wireframes/assets/sim-scroll/${t.file}`, w: PANO.w, h: t.h };
  for (const k of zt) ZT[k] = TITLES[k];
  try {
    return fn();
  } finally {
    sc.elements = saved.elements;
    sc.zones = saved.zones;
    for (const t of PANO.tiles) delete MEDIA[t.id];
    for (const k of zt) delete ZT[k];
  }
}

/** Percent with three decimals. */
const pc = (v, t) => `${+((v / t) * 100).toFixed(3)}%`;

/**
 * The tiles of the panorama inside a box whose height is `viewH` panorama pixels, scrolled to `pos`.
 * @param {number} pos
 * @param {number} viewH
 * @returns {string}
 */
function tiles(pos, viewH) {
  let top = 0;
  return PANO.tiles.map((t) => {
    const img = `<img class="tb-simed-scroll__tile" src="${tileUrl(t)}" alt="" style="top:${pc(top - pos, viewH)};height:${pc(t.h, viewH)}" />`;
    top += t.h;
    return img;
  }).join('');
}

/**
 * The scroll bar the player draws over the right edge of the frame: the screenshot's own bar is cut out of the
 * panorama when it is stitched, so the participant sees this one. A pressed thumb and a hovered track are states of the
 * run, not of the data.
 * @param {number} pos
 * @param {object} [o]
 * @param {boolean} [o.active] the thumb is held (dragged)
 * @param {number} [o.fh] height of the frame, when it differs from the element's
 * @returns {string}
 */
export function scrollBar(pos, o = {}) {
  const fh = o.fh ?? PANO.frame[3];
  const thumbH = (fh / PANO.h) * 100;
  const thumbTop = (pos / PANO.h) * 100;
  return `<span class="tb-simed-scroll__bar" aria-hidden="true"><span class="tb-simed-scroll__thumb${o.active ? ' is-active' : ''}" style="top:${thumbTop.toFixed(3)}%;height:${thumbH.toFixed(3)}%"></span></span>`;
}

/**
 * The scrolling element on a canvas, in stage coordinates: the frame clips the panorama scrolled to `pos`; the zones
 * inside it move with the panorama and are cut by the frame.
 * @param {number} pos panorama y at the top of the frame
 * @param {object} [o]
 * @param {boolean} [o.sel] the element is selected: outline, handles of the frame and its tag
 * @param {boolean} [o.beyond] the panorama past the frame is drawn faded, so the author sees what lies above and below
 * @param {boolean} [o.zones=true] draw the zones inside
 * @param {string} [o.selZone] a zone inside drawn selected, with its tag and handles
 * @param {Set<string>} [o.faded] zones inside drawn faded
 * @param {Record<string, string>} [o.flags] zone id → markup put into the zone (a milestone flag, a hint box)
 * @param {boolean} [o.bar=true] draw the scroll bar
 * @param {boolean} [o.barActive] the thumb is held
 * @param {string} [o.tagText] the tag of the selected element
 * @param {number[]} [o.frame] another frame than the element's: the default frame right after a paste
 * @returns {string}
 */
export function scrollEl(pos, o = {}) {
  const [fx, fy, fw, fh] = o.frame ?? PANO.frame;
  const beyond = o.beyond ? `<div class="tb-simed-scroll__beyond" style="${box(fx, fy - pos, fw, PANO.h)}" aria-hidden="true">${tiles(0, PANO.h)}</div>` : '';
  const zs = (o.zones ?? true) ? SZONES.map((z) => {
    const isSel = z.id === o.selZone;
    const cls = `tb-simed-zone${isSel ? ' is-selected' : ''}${o.faded?.has(z.id) ? ' is-faded' : ''}`;
    const tg = isSel ? `<span class="tb-simed-zone__tag">${tag(TITLES[z.id], 'accent')}</span>${HANDLES}` : '';
    return `<div class="${cls}" style="left:${pc(z.x, fw)};top:${pc(z.y - pos, fh)};width:${pc(z.w, fw)};height:${pc(z.h, fh)}" title="${esc(TITLES[z.id])}">${tg}${o.flags?.[z.id] ?? ''}</div>`;
  }).join('') : '';
  const bar = (o.bar ?? true) ? scrollBar(pos, { active: o.barActive, fh }) : '';
  const frame = `<div class="tb-simed-scroll${o.sel ? ' is-selected' : ''}" style="${box(fx, fy, fw, fh)}" title="${esc(`Элемент «${PANO.id}»: прокрутка по вертикали`)}">${tiles(pos, fh)}${zs}${bar}</div>`;
  const sel = o.sel ? `<span class="tb-simed-scroll__sel" style="${box(fx, fy, fw, fh)}"><span class="tb-simed-zone__tag">${tag(o.tagText ?? `${PANO.id} · прокрутка`, 'accent')}</span>${HANDLES}</span>` : '';
  return `${beyond}${frame}${sel}`;
}

/**
 * Canvas options of the scene with the scrolling element: the element and its zones are drawn by {@link scrollEl} on top,
 * the canvas draws the rest of the scene. Call inside {@link withScroll}.
 * @param {number} pos
 * @param {object} [o] options of {@link scrollEl}, plus `extra` — more overlay markup after the element
 * @returns {{elList: object[], zoneList: object[], extra: string}}
 */
export function scrollCanvas(pos, o = {}) {
  const sc = S['form-dir'];
  return {
    elList: sc.elements.filter((e) => e.id !== PANO.id),
    zoneList: sc.zones.filter((z) => !z.in),
    extra: scrollEl(pos, o) + (o.extra ?? ''),
  };
}

/**
 * One screenshot of a stitching series: the directory dialog with its list scrolled to `pos` and the system's own scroll
 * bar right of the list — the edge that changes from frame to frame and is cut out of the panorama.
 * @param {number} pos
 * @param {object} [o]
 * @param {boolean} [o.marks] outline the found scroll area, the cut edge and the fixed header
 * @returns {string}
 */
export function shot(pos, o = {}) {
  const [fx, fy, fw, fh] = PANO.frame;
  const sysBar = `<span class="tb-simed-shotbar" style="${box(fx + fw + 6, fy, 12, fh)}" aria-hidden="true"><span style="top:${pc(pos, PANO.h)};height:${pc(fh, PANO.h)}"></span></span>`;
  const marks = o.marks
    ? `<div class="tb-simed-stitch__area" style="${box(fx, fy, fw, fh)}"><span class="tb-simed-zone__tag">${tag('Прокручиваемая область', 'accent')}</span></div><div class="tb-simed-stitch__cut" style="${box(fx + fw + 2, fy, 20, fh)}" title="Меняется от кадра к кадру — в склейку не входит"></div><div class="tb-simed-stitch__fixed" style="${box(fx, fy - 64, fw, 64)}" title="Не меняется — закреплено, в склейку не входит"></div>`
    : '';
  return `<div class="tb-simed-canvas"><img class="tb-simed-el" src="/docs/specs/sim-scenario/example/media/dir-dialog.png" alt="" style="${box(0, 0, W, H)}" /><div class="tb-simed-scroll" style="${box(fx, fy, fw, fh)}">${tiles(pos, fh)}</div>${sysBar}${marks}</div>`;
}

/**
 * The panorama at full length in a column: the editor shows it whole (subsection 1.4) — tile boundaries, the zones
 * inside, and the band the frame shows at the position the canvas is scrolled to.
 * @param {object} o
 * @param {number} o.pos position of the frame on the canvas
 * @param {string} [o.selZone]
 * @param {Array<{y: number, label: string, tone?: string, sel?: boolean}>} [o.seams] seams of a stitching series
 * @param {boolean} [o.zones=true]
 * @param {boolean} [o.tilesCut=true] mark the tile boundaries
 * @param {string} [o.extra]
 * @returns {string}
 */
export function panoColumn(o) {
  const ph = PANO.h;
  const zs = (o.zones ?? true) ? SZONES.map((z) => {
    const isSel = z.id === o.selZone;
    return `<div class="tb-simed-zone${isSel ? ' is-selected' : ''}" style="left:0;top:${pc(z.y, ph)};width:100%;height:${pc(z.h, ph)}" title="${esc(TITLES[z.id])}">${isSel ? `<span class="tb-simed-zone__tag">${tag(TITLES[z.id], 'accent')}</span>${HANDLES}` : ''}</div>`;
  }).join('') : '';
  let top = 0;
  const cuts = (o.tilesCut ?? true) ? PANO.tiles.slice(0, -1).map((t) => {
    top += t.h;
    return `<div class="tb-simed-pano__cut" style="top:${pc(top, ph)}"><span>${tag(`плитка ${PANO.tiles.indexOf(t) + 1} · плитка ${PANO.tiles.indexOf(t) + 2}`, 'neutral')}</span></div>`;
  }).join('') : '';
  const band = o.pos === undefined ? '' : `<div class="tb-simed-pano__band" style="top:${pc(o.pos, ph)};height:${pc(PANO.frame[3], ph)}" title="Видно в рамке на холсте"></div>`;
  const seams = (o.seams ?? []).map((s) => `<div class="tb-simed-pano__seam${s.tone ? ` is-${s.tone}` : ''}${s.sel ? ' is-selected' : ''}" style="top:${pc(s.y, ph)}"><span>${tag(s.label, s.tone === 'error' ? 'error' : s.tone === 'warning' ? 'warning' : 'neutral')}</span>${s.sel ? '<i class="tb-simed-pano__grip" aria-hidden="true"></i>' : ''}</div>`).join('');
  return `<div class="tb-simed-pano" style="aspect-ratio:${PANO.w} / ${ph}">${tiles(0, ph)}${band}${zs}${cuts}${seams}${o.extra ?? ''}</div>`;
}

/**
 * The context menu of a directory row as a picture (decision 111): «Выбрать», «Открыть карточку организации»,
 * «Копировать ИНН». In the player it opens at the pointer in scene coordinates and is bounded by the scene, not the frame.
 * @param {number} x
 * @param {number} y
 * @returns {string}
 */
export function rowMenu(x, y) {
  const items = [['В', 'Выбрать'], ['О', 'Открыть карточку организации'], ['К', 'Копировать ИНН']];
  const rows = items.map(([k, t]) => { const i = t.toUpperCase().indexOf(k); return `<span>${t.slice(0, i)}<u>${t[i]}</u>${t.slice(i + 1)}</span>`; }).join('');
  return `<div class="tb-simed-ctxmenu" style="${box(x, y, 420, 148)}" aria-hidden="true">${rows}</div>`;
}

/** The context menu description of the directory rows. */
export const ROW_MENU = {
  title: 'Меню строки справочника', items: [
    { t: 'Выбрать', k: 'В', fx: 'Провал: «Выбран не тот корреспондент»' },
    { t: 'Открыть карточку организации', k: 'О' },
    { t: 'Копировать ИНН', k: 'К' },
  ],
};

/** Icon marking a scrolling element in the tree and the inspector. */
export const SCROLL_ICON = 'arrow-down-up';

/**
 * The tree of a scene with the scrolling element: its row carries the scroll mark, the zones inside lie under it.
 * @param {string} html tree markup
 * @returns {string}
 */
export const markScrollRow = (html) => html.replace(
  new RegExp(`<img class="tb-simed-thumb" src="[^"]*${PANO.tiles[0].id}\\.png" alt="" /><span class="ou-tree__label" title="${PANO.id}">(.*?)</span></span>(?:<span class="ou-tree__meta">зон \\d+</span>)?`),
  `<span class="tb-simed-thumb tb-simed-thumb--icon" role="img" aria-label="Прокрутка по вертикали" title="Прокрутка по вертикали">${ic(SCROLL_ICON, 14)}</span><span class="ou-tree__label" title="${PANO.id} · прокрутка по вертикали">$1</span></span>`);
