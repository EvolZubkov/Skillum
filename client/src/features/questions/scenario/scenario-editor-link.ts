/**
 * @module features/questions/scenario/scenario-editor-link
 * @description The way into the scenario editor window from anywhere in the app: the address of
 * the window, opening it in a new tab, and creating a «Новый сценарий» stub in a bank topic that
 * opens straight in the editor (`docs/specs/sim-scenario/test-editor-screens.md`, cards 5.1–5.5).
 *
 * The editor opens in a NEW tab: the tab the author came from keeps the test drawer with its draft.
 */
import { apiRequest, queryClient } from "@/lib/queryClient";

/** Prompt of a question created by «Создать сценарий в банке» (card 5.1). */
export const NEW_SCENARIO_PROMPT = "Новый сценарий";

/**
 * Address of the editor window of a «Сценарий» question (plan Э2, Э2-1).
 *
 * @param questionId - The question.
 * @returns The window's path.
 */
export function scenarioEditorHref(questionId: string): string {
  return `/author/questions/${encodeURIComponent(questionId)}/scenario`;
}

/**
 * Opens the editor of a question in a new tab.
 *
 * @param questionId - The question.
 */
export function openScenarioEditor(questionId: string): void {
  window.open(scenarioEditorHref(questionId), "_blank", "noopener");
}

/** How «Создать сценарий в банке» ended: the window opened, the browser refused a tab, the save failed. */
export type CreateBankScenarioResult = "opened" | "blocked" | "failed";

/**
 * Creates a «Сценарий» question without a scenario in a bank topic and opens it in the editor.
 *
 * The tab is opened at the click, before the request, otherwise the browser takes it for a popup;
 * the caller must therefore call this synchronously from the click handler. A refused tab leaves
 * everything as it was: no question is created. A failed save closes the tab; the caller shows the
 * toast.
 *
 * @param topicId - The bank topic.
 * @returns How it ended.
 */
export async function createBankScenario(topicId: string): Promise<CreateBankScenarioResult> {
  const tab = window.open("about:blank", "_blank");
  if (!tab) return "blocked";
  try {
    const res = await apiRequest("POST", "/api/questions", {
      topicId,
      type: "simulation",
      prompt: NEW_SCENARIO_PROMPT,
      dataJson: {},
      correctJson: {},
    });
    const saved = (await res.json()) as { id: string };
    tab.location.href = scenarioEditorHref(saved.id);
    void queryClient.invalidateQueries({ queryKey: ["/api/questions"] });
    return "opened";
  } catch {
    tab.close();
    return "failed";
  }
}
