/**
 * @module scripts/dev/demo-analytics/demo-day-export
 * @description Demo-day analytics: a synthetic LMS report export (PRD-54 format) for the demo test
 * «Demo day: тест со сценарием» (`tools/demo-autopilot/publish/publish-demo.mjs` puts it on an instance), and its
 * upload through the application's own import.
 *
 * The test's content is read through the API — sections, questions, keys and the scenario — so the file
 * carries the instance's own question ids. Answers of ordinary questions follow a logistic model (ability of
 * the participant against difficulty and discrimination of the question), with two cases laid on purpose for
 * the «Качество заданий» tab: a question that is too easy and a dead distractor; those roles are tied to the
 * five demo questions. Scenario runs are PLAYED by the real engine through `./sim-runs.ts`, which works for any
 * scenario walked by the pointer, keys and fields, and travel as the package writes them.
 *
 * Deterministic: a fixed seed gives the same file, and so the same numbers on the screen, on every run.
 *
 * Without `--write` the file is generated and the import is only checked (`dryRun=true`): nothing is written
 * to the instance. With `--write` the same check runs first, then the script asks for «да» on the terminal and
 * only then imports the file as one batch, which «Аналитика › Загрузки» rolls back in one action, together with
 * the external accounts the import created for the participants.
 *
 * Usage:
 * `npx tsx scripts/dev/demo-analytics/demo-day-export.ts --server <origin> [--test <title>] [--people 120]
 *   [--seed 20261223] [--text <field>=<value>]... [--write]`, the login in `SKILLUM_EMAIL` and the password in `SKILLUM_PASSWORD`. Every run
 * signs in once, and the server throttles sign-ins per address in a 15-minute window; `--offline` tunes the
 * numbers on the content saved by the last run (`out/demo-day/test-content.json`) without signing in.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ExcelJS from "exceljs";
import { encodeLearnerResponse, RESPONSE_FORMAT_INTERACTION_ID, RESPONSE_FORMAT_VERSION } from "../../../shared/lms-export/response-codec";
import { ATTEMPT_INTERACTION_ID, DURATION_INTERACTION_ID } from "../../../shared/lms-export/meta";
import { createInterface } from "node:readline/promises";
import { SIM_PROTOCOL_PREFIX } from "../../../shared/sim/protocol-codec";
import type { ScenarioInput } from "../../../shared/sim/upgrade";
import { planScenario, playRun, simCells, type ScenarioPlan } from "./sim-runs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/**
 * Value of a command-line option.
 * @param name Option name without dashes.
 * @param fallback Value when the option is absent.
 * @returns The option's value.
 */
function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const SERVER = arg("server", "").replace(/\/+$/, "");
const TEST_TITLE = arg("test", "Demo day: тест со сценарием");
const PEOPLE = Number(arg("people", "120"));
const WRITE = process.argv.includes("--write");
/** Generate from the test content saved by the last run, without signing in and without the import check. */
const OFFLINE = process.argv.includes("--offline");
/**
 * Values of typed text fields the scenario does not spell out (a regular expression checks them): every
 * `--text <field>=<value>` adds one.
 */
const TEXTS = new Map<string, string>();
process.argv.forEach((a, i) => {
  const pair = a === "--text" ? process.argv[i + 1] ?? "" : "";
  const at = pair.indexOf("=");
  if (at > 0) TEXTS.set(pair.slice(0, at), pair.slice(at + 1));
});
/** Seed of the generator: the same seed gives the same file. */
const SEED = Number(arg("seed", "20261223"));
const OUT_DIR = path.join(ROOT, "out", "demo-day");

// ─── Randomness ──────────────────────────────────────────────────────────────

/**
 * mulberry32: a small deterministic generator.
 * @param seed Seed.
 * @returns A generator of numbers in [0, 1).
 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = rng(SEED);
const chance = (p: number): boolean => rand() < p;
const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)];
const logistic = (x: number): number => 1 / (1 + Math.exp(-x));

/** Standard normal by Box-Muller. */
function normal(): number {
  const u = Math.max(rand(), 1e-9);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/**
 * Index drawn by weights.
 * @param weights Non-negative weights.
 * @returns The chosen index.
 */
function weighted(weights: readonly number[]): number {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < weights.length; i += 1) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}

