/**
 * @module features/analytics/test/repeated-attempts
 * @description PRD-66 FR-51 (delta 2026-12-11): the words of the warning about repeated attempts.
 *
 * With «Все» one person is counted as many times as they passed the test, and discrimination and
 * reliability shift. The screens say so only when such people are really in the selection, with
 * its own numbers. The column hint and the banner take the sentences from here, so the two places
 * cannot name one fact differently.
 */
import { pluralize } from "@/lib/i18n";
import type { RepeatedAttempts } from "@shared/analytics/attempt-pick";

/** Repeated attempts of a selection as the server names them. */
export interface RepeatedAttemptsView extends RepeatedAttempts {
  /** Passages of the calculation — the base the repeated ones are a part of. */
  total: number;
}

/** «64 участника прошли тест больше одного раза». */
export function repeatedTitle({ participants }: RepeatedAttemptsView): string {
  return `${participants} ${pluralize(participants, "участник прошёл", "участника прошли", "участников прошли")} тест больше одного раза`;
}

/** Text of the hint at the «Дискриминативность» header. */
export function repeatedHint(repeated: RepeatedAttemptsView): string {
  const { passages, total } = repeated;
  return `${repeatedTitle(repeated)}: ${passages} ${pluralize(passages, "прохождение", "прохождения", "прохождений")} из ${total}. `
    + "Повторные прохождения одного человека смещают коэффициент.";
}

/** Text of the banner over the psychometrics numbers. */
export function repeatedDescription({ participants, passages, total }: RepeatedAttemptsView): string {
  return `Учтены все ${passages} ${participants === 1 ? "его" : "их"} ${pluralize(passages, "прохождение", "прохождения", "прохождений")} из ${total}. `
    + "Повторные прохождения одного человека не независимы, поэтому дискриминативность и надёжность могут "
    + "отличаться от расчёта по первой попытке.";
}
