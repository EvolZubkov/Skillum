/**
 * @module features/sim-editor/recording/use-recording-import
 * @description The way from an opened recording to the import window, plan of the recording import, stage И2, task
 * Р14 (card 19.5): the analysis runs in the browser; the window «Разбор записи» shows only when it lasts longer than
 * 1 s, so a short recording does not flash it; «Отменить» or Esc stops it without a trace; a failure stays in the same
 * window with its reason. Also the images of the frames for the list and the middle of the window, read from the
 * archive as they are shown and dropped when the window closes.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AnalysisCancelled,
  AnalysisOutOfMemory,
  PARSING_DIALOG_DELAY_MS,
  analyseRecording,
  type Analysis,
  type AnalyseInput,
  type AnalysisProgress,
} from "./analyse";
import type { RecordingArchive } from "./archive";
import { windowDesc } from "./import-session";
import type { OpenedRecording } from "./use-recording-entry";

/** Where the way from the opened recording stands. */
export type ImportPhase =
  | { kind: "idle" }
  /** The analysis runs; `shown` — the window «Разбор записи» is on screen. */
  | { kind: "parsing"; file: string; desc: string; progress: AnalysisProgress | null; shown: boolean }
  /** The analysis failed: the reason and the advice, in the same window. */
  | { kind: "failed"; file: string; desc: string; message: string; advice: string | null }
  /** The import window. */
  | { kind: "ready"; file: string; analysis: Analysis };

/** The advice after a lack of memory (card 19.5). */
export const MEMORY_ADVICE = "Закройте другие вкладки браузера и откройте запись снова. Сценарий не изменился.";

/**
 * The message of a failed analysis.
 *
 * @param e - What the analysis threw.
 * @returns The message and the advice.
 */
export function failureText(e: unknown): { message: string; advice: string | null } {
  if (e instanceof AnalysisOutOfMemory) {
    const message = `Не удалось разобрать запись: не хватило памяти браузера на кадр ${e.frame}`;
    return { message, advice: MEMORY_ADVICE };
  }
  const message = "Не удалось разобрать запись: файл повреждён или записан с ошибкой";
  return { message, advice: "Сценарий не изменился." };
}

/** Options of {@link useRecordingImport}, for the tests. */
export interface RecordingImportOptions {
  analyse?: (input: AnalyseInput) => Promise<Analysis>;
  delayMs?: number;
}

/**
 * Runs the analysis of an opened recording and leads to the import window.
 *
 * @param opened - The opened recording, or null.
 * @param onClosed - Forgets the opened recording: the way ended (cancelled, failed and closed, the window closed).
 * @param options - The analysis and the delay of the window, for the tests.
 * @returns The phase and the actions.
 */
export function useRecordingImport(
  opened: OpenedRecording | null,
  onClosed: () => void,
  options: RecordingImportOptions = {},
) {
  // The analysis and the delay are read when a recording opens: a new function on every render starts nothing anew.
  const opts = useRef(options);
  opts.current = options;
  const [phase, setPhase] = useState<ImportPhase>({ kind: "idle" });
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!opened) { setPhase({ kind: "idle" }); return; }
    const ctl = new AbortController();
    abort.current = ctl;
    const file = opened.name;
    const desc = windowDesc(file, opened.archive.description);
    setPhase({ kind: "parsing", file, desc, progress: null, shown: false });
    const analyse = opts.current.analyse ?? analyseRecording;
    const timer = setTimeout(() => {
      setPhase((p) => (p.kind === "parsing" ? { ...p, shown: true } : p));
    }, opts.current.delayMs ?? PARSING_DIALOG_DELAY_MS);
    analyse({
      archive: opened.archive,
      signal: ctl.signal,
      onProgress: (progress) => {
        setPhase((p) => (p.kind === "parsing" && !ctl.signal.aborted ? { ...p, progress } : p));
      },
    }).then(
      (analysis) => { if (!ctl.signal.aborted) setPhase({ kind: "ready", file, analysis }); },
      (e: unknown) => {
        if (ctl.signal.aborted || e instanceof AnalysisCancelled) return;
        setPhase({ kind: "failed", file, desc, ...failureText(e) });
      },
    ).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [opened]);

  /** «Отменить» or Esc in the window «Разбор записи», «Закрыть» after a failure, the import window closed. */
  const close = useCallback(() => {
    abort.current?.abort();
    setPhase({ kind: "idle" });
    onClosed();
  }, [onClosed]);

  return { phase, close };
}

/** What {@link useRecordingImport} returns. */
export type RecordingImport = ReturnType<typeof useRecordingImport>;

/**
 * The images of the frames of a recording as object URLs: a frame is read from the archive when it is first asked
 * for, the URLs are revoked when the archive changes or the window closes.
 *
 * @param archive - The archive, or null.
 * @returns `url(frame)` — the URL, or undefined while it is read; asking starts the reading.
 */
export function useFrameImages(archive: RecordingArchive | null): (frame: number) => string | undefined {
  const urls = useRef(new Map<number, string | null>());
  const [, bump] = useState(0);

  useEffect(() => {
    // A map of its own for each archive: a frame read for the previous one never lands in it.
    const own = new Map<number, string | null>();
    urls.current = own;
    bump((n) => n + 1);
    return () => {
      for (const u of own.values()) if (u) URL.revokeObjectURL?.(u);
      own.clear();
    };
  }, [archive]);

  return useCallback((frame: number) => {
    const known = urls.current.get(frame);
    if (known !== undefined) return known ?? undefined;
    if (!archive) return undefined;
    const file = archive.description.frames.find((f) => f.id === frame)?.file;
    urls.current.set(frame, null);
    if (!file || typeof URL.createObjectURL !== "function") return undefined;
    const map = urls.current;
    void archive.frame(file).then((got) => {
      if (map !== urls.current || !got.ok) return;
      const copy = new Uint8Array(got.bytes.byteLength);
      copy.set(got.bytes);
      map.set(frame, URL.createObjectURL(new Blob([copy.buffer], { type: "image/png" })));
      bump((n) => n + 1);
    });
    return undefined;
  }, [archive]);
}
