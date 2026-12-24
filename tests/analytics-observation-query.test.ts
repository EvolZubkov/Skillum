/**
 * @module tests/analytics-observation-query.test
 * @description PRD-66 FR-51, FR-54b: the attempt rule is one of the conditions of the common
 * filter. It is read from the address and from the export body by the same code, and only a rule
 * that really narrows the selection becomes a condition.
 */
import { describe, expect, it } from "vitest";
import {
  buildObservationFilter,
  conditionsFromBody,
  conditionsFromQuery,
  narrowsSelection,
  readTestFilterQuery,
} from "../server/routes/analytics/observation-query";

const fromQuery = (query: Record<string, string>) => buildObservationFilter(conditionsFromQuery(query));
const fromBody = (body: unknown) => buildObservationFilter(conditionsFromBody(body));

describe("attempt rule in the common filter", () => {
  it("comes from the address and from the export body", () => {
    expect(fromQuery({ attempts: "last" })).toEqual({ attempts: "last" });
    expect(fromBody({ attempts: "last" })).toEqual({ attempts: "last" });
  });

  it("creates no condition for «all» and for junk", () => {
    for (const attempts of ["all", "worst", ""]) {
      expect(fromQuery({ attempts })).toEqual({});
      expect(fromBody({ attempts })).toEqual({});
    }
  });

  it("keeps old links alive: firstAttemptOnly=true is «first», false is «all»", () => {
    expect(fromQuery({ firstAttemptOnly: "true" })).toEqual({ attempts: "first" });
    expect(fromQuery({ firstAttemptOnly: "false" })).toEqual({});
  });

  it("is read for the test of the route together with the other conditions", () => {
    const req = { query: { attempts: "best", outcome: "failed", testId: "other" } } as never;
    expect(readTestFilterQuery(req, "t1")).toEqual({ testIds: ["t1"], outcomes: ["failed"], attempts: "best" });
  });

  it("narrows the selection only when one attempt is kept", () => {
    expect(narrowsSelection({ testIds: ["t1"] })).toBe(false);
    expect(narrowsSelection({ testIds: ["t1"], attempts: "all" })).toBe(false);
    expect(narrowsSelection({ testIds: ["t1"], attempts: "first" })).toBe(true);
  });
});
