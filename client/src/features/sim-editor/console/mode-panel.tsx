/**
 * @module features/sim-editor/console/mode-panel
 * @description The properties of a mode of a console session (stage К2, task 5; card 17.6; decisions 140, 142).
 * «Основное»: the title, the prompt — the console's when empty, with the attributes put in — and «Начальный режим».
 * «Команды на месте»: the commands that keep the mode, each with what it writes; «Добавить команду на месте» picks a
 * command of the dictionary. «Переходы»: the commands that lead out, with the mode each leads into; «Добавить
 * переход» picks the command, then the mode. «Входы»: the arrows that lead in. «Неопределённая команда»: a command of
 * the dictionary that the mode does not hold falls into the trap of the console, or into the mode's own reactions —
 * a list edited like any other (task 6). A row opens its command on the graph. Every change is one command of the
 * document with undo.
 */
import { Accordion, AccordionItem, Button, FormField, SegmentedControl, Switch, Text } from "@skillum/ui-kit";
import type { ConsoleDef, ConsoleMode, Scenario } from "@shared/sim/contract";
import { consoleOf, modeOf, setMode, setStartMode } from "../document/consoles";
import type { ListSlot } from "../document/reactions";
import { EffectsList } from "../reactions/effects-list";
import { consoleRxScope, newEffectIn } from "../reactions/reactions-model";
import { consoleBodies } from "./effect-editors";
import type { Selection } from "../document/selection";
import type { FieldApply } from "../inspector/field-def-panel";
import { CommitInput } from "../inspector/fields";
import { promptPreview } from "../tree/tree-model";
import { Icon } from "../window/icons";
import { EVERYWHERE, modeLines, type ModeLine } from "./graph-model";

/** The hint of «Приглашение» of a mode. */
export const MODE_PROMPT_HINT = "Консоль показывает его, пока сессия в этом режиме. {{атрибут}} подставляет значение";

/** The hint of «Начальный режим». */
export const START_HINT = "С него начинается сессия консоли в прогоне; начальный — один";

/** The hint of «Неопределённая команда». */
export const TRAP_HINT = "Как у консоли — печатает «% Invalid input detected» и засчитывает сбой или лишний шаг, как задано в описании консоли. Своё — свой текст, переход в другой режим или «Провал»";

/** The caption under the panel. */
export const MODE_CAPTION = "Смена режима экран не очищает: вывод копится до clear или Ctrl+L, на новой строке — приглашение нового режима";

/** Props of {@link ModePanel}. */
export interface ModePanelProps {
  scenario: Scenario;
  console: ConsoleDef;
  mode: ConsoleMode;
  apply: FieldApply;
  onSelect: (sel: Selection) => void;
  /** «Добавить команду на месте»: the window offers the commands of the dictionary at that point. */
  onAddHere: (at: { x: number; y: number }) => void;
  /** «Добавить переход»: the window offers the command, then the mode. */
  onAddOut: (at: { x: number; y: number }) => void;
}

/**
 * The hint of the prompt: what the attributes it names stand for at the start of a run.
 *
 * @param s - The scenario.
 * @param prompt - The prompt.
 * @returns The hint.
 */
export function promptHint(s: Scenario, prompt: string): string {
  const named = [...prompt.matchAll(/\{\{([^{}]+)\}\}/g)].map((m) => m[1]);
  const facts = named.flatMap((id) => {
    const f = s.fields?.find((x) => x.id === id);
    return f && typeof f.initial === "string" && f.initial ? [`${f.initial} — из «${f.title}»`] : [];
  });
  return facts.length ? `${MODE_PROMPT_HINT}: ${facts.join(", ")}` : MODE_PROMPT_HINT;
}

/**
 * A row of a command of the mode: its icon, the command, what it does, the chevron.
 *
 * @param p - The row and what it opens.
 * @returns The row.
 */
function LineRow(p: { icon: string; line: ModeLine; onGo: () => void }) {
  return (
    <div
      className="tb-simed-routescene tb-simed-conrow"
      role="button"
      tabIndex={0}
      onClick={p.onGo}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.onGo(); } }}
    >
      <Icon name={p.icon} size={14} />
      <Text variant="mono-s" style={{ whiteSpace: "nowrap" }}>{p.line.text}</Text>
      <span className="ou-grow" />
      {p.line.meta && <Text variant="caption" tone="muted" truncate>{p.line.meta}</Text>}
      <Icon name="chevron-right" size={14} />
    </div>
  );
}

/**
 * The panel of a mode.
 *
 * @param p - The mode and what changes it.
 * @returns The panel.
 */
