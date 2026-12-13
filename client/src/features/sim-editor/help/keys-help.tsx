/**
 * @module features/sim-editor/help/keys-help
 * @description The «Сочетания клавиш» window (card 3.18): every combination of the editor window,
 * built from the one key map, in three columns as the wireframe lays them out; the search narrows the
 * groups to the rows whose action or keys match, «Ничего не найдено» without matches. The focus starts
 * in the search; Esc closes.
 */
import { Fragment, useEffect, useRef, useState } from "react";
import { Button, EmptyState, Input, ModalDialog, Text } from "@skillum/ui-kit";
import { KEY_GROUPS, type KeyGroup } from "../keymap";

/** Which groups stand in which column, by title (wireframe state `keys-help`). */
const COLUMNS: readonly (readonly string[])[] = [["Файл", "Вид", "Сценарий"], ["Правка", "Справка"], ["Холст и дерево"]];

/**
 * The groups narrowed by a search: rows whose action or keys contain the text, case ignored.
 *
 * @param groups - The groups.
 * @param query - The text.
 * @returns The groups with matching rows; groups without them are dropped.
 */
export function filterKeyGroups(groups: readonly KeyGroup[], query: string): KeyGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return groups.slice();
  return groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => r.title.toLowerCase().includes(q) || r.keys.toLowerCase().includes(q)) }))
    .filter((g) => g.rows.length > 0);
}

/**
 * Keys as DS key caps: «Ctrl+Shift+S» → Ctrl + Shift + S; alternatives are joined with «или».
 *
 * @param p - The keys as shown.
 * @returns The caps.
 */
function Caps({ keys }: { keys: string }) {
  return (
    <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
      {keys.split(" или ").map((alt, i) => (
        <Fragment key={alt}>
          {i > 0 && <Text variant="body-s" tone="muted"> или </Text>}
          {alt.split("+").map((k, j) => (
            <Fragment key={`${k}-${j}`}>
              {j > 0 && <Text>+</Text>}
              <span className="ou-kbd">{k}</span>
            </Fragment>
          ))}
        </Fragment>
      ))}
    </span>
  );
}

/**
 * One group: a heading and compact rows «action … keys».
 *
 * @param p - The group.
 * @returns The group.
 */
function KeyTable({ group }: { group: KeyGroup }) {
  return (
    <div className="ou-stack ou-stack--gap-1">
      <h3 className="ou-text ou-text--heading-s">{group.title}</h3>
      {group.rows.map((r) => (
        <div key={r.title} className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          <Text variant="body-s">{r.title}</Text>
          <span className="ou-grow" />
          <Caps keys={r.keys} />
        </div>
      ))}
    </div>
  );
}

/** Props of {@link KeysHelp}. */
export interface KeysHelpProps {
  open: boolean;
  onClose: () => void;
}

/**
 * The «Сочетания клавиш» window.
 *
 * @param p - Open and closing.
 * @returns The window.
 */
export function KeysHelp({ open, onClose }: KeysHelpProps) {
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setQuery("");
    const t = setTimeout(() => search.current?.focus(), 0);
    return () => clearTimeout(t);
  }, [open]);
  const groups = filterKeyGroups(KEY_GROUPS, query);
  const byTitle = new Map(groups.map((g) => [g.title, g]));
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      size="xl"
      title="Сочетания клавиш"
      description="Работают, когда фокус на холсте, в дереве или на карте; в поле ввода работает само поле, кроме Ctrl+S, Ctrl+B и Ctrl+Alt+B"
      footer={<Button variant="primary" onClick={onClose}>Закрыть</Button>}
    >
      <div className="ou-stack ou-stack--gap-4">
        <Input
          ref={search}
          size="m"
          aria-label="Найти сочетание"
          placeholder="Найти действие или клавишу"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {groups.length ? (
          <div className="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-6" style={{ alignItems: "start" }}>
            {COLUMNS.map((titles) => (
              <div key={titles.join()} className="ou-stack ou-stack--gap-4">
                {titles.map((t) => byTitle.get(t)).filter((g): g is KeyGroup => !!g).map((g) => <KeyTable key={g.title} group={g} />)}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState layout="inline" title="Ничего не найдено" />
        )}
        <Text variant="body-s" tone="muted">
          Сочетания браузера и системы — Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+Tab, F5, F11, F12, Alt+F4 и другие — редактор не перехватывает и сочетанием участника не принимает.
        </Text>
      </div>
    </ModalDialog>
  );
}
