/**
 * @module server/services/sim/run-protocol
 *
 * «Сценарий в ИС», этап Э5, задача 5 (PLAN_sim_e5_run.md, Э5-8): the Excel file of «Выгрузить протокол в Excel» of
 * the author's test run. The window sends its document, the device played, the protocol and the result; the rows are
 * the same `protocolRows` the window shows, so the file and the screen never differ. Nothing is stored: a test run
 * reaches neither the database nor the analytics.
 *
 * The book has one sheet «Протокол» (time, action, tag, way, cost) and, when the run has ended with goal checks, a
 * sheet «Итог» with the outcome, the checks and the share by weights.
 */
import ExcelJS from "exceljs";
import type { SimEvent, SimResult } from "@shared/sim/contract";
import { attributeWrites, costText, fieldValueWords, protocolRows, withWriteRows } from "@shared/sim/protocol-rows";
import { asScenario, ScenarioReadError } from "@shared/sim/upgrade";
import { playable } from "@shared/sim/variant";

/** A refusal of the request: the status and the words for the author. */
export class RunProtocolError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "RunProtocolError";
  }
}

/** What the window sends. */
export interface RunProtocolInput {
  scenario: unknown;
  device: unknown;
  events: unknown;
  result?: unknown;
  /** The run started «from the selected scene» (stage К2, task 13.2): the replay of the attribute writes starts there. */
  startScene?: unknown;
}

/** Words of the outcomes on the sheet «Итог». */
const OUTCOMES: Record<string, string> = {
  success: "Цель достигнута",
  partial: "Цель достигнута частично",
  fail: "Цель не достигнута",
  finale: "Финал",
  exited: "Выход досрочно",
  declared: "Участник завершил",
  timeout: "Время вышло",
};

/**
 * Is it an event of the protocol, as far as the rows need: an object with a numeric time and a known type?
 *
 * @param e - A candidate.
 * @returns Whether it is.
 */
function isEvent(e: unknown): e is SimEvent {
  return !!e && typeof e === "object" && typeof (e as SimEvent).t === "number" && typeof (e as SimEvent).type === "string";
}

/**
 * The file name of a protocol: «Протокол прогона — <title>.xlsx», without characters a file system refuses.
 *
 * @param title - The scenario's title.
 * @returns The name.
 */
export function runProtocolFileName(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return `Протокол прогона — ${clean || "сценарий"}.xlsx`;
}

/**
 * Builds the book of a run's protocol.
 *
 * @param input - The window's document, the device, the protocol and the result.
 * @returns The file and its name.
 * @throws RunProtocolError 422 for a document that is not a scenario or a protocol that is not a list of events.
 */
export async function buildRunProtocolBook(input: RunProtocolInput): Promise<{ buffer: Buffer; fileName: string }> {
  let view;
  try {
    view = playable(asScenario(input.scenario as never), typeof input.device === "string" ? input.device : undefined);
  } catch (error) {
    if (error instanceof ScenarioReadError) throw new RunProtocolError(422, error.message);
    throw new RunProtocolError(422, "Сценарий не прочитан");
  }
  if (!Array.isArray(input.events) || !input.events.every(isEvent)) throw new RunProtocolError(422, "Протокол не передан");
  // The rows of the window: one per event, then the attributes a line wrote (card 17.22), found by a replay.
  const startScene = typeof input.startScene === "string" ? input.startScene : undefined;
  const rows = withWriteRows(protocolRows(input.events, view), attributeWrites(input.events, view, startScene), view);

  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Протокол");
  sheet.columns = [
    { header: "Время", key: "time", width: 10 },
    { header: "Действие", key: "action", width: 56 },
    { header: "Метка", key: "tag", width: 14 },
    { header: "Способ", key: "via", width: 14 },
    { header: "Цена", key: "cost", width: 10 },
  ];
  sheet.getRow(1).font = { bold: true };
  for (const r of rows) sheet.addRow({ time: r.time, action: r.action, tag: r.tag?.text ?? "", via: r.via, cost: r.cost });

  const result = input.result && typeof input.result === "object" ? (input.result as SimResult) : null;
  if (result && typeof result.outcome === "string") {
    const sum = book.addWorksheet("Итог");
    sum.columns = [{ key: "a", width: 40 }, { key: "b", width: 40 }, { key: "c", width: 16 }];
    sum.addRow({ a: "Сценарий", b: view.meta.title });
    sum.addRow({ a: "Исход", b: OUTCOMES[result.outcome] ?? result.outcome });
    const goal = result.goal;
    if (goal && Array.isArray(goal.checks)) {
      if (goal.end === "abort" && goal.error) sum.addRow({ a: "Ошибка", b: goal.error });
      sum.addRow({});
      const head = sum.addRow({ a: "Проверка", b: "Значение", c: "Выполнена" });
      head.font = { bold: true };
      for (const c of goal.checks) {
        const field = typeof c.field === "string" ? c.field : "";
        const value = field.startsWith("op:")
          ? ((result.operations ?? []).some((o) => o.id === field.slice(3)) ? "отмечена" : "не отмечена")
          : fieldValueWords(view.fields.find((f) => f.id === field), result.fields?.[field] ?? "");
        sum.addRow({ a: c.title ?? field, b: value, c: c.passed ? "да" : "нет" });
      }
      sum.addRow({});
      sum.addRow({ a: "Доля по весам", b: costText(Number(goal.share) || 0) });
    }
  }

  const buffer = Buffer.from(await book.xlsx.writeBuffer());
  return { buffer, fileName: runProtocolFileName(view.meta.title) };
}
