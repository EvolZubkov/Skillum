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
 * 4. None fits. A device is played anyway: a device too small for the area, shown at its upper limit,
 *    is preferred (the largest of them) — nothing scrolls; otherwise the device that is least below its
 *    lower limit, shown at that limit with the player area scrolling (Э6-11).
 *
 * The narrow window (PLAN_sim_narrow_screen.md, Н-1, Н-2, Н-19; player-screens.md, card 2.1): when the free
 * width is below the lower limit of EVERY computer device, a participant's run would scroll sideways, so
 * the player shows the stub «Это задание выполняется на большом экране» instead ({@link narrowScreen}).
 * Only the width counts — a low window still scrolls vertically, as above.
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

/** A window too narrow for every device of a scenario. */
export interface NarrowScreen {
  /** The free width under the scene the narrowest device needs, CSS pixels, rounded up. */
  need: number;
}

/** Tolerance of the limit comparison: a width exactly at the limit fits. */
const EPSILON = 1e-9;

/**
 * Whether the free width under the scene is too narrow for every computer device of a scenario.
 *
 * @param scenario  The scenario of version 3.
 * @param areaWidth The free width under the scene: the player container without its padding.
 * @returns The width needed, or `null` when some device fits, a device has no lower limit, the scenario
 *          has no computer device or the width is not measured (0: the player then waits, Н-16).
 */
export function narrowScreen(scenario: Pick<Scenario, "variants">, areaWidth: number): NarrowScreen | null {
  if (!(areaWidth > 0)) return null;
  const devices = scenario.variants.filter((v) => v.type === "desktop");
  if (!devices.length) return null;
  let need = Infinity;
  for (const v of devices) {
    const { min } = limitsOf(v);
    if (min === null) return null;
    need = Math.min(need, v.screen.w * min);
  }
  return areaWidth + EPSILON >= need ? null : { need: Math.ceil(need - EPSILON) };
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
