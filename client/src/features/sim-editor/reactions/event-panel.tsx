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
import { FormField, IconButton, Text } from "@skillum/ui-kit";
import type { Effect, Scenario, Scene, Variant } from "@shared/sim/contract";
import { reactionsOfEvent, type EventAddr } from "../document/reactions";
import { Icon } from "../window/icons";
import { ReactionsSwitch, type EventApply } from "./reactions-switch";
import { effectLine, eventKind, eventOf, newEffect, sceneScope, sourceText, type EventSelection } from "./reactions-model";

export type { EventApply };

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

/** The panel of an event. */
export function EventPanel(p: EventPanelProps) {
  const { scenario: s, variant: v, scene: sc } = p;
  const event = eventOf(p.sel.event);
  const addr: EventAddr = { device: p.sel.device, scene: p.sel.scene, event };
  const r = reactionsOfEvent(sc, event, s) ?? {};
  const kind = eventKind(event);
  const source = sourceText(s, sc, event);
  const firstEffect = (): Effect => newEffect(s, v, sc, "goto") ?? { finish: {} };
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
      <ReactionsSwitch
        scenario={s}
        addr={addr}
        r={r}
        apply={p.apply}
        scope={sceneScope(s, v, sc)}
        holderKey={p.sel.event}
        scene={sc}
        commitField={kind === "field" && event !== "enter" && "field" in event ? event.field : undefined}
        refusal={kind === "zone" || kind === "key"}
        target={p.sel.branch}
        lineOf={(e) => effectLine(s, v, sc, e)}
        first={firstEffect}
      />
    </>
  );
}
