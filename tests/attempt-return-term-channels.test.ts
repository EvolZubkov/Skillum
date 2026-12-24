/**
 * @module tests/attempt-return-term-channels
 * @description PRD-74: the setting `attemptReturnTermHours` must travel every channel of a test.
 *
 * The routes list the body fields BY NAME and assemble the payload from them: a field added
 * only to the zod schema passes validation and is silently lost (PRD-59 hit exactly this), so
 * the route checks read the source, like `tests-route-description-format.test.ts`. The package
 * bake and the import service are checked on their behaviour or their single assignment.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildTestJson } from "../server/scorm/builders/test-json";

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf-8");
const ROUTES = read("server/routes/tests.ts");
const SERVICE = read("server/services/test-settings.ts");

/** Body of one handler: from its declaration to the next route. */
function handler(signature: string): string {
  const start = ROUTES.indexOf(signature);
  expect(start, `route not found: ${signature}`).toBeGreaterThan(-1);
  const next = ROUTES.indexOf("\nrouter.", start + signature.length);
  return ROUTES.slice(start, next === -1 ? undefined : next);
}

describe("PRD-74: the routes carry the term", () => {
  it("the body schema bounds it by the shared limits and allows null (= no term)", () => {
    expect(ROUTES).toContain(
      "attemptReturnTermHours: z.number().int().min(RETURN_TERM_MIN_HOURS).max(RETURN_TERM_MAX_HOURS).nullable().optional()",
    );
  });

  for (const [name, signature] of [
    ["POST /api/tests", 'router.post("/"'],
    ["PUT /api/tests/:id", 'router.put("/:id"'],
  ] as const) {
    it(`${name} parses the field and puts it into the payload`, () => {
      const hits = handler(signature).match(/\battemptReturnTermHours\b/g) ?? [];
      expect(hits.length, `${name}: ${hits.length} hit(s), expected 2`).toBe(2);
    });
  }

  it("PUT passes the field verbatim: null clears the term, absence leaves it", () => {
    const body = handler('router.put("/:id"');
    expect(body).not.toMatch(/attemptReturnTermHours\s*\?\?/);
  });
});

describe("PRD-74: the import service defaults a new test to no term", () => {
  it("assigns null when the payload has none", () => {
    expect(SERVICE).toContain("attemptReturnTermHours: payload.test.attemptReturnTermHours ?? null");
  });
});

// ─── Package bake ────────────────────────────────────────────────────────────

const baseTest = {
  id: "t1",
  title: "Test",
  description: null,
  mode: "standard",
  overallPassRuleJson: { type: "percent", value: 70 },
  webhookUrl: null,
  feedback: null,
  feedbackJson: null,
  timeLimitMinutes: 40,
  maxAttempts: 1,
  showCorrectAnswers: false,
  startPageContent: null,
  showDifficultyLevel: true,
};

function fixture(extra: Record<string, unknown> = {}) {
  return {
    test: { ...baseTest, ...extra },
    sections: [
      {
        id: "sec-1", topicId: "t1", drawCount: 1, required: true, feedbackJson: null,
        topic: { id: "t1", name: "Topic", feedback: null, feedbackJson: null },
        questions: [
          { id: "q1", type: "single", prompt: "?", dataJson: {}, correctJson: { correctIndex: 0 },
            points: 1, difficulty: 50, tags: [] },
        ],
        courses: [], events: [],
      },
    ],
  } as never;
}

const bake = (data: unknown): Record<string, unknown> => JSON.parse(buildTestJson(data as never));

describe("PRD-74: the term reaches TEST_DATA", () => {
  it("a set term is baked into the package", () => {
    expect(bake(fixture({ attemptReturnTermHours: 72 })).attemptReturnTermHours).toBe(72);
  });

  it("no term (null or absent) is not baked: the package stays byte-for-byte the previous one", () => {
    expect("attemptReturnTermHours" in bake(fixture({ attemptReturnTermHours: null }))).toBe(false);
    expect("attemptReturnTermHours" in bake(fixture())).toBe(false);
    expect(bake(fixture({ attemptReturnTermHours: null }))).toEqual(bake(fixture()));
  });
});

describe("PRD-74: the package runtime wiring", () => {
  const MAIN = read("server/scorm/template/app/bootstrap/main.js");
  const START = read("server/scorm/template/app/render/startPage.js");

  it("the portal clock is primed when a term is set, not only for the interval barrier", () => {
    expect(MAIN).toMatch(/TEST_DATA\.attemptReturnTermHours/);
  });

  it("the launch handles the closing decision and the attempt without progress", () => {
    expect(MAIN).toMatch(/recovery\.action === 'close_attempt'[\s\S]*closeAttemptOnLoad\(recovery\)/);
    expect(MAIN).toMatch(/recovery\.noProgress[\s\S]*closeAttemptWithoutProgress\(\)/);
  });

  it("the start screen judges «Продолжить» by the term, not by a fixed 24 hours", () => {
    expect(START).toMatch(/!isReturnTermExpired\(pendingSession\)/);
    expect(START).not.toMatch(/isSessionStale/);
  });
});
