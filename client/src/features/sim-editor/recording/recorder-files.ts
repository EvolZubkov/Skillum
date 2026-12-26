/**
 * @module features/sim-editor/recording/recorder-files
 * @description The files of the pass recorder as the platform serves them, plan of the recording import, stage И2,
 * task Р13 (decision 9; cards 19.1, 19.2, 19.56, 19.59): the manifest of `GET /api/sim-recorder`, the system of the
 * browser, which file is offered first, and the wording of each file — the system it runs on, its kind and size, how
 * to start it.
 *
 * The platform is the only source of the recorder: there are no outside links. A build without the recorder answers
 * 404, and then no download button is shown — only the window, which says so (card 19.59).
 */
import { useEffect, useState } from "react";
import { sizeLabel } from "../start/batch";

/** The kinds of recorder files the manifest lists. */
export type RecorderFileKind = "windows" | "pyz" | "desktop";

/** A file of the recorder in the manifest. */
export interface RecorderFile {
  name: string;
  kind: RecorderFileKind;
  /** Bytes. */
  size: number;
  sha256: string;
}

/** What `GET /api/sim-recorder` answers. */
export interface RecorderInfo {
  /** The recorder version. */
  recorder: string;
  format: { id: string; version: number };
  files: RecorderFile[];
  /** The user guide PDF is in the build. */
  guide: boolean;
}

/** The system of the browser, as far as the recorder is concerned (card 19.1). */
export type BrowserSystem = "windows" | "linux" | "other";

/** Where the user guide of the recorder is downloaded from: the documents of the platform. */
export const RECORDER_GUIDE_URL = "/api/docs/sim-recorder";

/** The title of the user guide (card 19.59). */
export const RECORDER_GUIDE_TITLE = "Как записать проход задания для сценария";

/** What the guide covers (card 19.59). */
export const RECORDER_GUIDE_TOPICS = "Запуск на Windows и Альт, выбор окна, запись, предупреждения панели, "
  + "как записать хороший проход, если что-то пошло не так";

/** The tip of a guide button in a build without the PDF (card 19.59). */
export const GUIDE_NOT_BUILT = "Руководство в эту сборку не вошло";

/** The line of the window in a build without the recorder (card 19.59). */
export const RECORDER_NOT_BUILT = "Рекордер в эту сборку платформы не входит";

/** The system and the start of each kind of file (card 19.59). */
export const KIND_TEXT: Record<RecorderFileKind, { os: string; run: string }> = {
  windows: {
    os: "Windows 10 и 11",
    run: "Распакуйте в любую папку и запустите record.cmd. Установка и права администратора не нужны",
  },
  pyz: {
    os: "Альт Рабочая станция К 10.4 и другой Linux",
    run: "Положите рядом с ярлыком и запустите ярлык; или python3 recorder.pyz",
  },
  desktop: { os: "Linux, ярлык", run: "Ярлык для меню и рабочего стола: ищет recorder.pyz в своей папке" },
};

/** The order of the kinds in the window when the system of the browser does not pick one. */
const KIND_ORDER: RecorderFileKind[] = ["windows", "pyz", "desktop"];

/** What the browser tells of its system: `navigator.userAgentData` where there is one, else the agent string. */
export interface NavigatorLike {
  userAgent?: string;
  userAgentData?: { platform?: string };
}

/**
 * The system of the browser (card 19.1): Windows, Linux, or another — macOS, a phone, an unknown one.
 *
 * @param nav - The navigator.
 * @returns The system.
 */
export function browserSystem(nav: NavigatorLike | undefined = globalThis.navigator): BrowserSystem {
  const platform = nav?.userAgentData?.platform?.toLowerCase() ?? "";
  if (platform) {
    if (platform.includes("windows")) return "windows";
    return platform === "linux" ? "linux" : "other";
  }
  const ua = nav?.userAgent ?? "";
  if (/Windows/i.test(ua)) return "windows";
  if (/Android/i.test(ua)) return "other";
  if (/Linux|X11/i.test(ua)) return "linux";
  return "other";
}

/** The kind of file a system downloads. */
const SYSTEM_KIND: Record<Exclude<BrowserSystem, "other">, RecorderFileKind> = { windows: "windows", linux: "pyz" };

