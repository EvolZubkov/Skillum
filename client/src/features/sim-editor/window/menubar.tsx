/**
 * @module features/sim-editor/window/menubar
 * @description The menu bar of the editor window (cards 3.6–3.9, 3.12, 3.17), as in a desktop program:
 * a click opens a menu, the pointer moving to another title switches menus while one is open, ← and →
 * go between menus, ↑ and ↓ between items, a letter runs the item whose access key it is, Esc closes.
 * Alt and a letter opens a menu (the window's key handler calls {@link MenubarHandle.openByLetter}). A
 * disabled item stays focusable and shows why in its tip, as in the wireframe.
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Button, Menu, MenuDivider, MenuItem } from "@skillum/ui-kit";
import { Icon } from "./icons";
import { entryByAccessKey, letterOf, menuByLetter, tipRef, type EditorMenu, type MenuCommand, type MenuEntry } from "./menus";

/** What the window can ask of the menu bar. */
export interface MenubarHandle {
  /** Opens the menu whose title starts with the letter of the key; `true` if one opened. */
  openByLetter: (code: string) => boolean;
  /** Whether a menu is open. */
  isOpen: () => boolean;
}

/** Props of {@link Menubar}. */
export interface MenubarProps {
  menus: EditorMenu[];
  onCommand: (command: MenuCommand) => void;
}

/**
 * The label of an item with its access key underlined.
 *
 * @param e - The entry.
 * @returns The label.
 */
function labelOf(e: MenuEntry) {
  if (e.accessIndex === undefined) return e.label;
  const i = e.accessIndex;
  return <>{e.label.slice(0, i)}<u>{e.label[i]}</u>{e.label.slice(i + 1)}</>;
}

/** The menu bar. */
export const Menubar = forwardRef<MenubarHandle, MenubarProps>(function Menubar({ menus, onCommand }, ref) {
  const [open, setOpen] = useState<number | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const barRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const titleRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const close = useCallback((refocus = false) => {
    const was = open;
    setOpen(null);
    if (refocus && was !== null) titleRefs.current[was]?.focus();
  }, [open]);

  useImperativeHandle(ref, () => ({
    openByLetter: (code) => {
      const letter = letterOf(code);
      const i = letter ? menuByLetter(menus, letter) : -1;
      if (i < 0) return false;
      setOpen(i);
      return true;
    },
    isOpen: () => open !== null,
  }), [menus, open]);

  useLayoutEffect(() => {
    if (open === null) return;
    const r = titleRefs.current[open]?.getBoundingClientRect();
    if (r) setPos({ left: r.left, top: r.bottom });
    // Focus the first item, as a desktop menu does.
    requestAnimationFrame(() => menuRef.current?.querySelector<HTMLButtonElement>(".ou-menu__item")?.focus());
  }, [open]);

  useEffect(() => {
    if (open === null) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || barRef.current?.contains(t)) return;
      setOpen(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const run = (e: MenuEntry) => {
    if (e.disabled || e.submenu) return;
    setOpen(null);
    onCommand(e.command);
  };

  const onMenuKey = (ev: React.KeyboardEvent) => {
    if (open === null) return;
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>(".ou-menu__item") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const stop = () => { ev.preventDefault(); ev.stopPropagation(); };
    switch (ev.key) {
      case "Escape": stop(); close(true); return;
      case "ArrowDown": stop(); items[(at + 1) % items.length]?.focus(); return;
      case "ArrowUp": stop(); items[(at - 1 + items.length) % items.length]?.focus(); return;
      case "ArrowRight": stop(); setOpen((open + 1) % menus.length); return;
      case "ArrowLeft": stop(); setOpen((open - 1 + menus.length) % menus.length); return;
      case "Tab": stop(); close(true); return;
      default: {
        if (ev.ctrlKey || ev.metaKey) return;
        const letter = letterOf(ev.nativeEvent.code) ?? ev.key;
        const hit = entryByAccessKey(menus[open], letter);
        if (hit) { stop(); run(hit); }
      }
    }
  };

  const menu = open === null ? null : menus[open];
  return (
    <>
      <nav ref={barRef} className="tb-simed-menubar" aria-label="Меню редактора">
        {menus.map((m, i) => (
          <Button
            key={m.title}
            ref={(el: HTMLButtonElement | null) => { titleRefs.current[i] = el; }}
            variant={open === i ? "secondary" : "ghost"}
            size="s"
            aria-haspopup="menu"
            aria-expanded={open === i}
            onClick={() => setOpen(open === i ? null : i)}
            onMouseEnter={() => { if (open !== null && open !== i) setOpen(i); }}
          >
            {m.title}
          </Button>
        ))}
      </nav>
      {menu && (
        <Menu
          ref={menuRef}
          size="sm"
          aria-label={menu.title}
          className="tb-simed-menubar__menu"
          style={{ left: pos.left, top: pos.top }}
          onKeyDown={onMenuKey}
        >
          {menu.entries.map((e, i) => (e.kind === "divider" ? <MenuDivider key={`d${i}`} /> : (
            <MenuItem
              key={`${e.command}-${i}`}
              role={e.checked !== undefined ? "menuitemcheckbox" : "menuitem"}
              aria-checked={e.checked !== undefined ? e.checked : undefined}
              aria-disabled={e.disabled ? true : undefined}
              className={e.disabled ? "is-disabled" : undefined}
              ref={tipRef(e)}
              icon={e.checked === undefined && e.icon ? <Icon name={e.icon} /> : undefined}
              checkSlot={e.checked !== undefined}
              selected={e.checked === true}
              hasSubmenu={e.submenu}
              shortcut={e.shortcut ? <span className="ou-menu__item-meta">{e.shortcut}</span> : undefined}
              onClick={() => run(e)}
            >
              {labelOf(e)}
            </MenuItem>
          )))}
        </Menu>
      )}
    </>
  );
});
