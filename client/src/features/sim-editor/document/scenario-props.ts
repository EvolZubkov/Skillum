/**
 * @module features/sim-editor/document/scenario-props
 * @description The edit commands of stage Э4 on the scenario as a whole and its devices (plan Э4, decisions Э4-1,
 * Э4-8, Э4-10, Э4-18 – Э4-20; cards 8.1, 8.2, 9.1, 9.10). The look of the information system and the fonts are
 * `./look`.
 *
 * The kind of the scenario is changed by `./kind` (plan Э7, decision Э7-4). A device changes its preset with its scenes kept:
 * the screen and the pixel density follow the preset, and the checks report screenshots that no longer fit (decision
 * Э4-19); a device title that was the preset's own follows the new preset.
 */
import type { Scenario, ScenarioMeta, Settings, Size, Variant } from "@shared/sim/contract";
import { presetByKey, SCREENSHOT_ELEMENT_ID } from "@shared/sim/presets";
import { patchObject } from "./fields";

/** The properties of `meta` the inspector edits; `undefined` removes one. Title and task are required. */
export type MetaPatch = Partial<Pick<ScenarioMeta, "title" | "task" | "system" | "language">>;

/**
 * The settings the inspector edits: Р1 — time, hints, counters; Р2 (plan Э7, task 3) — the costs of actions, the
 * efficiency threshold, the rating outside routes and «Я закончил». `undefined` removes one.
 */
export type SettingsPatch = Partial<
  Pick<Settings, "normSeconds" | "limitSeconds" | "hints" | "counters" | "costs" | "minEfficiency" | "otherRouteRating" | "finishButton">
>;

/** A share in `(0; 1]`: the efficiency threshold and the rating outside routes. */
export const isShare = (n: number): boolean => Number.isFinite(n) && n > 0 && n <= 1;

/** A cost of an action: a finite number not below zero. */
export const isCost = (n: number): boolean => Number.isFinite(n) && n >= 0;

/** The properties of a device the inspector edits besides its preset. */
export type DevicePatch = Partial<Pick<Variant, "title" | "scale" | "start">>;

/**
 * Changes the title, the task, the system or its language. Title and task cannot be emptied; an empty system or
 * language is not written.
 *
 * @param s - The scenario.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setMeta(s: Scenario, patch: MetaPatch): Scenario | null {
  const p: MetaPatch = { ...patch };
  for (const k of ["title", "task"] as const) {
    if (k in p && !p[k]?.trim()) return null;
  }
  for (const k of ["system", "language"] as const) {
    if (p[k] !== undefined && !p[k]!.trim()) p[k] = undefined;
  }
  return { ...s, meta: patchObject<ScenarioMeta>(s.meta, p) };
}

/**
 * Changes settings of the scenario. The nested `hints` and `counters` are replaced as a whole; settings left empty
 * are not written.
 *
 * @param s - The scenario.
 * @param patch - The settings.
 * @returns The new scenario, or `null` for a negative time, a hint threshold below one step, a negative cost or a
 * share outside `(0; 1]`. A norm above the limit is not refused (card 8.2, problem 2). Empty `costs` are not written;
 * `finishButton: true` is the default and is not written.
 */
export function setSettings(s: Scenario, patch: SettingsPatch): Scenario | null {
  if ((patch.normSeconds ?? 0) < 0 || (patch.limitSeconds ?? 0) < 0) return null;
  if (patch.hints?.afterStalls !== undefined && !(Number.isInteger(patch.hints.afterStalls) && patch.hints.afterStalls >= 1)) return null;
  if (patch.costs && Object.values(patch.costs).some((v) => v !== undefined && !isCost(v))) return null;
  for (const k of ["minEfficiency", "otherRouteRating"] as const) {
    if (patch[k] !== undefined && !isShare(patch[k]!)) return null;
  }
  const p: SettingsPatch = { ...patch };
  if (p.costs) {
    const costs = Object.fromEntries(Object.entries(p.costs).filter(([, v]) => v !== undefined));
    p.costs = Object.keys(costs).length > 0 ? costs : undefined;
  }
  if (p.finishButton === true) p.finishButton = undefined;
  const settings = patchObject<Settings>(s.settings ?? {}, p);
  if (Object.keys(settings).length > 0) return { ...s, settings };
  const { settings: _drop, ...rest } = s;
  return rest;
}

