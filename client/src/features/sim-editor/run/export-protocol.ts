/**
 * @module features/sim-editor/run/export-protocol
 * @description «Выгрузить протокол в Excel» of the author's test run (PLAN_sim_e5_run.md, Э5-8): the window sends its
 * document, the device, the protocol and the result to `POST /api/questions/:id/scenario-draft/run-protocol`, the
 * server builds the book from the same rows the window shows, and the browser saves the file.
 */
import type { Scenario, SimEvent, SimResult } from "@shared/sim/contract";

/** What the server needs to write the protocol. */
export interface RunProtocolPayload {
  scenario: Scenario;
  device: string;
  events: readonly SimEvent[];
  result: SimResult;
  /** The run started «from the selected scene»: the replay that finds the attribute writes starts there too. */
  startScene?: string;
}

/**
 * The file name the server gave in `Content-Disposition`, `filename*` first.
 *
 * @param header - The header, if any.
 * @param fallback - The name when there is none.
 * @returns The name.
 */
export function fileNameFrom(header: string | null, fallback: string): string {
  const star = header && /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try { return decodeURIComponent(star[1]); } catch { /* fall through */ }
  }
  const plain = header && /filename="([^"]+)"/i.exec(header);
  return plain ? plain[1] : fallback;
}

/**
 * Asks the server for the protocol book and saves it.
 *
 * @param questionId - The question of the scenario.
 * @param payload - The document, the device, the protocol and the result.
 * @throws Error when the server refuses or is not reached.
 */
export async function downloadRunProtocol(questionId: string, payload: RunProtocolPayload): Promise<void> {
  const res = await fetch(`/api/questions/${encodeURIComponent(questionId)}/scenario-draft/run-protocol`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(data.error ?? "Протокол не выгружен");
  }
  // A server that does not know the address answers with the page of the application, not a book.
  if (!(res.headers.get("Content-Type") ?? "").includes("spreadsheetml")) throw new Error("Сервер не вернул файл протокола");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileNameFrom(res.headers.get("Content-Disposition"), "Протокол прогона.xlsx");
  link.click();
  URL.revokeObjectURL(url);
}
