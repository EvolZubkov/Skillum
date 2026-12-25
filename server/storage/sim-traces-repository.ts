/**
 * @module server/storage/sim-traces-repository
 * @description Steps П2 and П5 (PLAN_sim_trace.md, П2-8, П2-12 - П2-14): the store of the full trace of scenario
 * runs, `sim_traces` — one row per chunk as it came from the player. Writing is idempotent by `(owner, question,
 * run, seq)`: a chunk resent after a lost answer is «already there», not a second row. The retention sweep deletes
 * the chunks older than the period of their own test, read live from `tests.sim_trace_retention_days`.
 *
 * Exposed through the `IStorage` facade; routes do not import this module.
 */
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { simTraces } from "@shared/schema";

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
}
