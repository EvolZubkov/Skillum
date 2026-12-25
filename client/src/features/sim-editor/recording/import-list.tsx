/**
 * @module features/sim-editor/recording/import-list
 * @description The list of the import window, plan of the recording import, stage И2, tasks Р14 and Р15 (cards 19.6,
 * 19.8, 19.26, 19.40, 19.41): a tree — scene rows with their elements and candidates under them, rows that fold with ←
 * and →. A row shows its miniature, its name and files, the marks of the start, the final and the frame used in the
 * scene, the tag of its role or «посещений N», the mark of a moved row. The selected row carries the grip — drag it to
 * another place, Alt+↑↓ moves it by one — and «…» with the commands of the row; the right click and Shift+F10 open the
 * same menu. A double click or F2 renames a scene or an element in place. After a move a bar over the list says what
 * follows from the order and returns the order of the recording. Task Р16 (cards 19.11, 19.34, 19.36, 19.37): the tags
 * «сам · N с», «после паузы», «автодополнение», the row of a return made the final, the line of a pause of the
 * recording after the row it began on. Task Р17 (cards 19.44, 19.46): the rows grouped under the parts of the
 * recording, each part with the device its frames go into. Task Р18 (cards 19.47, 19.48): during the upload of the
 * frames a row shows only where its frame is.
 */
import { useState, type DragEvent, type MouseEvent } from "react";
import { IconButton, Tag } from "@skillum/ui-kit";
import { CommitInput } from "../inspector/fields";
import { Icon } from "../window/icons";
import { ROLE_TEXT, type TreeRow } from "./import-rows";
import type { UploadTag } from "./import-upload-view";

/** Props of {@link RowTree}. */
export interface RowTreeProps {
  rows: TreeRow[];
  selected: string;
  /** More selected rows (Ctrl, Shift). */
  extra: readonly string[];
  collapsed: ReadonlySet<string>;
  image: (frame: number) => string | undefined;
  /** The order is the author's: the bar over the list. */
  reordered: boolean;
  /** The row being renamed in place, or null. */
  renaming: string | null;
  /** The name of a row as the field shows it, for the rename in place. */
  nameOf: (key: string) => string | null;
  onSelect: (row: string, mode: "one" | "toggle" | "range") => void;
  onFold: (row: string, open: boolean) => void;
  onMenu: (row: string, at: { x: number; y: number }) => void;
  onRename: (row: string | null) => void;
  onCommitName: (row: string, name: string) => void;
  /** Drop the dragged rows before or after a row. */
  onDrop: (target: string, after: boolean) => void;
  onDragStart: (row: string) => void;
  onResetOrder: () => void;
  /** The parts the rows are grouped under (task Р17, cards 19.44, 19.46), or null. */
  parts?: readonly { index: number; title: string; meta: string; rows: readonly string[] }[] | null;
  /** The selected part, or null. */
  selectedPart?: number | null;
  onPart?: (index: number) => void;
  /** During the upload of the frames (task Р18, cards 19.47, 19.48): the tag of each frame replaces the others. */
  upload?: ReadonlyMap<number, UploadTag> | null;
}

/** The marks of a row: the start, the final, the frame used in the scene, a moved row. */
function Marks({ row }: { row: TreeRow }) {
  return (
    <>
      {row.start && (
        <span role="img" aria-label="Старт" title="Старт: первая сцена записи"
          style={{ display: "inline-flex", color: "var(--ou-accent-default)" }}>
          <Icon name="circle-play" size={16} />
        </span>
      )}
      {row.final && (
        <span role="img" aria-label="Финал" title="Финал: последняя новая сцена записи, «Завершить прогон» на входе"
          style={{ display: "inline-flex", color: "var(--ou-fg-muted)" }}>
          <Icon name="circle-stop" size={16} />
        </span>
      )}
      {row.imageMark && (
        <span role="img" aria-label="Кадр сцены" title="Этот кадр используется в сцене"
          style={{ display: "inline-flex", color: "var(--ou-fg-muted)" }}>
          <Icon name="image" size={14} />
        </span>
      )}
      {row.moved && (
        <span role="img" aria-label="Перенесена" title={`Строка перенесена · в записи — строка ${row.passNo}`}
          style={{ display: "inline-flex", color: "var(--ou-warning-default)" }}>
          <Icon name="arrow-up-down" size={14} />
        </span>
      )}
    </>
  );
}