export function ModePanel(p: ModePanelProps) {
  const { scenario: s, console: c, mode: m } = p;
  const lines = modeLines(s, c, m.id);
  const go = (l: ModeLine, out: boolean) => {
    if (out) p.onSelect({ kind: "consoleScope", console: c.id, mode: m.id, command: l.command, to: l.mode! });
    else p.onSelect({ kind: "consoleScope", console: c.id, ...(l.mode === EVERYWHERE ? {} : { mode: l.mode }), command: l.command, to: m.id });
  };
  const own = m.unavailable !== undefined;
  const trapScope = consoleRxScope(s, { console: c.id, mode: m.id });
  // The own trap of the mode: a plain list of reactions.
  const trapList: ListSlot = (doc, fn) => {
    const cur = consoleOf(doc, c.id);
    const mode = cur && modeOf(cur, m.id);
    if (!mode?.unavailable) return null;
    const next = fn(mode.unavailable.effects.slice());
    return next && setMode(doc, c.id, m.id, { unavailable: { effects: next } });
  };
  const point = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: r.left, y: r.bottom + 4 };
  };
  const shown = m.prompt ?? c.prompt ?? "";
  return (
    <>
      <Accordion key={m.id} variant="plain" type="multiple" defaultValue={["main", "here", "out", "in", "trap"]}>
        <AccordionItem value="main" title="Основное">
          <div className="tb-simed-stack">
            <FormField label="Название">
              <CommitInput
                value={m.title}
                label="Название"
                onCommit={(t) => {
                  if (!t.trim()) return "Введите название";
                  p.apply("Переименовать режим", (d) => setMode(d, c.id, m.id, { title: t }));
                  return null;
                }}
              />
            </FormField>
            <FormField label="Приглашение" hint={promptHint(s, shown)}>
              <div className="tb-simed-mono">
                <CommitInput
                  value={m.prompt ?? ""}
                  label="Приглашение"
                  placeholder={c.prompt ? `как у консоли: ${promptPreview(s, c.prompt)}` : undefined}
                  onCommit={(v) => { p.apply("Изменить приглашение режима", (d) => setMode(d, c.id, m.id, { prompt: v ? v : undefined })); return null; }}
                />
              </div>
            </FormField>
            <Switch
              size="s"
              label="Начальный режим"
              description={START_HINT}
              checked={m.start === true}
              disabled={m.start === true}
              onChange={(e) => { if (e.target.checked) p.apply("Сделать режим начальным", (d) => setStartMode(d, c.id, m.id)); }}
            />
          </div>
        </AccordionItem>
        <AccordionItem value="here" title="Команды на месте" subtitle="режим не меняют">
          <div className="ou-stack ou-stack--gap-1">
            <div className="ou-stack ou-stack--gap-0">
              {lines.here.map((l) => <LineRow key={l.command} icon="corner-down-left" line={l} onGo={() => p.onSelect({ kind: "consoleScope", console: c.id, mode: m.id, command: l.command })} />)}
            </div>
            <div>
              <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} disabled={!c.commands?.length} title={c.commands?.length ? undefined : "В словаре нет команд"} onClick={(e) => p.onAddHere(point(e))}>
                Добавить команду на месте
              </Button>
            </div>
          </div>
        </AccordionItem>
        <AccordionItem value="out" title="Переходы" subtitle="выход из режима">
          <div className="ou-stack ou-stack--gap-1">
            <div className="ou-stack ou-stack--gap-0">
              {lines.out.map((l) => <LineRow key={`${l.command}>${l.mode}`} icon="arrow-right" line={l} onGo={() => go(l, true)} />)}
            </div>
            <div>
              <Button
                variant="ghost"
                size="s"
                leadingIcon={<Icon name="plus" />}
                disabled={!c.commands?.length || c.modes.length < 2}
                title={!c.commands?.length ? "В словаре нет команд" : c.modes.length < 2 ? "Переходить некуда: режим один" : undefined}
                onClick={(e) => p.onAddOut(point(e))}
              >
                Добавить переход
              </Button>
            </div>
          </div>
        </AccordionItem>
        <AccordionItem value="in" title="Входы" subtitle="откуда попадают сюда">
          <div className="ou-stack ou-stack--gap-0">
            {lines.into.map((l) => <LineRow key={`${l.mode}>${l.command}`} icon="arrow-left" line={l} onGo={() => go(l, false)} />)}
            {!lines.into.length && <Text variant="body-s" tone="muted">{m.start ? "Начальный: сессия начинается здесь" : "Сюда не ведёт ни одна команда"}</Text>}
          </div>
        </AccordionItem>
        <AccordionItem value="trap" title="Неопределённая команда" subtitle={own ? "своё" : "как у консоли"}>
          <div className="tb-simed-stack">
            <FormField label="Команда, которой нет в этом режиме" hint={TRAP_HINT}>
              <SegmentedControl
                size="s"
                stretch
                aria-label="Неопределённая команда"
                value={own ? "own" : "console"}
                items={[{ value: "console", label: "Как у консоли" }, { value: "own", label: "Своё" }]}
                onChange={(v) => p.apply(
                  v === "own" ? "Своя реакция на неопределённую команду" : "Неопределённая команда — как у консоли",
                  (d) => setMode(d, c.id, m.id, { unavailable: v === "own" ? { effects: [] } : undefined }),
                )}
              />
            </FormField>
            {own && (
              <div className="ou-stack ou-stack--gap-1">
                {!m.unavailable!.effects.length && <Text variant="body-s" tone="muted">Реакций нет: команда молча не выполнится</Text>}
                <EffectsList
                  scenario={s}
                  scope={trapScope}
                  effects={m.unavailable!.effects}
                  list={trapList}
                  apply={p.apply}
                  first={() => newEffectIn(s, trapScope, "print")}
                  extra={consoleBodies({ scenario: s, console: c, scope: trapScope, apply: p.apply, stay: m.title })}
                />
              </div>
            )}
            <Text variant="caption" tone="muted">Режим при этом не меняется</Text>
          </div>
        </AccordionItem>
      </Accordion>
      <Text variant="caption" tone="muted">{MODE_CAPTION}</Text>
    </>
  );
}
