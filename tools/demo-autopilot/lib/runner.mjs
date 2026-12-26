/**
 * @module demo/lib/runner
 * @description The frame every demo autopilot runs in: the command-line options, the browser and the login, the
 * steps with their prompts for the presenter, the caption plate that carries the presenter's words for a viewing
 * without one (`speak()` adds words in the middle of a step, at the moment they are about), and the editor helpers the demos
 * share (the menu bar, DS selects, the panel «Проверки», a new question in a topic, the publication).
 *
 * A demo script declares its steps with `step()` and calls `run()`. Options it understands: `--url`, `--pace
 * demo|fast|<number>`, `--auto`, `--from <step>`, `--to <step>`, `--question <id>`, `--monitor <N>`, `--zoom <k>`,
 * `--captions`, `--read <factor>`, `--port <N>`, `--list`, and for the illustrations of the author guide
 * `--guide <folder>` (no visible window, a fixed frame, `snap()` saves screenshots) with `--topic <name>`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { attach, drawMarks, openBrowser, screens } from "./cdp.mjs";

// ---------- options ----------

const argv = process.argv.slice(2);

/**
 * The value of a command-line option.
 *
 * @param {string} name - The option without `--`.
 * @param {string|null} dflt - The value when it is absent.
 * @returns {string|null}
 */
export const opt = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : dflt;
};

/**
 * Whether a command-line flag is given.
 *
 * @param {string} name - The flag without `--`.
 * @returns {boolean}
 */
export const flag = (name) => argv.includes(`--${name}`);

/** The address of the service. */
export const BASE = opt("url", "http://localhost:8081").replace(/\/$/, "");
/** The pace: 1 is a person's, smaller is faster. */
export const PACE = { demo: 1, fast: 0.15 }[opt("pace", "demo")] ?? Number(opt("pace", "1"));
/** The debugging port: not the common 9222/9333, which test browsers of other tools take. */
export const PORT = Number(opt("port", "9471"));
/** The monitor for the browser: `--monitor N` (1 — the first), by default the first one that is not the main one. */
const SCREENS = screens();
const SCREEN = opt("monitor", null)
  ? SCREENS[Number(opt("monitor", "1")) - 1]
  : SCREENS.find((m) => !m.primary) ?? SCREENS[0];
/** Whether a caption plate over the page carries the presenter's words: for a viewing without the presenter. */
const CAPTIONS = flag("captions");
/** The reading pause before each action, as a multiple of the default: `--read 0.5` halves it, `--read 0` drops it. */
const READ = Number(opt("read", "1"));
/** The folder for the illustrations of the author guide; without it `snap()` does nothing. */
export const GUIDE = opt("guide", null);
/** The frame of an illustration, css px. */
const GUIDE_SIZE = { width: 1600, height: 900 };
/** The frame now: {@link guideWide} changes it. */
let guideSize = { ...GUIDE_SIZE };

// ---------- console ----------

/** Terminal colours. */
export const C = { dim: "\x1b[2m", bold: "\x1b[1m", purple: "\x1b[35m", green: "\x1b[32m", red: "\x1b[31m", yellow: "\x1b[33m", off: "\x1b[0m" };
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let rlClosed = false;
rl.on("close", () => { rlClosed = true; });
let auto = flag("auto") || !!GUIDE;

/**
 * Asks the presenter what to do with the next step.
 *
 * @returns {Promise<"run"|"skip"|"quit">}
 */
async function ask() {
  if (auto) return "run";
  if (rlClosed) return "quit";
  const a = (await rl.question(`${C.dim}  Enter — выполнить · п — пропустить · а — дальше без остановок · в — выйти${C.off} `)).trim().toLowerCase();
  if (["п", "s", "g"].includes(a)) return "skip";
  if (["в", "q", "d"].includes(a)) return "quit";
  if (["а", "a", "f"].includes(a)) { auto = true; return "run"; }
  return "run";
}

// ---------- browser state ----------

/** The tab with the topics, the tab of the editor once it is open, and the question given by `--question`. */
export const ctx = { main: null, editor: null, questionId: opt("question", null) };

/** The page actions now happen in. */
export const page = () => ctx.editor ?? ctx.main;

