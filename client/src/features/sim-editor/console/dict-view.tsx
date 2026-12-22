/**
 * @module features/sim-editor/console/dict-view
 * @description The view «Словарь» of a console (stage К2, task 7; card 17.7): the console read by commands rather than
 * by modes. Over the table — the search (Ctrl+F) and the counter «команд N · режимов M». A row: the syntax of the
 * command, its description and «Где действует и что делает» — one line per scope with the mode and what the command
 * does there; a command that acts nowhere carries the warning of the checks. A click opens the command's properties,
 * the cross at the end of the row deletes it (the window asks first when arrows or commands on the spot go with it).
 */
import { DataGrid, IconButton, Input, Tag, Text, type DataGridColumn } from "@skillum/ui-kit";
import { useEffect, useRef, useState } from "react";
import type { ConsoleDef, Scenario } from "@shared/sim/contract";
import { Icon } from "../window/icons";
import { dictCounter, dictTable, NOWHERE, type DictTableRow } from "./dict-model";
import { inTestRun } from "../keymap";

/** Props of {@link DictView}. */
export interface DictViewProps {
  scenario: Scenario;
  console: ConsoleDef;
  /** The selected address, if a command of this console is selected. */
  selected?: string;
  /** A row clicked: the command's properties. */
  onOpen: (path: string) => void;
  /** The cross of a row: «Удалить команду». */
  onDelete: (path: string) => void;
}

/**
 * The view «Словарь».
 *
 * @param p - The console, the selected command and what a row does.
 * @returns The view.
 */
export function DictView(p: DictViewProps) {
  const { scenario: s, console: c } = p;
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  // Ctrl+F goes into the search, not into the search of the browser (card 17.7).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Under a test run the keys are the player's (stage К2, task 12).
      if (inTestRun()) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyF") {
        e.preventDefault();
        e.stopPropagation();
        search.current?.focus();
        search.current?.select();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const rows = dictTable(s, c, query);
  const columns: DataGridColumn<DictTableRow>[] = [
    {
      key: "syntax",
      header: "Команда",
      render: (r) => (
        <span className="tb-simed-dict__syntax">
          <Icon name={r.pattern ? "regex" : "terminal"} size={14} />
          <span className="tb-simed-mono">{r.syntax}</span>
        </span>
      ),
    },
    { key: "summary", header: "Описание", render: (r) => <Text variant="body-s">{r.summary}</Text> },
    {
      key: "scopes",
      header: "Где действует и что делает",
      render: (r) => (
        <div className="ou-stack ou-stack--gap-1">
          {r.scopes.map((x) => (
            <div key={x.key} className="tb-simed-dict__scope">
              <Tag size="s">{x.title}</Tag>
              <Text variant="caption" tone="muted">{x.does}</Text>
            </div>
          ))}
          {!r.scopes.length && r.via && <Text variant="caption" tone="muted">{`там же, где «${r.via}»`}</Text>}
          {!r.scopes.length && !r.via && (
            <span className="tb-simed-dict__nowhere">
              <Icon name="triangle-alert" size={14} />
              <Text variant="caption">{NOWHERE}</Text>
            </span>
          )}
        </div>
      ),
    },
    {
      key: "delete",
      header: "",
      width: 40,
      align: "center",
      render: (r) => (
        <IconButton
          variant="ghost"
          size="xs"
          aria-label={`Удалить команду ${r.syntax.split(" <")[0]}`}
          title="Удалить команду"
          icon={<Icon name="x" size={16} />}
          onClick={() => p.onDelete(r.path)}
        />
      ),
    },
  ];
  return (
    <div className="tb-simed-dict" role="region" aria-label="Словарь консоли">
      <div className="tb-simed-dict__bar">
        <Input
          ref={search}
          size="s"
          aria-label="Найти команду"
          placeholder="Найти команду"
          prefix={<Icon name="search" size={14} />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape" && query) { e.stopPropagation(); setQuery(""); } }}
        />
        <Text variant="caption" tone="muted">{dictCounter(s, c)}</Text>
      </div>
      <DataGrid
        columns={columns}
        rows={rows}
        rowKey={(r) => r.path}
        fill
        onRowClick={(r) => p.onOpen(r.path)}
        rowProps={(r) => (r.path === p.selected ? { className: "is-selected", "aria-selected": true } : {})}
        emptyMessage={(c.commands ?? []).length ? "Ничего не найдено" : "Словарь пуст: любая строка — «команда не найдена»"}
      />
    </div>
  );
}
