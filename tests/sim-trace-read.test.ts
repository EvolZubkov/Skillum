/**
 * @module tests/sim-trace-read
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 1): reading a run's trace back from its chunks —
 * `shared/sim/trace-read`. Gluing without losses (the recorder's own chunks, out of order and repeated), a missing
 * chunk as a gap with its time span and an unknown scene after it, the truncated trace, the scene and state of every
 * event, damaged and foreign chunks.
 */
import { describe, it, expect } from "vitest";
import { ChunkBuilder, decodeTraceChunk, decodeTraceWire, type TraceChunk, type TraceEvent, type TraceHead, type TraceWireChunk } from "@shared/sim/trace-codec";
import { TraceRecorder } from "@shared/sim/trace";
import { isTraceChunk, readTrace } from "@shared/sim/trace-read";

const RUN = "2026-12-25T10:00:00.000Z";

const head: TraceHead = {
  startedAt: RUN,
  device: "desktop",
  deviceType: "desktop",
  stage: { w: 1920, h: 1080 },
  screen: { w: 1920, h: 1080 },
  window: { w: 1600, h: 900 },
  dpr: 1,
  pointer: "fine",
  hover: true,
  language: "ru-RU",
  rules: true,
};

/** A chunk of the given events. */
function chunk(seq: number, events: TraceEvent[], opts: { final?: boolean; truncated?: boolean; run?: string } = {}): TraceChunk {
  const b = new ChunkBuilder(opts.run ?? RUN, seq, seq === 0 ? head : undefined);
  for (const e of events) b.add(e);
  return b.build(opts.final === true, opts.truncated === true);
}

/** Record events through the real recorder, flushing after the given indexes; the chunks as JSON. */
async function recorded(events: TraceEvent[], flushAfter: number[]): Promise<TraceChunk[]> {
  let now = 0;
  const wires: TraceWireChunk[] = [];
  const rec = new TraceRecorder({
    run: RUN,
    head,
    now: () => now,
    send: (w) => wires.push(w),
    compress: false,
    setTimer: () => 1,
    clearTimer: () => undefined,
  });
  events.forEach((e, i) => {
    now = e.t;
    const { t: _t, ...rest } = e;
    rec.record(rest);
    if (flushAfter.includes(i)) rec.flush(false);
  });
  rec.flush(true);
  await rec.settled();
  return Promise.all(wires.map((w) => decodeTraceWire(w)));
}

const EVENTS: TraceEvent[] = [
  { t: 0, kind: "state", a: "inbox", b: "list,toolbar" },
  { t: 120, kind: "move", x: 100, y: 200 },
  { t: 400, kind: "move", x: 300, y: 260 },
  { t: 520, kind: "down", x: 300, y: 260, a: 0 },
  { t: 560, kind: "up", x: 300, y: 260, a: 0 },
  { t: 570, kind: "click", x: 300, y: 260 },
  { t: 600, kind: "state", a: "card", b: "corr,num,save" },
  { t: 900, kind: "focus", a: "num" },
  { t: 1000, kind: "keydown", a: "KeyB", b: "B", c: 1 },
  { t: 1100, kind: "value", a: "num", b: "B" },
  { t: 1500, kind: "move", x: 900, y: 700 },
  { t: 1800, kind: "state", a: "card", b: "corr,dialog,num,save" },
  { t: 2000, kind: "end", a: "success" },
];