/**
 * Ends the script: the cursor marker goes from every tab it was drawn in, then the process exits.
 *
 * @param {number} [code] - The exit code.
 */
async function done(code = 0) {
  for (const p of [ctx.main, ctx.editor]) if (p) await p.hideCursor();
  if (GUIDE) await ctx.main?.send("Browser.close").catch(() => {});
  rl.close();
  process.exit(code);
}

/**
 * Gives a tab the fixed frame of the illustrations and takes the notifications off it: they stack over the properties.
 *
 * @param {import("./cdp.mjs").Page} p - The tab.
 */
async function guideFrame(p) {
  if (!GUIDE) return;
  await p.send("Emulation.setDeviceMetricsOverride", { ...guideSize, deviceScaleFactor: 1, mobile: false });
  // The test's own template follows the system theme.
  await p.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  const quiet = `(() => {
    const add = () => { const s = document.createElement("style"); s.textContent = ".ou-toast{display:none!important}"; document.documentElement.append(s); };
    try { localStorage.setItem("theme", "light"); } catch { /* a blank tab has no storage */ }
    if (document.documentElement) add(); else addEventListener("DOMContentLoaded", add);
  })()`;
  await p.send("Page.addScriptToEvaluateOnNewDocument", { source: quiet });
  await p.eval(quiet);
}

/**
 * Changes the frame of the illustrations: the test run needs a wider window, or the scene does not fit beside the
 * protocol. Does nothing without `--guide`.
 *
 * @param {boolean} wide - Whether to widen the frame; `false` brings the usual one back.
 */
export async function guideWide(wide) {
  if (!GUIDE) return;
  guideSize = wide ? { width: 1840, height: 1035 } : { ...GUIDE_SIZE };
  await page().send("Emulation.setDeviceMetricsOverride", { ...guideSize, deviceScaleFactor: 1, mobile: false });
  await new Promise((r) => setTimeout(r, 600));
}

/**
 * Saves an illustration of the author guide; does nothing without `--guide`.
 *
 * @param {string} name - The file name without the extension.
 * @param {{ mark?: (object|number[])[], clip?: object|number[], pad?: number }} [o] - What to frame with a number
 *   (a spec of `Page.find` or a client frame [x, y, w, h]); the part of the window to keep, the whole window by
 *   default; the margin around that part, px.
 */
export async function snap(name, o = {}) {
  if (!GUIDE) return;
  const p = page();
  const frame = async (m) => {
    if (Array.isArray(m)) return { x: m[0], y: m[1], w: m[2], h: m[3] };
    const r = await p.find(m, 5000);
    return { x: r.x, y: r.y, w: r.w, h: r.h };
  };
  await new Promise((r) => setTimeout(r, 450));
  const marks = [];
  for (const m of o.mark ?? []) marks.push(await frame(m));
  marks.forEach((m, i) => { m.n = marks.length > 1 ? String(i + 1) : ""; });
  const params = { format: "png" };
  if (o.clip) {
    const c = await frame(o.clip);
    const pad = o.pad ?? 16;
    const x = Math.max(0, c.x - pad);
    const y = Math.max(0, c.y - pad);
    params.clip = { x, y: y + (await p.eval("scrollY")), width: Math.min(guideSize.width, c.x + c.w + pad) - x, height: Math.min(guideSize.height, c.y + c.h + pad) - y, scale: 1 };
  }
  await p.eval("document.getElementById('__demo_cursor')?.style.setProperty('display', 'none')");
  await p.eval(drawMarks, marks);
  const shot = await p.send("Page.captureScreenshot", params);
  await p.eval(drawMarks, []);
  await p.eval("document.getElementById('__demo_cursor')?.style.removeProperty('display')");
  mkdirSync(GUIDE, { recursive: true });
  writeFileSync(path.join(GUIDE, `${name}.png`), Buffer.from(shot.data, "base64"));
}

/** The caption shown now, so that a tab opened in the middle of a step gets it too. */
let shownCaption = null;
/** The heading of the step running now, for the words `speak()` adds in the middle of it. */
let stepHead = "";

/**
 * Shows a caption in every open tab, when captions are on.
 *
 * @param {{ head: string, lines: string[] }} c - The caption.
 */
