/**
 * @module server/services/sim-recorder
 * @description The pass recorder the platform hands out to scenario authors (plan of the recording import, decision 9;
 * cards 19.1, 19.2, 19.59): the files of a recorder release lie in `server/assets/sim-recorder/` next to
 * `manifest.json`, which `tools/sim-recorder/build.py` writes — the recorder's version, the recording format it writes
 * and, for every file, its kind, size and SHA-256. Nothing is fetched from outside: a closed network gets the recorder
 * together with the product.
 *
 * - **No manifest** — the recorder is not part of this build: the routes answer 404 and the editor shows no download.
 * - **Only the manifest's files** are served, by their exact names, so a request cannot reach any other file.
 * - **The manifest is checked** on reading: a malformed one counts as absent and is logged, not served.
 */
import { existsSync } from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The kinds of the delivered files: the Windows archive, the zipapp and the Linux launcher. */
export const RECORDER_FILE_KINDS = ["windows", "pyz", "desktop"] as const;

/** A kind of delivered file. */
export type RecorderFileKind = (typeof RECORDER_FILE_KINDS)[number];

/** One file of a recorder release. */
export interface RecorderFile {
  name: string;
  kind: RecorderFileKind;
  /** Bytes. */
  size: number;
  sha256: string;
}

/** What `manifest.json` says. */
export interface RecorderManifest {
  /** The recorder's version, `X.Y.Z`. */
  recorder: string;
  /** The recording format the recorder writes. */
  format: { id: string; version: number };
  files: RecorderFile[];
}

/** The folder of the recorder files inside the repository and the image. */
const ASSETS = ["server", "assets", "sim-recorder"];

/**
 * The folder of the recorder files: at the process CWD first (dev and the image, whose WORKDIR is the app root), then
 * relative to this module.
 *
 * @returns The absolute path, or null when neither exists.
 */
export function recorderAssetsDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.resolve(process.cwd(), ...ASSETS), path.resolve(here, "..", "..", ...ASSETS)];
  return candidates.find((p) => existsSync(p)) ?? null;
}

/**
 * Check a parsed manifest.
 *
 * @param value - What `manifest.json` holds.
 * @returns The manifest, or a reason it is not one.
 */
export function checkRecorderManifest(
  value: unknown,
): { ok: true; manifest: RecorderManifest } | { ok: false; problem: string } {
  const v = value as Partial<RecorderManifest> | null;
  if (!v || typeof v !== "object") return { ok: false, problem: "not an object" };
  if (typeof v.recorder !== "string" || !/^\d+\.\d+\.\d+$/.test(v.recorder)) return { ok: false, problem: "recorder" };
  if (!v.format || typeof v.format.id !== "string" || !Number.isInteger(v.format.version)) {
    return { ok: false, problem: "format" };
  }
  if (!Array.isArray(v.files)) return { ok: false, problem: "files" };
  for (const [i, f] of v.files.entries()) {
    const ok =
      f &&
      typeof f.name === "string" &&
      /^[A-Za-z0-9._-]+$/.test(f.name) &&
      (RECORDER_FILE_KINDS as readonly string[]).includes(f.kind) &&
      Number.isInteger(f.size) &&
      f.size >= 0 &&
      typeof f.sha256 === "string" &&
      /^[0-9a-f]{64}$/.test(f.sha256);
    if (!ok) return { ok: false, problem: `files[${i}]` };
  }
  return { ok: true, manifest: v as RecorderManifest };
}

/**
 * Read the manifest of the recorder files.
 *
 * @param dir - The folder; {@link recorderAssetsDir} when omitted.
 * @returns The manifest, null when there is none; throws when it is malformed.
 */
export async function readRecorderManifest(dir: string | null = recorderAssetsDir()): Promise<RecorderManifest | null> {
  if (!dir) return null;
  const file = path.join(dir, "manifest.json");
  if (!existsSync(file)) return null;
  const checked = checkRecorderManifest(JSON.parse(await fsp.readFile(file, "utf8")));
  if (!checked.ok) throw new Error(`sim-recorder manifest is malformed: ${checked.problem}`);
  return checked.manifest;
}

/**
 * The path of a file the manifest names.
 *
 * @param manifest - The manifest.
 * @param dir - The folder of the files.
 * @param name - The requested name.
 * @returns The entry and its absolute path, or null when the manifest does not name it or the file is missing.
 */
export function recorderFilePath(
  manifest: RecorderManifest,
  dir: string,
  name: string,
): { file: RecorderFile; path: string } | null {
  const file = manifest.files.find((f) => f.name === name);
  if (!file) return null;
  const abs = path.join(dir, file.name);
  return existsSync(abs) ? { file, path: abs } : null;
}
