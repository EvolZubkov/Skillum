/**
 * @module features/sim-editor/reactions/reaction-popover
 * @description The popover of one reaction (decision Э4-6; cards 6.5, 6.10–6.14; the owner's decision 2026-12-12: a
 * popover inside the properties of the event, not a window). «Что сделать» picks the kind; then its target and the
 * delay 0–60 000 ms, the message of «Завершить прогон», the error and the message of «Провал», the operation of
 * «Отметить операцию» with «Новая операция…» named in place (card 6.14, decision 88). Fields apply as in the
 * inspector, without «Сохранить»; «Убрать реакцию» removes it. Esc and the cross close the popover.
 *
 * At a console command (stage К2, task 6) «Что сделать» offers the console reactions too; their bodies — the editors of
 * output and of a prompt (cards 17.12, 17.13) — come from the console module through `extra`. A popover opened inside
 * this one (a reaction of a branch of the answer) holds it open: outside clicks and Esc are its own.
 */
import { useEffect, useRef, useState, type RefObject } from "react";
import { Button, FormField, Input, Popover, PopoverHeader, SegmentedControl, Select, Switch, Text, Textarea } from "@skillum/ui-kit";
import type { Effect, Scenario } from "@shared/sim/contract";
import { scenarioHasGoal } from "@shared/sim/goal";
import { operationTitleError } from "../document/goal";
import { finaleNames } from "../document/finales";

/** The value of «Новый финал…» in the list of finales. */
const NEW_FINALE = "\u0000new";
/** Why «Новый финал…» waits (decision Э7-2). */
const LATER_TIP = "Появится на следующих этапах редактора";
import { CommitInput } from "../inspector/fields";
import { Icon } from "../window/icons";
import {
  EFFECT_TITLE, delayError, effectKind, effectKinds, firstValue, newEffectIn, type EffectKind, type RxScope,
} from "./reactions-model";

/** The item of «Операция» that names a new operation. */
const NEW_OP = "__new";

/** The texts under the fields of the popover, as the wireframe writes them. */
export const FINISH_NOTE = "Исход решают проверки цели: успех, частичный успех, иначе провал. Все реакции «Завершить прогон» устройства стоят на одной сцене — это его финал";
/** The hint of «Финал» in a scenario with a goal (card 8.5, step П4б). */
export const FINALE_WITH_GOAL_HINT =
  "Необязателен: исход оцениваемого прогона решают проверки цели. Финал называет конец прогона, когда тест использует сценарий как симуляцию";
export const FAIL_NOTE = "Прогон заканчивается провалом сразу, проверки цели не смотрятся";
export const OPERATION_NOTE = "Операция общая для всех устройств. В условиях цели она «выполнена», если отмечена хоть раз за прогон";

/**
 * The hint under «Название новой операции».
 *
 * @param id - The id the operation will get.
 * @returns The hint.
 */
export const newOperationNote = (id: string) =>
  `Операция общая для всех устройств: появится в узле «Операции» с идентификатором ${id} и сразу станет выбранной. Название должно быть уникальным, идентификатор меняют в свойствах операции`;

/** Props of {@link ReactionPopover}. */
export interface ReactionPopoverProps {
  scenario: Scenario;
  /** What the reaction may point at: the scenes and objects, the console command. */
  scope: RxScope;
  effect: Effect;
  anchorRef: RefObject<HTMLElement | null>;
  /** A changed reaction; `merge` joins typing in one field into one edit. */
  onChange: (effect: Effect, label: string, merge?: string) => void;
  onRemove: () => void;
  onClose: () => void;
  /** «Создать» of «Новая операция…»: creates it and puts it into the reaction as one edit. */
  onNewOperation: (title: string) => void;
  /** The id the next new operation gets: `op-<номер>` (decision 88). */
  nextOperationId: string;
  /** The body of a console reaction — output, a prompt, the mode — drawn by the console module. */
  extra?: React.ReactNode;
  /** A popover inside this one is open: outside clicks and Esc belong to it. */
  hold?: boolean;
}

/** A multi-line text applied on leaving it. */
function MessageArea(p: { value: string; label: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(p.value);
  useEffect(() => setDraft(p.value), [p.value]);
  return (
    <Textarea
      size="s"
      rows={3}
      fullWidth
      aria-label={p.label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== p.value) p.onCommit(draft); }}
    />
  );
}

