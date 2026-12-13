/**
 * @module gen-simed/gallery
 * @description The «Изображения» mode of the editor as a file manager (owner decisions of 2026-10-17): a folder
 * tree on the left, tiles with large previews of the current folder in the centre, the selected image's
 * properties on the right, and a preview window (double click or Space) with fit, zoom and ← → paging.
 */
import { MEDIA, S, SCENE_TITLE, IMG, ic, btn, ibtn, row, col, grow, txt, sel, inp } from './lib.mjs';
import { phead } from './shell.mjs';

/** Readable names of the images (media `title`): what tiles, lists and file names on disk show. */
export const TITLES = { home: 'Рабочий стол', outgoing: 'Исходящие', list: 'Входящие документы', form: 'Карточка документа', done: 'Документ зарегистрирован', deleted: 'Документ удалён', 'file-menu': 'Меню «Файл»', 'delete-dialog': 'Удалить документ?', 'confirm-dialog': 'Подтверждение сохранения', 'dir-dialog': 'Справочник корреспондентов', 'row-selected': 'Строка справочника выделена', 'exec-list': 'Список исполнителей', 'save-error': 'Ошибка сохранения' };

/** Illustrative folders of the gallery; `parent` nests a folder. */
export const FOLDERS = [
  { id: 'screens', title: 'Экраны', items: ['home', 'outgoing', 'list', 'form', 'done', 'deleted'] },
  { id: 'dialogs', title: 'Меню и окна', items: ['file-menu', 'delete-dialog', 'confirm-dialog'] },
  { id: 'dir', title: 'Справочник', parent: 'dialogs', items: ['dir-dialog', 'row-selected', 'exec-list'] },
];

/**
 * Tree node of the folder tree, the same markup as the structure tree.
 * @param {{label: string, icon?: string, thumb?: string, meta?: string, sel?: boolean, open?: boolean, kids?: string, title?: string}} o
 * @returns {string}
 */
function node(o) {
  const leaf = !o.kids;
  return `<li class="ou-tree__node${leaf ? ' is-leaf' : ''}${o.open ? ' is-open' : ''}${o.sel ? ' is-selected' : ''}" role="treeitem"><div class="ou-tree__row"><button type="button" class="ou-tree__toggle"${o.open ? ' aria-expanded="true"' : ''} aria-label="${o.open ? 'Свернуть' : 'Развернуть'}">${ic('chevron-right', 12)}</button>${o.thumb ? `<img class="tb-simed-thumb" src="${o.thumb}" alt="" />` : `<span class="ou-tree__ico">${ic(o.icon, 16)}</span>`}<span class="ou-tree__label"${o.title ? ` title="${o.title}"` : ''}>${o.label}</span>${o.meta ? `<span class="ou-tree__meta">${o.meta}</span>` : ''}</div>${o.kids ? `<ul class="ou-tree__children" role="group">${o.kids}</ul>` : ''}</li>`;
}

/**
 * Folder tree of the gallery.
 * @param {string} cur selected folder id, or `all`
 * @returns {string}
 */
export function folderTree(cur) {
  const count = (f) => f.items.length + FOLDERS.filter((x) => x.parent === f.id).reduce((n, x) => n + count(x), 0);
  const kidsOf = (parent) => FOLDERS.filter((f) => f.parent === parent)
    .map((f) => node({ label: f.title, icon: cur === f.id ? 'folder-open' : 'folder', meta: String(count(f)), sel: cur === f.id, open: FOLDERS.some((x) => x.parent === f.id), kids: kidsOf(f.id) })).join('');
  const total = Object.keys(MEDIA).length;
  return `<ul class="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Папки галереи">${node({ label: 'Все изображения', icon: 'images', meta: String(total), sel: cur === 'all', open: true, kids: kidsOf(undefined) })}</ul>`;
}

