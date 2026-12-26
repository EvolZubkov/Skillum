/**
 * @module gen-simed/serve
 * @description Review server of the scenario editor sketch. Serves the worktree as static files, so the root-absolute
 * stylesheet paths of the sketch resolve, and takes the owner's «Утверждаю» switch: `POST /__wf/accept` with
 * `{ id, on }` accepts a state or returns it to review. Acceptance lives in two places that the generator keeps in
 * step — the line of `acceptance.mjs` and the « — Принято» mark in the heading of the state's card in
 * `docs/specs/sim-scenario/editor-screens.md` — so the server changes both and rebuilds the sketch. When the rebuild
 * fails both files are put back as they were and the error goes to the page. Node only, no dependencies.
 *
 * The hand-written sketches of the track (`HAND_PAGES`: the task, the test editor, the learner, the analytics) take the
 * same switch; their request names the page (`{ id, on, page }`). Their acceptance is the `data-acc` mark of the state's
 * button in the navigation of the page and the « — Принято» mark of its card in the page's own cards file: the server
 * changes both, there is nothing to rebuild — the page arranges its groups and counters by the marks when it loads.
 *
 * Usage, from this folder: `node serve.mjs <worktree root> [port]` (port 8097 by default), then open
 * `http://127.0.0.1:<port>/docs/wireframes/sim-scenario-editor.html?state=<id>`.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(process.argv[2] || path.join(HERE, '../../../..'));
const PORT = Number(process.argv[3] || 8097);
const ACCEPTANCE = path.join(HERE, 'acceptance.mjs');
const CARDS = path.join(ROOT, 'docs/specs/sim-scenario/editor-screens.md');
const MARK = ' — Принято';

/** Hand-written sketches that take the switch, with the cards file of each, relative to docs/specs/sim-scenario. */
const HAND_PAGES = {
  'sim-scenario-task.html': 'player-screens.md',
  'sim-scenario-test-editor.html': 'test-editor-screens.md',
  'sim-scenario-learner.html': 'learner-screens.md',
  'sim-scenario-analytics.html': 'analytics-screens.md',
  'tests-topics-lists.html': '../2026-12-26-tests-topics-lists-screens.md',
};

/** Content types of the files the sketch loads. */
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

/**
 * Today's date in the local time zone, as acceptance.mjs writes it.
 * @returns {string} YYYY-MM-DD
 */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Escapes a string for use inside a regular expression.
 * @param {string} s text
 * @returns {string}
 */
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Rebuilds the sketch with the generator.
 * @returns {Promise<void>} rejects with the generator's output when it stops
 */
function rebuild() {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [path.join(HERE, 'gen.mjs'), ROOT], { cwd: HERE }, (err, stdout, stderr) => {
      if (!err) { resolve(); return; }
      // The generator stops with a thrown Error: its line names the cause, the stack after it does not.
      const out = (stderr || stdout || err.message).split('\n');
      const line = out.find((l) => /^\w*Error: /.test(l)) ?? out.filter(Boolean).slice(-1)[0] ?? err.message;
      reject(new Error(line.replace(/^\w*Error: /, '').trim()));
    });
  });
}

/** Requests are served one at a time: two switches must not edit the same files at once. */
let queue = Promise.resolve();

/**
 * Accepts a state or returns it to review: edits acceptance.mjs and the card heading, then rebuilds the sketch.
 * @param {string} id state id
 * @param {boolean} on true — accept, false — return to review
 * @returns {Promise<{id: string, accepted: boolean, date?: string}>}
 */
async function setAcceptance(id, on) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`bad state id: ${id}`);
  const accSrc = fs.readFileSync(ACCEPTANCE, 'utf8');
  const cardSrc = fs.readFileSync(CARDS, 'utf8');
  const head = new RegExp(`^(### (\\d+\\.\\d+)\\. .*\\(\`${esc(id)}\`\\))(${esc(MARK)})?([ \\t]*)$`, 'm').exec(cardSrc);
  if (!head) throw new Error(`no card for ${id} in editor-screens.md`);
  const line = new RegExp(`^[ \\t]*'${esc(id)}': '[^']*',.*\\r?\\n`, 'm');
  const nl = accSrc.includes('\r\n') ? '\r\n' : '\n';
  let acc = accSrc;
  let cards = cardSrc;
  const date = today();
  if (on) {
    if (!line.test(acc)) {
      const end = acc.lastIndexOf('});');
      if (end < 0) throw new Error('acceptance.mjs: no closing «});»');
      acc = `${acc.slice(0, end)}  '${id}': '${date}', // ${head[2]}${nl}${acc.slice(end)}`;
    }
    if (!head[3]) cards = cards.slice(0, head.index) + head[1] + MARK + head[4] + cards.slice(head.index + head[0].length);
  } else {
    acc = acc.replace(line, '');
    if (head[3]) cards = cards.slice(0, head.index) + head[1] + head[4] + cards.slice(head.index + head[0].length);
  }
  fs.writeFileSync(ACCEPTANCE, acc);
  fs.writeFileSync(CARDS, cards);
  try {
    await rebuild();
  } catch (err) {
    // Put back only what is still ours: a file someone changed while the sketch was building keeps that change.
    if (fs.readFileSync(ACCEPTANCE, 'utf8') === acc) fs.writeFileSync(ACCEPTANCE, accSrc);
    if (fs.readFileSync(CARDS, 'utf8') === cards) fs.writeFileSync(CARDS, cardSrc);
    throw new Error(`сборка эскиза не прошла — ${err.message}`);
  }
  return on ? { id, accepted: true, date } : { id, accepted: false };
}

