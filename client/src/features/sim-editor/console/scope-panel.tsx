/**
 * @module features/sim-editor/console/scope-panel
 * @description The properties of a command of the session graph (stage К2, tasks 5 and 6; cards 17.9, 17.10, 17.12,
 * 17.13): an arrow — the command that moves the session from one mode into another — or a command on the spot.
 *
 * «Команда» gives the mode command another command of the dictionary; the arrow opens it in the dictionary. An arrow
 * has «Из режима» — the command with all its branches moves into another mode — and «В режим» — every reaction that
 * leads into the mode leads into another one. Then the switch of the command: its branches with conditions over the
 * line, the console, the fields and the attributes, their reactions and «иначе»; the branches of a selected arrow are
 * marked. The switch is the whole command: one command of a mode can lead into a mode in one branch and stay in
 * another (card 17.9, «Вторая стрелка той же команды из того же режима — её следующая ветка»).
 */
import { FormField, IconButton, Select, Text } from "@skillum/ui-kit";
import type { ConsoleDef, Scenario } from "@shared/sim/contract";
import {
  allEffects, commandPaths, commandText, moveScope, retargetTransition, scopeCommands, scopeSlot, setScopeCommand, type ScopeAt,
} from "../document/consoles";
import type { Selection } from "../document/selection";
import type { EventApply } from "../reactions/effects-list";
import { ReactionsSwitch } from "../reactions/reactions-switch";
import { consoleRxScope, newEffectIn } from "../reactions/reactions-model";
import { Icon } from "../window/icons";
import { consoleBodies } from "./effect-editors";
import { EVERYWHERE } from "./graph-model";

/** The caption under an arrow and under a command on the spot. */
export const EDGE_CAPTION = "Условие решает, состоится ли переход: не выполнено — сессия остаётся в прежнем режиме. Виды условия: флаг, значение аргумента, строка, режим консоли, поля и атрибуты";
export const HERE_CAPTION = "Атрибут хранит последний ввод: цель смотрит на значение при проверке, переход — в момент перехода. Ошибка в синтаксисе строки до записи не доходит";

/** Props of {@link ScopePanel}. */
export interface ScopePanelProps {
  scenario: Scenario;
  console: ConsoleDef;
  sel: Extract<Selection, { kind: "consoleScope" }>;
  apply: EventApply;
  onSelect: (sel: Selection) => void;
}

/**
 * The panel of a command of the graph.
 *
 * @param p - The console, the selection and how a change is applied.
 * @returns The panel.
 */