/**
 * Content of the images part of the left panel: folders open as a tree, each image a row with its thumbnail;
 * images outside any folder lie at the root. A row is dragged onto the canvas (a new element), onto a scene row of
 * the structure tree (a new scene) or onto its «bg» row (replace the screenshot).
 * @param {{folder?: string, sel?: string, open?: string[], banner?: string, uploads?: {name: string, kb: string, pct?: number, err?: string}[], newFolder?: {parent: string, value: string, msg?: string}, extra?: {title: string, count: number, sel?: boolean}}} [o]
 *   `newFolder` — a folder just made in `parent`, its name edited in place, with the message under the field;
 *   `extra` — a closed folder at the root that only this state has, with its image count (`sel` selects it)
 * @returns {string}
 */
export function imagesPane(o = {}) {
  const open = o.open ?? ['screens'];
  const used = (id) => Object.values(S).filter((s) => s.elements.some((e) => e.media === id)).length;
  const hint = 'Перетащите на холст — новый элемент; на сцену в дереве — новая сцена; на строку bg — заменить скриншот';
  const img = (id) => node({ label: TITLES[id], thumb: IMG(id), meta: `сцен ${used(id)}`, sel: id === o.sel, title: hint });
  const filed = new Set(FOLDERS.flatMap((f) => f.items));
  const kidsOf = (parent) => FOLDERS.filter((f) => f.parent === parent)
    .map((f) => node({ label: f.title, title: 'Двойной клик — открыть папку в галерее', icon: open.includes(f.id) ? 'folder-open' : 'folder', meta: String(f.items.length), sel: o.folder === f.id && !o.sel && o.newFolder?.parent !== f.id, open: open.includes(f.id), kids: `${o.newFolder?.parent === f.id ? newFolderNode(o.newFolder) : ''}${kidsOf(f.id)}${f.items.map(img).join('')}${f.id === (o.folder ?? 'screens') ? (o.uploads ?? []).filter((u) => !u.err).map((u) => node({ label: u.name, icon: 'loader', meta: `${u.pct} %`, sel: u.name === o.sel, title: 'Загружается' })).join('') : ''}` })).join('');
  const loose = Object.keys(MEDIA).filter((id) => !filed.has(id)).map(img).join('');
  const extra = o.extra ? node({ label: o.extra.title, icon: 'folder', meta: String(o.extra.count), sel: o.extra.sel, kids: ' ' }) : '';
  return `${o.banner ?? ''}<ul class="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Изображения">${kidsOf(undefined)}${extra}${loose}</ul>`;
}

/**
 * A folder just made by «Новая папка»: selected, its name edited in place with the text selected, the message of a
 * wrong name under the field.
 * @param {{value: string, msg?: string}} f
 * @returns {string}
 */
function newFolderNode(f) {
  const field = `<div class="ou-field ou-field--s${f.msg ? ' ou-field--error' : ''} tb-simed-rename"><div class="ou-field__box"><input class="ou-field__input" type="text" value="${f.value}" aria-label="Имя папки" /></div>${f.msg ? `<div class="ou-field__msg ou-field__msg--error">${f.msg}</div>` : ''}</div>`;
  return `<li class="ou-tree__node is-leaf is-selected" role="treeitem"><div class="ou-tree__row"><button type="button" class="ou-tree__toggle" aria-label="Развернуть">${ic('chevron-right', 12)}</button><span class="ou-tree__ico">${ic('folder', 16)}</span>${field}</div></li>`;
}

/**
 * Left panel content of the «Изображения» tab: panel actions and the folder tree.
 * @param {string} cur selected folder
 * @param {string} [banner] markup above the tree (the linked-folder banner)
 * @returns {string}
 */
export function galleryLeft(cur, banner = '') {
  const actions = row(`${txt('Папки', 'body-s w-semibold')}${grow}${ibtn('folder-plus', 'Новая папка')}${ibtn('upload', 'Загрузить изображения', { go: 'upload' })}${ibtn('folder-sync', 'Связать с папкой…', { go: 'library-folder' })}`);
  return `${actions}${banner}${folderTree(cur)}`;
}

/** Preview sizes of the gallery, as the «Вид» of Windows Explorer; the key is the tiles modifier. */
export const VIEWS = [['xl', 'Огромные значки'], ['l', 'Крупные значки'], ['m', 'Обычные значки'], ['s', 'Мелкие значки']];