/**
 * Answer time: a log-normal spread around a median.
 * @param median Median in seconds.
 * @returns Whole seconds, at least one.
 */
function seconds(median: number): number {
  return Math.max(1, Math.round(median * Math.exp(0.35 * normal())));
}

// ─── Participants ────────────────────────────────────────────────────────────

const SURNAMES = ["Иванов", "Петров", "Смирнов", "Кузнецов", "Попов", "Соколов", "Лебедев", "Козлов", "Новиков", "Морозов", "Волков", "Зайцев", "Павлов", "Семёнов", "Голубев", "Виноградов", "Богданов", "Воробьёв", "Фёдоров", "Михайлов", "Беляев", "Тарасов", "Белов", "Комаров", "Орлов", "Киселёв", "Макаров", "Андреев", "Ковалёв", "Ильин"];
const MALE = ["Александр", "Дмитрий", "Максим", "Сергей", "Андрей", "Алексей", "Артём", "Илья", "Кирилл", "Михаил", "Никита", "Роман", "Егор", "Павел", "Олег"];
const FEMALE = ["Анна", "Мария", "Елена", "Ольга", "Наталья", "Татьяна", "Ирина", "Екатерина", "Светлана", "Юлия", "Дарья", "Полина", "Ксения", "Алина", "Вера"];
const PATRONYMIC_ROOTS = ["Александров", "Дмитриев", "Сергеев", "Андреев", "Алексеев", "Михайлов", "Николаев", "Петров", "Иванов", "Владимиров"];

/** Unit, its ability shift and its weight in the sample: slices must differ visibly. */
const UNITS: Array<[string, number, number]> = [
  ["Канцелярия", 0.7, 3],
  ["Отдел продаж", -0.3, 4],
  ["Бухгалтерия", -0.1, 2],
  ["Служба поддержки", -0.6, 3],
  ["Юридический отдел", 0.4, 2],
];
/** Position, its ability shift and its weight. */
const POSITIONS: Array<[string, number, number]> = [
  ["Специалист", 0, 5],
  ["Ведущий специалист", 0.3, 3],
  ["Руководитель группы", 0.3, 1.5],
  ["Стажёр", -0.7, 1.5],
];
const ORG = "ООО «Демо-Холдинг»";

interface Person {
  name: string;
  code: string;
  unit: string;
  position: string;
  theta: number;
}

const usedNames = new Set<string>();

/**
 * A synthetic participant.
 * @param index Number of the participant, for the code.
 * @returns The participant.
 */
function makePerson(index: number): Person {
  let name = "";
  do {
    const female = chance(0.55);
    name = `${pick(SURNAMES)}${female ? "а" : ""} ${pick(female ? FEMALE : MALE)} ${pick(PATRONYMIC_ROOTS)}${female ? "на" : "ич"}`;
  } while (usedNames.has(name));
  usedNames.add(name);
  const [unit, unitShift] = UNITS[weighted(UNITS.map((u) => u[2]))];
  const [position, positionShift] = POSITIONS[weighted(POSITIONS.map((p) => p[2]))];
  return { name, code: `DD-${String(index + 1).padStart(4, "0")}`, unit, position, theta: normal() + unitShift + positionShift };
}

// ─── The test, read through the API ──────────────────────────────────────────

interface Question {
  id: string;
  type: string;
  prompt: string;
  topicId: string;
  dataJson: Record<string, unknown>;
  correctJson: Record<string, unknown>;
}

let cookie = "";

/**
 * One API call with the session; a non-2xx answer stops the script.
 * @param step What the call does.
 * @param method HTTP method.
 * @param url Path on the server.
 * @param body JSON body or FormData.
 * @returns The parsed answer.
 */
