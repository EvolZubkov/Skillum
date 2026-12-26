/**
 * @module demo/gui-autopilot
 * @description The third demo autopilot: a GUI simulator of an employee portal. In a visible browser, as a person
 * would, it makes a scenario question from a base archive (three screenshots with their buttons) and then builds the
 * rest live in the scenario editor: a menu bar with a drop-down level, a city drop-down list, transport radio buttons,
 * a hotel check box that shows a note, masked date fields, a required purpose with a validation message on «Отправить»,
 * the Ctrl+S hotkey with a message that changes after a pause, the tab order, the goal checks, a test run and the
 * publication. What it builds is in `gui.config.mjs`; the base archive is made by `gui-base.mjs`.
 *
 * Run: node gui-autopilot.mjs [--url http://localhost:8081] [--pace demo|fast|<number>] [--auto] [--from <step>]
 *      [--to <step>] [--question <id>] [--monitor <N>] [--zoom <1.25>] [--captions] [--read <factor>] [--list]
 * The options, the browser, the login and the caption plate are those of `lib/runner.mjs`.
 * No dependencies: Node 22+ and an installed Chrome or Edge.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { choose, clickUntil, closeChecks, ctx, menu, page, publishStep, guideWide, questionSteps, run, snap, speak, step } from "./lib/runner.mjs";
import config from "./gui.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// ---------- helpers of this demo ----------

/** The properties panel on the right. */
const PANEL = ".tb-simed-right";

/**
 * Types into a text field found by its label, replacing what it holds, and commits it with Enter.
 *
 * @param {string} label - The field's label.
 * @param {string} text - The text.
 * @param {{ within?: string, last?: boolean }} [o] - The container; `last` — the last such field (a new item).
 */
async function fill(label, text, o = {}) {
  const p = page();
  await p.click({ sel: "input,textarea", label, within: o.within ?? PANEL, last: o.last });
  await p.press("a", { ctrl: true });
  await p.type(text);
  await p.press("Enter");
  await p.beat(200);
}

/**
 * Types a frame into the fields X, Y, Ш, В of the panel.
 *
 * @param {number[]} f - The frame `[x, y, w, h]`.
 * @param {string} [within] - The container of the fields.
 */
async function frame(f, within = PANEL) {
  const [x, y, w, h] = f;
  for (const [label, v] of [["X", x], ["Y", y], ["Ш", w], ["В", h]]) await fill(label, String(Math.round(v)), { within });
}

/**
 * Selects a row of the tree «Структура» and presses its «+».
 *
 * @param {string} key - A part of the row's `data-key`: `section=menus`, `kind=goal`.
 */
async function treeAdd(key) {
  const p = page();
  const row = `.ou-tree__row[data-key*='${key}']`;
  // «+» appears on the row once it is selected. A row brought into view by scrolling the tree may still move under
  // the pointer, and the click then selects its neighbour: select again until the row is the selected one.
  const plus = `${row} button[aria-label='Добавить']`;
  for (let i = 0; i < 3 && (i === 0 || !(await p.has({ sel: plus }))); i += 1) {
    await p.click({ sel: `${row} .ou-tree__label` });
    await p.beat(400);
  }
  await p.click({ sel: plus });
  await p.beat(400);
}

/**
 * Opens a scene: selects its row in the tree, the canvas shows it.
 *
 * @param {string} id - The scene's id in the base: `list`, `form`, `done`.
 */
async function openScene(id) {
  const p = page();
  await p.click({ sel: `.ou-tree__row[data-key$='|scene=${id}'] .ou-tree__label` });
  await p.beat(500);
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
  const k = r.w / 1920;
  return { x: r.x + x * k, y: r.y + y * k };
}

/**
 * Draws a frame on the canvas: presses at its top left corner and lets go at its bottom right one. The canvas may
 * move once a drawing starts (the size line appears above it), so the far corner is measured after the press.
 *
 * @param {number[]} f - The frame `[x, y, w, h]` in screenshot pixels.
 */
