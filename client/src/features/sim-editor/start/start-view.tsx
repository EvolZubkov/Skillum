/**
 * @module features/sim-editor/start/start-view
 * @description The start of a new scenario (cards 2.1 and 2.2): the drop area of a device without
 * scenes and the upload report above the view. The report counts the files while they are stored,
 * then says how many were loaded and how many scenes were made; each refused file stays in it with
 * its reason and «Выбрать другой файл», which puts the chosen file's scene where the refused one
 * would have stood (decision 94). The gallery (plan Э3, task 8) uses the same upload and report for a folder: the
 * report then names the folder and says nothing of scenes, and every file loading shows its share as a tile and a row.
 * The fonts of «Вид информационной системы» (plan Э4, decision Э4-10) use the same report for their own upload.
 *
 * Recording import, stage И2, task Р13 (card 19.1): the drop area of a new scenario takes a pass recording `.skrec` as
 * well; a drop with a recording in it opens the recording, and the other files of the drop wait in the report.
 */
import { useCallback, useRef, useState } from "react";
import { Button, FileUploader, IconButton, Text } from "@skillum/ui-kit";
import { prepareScenarioImage } from "@/features/questions/scenario/compress-image";
import type { Screenshot } from "../document/commands";
import { Icon } from "../window/icons";
import { plural } from "../window/save-status";
import { runBatch, sizeLabel, type BatchDeps, type RefusedFile } from "./batch";

/** The image types the drop area takes. */
export const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";

/** Formats and limits of images, as the wireframe words them. */
const FORMATS = "PNG, JPEG или WebP · до 2 МБ и 3840 px по стороне";

/** The font files the uploader of «Шрифты» takes (card 8.9). */
export const FONT_ACCEPT = ".woff2,.woff,.ttf,.otf";

/** Formats and limit of a font, as the wireframe words them. */
export const FONT_FORMATS = "WOFF2, WOFF, TTF, OTF · до 1 МБ файл";

/**
 * Stores a file in the media library. `XMLHttpRequest`, not `fetch`: only it tells how much of the file was sent.
 *
 * @param file - The prepared file.
 * @param onProgress - Gets the share sent, 0–100.
 * @returns The library address.
 */
export function storeMedia(file: File, onProgress?: (pct: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("file", file);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/media/upload");
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) { reject(new Error(`HTTP ${xhr.status}`)); return; }
      try {
        resolve((JSON.parse(xhr.responseText) as { url: string }).url);
      } catch (e) {
        reject(e);
      }
    };
    xhr.onerror = () => reject(new Error("network"));
    xhr.send(form);
  });
}

/** A file of the batch on its way to the library: its tile and row. */
export interface LoadingFile {
  name: string;
  /** Size label; after preparing, with the recompression. */
  size: string;
  /** The share sent, 0–100. */
  pct: number;
}

/** The state of the upload report. */
export interface UploadReportState {
  over: boolean;
  /** Files in the batch. */
  total: number;
  /** Files stored; while loading — so far. */
  done: number;
  /** Files refused so far, while loading. */
  refusing: number;
  /** Scenes made. */
  scenes: number;
  refused: RefusedFile[];
  /** The title of the batch's first scene, for a file chosen instead of a refused first one. */
  first: string | null;
  /** The files not yet stored or refused, in the order of the batch. */
  loading: LoadingFile[];
  /** The gallery folder the files go to, its title; `null` — a new scenario. */
  folder: string | null;
}

/** Where a file chosen instead of a refused one goes. */
export interface ShotPlace {
  after: string | null;
  first: string | null;
}

/**
 * The upload of screenshots and its report.
 *
 * @param addShots - Makes the scenes of stored screenshots, as one edit; `place` — instead of a refused file.
 * @param deps - Preparing and storing; the browser's and the server's by default.
 * @returns The report and the actions.
 */
