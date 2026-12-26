/**
 * @module tests/scorm-telemetry-sim-trace
 *
 * Steps П2 and П5 (PLAN_sim_trace.md, П2-13): the SCORM telemetry runtime sends chunks of a scenario run's
 * full trace with a buffer and a stop of their OWN. A trace chunk must never push an answer out of the shared
 * buffer, and a refused chunk must stop the trace only — answers and the result keep going. The module is a
 * plain-JS IIFE, loaded through `new Function` with its ambient dependencies injected, as in
 * `scorm-telemetry-buffer.test.ts`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const SRC = readFileSync(resolve(process.cwd(), "server/scorm/template/app/telemetry/telemetry.js"), "utf8");
const DISABLED = readFileSync(
  resolve(process.cwd(), "server/scorm/template/app/telemetry/telemetry-disabled.js"),
  "utf8",
);

const CONFIG = { enabled: true, packageId: "pkg-1", secretKey: "secret", apiBaseUrl: "https://telemetry.example" };
const TRACE = "https://telemetry.example/api/scorm-telemetry/sim-trace";

const cryptoStub = {
  subtle: { importKey: async () => ({}), sign: async () => new Uint8Array([1, 2, 3, 4]).buffer },
};

function windowStub() {
  const w: Record<string, unknown> = { addEventListener: () => {} };
  w.parent = w;
  return w;
}

class KeepaliveRequest {
  keepalive = false;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function load(src: string, fetchImpl: any): any {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const factory = new Function(
    "fetch", "crypto", "window", "localStorage", "console", "navigator", "Request",
    `${src}\n;return Telemetry;`,
  );
  return factory(
    fetchImpl,
    cryptoStub,
    windowStub(),
    { getItem: () => null, setItem: () => {} },
    { log: () => {}, warn: () => {}, error: () => {} },
    {},
    KeepaliveRequest,
  );
}

function response(status: number) {
  return { ok: status < 400, status, clone: () => ({ json: async () => ({}) }) };
}

function chunk(seq: number, body = "eyJ2IjoxfQ==") {
  return { v: 1, run: "2026-12-25T10:00:00.000Z", seq, final: false, enc: "json", body };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const urlOf = (call: any) => call[0] as string;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dataOf = (call: any) => JSON.parse(call[1].body).data;

const settle = () => vi.advanceTimersByTimeAsync(1);

describe("SCORM telemetry — scenario trace", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends a chunk to its own endpoint with the question and the attempt number", async () => {
    const fetchStub = vi.fn(async () => response(200));
    const telemetry = load(SRC, fetchStub);
    telemetry.init(CONFIG);
    expect(telemetry.simTrace("q-1", chunk(0))).toBe(true);
    await settle();
    const call = fetchStub.mock.calls.find((c) => urlOf(c) === TRACE);
    expect(call).toBeTruthy();
    expect(dataOf(call)).toMatchObject({ questionId: "q-1", seq: 0, run: "2026-12-25T10:00:00.000Z", attemptNumber: 1 });
  });

  it("a refused chunk stops the trace only: answers keep going", async () => {
    const fetchStub = vi.fn(async (url: string) => response(url === TRACE ? 413 : 200));
    const telemetry = load(SRC, fetchStub);
    telemetry.init(CONFIG);
    telemetry.simTrace("q-1", chunk(0));
    await settle();
    // The trace has stopped: a later chunk is not even sent.
    expect(telemetry.simTrace("q-1", chunk(1))).toBe(false);
    telemetry.answer({ questionId: "q-2" });
    await settle();
    const urls = fetchStub.mock.calls.map(urlOf);
    expect(urls.filter((u) => u === TRACE)).toHaveLength(1);
    expect(urls).toContain("https://telemetry.example/api/scorm-telemetry/answer");
  });

  it("an offline trace never pushes answers out of the shared buffer", async () => {
    let offline = true;
    const fetchStub = vi.fn(async () => {
      if (offline) throw new Error("offline");
      return response(200);
    });
    const telemetry = load(SRC, fetchStub);
    telemetry.init(CONFIG);
    telemetry.answer({ questionId: "q-answer" });
    await settle();
    for (let i = 0; i < 60; i++) {
      telemetry.simTrace("q-1", chunk(i));
      await settle();
    }
    offline = false;
    const before = fetchStub.mock.calls.length;
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    const delivered = fetchStub.mock.calls.slice(before);
    const answers = fetchStub.mock.calls.filter((c) => urlOf(c).endsWith("/answer"));
    expect(answers.length).toBeGreaterThan(0);
    // The trace buffer holds at most 20 chunks, the newest ones.
    const traceSeqs = new Set(delivered.filter((c) => urlOf(c) === TRACE).map((c) => dataOf(c).seq));
    expect(traceSeqs.has(0)).toBe(false);
    expect(traceSeqs.has(59)).toBe(true);
    expect(traceSeqs.size).toBeLessThanOrEqual(20);
  });

  it("a small chunk is detached from the page, a big one is not", async () => {
    const fetchStub = vi.fn(async () => response(200));
    const telemetry = load(SRC, fetchStub);
    telemetry.init(CONFIG);
    telemetry.simTrace("q-1", chunk(0));
    telemetry.simTrace("q-1", chunk(1, "A".repeat(20000)));
    await settle();
    await settle();
    const calls = fetchStub.mock.calls.filter((c) => urlOf(c) === TRACE);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(calls.map((c: any) => c[1].keepalive)).toEqual([true, false]);
  });

  it("the package without telemetry records nothing", () => {
    const fetchStub = vi.fn();
    const telemetry = load(DISABLED, fetchStub);
    expect(telemetry.isEnabled()).toBe(false);
    expect(telemetry.simTrace("q-1", chunk(0))).toBe(false);
    expect(fetchStub).not.toHaveBeenCalled();
  });
});
