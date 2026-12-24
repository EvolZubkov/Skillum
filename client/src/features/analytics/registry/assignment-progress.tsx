/**
 * @module features/analytics/registry/assignment-progress
 * @description PRD-56 FR-09, FR-23: the card «Контроль прохождения по группам» above the passages of a
 * test — how many of the assigned people have not started, have not finished and have finished it.
 *
 * The registry below lists passages and therefore knows nothing about those who never came. The card
 * counts people instead, so its numbers differ from the registry by design; the notes under the
 * table say why each time they do. A row opens the people behind it.
 */
import { useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import {
  Button, Card, CardBody, CardHeader, DataGrid, ProgressBar, Stack, Text, type SortDir,
} from "@skillum/ui-kit";
import { NO_GROUP_ID } from "@shared/analytics/no-group";

import { LoadingState } from "@/components/loading-state";
import { pluralize } from "@/lib/i18n";

import { percent } from "../format";
import { AssignmentPeopleDialog } from "./assignment-people-dialog";
import { filterToSearch, type RegistryFilter } from "./filter-state";

/** One row, as `GET /api/analytics/tests/:testId/assignment-progress` gives it. */
export interface AssignmentRow {
  /** Group id, `none` for «Без группы», `total` for «Итого». */
  id: string;
  name: string;
  assigned: number;
  notStarted: number;
  inProgress: number;
  completed: number;
  /** Percent of the finished; `null` when nobody is assigned. */
  progress: number | null;
}

/** Page conditions that do not act on the table, in the words of the filter window. */
const IGNORED_LABEL = {
  period: "Период",
  outcomes: "Исход",
  sources: "Источник",
  attempts: "Попытки",
  formIds: "Вариант",
  snapshotIds: "Версия",
  wrongQuestionIds: "Ошибка в вопросе",
} as const;

/** Answer of the route. */
interface AssignmentTable {
  assigned: boolean;
  total: AssignmentRow;
  rows: AssignmentRow[];
  inSeveralGroups: number;
  withoutAssignment: number;
  ignored: Array<keyof typeof IGNORED_LABEL>;
}

/** How many groups are shown until the reader asks for all: the registry must stay within reach. */
const FIRST_GROUPS = 10;

/** Columns of counts: key and heading. */
const COUNTS = [
  ["assigned", "Назначено"],
  ["notStarted", "Не начали"],
  ["inProgress", "Начали, не завершили"],
  ["completed", "Завершили"],
] as const;

type SortKey = "name" | "progress" | (typeof COUNTS)[number][0];

/** Order of two groups; a group without progress goes last in either direction. */
function compare(a: AssignmentRow, b: AssignmentRow, key: SortKey, dir: SortDir): number {
  const sign = dir === "asc" ? 1 : -1;
  if (key === "name") return sign * a.name.localeCompare(b.name, "ru");
  const left = a[key];
  const right = b[key];
  if (left === null || right === null) return Number(left === null) - Number(right === null);
  return sign * (left - right) || a.name.localeCompare(b.name, "ru");
}

/** «Исход», «Период» и «Попытки». */
function listed(labels: readonly string[]): string {
  const quoted = labels.map(label => `«${label}»`);
  return quoted.length < 2 ? quoted.join("") : `${quoted.slice(0, -1).join(", ")} и ${quoted.at(-1)}`;
}

/** Why the numbers of the table differ from each other and from the registry below. */
function notesOf({ inSeveralGroups: several, withoutAssignment: without, ignored }: AssignmentTable): string[] {
  const people = (count: number) => `${count} ${pluralize(count, "человек", "человека", "человек")}`;
  return [
    ...(several > 0
      ? [`${people(several)} ${pluralize(several, "состоит", "состоят", "состоят")} в нескольких группах, в «Итого» ${several === 1 ? "он" : "каждый"} посчитан один раз`]
      : []),
    ...(without > 0
      ? [`Ещё ${people(without)} ${pluralize(without, "проходил", "проходили", "проходили")} тест без назначения, в таблицу ${without === 1 ? "он не входит" : "они не входят"}`]
      : []),
    ...(ignored.length > 0
      ? [`${ignored.length === 1 ? "Условие" : "Условия"} ${listed(ignored.map(key => IGNORED_LABEL[key]))} на эту таблицу не ${ignored.length === 1 ? "действует" : "действуют"}`]
      : []),
  ];
}

/** Properties of the card. */
export interface AssignmentProgressCardProps {
  testId: string;
  /** Filter of the page; the server names the conditions it cannot apply to people. */
  filter: RegistryFilter;
}

/**
 * «Контроль прохождения по группам».
 *
 * @param props the test and the filter of the page
 * @returns the card with the table, its notes and the window of people
 */
export function AssignmentProgressCard({ testId, filter }: AssignmentProgressCardProps) {
  const search = filterToSearch(filter);
  const { data, isError, refetch } = useQuery<AssignmentTable>({
    queryKey: [`/api/analytics/tests/${testId}/assignment-progress${search}`],
    // A changed condition keeps the previous rows until the answer: the registry below must not jump.
    placeholderData: keepPreviousData,
  });
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [showAll, setShowAll] = useState(false);
  const [opened, setOpened] = useState<AssignmentRow | null>(null);

  const groups = useMemo(
    () => (data?.rows ?? []).filter(row => row.id !== NO_GROUP_ID).sort((a, b) => compare(a, b, sortKey, sortDir)),
    [data, sortKey, sortDir],
  );

  const title = "Контроль прохождения по группам";
  if (isError || !data) {
    return (
      <Card>
        <CardHeader title={title} />
        <CardBody>
          {isError ? (
            <Stack direction="row" gap={4} align="center">
              <Text tone="error">Не удалось загрузить назначения</Text>
              <Button variant="secondary" size="s" onClick={() => void refetch()}>Повторить</Button>
            </Stack>
          ) : <LoadingState message="Загружаем назначения…" />}
        </CardBody>
      </Card>
    );
  }
  if (!data.assigned) {
    return (
      <Card>
        <CardHeader title={title} />
        <CardBody><Text as="p" variant="body-s" tone="muted">Этот тест никому не назначен в Skill'Ум</Text></CardBody>
      </Card>
    );
  }

  const cut = groups.length > FIRST_GROUPS && !showAll;
  const rows = [
    ...(data.rows.length > 1 ? [data.total] : []),
    ...(cut ? groups.slice(0, FIRST_GROUPS) : groups),
    ...(cut ? [] : data.rows.filter(row => row.id === NO_GROUP_ID)),
  ];
  const notes = notesOf(data);
  /** Nobody is behind an empty row, so there is nothing to open. */
  const open = (row: AssignmentRow) => { if (row.assigned > 0) setOpened(row); };

  return (
    <Card>
      <CardHeader title={title} subtitle="Считаются люди, которым тест назначен в Skill'Ум, а не прохождения" />
      <CardBody>
        <Stack gap={4}>
          <DataGrid
            className="tb-assignment"
            rows={rows}
            rowKey={row => row.id}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={(key, dir) => { setSortKey(key as SortKey); setSortDir(dir); }}
            onRowClick={open}
            rowProps={row => ({
              className: row.id === data.total.id ? "is-total" : undefined,
              tabIndex: row.assigned > 0 ? 0 : undefined,
              onKeyDown: event => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                open(row);
              },
            })}
            emptyMessage="Под эти условия не подошёл никто из назначенных"
            columns={[
              {
                key: "name",
                header: "Группа",
                width: "26%",
                sortable: true,
                render: (row: AssignmentRow) => <span className="ou-grid__cell-strong">{row.name}</span>,
              },
              ...COUNTS.map(([key, header]) => ({
                key,
                header,
                align: "center" as const,
                numeric: true,
                sortable: true,
                render: (row: AssignmentRow) => row[key],
              })),
              {
                key: "progress",
                header: "Прогресс",
                width: "24%",
                sortable: true,
                render: (row: AssignmentRow) => (
                  <div className="tb-assignment__progress">
                    <Text variant="body-s">{percent(row.progress, { precise: true })}</Text>
                    {row.progress !== null && <ProgressBar value={row.progress} size="s" hideHeader aria-label="Прогресс" />}
                  </div>
                ),
              },
            ]}
          />
          {cut && (
            <Stack direction="row" gap={4} align="center">
              <Button variant="secondary" size="s" onClick={() => setShowAll(true)}>Показать все группы</Button>
              <Text variant="body-s" tone="muted">{`показано ${FIRST_GROUPS} из ${groups.length}`}</Text>
            </Stack>
          )}
          {notes.length > 0 && (
            <Stack gap={2}>
              {notes.map(note => (
                <Stack key={note} direction="row" gap={2} align="center" className="tb-assignment__note">
                  <Info size={14} aria-hidden />
                  <Text variant="body-s" tone="muted">{note}</Text>
                </Stack>
              ))}
            </Stack>
          )}
        </Stack>
      </CardBody>
      {opened && (
        <AssignmentPeopleDialog testId={testId} row={opened} search={search} onClose={() => setOpened(null)} />
      )}
    </Card>
  );
}
