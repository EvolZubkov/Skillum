/**
 * @module features/sim-editor/window/popup-menu
 * @description A menu opened at a point or under a button: «+» and «…» of a tree row, the right click,
 * Shift+F10 (cards 3.3, 3.4, 4.10, 4.12–4.15). The same entries as the menu bar ({@link MenuEntry}): check box
 * items, and submenus that open beside their item on hover, on click and on →, as the submenus of the accepted
 * wireframe do. ↑ and ↓ walk the items, Enter runs one, ← closes a submenu, Esc and a click outside close the menu and
 * give the focus back.
 *
 * A menu with `typeahead` narrows its items as the author types the start of a title — the scenes of «Выход на
 * сцену…» (card 6.19); Backspace takes a letter back. A group caption without items left goes too.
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
  /** Typing narrows the items to those whose title, or a word of it, starts with the typed text (card 6.19). */
  typeahead?: boolean;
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
    const list = own();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const entry = itemEntries[at];
    if (ev.key === "Escape" || ev.key === "Tab") { ev.preventDefault(); ev.stopPropagation(); if (ev.key === "Escape") p.cancel?.(); p.close(); return; }
    if (ev.key === "ArrowDown") { ev.preventDefault(); ev.stopPropagation(); setOpen(null); list[(at + 1) % list.length]?.focus(); }
    if (ev.key === "ArrowUp") { ev.preventDefault(); ev.stopPropagation(); setOpen(null); list[(at - 1 + list.length) % list.length]?.focus(); }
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

/** A menu at a point. */
export function PopupMenu(p: PopupMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(p.at);
  const [query, setQuery] = useState("");
  const back = useRef<Element | null>(typeof document === "undefined" ? null : document.activeElement);

  useLayoutEffect(() => {
    const m = ref.current?.firstElementChild as HTMLElement | null;
    if (!m) return;
    const r = m.getBoundingClientRect();
    const margin = 8;
    setPos({
      x: Math.max(margin, Math.min(p.at.x, window.innerWidth - r.width - margin)),
      y: Math.max(margin, Math.min(p.at.y, window.innerHeight - r.height - margin)),
    });
  }, [p.at]);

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

  const onType = (e: React.KeyboardEvent) => {
    if (!p.typeahead || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); setQuery((q) => q.slice(0, -1)); return; }
    if (e.key.length === 1 && (e.key !== " " || query)) { e.preventDefault(); e.stopPropagation(); setQuery((q) => q + e.key); }
  };
  const shown = p.typeahead ? narrowEntries(p.entries, query) : p.entries;
  const empty = shown.every((e) => e.kind !== "item");
  return createPortal(
    <div ref={ref} className={p.className} style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 51 }} onKeyDownCapture={onType}>
      <MenuList
        key={query}
        label={p.label}
        entries={empty ? [{ kind: "item", command: "escape", label: "Ничего не найдено", disabled: true }] : shown}
        run={run}
        close={close}
        cancel={p.onCancel}
        autoFocus
        heading={query ? `Поиск: ${query}` : p.heading}
        head={p.head}
        style={{ whiteSpace: "nowrap", ...(p.typeahead ? { maxHeight: "min(480px, calc(100vh - 16px))", overflow: "auto" } : {}) }}
      />
    </div>,
    document.body,
  );
}
