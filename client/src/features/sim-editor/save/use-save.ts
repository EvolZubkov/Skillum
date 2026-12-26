/**
 * @module features/sim-editor/save/use-save
 * @description The server side of the editor window (plan Э2, task 8; cards 13.3–13.10): saving the
 * draft from the revision the window started from, publishing it, returning the published version,
 * the autosave of unsaved edits (on the server, and in this browser while the server cannot be
 * reached), the restore banner of an autosave left by a closed window, the version conflict, closing
 * the window, loading a scenario from a file and exporting the window's document.
 *
 * Every change of the document goes through the window's reducer as a named edit, so returning the
 * published version, restoring an autosave, loading a file and loading the saved version are undone
 * by Ctrl+Z like any other edit.
 *
 * The draft marks of imports (plan of the recording import, stage И2, task Р12) go with the save and the autosave —
 * the active ones only — and come back with the saved version and the restored autosave. A publication and the
 * return of the published version leave none: the server deletes the draft row, the marks with it.
 */
import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import type { Scenario } from "@shared/sim/contract";
import { asScenario } from "@shared/sim/upgrade";
import type { EditorAction } from "../document/editor-state";
import { pruneMarks, readMarks, type ImportMark } from "../recording/marks";
import { stagedNotice, withStagedScenes } from "../document/stages";
import {
  DraftRequestError,
  OfflineError,
  buildArchive,
  clearAutosave,
  publishDraft,
  readArchive,
  readDraft,
  revertDraft,
  saveDraft,
  writeAutosave,
  type DraftConflict,
  type DraftView,
} from "./api";
import {
  AUTOSAVE_DELAY_MS,
  browserStorage,
  clearLocalAutosave,
  pickAutosave,
  readLocalAutosave,
  writeLocalAutosave,
} from "./autosave";

/** Labels of the edits this module makes, as the undo tips name them. */
export const EDIT_LABELS = {
  revert: "Вернуть опубликованную версию",
  restore: "Восстановить автокопию",
  loadFile: "Загрузить из файла",
  loadSaved: "Загрузить сохранённую версию",
} as const;

/** The autosave offered by the restore banner (card 13.6). */
export interface OfferedAutosave {
  scenario: unknown;
  at: string | null;
  /** The draft marks of imports kept with it; none for a copy kept in this browser. */
  marks: ImportMark[];
}

/** A file read for the window, waiting for the author's answer (cards 13.9, 13.10). */
export type LoadedFile =
  | { ok: true; name: string; scenario: Scenario }
  | { ok: false; name: string; errors: string[] };

/** What a failure tells the author: a short title and the reason. */
export interface SaveFailure {
  title: string;
  description: string;
}

/** Inputs of {@link useSave}. */
export interface UseSaveInput {
  questionId: string;
  /** What the window read when it opened. */
  view: DraftView;
  /** The window's document. */
  present: Scenario;
  /** The window's draft marks of imports. */
  marks?: ImportMark[];
  /** The document has edits not saved as the draft. */
  dirty: boolean;
  dispatch: Dispatch<EditorAction>;
  /** Tells the author about a failure the window does not draw itself. */
  onFailure: (f: SaveFailure) => void;
  /** Tells the author what the window changed in a document it opened (scenes put into a stage, decision К6). */
  onNotice?: (text: string) => void;
}

/** No draft marks: one list, so a window without imports never looks changed. */
const NO_MARKS: ImportMark[] = [];

/** The server state of the window. */
export interface ServerFacts {
  revision: number;
  hasDraft: boolean;
  savedAt: string | null;
  everPublished: boolean;
  publishedAt: string | null;
  offline: boolean;
}

/**
 * The text of a refused request.
 *
 * @param e - The error.
 * @returns The text.
 */
