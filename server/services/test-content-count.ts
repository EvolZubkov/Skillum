/**
 * @module server/services/test-content-count
 *
 * How many topics and questions a test delivers — ONE count for the tests list and the home page.
 *
 * A test has two kinds of items: topic sections and scenario items. Places that knew only the
 * sections showed «0 тем, 0 вопросов» for a scenario test and lost the scenarios of a router, so
 * the count reads the delivery sections (`deliverySections`), which already know which items the
 * test's mode delivers.
 */
import type { Test, TestScenario, TestSection } from "@shared/schema";
import { deliverySections, isScenarioSection } from "./test-snapshot";

/** The size of a test as the lists show it. */
export interface TestContentCount {
  /** Different topics: a topic with its own section that is also a bank of scenarios counts once. */
  topicCount: number;
  /** Questions a participant gets: the draw of every section plus one for every scenario item. */
  questionCount: number;
}

/**
 * Counts what a test delivers.
 *
 * @param test - the test: its mode and flow policy decide which items are delivered.
 * @param sections - its topic sections.
 * @param scenarios - its scenario items, in the author's order.
 */
export function testContentCount(
  test: Test,
  sections: TestSection[],
  scenarios: TestScenario[],
): TestContentCount {
  const topics = new Set<string>();
  let questionCount = 0;
  for (const section of deliverySections(test, sections, scenarios)) {
    if (isScenarioSection(section)) {
      topics.add(section.scenarioItem.topicId);
      questionCount += 1;
    } else {
      topics.add(section.topicId);
      questionCount += section.drawCount ?? 0;
    }
  }
  return { topicCount: topics.size, questionCount };
}

/**
 * Scenario items grouped by test, for a list that reads them with one query.
 *
 * @param items - items of several tests, each test's in the author's order.
 */
export function scenariosByTest(items: TestScenario[]): Map<string, TestScenario[]> {
  const byTest = new Map<string, TestScenario[]>();
  for (const item of items) {
    const own = byTest.get(item.testId);
    if (own) own.push(item);
    else byTest.set(item.testId, [item]);
  }
  return byTest;
}
