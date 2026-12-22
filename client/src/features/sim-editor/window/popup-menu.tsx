/**
 * @module features/sim-editor/window/popup-menu
 * @description A menu opened at a point or under a button: «+» and «…» of a tree row, the right click,
 * Shift+F10 (cards 3.3, 3.4, 4.10, 4.12–4.15). The same entries as the menu bar ({@link MenuEntry}): check box
 * items, and submenus that open beside their item on hover, on click and on →, as the submenus of the accepted
 * wireframe do. ↑ and ↓ walk the items, Enter runs one, ← closes a submenu, Esc and a click outside close the menu and
 * give the focus back.
 *
 * A menu with `search` has a search field at its top, the row of the design system's searchable `Select`
 * (`ou-select__search`): the scenes of «Выход на сцену…» (card 6.19, decision К5). The field has the focus when the
 * menu opens; typing, pasting and any keyboard layout go through it, and the items narrow to those whose title, or a
 * word of it, starts with the text. ↓ goes to the items, Enter runs the first one, Esc closes the menu; a group
 * caption without items left goes too, and nothing left reads «Ничего не найдено».
 *
 * A menu with `anchor` opens beside a column instead of at a point (card 6.19, decision К8): to its right — narrowed to
 * the room there when its long rows need more and the room still holds a menu —, or to its left when the window has no
 * room on the right, and never past the top or the bottom of the window.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, MenuDivider, MenuHeader, MenuItem, MenuLabel, Text } from "@skillum/ui-kit";
import { Icon } from "./icons";
import { tipRef, type MenuCommand, type MenuEntry, type PopupEntry } from "./menus";

/** Props of {@link PopupMenu}. */
export interface PopupMenuProps {
  /** The accessible name: «Действия со сценой». */
  label: string;
  entries: PopupEntry[];
  /** Where the menu opens: a point in the viewport. */
  at: { x: number; y: number };
  onCommand: (command: MenuCommand, arg?: string) => void;
  onClose: () => void;
  /** A class of the holder: the submenu of the menu bar marks itself so the bar keeps its menu open. */
  className?: string;
  /** A caption over the items: «Поля сценария» (card 5.8). */
  heading?: string;
  /** A head with a title and a line under it: «Действие для перехода», «A → B · маршрут «…»» (cards 10.9, 10.22). */
  head?: { title: string; meta?: string };
  /** Esc closes the menu without a choice: the field pick drops its frame (card 5.8). */
  onCancel?: () => void;
  /** A search field at the top narrows the items to those whose title, or a word of it, starts with its text (card 6.19). */
  search?: boolean;
  /** A column the menu opens beside, viewport pixels: right of `right`, or left of `left` when there is no room. */
  anchor?: { left: number; right: number; y: number };
}

/**
 * The entries left by a typed text: items whose title or a word of it starts with it, the captions of groups that
 * keep an item, no dividers at the edges.
 *
 * @param entries - The entries.
 * @param query - The typed text.
 * @returns The entries.
 */
