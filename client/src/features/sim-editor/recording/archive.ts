/**
 * @module features/sim-editor/recording/archive
 * @description Reading a pass recording (`<name>.skrec`, recorder.md section 7) for the import into the editor, plan
 * of the recording import, stage И1, task Р2.
 *
 * Two checks with different inputs, kept apart on purpose (decision 17):
 *
 * - {@link fileRefusal} looks at the file NAME only. The three entries of the import take only `.skrec`; a recording
 *   of recorder 0.2.0 (`.recording.zip`), a scenario archive (`.scenario.zip`) and any other file are refused before a
 *   byte is read (card 19.57).
 * - {@link openRecording} looks at the CONTENT only and does not depend on the extension, so the recordings of the
 *   acceptance runs stay test samples whatever they are called. It refuses a file that is not a ZIP, a ZIP without a
 *   description of the recording, a description of another format version (card 19.56) and a description without
 *   frames (decision 10). A description that does not fit the schema is refused with its first problem (card 19.56,
 *   task Р3, `./schema`).
 *
 * The frames are not unpacked up front: {@link RecordingArchive.frame} reads one on demand. A frame named in the
 * description but absent from the archive, or whose bytes are not a PNG, is not a refusal — the import takes the
 * recording, the frame gets the role «Пропустить» and a line in the report (decision 10, cards 19.56 and 19.57).
 */
import JSZip from "jszip";
import { checkDescription, type Recording } from "./schema";

/** The format identifier a recording description carries in `format`. */
export const RECORDING_FORMAT = "skillum.sim-recording";

/** The format version the editor reads. */
export const RECORDING_VERSION = 1;

/** The extension of a recording since recorder 0.3.0 (decision 17). */
export const RECORDING_SUFFIX = ".skrec";

/** The name of the description inside the archive. */
export const DESCRIPTION_FILE = "recording.json";

/** The eight bytes every PNG file starts with. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Why a file is not taken as a recording. One window shows every reason (cards 19.56 and 19.57); the kind picks the
 * text, see {@link refusalText}.
 *
 * - `unknown-file` — the name is not `.skrec` and is none of the known neighbours;
 * - `old-recorder` — `.recording.zip`, a recording of recorder 0.2.0;
 * - `scenario-archive` — `.scenario.zip`, an archive of a scenario;
 * - `not-zip` — the bytes do not open as a ZIP;
 * - `no-description` — no `recording.json`, it is not JSON or its `format` is not {@link RECORDING_FORMAT};
 * - `other-version` — the format is ours, the version is not {@link RECORDING_VERSION};
 * - `no-frames` — the description reads, but its frame list is empty (the participant stopped at once);
 * - `invalid` — the description does not fit the schema.
 */
export type RecordingRefusal =
  | { kind: "unknown-file" }
  | { kind: "old-recorder" }
  | { kind: "scenario-archive" }
  | { kind: "not-zip" }
  | { kind: "no-description" }
  | {
      kind: "other-version";
      /** The `version` of the description as it is in the file. */
      version: unknown;
      /** The `recorder` of the description when it is a string, else null. */
      recorder: string | null;
    }
  | { kind: "no-frames" }
  | {
      kind: "invalid";
      /** The first problem the schema check found: its place and reason. */
      problem: string;
    };

/** Why a frame of the description cannot be used: the file is not in the archive, or it is not a PNG. */
export type FrameProblem = "missing" | "not-png";

/** One frame read from the archive. */
export type FrameBytes = { ok: true; bytes: Uint8Array } | { ok: false; problem: FrameProblem };

/** An opened recording: the checked description and access to the frames. */
export interface RecordingArchive {
  /** The parsed `recording.json`, checked against the schema. */
  description: Recording;
  /**
   * The files named by `frames[].file` that the archive does not hold, in the order of the description. Known without
   * reading a single frame, so the report can count them at once.
   */
  missing: string[];
  /**
   * Read one frame by its `file`. The result is not cached: the import decodes a frame and keeps the pixels, not the
   * bytes.
   */
  frame(file: string): Promise<FrameBytes>;
}

/** The result of {@link openRecording}. */
export type OpenResult = { ok: true; archive: RecordingArchive } | { ok: false; refusal: RecordingRefusal };

/**
 * Refuse a file by its name before reading it (decision 17, card 19.57). Case is ignored: the extension may come
 * capitalised from another system.
 *
 * @param name - The file name as the browser gives it.
 * @returns The refusal, or null for a `.skrec`.
 */
export function fileRefusal(name: string): RecordingRefusal | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(RECORDING_SUFFIX)) return null;
  if (lower.endsWith(".recording.zip")) return { kind: "old-recorder" };
  if (lower.endsWith(".scenario.zip")) return { kind: "scenario-archive" };
  return { kind: "unknown-file" };
}

/**
 * Whether bytes start with the PNG signature. A frame that passes may still fail to decode; that is found where it is
 * decoded and reported the same way.
 *
 * @param bytes - The file content.
 * @returns True when the first eight bytes are the PNG signature.
 */
export function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

