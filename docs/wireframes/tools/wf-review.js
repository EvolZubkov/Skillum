/**
 * @module docs/wireframes/tools/wf-review
 * @description Shared behaviour of a wireframe under review: sections, the filter «На рецензии / Утверждено / Все»,
 * search (Ctrl+K), the context strip of the active state and its «Утверждаю» switch. The switch works when the page is
 * opened through gen-simed/serve.mjs, which writes the mark into the page and into its cards file. Styles: wf-review.css.
 */
(function () {
  function navOffset() {
    var nav = document.querySelector('.wf-nav');
    if (nav) document.body.style.setProperty('--wf-nav-offset', nav.offsetHeight + 'px');
  }
  window.addEventListener('resize', navOffset);
  document.addEventListener('DOMContentLoaded', function () {
    navOffset();
    var want = new URLSearchParams(location.search).get('state');
    var cur = document.querySelector('.wf-state.active');
    showState(null, want || (cur ? cur.id.slice(3) : 'docs'));
    if (new URLSearchParams(location.search).get('theme') === 'dark') toggleTheme(null);
  });
}());
function navStates() { return document.querySelectorAll('.wf-nav__states button'); }
// Which states the row shows: the active section, narrowed by the status filter; a search looks through everything.
var navFilter = 'review';
try { navFilter = localStorage.getItem('wf-nav-filter') || 'review'; } catch (err) { /* storage is blocked */ }
function refreshNav() {
  var nav = document.querySelector('.wf-nav');
  var search = document.querySelector('.wf-nav-search');
  var words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  var cur = document.querySelector('.wf-nav-sec.active');
  var idx = String(Array.prototype.indexOf.call(document.querySelectorAll('.wf-nav-sec'), cur));
  var shown = 0;
  nav.classList.toggle('is-searching', words.length > 0);
  navStates().forEach(function (b) {
    var hit;
    if (words.length) {
      var name = b.getAttribute('data-name');
      hit = words.every(function (w) { return name.indexOf(w) >= 0; });
    } else {
      hit = b.getAttribute('data-sec') === idx && (navFilter === 'all' || (navFilter === 'accepted') === b.hasAttribute('data-acc'));
    }
    b.hidden = !hit;
    if (hit) shown += 1;
  });
  document.querySelectorAll('.wf-nav-grp').forEach(function (g) { g.hidden = words.length > 0 || navFilter !== 'all' || g.getAttribute('data-sec') !== idx; });
  document.querySelectorAll('.wf-nav-seg button').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-flt') === navFilter); });
  document.querySelector('.wf-nav-empty').hidden = shown > 0;
  document.body.style.setProperty('--wf-nav-offset', nav.offsetHeight + 'px');
}
window.setNavFilter = function setNavFilter(value, keep) {
  navFilter = value;
  if (keep !== false) { try { localStorage.setItem('wf-nav-filter', value); } catch (err) { /* storage is blocked */ } }
  refreshNav();
};
window.showSection = function showSection(i) {
  var search = document.querySelector('.wf-nav-search');
  if (search && search.value) search.value = '';
  document.querySelectorAll('.wf-nav-sec').forEach(function (b, k) { b.classList.toggle('active', k === i); });
  refreshNav();
};
window.searchStates = function searchStates() { refreshNav(); };
document.addEventListener('keydown', function (e) {
  var search = document.querySelector('.wf-nav-search');
  if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'л')) { e.preventDefault(); search.focus(); search.select(); }
  if (e.key === 'Escape' && document.activeElement === search) { search.value = ''; searchStates(''); search.blur(); }
});
window.showState = function showState(btn, id) {
  var target = document.getElementById('wf-' + id);
  if (!target) return;
  document.querySelectorAll('.wf-state').forEach(function (el) { el.classList.toggle('active', el === target); });
  var own = null;
  document.querySelectorAll('.wf-nav button[onclick*="showState"]').forEach(function (b) {
    var on = btn ? b === btn : (b.getAttribute('onclick') || '').indexOf("'" + id + "'") >= 0;
    b.classList.toggle('active', on);
    if (on && b.hasAttribute('data-sec')) own = b;
  });
  // Opened by address or found by search: the state's own section becomes the active one.
  var search = document.querySelector('.wf-nav-search');
  if (own && navFilter !== 'all' && (navFilter === 'accepted') !== own.hasAttribute('data-acc')) navFilter = 'all';
  if (own && !(search && search.value)) showSection(Number(own.getAttribute('data-sec')));
  else if (own && btn) { var sec = Number(own.getAttribute('data-sec')); search.value = ''; searchStates(''); showSection(sec); }
  try { history.replaceState(null, '', '?state=' + id + location.hash); } catch (err) { /* file: or sandbox */ }
  document.querySelectorAll('.wf-nav__pre .wf-pre').forEach(function (p) { p.hidden = p.getAttribute('data-for') !== id; });
  var nav = document.querySelector('.wf-nav');
  if (nav) document.body.style.setProperty('--wf-nav-offset', nav.offsetHeight + 'px');
  window.scrollTo(0, 0);
};