function reasonOf(e: unknown): string {
  if (e instanceof OfflineError) return "Нет связи с сервером";
  if (e instanceof DraftRequestError) {
    const errors = Array.isArray(e.body.errors) ? (e.body.errors as unknown[]).map(String) : [];
    return errors.length ? errors.join("; ") : e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

/**
 * Saves a file the browser holds.
 *
 * @param blob - The bytes.
 * @param name - The file name.
 */
function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * Closes the tab of the window; a tab the browser will not close goes to the question list.
 */
function closeTab(): void {
  window.close();
  setTimeout(() => {
    if (!window.closed) window.location.assign("/author/content");
  }, 200);
}

/**
 * The server side of the editor window.
 *
 * @param input - The question, what was read, the document and the reducer.
 * @returns The server state and the actions on it.
 */
export function useSave(input: UseSaveInput) {
  const { questionId, view, present, dirty, dispatch, onFailure, onNotice } = input;
  const marks = input.marks ?? NO_MARKS;
  const storage = browserStorage();

  const [facts, setFacts] = useState<ServerFacts>(() => ({
    revision: view.revision,
    hasDraft: !view.published,
    savedAt: view.savedAt,
    everPublished: view.everPublished,
    publishedAt: view.publishedAt,
    offline: false,
  }));
  const patch = useCallback((p: Partial<ServerFacts>) => setFacts((f) => ({ ...f, ...p })), []);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState<OfferedAutosave | null>(() => {
    const offered = pickAutosave(view.autosave, readLocalAutosave(storage, questionId));
    if (!offered) return null;
    const marks = offered.local ? [] : readMarks(view.autosave?.importMarks);
    return { scenario: offered.scenario, at: offered.at, marks };
  });
  const [conflict, setConflict] = useState<DraftConflict | null>(null);
  const [askClose, setAskClose] = useState(false);
  const [askRevert, setAskRevert] = useState(false);
  const [loaded, setLoaded] = useState<LoadedFile | null>(null);
  const leaving = useRef(false);
  const failure = useRef(onFailure);
  const notice = useRef(onNotice);
  notice.current = onNotice;
  /** A document the window opens, with its scenes without a stage put into the first stage (decision К6). */
  const opened = useCallback((doc: Scenario): Scenario => {
    const r = withStagedScenes(doc);
    if (!r) return doc;
    notice.current?.(stagedNotice(r));
    return r.scenario;
  }, []);
  failure.current = onFailure;

  /** Writes the autosave: to the server, else to this browser. */
  const writeAuto = useCallback(async (doc: Scenario, withMarks: readonly ImportMark[]) => {
    try {
      await writeAutosave(questionId, doc, pruneMarks(doc, withMarks));
      clearLocalAutosave(storage, questionId);
      patch({ offline: false });
    } catch (e) {
      if (e instanceof OfflineError) {
        writeLocalAutosave(storage, questionId, doc);
        patch({ offline: true });
      }
    }
  }, [questionId, storage, patch]);

  // The autosave after the last edit; none while the restore banner is up (decision Э2-18).
  useEffect(() => {
    if (!dirty || banner) return;
    const t = setTimeout(() => void writeAuto(present, marks), AUTOSAVE_DELAY_MS);
    return () => clearTimeout(t);
  }, [present, marks, dirty, banner, writeAuto]);

  // Back online: the edits kept in this browser go to the server.
  useEffect(() => {
    const onOnline = () => {
      if (dirty && !banner) void writeAuto(present, marks);
      else void readDraft(questionId).then(() => patch({ offline: false }), () => undefined);
    };
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, [dirty, banner, present, marks, questionId, writeAuto, patch]);

  // Leaving the page with unsaved edits asks first.
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (e: BeforeUnloadEvent) => {
      if (leaving.current) return;
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  /**
   * Answers a refused request: the conflict dialog, the offline state or a message.
   *
   * @param e - The error.
   * @param title - What failed.
   */
  const refused = useCallback((e: unknown, title: string) => {
    if (e instanceof DraftRequestError && e.status === 409) {
      setConflict({
        revision: Number(e.body.revision ?? 0),
        savedBy: (e.body.savedBy as DraftConflict["savedBy"]) ?? null,
        savedAt: (e.body.savedAt as string | null) ?? null,
      });
      return;
    }
    if (e instanceof OfflineError) {
      patch({ offline: true });
      writeLocalAutosave(storage, questionId, present);
      return;
    }
    failure.current({ title, description: reasonOf(e) });
  }, [patch, storage, questionId, present]);

  /** «Сохранить»: the window's document becomes the draft (decision 102: errors do not stop it). */
  const save = useCallback(async (): Promise<boolean> => {
    if (busy) return false;
    const doc = present;
    const sent = marks;
    setBusy(true);
    try {
      const r = await saveDraft(questionId, doc, facts.revision, pruneMarks(doc, sent));
      dispatch({ type: "saved", scenario: doc, marks: sent });
      clearLocalAutosave(storage, questionId);
      patch({ revision: r.revision, savedAt: r.savedAt, hasDraft: true, offline: false });
      return true;
    } catch (e) {
      refused(e, "Сценарий не сохранён");
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, present, marks, questionId, facts.revision, dispatch, storage, patch, refused]);

  /** «Опубликовать»: the saved draft becomes what participants get. */
  const publish = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await publishDraft(questionId, facts.revision);
      dispatch({ type: "marks", marks: [], saved: true });
      const after = await readDraft(questionId);
      patch({ hasDraft: false, everPublished: true, publishedAt: after.publishedAt ?? new Date().toISOString(), revision: after.revision, offline: false });
    } catch (e) {
      refused(e, "Сценарий не опубликован");
    } finally {
      setBusy(false);
    }
  }, [busy, questionId, facts.revision, dispatch, patch, refused]);

  /** «Вернуть опубликованную версию»: the draft and the autosave go, the published version comes back as an edit. */
  const revert = useCallback(async () => {
    setAskRevert(false);
    setBusy(true);
    try {
      await revertDraft(questionId);
      clearLocalAutosave(storage, questionId);
      const after = await readDraft(questionId);
      const published = asScenario(after.scenario as never);
      const shown = opened(published);
      dispatch({ type: "apply", label: EDIT_LABELS.revert, run: () => shown });
      dispatch({ type: "marks", marks: [], saved: true });
      dispatch({ type: "saved", scenario: published });
      patch({ hasDraft: false, savedAt: null, revision: after.revision, offline: false });
    } catch (e) {
      refused(e, "Опубликованная версия не возвращена");
    } finally {
      setBusy(false);
    }
  }, [questionId, storage, dispatch, patch, refused, opened]);

  /** «Восстановить»: the autosave replaces the edits of this session (Ctrl+Z returns them). */
  const restore = useCallback(() => {
    if (!banner) return;
    try {
      const doc = opened(asScenario(banner.scenario as never));
      dispatch({ type: "apply", label: EDIT_LABELS.restore, run: () => doc });
      dispatch({ type: "marks", marks: banner.marks });
      setBanner(null);
    } catch (e) {
      failure.current({ title: "Автокопию не восстановить", description: reasonOf(e) });
    }
  }, [banner, dispatch, opened]);

  /** «Удалить»: the old autosave is erased; writing the autosave resumes. */
  const dropAutosave = useCallback(async () => {
    setBanner(null);
    clearLocalAutosave(storage, questionId);
    try {
      await clearAutosave(questionId);
    } catch (e) {
      if (!(e instanceof OfflineError)) failure.current({ title: "Автокопия не удалена", description: reasonOf(e) });
    }
  }, [storage, questionId]);

  /** «Скачать мою версию» and «Файл › Выгрузить»: the window's document, unsaved edits included (decision 92). */
  const exportFile = useCallback(async () => {
    try {
      const { blob, name } = await buildArchive(questionId, present);
      download(blob, name);
    } catch (e) {
      failure.current({ title: "Архив не собран", description: reasonOf(e) });
    }
  }, [questionId, present]);

  /** «Загрузить сохранённую версию» of the conflict: the saved draft replaces the window's document. */
  const loadSaved = useCallback(async () => {
    try {
      const after = await readDraft(questionId);
      const doc = asScenario(after.scenario as never);
      const shown = opened(doc);
      dispatch({ type: "apply", label: EDIT_LABELS.loadSaved, run: () => shown });
      dispatch({ type: "marks", marks: readMarks(after.importMarks), saved: true });
      dispatch({ type: "saved", scenario: doc });
      patch({ revision: after.revision, savedAt: after.savedAt, hasDraft: !after.published, offline: false });
      setConflict(null);
    } catch (e) {
      failure.current({ title: "Сохранённая версия не загружена", description: reasonOf(e) });
    }
  }, [questionId, dispatch, patch, opened]);

  /** Reads a chosen file for the window; nothing on the server changes (decision Э2-10). */
  const readFile = useCallback(async (file: File) => {
    try {
      const r = await readArchive(questionId, file);
      if (r.ok && r.scenario) {
        setLoaded({ ok: true, name: file.name, scenario: asScenario(r.scenario as never) });
      } else {
        setLoaded({ ok: false, name: file.name, errors: r.errors.length ? r.errors : ["Файл не прочитан"] });
      }
    } catch (e) {
      setLoaded({ ok: false, name: file.name, errors: [reasonOf(e)] });
    }
  }, [questionId]);

  /** «Заменить»: the file's scenario becomes unsaved edits (Ctrl+Z returns the former one). */
  const replaceWithFile = useCallback(() => {
    if (!loaded?.ok) return;
    const doc = opened(loaded.scenario);
    dispatch({ type: "apply", label: EDIT_LABELS.loadFile, run: () => doc });
    setLoaded(null);
  }, [loaded, dispatch, opened]);

  /** «Файл › Закрыть»: asks first when there are unsaved edits (card 13.4). */
  const requestClose = useCallback(() => {
    if (dirty) setAskClose(true);
    else { leaving.current = true; closeTab(); }
  }, [dirty]);

  /** «Не сохранять»: the edits and their autosave go. */
  const closeWithoutSaving = useCallback(async () => {
    setAskClose(false);
    leaving.current = true;
    clearLocalAutosave(storage, questionId);
    try { await clearAutosave(questionId); } catch { /* the window closes anyway */ }
    closeTab();
  }, [storage, questionId]);

  /** «Сохранить» of the close question: closes only when saved. */
  const saveAndClose = useCallback(async () => {
    setAskClose(false);
    if (await save()) { leaving.current = true; closeTab(); }
  }, [save]);

  return {
    facts,
    busy,
    save,
    publish,
    banner,
    restore,
    dropAutosave,
    conflict,
    closeConflict: () => setConflict(null),
    exportFile,
    loadSaved,
    askRevert,
    openRevert: () => setAskRevert(true),
    closeRevert: () => setAskRevert(false),
    revert,
    loaded,
    readFile,
    replaceWithFile,
    closeLoaded: () => setLoaded(null),
    askClose,
    requestClose,
    cancelClose: () => setAskClose(false),
    closeWithoutSaving,
    saveAndClose,
  };
}

/** What {@link useSave} returns. */
export type SaveApi = ReturnType<typeof useSave>;
