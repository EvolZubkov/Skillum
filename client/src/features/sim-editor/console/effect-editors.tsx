/**
 * @module features/sim-editor/console/effect-editors
 * @description The bodies of the console reactions in the reaction popover (stage К2, task 6; cards 17.12, 17.13):
 *
 * - «Вывести в консоль» — the text with markup buttons and «Вставить поле или аргумент», «Как выглядит сейчас» drawn by
 *   the player's own markup code with the start values of the fields and attributes, «Поток»;
 * - «Спросить в консоли» — the text of the prompt, «Скрытый ввод» (a secret prompt has neither «По умолчанию» nor a
 *   field, decision 138), the branches of the answer — the same switch as the reactions of a command, over the answer —
 *   and the reactions of Ctrl+C;
 * - «Сменить режим» — the mode.
 *
 * The delay of a reaction is the popover's own field.
 */
import { useEffect, useRef, useState } from "react";
import { FormField, IconButton, Menu, MenuItem, SegmentedControl, Select, Switch, Text, Textarea } from "@skillum/ui-kit";
import type { AskDef, ConsoleDef, Effect, Scenario } from "@shared/sim/contract";
import { fillTemplate, parseMarkup, type ConsoleStyle } from "@shared/sim/console/markup";
import { valueText } from "@shared/sim/engine";
import { attributes, commandAt, isAttribute } from "../document/consoles";
import { askSlot, cancelSlot, type ListSlot } from "../document/reactions";
import { CommitInput } from "../inspector/fields";
import { EffectsList, type EventApply, type ExtraBody } from "../reactions/effects-list";
import { ReactionsSwitch } from "../reactions/reactions-switch";
import { newEffectIn, valueParams, type RxScope } from "../reactions/reactions-model";
import { Icon } from "../window/icons";
import { effectiveConsoleLook } from "./console-model";

/** The texts under the fields, as the wireframe writes them. */
export const PRINT_HINT = "{{атрибут}} — его значение: вывод показывает то, что участник уже настроил. Разметка: [ok] [warn] [err] [accent] [b] … [/]";
export const PREVIEW_HINT = "Со значениями полей и атрибутов на старте прогона";
export const SECRET_HINT = "Ответ не виден и никуда не записывается: протокол хранит только ветку";
export const CANCEL_EMPTY = "Консоль печатает ^C и возвращает приглашение";

/** The markup buttons: icon, title, tag. */
const MARKUP: { icon: string; title: string; tag: ConsoleStyle }[] = [
  { icon: "bold", title: "Жирный [b]", tag: "b" },
  { icon: "circle-check", title: "Успех [ok]", tag: "ok" },
  { icon: "triangle-alert", title: "Предупреждение [warn]", tag: "warn" },
  { icon: "circle-x", title: "Ошибка [err]", tag: "err" },
  { icon: "highlighter", title: "Акцент [accent]", tag: "accent" },
];

/**
 * Wraps the selected part of a text in a markup tag: `[b]…[/]`; without a selection the pair stands at the caret.
 *
 * @param text - The text.
 * @param from - The start of the selection.
 * @param to - Its end.
 * @param tag - The tag.
 * @returns The new text and where the caret goes.
 */
export function wrapMarkup(text: string, from: number, to: number, tag: ConsoleStyle): { text: string; caret: number } {
  const open = `[${tag}]`;
  const inner = text.slice(from, to);
  return { text: `${text.slice(0, from)}${open}${inner}[/]${text.slice(to)}`, caret: from + open.length + inner.length };
}

/**
 * The lines of output as the participant sees them on the start of a run: templates filled with the start values of
 * the fields, an argument as its name in usage.
 *
 * @param s - The scenario.
 * @param text - The text of the reaction.
 * @param args - The arguments of the command: id and name.
 * @returns The lines, each a list of styled runs.
 */