/** The popover of a reaction. */
export function ReactionPopover(p: ReactionPopoverProps) {
  const { scenario: s, scope, effect: e } = p;
  const kind = effectKind(e);
  const [naming, setNaming] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const isNaming = naming !== null;
  // The list hands focus back to its trigger as it closes; the name takes it after that (card 6.14).
  useEffect(() => {
    if (!isNaming) return;
    const t = window.setTimeout(() => nameRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [isNaming]);
  const fields = s.fields ?? [];
  const kinds = effectKinds(scope).map((k) => ({
    value: k, label: EFFECT_TITLE[k], disabled: k !== kind && !newEffectIn(s, scope, k) && k !== "operation",
  }));
  const setKind = (k: EffectKind) => {
    if (k === kind) return;
    if (k === "operation" && !(s.operations ?? []).length) { setNaming(""); return; }
    const next = newEffectIn(s, scope, k, e.delayMs);
    if (next) p.onChange(next, "Изменить реакцию");
  };
  const withDelay = (next: Effect): Effect => (e.delayMs ? { ...next, delayMs: e.delayMs } : next);
  const delay = (
    <FormField label="Задержка, мс">
      <CommitInput
        value={e.delayMs ? String(e.delayMs) : ""}
        label="Задержка, мс"
        placeholder="нет"
        width={100}
        onCommit={(t) => {
          const err = delayError(t);
          if (err) return err;
          const n = t.trim() ? Number(t.trim()) : 0;
          const { delayMs: _d, ...rest } = e;
          p.onChange((n ? { ...rest, delayMs: n } : rest) as Effect, "Изменить задержку");
          return null;
        }}
      />
    </FormField>
  );
  const target = (value: string, options: { value: string; label: string; group?: string }[], make: (x: string) => Effect) => (
    <FormField label="С чем">
      <Select size="s" fullWidth aria-label="С чем" value={value} options={options} onChange={(x) => p.onChange(withDelay(make(x)), "Изменить реакцию")} />
    </FormField>
  );
  const fieldOptions = fields.map((f) => ({ value: f.id, label: f.title ?? f.id }));

  let body: React.ReactNode = null;
  if (p.extra !== undefined) {
    body = <>{p.extra}{delay}</>;
  } else if (kind === "screen") {
    body = delay;
  } else if ("goto" in e) {
    body = <>{target(e.goto, scope.scenes, (x) => ({ goto: x }))}{delay}</>;
  } else if ("show" in e || "hide" in e || "toggle" in e) {
    const k = "show" in e ? "show" : "hide" in e ? "hide" : "toggle";
    const cur = "show" in e ? e.show : "hide" in e ? e.hide : e.toggle;
    body = <>{target(cur, scope.objects, (x) => ({ [k]: x }) as unknown as Effect)}{delay}</>;
  } else if ("set" in e) {
    const f = fields.find((x) => x.id === e.set);
    const value = f?.kind === "choice" ? (
      <Select
        size="s"
        fullWidth
        aria-label="Значение"
        value={String(e.value)}
        options={(f.options ?? []).map((o) => ({ value: o.value, label: o.label }))}
        onChange={(x) => p.onChange({ ...e, value: x }, "Изменить реакцию")}
      />
    ) : f?.kind === "check" ? (
      <SegmentedControl
        size="s"
        aria-label="Значение"
        value={e.value === false ? "no" : "yes"}
        items={[{ value: "yes", label: "да" }, { value: "no", label: "нет" }]}
        onChange={(x: string) => p.onChange({ ...e, value: x === "yes" }, "Изменить реакцию")}
      />
    ) : (
      <CommitInput value={String(e.value)} label="Значение" onCommit={(x) => { p.onChange({ ...e, value: x }, "Изменить реакцию"); return null; }} />
    );
    body = (
      <>
        {target(e.set, fieldOptions, (x) => { const nf = fields.find((y) => y.id === x); return { set: x, value: nf ? firstValue(nf) : "" }; })}
        <FormField label="Значение">{value}</FormField>
        {delay}
      </>
    );
  } else if ("clear" in e) {
    body = <>{target(e.clear, fieldOptions, (x) => ({ clear: x }))}{delay}</>;
  } else if ("finish" in e) {
    // A run ends with a finale (card 8.5): its name, chosen among the names the reactions already use, and whether
    // it is the target one. «Новый финал…» waits for the owner's acceptance of its wireframe (decision Э7-2). Step
    // П4б (decision П4б-13): any scenario. With a goal the name is optional — the checks decide a graded run, the
    // finale names the end of the run when the test uses the scenario as a simulation.
    const hasGoal = scenarioHasGoal(p.scenario);
    const names = finaleNames(p.scenario);
    const cur = e.finish.finale?.trim() ?? "";
    const options = [
      ...(cur && !names.includes(cur) ? [cur] : []),
      ...names,
    ].map((n) => ({ value: n, label: n }));
    body = (
      <>
        <FormField label="Финал" hint={hasGoal ? FINALE_WITH_GOAL_HINT : undefined}>
          <Select
            size="s"
            fullWidth
            aria-label="Финал"
            placeholder={hasGoal ? "Нет" : "Без названия"}
            value={cur || undefined}
            options={[...options, { value: NEW_FINALE, label: <span title={LATER_TIP}>Новый финал…</span>, disabled: true, searchText: "Новый финал" }]}
            onChange={(x) => { if (x !== NEW_FINALE) p.onChange({ ...e, finish: { ...e.finish, finale: x } }, "Изменить финал"); }}
          />
        </FormField>
        <Switch
          size="s"
          label="Целевой финал"
          checked={e.finish.target === true}
          onChange={(ev) => { const { target: _t, ...rest } = e.finish; p.onChange({ ...e, finish: ev.target.checked ? { ...rest, target: true } : rest }, "Изменить целевой финал"); }}
        />
        <FormField label="Сообщение участнику">
          <MessageArea value={e.finish.message ?? ""} label="Сообщение участнику" onCommit={(m) => p.onChange({ ...e, finish: { ...e.finish, message: m.trim() ? m : undefined } }, "Изменить сообщение")} />
        </FormField>
        {hasGoal && <Text variant="caption" tone="muted">{FINISH_NOTE}</Text>}
      </>
    );
  } else if ("fail" in e) {
    body = (
      <>
        <FormField label="Название ошибки">
          <CommitInput
            value={e.fail.error ?? ""}
            label="Название ошибки"
            placeholder="для протокола и аналитики"
            onCommit={(x) => { p.onChange({ ...e, fail: { ...e.fail, error: x.trim() || undefined } }, "Изменить название ошибки"); return null; }}
          />
        </FormField>
        <FormField label="Сообщение участнику">
          <MessageArea value={e.fail.message ?? ""} label="Сообщение участнику" onCommit={(m) => p.onChange({ ...e, fail: { ...e.fail, message: m.trim() ? m : undefined } }, "Изменить сообщение")} />
        </FormField>
        <Text variant="caption" tone="muted">{FAIL_NOTE}</Text>
      </>
    );
  }
  if ("operation" in e || naming !== null) {
    const ops = (s.operations ?? []).map((o) => ({ value: o.id, label: o.title }));
    const err = naming !== null && naming.trim() ? operationTitleError(s, naming.trim()) : null;
    body = (
      <>
        <FormField label="Операция">
          <Select
            size="s"
            fullWidth
            aria-label="Операция"
            value={naming !== null ? NEW_OP : "operation" in e ? e.operation : undefined}
            options={[...ops, { value: NEW_OP, label: "Новая операция…" }]}
            onChange={(x) => {
              if (x === NEW_OP) { setNaming(""); return; }
              setNaming(null);
              p.onChange(withDelay({ operation: x }), "Изменить реакцию");
            }}
          />
        </FormField>
        {naming !== null ? (
          <>
            <FormField label="Название новой операции" hint={newOperationNote(p.nextOperationId)} error={err ? "Операция с таким названием уже есть" : undefined}>
              <Input
                size="m"
                fullWidth
                ref={nameRef}
                aria-label="Название новой операции"
                value={naming}
                onChange={(ev) => setNaming(ev.target.value)}
                onKeyDown={(ev) => {
                  ev.stopPropagation();
                  if (ev.key === "Enter" && naming.trim() && !err) { p.onNewOperation(naming.trim()); setNaming(null); }
                  if (ev.key === "Escape") { ev.preventDefault(); setNaming(null); }
                }}
              />
            </FormField>
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
              <Button variant="primary" size="s" disabled={!naming.trim() || !!err} onClick={() => { p.onNewOperation(naming.trim()); setNaming(null); }}>Создать</Button>
              <Button variant="ghost" size="s" onClick={() => setNaming(null)}>Отмена</Button>
            </div>
          </>
        ) : <Text variant="caption" tone="muted">{OPERATION_NOTE}</Text>}
      </>
    );
  }

  return (
    <Popover
      open
      anchorRef={p.anchorRef}
      placement="bottom"
      align="start"
      arrow={false}
      aria-label="Реакция"
      className={`tb-simed-rxpop${"print" in e || "ask" in e ? " tb-simed-rxpop--wide" : ""}`}
      closeOnEsc={naming === null && !p.hold}
      closeOnOutside={!p.hold}
      onClose={p.onClose}
      header={<PopoverHeader title="Реакция" onClose={p.onClose} />}
      footer={<Button variant="ghost" size="s" leadingIcon={<Icon name="trash-2" />} onClick={p.onRemove}>Убрать реакцию</Button>}
    >
      <div className="ou-stack ou-stack--gap-2">
        <FormField label="Что сделать">
          <Select
            size="s"
            fullWidth
            aria-label="Реакция"
            value={naming !== null ? "operation" : kind}
            options={kinds}
            onChange={(k) => setKind(k as EffectKind)}
          />
        </FormField>
        {body}
      </div>
    </Popover>
  );
}