describe("склейка кусков", () => {
  it("след записывающего модуля читается без потерь, в каком бы порядке ни пришли куски", async () => {
    const chunks = await recorded(EVENTS, [2, 6, 9]);
    expect(chunks.length).toBe(4);
    const shuffled = [chunks[2], chunks[0], chunks[3], chunks[1], chunks[2]];
    const read = readTrace(RUN, shuffled);
    // The same events decoded from one whole chunk are the reference.
    const whole = decodeTraceChunk(chunk(0, EVENTS, { final: true }));
    expect(read.events.map(({ scene: _s, state: _st, ...e }) => e)).toEqual(whole);
    expect(whole.length).toBe(EVENTS.length);
    expect(read.head).toEqual(head);
    expect(read.gaps).toEqual([]);
    expect(read.final).toBe(true);
    expect(read.complete).toBe(true);
    expect(read.truncated).toBe(false);
    expect(read.truncatedAt).toBeNull();
    expect(read.end).toBe(2000);
  });

  it("сцена и ключ состояния каждого события — от ближайшего предыдущего события state", async () => {
    const read = readTrace(RUN, await recorded(EVENTS, [4]));
    const at = (t: number) => read.events.find((e) => e.t === t)!;
    expect([at(0).scene, at(0).state]).toEqual(["inbox", "list,toolbar"]);
    expect([at(570).scene, at(570).state]).toEqual(["inbox", "list,toolbar"]);
    expect([at(1100).scene, at(1100).state]).toEqual(["card", "corr,num,save"]);
    expect([at(2000).scene, at(2000).state]).toEqual(["card", "corr,dialog,num,save"]);
  });

  it("событие до первого state — без сцены", () => {
    const read = readTrace(RUN, [chunk(0, [{ t: 0, kind: "move", x: 1, y: 1 }, { t: 50, kind: "state", a: "s1", b: "" }], { final: true })]);
    expect([read.events[0].scene, read.events[0].state]).toEqual([null, null]);
    expect([read.events[1].scene, read.events[1].state]).toEqual(["s1", ""]);
  });
});

describe("разрыв", () => {
  const c0 = chunk(0, [{ t: 0, kind: "state", a: "inbox", b: "list" }, { t: 300, kind: "click", x: 10, y: 10 }]);
  const c1 = chunk(1, [{ t: 10_300, kind: "state", a: "card", b: "num" }]);
  const c2 = chunk(2, [{ t: 20_100, kind: "click", x: 40, y: 50 }, { t: 20_400, kind: "state", a: "card", b: "dialog,num" }]);
  const c3 = chunk(3, [{ t: 30_000, kind: "end", a: "fail" }], { final: true });

  it("недостающий кусок — разрыв с промежутком времени; поток не притворяется целым", () => {
    const read = readTrace(RUN, [c0, c2, c3]);
    expect(read.gaps).toEqual([{ seqFrom: 1, seqTo: 1, from: 300, to: 20_100 }]);
    expect(read.events.map((e) => e.t)).toEqual([0, 300, 20_100, 20_400, 30_000]);
    expect(read.final).toBe(true);
    expect(read.complete).toBe(false);
  });

  it("после разрыва сцена неизвестна до следующего state: пропавший кусок мог её сменить", () => {
    const read = readTrace(RUN, [c0, c2, c3]);
    const click = read.events.find((e) => e.t === 20_100)!;
    expect([click.scene, click.state]).toEqual([null, null]);
    expect(read.events.find((e) => e.t === 30_000)!.scene).toBe("card");
  });

  it("нет куска 0 — нет шапки, разрыв открывает след", () => {
    const read = readTrace(RUN, [c1, c2, c3]);
    expect(read.head).toBeNull();
    expect(read.gaps).toEqual([{ seqFrom: 0, seqTo: 0, from: null, to: 10_300 }]);
  });

  it("несколько подряд и пустой кусок после разрыва: конец разрыва — первое событие после него", () => {
    const empty = chunk(3, []);
    const c5 = chunk(5, [{ t: 50_000, kind: "end", a: "fail" }], { final: true });
    const read = readTrace(RUN, [c0, empty, c5]);
    expect(read.gaps).toEqual([
      { seqFrom: 1, seqTo: 2, from: 300, to: 50_000 },
      { seqFrom: 4, seqTo: 4, from: 300, to: 50_000 },
    ]);
  });

  it("без последнего куска хвост — не разрыв: след просто не дошёл до конца прогона", () => {
    const read = readTrace(RUN, [c0, c1]);
    expect(read.gaps).toEqual([]);
    expect(read.final).toBe(false);
    expect(read.complete).toBe(false);
    expect(read.end).toBe(10_300);
  });

  it("после последнего куска ничего не читается", () => {
    const stray = chunk(4, [{ t: 40_000, kind: "click", x: 1, y: 1 }]);
    expect(readTrace(RUN, [c0, c1, c2, c3, stray]).end).toBe(30_000);
  });
});

