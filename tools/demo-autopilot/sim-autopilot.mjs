/**
 * @module demo/sim-autopilot
 * @description The demo-day autopilot: builds the simulator of block 2 of the demo-day script (see README.md)
 * in a visible browser, as a person would. Before each action it prints what it is about to do and the words for the
 * presenter, then waits for Enter: the presenter speaks, presses Enter, the action happens.
 *
 * Run: node sim-autopilot.mjs [--url http://localhost:8081] [--pace demo|fast|<number>] [--auto] [--from <step>]
 *      [--to <step>] [--question <id>] [--monitor <N>] [--zoom <1.25>] [--captions] [--list]
 * `--captions` draws a plate over the page with the step, what happens and the presenter's words, for a screen
 * recording without a voice; with `--auto` each caption stays long enough to read before its action
 * (`--read <factor>` scales that pause).
 * The browser opens on the first monitor that is not the main one (`--monitor 1` — the main one), maximised.
 * `--zoom` enlarges the whole window for the audience; it applies when the browser starts, not to an open one.
 * Login: SKILLUM_EMAIL and SKILLUM_PASSWORD, or log in by hand in the opened window when asked.
 * No dependencies: Node 22+ and an installed Chrome or Edge.
 */
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { attach, openBrowser, screens } from "./lib/cdp.mjs";
import config from "./demo.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// ---------- options ----------

const argv = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : dflt;
};
const flag = (name) => argv.includes(`--${name}`);
const BASE = opt("url", "http://localhost:8081").replace(/\/$/, "");
const PACE = { demo: 1, fast: 0.15 }[opt("pace", "demo")] ?? Number(opt("pace", "1"));
/** The debugging port: not the common 9222/9333, which test browsers of other tools take. */
const PORT = Number(opt("port", "9471"));
/** The monitor for the browser: `--monitor N` (1 — the first), by default the first one that is not the main one. */
const SCREENS = screens();
const SCREEN = opt("monitor", null)
  ? SCREENS[Number(opt("monitor", "1")) - 1]
  : SCREENS.find((m) => !m.primary) ?? SCREENS[0];

// ---------- console ----------

const C = { dim: "\x1b[2m", bold: "\x1b[1m", purple: "\x1b[35m", green: "\x1b[32m", red: "\x1b[31m", yellow: "\x1b[33m", off: "\x1b[0m" };
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
let rlClosed = false;
rl.on("close", () => { rlClosed = true; });
let auto = flag("auto");
/** Whether a caption plate over the page says what happens: for a recording without the presenter's voice. */
const CAPTIONS = flag("captions");
/** The reading pause before each action, as a multiple of the default: `--read 0.5` halves it, `--read 0` drops it. */
const READ = Number(opt("read", "1"));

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

/** The tab with the topics, and the tab of the editor once it is open. */
const ctx = { main: null, editor: null, questionId: opt("question", null), scenes: new Map() };

/**
 * Ends the script: the cursor marker goes from every tab it was drawn in, then the process exits.
 *
 * @param {number} [code] - The exit code.
 */
async function done(code = 0) {
  for (const p of [ctx.main, ctx.editor]) if (p) await p.hideCursor();
  rl.close();
  process.exit(code);
}

/** The page actions now happen in. */
const page = () => ctx.editor ?? ctx.main;

/** The caption shown now, so that a tab opened in the middle of a step gets it too. */
let shownCaption = null;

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
 * The caption of a step: its number and title, what happens, and the presenter's words without the quotes.
 *
 * @param {number} i - The step's index.
 * @returns {{ head: string, lines: string[] }}
 */
function stepCaption(i) {
  const s = steps[i];
  const said = (s.say ?? []).map((l) => l.replace(/^«(.*)»\.?$/s, "$1"));
  return { head: `Шаг ${i + 1} из ${steps.length} · ${s.title}`, lines: [s.does, ...said] };
}