async function drawFrame(f) {
  const p = page();
  const [x, y, w, h] = f;
  // A pixel inside: a press right on the edge of the canvas misses it. At the edge of the scene a few pixels more: at
  // a small zoom one screen pixel is more than two of the scene, and the frame would start outside it.
  const a = await canvasPoint(Math.max(x + 1, 4), Math.max(y + 1, 4));
  await p.moveTo(a.x, a.y);
  await p.beat(150);
  await p.send("Input.dispatchMouseEvent", { type: "mousePressed", x: a.x, y: a.y, button: "left", buttons: 1, clickCount: 1 });
  await p.moveTo(a.x + 12, a.y + 8, { buttons: 1 });
  await new Promise((r) => setTimeout(r, 120));
  const b = await canvasPoint(x + w - 1, y + h - 1);
  await p.moveTo(b.x, b.y, { buttons: 1 });
  await new Promise((r) => setTimeout(r, 80));
  await p.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: b.x, y: b.y, button: "left", buttons: 0, clickCount: 1 });
  await p.beat(300);
}

/**
 * «Расставить рамки»: draws the frames of the items one after another, then «Готово».
 *
 * @param {number[][]} frames - The frames, in the order of the items.
 */
async function pickFrames(frames) {
  const p = page();
  await p.click({ role: "button", text: "Расставить рамки", within: PANEL });
  await p.find({ role: "button", text: "Готово (Enter)", within: PANEL });
  for (const f of frames) await drawFrame(f);
  await p.click({ role: "button", text: "Готово (Enter)", within: PANEL });
  await p.beat(400);
}

/**
 * Picks an image of the gallery in the dialog «Выбрать картинку».
 *
 * @param {string} title - The image's title.
 */
async function pickImage(title) {
  const p = page();
  await p.click({ role: "option", text: `/^${title}/`, within: "[role=dialog]" });
  await p.beat(300);
  await p.click({ role: "button", text: "Выбрать", within: "[role=dialog]" });
  await p.beat(600);
}

/**
 * Closes the reaction popover with its «Закрыть» button and waits until it is gone. Escape is not used: it may close
 * the popover before the field being edited (the delay) has given its value away.
 */
async function closeReaction() {
  const p = page();
  await p.click({ sel: ".ou-popover__close", within: ".tb-simed-rxpop" });
  await p.waitFor(() => !document.querySelector(".tb-simed-rxpop"));
  await p.beat(300);
}

/** Turns on a canvas tool of the toolbar unless it is on already: a second press turns it off. */
async function tool(label) {
  const p = page();
  const on = await p.eval((l) => document.querySelector(`button[aria-label='${l}']`)?.getAttribute("aria-pressed") === "true", label);
  if (!on) await p.click({ role: "button", label });
  await p.beat(200);
}

/**
 * Names a field in the dialog «Новое поле» and creates it.
 *
 * @param {string} title - The field's title.
 */
async function nameField(title) {
  const p = page();
  await p.find({ role: "dialog" });
  await p.click({ sel: "input", label: "Название", within: "[role=dialog]" });
  await p.type(title);
  await p.click({ role: "button", text: "Создать", within: "[role=dialog]" });
  await p.beat(400);
}

/**
 * Draws the frame of a field place with the tool «Место поля (F)» and picks what stands there in the list at the
 * frame: a field of the scenario or «Новое поле» of a kind. The properties then show the place; its frame is typed
 * exactly when the panel offers the fields (the drawn frame follows the last pointer move the canvas has drawn).
 *
 * @param {number[]} f - The frame `[x, y, w, h]`.
 * @param {{ field?: string, kind?: "Текст"|"Флажок"|"Выбор", title?: string }} what - An existing field, or a new one.
 */
async function placeField(f, what) {
  const p = page();
  await tool("Место поля (F)");
  await drawFrame(f);
  if (what.field) {
    await p.click({ role: "menuitem", text: what.field, within: "[role=menu]" });
  } else {
    await p.click({ role: "menuitem", text: "Новое поле", within: "[role=menu]" });
    await p.beat(300);
    await p.click({ role: "menuitem", text: what.kind, last: true });
    await nameField(what.title);
  }
  await p.find({ text: "/› Поле на сцене$/", within: PANEL });
  await p.beat(300);
  if (await p.has({ sel: "input", label: "Ш", within: PANEL })) await frame(f);
  await tool("Выбор (V)");
}

/**
 * Describes a field of the scenario without a place: «Поля» › «+» › its kind › its title. The properties then show
 * the description.
 *
 * @param {"Текст"|"Флажок"|"Выбор"} kind - The kind of the field.
 * @param {string} title - Its title.
 */
