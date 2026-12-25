/**
 * @module features/sim-editor/recording/__tests__/visits.test
 * @description Task Р4 of the recording import: visits rebuilt from `events[].frame` (decision 4, card 19.31), how a
 * visit came — action, by itself, across a pause (decision 18, cards 19.36 and 19.37), pause rows and parts by frame
 * size with the 2 % tolerance (card 19.46).
 */
import { describe, expect, it } from "vitest";
import type { RecEvent, RecFrame, Recording } from "../schema";
import { passageOf, sameSize, visitsOfFrame } from "../visits";
import { sampleRecording } from "./sample";

type FrameSpec = { id: number; t: number; w?: number; h?: number };

/** A recording of the given frames and events on top of the sample. */
function rec(frames: FrameSpec[], events: RecEvent[], patch: Partial<Recording> = {}): Recording {
  const base = sampleRecording();
  const f0 = base.frames[0];
  const list: RecFrame[] = frames.map((f) => ({
    ...f0,
    id: f.id,
    t: f.t,
    file: `frames/${f.id}.png`,
    size: { w: f.w ?? 1920, h: f.h ?? 1200 },
  }));
  return { ...base, frames: list, events, ...patch };
}

const click = (t: number, frame: number): RecEvent => ({
  t, type: "click", button: "left", double: false, x: 10, y: 10, inside: true, frame,
});
const key = (t: number, frame: number): RecEvent => ({ t, type: "key", keys: "Enter", frame });

describe("посещения", () => {
  it("каждый новый кадр — первое посещение, события — у посещения своего кадра", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 1000 }, { id: 3, t: 2000 }], [click(500, 1), key(1500, 2)]));
    expect(p.visits.map((v) => [v.frame, v.t, v.first, v.events])).toEqual([
      [1, 0, true, [0]],
      [2, 1000, true, [1]],
      [3, 2000, true, []],
    ]);
    expect(p.visits.map((v) => v.cause)).toEqual([
      { kind: "start" },
      { kind: "action", event: 0 },
      { kind: "action", event: 1 },
    ]);
  });

  it("событие на прежнем кадре — возврат: посещение без своего кадра", () => {
    const events = [click(500, 1), click(1500, 2), click(2500, 1), key(2700, 1)];
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 1000 }, { id: 3, t: 3000 }], events));
    expect(p.visits.map((v) => [v.frame, v.t, v.first, v.events])).toEqual([
      [1, 0, true, [0]],
      [2, 1000, true, [1]],
      [1, 2500, false, [2, 3]],
      [3, 3000, true, []],
    ]);
    expect(p.visits[2].cause).toEqual({ kind: "action", event: 1 });
    expect(p.visits[3].cause).toEqual({ kind: "action", event: 3 });
    expect(visitsOfFrame(p, 1).map((v) => v.index)).toEqual([0, 2]);
  });

  it("возврат, после которого ничего не было, посещения не даёт", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 1000 }], [click(500, 1), click(1500, 2)]));
    expect(p.visits.map((v) => v.frame)).toEqual([1, 2]);
  });

  it("«Снять» на снятом экране — возврат", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 1000 }], [click(500, 1), { t: 2000, type: "mark", frame: 1 }]));
    expect(p.visits.map((v) => [v.frame, v.first])).toEqual([[1, true], [2, true], [1, false]]);
    expect(p.visits[2].cause).toEqual({ kind: "time", delayMs: 1000 });
  });

  it("события без кадра и до первого кадра — у текущего посещения", () => {
    const outside: RecEvent = { t: 1200, type: "click", button: "left", double: false, x: -5, y: -5, inside: false };
    const p = passageOf(rec([{ id: 1, t: 100 }, { id: 2, t: 1000 }], [key(50, 1), outside, click(500, 1)]));
    expect(p.visits[0].events).toEqual([0, 2]);
    expect(p.visits[1].events).toEqual([1]);
  });

  it("порядок времени, а не порядок в файле; кадр раньше события в тот же миг", () => {
    const text: RecEvent = { t: 300, type: "text", end: 900, length: 4, frame: 1 };
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 1000 }], [click(1000, 2), text]));
    expect(p.visits.map((v) => [v.frame, v.events])).toEqual([[1, [1]], [2, [0]]]);
    expect(p.visits[1].cause).toEqual({ kind: "action", event: 1 });
  });

  it("событие с несуществующим кадром — строка отчёта, событие у текущего посещения", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }], [click(500, 9)]));
    expect(p.visits.map((v) => v.events)).toEqual([[0]]);
    expect(p.notes).toEqual([{ kind: "unknown-frame", event: 0, frame: 9 }]);
  });
});