export function narrowEntries(entries: PopupEntry[], query: string): PopupEntry[] {
  const q = query.trim().toLocaleLowerCase("ru");
  if (!q) return entries;
  const hit = (label: string) => {
    const l = label.toLocaleLowerCase("ru");
    return l.startsWith(q) || l.split(/[\s«»·"(]+/).some((w) => w.startsWith(q));
  };
  const out: PopupEntry[] = [];
  let caption: PopupEntry | null = null;
  for (const e of entries) {
    if (e.kind === "label") { caption = e; continue; }
    if (e.kind !== "item" || !hit(e.label)) continue;
    if (caption) { out.push(caption); caption = null; }
    out.push(e);
  }
  return out;
}

/** Props of {@link MenuList}. */
interface MenuListProps {
  label: string;
  entries: PopupEntry[];
  run: (e: MenuEntry) => void;
  close: () => void;
  /** Esc: the menu is left without a choice. */
  cancel?: () => void;
  /** A submenu: ← closes it and gives the focus back to its item. */
  onBack?: () => void;
  className?: string;
  style?: React.CSSProperties;
  autoFocus?: boolean;
  heading?: string;
  head?: { title: string; meta?: string };
  /** The search row under the head (card 6.19). */
  search?: SearchRow;
  /** What the menu says instead of items: «Ничего не найдено». */
  empty?: string;
}

/** The search row of a menu. */
interface SearchRow {
  query: string;
  onQuery: (q: string) => void;
  /** ↓ from the field goes to the first item; Enter runs it. */
  onFirst: (run: boolean) => void;
  onEscape: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
}

/**
 * The items of one menu level.
 *
 * @param p - The entries and what they do.
 * @returns The menu.
 */
function MenuList(p: MenuListProps) {
  const [open, setOpen] = useState<number | null>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const own = () => items.current.filter((b): b is HTMLButtonElement => !!b);
  const itemEntries = p.entries.filter((e): e is MenuEntry => e.kind === "item");

  useLayoutEffect(() => {
    if (p.autoFocus) own()[0]?.focus();
  }, [p.autoFocus]);

  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.target === p.search?.inputRef.current) return;
    const list = own();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const entry = itemEntries[at];
    if (ev.key === "Escape" || ev.key === "Tab") { ev.preventDefault(); ev.stopPropagation(); if (ev.key === "Escape") p.cancel?.(); p.close(); return; }
    if (ev.key === "ArrowDown") { ev.preventDefault(); ev.stopPropagation(); setOpen(null); list[(at + 1) % list.length]?.focus(); }
    if (ev.key === "ArrowUp") {
      ev.preventDefault(); ev.stopPropagation(); setOpen(null);
      // Above the first item of a menu with search is its field.
      if (at === 0 && p.search) p.search.inputRef.current?.focus();
      else list[(at - 1 + list.length) % list.length]?.focus();
    }
    if (ev.key === "ArrowRight" && entry?.children && !entry.disabled) {
      ev.preventDefault(); ev.stopPropagation();
      setOpen(p.entries.indexOf(entry));
    }
    if (ev.key === "ArrowLeft" && p.onBack) { ev.preventDefault(); ev.stopPropagation(); p.onBack(); }
  };

  let n = -1;
  return (
    <Menu size="sm" aria-label={p.label} className={p.className} style={p.style} onKeyDown={onKey} onContextMenu={(e) => e.preventDefault()}>
      {p.head && <MenuHeader className="tb-simed-menuhead" title={p.head.title} meta={p.head.meta} />}
      {p.search && (
        <div className="ou-select__search">
          <span className="ou-select__search-ico" style={{ display: "inline-flex" }}><Icon name="search" size={16} /></span>
          <input
            ref={p.search.inputRef}
            type="text"
            className="ou-select__search-input"
            value={p.search.query}
            placeholder="Поиск…"
            autoComplete="off"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-label={`Поиск: ${p.label}`}
            onChange={(e) => p.search?.onQuery(e.target.value)}
            onKeyDown={(e) => {
              const s = p.search;
              if (!s) return;
              if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); e.stopPropagation(); s.onFirst(e.key === "Enter"); }
              else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); s.onEscape(); }
              else if (e.key === "Tab") { e.preventDefault(); e.stopPropagation(); p.close(); }
            }}
          />
        </div>
      )}
      {p.empty && <div className="ou-select__empty" aria-live="polite">{p.empty}</div>}
      {p.heading && <MenuLabel>{p.heading}</MenuLabel>}
      {p.entries.map((e, i) => {
        if (e.kind === "divider") return <MenuDivider key={`d${i}`} />;
        if (e.kind === "label") return <MenuLabel key={`l${i}`}>{e.label}</MenuLabel>;
        if (e.kind === "note") return <div key={`n${i}`} className="tb-simed-menunote"><Text variant="caption" tone="muted">{e.text}</Text></div>;
        n += 1;
        const k = n;
        const checkbox = e.checked !== undefined;
        const button = (
          <MenuItem
            key={`${e.command}-${i}`}
            ref={(el) => { items.current[k] = el; tipRef(e)(el); }}
            role={checkbox ? (e.radio ? "menuitemradio" : "menuitemcheckbox") : "menuitem"}
            aria-checked={checkbox ? e.checked : undefined}
            aria-disabled={e.disabled ? true : undefined}
            aria-haspopup={e.children ? "menu" : undefined}
            aria-expanded={e.children ? open === i : undefined}
            className={e.disabled ? "is-disabled" : undefined}
            danger={e.danger}
            checkSlot={checkbox}
            selected={e.checked === true}
            icon={e.swatch ? <span className="tb-simed-layer__swatch" style={{ background: e.swatch }} /> : e.sample ? <span className={`tb-simed-linesample${e.sample === "dashed" ? " is-dashed" : ""}`} /> : checkbox && !e.iconWithCheck ? undefined : e.icon ? <Icon name={e.icon} /> : undefined}
            hasSubmenu={e.submenu}
            shortcut={e.shortcut ? <span className="ou-menu__item-meta">{e.shortcut}</span> : undefined}
            trailing={e.meta ? <span className="ou-menu__item-meta">{e.meta}</span> : undefined}
            style={open === i ? { background: "var(--ou-bg-hover)" } : undefined}
            onMouseEnter={() => setOpen(e.children && !e.disabled ? i : null)}
            onClick={() => { if (e.children) { if (!e.disabled) setOpen(i); } else p.run(e); }}
          >
            {e.label}
          </MenuItem>
        );
        if (!e.children) return button;
        return (
          <div key={`${e.command}-${i}`} style={{ position: "relative" }}>
            {button}
            {open === i && (
              <Submenu>
                <MenuList
                  label={e.label}
                  entries={e.children}
                  run={p.run}
                  close={p.close}
                  cancel={p.cancel}
                  autoFocus
                  onBack={() => { setOpen(null); items.current[k]?.focus(); }}
                  className="ou-menu__sub"
                  style={{ whiteSpace: "nowrap", position: "relative", inset: "auto", margin: 0 }}
                />
              </Submenu>
            )}
          </div>
        );
      })}
    </Menu>
  );
}

