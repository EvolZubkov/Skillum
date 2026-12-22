/**
 * @module features/sim-editor/document/stages
 * @description Edit commands on the stages of the task and on the place of a scene among them (step Р2;
 * cards 3.5, 3.10, 3.11, 8.6, 8.19; decisions 40, 66, Э7-3). A stage is common to every device: its scenes
 * are the scenes of each device with `scene.stage` set to it. Every command is a pure function that returns
 * a new document, or `null` when it does not apply.
 */
import type { Scenario, Scene, StageDef, Variant } from "@shared/sim/contract";
import { suffixedId } from "./ids";

/** The name of a stage added with «Вставка › Этап». */
export const NEW_STAGE_TITLE = "Новый этап";

/** Where a scene goes: a stage (or none in a scenario without stages) and the scene it goes in front of. */
export interface ScenePlace {
  /** The stage id; `undefined` in a scenario without stages. */
  stage?: string;
  /** The scene of the same device the moved scene goes in front of; absent — the end of the stage. */
  before?: string;
}

/**
 * A name not taken yet: the base, then «base 2», «base 3»…
 *
 * @param base - The base name.
 * @param taken - The names in use.
 * @returns The name.
 */
export function numberedTitle(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/**
 * The next free stage id: `stage-<n>`.
 *
 * @param s - The scenario.
 * @returns The id.
 */
function nextStageId(s: Scenario): string {
  return suffixedId("stage-1", new Set((s.stages ?? []).map((x) => x.id)));
}

/**
 * The index a scene goes to in a device's list so that it lands in `stage`, in front of `before` or at the end
 * of the stage. A stage without scenes on the device starts after the scenes of the stages before it.
 *
 * @param s - The scenario (for the order of stages).
 * @param scenes - The device's scenes without the moved one.
 * @param place - The place.
 * @returns The index.
 */
function indexFor(s: Scenario, scenes: readonly Scene[], place: ScenePlace): number {
  if (place.before !== undefined) {
    const i = scenes.findIndex((x) => x.id === place.before);
    if (i >= 0) return i;
  }
  const stages = s.stages ?? [];
  if (place.stage === undefined || stages.length === 0) return scenes.length;
  const order = stages.findIndex((st) => st.id === place.stage);
  let at = 0;
  scenes.forEach((x, i) => {
    const so = stages.findIndex((st) => st.id === x.stage);
    if (so >= 0 && so <= order) at = i + 1;
  });
  return at;
}

/**
 * Adds a stage (card 3.11). In a scenario without stages there is nothing to choose: the first stage takes every
 * scene of every device. Otherwise the stage is empty and goes in front of `before`, or last.
 *
 * @param s - The scenario.
 * @param opts - `before`: the stage the new one goes in front of; `title`: its name.
 * @returns The new scenario and the new stage id.
 */
export function addStage(s: Scenario, opts: { before?: string; title?: string } = {}): { scenario: Scenario; id: string } {
  const id = nextStageId(s);
  const stages = s.stages ?? [];
  const title = opts.title ?? numberedTitle(NEW_STAGE_TITLE, new Set(stages.map((x) => x.title)));
  const def: StageDef = { id, title };
  if (stages.length === 0) {
    const variants = s.variants.map((v) => ({ ...v, scenes: v.scenes.map((x) => ({ ...x, stage: id })) }));
    return { scenario: { ...s, stages: [def], variants }, id };
  }
  const list = stages.slice();
  const at = opts.before === undefined ? -1 : list.findIndex((x) => x.id === opts.before);
  list.splice(at < 0 ? list.length : at, 0, def);
  return { scenario: { ...s, stages: list }, id };
}

/** What {@link withStagedScenes} did: the document and how many scenes went to which stage. */
export interface StagedScenes {
  /** The document with every scene in a stage. */
  scenario: Scenario;
  /** How many scenes had no stage, over every device. */
  moved: number;
  /** The stage they went to: the first one. */
  stage: StageDef;
}

/**
 * Puts the scenes without a stage into the first stage (plan «Переходы», decision К6, П-11). In the editor a scene
 * is never left without a stage once the scenario has stages (adding the first stage takes every scene); such a
 * scene comes only from a stored document or a file, so the editor calls this when it opens one. A scene whose
 * stage is not among the stages counts as one without a stage. The moved scenes go to the end of the first stage
 * on their device, in their own order; the other scenes keep theirs.
 *
 * @param s - The scenario.
 * @returns The staged document, or `null` when there are no stages or every scene has one.
 */
export function withStagedScenes(s: Scenario): StagedScenes | null {
  const stages = s.stages ?? [];
  if (stages.length === 0) return null;
  const known = new Set(stages.map((x) => x.id));
  const first = stages[0];
  let moved = 0;
  const variants = s.variants.map((v): Variant => {
    const loose = v.scenes.filter((x) => x.stage === undefined || !known.has(x.stage));
    if (loose.length === 0) return v;
    moved += loose.length;
    const staged = v.scenes.filter((x) => x.stage !== undefined && known.has(x.stage));
    const head = staged.filter((x) => x.stage === first.id);
    const tail = staged.filter((x) => x.stage !== first.id);
    return { ...v, scenes: [...head, ...loose.map((x): Scene => ({ ...x, stage: first.id })), ...tail] };
  });
  return moved === 0 ? null : { scenario: { ...s, variants }, moved, stage: first };
}

/**
 * The message of the editor after {@link withStagedScenes} moved scenes.
 *
 * @param r - What was done.
 * @returns The text: «Сцен без этапа: N — помещены в этап «…»».
 */
export function stagedNotice(r: StagedScenes): string {
  return `Сцен без этапа: ${r.moved} — помещены в этап «${r.stage.title}»`;
}

/**
 * Renames a stage (card 8.6). An empty or the same name does not apply.
 *
 * @param s - The scenario.
 * @param stage - The stage id.
 * @param title - The new name.
 * @returns The new scenario or `null`.
 */
export function renameStage(s: Scenario, stage: string, title: string): Scenario | null {
  const t = title.trim();
  const stages = s.stages ?? [];
  const i = stages.findIndex((x) => x.id === stage);
  if (!t || i < 0 || stages[i].title === t) return null;
  const list = stages.slice();
  list[i] = { ...list[i], title: t };
  return { ...s, stages: list };
}

/** What deleting a stage did: where its scenes went, for the message of card 8.19. */
export interface StageDeleted {
  scenario: Scenario;
  /** The stage the scenes moved to; `undefined` — the last stage went and the scenario has none now. */
  to?: string;
  /** How many scenes moved, over every device. */
  moved: number;
}

/**
 * Deletes a stage (decision Э7-3, card 8.19). Its scenes on every device go to the end of the previous stage, for
 * the first stage to the start of the next one; the order of scenes is kept. When the last stage goes, the
 * scenario has no stages and the scenes lose `stage`.
 *
 * @param s - The scenario.
 * @param stage - The stage id.
 * @returns The new scenario and where the scenes went, or `null` for an unknown stage.
 */
export function deleteStage(s: Scenario, stage: string): StageDeleted | null {
  const stages = s.stages ?? [];
  const i = stages.findIndex((x) => x.id === stage);
  if (i < 0) return null;
  const rest = stages.filter((x) => x.id !== stage);
  const target = rest.length === 0 ? undefined : (i > 0 ? stages[i - 1] : stages[i + 1]).id;
  const toStart = i === 0;
  let moved = 0;
  const variants: Variant[] = s.variants.map((v) => {
    const mine = v.scenes.filter((x) => x.stage === stage);
    moved += mine.length;
    if (target === undefined) {
      return { ...v, scenes: v.scenes.map(({ stage: _drop, ...x }) => x) };
    }
    if (mine.length === 0) return v;
    const others = v.scenes.filter((x) => x.stage !== stage);
    const shifted = mine.map((x) => ({ ...x, stage: target }));
    const inTarget = others.map((x, k) => ({ x, k })).filter(({ x }) => x.stage === target);
    let at: number;
    if (inTarget.length === 0) at = indexFor({ ...s, stages: rest }, others, { stage: target });
    else at = toStart ? inTarget[0].k : inTarget[inTarget.length - 1].k + 1;
    const scenes = others.slice();
    scenes.splice(at, 0, ...shifted);
    return { ...v, scenes };
  });
  const scenario: Scenario = { ...s, variants };
  if (rest.length === 0) delete scenario.stages;
  else scenario.stages = rest;
  return { scenario, to: target, moved };
}

/**
 * Moves a stage one place up or down in the order of stages.
 *
 * @param s - The scenario.
 * @param stage - The stage id.
 * @param dir - `-1` up, `1` down.
 * @returns The new scenario or `null` at an edge.
 */
export function moveStage(s: Scenario, stage: string, dir: -1 | 1): Scenario | null {
  const stages = s.stages ?? [];
  const i = stages.findIndex((x) => x.id === stage);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= stages.length) return null;
  const list = stages.slice();
  [list[i], list[j]] = [list[j], list[i]];
  return { ...s, stages: list };
}

