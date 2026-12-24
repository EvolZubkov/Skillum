/**
 * @module features/sim-editor/inspector/key-panel
 * @description The properties of a key binding (plan Э4, task 5; cards 7.1, 7.10): «Сочетание» — the keys one by one
 * and «Записать», «Название», «Реакции» with the link «Открыть во вкладке „Реакции“», «Подсказка», «Оценка» — «Цена
 * нажатия» «как в сценарии» or its own (plan Э7, task 3). No «Роль» (decision Э4-14). «Записать» turns the field into the recording: the next press with a key other than
 * Ctrl, Shift and Alt — Esc included — is written as one edit and ends it; «Отмена» or a click elsewhere keeps the old
 * combination; a combination the browser keeps is not written and the recording goes on (decision Э4-21). A new key
 * binding («Вставка › Сочетание клавиш») opens straight in the recording and comes into the scenario with the first
 * press: an empty key binding is never written.
 */
import { Accordion, AccordionItem, Button, FormField, Input, Text } from "@skillum/ui-kit";
import { Fragment, useEffect, useRef, useState } from "react";
import type { KeyBinding, Scenario, Scene, Variant } from "@shared/sim/contract";
import { kindCost } from "@shared/sim/costs";
import { keysTaken, setKeyProps } from "../document/keys";
import { hasReactions } from "../document/reactions";
import type { Selection } from "../document/selection";
import { eventSelection } from "../reactions/reactions-model";
import { Icon } from "../window/icons";
import { PriceField } from "./cost-fields";
import { CommitInput } from "./fields";
import { RECORD_HINT, RECORD_PLACEHOLDER, RESERVED_ERROR, keyParts, recordKey, takenError } from "./key-record";
import { HintArea, LinkRow, type ApplyEdit } from "./object-panels";

/** Props of {@link KeyRecorder}. */
interface KeyRecorderProps {
  /** The combination written now, if any. */
  keys?: string;
  /** The recording is on. */
  recording: boolean;
  /** The error under the field when not recording: the repeat on the scene. */
  error?: string;
  onStart: () => void;
  onCancel: () => void;
  onRecorded: (keys: string) => void;
}

/**
 * «Сочетание»: the keys and «Записать», or the recording field and «Отмена».
 *
 * @param p - The combination and what the recording does.
 * @returns The field.
 */
export function KeyRecorder(p: KeyRecorderProps) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [reserved, setReserved] = useState(false);
  const { recording, onCancel, onRecorded } = p;
  useEffect(() => {
    if (!recording) { setReserved(false); return; }
    input.current?.focus();
    // The capture phase of the window comes before the keys of the editor: nothing else sees the press.
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      const r = recordKey(e);
      if (r.kind === "wait") return;
      if (r.kind === "reserved") { setReserved(true); return; }
      setReserved(false);
      onRecorded(r.keys);
    };
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) onCancel(); };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [recording, onCancel, onRecorded]);

  if (recording) {
    return (
      <FormField label="Сочетание" hint={RECORD_HINT} error={reserved ? RESERVED_ERROR : undefined}>
        <div ref={box} className="tb-simed-keyrec">
          <Input
            ref={input}
            size="s"
            fullWidth
            readOnly
            aria-label="Сочетание"
            placeholder={RECORD_PLACEHOLDER}
            value=""
            tone={reserved ? "error" : undefined}
          />
          <Button variant="secondary" size="s" onClick={onCancel}>Отмена</Button>
        </div>
      </FormField>
    );
  }
  return (
    <FormField label="Сочетание" error={p.error}>
      <div className="tb-simed-keyrec">
        <div className="tb-simed-keyrec__keys" aria-label="Сочетание">
          {keyParts(p.keys ?? "").map((k, i) => (
            <Fragment key={`${k}-${i}`}>
              {i > 0 && <Text variant="body-s" tone="muted">+</Text>}
              <span className="ou-kbd">{k}</span>
            </Fragment>
          ))}
        </div>
        <Button variant="secondary" size="s" leadingIcon={<Icon name="keyboard" />} onClick={p.onStart}>Записать</Button>
      </div>
    </FormField>
  );
}

/** Props of {@link KeyPanel}. */
export interface KeyPanelProps {
  scenario: Scenario;
  variant: Variant;
  scene: Scene;
  binding: KeyBinding;
  /** «Записать» is on for this binding. */
  recording: boolean;
  onRecording: (on: boolean) => void;
  apply: ApplyEdit;
  /** The arrow of «Реакции» and «Добавить реакцию»: the event in the «Реакции» tab (card 6.6). */
  onOpenEvent?: (sel: Selection) => void;
  /** «Цены действий в настройках сценария». */
  onGoCosts?: () => void;
}

