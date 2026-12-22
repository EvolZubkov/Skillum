/**
 * @module features/sim-editor/reactions/effects-list
 * @description One list of reactions in the properties panel (decision Э4-6; cards 6.1–6.14, 17.9–17.13): a line «→ …»
 * per reaction — a click or the pencil opens its popover, the cross removes it — and «Добавить реакцию», which adds the
 * first reaction of the scope and opens its popover. The switch of an event and of a console command draws one list
 * per branch; the trap of a console mode and the Ctrl+C of a prompt are such a list alone.
 *
 * Every change is one named change of the document through the list holder (`ListSlot`), so a list inside a reaction
 * — the Ctrl+C of a prompt, a branch of its answer — edits like any other.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, IconButton, Text } from "@skillum/ui-kit";
import type { Effect, Scenario } from "@shared/sim/contract";
import { addOperation, nextOperationId } from "../document/goal";
import type { ListSlot } from "../document/reactions";
import { Icon } from "../window/icons";
import { ReactionPopover } from "./reaction-popover";
import { effectLineIn, type RxScope } from "./reactions-model";

/** One named change of the document; changes with the same `merge` key in a row are one edit. */
export type EventApply = (label: string, run: (s: Scenario) => Scenario | null, merge?: string) => void;

/** What the body of a console reaction gets from its list. */
export interface ExtraCtx {
  /** The list the reaction stands in, and its place. */
  list: ListSlot;
  index: number;
  /** Replaces the reaction. */
  onChange: (e: Effect, label: string, merge?: string) => void;
  /** Tells the popover that a popover inside it opened or closed. */
  hold: (on: boolean) => void;
}

/**
 * The body of a console reaction in its popover, or `undefined` for the common bodies.
 *
 * @param e - The reaction.
 * @param ctx - Its list, place and change.
 */
export type ExtraBody = (e: Effect, ctx: ExtraCtx) => ReactNode | undefined;

/** A line of a reaction: «→ …», the pencil on hover, the cross; a click opens its popover. */
export function FxLine(p: {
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

/** Props of {@link EffectsList}. */
export interface EffectsListProps {
  scenario: Scenario;
  scope: RxScope;
  effects: readonly Effect[];
  /** The holder of the list. */
  list: ListSlot;
  apply: EventApply;
  /** The first reaction «Добавить реакцию» adds; `null` — there is nothing to add. */
  first: () => Effect | null;
  /** The bodies of the console reactions. */
  extra?: ExtraBody;
  /** A popover of the list opened or closed: a popover around the list holds itself open meanwhile. */
  onHold?: (on: boolean) => void;
  /** The reaction whose popover opens as the list appears: the one just added with a new branch. */
  autoOpen?: number;
  /** A line before the reactions that cannot be edited: «отказ системы». */
  lead?: ReactNode;
  /** The line of a reaction; the line of the scope by default. */
  lineOf?: (e: Effect) => string;
}

/** A list of reactions. */
export function EffectsList(p: EffectsListProps) {
  const [open, setOpen] = useState<number | null>(p.autoOpen ?? null);
  const [inner, setInner] = useState(false);
  const anchor = useRef<HTMLDivElement | null>(null);
  const { onHold } = p;
  const effect = open !== null ? p.effects[open] : undefined;
  const shown = effect !== undefined;
  useEffect(() => {
    onHold?.(shown);
    return () => onHold?.(false);
  }, [shown, onHold]);
  const line = p.lineOf ?? ((e: Effect) => effectLineIn(p.scenario, p.scope, e));
  const edit = (label: string, fn: (list: Effect[]) => Effect[] | null, merge?: string) => p.apply(label, (doc) => p.list(doc, fn), merge);
  const change = (i: number) => (next: Effect, label: string, merge?: string) => edit(label, (list) => {
    if (!list[i]) return null;
    list[i] = next;
    return list;
  }, merge);
  const remove = (i: number) => {
    setOpen(null);
    edit("Убрать реакцию", (list) => (list[i] ? list.filter((_, j) => j !== i) : null));
  };
  const add = () => {
    const e = p.first();
    if (!e) return;
    const at = p.effects.length;
    edit("Добавить реакцию", (list) => [...list, e]);
    setOpen(at);
  };
  return (
    <>
      {p.lead}
      {p.effects.map((e, i) => {
        const editing = open === i;
        return (
          <FxLine
            key={i}
            text={line(e)}
            editing={editing}
            lineRef={editing ? anchor : undefined}
            onOpen={() => setOpen(i)}
            onRemove={() => remove(i)}
          />
        );
      })}
      <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={add}>Добавить реакцию</Button>
      {open !== null && effect && (
        <ReactionPopover
          key={open}
          scenario={p.scenario}
          scope={p.scope}
          effect={effect}
          anchorRef={anchor}
          nextOperationId={nextOperationId(p.scenario)}
          hold={inner}
          extra={p.extra?.(effect, { list: p.list, index: open, onChange: change(open), hold: setInner })}
          onClose={() => setOpen(null)}
          onRemove={() => remove(open)}
          onChange={change(open)}
          onNewOperation={(title) => p.apply("Новая операция", (doc) => {
            const made = addOperation(doc, title);
            if (!made) return null;
            return p.list(made.scenario, (l) => {
              if (!l[open]) return null;
              const delay = l[open].delayMs ? { delayMs: l[open].delayMs } : {};
              l[open] = { operation: made.id, ...delay };
              return l;
            });
          })}
        />
      )}
    </>
  );
}
