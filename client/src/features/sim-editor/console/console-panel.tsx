/**
 * @module features/sim-editor/console/console-panel
 * @description The properties of a console (stage К2, cards 17.1, 17.2). «Основное»: the title, the prompt with
 * `{{поле}}`, the greeting, «Регистр имён различается», «Неразобранная строка — сбой» and «Дополнение по Tab». «Вид»:
 * the console's own font, size and seven colours over the scenario's look of consoles. «Команды»: the dictionary with
 * the search, the rows dragged to change the order (the order of `help` and of the Tab list), a click opening the
 * command, «Добавить команду», and the help of the hovered command printed by the player's own code in the console's
 * font. «Режимы»: the modes and «Открыть граф». «Где стоит»: the scenes the console stands on. Every change is one
 * command of the document with undo.
 */
import { Accordion, AccordionItem, Button, FormField, Input, SegmentedControl, Select, Switch, Tag, Text, Textarea, type SelectOption } from "@skillum/ui-kit";
import { useEffect, useState } from "react";
import type { ConsoleDef, ConsoleLook, Scenario } from "@shared/sim/contract";
import { fontFamilies } from "../document/look";
import { moveCommand, setConsole, type ConsolePatch } from "../document/consoles";
import type { Selection } from "../document/selection";
import { CommitInput } from "../inspector/fields";
import { ColorField, OptNumberField, type Pipette } from "../inspector/look-fields";
import type { ApplyEdit } from "../inspector/object-panels";
import { Icon } from "../window/icons";
import {
  baseConsoleLook, commandHelp, CONSOLE_FONTS, dictRows, dropTarget, effectiveConsoleLook, LOOK_COLOR_LABEL, LOOK_COLORS,
  modeRows, modesCaption, placeRows, sectionSubtitles, subsTag, withLookValue, type LookColor,
} from "./console-model";

/** The hint of «Приглашение» (card 17.1). */
export const PROMPT_HINT = "{{поле}} подставляет значение поля сценария в момент показа приглашения";

/** The hint of «Приветствие». */
export const BANNER_HINT = "Консоль показывает его, когда появляется в прогоне впервые. Разметка — как у реакции «Вывести»";

/** The hint of «Регистр имён различается». */
export const CASE_HINT = "Имена команд, подкоманд и флагов: LS и ls — разные";

/** The hint of «Неразобранная строка — сбой». */
export const FAULT_HINT = "Неизвестная команда и ошибка в синтаксисе — отказ системы. Выключено — лишний шаг со стоимостью команды";

/** The hint of «Дополнение по Tab». */
export const COMPLETION_HINT = "Команды — имена команд и подкоманд; всё — ещё флаги и значения из списков";

/** The caption of «Вид». */
export const LOOK_CAPTION = "Нет своего вида — консоль берёт вид консолей из «Вида информационной системы»";

/** The hint of the help under the dictionary. */
export const HELP_HINT = "Её печатает плеер при ошибке в команде: собрана из описания, вручную не пишется";

/** The caption at the bottom of the panel. */
export const SHARED_CAPTION = "Описание общее для всех сцен и устройств. Экран, история команд и режим консоли — одни на весь прогон: на другой сцене та же консоль показывает тот же экран";

/** The value of «как в сценарии» in the list of fonts. */
const INHERIT = "\u0000inherit";

const COMPLETION = [
  { value: "off", label: "Выключено" },
  { value: "commands", label: "Команды" },
  { value: "all", label: "Всё" },
];

/** Props of {@link ConsolePanel}. */
export interface ConsolePanelProps {
  scenario: Scenario;
  console: ConsoleDef;
  apply: ApplyEdit;
  pipette: Pipette;
  /** A row of the dictionary, a mode or a place: its own properties. */
  onSelect: (sel: Selection) => void;
  /** «Добавить команду»: a new command, opened (card 17.2). */
  onAddCommand: () => void;
  /** «Открыть граф» (card 17.6). */
  onOpenGraph?: () => void;
  /** Open with «Команды» unfolded: the «Команды» row of the tree was selected (card 17.2). */
  commands?: boolean;
}

/**
 * The properties of a console (cards 17.1, 17.2).
 *
 * @param p - The console and what changes it.
 * @returns The sections.
 */
