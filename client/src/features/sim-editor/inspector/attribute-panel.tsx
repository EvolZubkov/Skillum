/**
 * @module features/sim-editor/inspector/attribute-panel
 * @description The properties of a system attribute (stage К2, task 8; card 17.11; decision 141): a field with no
 * place on any scene. «Основное»: the title, the id — the substitution `{{<id>}}` names it in the texts — the type
 * («Текст», «Признак», «Выбор» with its options) and the value at the start of the run. «Кто пишет» and «Кто читает»:
 * the commands, events, conditions, outputs and goal checks that use it; a row opens its place. What a participant
 * types into — the mask, the paste, the hint, «Неверный ввод — сбой» — has no meaning for an attribute (exchange-format.md,
 * section 3.5) and is not shown; the correct value stays the business of the goal checks.
 */
import { Accordion, AccordionItem, FormField, SegmentedControl, Select, Text } from "@skillum/ui-kit";
import type { FieldDef, Scenario } from "@shared/sim/contract";
import { FIELD_ID_ERRORS, FIELD_TITLE_ERRORS, fieldIdError, fieldTitleError, setFieldProps, type FieldKind } from "../document/fields";
import type { Selection } from "../document/selection";
import { PanelRow } from "../console/console-panel";
import {
  ATTRIBUTE_CAPTION, attributeUses, INITIAL_HINT, readersSubtitle, writersSubtitle, type AttributeUse,
} from "./attribute-uses";
import { OptionsSection, type FieldApply } from "./field-def-panel";
import { CommitInput } from "./fields";

/** The titles of the types of an attribute (card 17.11): a check box is a «Признак» of the system. */
export const ATTRIBUTE_KIND_TITLE: Record<FieldKind, string> = { text: "Текст", check: "Признак", choice: "Выбор" };

const KINDS: { value: FieldKind; label: string }[] = (["text", "check", "choice"] as const).map((k) => ({ value: k, label: ATTRIBUTE_KIND_TITLE[k] }));

/** Props of {@link AttributePanel}. */
export interface AttributePanelProps {
  scenario: Scenario;
  field: FieldDef;
  apply: FieldApply;
  /** Changes the type (decision 95: the rules and options of the former type stay for the session). */
  onKind: (kind: FieldKind) => void;
  /** Changes the id; every reference and substitution follows it. */
  onFieldId: (id: string) => string | null;
  /** «Убрать вариант» of a choice. */
  onRemoveOption: (value: string) => void;
  /** A row of «Кто пишет» or «Кто читает»: its place. */
  onGo: (sel: Selection) => void;
}

/**
 * The rows of a list of uses.
 *
 * @param p - The uses, what an empty list says and what a row opens.
 * @returns The rows.
 */
function Uses(p: { list: AttributeUse[]; empty: string; onGo: (sel: Selection) => void }) {
  if (!p.list.length) return <Text variant="body-s" tone="muted">{p.empty}</Text>;
  return (
    <div className="ou-stack ou-stack--gap-0">
      {p.list.map((u) => <PanelRow key={u.key} icon={u.icon} title={u.title} mono={u.mono} caption={u.caption} onGo={() => p.onGo(u.go)} />)}
    </div>
  );
}

/**
 * The properties of an attribute.
 *
 * @param p - The attribute and what changes it.
 * @returns The sections.
 */
export function AttributePanel(p: AttributePanelProps) {
  const { scenario: s, field: f, apply } = p;
  const set = (label: string, patch: Parameters<typeof setFieldProps>[2]) => apply(label, (d) => setFieldProps(d, f.id, patch));
  const uses = attributeUses(s, f.id);
  const options = f.options ?? [];
  const initial = f.kind === "text" ? (
    <CommitInput
      value={typeof f.initial === "string" ? f.initial : ""}
      label="Значение в начале прогона"
      placeholder="пусто"
      onCommit={(v) => { set("Изменить начальное значение", { initial: v === "" ? undefined : v }); return null; }}
    />
  ) : f.kind === "check" ? (
    <SegmentedControl
      size="s"
      aria-label="Значение в начале прогона"
      value={f.initial === true ? "yes" : "no"}
      items={[{ value: "yes", label: "да" }, { value: "no", label: "нет" }]}
      onChange={(v) => set("Изменить начальное значение", { initial: v === "yes" ? true : undefined })}
    />
  ) : (
    <Select
      size="s"
      fullWidth
      aria-label="Значение в начале прогона"
      value={typeof f.initial === "string" ? f.initial : ""}
      options={[{ value: "", label: "не выбрано" }, ...options.map((o) => ({ value: o.value, label: o.label }))]}
      onChange={(v) => set("Изменить начальное значение", { initial: v || undefined })}
    />
  );
  return (
    <>
      <Accordion key={f.id} variant="plain" type="multiple" defaultValue={["main", "writers", "readers"]}>
        <AccordionItem value="main" title="Основное">
          <div className="tb-simed-stack">
            <FormField label="Название">
              <CommitInput
                value={f.title ?? ""}
                label="Название"
                onCommit={(t) => {
                  const err = fieldTitleError(s, t, f.id);
                  if (err) return FIELD_TITLE_ERRORS[err];
                  set("Переименовать атрибут", { title: t });
                  return null;
                }}
              />
            </FormField>
            <FormField label="Идентификатор" hint={`По идентификатору атрибут подставляется в текст: {{${f.id}}}`}>
              <div className="tb-simed-mono">
                <CommitInput
                  value={f.id}
                  label="Идентификатор"
                  onCommit={(id) => {
                    const err = fieldIdError(s, f.id, id);
                    return err ? FIELD_ID_ERRORS[err] : p.onFieldId(id.trim());
                  }}
                />
              </div>
            </FormField>
            <FormField label="Тип">
              <SegmentedControl size="s" stretch aria-label="Тип" value={f.kind} items={KINDS} onChange={(k) => p.onKind(k)} />
            </FormField>
            {f.kind === "choice" && <OptionsSection field={f} apply={apply} onRemove={p.onRemoveOption} />}
            <FormField label="Значение в начале прогона" hint={INITIAL_HINT}>{initial}</FormField>
          </div>
        </AccordionItem>
        <AccordionItem value="writers" title="Кто пишет" subtitle={writersSubtitle(uses.writers)}>
          <Uses list={uses.writers} empty="Никто не пишет: значение всё время начальное" onGo={p.onGo} />
        </AccordionItem>
        <AccordionItem value="readers" title="Кто читает" subtitle={readersSubtitle(uses.readers)}>
          <Uses list={uses.readers} empty="Никто не читает: ни вывод, ни условия, ни цель" onGo={p.onGo} />
        </AccordionItem>
      </Accordion>
      <Text variant="caption" tone="muted">{ATTRIBUTE_CAPTION}</Text>
    </>
  );
}
