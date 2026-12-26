/**
 * @module server/services/sim-trace-intake
 * @description Steps П2 and П5 (PLAN_sim_trace.md, П2-12, П2-13): the intake of a chunk of a scenario run's full
 * trace, shared by the web route (`POST /api/attempts/:attemptId/sim-trace`) and the telemetry event
 * (`POST /api/scorm-telemetry/sim-trace`). It reads and checks the chunk, enforces the per-run cap and stores it;
 * who owns the chunk (an attempt or a passage) and whether the sender may write it, the route decides.
 */
import { storage } from "../storage";

/** A decoded chunk body may not exceed this (П2-12). */
export const SIM_TRACE_CHUNK_MAX_BYTES = 512 * 1024;

/** The stored trace of one run may not exceed this (П2-12): about twice the 2 MB limit compressed. */
export const SIM_TRACE_RUN_MAX_BYTES = 4 * 1024 * 1024;

/** A chunk as the player sends it. */
export interface SimTraceChunkBody {
  questionId: string;
  run: string;
  seq: number;
  final: boolean;
  truncated: boolean;
  enc: "gzip" | "json";
  body: Buffer;
}

/** Why a chunk was not stored, as an HTTP answer. */
export interface SimTraceRejection {
  status: number;
  error: string;
}

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;

/**
 * Read a chunk from a request body: `{ questionId, run, seq, final, truncated, enc, body }`.
 *
 * @param raw The body (the web) or the signed `data` (telemetry).
 * @returns The chunk, or why it is not one.
 */
export function readSimTraceChunk(raw: unknown): SimTraceChunkBody | SimTraceRejection {
  const bad = (error: string): SimTraceRejection => ({ status: 400, error });
  if (!raw || typeof raw !== "object") return bad("Trace chunk expected");
  const r = raw as Record<string, unknown>;
  if (!isText(r.questionId, 64)) return bad("questionId required");
  if (!isText(r.run, 64)) return bad("run required");
  if (typeof r.seq !== "number" || !Number.isInteger(r.seq) || r.seq < 0 || r.seq > 100_000) return bad("seq must be a non-negative integer");
  if (r.enc !== "gzip" && r.enc !== "json") return bad("enc must be gzip or json");
  if (typeof r.body !== "string" || r.body.length === 0) return bad("body required");
  // Base64 is 4/3 of the bytes: refuse an oversized text before decoding it.
  const limit = r.enc === "gzip" ? Math.ceil((SIM_TRACE_CHUNK_MAX_BYTES * 4) / 3) + 4 : SIM_TRACE_CHUNK_MAX_BYTES;
  if (r.body.length > limit) return { status: 413, error: "Trace chunk too large" };
  let body: Buffer;
  if (r.enc === "gzip") {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(r.body)) return bad("body must be base64");
    body = Buffer.from(r.body, "base64");
  } else {
    body = Buffer.from(r.body, "utf8");
  }
  if (body.length === 0) return bad("body required");
  if (body.length > SIM_TRACE_CHUNK_MAX_BYTES) return { status: 413, error: "Trace chunk too large" };
  return {
    questionId: r.questionId,
    run: r.run,
    seq: r.seq,
    final: r.final === true,
    truncated: r.truncated === true,
    enc: r.enc,
    body,
  };
}

/** Is a value a rejection rather than a chunk? */
export function isSimTraceRejection(v: SimTraceChunkBody | SimTraceRejection): v is SimTraceRejection {
  return "status" in v && "error" in v;
}

/**
 * Store a checked chunk of an owner: a repeat is fine, a run past its cap is refused.
 *
 * @param owner The attempt (web) or the passage (telemetry), and the test of it.
 * @param chunk The chunk.
 * @param now The moment of receipt.
 * @returns `stored` / `duplicate`, or a rejection.
 */
export async function storeSimTraceChunk(
  owner: { testId: string } & ({ attemptId: string } | { scormAttemptId: string }),
  chunk: SimTraceChunkBody,
  now: Date,
): Promise<"stored" | "duplicate" | SimTraceRejection> {
  const ownerKey = "attemptId" in owner ? { attemptId: owner.attemptId } : { scormAttemptId: owner.scormAttemptId };
  const used = await storage.getSimTraceRunBytes(ownerKey, chunk.questionId, chunk.run);
  if (used + chunk.body.length > SIM_TRACE_RUN_MAX_BYTES) return { status: 413, error: "Run trace limit reached" };
  return storage.storeSimTraceChunk({
    testId: owner.testId,
    ...ownerKey,
    questionId: chunk.questionId,
    runStartedAt: chunk.run,
    seq: chunk.seq,
    final: chunk.final,
    truncated: chunk.truncated,
    encoding: chunk.enc,
    body: chunk.body,
    receivedAt: now,
  });
}

/** A fixed-window rate limit kept in memory, per key. */
export class SimTraceRateLimit {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly limit: number, private readonly windowMs = 60_000) {}

  /** Count a request; `false` — over the limit. */
  take(key: string, now = Date.now()): boolean {
    const w = this.windows.get(key);
    if (!w || w.resetAt <= now) {
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      if (this.windows.size > 10_000) {
        for (const [k, v] of this.windows) if (v.resetAt <= now) this.windows.delete(k);
      }
      return true;
    }
    if (w.count >= this.limit) return false;
    w.count += 1;
    return true;
  }
}