/**
 * The tags of a row: how its frame came or what it is (cards 19.11, 19.36, 19.37), the role of a frame that is no
 * scene, «посещений N» of a row visited several times.
 */
function RowTags({ row, upload }: { row: TreeRow; upload?: ReadonlyMap<number, UploadTag> | null }) {
  if (upload) {
    const t = row.frame ? upload.get(row.frame) : undefined;
    return t ? <Tag size="s" tone={t.tone}>{t.text}</Tag> : null;
  }
  const tagged = row.role !== "scene" && row.role !== "visit";
  return (
    <>
      {row.status.map((s) => <Tag key={s.text} size="s" tone={s.tone}>{s.text}</Tag>)}
      {tagged && <Tag size="s" tone={row.warn ? "warning" : ROLE_TEXT[row.role].tone}>{ROLE_TEXT[row.role].tag}</Tag>}
      {row.visits > 1 && (
        <span title={`Посещений: ${row.visits} — по порядку прохода в «Посещениях» справа`}>
          <Tag size="s" tone="neutral">{`посещений ${row.visits}`}</Tag>
        </span>
      )}
    </>
  );
}

/**
 * The list of the rows as a tree.
 *
 * @param p - The rows, the selection and the handlers.
 * @returns The bar of the order and the tree.
 */
