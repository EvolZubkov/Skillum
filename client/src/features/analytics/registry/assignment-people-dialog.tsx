/**
 * @module features/analytics/registry/assignment-people-dialog
 * @description PRD-56 FR-09, FR-23: people of one row of «Контроль прохождения по группам» by status.
 *
 * The table says «21 не начали», and those twenty-one are nowhere in the registry: they have no
 * passage. The window names them. It opens on the first status that has people, starting from those
 * who have not started — they are whom the reader came for.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, DataGrid, ModalDialog, SegmentedControl, Stack, Text, type SortDir } from "@skillum/ui-kit";

import { LoadingState } from "@/components/loading-state";

import { percent } from "../format";
import type { AssignmentRow } from "./assignment-progress";

/** What an assigned person has done with the test. */
type AssignmentStatus = "notStarted" | "inProgress" | "completed";

/** One person, as the route gives them. */
interface AssignmentPerson {
  userId: string;
  name: string;
  status: AssignmentStatus;
  /** Assigned, started or finished — by the status. */
  date: string | null;
  dueDate: string | null;
}

/** Statuses in the order of the table: label and what the date column means. */
const STATUSES = [
  { value: "notStarted", label: "Не начали", date: "Дата назначения" },
  { value: "inProgress", label: "Начали, не завершили", date: "Начало попытки" },
  { value: "completed", label: "Завершили", date: "Завершение попытки" },
] as const;

type SortKey = "name" | "date" | "dueDate";

/** A day as the reader writes it; unknown — a dash. */
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ru-RU") : "—");

/** An attempt is dated to the minute, as in the registry below. */
const moment = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
  : "—");

/** Order of two people; an unknown date goes last in either direction. */
function compare(a: AssignmentPerson, b: AssignmentPerson, key: SortKey, dir: SortDir): number {
  const sign = dir === "asc" ? 1 : -1;
  const left = a[key];
  const right = b[key];
  if (left === null || right === null) return Number(left === null) - Number(right === null);
  return sign * left.localeCompare(right, "ru") || a.name.localeCompare(b.name, "ru");
}

/** Properties of the window. */
export interface AssignmentPeopleDialogProps {
  testId: string;
  /** The row the reader has opened. */
  row: AssignmentRow;
  /** Filter of the page as a query string: the list obeys the same conditions as the table. */
  search: string;
  onClose: () => void;
}

/**
 * People of a row.
 *
 * @param props the test, the row, the filter and the closing
 * @returns the window with the switch of statuses and the list
 */
export function AssignmentPeopleDialog({ testId, row, search, onClose }: AssignmentPeopleDialogProps) {
  const query = new URLSearchParams(search);
  query.set("row", row.id);
  const { data, isError, refetch } = useQuery<{ row: AssignmentRow; people: AssignmentPerson[] }>({
    queryKey: [`/api/analytics/tests/${testId}/assignment-progress/people?${query.toString()}`],
  });
  const [picked, setPicked] = useState<AssignmentStatus | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  /** The list is read later than the table, so its own numbers are the ones that agree with it. */
  const counts = data?.row ?? row;
  const status = picked ?? STATUSES.find(({ value }) => counts[value] > 0)?.value ?? "notStarted";
  const people = (data?.people ?? [])
    .filter(person => person.status === status)
    .sort((a, b) => compare(a, b, sortKey, sortDir));

  return (
    <ModalDialog
      open
      onClose={onClose}
      size="m"
      title={row.name}
      description={`Назначено ${counts.assigned} · завершили ${counts.completed} (${percent(counts.progress, { precise: true })})`}
      footer={<Button variant="secondary" onClick={onClose}>Закрыть</Button>}
    >
      {isError ? (
        <Stack direction="row" gap={4} align="center">
          <Text tone="error">Не удалось загрузить список людей</Text>
          <Button variant="secondary" size="s" onClick={() => void refetch()}>Повторить</Button>
        </Stack>
      ) : !data ? <LoadingState message="Загружаем список…" /> : (
        <Stack gap={4}>
          <SegmentedControl
            size="s"
            aria-label="Статус"
            value={status}
            onChange={value => setPicked(value)}
            items={STATUSES.map(({ value, label }) => ({ value, label, badge: counts[value] }))}
          />
          <DataGrid
            className="tb-assignment-people"
            rows={people}
            rowKey={person => person.userId}
            sortKey={sortKey}
            sortDir={sortDir}
            onSort={(key, dir) => { setSortKey(key as SortKey); setSortDir(dir); }}
            emptyMessage="Таких людей нет"
            columns={[
              {
                key: "name",
                header: "Участник",
                sortable: true,
                render: (person: AssignmentPerson) => <span className="ou-grid__cell-strong">{person.name}</span>,
              },
              {
                key: "date",
                header: STATUSES.find(({ value }) => value === status)!.date,
                align: "center" as const,
                sortable: true,
                render: (person: AssignmentPerson) => (status === "notStarted" ? day : moment)(person.date),
              },
              {
                key: "dueDate",
                header: "Срок",
                align: "center" as const,
                sortable: true,
                render: (person: AssignmentPerson) => day(person.dueDate),
              },
            ]}
          />
        </Stack>
      )}
    </ModalDialog>
  );
}
