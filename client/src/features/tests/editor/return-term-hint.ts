/**
 * @module features/tests/editor/return-term-hint
 * @description PRD-74: the line under «Срок возврата, часов» that spells a long term out in days.
 *
 * A term of 72 hours is typed as 72 and is easier to judge as «3 суток»; the test time limit has
 * the same helper for the same reason. Below a day the line would only repeat the field, so it
 * stays silent.
 */
import { isReturnTermValid } from "@shared/attempt/return-term";

const HOURS_IN_DAY = 24;

/**
 * «Сутки» agree with the number only in the nominative singular («1 сутки», «21 сутки»); every
 * other count takes the genitive plural («2 суток», «5 суток», «11 суток»).
 */
function dayWord(days: number): string {
  return days % 10 === 1 && days % 100 !== 11 ? "сутки" : "суток";
}

/**
 * Human spelling of a return term for the hint under the field.
 *
 * @param hours - the term as typed by the author
 * @returns e.g. `"3 суток"` or `"1 сутки 12 ч"`; `null` for a term shorter than a day or one
 * that is not a legal term (the field then shows its error instead)
 */
export function describeReturnTerm(hours: number): string | null {
  if (!isReturnTermValid(hours) || hours < HOURS_IN_DAY) return null;
  const days = Math.floor(hours / HOURS_IN_DAY);
  const rest = hours % HOURS_IN_DAY;
  const head = `${days} ${dayWord(days)}`;
  return rest === 0 ? head : `${head} ${rest} ч`;
}
