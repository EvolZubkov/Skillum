/**
 * @module server/services/sim/scenario-archive
 *
 * The exchange archive of a «Сценарий в ИС» question (`docs/specs/sim-scenario/exchange-format.md`):
 * reading an uploaded `.scenario.zip` into question content, and building one back from a saved
 * question.
 *
 * Import is two steps with one rule set. {@link inspectScenarioArchive} reads and checks the
 * archive and touches nothing. {@link importScenarioArchive} does the same and, only when there are
 * no errors, registers the images in the media library and rewrites `media/<name>` paths to their
 * library addresses — the form the question stores. The checks are `shared/sim/validate`, the same
 * the save route runs on stored content, so «accepted on upload» and «accepted on save» cannot
 * disagree.
 *
 * Only version 3 is read (`shared/sim/upgrade`): an archive of an older version is refused with
 * «Сценарий старого формата, загрузите его заново» and never converted.
 *
 * The archive (exchange-format.md, section 1): `scenario.json`, the image library in `media/`
 * whose sub-folders are the folders of the gallery, and the embedded fonts in `fonts/`. Images
 * and fonts are recognised by their bytes and held to the limits of `shared/sim/limits`; both go
 * to the media library on import.
 *
 * After import the file name is gone for good: the scenario is named by `meta.title`, and the
 * archive offered for download is assembled anew from what is stored — an image is written under
 * its `title` inside the folders of its gallery folder (decision 76), a repeated name in one
 * folder numbered `_001`, `_002`.
 */
import crypto from "node:crypto";
import path from "node:path";
import JSZip from "jszip";
import type { MediaFolder, Scenario } from "@shared/sim/contract";
import { MAX_ARCHIVE_BYTES } from "@shared/sim/limits";
import { asScenario, type ScenarioInput } from "@shared/sim/upgrade";
import {
  summarizeScenario, validateScenario, type ArchiveFont, type ArchiveImage, type ScenarioSummary,
} from "@shared/sim/validate";
import { storage } from "../../storage";
import { mediaStore } from "../media/media-store";
import { registryMediaRegistrar, type MediaRegistrar } from "../test-transfer/import";
import { fontExtensionOf, readFontInfo } from "./font-info";
import { readImageInfo } from "./image-info";

/** Largest archive accepted, bytes (`shared/sim/limits`). */
export { MAX_ARCHIVE_BYTES };

/** The archive itself cannot be read: not a ZIP, or no `scenario.json` in it. */
export class ScenarioArchiveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScenarioArchiveError";
  }
}

/** What the author is told about an archive. */
export interface ScenarioInspection {
  /** No errors: the scenario can be saved. */
  ok: boolean;
  errors: string[];
  warnings: string[];
  /** Numbers of the scenario; `null` when it is too broken to count. */
  summary: ScenarioSummary | null;
  /** Total size of the images and fonts, bytes. */
  mediaBytes: number;
}

/** An accepted archive: the inspection plus the question content to store. */
export interface ScenarioImport extends ScenarioInspection {
  /** `dataJson` of the question; present only when `ok`. */
  dataJson?: { scenario: Scenario };
  mediaCreated: number;
  mediaReused: number;
}

interface ReadArchive {
  scenario: unknown;
  /** Images of the archive keyed by their path relative to the scenario root (`media/x.png`). */
  images: Map<string, { info: ArchiveImage; bytes: Buffer; mimeType: string | null }>;
  /** Fonts of the archive keyed by their path relative to the scenario root (`fonts/x.woff2`). */
  fonts: Map<string, { info: ArchiveFont; bytes: Buffer; mimeType: string | null }>;
}

/**
 * Open the archive and find the scenario in it.
 *
 * `scenario.json` is expected at the root. An archive made by zipping a FOLDER has it one level
 * down; that single wrapping folder is accepted too, since it is how authors usually pack.
 */
