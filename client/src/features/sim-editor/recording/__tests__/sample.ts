/**
 * @module features/sim-editor/recording/__tests__/sample
 * @description A recording description for the tests of the recording import: every field of format version 1 and an
 * event of every kind, so a check that misses a branch of the schema is caught.
 */
import type {
  RecClick,
  RecFrame,
  RecKey,
  RecMark,
  RecPause,
  RecTargetChange,
  RecText,
  RecWheel,
  Recording,
} from "../schema";

/**
 * A full description of a three-frame recording of a window.
 *
 * @returns A fresh object each call: tests mutate it.
 */
export function sampleRecording(): Recording {
  const frame = (id: number, t: number, trigger: Recording["frames"][number]["trigger"]) => ({
    id,
    file: `frames/${String(id).padStart(4, "0")}.png`,
    t,
    trigger,
    size: { w: 1280, h: 800 },
    windows: [{ kind: "main" as const, rect: { x: 0, y: 0, w: 1280, h: 800 } }],
    overflow: false,
    obscured: [],
    title: "СЭД · Рабочий стол",
  });
  return {
    format: "skillum.sim-recording",
    version: 1,
    recorder: "0.3.0",
    createdAt: "2026-12-25T10:00:00+03:00",
    name: "регистрация-входящего",
    platform: { os: "Windows 11", session: "win32", python: "3.12.4" },
    capture: { target: "window", title: "СЭД · Рабочий стол", dpr: 1.25, mode: "full", text: true },
    signals: ["settle", "timer", "click", "key", "hotkey"],
    frames: [
      frame(1, 0, "start"),
      { ...frame(2, 1500, "click"), obscured: [{ x: 10, y: 10, w: 100, h: 40 }] },
      { ...frame(3, 4200, "key"), windows: [], overflow: true },
    ],
    events: [
      { t: 900, type: "click", button: "left", double: false, x: 120, y: 64, inside: true, frame: 1 },
      { t: 1800, type: "wheel", dx: 0, dy: -120, x: 600, y: 400, inside: true, frame: 2 },
      { t: 2000, type: "text", end: 3100, length: 12, value: "Вх-2026/1245", frame: 2 },
      { t: 3200, type: "key", keys: "Ctrl+S", frame: 2 },
      { t: 3300, type: "pause" },
      { t: 3900, type: "resume" },
      { t: 4000, type: "mark", frame: 3 },
      { t: 4100, type: "target", target: "window", title: "СЭД · Входящие документы" },
    ],
  };
}

/**
 * Every key of a type, each marked required (true) or optional (false). `Record<keyof T, …>` makes the compiler
 * demand the whole list, so a field added to a type and forgotten here fails `npm run check`.
 */
export type Keys<T> = Record<keyof T, boolean>;

/** The keys of the root, the capture, the frame and each event kind; `schema.test` compares them with the schema. */
export const SHAPE_KEYS = {
  recording: {
    format: true, version: true, recorder: true, createdAt: true, name: true, platform: true, capture: true,
    signals: true, frames: true, events: true,
  } satisfies Keys<Recording>,
  capture: { target: true, title: false, dpr: true, mode: true, text: true } satisfies Keys<Recording["capture"]>,
  frame: {
    id: true, file: true, t: true, trigger: true, size: true, windows: true, overflow: true, obscured: true,
    title: false,
  } satisfies Keys<RecFrame>,
  click: {
    t: true, type: true, button: true, double: true, x: true, y: true, inside: true, frame: false,
  } satisfies Keys<RecClick>,
  wheel: { t: true, type: true, dx: true, dy: true, x: true, y: true, inside: true, frame: false } satisfies Keys<RecWheel>,
  key: { t: true, type: true, keys: true, frame: false } satisfies Keys<RecKey>,
  text: { t: true, type: true, end: true, length: true, value: false, frame: false } satisfies Keys<RecText>,
  pause: { t: true, type: true } satisfies Keys<RecPause>,
  mark: { t: true, type: true, frame: true } satisfies Keys<RecMark>,
  target: { t: true, type: true, target: true, title: false } satisfies Keys<RecTargetChange>,
};