/** The name of a system in the download button. */
const SYSTEM_NAME: Record<Exclude<BrowserSystem, "other">, string> = { windows: "Windows", linux: "Linux" };

/**
 * The file of the recorder for the system of the browser.
 *
 * @param info - The manifest; `null` — the recorder is not in the build.
 * @param system - The system of the browser.
 * @returns The file, or `null` for another system or a build without it.
 */
export function systemFile(info: RecorderInfo | null, system: BrowserSystem): RecorderFile | null {
  if (!info || system === "other") return null;
  return info.files.find((f) => f.kind === SYSTEM_KIND[system]) ?? null;
}

/**
 * The label of the download button: «Скачать рекордер для Windows».
 *
 * @param system - The system the file is for.
 * @returns The label.
 */
export function downloadLabel(system: Exclude<BrowserSystem, "other">): string {
  return `Скачать рекордер для ${SYSTEM_NAME[system]}`;
}

/**
 * The kind and size of a file: «ZIP, 4,6 МБ».
 *
 * @param f - The file.
 * @returns The label.
 */
export function fileKindLabel(f: RecorderFile): string {
  const dot = f.name.lastIndexOf(".");
  const ext = dot >= 0 ? f.name.slice(dot + 1).toUpperCase() : f.kind.toUpperCase();
  return `${ext}, ${sizeLabel(f.size)}`;
}

/**
 * The line under the download button of the start screen (card 19.1).
 *
 * @param info - The manifest.
 * @param system - The system of the browser.
 * @param f - Its file.
 * @returns The line.
 */
export function downloadCaption(info: RecorderInfo, system: Exclude<BrowserSystem, "other">, f: RecorderFile): string {
  return `Рекордер ${info.recorder} для ${SYSTEM_NAME[system]} · ${f.name} · ${fileKindLabel(f)}. `
    + "Файлы и руководство отдаёт эта платформа";
}

/** The line of the start screen on a system the recorder does not run on (card 19.2). */
export const OTHER_SYSTEM_CAPTION = "Рекордер работает на Windows и Linux, на этом компьютере он не запустится. "
  + "Скачайте его на компьютере, где будете проходить задание: файлы и руководство отдаёт эта платформа";

/**
 * The files of the window in their order (card 19.59): the file of the system of the browser first, the rest by kind.
 *
 * @param info - The manifest.
 * @param system - The system of the browser.
 * @returns The files, the first one `offered` when it is the file of the system.
 */
export function windowFiles(info: RecorderInfo, system: BrowserSystem): { file: RecorderFile; offered: boolean }[] {
  const own = systemFile(info, system);
  const rest = info.files.filter((f) => f !== own)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  return [...(own ? [{ file: own, offered: true }] : []), ...rest.map((file) => ({ file, offered: false }))];
}

/**
 * The address a file of the recorder is downloaded from.
 *
 * @param name - The file name from the manifest.
 * @returns The address.
 */
export const recorderFileUrl = (name: string) => `/api/sim-recorder/files/${encodeURIComponent(name)}`;

/**
 * Starts the download of an address in the browser.
 *
 * @param url - The address.
 * @param name - The file name to save under.
 */
export function startDownload(url: string, name?: string): void {
  const a = document.createElement("a");
  a.href = url;
  if (name) a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Reads the manifest of the recorder.
 *
 * @returns The manifest; `null` — the recorder is not in the build or the answer is not a manifest.
 */
export async function readRecorder(): Promise<RecorderInfo | null> {
  try {
    const res = await fetch("/api/sim-recorder", { credentials: "include" });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<RecorderInfo>;
    if (typeof body.recorder !== "string" || !Array.isArray(body.files)) return null;
    return { recorder: body.recorder, format: body.format!, files: body.files, guide: body.guide === true };
  } catch {
    return null;
  }
}

/** The manifest read once per page: every window of the editor asks the same server. */
let cached: Promise<RecorderInfo | null> | null = null;

/**
 * The manifest of the recorder, read once.
 *
 * @returns `undefined` while it is read, then the manifest or `null`.
 */
export function useRecorder(): RecorderInfo | null | undefined {
  const [info, setInfo] = useState<RecorderInfo | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    cached ??= readRecorder();
    void cached.then((r) => { if (live) setInfo(r); });
    return () => { live = false; };
  }, []);
  return info;
}
