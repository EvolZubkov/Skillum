/**
 * @module shared/sim/presets
 * @description Device presets of a scenario and the empty scenario the editor starts with.
 *
 * A device is a type plus a screen (v2-design.md, subsection 1.3): the preset gives the type, the
 * screen in CSS pixels and the pixel density; the screenshot size is the screen times the DPR. Only
 * desktop presets live here: tablets and phones arrive with step Р5, and until then they do not
 * appear in the code at all (plan of the editor, Р-8).
 *
 * The empty scenario (plan Э2, Э2-12; card 2.1 of the editor wireframe) is a contract-version-3
 * control scenario with one «Монитор WUXGA» device, no scenes, no images and an empty goal. Its
 * start names `scene-1` — the id the first loaded screenshot gets (decision 61) — so the start is
 * right once there is a scene; until then the checks report «нет сцен» rather than a broken start.
 *
 * Pure and framework-free: shared by the editor window and the server.
 */
import { CONTRACT_VERSION, SCENARIO_FORMAT, type Scenario } from "./contract";

/** One device preset. */
export interface DevicePreset {
  /** The `preset` key stored in the scenario. */
  key: string;
  /** The device title the preset gives, e.g. «Монитор WUXGA». */
  title: string;
  type: "desktop";
  /** Screen in CSS pixels. */
  screen: { w: number; h: number };
  /** Pixel density: screenshots are `screen × dpr`. */
  dpr: number;
}

/**
 * Desktop presets in the order of the device list: by screen area, smallest first (decision Э6-8). The
 * five of stage Э2 plus the two laptops of the DevTools list, named by their resolution as the monitors are.
 */
export const DESKTOP_PRESETS: readonly DevicePreset[] = [
  { key: "laptop-wxga", title: "Ноутбук WXGA", type: "desktop", screen: { w: 1280, h: 800 }, dpr: 1 },
  { key: "laptop", title: "Ноутбук", type: "desktop", screen: { w: 1366, h: 768 }, dpr: 1 },
  { key: "laptop-wxga-plus", title: "Ноутбук WXGA+", type: "desktop", screen: { w: 1440, h: 900 }, dpr: 2 },
  { key: "laptop-hd-plus", title: "Ноутбук HD+", type: "desktop", screen: { w: 1536, h: 864 }, dpr: 1.25 },
  { key: "monitor-full-hd", title: "Монитор Full HD", type: "desktop", screen: { w: 1920, h: 1080 }, dpr: 1 },
  { key: "monitor-wuxga", title: "Монитор WUXGA", type: "desktop", screen: { w: 1920, h: 1200 }, dpr: 1 },
  { key: "monitor-qhd", title: "Монитор QHD", type: "desktop", screen: { w: 2560, h: 1440 }, dpr: 1 },
];

/**
 * The id of the element that holds a scene's screenshot: a loaded screenshot becomes a scene whose element `bg`
 * shows it at 0, 0 (decision 61). The checks compare it with the device's screen (decision Э4-19).
 */
export const SCREENSHOT_ELEMENT_ID = "bg";

/** The preset a new scenario's device starts from (card 2.1). */
export const DEFAULT_PRESET_KEY = "monitor-wuxga";

/** Default scale limits of a device: 60 % and 150 % (subsection 1.3). */
export const DEFAULT_SCALE = { min: 0.6, max: 1.5 } as const;

/**
 * Find a preset by its key.
 *
 * @param key The `preset` value of a device.
 * @returns The preset, or `undefined` for `custom` and unknown keys.
 */
export function presetByKey(key: string): DevicePreset | undefined {
  return DESKTOP_PRESETS.find((p) => p.key === key);
}

/** What a new scenario is created with. */
export interface EmptyScenarioInit {
  /** Scenario title: the window title of the editor. */
  title: string;
  /** Task text for the participant: the question's prompt. */
  task: string;
}

/**
 * The scenario a new «Сценарий» question opens with in the editor.
 *
 * @param init Title and task.
 * @returns A scenario of contract version 3 without scenes and goal checks: whether its runs are
 *   graded is the test's decision (step П4б), so the file carries no kind.
 */
export function emptyScenario(init: EmptyScenarioInit): Scenario {
  const preset = presetByKey(DEFAULT_PRESET_KEY)!;
  return {
    format: SCENARIO_FORMAT,
    version: CONTRACT_VERSION,
    meta: { title: init.title, task: init.task },
    media: [],
    fields: [],
    operations: [],
    goal: { checks: [] },
    variants: [{
      id: preset.key,
      title: preset.title,
      preset: preset.key,
      type: preset.type,
      screen: { ...preset.screen },
      dpr: preset.dpr,
      scale: { ...DEFAULT_SCALE },
      start: "scene-1",
      scenes: [],
    }],
  } as Scenario;
}
