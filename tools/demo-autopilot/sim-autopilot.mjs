/**
 * @module demo/sim-autopilot
 * @description The demo-day autopilot: builds the simulator of block 2 of the demo-day script (see README.md)
 * in a visible browser, as a person would. Before each action it prints what it is about to do and the words for the
 * presenter, then waits for Enter: the presenter speaks, presses Enter, the action happens.
 *
 * Run: node sim-autopilot.mjs [--url http://localhost:8081] [--pace demo|fast|<number>] [--auto] [--from <step>]
 *      [--to <step>] [--question <id>] [--monitor <N>] [--zoom <1.25>] [--captions] [--read <factor>] [--list]
 * The options, the browser, the login and the caption plate are those of `lib/runner.mjs`.
 * No dependencies: Node 22+ and an installed Chrome or Edge.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { choose, clickUntil, closeChecks, menu, page, publishStep, guideWide, GUIDE, questionSteps, run, snap, speak, step } from "./lib/runner.mjs";
import config from "./demo.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// ---------- helpers of this demo ----------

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

/** How many zones the scene shown now has, from the line under the canvas. */
const zoneCount = () => page().eval(() => Number((document.body.innerText.match(/· зон (\d+) ·/) ?? [0, 0])[1]));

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
  if (r.shot) await snap(r.shot, { mark: [{ sel: ".tb-simed-rxpop" }] });
  await p.press("Escape");
  await p.beat(300);
}

/** Words for a reaction, for the console. */
const rxWords = (r) => (r.kind === "goto" ? `«Перейти на сцену» › ${r.scene}` : r.kind === "operation" ? `«Отметить операцию» › «Новая операция…» › «${r.title}»` : "«Завершить прогон»");

/** Whether the scene marks an operation: its two reactions are an illustration of the order they run in. */
const r3 = (sc) => sc.reactions.some((r) => r.kind === "operation");

/** Clicks the centre of the zone of a scene in the player. */
async function clickZoneInPlayer(i) {
  const [x, y, w, h] = config.scenes[i].zone.frame;
  const pt = await playerPoint(x + w / 2, y + h / 2);
  await page().clickAt(pt.x, pt.y);
  await page().beat(900);
}

// ---------- the steps ----------

questionSteps({
  topic: config.topic,
  prompt: config.prompt,
  guide: "1",
  say: ["«Сценарий — обычный вопрос в теме. Тема и есть банк сценариев: можно положить несколько сценариев на одну операцию, и тест выдаст участнику один из них»."],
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
    await snap("1-scenes", { mark: ["[role=tree][aria-label='Структура сценария']"].map((sel) => ({ sel })) });
  },
});

// The guide teaches to name the scenario first; the live demo leaves the name out for the sake of its time.
if (GUIDE) {
  step({
    id: "2.2", title: "Название сценария",
    does: "Корень дерева «Сценарий» › «Название».",
    run: async () => {
      const p = page();
      await p.click({ sel: ".ou-tree__row[data-key='kind=scenario'] .ou-tree__label" });
      await p.find({ sel: "input", label: "Название", within: ".tb-simed-right" });
      await p.fill({ sel: "input", label: "Название", within: ".tb-simed-right" }, "Регистрация входящего письма");
      await p.press("Tab");
      await snap("1-title", { mark: [{ sel: ".ou-tree__row[data-key='kind=scenario']" }, { sel: "input", label: "Название", within: ".tb-simed-right" }] });
    },
  });
}

config.scenes.forEach((sc, i) => {
  step({
    id: "2.3", title: `Сцена ${i + 1}: зона «${sc.zone.name}»`,
    does: `Сцена «${sc.scene}». Инструмент «Прямоугольная зона (R)» — обвести «${sc.zone.name}», назвать зону.`,
    say: i === 0
      ? ["«Зона — это то, что в настоящей системе кликабельно. Клик мимо зон — промах, он попадёт в аналитику»."]
      : [`«Следующий экран — та же работа: обводим «${sc.zone.name}», куда участник должен кликнуть здесь».`],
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
      if (i === 0) await snap("1-zone", { mark: [{ label: "Прямоугольная зона (R)" }, [a.x, a.y, b.x - a.x, b.y - a.y], { label: "Название" }] });
    },
  });
  step({
    id: "2.3", title: `Сцена ${i + 1}: реакции зоны «${sc.zone.name}»`,
    does: `Правый клик по зоне › «Реакции…» › «Добавить реакцию»: ${sc.reactions.map(rxWords).join("; ")}.`,
    say: sc.reactions.some((r) => r.kind === "operation")
      ? ["«Операция — это факт, который мы проверяем в конце: письмо зарегистрировано»."]
      : ["«Реакция говорит, что происходит после клика. Здесь — переход на следующий экран, как в настоящей системе»."],
    run: async () => {
      const p = page();
      const [x, y, w, h] = sc.zone.frame;
      const c = await canvasPoint(x + w / 2, y + h / 2);
      await p.clickAt(c.x, c.y, { button: "right" });
      await p.click({ role: "menuitem", text: "Реакции…", within: "[role=menu]" });
      await p.beat(500);
      for (const r of sc.reactions) await addReaction({ ...r, shot: i === 0 ? "1-reaction" : null });
      if (r3(sc)) await snap("1-operation", { mark: [{ sel: ".tb-simed-right" }] });
    },
  });
});