async function defineField(kind, title) {
  const p = page();
  if (await p.has({ role: "tab", text: "Структура" })) await p.click({ role: "tab", text: "Структура" });
  await treeAdd("kind=section|section=fields");
  await p.click({ role: "menuitem", text: kind, within: "[role=menu]" });
  await nameField(title);
  await p.find({ sel: "input", label: "Идентификатор", within: PANEL });
}

/**
 * From the place shown in the properties to the description of its field: «Поле «…»» › «Изменить в описании поля».
 *
 * @param {string} title - The field's title.
 */
async function openFieldDef(title) {
  const p = page();
  if (!(await p.has({ role: "button", text: "Изменить в описании поля", within: PANEL }))) {
    await p.click({ sel: "button", text: `/^Поле «${title}»/`, within: PANEL });
    await p.beat(300);
  }
  await p.click({ role: "button", text: "Изменить в описании поля", within: PANEL });
  await p.find({ sel: "input", label: "Идентификатор", within: PANEL });
  await p.beat(300);
}

/**
 * Selects the place of a field on the scene shown now: the tool «Выбор (V)» and a click inside its frame.
 *
 * @param {number[]} f - The frame of the place `[x, y, w, h]`.
 */
async function openPlace(f) {
  const p = page();
  await tool("Выбор (V)");
  const c = await canvasPoint(f[0] + f[2] / 2, f[1] + Math.min(f[3] / 2, 18));
  await p.clickAt(c.x, c.y);
  await p.find({ text: "/› Поле на сцене$/", within: PANEL });
  await p.beat(300);
}

/**
 * Fills the description of a choice field: its id, the options and the right one.
 *
 * @param {{ id: string, options: string[], correct: string }} f - The field.
 */
async function choiceDef(f) {
  const p = page();
  await fill("Идентификатор", f.id);
  for (const v of f.options) {
    await p.click({ role: "button", text: "Добавить вариант", within: PANEL });
    await p.beat(200);
    await fill("Вариант", v, { last: true });
  }
  // A field without a place is a system attribute, and an attribute has no right value: it comes with the place.
  if (f.correct && (await page().has({ sel: "[aria-label='Верное значение'] button", within: PANEL }))) {
    await choose({ sel: "[aria-label='Верное значение'] button", within: PANEL }, f.correct);
  }
}

/** A select of the reaction popover, in order: «Реакция», «С чем». */
const rxSelect = (nth) => ({ sel: ".ou-select button", within: ".tb-simed-rxpop", nth });

/**
 * Adds a reaction to the event shown in the properties («Добавить реакцию», the first such button unless `nth` says
 * otherwise) and sets it in its popover, then closes the popover.
 *
 * @param {{ kind: string, target?: string, delayMs?: number, nth?: number }} r - «Реакция», «С чем», «Задержка, мс».
 */
async function addReaction(r) {
  const p = page();
  await p.click({ role: "button", text: "Добавить реакцию", within: PANEL, nth: r.nth ?? 0 });
  await p.find({ sel: ".tb-simed-rxpop" });
  await p.beat(400);
  const value = (i) => p.eval((k) => document.querySelectorAll(".tb-simed-rxpop .ou-select button")[k]?.innerText.trim(), i);
  if ((await value(0)) !== r.kind) await choose(rxSelect(0), r.kind);
  if (r.target && (await value(1)) !== r.target) await choose(rxSelect(1), r.target);
  if (r.delayMs) await fill("Задержка, мс", String(r.delayMs), { within: ".tb-simed-rxpop" });
  await closeReaction();
}

/**
 * Opens the reactions of the object shown in the properties: «Реакции» › «Добавить реакцию» goes to the tab «Реакции»
 * with its event.
 *
 * @param {string} event - The event's title in the properties: «Отметка «…»», «Ввод в «…»», «Ctrl+S».
 */
async function openEvent(event) {
  const p = page();
  if (!(await p.has({ role: "button", text: "Добавить реакцию", within: PANEL }))) {
    await p.click({ sel: "button", text: "Реакции", within: PANEL });
    await p.beat(300);
  }
  await p.click({ role: "button", text: "Добавить реакцию", within: PANEL });
  await p.find({ text: event, within: PANEL });
  await p.beat(300);
}

/** Converts a point of the screenshot into the client point of the player of the test run. */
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
  const k = r.w / 1920;
  return { x: r.x + x * k, y: r.y + y * k };
}

/**
 * Clicks a point of the frame in the player.
 *
 * @param {number[]} f - The frame `[x, y, w, h]`.
 * @param {number} [fx] - Where across the frame, 0…1.
 */