async function caption(c) {
  if (!CAPTIONS) return;
  shownCaption = c;
  for (const p of [ctx.main, ctx.editor]) if (p) await p.caption(c);
}

/** Gives a tab opened during a step the caption the other tab shows. */
async function captionNewTabs() {
  if (!CAPTIONS || !shownCaption) return;
  for (const p of [ctx.main, ctx.editor]) if (p && !p.captionScriptId) await p.caption(shownCaption);
}

/**
 * How long a caption stays before the action it is about: long enough to read the words at an unhurried pace.
 *
 * @param {{ head: string, lines: string[] }} c - The caption.
 * @returns {number} Milliseconds.
 */
function readingTime(c) {
  const chars = c.lines.join(" ").length;
  return READ * Math.min(10000, Math.max(2000, 600 + chars * 50));
}

/**
 * The presenter's words in the middle of a step, right before the action they are about: printed for the presenter
 * and, with captions, shown on the plate in place of the step's words, with a pause to read them.
 *
 * @param {string} text - The words, in «…» like the `say` of a step.
 */
export async function speak(text) {
  console.log(`  ${C.green}Говорим:${C.off} ${text}`);
  if (!CAPTIONS) return;
  const c = { head: stepHead, lines: [unquote(text)] };
  await caption(c);
  await new Promise((r) => setTimeout(r, readingTime(c)));
}

/** The words without their «…». */
const unquote = (l) => l.replace(/^«(.*)»\.?$/s, "$1");

// ---------- the steps ----------

/**
 * One step of a demo: what happens (`does`, for the console), the presenter's words (`say`: the console and the
 * caption plate), and the action.
 *
 * @typedef {{ id: string, title: string, does: string, say?: string[], run: () => Promise<void> }} Step
 */

/** @type {Step[]} */
const steps = [];

/**
 * Adds a step.
 *
 * @param {Step} s - The step.
 */
export const step = (s) => { steps.push(s); };

/**
 * The caption of a step: its number and title, and the presenter's words without the quotes; a step without words
 * shows what happens.
 *
 * @param {number} i - The step's index.
 * @returns {{ head: string, lines: string[] }}
 */
function stepCaption(i) {
  const s = steps[i];
  const said = (s.say ?? []).map(unquote);
  return { head: `Шаг ${i + 1} из ${steps.length} · ${s.title}`, lines: said.length ? said : [s.does] };
}

// ---------- editor helpers ----------

/**
 * Clicks an element until another one appears: a press can be lost while the window rebuilds after a layer closes.
 *
 * @param {object} spec - What to click.
 * @param {object} expect - What must appear.
 * @param {number} [tries] - How many clicks at most.
 */
export async function clickUntil(spec, expect, tries = 3) {
  const p = page();
  for (let i = 0; i < tries; i += 1) {
    await p.click(spec, { timeout: 20000 });
    try {
      await p.find(expect, 3000);
      return;
    } catch {
      // try again
    }
  }
  await p.find(expect, 1000);
}

/** A regular expression source that matches a menu item starting with the given words. */
const startsWith = (item) => `/^${item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`;

/**
 * Throws when the menu item is missing or off, with the reason the editor gives.
 *
 * @param {string} text - The item, as `startsWith` makes it.
 * @param {string} where - Words for the error.
 */
async function assertItem(text, where) {
  const p = page();
  const why = await p.eval((t) => {
    const re = new RegExp(t.slice(1, -1));
    const menus = [...document.querySelectorAll("[role=menu]")];
    const el = [...(menus[menus.length - 1]?.querySelectorAll("[role^=menuitem]") ?? [])].find((e) => re.test(e.innerText.trim()));
    if (!el) return "нет такого пункта";
    return el.disabled || el.getAttribute("aria-disabled") === "true" ? `пункт выключен: ${el.title || el.getAttribute("aria-label") || ""}` : "";
  }, text);
  if (why) { await p.press("Escape"); await p.press("Escape"); throw new Error(`«${where}»: ${why}`); }
}

