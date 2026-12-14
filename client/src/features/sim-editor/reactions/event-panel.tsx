/**
 * @module features/sim-editor/reactions/event-panel
 * @description The properties of an event selected in the «Реакции» tab, read like a switch (decision 31; cards
 * 6.1–6.14): «Источник» with the arrow to the source; the branches with a condition top down, each «Если» — the rows of
 * its condition, «Реакции» and «Добавить реакцию»; then «иначе» — the branch without a condition or «Иначе» of the
 * document, under a zone or a key binding opened by the refusal of the system; «Добавить условие» adds a branch before
 * «иначе» (card 6.4). Without a condition the reactions stand as one list (cards 6.1, 6.10). A reaction is one line
 * «→ …»; a click or the pencil opens its popover (6.5), the cross removes it. The ⑂ of a branch is its handle: drag it
 * to change the order of the branches.
 *
 * Every change is a named command of `document/reactions` (decision Э4-1); an empty event is not written (Э4-3).
 */
import { useEffect, useRef, useState } from "react";
import { Button, FormField, IconButton, Text } from "@skillum/ui-kit";
import type { Effect, ReactionWhen, Scenario, Scene, Variant } from "@shared/sim/contract";
import { EMPTY_WHEN } from "../document/conditions";
import { addOperation, nextOperationId } from "../document/goal";
import {
  addBranch, addEffect, addToOtherwise, moveBranch, reactionsOfEvent, removeBranch, removeEffect, setBranchWhen, setEffect,
  type EventAddr,
} from "../document/reactions";
import type { BranchAt } from "../document/references";
import { Icon } from "../window/icons";
import { ConditionRows } from "./condition-rows";
import { ReactionPopover } from "./reaction-popover";
import { effectLine, eventKind, eventOf, layoutOf, newEffect, sourceText, type EventSelection } from "./reactions-model";

/** One named change; changes with the same `merge` key in a row are one edit. */
export type EventApply = (label: string, run: (s: Scenario) => Scenario | null, merge?: string) => void;

/** Props of {@link EventPanel}. */
export interface EventPanelProps {
  scenario: Scenario;
  variant: Variant;
  scene: Scene;
  sel: EventSelection;
  apply: EventApply;
  /** The arrow of «Источник»: the source in the «Структура» tab. */
  onGoSource: () => void;
}

/** Where a reaction stands: its list and its place in it. */
interface FxAt {
  at: BranchAt;
  index: number;
}

/** A line of a reaction: «→ …», the pencil on hover, the cross; a click opens its popover. */
function FxLine(p: {
  text: string; editing: boolean; onOpen: () => void; onRemove: () => void; lineRef?: React.Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={p.lineRef}
      className={`tb-simed-sw__fx${p.editing ? " is-editing" : ""}`}
      role="button"
      tabIndex={0}
      onClick={(e) => { if (!(e.target as HTMLElement).closest(".ou-iconbtn")) p.onOpen(); }}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); p.onOpen(); } }}
    >
      <span className="tb-simed-sw__arrow" aria-hidden="true">→</span>
      <Text variant="body-s">{p.text}</Text>
      <span className="tb-simed-sw__edit">
        <IconButton icon={<Icon name="pencil" size={14} />} aria-label="Изменить реакцию" title="Изменить реакцию" size="xs" onClick={p.onOpen} />
      </span>
      <IconButton icon={<Icon name="x" size={14} />} aria-label="Убрать реакцию" title="Убрать реакцию" size="xs" onClick={p.onRemove} />
    </div>
  );
}