/**
 * The place of a submenu: to the right of its item, or to the left when the window has no room on the right; moved
 * up when it would run past the bottom of the window.
 *
 * @param p - The submenu.
 * @returns The positioned submenu.
 */
function Submenu(p: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: boolean; dy: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = (el.firstElementChild ?? el).getBoundingClientRect();
    const margin = 8;
    const left = r.right > window.innerWidth - margin;
    const dy = Math.min(0, window.innerHeight - margin - r.bottom);
    setPlace({ left, dy });
  }, []);
  const side: React.CSSProperties = place?.left ? { right: "100%", marginRight: 4 } : { left: "100%", marginLeft: 4 };
  return (
    <div ref={ref} style={{ position: "absolute", width: "max-content", top: -6 + (place?.dy ?? 0), zIndex: 1, opacity: place ? 1 : 0, ...side }}>
      {p.children}
    </div>
  );
}

/**
 * Where a menu stands: at its point, or beside its column — right of it, or left of it when the window has no room on
 * the right — and inside the window.
 *
 * @param r - The size of the menu.
 * @param at - The point.
 * @param anchor - The column, if the menu opens beside one.
 * @param win - The size of the window.
 * @returns The top-left corner, and the width the menu is narrowed to when it is.
 */
export function menuPlace(
  r: { width: number; height: number },
  at: { x: number; y: number },
  anchor: { left: number; right: number; y: number } | undefined,
  win: { w: number; h: number },
): { x: number; y: number; maxW?: number } {
  const margin = 8;
  let x = at.x;
  let y = at.y;
  let width = r.width;
  let maxW: number | undefined;
  if (anchor) {
    const gap = 8;
    const room = win.w - margin - (anchor.right + gap);
    if (r.width <= room) x = anchor.right + gap;
    else if (room >= MENU_MIN_W) { x = anchor.right + gap; maxW = room; width = room; }
    else x = anchor.left - gap - r.width;
    y = anchor.y;
  }
  return {
    x: Math.max(margin, Math.min(x, win.w - width - margin)),
    y: Math.max(margin, Math.min(y, win.h - r.height - margin)),
    ...(maxW !== undefined ? { maxW } : {}),
  };
}

/** The narrowest a menu beside a column gets before it goes to the other side of the column, px. */
const MENU_MIN_W = 320;

/** A menu at a point. */
export function PopupMenu(p: PopupMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number; maxW?: number }>(p.at);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const back = useRef<Element | null>(typeof document === "undefined" ? null : document.activeElement);
  const anchor = p.anchor;

  useLayoutEffect(() => {
    const m = ref.current?.firstElementChild as HTMLElement | null;
    if (!m) return;
    setPos(menuPlace(m.getBoundingClientRect(), p.at, anchor, { w: window.innerWidth, h: window.innerHeight }));
  }, [p.at, anchor?.left, anchor?.right, anchor?.y]);

  useLayoutEffect(() => {
    if (p.search) input.current?.focus();
  }, [p.search]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) p.onClose(); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [p]);

  const close = () => {
    p.onClose();
    (back.current as HTMLElement | null)?.focus?.();
  };
  const run = (e: MenuEntry) => {
    if (e.disabled || e.submenu) return;
    // The command first: it may read what the menu was opened at, which closing forgets.
    p.onCommand(e.command, e.arg);
    if (!e.keepOpen) close();
  };

  // A letter typed while an item has the focus goes on in the search field.
  const toField = (e: React.KeyboardEvent) => {
    if (!p.search || e.target === input.current || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.length === 1 || e.key === "Backspace") input.current?.focus();
  };
  const shown = p.search ? narrowEntries(p.entries, query) : p.entries;
  const empty = shown.every((e) => e.kind !== "item");
  const enabled = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>("[role^=menuitem]:not([aria-disabled=true])") ?? [])];
  const search: SearchRow | undefined = p.search ? {
    query,
    onQuery: setQuery,
    inputRef: input,
    onEscape: () => { p.onCancel?.(); close(); },
    onFirst: (go) => {
      const first = enabled()[0];
      if (!first) return;
      if (go) first.click(); else first.focus();
    },
  } : undefined;
  return createPortal(
    <div ref={ref} className={p.className} style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 51 }} onKeyDownCapture={toField}>
      <MenuList
        label={p.label}
        entries={p.search && empty ? [] : shown}
        run={run}
        close={close}
        cancel={p.onCancel}
        autoFocus={!p.search}
        heading={p.heading}
        head={p.head}
        search={search}
        empty={p.search && empty ? "Ничего не найдено" : undefined}
        style={{
          whiteSpace: "nowrap",
          ...(p.search ? { maxHeight: "min(480px, calc(100vh - 16px))", overflow: "auto" } : {}),
          // A menu beside a column carries long rows («Ветка 1: если …» with its target, card 6.21): wider than a menu.
          ...(p.anchor ? { maxWidth: pos.maxW ?? "min(640px, calc(100vw - 16px))" } : {}),
        }}
      />
    </div>,
    document.body,
  );
}
