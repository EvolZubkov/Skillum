/**
 * @module server/storage/sim-traces-repository
 * @description Steps П2 and П5 (PLAN_sim_trace.md, П2-8, П2-12 - П2-14): the store of the full trace of scenario
 * runs, `sim_traces` — one row per chunk as it came from the player. Writing is idempotent by `(owner, question,
 * run, seq)`: a chunk resent after a lost answer is «already there», not a second row. The retention sweep deletes
 * the chunks older than the period of their own test, read live from `tests.sim_trace_retention_days`.
 *
 * Step П6 (PLAN_sim_trace_analytics.md, task 1) adds reading: the chunks of a set of runs as stored (bodies stay
 * encoded, `server/services/analytics/sim-trace-load` decodes them), and the presence of a trace per run without the
 * bodies — what the «След» mark of a run (П6-7) and the «по следу N прогонов из M» captions need.
 *
 * Exposed through the `IStorage` facade; routes do not import this module.
 */
import { randomUUID } from "node:crypto";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../db";
import { simTraces } from "@shared/schema";
import { simTraceRunKey, type SimTraceOwner, type SimTraceRunKey } from "./sim-trace-keys";

export { simTraceRunKey, type SimTraceOwner, type SimTraceRunKey };

/** One chunk to store. */
export interface SimTraceChunkInput {
  testId: string;
  /** Web: the attempt. Exactly one of the two owners. */
  attemptId?: string;
  /** Package: the telemetry passage. */
  scormAttemptId?: string;
  questionId: string;
  runStartedAt: string;
  seq: number;
  final: boolean;
  truncated: boolean;
  encoding: "gzip" | "json";
  body: Buffer;
  receivedAt: Date;
}

/** The outcome of storing a chunk. */
export type SimTraceStoreResult = "stored" | "duplicate";

/** A stored chunk as read: the body still encoded. */
export interface StoredSimTraceChunk {
  owner: SimTraceOwner;
  runStartedAt: string;
  seq: number;
  final: boolean;
  truncated: boolean;
  encoding: "gzip" | "json";
  body: Buffer;
}

/** What is stored of one run's trace, without the bodies. */
export interface SimTraceRunPresence {
  owner: SimTraceOwner;
  runStartedAt: string;
  /** Number of stored chunks. */
  chunks: number;
  /** The highest stored `seq`: with `final`, `chunks < maxSeq + 1` means a chunk is missing. */
  maxSeq: number;
  /** The final chunk is stored. */
  final: boolean;
  /** Some chunk carries the size-limit flag. */
  truncated: boolean;
  /** Sum of stored body sizes. */
  bytes: number;
}

/** The rows' owner back as a key. */
function ownerOf(row: { attemptId: string | null; scormAttemptId: string | null }): SimTraceOwner {
  return row.attemptId !== null ? { attemptId: row.attemptId } : { scormAttemptId: row.scormAttemptId as string };
}

/**
 * The condition «a chunk of one of these runs of the question». The database narrows by owners and run keys; the
 * exact pairs are matched after reading: narrowing by both lists separately lets through another owner's run with the
 * same run key.
 */
function runsCondition(questionId: string, runs: readonly SimTraceRunKey[]) {
  const attemptIds = [...new Set(runs.flatMap((r) => ("attemptId" in r ? [r.attemptId] : [])))];
  const scormIds = [...new Set(runs.flatMap((r) => ("scormAttemptId" in r ? [r.scormAttemptId] : [])))];
  const owners = [
    ...(attemptIds.length ? [inArray(simTraces.attemptId, attemptIds)] : []),
    ...(scormIds.length ? [inArray(simTraces.scormAttemptId, scormIds)] : []),
  ];
  return and(
    eq(simTraces.questionId, questionId),
    inArray(simTraces.runStartedAt, [...new Set(runs.map((r) => r.runStartedAt))]),
    owners.length === 1 ? owners[0] : or(...owners),
  );
}

export class SimTracesRepository {
  /**
   * Store a chunk; a repeat of the same chunk changes nothing.
   *
   * @param chunk The chunk.
   * @returns `stored`, or `duplicate` when the chunk was there already.
   */
  async storeChunk(chunk: SimTraceChunkInput): Promise<SimTraceStoreResult> {
    if ((chunk.attemptId === undefined) === (chunk.scormAttemptId === undefined)) {
      throw new Error("A trace chunk belongs to exactly one of an attempt and a telemetry passage");
    }
    const rows = await db
      .insert(simTraces)
      .values({
        id: randomUUID(),
        testId: chunk.testId,
        attemptId: chunk.attemptId ?? null,
        scormAttemptId: chunk.scormAttemptId ?? null,
        questionId: chunk.questionId,
        runStartedAt: chunk.runStartedAt,
        seq: chunk.seq,
        final: chunk.final,
        truncated: chunk.truncated,
        encoding: chunk.encoding,
        bytes: chunk.body.length,
        body: chunk.body,
        receivedAt: chunk.receivedAt,
      })
      .onConflictDoNothing()
      .returning({ id: simTraces.id });
    return rows.length > 0 ? "stored" : "duplicate";
  }