/**
 * Opens a menu of the menu bar and picks an item, optionally an item of its submenu; an item that is off says why,
 * and the step stops on it.
 *
 * @param {string} top - The menu of the bar.
 * @param {string} item - Its item.
 * @param {string} [sub] - The item of the item's submenu.
 */
export async function menu(top, item, sub) {
  const p = page();
  await p.click({ role: "button", text: top });
  await p.beat(500);
  // The first press after the tab comes to the front can be swallowed: open the menu once more if it is not open.
  if (!(await p.has({ sel: "[role=menu]" }))) await p.click({ role: "button", text: top });
  await p.find({ sel: "[role=menu]" }, 5000);
  await assertItem(startsWith(item), `${top} › ${item}`);
  await p.click({ role: "menuitem", text: startsWith(item), within: "[role=menu]" });
  if (!sub) return;
  await p.waitFor(() => document.querySelectorAll("[role=menu]").length > 1, [], { what: `подменю «${item}»` });
  await p.beat(300);
  await assertItem(startsWith(sub), `${top} › ${item} › ${sub}`);
  await p.click({ role: "menuitem", text: startsWith(sub), within: "[role=menu]" });
}

/** Closes the panel «Проверки» under the canvas: it takes half the height of the scene. */
export async function closeChecks() {
  const p = page();
  if (await p.has({ role: "button", label: "Закрыть панель" })) await p.click({ role: "button", label: "Закрыть панель" });
}

/**
 * Picks an option of a DS select: opens it by its trigger and clicks the option.
 *
 * @param {object} trigger - The select's button.
 * @param {string} option - The option.
 */
export async function choose(trigger, option) {
  const p = page();
  await p.click(trigger);
  await p.beat(300);
  await p.click({ role: "option", text: option });
  await p.beat(300);
}

/**
 * The first three steps of every demo: a new question of the type «Сценарий» in a topic, its task, and the editor
 * opened from the drawer in a new tab.
 *
 * @param {{ topic: string, prompt: string, say?: string[], guide?: string, before?: Step[] }} given - The topic and the task of the
 *   question; `guide` — the prefix of the illustrations of the question's drawer (none without it); `before` — steps done in the drawer before the editor opens (their ids start with `q.`, so that
 *   `--question` skips them too).
 */
export function questionSteps(given) {
  const q = { ...given, topic: opt("topic", given.topic) };
  step({
    id: "q.1", title: "Вопрос: ящик нового вопроса",
    does: `«Темы и вопросы» › тема «${q.topic}» › меню темы › «Добавить вопрос».`,
    say: q.say,
    run: async () => {
      const p = ctx.main;
      if (!(await p.eval(() => location.pathname)).startsWith("/author/content")) await p.goto(`${BASE}/author/content`);
      const row = await p.find({ sel: "[role=button]", text: `/^${q.topic}/` });
      await p.moveTo(row.x + row.w - 40, row.cy);
      // The menu button of the topic's row: the one on the same line.
      const btn = await p.eval((cy) => {
        const b = [...document.querySelectorAll("button[aria-label='Действия темы']")].map((e) => e.getBoundingClientRect())
          .find((r) => Math.abs(r.top + r.height / 2 - cy) < 12);
        return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
      }, row.cy);
      if (!btn) throw new Error("нет кнопки меню темы");
      await p.clickAt(btn.x, btn.y);
      await p.click({ role: "button", text: "Добавить вопрос" });
      await p.find({ role: "dialog" });
    },
  });
  step({
    id: "q.2", title: "Вопрос: тип и текст задания",
    does: `Тип вопроса — «Сценарий», текст задания: «${q.prompt}».`,
    say: ["«Тип вопроса — «Сценарий». Текст задания участник увидит над симулятором всё время прохождения»."],
    run: async () => {
      const p = ctx.main;
      await choose({ role: "button", text: "/^(Один ответ|Несколько ответов|Сценарий)$/", within: "[role=dialog]" }, "Сценарий");
      await p.click({ sel: "textarea", within: "[role=dialog]" });
      await p.type(q.prompt);
      if (q.guide) {
        await snap(`${q.guide}-question`, { clip: { role: "dialog" }, pad: 0, mark: [
          { role: "button", text: "Сценарий", within: "[role=dialog]" },
          { sel: "textarea", within: "[role=dialog]" },
          { role: "button", text: "Открыть в редакторе" },
        ] });
      }
    },
  });
  for (const s of q.before ?? []) step(s);
  step({
    id: "q.3", title: "Вопрос: открыть редактор сценария",
    does: "«Открыть в редакторе»: ящик сохраняет вопрос, редактор открывается в новой вкладке.",
    say: ["«Сам сценарий собирается в отдельном редакторе. Вопрос сохраняется, редактор открывается в новой вкладке»."],
    run: async () => {
      const p = ctx.main;
      const before = new Set((await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).map((t) => t.id));
      await p.click({ role: "button", text: "Открыть в редакторе" });
      ctx.editor = await attach(PORT, PACE, (t) => /\/author\/questions\/[^/]+\/scenario/.test(t.url) && !before.has(t.id), 30000);
      await prepareEditor();
      if (q.guide) await snap(`${q.guide}-start`);
    },
  });
}

