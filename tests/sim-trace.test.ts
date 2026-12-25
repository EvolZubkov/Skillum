/**
 * @module tests/sim-trace
 * @description The full trace of a scenario run (steps П2 and П5, PLAN_sim_trace.md, tasks 1, 2 and 6): the chunk
 * format of `shared/sim/trace-codec`, the recorder of `shared/sim/trace` (thinning of movement, the run limit,
 * chunks by time and size, order of sends) and the player writing it in jsdom; the rules line of the full profile.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import {
  ChunkBuilder,
  decodeTraceChunk,
  decodeTraceWire,
  encodeTraceChunk,
  TRACE_KIND,
  type TraceHead,
  type TraceWireChunk,
} from "@shared/sim/trace-codec";
import { TraceRecorder, traceStateKey } from "@shared/sim/trace";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import { SIM_RECORDED_LINE, simRules } from "@shared/sim/cover";
import { exampleE1 } from "./helpers/sim-example";

const head: TraceHead = {
  startedAt: "2026-12-25T10:00:00.000Z",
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

describe("формат куска", () => {
  it("события → столбцы → события без потерь, разности целые", () => {
    const b = new ChunkBuilder(head.startedAt, 0, head);
    b.add({ t: 100, kind: "move", x: 10.4, y: 20.6 });
    b.add({ t: 160, kind: "move", x: 30, y: 25 });
    b.add({ t: 170, kind: "click", x: 30, y: 25 });
    b.add({ t: 200, kind: "keydown", a: "KeyA", b: "a", c: 1 });
    b.add({ t: 210, kind: "value", a: "subject", b: "Письмо" });
    b.add({ t: 220, kind: "down", x: 700, y: 10, a: 0, outside: true });
    b.add({ t: 230, kind: "state", a: "home", b: "a,b" });
    const chunk = b.build(false, false);
    expect(chunk.head).toEqual(head);
    expect(chunk.t0).toBe(100);
    expect(chunk.dt).toEqual([0, 60, 10, 30, 10, 10, 10]);
    expect(chunk.x.every(Number.isInteger) && chunk.y.every(Number.isInteger)).toBe(true);
    expect(chunk.k[0]).toBe(TRACE_KIND.move);
    const events = decodeTraceChunk(chunk);
    expect(events.map((e) => e.t)).toEqual([100, 160, 170, 200, 210, 220, 230]);
    expect(events[0]).toMatchObject({ kind: "move", x: 10, y: 21 });
    expect(events[2]).toMatchObject({ kind: "click", x: 30, y: 25 });
    expect(events[3]).toMatchObject({ kind: "keydown", a: "KeyA", b: "a", c: 1 });
    expect(events[4]).toMatchObject({ kind: "value", a: "subject", b: "Письмо" });
    expect(events[5]).toMatchObject({ kind: "down", x: 700, y: 10, a: 0, outside: true });
    expect(events[6]).toMatchObject({ kind: "state", a: "home", b: "a,b" });
  });

  it("шапка — только в куске 0; строки — в словаре куска один раз", () => {
    const b = new ChunkBuilder("r", 1);
    b.add({ t: 0, kind: "keydown", a: "KeyA", b: "a" });
    b.add({ t: 1, kind: "keyup", a: "KeyA", b: "a" });
    const chunk = b.build(true, true);
    expect(chunk.head).toBeUndefined();
    expect(chunk.s).toEqual(["KeyA", "a"]);
    expect(chunk.final).toBe(true);
    expect(chunk.truncated).toBe(true);
  });

  it("сжатие gzip и обратно; без сжатия — JSON как есть", async () => {
    const b = new ChunkBuilder("r", 0, head);
    for (let i = 0; i < 200; i++) b.add({ t: i * 50, kind: "move", x: i * 5, y: i * 3 });
    const chunk = b.build(false, false);
    const gz = await encodeTraceChunk(chunk, true);
    expect(gz.enc).toBe("gzip");
    expect(gz.body.length).toBeLessThan(JSON.stringify(chunk).length);
    expect(await decodeTraceWire(gz)).toEqual(chunk);
    const plain = await encodeTraceChunk(chunk, false);
    expect(plain).toMatchObject({ enc: "json", run: "r", seq: 0, final: false, truncated: false });
    expect(JSON.parse(plain.body)).toEqual(chunk);
  });
});

describe("записывающий модуль", () => {
  let now = 0;
  let sent: TraceWireChunk[] = [];
  let timers: Array<{ fn: () => void; ms: number } | null> = [];
  const make = (extra: Partial<ConstructorParameters<typeof TraceRecorder>[0]> = {}) =>
    new TraceRecorder({
      run: head.startedAt,
      head,
      now: () => now,
      send: (c) => sent.push(c),
      compress: false,
      setTimer: (fn, ms) => timers.push({ fn, ms }) - 1,
      clearTimer: (id) => { timers[id as number] = null; },
      ...extra,
    });
  const events = async (r: TraceRecorder) => {
    await r.settled();
    return sent.flatMap((c) => decodeTraceChunk(JSON.parse(c.body)));
  };

  beforeEach(() => {
    now = 0;
    sent = [];
    timers = [];
  });

  it("движение — не чаще 50 мс и не мельче 4 пикселей", async () => {
    const r = make();
    r.record({ kind: "move", x: 0, y: 0 });
    now = 20; r.record({ kind: "move", x: 50, y: 0 });
    now = 60; r.record({ kind: "move", x: 2, y: 2 });
    now = 120; r.record({ kind: "move", x: 10, y: 0 });
    now = 130; r.record({ kind: "click", x: 10, y: 0 });
    r.flush(true);
    const out = await events(r);
    expect(out.map((e) => [e.kind, e.x])).toEqual([["move", 0], ["move", 10], ["click", 10]]);
  });

  it("кусок каждые 10 с по таймеру, пустой не уходит, последний — с final", async () => {
    const r = make();
    r.record({ kind: "keydown", a: "KeyA", b: "a" });
    expect(timers.filter(Boolean).map((t) => t!.ms)).toEqual([10_000]);
    timers[0]!.fn();
    r.flush(false);
    r.flush(true);
    await r.settled();
    expect(sent.map((c) => [c.seq, c.final])).toEqual([[0, false], [1, true]]);
    r.record({ kind: "keydown", a: "KeyB", b: "b" });
    r.flush(true);
    await r.settled();
    expect(sent).toHaveLength(2);
  });

  it("предел прогона: движение прекращается, дискретные события пишутся, шапка отмечает обрезку", async () => {
    const r = make({ runLimit: 2000 });
    for (let i = 0; i < 200; i++) {
      now = i * 60;
      r.record({ kind: "move", x: i * 10, y: 0 });
    }
    expect(r.isTruncated).toBe(true);
    r.record({ kind: "click", x: 1, y: 1 });
    r.flush(true);
    const out = await events(r);
    expect(out.filter((e) => e.kind === "move").length).toBeLessThan(200);
    expect(out.at(-1)?.kind).toBe("click");
    expect(sent.at(-1)?.truncated).toBe(true);
  });

  it("кусок уходит раньше срока, когда растёт сверх предела куска", async () => {
    const r = make({ chunkLimit: 600 });
    for (let i = 0; i < 100; i++) r.record({ kind: "keydown", a: `Key${i}`, b: String(i) });
    await r.settled();
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.map((c) => c.seq)).toEqual(sent.map((_, i) => i));
  });

  it("сбой отправки хоста не останавливает запись", async () => {
    let calls = 0;
    const r = make({ send: () => { calls += 1; throw new Error("offline"); } });
    r.record({ kind: "keydown", a: "KeyA", b: "a" });
    r.flush(false);
    r.record({ kind: "keydown", a: "KeyB", b: "b" });
    r.flush(true);
    await r.settled();
    expect(calls).toBe(2);
  });

  it("ключ состояния — видимые элементы по порядку", () => {
    expect(traceStateKey(["b", "a", "c"], (id) => id !== "c")).toBe("a,b");
  });
});

describe("плеер пишет след", () => {
  let mounted: MountedPlayer | null = null;
  let root: HTMLElement;
  let sent: TraceWireChunk[];

  beforeEach(() => {
    vi.useFakeTimers();
    root = document.createElement("div");
    document.body.appendChild(root);
    sent = [];
  });

  afterEach(() => {
    mounted?.destroy();
    mounted = null;
    root.remove();
    vi.useRealTimers();
  });

  const all = async () => {
    // Compression streams settle on real tasks, not on the fake clock.
    vi.useRealTimers();
    for (let i = 0; i < 20 && !sent.some((c) => c.final); i++) await new Promise((r) => setTimeout(r, 10));
    const chunks = await Promise.all(sent.map((c) => decodeTraceWire(c)));
    return { chunks, events: chunks.flatMap((c) => decodeTraceChunk(c)) };
  };

  it("без опции trace ничего не пишется", async () => {
    mounted = mountPlayer(root, { scenario: exampleE1(), mediaUrl: (f) => f });
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA" }));
    mounted.destroy();
    mounted = null;
    await vi.runAllTimersAsync();
    expect(sent).toHaveLength(0);
  });

  it("шапка, сцена, клавиши и клик в пикселях сцены; конец прогона — последний кусок", async () => {
    mounted = mountPlayer(root, { scenario: exampleE1(), mediaUrl: (f) => f, trace: { send: (c) => sent.push(c), rulesShown: true } });
    const canvas = root.querySelector<HTMLElement>(".tbsim__canvas")!;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 960, bottom: 540, width: 960, height: 540, x: 0, y: 0, toJSON: () => ({}) });
    const scale = Number(/scale\(([^)]+)\)/.exec(canvas.style.transform)?.[1] ?? "1") || 1;
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", shiftKey: true }));
    canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: 100 * scale, clientY: 50 * scale }));
    mounted.run!.exit();
    mounted.destroy();
    mounted = null;
    const { chunks, events } = await all();
    expect(chunks[0].head).toMatchObject({ rules: true, device: expect.any(String) });
    expect(chunks.at(-1)?.final).toBe(true);
    expect(events.find((e) => e.kind === "state")?.a).toBe(exampleE1().variants[0].start);
    expect(events.find((e) => e.kind === "keydown")).toMatchObject({ a: "KeyA", b: "a", c: 1 });
    const click = events.find((e) => e.kind === "click");
    expect(click).toMatchObject({ outside: false });
    expect(Math.round(click!.x)).toBe(100);
    expect(events.at(-1)?.kind).toBe("end");
  });
});

describe("строка о записи в окне правил", () => {
  it("в полном профиле — последней строкой; без признака — нет", () => {
    const s = exampleE1();
    expect(simRules(s, null).items).not.toContain(SIM_RECORDED_LINE);
    const items = simRules(s, null, null, { recorded: true }).items;
    expect(items.at(-1)).toBe(SIM_RECORDED_LINE);
    expect(SIM_RECORDED_LINE).toBe("Ваши действия в задании записываются для анализа.");
  });
});
