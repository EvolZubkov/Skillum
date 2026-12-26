/**
 * @module tests/sim-analytics-runs
 * @description Step П6, task 5 (П6-6, П6-7, П6-15, П6-17; wireframe states 2.11 and 2.12): the runs of a scenario
 * question one by one — `server/services/analytics/simulation-runs`. The four values of the trace, a run replaced by a
 * retry in the same attempt is not a row, the participant as the attempts list names them (a pseudonym for an
 * anonymized import), the distractions filter (a run without a trace is in neither), a passage from an LMS export
 * without a protocol has no replay, the order and the portions, the run of one answer for the attempt window. Runs are
 * made by the real engine on the reference example; the storage is mocked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { gzipSync } from "node:zlib";
import type { Scenario, SimResult } from "@shared/sim/contract";
import { ChunkBuilder, type TraceEvent } from "@shared/sim/trace-codec";
import type { SimTraceRunPresence, StoredSimTraceChunk } from "../server/storage/sim-traces-repository";

const stored = vi.hoisted(() => ({ presence: [] as SimTraceRunPresence[], chunks: [] as StoredSimTraceChunk[] }));
vi.mock("../server/storage", () => ({
  storage: {
    getSimTracePresence: () => Promise.resolve(stored.presence),
    getSimTraceChunks: () => Promise.resolve(stored.chunks),
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import {
  attemptAnswerRun,
  simulationRunsOf,
  type RunSourceFact,
  type RunsRequest,
} from "../server/services/analytics/simulation-runs";
// eslint-disable-next-line import/first
import { resetSignalsCache } from "../server/services/analytics/simulation-signals";
// eslint-disable-next-line import/first
import { exampleE1 } from "./helpers/sim-example";
// eslint-disable-next-line import/first
import { fillCard, saveAndConfirm, startRun, toCardByButton } from "./helpers/sim-drive";

const scenario = exampleE1();

/** The toolbar route to the finale. */
function toolbarRun(): SimResult {
  const { run, clock } = startRun(scenario);
  toCardByButton(run);
  clock.advance(500);
  fillCard(run);
  saveAndConfirm(run);
  return run.result();
}

/** Exit early on the start scene. */
function exitRun(): SimResult {
  const { run } = startRun(scenario);
  run.exit();
  return run.result();
}

const NOW = new Date(Date.UTC(2026, 11, 25));
/** A run started on day `d` of December 2026. */
const day = (d: number) => new Date(Date.UTC(2026, 11, d, 10)).toISOString();

function fact(id: string, answer: unknown, startedAt: string | null, who = id): RunSourceFact {
  return {
    attemptId: id,
    answer,
    earnedPoints: null,
    possiblePoints: null,
    latencyMs: null,
    who,
    at: startedAt,
    run: startedAt ? { attemptId: id, runStartedAt: startedAt } : null,
  };
}

function present(id: string, startedAt: string, truncated = false): SimTraceRunPresence {
  return { owner: { attemptId: id }, runStartedAt: startedAt, chunks: 1, maxSeq: 0, final: true, truncated, bytes: 100 };
}

function chunk(id: string, startedAt: string, events: TraceEvent[] = [{ t: 10, kind: "click", x: 5, y: 5 }]): StoredSimTraceChunk {
  const b = new ChunkBuilder(startedAt, 0);
  for (const e of events) b.add(e);
  const c = b.build(true, false);
  return { owner: { attemptId: id }, runStartedAt: startedAt, seq: 0, final: true, truncated: false, encoding: "gzip", body: gzipSync(Buffer.from(JSON.stringify(c), "utf8")) };
}

const request = (extra: Partial<RunsRequest> = {}): RunsRequest => ({ retentionDays: 365, now: NOW, ...extra });

beforeEach(() => {
  resetSignalsCache();
  stored.presence = [];
  stored.chunks = [];
});

