/**
 * @module features/sim-editor/console/command-panel
 * @description The properties of a dictionary command of a console (stage К2, cards 17.3–17.5; decision 129). A
 * command parsed by words: «Основное» (the name, other names, the description, «Разбор строки»), «Флаги» — each with
 * its names, a value «Любое», «Из списка» or «По правилу» (the PRD-57 rule block) and «Обязательный», «Аргументы» —
 * the name in usage, the rule, «Записать в поле» and «Забирает остаток строки», «Подкоманды», «Несовместимые флаги»
 * and «Справка» printed by the player's own code. A subcommand: the name, the description, its arguments and flags,
 * the help and its address. A command parsed by a regular expression: the expression, «Группы» with the field each
 * writes into, «Проверка на примере» recomputed as the author types, and the help that holds only the description.
 * Every command has «Где действует» (cards 17.7, 17.8): its scopes — the mode, what it does there, «Открыть на графе»,
 * «Убрать» — and «Добавить область действия»; a scope is the mode command the graph draws.
 * Every change is one command of the document with undo; typing a rule is one edit however long it goes.
 */
import {
  Accordion, AccordionItem, Button, Combobox, DataGrid, FormField, IconButton, Input, SegmentedControl, Select, Switch, Tag, Text,
  type ComboboxOption, type DataGridColumn,
} from "@skillum/ui-kit";
import { useState } from "react";
import type { AnswerRuleSet } from "@shared/answer-check";
import type { ConsoleArg, ConsoleCommand, ConsoleDef, ConsoleFlag, Scenario } from "@shared/sim/contract";
import {
  addArg, addFlag, commandAt, moveScope, removeArg, removeFlag, removeScope, setArg, setCommand, setCommandParse, setFlag,
  setScopeTarget, type ArgPatch, type CommandPatch, type FlagPatch, type ScopeAt,
} from "../document/consoles";
import type { Selection } from "../document/selection";
import { CommitInput } from "../inspector/fields";
import { RuleSetEditor } from "../reactions/rule-set-editor";
import type { FieldApply } from "../inspector/field-def-panel";
import { Icon } from "../window/icons";
import { PATTERN_NO_SUB } from "./console-actions";
import { scopeLines, SCOPES_CAPTION, type ScopeLine } from "./dict-model";
import { EVERYWHERE } from "./graph-model";
import {
  argInner, argName, argSubtitle, argTitleOf, captureOptions, commandHelp, effectiveConsoleLook, flagName, flagSubtitle,
  flagValueMode, pairsSubtitle, patternError, patternGroups, patternProbe, type FlagValueMode,
} from "./console-model";

/** The hint of «Описание» (card 17.3). */
export const SUMMARY_HINT = "Первая строка справки и подпись в списке по Tab";

/** The hint of «Разбор строки» by an expression (card 17.5). */
export const PATTERN_PARSE_HINT = "Для команды, которую не описать флагами и аргументами. Флагов, аргументов и подкоманд у неё нет";

/** The hint of «Выражение». */
export const PATTERN_HINT = "По всей строке. Именованная группа (?<имя>…) может писать значение в поле";

/** The hint of «Со значением». */
export const VALUE_HINT = "Значение — следующим словом, после «=» или слитно: -n5";

/** The hint of «Записать в поле» of an argument (card 17.4). */
export const CAPTURE_HINT = "Только текстовое поле. Значение пишется, как реакция «Вписать значение», до реакций на команду";

/** The hint of «Забирает остаток строки». */
export const REST_HINT = "Только у последнего аргумента: всё, что осталось после него, — одно значение";

/** The caption under a command parsed by an expression. */
export const PATTERN_CAPTION = "Строка не совпала с выражением — ошибка «не подходит по правилу»: плеер печатает описание команды";

/** A name typed with spaces. */
export const NAME_ERROR = "Имя — одно слово, без пробелов";

const PARSE = [
  { value: "words", label: "Флаги и аргументы" },
  { value: "pattern", label: "Регулярное выражение" },
];

const VALUE_MODES: { value: FlagValueMode; label: string }[] = [
  { value: "any", label: "Любое" },
  { value: "list", label: "Из списка" },
  { value: "rule", label: "По правилу" },
];

/** An empty rule set: «По правилу» before the first rule. */
const EMPTY_RULES: AnswerRuleSet = { answerKind: "text", join: "any", rules: [] };