async function tap(f, fx = 0.5) {
  const c = await playerPoint(f[0] + f[2] * fx, f[1] + f[3] / 2);
  await page().clickAt(c.x, c.y);
  await page().beat(700);
}

/**
 * Fills the value of the rule just opened by «Добавить правило»: an ordinary comparison with the text.
 *
 * @param {string} value - The text the value must equal.
 * @param {string} within - The container of the rule.
 */
async function ruleValue(value, within) {
  const p = page();
  await p.click({ role: "button", text: "Добавить правило", within });
  await p.beat(300);
  await p.click({ sel: "button", text: "/^Правило не заполнено/", within });
  await p.beat(300);
  await p.click({ sel: "[data-testid=answer-rules-text-value]", within });
  await p.press("a", { ctrl: true });
  await p.type(value);
  await p.press("Enter");
  await p.beat(300);
}

/**
 * Adds a menu description under «Меню» of the tree.
 *
 * @param {"Строка меню"|"Выпадающее"|"Контекстное"} kind - The kind of the menu.
 * @param {string} title - Its title.
 * @param {{ title: string, key?: string, submenu?: string }[]} items - Its items.
 */
async function describeMenu(kind, title, items) {
  const p = page();
  await treeAdd("section=menus");
  await p.click({ role: "menuitem", text: kind, within: "[role=menu]" });
  await p.find({ sel: "input", label: "Название", within: PANEL });
  await fill("Название", title);
  for (const it of items) {
    await p.click({ role: "button", text: "Добавить пункт", within: PANEL });
    await p.beat(400);
    await fill("Подпись", it.title, { last: true });
    if (it.key) await fill("Клавиша доступа", it.key, { last: true });
    if (it.submenu) await choose({ sel: "[aria-label='Подменю'] button", within: PANEL, last: true }, it.submenu);
  }
}

// ---------- the steps ----------

questionSteps({
  topic: config.topic,
  prompt: config.prompt,
  say: ["«Третий пример — обычная корпоративная система: портал сотрудника и заявка на командировку»."],
  before: [{
    id: "q.arc", title: "Вопрос: готовый архив с экранами",
    does: "Перетащить архив сценария в «Перетащите архив сценария»: три экрана портала с кнопками «+ Новая заявка», «Отправить» и «Отмена».",
    say: ["«Экраны и простые кнопки можно принести архивом. Всё интересное — меню, поля, проверки — соберём сейчас в редакторе»."],
    run: async () => {
      const p = ctx.main;
      const box = await p.find({ sel: "[data-testid=scenario-uploader]", within: "[role=dialog]" });
      await p.dropFiles(box.cx, box.cy, [config.archive]);
      await p.find({ sel: "[data-testid=scenario-accepted]" }, 60000);
      await snap("2-archive", { clip: { role: "dialog" }, pad: 0, mark: [{ sel: "[data-testid=scenario-accepted]" }] });
      await p.beat(800);
    },
  }],
});

step({
  id: "m.1", title: "Меню: выпадающий уровень",
  does: `«Меню» › «+» › «Выпадающее»: «${config.menu.drop.title}» с пунктами ${config.menu.drop.items.map((i) => `«${i.title}» (${i.key})`).join(", ")}.`,
  say: ["«Меню описывается один раз: пункты, клавиши доступа, подменю. Потом его ставят на любые экраны»."],
  run: async () => {
    await describeMenu("Выпадающее", config.menu.drop.title, config.menu.drop.items);
    await snap("2-menu-drop", { mark: [{ sel: ".ou-tree__row[data-key*='section=menus']" }, { sel: PANEL }] });
  },
});

step({
  id: "m.2", title: "Меню: строка меню",
  does: `«Меню» › «+» › «Строка меню»: «${config.menu.bar.title}» с пунктом «${config.menu.bar.item}» (${config.menu.bar.key}), подменю — «${config.menu.drop.title}».`,
  say: ["«Строка меню — верхний уровень. Её пункт «Заявка» открывает тот выпадающий уровень, который мы только что описали»."],
  run: async () => {
    await describeMenu("Строка меню", config.menu.bar.title, [{ title: config.menu.bar.item, key: config.menu.bar.key, submenu: config.menu.drop.title }]);
  },
});