// «Утверждаю»: the review server (tools/gen-simed/serve.mjs) accepts a state or returns it to review — it changes the
// data-acc mark of the state's button and the « — Принято» mark of its card in the cards file of the page — and the page
// reloads on the same state. The groups «На рецензии» / «Утверждено» and the counters follow the marks on load.
(function arrangeAcceptance() {
  var row = document.querySelector('.wf-nav__states');
  if (!row) return;
  var num = function (b) { return (b.getAttribute('data-name') || '').split(' ')[0].split('.').map(Number); };
  var byNum = function (a, b) { var x = num(a), y = num(b); return (x[0] - y[0]) || (x[1] - y[1]); };
  var buttons = Array.prototype.slice.call(row.querySelectorAll('button[data-sec]'));
  var frag = document.createDocumentFragment();
  Array.prototype.forEach.call(document.querySelectorAll('.wf-nav-sec'), function (sec, i) {
    var mine = buttons.filter(function (b) { return b.getAttribute('data-sec') === String(i); }).sort(byNum);
    var acc = mine.filter(function (b) { return b.hasAttribute('data-acc'); });
    [['На рецензии', mine.filter(function (b) { return !b.hasAttribute('data-acc'); })], ['Утверждено', acc]].forEach(function (g) {
      if (!g[1].length) return;
      var head = document.createElement('span');
      head.className = 'wf-nav-grp';
      head.setAttribute('data-sec', String(i));
      head.hidden = true;
      head.textContent = g[0];
      frag.appendChild(head);
      g[1].forEach(function (b) { frag.appendChild(b); });
    });
    var cnt = sec.querySelector('.wf-nav-cnt');
    if (cnt) cnt.textContent = acc.length + '/' + mine.length;
    sec.title = 'Утверждено ' + acc.length + ' из ' + mine.length;
  });
  Array.prototype.forEach.call(row.querySelectorAll('.wf-nav-grp'), function (g) { g.parentNode.removeChild(g); });
  row.insertBefore(frag, row.firstChild);
  Array.prototype.forEach.call(document.querySelectorAll('.wf-nav__pre .wf-pre'), function (p) {
    var id = p.getAttribute('data-for');
    var own = row.querySelector('button[onclick="showState(this,\'' + id + '\')"]');
    var head = p.querySelector('.wf-pre__head');
    if (!own || !head) return;
    var on = own.hasAttribute('data-acc');
    head.insertAdjacentHTML('beforeend', '<label class="ou-switch-field wf-pre__accept" title="' + (on ? 'Утверждено. Выключить — вернуть на рецензию' : 'Включить — перенести в утверждённые') + '"><span class="ou-switch ou-switch--s' + (on ? ' is-on' : '') + '"><input class="ou-switch__input" type="checkbox"' + (on ? ' checked' : '') + ' data-accept="' + id + '" onchange="acceptState(this)" /><span class="ou-switch__track"><span class="ou-switch__thumb"></span></span></span><span class="ou-switch-field__text"><span class="ou-switch-field__label">Утверждаю</span></span></label>');
  });
})();
window.acceptState = function acceptState(input) {
  var on = input.checked;
  var label = input.closest('.wf-pre__accept');
  var sw = input.closest('.ou-switch');
  sw.classList.toggle('is-on', on);
  label.classList.add('is-busy');
  var page = location.pathname.split('/').pop();
  fetch('/__wf/accept', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: input.getAttribute('data-accept'), on: on, page: page }) })
    .then(function (r) { return r.json().catch(function () { return { error: 'HTTP ' + r.status }; }).then(function (b) { if (!r.ok) throw new Error(b.error || ('HTTP ' + r.status)); return b; }); })
    .then(function () { location.reload(); })
    .catch(function (err) {
      input.checked = !on;
      sw.classList.toggle('is-on', !on);
      label.classList.remove('is-busy');
      alert('Статус не изменён: ' + err.message + '\n\nПереключатель работает, когда эскиз открыт через сервер эскиза: node docs/wireframes/tools/gen-simed/serve.mjs <корень worktree>');
    });
};
// The preamble folds to its title line; the choice is kept in the browser.
window.togglePre = function togglePre(btn) {
  var nav = document.querySelector('.wf-nav');
  var folded = nav.classList.toggle('is-pre-folded');
  if (btn) btn.textContent = folded ? 'Развернуть контекст' : 'Свернуть контекст';
  try { localStorage.setItem('wf-pre-folded', folded ? '1' : ''); } catch (err) { /* storage is blocked */ }
  document.body.style.setProperty('--wf-nav-offset', nav.offsetHeight + 'px');
};
try { if (localStorage.getItem('wf-pre-folded')) document.addEventListener('DOMContentLoaded', function () { togglePre(document.querySelector('.wf-pre__toggle')); }); } catch (err) { /* storage is blocked */ }
window.toggleTheme = function toggleTheme(btn) {
  var dark = document.body.classList.toggle('ou--dark');
  document.body.classList.toggle('ou--light', !dark);
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.classList.toggle('light', !dark);
  if (btn) { btn.textContent = dark ? 'Light' : 'Dark'; btn.classList.toggle('active', dark); }
};
window.toggleDensity = function toggleDensity(btn) {
  var compact = document.body.classList.toggle('ou--compact');
  document.body.classList.toggle('ou--normal', !compact);
  btn.textContent = compact ? 'Normal' : 'Compact';
  btn.classList.toggle('active', compact);
};
