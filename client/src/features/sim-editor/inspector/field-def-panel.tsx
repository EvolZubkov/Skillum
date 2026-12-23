/**
 * @module features/sim-editor/inspector/field-def-panel
 * @description The description of a field of the scenario in the inspector (plan Э4, task 2; cards 5.1–5.3, 5.9;
 * decisions 95, 96, 99, Э4-15). Common to the three kinds: «Название», «Идентификатор», «Вид поля» with what a change
 * of the kind keeps. A text: «Верное значение» by the rule block of PRD-57 (decision Э4-5) and who reads it,
 * «Неверный ввод — сбой», «Начальное значение», «Маска ввода» with its probe, «Разрешить вставку», «Подсказка к полю».
 * A choice: «Варианты» dragged by the grip, «Начальное значение» with «не выбрано», «Верное значение» with «не задано»
 * and who reads it. A check box: the same with «да / нет». Labels and hints are those of the accepted wireframe.
 *
 * Every change is one named edit; typing the rules of the correct value is one edit however long it goes (the `merge`
 * key of the window state).
 */
import { Accordion, AccordionItem, Button, FormField, IconButton, Input, SegmentedControl, Select, Switch, Text, Textarea } from "@skillum/ui-kit";
import { useEffect, useRef, useState } from "react";
import type { FieldDef, Scenario } from "@shared/sim/contract";
import { applyMask } from "@shared/sim/mask";
import { AnswerRulesBlock, createDraft, toCorrectJson, type AnswerRulesDraft } from "@/features/questions/answer-rules/answer-rules-block";
import {
  addOption, FIELD_ID_ERRORS, FIELD_TITLE_ERRORS, fieldIdError, fieldTitleError, moveOption, renameOption, setFieldProps,
  type FieldKind,
} from "../document/fields";
import { Icon } from "../window/icons";
import { FAULT_DESC, FAULT_NEEDS, KIND_NOTE, KIND_TITLE, readersText } from "./field-facts";
import { CommitInput } from "./fields";
import { PlaceholderField } from "./field-place-panel";

/** Under «Текст в пустом поле» of a text field (card 5.15). */
const PLACEHOLDER_DESC = "Виден, пока поле пустое. В фокусе поле с маской показывает вместо него шаблон маски";
/** Under «Текст в пустом поле» of a choice: only a list shows it. */
const PLACEHOLDER_LIST_DESC = "Виден в закрытом списке, пока ничего не выбрано";

/** One named change of the document; `merge` joins edits in a row into one. */
export type FieldApply = (label: string, run: (s: Scenario) => Scenario | null, merge?: string) => void;

/** Props of {@link FieldDefPanel}. */
export interface FieldDefPanelProps {
  scenario: Scenario;
  field: FieldDef;
  apply: FieldApply;
  /** Changes the kind (decision 95). */
  onKind: (kind: FieldKind) => void;
  /** Changes the id; returns the message under the field when it is refused. */
  onFieldId: (id: string) => string | null;
  /** «Убрать вариант»: deletes at once or asks first when the scenario refers to it (5.9). */
  onRemoveOption: (value: string) => void;
}

const KINDS: { value: FieldKind; label: string }[] = (["text", "check", "choice"] as const).map((k) => ({ value: k, label: KIND_TITLE[k] }));

/** «Подсказка к полю»: applied on leaving the area. */
function HintArea(p: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(p.value);
  useEffect(() => setDraft(p.value), [p.value]);
  return (
    <Textarea
      size="s"
      rows={2}
      fullWidth
      aria-label="Подсказка"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== p.value) p.onCommit(draft); }}
    />
  );
}

/** The correct value of a text: the rule block of PRD-57; no rules — «не задано». */
function RulesSection(p: { scenario: Scenario; field: FieldDef; apply: FieldApply }) {
  const { field: f } = p;
  const stored = typeof f.correct === "object" ? f.correct : undefined;
  const [draft, setDraft] = useState<AnswerRulesDraft>(() => createDraft(stored ?? { answerKind: "text", join: "any", rules: [] }));
  // The draft follows the document when the field or its stored rules change from outside (undo, another field).
  const last = useRef(JSON.stringify(stored ?? null));
  useEffect(() => {
    const now = JSON.stringify(stored ?? null);
    if (now === last.current) return;
    last.current = now;
    setDraft(createDraft(stored ?? { answerKind: "text", join: "any", rules: [] }));
  }, [stored]);
  const onChange = (d: AnswerRulesDraft) => {
    setDraft(d);
    const set = toCorrectJson({ ...d, autoCheck: true });
    const correct = set.rules.length ? set : undefined;
    last.current = JSON.stringify(correct ?? null);
    p.apply("Изменить верное значение", (s) => setFieldProps(s, f.id, { correct }), `rules:${f.id}`);
  };
  return (
    <div className="ou-stack ou-stack--gap-2">
      <AnswerRulesBlock draft={draft} onChange={onChange} variant="blank" />
      <Text variant="caption" tone="muted">{readersText(p.scenario, f)}</Text>
    </div>
  );
}

