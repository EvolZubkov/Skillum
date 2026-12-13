/**
 * @module features/sim-editor/window/save-status
 * @description The save and publication state of the editor window (subsection 5.1, decision 102): the
 * line of the status bar with its icon, and whether «Сохранить» and «Опубликовать» are open, with the
 * tip that says why not. «Сохранить» writes the draft and works with check errors too; «Опубликовать»
 * turns the saved draft into the version tests deliver and needs a saved draft without errors.
 */

/** What the status depends on. */
export interface SaveFacts {
  /** The window holds edits not saved as the draft. */
  dirty: boolean;
  /** The server cannot be reached. */
  offline: boolean;
  /** A saved draft differs from the published version. */
  hasDraft: boolean;
  /** When the draft was saved; ISO time. */
  savedAt: string | null;
  /** The scenario has a published version. */
  everPublished: boolean;
  /** When the published version was published, if known; ISO time. */
  publishedAt: string | null;
  /** Check errors of the window's document. */
  errors: number;
}

/** The icon of the status line, a lucide name. */
export type SaveIcon = "cloud-check" | "circle-dot" | "cloud-upload" | "cloud-off";

/** The state the status bar and the toolbar show. */
export interface SaveStatus {
  icon: SaveIcon;
  text: string;
  canSave: boolean;
  /** The tip of «Сохранить». */
  saveHint: string;
  canPublish: boolean;
  /** The tip of «Опубликовать». */
  publishHint: string;
}

/**
 * A time as the status line shows it: `14:05` today, `12.12 14:05` another day of the year, with the
 * year otherwise.
 *
 * @param iso - The time.
 * @param now - The present moment.
 * @returns The label, or an empty string for no time.
 */
export function timeLabel(iso: string | null, now: Date = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return hm;
  const dm = `${two(d.getDate())}.${two(d.getMonth() + 1)}`;
  return d.getFullYear() === now.getFullYear() ? `${dm} ${hm}` : `${dm}.${d.getFullYear()} ${hm}`;
}

/**
 * Joins the parts of a status line with « · », dropping empty ones.
 *
 * @param parts - The parts.
 * @returns The line.
 */
const dots = (...parts: string[]) => parts.filter(Boolean).join(" · ");

/**
 * The save and publication state.
 *
 * @param f - The facts.
 * @param now - The present moment, for time labels.
 * @returns The state.
 */
export function saveStatus(f: SaveFacts, now: Date = new Date()): SaveStatus {
  const saved = timeLabel(f.savedAt, now);
  const published = timeLabel(f.publishedAt, now);
  let icon: SaveIcon;
  let text: string;
  if (f.offline) {
    icon = "cloud-off";
    text = "Нет связи: сохранить нельзя, изменения в автокопии этого браузера";
  } else if (f.dirty) {
    icon = "circle-dot";
    text = f.everPublished ? "Есть несохранённые изменения" : "Есть несохранённые изменения · не опубликовано";
  } else if (f.hasDraft) {
    icon = "cloud-upload";
    const audience = f.everPublished ? ` — участники видят версию${published ? ` от ${published}` : " прежнюю"}` : "";
    text = `${dots("Сохранено", saved, "не опубликовано")}${audience}`;
  } else {
    icon = "cloud-check";
    text = dots("Сохранено", published, "опубликовано", published);
  }
  const canSave = f.dirty && !f.offline;
  const saveHint = canSave ? "Сохранить (Ctrl+S)" : f.offline ? "Нет связи с сервером" : "Изменений нет";
  const canPublish = !f.offline && !f.dirty && f.hasDraft && f.errors === 0;
  let publishHint: string;
  if (canPublish) publishHint = "Опубликовать (Ctrl+Shift+S)";
  else if (f.offline) publishHint = "Нет связи с сервером";
  else if (f.errors > 0 && (f.hasDraft || !f.everPublished)) publishHint = "Исправьте ошибки, чтобы опубликовать";
  else if (f.dirty) publishHint = "Сначала сохраните изменения";
  else publishHint = "Неопубликованных изменений нет";
  return { icon, text, canSave, saveHint, canPublish, publishHint };
}

/**
 * A moment as the restore banner names it: «17.10, 14:07» (card 13.6).
 *
 * @param iso - The time.
 * @returns The label, or an empty string for no time.
 */
export function stampLabel(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}, ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * The Russian plural of a word with its count: `plural(3, ["сцена", "сцены", "сцен"])` → «3 сцены».
 *
 * @param n - The count.
 * @param forms - The forms for 1, 2–4 and 5–20.
 * @returns The count with the word.
 */
export function plural(n: number, forms: readonly [string, string, string]): string {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return `${n} ${forms[0]}`;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return `${n} ${forms[1]}`;
  return `${n} ${forms[2]}`;
}
