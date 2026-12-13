/**
 * @module shared/sim/upgrade
 *
 * One door into the scenario model: the reader of contract version 3
 * (`docs/specs/sim-scenario/exchange-format.md`).
 *
 * The module keeps its path and its four names — `ScenarioInput`, `asScenario`, `scenarioOf`,
 * `withCurrentScenario` — because the integration layer (question drawer, test delivery,
 * snapshots, the SCORM package, analytics) reads scenarios through them, and that layer does not
 * change (PLAN_sim_editor.md, Р-2). Nothing is upgraded any more: versions 1 and 2 are rejected
 * with a reason the author can act on (Р-1). Stored scenarios of older versions are neither
 * rewritten nor deleted — a question holding one behaves as a question without a playable
 * scenario until the author uploads it again.
 *
 * Pure and framework-free: the SCORM runtime gets it through the `TBTemplate` bundle.
 */
import { CONTRACT_VERSION, SCENARIO_FORMAT, type Scenario } from "./contract";

/** A scenario the module reads: version 3. */
export type ScenarioInput = Scenario;

/** Why a scenario of another version is not read — in the words the author sees. */
export const OLD_FORMAT_REASON = "Сценарий старого формата, загрузите его заново";

/** Why there is nothing to play: the question has no scenario (plan Э2 — it can be saved without one). */
export const NO_SCENARIO_REASON = "В вопросе нет сценария";

/**
 * Why a scenario the player was handed cannot be played, in the words the participant sees.
 *
 * @param input what a host passed for the scenario: the SCORM package passes `{}` and the web host
 *   `null` or `undefined` when the question has no scenario
 * @returns {@link NO_SCENARIO_REASON} for no scenario, {@link OLD_FORMAT_REASON} for anything else
 */
export function unplayableReason(input: unknown): string {
  const empty = input === null || input === undefined || (isObj(input) && Object.keys(input).length === 0);
  return empty ? NO_SCENARIO_REASON : OLD_FORMAT_REASON;
}

/** A scenario that cannot be read as the current version. */
export class ScenarioReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScenarioReadError";
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Is the value a document of the current scenario format and version (content not checked)? */
export function isCurrentScenario(value: unknown): value is Scenario {
  return isObj(value) && value.format === SCENARIO_FORMAT && value.version === CONTRACT_VERSION;
}

/**
 * The scenario in the current version.
 *
 * @throws ScenarioReadError with {@link OLD_FORMAT_REASON} when the input is not a version 3
 *   scenario. The content is not checked here: that is `validateScenario`.
 */
export function asScenario(input: ScenarioInput): Scenario {
  if (!isCurrentScenario(input)) throw new ScenarioReadError(OLD_FORMAT_REASON);
  return input;
}

/**
 * The scenario of a question's content (`questions.dataJson`).
 *
 * @returns `null` when there is no scenario or it is not a version 3 one — the caller treats the
 *   question as having no playable scenario.
 */
export function scenarioOf(dataJson: unknown): Scenario | null {
  const raw = isObj(dataJson) ? dataJson.scenario : undefined;
  return isCurrentScenario(raw) ? raw : null;
}

/**
 * Why the scenario of a question's content cannot be played, or `null` when it can or when there
 * is no scenario at all.
 *
 * @param dataJson `questions.dataJson` of a scenario question.
 */
export function unreadableScenarioReason(dataJson: unknown): string | null {
  const raw = isObj(dataJson) ? dataJson.scenario : undefined;
  if (raw === undefined || raw === null) return null;
  return isCurrentScenario(raw) ? null : OLD_FORMAT_REASON;
}

/**
 * Question content as it is written back and baked into a package. Version 3 is the only one, so
 * there is nothing to convert: the content is returned as it is — an old scenario is kept, not
 * erased, for the author to replace.
 */
export function withCurrentScenario<T>(dataJson: T): T {
  return dataJson;
}
