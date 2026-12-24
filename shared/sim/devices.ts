/**
 * @module shared/sim/devices
 * @description Which device of a scenario a participant plays, and at what scale (v2-design.md,
 * subsection 1.3; exchange-format.md, section 4; PLAN_sim_e6_model.md, decisions Э6-9 — Э6-12).
 *
 * The scale of a device is how many times its screen in CSS pixels is enlarged to fill the free area
 * under the scene: one factor on both axes, the rest of one side is margin. It is measured against the
 * CSS screen, not the screenshot, so a DPR 2 device shown at its own size has scale 1 — its text is as
 * readable as on the real screen; the screenshot is drawn at `scale / dpr`.
 *
 * The choice is made once, when the run starts (Э6-9):
 *
 * 1. Candidates are the devices of the participant's way of control. Until step Р5 every device is a
 *    computer, and a participant with a touch screen and no mouse gets one too: a touch works as a
 *    click (Э6-10).
 * 2. A device fits when its scale for the area lies within its limits.
 * 3. Of those that fit — the largest screen by area; on a tie — the first in the «Устройства» order.
 * 4. None fits. The stub «На такое устройство сценарий не рассчитан» is a step Р5 matter (Э6-12), so
 *    a device is played anyway: a device too small for the area, shown at its upper limit, is preferred
 *    (the largest of them) — nothing scrolls; otherwise the device that is least below its lower limit,
 *    shown at that limit with the player area scrolling (Э6-11).
 *
 * Pure and framework-free: the same choice in the web player and in the package.
 */
import type { Scenario, Size, Variant } from "./contract";

/** Default scale limits of a device (subsection 1.3). */
export const DEFAULT_LIMITS = { min: 0.6, max: 1.5 } as const;

/** Scale limits as a device states them; `null` — no limit. */
export interface ScaleLimits {
  min: number | null;
  max: number | null;
}

/** How a device is shown in an area. */
export interface DeviceFit {
  /** The device id (`variants[].id`). */
  deviceId: string;
  /** The scale its screen would need to fill the area. */
  fit: number;
  /** The scale it is shown at: `fit` held within the limits. */
  scale: number;
  /** `fit` lies within the limits. */
  fits: boolean;
  /** Shown at the lower limit and larger than the area: the player area scrolls. */
  scroll: boolean;
}

/**
 * The limits of a device with the defaults filled in.
 *
 * @param variant The device.
 * @returns Its limits; an emptied limit stays `null`.
 */
export function limitsOf(variant: Pick<Variant, "scale">): ScaleLimits {
  const s = variant.scale;
  return {
    min: s?.min === undefined ? DEFAULT_LIMITS.min : s.min,
    max: s?.max === undefined ? DEFAULT_LIMITS.max : s.max,
  };
}

/**
 * The scale a screen needs to fill an area whole.
 *
 * @param screen The device screen in CSS pixels.
 * @param area The free area under the scene, in CSS pixels.
 * @returns The factor; 0 for an empty screen or area.
 */
export function fitScale(screen: Size, area: Size): number {
  if (screen.w <= 0 || screen.h <= 0 || area.w <= 0 || area.h <= 0) return 0;
  return Math.min(area.w / screen.w, area.h / screen.h);
}

/**
 * How a device is shown in an area.
 *
 * @param variant The device.
 * @param area The free area under the scene.
 * @returns Its fit, the shown scale and whether the area scrolls.
 */
export function deviceFit(variant: Pick<Variant, "id" | "screen" | "scale">, area: Size): DeviceFit {
  const { min, max } = limitsOf(variant);
  const fit = fitScale(variant.screen, area);
  const low = min !== null && fit < min;
  const high = max !== null && fit > max;
  const scale = low ? min! : high ? max! : fit;
  return { deviceId: variant.id, fit, scale, fits: !low && !high, scroll: low };
}

/**
 * The device a participant plays in the given area.
 *
 * @param scenario The scenario of version 3.
 * @param area The free area under the scene: the window without the player bar.
 * @returns The chosen device and how it is shown; `null` for a scenario without devices.
 */
export function chooseDevice(scenario: Pick<Scenario, "variants">, area: Size): DeviceFit | null {
  const devices = scenario.variants.filter((v) => v.type === "desktop");
  if (!devices.length) return null;
  const fits = devices.map((v) => ({ v, f: deviceFit(v, area), size: v.screen.w * v.screen.h }));
  const largest = (list: typeof fits) => list.reduce((best, x) => (x.size > best.size ? x : best));
  const ok = fits.filter((x) => x.f.fits);
  if (ok.length) return largest(ok).f;
  const capped = fits.filter((x) => !x.f.scroll);
  if (capped.length) return largest(capped).f;
  // Every device is below its lower limit: the one nearest to it scrolls least.
  return fits.reduce((best, x) => (x.f.fit / x.f.scale > best.f.fit / best.f.scale ? x : best)).f;
}