async function readArchive(buffer: Buffer): Promise<ReadArchive> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new ScenarioArchiveError("Файл не является ZIP-архивом");
  }

  const names = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
  let root = "";
  if (!zip.file("scenario.json")) {
    const nested = names.filter((name) => /^[^/]+\/scenario\.json$/.test(name));
    if (nested.length !== 1) throw new ScenarioArchiveError("В архиве нет scenario.json");
    root = nested[0].slice(0, -"scenario.json".length);
  }

  let scenario: unknown;
  try {
    scenario = JSON.parse(await zip.file(`${root}scenario.json`)!.async("string"));
  } catch {
    throw new ScenarioArchiveError("scenario.json — не JSON");
  }

  const images: ReadArchive["images"] = new Map();
  const fonts: ReadArchive["fonts"] = new Map();
  for (const name of names) {
    const relative = name.slice(root.length);
    if (relative.startsWith("media/")) {
      const bytes = await zip.file(name)!.async("nodebuffer");
      const info = readImageInfo(bytes);
      images.set(relative, {
        bytes,
        mimeType: info.mimeType,
        info: { path: relative, byteSize: bytes.length, format: info.format, width: info.width, height: info.height },
      });
    } else if (relative.startsWith("fonts/")) {
      const bytes = await zip.file(name)!.async("nodebuffer");
      const info = readFontInfo(bytes);
      fonts.set(relative, { bytes, mimeType: info.mimeType, info: { path: relative, byteSize: bytes.length, format: info.format } });
    }
  }
  return { scenario, images, fonts };
}

function inspect(read: ReadArchive): ScenarioInspection {
  const files = new Map([...read.images].map(([p, image]) => [p, image.info]));
  const fonts = new Map([...read.fonts].map(([p, font]) => [p, font.info]));
  const { errors, warnings } = validateScenario(read.scenario, { mode: "archive", files, fonts });
  const mediaBytes = [...read.images.values(), ...read.fonts.values()].reduce((n, file) => n + file.info.byteSize, 0);
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: errors.length === 0 ? summarizeScenario(read.scenario as ScenarioInput) : null,
    mediaBytes,
  };
}

/**
 * Read and check an archive without storing anything.
 *
 * @throws ScenarioArchiveError when the file is not a ZIP or has no readable `scenario.json`.
 */
export async function inspectScenarioArchive(buffer: Buffer): Promise<ScenarioInspection> {
  return inspect(await readArchive(buffer));
}

/**
 * Read, check and — when the scenario is valid — import an archive.
 *
 * Images and fonts go to the media library of `ownerId`; a file the owner already has (same
 * bytes) is reused, not copied. Nothing is registered when the scenario has errors.
 *
 * @throws ScenarioArchiveError when the file is not a ZIP or has no readable `scenario.json`.
 */
export async function importScenarioArchive(
  buffer: Buffer,
  ownerId: string,
  registerMedia: MediaRegistrar = registryMediaRegistrar,
): Promise<ScenarioImport> {
  const read = await readArchive(buffer);
  const verdict = inspect(read);
  if (!verdict.ok) return { ...verdict, mediaCreated: 0, mediaReused: 0 };

  const scenario = structuredClone(asScenario(read.scenario as ScenarioInput)) as Scenario;
  const addresses = new Map<string, string>();
  let mediaCreated = 0;
  let mediaReused = 0;
  const register = async (file: string, bytes: Buffer, mimeType: string | null): Promise<string> => {
    const known = addresses.get(file);
    if (known) return known;
    const registered = await registerMedia(
      {
        address: file,
        path: file,
        checksum: crypto.createHash("sha256").update(bytes).digest("hex"),
        mimeType,
        originalName: path.posix.basename(file),
      },
      bytes,
      ownerId,
    );
    addresses.set(file, registered.address);
    if (registered.reused) mediaReused++;
    else mediaCreated++;
    return registered.address;
  };
  for (const item of scenario.media) {
    const image = read.images.get(item.file)!;
    item.file = await register(item.file, image.bytes, image.mimeType);
  }
  for (const font of scenario.fonts ?? []) {
    const file = read.fonts.get(font.file)!;
    font.file = await register(font.file, file.bytes, file.mimeType);
  }

  return { ...verdict, dataJson: { scenario }, mediaCreated, mediaReused };
}

/**
 * Check scenario content as a question stores it.
 *
 * @returns The errors; empty when the content is a valid stored scenario.
 */
export function storedScenarioErrors(dataJson: unknown): string[] {
  const scenario = dataJson && typeof dataJson === "object" ? (dataJson as { scenario?: unknown }).scenario : undefined;
  if (scenario === undefined) return ["Сценарий не загружен"];
  return validateScenario(scenario, { mode: "stored" }).errors;
}