describe("прогоны: строки и признак следа", () => {
  it("пять значений следа; у импорта без протокола — ни маршрута, ни воспроизведения", async () => {
    const facts = [
      fact("rec", toolbarRun(), day(20)),
      fact("cut", toolbarRun(), day(19)),
      fact("old", exitRun(), "2025-01-01T10:00:00.000Z"),
      { ...fact("pkg", toolbarRun(), day(18)), run: { scormAttemptId: "pkg", runStartedAt: day(18) } },
      fact("web", toolbarRun(), day(17)),
      fact("lms", "outcome[.]success[,]goal[.]100", null, "Участник c91e…"),
    ];
    stored.presence = [present("rec", day(20)), present("cut", day(19), true)];
    stored.chunks = [chunk("rec", day(20)), chunk("cut", day(19))];
    const view = await simulationRunsOf(scenario, "q", facts, request());
    const by = new Map(view.rows.map((r) => [r.attemptId, r]));
    expect(view.runs).toBe(6);
    expect(view.traced).toBe(2);
    expect([...by.values()].map((r) => [r.attemptId, r.trace, r.replay])).toEqual([
      ["rec", "recorded", "trace"],
      ["cut", "truncated", "trace"],
      ["pkg", "none", "protocol"],
      // A web attempt without chunks within the term: taken before the trace, or the recording did not arrive.
      ["web", "missing", "protocol"],
      ["old", "expired", "protocol"],
      ["lms", "none", null],
    ]);
    expect(by.get("rec")).toMatchObject({ route: { kind: "route", title: "Кнопка «Создать»" }, efficiency: 1, outcomeLabel: "Цель достигнута" });
    expect(by.get("rec")?.distractions).toEqual({ awayCount: 0, awayMs: 0, fullscreenExits: 0, fullscreenOutMs: 0, foreignPaste: false });
    // Без следа об отвлечениях ничего не известно.
    expect(by.get("pkg")?.distractions).toBeNull();
    expect(by.get("lms")).toMatchObject({ key: null, route: null, efficiency: null, lostness: null, device: null, who: "Участник c91e…" });
    // Вышли досрочно: маршрута, эффективности и потерянности нет: блуждание мерится только на пути к цели.
    expect(by.get("old")).toMatchObject({ route: null, efficiency: null, lostness: null, outcomeLabel: "Вышли досрочно" });
    expect(by.get("rec")?.device).toBe(scenario.variants[0].title);
  });

  it("сценарий без маршрутов: у дошедшего до финала маршрута нет, а не «вне маршрутов»", async () => {
    const noRoutes: Scenario = { ...scenario, variants: scenario.variants.map((v) => ({ ...v, routes: [] })) };
    const { run } = startRun(noRoutes);
    toCardByButton(run);
    fillCard(run);
    saveAndConfirm(run);
    const view = await simulationRunsOf(noRoutes, "q", [fact("x", run.result(), day(5))], request());
    expect(view.rows[0]).toMatchObject({ outcome: "success", route: null });
  });

  it("прогон, замененный повторным в той же попытке, строкой не становится", async () => {
    const facts = [fact("a1", toolbarRun(), day(20))];
    // В попытке a1 два следа: замененный прогон (день 19) и тот, что дал ответ.
    stored.presence = [present("a1", day(19)), present("a1", day(20))];
    stored.chunks = [chunk("a1", day(19)), chunk("a1", day(20))];
    const view = await simulationRunsOf(scenario, "q", facts, request());
    expect(view.rows).toHaveLength(1);
    expect(view.rows[0].key).toBe(`a:a1:${day(20)}`);
    expect(view.traced).toBe(1);
  });

  it("участник — как в списке прохождений: псевдоним обезличенного импорта", async () => {
    const view = await simulationRunsOf(scenario, "q", [fact("x", toolbarRun(), day(5), "Участник 7f3a…")], request());
    expect(view.rows[0].who).toBe("Участник 7f3a…");
  });
});

