/**
 * @module features/analytics/test/overview-tiles
 * @description PRD-56 FR-13: the five tiles above the blocks of the test's «Обзор».
 *
 * Every tile names its unit of count in the caption: passages, people and completed attempts are
 * three different denominators standing in one row. A value that does not apply to the test stays
 * in its place as a dash with the reason instead of the caption — a missing tile reads as a
 * broken screen, and a zero would be a statement about results nobody measured (PRD-29 §6.7).
 *
 * An empty selection is neither: the counts are zeros, the rest are dashes with their usual
 * captions, because nothing is known about why there is no value.
 */
import { Card, CardBody, Grid, Stack, Text } from "@skillum/ui-kit";

import { pluralize } from "@/lib/i18n";

import { percent } from "../format";

/** The part of the test's summary the tiles show. */
export interface OverviewSummary {
  /** All selected passages, unfinished ones included. */
  totalAttempts: number;
  completedAttempts: number;
  uniqueUsers: number;
  /** Share of the passed among the judged passages; `null` — no passage was judged. */
  passRate: number | null;
  /** Average result of the completed attempts; `null` — none of them has a percent. */
  avgPercent: number | null;
  /** Median of the measured durations, seconds. */
  medianDuration?: number | null;
}

/** Properties of the tiles. */
export interface OverviewTilesProps {
  summary: OverviewSummary;
  /** The result of an adaptive test is the level reached, not a percent. */
  adaptive: boolean;
}

/** Duration as `minutes:seconds`; `null` — a dash. */
function durationText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "—";
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/**
 * Tiles of the test's overview.
 *
 * @param props summary of the selection and the kind of the test
 * @returns five equal tiles in one row
 */
export function OverviewTiles({ summary, adaptive }: OverviewTilesProps) {
  const { totalAttempts, completedAttempts, uniqueUsers, passRate, avgPercent, medianDuration } = summary;
  const empty = completedAttempts === 0;
  const tiles = [
    {
      value: String(totalAttempts),
      label: "Прохождений",
      caption: pluralize(totalAttempts, "попытка", "попытки", "попыток"),
    },
    {
      value: String(uniqueUsers),
      label: "Уникальных участников",
      caption: pluralize(uniqueUsers, "человек", "человека", "человек"),
    },
    {
      value: percent(passRate),
      label: "Доля успешных прохождений",
      caption: passRate === null && !empty ? "вердикт не выносится" : "среди прохождений с исходом",
    },
    {
      value: percent(avgPercent),
      label: "Средний результат прохождений",
      caption: avgPercent !== null || empty
        ? "по завершённым попыткам"
        : adaptive ? "результат — уровень, а не процент" : "тест не оценивает ответы",
    },
    {
      value: durationText(medianDuration),
      label: "Медианное время прохождения",
      caption: "мин:сек, по завершённым попыткам",
    },
  ];

  return (
    <Grid minItem="sm" gap={1}>
      {tiles.map(tile => (
        <Card key={tile.label} variant="outlined">
          <CardBody>
            <Stack gap={1} align="center">
              <Text variant="display-s" weight="bold">{tile.value}</Text>
              <Text variant="body-s" tone="muted" align="center">{tile.label}</Text>
              <Text variant="body-xs" tone="subtle" align="center">{tile.caption}</Text>
            </Stack>
          </CardBody>
        </Card>
      ))}
    </Grid>
  );
}