step({
  id: "2.3", title: `Сцена «${config.finalScene}»: финал`,
  does: `Сцена «${config.finalScene}» › «Сделать финальной»: на входе в неё прогон завершается, исход решают проверки цели.`,
  say: ["«Последний экран делаем финальным: как только участник на него попал, прогон заканчивается, а исход решают проверки цели»."],
  run: async () => {
    await selectScene(config.finalScene);
    await page().click({ role: "button", text: "Сделать финальной" });
    await snap("1-final", { mark: [{ sel: ".tb-simed-right" }] });
  },
});

step({
  id: "2.3", title: "Выходы со сцены",
  does: "«Вид › Показывать выходы со сцены»: справа от скриншота видно, куда ведёт каждая зона.",
  say: ["«Справа от скриншота видно, куда ведёт каждая зона. Так связи между экранами проверяются без прогона»."],
  run: async () => {
    await selectScene(config.scenes[config.scenes.length - 1].scene);
    const p = page();
    await p.click({ role: "button", text: "Вид" });
    await p.find({ role: "menuitem", text: "/^Показывать выходы со сцены/" });
    const checked = await p.eval(() => [...document.querySelectorAll("[role=menuitemcheckbox]")]
      .find((e) => /^Показывать выходы со сцены/.test(e.innerText.trim()))?.getAttribute("aria-checked") === "true");
    if (checked) { await p.press("Escape"); return; }
    await p.click({ role: "menuitem", text: "/^Показывать выходы со сцены/", within: "[role=menu]" });
    await snap("1-exits");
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
    await snap("1-goal", { mark: [{ sel: ".ou-tree__row[data-key='kind=goal']" }, { sel: ".tb-simed-right" }] });
  },
});

step({
  id: "2.5", title: "Маршрут: новый",
  does: "«Вставка › Маршрут». Новый маршрут пуст и выделен в дереве.",
  say: ["«Создаём маршрут — правильный путь через систему. Рисовать его руками не нужно: его можно записать»."],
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
    await guideWide(true);
    await speak("«Идёт запись. Проходим путь сами: каждый клик становится вехой маршрута».");
    for (let i = 0; i < config.scenes.length; i += 1) {
      if (i === 1) await snap("1-record", { mark: [{ role: "button", text: "Остановить запись" }] });
      await clickZoneInPlayer(i);
    }
  },
});

step({
  id: "2.5", title: "Маршрут: остановить запись",
  does: "«Остановить запись». Маршрут открывается на карте с вехами.",
  say: ["«Запись остановлена. На карте видны вехи маршрута по порядку — по ним плеер подсказывает и считает эффективность»."],
  run: async () => {
    await page().click({ role: "button", text: "Остановить запись" });
    await page().beat(1200);
    await guideWide(false);
    await snap("1-route");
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
    await guideWide(true);
    for (let i = 0; i < config.scenes.length; i += 1) {
      if (i === config.miss.sceneIndex) {
        await speak("«Нарочно кликаем мимо кнопки — так ошибся бы участник».");
        const m = await playerPoint(...config.miss.point);
        await p.clickAt(m.x, m.y);
        await p.beat(900);
      }
      await clickZoneInPlayer(i);
    }
    await p.find({ text: "Прогон завершён" }, 10000);
    await snap("1-run");
    await speak("«Прогон завершён. Справа итог: результат, эффективность и протокол, где промах стоит отдельной строкой».");
  },
});

step({
  id: "2.6", title: "К редактированию",
  does: "Закрыть прогон: «К редактированию».",
  say: ["«Возвращаемся в редактор: сценарий проверен прогоном, осталось опубликовать»."],
  run: async () => { await page().click({ role: "button", text: "К редактированию" }); await guideWide(false); },
});

publishStep(undefined, "1-publish");

await run({
  title: "Автопилот сборки симулятора",
  profile: path.join(here, ".profile"),
  shots: path.join(here, ".shots"),
  finale: "Сценарий собран, проверен прогоном и опубликован: тест может выдавать его участникам.",
});
