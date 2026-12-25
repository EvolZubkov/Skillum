/**
 * @module shared/sim/variant
 *
 * The scenario as ONE device plays it: the common part merged with one device (`variants[]`)
 * into a flat view — what the engine, the player, the cover and the analytics read.
 *
 * A scenario may have several devices (stage Э6): which one a participant plays is chosen by
 * `shared/sim/devices` when the run starts, and the view is of that one; without a choice — of the
 * first. The view is derived, never stored and never sent anywhere.
 *
 * Pure and framework-free.
 */
import type {
  ConsoleDef, Device, FieldDef, FontDef, Goal, Look, MediaItem, MenuDef, OperationDef, Route, Scenario, ScenarioMeta, Scene,
  Settings, Size, StageDef, Variant,
} from "./contract";
import { asScenario, ScenarioReadError, type ScenarioInput } from "./upgrade";
import { scenarioHasGoal } from "./goal";

/** The device type every scenario of this version is laid out for. */
export const DEFAULT_DEVICE: Device = "desktop";

/** A scenario flattened to one device. */
export interface PlayableScenario {
  /**
   * Step П4б: the scenario has a goal (`scenarioHasGoal`) — what a graded run is judged by. Whether
   * a run IS judged is the test's decision (`RunOptions.judged`); the stored `kind` is not read.
   */
  hasGoal: boolean;
  /** The type of the device. */
  device: Device;
  /** The id of the device (`variants[].id`). */
  deviceId: string;
  meta: ScenarioMeta;
  settings: Settings;
  look: Look;
  fonts: FontDef[];
  media: MediaItem[];
  fields: FieldDef[];
  operations: OperationDef[];
  /** Menu descriptions (stage Э6); placed on scenes by `scene.menus`. */
  menus: MenuDef[];
  /** Console descriptions (stage К1); placed on scenes by `scene.consoles`. */
  consoles: ConsoleDef[];
  goal: Goal | null;
  stages: StageDef[];
  /** The device screen in CSS pixels. */
  screen: Size;
  /** Its pixel density. */
  dpr: number;
  /** The scene size: the screen × DPR. */
  stage: Size;
  /** Scale limits; `null` — no limit. */
  scale: { min: number | null; max: number | null };
  start: string;
  scenes: Scene[];
  routes: Route[];
}

/** Default scale limits (exchange-format.md, section 4). */
export const DEFAULT_SCALE = { min: 0.6, max: 1.5 };

const views = new WeakMap<Scenario, Map<string, PlayableScenario>>();

/** Is the value a flattened view already? */
export function isPlayable(value: unknown): value is PlayableScenario {
  return typeof value === "object" && value !== null
    && typeof (value as { deviceId?: unknown }).deviceId === "string"
    && Array.isArray((value as { scenes?: unknown }).scenes);
}

/** The scene size of a device: its screen × DPR. */
export function stageOf(variant: Variant): Size {
  const dpr = variant.dpr ?? 1;
  return { w: Math.round(variant.screen.w * dpr), h: Math.round(variant.screen.h * dpr) };
}

/**
 * The scenario as the given device plays it.
 *
 * @param input A scenario of version 3, or a view (returned as it is).
 * @param deviceId The device; absent — the first one.
 * @throws ScenarioReadError when the scenario is not of version 3 or has no such device.
 */
export function playable(input: ScenarioInput | PlayableScenario, deviceId?: string): PlayableScenario {
  if (isPlayable(input)) return input;
  const scenario = asScenario(input);
  const variant = deviceId === undefined ? scenario.variants[0] : scenario.variants.find((v) => v.id === deviceId);
  if (!variant) throw new ScenarioReadError(`В сценарии нет устройства ${deviceId ?? ""}`.trim());
  let byDevice = views.get(scenario);
  const known = byDevice?.get(variant.id);
  if (known) return known;
  const view: PlayableScenario = {
    hasGoal: scenarioHasGoal(scenario),
    device: variant.type,
    deviceId: variant.id,
    meta: scenario.meta,
    settings: scenario.settings ?? {},
    look: scenario.look ?? {},
    fonts: scenario.fonts ?? [],
    media: scenario.media,
    fields: scenario.fields ?? [],
    operations: scenario.operations ?? [],
    menus: scenario.menus ?? [],
    consoles: scenario.consoles ?? [],
    goal: scenario.goal ?? null,
    stages: scenario.stages ?? [],
    screen: { ...variant.screen },
    dpr: variant.dpr ?? 1,
    stage: stageOf(variant),
    scale: {
      min: variant.scale?.min === undefined ? DEFAULT_SCALE.min : variant.scale.min,
      max: variant.scale?.max === undefined ? DEFAULT_SCALE.max : variant.scale.max,
    },
    start: variant.start,
    scenes: variant.scenes,
    routes: variant.routes ?? [],
  };
  if (!byDevice) {
    byDevice = new Map();
    views.set(scenario, byDevice);
  }
  byDevice.set(variant.id, view);
  return view;
}