/** The hint of «Цена нажатия» (card 7.1). */
const KEY_COST_DESC =
  "Сколько стоит нажатие этого сочетания при оценке эффективности: прогон сравнивают с самым дешёвым маршрутом до цели. Пусто — цена нажатия клавиши из настроек сценария";

/**
 * The properties of a key binding.
 *
 * @param p - The binding and where it is.
 * @returns The sections.
 */
export function KeyPanel(p: KeyPanelProps) {
  const { scenario, variant, scene, binding: k, apply, onRecording } = p;
  const d = variant.id;
  const sc = scene.id;
  const taken = keysTaken(scenario, d, sc, k.keys, k.id);
  const event = eventSelection(d, sc, { key: k.id });
  const cancel = useRef(() => onRecording(false));
  cancel.current = () => onRecording(false);
  const [onCancel] = useState(() => () => cancel.current());
  const recorded = useRef((keys: string) => { void keys; });
  recorded.current = (keys: string) => {
    onRecording(false);
    if (keys !== k.keys) apply("Записать сочетание клавиш", (s) => setKeyProps(s, d, sc, k.id, { keys }));
  };
  const [onRecorded] = useState(() => (keys: string) => recorded.current(keys));

  const reactions = (
    <div className="ou-stack ou-stack--gap-1">
      {hasReactions(scene, { key: k.id })
        ? <LinkRow icon="zap" text={k.keys} arrowLabel="Открыть во вкладке «Реакции»" onGo={p.onOpenEvent && (() => p.onOpenEvent?.(event))} />
        : <Text variant="body-s">Реакций нет</Text>}
      {!hasReactions(scene, { key: k.id }) && (
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
          <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} disabled={!p.onOpenEvent} onClick={() => p.onOpenEvent?.(event)}>
            Добавить реакцию
          </Button>
        </div>
      )}
    </div>
  );

  return (
    <>
      <KeyRecorder
        keys={k.keys}
        recording={p.recording}
        error={taken ? takenError(k.keys) : undefined}
        onStart={() => onRecording(true)}
        onCancel={onCancel}
        onRecorded={onRecorded}
      />
      <FormField label="Название">
        <CommitInput value={k.title ?? ""} label="Название" onCommit={(t) => { apply("Переименовать сочетание клавиш", (s) => setKeyProps(s, d, sc, k.id, { title: t })); }} />
      </FormField>
      <Accordion key={k.id} variant="plain" type="multiple" defaultValue={["reactions", "cost", ...(k.hint ? ["hint"] : [])]}>
        <AccordionItem value="reactions" title="Реакции">{reactions}</AccordionItem>
        <AccordionItem value="hint" title="Подсказка">
          <HintArea value={k.hint ?? ""} onCommit={(h) => apply("Изменить подсказку", (s) => setKeyProps(s, d, sc, k.id, { hint: h }))} />
        </AccordionItem>
        <AccordionItem value="cost" title="Оценка">
          <PriceField
            label="Цена нажатия"
            own={k.cost}
            inherited={kindCost("key", scenario.settings?.costs)}
            hint={KEY_COST_DESC}
            onCommit={(cost) => apply(cost === null ? "Вернуть цену как в сценарии" : "Цена нажатия", (s) => setKeyProps(s, d, sc, k.id, { cost: cost ?? undefined }))}
            onGoSettings={p.onGoCosts}
          />
        </AccordionItem>
      </Accordion>
    </>
  );
}

/** Props of {@link NewKeyPanel}. */
export interface NewKeyPanelProps {
  onCancel: () => void;
  onRecorded: (keys: string) => void;
}

/**
 * A key binding not in the scenario yet: the recording alone; the first press brings it in.
 *
 * @param p - What the recording does.
 * @returns The field.
 */
export function NewKeyPanel(p: NewKeyPanelProps) {
  const latest = useRef(p);
  latest.current = p;
  const [onCancel] = useState(() => () => latest.current.onCancel());
  const [onRecorded] = useState(() => (keys: string) => latest.current.onRecorded(keys));
  return <KeyRecorder recording onStart={() => undefined} onCancel={onCancel} onRecorded={onRecorded} />;
}
