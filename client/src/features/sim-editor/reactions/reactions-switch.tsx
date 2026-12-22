/**
 * @module features/sim-editor/reactions/reactions-switch
 * @description Reactions read like a switch (decision 31; cards 6.1–6.14, 17.9–17.13): the branches with a condition
 * top down, each «Если» — the rows of its condition, «Реакции» and «Добавить реакцию»; then «иначе» — the branch
 * without a condition or «Иначе» of the document; «Добавить условие» adds a branch before «иначе». Without a condition
 * the reactions stand as one list. The ⑂ of a branch is its handle: drag it to change the order of the branches.
 *
 * The switch edits any holder of reactions through the commands of `document/reactions`: an event of a scene, a
 * command of a console mode, the branches of the answer to a console prompt. The holder decides what the conditions
 * may check (`place`) and what the reactions may point at (`scope`).
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, IconButton, Text } from "@skillum/ui-kit";
import type { Effect, Reactions, ReactionWhen, Scenario, Scene } from "@shared/sim/contract";
import { EMPTY_WHEN } from "../document/conditions";
import { addBranch, listSlot, moveBranch, removeBranch, setBranchWhen, type ReactionsAddr } from "../document/reactions";
import type { BranchAt } from "../document/references";
import { Icon } from "../window/icons";
import { ConditionRows } from "./condition-rows";
import { EffectsList, type EventApply, type ExtraBody } from "./effects-list";
import { layoutOf, type CondPlace, type RxScope } from "./reactions-model";

export type { EventApply };

/** Props of {@link ReactionsSwitch}. */
export interface ReactionsSwitchProps {
  scenario: Scenario;
  addr: ReactionsAddr;
  /** The reactions of the holder as the document stores them. */
  r: Reactions;
  apply: EventApply;
  scope: RxScope;
  /** A key of the holder: rows of a condition keep their state per holder. */
  holderKey: string;
  /** Where the conditions stand; a scene event by default. */
  place?: CondPlace;
  /** The scene of an event: «Элемент виден» checks its objects. */
  scene?: Scene;
  /** The field of the event of entering a value. */
  commitField?: string;
  /** «иначе» is the refusal of the system (a zone, a key binding). */
  refusal?: boolean;
  /** The title of «иначе»: «иначе — остаётся в „Настройка“». */
  elseTitle?: string;
  /** The title of a branch with a condition: «Если», «Если ответ». */
  whenTitle?: string;
  /** A branch to scroll to and light for a moment. */
  target?: number;
  /** Branches marked while the panel is open: the ones of a selected arrow. */
  marked?: readonly number[];
  /** The bodies of the console reactions. */
  extra?: ExtraBody;
  /** The line of a reaction; the line of the scope by default. */
  lineOf?: (e: Effect) => string;
  /** The first reaction «Добавить реакцию» adds. */
  first: () => Effect | null;
  /** A popover of the switch opened or closed. */
  onHold?: (on: boolean) => void;
  /** What stands in place of the switch for a holder without reactions; «Добавить реакцию» by default. */
  empty?: ReactNode;
  /**
   * A holder without a branch with a condition read as one case (cards 17.12, 17.13): its title, «Выполняется,
   * если», the line that says it has no condition, then «Реакции». Without it such a holder shows the bare list.
   */
  bare?: { title: string; hint: string };
}

