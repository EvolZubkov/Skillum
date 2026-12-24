/**
 * @module shared/analytics/pass-mark
 * @description The pass mark of a test as analytics names and draws it (PRD-56 FR-13a, FR-11a).
 *
 * One rule for every chart with a percent scale: the score distribution of the test overview and the
 * comparison of slices. A caption and a line that disagree about what the test is judged by are worse
 * than no line at all, so both read the same answer.
 */
import { resolveOverallRule, resolvePassDecisionPolicy } from "../scoring/pass-rule";

/**
 * What decides the verdict of a test.
 *
 * - `percent`: a pass mark on the percent scale, the only kind that can be drawn as a line.
 * - `points`: a pass mark in points. How many percent it makes depends on the attainable score of the
 *   passage, and delivery variants differ in it, so there is no single place for a line.
 * - `topics`: the overall rule is declared, but the decision policy lets the topics alone decide.
 * - `none`: the test declares no overall rule and analytics reads no verdict from it.
 */
export type PassMark =
  | { kind: "percent"; value: number }
  | { kind: "points"; value: number }
  | { kind: "topics" }
  | { kind: "none" };

/**
 * Reads the pass mark of a test.
 *
 * @param test the stored overall rule and the pass decision policy
 * @returns the pass mark; `none` when no overall rule is declared
 */
export function passMarkOf(test: { overallPassRuleJson?: unknown; passDecisionPolicy?: unknown }): PassMark {
  const rule = resolveOverallRule(test.overallPassRuleJson);
  if (!rule) return { kind: "none" };
  const policy = resolvePassDecisionPolicy(test.passDecisionPolicy);
  if (policy === "required_topics_only" || policy === "all_topics_passed") return { kind: "topics" };
  return rule.type === "percent"
    ? { kind: "percent", value: rule.value }
    : { kind: "points", value: rule.value };
}

/**
 * The pass mark as a place on the percent scale.
 *
 * @param mark the pass mark of the test
 * @returns percent, or `null` when there is nothing to draw
 */
export function drawnThreshold(mark: PassMark): number | null {
  return mark.kind === "percent" ? mark.value : null;
}