/**
 * Upload report: one banner for every upload — the gallery, a new scenario and the scenario's fonts (owner,
 * 2026-10-18, decision 50). While files
 * load it shows the progress and «Отменить загрузку»; when the upload is over it sums up what was loaded and, for a
 * new scenario, how many scenes were made, and closes with ×. Refused files live only here, each with its reason and
 * an icon button «Выбрать другой файл»: they are not images, so the library shows neither tiles nor rows for them.
 * @param {{folder?: string, uploads: {name: string, kb: string, pct?: number, err?: string}[], done?: number, scenes?: number, formats?: string}} o
 *   the open folder (absent — the library root); the files; the number loaded once the upload is over; scenes made;
 *   the accepted formats and limits shown when nothing was refused (absent — those of images)
 * @returns {string}
 */
export function uploadReport(o) {
  const refused = o.uploads.filter((u) => u.err);
  const loading = o.uploads.length - refused.length;
  const files = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'файл' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'файла' : 'файлов');
  // A refused file is two lines — the name, then the size and the reason muted — and an icon button (owner,
  // 2026-12-12): a text link squeezed the reason into three lines in a narrow panel.
  const reason = (u) => [u.kb, `${u.err.charAt(0).toLowerCase()}${u.err.slice(1)}`].filter(Boolean).join(' · ');
  const list = col(refused.map((u) => row(`${col(`${txt(u.name, 'body-s')}${txt(reason(u), 'caption tone-muted')}`, 0)}${grow}${ibtn('upload', 'Выбрать другой файл', { s: 'xs' })}`)).join(''), 2);
  const over = o.done !== undefined;
  const title = over
    ? `Загружено ${o.done}${o.scenes !== undefined ? `, создано сцен ${o.scenes}` : ''}${refused.length ? `. Не загружено ${refused.length} ${files(refused.length)}` : ''}`
    : `Загрузка${o.folder ? ` в «${o.folder}»` : ''}: загружается ${loading}${refused.length ? `, не загружено ${refused.length}` : ''}`;
  const tone = over ? (refused.length ? 'warning' : 'success') : 'info';
  const icon = over ? (refused.length ? 'triangle-alert' : 'circle-check') : 'upload';
  const tail = over ? `<button type="button" class="ou-banner__close" aria-label="Закрыть отчёт">${ic('x', 16)}</button>` : `<div class="ou-banner__actions">${btn('Отменить загрузку', { v: 'ghost', s: 's' })}</div>`;
  return `<div class="ou-banner ou-banner--${tone} ou-banner--sm" role="status"><span class="ou-banner__ico">${ic(icon, 16)}</span><div class="ou-banner__body"><div class="ou-banner__title">${title}</div><div class="ou-banner__desc">${list || o.formats || 'PNG, JPEG или WebP · до 2 МБ и 3840 px по стороне'}</div></div>${tail}</div>`;
}

/**
 * Tiles of a folder under the gallery bar: back and up, breadcrumbs of the folder path (DS `Breadcrumbs`), the
 * count, the preview size menu (as in Windows Explorer) and closing back to the canvas.
 * @param {string} folderId folder id
 * @param {string} selId selected image id
 * @param {{view?: string, viewMenu?: boolean, uploads?: {name: string, kb: string, pct?: number, err?: string}[], drop?: boolean}} [o]
 *   preview size key of VIEWS; the open size menu; files being uploaded into this folder; the dragged-over gallery
 * @returns {string}
 */
