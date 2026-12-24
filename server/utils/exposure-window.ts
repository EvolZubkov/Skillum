/**
 * @module server/utils/exposure-window
 * @description PRD-55 FR-05a: the start of the exposure window — ONE definition for the delivery
 * counter, for the passages its sums are divided by and for the draw weights.
 *
 * The counter keeps deliveries in calendar-month buckets (FR-05) and can only return the first
 * month of the window as a whole. The window therefore starts on the first day of that month for
 * everybody: a denominator counted from today's date would lose the passages of the beginning of
 * the month and push the share of a question above 100 %.
 */
import { config } from "../config";

/**
 * Start of the exposure window: midnight of the first day of the month `months` back.
 *
 * Built from local components, as the buckets are. The day is always the first, so a short month
 * is not skipped the way `setMonth` skips February on the 31st.
 *
 * @param now moment the window is counted from
 * @param months length of the window, by default `delivery.exposureWindowMonths`
 * @returns first moment of the window
 */
export function exposureWindowStart(
  now: Date = new Date(),
  months: number = config.delivery.exposureWindowMonths,
): Date {
  return new Date(now.getFullYear(), now.getMonth() - months, 1);
}