step({
  id: "m.3", title: "Меню: на экране «Мои заявки»",
  does: `Сцена «${config.scenes.list}» › «Вставка › Меню › ${config.menu.bar.title}» › «Расставить рамки»: обвести пункт «${config.menu.bar.item}» на скриншоте.`,
  say: ["«Рамка говорит плееру, где на скриншоте пункт меню. Выделение при наведении и клавиатуре рисует сам плеер»."],
  run: async () => {
    await openScene("list");
    await menu("Вставка", "Меню", config.menu.bar.title);
    await pickFrames([config.menu.bar.frame]);
    await snap("2-menu-bar", { mark: [{ role: "button", text: "Расставить рамки", within: PANEL }] });
  },
});

step({
  id: "m.4", title: "Меню: картинка выпадающего уровня",
  does: `«Выбрать картинку» у пункта «${config.menu.bar.item}» › «${config.menu.drop.media}»; место уровня — под пунктом; «Расставить рамки» — три пункта уровня.`,
  say: ["«Раскрытое меню — это скриншот раскрытого меню. Ставим его под пунктом и отмечаем, где на нём каждый пункт»."],
  run: async () => {
    const p = page();
    await p.click({ role: "button", text: "Выбрать картинку", within: PANEL });
    await pickImage(config.menu.drop.media);
    await fill("X", String(config.menu.drop.frame[0]));
    await fill("Y", String(config.menu.drop.frame[1]));
    await pickFrames(config.menu.drop.items.map((i) => i.frame));
    await snap("2-menu-level");
  },
});

step({
  id: "m.5", title: "Меню: реакция пункта",
  does: `«Открыть описание» › пункт «${config.menu.drop.items[0].title}» › «Добавить реакцию»: «Перейти на сцену» › «${config.scenes.form}».`,
  say: ["«Теперь форму можно открыть двумя путями: кнопкой и через меню — мышью или с клавиатуры, Alt, З, Н»."],
  run: async () => {
    const p = page();
    await p.click({ role: "button", text: "Открыть описание", within: PANEL });
    await p.beat(400);
    await p.click({ sel: "button", text: `/^${config.menu.drop.items[0].title}/`, within: PANEL });
    await p.beat(300);
    await p.click({ role: "button", text: "Добавить реакцию", within: PANEL });
    await p.find({ text: `Пункт «${config.menu.drop.items[0].title}»`, within: PANEL });
    await p.click({ role: "button", text: "Добавить реакцию", within: PANEL });
    await p.find({ sel: ".tb-simed-rxpop" });
    await p.beat(400);
    const target = await p.eval(() => document.querySelectorAll(".tb-simed-rxpop .ou-select button")[1]?.innerText.trim());
    if (target !== config.scenes.form) await choose({ sel: ".ou-select button", within: ".tb-simed-rxpop", nth: 1 }, config.scenes.form);
    await closeReaction();
  },
});

step({
  id: "f.1", title: "Поле «Город»: выпадающий список",
  does: `Сцена «${config.scenes.form}». Инструмент «Место поля (F)» — обвести поле города › «Новое поле» › «Выбор» «${config.city.title}»; вид на сцене — «Список»; в описании варианты ${config.city.options.map((o) => `«${o}»`).join(", ")}, верный — «${config.city.correct}»; картинка раскрытого списка — «${config.city.media}»; текст в пустом поле — «${config.city.placeholder}»; «Рамка и фон» › «Взять вид со скриншота»: фон поля закрывает надпись на скриншоте, стрелка списка остаётся.`,
  say: [
    "«Поле живёт в описании сценария, а на экране у него только место. Раскрытый список — это картинка, строки плеер подсвечивает сам».",
    "«Фон берётся со скриншота пипеткой: выбранный город не наложится на надпись «Выберите город», её теперь рисует плеер»."
  ],
  run: async () => {
    const p = page();
    await openScene("form");
    await placeField(config.city.frame, { kind: "Выбор", title: config.city.title });
    await p.click({ role: "button", text: "Список", within: PANEL });
    await p.beat(300);
    await openFieldDef(config.city.title);
    await choiceDef(config.city);
    await fill("Текст в пустом поле", config.city.placeholder);
    await snap("2-city-def", { mark: [{ sel: PANEL }] });
    await openPlace(config.city.frame);
    await p.click({ role: "button", text: "Выбрать", within: PANEL });
    await pickImage(config.city.media);
    await p.click({ role: "button", text: "Разложить строки по высоте списка", within: PANEL });
    await p.beat(300);
    // Decision 144: the list draws its frame and background, taken from the screenshot; the band of the arrow stays open.
    await p.click({ role: "button", text: "Рамка и фон", within: PANEL });
    await p.beat(300);
    await p.click({ role: "button", text: "Взять вид со скриншота", within: PANEL });
    await p.beat(600);
    await snap("2-city-place", { mark: [{ role: "button", text: "Взять вид со скриншота", within: PANEL }] });
  },
});

