/**
 * @module features/analytics/test/empty-selection
 * @description The words the blocks of the test's overview put in place of a chart or a table when
 * there is nothing to draw. One wording for all of them: the blocks stand one under another, and
 * three different sentences about the same fact would read as three different facts.
 */

/** What is known about the selection behind a block. */
export interface SelectionSize {
  /** Selected passages, unfinished ones included. */
  total: number;
  /** Whether the page filter narrows the selection. */
  filtered: boolean;
}

/**
 * Why a block over the completed passages has nothing to show.
 *
 * @param selection size of the selection and whether it is narrowed
 * @returns a sentence for the body of the card
 */
export function emptySelectionText({ total, filtered }: SelectionSize): string {
  if (total > 0) {
    return filtered
      ? "Среди отобранных прохождений нет завершённых."
      : "Завершённых прохождений пока нет.";
  }
  return filtered
    ? "Под условия фильтра не попало ни одного прохождения."
    : "Прохождений пока нет.";
}