/** Props of {@link CommandPanel}. */
export interface CommandPanelProps {
  scenario: Scenario;
  console: ConsoleDef;
  /** The address: `<command>` or `<command>/<subcommand>`. */
  path: string;
  /** One named change; edits with the same `merge` key in a row are one (typing a rule). */
  apply: FieldApply;
  /** A subcommand row: its own properties. */
  onSelect: (sel: Selection) => void;
  /** «Добавить подкоманду»: a new subcommand, opened. */
  onAddSub: () => void;
  /** «Добавить область действия» (card 17.8): the window offers the modes at that point. */
  onAddScope?: (at: { x: number; y: number }) => void;
}

/**
 * The properties of a dictionary command (cards 17.3–17.5).
 *
 * @param p - The command and what changes it.
 * @returns The sections.
 */
export function CommandPanel(p: CommandPanelProps) {
  const { scenario: s, console: c, path, apply } = p;
  const cmd = commandAt(c, path);
  if (!cmd) return null;
  const sub = path.includes("/");
  const pattern = cmd.pattern !== undefined;
  const set = (label: string, patch: CommandPatch) => apply(label, (d) => setCommand(d, c.id, path, patch));
  const help = commandHelp(s, c, path);
  const font = effectiveConsoleLook(s, c).font;
  const scopes = scopeLines(s, c, path);
  const whereSubtitle = scopesSubtitle(scopes);
  const whereSection = <WhereSection scenario={s} console={c} path={path} scopes={scopes} apply={apply} onSelect={p.onSelect} onAdd={p.onAddScope} />;
  const helpPre = <pre className="tb-simed-conpre" style={{ fontFamily: `"${font}", Consolas, "Courier New", monospace` }}>{help.join("\n")}</pre>;
  const main = (
    <div className="tb-simed-stack">
      <FormField label="Имя">
        <div className="tb-simed-mono">
          <CommitInput
            value={cmd.name}
            label="Имя"
            onCommit={(v) => {
              if (!v.trim()) return "Введите имя";
              if (/\s/.test(v.trim())) return NAME_ERROR;
              set(sub ? "Переименовать подкоманду" : "Переименовать команду", { name: v.trim() });
              return null;
            }}
          />
        </div>
      </FormField>
      {!sub && !pattern && (
        <FormField label="Другие имена">
          <WordsField
            label="Другие имена"
            values={cmd.aliases ?? []}
            placeholder="Добавить имя"
            normalize={(r) => r.trim().replace(/\s+/g, "")}
            onChange={(list) => set("Изменить другие имена", { aliases: list.length ? list : undefined })}
          />
        </FormField>
      )}
      <FormField label="Описание" hint={sub ? undefined : SUMMARY_HINT}>
        <CommitInput value={cmd.summary ?? ""} label="Описание" onCommit={(v) => { set("Изменить описание команды", { summary: v.trim() || undefined }); return null; }} />
      </FormField>
      {!sub && (
        <FormField label="Разбор строки" hint={pattern ? PATTERN_PARSE_HINT : undefined}>
          <SegmentedControl
            size="s"
            stretch
            aria-label="Разбор строки"
            value={pattern ? "pattern" : "words"}
            items={PARSE.map((x) => (x.value === "pattern" && cmd.sub?.length ? { ...x, disabled: true } : x))}
            onChange={(v) => apply(v === "pattern" ? "Разбирать команду выражением" : "Разбирать команду флагами", (d) => setCommandParse(d, c.id, path, v as "words" | "pattern"))}
          />
          {!pattern && cmd.sub?.length ? <Text variant="caption" tone="muted">{PATTERN_NO_SUB}</Text> : null}
        </FormField>
      )}
      {pattern && (
        <FormField label="Выражение" hint={PATTERN_HINT}>
          <div className="tb-simed-mono">
            <CommitInput
              value={cmd.pattern ?? ""}
              label="Выражение"
              onCommit={(v) => {
                if (!v.trim()) return "Введите выражение";
                const err = patternError(v);
                if (err) return err;
                set("Изменить выражение", { pattern: v });
                return null;
              }}
            />
          </div>
        </FormField>
      )}
    </div>
  );

  if (pattern) {
    return (
      <>
        <Accordion key={path} variant="plain" type="multiple" defaultValue={["main", "groups", "probe", "where"]}>
          <AccordionItem value="main" title="Основное">{main}</AccordionItem>
          <AccordionItem value="groups" title="Группы" subtitle={`${patternGroups(cmd.pattern!).length} из выражения`}>
            <GroupsTable scenario={s} command={cmd} onCapture={(capture) => set("Изменить запись группы", { capture })} />
          </AccordionItem>
          <AccordionItem value="probe" title="Проверка на примере">
            <PatternProbeSection console={c} pattern={cmd.pattern!} />
          </AccordionItem>
          <AccordionItem value="where" title="Где действует" subtitle={whereSubtitle}>{whereSection}</AccordionItem>
          <AccordionItem value="help" title="Справка" subtitle="только описание: выражение в справку не попадает">{helpPre}</AccordionItem>
        </Accordion>
        <Text variant="caption" tone="muted">{PATTERN_CAPTION}</Text>
      </>
    );
  }

  const flags = <FlagsSection scenario={s} console={c} path={path} command={cmd} apply={apply} />;
  const args = <ArgsSection scenario={s} console={c} path={path} command={cmd} apply={apply} />;
  if (sub) {
    const [top] = path.split("/");
    const parent = commandAt(c, top);
    return (
      <>
        <Accordion key={path} variant="plain" type="multiple" defaultValue={["main", "args", "where", "help"]}>
          <AccordionItem value="main" title="Основное">{main}</AccordionItem>
          <AccordionItem value="args" title="Аргументы" subtitle={cmd.args?.length ? String(cmd.args.length) : undefined}>{args}</AccordionItem>
          <AccordionItem value="flags" title="Флаги" subtitle={cmd.flags?.length ? String(cmd.flags.length) : undefined}>{flags}</AccordionItem>
          <AccordionItem value="where" title="Где действует" subtitle={whereSubtitle}>{whereSection}</AccordionItem>
          <AccordionItem value="help" title="Справка" subtitle="собрана из описания">{helpPre}</AccordionItem>
        </Accordion>
        <Text variant="caption" tone="muted">{`Адрес подкоманды в условиях и вехах — ${parent?.name ?? top}/${cmd.name}`}</Text>
      </>
    );
  }
  const pairs = cmd.conflicts ?? [];
  return (
    <Accordion key={path} variant="plain" type="multiple" defaultValue={["main", "flags", "args", "conflicts", "where", "help"]}>
      <AccordionItem value="main" title="Основное">{main}</AccordionItem>
      <AccordionItem value="flags" title="Флаги" subtitle={cmd.flags?.length ? String(cmd.flags.length) : undefined}>{flags}</AccordionItem>
      <AccordionItem value="args" title="Аргументы" subtitle={cmd.args?.length ? String(cmd.args.length) : undefined}>{args}</AccordionItem>
      <AccordionItem value="subs" title="Подкоманды" subtitle={cmd.sub?.length ? String(cmd.sub.length) : undefined}>
        <SubsSection console={c} command={cmd} onSelect={p.onSelect} onAdd={p.onAddSub} />
      </AccordionItem>
      <AccordionItem value="conflicts" title="Несовместимые флаги" subtitle={pairsSubtitle(pairs.length) || undefined}>
        <ConflictsSection command={cmd} onChange={(conflicts, label) => set(label, { conflicts: conflicts.length ? conflicts : undefined })} />
      </AccordionItem>
      <AccordionItem value="where" title="Где действует" subtitle={whereSubtitle}>{whereSection}</AccordionItem>
      <AccordionItem value="help" title="Справка" subtitle="собрана из описания">{helpPre}</AccordionItem>
    </Accordion>
  );
}