/**
 * How long a caption stays before its action in the run without stops: long enough to read it.
 *
 * @param {{ head: string, lines: string[] }} c - The caption.
 * @returns {number} Milliseconds.
 */
function readingTime(c) {
  const chars = c.lines.join(" ").length;
  return READ * Math.min(5000, Math.max(1500, 800 + chars * 22));
}

/**
 * Converts a point of the screenshot into the client point of the canvas of the scene shown now.
 *
 * @param {number} x - Screenshot x.
 * @param {number} y - Screenshot y.
 * @returns {Promise<{x:number,y:number}>}
 */
async function canvasPoint(x, y) {
  const r = await page().waitFor(() => {
    const el = document.querySelector(".tb-simed-canvas");
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return b.width > 10 ? { x: b.left, y: b.top, w: b.width } : null;
  }, [], { what: "холста сцены" });
  const k = r.w / config.sceneSize[0];
  return { x: r.x + x * k, y: r.y + y * k };
}

/**
 * Converts a point of the screenshot into the client point of the player of the test run or of the recording.
 */
async function playerPoint(x, y) {
  const r = await page().waitFor(() => {
    const host = document.querySelector(".tb-simed-run__player");
    if (!host) return null;
    const roots = [host, ...[...host.querySelectorAll("*")].filter((e) => e.shadowRoot).map((e) => e.shadowRoot)];
    let best = null;
    for (const root of roots) {
      for (const img of root.querySelectorAll("img")) {
        const b = img.getBoundingClientRect();
        if (b.width > 100 && (!best || b.width * b.height > best.w * best.h)) best = { x: b.left, y: b.top, w: b.width, h: b.height };
      }
    }
    return best;
  }, [], { what: "сцены в плеере" });
  const k = r.w / config.sceneSize[0];
  return { x: r.x + x * k, y: r.y + y * k };
}

/**
 * Clicks an element until another one appears: a press can be lost while the window rebuilds after a layer closes.
 *
 * @param {object} spec - What to click.
 * @param {object} expect - What must appear.
 * @param {number} [tries] - How many clicks at most.
 */