/** Extension of an archive image by its MIME type. */
function extensionOf(mimeType: string): string {
  if (mimeType === "image/jpeg") return ".jpg";
  if (mimeType === "image/webp") return ".webp";
  return ".png";
}

/** A name that is safe as one segment of an archive path: no separators, no reserved characters. */
function safeSegment(name: string, fallback: string): string {
  const clean = name.trim().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").slice(0, 80).trim();
  return clean && clean !== "." && clean !== ".." ? clean : fallback;
}

/** Turn a title into a safe archive file name. */
export function archiveFileName(title: string): string {
  return `${safeSegment(title, "scenario")}.scenario.zip`;
}

/** The archive folder of a gallery folder: the titles of its chain under `media/`. */
function folderPath(folderId: string | undefined, folders: Map<string, MediaFolder>): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  let current = folderId ? folders.get(folderId) : undefined;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(safeSegment(current.title, current.id));
    current = current.parent ? folders.get(current.parent) : undefined;
  }
  return ["media", ...parts].join("/");
}

/**
 * A path not taken yet: `<base><ext>`, then `<base>_001<ext>`, `<base>_002<ext>` (decision 76).
 * Compared case-insensitively, since an archive unpacked on Windows would merge such names.
 */
function freePath(base: string, ext: string, taken: Set<string>): string {
  let candidate = `${base}${ext}`;
  for (let n = 1; taken.has(candidate.toLowerCase()); n += 1) candidate = `${base}_${String(n).padStart(3, "0")}${ext}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

/** Read a stored library file whole. */
async function libraryFile(address: string, what: string): Promise<{ bytes: Buffer; mimeType: string }> {
  const asset = await storage.getMediaAsset(address.replace(/^\/api\/media\//, ""));
  if (!asset) throw new Error(`${what}: файла нет в медиатеке`);
  const stream = await mediaStore.openRead(asset.storageKey);
  const chunks: Buffer[] = [];
  for await (const chunk of stream as AsyncIterable<Buffer | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return { bytes: Buffer.concat(chunks), mimeType: asset.mimeType };
}

/**
 * Build an exchange archive from a stored scenario.
 *
 * Library addresses become archive paths again, so the archive imports back into this or any
 * other installation: an image goes to `media/<folder titles>/<title><ext>`, a font to
 * `fonts/<family>-<weight>[-italic]<ext>`. One library file referenced twice is written once.
 *
 * @throws Error when a referenced image or font is missing from the library.
 */
export async function buildScenarioArchive(scenario: Scenario): Promise<Buffer> {
  const zip = new JSZip();
  const copy = structuredClone(scenario);
  const folders = new Map((copy.mediaFolders ?? []).map((f) => [f.id, f]));
  const taken = new Set<string>();
  const paths = new Map<string, string>();
  for (const item of copy.media) {
    let target = paths.get(item.file);
    if (!target) {
      const file = await libraryFile(item.file, `Изображение «${item.title}»`);
      target = freePath(`${folderPath(item.folder, folders)}/${safeSegment(item.title, item.id)}`, extensionOf(file.mimeType), taken);
      zip.file(target, file.bytes);
      paths.set(item.file, target);
    }
    item.file = target;
  }
  for (const font of copy.fonts ?? []) {
    let target = paths.get(font.file);
    if (!target) {
      const file = await libraryFile(font.file, `Шрифт ${font.id}`);
      const name = `${safeSegment(font.family, font.id)}-${font.weight ?? 400}${font.style === "italic" ? "-italic" : ""}`;
      target = freePath(`fonts/${name}`, fontExtensionOf(file.mimeType), taken);
      zip.file(target, file.bytes);
      paths.set(font.file, target);
    }
    font.file = target;
  }
  zip.file("scenario.json", JSON.stringify(copy, null, 2));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/**
 * Total size of the distinct images and fonts of a stored scenario, bytes — what a package
 * carrying it grows by. A file missing from the library counts as zero.
 */
export async function scenarioMediaBytes(scenario: Scenario): Promise<number> {
  let total = 0;
  for (const file of new Set([...scenario.media.map((m) => m.file), ...(scenario.fonts ?? []).map((f) => f.file)])) {
    const asset = await storage.getMediaAsset(file.replace(/^\/api\/media\//, ""));
    total += asset?.byteSize ?? 0;
  }
  return total;
}