  /**
   * Bytes already stored for one run (the per-run cap of П2-12).
   *
   * @param owner The attempt or the passage.
   * @param questionId The scenario question.
   * @param runStartedAt The run.
   * @returns The sum of stored body sizes.
   */
  async runBytes(owner: { attemptId: string } | { scormAttemptId: string }, questionId: string, runStartedAt: string): Promise<number> {
    const ownerCond = "attemptId" in owner ? eq(simTraces.attemptId, owner.attemptId) : eq(simTraces.scormAttemptId, owner.scormAttemptId);
    const [row] = await db
      .select({ total: sql<string | null>`sum(${simTraces.bytes})` })
      .from(simTraces)
      .where(and(ownerCond, eq(simTraces.questionId, questionId), eq(simTraces.runStartedAt, runStartedAt)));
    return Number(row?.total ?? 0);
  }

  /**
   * Delete the chunks older than the retention period of their own test (П2-8). The period is read from the test at
   * the moment of the sweep, so shortening it applies to what was collected before.
   *
   * @param now The moment of the sweep.
   * @returns How many chunks were deleted.
   */
  async sweepExpired(now: Date): Promise<number> {
    // `received_at` is written by drizzle as the UTC wall time (`toISOString`), so the moment goes in the same way.
    const result = await db.execute<{ id: string }>(sql`
      DELETE FROM sim_traces st
      USING tests t
      WHERE t.id = st.test_id
        AND st.received_at < ${now.toISOString()}::timestamp - make_interval(days => t.sim_trace_retention_days)
      RETURNING st.id
    `);
    return result.rows.length;
  }

  /**
   * The stored chunks of a set of runs of one question, ordered by owner, run and `seq` (П6, task 1).
   *
   * @param questionId The scenario question.
   * @param runs The runs; an empty list reads nothing.
   * @returns The chunks with encoded bodies; a run without a trace has no rows.
   */
  async chunksOfRuns(questionId: string, runs: readonly SimTraceRunKey[]): Promise<StoredSimTraceChunk[]> {
    if (runs.length === 0) return [];
    const wanted = new Set(runs.map(simTraceRunKey));
    const rows = await db
      .select({
        attemptId: simTraces.attemptId,
        scormAttemptId: simTraces.scormAttemptId,
        runStartedAt: simTraces.runStartedAt,
        seq: simTraces.seq,
        final: simTraces.final,
        truncated: simTraces.truncated,
        encoding: simTraces.encoding,
        body: simTraces.body,
      })
      .from(simTraces)
      .where(runsCondition(questionId, runs))
      .orderBy(simTraces.attemptId, simTraces.scormAttemptId, simTraces.runStartedAt, simTraces.seq);
    return rows
      .map((r) => ({
        owner: ownerOf(r),
        runStartedAt: r.runStartedAt,
        seq: r.seq,
        final: r.final,
        truncated: r.truncated,
        encoding: r.encoding,
        body: Buffer.from(r.body),
      }))
      .filter((c) => wanted.has(simTraceRunKey({ ...c.owner, runStartedAt: c.runStartedAt })));
  }

  /**
   * What is stored of each run's trace, without reading the bodies (П6-7).
   *
   * @param questionId The scenario question.
   * @param runs The runs; an empty list reads nothing.
   * @returns One entry per run that has at least one chunk; a run without a trace is absent.
   */
  async presenceOfRuns(questionId: string, runs: readonly SimTraceRunKey[]): Promise<SimTraceRunPresence[]> {
    if (runs.length === 0) return [];
    const wanted = new Set(runs.map(simTraceRunKey));
    const rows = await db
      .select({
        attemptId: simTraces.attemptId,
        scormAttemptId: simTraces.scormAttemptId,
        runStartedAt: simTraces.runStartedAt,
        chunks: sql<string>`count(*)`,
        maxSeq: sql<string>`max(${simTraces.seq})`,
        final: sql<boolean>`bool_or(${simTraces.final})`,
        truncated: sql<boolean>`bool_or(${simTraces.truncated})`,
        bytes: sql<string>`sum(${simTraces.bytes})`,
      })
      .from(simTraces)
      .where(runsCondition(questionId, runs))
      .groupBy(simTraces.attemptId, simTraces.scormAttemptId, simTraces.runStartedAt);
    return rows
      .map((r) => ({
        owner: ownerOf(r),
        runStartedAt: r.runStartedAt,
        chunks: Number(r.chunks),
        maxSeq: Number(r.maxSeq),
        final: r.final === true,
        truncated: r.truncated === true,
        bytes: Number(r.bytes),
      }))
      .filter((p) => wanted.has(simTraceRunKey({ ...p.owner, runStartedAt: p.runStartedAt })));
  }
}
