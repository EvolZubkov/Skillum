/**
 * @module features/analytics/slices/compare-totals
 * @description PRD-56 FR-07: «Итоги прохождения» — the only card of the comparison that counts
 * people. One who passed any of the selected attempts has passed (owner's decision 2026-12-11).
 */
import { Card, CardBody, CardHeader, DataGrid } from "@skillum/ui-kit";

import { percent } from "../format";
import { TermHint } from "../test/term-hint";
import type { ComparedSlice, ComparisonView } from "./comparison";
import { SliceName, type SliceTones } from "./comparison-names";

/** «40 из 42 (95,2 %)»; the share of a handful of people says nothing and is left out. */
function passedText({ participants, passedParticipants }: ComparedSlice, minObservations: number): string {
  if (passedParticipants === null || participants === 0) return "—";
  const count = `${passedParticipants} из ${participants}`;
  return participants < minObservations
    ? count
    : `${count} (${percent((passedParticipants / participants) * 100, { precise: true })})`;
}

/** Properties of the card. */
export interface CompareTotalsProps {
  data: ComparisonView;
  tones: SliceTones;
}

/**
 * «Итоги прохождения».
 *
 * @param props the comparison and the colours of its slices
 * @returns the card: how many people have a result and how many of them passed
 */
export function CompareTotals({ data, tones }: CompareTotalsProps) {
  const rows = [
    {
      key: "participants",
      // The result of an adaptive test is a verdict: there is no final percent to speak of.
      label: data.adaptive ? "Участников, завершивших тест" : <TermHint entry="compareParticipants" />,
      value: (slice: ComparedSlice) => String(slice.participants),
    },
    ...(data.passCriterion ? [{
      key: "passed",
      label: <TermHint entry="comparePassed" />,
      value: (slice: ComparedSlice) => passedText(slice, data.minObservations),
    }] : []),
  ];
  return (
    <Card>
      <CardHeader title="Итоги прохождения" subtitle="Считаются люди, а не прохождения" />
      <CardBody>
        <DataGrid
          className="tb-compare"
          columns={[
            { key: "label", header: "Показатель", width: "28%", render: (row: (typeof rows)[number]) => row.label },
            ...data.slices.map(slice => ({
              key: slice.id,
              header: <SliceName slice={slice} tones={tones} />,
              width: `${72 / data.slices.length}%`,
              align: "center" as const,
              numeric: true,
              render: (row: (typeof rows)[number]) => row.value(slice),
            })),
          ]}
          rows={rows}
          rowKey={row => row.key}
        />
      </CardBody>
    </Card>
  );
}