/**
 * The last step of every demo: save, then publish the draft.
 *
 * @param {string[]} [say] - The presenter's words.
 * @param {string} [guide] - The name of the illustration with the two buttons; none without it.
 */
export function publishStep(say, guide) {
  step({
    id: "pub", title: "Публикация",
    does: "«Сохранить», затем «Опубликовать» на панели инструментов. Черновик становится рабочей версией вопроса.",
    say: say ?? ["«Пока не опубликовано, автор может править сколько угодно: участники видят только рабочую версию»."],
    run: async () => {
      const p = page();
      if (guide) await snap(guide, { mark: [{ role: "button", label: "Сохранить" }, { role: "button", label: "Опубликовать" }] });
      if (await p.has({ role: "button", label: "Сохранить", disabled: false })) {
        await p.click({ role: "button", label: "Сохранить", disabled: false });
        await p.waitFor(() => /Сохранено/.test(document.body.innerText), [], { timeout: 20000, what: "сохранения" });
        await p.beat(600);
      }
      await p.click({ role: "button", label: "Опубликовать", disabled: false }, { timeout: 20000 });
      await p.waitFor(() => !/не опубликовано/.test(document.body.innerText), [], { timeout: 20000, what: "публикации" });
    },
  });
}

// ---------- the run ----------

/** A freshly opened editor tab: wait until the editor is up. */
async function prepareEditor() {
  const p = ctx.editor;
  await p.waitFor(() => (document.getElementById("root")?.children.length ?? 0) > 0, [], { timeout: 30000, what: "окна редактора" });
  await p.find({ role: "button", text: "Файл" }, 30000);
  await guideFrame(p);
}

/**
 * Opens the browser and makes sure the presenter is logged in.
 *
 * @param {string} profile - The browser profile folder.
 */
async function start(profile) {
  ctx.main = await openBrowser({
    // Illustration runs go side by side, each on its own port with its own profile.
    port: PORT, profile: GUIDE ? path.join(profile, `guide-${PORT}`) : profile, width: 1600, height: 950, pace: PACE, url: "about:blank",
    pick: (t) => !/\/scenario/.test(t.url), screen: SCREEN, zoom: Number(opt("zoom", "1")), headless: !!GUIDE,
  });
  await guideFrame(ctx.main);
  await ctx.main.goto(`${BASE}/login`);
  // The editor remembers its view in the browser: an illustration run starts from the view a new author sees.
  if (GUIDE) {
    await ctx.main.eval(() => { localStorage.clear(); localStorage.setItem("theme", "light"); });
    await ctx.main.goto(`${BASE}/login`);
  }
  const me = () => ctx.main.eval(() => fetch("/api/auth/me", { credentials: "include" }).then((r) => r.ok));
  if (!(await me())) {
    const email = process.env.SKILLUM_EMAIL;
    const password = process.env.SKILLUM_PASSWORD;
    if (email && password) {
      const status = await ctx.main.eval((e, pw) => fetch("/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ email: e, password: pw }),
      }).then((r) => r.status), email, password);
      if (status !== 200) throw new Error(`вход не удался: HTTP ${status}`);
    } else {
      await rl.question(`${C.yellow}Войдите в открывшемся окне браузера и нажмите Enter здесь.${C.off} `);
      if (!(await me())) throw new Error("вход не выполнен");
    }
  }
  const open = ((await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()) ?? [])
    .find((t) => t.type === "page" && /\/author\/questions\/[^/]+\/scenario/.test(t.url));
  if (opt("from", null) && open && !ctx.questionId) {
    // Resuming in the middle: the editor tab of the earlier run is still open, keep its unsaved state.
    ctx.editor = await attach(PORT, PACE, (t) => t.id === open.id);
  } else if (ctx.questionId) {
    await ctx.main.goto(`${BASE}/author/questions/${ctx.questionId}/scenario`);
    ctx.editor = ctx.main;
    await prepareEditor();
  } else {
    await ctx.main.goto(`${BASE}/author/content`);
  }
}

