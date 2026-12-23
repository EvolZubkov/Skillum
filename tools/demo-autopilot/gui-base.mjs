/**
 * @module demo/gui-base
 * @description Builds what the GUI demo starts from: renders the screens of the travel request portal
 * (`screens-src/gui/*.html`) into 1920 × 1200 screenshots, cuts out the images of the elements and of the open levels
 * (the menu «Заявка», the city list), measures where every control of the screens is, and packs the blank scenario the
 * autopilot loads into the question — the screens as scenes, the hidden elements, the plain transitions, the final
 * scene, the operation «Заявка отправлена» with its check (a control scenario cannot be loaded without a goal).
 * Everything the demo is about (menus, fields, checks, keys, the goal, the routes) the autopilot builds on top.
 *
 * Outputs, in `screens/gui/`:
 * - `layout.json` — the frames of the controls in scene pixels, read by `gui.config.mjs`;
 * - `base.scenario.zip` — the blank scenario (contract version 3) with its images in `media/`;
 * - the PNG files themselves, for a look.
 *
 * Run: node gui-base.mjs. Needs an installed Chrome or Edge; no dependencies (the ZIP is written by hand, stored).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openBrowser } from "./lib/cdp.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, "screens-src", "gui");
const OUT = path.join(here, "screens", "gui");
/** CSS pixels of the screens times this is the scene: 1280 × 800 → 1920 × 1200. */
const K = 1.5;

/** The scenes of the base: their source page, id and title. */
const SCENES = [
  { id: "list", title: "Мои заявки", html: "list.html" },
  { id: "form", title: "Новая заявка", html: "form.html" },
  { id: "done", title: "Заявка отправлена", html: "done.html" },
];

// ---------- rendering ----------

/**
 * Renders the pages and measures them.
 *
 * @returns {Promise<object>} The layout: per scene, the frames of `data-id` controls, the elements and the levels.
 */
async function render() {
  mkdirSync(OUT, { recursive: true });
  const p = await openBrowser({
    port: 9489, profile: path.join(tmpdir(), "skillum-demo-render"), width: 1400, height: 900, pace: 0, url: "about:blank",
  });
  await p.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: K, mobile: false });
  await p.hideCursor();
  const layout = {};
  for (const sc of SCENES) {
    await p.goto(pathToFileURL(path.join(SRC, sc.html)).href);
    await new Promise((r) => setTimeout(r, 400));
    const m = await p.eval((k) => {
      const box = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left * k), Math.round(b.top * k), Math.round(b.width * k), Math.round(b.height * k)]; };
      const ids = Object.fromEntries([...document.querySelectorAll("[data-id]")].map((e) => [e.dataset.id, box(e)]));
      const els = Object.fromEntries([...document.querySelectorAll("[data-el]")].map((e) => [e.dataset.el, box(e)]));
      const lvls = Object.fromEntries([...document.querySelectorAll("[data-media]")].map((e) => [e.dataset.media, {
        frame: box(e),
        items: Object.fromEntries([...e.querySelectorAll("[data-item],[data-row]")].map((i) => [i.dataset.item ?? i.dataset.row, box(i)])),
      }]));
      return { ids, els, lvls };
    }, K);
    // The background: the page without its elements and levels.
    await p.eval(() => document.querySelectorAll(".el,.lvl").forEach((e) => { e.style.visibility = "hidden"; }));
    await shot(p, path.join(OUT, `${sc.id}.png`));
    // Each element and level alone, cut out at its frame.
    for (const [id, f] of [...Object.entries(m.els), ...Object.entries(m.lvls).map(([i, l]) => [i, l.frame])]) {
      await p.eval((x) => document.querySelectorAll(".el,.lvl").forEach((e) => {
        e.style.visibility = e.dataset.el === x || e.dataset.media === x ? "visible" : "hidden";
      }), id);
      await shot(p, path.join(OUT, `${id}.png`), f);
    }
    layout[sc.id] = m;
  }
  await p.send("Browser.close").catch(() => {});
  return layout;
}

/**
 * Saves a screenshot of the page, or of a frame of it in scene pixels.
 *
 * @param {object} p - The page.
 * @param {string} file - The PNG file.
 * @param {number[]} [f] - The frame `[x, y, w, h]` in scene pixels.
 */
