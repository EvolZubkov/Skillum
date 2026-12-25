/**
 * @module shared/sim/trace-retention
 * @description Steps П2 and П5 (PLAN_sim_trace.md, П2-7): how long the full trace of a test's scenario runs is
 * kept (`tests.sim_trace_retention_days`). A closed vocabulary of periods, shared by the drawer list, the API
 * schema and the settings sheet of the Excel workbook, so all three accept the same values.
 */

/** One period of the list «Хранить след прогонов сценария». */
export interface SimTraceRetentionOption {
  /** Days, the stored value. */
  days: number;
  /** Label of the list and of the workbook cell. */
  label: string;
}

/** The periods, shortest first (wireframe 6.1). */
export const SIM_TRACE_RETENTION_OPTIONS: readonly SimTraceRetentionOption[] = [
  { days: 90, label: "3 месяца" },
  { days: 180, label: "6 месяцев" },
  { days: 365, label: "1 год" },
  { days: 730, label: "2 года" },
  { days: 1095, label: "3 года" },
];

/** The period of a new test and of every test made before the setting existed. */
export const SIM_TRACE_RETENTION_DEFAULT_DAYS = 365;

/**
 * Whether a number of days is one of the periods.
 *
 * @param days The value to check.
 * @returns `true` for 90, 180, 365, 730 or 1095.
 */
export function isSimTraceRetentionDays(days: unknown): days is number {
  return typeof days === "number" && SIM_TRACE_RETENTION_OPTIONS.some((o) => o.days === days);
}