export function previewLines(s: Scenario, text: string, args: { value: string; label: string }[]) {
  const filled = fillTemplate(
    text,
    (id) => valueText(s.fields?.find((f) => f.id === id)?.initial),
    (id) => args.find((a) => a.value === id)?.label ?? `<${id}>`,
  );
  return filled.split("\n").map(parseMarkup);
}

/** What a body of a console reaction is drawn with. */
interface BodyCtx {
  scenario: Scenario;
  console: ConsoleDef;
  scope: RxScope;
  apply: EventApply;
}

/** The options of «Вставить поле или аргумент»: fields, attributes, arguments of the command. */
function insertOptions(b: BodyCtx): { group: string; items: { value: string; label: string }[] }[] {
  const s = b.scenario;
  const fields = (s.fields ?? []).filter((f) => !isAttribute(s, f.id)).map((f) => ({ value: `{{${f.id}}}`, label: f.title ?? f.id }));
  const attrs = attributes(s).map((f) => ({ value: `{{${f.id}}}`, label: f.title ?? f.id }));
  const command = b.scope.console?.command !== undefined ? commandAt(b.console, b.scope.console.command) : undefined;
  const args = valueParams(command).map((a) => ({ value: `{{arg.${a.value}}}`, label: a.label }));
  return [
    { group: "Поля", items: fields },
    { group: "Атрибуты системы", items: attrs },
    { group: "Аргументы команды", items: args },
  ].filter((g) => g.items.length);
}

/** «Вывести в консоль» (card 17.12). */
export function PrintBody(p: BodyCtx & { effect: Extract<Effect, { print: string }>; onChange: (e: Effect, label: string, merge?: string) => void }) {
  const e = p.effect;
  const [draft, setDraft] = useState(e.print);
  const [inserting, setInserting] = useState(false);
  useEffect(() => setDraft(e.print), [e.print]);
  const area = useRef<HTMLTextAreaElement>(null);
  const commit = (text: string) => { if (text !== e.print) p.onChange({ ...e, print: text }, "Изменить вывод"); };
  const put = (make: (text: string, from: number, to: number) => { text: string; caret: number }) => {
    const el = area.current;
    const from = el?.selectionStart ?? draft.length;
    const to = el?.selectionEnd ?? draft.length;
    const next = make(draft, from, to);
    setDraft(next.text);
    commit(next.text);
    window.setTimeout(() => { el?.focus(); el?.setSelectionRange(next.caret, next.caret); }, 0);
  };
  const look = effectiveConsoleLook(p.scenario, p.console);
  const command = p.scope.console?.command !== undefined ? commandAt(p.console, p.scope.console.command) : undefined;
  const lines = previewLines(p.scenario, draft, valueParams(command));
  const color = (styles: ConsoleStyle[]) => {
    const c = [...styles].reverse().find((x) => x !== "b");
    return c ? look[c] : undefined;
  };
  const groups = insertOptions(p);
  return (
    <>
      <FormField label="Текст" hint={PRINT_HINT}>
        <Textarea
          ref={area}
          size="s"
          rows={6}
          fullWidth
          aria-label="Текст"
          className="tb-simed-mono"
          value={draft}
          onChange={(ev) => setDraft(ev.target.value)}
          onBlur={() => commit(draft)}
        />
      </FormField>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        {MARKUP.map((m) => (
          <IconButton
            key={m.tag}
            icon={<Icon name={m.icon} size={14} />}
            aria-label={m.title}
            title={m.title}
            size="xs"
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => put((t, from, to) => wrapMarkup(t, from, to, m.tag))}
          />
        ))}
        <IconButton
          icon={<Icon name="braces" size={14} />}
          aria-label="Вставить поле или аргумент"
          title="Вставить поле или аргумент"
          aria-expanded={inserting}
          size="xs"
          disabled={!groups.length}
          onMouseDown={(ev) => ev.preventDefault()}
          onClick={() => setInserting((x) => !x)}
        />
      </div>
      {inserting && (
        <Menu size="sm" aria-label="Вставить поле или аргумент" className="tb-simed-insertmenu">
          {groups.map((g) => (
            <div key={g.group} role="group" aria-label={g.group}>
              <Text variant="caption" tone="muted" className="tb-simed-insertmenu__group">{g.group}</Text>
              {g.items.map((it) => (
                <MenuItem
                  key={it.value}
                  role="menuitem"
                  title={it.label}
                  meta={it.value}
                  onMouseDown={(ev) => ev.preventDefault()}
                  onClick={() => {
                    setInserting(false);
                    put((t, from, to) => ({ text: `${t.slice(0, from)}${it.value}${t.slice(to)}`, caret: from + it.value.length }));
                  }}
                />
              ))}
            </div>
          ))}
        </Menu>
      )}
      <FormField label="Как выглядит сейчас" hint={PREVIEW_HINT}>
        <pre
          className="tb-simed-conpre"
          aria-label="Как выглядит сейчас"
          style={{ fontFamily: `"${look.font}", Consolas, "Courier New", monospace`, background: look.background, color: e.stream === "err" ? look.err : look.color }}
        >
          {lines.map((segs, i) => (
            <span key={i}>
              {segs.map((x, j) => (
                <span key={j} style={{ color: color(x.styles), fontWeight: x.styles.includes("b") ? 700 : undefined }}>{x.text}</span>
              ))}
              {i < lines.length - 1 ? "\n" : ""}
            </span>
          ))}
        </pre>
      </FormField>
      <FormField label="Поток">
        <SegmentedControl
          size="s"
          aria-label="Поток"
          value={e.stream === "err" ? "err" : "out"}
          items={[{ value: "out", label: "Вывод" }, { value: "err", label: "Ошибки" }]}
          onChange={(v: string) => {
            const { stream: _s, ...rest } = e;
            p.onChange(v === "err" ? { ...rest, stream: "err" } : rest, "Изменить поток");
          }}
        />
      </FormField>
    </>
  );
}

