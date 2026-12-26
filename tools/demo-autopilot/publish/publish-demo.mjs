/**
 * @module tools/demo-autopilot/publish/publish-demo
 * @description Demo-day publishing CLI: puts the «Регистрация входящего письма» scenario on an instance in
 * three tests, through the application's API only, the way an author would.
 *
 * What it builds (each piece is looked up first and reused when it is already there, so a second run
 * changes nothing):
 * 1. topic «Demo day: симуляторы» with one «Сценарий» question loaded from `demo-day.scenario.zip`;
 * 2. topic «Demo day: делопроизводство» with five ordinary questions on registering incoming mail;
 * 3. three published tests:
 *    - «Demo day: симулятор» — a «Сценарий» test, the whole test is the scenario;
 *    - «Demo day: тест со сценарием» — a standard test, the scenario is one question among the others;
 *    - «Demo day: маршрутизатор» — a standard test with a router page: the topic and the scenario are
 *      two items of the hub.
 *
 * Without `--write` it only reads and prints the plan; with `--write` it creates what is missing and
 * publishes. Nothing is ever deleted or overwritten: an existing test is left as it is, even unpublished.
 * `--assign-self` also assigns each of the three tests to the signed-in author (once), so that they can take
 * them as a participant; the application sends its usual assignment e-mail for it.
 *
 * Usage:
 * `node tools/demo-autopilot/publish/publish-demo.mjs --server <origin> [--tag <text>] [--prefix <text>] [--assign-self] [--write]`, the login in `SKILLUM_EMAIL` and the
 * password in `SKILLUM_PASSWORD` (never on the command line, never in a file).
 * `--tag` appends a text to every topic and test name — for a trial run beside the real set; `--prefix` replaces
 * «Demo day» at the head of the names (the illustrations of the author guide use «Учебный пример»).
 *
 * Exit code 1 on any refusal; the step that refused is named.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARCHIVE = path.join(HERE, "demo-day.scenario.zip");

const args = process.argv.slice(2);
/**
 * Value of a command-line option.
 * @param {string} name Option name with its dashes.
 * @returns {string | undefined} The value after it, if the option is present.
 */
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

const server = (opt("--server") ?? "").replace(/\/+$/, "");
const tag = opt("--tag") ? ` ${opt("--tag")}` : "";
const prefix = opt("--prefix") ?? "Demo day";
const write = args.includes("--write");
const assignSelf = args.includes("--assign-self");

/** Names and content of the set; `tag` keeps a trial set apart from the real one. */
const SIM_TOPIC = `${prefix}: симуляторы${tag}`;
const DOC_TOPIC = `${prefix}: делопроизводство${tag}`;
const SIM_PROMPT = "Зарегистрируйте входящее письмо";
const SIM_ITEM_TITLE = "Регистрация входящего письма";
const TEST_SCENARIO = `${prefix}: симулятор${tag}`;
const TEST_MIXED = `${prefix}: тест со сценарием${tag}`;
const TEST_ROUTER = `${prefix}: маршрутизатор${tag}`;

/**
 * The five ordinary questions of the «делопроизводство» topic. `data` / `correct` follow the stored
 * shapes of their types: `single` — `options` + `correctIndex`, `multiple` — `options` + `correctIndices`,
 * `matching` — `left`/`right` + `pairs`.
 * @type {Array<{type: string, prompt: string, data: object, correct: object}>}
 */
const DOC_QUESTIONS = [
  {
    type: "single",
    prompt: "Что делают с входящим письмом в первую очередь?",
    data: { options: ["Регистрируют в системе документооборота", "Передают исполнителю без регистрации", "Сразу подшивают в дело", "Возвращают отправителю"] },
    correct: { correctIndex: 0 },
  },
  {
    type: "multiple",
    prompt: "Какие сведения вносят в регистрационную карточку входящего документа?",
    data: { options: ["Отправителя (корреспондента)", "Номер и дату документа у отправителя", "Краткое содержание", "Регистрационный номер и дату поступления", "Мнение регистратора о документе"] },
    correct: { correctIndices: [0, 1, 2, 3] },
  },
  {
    type: "single",
    prompt: "Когда регистрируют входящий документ?",
    data: { options: ["В день поступления", "В течение месяца", "После исполнения", "Когда об этом попросит исполнитель"] },
    correct: { correctIndex: 0 },
  },
  {
    type: "matching",
    prompt: "Сопоставьте действие с документом и его результат",
    data: {
      left: ["Регистрация", "Направление на рассмотрение", "Резолюция", "Списание в дело"],
      right: ["Документ получает номер", "Документ уходит руководителю", "Назначены исполнитель и срок", "Работа с документом закончена"],
    },
    correct: { pairs: [0, 1, 2, 3].map((i) => ({ left: i, right: i })) },
  },
  {
    type: "single",
    prompt: "Что из перечисленного обычно НЕ регистрируют как входящий документ?",
    data: { options: ["Рекламную рассылку", "Письмо партнёра", "Запрос надзорного органа", "Жалобу клиента"] },
    correct: { correctIndex: 0 },
  },
];

