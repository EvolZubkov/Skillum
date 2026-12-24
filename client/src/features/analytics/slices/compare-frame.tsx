/**
 * @module features/analytics/slices/compare-frame
 * @description Order of the cards common to the three kinds of comparison (wireframe
 * approved/analytics-slices-compare-attempts.html).
 *
 * The choice of slices comes first, the switch of the kinds below it, what the switch changes last.
 * The switch stands between the cards on purpose: inside the first card it read as one more setting
 * of the slices, although it changes everything below and leaves the choice alone. One frame for the
 * three kinds keeps the switch in its place when the kind changes.
 */
import type { ReactNode } from "react";

import { Card, CardBody, Stack, Text } from "@skillum/ui-kit";

/** Свойства рамки сравнения. */
export interface CompareFrameProps {
  /** Шапка карточки выбора срезов. */
  heading: ReactNode;
  /** Слоты сравниваемых срезов. */
  slots: ReactNode;
  /** Переключатель видов сравнения. */
  between?: ReactNode;
  /** The list of slices did not load: words instead of the slots and nothing below the switch. */
  failed?: boolean;
  /** What the chosen kind of comparison shows. */
  children?: ReactNode;
}

/**
 * Frame of a comparison.
 *
 * @param props heading, slots, switch of the kinds and the result of the chosen kind
 * @returns the card with the choice, the switch and the result, one under another
 */
export function CompareFrame({ heading, slots, between, failed = false, children }: CompareFrameProps) {
  return (
    <Stack gap={4}>
      <Card>
        {heading}
        <CardBody>
          {failed ? <Text tone="error">Не удалось загрузить срезы. Обновите страницу.</Text> : slots}
        </CardBody>
      </Card>
      {between}
      {failed ? null : children}
    </Stack>
  );
}