async function call(step: string, method: string, url: string, body?: unknown): Promise<any> {
  const init: RequestInit = { method, headers: { Cookie: cookie } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  const res = await fetch(`${SERVER}${url}`, init);
  const text = await res.text();
  let json: any;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  if (!res.ok) {
    console.error(`ОТКАЗ. ${step}: ${res.status} ${JSON.stringify(json)}`);
    process.exit(1);
  }
  return json;
}

/**
 * Sign in with the credentials from the environment.
 * @returns Nothing; keeps the session cookie.
 */
async function login(): Promise<void> {
  const email = process.env.SKILLUM_EMAIL;
  const password = process.env.SKILLUM_PASSWORD;
  if (!email || !password) {
    console.error("ОТКАЗ. Логин и пароль — в переменных окружения SKILLUM_EMAIL и SKILLUM_PASSWORD");
    process.exit(1);
  }
  const res = await fetch(`${SERVER}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    console.error(`ОТКАЗ. Вход: ${res.status}`);
    process.exit(1);
  }
  cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
}

/**
 * The test and the questions it delivers, section by section.
 * @returns Test id, title and the delivered questions in section order.
 */
async function readTest(): Promise<{ id: string; title: string; questions: Question[] }> {
  const tests = (await call("Тесты", "GET", "/api/tests")) as Array<{ id: string; title: string; status: string }>;
  const found = tests.find((t) => t.title === TEST_TITLE);
  if (!found) {
    console.error(`ОТКАЗ. Нет теста «${TEST_TITLE}»`);
    process.exit(1);
  }
  if (found.status !== "published") console.log(`  внимание: тест не опубликован (${found.status})`);
  const full = await call("Тест", "GET", `/api/tests/${found.id}`);
  const all = (await call("Вопросы", "GET", "/api/questions")) as Question[];
  const sections = [...(full.sections as Array<{ topicId: string; sortOrder?: number }>)].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const questions: Question[] = [];
  for (const section of sections) {
    const own = all.filter((q) => q.topicId === section.topicId);
    if (own.some((q) => q.type === "simulation") && own.filter((q) => q.type === "simulation").length > 1) {
      console.error(`ОТКАЗ. В теме раздела ${section.topicId} больше одного сценария: файл описал бы не ту выдачу`);
      process.exit(1);
    }
    questions.push(...own);
  }
  return { id: found.id, title: found.title, questions };
}

// ─── Ordinary questions ──────────────────────────────────────────────────────

/** One interaction of a row: type, seconds, outcome, answer. */
interface Cell4 {
  type: string;
  seconds: number | null;
  result: string;
  answer: string;
}

/** Parameters of an ordinary question: `b` — difficulty, `a` — discrimination, `t` — median time in seconds. */
interface Role {
  b: number;
  a: number;
  t: number;
  /** Text of an option nobody chooses: a dead distractor. */
  dead?: string;
}

/**
 * Roles of the five ordinary questions, by the start of their prompt (the API does not keep the topic's
 * order). The ability of the sample centres near 1, so `b` is read against it: the first question is too easy
 * on purpose, the matching one is the hardest, the last has a dead distractor.
 */
const ROLES: Array<[string, Role]> = [
  ["Что делают с входящим", { b: -2.6, a: 1.2, t: 9 }],
  ["Какие сведения вносят", { b: 0.5, a: 1.6, t: 32 }],
  ["Когда регистрируют", { b: -0.3, a: 1.5, t: 14 }],
  ["Сопоставьте действие", { b: 1.1, a: 1.3, t: 48 }],
  ["Что из перечисленного", { b: 0.2, a: 1.0, t: 16, dead: "Запрос надзорного органа" }],
];
/** Role of a question the list does not know. */
const FAIR: Role = { b: 0.8, a: 1.2, t: 20 };

/**
 * Is the answer right by the model.
 * @param theta Ability.
 * @param b Difficulty.
 * @param a Discrimination.
 * @returns Right or not.
 */
function irtCorrect(theta: number, b: number, a: number): boolean {
  return chance(0.1 + 0.9 * logistic(a * (theta - b)));
}

/**
 * Answer to an ordinary question.
 * @param q The question.
 * @param theta Ability of the attempt.
 * @returns The interaction.
 */
function answerOrdinary(q: Question, theta: number): Cell4 {
  const role = ROLES.find(([start]) => q.prompt.startsWith(start))?.[1] ?? FAIR;
  const ok = irtCorrect(theta, role.b, role.a);
  const secs = seconds(role.t);
  if (q.type === "single") {
    const texts = (q.dataJson.options as string[] | undefined) ?? [];
    const options = texts.length || 4;
    const key = Number(q.correctJson.correctIndex ?? 0);
    let choice = key;
    if (!ok) {
      // Wrong options are not equally attractive; the dead one is never picked.
      const weights = Array.from({ length: options }, (_, i) => (i === key || texts[i] === role.dead ? 0 : 1 + i * 0.6));
      choice = weighted(weights);
    }
    return { type: "choice", seconds: secs, result: choice === key ? "correct" : "incorrect", answer: encodeLearnerResponse("single", choice) };
  }
  if (q.type === "multiple") {
    const right = (q.correctJson.correctIndices as number[]) ?? [];
    // Typical mistakes: one field forgotten, the registrar's opinion added.
    const answer = ok ? right : pick([[0, 1, 2], [0, 2, 3], [1, 2, 3], [0, 1, 3], [0, 1, 2, 3, 4], [0, 3, 4]]);
    return { type: "choice", seconds: secs, result: ok ? "correct" : "incorrect", answer: encodeLearnerResponse("multiple", answer) };
  }
  if (q.type === "matching") {
    // «Направление на рассмотрение» and «Резолюция» are the pair people swap.
    const answer: Record<number, number> = ok ? { 0: 0, 1: 1, 2: 2, 3: 3 } : pick([{ 0: 0, 1: 2, 2: 1, 3: 3 }, { 0: 0, 1: 2, 2: 1, 3: 3 }, { 0: 1, 1: 0, 2: 2, 3: 3 }, { 0: 0, 1: 1, 2: 3, 3: 2 }]);
    return { type: "matching", seconds: secs, result: ok ? "correct" : "incorrect", answer: encodeLearnerResponse("matching", answer) };
  }
  throw new Error(`Тип ${q.type} генератор не знает`);
}

// ─── The export sheet ────────────────────────────────────────────────────────

const SERVICE_HEADERS = ["Пользователь", "Код", "Организация", "Подразделение", "Должность", "Дата активации курса", "Дата активации модуля", "Статус", "Баллы"];
const SUBHEADERS = ["Тип", "Продолжительность (сек.)", "Результат", "Полученный ответ"];

interface ExportRow {
  person: Person;
  at: Date;
  passed: boolean;
  points: number;
  cells: Map<string, Cell4>;
}

/**
 * Write the export workbook.
 * @param file Output path.
 * @param blockIds Interaction ids in column order.
 * @param rows The passages.
 * @returns Nothing.
 */
async function writeExport(file: string, blockIds: string[], rows: ExportRow[]): Promise<void> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Отчёт");
  const head: string[] = [...SERVICE_HEADERS];
  const sub: string[] = SERVICE_HEADERS.map(() => "");
  for (const id of blockIds) {
    head.push(id, "", "", "");
    sub.push(...SUBHEADERS);
  }
  sheet.addRow(head);
  sheet.addRow(sub);
  for (const row of rows) {
    const values: Array<string | number | Date | null> = [
      row.person.name, row.person.code, ORG, row.person.unit, row.person.position,
      new Date(row.at.getTime() - 2 * 86400000), row.at,
      row.passed ? "Пройден" : "Не пройден", row.points,
    ];
    for (const id of blockIds) {
      const cell = row.cells.get(id);
      if (!cell) values.push(null, null, null, null);
      else values.push(cell.type, cell.seconds, cell.result, cell.answer);
    }
    sheet.addRow(values);
  }
  sheet.getColumn(6).numFmt = "dd.mm.yyyy";
  sheet.getColumn(7).numFmt = "dd.mm.yyyy hh:mm";
  sheet.getColumn(1).width = 34;
  await book.xlsx.writeFile(file);
}

/**
 * A date in the window, in working hours (UTC+3).
 * @param from Window start.
 * @param to Window end.
 * @returns The date.
 */
function dateBetween(from: string, to: string): Date {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  const d = new Date(a + rand() * (b - a));
  d.setUTCHours(6 + Math.floor(rand() * 9), Math.floor(rand() * 60), 0, 0);
  return d;
}

/** Plans of the scenario questions, found once per question. */
const plans = new Map<string, ScenarioPlan>();

/**
 * The plan of a «Сценарий» question: the walks of its routes, found once.
 * @param q The question.
 * @returns The plan.
 */
function planOf(q: Question): ScenarioPlan {
  let plan = plans.get(q.id);
  if (!plan) {
    // A scenario no route of which can be walked stops the script with the reason of each route.
    plan = planScenario((q.dataJson as { scenario: ScenarioInput }).scenario, { textValue: (id) => TEXTS.get(id) });
    for (const s of plan.skipped) console.log(`  маршрут «${s.route}» вопроса ${q.id} пропущен: ${s.reason}`);
    plans.set(q.id, plan);
  }
  return plan;
}

/**
 * One passage.
 * @param questions Delivered questions in order.
 * @param person The participant.
 * @param attemptNo Number of the attempt, from 1.
 * @param at When it was passed.
 * @returns The row.
 */
function passage(questions: Question[], person: Person, attemptNo: number, at: Date): ExportRow {
  // The base shift sets the overall pass rate near two thirds; a retake is a prepared one.
  const theta = person.theta + 1.0 + 0.5 * (attemptNo - 1);
  const cells = new Map<string, Cell4>();
  let earned = 0;
  for (const q of questions) {
    if (q.type === "simulation") {
      const result = playRun(planOf(q), theta, rand);
      const { ratio, cells: blocks } = simCells(q.id, result);
      earned += ratio;
      for (const [id, cell] of blocks) cells.set(id, cell);
    } else {
      const cell = answerOrdinary(q, theta);
      if (cell.result === "correct") earned += 1;
      cells.set(`q_${q.id}`, cell);
    }
  }
  cells.set(RESPONSE_FORMAT_INTERACTION_ID, { type: "other", seconds: null, result: "neutral", answer: String(RESPONSE_FORMAT_VERSION) });
  // Attempt number and duration travel as service blocks, as the package writes them: the duration is the
  // time on the questions plus reading the start page and the results.
  cells.set(ATTEMPT_INTERACTION_ID, { type: "other", seconds: null, result: "neutral", answer: String(attemptNo) });
  const onQuestions = [...cells.entries()].filter(([id]) => id.startsWith("q_")).reduce((sum, [, c]) => sum + (c.seconds ?? 0), 0);
  cells.set(DURATION_INTERACTION_ID, { type: "other", seconds: null, result: "neutral", answer: String(onQuestions + seconds(40)) });
  const percent = Math.round((earned / questions.length) * 100);
  return { person, at, passed: percent >= 70, points: percent, cells };
}

/**
 * Generate the file, then check or perform its import.
 * @returns Nothing.
 */
async function main(): Promise<void> {
  const cache = path.join(OUT_DIR, "test-content.json");
  let test: { id: string; title: string; questions: Question[] };
  if (OFFLINE) {
    test = JSON.parse(readFileSync(cache, "utf-8"));
  } else {
    if (!SERVER) {
      console.error("ОТКАЗ. Нет --server");
      process.exit(1);
    }
    await login();
    test = await readTest();
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(cache, JSON.stringify(test));
  }
  console.log(`Тест «${test.title}» (${test.id}): вопросов ${test.questions.length}, из них сценариев ${test.questions.filter((q) => q.type === "simulation").length}`);

  const people = Array.from({ length: PEOPLE }, (_, i) => makePerson(i));
  const rows: ExportRow[] = [];
  // First wave: October to mid-November. Those who failed retake it from late November, a part of them
  // twice; a second, smaller wave of newcomers comes in December.
  const firstWave = people.slice(0, Math.round(PEOPLE * 0.75));
  for (const person of firstWave) {
    const first = passage(test.questions, person, 1, dateBetween("2026-10-01", "2026-11-15"));
    rows.push(first);
    if (!first.passed && chance(0.7)) {
      const second = passage(test.questions, person, 2, dateBetween("2026-11-20", "2026-12-05"));
      rows.push(second);
      if (!second.passed && chance(0.5)) rows.push(passage(test.questions, person, 3, dateBetween("2026-12-08", "2026-12-20")));
    }
  }
  for (const person of people.slice(firstWave.length)) rows.push(passage(test.questions, person, 1, dateBetween("2026-12-01", "2026-12-20")));
  rows.sort((a, b) => a.at.getTime() - b.at.getTime());

  // Columns: questions in order, then the protocol blocks the rows actually have, then the service block.
  const ids: string[] = test.questions.map((q) => `q_${q.id}`);
  const protocolIds = new Set<string>();
  for (const row of rows) for (const id of row.cells.keys()) if (id.startsWith(SIM_PROTOCOL_PREFIX)) protocolIds.add(id);
  ids.push(...[...protocolIds].sort(), RESPONSE_FORMAT_INTERACTION_ID, ATTEMPT_INTERACTION_ID, DURATION_INTERACTION_ID);

  mkdirSync(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, "demo-day-lms-export.xlsx");
  await writeExport(file, ids, rows);
  const passed = rows.filter((r) => r.passed).length;
  console.log(`Файл ${file}: прохождений ${rows.length}, участников ${PEOPLE}, пройдено ${passed} (${Math.round((passed / rows.length) * 100)} %)`);
  const simCells = rows.flatMap((r) => [...r.cells.entries()].filter(([id, c]) => id.startsWith("q_") && c.type === "performance").map(([, c]) => c));
  const outcomes = new Map<string, number>();
  for (const c of simCells) {
    const outcome = c.answer.split("[,]")[0].split("[.]")[1];
    outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
  }
  const misses = simCells.reduce((s, c) => s + Number(c.answer.split("[,]")[2].split("[.]")[1]), 0);
  console.log(`  сценарий: исходы ${JSON.stringify(Object.fromEntries(outcomes))}, промахов в среднем ${(misses / Math.max(1, simCells.length)).toFixed(2)}`);

  if (OFFLINE) return;
  await upload(file, test.id, false);
  if (!WRITE) {
    console.log("Для загрузки — --write");
    return;
  }
  if (!(await confirm(`Загрузить эти прохождения на ${SERVER}? Напишите да: `))) {
    console.log("Загрузка отменена.");
    return;
  }
  await upload(file, test.id, true);
}

/**
 * Send the file to the application's import.
 * @param file The export file.
 * @param testId The test it belongs to.
 * @param write `false` — only check (`dryRun=true`), nothing is written.
 * @returns Nothing.
 */
async function upload(file: string, testId: string, write: boolean): Promise<void> {
  const form = new FormData();
  form.append("file", new Blob([readFileSync(file)]), path.basename(file));
  form.append("testId", testId);
  form.append("anonymize", "false");
  const result = await call(write ? "Загрузка" : "Проверка загрузки", "POST", `/api/analytics/lms-import${write ? "" : "?dryRun=true"}`, form);
  const { warnings, ...counts } = result as { warnings?: string[] } & Record<string, unknown>;
  console.log(write ? "Загружено:" : "Проверка (ничего не записано):", JSON.stringify(counts));
  for (const w of warnings ?? []) console.log(`  предупреждение: ${w}`);
}

/**
 * Ask on the terminal; only the literal «да» agrees. Without a terminal the answer is «no».
 * @param question The question.
 * @returns Whether the person agreed.
 */
async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) {
    console.log("Нет терминала, чтобы спросить подтверждение: загрузка не выполняется.");
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim().toLowerCase() === "да";
  } finally {
    rl.close();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
