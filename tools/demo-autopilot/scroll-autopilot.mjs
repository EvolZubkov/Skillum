/**
 * @module demo/scroll-autopilot
 * @description The fourth demo autopilot: scrolling in a simulator. In a visible browser, as a person would, it makes a
 * scenario question from a base archive (the directory of counterparties and the card of one, «Выйти», the goal) and
 * builds the rest live in the scenario editor: «Вставка › Панорама из скриншотов…» stitches the long list from a series
 * of frames taken while scrolling it, the stitched panorama becomes a scrolling element over the list, the wheel on the
 * canvas brings the row of the task into the frame and a zone is drawn on it — inside the element — with the way to the
 * card. The right way is recorded as a route — the wheel and the click on the row — and the hint of the player follows
 * it. The test run then clicks past the row twice, gets the hint «Строка ниже — прокрутите список», scrolls by the
 * wheel past the row, comes back by the keys and opens the card; the protocol shows the scrolling with its way and
 * price. The scenario is published at the end. What it builds is in `scroll.config.mjs`; the base archive and the
 * series are made by `scroll-base.mjs`.
 *
 * Run: node scroll-autopilot.mjs [--url http://localhost:8081] [--pace demo|fast|<number>] [--auto] [--from <step>]
 *      [--to <step>] [--question <id>] [--monitor <N>] [--zoom <1.25>] [--captions] [--read <factor>] [--list]
 * The options, the browser, the login and the caption plate are those of `lib/runner.mjs`.
 * No dependencies: Node 22+ and an installed Chrome or Edge.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { choose, clickUntil, closeChecks, ctx, menu, page, publishStep, guideWide, questionSteps, run, snap, speak, step } from "./lib/runner.mjs";
import config from "./scroll.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// ---------- helpers of this demo ----------

/** The properties panel on the right. */
const PANEL = ".tb-simed-right";
/** The scene width the frames of the config are measured in. */
const SCENE_W = 1920;

/** How far the list is scrolled in the editor to bring the row of the task into the middle of its frame. */
const rowShift = () => {
  const [, ay, , ah] = config.area;
  const [, ty, , th] = config.target.frame;
  return Math.round(ty + th / 2 - (ay + ah / 2));
};

/**
 * Converts a point of the scene into the client point of the canvas of the scene shown now.
 *
 * @param {number} x - Scene x.
 * @param {number} y - Scene y.
 * @returns {Promise<{x:number,y:number}>}
 */
async function canvasPoint(x, y) {
  const r = await page().waitFor(() => {
    const el = document.querySelector(".tb-simed-canvas");
    if (!el) return null;
    const b = el.getBoundingClientRect();
    return b.width > 10 ? { x: b.left, y: b.top, w: b.width } : null;
  }, [], { what: "холста сцены" });
  const k = r.w / SCENE_W;
  return { x: r.x + x * k, y: r.y + y * k };
}

/**
 * Converts a point of the scene into the client point of the player of the test run: the stage of the player, which
 * the scrolling tiles never outgrow, is measured, not its largest image.
 *
 * @param {number} x - Scene x.
 * @param {number} y - Scene y.
 * @returns {Promise<{x:number,y:number}>}
 */
async function playerPoint(x, y) {
  const r = await page().waitFor(() => {
    const host = document.querySelector(".tb-simed-run__player");
    if (!host) return null;
    const roots = [host, ...[...host.querySelectorAll("*")].filter((e) => e.shadowRoot).map((e) => e.shadowRoot)];
    for (const root of roots) {
      const c = root.querySelector(".tbsim__canvas");
      if (c) { const b = c.getBoundingClientRect(); return b.width > 100 ? { x: b.left, y: b.top, w: b.width } : null; }
    }
    return null;
  }, [], { what: "сцены в плеере" });
  const k = r.w / SCENE_W;
  return { x: r.x + x * k, y: r.y + y * k };
}

/** The scroll position of the list in the player, scene pixels: the shift of its strip. */
const playerScroll = () => page().eval(() => {
  const host = document.querySelector(".tb-simed-run__player");
  const roots = host ? [host, ...[...host.querySelectorAll("*")].filter((e) => e.shadowRoot).map((e) => e.shadowRoot)] : [];
  for (const root of roots) {
    const s = root.querySelector(".tbsim__strip");
    if (s) return -Number((/translateY\((-?[\d.]+)px\)/.exec(s.style.transform) ?? [0, 0])[1]);
  }
  return null;
});