/**
 * «Правило значения»: the rule block of the conditions (decision Э4-5) over a value of a flag or an argument.
 *
 * @param p - The stored rules, whether an empty set stays (a flag «По правилу»), and what applies a change.
 * @returns The block.
 */
function RuleField(p: { value: AnswerRuleSet | undefined; keepEmpty: boolean; onChange: (set: AnswerRuleSet | undefined) => void }) {
  return (
    <FormField label="Правило значения">
      <RuleSetEditor value={p.value ?? EMPTY_RULES} onChange={(set) => p.onChange(set.rules.length || p.keepEmpty ? set : undefined)} />
    </FormField>
  );
}

/**
 * A list of words typed one by one (other names, the values of a flag): the chips and a field; Enter adds the typed
 * word, the × of a chip removes it. The list of the field offers «Добавить «…»» first, then the words already there.
 *
 * @param p - The words, the accessible name and what applies a change.
 * @returns The field.
 */
function WordsField(p: { label: string; values: string[]; placeholder: string; normalize: (raw: string) => string; onChange: (values: string[]) => void }) {
  const [query, setQuery] = useState("");
  const typed = p.normalize(query);
  const options: ComboboxOption[] = [
    ...(typed && !p.values.includes(typed) ? [{ value: `\u0000${typed}`, label: `Добавить «${typed}»`, searchText: typed }] : []),
    ...p.values.map((v) => ({ value: v, label: v })),
  ];
  return (
    <Combobox
      size="s"
      fullWidth
      multiple
      aria-label={p.label}
      placeholder={p.values.length ? "" : p.placeholder}
      options={options}
      values={p.values}
      query={query}
      onQueryChange={setQuery}
      emptyMessage="Введите слово и нажмите Enter"
      onValuesChange={(next) => {
        const added = next.find((v) => v.startsWith("\u0000"));
        p.onChange(added ? [...p.values, added.slice(1)] : next.filter((v) => !v.startsWith("\u0000")));
        setQuery("");
      }}
    />
  );
}