/**
 * Puts a scene at a place of its own device (card 3.5, «Переместить в этап ▸»): into a stage, in front of a scene
 * or at the end of the stage. A place in another device does not exist: scenes belong to one device. The same place
 * does not apply.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param scene - The scene id.
 * @param place - The place.
 * @returns The new scenario or `null`.
 */
export function placeScene(s: Scenario, device: string, scene: string, place: ScenePlace): Scenario | null {
  const vi = s.variants.findIndex((v) => v.id === device);
  if (vi < 0) return null;
  const v = s.variants[vi];
  const at = v.scenes.findIndex((x) => x.id === scene);
  if (at < 0 || place.before === scene) return null;
  if (place.stage !== undefined && !(s.stages ?? []).some((x) => x.id === place.stage)) return null;
  if (place.before !== undefined) {
    const b = v.scenes.find((x) => x.id === place.before);
    if (!b || b.stage !== place.stage) return null;
  }
  const self = v.scenes[at];
  const others = v.scenes.filter((x) => x.id !== scene);
  const moved: Scene = { ...self };
  if (place.stage === undefined) delete moved.stage;
  else moved.stage = place.stage;
  const scenes = others.slice();
  scenes.splice(indexFor(s, others, place), 0, moved);
  if (scenes.every((x, i) => x === v.scenes[i] || (x.id === v.scenes[i].id && x.stage === v.scenes[i].stage))) return null;
  const variants = s.variants.slice();
  variants[vi] = { ...v, scenes };
  return { ...s, variants };
}

/**
 * The places a scene of a device can be dropped at or inserted at (cards 3.5, 3.10): in front of every scene of the
 * device and at the end of every stage — or of the device in a scenario without stages. The tree draws its lines
 * from them, ↑↓ walk them.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @returns The places in tree order.
 */
export function scenePlaces(s: Scenario, device: string): ScenePlace[] {
  const v = s.variants.find((x) => x.id === device);
  if (!v) return [];
  const stages = s.stages ?? [];
  if (stages.length === 0) return [...v.scenes.map((x) => ({ before: x.id })), {}];
  return stages.flatMap((st) => [
    ...v.scenes.filter((x) => x.stage === st.id).map((x) => ({ stage: st.id, before: x.id })),
    { stage: st.id },
  ]);
}
