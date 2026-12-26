/**
 * @module demo/guide-path-autopilot
 * @description The way of a scenario after the editor, for the illustrations of the scenario author guide: a test of
 * the kind «Сценарий» over the topic the demos have filled, its scoring, publication and public link, the passages a
 * participant makes by the link, and the analytics of them. Every passage is a real one, so the pages show what the
 * application records: outcomes, routes, misses and the trace of the pointer.
 *
 * Run after `sim-autopilot.mjs` with the same `--guide <folder>` and `--topic <name>`:
 * node guide-path-autopilot.mjs --url http://localhost:8093 --topic "Учебные сценарии" --guide <folder> --pace 0
 * [--passages 12]
 * What stays on the instance: one published test with a public link and its anonymous passages.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BASE, GUIDE, guideWide, opt, page, run, snap, step } from "./lib/runner.mjs";
import { FIND } from "./lib/find.mjs";
import config from "./demo.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
if (!GUIDE) { console.error("Нужен --guide <папка>: скрипт только снимает иллюстрации"); process.exit(1); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TITLE = "Практика: регистрация письма";
const DLG = "[role=dialog]";
const topic = opt("topic", config.topic);
const PASSAGES = Number(opt("passages", "12"));
/** The public link and the ids of the test, once they exist. */
const made = { url: null, testId: null };

/** Reads JSON of the application's API with the session of the tab. */
const api = (url) => page().eval((u) => fetch(u, { credentials: "include" }).then((r) => r.json()), url);
/** Opens the row menu of the test. */
async function rowMenu() {
  const p = page();
  await p.goto(`${BASE}/author/tests`);
  await p.fill({ role: "textbox", label: "Поиск теста по названию" }, TITLE);
  await wait(1200);
  await p.click({ role: "button", label: "Ещё действия" });
  await wait(300);
}

step({
  id: "t.1", title: "Новый тест", does: "«Тесты» › «+» › «Добавить тест» › «Создать тест»: название и режим «Сценарий».",
  run: async () => {
    const p = page();
    await p.goto(`${BASE}/author/tests`);
    await p.click({ role: "button", label: "Создать" });
    await wait(400);
    await p.click({ role: "button", label: "Добавить тест" });
    await p.find({ role: "button", text: "Создать тест" });
    await p.click({ role: "button", text: "Создать тест" });
    await p.find({ role: "tab", text: "Основное" }, 15000);
    await p.fill({ role: "textbox", within: DLG }, TITLE);
    await wait(800);
    await p.click({ role: "button", text: "Сценарий", within: DLG });
    await wait(500);
    await snap("5-mode", { mark: [{ role: "button", text: "Сценарий", within: DLG }, { role: "tab", text: "Задание" }] });
  },
});

step({
  id: "t.2", title: "Задание", does: "Банк сценариев, выдача, сценарий.",
  run: async () => {
    const p = page();
    await p.click({ role: "tab", text: "Задание" });
    await wait(1500);
    await p.click({ text: "Выберите тему со сценариями", within: DLG });
    await wait(400);
    await p.click({ role: "option", text: `/${topic}/` });
    await p.click({ role: "button", text: "Фиксированный сценарий", within: DLG });
    await wait(500);
    const label = await p.find({ text: "Сценарий", within: DLG });
    await p.clickAt(label.x + 200, label.y + label.h + 24);
    await wait(400);
    await p.click({ role: "option", text: "/Регистрация входящего письма/" });
    await wait(800);
    await snap("5-task", { mark: [{ role: "button", text: "Фиксированный сценарий" }, { role: "button", text: "Запустить" }] });
  },
});

step({
  id: "t.3", title: "Оценка", does: "Вкладка «Оценка результата» и окно оценки сценария.",
  run: async () => {
    const p = page();
    await p.click({ role: "button", text: "Применить", within: DLG });
    await wait(2500);
    await p.click({ role: "tab", text: "Оценка результата" });
    await wait(800);
    await snap("5-scoring");
    await p.click({ role: "button", label: "Настроить оценку вопроса" });
    await wait(1000);
    await snap("5-question-scoring");
    await p.press("Escape");
  },
});