/** The switch of a holder of reactions. */
export function ReactionsSwitch(p: ReactionsSwitchProps) {
  const { scenario: s, addr, r } = p;
  const layout = layoutOf(r);
  const branches = r.branches ?? [];
  const [drag, setDrag] = useState<number | null>(null);
  // A list whose popover opens as it appears: the first reaction of a new branch.
  const [fresh, setFresh] = useState<BranchAt | null>(null);
  useEffect(() => { if (fresh !== null) setFresh(null); }, [fresh, branches.length]);
  const caseEls = useRef(new Map<number, HTMLDivElement>());
  const [lit, setLit] = useState<number | null>(null);
  const { target } = p;
  useEffect(() => {
    if (target === undefined) return;
    caseEls.current.get(target)?.scrollIntoView?.({ block: "nearest" });
    setLit(target);
    const t = window.setTimeout(() => setLit(null), 1600);
    return () => window.clearTimeout(t);
  }, [target]);
  // Popovers open anywhere in the switch hold the popover around it open.
  const holds = useRef(new Set<string>());
  const onHold = useRef(p.onHold);
  onHold.current = p.onHold;
  const hold = (key: string) => (on: boolean) => {
    const had = holds.current.size > 0;
    if (on) holds.current.add(key); else holds.current.delete(key);
    if (had !== holds.current.size > 0) onHold.current?.(!had);
  };
  const holders = useRef(new Map<string, (on: boolean) => void>());
  const holdOf = (key: string) => {
    let h = holders.current.get(key);
    if (!h) { h = hold(key); holders.current.set(key, h); }
    return h;
  };

  const list = (at: BranchAt, effects: readonly Effect[], lead?: ReactNode) => (
    <EffectsList
      key={`${String(at)}:${branches.length}`}
      scenario={s}
      scope={p.scope}
      effects={effects}
      lead={lead}
      lineOf={p.lineOf}
      first={p.first}
      extra={p.extra}
      autoOpen={fresh === at ? 0 : undefined}
      onHold={holdOf(String(at))}
      list={listSlot(addr, at)}
      apply={p.apply}
    />
  );

  const caseBlock = (i: number) => {
    const b = branches[i];
    const marked = p.marked?.includes(i);
    return (
      <div
        key={i}
        ref={(el) => { if (el) caseEls.current.set(i, el); else caseEls.current.delete(i); }}
        data-branch={i + 1}
        className={`tb-simed-sw__case${drag !== null && drag !== i ? " is-droptarget-zone" : ""}${lit === i ? " is-lit" : ""}${marked ? " is-marked" : ""}`}
        onDragOver={(e) => { if (drag !== null) e.preventDefault(); }}
        onDrop={(e) => {
          e.preventDefault();
          if (drag === null || drag === i) return;
          const from = drag;
          setDrag(null);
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
          <Text variant="body-s" weight="semibold" className="ou-grow">{p.whenTitle ?? "Если"}</Text>
          <IconButton
            icon={<Icon name="x" size={14} />}
            aria-label="Убрать условие"
            title="Убрать условие"
            size="xs"
            onClick={() => p.apply("Убрать условие", (doc) => removeBranch(doc, addr, i))}
          />
        </div>
        <div className="tb-simed-sw__body">
          <ConditionRows
            key={`${p.holderKey}:${i}`}
            scenario={s}
            scene={p.scene}
            place={p.place}
            cmd={p.scope.console}
            commitField={p.commitField}
            when={b.when}
            onChange={(when: ReactionWhen, label, merge) => p.apply(label, (doc) => setBranchWhen(doc, addr, i, when), merge && `${p.holderKey}:${i}:${merge}`)}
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
  const refusalLine = p.refusal && layout.tail === null ? (
    <div className="tb-simed-sw__fx is-fixed" title="Ни одно условие не выполнено: система отказывает, это сбой">
      <span className="tb-simed-sw__arrow" aria-hidden="true">→</span>
      <Text variant="body-s">отказ системы</Text>
    </div>
  ) : undefined;
  const addFirst = () => {
    const e = p.first();
    if (!e) return;
    setFresh(0);
    p.apply("Добавить реакцию", (doc) => addBranch(doc, addr, { effects: [e] })?.scenario ?? null);
  };

  return (
    <>
      <div className="tb-simed-sw">
        {layout.cases.map(caseBlock)}
        {layout.otherwise ? (
          <div className="tb-simed-sw__case">
            <div className="tb-simed-sw__when">
              <span className="tb-simed-rx__if" role="img" aria-label="Иначе"><Icon name="corner-down-right" size={16} /></span>
              <Text variant="body-s" weight="semibold">{p.elseTitle ?? "иначе"}</Text>
            </div>
            <div className="tb-simed-sw__body">{list(tailAt, tailEffects, refusalLine)}</div>
          </div>
        ) : p.bare && layout.cases.length === 0 ? (
          <div className="tb-simed-sw__case">
            <div className="tb-simed-sw__when">
              <span className="tb-simed-rx__if" role="img" aria-label="Если"><Icon name="split" size={16} /></span>
              <Text variant="body-s" weight="semibold" className="ou-grow">{p.bare.title}</Text>
            </div>
            <div className="tb-simed-sw__body">
              <Text variant="body-s" tone="muted">{p.bare.hint}</Text>
              <span className="ou-formfield__lbl">Реакции</span>
              {written ? list(tailAt, tailEffects) : (
                <>
                  {p.empty}
                  <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={addFirst}>Добавить реакцию</Button>
                </>
              )}
            </div>
          </div>
        ) : written ? (
          <div className="tb-simed-sw__case">{list(tailAt, tailEffects)}</div>
        ) : (
          <div className="tb-simed-sw__case">
            {p.empty}
            <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={addFirst}>Добавить реакцию</Button>
          </div>
        )}
      </div>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="plus" />}
          onClick={() => { setFresh(null); p.apply("Добавить условие", (doc) => addBranch(doc, addr, { when: EMPTY_WHEN, effects: [] })?.scenario ?? null); }}
        >
          Добавить условие
        </Button>
      </div>
    </>
  );
}
