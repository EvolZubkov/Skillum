/**
 * @module features/sim-editor/inspector/references-dialog
 * @description The confirmation of deleting what the scenario refers to (decision 96, decision Э4-17; cards 5.9,
 * 8.16): an option of a field or an operation. The window names every reference and what becomes of it; «Удалить»
 * deletes and clears the references as one edit, Ctrl+Z returns everything. Enter deletes, Esc cancels. What nothing
 * refers to is deleted without this window.
 */
import { useEffect } from "react";
import { Button, ModalDialog, Text } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import type { RefLine } from "./field-facts";

/** Props of {@link ReferencesDialog}. */
export interface ReferencesDialogProps {
  /** «Удалить вариант «Курьер»?». */
  title: string;
  /** «На вариант ссылаются 2 объекта сценария…». */
  description: string;
  lines: RefLine[];
  onDelete: () => void;
  onClose: () => void;
}

/** The confirmation of deleting with references. */
export function ReferencesDialog(p: ReferencesDialogProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); p.onClose(); }
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); p.onDelete(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [p]);

  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="m"
      icon={<Icon name="trash-2" size={20} />}
      iconTone="warning"
      title={p.title}
      description={p.description}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="destructive" leadingIcon={<Icon name="trash-2" />} onClick={p.onDelete}>Удалить</Button>
        </>
      )}
    >
      <div className="ou-stack ou-stack--gap-3">
        {p.lines.map((l, i) => (
          <div key={i} className="ou-stack ou-stack--gap-0">
            <Text variant="body-s" weight="semibold">{l.title}</Text>
            <Text variant="body-s">{l.desc}</Text>
          </div>
        ))}
      </div>
    </ModalDialog>
  );
}
