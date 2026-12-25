/**
 * @module features/sim-editor/tree/scenario-tree
 * @description The «Структура» tree of the editor window (subsection 5.3; cards 3.3, 3.4). A click
 * selects a row, the chevron opens and closes it; the selected row shows «+» when something can be
 * added to it and «…» with its actions, a right click opens the same «…». The keyboard walks the
 * visible rows: ↑ and ↓, → opens or goes to the first child, ← closes or goes to the parent, Home and
 * End. F2 renames in place: Enter or leaving the field applies, Esc returns the old name. The window's
 * key map handles F2, Delete, Alt+Shift+↑/↓ and Shift+F10 over the tree. An image of the images part dropped on a
 * scene row makes a new scene of it, on the row of a scene's screenshot replaces it (card 12.1). A row marked `drag` is
 * dragged with the pointer (decision Э7-10): a line shows where it lands, the branch that receives it is highlighted,
 * a scene rides as its thumbnail on the line (card 3.5); Esc cancels.
 *
 * The same component draws the «Реакции» tab (plan Э4, task 4): its rows start at the scenes, without a root row
 * (`hideRoot`); an event without reactions is a muted row, a branch of an event is two lines — the condition, then
 * «→» and the reactions (cards 6.1, 6.2).
 */
import { useEffect, useRef, useState } from "react";
import { draggedMedia } from "../gallery/gallery-view";
import { IconButton, Input, Tooltip, Tree, type TreeNodeData } from "@skillum/ui-kit";
import { Icon } from "../window/icons";
import { selectionKey, type Selection } from "../document/selection";
import { ancestorsOf, visibleRows, type TreeItem } from "./tree-model";

/** The sign of a row an import left for the author to check (card 19.49): its name and its tip. */
export const DRAFT_LABEL = "Заготовка из записи";
export const DRAFT_TIP = "Заготовка из записи: проверьте";

/** Where a dragged row lands: the line before or after a row, and the row whose branch receives it. */
export interface TreeDrop {
  /** The key of the row the line stands at. */
  line: string;
  /** The line stands under that row, not above it. */
  after: boolean;
  /** The key of the row highlighted as the receiver. */
  zone?: string;
}

/** The tree waits for a place (cards 3.10, 3.11): the lines it may stand at, the current one, the muted branches. */
export interface TreePlacing {
  /** «Выберите место для новой сцены · Esc — отмена». */
  hint: string;
  /** The places in tree order. */
  lines: TreeDrop[];
  /** The current line. */
  index: number;
  /** A row of a branch that takes no place: muted, `not-allowed`. */
  muted: (item: TreeItem) => boolean;
  onIndex: (i: number) => void;
  onPick: (i: number) => void;
  onCancel: () => void;
}

/** The pointer must travel this far before a press becomes a drag. */
const DRAG_START = 4;

/**
 * Every row of the tree by its key.
 *
 * @param root - The root row.
 * @returns The rows.
 */
function rowsByKey(root: TreeItem): Map<string, TreeItem> {
  const out = new Map<string, TreeItem>();
  const walk = (it: TreeItem) => { out.set(it.key, it); for (const c of it.children ?? []) walk(c); };
  walk(root);
  return out;
}

/** Props of {@link ScenarioTree}. */
export interface ScenarioTreeProps {
  root: TreeItem;
  /** The rows start at the children of the root (the «Реакции» tab). */
  hideRoot?: boolean;
  /** The accessible name of the tree; «Структура сценария» by default. */
  ariaLabel?: string;
  selection: Selection | null;
  expanded: string[];
  onExpandedChange: (keys: string[]) => void;
  onSelect: (sel: Selection) => void;
  /** «+» on the selected row, with the place to open a menu at. */
  onAdd: (item: TreeItem, at: { x: number; y: number }) => void;
  /** «…» or the right click, with the place to open the menu at. */
  onRowMenu: (item: TreeItem, at: { x: number; y: number }) => void;
  /** The key of the row being renamed. */
  renaming: string | null;
  onRename: (item: TreeItem, title: string) => void;
  onRenameEnd: () => void;
  mediaUrl: (file: string) => string;
  /** The eye of a zone or element row: «Скрыто — показать», «Видно — скрыть» (decision 75). */
  onToggleHidden?: (item: TreeItem) => void;
  /** Whether an image dragged from the images part can be dropped on a row. */
  canDropMedia?: (item: TreeItem) => boolean;
  /** An image dropped on a row. */
  onDropMedia?: (item: TreeItem, media: string) => void;
  /** Where a dragged row would land over a row, `after` — over its lower half; `null` — it cannot land there. */
  dropAt?: (dragged: TreeItem, over: TreeItem, after: boolean) => TreeDrop | null;
  /** A dragged row let go over a row where it can land. */
  onDropRow?: (dragged: TreeItem, over: TreeItem, after: boolean) => void;
  /** The tree waits for a place: row actions are hidden, the pointer and ↑↓ move the line, a click or Enter picks. */
  placing?: TreePlacing | null;
}

