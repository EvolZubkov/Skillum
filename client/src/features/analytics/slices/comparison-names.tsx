/**
 * @module features/analytics/slices/comparison-names
 * @description PRD-56 FR-07: how the cards of the comparison name a slice and a row.
 *
 * The name of a slice always goes with the dot of its colour: the colour is the same in the choice
 * of slices, in the plot and in every table.
 */
import { ChevronDown, ChevronRight } from "lucide-react";

import { IconButton, type BoxPlotTone } from "@skillum/ui-kit";

import type { ComparisonRow } from "./comparison";

/** Colours of the slices by id. */
export type SliceTones = ReadonlyMap<string, BoxPlotTone>;

/** The dot of a slice's colour. */
export function SliceDot({ tone }: { tone: BoxPlotTone | undefined }) {
  return tone ? <span className={`tb-slice-name__dot ou-boxplot__series--${tone}`} aria-hidden="true" /> : null;
}

/** Name of a slice with its colour. */
export function SliceName({ slice, tones }: { slice: { id: string; name: string }; tones: SliceTones }) {
  return <span className="tb-slice-name"><SliceDot tone={tones.get(slice.id)} />{slice.name}</span>;
}

/** Name of a row; a topic with subtopics has a button that shows them. */
export function RowName({ row, onToggle }: { row: ComparisonRow; onToggle: (topicId: string) => void }) {
  if (row.kind === "subtopic") return <span className="tb-topics__subtopic">{row.name}</span>;
  return (
    <span className="tb-topics__topic ou-grid__cell-strong">
      {row.open === undefined ? <span className="tb-topics__pad" /> : (
        <IconButton
          size="s"
          variant="ghost"
          aria-label={`${row.open ? "Свернуть" : "Развернуть"}: ${row.name}`}
          aria-expanded={row.open}
          aria-pressed={undefined}
          icon={row.open
            ? <ChevronDown size={16} aria-hidden="true" />
            : <ChevronRight size={16} aria-hidden="true" />}
          onClick={() => onToggle(row.topicId!)}
        />
      )}
      {row.name}
    </span>
  );
}