let cookie = "";
/** Id of the signed-in author, for `--assign-self`. */
let selfId = "";

/**
 * One API call with the session. A non-2xx answer stops the script with the step's name.
 * @param {string} step What the call does, for the error message.
 * @param {string} method HTTP method.
 * @param {string} url Path on the server.
 * @param {unknown} [body] JSON body or a FormData.
 * @returns {Promise<any>} The parsed answer.
 */
async function call(step, method, url, body) {
  const init = { method, headers: { Cookie: cookie } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${server}${url}`, init);
  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  if (!res.ok) fail(`${step}: ${res.status} ${JSON.stringify(json)}`);
  return json;
}

/**
 * Stop the script.
 * @param {string} message What refused.
 * @returns {never}
 */
function fail(message) {
  console.error(`ОТКАЗ. ${message}`);
  process.exit(1);
}

/**
 * Sign in with the credentials from the environment; keeps the session cookie.
 * @returns {Promise<void>}
 */
async function login() {
  const email = process.env.SKILLUM_EMAIL;
  const password = process.env.SKILLUM_PASSWORD;
  if (!email || !password) fail("Логин и пароль — в переменных окружения SKILLUM_EMAIL и SKILLUM_PASSWORD");
  const res = await fetch(`${server}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) fail(`Вход: ${res.status}`);
  cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const me = await call("Кто я", "GET", "/api/auth/me");
  const user = me.user ?? me;
  selfId = user.id;
  console.log(`Сервер ${server}, вход: ${user.name ?? user.email}, роли ${JSON.stringify(user.roles)}`);
}

/**
 * Find a topic by its exact name, or create it (with `--write`).
 * @param {any[]} topics Topics visible to the author.
 * @param {string} name Topic name.
 * @param {string} description Topic description for a new topic.
 * @returns {Promise<string | null>} Topic id; `null` in a dry run when it would be created.
 */
async function ensureTopic(topics, name, description) {
  const found = topics.find((t) => t.name === name);
  if (found) {
    console.log(`  тема «${name}» есть: ${found.id}`);
    return found.id;
  }
  if (!write) {
    console.log(`  тема «${name}» — будет создана`);
    return null;
  }
  const created = await call(`Тема «${name}»`, "POST", "/api/topics", { name, description });
  console.log(`  тема «${name}» создана: ${created.id}`);
  return created.id;
}

/**
 * The «Сценарий» question of the sim topic: an existing one with the demo prompt is reused as it is;
 * otherwise the archive is read (its images go to the media library) and a question is created from it.
 * @param {string | null} topicId Sim topic id.
 * @param {any[]} questions Questions visible to the author.
 * @returns {Promise<string | null>} Question id; `null` in a dry run when it would be created.
 */
async function ensureSimQuestion(topicId, questions) {
  const found = topicId && questions.find((q) => q.topicId === topicId && q.type === "simulation" && q.prompt === SIM_PROMPT);
  if (found) {
    console.log(`  вопрос-сценарий есть: ${found.id} («${found.dataJson?.scenario?.meta?.title}»)`);
    return found.id;
  }
  const bytes = fs.readFileSync(ARCHIVE);
  if (!write) {
    console.log(`  вопрос-сценарий — будет создан из ${path.basename(ARCHIVE)} (${bytes.length} байт)`);
    return null;
  }
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/zip" }), path.basename(ARCHIVE));
  const read = await call("Чтение архива", "POST", "/api/questions/scenario-archive", form);
  for (const w of read.warnings ?? []) console.log(`    предупреждение архива: ${w}`);
  if (read.ok !== true || !read.dataJson) fail(`Чтение архива: ${JSON.stringify(read.errors)}`);
  console.log(`  архив прочитан: изображений ${read.mediaCreated} новых, ${read.mediaReused} уже были`);
  const created = await call("Вопрос-сценарий", "POST", "/api/questions", {
    topicId,
    type: "simulation",
    prompt: SIM_PROMPT,
    dataJson: read.dataJson,
    correctJson: {},
    difficulty: null,
  });
  console.log(`  вопрос-сценарий создан: ${created.id}`);
  return created.id;
}

/**
 * The five ordinary questions of the doc topic; each is matched by its prompt, missing ones are created.
 * @param {string | null} topicId Doc topic id.
 * @param {any[]} questions Questions visible to the author.
 * @returns {Promise<void>}
 */