export function useScreenshotUpload(
  addShots: (shots: Screenshot[], place?: ShotPlace) => void,
  deps: Pick<BatchDeps, "prepare" | "store"> = DEFAULT_DEPS,
) {
  const [report, setReport] = useState<UploadReportState | null>(null);
  const cancelled = useRef(false);

  const load = useCallback(async (files: File[], folder: string | null = null) => {
    if (!files.length) return;
    cancelled.current = false;
    const loading = files.map((f): LoadingFile => ({ name: f.name, size: sizeLabel(f.size), pct: 0 }));
    setReport({ over: false, total: files.length, done: 0, refusing: 0, scenes: 0, refused: [], first: null, loading, folder });
    const r = await runBatch(files, {
      ...deps,
      cancelled: () => cancelled.current,
      onProgress: (done, refusing) => setReport((p) => (p ? { ...p, done, refusing } : p)),
      onFile: (name, ev) => setReport((p) => p && {
        ...p,
        loading: ev.stage === "refused"
          ? p.loading.filter((x) => x.name !== name)
          : p.loading.map((x) => (x.name !== name ? x : ev.stage === "prepared" ? { ...x, size: ev.size } : { ...x, pct: ev.stage === "stored" ? 100 : ev.pct })),
      }),
    });
    if (r.shots.length) addShots(r.shots);
    setReport({
      over: true, total: files.length, done: r.shots.length, refusing: r.refused.length, scenes: r.shots.length, refused: r.refused,
      first: r.shots[0]?.title ?? null, loading: [], folder,
    });
  }, [addShots, deps]);

  const repick = useCallback(async (index: number, file: File) => {
    const was = report?.refused[index];
    if (!report || !was) return;
    const r = await runBatch([file], deps);
    const shot = r.shots[0];
    if (shot) {
      addShots([shot], { after: was.after, first: report.first });
      setReport((p) => p && {
        ...p, done: p.done + 1, scenes: p.scenes + 1, refused: p.refused.filter((_, i) => i !== index), first: p.first ?? shot.title,
      });
    } else {
      setReport((p) => p && { ...p, refused: p.refused.map((x, i) => (i === index ? { ...r.refused[0], after: was.after } : x)) });
    }
  }, [report, deps, addShots]);

  /** Files of a drop not loaded this time (card 19.1): the report lists them with the reason. */
  const refuse = useCallback((refused: RefusedFile[]) => {
    if (!refused.length) return;
    setReport({
      over: true, total: refused.length, done: 0, refusing: refused.length, scenes: 0, refused,
      first: null, loading: [], folder: null,
    });
  }, []);

  return {
    report,
    load,
    refuse,
    repick,
    cancel: () => { cancelled.current = true; },
    close: () => setReport(null),
  };
}

/** Preparing in the browser and storing on the server. */
export const DEFAULT_DEPS: Pick<BatchDeps, "prepare" | "store"> = { prepare: (f) => prepareScenarioImage(f), store: storeMedia };

/** What {@link useScreenshotUpload} returns. */
export type ScreenshotUpload = ReturnType<typeof useScreenshotUpload>;

/** What the upload report needs of an upload: the screenshots' or the fonts'. */
export interface ReportedUpload {
  report: UploadReportState | null;
  repick: (index: number, file: File) => void | Promise<void>;
  cancel: () => void;
  close: () => void;
}

/** Props of {@link UploadReport}. */
export interface UploadReportProps {
  upload: ReportedUpload;
  /** What the files are: scenes are made of screenshots only. */
  of?: "screenshots" | "fonts";
}

/**
 * The plural of «файл».
 *
 * @param n - The count.
 * @returns The word without the count.
 */
const filesWord = (n: number) => plural(n, ["файл", "файла", "файлов"]).replace(/^\d+ /, "");

/**
 * The upload report above the view, or above the fonts.
 *
 * @param p - The upload and what its files are.
 * @returns The report, or nothing.
 */