step({
  id: "t.4", title: "Публикация и ссылка", does: "Меню теста: «Опубликовать», «Публичная ссылка» › «Включить».",
  run: async () => {
    const p = page();
    await rowMenu();
    await p.click({ role: "menuitem", text: "Опубликовать" });
    await wait(2000);
    await rowMenu();
    await snap("5-menu", { mark: [{ role: "menuitem", text: "Публичная ссылка" }, { role: "menuitem", text: "Сохранить как…" }] });
    await p.click({ role: "menuitem", text: "Публичная ссылка" });
    await p.click({ sel: "[data-testid=public-link-enable]" });
    await p.find({ sel: "[data-testid=public-link-url]" }, 10000);
    await snap("5-link", { clip: { role: "dialog" }, pad: 0 });
  },
});

/** Finds the test and its link and assigns the test to the signed-in account, once per run. */
async function findTest() {
  if (made.url) return;
  const p = page();
  await p.goto(`${BASE}/author/tests`);
  const tests = await api("/api/tests");
  made.testId = tests.find((t) => t.title === TITLE)?.id;
  const link = await api(`/api/tests/${made.testId}/public-link`);
  made.url = link.url;
  if (!made.url) throw new Error(`нет ссылки: ${JSON.stringify(link)}`);
  // The site lets a participant take only an assigned test. The assignment sends a letter: run the server with
  // empty SMTP_USER and SMTP_PASS to keep it from going out.
  const status = await p.eval(async (id) => {
    const me = await fetch("/api/auth/me", { credentials: "include" }).then((r) => r.json());
    const userId = (me.user ?? me).id;
    const list = await fetch(`/api/tests/${id}/assignments`, { credentials: "include" }).then((r) => r.json());
    if ((list.items ?? list.assignments ?? list).some((a) => a.userId === userId)) return 200;
    return (await fetch(`/api/tests/${id}/assignments`, {
      method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId }),
    })).status;
  }, made.testId);
  if (status >= 300) throw new Error(`назначение: HTTP ${status}`);
}

/**
 * Finds an element of the test: inside the frame of a public link's page, or inside the shadow roots the web player
 * draws its screens in. The frame takes the whole window, so its coordinates are the window's.
 */
async function inFrame(spec, timeout = 10000) {
  const until = Date.now() + timeout;
  for (;;) {
    const r = await page().eval((src, q) => {
      const w = document.querySelector("iframe")?.contentWindow;
      if (w) { try { return w.document?.body ? w.eval(`(${src})`)(q) : null; } catch { return null; } }
      const look = new Function("document", "q", `return (${src})(q)`);
      const roots = [document];
      for (let i = 0; i < roots.length; i += 1) for (const e of roots[i].querySelectorAll("*")) if (e.shadowRoot) roots.push(e.shadowRoot);
      for (const root of roots) { const found = look(root, q); if (found) return found; }
      return null;
    }, FIND.toString(), spec);
    if (r) return r;
    if (Date.now() > until) throw new Error(`не дождался в тесте: ${JSON.stringify(spec)}`);
    await wait(150);
  }
}
/** Clicks an element inside the frame of the test. */
async function clickIn(spec, timeout) {
  await inFrame(spec, timeout);
  await wait(250);
  const r = await inFrame(spec, timeout);
  await page().clickAt(r.cx, r.cy);
}

/** Clicks a point of the scene, screenshot pixels. */
async function clickScene(x, y) {
  const c = await inFrame({ sel: ".tbsim__canvas" });
  await page().clickAt(c.x + x * (c.w / config.sceneSize[0]), c.y + y * (c.w / config.sceneSize[0]));
}

/**
 * What each participant does: the misses by scene (screenshot pixels), the pause before every action, and the scene
 * the participant leaves the task on. Most stumble on the second scene, where «+ Создать» competes with the rows of
 * the list: the analytics then has a bottleneck to show.
 */
