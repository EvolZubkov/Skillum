/**
 * @module features/sim-editor/inspector/field-new-dialog
 * @description «Новое поле» (card 5.10; plan Э4, tasks 2 and 3): the title of a new field of the scenario and, for a
 * text, who fills it. Opened by «Новое поле ▸» in the choice of a field for a frame drawn on a scene, and by «+» of the
 * «Поля» branch of the tree. An empty title keeps «Создать» unavailable with «Введите название»; a title another field
 * has is an error under the field. Enter creates, Esc cancels.
 */
import { useEffect, useState } from "react";
import { Button, FormField, Input, ModalDialog, SegmentedControl, Text } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import { FIELD_TITLE_ERRORS, fieldTitleError, type FieldKind } from "../document/fields";
import { Icon } from "../window/icons";

/** The kind in the title of the window: «Новое поле: текст». */
const KIND_WORD: Record<FieldKind, string> = { text: "текст", check: "флажок", choice: "выбор" };

/** What the author sets later in the properties of the field, by kind (card 5.10). */
const LATER_NOTE: Record<FieldKind, string> = {
  text: "Верное значение, маску ввода и подсказку задают потом в свойствах поля.",
  check: "Верное значение и подсказку задают потом в свойствах поля.",
  choice: "Варианты, верное значение и подсказку задают потом в свойствах поля.",
};

/** Props of {@link FieldNewDialog}. */
export interface FieldNewDialogProps {
  scenario: Scenario;
  kind: FieldKind;
  /** The scene the drawn frame is on; none — the field is created from the tree. */
  sceneTitle?: string;
  onCreate: (title: string, fill: "keyboard" | "effect") => void;
  onClose: () => void;
}

/**
 * The line under the title of the window.
 *
 * @param sceneTitle - The scene of the frame, if any.
 * @returns The text.
 */
export function fieldNewDesc(sceneTitle?: string): string {
  return sceneTitle
    ? `Поле станет общим для сценария и встанет в нарисованную рамку на сцене «${sceneTitle}»`
    : "Поле станет общим для сценария. На сцену его ставит инструмент «Место поля»";
}

/** The window «Новое поле». */
export function FieldNewDialog(p: FieldNewDialogProps) {
  const [title, setTitle] = useState("");
  const [fill, setFill] = useState<"keyboard" | "effect">("keyboard");
  const err = fieldTitleError(p.scenario, title);
  const taken = err === "taken" ? FIELD_TITLE_ERRORS.taken : undefined;
  const create = () => { if (!err) p.onCreate(title.trim(), fill); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); p.onClose(); } };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [p]);

  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="m"
      title={`Новое поле: ${KIND_WORD[p.kind]}`}
      description={fieldNewDesc(p.sceneTitle)}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" leadingIcon={<Icon name="plus" />} disabled={!!err} title={err === "empty" ? FIELD_TITLE_ERRORS.empty : undefined} onClick={create}>
            Создать
          </Button>
        </>
      )}
    >
      <div className="ou-stack ou-stack--gap-4">
        <FormField label="Название">
          <Input
            size="m"
            fullWidth
            autoFocus
            aria-label="Название"
            value={title}
            error={taken}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); create(); } }}
          />
        </FormField>
        {p.kind === "text" && (
          <FormField label="Кто заполняет">
            <SegmentedControl
              size="m"
              stretch
              aria-label="Кто заполняет"
              value={fill}
              items={[{ value: "keyboard", label: "Участник с клавиатуры" }, { value: "effect", label: "Реакция сценария" }]}
              onChange={(v) => setFill(v)}
            />
          </FormField>
        )}
        <Text variant="body-s" tone="muted">{LATER_NOTE[p.kind]}</Text>
      </div>
    </ModalDialog>
  );
}
