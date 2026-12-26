/**
 * @module demo/guide-import-autopilot
 * @description The illustrations of importing a recorded pass, for the scenario author guide. The recording is put
 * together from the four screens of the registration demo: the frames and the three clicks a recorder would write
 * (`docs/specs/sim-scenario/recorder.md`). The script drops it on the start screen of a new scenario, shows the
 * import window, imports, shows the draft and its test run, and deletes the question it has made.
 *
 * node guide-import-autopilot.mjs --url http://localhost:8093 --topic "Учебные сценарии" --guide <folder> --pace 0
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zip } from "./lib/zip.mjs";
import { GUIDE, page, questionSteps, run, snap, step } from "./lib/runner.mjs";
import config from "./demo.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
if (!GUIDE) { console.error("Нужен --guide <папка>: скрипт только снимает иллюстрации"); process.exit(1); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TITLES = ["Главная", "Входящие", "Новый документ", "Документ зарегистрирован"].map((t) => `Документооборот · ${t}`);

/**
 * Writes the recording: a frame per screenshot, a click in the middle of each zone.
 *
 * @returns {string} Its path.
 */
function recording() {
  const [w, h] = config.sceneSize;
  const frames = config.screenshots.map((_, i) => ({
    id: i + 1, file: `frames/000${i + 1}.png`, t: i * 2000, trigger: i ? "settle" : "start", size: { w, h },
    windows: [], overflow: false, obscured: [], title: TITLES[i],
  }));
  const events = config.scenes.map((s, i) => ({
    t: i * 2000 + 1200, type: "click", button: "left", double: false,
    x: Math.round(s.zone.frame[0] + s.zone.frame[2] / 2), y: Math.round(s.zone.frame[1] + s.zone.frame[3] / 2), inside: true, frame: i + 1,
  }));
  const doc = {
    format: "skillum.sim-recording", version: 1, recorder: "1.0.0", createdAt: "2026-12-26T12:00:00+03:00", name: "Регистрация письма",
    platform: { os: "Windows 11", session: "win32", python: "3.12.0" },
    capture: { target: "window", title: TITLES[0], dpr: 1, mode: "full", text: false },
    signals: ["settle", "click", "key", "hotkey"], frames, events,
  };
  const file = path.join(GUIDE, "Регистрация письма.skrec");
  writeFileSync(file, zip([
    { name: "recording.json", data: Buffer.from(JSON.stringify(doc)) },
    ...config.screenshots.map((f, i) => ({ name: `frames/000${i + 1}.png`, data: readFileSync(f) })),
  ]));
  return file;
}

questionSteps({ topic: config.topic, prompt: "Зарегистрируйте входящее письмо (по записи)" });

step({
  id: "i.1", title: "Окно импорта", does: "Бросить запись на стартовый экран редактора.",
  run: async () => {
    const p = page();
    const box = await p.find({ text: "Перетащите скриншоты системы" });
    await snap("8-start");
    await p.dropFiles(box.cx, box.cy + 40, [recording()]);
    await p.find({ role: "button", text: "Импортировать" }, 30000);
    await wait(1500);
    await snap("8-import");
  },
});

step({
  id: "i.2", title: "Черновик", does: "«Импортировать»: сцены, зоны, цель и маршрут собраны.",
  run: async () => {
    const p = page();
    await p.click({ role: "button", text: "Импортировать" });
    await wait(4000);
    await snap("8-draft");
  },
});

step({
  id: "i.3", title: "Убрать за собой", does: "Удалить вопрос, созданный для снимков.",
  run: async () => {
    const status = await page().eval(async () => {
      const id = location.pathname.split("/")[3];
      return (await fetch(`/api/questions/${id}`, { method: "DELETE", credentials: "include" })).status;
    });
    if (status >= 300) throw new Error(`удаление: HTTP ${status}`);
  },
});

await run({ title: "Иллюстрации: импорт записи", profile: path.join(here, ".profile"), shots: path.join(here, ".shots"), finale: "" });
