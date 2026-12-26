/**
 * @module demo/guide-kit
 * @description Builds the training kit of the scenario author guide, `docs/dist/sim-scenario-kit.zip`: for every
 * lesson the screenshots to work with, the base archive where the lesson starts from one, and the finished scenario to
 * compare with. The screenshots and the bases lie in `screens/`; the finished scenarios are downloaded from an
 * instance where the four demos have been run with `--topic <name>`, so they are what the application itself exports.
 *
 * SKILLUM_EMAIL=… SKILLUM_PASSWORD=… node guide-kit.mjs --url http://localhost:8093 --topic "Учебные сценарии"
 *   --recording <file.skrec>
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zip } from "./lib/zip.mjs";
import sim from "./demo.config.mjs";
import gui from "./gui.config.mjs";
import con from "./console.config.mjs";
import scroll from "./scroll.config.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "..", "..", "docs", "dist", "sim-scenario-kit.zip");
/** Value of a command-line option. */
const opt = (name) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const base = opt("url");
const topicName = opt("topic");
const recording = opt("recording");
if (!base || !topicName || !recording) { console.error("Нужны --url, --topic и --recording"); process.exit(1); }

const login = await fetch(`${base}/api/auth/login`, {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email: process.env.SKILLUM_EMAIL, password: process.env.SKILLUM_PASSWORD }),
});
if (!login.ok) { console.error(`Вход: HTTP ${login.status}`); process.exit(1); }
const cookie = login.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const get = async (url) => {
  const r = await fetch(base + url, { headers: { cookie } });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
};
const topic = (await (await get("/api/topics")).json()).find((t) => t.name === topicName);
const all = await (await get("/api/questions")).json();
const questions = (all.items ?? all).filter((q) => q.topicId === topic?.id);

/** The finished scenario of a lesson, by the task text of its question. */
async function finished(prompt) {
  const own = questions.filter((q) => q.prompt === prompt);
  if (own.length !== 1) throw new Error(`«${prompt}»: вопросов в теме ${own.length}, нужен один`);
  return Buffer.from(await (await get(`/api/questions/${own[0].id}/scenario-draft/archive`)).arrayBuffer());
}
const file = (name, from) => ({ name, data: readFileSync(from) });

const README = `УЧЕБНЫЙ КОМПЛЕКТ К РУКОВОДСТВУ «КАК СОЗДАТЬ СЦЕНАРИЙ В ИНФОРМАЦИОННОЙ СИСТЕМЕ»

Урок 1. Регистрация письма        - скриншоты и готовый сценарий
Урок 2. Заявка на командировку    - заготовка и готовый сценарий
Урок 3. Консоль маршрутизатора    - скриншот и готовый сценарий
Урок 4. Справочник с прокруткой   - заготовка, кадры списка и готовый сценарий
Урок 5. Запись прохода            - файл записи .skrec

«Заготовка» (.scenario.zip) - архив, с которого урок начинается.
«Готово» (.scenario.zip) - то, что должно получиться. Загрузите его в отдельный вопрос и сравните со своим.
Архивы .scenario.zip распаковывать не нужно: платформа читает их целиком.
Все экраны учебные, реальных данных на них нет.
`.replace(/\n/g, "\r\n");

const files = [
  { name: "ПРОЧТИ.txt", data: Buffer.from("\ufeff" + README, "utf8") },
  ...sim.screenshots.map((f) => file(`Урок 1. Регистрация письма/скриншоты/${path.basename(f)}`, f)),
  { name: "Урок 1. Регистрация письма/Готово.scenario.zip", data: await finished(sim.prompt) },
  file("Урок 2. Заявка на командировку/Заготовка.scenario.zip", gui.archive),
  { name: "Урок 2. Заявка на командировку/Готово.scenario.zip", data: await finished(gui.prompt) },
  file("Урок 3. Консоль маршрутизатора/01-терминал.png", con.screenshot),
  { name: "Урок 3. Консоль маршрутизатора/Готово.scenario.zip", data: await finished(con.prompt) },
  file("Урок 4. Справочник с прокруткой/Заготовка.scenario.zip", scroll.archive),
  ...readdirSync(path.join(here, "screens", "scroll", "frames")).filter((f) => f.endsWith(".png")).sort()
    .map((f) => file(`Урок 4. Справочник с прокруткой/кадры/${f}`, path.join(here, "screens", "scroll", "frames", f))),
  { name: "Урок 4. Справочник с прокруткой/Готово.scenario.zip", data: await finished(scroll.prompt) },
  file("Урок 5. Запись прохода/Регистрация письма.skrec", recording),
];
const packed = zip(files);
writeFileSync(OUT, packed);
console.log(`${path.relative(process.cwd(), OUT)}: файлов ${files.length}, ${(packed.length / 1048576).toFixed(1)} МБ`);
