/**
 * @module features/sim-editor/recording/use-recording-entry
 * @description The entries of the recording import, plan of the recording import, stage И2, task Р13 (decisions 1,
 * 10, 17; cards 19.1–19.4, 19.56, 19.57): a file chosen by «Импортировать запись прохода…» on the start screen or in
 * «Файл», a file dropped on the uploader of the start screen, on the canvas or on the tree. Every entry ends the same
 * way: the recording opens for the import window, or the refusal window says why not.
 *
 * - The name is checked first (decision 17): only `.skrec` is read; a recording of recorder 0.2.0, a scenario archive
 *   and any other file are refused before a byte is read.
 * - The content is checked next (decision 10): not a ZIP, no description, another format version, no frames.
 * - A drop of several files opens the first recording by name. On the start screen the screenshots of the same drop and
 *   a second recording are not loaded: they go to the upload report with the reason (card 19.1).
 */
import { useCallback, useRef, useState } from "react";
import { naturalCompare } from "../document/ids";
import { sizeLabel, type RefusedFile } from "../start/batch";
import { RECORDING_SUFFIX, fileRefusal, openRecording, type RecordingArchive, type RecordingRefusal } from "./archive";

/** The file chooser of the import: recordings only; the author may still switch it to every file (card 19.57). */
export const RECORDING_ACCEPT = RECORDING_SUFFIX;

/** A recording opened for the import window. */
export interface OpenedRecording {
  name: string;
  archive: RecordingArchive;
}

/** A file the import refused, with the reason. */
export interface RefusedRecording {
  name: string;
  refusal: RecordingRefusal;
}

/** Why a file of a start-screen drop with a recording in it was not loaded (card 19.1). */
export const NOT_LOADED = {
  screenshot: "В броске была запись прохода: она открыта в окне импорта, скриншоты загрузите отдельно",
  recording: "Открыта первая запись по имени: эту импортируйте отдельно",
} as const;

/** Whether a file name is a recording. */
export const isRecordingName = (name: string) => name.toLowerCase().endsWith(RECORDING_SUFFIX);

/**
 * Sorts the files of a drop by name, recordings apart.
 *
 * @param files - The files dropped.
 * @returns The recordings and the rest, each in the order of their names.
 */
export function splitDrop(files: readonly File[]): { recordings: File[]; rest: File[] } {
  const sorted = files.slice().sort((a, b) => naturalCompare(a.name, b.name));
  return {
    recordings: sorted.filter((f) => isRecordingName(f.name)),
    rest: sorted.filter((f) => !isRecordingName(f.name)),
  };
}

/**
 * The lines of the upload report for a start-screen drop with a recording in it (card 19.1).
 *
 * @param files - The files dropped.
 * @returns `null` — no recording in the drop: the screenshots load as before; else the recording to open and the
 *   report rows of the files that were not loaded.
 */
export function startDrop(files: readonly File[]): { recording: File; refused: RefusedFile[] } | null {
  const { recordings, rest } = splitDrop(files);
  const [recording, ...others] = recordings;
  if (!recording) return null;
  const row = (f: File, reason: string): RefusedFile => ({
    name: f.name, size: sizeLabel(f.size), reason, after: null,
  });
  return {
    recording,
    refused: [...rest.map((f) => row(f, NOT_LOADED.screenshot)), ...others.map((f) => row(f, NOT_LOADED.recording))],
  };
}

/**
 * The file a drop on the canvas or the tree imports (card 19.3): the first recording by name; with none — the first
 * file, which the import refuses with its reason.
 *
 * @param files - The files dropped.
 * @returns The file, or `null` for an empty drop.
 */
export function dropFile(files: readonly File[]): File | null {
  const { recordings, rest } = splitDrop(files);
  return recordings[0] ?? rest[0] ?? null;
}

/**
 * Whether every file of a drag in progress is an image: then the canvas takes it as before (card 4.20). The browser
 * gives the types of the files during the drag, not their names, so anything else may be a recording (card 19.3).
 *
 * @param items - `dataTransfer.items` of the drag.
 * @returns `true` for a drag of images only.
 */
export function imagesOnly(items: DataTransferItemList | readonly { kind: string; type: string }[]): boolean {
  const list = Array.from(items as ArrayLike<{ kind: string; type: string }>).filter((i) => i.kind === "file");
  return list.length > 0 && list.every((i) => i.type.startsWith("image/"));
}

/**
 * The entries of the import and what they lead to.
 *
 * @param read - Opens a recording by its content; the archive reader by default.
 * @returns The opened recording, the refusal, and the actions.
 */
export function useRecordingEntry(read: (f: File) => ReturnType<typeof openRecording> = openRecording) {
  const [opened, setOpened] = useState<OpenedRecording | null>(null);
  const [refused, setRefused] = useState<RefusedRecording | null>(null);
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const turn = useRef(0);

  /** Checks a file and opens it, or tells why not. */
  const open = useCallback(async (file: File) => {
    const mine = ++turn.current;
    setRefused(null);
    const byName = fileRefusal(file.name);
    if (byName) { setRefused({ name: file.name, refusal: byName }); return; }
    setReading(true);
    try {
      const r = await read(file);
      if (mine !== turn.current) return;
      if (r.ok) setOpened({ name: file.name, archive: r.archive });
      else setRefused({ name: file.name, refusal: r.refusal });
    } finally {
      if (mine === turn.current) setReading(false);
    }
  }, [read]);

  /** A drop on the canvas or the tree. */
  const drop = useCallback((files: readonly File[]) => {
    const f = dropFile(files);
    if (f) void open(f);
  }, [open]);

  return {
    opened,
    refused,
    reading,
    /** The hidden file input of the import. */
    input,
    open,
    drop,
    /** «Импортировать запись прохода…»: the file chooser. */
    pick: () => input.current?.click(),
    /** «Выбрать другой файл» of the refusal window. */
    pickAnother: () => { setRefused(null); input.current?.click(); },
    closeRefused: () => setRefused(null),
    closeOpened: () => setOpened(null),
  };
}

/** What {@link useRecordingEntry} returns. */
export type RecordingEntry = ReturnType<typeof useRecordingEntry>;