/** «Сменить режим». */
export function ModeBody(p: BodyCtx & { effect: Extract<Effect, { mode: string }>; onChange: (e: Effect, label: string) => void }) {
  return (
    <FormField label="В режим">
      <Select
        size="s"
        fullWidth
        aria-label="В режим"
        value={p.effect.mode}
        options={p.console.modes.map((m) => ({ value: m.id, label: m.title }))}
        onChange={(v) => p.onChange({ ...p.effect, mode: v }, "Изменить режим")}
      />
    </FormField>
  );
}

/** The value of «Записать ответ в поле» that writes nowhere. */
const NO_FIELD = "\u0000none";

/** «Спросить в консоли» (card 17.13). */
export function AskBody(p: BodyCtx & {
  effect: Extract<Effect, { ask: AskDef }>;
  list: ListSlot;
  index: number;
  onChange: (e: Effect, label: string, merge?: string) => void;
  onHold: (on: boolean) => void;
  /** The title of the mode the session stays in when the answer moves nowhere. */
  stay?: string;
}) {
  const e = p.effect;
  const a = e.ask;
  const s = p.scenario;
  const set = (next: AskDef, label: string) => p.onChange({ ...e, ask: next }, label);
  const textFields = (s.fields ?? []).filter((f) => f.kind === "text").map((f) => ({ value: f.id, label: f.title ?? f.id }));
  const first = () => newEffectIn(s, p.scope, "print") ?? newEffectIn(s, p.scope, "finish");
  const stay = p.stay ? ` — остаётся в «${p.stay}»` : "";
  const bodies = consoleBodies({ scenario: s, console: p.console, scope: p.scope, apply: p.apply, stay: p.stay });
  // Popovers of the branches and of Ctrl+C hold this one open.
  const holds = useRef({ branches: false, cancel: false });
  const { onHold } = p;
  const hold = (key: "branches" | "cancel") => (on: boolean) => {
    holds.current[key] = on;
    onHold(holds.current.branches || holds.current.cancel);
  };
  return (
    <>
      <FormField label="Текст запроса">
        <div className="tb-simed-mono">
          <CommitInput value={a.text} label="Текст запроса" placeholder="Password:" onCommit={(v) => { set({ ...a, text: v }, "Изменить запрос"); return null; }} />
        </div>
      </FormField>
      <Switch
        size="s"
        label="Скрытый ввод"
        checked={a.secret === true}
        onChange={(ev) => {
          const { secret: _s, default: _d, field: _f, ...rest } = a;
          set(ev.target.checked ? { ...rest, secret: true } : { ...rest, ...(a.default !== undefined ? { default: a.default } : {}), ...(a.field !== undefined ? { field: a.field } : {}) }, "Изменить скрытый ввод");
        }}
      />
      <Text variant="caption" tone="muted">{SECRET_HINT}</Text>
      {!a.secret && (
        <>
          <FormField label="По умолчанию" hint="Берётся, когда ответ пустой">
            <CommitInput
              value={a.default ?? ""}
              label="По умолчанию"
              placeholder="нет"
              onCommit={(v) => { const { default: _d, ...rest } = a; set(v ? { ...rest, default: v } : rest, "Изменить значение по умолчанию"); return null; }}
            />
          </FormField>
          <FormField label="Записать ответ в поле">
            <Select
              size="s"
              fullWidth
              aria-label="Записать ответ в поле"
              value={a.field ?? NO_FIELD}
              options={[{ value: NO_FIELD, label: "Не записывать" }, ...textFields]}
              onChange={(v) => { const { field: _f, ...rest } = a; set(v === NO_FIELD ? rest : { ...rest, field: v }, "Изменить поле ответа"); }}
            />
          </FormField>
        </>
      )}
      <span className="ou-formfield__lbl">Ветки ответа</span>
      <ReactionsSwitch
        scenario={s}
        addr={askSlot(p.list, p.index)}
        r={{ ...(a.branches ? { branches: a.branches } : {}), ...(a.otherwise ? { otherwise: a.otherwise } : {}) }}
        apply={p.apply}
        scope={p.scope}
        holderKey={`ask:${p.index}`}
        place="ask"
        whenTitle="Если ответ"
        elseTitle={`иначе${stay}`}
        first={first}
        extra={bodies}
        onHold={hold("branches")}
      />
      <div className="tb-simed-sw">
        <div className="tb-simed-sw__case">
          <div className="tb-simed-sw__when">
            <span className="tb-simed-rx__if" role="img" aria-label="Отмена"><Icon name="octagon-x" size={16} /></span>
            <Text variant="body-s" weight="semibold">{`Ctrl+C${stay}`}</Text>
          </div>
          <div className="tb-simed-sw__body">
            {!a.cancel?.length && <Text variant="body-s" tone="muted">{CANCEL_EMPTY}</Text>}
            <EffectsList
              scenario={s}
              scope={p.scope}
              effects={a.cancel ?? []}
              list={cancelSlot(p.list, p.index)}
              apply={p.apply}
              first={first}
              extra={bodies}
              onHold={hold("cancel")}
            />
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * The bodies of the console reactions of one holder: output, a prompt, the mode; the other reactions keep the common
 * bodies of the popover.
 *
 * @param b - The scenario, the console, the scope and how a change is applied; `stay` — the mode a prompt leaves the
 *   session in.
 * @returns The bodies.
 */
export function consoleBodies(b: BodyCtx & { stay?: string }): ExtraBody {
  const { stay, ...base } = b;
  return (e, ctx) => {
    if ("print" in e) return <PrintBody {...base} effect={e} onChange={ctx.onChange} />;
    if ("mode" in e) return <ModeBody {...base} effect={e} onChange={ctx.onChange} />;
    if ("ask" in e) return <AskBody {...base} stay={stay} effect={e} list={ctx.list} index={ctx.index} onChange={ctx.onChange} onHold={ctx.hold} />;
    return undefined;
  };
}