function withDevice(s: Scenario, device: string, fn: (v: Variant) => Variant | null): Scenario | null {
  const i = s.variants.findIndex((v) => v.id === device);
  if (i < 0) return null;
  const next = fn(s.variants[i]);
  if (!next) return null;
  const variants = s.variants.slice();
  variants[i] = next;
  return { ...s, variants };
}

/**
 * Changes the preset of a device (decision Э4-19): the screen, the pixel density and the type follow it, the scenes
 * stay. A title equal to the former preset's title becomes the new preset's.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param key - The preset key.
 * @returns The new scenario or `null` for an unknown or the same preset.
 */
export function setDevicePreset(s: Scenario, device: string, key: string): Scenario | null {
  const preset = presetByKey(key);
  if (!preset) return null;
  return withDevice(s, device, (v) => {
    if (v.preset === key) return null;
    const title = v.title === presetByKey(v.preset)?.title ? preset.title : v.title;
    return { ...v, preset: key, type: preset.type, screen: { ...preset.screen }, dpr: preset.dpr, title };
  });
}

/** What a preset change does to the screenshots of a device (decision Э4-19, card 9.10). */
export interface PresetChange {
  /** The screenshot size now. */
  from: Size;
  /** The screenshot size of the new preset. */
  to: Size;
  /** Scenes whose screenshot will not match the new size. */
  scenes: number;
}

/**
 * The size of the screenshots of a device: its screen times its pixel density.
 *
 * @param v - The device.
 * @returns The size in pixels.
 */
export function shotSize(v: Pick<Variant, "screen" | "dpr">): Size {
  const dpr = v.dpr ?? 1;
  return { w: Math.round(v.screen.w * dpr), h: Math.round(v.screen.h * dpr) };
}

/**
 * What a preset change does to the screenshots of a device. The change is confirmed when a screenshot stops matching
 * (decision Э4-19): a device without scenes, or a preset of the same screenshot size, changes at once.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param key - The new preset key.
 * @returns The sizes and the scenes whose screenshot will not match; `null` for an unknown device or preset.
 */
export function presetChange(s: Scenario, device: string, key: string): PresetChange | null {
  const v = s.variants.find((x) => x.id === device);
  const preset = presetByKey(key);
  if (!v || !preset) return null;
  const from = shotSize(v);
  const to = shotSize(preset);
  const scenes = from.w === to.w && from.h === to.h ? 0 : v.scenes.filter((sc) => {
    const shot = sc.elements?.find((e) => e.id === SCREENSHOT_ELEMENT_ID);
    const m = shot && shot.w === undefined && shot.h === undefined ? s.media.find((x) => x.id === shot.media) : undefined;
    return m !== undefined && (m.w !== to.w || m.h !== to.h);
  }).length;
  return { from, to, scenes };
}

/**
 * Changes the title, the scale limits or the start scene of a device. The title is required; the start scene is one
 * of the device's scenes; a lower scale limit above the upper one is refused.
 *
 * @param s - The scenario.
 * @param device - The device id.
 * @param patch - The properties.
 * @returns The new scenario or `null`.
 */
export function setDeviceProps(s: Scenario, device: string, patch: DevicePatch): Scenario | null {
  return withDevice(s, device, (v) => {
    if ("title" in patch && !patch.title?.trim()) return null;
    if (patch.start !== undefined && !v.scenes.some((x) => x.id === patch.start)) return null;
    const min = patch.scale?.min;
    const max = patch.scale?.max;
    if (typeof min === "number" && typeof max === "number" && min > max) return null;
    return patchObject<Variant>(v, { ...patch, ...(patch.title !== undefined ? { title: patch.title.trim() } : {}) });
  });
}