export function galleryTiles(folderId, selId, o = {}) {
  const f = FOLDERS.find((x) => x.id === folderId);
  const sub = FOLDERS.filter((x) => x.parent === folderId);
  const view = o.view ?? 'l';
  const path = [];
  for (let x = f; x; x = FOLDERS.find((y) => y.id === x.parent)) path.unshift(x.title);
  const sep = `<li aria-hidden="true" class="ou-crumbs__sep">${ic('chevron-right', 12)}</li>`;
  const crumb = (label, last) => `<li class="ou-crumbs__item${last ? ' is-current' : ''}">${last ? `<span class="ou-crumbs__crumb" aria-current="page"><span class="ou-crumbs__label">${label}</span></span>` : `<a class="ou-crumbs__crumb" href="#" onclick="return false"><span class="ou-crumbs__label">${label}</span></a>`}</li>`;
  const crumbs = `<nav class="ou-crumbs" aria-label="Хлебные крошки"><ol class="ou-crumbs__list">${['Все изображения', ...path].map((l, i, a) => crumb(l, i === a.length - 1)).join(sep)}</ol></nav>`;
  const viewName = VIEWS.find(([k]) => k === view)[1];
  const viewMenu = o.viewMenu ? `<div class="ou-menu ou-menu--sm" role="menu" aria-label="Размер превью" style="position:absolute;right:0;top:calc(100% + var(--ou-space-1));z-index:20;min-width:var(--wf-size-220)">${VIEWS.map(([k, t]) => `<button type="button" class="ou-menu__item${k === view ? ' is-selected' : ''}" role="menuitemradio" aria-checked="${k === view}"><span class="ou-menu__check">${ic('check', 14)}</span><span class="ou-menu__item-text"><span class="ou-menu__item-title">${t}</span></span></button>`).join('')}</div>` : '';
  const viewBtn = `<div style="position:relative"><button type="button" class="ou-btn ou-btn--ghost ou-btn--s" title="Размер превью · Ctrl + колесо мыши — крупнее или мельче" aria-haspopup="menu"${o.viewMenu ? ' aria-expanded="true"' : ''} onclick="showState(null,'library-view')"><span class="ou-btn__ico">${ic(view === 's' ? 'list' : 'layout-grid', 14)}</span><span>${viewName}</span><span class="ou-btn__ico">${ic('chevron-down', 14)}</span></button>${viewMenu}</div>`;
  const nav = `${ibtn('arrow-left', 'Назад (Alt+←)')}${ibtn('arrow-up', 'На уровень вверх (Alt+↑)')}${crumbs}`;
  const folderTiles = sub.map((x) => `<div class="ou-file-tile tb-simed-tile"><div class="ou-file-tile__preview tb-simed-tile__folder">${ic('folder', 48)}</div><div class="ou-file-tile__name">${x.title}</div><div class="ou-file-tile__meta">${x.items.length} изображения</div></div>`).join('');
  const imgTiles = f.items.map((id) => {
    const m = MEDIA[id];
    const used = Object.values(S).filter((s) => s.elements.some((e) => e.media === id)).length;
    return `<div class="ou-file-tile tb-simed-tile${id === selId ? ' is-selected' : ''}"${id === selId ? ' aria-selected="true"' : ''} title="Двойной клик или пробел — просмотр"><div class="ou-file-tile__preview"><img src="${IMG(id)}" alt="" /></div><div class="ou-file-tile__name">${TITLES[id]}</div><div class="ou-file-tile__meta">${m.w} × ${m.h} · сцен ${used}</div></div>`;
  }).join('');
  const ups = o.uploads ?? [];
  const upTiles = ups.filter((u) => !u.err).map((u) => `<div class="ou-file-tile tb-simed-tile tb-simed-tile--upload"><div class="ou-file-tile__preview tb-simed-tile__folder">${ic('image', 40)}</div><div class="ou-file-tile__name">${u.name}</div><div class="ou-file-tile__meta">${u.pct} % · ${u.kb}</div><span class="ou-progress ou-progress--s"><span class="ou-progress__track"><span class="ou-progress__fill" style="width:${u.pct}%"></span></span></span></div>`).join('');
  const upBar = ups.length ? uploadReport({ folder: f.title, uploads: ups }) : '';
  const dropMark = o.drop ? `<div class="tb-simed-dropzone" aria-hidden="true"><span class="tb-simed-dropzone__label">${ic('upload', 20)}Отпустите — загрузить в «${f.title}»</span></div>` : '';
  return `<!--wf-ctx:--><div class="tb-simed-gallerybar">${row(`${nav}${grow}<span class="tb-simed-nowrap">${txt(`${f.items.length} ${f.items.length % 10 >= 2 && f.items.length % 10 <= 4 && (f.items.length % 100 < 12 || f.items.length % 100 > 14) ? 'изображения' : f.items.length % 10 === 1 && f.items.length % 100 !== 11 ? 'изображение' : 'изображений'}`, 'body-s tone-muted')}</span>${viewBtn}${ibtn('x', 'Закрыть галерею (Esc)', { go: 'scene' })}`, 'ou-stack--gap-1')}</div>${upBar}<div class="tb-simed-tilesarea"><div class="tb-simed-tiles tb-simed-tiles--${view}">${folderTiles}${upTiles}${imgTiles}</div>${dropMark}</div>`;
}