const PEOPLE = [
  { misses: { 1: [[900, 408]] }, pause: 900 },
  { misses: { 1: [[900, 408]] }, pause: 900 },
  { misses: {}, pause: 600 },
  { misses: { 1: [[640, 340], [650, 345], [900, 475]] }, pause: 1100 },
  { misses: { 0: [[180, 262]], 1: [[1000, 408]] }, pause: 800 },
  { misses: { 1: [[620, 341], [628, 344], [622, 338]] }, pause: 900, leave: 1 },
  { misses: { 2: [[700, 480]] }, pause: 700 },
  { misses: {}, pause: 500 },
  { misses: { 1: [[660, 228]] }, pause: 1000 },
  { misses: {}, pause: 700 },
  { misses: { 1: [[910, 412]] }, pause: 600 },
  { misses: { 0: [[180, 315]], 1: [[655, 231]] }, pause: 600 },
];

for (let n = 0; n < Math.min(PASSAGES, PEOPLE.length); n += 1) {
  step({
    id: "p.1", title: `Прохождение ${n + 1}`, does: n ? "Пройти тест в веб-плеере." : "Пройти тест по ссылке.",
    run: async () => {
      await findTest();
      const p = page();
      const who = PEOPLE[n];
      // The first one goes by the link, as the guide tells; the rest take the test on the site.
      await p.goto(n ? `${BASE}/learner/test/${made.testId}` : made.url);
      await inFrame({ role: "button", text: "/^Начать/" }, 20000);
      await wait(600);
      await snap(n ? "6-start-web" : "6-start");
      await clickIn({ role: "button", text: "/^Начать/" });
      await inFrame({ sel: ".tbsim__canvas" }, 10000);
      for (let i = 0; i < config.scenes.length; i += 1) {
        await wait(who.pause);
        for (const [x, y] of who.misses[i] ?? []) { await clickScene(x, y); await wait(who.pause); }
        if (n === 0 && i === 1) await snap("6-play");
        if (who.leave === i) {
          await clickIn({ role: "button", text: "Выйти досрочно" });
          await wait(600);
          await snap("6-leave");
          await clickIn({ role: "button", text: "/^(Выйти|Завершить|Да)/", within: "[role=dialog],[role=alertdialog],.tbsim__modal,.tb-sim-modal" });
          break;
        }
        const [x, y, w, h] = config.scenes[i].zone.frame;
        await clickScene(x + w / 2, y + h / 2);
      }
      await wait(2500);
      if (n < 2) await snap(n ? "6-result-web" : "6-result");
      if (who.leave != null) await snap("6-result-left");
      await wait(1500);
    },
  });
}

step({
  id: "a.1", title: "Аналитика", does: "Тест, вопрос-сценарий и его вкладки.",
  run: async () => {
    await findTest();
    const p = page();
    const test = await api(`/api/tests/${made.testId}`);
    const q = test.scenarios?.[0]?.questionId ?? test.scenarioItems?.[0]?.questionId;
    await p.goto(`${BASE}/author/analytics/tests/${made.testId}/questions/${q}`);
    await wait(3000);
    await guideWide(true);
    for (const [name, tab] of [["summary", "Сводка"], ["routes", "Маршруты"], ["map", "Карта"], ["runs", "Прогоны"]]) {
      await p.click({ role: "tab", text: tab });
      await wait(1800);
      // The map is taller than the window: its layers and the scene go under the top edge together.
      if (name === "map") await p.eval(() => { [...document.querySelectorAll("[role=tab]")].find((e) => e.innerText.trim() === "Движение")?.scrollIntoView({ block: "start" }); scrollBy(0, -90); });
      await snap(`7-${name}`);
    }
    // «Воспроизведение» opens in a tab of its own: take its address and open it here.
    await p.eval(() => { window.open = (u) => { window.__opened = u; return null; }; });
    await p.click({ role: "button", label: "/оспроизве/", nth: 0 }).catch(() => p.click({ sel: "a[href*='/runs/']" }));
    await wait(500);
    const url = await p.eval(() => window.__opened ?? document.querySelector("a[href*='/runs/']")?.href);
    if (url) {
      await p.goto(new URL(url, BASE).href);
      await wait(4000);
      await snap("7-replay");
    }
  },
});

await run({ title: "Иллюстрации: тест, участник, аналитика", profile: path.join(here, ".profile"), shots: path.join(here, ".shots"), finale: "" });