/** The text the player shows now, its shadow roots included. */
const playerText = () => page().eval(() => {
  const host = document.querySelector(".tb-simed-run__player");
  if (!host) return "";
  const roots = [host, ...[...host.querySelectorAll("*")].filter((e) => e.shadowRoot).map((e) => e.shadowRoot)];
  return roots.map((r) => r.textContent ?? "").join(" ");
});

/**
 * Clicks the target row in the player where the list shows it now; fails when the scrolling left it out of the frame.
 */
async function clickTargetRow() {
  const pos = await playerScroll();
  if (pos === null) throw new Error("не нашёл прокручиваемый список в плеере");
  const [, ay, , ah] = config.area;
  const [tx, ty, tw, th] = config.target.frame;
  const y = ty - pos + th / 2;
  if (y < ay + 10 || y > ay + ah - 10) throw new Error(`строка «${config.target.title}» вне рамки списка: положение ${pos}`);
  const c = await playerPoint(tx + tw * 0.2, y);
  await page().clickAt(c.x, c.y);
}

/**
 * Turns the wheel over a point, notch by notch, as a hand does.
 *
 * @param {{x:number,y:number}} at - The client point.
 * @param {number} total - How far, pixels: positive scrolls down.
 * @param {number} [notch] - One notch, pixels.
 * @param {number} [gap] - The pause between notches, ms at a person's pace.
 */
async function wheel(at, total, notch = 120, gap = 90) {
  const p = page();
  await p.moveTo(at.x, at.y);
  let left = total;
  while (Math.abs(left) > 0) {
    const d = Math.sign(left) * Math.min(Math.abs(left), notch);
    await p.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: at.x, y: at.y, deltaX: 0, deltaY: d });
    left -= d;
    await p.beat(gap);
  }
}

/**
 * Clicks a button that opens the system file dialog and answers the dialog with files, as a person picking them would:
 * the browser is told to hand the dialog over, the button is pressed, the files go to its input.
 *
 * @param {object} spec - The button.
 * @param {string[]} files - Absolute paths.
 */
async function pickFiles(spec, files) {
  const p = page();
  await p.send("Page.enable");
  await p.send("Page.setInterceptFileChooserDialog", { enabled: true });
  try {
    const opened = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("не открылся выбор файлов")), 10000);
      const l = (m) => {
        if (m.method !== "Page.fileChooserOpened") return;
        clearTimeout(timer);
        p.listeners.splice(p.listeners.indexOf(l), 1);
        resolve(m.params);
      };
      p.listeners.push(l);
    });
    await p.click(spec);
    const { backendNodeId } = await opened;
    await p.beat(500);
    await p.send("DOM.setFileInputFiles", { files, backendNodeId });
  } finally {
    await p.send("Page.setInterceptFileChooserDialog", { enabled: false }).catch(() => {});
  }
}

/** The reaction popover's selects, in order: «Реакция», «С чем». */
const rxSelect = (nth) => ({ sel: ".ou-select button", within: ".tb-simed-rxpop", nth });

/**
 * Opens a scene: selects its row in the tree, the canvas shows it.
 *
 * @param {string} id - The scene's id in the base: `list`, `card`.
 */
async function openScene(id) {
  const p = page();
  await closeChecks();
  if (await p.has({ role: "tab", text: "Структура" })) await p.click({ role: "tab", text: "Структура" });
  await p.click({ sel: `.ou-tree__row[data-key$='|scene=${id}'] .ou-tree__label` });
  await p.beat(500);
}

// ---------- the steps ----------

