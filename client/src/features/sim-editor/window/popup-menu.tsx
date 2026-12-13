/**
 * @module features/sim-editor/window/popup-menu
 * @description A menu opened at a point or under a button: «+» and «…» of a tree row, the right click,
 * Shift+F10 (cards 3.3, 3.4). The same entries as the menu bar ({@link MenuEntry}); ↑ and ↓ walk the
 * items, Enter runs one, Esc and a click outside close the menu and give the focus back.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Menu, MenuDivider, MenuItem } from "@skillum/ui-kit";
import { Icon } from "./icons";
import { tipRef, type MenuCommand, type MenuDividerEntry, type MenuEntry } from "./menus";

/** Props of {@link PopupMenu}. */
export interface PopupMenuProps {
  /** The accessible name: «Действия со сценой». */
  label: string;
  entries: (MenuEntry | MenuDividerEntry)[];
  /** Where the menu opens: a point in the viewport. */
  at: { x: number; y: number };
  onCommand: (command: MenuCommand) => void;
  onClose: () => void;
}

/** A menu at a point. */
export function PopupMenu(p: PopupMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(p.at);
  const back = useRef<Element | null>(typeof document === "undefined" ? null : document.activeElement);

  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const r = m.getBoundingClientRect();
    const margin = 8;
    setPos({
      x: Math.max(margin, Math.min(p.at.x, window.innerWidth - r.width - margin)),
      y: Math.max(margin, Math.min(p.at.y, window.innerHeight - r.height - margin)),
    });
    m.querySelector<HTMLButtonElement>(".ou-menu__item")?.focus();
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
    close();
    p.onCommand(e.command);
  };
  const onKey = (ev: React.KeyboardEvent) => {
    const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>(".ou-menu__item") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (ev.key === "Escape" || ev.key === "Tab") { ev.preventDefault(); ev.stopPropagation(); close(); return; }
    if (ev.key === "ArrowDown") { ev.preventDefault(); ev.stopPropagation(); items[(at + 1) % items.length]?.focus(); }
    if (ev.key === "ArrowUp") { ev.preventDefault(); ev.stopPropagation(); items[(at - 1 + items.length) % items.length]?.focus(); }
  };

  return createPortal(
    <Menu
      ref={ref}
      size="sm"
      aria-label={p.label}
      style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 50, whiteSpace: "nowrap" }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      {p.entries.map((e, i) => (e.kind === "divider" ? <MenuDivider key={`d${i}`} /> : (
        <MenuItem
          key={`${e.command}-${i}`}
          aria-disabled={e.disabled ? true : undefined}
          className={e.disabled ? "is-disabled" : undefined}
          ref={tipRef(e)}
          danger={e.danger}
          icon={e.icon ? <Icon name={e.icon} /> : undefined}
          hasSubmenu={e.submenu}
          shortcut={e.shortcut ? <span className="ou-menu__item-meta">{e.shortcut}</span> : undefined}
          onClick={() => run(e)}
        >
          {e.label}
        </MenuItem>
      )))}
    </Menu>,
    document.body,
  );
}
