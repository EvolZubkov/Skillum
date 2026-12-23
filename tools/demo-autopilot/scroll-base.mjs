/**
 * @module demo/scroll-base
 * @description Builds what the scroll demo starts from: renders the screens of the accounting portal
 * (`screens-src/scroll/*.html`) into 1920 × 1200 screenshots, takes the series of frames an author would take of the
 * long list of counterparties — the same screen after each scroll of the list, the neighbours overlapping — measures
 * where the controls and the rows are, and packs the blank scenario the autopilot loads into the question.
 *
 * The blank scenario holds the two scenes over their screenshots — «Справочник контрагентов» and «Карточка
 * контрагента» — the button «Выйти» that fails the run, the card's entry that marks the operation «Карточка открыта» and
 * finishes the run, and the goal that reads the operation. A control scenario is loaded only with a goal and without
 * dead ends: «Выйти» is the way out of the list until the autopilot stitches the list and puts the row in it.
 *
 * Outputs, in `screens/scroll/`:
 * - `layout.json` — the frames of the controls and of the target row in scene pixels, read by `scroll.config.mjs`;
 * - `frames/кадр-01.png` … — the series for «Вставка › Панорама из скриншотов…»; it does not go into the archive;
 * - `base.scenario.zip` — the blank scenario (contract version 3) with its images in `media/`;
 * - `list.png`, `card.png` — the screenshots of the scenes, for a look.
 *
 * Run: node scroll-base.mjs. Needs an installed Chrome or Edge; no dependencies.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { openBrowser } from "./lib/cdp.mjs";
import { zip } from "./lib/zip.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(here, "screens-src", "scroll");
const OUT = path.join(here, "screens", "scroll");
const FRAMES = path.join(OUT, "frames");
/** CSS pixels of the screens times this is the scene: 1280 × 800 → 1920 × 1200. */
const K = 1.5;
/**
 * Where the list stands in each frame of the series, CSS pixels of its scroll: a step of 300 of the 528 shown keeps
 * 228 px of every neighbour, as a person scrolling by the wheel would; the last frame is the end of the list.
 */
const STEP = 300;

/**
 * Renders the pages, takes the series and measures them.
 *
 * @returns {Promise<object>} The layout: per scene, the frames of the `data-id` controls; for the list also the rows.
 */
async function render() {
  rmSync(FRAMES, { recursive: true, force: true });
  mkdirSync(FRAMES, { recursive: true });
  const p = await openBrowser({
    port: 9490, profile: path.join(tmpdir(), "skillum-demo-render"), width: 1400, height: 900, pace: 0, url: "about:blank",
  });
  await p.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: K, mobile: false });
  await p.hideCursor();
  const layout = {};

  // The list: the screenshot of the scene is the list at its top; the series scrolls it to the end.
  await p.goto(pathToFileURL(path.join(SRC, "list.html")).href);
  await new Promise((r) => setTimeout(r, 400));
  const list = await p.eval((k) => {
    const box = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left * k), Math.round(b.top * k), Math.round(b.width * k), Math.round(b.height * k)]; };
    const rows = document.getElementById("rows");
    rows.scrollTop = 0;
    const ids = Object.fromEntries([...document.querySelectorAll("[data-id]")].map((e) => [e.dataset.id, box(e)]));
    const all = [...rows.querySelectorAll("[data-row]")];
    return {
      ids,
      /** The rows as they stand with the list at its top: the far ones lie below the frame of the list. */
      rows: all.map((r) => ({ title: r.querySelector(".c1").textContent, frame: box(r) })),
      /** How far the list scrolls, CSS pixels. */
      max: rows.scrollHeight - rows.clientHeight,
    };
  }, K);
  await shot(p, path.join(OUT, "list.png"));
  const tops = [];
  for (let at = 0; at < list.max; at += STEP) tops.push(at);
  // A last step of a few pixels would join nothing: the end of the list takes the place of the frame before it.
  if (list.max - tops[tops.length - 1] < STEP / 3) tops[tops.length - 1] = list.max;
  else tops.push(list.max);
  for (const [i, top] of tops.entries()) {
    await p.eval((t) => { document.getElementById("rows").scrollTop = t; }, top);
    await new Promise((r) => setTimeout(r, 150));
    await shot(p, path.join(FRAMES, `кадр-${String(i + 1).padStart(2, "0")}.png`));
  }
  layout.list = { ...list, frames: tops.length, tops };

  await p.goto(pathToFileURL(path.join(SRC, "card.html")).href);
  await new Promise((r) => setTimeout(r, 400));
  await shot(p, path.join(OUT, "card.png"));
  layout.card = {};

  await p.send("Browser.close").catch(() => {});
  return layout;
}

/**
 * Saves a screenshot of the page.
 *
 * @param {object} p - The page.
 * @param {string} file - The PNG file.
 */
async function shot(p, file) {
  const r = await p.send("Page.captureScreenshot", { format: "png" });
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

/**
 * The blank scenario: the list and the card over their screenshots, «Выйти» as the way to «Провал», the card as the
 * finale that marks the operation of the goal.
 *
 * @param {object} L - The layout.
 * @returns {object} `scenario.json`.
 */
function scenario(L) {
  const titles = { list: "Справочник контрагентов", card: "Карточка контрагента" };
  const media = ["list", "card"].map((id) => ({ id, title: titles[id], file: `media/${id}.png`, ...pngSize(path.join(OUT, `${id}.png`)) }));
  const rect = ([x, y, w, h]) => ({ x, y, w, h });
  return {
    format: "skillum.sim-scenario",
    version: 3,
    kind: "control",
    meta: {
      title: "Справочник контрагентов",
      task: "Откройте карточку контрагента ООО «Северный ветер» в справочнике контрагентов.",
      language: "ru",
      system: "Бухгалтерия",
    },
    // Two steps without progress — two clicks past the rows — and the player points at the list.
    settings: { hints: { enabled: true, afterStalls: 2 } },
    operations: [{ id: "card", title: "Карточка открыта" }],
    goal: { checks: [{ title: "Карточка «Северный ветер» открыта", when: { operation: "card", done: true }, critical: true, weight: 1 }] },
    look: {
      text: { font: "Segoe UI", size: 21, color: "#1D2433" },
      focusRing: { color: "#3B3F8F", width: 3, offset: 2 },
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
          id: "list", title: "Справочник контрагентов",
          elements: [{ id: "bg", media: "list", x: 0, y: 0 }],
          zones: [{
            id: "exit", title: "Выйти", ...rect(L.list.ids.exit), radius: 9,
            branches: [{ effects: [{ fail: { error: "Выход без карточки", message: "Вы вышли из справочника, не открыв карточку" } }] }],
          }],
        },
        {
          id: "card", title: "Карточка контрагента",
          elements: [{ id: "bg", media: "card", x: 0, y: 0 }],
          onEnter: { branches: [{ effects: [{ operation: "card" }, { finish: {} }] }] },
        },
      ],
    }],
  };
}

const layout = await render();
writeFileSync(path.join(OUT, "layout.json"), JSON.stringify(layout, null, 1));
const s = scenario(layout);
const files = [
  { name: "scenario.json", data: Buffer.from(JSON.stringify(s, null, 1), "utf8") },
  ...s.media.map((m) => ({ name: m.file, data: readFileSync(path.join(OUT, `${m.id}.png`)) })),
];
writeFileSync(path.join(OUT, "base.scenario.zip"), zip(files));
console.log(`Готово: ${OUT} — ${layout.list.frames} кадров серии, ${s.variants[0].scenes.length} сцены, base.scenario.zip`);
process.exit(0);