export function ConsolePanel(p: ConsolePanelProps) {
  const { scenario: s, console: c, apply } = p;
  const set = (label: string, patch: ConsolePatch) => apply(label, (d) => setConsole(d, c.id, patch));
  const subtitles = sectionSubtitles(s, c);
  const open = p.commands ? ["commands", "places"] : ["main", "look", "modes", "places"];
  return (
    <>
      <Accordion key={`${c.id}|${p.commands ? "commands" : "main"}`} variant="plain" type="multiple" defaultValue={open}>
        <AccordionItem value="main" title="Основное">
          <div className="tb-simed-stack">
            <FormField label="Название">
              <CommitInput
                value={c.title ?? ""}
                label="Название"
                onCommit={(t) => {
                  if (!t.trim()) return "Введите название";
                  set("Переименовать консоль", { title: t.trim() });
                  return null;
                }}
              />
            </FormField>
            <FormField label="Приглашение" hint={PROMPT_HINT}>
              <div className="tb-simed-mono">
                <CommitInput value={c.prompt ?? ""} label="Приглашение" onCommit={(v) => { set("Изменить приглашение", { prompt: v }); return null; }} />
              </div>
            </FormField>
            <FormField label="Приветствие" hint={BANNER_HINT}>
              <BannerArea value={c.banner ?? ""} onCommit={(v) => set("Изменить приветствие", { banner: v.trim() ? v : undefined })} />
            </FormField>
            <Switch
              size="s"
              label="Регистр имён различается"
              description={CASE_HINT}
              checked={c.caseSensitive !== false}
              onChange={(e) => set("Изменить «Регистр имён различается»", { caseSensitive: e.target.checked ? undefined : false })}
            />
            <Switch
              size="s"
              label="Неразобранная строка — сбой"
              description={FAULT_HINT}
              checked={c.parseFault !== false}
              onChange={(e) => set("Изменить «Неразобранная строка — сбой»", { parseFault: e.target.checked ? undefined : false })}
            />
            <FormField label="Дополнение по Tab" hint={COMPLETION_HINT}>
              <SegmentedControl
                size="s"
                stretch
                aria-label="Дополнение по Tab"
                value={c.completion ?? "off"}
                items={COMPLETION}
                onChange={(v) => set("Изменить «Дополнение по Tab»", { completion: v === "off" ? undefined : (v as "commands" | "all") })}
              />
            </FormField>
          </div>
        </AccordionItem>
        <AccordionItem value="look" title="Вид">
          <LookSection scenario={s} console={c} apply={apply} pipette={p.pipette} />
        </AccordionItem>
        <AccordionItem value="commands" title="Команды" subtitle={subtitles.commands}>
          <DictSection scenario={s} console={c} apply={apply} onSelect={p.onSelect} onAdd={p.onAddCommand} />
        </AccordionItem>
        <AccordionItem value="modes" title="Режимы" subtitle={subtitles.modes}>
          <div className="ou-stack ou-stack--gap-2">
            <div className="ou-stack ou-stack--gap-0">
              {modeRows(s, c).map((m) => (
                <PanelRow
                  key={m.id}
                  icon={m.start ? "circle-play" : "circle-dot"}
                  title={m.title}
                  caption={m.caption}
                  onGo={() => p.onSelect({ kind: "console", console: c.id, mode: m.id })}
                />
              ))}
            </div>
            <Text variant="caption" tone="muted">{modesCaption(c.modes.length)}</Text>
            <div>
              <Button variant="ghost" size="s" leadingIcon={<Icon name="workflow" />} onClick={p.onOpenGraph}>Открыть граф</Button>
            </div>
          </div>
        </AccordionItem>
        <AccordionItem value="places" title="Где стоит" subtitle={subtitles.places}>
          <PlacesSection scenario={s} console={c} onSelect={p.onSelect} />
        </AccordionItem>
      </Accordion>
      <Text variant="caption" tone="muted">{SHARED_CAPTION}</Text>
    </>
  );
}

/**
 * «Приветствие»: applied on leaving the field.
 *
 * @param p - The text and what applies it.
 * @returns The field.
 */
function BannerArea(p: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(p.value);
  useEffect(() => setDraft(p.value), [p.value]);
  return (
    <Textarea
      size="s"
      rows={2}
      fullWidth
      aria-label="Приветствие"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== p.value) p.onCommit(draft); }}
    />
  );
}