describe("экран сменился сам", () => {
  it("без действия — переход по времени между посещениями", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 1000 }, { id: 3, t: 3000 }], [click(500, 1)]));
    expect(p.timeRule).toBe(true);
    expect(p.visits[2].cause).toEqual({ kind: "time", delayMs: 2000 });
  });

  it("без кликов или клавиш в signals и на Wayland — причина неизвестна", () => {
    const frames = [{ id: 1, t: 0 }, { id: 2, t: 1000 }];
    const noKeys = passageOf(rec(frames, [], { signals: ["settle", "click"] }));
    expect(noKeys.timeRule).toBe(false);
    expect(noKeys.visits[1].cause).toEqual({ kind: "unknown" });
    const base = sampleRecording();
    const wayland = passageOf(rec(frames, [], { capture: { ...base.capture, mode: "reduced" } }));
    expect(wayland.visits[1].cause).toEqual({ kind: "unknown" });
  });
});

describe("паузы", () => {
  const pause = (t: number): RecEvent => ({ t, type: "pause" });
  const resume = (t: number): RecEvent => ({ t, type: "resume" });

  it("переход через паузу — задержка до паузы, не меньше 1 с; строка паузы", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 9000 }], [click(500, 1), pause(3000), resume(8000)]));
    expect(p.pauses).toEqual([{ t: 3000, end: 8000, afterVisit: 0 }]);
    expect(p.visits[1].cause).toEqual({ kind: "pause", delayMs: 3000, pause: 0 });
    const short = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 9000 }], [pause(300), resume(8000)]));
    expect(short.visits[1].cause).toEqual({ kind: "pause", delayMs: 1000, pause: 0 });
  });

  it("действие после «Продолжить» — переход по действию", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 9000 }], [pause(3000), resume(8000), click(8500, 1)]));
    expect(p.visits[1].cause).toEqual({ kind: "action", event: 2 });
    expect(p.pauses).toHaveLength(1);
  });

  it("пауза на экране, который после неё тот же, — строка есть, перехода нет", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 9000 }], [pause(1000), resume(2000), click(8500, 1)]));
    expect(p.pauses).toEqual([{ t: 1000, end: 2000, afterVisit: 0 }]);
    expect(p.visits[1].cause.kind).toBe("action");
  });

  it("пауза до первого кадра и после последнего строки не даёт; повторная пауза не открывает вторую", () => {
    const p = passageOf(
      rec([{ id: 1, t: 1000 }, { id: 2, t: 9000 }], [pause(10), resume(500), click(1500, 1), pause(9500), pause(9600)]),
    );
    expect(p.pauses).toEqual([]);
  });

  it("несколько пауз — строка на каждую", () => {
    const events = [pause(1000), resume(2000), click(2500, 1), pause(5000), resume(6000)];
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 3000 }, { id: 3, t: 7000 }], events));
    expect(p.pauses.map((x) => x.afterVisit)).toEqual([0, 1]);
    expect(p.visits[2].cause).toEqual({ kind: "pause", delayMs: 2000, pause: 1 });
  });
});

describe("части", () => {
  const target = (t: number): RecEvent => ({ t, type: "target", target: "window", title: "Окно" });

  it("кадры другого размера — своя часть; возврат к прежнему размеру — снова часть", () => {
    const frames = [
      { id: 1, t: 0 },
      { id: 2, t: 1000 },
      { id: 3, t: 2000, w: 1280, h: 900 },
      { id: 4, t: 3000, w: 1280, h: 900 },
      { id: 5, t: 4000 },
    ];
    const p = passageOf(rec(frames, [target(1800), target(3800)]));
    expect(p.parts.map((x) => [x.size, x.firstVisit, x.lastVisit, x.target])).toEqual([
      [{ w: 1920, h: 1200 }, 0, 1, false],
      [{ w: 1280, h: 900 }, 2, 3, true],
      [{ w: 1920, h: 1200 }, 4, 4, true],
    ]);
    expect(p.visits.map((v) => v.part)).toEqual([0, 0, 1, 1, 2]);
    expect(p.notes).toEqual([]);
  });

  it("отличие меньше 2 % по каждой стороне — та же часть; смена размера без смены цели — тоже часть", () => {
    const frames = [{ id: 1, t: 0 }, { id: 2, t: 1000, w: 1950, h: 1210 }, { id: 3, t: 2000, w: 1000, h: 1200 }];
    const p = passageOf(rec(frames, []));
    expect(p.parts.map((x) => [x.firstVisit, x.lastVisit, x.target])).toEqual([[0, 1, false], [2, 2, false]]);
    expect(sameSize({ w: 1000, h: 1000 }, { w: 1019, h: 981 })).toBe(true);
    expect(sameSize({ w: 1000, h: 1000 }, { w: 1020, h: 1000 })).toBe(false);
  });

  it("смена цели на окно того же размера — строка отчёта", () => {
    const p = passageOf(rec([{ id: 1, t: 0 }, { id: 2, t: 2000 }], [target(1500)]));
    expect(p.parts).toHaveLength(1);
    expect(p.notes).toEqual([{ kind: "target-same-size", t: 1500 }]);
  });
});