async function shot(p, file, f) {
  const clip = f ? { x: f[0] / K, y: f[1] / K, width: f[2] / K, height: f[3] / K, scale: 1 } : undefined;
  const r = await p.send("Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
  writeFileSync(file, Buffer.from(r.data, "base64"));
}

/**
 * The size of a PNG, from its header.
 *
 * @param {string} file - The PNG file.
 * @returns {{ w: number, h: number }}
 */
function pngSize(file) {
  const b = readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

// ---------- the blank scenario ----------

/**
 * The blank scenario: three scenes over their screenshots, the hidden elements of the form, «+ Новая заявка»,
 * «Отмена» and «Отправить на согласование» as plain transitions, and the final scene. The archive import accepts only a
 * scenario that can be played to its end, so the way to the finale is there from the start.
 *
 * @param {object} L - The layout.
 * @returns {object} `scenario.json`.
 */
function scenario(L) {
  const titles = {
    list: "Мои заявки", form: "Новая заявка", done: "Заявка отправлена", "hotel-note": "Про гостиницу",
    "purpose-error": "Ошибка: нет цели", saving: "Сохранение…", saved: "Черновик сохранён",
    "menu-request": "Меню «Заявка»", "city-list": "Список городов",
  };
  const media = ["list", "form", "done", ...Object.keys(L.form.els), ...Object.keys(L.list.lvls), ...Object.keys(L.form.lvls)]
    .map((id) => ({ id, title: titles[id] ?? id, file: `media/${id}.png`, ...pngSize(path.join(OUT, `${id}.png`)) }));
  const rect = ([x, y, w, h]) => ({ x, y, w, h });
  const el = (id, f) => ({ id, media: id, x: f[0], y: f[1], hidden: true });
  return {
    format: "skillum.sim-scenario",
    version: 3,
    kind: "control",
    meta: {
      title: "Заявка на командировку",
      task: "Оформите заявку на командировку в Казань с 12.01.2027 по 16.01.2027: поездом, с гостиницей, цель поездки — «Аудит филиала». Сохраните черновик и отправьте заявку на согласование.",
      language: "ru",
      system: "Портал сотрудника",
    },
    settings: { hints: { enabled: true, afterStalls: 3 } },
    // A control scenario needs a goal from the start; the autopilot marks the operation and adds the field checks.
    operations: [{ id: "sent", title: "Заявка отправлена" }],
    goal: { checks: [{ title: "Заявка отправлена", when: { operation: "sent", done: true }, critical: true, weight: 1 }] },
    look: {
      text: { font: "Segoe UI", size: 21, color: "#1D2433" },
      frame: { normal: { borderColor: "#B9C3D1", borderWidth: 2, background: "#FFFFFF" }, focus: { borderColor: "#1F7A8C", borderWidth: 3, background: "#FFFFFF" } },
      selection: { background: "#1F7A8C", color: "#FFFFFF" },
      focusRing: { color: "#1F7A8C", width: 3, offset: 2 },
    },
    media,
    variants: [{
      id: "monitor-wuxga",
      title: "Монитор WUXGA",
      preset: "monitor-wuxga",
      type: "desktop",
      screen: { w: 1920, h: 1200 },
      dpr: 1,
      start: "list",
      scenes: [
        {
          id: "list", title: "Мои заявки",
          elements: [{ id: "bg", media: "list", x: 0, y: 0 }],
          zones: [{ id: "new-request", title: "+ Новая заявка", ...rect(L.list.ids["new-request"]), radius: 9, branches: [{ effects: [{ goto: "form" }] }] }],
        },
        {
          id: "form", title: "Новая заявка",
          elements: [{ id: "bg", media: "form", x: 0, y: 0 }, ...Object.entries(L.form.els).map(([id, f]) => el(id, f))],
          zones: [
            { id: "send", title: "Отправить на согласование", ...rect(L.form.ids.send), radius: 9, branches: [{ effects: [{ operation: "sent" }, { goto: "done" }] }] },
            { id: "cancel", title: "Отмена", ...rect(L.form.ids.cancel), radius: 9, branches: [{ effects: [{ goto: "list" }] }] },
          ],
        },
        {
          id: "done", title: "Заявка отправлена",
          elements: [{ id: "bg", media: "done", x: 0, y: 0 }],
          onEnter: { branches: [{ effects: [{ finish: {} }] }] },
        },
      ],
    }],
  };
}

// ---------- a stored ZIP ----------

/** CRC-32 table. */
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

/**
 * CRC-32 of a buffer.
 *
 * @param {Buffer} b - The bytes.
 * @returns {number}
 */
function crc32(b) {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * A ZIP archive of the files, stored without compression (PNG is compressed already), UTF-8 names.
 *
 * @param {{ name: string, data: Buffer }[]} files - The files.
 * @returns {Buffer}
 */
function zip(files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8");
    const crc = crc32(f.data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6);
    head.writeUInt32LE(crc, 14); head.writeUInt32LE(f.data.length, 18); head.writeUInt32LE(f.data.length, 22);
    head.writeUInt16LE(name.length, 26);
    local.push(head, name, f.data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(f.data.length, 20); dir.writeUInt32LE(f.data.length, 24);
    dir.writeUInt16LE(name.length, 28); dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += head.length + name.length + f.data.length;
  }
  const size = central.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

// ---------- run ----------

const layout = await render();
writeFileSync(path.join(OUT, "layout.json"), JSON.stringify(layout, null, 1));
const s = scenario(layout);
const files = [
  { name: "scenario.json", data: Buffer.from(JSON.stringify(s, null, 1), "utf8") },
  ...s.media.map((m) => ({ name: m.file, data: readFileSync(path.join(OUT, `${m.id}.png`)) })),
];
writeFileSync(path.join(OUT, "base.scenario.zip"), zip(files));
console.log(`Готово: ${OUT} — ${s.media.length} изображений, ${s.variants[0].scenes.length} сцены, base.scenario.zip`);
process.exit(0);
