/**
 * @module tests/it/telemetry-percent-backfill
 * @description PLAN_telemetry_fractional_percent.md: migration `0079` restores the exact percent of past telemetry
 * passages from their points. The statement is read from the migration file itself, so the test runs what ships.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createHarness, type Harness } from "./db-harness";

const DIR = join(process.cwd(), "drizzle");

/** The data part of migration `0079`: every statement that is not the column type change. */
function backfillSql(): string {
  const file = readdirSync(DIR).find((name) => name.startsWith("0079_"));
  const parts = readFileSync(join(DIR, file!), "utf8").split("--> statement-breakpoint");
  return parts.filter((part) => /^\s*UPDATE\b/im.test(part)).join("\n");
}

let harness: Harness;
beforeAll(async () => { harness = await createHarness(); });
afterAll(async () => { await harness.close(); });
beforeEach(async () => { await harness.reset(); });

interface Row {
  percent: number | null;
  total: number | null;
  max: number | null;
  origin?: string;
  finished?: boolean;
  levels?: string | null;
}

/** Write one passage, run the backfill `times` times and return the stored percent. */
async function after(row: Row, times = 1): Promise<number | null> {
  await harness.client.query(
    `INSERT INTO scorm_attempts
       (id, origin, started_at, last_activity_at, finished_at, result_percent, total_points, max_points, achieved_levels_json)
     VALUES ('a1', $1, now(), now(), $2, $3, $4, $5, $6::jsonb)`,
    [row.origin ?? "telemetry", row.finished === false ? null : "2026-12-01", row.percent, row.total, row.max, row.levels ?? null],
  );
  for (let i = 0; i < times; i += 1) await harness.client.exec(backfillSql());
  const result = await harness.client.query<{ result_percent: number | null }>("SELECT result_percent FROM scorm_attempts");
  return result.rows[0].result_percent;
}

describe("migration 0079: percent of past telemetry passages", () => {
  it("restores the exact percent from the points", async () => {
    expect(await after({ percent: 70, total: 6.96, max: 10 })).toBeCloseTo(69.6, 9);
  });

  it("restores a percent rounded by exactly one half", async () => {
    expect(await after({ percent: 13, total: 1, max: 8 })).toBe(12.5);
  });

  it("changes nothing on a second run", async () => {
    expect(await after({ percent: 67, total: 2, max: 3 }, 2)).toBe((2 / 3) * 100);
  });

  it.each<[string, Row]>([
    ["an imported passage", { origin: "import", percent: 67, total: 2, max: 3 }],
    ["an unfinished passage", { finished: false, percent: 67, total: 2, max: 3 }],
    ["an adaptive passage", { levels: '[{"levelIndex":1}]', percent: 67, total: 2, max: 3 }],
    ["a passage with nothing to grade", { percent: 67, total: 0, max: 0 }],
    ["a passage without points", { percent: 67, total: null, max: null }],
    ["a percent that is not the rounding of the points", { percent: 80, total: 2, max: 3 }],
  ])("leaves %s alone", async (_name, row) => {
    expect(await after(row)).toBe(row.percent);
  });

  it("treats a JSON null of the levels as no levels", async () => {
    expect(await after({ levels: "null", percent: 67, total: 2, max: 3 })).toBe((2 / 3) * 100);
  });

  it("leaves a missing percent missing", async () => {
    expect(await after({ percent: null, total: 2, max: 3 })).toBeNull();
  });
});