async function ensureDocQuestions(topicId, questions) {
  for (const q of DOC_QUESTIONS) {
    const found = topicId && questions.find((x) => x.topicId === topicId && x.prompt === q.prompt);
    if (found) {
      console.log(`  вопрос есть: «${q.prompt}»`);
      continue;
    }
    if (!write) {
      console.log(`  вопрос (${q.type}) — будет создан: «${q.prompt}»`);
      continue;
    }
    const created = await call(`Вопрос «${q.prompt}»`, "POST", "/api/questions", {
      topicId,
      type: q.type,
      prompt: q.prompt,
      dataJson: q.data,
      correctJson: q.correct,
      shuffleAnswers: true,
    });
    console.log(`  вопрос создан: «${q.prompt}» ${created.id}`);
  }
}

/**
 * Create a test (unless one with the title exists) and publish it.
 * @param {any[]} tests Tests visible to the author.
 * @param {string} title Test title.
 * @param {() => object} body Builds the create body; called only when writing, when the ids exist.
 * @returns {Promise<void>}
 */
async function ensureTest(tests, title, body) {
  const found = tests.find((t) => t.title === title);
  if (found) {
    console.log(`  тест «${title}» есть: ${found.id}, статус ${found.status} — не трогаю`);
    await ensureSelfAssignment(found.id);
    return;
  }
  if (!write) {
    console.log(`  тест «${title}» — будет создан и опубликован${assignSelf ? ", назначен вам" : ""}`);
    return;
  }
  const created = await call(`Тест «${title}»`, "POST", "/api/tests", { title, status: "draft", ...body() });
  const published = await call(`Публикация «${title}»`, "PATCH", `/api/tests/${created.id}/status`, {
    status: "published",
    expectedVersion: created.version,
  });
  console.log(`  тест «${title}» создан и опубликован: ${created.id}, версия ${published.version ?? "?"}`);
  await ensureSelfAssignment(created.id);
}

/**
 * With `--assign-self`: assign the test to the signed-in author unless they already have a personal assignment.
 * @param {string} testId Test id.
 * @returns {Promise<void>}
 */
async function ensureSelfAssignment(testId) {
  if (!assignSelf) return;
  const list = await call("Назначения теста", "GET", `/api/tests/${testId}/assignments`);
  const items = Array.isArray(list) ? list : (list.items ?? list.assignments ?? []);
  if (items.some((a) => a.userId === selfId)) {
    console.log("    назначен вам уже");
    return;
  }
  if (!write) {
    console.log("    будет назначен вам");
    return;
  }
  await call("Назначение теста", "POST", `/api/tests/${testId}/assignments`, { userId: selfId });
  console.log("    назначен вам");
}

/**
 * Read what is there, then build what is missing.
 * @returns {Promise<void>}
 */
async function main() {
  if (!server) fail("Нет --server. Usage: node publish-demo.mjs --server <origin> [--tag <text>] [--prefix <text>] [--assign-self] [--write]");
  if (!fs.existsSync(ARCHIVE)) fail(`Нет архива ${ARCHIVE}`);
  await login();
  console.log(write ? "Режим: ЗАПИСЬ" : "Режим: пробный проход, ничего не пишется");

  const topics = await call("Темы", "GET", "/api/topics");
  const questions = await call("Вопросы", "GET", "/api/questions");
  const tests = await call("Тесты", "GET", "/api/tests");

  console.log("Сценарий:");
  const simTopic = await ensureTopic(topics, SIM_TOPIC, "Сценарии для показа на Demo day");
  const simQuestion = await ensureSimQuestion(simTopic, questions);

  console.log("Обычные вопросы:");
  const docTopic = await ensureTopic(topics, DOC_TOPIC, "Регистрация входящих документов");
  await ensureDocQuestions(docTopic, questions);

  /** The scenario item: the fixed demo scenario of the sim topic. */
  const scenarioItem = () => ({ topicId: simTopic, questionId: simQuestion, title: SIM_ITEM_TITLE, required: true });

  console.log("Тесты:");
  await ensureTest(tests, TEST_SCENARIO, () => ({
    mode: "scenario",
    scenarios: [scenarioItem()],
  }));
  await ensureTest(tests, TEST_MIXED, () => ({
    mode: "standard",
    sections: [
      { topicId: docTopic, drawCount: DOC_QUESTIONS.length, drawAll: true },
      { topicId: simTopic, drawCount: 1 },
    ],
  }));
  await ensureTest(tests, TEST_ROUTER, () => ({
    mode: "standard",
    flowPolicyJson: { mode: "router_by_topics", router: { completionPolicy: "all_required_completed" } },
    sections: [{ topicId: docTopic, drawCount: DOC_QUESTIONS.length, drawAll: true, required: true }],
    scenarios: [scenarioItem()],
  }));

  console.log(write ? "Готово." : "Пробный проход окончен: ничего не записано. Для записи — --write");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