/**
 * The Russian word for «scene» agreeing with a count: 1 сцена, 3 сцены, 6 сцен.
 *
 * @param n - The count.
 * @returns The word.
 */
function scenesWord(n) {
  const d = n % 10, h = n % 100;
  if (d === 1 && h !== 11) return 'сцена';
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return 'сцены';
  return 'сцен';
}

/**
 * Properties of the selected image, without a second copy of the picture.
 * @param {string} id image id
 * @param {string} folder folder title
 * @param {number} kb file size, KB
 * @returns {string}
 */
export function galleryImagePanel(id, folder, kb) {
  const m = MEDIA[id];
  const used = Object.values(S).filter((s) => s.elements.some((e) => e.media === id));
  const all = ['Без папки', ...FOLDERS.map((x) => (x.parent ? `${FOLDERS.find((p) => p.id === x.parent).title} › ${x.title}` : x.title))];
  return `${phead(`Изображения › ${folder}`, TITLES[id], ibtn('maximize', 'Просмотр (пробел)', { go: 'library-preview' }))}
${txt(`${m.w} × ${m.h} · ${kb} КБ · PNG`, 'body-s tone-muted')}
<div class="ou-formfield"><span class="ou-formfield__lbl">Имя</span>${inp(TITLES[id], { label: 'Имя' })}</div>
<div class="ou-formfield"><span class="ou-formfield__lbl">Папка</span>${sel(folder, all, { label: 'Папка' })}</div>
<div class="ou-formfield"><span class="ou-formfield__lbl">Используется: ${used.length} ${scenesWord(used.length)}</span><div class="ou-stack ou-stack--gap-1 ou-stack--ai-start">${used.map((s) => btn(SCENE_TITLE[s.id], { v: 'ghost', s: 's', icon: 'square-mouse-pointer' })).join('')}</div></div>
${row(`${btn('Вырезать фрагмент', { v: 'secondary', s: 's', icon: 'crop', go: 'fragment' })}${btn('Заменить файл', { v: 'ghost', s: 's', icon: 'replace' })}`)}
${btn('Удалить', { v: 'ghost', s: 's', icon: 'trash-2', dis: true })}`;
}

/**
 * Preview window: the image fitted, zoom, paging through the folder.
 * @param {string} id image id
 * @param {number} n position in the folder, 1-based
 * @param {number} total images in the folder
 * @returns {string}
 */
export function galleryPreview(id, n, total) {
  const m = MEDIA[id];
  return `<div class="ou-modal-root"><div class="ou-modal__backdrop"></div><div class="ou-modal ou-modal--xl tb-simed-preview" role="dialog" aria-label="Просмотр: ${TITLES[id]}">
<div class="ou-modal__head"><div class="ou-modal__head-text"><h2 class="ou-modal__title">${TITLES[id]}</h2><p class="ou-modal__desc">${m.w} × ${m.h} · Экраны · ${n} из ${total}</p></div><button type="button" class="ou-modal__close" aria-label="Закрыть (Esc)" onclick="showState(null,'library')">${ic('x', 18)}</button></div>
<div class="ou-modal__body tb-simed-preview__body"><div class="wf-simed__view"><img class="tb-simed-preview__img" src="${IMG(id)}" alt="" /></div></div>
<div class="ou-modal__foot">${row(`${ibtn('chevron-left', 'Предыдущее (←)', { s: 'm' })}${txt(`${n} из ${total}`, 'body-s tone-muted')}${ibtn('chevron-right', 'Следующее (→)', { s: 'm' })}`)}${grow}${row(`${ibtn('minus', 'Уменьшить', { s: 'm' })}${sel('Вписать · 58 %', ['Вписать в окно', '50 %', '100 %', '200 %'], { label: 'Масштаб' })}${ibtn('plus', 'Увеличить', { s: 'm' })}`)}</div>
</div></div>`;
}
