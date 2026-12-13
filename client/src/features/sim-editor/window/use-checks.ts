/**
 * @module features/sim-editor/window/use-checks
 * @description The live checks of the editor window (plan Э2, decision Э2-7): while the window is
 * open, `validateScenario` runs in the browser over the window's document in the stored mode, shortly
 * after each edit, so the counters and the problems panel follow the edits. The server checks again on
 * save and publication; its word is final.
 */
import { useEffect, useState } from "react";
import type { Scenario } from "@shared/sim/contract";
import { validateScenario, type ValidationResult } from "@shared/sim/validate";

/** How long the checks wait after an edit, ms. */
export const CHECKS_DELAY_MS = 250;

/**
 * Checks a document as the editor stores it.
 *
 * @param s - The document.
 * @returns The verdict with places.
 */
export function checkDocument(s: Scenario): ValidationResult {
  return validateScenario(s, { mode: "stored" });
}

/**
 * The checks of the present document, recomputed after a short pause.
 *
 * @param scenario - The document.
 * @returns The latest verdict.
 */
export function useChecks(scenario: Scenario): ValidationResult {
  const [result, setResult] = useState<ValidationResult>(() => checkDocument(scenario));
  useEffect(() => {
    const t = setTimeout(() => setResult(checkDocument(scenario)), CHECKS_DELAY_MS);
    return () => clearTimeout(t);
  }, [scenario]);
  return result;
}
