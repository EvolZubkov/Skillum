/**
 * @module demo/console-autopilot
 * @description The second demo autopilot: a network engineer's task with a command line. In a visible browser, as a
 * person would, it builds a scenario where the participant brings up an interface of router R1 in a console: the
 * workstation screenshot, a console over its terminal, the command dictionary, four CLI modes on the graph with a
 * password on `enable`, the settings kept in system attributes, the goal over them, a test run typed command by
 * command, and the publication. What it builds is in `console.config.mjs`.
 *
 * Run: node console-autopilot.mjs [--url http://localhost:8081] [--pace demo|fast|<number>] [--auto] [--from <step>]
 *      [--to <step>] [--question <id>] [--monitor <N>] [--zoom <1.25>] [--captions] [--read <factor>] [--list]
 * The options, the browser, the login and the caption plate are those of `lib/runner.mjs`.
 * No dependencies: Node 22+ and an installed Chrome or Edge.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { choose, clickUntil, closeChecks, menu, page, publishStep, guideWide, GUIDE, questionSteps, run, snap, speak, step } from "./lib/runner.mjs";
import config from "./console.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// ---------- helpers of this demo ----------

/** The properties panel on the right. */
const PANEL = ".tb-simed-right";
/** The reaction popover: the newest one wins when they are nested. */
const POP = ".ou-popover__body";

/**
 * Types into a text field found by its label, replacing what it holds, and commits it with Enter.
 *
 * @param {string} label - The field's label.
 * @param {string} text - The text.
 * @param {string} [within] - The container.
 */
async function fill(label, text, within = PANEL) {
  const p = page();
  await p.click({ sel: "input,textarea", label, within });
  await p.press("a", { ctrl: true });
  await p.type(text);
  await p.press("Enter");
  await p.beat(200);
}

/**
 * Types into a multi-line field found by its label and leaves it, so that it commits.
 *
 * @param {string} label - The field's label.
 * @param {string} text - The text; `\n` starts a new line.
 * @param {string} [within] - The container.
 */
async function fillArea(label, text, within = PANEL) {
  const p = page();
  await p.click({ sel: "textarea", label, within });
  await p.press("a", { ctrl: true });
  await p.type(text);
  await p.press("Tab");
  await p.beat(200);
}

/**
 * Selects a row of the tree «Структура» and presses its «+».
 *
 * @param {string} key - A part of the row's `data-key`: `section=attributes`, `section=consoleCommands`, `kind=goal`.
 */
async function treeAdd(key) {
  const p = page();
  const row = `.ou-tree__row[data-key*='${key}']`;
  // The rows of a console live under its row, collapsed until it is opened.
  if (!(await p.has({ sel: row })) && key.includes("console")) {
    await p.click({ sel: ".ou-tree__row[data-key^='kind=console|'] button.ou-tree__toggle[aria-expanded='false']" });
    await p.beat(300);
  }
  // «+» appears on the row once it is selected.
  await p.click({ sel: `${row} .ou-tree__label` });
  await p.beat(300);
  await p.click({ sel: `${row} button[aria-label='Добавить']` });
  await p.beat(400);
}

/** Closes the newest reaction popover. */
async function closePopover() {
  await page().click({ label: "Закрыть", within: ".ou-popover", last: true });
  await page().beat(300);
}

/**
 * Adds a reaction to the list shown in the properties and sets its kind; returns with the popover open.
 *
 * @param {string} kind - «Что сделать»: «Вывести в консоль», «Спросить в консоли», «Вписать значение», …
 * @param {{ within?: string, nth?: number }} [at] - Which «Добавить реакцию» to press: in the panel or in a popover.
 */
async function addReaction(kind, at = {}) {
  const p = page();
  await p.click({ role: "button", text: "Добавить реакцию", within: at.within ?? PANEL, nth: at.nth ?? 0 });
  await p.find({ sel: POP });
  await p.beat(400);
  if (kind !== "Вывести в консоль") await choose({ sel: "button", text: "Вывести в консоль", within: POP }, kind);
}

/**
 * Adds a print reaction with the text, closes its popover.
 *
 * @param {string} text - What the console prints; markup [ok] … [/] colours it.
 * @param {{ within?: string, nth?: number }} [at] - Which «Добавить реакцию».
 */
