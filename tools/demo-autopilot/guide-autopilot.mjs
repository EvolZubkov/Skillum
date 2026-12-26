/**
 * @module demo/guide-autopilot
 * @description The illustrations of the scenario author guide that no demo makes on its way: the editor window part by
 * part, the menus, the map, the gallery, the panel «Проверки», the window of the keys. It works in the question
 * «Зарегистрируйте входящее письмо» the first demo has built and publishes nothing: what it draws stays unsaved.
 *
 * Run after `sim-autopilot.mjs` with the same `--guide <folder>` and `--topic <name>`:
 * node guide-autopilot.mjs --url http://localhost:8093 --topic "Учебные сценарии" --guide <folder> --pace 0
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BASE, ctx, GUIDE, opt, page, run, snap, step } from "./lib/runner.mjs";
import config from "./demo.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
if (!GUIDE) { console.error("Нужен --guide <папка>: скрипт только снимает иллюстрации"); process.exit(1); }


step({
  id: "o.0", title: "Открыть сценарий",
  does: "Открыть редактор готового вопроса.",
  run: async () => {
    const id = await ctx.main.eval(async (topic, prompt) => {
      const get = (u) => fetch(u, { credentials: "include" }).then((r) => r.json());
      const t = (await get("/api/topics")).find((x) => x.name === topic);
      const q = await get("/api/questions");
      return (q.items ?? q).filter((x) => x.topicId === t?.id && x.prompt === prompt).pop()?.id;
    }, opt("topic", config.topic), config.prompt);
    if (!id) throw new Error("в теме нет вопроса: сначала sim-autopilot.mjs");
    await ctx.main.goto(`${BASE}/author/questions/${id}/scenario`);
    await ctx.main.find({ role: "button", text: "Файл" }, 30000);
    await new Promise((r) => setTimeout(r, 1200));
    // The copy an earlier run of this script left unsaved.
    await ctx.main.click({ role: "button", text: "Удалить" }, { timeout: 1500 }).catch(() => {});
  },
});

step({
  id: "o.1", title: "Окно редактора",
  does: "Части окна.",
  run: async () => {
    const c = await page().find({ sel: ".tb-simed-canvas" });
    await page().clickAt(c.x + 100 * (c.w / 1920), c.y + 207 * (c.w / 1920));
    await new Promise((r) => setTimeout(r, 500));
    await snap("0-window", { mark: [
      { sel: ".tb-simed-menubar" }, { sel: ".tb-simed-toolbar" }, { sel: ".tb-simed-left" },
      { sel: ".tb-simed-center" }, { sel: ".tb-simed-right" }, { sel: ".tb-simed-statusbar" },
    ] });
    const labels = await page().eval(() => [...document.querySelectorAll(".tb-simed-toolbar button")].map((b) => b.getAttribute("aria-label") ?? b.innerText));
    console.log(labels.join(" | "));
  },
});

for (const [name, title] of [["file", "Файл"], ["view", "Вид"], ["insert", "Вставка"], ["scenario", "Сценарий"]]) {
  step({
    id: "o.2", title: `Меню «${title}»`, does: "Раскрыть меню и снять.",
    run: async () => {
      await page().click({ role: "button", text: title, within: ".tb-simed-menubar" });
      await page().find({ sel: "[role=menu]" });
      await snap(`0-menu-${name}`, { clip: { sel: "[role=menu]" }, pad: 10 });
      await page().press("Escape");
    },
  });
}

step({
  id: "o.3", title: "Карта и галерея", does: "Alt+2, Alt+3, Alt+1.",
  run: async () => {
    const p = page();
    await p.click({ sel: ".ou-tree__row[data-key='kind=scenario'] .ou-tree__label" });
    await p.click({ role: "button", label: "/^Карта/", within: ".tb-simed-toolbar" });
    await new Promise((r) => setTimeout(r, 800));
    // The map opens on the scene that was on the canvas: one level up are all the scenes.
    await p.click({ role: "button", text: "Карта", within: ".tb-simed-center" }, { timeout: 3000 }).catch(() => p.press("Escape"));
    await new Promise((r) => setTimeout(r, 800));
    await snap("0-map");
    await p.click({ role: "button", label: "/^Галерея/", within: ".tb-simed-toolbar" });
    await new Promise((r) => setTimeout(r, 800));
    await snap("0-gallery");
    await p.click({ role: "button", label: "/^Сцена/", within: ".tb-simed-toolbar" });
  },
});

step({
  id: "o.4", title: "Проверки", does: "Удалить зону, по которой идёт путь: финал становится недостижим.",
  run: async () => {
    const p = page();
    await p.click({ sel: ".ou-tree__label", text: "02-входящие", within: ".tb-simed-left" });
    await new Promise((r) => setTimeout(r, 500));
    const c = await p.find({ sel: ".tb-simed-canvas" });
    const k = c.w / 1920;
    await p.clickAt(c.x + 420 * k, c.y + 225 * k);
    await new Promise((r) => setTimeout(r, 300));
    await p.press("Delete");
    await new Promise((r) => setTimeout(r, 1500));
    await p.click({ role: "button", label: "/^Проверки/", within: ".tb-simed-toolbar" });
    await p.find({ sel: ".tb-simed-problems" });
    await snap("0-checks", { mark: [{ role: "button", label: "/^Проверки/", within: ".tb-simed-toolbar" }, { sel: ".tb-simed-problems" }] });
  },
});

step({
  id: "o.5", title: "Сочетания клавиш", does: "Справка › Сочетания клавиш.",
  run: async () => {
    const p = page();
    await p.click({ role: "button", text: "Справка", within: ".tb-simed-menubar" });
    await p.click({ role: "menuitem", text: "/^Сочетания клавиш/" });
    await p.find({ role: "dialog" });
    await snap("0-keys", { clip: { role: "dialog" }, pad: 0 });
  },
});

await run({
  title: "Иллюстрации: окно редактора",
  profile: path.join(here, ".profile"),
  shots: path.join(here, ".shots"),
  finale: "",
});