questionSteps({
  topic: config.topic,
  prompt: config.prompt,
  say: ["«Четвёртый пример — прокрутка. В настоящих системах нужное редко помещается на экран: длинные справочники, реестры, таблицы»."],
  before: [{
    id: "q.arc", title: "Вопрос: готовый архив с экранами",
    does: "Перетащить архив сценария в «Перетащите архив сценария»: экраны «Справочник контрагентов» и «Карточка контрагента», кнопка «Выйти» и цель.",
    say: ["«Экраны принесём архивом. Длинный список в один скриншот не помещается — его соберём из серии прямо в редакторе»."],
    run: async () => {
      const p = ctx.main;
      const box = await p.find({ sel: "[data-testid=scenario-uploader]", within: "[role=dialog]" });
      await p.dropFiles(box.cx, box.cy, [config.archive]);
      await p.find({ sel: "[data-testid=scenario-accepted]" }, 60000);
      await p.beat(800);
    },
  }],
});

step({
  id: "s.1", title: "Панорама: серия скриншотов",
  does: `Сцена «${config.scenes.list}» › «Вставка › Панорама из скриншотов…» › «Добавить файлы»: ${config.frames.length} кадров, снятых при прокрутке списка; порядок — по именам файлов.`,
  say: ["«Автор просто листает список в своей системе и снимает экран после каждой прокрутки. Соседние кадры перекрываются — этого достаточно»."],
  run: async () => {
    const p = page();
    await openScene("list");
    await menu("Вставка", "Панорама из скриншотов…");
    await p.find({ text: "Собрать панораму из скриншотов", within: "[role=dialog]" });
    await p.beat(600);
    await pickFiles({ role: "button", text: "Добавить файлы", within: "[role=dialog]" }, config.frames);
    await p.waitFor((n) => document.querySelectorAll("[aria-label='Скриншоты серии'] [role=listitem]").length === n, [config.frames.length], { what: "кадров серии в списке" });
    await snap("4-series", { mark: [{ role: "button", text: "Добавить файлы", within: "[role=dialog]" }, { role: "button", text: "Склеить", within: "[role=dialog]" }] });
    await p.beat(1200);
  },
});

step({
  id: "s.2", title: "Панорама: склейка",
  does: "«Склеить»: редактор сам находит прокручиваемую область и швы между кадрами по сдвигу строк; шапка таблицы и всё вне списка остаются на месте. «Создать элемент».",
  say: ["«Никаких нейросетей: склейка ищет, на сколько сдвинулись строки между кадрами. Шов можно поправить мышью или стрелками, если система нарисовала что-то своё»."],
  run: async () => {
    const p = page();
    await p.click({ role: "button", text: "Склеить", within: "[role=dialog]", disabled: false });
    await p.find({ text: "Склейка панорамы", within: "[role=dialog]" });
    await p.find({ role: "button", text: "Создать элемент", within: "[role=dialog]", disabled: false }, 30000);
    await p.beat(2500);
    await snap("4-stitch", { mark: [{ role: "button", text: "Создать элемент", within: "[role=dialog]" }] });
    await p.click({ role: "button", text: "Создать элемент", within: "[role=dialog]", disabled: false });
    await p.waitFor(() => !document.querySelector("[role=dialog]"), [], { timeout: 30000, what: "закрытия окна склейки" });
    await p.find({ sel: "[aria-label='Прокрутка']", within: PANEL }, 15000);
    await p.beat(800);
  },
});

step({
  id: "s.3", title: "Прокручиваемый элемент",
  does: "Свойства нового элемента: «Прокрутка — По вертикали», «Рамка — окно прокрутки» по области списка, плитки панорамы. На холсте у выделенного элемента бледно видна вся панорама за рамкой.",
  say: ["«Получился прокручиваемый элемент: рамка — окно, в котором участник видит список, панорама — весь список целиком»."],
  run: async () => {
    const p = page();
    const v = await p.eval(() => document.querySelector(".tb-simed-right [aria-label='Прокрутка'] [aria-checked='true'], .tb-simed-right [aria-label='Прокрутка'] [aria-pressed='true']")?.textContent?.trim() ?? "");
    if (v && v !== "По вертикали") throw new Error(`прокрутка элемента — «${v}», а не «По вертикали»`);
    const f = await p.find({ text: "Рамка — окно прокрутки", within: PANEL });
    await snap("4-element", { mark: [{ sel: "[aria-label='Прокрутка']", within: PANEL }] });
    await p.moveTo(f.cx, f.cy);
    await p.beat(1500);
  },
});