step({
  id: "f.2", title: "Поле «Транспорт»: радиокнопки",
  does: `«Поля» › «+» › «Выбор» «${config.transport.title}»: варианты ${config.transport.options.map((o) => `«${o}»`).join(", ")}. Затем «Место поля (F)» — обвести три радиокнопки и выбрать «${config.transport.title}»: варианты встают по строкам рамки; верный — «${config.transport.correct}».`,
  say: ["«Тот же выбор, но вариантами на экране: отметку рисует плеер поверх кружка на скриншоте»."],
  run: async () => {
    // Described first: a place drawn for a choice with options lays them out by the rows of its frame.
    await defineField("Выбор", config.transport.title);
    await choiceDef(config.transport);
    await placeField(config.transport.frame, { field: config.transport.title });
    await snap("2-transport");
    await openFieldDef(config.transport.title);
    await choose({ sel: "[aria-label='Верное значение'] button", within: PANEL }, config.transport.correct);
  },
});

step({
  id: "f.3", title: "Поле «Нужна гостиница»: флажок",
  does: `«Место поля (F)» — обвести флажок › «Новое поле» › «Флажок» «${config.hotel.title}»; «Реакции» › «Добавить реакцию»: «Переключить видимость» подсказки о гостинице.`,
  say: ["«Отметили флажок — появилась подсказка, сняли — исчезла. Скрытые элементы лежат на экране заранее, реакции их показывают»."],
  run: async () => {
    await placeField(config.hotel.frame, { kind: "Флажок", title: config.hotel.title });
    await openFieldDef(config.hotel.title);
    await fill("Идентификатор", config.hotel.id);
    await openPlace(config.hotel.frame);
    await openEvent(`Отметка «${config.hotel.title}»`);
    await addReaction({ kind: "Переключить видимость", target: config.hotel.note });
    await snap("2-hotel", { mark: [{ sel: PANEL }] });
  },
});

step({
  id: "f.4", title: "Даты: поля с маской",
  does: `«Место поля (F)» — обвести «Отъезд» и «Возврат» › «Новое поле» › «Текст»; в описании каждого — маска ввода «${config.mask}»: участник набирает только цифры, точки ставит плеер.`,
  say: ["«Маска — как в настоящей форме: буквы в поле даты не попадут, а неверный ввод мы увидим в аналитике»."],
  run: async () => {
    for (const d of config.dates) {
      await placeField(d.frame, { kind: "Текст", title: d.title });
      await openFieldDef(d.title);
      await fill("Идентификатор", d.id);
      await fill("Маска ввода", config.mask);
    }
    await snap("2-mask", { mark: [{ sel: "input", label: "Маска ввода", within: PANEL }] });
  },
});

step({
  id: "f.5", title: "Поле «Цель поездки»",
  does: `«Место поля (F)» — обвести поле цели › «Новое поле» › «Текст» «${config.purpose.title}». Реакция на ввод: «Скрыть» сообщение об ошибке.`,
  say: ["«Поле цели поездки обязательное. Как только участник начинает его заполнять, сообщение об ошибке прячется»."],
  run: async () => {
    await placeField(config.purpose.frame, { kind: "Текст", title: config.purpose.title });
    await openFieldDef(config.purpose.title);
    await fill("Идентификатор", config.purpose.id);
    await openPlace(config.purpose.frame);
    await openEvent(`Ввод в «${config.purpose.title}»`);
    await addReaction({ kind: "Скрыть", target: config.purpose.error });
  },
});

step({
  id: "l.1", title: "Вид системы: отступ текста в полях",
  does: `«Вид информационной системы» › «Текст поля» › «Отступ слева» — ${config.indent} px: значения встают туда же, где текст на скриншоте.`,
  say: ["«Вид полей — это вид той системы, которую мы показываем: шрифт, цвет, отступ, рамка. Один раз на весь сценарий»."],
  run: async () => {
    const p = page();
    if (await p.has({ role: "tab", text: "Структура" })) await p.click({ role: "tab", text: "Структура" });
    await p.click({ sel: ".ou-tree__row[data-key='kind=look'] .ou-tree__label" });
    await p.find({ sel: "input", label: "Отступ слева", within: PANEL });
    await p.beat(300);
    await fill("Отступ слева", String(config.indent));
  },
});