export function UploadReport({ upload, of = "screenshots" }: UploadReportProps) {
  const fonts = of === "fonts";
  const r = upload.report;
  const pick = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState<number | null>(null);
  if (!r) return null;
  const n = r.refused.length;
  const title = r.over
    ? `Загружено ${r.done}${r.folder === null && !fonts ? `, создано сцен ${r.scenes}` : ""}${n ? `. Не загружено ${n} ${filesWord(n)}` : ""}`
    : `Загрузка${r.folder ? ` в «${r.folder}»` : ""}: загружается ${r.total - r.refusing}${r.refusing ? `, не загружено ${r.refusing}` : ""}`;
  const tone = r.over ? (n ? "warning" : "success") : "info";
  const icon = r.over ? (n ? "triangle-alert" : "circle-check") : "upload";
  return (
    <div className={`ou-banner ou-banner--${tone} ou-banner--sm`} role="status">
      <span className="ou-banner__ico"><Icon name={icon} size={16} /></span>
      <div className="ou-banner__body">
        <div className="ou-banner__title">{title}</div>
        <div className="ou-banner__desc">
          {n ? (
            <div className="ou-stack ou-stack--gap-2">
              {r.refused.map((u, i) => (
                <div key={`${u.name}-${i}`} className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
                  <div className="ou-stack ou-stack--gap-0">
                    <Text variant="body-s">{u.name}</Text>
                    <Text variant="caption" tone="muted">
                      {[u.size, `${u.reason.charAt(0).toLowerCase()}${u.reason.slice(1)}`].filter(Boolean).join(" · ")}
                    </Text>
                  </div>
                  <span className="ou-grow" />
                  <IconButton
                    icon={<Icon name="upload" size={14} />}
                    aria-label="Выбрать другой файл"
                    title="Выбрать другой файл"
                    size="xs"
                    onClick={() => { setPicking(i); pick.current?.click(); }}
                  />
                </div>
              ))}
            </div>
          ) : fonts ? FONT_FORMATS : FORMATS}
        </div>
      </div>
      {r.over ? (
        <button type="button" className="ou-banner__close" aria-label="Закрыть отчёт" onClick={upload.close}>
          <Icon name="x" size={16} />
        </button>
      ) : (
        <div className="ou-banner__actions">
          <Button variant="ghost" size="s" onClick={upload.cancel}>Отменить загрузку</Button>
        </div>
      )}
      <input
        ref={pick}
        type="file"
        hidden
        accept={fonts ? FONT_ACCEPT : IMAGE_ACCEPT}
        aria-label="Выбрать другой файл"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file && picking !== null) void upload.repick(picking, file);
          setPicking(null);
        }}
      />
    </div>
  );
}

/** Props of {@link StartUploader}. */
export interface StartUploaderProps {
  upload: ScreenshotUpload;
  /**
   * Takes the files of a drop when there is a recording among them (card 19.1); returns whether it took them. Absent —
   * the area takes screenshots only.
   */
  onRecording?: (files: File[]) => boolean;
}

/** What the drop area of a new scenario says; with the recording import, of the `.skrec` too (card 19.1). */
const START_FORMATS = "PNG, JPEG или WebP · до 2 МБ и 3840 px по стороне, тяжёлый PNG сжимается без потери качества"
  + " · скриншоты лягут в галерею, и каждый станет сценой";

/** What the drop area adds of a recording (card 19.1). */
const START_RECORDING = "файл записи прохода .skrec откроется в окне импорта";

/**
 * The drop area of a device without scenes (card 2.1).
 *
 * @param p - The upload and the recording import.
 * @returns The drop area.
 */
export function StartUploader({ upload, onRecording }: StartUploaderProps) {
  return (
    <FileUploader
      aria-label="Загрузить изображения"
      icon={<Icon name="upload" size={24} />}
      title="Перетащите скриншоты системы"
      description={onRecording ? `${START_FORMATS} · ${START_RECORDING}` : START_FORMATS}
      cta="Выбрать файлы"
      accept={IMAGE_ACCEPT}
      multiple
      disabled={upload.report !== null && !upload.report.over}
      onFiles={(files) => { if (!onRecording?.(files)) void upload.load(files); }}
    />
  );
}

/** Props of {@link FolderUploader}. */
export interface FolderUploaderProps {
  upload: ScreenshotUpload;
  /** The stage title; absent in a scenario without stages. */
  stage?: string;
  device: string;
  /** The device's screenshot size, «1366 × 768». */
  size: string;
}

/**
 * The drop area of an empty device folder (card 9.4, decision Э7-6): each screenshot becomes a scene of this stage of
 * this device, in the order of the file names.
 *
 * @param p - The upload, the folder and the size.
 * @returns The drop area.
 */
export function FolderUploader(p: FolderUploaderProps) {
  return (
    <FileUploader
      aria-label="Загрузить скриншоты"
      icon={<Icon name="upload" size={24} />}
      title={p.stage ? `Скриншоты этапа «${p.stage}» для устройства «${p.device}»` : `Скриншоты для устройства «${p.device}»`}
      description={`${p.size} px · PNG, JPEG или WebP · до 2 МБ`}
      cta="Выбрать файлы"
      accept={IMAGE_ACCEPT}
      multiple
      disabled={p.upload.report !== null && !p.upload.report.over}
      onFiles={(files) => void p.upload.load(files)}
    />
  );
}
