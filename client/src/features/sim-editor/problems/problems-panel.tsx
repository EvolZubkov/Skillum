/**
 * @module features/sim-editor/problems/problems-panel
 * @description The list of the problems panel (cards 13.1 and 13.2): a narrow column with the level
 * icon, what is wrong, and where — a link «→» that leads to the object and selects it in the tree.
 * Without problems — «Проблем не найдено».
 */
import { DataGrid, EmptyState, type DataGridColumn } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import type { IssueWhere, ValidationIssue } from "@shared/sim/validate";
import { Icon } from "../window/icons";
import { whereLabel } from "./where";

/** Props of {@link ProblemsList}. */
export interface ProblemsListProps {
  scenario: Scenario;
  /** The problems in the panel's order. */
  issues: readonly ValidationIssue[];
  /** The problem gone to last, highlighted. */
  current: number | null;
  onGo: (where: IssueWhere, index: number) => void;
}

/** A row of the list. */
interface Row {
  issue: ValidationIssue;
  index: number;
}

/**
 * The level of a problem: an icon, as in the status bar.
 *
 * @param p - The level.
 * @returns The icon.
 */
function Level({ level }: { level: ValidationIssue["level"] }) {
  const error = level === "error";
  const label = error ? "Ошибка" : "Предупреждение";
  return (
    <span role="img" aria-label={label} title={label} style={{ display: "inline-flex", color: error ? "var(--ou-error-default)" : "var(--ou-warning-default)" }}>
      <Icon name={error ? "circle-x" : "triangle-alert"} size={16} />
    </span>
  );
}

/**
 * The list of the problems panel.
 *
 * @param p - The scenario, the problems and the way to a place.
 * @returns The list.
 */
export function ProblemsList(p: ProblemsListProps) {
  if (!p.issues.length) {
    return (
      <EmptyState
        layout="inline"
        tone="success"
        title="Проблем не найдено"
        description="Сценарий проходит все проверки; опубликовать его можно"
      />
    );
  }
  const columns: DataGridColumn<Row>[] = [
    { key: "level", header: "", width: "36px", render: (r) => <Level level={r.issue.level} /> },
    // A long message wraps in its cell (card 18.11): the grid keeps one line per cell, and a row wider than the panel
    // would push «Где» past its edge behind a horizontal scrollbar. The place stays on one line.
    { key: "message", header: "Что не так", render: (r) => <span className="ou-grid__cell-wrap">{r.issue.message}</span> },
    {
      key: "where",
      header: "Где",
      render: (r) => (
        <a
          className="tb-simed-goto"
          href="#"
          onClick={(e) => { e.preventDefault(); p.onGo(r.issue.where, r.index); }}
        >
          {whereLabel(p.scenario, r.issue.where)}
          <Icon name="arrow-right" size={14} />
        </a>
      ),
    },
  ];
  return (
    <DataGrid<Row>
      columns={columns}
      rows={p.issues.map((issue, index) => ({ issue, index }))}
      rowKey={(r) => String(r.index)}
      rowProps={(r) => (r.index === p.current ? { className: "is-selected" } : {})}
    />
  );
}
