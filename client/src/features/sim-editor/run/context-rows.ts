/**
 * @module features/sim-editor/run/context-rows
 * @description The rows of a context menu in the protocol of the author's test run (card 11.7; decision 60): the
 * opening of a context menu reads «Правый клик: «Таблица»» (or «Shift+F10: …» from the keyboard) with the tag «открыто:
 * Меню строки списка», instead of the bare «Меню «…»» of `shared/sim/protocol-rows`. The rows of the shared words keep
 * their order: one row per event.
 */
import type { MenuDef, SimEvent } from "@shared/sim/contract";
import type { ProtocolRow, ProtocolTagTone } from "@shared/sim/protocol-rows";
import type { PlayableScenario } from "@shared/sim/variant";

/** A protocol row of the window: the shared tones plus «info» for an opened context menu and «neutral» for «шаг» of a recording. */
export type RunRow = Omit<ProtocolRow, "tag"> & { tag?: { text: string; tone: ProtocolTagTone | "info" | "neutral" } };

/**
 * Rewrites the rows of context menu openings.
 *
 * @param events - The events of the run.
 * @param rows - Their rows in the shared words, one per event.
 * @param scenario - The played scenario.
 * @returns The rows of the window.
 */
export function withContextRows(events: readonly SimEvent[], rows: readonly ProtocolRow[], scenario: PlayableScenario): RunRow[] {
  const menus = new Map<string, MenuDef>(scenario.menus.map((m) => [m.id, m]));
  return rows.map((r, i): RunRow => {
    const e = events[i];
    if (e?.type !== "menu" || !e.open || e.item !== undefined || e.on === undefined || menus.get(e.menu)?.kind !== "context") return r;
    const scene = scenario.scenes.find((s) => s.id === e.scene);
    const zone = scene?.zones?.find((z) => z.id === e.on);
    const target = `«${zone?.title ?? e.on}»`;
    return {
      ...r,
      action: `${e.via === "keyboard" ? "Shift+F10" : "Правый клик"}: ${target}`,
      tag: { text: `открыто: ${menus.get(e.menu)?.title ?? e.menu}`, tone: "info" },
    };
  });
}