export function RowTree(p: RowTreeProps) {
  const [drop, setDrop] = useState<{ row: string; after: boolean } | null>(null);
  const selectedSet = new Set([p.selected, ...p.extra]);
  const sceneOfSelected = (() => {
    const find = (rows: readonly TreeRow[]): TreeRow | undefined => {
      for (const r of rows) {
        if (r.key === p.selected) return r;
        const k = find(r.kids);
        if (k) return k;
      }
      return undefined;
    };
    return find(p.rows)?.scene ?? null;
  })();

  const click = (e: MouseEvent, key: string) => {
    p.onSelect(key, e.shiftKey ? "range" : e.ctrlKey || e.metaKey ? "toggle" : "one");
  };
  const over = (e: DragEvent, key: string) => {
    e.preventDefault();
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = box.height > 0 ? e.clientY > box.top + box.height / 2 : true;
    setDrop((d) => (d && d.row === key && d.after === after ? d : { row: key, after }));
  };

  const node = (r: TreeRow) => {
    const sel = selectedSet.has(r.key);
    const open = r.kids.length > 0 && !p.collapsed.has(r.key);
    const url = r.image?.url ?? (r.frame ? p.image(r.frame) : undefined);
    const sib = sceneOfSelected !== null && r.scene === sceneOfSelected && r.key !== p.selected;
    const dropCls = drop?.row === r.key ? (drop.after ? " is-dropafter" : " is-dropbefore") : "";
    const cls = `ou-tree__node${r.kids.length ? "" : " is-leaf"}${open ? " is-open" : ""}${sel ? " is-selected" : ""}`
      + (sib ? " tb-simed-recsib" : "");
    const renaming = p.renaming === r.key ? p.nameOf(r.key) : null;
    return (
      <li key={r.key} className={cls} role="treeitem" aria-selected={sel}
        aria-expanded={r.kids.length ? open : undefined}>
        <div
          className={`ou-tree__row${dropCls}`}
          data-key={r.key}
          onClick={(e) => click(e, r.key)}
          onDoubleClick={() => { if (p.nameOf(r.key) !== null) p.onRename(r.key); }}
          onContextMenu={(e) => {
            e.preventDefault();
            if (!selectedSet.has(r.key)) p.onSelect(r.key, "one");
            p.onMenu(r.key, { x: e.clientX, y: e.clientY });
          }}
          onDragOver={(e) => over(e, r.key)}
          onDragLeave={() => setDrop((d) => (d?.row === r.key ? null : d))}
          onDrop={(e) => {
            e.preventDefault();
            const after = drop?.row === r.key ? drop.after : true;
            setDrop(null);
            p.onDrop(r.key, after);
          }}
        >
          <button
            type="button"
            className="ou-tree__toggle"
            tabIndex={-1}
            aria-label={open ? "Свернуть" : "Развернуть"}
            onClick={(e) => { e.stopPropagation(); if (r.kids.length) p.onFold(r.key, !open); }}
          >
            <Icon name="chevron-right" size={12} />
          </button>
          {url ? <img className="tb-simed-thumb" src={url} alt="" /> : <span className="tb-simed-thumb" />}
          <span className="ou-tree__label" title={r.files ? `${r.name} · ${r.files}` : r.name}>
            {renaming !== null ? (
              <CommitInput
                value={renaming}
                label={r.role === "scene" ? "Название сцены" : "Название элемента"}
                inPlace
                onCommit={(v) => { p.onCommitName(r.key, v); }}
                onDone={() => p.onRename(null)}
              />
            ) : (
              <span className="tb-simed-reclabel">
                <span>{r.name}</span>
                {r.files && <span className="ou-text ou-text--caption ou-text--tone-muted">{r.files}</span>}
              </span>
            )}
          </span>
          <Marks row={r} />
          <RowTags row={r} upload={p.upload} />
          {sel && r.key === p.selected && (
            <>
              <span
                className="tb-simed-recgrip"
                draggable={r.fixed === null}
                title={r.fixed ?? "Перетащите строку на другое место прохода · Alt+↑↓ — на одну строку"}
                onDragStart={(e) => {
                  e.dataTransfer?.setData("text/plain", r.key);
                  p.onDragStart(r.key);
                }}
                onDragEnd={() => setDrop(null)}
              >
                <Icon name="grip-vertical" size={14} />
              </span>
              <IconButton
                icon={<Icon name="ellipsis" size={14} />}
                aria-label="Действия строки"
                title="Действия строки · Shift+F10"
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  p.onMenu(r.key, { x: b.left, y: b.bottom });
                }}
              />
            </>
          )}
        </div>
        {r.kids.length > 0 && (
          <ul className="ou-tree__children" role="group">{r.kids.map(node)}</ul>
        )}
      </li>
    );
  };

  return (
    <>
      {p.reordered && (
        <div className="tb-simed-recorder">
          <div className="ou-stack ou-stack--gap-0">
            <span className="ou-text ou-text--body-s">Порядок строк изменён</span>
            <span className="ou-text ou-text--caption ou-text--tone-muted">
              По нему — старт, финал и порядок вех маршрута; переходы — как в записи
            </span>
            <span className="ou-text ou-text--caption ou-text--tone-muted">
              Ctrl или Shift — перенести несколько строк
            </span>
          </div>
          <IconButton
            icon={<Icon name="rotate-ccw" size={16} />}
            aria-label="Вернуть порядок записи"
            title="Вернуть порядок записи"
            size="s"
            onClick={p.onResetOrder}
          />
        </div>
      )}
      <ul className="ou-tree ou-tree--guides ou-tree--compact" role="tree" aria-label="Кадры записи"
        aria-multiselectable="true">
        {(p.parts ?? [null]).map((part) => {
          const rows = part ? p.rows.filter((r) => part.rows.includes(r.key)) : p.rows;
          const body = rows.map((r) => [node(r), ...r.pauses.map((t) => (
            <li key={`${r.key}:${t}`} className="ou-tree__node is-leaf tb-simed-recpause" role="treeitem"
              aria-selected={false}>
              <div className="ou-tree__row">
                <span className="ou-tree__toggle" aria-hidden="true" />
                <span className="tb-simed-phead__ico"><Icon name="circle-pause" size={16} /></span>
                <span className="ou-tree__label">{t}</span>
              </div>
            </li>
          ))]);
          if (!part) return body;
          const sel = p.selectedPart === part.index;
          return (
            <li key={`part:${part.index}`} className={`ou-tree__node is-open${sel ? " is-selected" : ""}`}
              role="treeitem" aria-selected={sel} aria-expanded>
              <div className="ou-tree__row" data-key={`part:${part.index}`} onClick={() => p.onPart?.(part.index)}>
                <span className="ou-tree__toggle" aria-hidden="true" />
                <span className="tb-simed-phead__ico"><Icon name="monitor" size={16} /></span>
                <span className="ou-tree__label">
                  <span className="tb-simed-reclabel">
                    <span>{part.title}</span>
                    <span className="ou-text ou-text--caption ou-text--tone-muted">{part.meta}</span>
                  </span>
                </span>
              </div>
              <ul className="ou-tree__children" role="group">{body}</ul>
            </li>
          );
        })}
      </ul>
    </>
  );
}
