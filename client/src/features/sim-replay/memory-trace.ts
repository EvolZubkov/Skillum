/**
 * @module features/sim-replay/memory-trace
 * @description Step П6 (PLAN_sim_trace_analytics.md, task 7; П6-10): the trace of an author's run, kept in the memory
 * of the window. The editor's «Тестовый прогон» and the debug player record the run as a participant's run is recorded
 * (`shared/sim/trace`), but the chunks go nowhere: they are collected in an array the host holds while the result of
 * the run is open. A replay reads them back into one stream. The author is not a participant, and the base of traces is
 * about participants: nothing of this is sent or stored.
 */
import { decodeTraceWire, type TraceChunk, type TraceWireChunk } from "@shared/sim/trace-codec";
import type { PlayerTraceOptions } from "@shared/sim/trace";
import { readTrace, type ReadTrace } from "@shared/sim/trace-read";

/** The chunks of one run in the window's memory. */
export interface MemoryTrace {
  /** The option `trace` of the player: every ready chunk is kept here. */
  options: PlayerTraceOptions;
  /** The chunks so far, in the order they came. */
  chunks(): readonly TraceWireChunk[];
  /** Forget them: a new run, the result closed. */
  clear(): void;
}

/**
 * A fresh memory for the trace of a run.
 *
 * @returns The memory and the option to hand to the player.
 */
export function memoryTrace(): MemoryTrace {
  let kept: TraceWireChunk[] = [];
  return {
    options: { send: (chunk) => { kept.push(chunk); } },
    chunks: () => kept,
    clear: () => { kept = []; },
  };
}

/**
 * The trace of a run from the chunks kept in memory. A chunk that cannot be read is left out: the reader marks the gap.
 *
 * @param run `SimResult.startedAt` of the run.
 * @param wires The chunks as the recorder handed them over.
 * @returns The trace; `null` — nothing was recorded.
 */
export async function readMemoryTrace(run: string, wires: readonly TraceWireChunk[]): Promise<ReadTrace | null> {
  const chunks: TraceChunk[] = [];
  for (const wire of wires) {
    if (wire.run !== run) continue;
    try {
      chunks.push(await decodeTraceWire(wire));
    } catch {
      // A chunk the browser cannot unpack: the stream goes on past the gap.
    }
  }
  return chunks.length > 0 ? readTrace(run, chunks) : null;
}