/** The panel of an event. */
export function EventPanel(p: EventPanelProps) {
  const { scenario: s, variant: v, scene: sc } = p;
  const event = eventOf(p.sel.event);
  const addr: EventAddr = { device: p.sel.device, scene: p.sel.scene, event };
  const r = reactionsOfEvent(sc, event, s) ?? {};
  const kind = eventKind(event);
  const refusal = kind === "zone" || kind === "key";
  const layout = layoutOf(r);
  const branches = r.branches ?? [];
  const [open, setOpen] = useState<FxAt | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const anchor = useRef<HTMLDivElement | null>(null);
  const source = sourceText(s, sc, event);
  // A branch named by the selection (a problem link, a branch row of the tree): scrolled to and lit for a moment.
  const caseEls = useRef(new Map<number, HTMLDivElement>());
  const [lit, setLit] = useState<number | null>(null);
  const target = p.sel.branch;
  useEffect(() => {
    if (target === undefined) return;
    caseEls.current.get(target)?.scrollIntoView?.({ block: "nearest" });
    setLit(target);
    const t = window.setTimeout(() => setLit(null), 1600);
    return () => window.clearTimeout(t);
  }, [target]);

  const firstEffect = (): Effect => newEffect(s, v, sc, "goto") ?? { finish: {} };
  /** Adds a reaction to a list and opens its popover. */
  const addTo = (at: BranchAt | "new") => {
    const e = firstEffect();
    if (at === "new") {
      p.apply("Добавить реакцию", (doc) => addBranch(doc, addr, { effects: [e] })?.scenario ?? null);
      setOpen({ at: 0, index: 0 });
      return;
    }
    const list = at === "otherwise" ? r.otherwise : branches[at]?.effects;
    p.apply("Добавить реакцию", (doc) => (at === "otherwise" && r.otherwise === undefined ? addToOtherwise(doc, addr, e) : addEffect(doc, addr, at, e)));
    setOpen({ at, index: list?.length ?? 0 });
  };
  const remove = (f: FxAt) => {
    setOpen(null);
    p.apply("Убрать реакцию", (doc) => removeEffect(doc, addr, f.at, f.index));
  };

  const list = (at: BranchAt, effects: readonly Effect[]) => (
    <>
      {effects.map((e, i) => {
        const editing = open !== null && open.at === at && open.index === i;
        return (
          <FxLine
            key={i}
            text={effectLine(s, v, sc, e)}
            editing={editing}
            lineRef={editing ? anchor : undefined}
            onOpen={() => setOpen({ at, index: i })}
            onRemove={() => remove({ at, index: i })}
          />
        );
      })}
      <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={() => addTo(at)}>Добавить реакцию</Button>
    </>
  );

  const caseBlock = (i: number) => {
    const b = branches[i];
    return (
      <div
        key={i}
        ref={(el) => { if (el) caseEls.current.set(i, el); else caseEls.current.delete(i); }}
        data-branch={i + 1}
        className={`tb-simed-sw__case${drag !== null && drag !== i ? " is-droptarget-zone" : ""}${lit === i ? " is-lit" : ""}`}
        onDragOver={(e) => { if (drag !== null) e.preventDefault(); }}
        onDrop={(e) => {
          e.preventDefault();
          if (drag === null || drag === i) return;
          const from = drag;
          setDrag(null);
          setOpen(null);
          p.apply("Переставить условие", (doc) => moveBranch(doc, addr, from, i));
        }}
      >
        <div className="tb-simed-sw__when">
          <span
            className="tb-simed-sw__handle"
            title="Перетащите, чтобы изменить порядок условий"
            draggable
            onDragStart={(e) => { setDrag(i); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", "branch"); }}
            onDragEnd={() => setDrag(null)}
          >
            <span className="tb-simed-rx__if" role="img" aria-label="Если"><Icon name="split" size={16} /></span>
            <span className="tb-simed-rx__if tb-simed-sw__grip"><Icon name="grip-vertical" size={16} /></span>
          </span>
          <Text variant="body-s" weight="semibold" className="ou-grow">Если</Text>
          <IconButton
            icon={<Icon name="x" size={14} />}
            aria-label="Убрать условие"
            title="Убрать условие"
            size="xs"
            onClick={() => { setOpen(null); p.apply("Убрать условие", (doc) => removeBranch(doc, addr, i)); }}
          />
        </div>
        <div className="tb-simed-sw__body">
          <ConditionRows
            key={`${p.sel.event}:${i}`}
            scenario={s}
            scene={sc}
            commitField={kind === "field" && event !== "enter" && "field" in event ? event.field : undefined}
            when={b.when}
            onChange={(when: ReactionWhen, label, merge) => p.apply(label, (doc) => setBranchWhen(doc, addr, i, when), merge && `${p.sel.event}:${i}:${merge}`)}
          />
          <span className="ou-formfield__lbl">Реакции</span>
          {list(i, b.effects)}
        </div>
      </div>
    );
  };

  const tailEffects = layout.tail !== null ? branches[layout.tail].effects : r.otherwise ?? [];
  const tailAt: BranchAt = layout.tail !== null ? layout.tail : "otherwise";
  const written = r.branches !== undefined || r.otherwise !== undefined;
  const openEffect = open ? (open.at === "otherwise" ? r.otherwise : branches[open.at]?.effects)?.[open.index] : undefined;

  return (
    <>
      {source && (
        <FormField label="Источник">
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
            <Text variant="body-s">{source}</Text>
            <span className="ou-grow" />
            <IconButton icon={<Icon name="arrow-right" size={14} />} aria-label="Перейти к источнику" title="Перейти к источнику" size="xs" onClick={p.onGoSource} />
          </div>
        </FormField>
      )}
      <div className="tb-simed-sw">
        {layout.cases.map(caseBlock)}
        {layout.otherwise ? (
          <div className="tb-simed-sw__case">
            <div className="tb-simed-sw__when">
              <span className="tb-simed-rx__if" role="img" aria-label="Иначе"><Icon name="corner-down-right" size={16} /></span>
              <Text variant="body-s" weight="semibold">иначе</Text>
            </div>
            <div className="tb-simed-sw__body">
              {refusal && layout.tail === null && (
                <div className="tb-simed-sw__fx is-fixed" title="Ни одно условие не выполнено: система отказывает, это сбой">
                  <span className="tb-simed-sw__arrow" aria-hidden="true">→</span>
                  <Text variant="body-s">отказ системы</Text>
                </div>
              )}
              {list(tailAt, tailEffects)}
            </div>
          </div>
        ) : written ? (
          <div className="tb-simed-sw__case">{list(tailAt, tailEffects)}</div>
        ) : (
          <div className="tb-simed-sw__case">
            <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={() => addTo("new")}>Добавить реакцию</Button>
          </div>
        )}
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="plus" />}
          onClick={() => { setOpen(null); p.apply("Добавить условие", (doc) => addBranch(doc, addr, { when: EMPTY_WHEN, effects: [] })?.scenario ?? null); }}
        >
          Добавить условие
        </Button>
      </div>
      {open && openEffect && (
        <ReactionPopover
          key={`${String(open.at)}:${open.index}`}
          scenario={s}
          variant={v}
          scene={sc}
          effect={openEffect}
          anchorRef={anchor}
          nextOperationId={nextOperationId(s)}
          onClose={() => setOpen(null)}
          onRemove={() => remove(open)}
          onChange={(e, label, merge) => p.apply(label, (doc) => setEffect(doc, addr, open.at, open.index, e), merge)}
          onNewOperation={(title) => p.apply("Новая операция", (doc) => {
            const made = addOperation(doc, title);
            if (!made) return null;
            const delay = openEffect.delayMs ? { delayMs: openEffect.delayMs } : {};
            return setEffect(made.scenario, addr, open.at, open.index, { operation: made.id, ...delay });
          })}
        />
      )}
    </>
  );
}