describe("прогоны: фильтры, порядок, порции", () => {
  const away: TraceEvent[] = [{ t: 100, kind: "hidden" }, { t: 41_100, kind: "visible" }];
  const facts = () => [
    fact("calm", toolbarRun(), day(10)),
    fact("away", toolbarRun(), day(11)),
    fact("paste", exitRun(), day(12)),
    fact("none", toolbarRun(), day(13)),
  ];

  beforeEach(() => {
    stored.presence = [present("calm", day(10)), present("away", day(11)), present("paste", day(12))];
    stored.chunks = [
      chunk("calm", day(10)),
      chunk("away", day(11), away),
      chunk("paste", day(12), [{ t: 50, kind: "paste", a: "topic" }]),
    ];
  });

  it("«С отвлечениями» и «Без отвлечений»; прогона без следа нет ни в одном", async () => {
    const withAway = await simulationRunsOf(scenario, "q", facts(), request({ distractions: "with" }));
    expect(withAway.rows.map((r) => r.attemptId)).toEqual(["paste", "away"]);
    expect(withAway.rows.find((r) => r.attemptId === "away")?.distractions).toMatchObject({ awayCount: 1, awayMs: 41_000 });
    expect(withAway.rows.find((r) => r.attemptId === "paste")?.distractions?.foreignPaste).toBe(true);
    const without = await simulationRunsOf(scenario, "q", facts(), request({ distractions: "without" }));
    expect(without.rows.map((r) => r.attemptId)).toEqual(["calm"]);
    // Фильтр не меняет числа подписи.
    expect(without).toMatchObject({ runs: 4, traced: 3, total: 1 });
  });

  it("фильтры исхода и следа; исходы фильтра — встреченные", async () => {
    const view = await simulationRunsOf(scenario, "q", facts(), request({ outcome: "exited" }));
    expect(view.rows.map((r) => r.attemptId)).toEqual(["paste"]);
    expect(view.outcomes.map((o) => o.value)).toEqual(["success", "exited"]);
    const none = await simulationRunsOf(scenario, "q", facts(), request({ trace: "missing" }));
    expect(none.rows.map((r) => r.attemptId)).toEqual(["none"]);
  });

  it("новые сверху; сортировка по колонке с пустыми в конце; порция", async () => {
    const view = await simulationRunsOf(scenario, "q", facts(), request());
    expect(view.rows.map((r) => r.attemptId)).toEqual(["none", "paste", "away", "calm"]);
    const byEfficiency = await simulationRunsOf(scenario, "q", facts(), request({ sort: { key: "efficiency", dir: "asc" } }));
    expect(byEfficiency.rows.at(-1)?.attemptId).toBe("paste");
    const page = await simulationRunsOf(scenario, "q", facts(), request({ offset: 1, limit: 2 }));
    expect(page).toMatchObject({ total: 4, offset: 1 });
    expect(page.rows.map((r) => r.attemptId)).toEqual(["paste", "away"]);
  });
});

describe("прогон в деталях попытки", () => {
  const question = { id: "q", type: "simulation", dataJson: { scenario } };

  it("веб-ответ со следом: маршрут, метрики, след и воспроизведение", async () => {
    const answer = toolbarRun();
    stored.presence = [present("att", answer.startedAt)];
    stored.chunks = [chunk("att", answer.startedAt)];
    const run = await attemptAnswerRun(question, answer, { attemptId: "att" }, 365);
    expect(run).toMatchObject({
      key: `a:att:${answer.startedAt}`,
      route: { kind: "route", title: "Кнопка «Создать»" },
      efficiency: 1,
      trace: "recorded",
      replay: "trace",
      misses: 0,
      hints: 0,
    });
  });

  it("прохождение из выгрузки LMS без протокола — «Не пишется», без воспроизведения", async () => {
    const run = await attemptAnswerRun(question, "outcome[.]partial[,]goal[.]80", null, 365);
    expect(run).toMatchObject({ key: null, outcome: "partial", route: null, trace: "none", replay: null, distractions: null });
  });

  it("не сценарий — поля нет", async () => {
    expect(await attemptAnswerRun({ id: "q", type: "single", dataJson: {} }, 1, { attemptId: "att" }, 365)).toBeNull();
  });
});