/**
 * Finds the heading of a state's card.
 * @param {string} src cards file
 * @param {string} id state id
 * @param {string} name cards file name, for the error
 * @returns {RegExpExecArray} groups: 1 — heading without the mark, 2 — card number, 3 — the mark, 4 — trailing blanks
 */
function cardHead(src, id, name) {
  const head = new RegExp(`^(### (\\d+\\.\\d+)\\. .*\\(\`${esc(id)}\`\\))(${esc(MARK)})?([ \\t]*)$`, 'm').exec(src);
  if (!head) throw new Error(`no card for ${id} in ${name}`);
  return head;
}

/**
 * Accepts a state of a hand-written sketch or returns it to review: edits the `data-acc` mark of its navigation button
 * and the heading of its card.
 * @param {string} page file name of the sketch, a key of HAND_PAGES
 * @param {string} id state id
 * @param {boolean} on true — accept, false — return to review
 * @returns {{id: string, accepted: boolean}}
 */
function setHandAcceptance(page, id, on) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`bad state id: ${id}`);
  const htmlFile = path.join(ROOT, 'docs/wireframes', page);
  const cardFile = path.join(ROOT, 'docs/specs/sim-scenario', HAND_PAGES[page]);
  const htmlSrc = fs.readFileSync(htmlFile, 'utf8');
  const cardSrc = fs.readFileSync(cardFile, 'utf8');
  // The state's own button in the navigation: it alone carries data-sec.
  const button = new RegExp(`(<button type="button"(?: class="active")? data-sec="\\d+")( data-acc="1")?( data-name="[^"]*" hidden onclick="showState\\(this,'${esc(id)}'\\)">)`);
  const btn = button.exec(htmlSrc);
  if (!btn) throw new Error(`no navigation button for ${id} in ${page}`);
  const head = cardHead(cardSrc, id, HAND_PAGES[page]);
  const html = htmlSrc.slice(0, btn.index) + btn[1] + (on ? ' data-acc="1"' : '') + btn[3] + htmlSrc.slice(btn.index + btn[0].length);
  let cards = cardSrc;
  if (on && !head[3]) cards = cards.slice(0, head.index) + head[1] + MARK + head[4] + cards.slice(head.index + head[0].length);
  if (!on && head[3]) cards = cards.slice(0, head.index) + head[1] + head[4] + cards.slice(head.index + head[0].length);
  fs.writeFileSync(htmlFile, html);
  fs.writeFileSync(cardFile, cards);
  return { id, accepted: on };
}

/**
 * Sends a JSON answer.
 * @param {http.ServerResponse} res response
 * @param {number} code status code
 * @param {object} body payload
 */
function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/__wf/accept') {
    if (req.method !== 'POST') { json(res, 405, { error: 'POST only' }); return; }
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (c) => { raw += c; if (raw.length > 4096) req.destroy(); });
    req.on('end', () => {
      let body;
      try { body = JSON.parse(raw); } catch { json(res, 400, { error: 'bad JSON' }); return; }
      const page = body.page ? String(body.page) : '';
      if (page && page !== 'sim-scenario-editor.html' && !HAND_PAGES[page]) { json(res, 400, { error: `the switch does not serve ${page}` }); return; }
      queue = queue.then(() => (HAND_PAGES[page] ? setHandAcceptance(page, String(body.id), Boolean(body.on)) : setAcceptance(String(body.id), Boolean(body.on))))
        .then((r) => { console.log(`${r.accepted ? 'accepted' : 'to review'}: ${r.id}`); json(res, 200, r); })
        .catch((err) => { console.error(err.message); json(res, 500, { error: err.message }); });
    });
    return;
  }
  const file = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
}).listen(PORT, '127.0.0.1', () => console.log(`sketch review server: ${ROOT} on http://127.0.0.1:${PORT}`));