/** «Маска ввода» and its probe: what the participant would see typing into the field. */
function MaskSection(p: { field: FieldDef; apply: FieldApply }) {
  const mask = p.field.mask ?? "";
  const [probe, setProbe] = useState("");
  return (
    <>
      <FormField label="Маска ввода">
        <CommitInput value={mask} label="Маска ввода" onCommit={(v) => p.apply("Изменить маску", (s) => setFieldProps(s, p.field.id, { mask: v.trim() || undefined }))} />
      </FormField>
      <FormField label="Проба маски">
        <Input
          size="m"
          fullWidth
          aria-label="Проба маски"
          value={probe}
          disabled={!mask}
          onChange={(e) => setProbe(mask ? applyMask(mask, e.target.value) : e.target.value)}
        />
      </FormField>
    </>
  );
}

/** The options of a choice: rename in place, drag by the grip, «Убрать вариант», «Добавить вариант». */
export function OptionsSection(p: { field: FieldDef; apply: FieldApply; onRemove: (value: string) => void }) {
  const options = p.field.options ?? [];
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  // A freshly added option takes the focus with its name selected, so typing renames it at once.
  // The edit runs in the window's reducer, so the new option is the last row once the list has grown.
  const adding = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!adding.current) return;
    adding.current = false;
    const rows = list.current?.querySelectorAll<HTMLInputElement>("[data-option] input");
    const input = rows?.[rows.length - 1];
    input?.focus();
    input?.select();
  }, [options.length]);
  const add = () => {
    adding.current = true;
    p.apply("Добавить вариант", (s) => addOption(s, p.field.id)?.scenario ?? null);
  };
  const drop = (to: number) => {
    if (drag === null) return;
    const from = options.findIndex((o) => o.value === drag);
    const target = from < to ? to - 1 : to;
    setDrag(null);
    setOver(null);
    p.apply("Переставить вариант", (s) => moveOption(s, p.field.id, drag, target));
  };
  return (
    <FormField label="Варианты">
      <div className="ou-stack ou-stack--gap-1" ref={list}>
        {options.map((o, i) => (
          <div
            key={o.value}
            data-option={o.value}
            className={`tb-simed-defopt ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1${over === i && drag !== o.value ? " is-droptarget" : ""}`}
            onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(i); } }}
            onDrop={(e) => { e.preventDefault(); drop(i); }}
          >
            <span
              className="tb-simed-rx__if"
              title="Перетащите, чтобы изменить порядок"
              draggable
              onDragStart={(e) => { setDrag(o.value); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", o.label); }}
              onDragEnd={() => { setDrag(null); setOver(null); }}
            >
              <Icon name="grip-vertical" size={16} />
            </span>
            <div className="ou-grow">
              <CommitInput
                value={o.label}
                label="Вариант"
                onCommit={(v) => {
                  if (!v.trim()) return "Введите название";
                  p.apply("Переименовать вариант", (s) => renameOption(s, p.field.id, o.value, v));
                  return null;
                }}
              />
            </div>
            <IconButton icon={<Icon name="x" size={14} />} aria-label="Убрать вариант" title="Убрать вариант" size="xs" onClick={() => p.onRemove(o.value)} />
          </div>
        ))}
        {drag && (
          <div
            className={`tb-simed-defopt${over === options.length ? " is-droptarget" : ""}`}
            style={{ height: 8 }}
            onDragOver={(e) => { e.preventDefault(); setOver(options.length); }}
            onDrop={(e) => { e.preventDefault(); drop(options.length); }}
          />
        )}
        {/* Straight in the column, as the wireframe has it: the button takes the width of the list. */}
        <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} onClick={add}>
          Добавить вариант
        </Button>
      </div>
    </FormField>
  );
}

/**
 * The description of a field.
 *
 * @param p - The field and what edits it.
 * @returns The sections.
 */