export function ScopePanel(p: ScopePanelProps) {
  const { scenario: s, console: c, sel } = p;
  const at: ScopeAt = sel.mode ?? { everywhere: true };
  const title = (id: string | undefined) => (id === undefined || id === EVERYWHERE ? "Во всех режимах" : c.modes.find((m) => m.id === id)?.title ?? id);
  const here = scopeCommands(c, at) ?? [];
  const mc = here.find((x) => x.command === sel.command);
  const scope = consoleRxScope(s, { console: c.id, command: sel.command, ...(sel.mode !== undefined ? { mode: sel.mode } : {}) });
  const r = { ...(mc?.branches ? { branches: mc.branches } : {}), ...(mc?.otherwise ? { otherwise: mc.otherwise } : {}) };
  const into = (e: { mode?: string; console?: string }) => e.mode === sel.to && (e.console === undefined || e.console === c.id);
  const marked = sel.to === undefined ? [] : (mc?.branches ?? []).flatMap((b, i) => (allEffects({ branches: [b] }).some((e) => "mode" in e && into(e)) ? [i] : []));
  const from = title(sel.mode);
  // «иначе» of an arrow says where the session stays — unless that branch moves it too.
  const tail = (mc?.branches ?? []).find((b) => b.when === undefined)?.effects ?? mc?.otherwise ?? [];
  const stays = !allEffects({ otherwise: tail }).some((e) => "mode" in e);
  const scopeOf = (id: string): ScopeAt => (id === EVERYWHERE ? { everywhere: true } : id);
  const acts = (id: string) => (scopeCommands(c, scopeOf(id)) ?? []).some((x) => x.command === sel.command);

  const commandSelect = (
    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
      <div className="ou-grow tb-simed-mono">
        <Select
          size="s"
          fullWidth
          aria-label="Команда"
          value={sel.command}
          options={commandPaths(c).map((path) => ({ value: path, label: commandText(c, path), disabled: path !== sel.command && here.some((x) => x.command === path) }))}
          onChange={(v) => {
            if (v === sel.command) return;
            p.apply("Сменить команду", (doc) => setScopeCommand(doc, c.id, at, sel.command, v));
            p.onSelect({ ...sel, command: v });
          }}
        />
      </div>
      <IconButton
        icon={<Icon name="arrow-right" size={14} />}
        aria-label="Открыть команду в словаре"
        title="Открыть команду в словаре"
        size="xs"
        onClick={() => p.onSelect({ kind: "consoleCommand", console: c.id, command: sel.command })}
      />
    </div>
  );

  return (
    <div className="tb-simed-stack">
      <FormField label="Команда" hint="Из словаря консоли: флаги, аргументы и справка — там">{commandSelect}</FormField>
      {sel.to !== undefined ? (
        <div className="ou-formgroup ou-formgroup--two tb-simed-fromto">
          <FormField label="Из режима">
            <Select
              size="s"
              fullWidth
              aria-label="Из режима"
              value={sel.mode ?? EVERYWHERE}
              options={[
                ...c.modes.map((m) => ({ value: m.id, label: m.title, disabled: m.id !== sel.mode && acts(m.id) })),
                { value: EVERYWHERE, label: "Во всех режимах", disabled: sel.mode !== undefined && acts(EVERYWHERE) },
              ]}
              onChange={(v) => {
                if (v === (sel.mode ?? EVERYWHERE)) return;
                p.apply("Изменить начало перехода", (doc) => moveScope(doc, c.id, at, sel.command, scopeOf(v)));
                const { mode: _m, ...rest } = sel;
                p.onSelect(v === EVERYWHERE ? rest : { ...rest, mode: v });
              }}
            />
          </FormField>
          <FormField label="В режим">
            <Select
              size="s"
              fullWidth
              aria-label="В режим"
              value={sel.to}
              options={c.modes.map((m) => ({ value: m.id, label: m.title }))}
              onChange={(v) => {
                if (v === sel.to) return;
                p.apply("Изменить конец перехода", (doc) => retargetTransition(doc, c.id, at, sel.command, sel.to!, v));
                p.onSelect({ ...sel, to: v });
              }}
            />
          </FormField>
        </div>
      ) : (
        <FormField label="Режим">
          <Text variant="body-s">{`${from} — не меняется`}</Text>
        </FormField>
      )}
      {mc && (
        <ReactionsSwitch
          scenario={s}
          addr={scopeSlot(c.id, at, sel.command)}
          r={r}
          apply={p.apply}
          scope={scope}
          holderKey={`${c.id}:${sel.mode ?? EVERYWHERE}:${sel.command}`}
          place="console"
          whenTitle={sel.to !== undefined ? "Выполняется, если" : "Если"}
          elseTitle={sel.to !== undefined && sel.mode !== undefined && stays ? `иначе — остаётся в «${from}»` : "иначе"}
          marked={marked}
          first={() => newEffectIn(s, scope, "print")}
          extra={consoleBodies({ scenario: s, console: c, scope, apply: p.apply, ...(sel.mode !== undefined ? { stay: from } : {}) })}
        />
      )}
      <Text variant="caption" tone="muted">{sel.to !== undefined ? EDGE_CAPTION : HERE_CAPTION}</Text>
    </div>
  );
}
