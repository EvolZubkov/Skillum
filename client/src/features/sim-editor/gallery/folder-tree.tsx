/**
 * @module features/sim-editor/gallery/folder-tree
 * @description The folder tree of the gallery in a window (cards 12.16, 12.18): «Все изображения» and the folders
 * inside it, every branch open, the number of images under each folder. A click selects a folder, a double click
 * activates it, a disabled folder is greyed with a tip; a folder being named shows its name field in place.
 */
import { Tree, type TreeNodeData } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import { CommitInput } from "../inspector/fields";
import { Icon } from "../window/icons";
import { childFolders, folderTotal, ROOT_TITLE } from "./media-model";

/** The key of the root row: «Все изображения». */
export const ROOT = "__root";

/** A row of the folder tree. */
interface FolderRow {
  id: string;
  title: string;
  count: number;
}

/**
 * The folder tree as nodes of the DS tree.
 *
 * @param s - The scenario.
 * @returns The root node.
 */
function folderNodes(s: Scenario): TreeNodeData<FolderRow> {
  const kids = (parent: string | undefined): TreeNodeData<FolderRow>[] => childFolders(s, parent).map((f) => ({
    id: f.id, label: f.title, data: { id: f.id, title: f.title, count: folderTotal(s, f.id) }, children: kids(f.id),
  }));
  return { id: ROOT, label: ROOT_TITLE, data: { id: ROOT, title: ROOT_TITLE, count: s.media.length }, children: kids(undefined) };
}

/**
 * The rows of the folder tree in the order the keys walk them.
 *
 * @param s - The scenario.
 * @returns The ids, {@link ROOT} first.
 */
export function folderRows(s: Scenario): string[] {
  const flat = (n: TreeNodeData<FolderRow>): string[] => [n.id, ...(n.children ?? []).flatMap(flat)];
  return flat(folderNodes(s));
}

/**
 * A row id as a folder of the document.
 *
 * @param id - The row id.
 * @returns The folder; `undefined` — the root.
 */
export const folderOfRow = (id: string): string | undefined => (id === ROOT ? undefined : id);

/** Props of {@link FolderTree}. */
export interface FolderTreeProps {
  scenario: Scenario;
  selected: string;
  onSelect: (row: string) => void;
  /** A double click. */
  onActivate?: (row: string) => void;
  /** A row that cannot be chosen, and why. */
  disabled?: { row: string; tip: string };
  renaming?: string | null;
  onRename?: (folder: string, title: string) => string | null;
  onRenameEnd?: () => void;
}

/** The folder tree. */
export function FolderTree(p: FolderTreeProps) {
  const s = p.scenario;
  return (
    <Tree<FolderRow>
      aria-label="Папки галереи"
      density="compact"
      guides
      tabIndex={0}
      nodes={[folderNodes(s)]}
      expandedKeys={folderRows(s)}
      selectedKey={p.selected}
      renderRow={(node) => {
        const f = node.data!;
        const off = p.disabled?.row === f.id;
        const leaf = !node.children?.length;
        return (
          <div
            className="ou-tree__row"
            aria-disabled={off || undefined}
            title={off ? p.disabled?.tip : undefined}
            style={off ? { opacity: 0.5 } : undefined}
            onClick={() => { if (!off) p.onSelect(f.id); }}
            onDoubleClick={() => { if (!off) p.onActivate?.(f.id); }}
          >
            <button type="button" className="ou-tree__toggle" tabIndex={-1} aria-label="Свернуть" {...(leaf ? {} : { "aria-expanded": true })}>
              <Icon name="chevron-right" size={12} />
            </button>
            <span className="ou-tree__ico"><Icon name={f.id === ROOT ? "images" : p.selected === f.id ? "folder-open" : "folder"} size={16} /></span>
            {p.renaming === f.id ? (
              <CommitInput value={f.title} label="Имя папки" inPlace onCommit={(v) => p.onRename?.(f.id, v) ?? null} onDone={() => p.onRenameEnd?.()} />
            ) : (
              <span className="ou-tree__label">{f.title}</span>
            )}
            <span className="ou-tree__meta">{String(f.count)}</span>
          </div>
        );
      }}
    />
  );
}