export function FieldDefPanel(p: FieldDefPanelProps) {
  const { scenario, field: f, apply } = p;
  const set = (label: string, patch: Parameters<typeof setFieldProps>[2]) => apply(label, (s) => setFieldProps(s, f.id, patch));
  const hasCorrect = f.correct !== undefined;
  const fault = (
    <Switch
      size="s"
      label="Неверный ввод — сбой"
      description={hasCorrect ? FAULT_DESC : FAULT_NEEDS}
      disabled={!hasCorrect}
      checked={hasCorrect && f.inputFault === true}
      onChange={(e) => set("Изменить «Неверный ввод — сбой»", { inputFault: e.target.checked || undefined })}
    />
  );
  const hint = (
    <FormField label="Подсказка к полю">
      <HintArea value={f.hint ?? ""} onCommit={(h) => set("Изменить подсказку", { hint: h.trim() || undefined })} />
    </FormField>
  );
  const common = (
    <>
      <FormField label="Название">
        <CommitInput
          value={f.title ?? ""}
          label="Название"
          onCommit={(t) => {
            const err = fieldTitleError(scenario, t, f.id);
            if (err) return FIELD_TITLE_ERRORS[err];
            set("Переименовать поле", { title: t });
            return null;
          }}
        />
      </FormField>
      <FormField label="Идентификатор">
        <CommitInput
          value={f.id}
          label="Идентификатор"
          onCommit={(id) => {
            const err = fieldIdError(scenario, f.id, id);
            return err ? FIELD_ID_ERRORS[err] : p.onFieldId(id.trim());
          }}
        />
      </FormField>
      <FormField label="Вид поля" hint={KIND_NOTE}>
        <SegmentedControl size="s" stretch aria-label="Вид поля" value={f.kind} items={KINDS} onChange={(k) => p.onKind(k)} />
      </FormField>
    </>
  );

  if (f.kind === "text") {
    return (
      <>
        {common}
        <Accordion key={f.id} variant="plain" type="multiple" defaultValue={["correct"]}>
          <AccordionItem value="correct" title="Верное значение">
            <RulesSection scenario={scenario} field={f} apply={apply} />
          </AccordionItem>
        </Accordion>
        {fault}
        <FormField label="Начальное значение">
          <CommitInput
            value={typeof f.initial === "string" ? f.initial : ""}
            label="Начальное"
            placeholder="пусто"
            onCommit={(v) => set("Изменить начальное значение", { initial: v === "" ? undefined : v })}
          />
        </FormField>
        <PlaceholderField field={f} apply={apply} hint={PLACEHOLDER_DESC} />
        <MaskSection field={f} apply={apply} />
        <Switch size="s" label="Разрешить вставку" checked={f.allowPaste === true} onChange={(e) => set("Изменить «Разрешить вставку»", { allowPaste: e.target.checked || undefined })} />
        {hint}
      </>
    );
  }

  const readers = readersText(scenario, f);
  if (f.kind === "check") {
    const initial = f.initial === true ? "yes" : "no";
    const correct = f.correct === true ? "yes" : f.correct === false ? "no" : "unset";
    return (
      <>
        {common}
        <FormField label="Начальное значение">
          <SegmentedControl
            size="s"
            aria-label="Начальное значение"
            value={initial}
            items={[{ value: "yes", label: "да" }, { value: "no", label: "нет" }]}
            onChange={(v) => set("Изменить начальное значение", { initial: v === "yes" ? true : undefined })}
          />
        </FormField>
        <FormField label="Верное значение" hint={readers}>
          <SegmentedControl
            size="s"
            aria-label="Верное значение"
            value={correct}
            items={[{ value: "yes", label: "да" }, { value: "no", label: "нет" }, { value: "unset", label: "не задано" }]}
            onChange={(v) => set("Изменить верное значение", { correct: v === "unset" ? undefined : v === "yes" })}
          />
        </FormField>
        {fault}
        {hint}
      </>
    );
  }

  const options = f.options ?? [];
  const pick = (none: string) => [{ value: "", label: none }, ...options.map((o) => ({ value: o.value, label: o.label }))];
  return (
    <>
      {common}
      <OptionsSection field={f} apply={apply} onRemove={p.onRemoveOption} />
      <FormField label="Начальное значение">
        <Select
          size="s"
          fullWidth
          aria-label="Начальное значение"
          value={typeof f.initial === "string" ? f.initial : ""}
          options={pick("не выбрано")}
          onChange={(v) => set("Изменить начальное значение", { initial: v || undefined })}
        />
      </FormField>
      <PlaceholderField field={f} apply={apply} hint={PLACEHOLDER_LIST_DESC} />
      <FormField label="Верное значение" hint={readers}>
        <Select
          size="s"
          fullWidth
          aria-label="Верное значение"
          value={typeof f.correct === "string" ? f.correct : ""}
          options={pick("не задано")}
          onChange={(v) => set("Изменить верное значение", { correct: v || undefined })}
        />
      </FormField>
      {fault}
      {hint}
    </>
  );
}