/** A required switch: on for `true` and for a list of subcommands. */
const isRequired = (r: ConsoleFlag["required"]) => r === true || (Array.isArray(r) && r.length > 0);

/**
 * «Флаги»: a folded section per flag, «Добавить флаг» opening the new one.
 *
 * @param p - The command and what changes it.
 * @returns The section.
 */
function FlagsSection(p: { scenario: Scenario; console: ConsoleDef; path: string; command: ConsoleCommand; apply: FieldApply }) {
  const { console: c, path, command: cmd, apply } = p;
  const flags = cmd.flags ?? [];
  const [open, setOpen] = useState<string[]>(() => (flags[0] ? [flags[0].id] : []));
  const setF = (f: ConsoleFlag, label: string, patch: FlagPatch, merge?: string) => apply(label, (d) => setFlag(d, c.id, path, f.id, patch), merge);
  const add = () => {
    const id = addFlag(p.scenario, c.id, path)?.id;
    apply("Добавить флаг", (d) => addFlag(d, c.id, path)?.scenario ?? null);
    if (id) setOpen((o) => [...o, id]);
  };
  return (
    <div className="ou-stack ou-stack--gap-2">
      {flags.length ? (
        <Accordion variant="plain" type="multiple" value={open} onChange={(v) => setOpen(Array.isArray(v) ? v : [v])}>
          {flags.map((f) => (
            <AccordionItem key={f.id} value={f.id} title={<span className="tb-simed-mono">{flagName(f)}</span>} subtitle={flagSubtitle(f)}>
              <div className="tb-simed-stack">
                <div className="tb-simed-pair">
                  <FormField label="Короткий">
                    <div className="tb-simed-mono">
                      <CommitInput
                        value={f.short ?? ""}
                        label="Короткий"
                        prefix="-"
                        onCommit={(v) => {
                          const t = v.trim().replace(/^-+/, "");
                          if (t && !/^[^\s=-]$/u.test(t)) return "Одна буква или цифра";
                          setF(f, "Изменить имя флага", { short: t || undefined });
                          return null;
                        }}
                      />
                    </div>
                  </FormField>
                  <FormField label="Длинный">
                    <div className="tb-simed-mono">
                      <CommitInput
                        value={f.long ?? ""}
                        label="Длинный"
                        prefix="--"
                        onCommit={(v) => {
                          const t = v.trim().replace(/^-+/, "");
                          if (t && !/^[^\s=]+$/u.test(t)) return "Одно слово, без пробелов и «=»";
                          setF(f, "Изменить имя флага", { long: t || undefined });
                          return null;
                        }}
                      />
                    </div>
                  </FormField>
                </div>
                <Switch
                  size="s"
                  label="Со значением"
                  description={f.value ? VALUE_HINT : undefined}
                  checked={f.value === true}
                  onChange={(e) => setF(f, "Изменить «Со значением»", { value: e.target.checked || undefined })}
                />
                {f.value === true && (
                  <FormField label="Значение">
                    <SegmentedControl
                      size="s"
                      stretch
                      aria-label="Значение"
                      value={flagValueMode(f)}
                      items={VALUE_MODES}
                      onChange={(m) => setF(f, "Изменить значение флага", {
                        choices: m === "list" ? f.choices ?? [] : undefined,
                        rule: m === "rule" ? f.rule ?? EMPTY_RULES : undefined,
                      })}
                    />
                  </FormField>
                )}
                {f.value === true && f.choices !== undefined && (
                  <FormField label="Допустимые значения">
                    <WordsField
                      label="Допустимые значения"
                      values={f.choices}
                      placeholder="Добавить значение"
                      normalize={(r) => r.trim()}
                      onChange={(choices) => setF(f, "Изменить допустимые значения", { choices })}
                    />
                  </FormField>
                )}
                {f.value === true && f.rule !== undefined && (
                  <RuleField value={f.rule} keepEmpty onChange={(rule) => setF(f, "Изменить правило флага", { rule }, `flag-rule:${path}:${f.id}`)} />
                )}
                <Switch
                  size="s"
                  label="Обязательный"
                  checked={isRequired(f.required)}
                  onChange={(e) => setF(f, "Изменить «Обязательный»", { required: e.target.checked || undefined })}
                />
                <div>
                  <Button variant="ghost" size="s" leadingIcon={<Icon name="trash-2" />} onClick={() => apply("Убрать флаг", (d) => removeFlag(d, c.id, path, f.id))}>
                    Убрать флаг
                  </Button>
                </div>
              </div>
            </AccordionItem>
          ))}
        </Accordion>
      ) : <Text variant="body-s" tone="muted">Флагов нет</Text>}
      <div><Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={add}>Добавить флаг</Button></div>
    </div>
  );
}

