/**
 * @module features/tests/test-mode-labels
 *
 * Names of the test modes — the ONE source for the tests list, its filter and the editor. A new mode
 * without a name fails the type check: a «two modes» ternary used to show a scenario test as «Стандарт».
 */
import type { TestMode } from "./editor/test-editor.types";

/** How a mode is named on screen. */
export interface TestModeLabel {
  /** The full name: the editor and version comparisons. */
  full: string;
  /** The short name: a table cell and a filter checkbox. */
  short: string;
  /** What the mode means, for the tooltip of the short name. */
  hint: string;
}

/** Names of every mode, in the order the editor offers them. */
export const TEST_MODE_LABEL: Record<TestMode, TestModeLabel> = {
  standard: { full: "Стандартный", short: "Стандарт", hint: "Стандартный режим" },
  adaptive: { full: "Адаптивный", short: "Адаптив", hint: "Адаптивный режим (IRT)" },
  scenario: {
    full: "Сценарий",
    short: "Сценарий",
    hint: "Режим «Сценарий»: одно задание в информационной системе",
  },
};

/** The modes in display order. */
export const TEST_MODES = Object.keys(TEST_MODE_LABEL) as TestMode[];
