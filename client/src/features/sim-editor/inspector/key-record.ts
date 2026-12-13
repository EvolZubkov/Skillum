/**
 * @module features/sim-editor/inspector/key-record
 * @description What «Записать» of a key binding does with a key press (plan Э4, decisions Э4-11, Э4-21; cards 7.1,
 * 7.10). The combination is normalised by the very rule of the player (`comboOf`), so a combination recorded in the
 * window is the one the player recognises: modifiers Ctrl, Alt, Shift, Meta, then the physical key (`Ctrl+S` on a
 * Russian layout too, `Escape`, `Shift+F10`). A lone modifier waits; a combination the browser keeps («не
 * отменяются», decision 68) is not taken and the recording goes on; any other — Esc included, it is an ordinary
 * combination of a scenario — is taken.
 */
import { comboOf } from "@shared/sim/player";
import { RESERVED_COMBOS } from "../keymap";

/** The hint under «Сочетание» while recording (card 7.10). */
export const RECORD_HINT =
  "Нажмите клавиши так, как их нажмёт участник. Записывается первое нажатие с клавишей, кроме Ctrl, Shift и Alt, — в том числе Esc";
/** The placeholder of the recording field (card 7.10). */
export const RECORD_PLACEHOLDER = "Нажмите сочетание клавиш…";
/** The error of a combination the browser keeps (decision Э4-21). */
export const RESERVED_ERROR = "Браузер не отдаёт это сочетание странице";

/** What a key press gives to the recording. */
export type RecordOutcome =
  /** A lone modifier or a key the player does not know: the recording waits. */
  | { kind: "wait" }
  /** A combination the browser keeps: not written, the recording goes on. */
  | { kind: "reserved"; keys: string }
  /** The combination to write. */
  | { kind: "keys"; keys: string };

/**
 * What a key press gives to the recording.
 *
 * @param e - The key event.
 * @returns The outcome.
 */
export function recordKey(e: Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">): RecordOutcome {
  const keys = comboOf(e as KeyboardEvent);
  if (!keys) return { kind: "wait" };
  if (RESERVED_COMBOS.includes(keys)) return { kind: "reserved", keys };
  return { kind: "keys", keys };
}

/**
 * The keys of a combination, as the field shows them one by one.
 *
 * @param keys - The combination.
 * @returns The parts.
 */
export function keyParts(keys: string): string[] {
  return keys.split("+").map((k) => k.trim()).filter(Boolean);
}

/**
 * The error of a combination the scene has already (decision Э4-21).
 *
 * @param keys - The combination.
 * @returns The text.
 */
export const takenError = (keys: string) => `На сцене уже есть ${keys}`;