/**
 * «Аргументы»: a folded section per argument in the order of the words, «Добавить аргумент» opening the new one.
 *
 * @param p - The command and what changes it.
 * @returns The section.
 */
function ArgsSection(p: { scenario: Scenario; console: ConsoleDef; path: string; command: ConsoleCommand; apply: FieldApply }) {
  const { scenario: s, console: c, path, command: cmd, apply } = p;
  const args = cmd.args ?? [];
  const [open, setOpen] = useState<string[]>(() => (args[0] ? [args[0].id] : []));
  const setA = (a: ConsoleArg, label: string, patch: ArgPatch, merge?: string) => apply(label, (d) => setArg(d, c.id, path, a.id, patch), merge);
  const add = () => {
    const id = addArg(s, c.id, path)?.id;
    apply("Добавить аргумент", (d) => addArg(d, c.id, path)?.scenario ?? null);
    if (id) setOpen((o) => [...o, id]);
  };
  const fields = captureOptions(s);
  return (
    <div className="ou-stack ou-stack--gap-2">
      {args.length ? (
        <Accordion variant="plain" type="multiple" value={open} onChange={(v) => setOpen(Array.isArray(v) ? v : [v])}>
          {args.map((a, i) => (
            <AccordionItem key={a.id} value={a.id} title={<span className="tb-simed-mono">{argName(a)}</span>} subtitle={argSubtitle(s, a)}>
              <div className="tb-simed-stack">
                <FormField label="Имя в справке">
                  <div className="tb-simed-mono">
                    <CommitInput
                      value={argInner(a)}
                      label="Имя в справке"
                      prefix="<"
                      placeholder={a.id}
                      onCommit={(v) => { setA(a, "Изменить имя аргумента", { title: argTitleOf(v) }); return null; }}
                    />
                  </div>
                </FormField>
                <Switch
                  size="s"
                  label="Обязательный"
                  checked={isRequired(a.required)}
                  onChange={(e) => setA(a, "Изменить «Обязательный»", { required: e.target.checked || undefined })}
                />
                <RuleField value={a.rule} keepEmpty={false} onChange={(rule) => setA(a, "Изменить правило аргумента", { rule }, `arg-rule:${path}:${a.id}`)} />
                <FormField label="Записать в поле" hint={CAPTURE_HINT}>
                  <Select
                    size="s"
                    fullWidth
                    portal
                    aria-label="Записать в поле"
                    value={a.capture ?? ""}
                    options={a.capture && !fields.some((o) => o.value === a.capture) ? [...fields, { value: a.capture, label: a.capture }] : fields}
                    onChange={(v) => setA(a, "Изменить запись аргумента", { capture: v || undefined })}
                  />
                </FormField>
                <Switch
                  size="s"
                  label="Забирает остаток строки"
                  description={REST_HINT}
                  disabled={i !== args.length - 1 && !a.rest}
                  checked={a.rest === true}
                  onChange={(e) => setA(a, "Изменить «Забирает остаток строки»", { rest: e.target.checked || undefined })}
                />
                <div>
                  <Button variant="ghost" size="s" leadingIcon={<Icon name="trash-2" />} onClick={() => apply("Убрать аргумент", (d) => removeArg(d, c.id, path, a.id))}>
                    Убрать аргумент
                  </Button>
                </div>
              </div>
            </AccordionItem>
          ))}
        </Accordion>
      ) : <Text variant="body-s" tone="muted">Аргументов нет</Text>}
      <div><Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={add}>Добавить аргумент</Button></div>
    </div>
  );
}