step({
  id: "s.4", title: "Зона на строке внутри списка",
  does: `Колесо над рамкой на холсте — список прокручивается до «${config.target.title}»; инструмент «Прямоугольная зона (R)» — обвести строку. Зона ложится внутрь элемента и прокручивается вместе со списком.`,
  say: ["«Колесо на холсте листает список, а не сцену. Нарисованная в рамке зона сама становится частью списка»."],
  run: async () => {
    const p = page();
    const [ax, ay, aw, ah] = config.area;
    const at = await canvasPoint(ax + aw / 2, ay + ah / 2);
    await wheel(at, rowShift(), 160, 140);
    await p.beat(800);
    const [tx, ty, tw, th] = config.target.frame;
    const y = ty - rowShift();
    const a = await canvasPoint(tx + 4, y + 3);
    const b = await canvasPoint(tx + tw - 4, y + th - 3);
    await p.click({ label: "Прямоугольная зона (R)" });
    await p.drag(a.x, a.y, b.x, b.y);
    await p.find({ text: "/› Зона$/", within: PANEL });
    await p.fill({ label: "Название", within: PANEL }, config.target.title);
    await p.press("Enter");
    await p.beat(400);
    await p.find({ text: "/Лежит в элементе/", within: PANEL });
    await snap("4-zone", { mark: [{ text: "/Лежит в элементе/", within: PANEL }] });
    await p.beat(600);
  },
});

step({
  id: "s.5", title: "Реакция зоны: карточка",
  does: `«Реакции» › «Добавить реакцию»: «Перейти на сцену» › «${config.scenes.card}». На входе в карточку операция «Карточка открыта» и завершение прогона уже стоят в архиве.`,
  say: ["«Клик по строке открывает карточку контрагента. На входе в карточку операция «Карточка открыта» и конец прогона уже стоят в архиве»."],
  run: async () => {
    const p = page();
    if (!(await p.has({ role: "button", text: "Добавить реакцию", within: PANEL }))) {
      await p.click({ sel: "button", text: "Реакции", within: PANEL });
      await p.beat(300);
    }
    await p.click({ role: "button", text: "Добавить реакцию", within: PANEL });
    await p.beat(400);
    if (await p.has({ role: "button", text: "Добавить реакцию", within: PANEL }) && !(await p.has({ sel: ".tb-simed-rxpop" }))) {
      await p.click({ role: "button", text: "Добавить реакцию", within: PANEL });
    }
    await p.find({ sel: ".tb-simed-rxpop" });
    await p.beat(400);
    const value = (i) => p.eval((k) => document.querySelectorAll(".tb-simed-rxpop .ou-select button")[k]?.innerText.trim(), i);
    if ((await value(0)) !== "Перейти на сцену") await choose(rxSelect(0), "Перейти на сцену");
    if ((await value(1)) !== config.scenes.card) await choose(rxSelect(1), config.scenes.card);
    await p.click({ sel: ".ou-popover__close", within: ".tb-simed-rxpop" });
    await p.waitFor(() => !document.querySelector(".tb-simed-rxpop"));
    await p.beat(400);
  },
});

step({
  id: "s.6", title: "Маршрут: запись с прокруткой",
  does: `«Вставка › Маршрут», «Сценарий › Записать маршрут…»: колесо над списком до «${config.target.title}», клик по строке — карточка; «Остановить запись».`,
  say: ["«Маршрут — правильный путь. Запишем его, пройдя как участник: прокрутка в нём своё действие, а веха — клик по нужной строке. По маршруту плеер и подсказывает»."],
  run: async () => {
    const p = page();
    await closeChecks();
    await menu("Вставка", "Маршрут");
    await p.beat(600);
    await menu("Сценарий", "Записать маршрут");
    await p.find({ text: "идёт запись" });
    await p.beat(800);
    const [ax, ay, aw, ah] = config.area;
    await wheel(await playerPoint(ax + aw / 2, ay + ah / 2), rowShift(), 120, 90);
    await p.beat(900);
    await clickTargetRow();
    await p.beat(1200);
    await p.click({ role: "button", text: "Остановить запись" });
    await p.beat(1200);
  },
});