async function clickUntil(spec, expect, tries = 3) {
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

/** How many zones the scene shown now has, from the line under the canvas. */
const zoneCount = () => page().eval(() => Number((document.body.innerText.match(/· зон (\d+) ·/) ?? [0, 0])[1]));

/** Opens a menu of the menu bar and picks an item; an item that is off says why, and the step stops on it. */
async function menu(top, item) {
  const p = page();
  await p.click({ role: "button", text: top });
  await p.beat(500);
  // The first press after the tab comes to the front can be swallowed: open the menu once more if it is not open.
  if (!(await p.has({ sel: "[role=menu]" }))) await p.click({ role: "button", text: top });
  await p.find({ sel: "[role=menu]" }, 5000);
  const text = `/^${item.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`;
  const why = await p.eval((t) => {
    const re = new RegExp(t.slice(1, -1));
    const el = [...document.querySelectorAll("[role=menu] [role^=menuitem]")].find((e) => re.test(e.innerText.trim()));
    if (!el) return "нет такого пункта";
    return el.disabled || el.getAttribute("aria-disabled") === "true" ? `пункт выключен: ${el.title || el.getAttribute("aria-label") || ""}` : "";
  }, text);
  if (why) { await p.press("Escape"); throw new Error(`«${top} › ${item}»: ${why}`); }
  await p.click({ role: "menuitem", text, within: "[role=menu]" });
}

/** Closes the panel «Проверки» under the canvas: it takes half the height of the scene. */
async function closeChecks() {
  const p = page();
  if (await p.has({ role: "button", label: "Закрыть панель" })) await p.click({ role: "button", label: "Закрыть панель" });
}

/** Selects a scene in the tree of «Структура» and fits it into the window. */
async function selectScene(title) {
  const p = page();
  await closeChecks();
  if (await p.has({ role: "tab", text: "Структура" })) await p.click({ role: "tab", text: "Структура" });
  await p.click({ sel: ".ou-tree__label", text: title, within: "[role=tree][aria-label='Структура сценария']" });
  // Fit the scene into the canvas: the toolbar button, not Ctrl+0, which a focused tree row may take for itself.
  await p.click({ role: "button", label: "Вписать в окно", disabled: false });
  await p.beat(400);
}

/** Picks an option of a DS select: opens it by its trigger and clicks the option. */
async function choose(trigger, option) {
  const p = page();
  await p.click(trigger);
  await p.beat(300);
  await p.click({ role: "option", text: option });
  await p.beat(300);
}

/** The reaction popover's selects, in order: «Что сделать», «С чем» or «Операция». */
const rxSelect = (nth) => ({ sel: ".ou-select button, .ou-select [role=combobox]", within: ".tb-simed-rxpop", nth });

/** Adds one reaction to the event shown in the properties, and sets it. */
async function addReaction(r) {
  const p = page();
  await p.click({ role: "button", text: "Добавить реакцию", within: ".tb-simed-inspector, aside, body", last: true });
  await p.find({ sel: ".tb-simed-rxpop" });
  await p.beat(500);
  if (r.kind === "goto") {
    await choose(rxSelect(0), "Перейти на сцену");
    await choose(rxSelect(1), r.scene);
  } else if (r.kind === "operation") {
    await choose(rxSelect(0), "Отметить операцию");
    if (!(await p.has({ label: "Название новой операции" }))) await choose(rxSelect(1), "Новая операция…");
    await p.click({ label: "Название новой операции" });
    await p.type(r.title);
    await p.beat(400);
    await p.click({ role: "button", text: "Создать", within: ".tb-simed-rxpop" });
  } else if (r.kind === "finish") {
    await choose(rxSelect(0), "Завершить прогон");
  }
  await p.beat(600);
  await p.press("Escape");
  await p.beat(300);
}

/** Words for a reaction, for the console. */
const rxWords = (r) => (r.kind === "goto" ? `«Перейти на сцену» › ${r.scene}` : r.kind === "operation" ? `«Отметить операцию» › «Новая операция…» › «${r.title}»` : "«Завершить прогон»");

/** Clicks the centre of the zone of a scene in the player. */
async function clickZoneInPlayer(i) {
  const [x, y, w, h] = config.scenes[i].zone.frame;
  const pt = await playerPoint(x + w / 2, y + h / 2);
  await page().clickAt(pt.x, pt.y);
  await page().beat(900);
}

// ---------- the steps ----------

/** @type {{ id: string, title: string, does: string, say?: string[], run: () => Promise<void> }[]} */
const steps = [];
const step = (s) => steps.push(s);

step({
  id: "2.1", title: "Вопрос: ящик нового вопроса",
  does: `«Темы и вопросы» › тема «${config.topic}» › меню темы › «Добавить вопрос».`,
  say: ["«Сценарий — обычный вопрос в теме. Тема и есть банк сценариев: можно положить несколько сценариев на одну операцию, и тест выдаст участнику один из них»."],
  run: async () => {
    const p = ctx.main;
    if (!(await p.eval(() => location.pathname)).startsWith("/author/content")) await p.goto(`${BASE}/author/content`);
    const row = await p.find({ sel: "[role=button]", text: `/^${config.topic}/` });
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
  id: "2.1", title: "Вопрос: тип и текст задания",
  does: `Тип вопроса — «Сценарий», текст задания: «${config.prompt}».`,
  run: async () => {
    const p = ctx.main;
    await choose({ role: "button", text: "/^(Один ответ|Несколько ответов|Сценарий)$/", within: "[role=dialog]" }, "Сценарий");
    await p.click({ sel: "textarea", within: "[role=dialog]" });
    await p.type(config.prompt);
  },
});

step({
  id: "2.1", title: "Вопрос: открыть редактор сценария",
  does: "«Открыть редактор сценария»: ящик сохраняет вопрос, редактор открывается в новой вкладке.",
  run: async () => {
    const p = ctx.main;
    const before = new Set((await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).map((t) => t.id));
    await p.click({ role: "button", text: "Открыть редактор сценария" });
    ctx.editor = await attach(PORT, PACE, (t) => /\/author\/questions\/[^/]+\/scenario/.test(t.url) && !before.has(t.id), 30000);
    await prepareEditor();
  },
});

step({
  id: "2.2", title: "Скриншоты",
  does: `Перетащить ${config.screenshots.length} скриншота в «Перетащите скриншоты системы». Каждый станет сценой.`,
  say: ["«Каждый скриншот стал экраном. Порядок взят из имён файлов»."],
  run: async () => {
    const p = page();
    const box = await p.find({ text: "Перетащите скриншоты системы" });
    await p.dropFiles(box.cx, box.cy + 40, config.screenshots);
    await p.find({ text: `/^Загружено ${config.screenshots.length}/` }, 60000);
    await p.beat(800);
    const close = await p.has({ label: "Закрыть отчёт" });
    if (close) await p.click({ label: "Закрыть отчёт" });
  },
});

config.scenes.forEach((sc, i) => {
  step({
    id: "2.3", title: `Сцена ${i + 1}: зона «${sc.zone.name}»`,
    does: `Сцена «${sc.scene}». Инструмент «Прямоугольная зона (R)» — обвести «${sc.zone.name}», назвать зону.`,
    say: i === 0 ? ["«Зона — это то, что в настоящей системе кликабельно. Клик мимо зон — промах, он попадёт в аналитику»."] : undefined,
    run: async () => {
      const p = page();
      await selectScene(sc.scene);
      const [x, y, w, h] = sc.zone.frame;
      const a = await canvasPoint(x, y);
      const b = await canvasPoint(x + w, y + h);
      const zones = await zoneCount();
      await p.click({ label: "Прямоугольная зона (R)" });
      await p.drag(a.x, a.y, b.x, b.y);
      await p.waitFor((n) => {
        const m = document.body.innerText.match(/· зон (\d+) ·/);
        return m && Number(m[1]) > n;
      }, [zones], { what: "новой зоны на сцене" });
      // The properties now show the new zone: «… › Зона».
      await p.find({ text: "/› Зона$/" });
      await p.fill({ label: "Название" }, sc.zone.name);
      await p.press("Enter");
    },
  });
  step({
    id: "2.3", title: `Сцена ${i + 1}: реакции зоны «${sc.zone.name}»`,
    does: `Правый клик по зоне › «Реакции…» › «Добавить реакцию»: ${sc.reactions.map(rxWords).join("; ")}.`,
    say: sc.reactions.some((r) => r.kind === "operation") ? ["«Операция — это факт, который мы проверяем в конце: письмо зарегистрировано»."] : undefined,
    run: async () => {
      const p = page();
      const [x, y, w, h] = sc.zone.frame;
      const c = await canvasPoint(x + w / 2, y + h / 2);
      await p.clickAt(c.x, c.y, { button: "right" });
      await p.click({ role: "menuitem", text: "Реакции…", within: "[role=menu]" });
      await p.beat(500);
      for (const r of sc.reactions) await addReaction(r);
    },
  });
});

step({
  id: "2.3", title: `Сцена «${config.finalScene}»: финал`,
  does: `Сцена «${config.finalScene}» › «Сделать финальной»: на входе в неё прогон завершается, исход решают проверки цели.`,
  run: async () => {
    await selectScene(config.finalScene);
    await page().click({ role: "button", text: "Сделать финальной" });
  },
});

step({
  id: "2.3", title: "Выходы со сцены",
  does: "«Вид › Показывать выходы со сцены»: справа от скриншота видно, куда ведёт каждая зона.",
  run: async () => {
    await selectScene(config.scenes[config.scenes.length - 1].scene);
    const p = page();
    await p.click({ role: "button", text: "Вид" });
    await p.find({ role: "menuitem", text: "/^Показывать выходы со сцены/" });
    const checked = await p.eval(() => [...document.querySelectorAll("[role=menuitemcheckbox]")]
      .find((e) => /^Показывать выходы со сцены/.test(e.innerText.trim()))?.getAttribute("aria-checked") === "true");
    if (checked) { await p.press("Escape"); return; }
    await p.click({ role: "menuitem", text: "/^Показывать выходы со сцены/", within: "[role=menu]" });
  },
});

step({
  id: "2.4", title: "Цель",
  does: "В дереве — узел «Цель» › «+». Проверка создаётся сразу с условием по операции.",
  say: ["«Цель — это то, что должно быть сделано в итоге. Проверок может быть несколько, критичные и с весами, поэтому бывает частичный успех»."],
  run: async () => {
    const p = page();
    await closeChecks();
    if (await p.has({ role: "tab", text: "Структура" })) await p.click({ role: "tab", text: "Структура" });
    // «+» appears on the row once it is selected.
    await p.click({ sel: ".ou-tree__row[data-key='kind=goal'] .ou-tree__label" });
    await p.beat(400);
    await p.click({ label: "Добавить", within: ".ou-tree__row[data-key='kind=goal']" });
  },
});

step({
  id: "2.5", title: "Маршрут: новый",
  does: "«Вставка › Маршрут». Новый маршрут пуст и выделен в дереве.",
  run: async () => { await closeChecks(); await menu("Вставка", "Маршрут"); },
});

step({
  id: "2.5", title: "Маршрут: запись",
  does: "«Сценарий › Записать маршрут…» и пройти правильный путь: " + config.scenes.map((s) => `«${s.zone.name}»`).join(" › ") + ".",
  say: ["«Маршрут — путь, который автор считает правильным. Прогон участника сравнивается с самым дешёвым маршрутом: отсюда эффективность»."],
  run: async () => {
    const p = page();
    await menu("Сценарий", "Записать маршрут");
    await p.find({ text: "идёт запись" });
    await p.beat(800);
    for (let i = 0; i < config.scenes.length; i += 1) await clickZoneInPlayer(i);
  },
});

step({
  id: "2.5", title: "Маршрут: остановить запись",
  does: "«Остановить запись». Маршрут открывается на карте с вехами.",
  run: async () => {
    await page().click({ role: "button", text: "Остановить запись" });
    await page().beat(1200);
  },
});

step({
  id: "2.6", title: "Тестовый прогон",
  does: `«Тестовый прогон» и пройти задание; на сцене ${config.miss.sceneIndex + 1} один раз кликнуть мимо зоны.`,
  say: ["«Автор проверяет сценарий так, как его пройдёт участник. Промах сразу виден и в итоге, и в протоколе»."],
  run: async () => {
    const p = page();
    // Right after a change the checks are recounted; the button stays off until they pass. A press right after the
    // recording layer closes can be lost, so the click is repeated until the run opens.
    await clickUntil({ role: "button", label: "Тестовый прогон", disabled: false }, { sel: ".tb-simed-run__player" });
    await p.beat(1000);
    for (let i = 0; i < config.scenes.length; i += 1) {
      if (i === config.miss.sceneIndex) {
        const m = await playerPoint(...config.miss.point);
        await p.clickAt(m.x, m.y);
        await p.beat(900);
      }
      await clickZoneInPlayer(i);
    }
    await p.find({ text: "Прогон завершён" }, 10000);
  },
});

step({
  id: "2.6", title: "К редактированию",
  does: "Закрыть прогон: «К редактированию».",
  run: async () => { await page().click({ role: "button", text: "К редактированию" }); },
});

step({
  id: "2.7", title: "Публикация",
  does: "«Сохранить», затем «Опубликовать» на панели инструментов. Черновик становится рабочей версией вопроса.",
  say: ["«Пока не опубликовано, автор может править сколько угодно: участники видят только рабочую версию»."],
  run: async () => {
    const p = page();
    if (await p.has({ role: "button", label: "Сохранить", disabled: false })) {
      await p.click({ role: "button", label: "Сохранить", disabled: false });
      await p.waitFor(() => /Сохранено/.test(document.body.innerText), [], { timeout: 20000, what: "сохранения" });
      await p.beat(600);
    }
    await p.click({ role: "button", label: "Опубликовать", disabled: false }, { timeout: 20000 });
    await p.waitFor(() => !/не опубликовано/.test(document.body.innerText), [], { timeout: 20000, what: "публикации" });
  },
});

// ---------- the run ----------

/** A freshly opened editor tab: wait until the editor is up. */
async function prepareEditor() {
  const p = ctx.editor;
  await p.waitFor(() => (document.getElementById("root")?.children.length ?? 0) > 0, [], { timeout: 30000, what: "окна редактора" });
  await p.find({ role: "button", text: "Файл" }, 30000);
}

/** Opens the browser and makes sure the presenter is logged in. */
async function start() {
  ctx.main = await openBrowser({
    port: PORT, profile: path.join(here, ".profile"), width: 1600, height: 950, pace: PACE, url: "about:blank",
    pick: (t) => !/\/scenario/.test(t.url), screen: SCREEN, zoom: Number(opt("zoom", "1")),
  });
  await ctx.main.goto(`${BASE}/login`);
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

if (flag("list")) {
  steps.forEach((s, i) => console.log(`${String(i + 1).padStart(2)}. [${s.id}] ${s.title} — ${s.does}`));
  process.exit(0);
}

process.on("SIGINT", () => { void done(130); });
rl.on("SIGINT", () => { void done(130); });

console.log(`${C.bold}Автопилот сборки симулятора${C.off} · ${BASE} · темп ${PACE}`);
await start();

const fromArg = opt("from", null);
let from = 0;
if (ctx.questionId) from = steps.findIndex((s) => s.id === "2.2");
if (fromArg) from = Number(fromArg) - 1;

const to = Number(opt("to", String(steps.length)));

for (let i = from; i < Math.min(to, steps.length); i += 1) {
  const s = steps[i];
  console.log(`\n${C.purple}${C.bold}── ${i + 1}/${steps.length} · ${s.id} · ${s.title}${C.off}`);
  console.log(`  ${C.bold}Сейчас:${C.off} ${s.does}`);
  for (const line of s.say ?? []) console.log(`  ${C.green}Говорим:${C.off} ${line}`);
  const cap = stepCaption(i);
  await caption(cap);
  for (;;) {
    const a = await ask();
    if (a === "quit") await done();
    if (a === "skip") { console.log(`  ${C.dim}пропущено${C.off}`); break; }
    if (CAPTIONS && auto) await new Promise((r) => setTimeout(r, readingTime(cap)));
    try {
      await s.run();
      await captionNewTabs();
      console.log(`  ${C.green}готово${C.off}`);
      break;
    } catch (e) {
      const shot = path.join(here, ".shots", `fail-${String(i + 1).padStart(2, "0")}.png`);
      await page().screenshot(shot).catch(() => {});
      console.log(`  ${C.red}Не получилось: ${e.message}${C.off}\n  ${C.dim}снимок экрана: ${shot}${C.off}`);
      console.log(`  ${C.yellow}Доделайте руками и нажмите «п», или Enter — повторить шаг.${C.off}`);
      auto = false;
    }
  }
}

console.log(`\n${C.bold}Сборка завершена.${C.off} Вкладка редактора остаётся открытой.`);
if (CAPTIONS) {
  await caption({ head: "Готово", lines: ["Сценарий собран, проверен прогоном и опубликован: тест может выдавать его участникам."] });
  await new Promise((r) => setTimeout(r, 5000));
}
await done();