/**
 * «Подкоманды»: a row per subcommand opening it, «Добавить подкоманду».
 *
 * @param p - The command and what opens or adds a subcommand.
 * @returns The section.
 */
function SubsSection(p: { console: ConsoleDef; command: ConsoleCommand; onSelect: (sel: Selection) => void; onAdd: () => void }) {
  const subs = p.command.sub ?? [];
  const open = (id: string) => p.onSelect({ kind: "consoleCommand", console: p.console.id, command: `${p.command.id}/${id}` });
  return (
    <div className="ou-stack ou-stack--gap-2">
      {subs.length ? (
        <div className="ou-stack ou-stack--gap-0">
          {subs.map((x) => (
            <div
              key={x.id}
              className="tb-simed-conrow"
              role="button"
              tabIndex={0}
              aria-label={x.name}
              onClick={() => open(x.id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(x.id); } }}
            >
              <span className="tb-simed-conrow__ico"><Icon name="terminal" size={14} /></span>
              <Text variant="mono-s">{x.name}</Text>
              {x.summary && <Text variant="caption" tone="muted">{x.summary}</Text>}
              <span className="ou-grow" />
              <Icon name="chevron-right" size={14} />
            </div>
          ))}
        </div>
      ) : <Text variant="body-s" tone="muted">Подкоманд нет</Text>}
      <div><Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={p.onAdd}>Добавить подкоманду</Button></div>
    </div>
  );
}

/**
 * «Несовместимые флаги»: the pairs as tags with «Убрать пару»; «Добавить пару» shows two lists of the flags.
 *
 * @param p - The command and what applies the pairs.
 * @returns The section.
 */
function ConflictsSection(p: { command: ConsoleCommand; onChange: (pairs: [string, string][], label: string) => void }) {
  const flags = p.command.flags ?? [];
  const pairs = p.command.conflicts ?? [];
  const [draft, setDraft] = useState<{ a?: string; b?: string } | null>(null);
  const name = (id: string) => { const f = flags.find((x) => x.id === id); return f ? flagName(f) : id; };
  const options = flags.map((f) => ({ value: f.id, label: flagName(f) }));
  const pick = (next: { a?: string; b?: string }) => {
    const { a, b } = next;
    const taken = a && b && pairs.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
    if (a && b && a !== b && !taken) {
      p.onChange([...pairs, [a, b]], "Добавить пару несовместимых флагов");
      setDraft(null);
    } else setDraft(next);
  };
  return (
    <div className="ou-stack ou-stack--gap-2">
      {pairs.map(([a, b], i) => (
        <div key={`${a}|${b}`} className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
          <Tag size="s">{name(a)}</Tag>
          <Text variant="body-s">и</Text>
          <Tag size="s">{name(b)}</Tag>
          <span className="ou-grow" />
          <IconButton
            icon={<Icon name="x" size={14} />}
            aria-label="Убрать пару"
            title="Убрать пару"
            size="xs"
            onClick={() => p.onChange(pairs.filter((_, j) => j !== i), "Убрать пару несовместимых флагов")}
          />
        </div>
      ))}
      {!pairs.length && !draft && <Text variant="body-s" tone="muted">Несовместимых флагов нет</Text>}
      {draft && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
          <div className="ou-grow"><Select size="s" fullWidth portal aria-label="Первый флаг" placeholder="Флаг" value={draft.a} options={options} onChange={(a) => pick({ ...draft, a })} /></div>
          <Text variant="body-s">и</Text>
          <div className="ou-grow"><Select size="s" fullWidth portal aria-label="Второй флаг" placeholder="Флаг" value={draft.b} options={options} onChange={(b) => pick({ ...draft, b })} /></div>
          <IconButton icon={<Icon name="x" size={14} />} aria-label="Отмена" title="Отмена" size="xs" onClick={() => setDraft(null)} />
        </div>
      )}
      <div>
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="plus" />}
          disabled={flags.length < 2 || !!draft}
          title={flags.length < 2 ? "Нужны хотя бы два флага" : undefined}
          onClick={() => setDraft({})}
        >
          Добавить пару
        </Button>
      </div>
    </div>
  );
}