async function addPrint(text, at) {
  await addReaction("Вывести в консоль", at);
  await fillArea("Текст", text, POP);
  await closePopover();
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
 * Adds a command to the dictionary with its subcommand and arguments.
 *
 * @param {{ name: string, summary: string, args?: { title: string, field: string }[],
 *   sub?: { name: string, summary: string, args?: { title: string, field: string }[] } }} c - The command.
 */
async function addCommand(c) {
  const p = page();
  await treeAdd("section=consoleCommands");
  await fill("Имя", c.name);
  await fill("Описание", c.summary);
  const target = c.sub ?? c;
  if (c.sub) {
    await p.click({ sel: "button.ou-acc__trigger", text: "/^Подкоманды/", within: PANEL });
    await p.click({ role: "button", text: "Добавить подкоманду", within: PANEL });
    await p.beat(400);
    await fill("Имя", c.sub.name);
    await fill("Описание", c.sub.summary);
  }
  for (const a of target.args ?? []) {
    await p.click({ role: "button", text: "Добавить аргумент", within: PANEL, last: true });
    await p.beat(400);
    // The field wraps the name in angle brackets itself: «имя» shows as <имя>.
    await p.click({ sel: "input", label: "Имя в справке", within: PANEL, last: true });
    await p.press("a", { ctrl: true });
    await p.type(a.title);
    await p.press("Enter");
    await p.click({ sel: "label", text: "/^Обязательный/", within: PANEL, last: true });
    await choose({ sel: "button", text: "Не записывать", within: PANEL, last: true }, a.field);
  }
}

/** The CSS of a mode's card on the graph. */
const card = (i) => `[aria-label='Режим «${config.modes[i].title}»']`;

/** How many modes the graph shows. */
const modeCount = () => page().eval(() => document.querySelectorAll(".tb-simed-cgraph [data-mode]:not([data-mode='*'])").length);

/**
 * Draws a transition on the graph: selects the source mode, drags from the point on its edge to the target mode and
 * picks the command in the menu. The properties then show the transition.
 *
 * @param {number} from - The index of the source mode.
 * @param {number} to - The index of the target mode.
 * @param {string} command - The command, as the menu names it: «configure terminal».
 */
async function link(from, to, command) {
  const p = page();
  await p.click({ sel: card(from) });
  await p.beat(300);
  const dot = await p.find({ sel: ".tb-simed-mapcard__dot[data-link-from]" });
  const t = await p.find({ sel: card(to) });
  await p.drag(dot.cx, dot.cy, t.cx, t.cy);
  await p.beat(400);
  await p.click({ role: "menuitem", text: command, within: "[role=menu]" });
  await p.find({ sel: `[aria-label='Переход ${command}: ${config.modes[from].title} → ${config.modes[to].title}']` });
  await p.beat(400);
}

/**
 * Adds a command on the spot to a mode: it works there and keeps the mode.
 *
 * @param {number} mode - The index of the mode.
 * @param {string} command - The command, as the menu names it.
 */
async function onSpot(mode, command) {
  const p = page();
  await p.click({ sel: card(mode) });
  await p.beat(300);
  await p.click({ role: "button", text: "Добавить команду на месте", within: PANEL });
  await p.beat(300);
  await p.click({ role: "menuitem", text: command, within: "[role=menu]" });
  await p.beat(500);
}

/** Shows the graph of the console, fitted into the window. */
async function showGraph() {
  const p = page();
  await closeChecks();
  await p.click({ role: "button", text: "Граф" });
  await p.find({ sel: ".tb-simed-cgraph [data-mode]" });
  await p.click({ role: "button", label: "Вписать в окно", disabled: false });
  await p.beat(400);
}

/** The input line of the console in the player of the test run: it lives in the player's shadow root. */
const consoleField = () => page().waitFor(() => {
  const host = document.querySelector(".tb-simed-run__player");
  if (!host) return null;
  const roots = [host, ...[...host.querySelectorAll("*")].filter((e) => e.shadowRoot).map((e) => e.shadowRoot)];
  for (const root of roots) {
    const f = root.querySelector(".tbsim__con-field");
    if (f) {
      const b = f.getBoundingClientRect();
      if (b.width > 10) return { x: b.left + 40, y: b.top + b.height / 2 };
    }
  }
  return null;
}, [], { what: "строки ввода консоли в плеере" });

/** Words for the console line of a command typed in the run. */
const words = (l) => (l === config.password.value ? "пароль" : l === "cisko" ? "неверный пароль" : `«${l}»`);

// ---------- the steps ----------

questionSteps({
  topic: config.topic,
  prompt: config.prompt,
  say: ["«Теперь задача сетевого инженера: настроить интерфейс маршрутизатора из командной строки. Это тоже сценарий в теме»."],
});

step({
  id: "c.1", title: "Скриншот рабочего места",
  does: "Перетащить скриншот рабочего места инженера в «Перетащите скриншоты системы». Он станет сценой.",
  say: ["«Скриншот — рабочее место инженера: схема сети, заявка и окно терминала. Терминал оживим консолью»."],
  run: async () => {
    const p = page();
    const box = await p.find({ text: "Перетащите скриншоты системы" });
    await p.dropFiles(box.cx, box.cy + 40, [config.screenshot]);
    await p.find({ text: "/^Загружено 1/" }, 60000);
    await p.beat(800);
    if (await p.has({ label: "Закрыть отчёт" })) await p.click({ label: "Закрыть отчёт" });
  },
});

step({
  id: "c.2", title: "Консоль: новая",
  does: `«Вставка › Консоль › Новая консоль». Название «${config.console.title}», приглашение «${config.console.prompt}», приветствие «${config.console.banner}»; регистр имён не различается, как у настоящего маршрутизатора.`,
  say: ["«Консоль — это командная строка внутри сценария. Участник печатает команды, система отвечает так, как ответил бы настоящий маршрутизатор»."],
  run: async () => {
    const p = page();
    await menu("Вставка", "Консоль", "Новая консоль");
    await p.find({ sel: "input", label: "Приглашение", within: PANEL });
    await fill("Название", config.console.title);
    await fill("Приглашение", config.console.prompt);
    await fillArea("Приветствие", config.console.banner);
    const caseOn = await p.eval((w) => [...document.querySelectorAll(`${w} label`)]
      .find((l) => /^Регистр имён различается/.test(l.innerText.trim()))?.querySelector("input")?.checked === true, PANEL);
    if (caseOn) await p.click({ sel: "label", text: "/^Регистр имён различается/", within: PANEL });
    await snap("3-console", { mark: [{ sel: PANEL }] });
  },
});

step({
  id: "c.3", title: "Консоль: на сцене",
  does: `«Вставка › Консоль › ${config.console.title}» ставит консоль на сцену; рамка — поверх окна терминала на скриншоте.`,
  say: ["«Ставим консоль на сцену ровно поверх окна терминала на скриншоте: участник будет печатать прямо в нём»."],
  run: async () => {
    const p = page();
    await menu("Вставка", "Консоль", config.console.title);
    await p.find({ sel: "input", label: "Ш", within: PANEL });
    const [x, y, w, h] = config.console.frame;
    await fill("X", String(x));
    await fill("Y", String(y));
    await fill("Ш", String(w));
    await fill("В", String(h));
    await snap("3-place");
    if (GUIDE) {
      await p.click({ sel: ".ou-tree__row[data-key='kind=scenario'] .ou-tree__label" });
      await p.find({ sel: "input", label: "Название", within: PANEL });
      await fill("Название", "Настройка интерфейса маршрутизатора");
    }
  },
});

step({
  id: "c.4", title: "Атрибуты системы",
  does: `«Атрибуты системы» › «+»: ${config.attributes.map((a) => `«${a.title}»`).join(", ")}. Это настройки маршрутизатора: их не видно на экране, их меняют команды.`,
  say: ["«Атрибут — состояние системы без места на экране. В конце цель проверит именно их, а не то, какие кнопки нажимал участник»."],
  run: async () => {
    const p = page();
    for (const a of config.attributes) {
      await treeAdd("section=attributes");
      await p.click({ role: "menuitem", text: a.kind, within: "[role=menu]" });
      await p.beat(400);
      await fill("Название", a.title);
      await fill("Идентификатор", a.id);
    }
    await snap("3-attributes", { mark: [{ sel: ".ou-tree__row[data-key*='section=attributes']" }, { sel: PANEL }] });
  },
});

step({
  id: "c.5", title: "Словарь: enable и configure terminal",
  does: "«Команды» консоли › «+»: команда «enable»; команда «configure» с подкомандой «terminal».",
  say: ["«Словарь — какие команды система знает. Где команда работает и что делает, нарисуем на графе»."],
  run: async () => {
    for (const c of config.commands.filter((x) => ["enable", "configure"].includes(x.name))) await addCommand(c);
  },
});

step({
  id: "c.6", title: "Словарь: команды с аргументами",
  does: "«interface <имя>» и «ip address <адрес> <маска>»: каждый аргумент обязательный и записывается в свой атрибут.",
  say: ["«Аргумент команды сразу пишется в атрибут: что участник ввёл, то и стало настройкой маршрутизатора»."],
  run: async () => {
    for (const c of config.commands.filter((x) => ["interface", "ip"].includes(x.name))) await addCommand(c);
    await snap("3-command", { mark: [{ sel: PANEL }] });
  },
});

step({
  id: "c.7", title: "Словарь: no shutdown, end, write memory",
  does: "Ещё три команды: «no shutdown», «end» и «write memory».",
  say: ["«Ещё три команды: включить интерфейс, выйти из настройки и сохранить конфигурацию. Словарь готов»."],
  run: async () => {
    for (const c of config.commands.filter((x) => ["no", "end", "write"].includes(x.name))) await addCommand(c);
  },
});

step({
  id: "c.8", title: "Граф: режимы",
  does: `Граф консоли: начальный режим — «${config.modes[0].title}» (${config.modes[0].prompt}); двойной клик по пустому месту добавляет ${config.modes.slice(1).map((m) => `«${m.title}» (${m.prompt})`).join(", ")}.`,
  say: ["«Режимы — как в настоящем маршрутизаторе: у каждого своё приглашение и свой набор команд»."],
  run: async () => {
    const p = page();
    await showGraph();
    await p.click({ sel: ".tb-simed-cgraph [data-mode]:not([data-mode='*'])" });
    await p.beat(300);
    await fill("Название", config.modes[0].title);
    await fill("Приглашение", config.modes[0].prompt);
    // Empty corners of the graph: the cards stay in its middle.
    const spots = [[0.12, 0.88], [0.88, 0.88], [0.88, 0.12]];
    for (let i = 1; i < config.modes.length; i += 1) {
      const n = await modeCount();
      const g = await p.eval(() => { const b = document.querySelector(".tb-simed-cgraph").getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
      const [fx, fy] = spots[i - 1];
      await p.clickAt(g.x + g.w * fx, g.y + g.h * fy, { count: 2 });
      await p.waitFor((k) => document.querySelectorAll(".tb-simed-cgraph [data-mode]:not([data-mode='*'])").length > k, [n], { what: "нового режима на графе" });
      await p.beat(400);
      await fill("Название", config.modes[i].title);
      await fill("Приглашение", config.modes[i].prompt);
    }
    await speak("«Режимы связаны стрелками-командами. Раскладываем граф, чтобы он читался слева направо».");
    await p.click({ role: "button", label: "Упорядочить автоматически" });
    await p.beat(500);
    await p.click({ role: "button", label: "Вписать в окно", disabled: false });
    await p.beat(400);
    await snap("3-modes");
  },
});

step({
  id: "c.9", title: "Переход enable с паролем",
  does: `Стрелка «${config.modes[0].title}» → «${config.modes[1].title}» командой «enable». Реакция «Спросить в консоли»: «${config.password.ask}», скрытый ввод; ответ «${config.password.value}» переводит в режим, иначе «${config.password.wrong}».`,
  say: ["«Привилегированный режим закрыт паролем. Ввод скрыт, а в протоколе останется только, верным был ответ или нет»."],
  run: async () => {
    const p = page();
    await link(0, 1, "enable");
    // The ask goes first; the plain mode change the arrow was born with moves inside its right answer.
    await addReaction("Спросить в консоли");
    await fill("Текст запроса", config.password.ask, POP);
    await p.click({ sel: "label", text: "/^Скрытый ввод/", within: POP });
    await p.click({ role: "button", text: "Добавить условие", within: POP });
    await p.beat(300);
    await choose({ sel: "button", text: "Что проверяем", within: POP }, "/^Совпадает с правилом/");
    await ruleValue(config.password.value, POP);
    await addReaction("Сменить режим", { within: POP, nth: 0 });
    await closePopover();
    await addPrint(config.password.wrong, { within: POP, nth: 1 });
    await snap("3-password", { clip: { sel: ".ou-popover" } });
    await closePopover();
    await p.click({ label: "Убрать реакцию", within: PANEL, nth: 0 });
    await p.beat(400);
  },
});

step({
  id: "c.10", title: "Переходы",
  does: config.transitions.map((t) => `«${t.command}»: «${config.modes[t.from].title}» → «${config.modes[t.to].title}»`).join("; ") + ". Тянуть от точки на краю выделенного режима к другому режиму.",
  say: ["«Остальные переходы рисуются так же: тянем стрелку от режима к режиму и подписываем её командой. Команду вне её режима система не поймёт — как настоящая»."],
  run: async () => {
    for (const t of config.transitions) {
      await link(t.from, t.to, t.command);
      if (t.print) await addPrint(t.print);
    }
    await snap("3-graph");
  },
});

step({
  id: "c.11", title: "Команды на месте в «Интерфейс»",
  does: `В режиме «${config.modes[3].title}»: «ip address» (адрес и маска пишутся в атрибуты сами); «no shutdown» вписывает «Включён» = да и печатает сообщение о поднятом канале.`,
  say: ["«Команда на месте работает, не меняя режима. Сообщение подставляет значение атрибута: имя интерфейса, который участник выбрал»."],
  run: async () => {
    const p = page();
    await onSpot(3, "ip address");
    await onSpot(3, "no shutdown");
    await addReaction("Вписать значение");
    await choose({ sel: "button", text: config.attributes[0].title, within: POP }, "Включён");
    await p.click({ role: "button", text: "да", within: POP });
    await closePopover();
    await addPrint(config.linkUp);
    await snap("3-onspot", { mark: [{ sel: PANEL }] });
  },
});

step({
  id: "c.12", title: "write memory: конец работы",
  does: `В режиме «${config.modes[1].title}» команда на месте «write memory»: печатает «Building configuration... [OK]» и завершает прогон — дальше решают проверки цели.`,
  say: ["«Сохранение конфигурации — конец работы. Здесь прогон завершается, и цель проверяет, что получилось»."],
  run: async () => {
    await onSpot(1, "write memory");
    await addPrint(config.saved);
    await addReaction("Завершить прогон");
    await closePopover();
  },
});

step({
  id: "c.13", title: "Цель",
  does: `«Цель» › «+» на каждую проверку: ${config.checks.map((c) => `«${c.title}»`).join(", ")}.`,
  say: ["«Цель проверяет результат: какой интерфейс, какой адрес, включён ли он. Неважно, каким путём участник к этому пришёл»."],
  run: async () => {
    const p = page();
    for (const c of config.checks) {
      await treeAdd("kind=goal");
      await fill("Название проверки", c.title);
      // A new check starts on the first attribute.
      if (c.field !== config.attributes[0].title) await choose({ sel: "button", text: config.attributes[0].title, within: PANEL }, c.field);
      if (c.value === true) await p.click({ role: "button", text: "да", within: PANEL });
      else await ruleValue(c.value, PANEL);
    }
    await snap("3-goal");
  },
});

step({
  id: "c.14", title: "Тестовый прогон",
  does: `«Тестовый прогон» и набрать в консоли: ${config.session.map(words).join(", ")}.`,
  say: ["«Опечатка и неверный пароль попадут в протокол: в аналитике будет видно, где участник ошибался»."],
  run: async () => {
    const p = page();
    await clickUntil({ role: "button", label: "Тестовый прогон", disabled: false }, { sel: ".tb-simed-run__player" });
    await p.beat(1000);
    await guideWide(true);
    const f = await consoleField();
    await p.clickAt(f.x, f.y);
    const cues = {
      enabel: "«Сначала опечатка: такой команды система не знает и ответит, как настоящий маршрутизатор».",
      cisko: "«Теперь неверный пароль: доступ не дан, а в протоколе останется только, что ответ был неверным».",
      cisco: "«Верный пароль — участник в привилегированном режиме».",
      "configure terminal": "«Дальше правильная настройка: режим конфигурации, интерфейс, адрес и включение».",
      "write memory": "«Сохраняем конфигурацию — и прогон завершается»."
    };
    for (const line of config.session) {
      if (cues[line]) await speak(cues[line]);
      await p.type(line);
      await p.beat(300);
      await p.press("Enter");
      await p.beat(900);
      if (line === "no shutdown") await snap("3-run-middle");
    }
    await p.find({ text: "Прогон завершён" }, 10000);
    await snap("3-run");
    await speak("«Цель достигнута. В протоколе — каждая команда, опечатка и неверный пароль отдельными строками».");
  },
});

step({
  id: "c.15", title: "К редактированию",
  does: "Закрыть прогон: «К редактированию».",
  say: ["«Возвращаемся в редактор: сценарий проверен прогоном, осталось опубликовать»."],
  run: async () => { await page().click({ role: "button", text: "К редактированию" }); await guideWide(false); },
});

publishStep();

await run({
  title: "Автопилот: консоль сетевого инженера",
  profile: path.join(here, ".profile"),
  shots: path.join(here, ".shots"),
  finale: "Сценарий с консолью собран, проверен прогоном и опубликован: тест может выдавать его участникам.",
});