step({
  id: "v.1", title: "Проверка ввода на «Отправить»",
  does: `Правый клик по «${config.zones.send}» › «Реакции…» › «Добавить условие»: если НЕ заполнено «${config.purpose.title}» — «Показать» сообщение об ошибке; прежние реакции ушли в «иначе».`,
  say: ["«Валидация — обычная ветка с условием: не заполнена цель — показываем ошибку и остаёмся на форме. Иначе заявка уходит»."],
  run: async () => {
    const p = page();
    const f = config.zones.sendFrame;
    const c = await canvasPoint(f[0] + f[2] / 2, f[1] + f[3] / 2);
    await p.clickAt(c.x, c.y, { button: "right" });
    await p.click({ role: "menuitem", text: "Реакции…", within: "[role=menu]" });
    await p.find({ text: `Клик «${config.zones.send}»`, within: PANEL });
    await p.click({ role: "button", text: "Добавить условие", within: PANEL });
    await p.beat(400);
    await choose({ sel: "button", text: "Что проверяем", within: PANEL }, "/^Поля заполнены/");
    await p.click({ sel: "input[role=combobox]", label: "Поля", within: PANEL });
    await p.beat(300);
    await p.click({ role: "option", text: config.purpose.title });
    await p.press("Escape");
    await p.beat(300);
    await p.click({ sel: "label", text: "/^[Нн]е$/", within: PANEL });
    await p.beat(300);
    await addReaction({ kind: "Показать", target: config.purpose.error });
    await snap("2-check", { mark: [{ sel: PANEL }] });
  },
});

step({
  id: "k.1", title: `Сочетание ${config.save.keys}: черновик`,
  does: `«Вставка › Сочетание клавиш», нажать ${config.save.keys}, название «${config.save.title}». Реакции: «Показать» «Сохранение…»; через ${config.save.delayMs} мс — «Скрыть» его и «Показать» «Черновик сохранён».`,
  say: ["«Горячие клавиши тоже часть системы. Задержка реакции — и у нас „живое“ сохранение: сначала крутится, потом готово»."],
  run: async () => {
    const p = page();
    await menu("Вставка", "Сочетание клавиш");
    await p.find({ sel: "input", label: "Сочетание", within: PANEL });
    await p.press("s", { ctrl: true });
    await p.find({ sel: "input", label: "Название", within: PANEL });
    await fill("Название", config.save.title);
    await openEvent(config.save.keys);
    await addReaction({ kind: "Показать", target: config.save.saving });
    await addReaction({ kind: "Скрыть", target: config.save.saving, delayMs: config.save.delayMs });
    await addReaction({ kind: "Показать", target: config.save.saved, delayMs: config.save.delayMs });
    await snap("2-hotkey", { mark: [{ sel: PANEL }] });
  },
});

step({
  id: "n.1", title: "Порядок обхода и кнопка по умолчанию",
  does: `«Навигация клавиатурой» сцены › «Порядок обхода»: даты — сразу после города, фокус при входе — «${config.city.title}», кнопка по умолчанию — «${config.zones.send}»: Enter отправляет форму.`,
  say: ["«С клавиатуры форму проходят так же, как в настоящей системе: Tab по полям, Enter — отправить»."],
  run: async () => {
    const p = page();
    if (await p.has({ role: "tab", text: "Структура" })) await p.click({ role: "tab", text: "Структура" });
    const nav = ".ou-tree__row[data-key='kind=scene|device=monitor-wuxga|scene=form|nav']";
    const order = ".ou-tree__row[data-key='kind=focusOrder|device=monitor-wuxga|scene=form']";
    if (!(await p.has({ sel: `${order} .ou-tree__label` }))) await p.click({ sel: `${nav} button.ou-tree__toggle` });
    await p.click({ sel: `${order} .ou-tree__label` });
    await p.find({ text: "Порядок Tab", within: PANEL });
    for (const d of config.dates) {
      const a = await p.find({ label: `Перетащить «${d.title}»`, within: PANEL });
      const b = await p.find({ label: `Перетащить «${config.transport.title}»`, within: PANEL });
      await p.drag(a.cx, a.cy, b.cx, b.cy - 6);
      await p.beat(300);
    }
    await choose({ sel: "[aria-label='Фокус при входе'] button", within: PANEL }, config.city.title);
    await choose({ sel: "[aria-label='Кнопка по умолчанию'] button", within: PANEL }, config.zones.send);
    await snap("2-focus");
  },
});