/** A row of «Группы». */
interface GroupRow {
  group: string;
  field: string;
  /** The capture names a group the expression no longer has. */
  stale: boolean;
}

/**
 * «Группы» (card 17.5): a row per named group of the expression with the field it writes into; a capture of a group
 * the expression lost stays as a row marked «нет в выражении», so the author can clear it.
 *
 * @param p - The scenario, the command and what applies the captures.
 * @returns The table, or a line when there are no groups.
 */
function GroupsTable(p: { scenario: Scenario; command: ConsoleCommand; onCapture: (capture: Record<string, string> | undefined) => void }) {
  const groups = patternGroups(p.command.pattern ?? "");
  const capture = p.command.capture ?? {};
  const rows: GroupRow[] = [
    ...groups.map((g) => ({ group: g, field: capture[g] ?? "", stale: false })),
    ...Object.keys(capture).filter((g) => !groups.includes(g)).map((g) => ({ group: g, field: capture[g], stale: true })),
  ];
  if (!rows.length) return <Text variant="body-s" tone="muted">В выражении нет именованных групп</Text>;
  const fields = captureOptions(p.scenario);
  const columns: DataGridColumn<GroupRow>[] = [
    {
      key: "group",
      header: "Группа",
      render: (r) => (
        <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Text variant="mono-s">{r.group}</Text>
          {r.stale && <Tag size="s" tone="warning">нет в выражении</Tag>}
        </span>
      ),
    },
    {
      key: "field",
      header: "Записать в поле",
      render: (r) => (
        <Select
          size="s"
          fullWidth
          portal
          aria-label={`Поле группы ${r.group}`}
          value={r.field}
          options={r.field && !fields.some((o) => o.value === r.field) ? [...fields, { value: r.field, label: r.field }] : fields}
          onChange={(v) => {
            const next: Record<string, string> = { ...capture };
            if (v) next[r.group] = v; else delete next[r.group];
            p.onCapture(Object.keys(next).length ? next : undefined);
          }}
        />
      ),
    },
  ];
  return <DataGrid columns={columns} rows={rows} rowKey={(r) => r.group} />;
}

/**
 * «Проверка на примере» (card 17.5): the example line, «совпало» or «не совпало», and the values of the groups.
 *
 * @param p - The console (its case rule) and the expression.
 * @returns The section.
 */
function PatternProbeSection(p: { console: ConsoleDef; pattern: string }) {
  const [line, setLine] = useState("");
  const r = patternProbe(p.console, p.pattern, line);
  const columns: DataGridColumn<[string, string]>[] = [
    { key: "group", header: "Группа", render: ([g]) => <Text variant="mono-s">{g}</Text> },
    { key: "value", header: "Значение", render: ([, v]) => <Text variant="mono-s">{v}</Text> },
  ];
  return (
    <div className="ou-stack ou-stack--gap-2">
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <div className="tb-simed-mono" style={{ flex: 1, minWidth: 0 }}>
          <Input size="s" fullWidth aria-label="Строка для проверки" placeholder="Строка, как её введёт участник" value={line} onChange={(e) => setLine(e.target.value)} />
        </div>
        {r.state === "match" && <Tag size="s" tone="success">совпало</Tag>}
        {r.state === "miss" && <Tag size="s" tone="warning">не совпало</Tag>}
        {r.state === "bad" && <Tag size="s" tone="error">ошибка в выражении</Tag>}
      </div>
      {r.state === "match" && r.groups.length > 0 && <DataGrid columns={columns} rows={r.groups} rowKey={([g]) => g} />}
    </div>
  );
}

