/**
 * @module features/sim-editor/run/context-rows
 * @description The rows of a context menu in the protocol of the author's test run. The words moved to
 * `shared/sim/context-rows`, because the debug player of a test shows the same protocol (PRD-18); this module keeps
 * the editor's import path.
 */
export { withContextRows, type RunRow } from "@shared/sim/context-rows";