/**
 * The bytes of a file as a Uint8Array, whatever the caller holds.
 *
 * @param data - A Blob (a dropped or chosen file), an ArrayBuffer or a Uint8Array.
 * @returns The same bytes as a Uint8Array.
 */
async function toBytes(data: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(await data.arrayBuffer());
}

/**
 * Open a recording by its content (decision 17: the extension is checked by {@link fileRefusal}, not here).
 *
 * @param data - The file content.
 * @returns The opened archive, or the refusal that the window of cards 19.56 and 19.57 shows.
 */
export async function openRecording(data: Blob | ArrayBuffer | Uint8Array): Promise<OpenResult> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(await toBytes(data));
  } catch {
    return { ok: false, refusal: { kind: "not-zip" } };
  }

  const entry = zip.file(DESCRIPTION_FILE);
  if (!entry) return { ok: false, refusal: { kind: "no-description" } };
  let description: unknown;
  try {
    description = JSON.parse(await entry.async("string"));
  } catch {
    return { ok: false, refusal: { kind: "no-description" } };
  }
  if (!description || typeof description !== "object" || Array.isArray(description)) {
    return { ok: false, refusal: { kind: "no-description" } };
  }
  const d = description as Record<string, unknown>;
  if (d.format !== RECORDING_FORMAT) return { ok: false, refusal: { kind: "no-description" } };
  if (d.version !== RECORDING_VERSION) {
    return {
      ok: false,
      refusal: {
        kind: "other-version",
        version: d.version,
        recorder: typeof d.recorder === "string" ? d.recorder : null,
      },
    };
  }
  // A list that is not an array is a schema error, not «no frames».
  if (Array.isArray(d.frames) && d.frames.length === 0) return { ok: false, refusal: { kind: "no-frames" } };
  const checked = checkDescription(d);
  if (!checked.ok) return { ok: false, refusal: { kind: "invalid", problem: checked.problems[0] } };
  const recording = checked.recording;

  const missing = recording.frames.map((f) => f.file).filter((f) => !hasFile(zip, f));

  return {
    ok: true,
    archive: {
      description: recording,
      missing,
      async frame(file: string): Promise<FrameBytes> {
        if (!hasFile(zip, file)) return { ok: false, problem: "missing" };
        const bytes = await zip.file(file)!.async("uint8array");
        return isPng(bytes) ? { ok: true, bytes } : { ok: false, problem: "not-png" };
      },
    },
  };
}

/**
 * Whether the archive holds a file (not a folder) under this exact name. `zip.file(name)` with a string never matches a
 * folder, but a name ending with a slash is guarded anyway.
 *
 * @param zip - The opened archive.
 * @param name - The path inside it.
 * @returns True for an existing file.
 */
function hasFile(zip: JSZip, name: string): boolean {
  const f = zip.file(name);
  return f !== null && !f.dir;
}

/** The two lines of the refusal window: the error and its explanation (cards 19.56 and 19.57). */
export interface RefusalText {
  /** The error line. */
  title: string;
  /** What to do, or null when the error says it all. */
  detail: string | null;
}

/**
 * The text of a refusal, as the accepted cards word it.
 *
 * @param refusal - The refusal.
 * @param platformRecorder - The recorder version this platform serves (decision 9), for `other-version`; empty — the
 *   build has no recorder.
 * @returns The error line and its explanation.
 */
export function refusalText(refusal: RecordingRefusal, platformRecorder: string): RefusalText {
  switch (refusal.kind) {
    case "unknown-file":
      return {
        title: "Неизвестный формат файла",
        detail:
          "Импорт принимает только записи прохода — файлы .skrec, которые рекордер сохраняет по „Стоп“. " +
          "Скриншоты из архива загрузите в галерею",
      };
    case "old-recorder":
      return {
        title: "Запись рекордера 0.2.0: импорт принимает записи рекордера 0.3.0 и новее — файлы .skrec",
        detail: "Скачайте рекордер в справке и запишите проход заново",
      };
    case "scenario-archive":
      return { title: "Это архив сценария: загрузите его через „Файл › Загрузить…“", detail: null };
    case "not-zip":
      return { title: "Файл записи повреждён: не читается как архив", detail: null };
    case "no-description":
      return { title: "Файл записи повреждён: нет описания записи", detail: null };
    case "other-version": {
      const which =
        typeof refusal.version === "number" ? `формата версии ${refusal.version}` : "неизвестной версии формата";
      const who = refusal.recorder ? `Файл записан рекордером ${refusal.recorder}. ` : "";
      // A build without the recorder (its manifest absent) does not know the version it would serve.
      const version = platformRecorder ? ` — версии ${platformRecorder},` : ":";
      return {
        title: `Запись ${which}, редактор читает версию ${RECORDING_VERSION}`,
        detail: `${who}Запишите проход рекордером этой платформы${version} он пишет формат версии ${RECORDING_VERSION}`,
      };
    }
    case "no-frames":
      return { title: "В записи нет кадров: запишите проход заново", detail: null };
    case "invalid":
      return { title: `Запись повреждена: recording.json не прошёл проверку — ${refusal.problem}`, detail: null };
  }
}
