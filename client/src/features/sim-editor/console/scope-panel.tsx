/**
 * @module features/sim-editor/console/scope-panel
 * @description The properties of a command of the session graph (stage К2; cards 17.9, 17.10): an arrow — the command
 * that moves the session from one mode into another — or a command on the spot. Task 5 gives where it stands: the
 * command of the dictionary, which opens it, and the modes; the conditions and reactions come with task 6.
 */
import { FormField, Text } from "@skillum/ui-kit";
import type { ConsoleDef } from "@shared/sim/contract";
import { commandText } from "../document/consoles";
import type { Selection } from "../document/selection";
import { Icon } from "../window/icons";
import { EVERYWHERE } from "./graph-model";

/** What stands in place of the conditions and reactions until task 6. */
export const SCOPE_LATER = "Условия и реакции команды появятся на следующих этапах редактора";

/** Props of {@link ScopePanel}. */
export interface ScopePanelProps {
  console: ConsoleDef;
  sel: Extract<Selection, { kind: "consoleScope" }>;
  onSelect: (sel: Selection) => void;
}

/**
 * A row that opens an object.
 *
 * @param p - The icon, the text and what it opens.
 * @returns The row.
 */
function GoRow(p: { icon: string; text: string; mono?: boolean; onGo: () => void }) {
  return (
    <div
      className="tb-simed-routescene"
      role="button"
      tabIndex={0}
      onClick={p.onGo}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.onGo(); } }}
    >
      <Icon name={p.icon} size={14} />
      <Text variant={p.mono ? "mono-s" : "body-s"}>{p.text}</Text>
      <span className="ou-grow" />
      <Icon name="chevron-right" size={14} />
    </div>
  );
}

/**
 * The panel of a command of the graph.
 *
 * @param p - The console, the selection and where its rows lead.
 * @returns The panel.
 */
export function ScopePanel(p: ScopePanelProps) {
  const { console: c, sel } = p;
  const title = (id: string | undefined) => (id === undefined || id === EVERYWHERE ? "Во всех режимах" : c.modes.find((m) => m.id === id)?.title ?? id);
  const mode = (id: string | undefined) => (id === undefined
    ? <Text variant="body-s">Во всех режимах</Text>
    : <GoRow icon="circle-dot" text={title(id)} onGo={() => p.onSelect({ kind: "console", console: c.id, mode: id })} />);
  return (
    <div className="tb-simed-stack">
      <FormField label="Команда" hint="Из словаря консоли: флаги, аргументы и справка — там">
        <GoRow icon="terminal" text={commandText(c, sel.command)} mono onGo={() => p.onSelect({ kind: "consoleCommand", console: c.id, command: sel.command })} />
      </FormField>
      {sel.to !== undefined ? (
        <>
          <FormField label="Из режима">{mode(sel.mode)}</FormField>
          <FormField label="В режим">{mode(sel.to)}</FormField>
        </>
      ) : (
        <FormField label="Режим">
          <Text variant="body-s">{`${title(sel.mode)} — не меняется`}</Text>
        </FormField>
      )}
      <Text variant="caption" tone="muted">{SCOPE_LATER}</Text>
    </div>
  );
}
