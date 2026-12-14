/**
 * @module features/sim-editor/gallery/move-dialog
 * @description The window «Переместить в папку» (card 12.16): the folder tree of the gallery from «Все изображения»,
 * the folder the image lies in disabled, «Новая папка» inside the selected folder (named in place), «Отмена» and
 * «Переместить». ↑ and ↓ walk the folders, Enter moves, Esc cancels; the move is one edit, Ctrl+Z undoes it.
 */
import { useEffect, useRef, useState } from "react";
import { Button, ModalDialog } from "@skillum/ui-kit";
import type { MediaItem, Scenario } from "@shared/sim/contract";
import { Icon } from "../window/icons";
import { FolderTree, folderOfRow, folderRows, ROOT } from "./folder-tree";
import { folderOf, ROOT_TITLE } from "./media-model";

/** Props of {@link MoveDialog}. */
export interface MoveDialogProps {
  scenario: Scenario;
  media: MediaItem;
  /** Makes a folder inside a folder; returns its id. */
  onNewFolder: (parent: string | undefined) => string | null;
  /** Renames a folder; a string is the message under the field. */
  onRenameFolder: (folder: string, title: string) => string | null;
  onMove: (folder: string | undefined) => void;
  onClose: () => void;
}

/** The window «Переместить в папку». */
export function MoveDialog(p: MoveDialogProps) {
  const s = p.scenario;
  const here = p.media.folder ?? ROOT;
  const rows = folderRows(s);
  const [sel, setSel] = useState<string>(() => rows.find((r) => r !== here) ?? ROOT);
  const [renaming, setRenaming] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const can = sel !== here && rows.includes(sel);
  const where = folderOf(s, p.media.folder)?.title ?? ROOT_TITLE;
  const focusTree = () => list.current?.querySelector<HTMLElement>("ul.ou-tree")?.focus();

  useEffect(() => { focusTree(); }, []);
  // Esc cancels here and goes no further: the window would take it for «Закрыть галерею».
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !renaming) { e.stopPropagation(); p.onClose(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [p, renaming]);

  const move = (row = sel) => { if (row !== here && rows.includes(row)) p.onMove(folderOfRow(row)); };
  const onKey = (e: React.KeyboardEvent) => {
    if (renaming) return;
    const at = rows.indexOf(sel);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      let i = at + step;
      if (rows[i] === here) i += step;
      const next = rows[i];
      if (next) setSel(next);
    }
    if (e.key === "Enter") { e.preventDefault(); move(); }
  };

  return (
    <ModalDialog
      open
      onClose={p.onClose}
      closeOnEsc={false}
      size="m"
      title="Переместить в папку"
      description={`Изображение «${p.media.title}» сейчас в папке «${where}»`}
      footer={(
        <>
          <Button variant="secondary" onClick={p.onClose}>Отмена</Button>
          <Button variant="primary" leadingIcon={<Icon name="folder-input" />} disabled={!can} onClick={() => move()}>Переместить</Button>
        </>
      )}
    >
      <div className="ou-stack ou-stack--gap-3">
        <div className="ou-card ou-card--outlined ou-card--sm">
          <div className="ou-card__body" ref={list} onKeyDown={onKey}>
            <FolderTree
              scenario={s}
              selected={sel}
              onSelect={setSel}
              onActivate={(row) => { setSel(row); move(row); }}
              disabled={{ row: here, tip: "Изображение уже в этой папке" }}
              renaming={renaming}
              onRename={p.onRenameFolder}
              onRenameEnd={() => { setRenaming(null); focusTree(); }}
            />
          </div>
        </div>
        <div className="ou-stack ou-stack--row ou-stack--ai-center">
          <Button
            variant="ghost"
            size="s"
            leadingIcon={<Icon name="folder-plus" />}
            onClick={() => {
              const id = p.onNewFolder(folderOfRow(sel));
              if (id) { setSel(id); setRenaming(id); }
            }}
          >
            Новая папка
          </Button>
        </div>
      </div>
    </ModalDialog>
  );
}