step({
  id: "g.1", title: "Цель: что должно быть в заявке",
  does: `«Цель» › «+» на каждую проверку: ${config.checks.map((c) => `«${c.title}»`).join(", ")}.`,
  say: ["«Цель проверяет итог: что в заявке, а не какими кнопками её собирали. Отправить можно и с ошибкой — тогда проверка не пройдёт»."],
  run: async () => {
    const p = page();
    if (await p.has({ role: "tab", text: "Структура" })) await p.click({ role: "tab", text: "Структура" });
    for (const c of config.checks) {
      await treeAdd("kind=goal");
      await p.find({ sel: "input", label: "Название проверки", within: PANEL });
      await fill("Название проверки", c.title);
      await choose({ sel: "[aria-label='Что проверяем'] button", within: PANEL }, "/^Значение поля/");
      await choose({ sel: "[aria-label='Поле'] button", within: PANEL }, c.field);
      if (c.option) await choose({ sel: "[aria-label='Вариант'] button", within: PANEL }, c.option);
      else if (c.value === true) await p.click({ role: "button", text: "да", within: PANEL });
      else await ruleValue(c.text, PANEL);
    }
    await snap("2-goal");
  },
});

step({
  id: "r.1", title: "Тестовый прогон",
  does: "«Тестовый прогон»: меню «Заявка › Новая командировка»; город из списка, даты с маской; транспорт стрелками ↓ ↑ — поезд; гостиница; Ctrl+S; «Отправить» без цели — ошибка; цель — и Enter.",
  say: ["«Пройдём как участник. Транспорт выберем стрелками: пройденный «Самолёт» не ошибка, оценивается то, с чем ушли из группы. Ошибку с пустой целью сделаем нарочно: она попадёт в протокол»."],
  run: async () => {
    const p = page();
    await closeChecks();
    await clickUntil({ role: "button", label: "Тестовый прогон", disabled: false }, { sel: ".tb-simed-run__player" });
    await p.beat(1200);
    await guideWide(true);
    const m = config.menu;
    await speak("«Новую заявку открываем через меню, как сделал бы сотрудник».");
    await tap(m.bar.frame);
    await snap("2-run-menu");
    await tap(m.drop.items[0].frame);
    await speak("«Город выбираем из выпадающего списка, даты вводим цифрами — точки ставит маска».");
    await tap(config.city.frame);
    await tap(config.city.rows[config.city.options.indexOf(config.city.correct)]);
    for (const d of config.dates) {
      await tap(d.frame);
      await p.type(d.value.replace(/\./g, ""));
      await p.press("Tab");
      await p.beat(500);
    }
    // Tab from the last date is on «Транспорт»: the arrows go through the options, the verdict comes on leaving.
    await speak("«Транспорт — стрелками. Проходим мимо «Самолёта» к «Поезду»: оценивается только то, на чём остановились».");
    await p.press("ArrowDown");
    await p.beat(600);
    await p.press("ArrowUp");
    await p.beat(600);
    await tap(config.hotel.frame, 0.1);
    await speak("«Отмечаем гостиницу и сохраняем черновик сочетанием Ctrl+S».");
    await p.press("s", { ctrl: true });
    await p.beat(2500);
    await speak("«А теперь ошибка нарочно: отправляем без цели поездки».");
    await tap(config.zones.sendFrame);
    await p.beat(800);
    await snap("2-run-error");
    await speak("«Форма не ушла и показала ошибку. Заполняем цель и отправляем клавишей Enter».");
    await tap(config.purpose.frame);
    await p.type(config.purpose.value);
    await p.press("Tab");
    await p.beat(400);
    await p.press("Enter");
    await p.find({ text: "Прогон завершён" }, 10000);
    await snap("2-run");
    await speak("«Заявка отправлена, проверки цели пройдены. В протоколе — каждое действие, включая нарочную ошибку».");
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
  title: "Автопилот: заявка на командировку",
  profile: path.join(here, ".profile"),
  shots: path.join(here, ".shots"),
  finale: "Сценарий портала собран, проверен прогоном и опубликован: меню, поля, проверка ввода и горячая клавиша.",
});
