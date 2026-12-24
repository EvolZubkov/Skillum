/**
 * @module features/analytics/slices/use-slice-tones
 * @description PRD-56 FR-07: the colours of the selected slices, held while the selection lives.
 */
import { useState } from "react";

import type { SliceTones } from "./comparison-names";
import { assignTones } from "./difference";

/**
 * Colour of every selected slice: a slice keeps its own while it stays selected.
 *
 * Held next to the selection itself, so switching to another kind of comparison and back does not
 * repaint the slices.
 *
 * @param slots the selection; `null` — an empty slot
 */
export function useSliceTones(slots: ReadonlyArray<string | null>): SliceTones {
  const ids = slots.filter((id): id is string => id !== null);
  const [tones, setTones] = useState(() => assignTones(new Map(), ids));
  if (ids.length === tones.size && ids.every(id => tones.has(id))) return tones;
  const next = assignTones(tones, ids);
  setTones(next);
  return next;
}