/**
 * The subtitle of «Где действует»: «1 режим», «2 режима», «во всех режимах», «нигде».
 *
 * @param scopes - The scopes.
 * @returns The text.
 */
export function scopesSubtitle(scopes: ScopeLine[]): string {
  if (!scopes.length) return "нигде";
  const modes = scopes.filter((x) => typeof x.at === "string").length;
  const every = scopes.length > modes;
  const n10 = modes % 10;
  const n100 = modes % 100;
  const word = n10 === 1 && n100 !== 11 ? "режим" : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? "режима" : "режимов";
  return [modes ? `${modes} ${word}` : "", every ? "во всех режимах" : ""].filter(Boolean).join(" · ");
}

/** The key of a scope in the list «Режим». */
const atKey = (at: ScopeAt): string => (typeof at === "string" ? at : EVERYWHERE);
const keyAt = (key: string): ScopeAt => (key === EVERYWHERE ? { everywhere: true } : key);

/** The value «Что делает» of a scope that leads into several modes. */
const MANY = "*many";
/** The value «Что делает» «На месте». */
const HERE = "*here";

/**
 * «Где действует» (cards 17.7, 17.8): a line per scope — the mode, what the command does there, «Открыть на графе» and
 * «Убрать область действия» — then «Добавить область действия». A scope is the mode command of the graph: a change
 * here is a change of its arrow or its command on the spot.
 *
 * @param p - The command, its scopes and what changes them.
 * @returns The section.
 */
function WhereSection(p: {
  scenario: Scenario; console: ConsoleDef; path: string; scopes: ScopeLine[]; apply: FieldApply;
  onSelect: (sel: Selection) => void; onAdd?: (at: { x: number; y: number }) => void;
}) {
  const { console: c, path } = p;
  const held = new Set(p.scopes.map((x) => atKey(x.at)));
  return (
    <div className="tb-simed-stack">
      {p.scopes.map((x) => {
        const key = atKey(x.at);
        const does = x.targets.length > 1 ? MANY : x.targets[0] ?? HERE;
        const open = () => p.onSelect({
          kind: "consoleScope", console: c.id, command: path,
          ...(typeof x.at === "string" ? { mode: x.at } : {}), ...(x.targets[0] !== undefined ? { to: x.targets[0] } : {}),
        });
        return (
          <div key={x.key} className="tb-simed-scope" role="group" aria-label={`Область действия «${x.title}»`}>
            <Select
              size="s"
              fullWidth
              aria-label="Режим"
              value={key}
              options={[
                ...c.modes.map((m) => ({ value: m.id, label: m.title || m.id, disabled: m.id !== key && held.has(m.id) })),
                { value: EVERYWHERE, label: "Во всех режимах", disabled: key !== EVERYWHERE && held.has(EVERYWHERE) },
              ]}
              onChange={(v) => p.apply("Изменить область действия", (d) => moveScope(d, c.id, x.at, path, keyAt(v)))}
            />
            <Select
              size="s"
              fullWidth
              aria-label="Что делает"
              value={does}
              options={[
                { value: HERE, label: "На месте" },
                ...c.modes.filter((m) => m.id !== key).map((m) => ({ value: m.id, label: `→ ${m.title || m.id}` })),
                ...(does === MANY ? [{ value: MANY, label: "В несколько режимов", disabled: true }] : []),
              ]}
              onChange={(v) => p.apply("Изменить действие команды", (d) => setScopeTarget(d, c.id, x.at, path, v === HERE ? undefined : v))}
            />
            <IconButton icon={<Icon name="workflow" size={16} />} aria-label="Открыть на графе" title="Открыть на графе" size="xs" onClick={open} />
            <IconButton
              icon={<Icon name="x" size={16} />}
              aria-label="Убрать область действия"
              title="Убрать область действия"
              size="xs"
              onClick={() => p.apply("Убрать область действия", (d) => removeScope(d, c.id, x.at, path))}
            />
          </div>
        );
      })}
      {p.onAdd && (
        <div>
          <Button
            variant="ghost"
            size="s"
            leadingIcon={<Icon name="plus" />}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.onAdd?.({ x: r.left, y: r.bottom + 4 }); }}
          >
            Добавить область действия
          </Button>
        </div>
      )}
      <Text variant="caption" tone="muted">{SCOPES_CAPTION}</Text>
    </div>
  );
}