describe("обрезанный след", () => {
  it("движение остановилось после последнего move первого куска с признаком", () => {
    const c0 = chunk(0, [{ t: 0, kind: "state", a: "s", b: "" }, { t: 100, kind: "move", x: 5, y: 5 }]);
    const c1 = chunk(1, [{ t: 10_000, kind: "move", x: 50, y: 50 }, { t: 10_200, kind: "move", x: 60, y: 60 }, { t: 11_000, kind: "click", x: 60, y: 60 }], { truncated: true });
    const c2 = chunk(2, [{ t: 20_000, kind: "click", x: 60, y: 60 }, { t: 21_000, kind: "end", a: "success" }], { final: true, truncated: true });
    const read = readTrace(RUN, [c0, c1, c2]);
    expect(read.truncated).toBe(true);
    expect(read.truncatedAt).toBe(10_200);
    expect(read.complete).toBe(true);
  });

  it("в куске с признаком нет движения — место обрезки по последнему движению до него", () => {
    const c0 = chunk(0, [{ t: 0, kind: "state", a: "s", b: "" }, { t: 100, kind: "move", x: 5, y: 5 }]);
    const c1 = chunk(1, [{ t: 10_000, kind: "keydown", a: "KeyA", b: "a" }], { truncated: true, final: true });
    expect(readTrace(RUN, [c0, c1]).truncatedAt).toBe(100);
  });

  it("движения не было вовсе — начало куска с признаком", () => {
    const c0 = chunk(0, [{ t: 700, kind: "keydown", a: "KeyA", b: "a" }], { truncated: true, final: true });
    expect(readTrace(RUN, [c0]).truncatedAt).toBe(700);
  });

  it("настоящий записывающий модуль: после предела нет движения, место обрезки — последнее записанное", async () => {
    let now = 0;
    const wires: TraceWireChunk[] = [];
    const rec = new TraceRecorder({ run: RUN, head, now: () => now, send: (w) => wires.push(w), compress: false, runLimit: 1200, setTimer: () => 1, clearTimer: () => undefined });
    rec.record({ kind: "state", a: "s", b: "" });
    let lastWritten = 0;
    for (let i = 1; i <= 200; i++) {
      now = i * 60;
      const before = rec.isTruncated;
      rec.record({ kind: "move", x: i * 5, y: i * 5 });
      if (!before && !rec.isTruncated) lastWritten = now;
      if (i % 40 === 0) rec.flush(false);
    }
    rec.flush(true);
    await rec.settled();
    const read = readTrace(RUN, await Promise.all(wires.map((w) => decodeTraceWire(w))));
    expect(read.truncated).toBe(true);
    const moves = read.events.filter((e) => e.kind === "move");
    expect(moves[moves.length - 1].t).toBeGreaterThanOrEqual(lastWritten);
    expect(read.truncatedAt).toBe(moves[moves.length - 1].t);
  });
});

describe("чужие и повреждённые куски", () => {
  it("кусок другого прогона, другой версии или с рваными столбцами не читается", () => {
    const own = chunk(0, [{ t: 0, kind: "state", a: "s", b: "" }], { final: true });
    const foreign = chunk(0, [{ t: 5, kind: "click", x: 1, y: 1 }], { run: "другой" });
    const broken = { ...chunk(1, [{ t: 9, kind: "click", x: 1, y: 1 }]), x: [] } as TraceChunk;
    const future = { ...chunk(1, []), v: 2 } as unknown as TraceChunk;
    expect(isTraceChunk(broken)).toBe(false);
    expect(isTraceChunk(future)).toBe(false);
    expect(isTraceChunk(own)).toBe(true);
    const read = readTrace(RUN, [foreign, own]);
    expect(read.events.map((e) => e.kind)).toEqual(["state"]);
    expect(readTrace(RUN, [chunk(0, [{ t: 0, kind: "state", a: "s", b: "" }]), broken]).events.length).toBe(1);
  });

  it("пустой список — пустой след", () => {
    expect(readTrace(RUN, [])).toMatchObject({ head: null, events: [], gaps: [], final: false, complete: false, truncated: false, end: 0 });
  });
});