/**
 * Converts the model to the nodes of the DS tree.
 *
 * @param it - A row.
 * @returns The node.
 */
function toNode(it: TreeItem): TreeNodeData<TreeItem> {
  return { id: it.key, label: it.label, meta: it.meta, data: it, children: it.children?.map(toNode) };
}

/**
 * The point under a button, for a menu opened from it.
 *
 * @param el - The button.
 * @returns The point.
 */
const below = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.bottom + 4 }; };

/** The rename field of a row. */
function RenameField({ item, onRename, onEnd }: { item: TreeItem; onRename: (t: string) => void; onEnd: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(item.label);
  const done = useRef(false);
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  const finish = (apply: boolean) => {
    if (done.current) return;
    done.current = true;
    if (apply) onRename(value);
    onEnd();
  };
  return (
    <Input
      ref={ref}
      size="s"
      aria-label="Название"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") { e.preventDefault(); finish(true); }
        if (e.key === "Escape") { e.preventDefault(); finish(false); }
      }}
      onBlur={() => finish(true)}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

/** The scenario tree. */
export function ScenarioTree(p: ScenarioTreeProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const list = () => wrapRef.current?.querySelector<HTMLUListElement>("ul.ou-tree") ?? null;
  const selKey = p.selection ? selectionKey(p.selection) : null;
  const open = new Set(p.expanded);
  const [dropKey, setDropKey] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ key: string; drop: TreeDrop | null; line?: { left: number; top: number; width: number } } | null>(null);
  const dragClick = useRef(false);

  /** A press on a draggable row: past {@link DRAG_START} pixels it drags; Esc or a release elsewhere cancels. */
  const startDrag = (e: React.PointerEvent, it: TreeItem) => {
    if (!it.drag || e.button !== 0 || !p.dropAt || (e.target as HTMLElement).closest(".ou-tree__toggle, .ou-iconbtn, .ou-field")) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const rows = rowsByKey(p.root);
    let live = false;
    let last: { over: TreeItem; after: boolean } | null = null;
    const move = (ev: PointerEvent) => {
      if (!live && Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG_START) return;
      live = true;
      const rowEl = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>(".ou-tree__row[data-key]");
      const over = rowEl ? rows.get(rowEl.dataset.key!) : undefined;
      const wrap = wrapRef.current;
      if (!rowEl || !over || !wrap || over.key === it.key) { last = null; setDrag({ key: it.key, drop: null }); return; }
      const r = rowEl.getBoundingClientRect();
      const after = ev.clientY > r.top + r.height / 2;
      const drop = p.dropAt!(it, over, after);
      last = drop ? { over, after } : null;
      if (!drop) { setDrag({ key: it.key, drop: null }); return; }
      const lineEl = wrap.querySelector<HTMLElement>(`.ou-tree__row[data-key="${CSS.escape(drop.line)}"]`);
      const lr = (lineEl ?? rowEl).getBoundingClientRect();
      const wr = wrap.getBoundingClientRect();
      setDrag({ key: it.key, drop, line: { left: lr.left - wr.left, top: (drop.after ? lr.bottom : lr.top) - wr.top, width: lr.width } });
    };
    const stop = (apply: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key, true);
      if (live) dragClick.current = true;
      setDrag(null);
      if (apply && live && last) p.onDropRow?.(it, last.over, last.after);
    };
    const up = () => stop(true);
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); stop(false); } };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key, true);
  };
  const dragged = drag ? rowsByKey(p.root).get(drag.key) : undefined;

  // The line of the place mode, measured from its row after every render.
  const placing = p.placing ?? null;
  const [placeLine, setPlaceLine] = useState<{ left: number; top: number; width: number } | null>(null);
  const lineOf = (d: TreeDrop) => {
    const wrap = wrapRef.current;
    const el = wrap?.querySelector<HTMLElement>(`.ou-tree__row[data-key="${CSS.escape(d.line)}"]`);
    if (!wrap || !el) return null;
    const r = el.getBoundingClientRect();
    const w = wrap.getBoundingClientRect();
    return { left: r.left - w.left, top: (d.after ? r.bottom : r.top) - w.top, width: r.width };
  };
  const placeAt = placing ? placing.lines[placing.index] : undefined;
  useEffect(() => {
    const next = placeAt ? lineOf(placeAt) : null;
    setPlaceLine((old) => (old?.top === next?.top && old?.left === next?.left && old?.width === next?.width ? old : next));
  });
  useEffect(() => {
    if (!placing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); placing.onCancel(); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); placing.onPick(placing.index); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        placing.onIndex(Math.max(0, Math.min(placing.lines.length - 1, placing.index + (e.key === "ArrowDown" ? 1 : -1))));
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [placing]);
  /** The line nearest to the pointer, in the place mode. */
  const nearestLine = (y: number): number => {
    if (!placing) return -1;
    let best = -1;
    let dist = Infinity;
    const top = wrapRef.current?.getBoundingClientRect().top ?? 0;
    placing.lines.forEach((d, i) => {
      const l = lineOf(d);
      if (!l) return;
      const dd = Math.abs(l.top + top - y);
      if (dd < dist) { dist = dd; best = i; }
    });
    return best;
  };

  // A selection made elsewhere (problems panel, menus) opens its branch and scrolls to its row.
  useEffect(() => {
    if (!selKey) return;
    const up = ancestorsOf(p.root, selKey);
    if (up.some((k) => !open.has(k))) p.onExpandedChange([...new Set([...p.expanded, ...up])]);
    requestAnimationFrame(() => list()?.querySelector(".ou-tree__node.is-selected > .ou-tree__row")?.scrollIntoView({ block: "nearest" }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey]);

  const onKey = (e: React.KeyboardEvent<HTMLUListElement>) => {
    if (e.target !== e.currentTarget) return;
    const rows = p.hideRoot ? visibleRows(p.root, new Set([...open, p.root.key])).slice(1) : visibleRows(p.root, open);
    const at = rows.findIndex((r) => r.key === selKey);
    const cur = rows[at];
    const go = (i: number) => { const r = rows[Math.max(0, Math.min(rows.length - 1, i))]; if (r) p.onSelect(r.sel); };
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
    if (!plain) return;
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); go(at < 0 ? 0 : at + 1); break;
      case "ArrowUp": e.preventDefault(); go(at < 0 ? 0 : at - 1); break;
      case "Home": e.preventDefault(); go(0); break;
      case "End": e.preventDefault(); go(rows.length - 1); break;
      case "ArrowRight":
        e.preventDefault();
        if (cur?.children?.length) {
          if (!open.has(cur.key)) p.onExpandedChange([...p.expanded, cur.key]);
          else go(at + 1);
        }
        break;
      case "ArrowLeft": {
        e.preventDefault();
        if (cur && open.has(cur.key) && cur.children?.length) p.onExpandedChange(p.expanded.filter((k) => k !== cur.key));
        else if (cur) {
          const up = ancestorsOf(p.root, cur.key);
          const parent = rows.find((r) => r.key === up[up.length - 1]);
          if (parent) p.onSelect(parent.sel);
        }
        break;
      }
      default:
    }
  };

  return (
    <>
    {placing && (
      <div className="tb-simed-placehint" role="status">
        <Icon name="mouse-pointer-click" size={16} />
        <span className="ou-text ou-text--body-s">{placing.hint}</span>
      </div>
    )}
    <div
      ref={wrapRef}
      style={{ position: "relative" }}
      onPointerMoveCapture={placing ? (e) => { const i = nearestLine(e.clientY); if (i >= 0 && i !== placing.index) placing.onIndex(i); } : undefined}
      onClickCapture={placing ? (e) => {
        e.stopPropagation();
        e.preventDefault();
        const row = (e.target as HTMLElement).closest<HTMLElement>(".ou-tree__row[data-key]");
        const it = row ? rowsByKey(p.root).get(row.dataset.key!) : undefined;
        if (it && placing.muted(it)) return;
        const i = nearestLine(e.clientY);
        if (i >= 0) placing.onPick(i);
      } : undefined}
    >
    {placing && placeLine && (
      <div className="tb-simed-dropline" role="presentation" aria-hidden="true" style={{ position: "absolute", margin: 0, left: placeLine.left, top: placeLine.top - 1, width: placeLine.width, zIndex: 4 }} />
    )}
    {drag?.drop && drag.line && (
      <div className="tb-simed-dropline" role="presentation" aria-hidden="true" style={{ position: "absolute", margin: 0, left: drag.line.left, top: drag.line.top - 1, width: drag.line.width, zIndex: 4 }}>
        {dragged?.thumb && <span className="tb-simed-dragghost" title={dragged.label}><img className="tb-simed-thumb" src={p.mediaUrl(dragged.thumb)} alt="" /></span>}
      </div>
    )}
    <Tree<TreeItem>
      aria-label={p.ariaLabel ?? "Структура сценария"}
      density="compact"
      guides
      tabIndex={0}
      onKeyDown={onKey}
      nodes={p.hideRoot ? (p.root.children ?? []).map(toNode) : [toNode(p.root)]}
      expandedKeys={p.expanded}
      onExpandChange={p.onExpandedChange}
      selectedKey={selKey}
      renderRow={(node, ctx) => {
        const it = node.data!;
        const selected = ctx.isSelected;
        const leaf = !it.children?.length;
        return (
          <div
            data-key={it.key}
            className={`ou-tree__row${dropKey === it.key || drag?.drop?.zone === it.key ? " is-droptarget" : ""}${drag?.key === it.key ? " is-dragging" : ""}${placing?.muted(it) ? " is-noplace" : ""}`}
            onPointerDown={(e) => startDrag(e, it)}
            onDragOver={(e) => {
              if (!draggedMedia() || !p.canDropMedia?.(it)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "copy";
              setDropKey(it.key);
            }}
            onDragLeave={() => setDropKey((k) => (k === it.key ? null : k))}
            onDrop={(e) => {
              const media = draggedMedia();
              setDropKey(null);
              if (!media || !p.canDropMedia?.(it)) return;
              e.preventDefault();
              p.onDropMedia?.(it, media);
            }}
            onClick={(e) => {
              if (dragClick.current) { dragClick.current = false; return; }
              if ((e.target as HTMLElement).closest(".ou-tree__toggle, .ou-iconbtn, .ou-field")) return;
              if (it.placeholder) return;
              p.onSelect(it.sel);
              list()?.focus();
            }}
            onContextMenu={(e) => {
              if (it.placeholder) return;
              e.preventDefault();
              p.onSelect(it.sel);
              p.onRowMenu(it, { x: e.clientX, y: e.clientY });
            }}
          >
            <button
              type="button"
              className="ou-tree__toggle"
              aria-label={ctx.isExpanded ? "Свернуть" : "Развернуть"}
              {...(leaf ? {} : { "aria-expanded": ctx.isExpanded })}
              tabIndex={-1}
              onClick={(e) => { e.stopPropagation(); if (!leaf) ctx.toggleExpand(); }}
            >
              <Icon name="chevron-right" size={12} />
            </button>
            {it.thumb && <img className="tb-simed-thumb" src={p.mediaUrl(it.thumb)} alt="" />}
            {it.icon && (
              <span
                className="ou-tree__ico"
                style={it.iconColor ? { color: it.iconColor } : undefined}
                {...(it.iconTip ? { role: "img", "aria-label": it.iconTip, title: it.iconTip } : {})}
              >
                <Icon name={it.icon} />
              </span>
            )}
            {it.rx ? (
              <span className="ou-tree__label tb-simed-rx">
                {(it.rx.cond !== undefined || (it.rx.mark && it.rx.acts.length !== 1)) && (
                  <span>
                    {it.rx.mark && <span className="tb-simed-rx__if" role="img" aria-label={it.rx.mark.tip} title={it.rx.mark.tip}><Icon name={it.rx.mark.icon} size={14} /></span>}
                    {it.rx.cond}
                  </span>
                )}
                {it.rx.cond === undefined && it.rx.mark && it.rx.acts.length === 1 ? (
                  <span>
                    <span className="tb-simed-rx__if" role="img" aria-label={it.rx.mark.tip} title={it.rx.mark.tip}><Icon name={it.rx.mark.icon} size={14} /></span>
                    <span className="tb-simed-rx__act">{`→ ${it.rx.acts[0]}`}</span>
                  </span>
                ) : it.rx.acts.map((a, i) => <span key={i} className="tb-simed-rx__act">{`→ ${a}`}</span>)}
              </span>
            ) : p.renaming === it.key ? (
              <RenameField item={it} onRename={(t) => p.onRename(it, t)} onEnd={p.onRenameEnd} />
            ) : (
              <span className="ou-tree__label" title={it.label}>
                {it.placeholder || it.muted ? <span className="ou-text ou-text--body-s ou-text--tone-muted">{it.label}</span>
                  : it.mono ? <span className="ou-text ou-text--mono-s">{it.label}</span> : it.label}
              </span>
            )}
            {it.start && (
              <span role="img" aria-label="Старт" title="Старт" style={{ display: "inline-flex", color: "var(--ou-accent-default)" }}>
                <Icon name="circle-play" />
              </span>
            )}
            {it.warn && (
              <span role="img" aria-label={it.warn} title={it.warn} style={{ display: "inline-flex", color: "var(--ou-warning-default)" }}>
                <Icon name="triangle-alert" />
              </span>
            )}
            {it.draft && (
              <span
                role="img" aria-label={DRAFT_LABEL} title={DRAFT_TIP}
                style={{ display: "inline-flex", color: "var(--ou-warning-default)" }}
              >
                <Icon name="triangle-alert" size={14} />
              </span>
            )}
            {it.meta !== undefined && !selected && <span className="ou-tree__meta">{it.meta}</span>}
            {it.editable && (
              <span className="ou-tree__meta" role="img" aria-label="Редактируется пользователем" title="Редактируется пользователем" style={{ display: "inline-flex" }}>
                <Icon name="user-pen" size={14} />
              </span>
            )}
            {it.locked && (
              <span className="ou-tree__meta" role="img" aria-label="Скриншот сцены — всегда внизу" title="Скриншот сцены — всегда внизу" style={{ display: "inline-flex" }}>
                <Icon name="lock" size={14} />
              </span>
            )}
            {it.hidden !== undefined && (
              <IconButton
                icon={<Icon name={it.hidden ? "eye-off" : "eye"} size={14} />}
                aria-label={it.hidden ? "Скрыто — показать" : "Видно — скрыть"}
                title={it.hidden ? "Скрыто — показать" : "Видно — скрыть"}
                size="xs"
                onClick={(e) => { e.stopPropagation(); p.onToggleHidden?.(it); }}
              />
            )}
            {selected && !placing && it.add && it.addOff && (
              <Tooltip content={it.addOff} wrap placement="left" className="tb-simed-addoff">
                <IconButton icon={<Icon name="plus" size={14} />} aria-label="Добавить" size="xs" disabled />
              </Tooltip>
            )}
            {selected && !placing && it.add && !it.addOff && (
              <IconButton
                icon={<Icon name="plus" size={14} />}
                aria-label="Добавить"
                title="Добавить"
                size="xs"
                disabled={it.add === "later"}
                onClick={(e) => { e.stopPropagation(); p.onAdd(it, below(e.currentTarget)); }}
              />
            )}
            {selected && !placing && (
              <IconButton
                icon={<Icon name="ellipsis" size={14} />}
                aria-label="Действия"
                title="Действия"
                size="xs"
                disabled={!it.menu}
                onClick={(e) => { e.stopPropagation(); p.onRowMenu(it, below(e.currentTarget)); }}
              />
            )}
          </div>
        );
      }}
    />
    </div>
    </>
  );
}
