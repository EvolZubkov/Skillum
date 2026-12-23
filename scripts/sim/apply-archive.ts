/**
 * @module scripts/sim/apply-archive
 * @description CLI: load a scenario exchange archive into an existing «Сценарий в ИС» question through the
 * application's API, the way the author does it in the scenario editor (`docs/plans/PLAN_sim_v1_convert.md`,
 * step 3): read the archive (its images go to the media library), save it as the question's draft, publish the
 * draft, and — when a test is named — publish the test again so that new attempts get the new content.
 *
 * Without `--write` it only reads: the question's draft state and the test's status. That is the dry run to do
 * first; with `--write` it changes the instance. Nothing is ever written into the database directly.
 *
 * Usage:
 * `npx tsx scripts/sim/apply-archive.ts --server <origin> --login <email> --question <id> --archive <zip>
 *   [--test <id>] [--write] [--header "Name: value"]`, the password in the `SIM_PASSWORD` environment variable.
 *
 * Exit code 1 on any refusal; the step that refused is named.
 */
import fs from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

function need(name: string): string {
  const v = opt(name);
  if (!v) {
    console.error(`Нет ${name}`);
    console.error("Usage: apply-archive.ts --server <origin> --login <email> --question <id> --archive <zip> [--test <id>] [--write]");
    process.exit(1);
  }
  return v;
}

const server = need("--server").replace(/\/+$/, "");
const email = need("--login");
const questionId = need("--question");
const archive = need("--archive");
const testId = opt("--test");
const write = args.includes("--write");

/**
 * Extra request headers, `--header "Name: value"`, repeatable. A stand reached by its address instead of its HTTPS
 * domain needs `X-Forwarded-Proto: https`, or the secure session cookie is never set.
 */
const extraHeaders: Record<string, string> = Object.fromEntries(
  args.flatMap((a, i) => (a === "--header" && args[i + 1] ? [args[i + 1]] : [])).map((h) => {
    const at = h.indexOf(":");
    return [h.slice(0, at).trim(), h.slice(at + 1).trim()];
  }),
);


let cookie = "";

/** One API call with the session; a non-2xx answer stops the script with the step's name. */
async function call(step: string, method: string, url: string, body?: unknown): Promise<Record<string, unknown>> {
  const init: RequestInit = { method, headers: { ...extraHeaders, Cookie: cookie } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)["Content-Type"] = "application/json";
  }
  const res = await fetch(`${server}${url}`, init);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  if (!res.ok) {
    console.error(`${step}: ${res.status} ${JSON.stringify(json)}`);
    process.exit(1);
  }
  return json;
}

const versionOf = (scenario: unknown) => (scenario && typeof scenario === "object" ? (scenario as { version?: unknown }).version : undefined);
const titleOf = (scenario: unknown) => (scenario && typeof scenario === "object" ? (scenario as { meta?: { title?: unknown } }).meta?.title : undefined);

async function main(): Promise<void> {
  const password = process.env.SIM_PASSWORD;
  if (!password) {
    console.error("Пароль — в переменной окружения SIM_PASSWORD");
    process.exit(1);
  }
  const bytes = fs.readFileSync(archive);

  const res = await fetch(`${server}/api/auth/login`, {
    method: "POST",
    headers: { ...extraHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    console.error(`Вход: ${res.status}`);
    process.exit(1);
  }
  cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (!cookie) {
    console.error("Вход: сервер не выдал сессию (по адресу без HTTPS нужен --header \"X-Forwarded-Proto: https\")");
    process.exit(1);
  }

  // ── What is there now ──
  const draft = await call("Черновик вопроса", "GET", `/api/questions/${questionId}/scenario-draft`);
  const current = draft.scenario;
  console.log(`Вопрос ${questionId}: сейчас «${String(titleOf(current))}», версия формата ${String(versionOf(current))}`);
  console.log(`  черновик: ${draft.published ? "нет, показана опубликованная версия" : `сохранён ${String(draft.savedAt)}`}, ревизия ${String(draft.revision)}`);
  if (draft.autosave) console.log("  есть автокопия несохранённых правок — она останется, на публикацию не влияет");
  if (!draft.published) {
    console.error("  у вопроса есть сохранённый черновик: чужую работу не перезаписываю — сначала разберитесь с ним");
    process.exit(1);
  }
  let test: Record<string, unknown> | null = null;
  if (testId) {
    test = await call("Тест", "GET", `/api/tests/${testId}`);
    console.log(`Тест ${testId}: «${String(test.title)}», статус ${String(test.status)}, версия ${String(test.version)}`);
    if (test.status !== "published") {
      console.error("  тест не опубликован — переопубликовывать нечего");
      process.exit(1);
    }
  }
  console.log(`Архив ${path.basename(archive)}: ${bytes.length} байт`);
  if (!write) {
    console.log("Пробный проход: ничего не записано. Для записи — --write");
    return;
  }

  // ── Write: archive → draft → published question → published test ──
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/zip" }), path.basename(archive));
  const read = await call("Чтение архива", "POST", `/api/questions/${questionId}/scenario-draft/archive`, form);
  if (read.ok !== true || !read.scenario) {
    console.error(`Чтение архива: ${JSON.stringify(read.errors)}`);
    process.exit(1);
  }
  console.log(`Архив прочитан: «${String(titleOf(read.scenario))}», изображений ${String(read.mediaCreated)} новых, ${String(read.mediaReused)} уже были`);

  const saved = await call("Сохранение черновика", "PUT", `/api/questions/${questionId}/scenario-draft`, {
    scenario: read.scenario,
    revision: draft.revision,
  });
  const errors = (saved.errors as string[] | undefined) ?? [];
  for (const w of (saved.warnings as string[] | undefined) ?? []) console.log(`  предупреждение: ${w}`);
  if (errors.length) {
    for (const e of errors) console.error(`  ОШИБКА: ${e}`);
    console.error("Черновик сохранён с ошибками и не опубликован");
    process.exit(1);
  }
  console.log(`Черновик сохранён, ревизия ${String(saved.revision)}`);

  await call("Публикация вопроса", "POST", `/api/questions/${questionId}/scenario-draft/publish`, { revision: saved.revision });
  console.log("Вопрос опубликован");

  if (test) {
    const published = await call("Публикация теста", "PATCH", `/api/tests/${testId}/status`, {
      status: "published",
      expectedVersion: test.version,
    });
    console.log(`Тест опубликован заново, версия ${String(published.version)}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