/**
 * A row that opens an object: its icon, title, caption and the chevron (the rows of «Режимы» and «Где стоит», of «Кто
 * пишет» and «Кто читает» of an attribute). A command as typed is shown in the monospace font.
 *
 * @param p - What the row shows and opens.
 * @returns The row.
 */
export function PanelRow(p: { icon: string; title: string; caption: string; onGo: () => void; mono?: boolean }) {
  return (
    <div
      className="tb-simed-routescene"
      role="button"
      tabIndex={0}
      onClick={p.onGo}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.onGo(); } }}
    >
      <Icon name={p.icon} size={14} />
      {p.mono ? <span className="tb-simed-nowrap"><Text variant="mono-s">{p.title}</Text></span> : <Text variant="body-s">{p.title}</Text>}
      <span className="ou-grow" />
      {p.caption && <Text variant="caption" tone="muted">{p.caption}</Text>}
      <Icon name="chevron-right" size={14} />
    </div>
  );
}

/**
 * «Вид»: the console's own values over the scenario's look of consoles; an own value gets «Вернуть как в сценарии».
 *
 * @param p - The console and what changes it.
 * @returns The fields.
 */
function LookSection(p: { scenario: Scenario; console: ConsoleDef; apply: ApplyEdit; pipette: Pipette }) {
  const { scenario: s, console: c } = p;
  const base = baseConsoleLook(s);
  const eff = effectiveConsoleLook(s, c);
  const own = c.look ?? {};
  const setLook = <K extends keyof ConsoleLook>(label: string, key: K, value: ConsoleLook[K] | undefined) =>
    p.apply(label, (d) => setConsole(d, c.id, { look: withLookValue(c, key, value) }));
  const fonts: SelectOption[] = [{ value: INHERIT, label: `Как в сценарии · ${base.font}` }];
  const embedded = fontFamilies(s);
  for (const f of embedded) fonts.push({ value: f, label: f, group: "Шрифты сценария" });
  for (const f of CONSOLE_FONTS) if (!embedded.includes(f)) fonts.push({ value: f, label: f, group: "Моноширинные" });
  if (own.font && !fonts.some((o) => o.value === own.font)) fonts.push({ value: own.font, label: own.font, group: "Другие" });
  const color = (k: LookColor) => (
    <ColorField
      key={k}
      label={LOOK_COLOR_LABEL[k]}
      value={eff[k]}
      pipetteKey={`console:${c.id}:${k}`}
      pipette={p.pipette}
      onChange={(v) => setLook("Изменить вид консоли", k, v)}
      onReset={own[k] !== undefined ? () => setLook("Вернуть как в сценарии", k, undefined) : undefined}
    />
  );
  const pairs: LookColor[][] = [];
  for (let i = 0; i < LOOK_COLORS.length; i += 2) pairs.push(LOOK_COLORS.slice(i, i + 2) as LookColor[]);
  return (
    <div className="tb-simed-stack">
      <div className="tb-simed-pair">
        <FormField label="Шрифт">
          <Select
            size="s"
            fullWidth
            portal
            aria-label="Шрифт"
            value={own.font ?? INHERIT}
            options={fonts}
            onChange={(v) => setLook("Изменить шрифт консоли", "font", v === INHERIT ? undefined : v)}
          />
        </FormField>
        <OptNumberField
          label="Размер, px"
          ariaLabel="Размер"
          value={own.size}
          placeholder={`${base.size} · как в сценарии`}
          min={6}
          max={200}
          onCommit={(size) => setLook("Изменить размер текста консоли", "size", size)}
        />
      </div>
      {pairs.map((pair) => <div key={pair.join()} className="tb-simed-pair">{pair.map(color)}</div>)}
      <Text variant="caption" tone="muted">{LOOK_CAPTION}</Text>
    </div>
  );
}

/**
 * «Команды» (card 17.2): the search, the rows of the dictionary dragged to change the order, «Добавить команду» and the
 * help of the hovered command.
 *
 * @param p - The console and what changes it.
 * @returns The section.
 */