step({
  id: "s.7", title: "Цена прокрутки",
  does: "Сценарий › «Стоимость действий»: строка «Прокрутка (за экран — ещё половина)». Прокрутка — действие со своей ценой: она входит в стоимость прохождения, а оптимум сравнивает её с другими путями к строке (Shift+Tab докручивает список до зоны сам, но стоит столько же).",
  say: ["«Прокрутка — такое же действие, как клик. Лишняя прокрутка туда-обратно сделает путь дороже, и это видно в оценке эффективности»."],
  run: async () => {
    const p = page();
    await closeChecks();
    if (await p.has({ role: "tab", text: "Структура" })) await p.click({ role: "tab", text: "Структура" });
    await p.click({ sel: ".ou-tree__row[data-key='kind=scenario'] .ou-tree__label" });
    await p.beat(500);
    if (!(await p.has({ text: "/^Прокрутка \\(за экран/", within: PANEL }))) {
      await p.click({ sel: "button", text: "Стоимость действий", within: PANEL });
      await p.beat(500);
    }
    const row = await p.find({ text: "/^Прокрутка \\(за экран/", within: PANEL });
    await p.moveTo(row.cx, row.cy);
    await p.beat(1500);
    await snap("4-cost", { mark: [[row.x, row.y, row.w, row.h]] });
  },
});

step({
  id: "r.1", title: "Тестовый прогон",
  does: `«Тестовый прогон»: два клика по видимым строкам — промахи, плеер подсказывает «${config.hintWords}»; колесо — с перелётом за нужную строку; PgUp и ↑ — обратно; клик по «${config.target.title}» открывает карточку.`,
  say: ["«Пройдём как участник: сначала поищем глазами на первом экране, промахнёмся — и плеер подскажет, что строка ниже. В протоколе прокрутка — отдельное действие со способом и ценой»."],
  run: async () => {
    const p = page();
    await closeChecks();
    await clickUntil({ role: "button", label: "Тестовый прогон", disabled: false }, { sel: ".tb-simed-run__player" });
    await p.beat(1500);
    await guideWide(true);
    await speak("«Ищем «Северный ветер» глазами на первом экране — его нет. Кликаем по похожим строкам».");
    for (const f of config.misses) {
      const c = await playerPoint(f[0] + f[2] * 0.25, f[1] + f[3] / 2);
      await p.clickAt(c.x, c.y);
      await p.beat(1000);
    }
    const hinted = await (async () => {
      for (let i = 0; i < 20; i += 1) {
        if ((await playerText()).includes(config.hintWords)) return true;
        await new Promise((r) => setTimeout(r, 250));
      }
      return false;
    })();
    if (!hinted) throw new Error(`нет подсказки «${config.hintWords}»`);
    await snap("4-hint");
    await speak(`«Два промаха подряд — и плеер подсказывает: «${config.hintWords}». Он обводит рамку списка, потому что строка за прокруткой».`);
    await p.beat(1000);
    // The wheel goes a screen past the row: a person overshoots, then comes back by the keys.
    const [ax, ay, aw, ah] = config.area;
    const mid = await playerPoint(ax + aw / 2, ay + ah / 2);
    await wheel(mid, rowShift() + ah, 120, 70);
    await p.beat(1500);
    await speak("«Колесом проскочили нужную строку. Возвращаемся клавишами: PgUp — на экран вверх, стрелка — на строку».");
    await p.press("PageUp");
    await p.beat(900);
    await p.press("ArrowUp");
    await p.beat(900);
    await clickTargetRow();
    await p.find({ text: "Прогон завершён" }, 10000);
    await p.beat(1500);
    await snap("4-run");
    await speak("«Карточка открыта, цель достигнута. В протоколе прокрутка — отдельное действие: куда, на сколько экранов, каким способом и по какой цене».");
  },
});

step({
  id: "r.2", title: "К редактированию",
  does: "Закрыть прогон: «К редактированию».",
  say: ["«Возвращаемся в редактор: сценарий проверен прогоном, осталось опубликовать»."],
  run: async () => { await page().click({ role: "button", text: "К редактированию" }); await guideWide(false); },
});

publishStep();

await run({
  title: "Автопилот: прокрутка в справочнике",
  profile: path.join(here, ".profile"),
  shots: path.join(here, ".shots"),
  finale: "Сценарий с прокруткой собран, проверен прогоном и опубликован: панорама из серии, зона внутри списка, подсказка и прокрутка в протоколе.",
});