/**
 * Runs the declared steps: lists them with `--list`, otherwise opens the browser and goes through them, waiting for
 * Enter before each one unless `--auto` is given.
 *
 * @param {{ title: string, profile: string, shots: string, finale: string }} o - The demo's name for the console,
 *   the browser profile folder, the folder for screenshots of failed steps, and the words of the closing caption.
 */
export async function run(o) {
  if (flag("list")) {
    steps.forEach((s, i) => console.log(`${String(i + 1).padStart(2)}. [${s.id}] ${s.title} — ${s.does}`));
    process.exit(0);
  }

  process.on("SIGINT", () => { void done(130); });
  rl.on("SIGINT", () => { void done(130); });

  console.log(`${C.bold}${o.title}${C.off} · ${BASE} · темп ${PACE}`);
  await start(o.profile);

  let from = 0;
  // With `--question` the question and its editor already exist: start right after the steps that make them.
  if (ctx.questionId) from = steps.findIndex((s) => !s.id.startsWith("q."));
  const fromArg = opt("from", null);
  if (fromArg) from = Number(fromArg) - 1;
  const to = Number(opt("to", String(steps.length)));

  for (let i = from; i < Math.min(to, steps.length); i += 1) {
    const s = steps[i];
    console.log(`\n${C.purple}${C.bold}── ${i + 1}/${steps.length} · ${s.title}${C.off}`);
    console.log(`  ${C.bold}Сейчас:${C.off} ${s.does}`);
    for (const line of s.say ?? []) console.log(`  ${C.green}Говорим:${C.off} ${line}`);
    const cap = stepCaption(i);
    stepHead = cap.head;
    await caption(cap);
    for (;;) {
      const a = await ask();
      if (a === "quit") await done();
      if (a === "skip") { console.log(`  ${C.dim}пропущено${C.off}`); break; }
      if (CAPTIONS && auto) await new Promise((r) => setTimeout(r, readingTime(cap)));
      try {
        await s.run();
        // The last words said in the middle of the step stay on the plate a moment after its action.
        if (CAPTIONS && shownCaption !== cap) await new Promise((r) => setTimeout(r, 1200 * READ));
        await captionNewTabs();
        if (flag("guide-steps")) await snap(`step-${String(i + 1).padStart(2, "0")}`);
        console.log(`  ${C.green}готово${C.off}`);
        break;
      } catch (e) {
        const shot = path.join(o.shots, `fail-${String(i + 1).padStart(2, "0")}.png`);
        await page().screenshot(shot).catch(() => {});
        console.log(`  ${C.red}Не получилось: ${e.message}${C.off}\n  ${C.dim}снимок экрана: ${shot}${C.off}`);
        console.log(`  ${C.yellow}Доделайте руками и нажмите «п», или Enter — повторить шаг.${C.off}`);
        // Nobody watches an illustration run: a failed step ends it.
        if (GUIDE) {
          await page().click({ sel: "button", text: "/^\\d+ ошиб/" }, { timeout: 3000 }).catch(() => {});
          await snap("failed");
          await done(1);
        }
        auto = false;
      }
    }
  }

  console.log(`\n${C.bold}Сборка завершена.${C.off} Вкладка редактора остаётся открытой.`);
  if (CAPTIONS) {
    await caption({ head: "Готово", lines: [o.finale] });
    await new Promise((r) => setTimeout(r, 5000));
  }
  await done();
}
