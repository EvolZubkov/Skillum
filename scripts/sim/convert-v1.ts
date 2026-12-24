/**
 * @module scripts/sim/convert-v1
 * @description CLI: translate a version 1 «Сценарий в ИС» scenario into a version 3 exchange archive
 * (`docs/plans/PLAN_sim_v1_convert.md`).
 *
 * Reads the version 1 document (the scenario, a question's `dataJson` or a row dump `{ id, data_json }`),
 * fetches its images, translates it with {@link convertV1}, checks the result with the very checks the
 * server runs on an uploaded archive, and writes `scenario.json`, `media/` and `scenario.zip` into the output
 * folder. The archive is what the author then uploads into the question's draft.
 *
 * Images come from the instance the scenario lives on: `--server <origin> --login <email>`, the password in
 * the `SIM_PASSWORD` environment variable (`/api/media/<id>` needs a session); `--header "Name: value"` adds a request
 * header, e.g. `X-Forwarded-Proto: https` for a stand reached by its address. `--placeholder-media` draws a
 * grey image of the declared size instead — for a local check of the translation only, never for upload.
 *
 * Usage:
 * `npx tsx scripts/sim/convert-v1.ts <input.json> --routes <routes.json> --out <folder>
 *   (--server <origin> --login <email> | --placeholder-media)`.
 *
 * Exit code 1 when the translation is refused or the archive would not pass the checks.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { buildZip } from "../../server/scorm/zip";
import { readImageInfo } from "../../server/services/sim/image-info";
import { validateScenario, type ArchiveImage } from "../../shared/sim/validate";
import type { Route } from "../../shared/sim/contract";
import { ConvertError, convertV1, unwrapV1 } from "./convert-v1/convert";

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const VALUED = new Set(["--routes", "--out", "--server", "--login", "--header"]);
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

const positional = args.filter((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1] ?? ""));

function usage(message: string): never {
  console.error(message);
  console.error("Usage: convert-v1.ts <input.json> --routes <routes.json> --out <folder> (--server <origin> --login <email> | --placeholder-media)");
  process.exit(1);
}

/** A grey PNG of the given size: a stand-in image for a local check. */
function placeholderPng(w: number, h: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolour
  const row = Buffer.alloc(1 + w * 3, 0xd8);
  row[0] = 0; // filter: none
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** Log in and return the session cookie. */
async function login(server: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${server}/api/auth/login`, {
    method: "POST",
    headers: { ...extraHeaders, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Вход не удался: ${res.status}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (!cookie) throw new Error("Сервер не выдал сессию");
  return cookie;
}

const EXT = { png: "png", jpeg: "jpg", webp: "webp" } as const;

async function main(): Promise<void> {
  const input = positional[0] ?? usage("Нет входного файла");
  const routesFile = opt("--routes") ?? usage("Нет --routes");
  const out = opt("--out") ?? usage("Нет --out");
  const placeholder = args.includes("--placeholder-media");
  const server = opt("--server")?.replace(/\/+$/, "");
  const email = opt("--login");
  if (!placeholder && (!server || !email)) usage("Нужны --server и --login или --placeholder-media");

  const raw: unknown = JSON.parse(fs.readFileSync(input, "utf8"));
  const routes = JSON.parse(fs.readFileSync(routesFile, "utf8")) as Route[];
  const v1 = unwrapV1(raw);
  const items = (v1.media as { id: string; file: string; w: number; h: number }[]) ?? [];

  // ── Images first: the extension in the archive comes from their bytes ──
  const bytes = new Map<string, Buffer>();
  if (placeholder) {
    for (const m of items) bytes.set(m.id, placeholderPng(m.w, m.h));
  } else {
    const password = process.env.SIM_PASSWORD;
    if (!password) usage("Пароль — в переменной окружения SIM_PASSWORD");
    const cookie = await login(server!, email!, password);
    for (const m of items) {
      const url = /^https?:/.test(m.file) ? m.file : `${server}${m.file}`;
      const res = await fetch(url, { headers: { ...extraHeaders, Cookie: cookie } });
      if (!res.ok) throw new Error(`Изображение ${m.id}: ${res.status}`);
      bytes.set(m.id, Buffer.from(await res.arrayBuffer()));
    }
  }
  const files = new Map<string, ArchiveImage>();
  const pathOf = new Map<string, string>();
  for (const m of items) {
    const b = bytes.get(m.id)!;
    const info = readImageInfo(b);
    if (!info.format) throw new Error(`Изображение ${m.id}: не PNG, JPEG или WebP`);
    if (info.width !== m.w || info.height !== m.h) {
      console.warn(`Изображение ${m.id}: в сценарии ${m.w}×${m.h}, в файле ${info.width}×${info.height}`);
    }
    const p = `media/${m.id}.${EXT[info.format]}`;
    pathOf.set(m.id, p);
    files.set(p, { path: p, byteSize: b.length, format: info.format, width: info.width, height: info.height });
  }

  const { scenario, notes } = convertV1(raw, { routes, mediaFile: (m) => pathOf.get(m.id)! });
  const { errors, warnings } = validateScenario(scenario, { mode: "archive", files });

  fs.mkdirSync(path.join(out, "media"), { recursive: true });
  const json = `${JSON.stringify(scenario, null, 2)}\n`;
  fs.writeFileSync(path.join(out, "scenario.json"), json);
  const entries: Record<string, string | Buffer> = { "scenario.json": json };
  for (const m of items) {
    const p = pathOf.get(m.id)!;
    fs.writeFileSync(path.join(out, p), bytes.get(m.id)!);
    entries[p] = bytes.get(m.id)!;
  }
  const zip = await buildZip(entries);
  fs.writeFileSync(path.join(out, "scenario.zip"), zip);

  console.log(`«${scenario.meta.title}»: ${scenario.variants[0].scenes.length} сцен, ${items.length} изображений, архив ${zip.length} байт`);
  for (const n of notes) console.log(`  примечание: ${n}`);
  for (const w of warnings) console.log(`  предупреждение: ${w}`);
  for (const e of errors) console.log(`  ОШИБКА: ${e}`);
  if (placeholder) console.log("  изображения — заглушки: архив только для локальной проверки");
  if (errors.length) process.exit(1);
}

main().catch((error: unknown) => {
  console.error(error instanceof ConvertError ? `Перевод невозможен: ${error.message}` : error);
  process.exit(1);
});
