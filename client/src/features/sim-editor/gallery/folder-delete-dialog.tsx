/**
 * @module features/sim-editor/gallery/folder-delete-dialog
 * @description The confirmation of deleting a folder with images (card 12.25): the folder and everything in it go only
 * after the author types the folder's name. «Удалить» stays disabled until the name matches, the case and the spaces
 * at the ends aside; Enter deletes once it does, Esc cancels. An empty folder is deleted without this window, and a
 * folder with an image some scene uses never reaches it (decision Э3-16).
 */
import { useEffect, useState } from "react";
import { Button, Input, ModalDialog } from "@skillum/ui-kit";
import { plural } from "../window/save-status";
import { Icon } from "../window/icons";
import { confirmsName } from "./media-model";

/** Props of {@link FolderDeleteDialog}. */
export interface FolderDeleteDialogProps {
  /** The folder's name. */
  title: string;
  /** Images inside it, at any depth. */
  images: number;
  /** Folders inside it, at any depth. */
  folders: number;
  onDelete: () => void;
  onClose: () => void;
}

/**
 * What the folder takes with it: «В папке 4 изображения, ни одно не стоит в сценах. Они удалятся вместе с папкой».
 *
 * @param images - Images inside, at any depth.
 * @param folders - Folders inside, at any depth.
 * @returns The line under the title.
 */
export function folderDeleteText(images: number, folders: number): string {
  const what = [images ? plural(images, ["изображение", "изображения", "изображений"]) : "", folders ? plural(folders, ["папка", "папки", "папок"]) : ""]
    .filter(Boolean).join(" и ");
  const one = images + folders === 1;
  const goes = one ? `${images ? "Оно" : "Она"} удалится вместе с папкой.` : "Они удалятся вместе с папкой.";
  if (!images) return `В папке ${what}, изображений нет. ${goes}`;
  const none = images === 1 ? (folders ? "изображение не стоит в сценах" : "оно не стоит в сценах") : `ни одно ${folders ? "изображение " : ""}не стоит в сценах`;
  return `В папке ${what}, ${none}. ${goes}`;
}

/** The confirmation of deleting a folder with images. */
export function FolderDeleteDialog(p: FolderDeleteDialogProps) {
  const [typed, setTyped] = useState("");
  const ok = confirmsName(p.title, typed);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); p.onClose(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [p]);

  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="m"
      icon={<Icon name="trash-2" size={20} />}
      iconTone="danger"
      title={`Удалить папку «${p.title}»?`}
      description={folderDeleteText(p.images, p.folders)}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="destructive" leadingIcon={<Icon name="trash-2" />} disabled={!ok} onClick={p.onDelete}>Удалить</Button>
        </>
      )}
    >
      <Input
        label="Чтобы подтвердить, введите имя папки"
        value={typed}
        autoFocus
        fullWidth
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && ok) { e.preventDefault(); p.onDelete(); } }}
      />
    </ModalDialog>
  );
}