function DictSection(p: { scenario: Scenario; console: ConsoleDef; apply: ApplyEdit; onSelect: (sel: Selection) => void; onAdd: () => void }) {
  const { scenario: s, console: c } = p;
  const [query, setQuery] = useState("");
  const [hover, setHover] = useState<string | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const all = c.commands ?? [];
  const rows = dictRows(c, query);
  const shown = rows.find((r) => r.id === hover) ?? rows[0];
  const help = shown ? commandHelp(s, c, shown.id) : [];
  const font = effectiveConsoleLook(s, c).font;
  // Dragging works over the whole list: a search hides rows, so the order is not changed while it is on.
  const canDrag = !query.trim();
  const drop = (to: number) => {
    const id = drag;
    setDrag(null);
    setOver(null);
    if (id === null) return;
    const from = all.findIndex((x) => x.id === id);
    p.apply("Переставить команду", (d) => moveCommand(d, c.id, id, dropTarget(from, to)));
  };
  const open = (id: string) => p.onSelect({ kind: "consoleCommand", console: c.id, command: id });
  return (
    <div className="tb-simed-stack">
      <Input
        size="s"
        fullWidth
        aria-label="Найти команду"
        placeholder="Найти команду"
        prefix={<Icon name="search" size={14} />}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {rows.length > 0 ? (
        <div className="ou-stack ou-stack--gap-0">
          {rows.map((r) => {
            const index = all.findIndex((x) => x.id === r.id);
            const tag = subsTag(r.subs);
            return (
              <div
                key={r.id}
                className={`tb-simed-conrow${hover === r.id ? " is-hover" : ""}${over === index && drag !== r.id ? " is-droptarget" : ""}`}
                role="button"
                tabIndex={0}
                aria-label={r.name}
                onClick={() => open(r.id)}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(r.id); } }}
                onMouseEnter={() => setHover(r.id)}
                onFocus={() => setHover(r.id)}
                onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(index); } }}
                onDrop={(e) => { e.preventDefault(); drop(index); }}
              >
                <span
                  className="tb-simed-conrow__grip"
                  title={canDrag ? "Перетащите, чтобы изменить порядок" : "Порядок меняется без поиска"}
                  draggable={canDrag}
                  onClick={(e) => e.stopPropagation()}
                  onDragStart={(e) => { setDrag(r.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.name); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                >
                  <Icon name="grip-vertical" size={14} />
                </span>
                <span className="tb-simed-conrow__ico"><Icon name={r.pattern ? "regex" : "terminal"} size={14} /></span>
                <Text variant="mono-s">{r.name}</Text>
                {r.summary && <Text variant="caption" tone="muted">{r.summary}</Text>}
                <span className="ou-grow" />
                {tag && <Tag size="s">{tag}</Tag>}
                <Icon name="chevron-right" size={14} />
              </div>
            );
          })}
          {drag && (
            <div
              className={`tb-simed-conrow${over === all.length ? " is-droptarget" : ""}`}
              style={{ height: 8 }}
              onDragOver={(e) => { e.preventDefault(); setOver(all.length); }}
              onDrop={(e) => { e.preventDefault(); drop(all.length); }}
            />
          )}
        </div>
      ) : (
        <Text variant="body-s" tone="muted">{all.length ? "Ничего не найдено" : "Словарь пуст: любая строка — «команда не найдена»"}</Text>
      )}
      <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={p.onAdd}>Добавить команду</Button>
      {shown && help.length > 0 && (
        <FormField label={`Справка «${shown.name}»`} hint={HELP_HINT}>
          <pre className="tb-simed-conpre" style={{ fontFamily: `"${font}", Consolas, "Courier New", monospace` }}>{help.join("\n")}</pre>
        </FormField>
      )}
    </div>
  );
}

/**
 * «Где стоит»: the scenes the console stands on; a row opens the place.
 *
 * @param p - The console and what opens a place.
 * @returns The rows.
 */
function PlacesSection(p: { scenario: Scenario; console: ConsoleDef; onSelect: (sel: Selection) => void }) {
  const rows = placeRows(p.scenario, p.console.id);
  if (!rows.length) return <Text variant="body-s" tone="muted">Консоль не стоит ни на одной сцене: её ставят на сцену через «Вставка › Консоль»</Text>;
  return (
    <div className="ou-stack ou-stack--gap-0">
      {rows.map((r) => (
        <PanelRow
          key={`${r.device}|${r.scene}`}
          icon="square-terminal"
          title={r.title}
          caption={r.caption}
          onGo={() => p.onSelect({ kind: "consolePlace", device: r.device, scene: r.scene, console: p.console.id })}
        />
      ))}
    </div>
  );
}
