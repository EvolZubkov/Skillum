/**
 * @module features/sim-editor/recording/import-target
 * @description The scenario a recording is imported into, plan of the recording import, stage И2, task Р17 (decision
 * 6; cards 19.42, 19.44): what the analysis and the plan need of it.
 *
 * - **Into a scenario or a new one.** A scenario with at least one scene that has an image is a scenario to import
 *   into; an empty one (the start screen) is a new scenario: the recording makes its own device.
 * - **Devices.** Each device by its screen, CSS px: a part of the recording with the same screen goes into it.
 * - **Scenes to compare with.** The scenes of the device the frames go into, with the fingerprints of their images and
 *   their zones: a frame that shows one of them is its candidate, a click on one of its zones is that zone. The zones
 *   are brought to the pixels of the frames by the ratio of the scales. Also its hidden elements with an image: a
 *   fragment that shows one of them is that element (task Р23).
 * - **Finals, routes, names, fields, stages.** The scenes with «Завершить прогон» on entry, the names of the routes (a
 *   new route takes a free name), the names of the scenes, the count of the fields, the stages: new scenes go to the
 *   end of the stage the author picks, by default the stage of the last scene of the device.
 */
import { boundsOf } from "@shared/sim/geometry";
import type { FieldDef, Reactions, Scenario, Scene, Variant } from "@shared/sim/contract";
import { BACKGROUND_ELEMENT_ID } from "../document/commands";
import { decodeInBrowser, type FrameDecoder } from "./analyse";
import { fingerprint, type Pixels } from "./compare";
import type { ExistingDevice, ExistingScenario } from "./plan";
import type { ExistingScene, ScenarioField, ScenarioLayer, ScenarioScroll, ScenarioZone } from "./roles";

/** The scenario a recording is imported into. */
export interface ImportTarget {
  /** What the plan needs. */
  scenario: ExistingScenario;
  /** The stages of the scenario, in their order. */
  stages: { id: string; title: string }[];
  /** The devices, for the comparison of the frames. */
  variants: readonly Variant[];
  /** The images by media id: their addresses. */
  media: ReadonlyMap<string, string>;
  /** The images by media id: their own sizes, for an element without its own (task Р23). */
  sizes?: ReadonlyMap<string, { w: number; h: number }>;
  /** The fields of the scenario, by id: a typed text on a place of one of them is that field (Р20). */
  fields: ReadonlyMap<string, FieldDef>;
}

/** The image of a scene: the media of its background element, or null. */
export function sceneImage(scene: Scene): string | null {
  return scene.elements?.find((e) => e.id === BACKGROUND_ELEMENT_ID)?.media ?? null;
}

/** The first scene reactions lead to without a condition: «Иначе» or the branch without one; null — none. */
function gotoOf(r: Reactions): string | null {
  const open = r.branches?.find((b) => b.when === undefined)?.effects ?? r.otherwise;
  for (const e of open ?? []) if ("goto" in e) return e.goto;
  return null;
}

/** Whether reactions end the run: «Завершить прогон» in any branch. */
function finishes(r: Reactions | undefined): boolean {
  const all = [...(r?.otherwise ?? []), ...(r?.branches ?? []).flatMap((b) => b.effects)];
  return all.some((e) => "finish" in e);
}

/**
 * The scenario as an import target, or null for a scenario without scene images — a new one.
 *
 * @param s - The scenario of the editor.
 * @returns The target.
 */
export function importTarget(s: Scenario): ImportTarget | null {
  const scenes = s.variants.flatMap((v) => v.scenes);
  if (!scenes.some((x) => sceneImage(x))) return null;
  const sceneNames = new Map<string, string>();
  const finals: string[] = [];
  for (const v of s.variants) {
    for (const x of v.scenes) {
      sceneNames.set(x.id, x.title?.trim() || x.id);
      if (finishes(x.onEnter)) finals.push(x.id);
    }
  }
  return {
    scenario: {
      devices: s.variants.map((v) => ({ id: v.id, name: v.title, scene: { ...v.screen } })),
      finals,
      routes: s.variants.flatMap((v) => (v.routes ?? []).map((r) => r.title)),
      sceneNames,
      fieldCount: s.fields?.length ?? 0,
      sceneKeys: new Map(s.variants.flatMap((v) => v.scenes.map((x) => [x.id, (x.keys ?? []).map((b) => b.keys)]))),
    },
    stages: (s.stages ?? []).map((x) => ({ id: x.id, title: x.title })),
    variants: s.variants,
    media: new Map(s.media.map((m) => [m.id, m.file])),
    sizes: new Map(s.media.map((m) => [m.id, { w: m.w, h: m.h }])),
    fields: new Map((s.fields ?? []).map((f) => [f.id, f])),
  };
}

/**
 * The devices of a new scenario (task Р18): the empty device it starts with takes the frames of its screen.
 *
 * @param s - The scenario of the editor.
 * @returns The devices.
 */
export function newScenarioDevices(s: Scenario): ExistingDevice[] {
  return s.variants.map((v) => ({ id: v.id, name: v.title, scene: { ...v.screen } }));
}

/**
 * The device a screen goes into without a choice: the one with the same screen.
 *
 * @param target - The target.
 * @param screen - The screen of the frames, CSS px.
 * @returns The device, or null.
 */
export function deviceFor(target: ImportTarget, screen: { w: number; h: number }): Variant | null {
  return target.variants.find((v) => Math.abs(v.screen.w - screen.w) <= 1 && Math.abs(v.screen.h - screen.h) <= 1)
    ?? null;
}

/**
 * The stage new scenes go to by default: that of the last scene of the device, else the first stage.
 *
 * @param target - The target.
 * @param device - The device, or null.
 * @returns The stage id, or null without stages.
 */
export function defaultStage(target: ImportTarget, device: Variant | null): string | null {
  const last = device ? [...device.scenes].reverse().find((x) => x.stage) : undefined;
  return last?.stage ?? target.stages[0]?.id ?? null;
}

/** Options of {@link existingScenes}, for the tests. */
export interface ExistingOptions {
  decode?: FrameDecoder;
  /** Reads an image by its address. */
  read?: (url: string) => Promise<Uint8Array | null>;
}

/** Reads an image by its address in the browser. */
async function readInBrowser(url: string): Promise<Uint8Array | null> {
  try {
    const r = await fetch(url, { credentials: "same-origin" });
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/**
 * The scenes of a device to compare the frames with: their fingerprints and zones. A scene whose image does not read
 * is left out: nothing is compared with it.
 *
 * @param target - The target.
 * @param device - The device.
 * @param dpr - The scale of the frames: the zones are brought to their pixels.
 * @param o - The decoder and the reader, for the tests.
 * @returns The scenes.
 */
export async function existingScenes(
  target: ImportTarget,
  device: Variant,
  dpr: number,
  o: ExistingOptions = {},
): Promise<ExistingScene[]> {
  const decode = o.decode ?? decodeInBrowser;
  const read = o.read ?? readInBrowser;
  const k = dpr / (device.dpr ?? 1);
  const out: ExistingScene[] = [];
  for (const scene of device.scenes) {
    const media = sceneImage(scene);
    const url = media ? target.media.get(media) : undefined;
    if (!url) continue;
    const bytes = await read(url);
    let px: Pixels | null = null;
    try {
      px = bytes ? await decode(bytes) : null;
    } catch {
      px = null;
    }
    if (!px) continue;
    const got = px;
    const zones: ScenarioZone[] = (scene.zones ?? []).filter((z) => !z.in).map((z) => {
      const b = boundsOf(z);
      return {
        id: z.id,
        name: z.title?.trim() || z.id,
        ...(z.element ? { element: z.element } : {}),
        rect: { x: Math.round(b.x * k), y: Math.round(b.y * k), w: Math.round(b.w * k), h: Math.round(b.h * k) },
        goto: gotoOf(z),
      };
    });
    const scale = (b: { x: number; y: number; w: number; h: number }) =>
      ({ x: Math.round(b.x * k), y: Math.round(b.y * k), w: Math.round(b.w * k), h: Math.round(b.h * k) });
    const fields: ScenarioField[] = [];
    for (const pl of scene.fields ?? []) {
      const def = target.fields.get(pl.field);
      if (!def || (def.kind ?? "text") !== "text" || pl.element || pl.w === undefined || pl.h === undefined) continue;
      const rect = scale({ x: pl.x ?? 0, y: pl.y ?? 0, w: pl.w, h: pl.h });
      fields.push({ id: pl.field, name: def.title?.trim() || pl.field, rect });
    }
    // Its hidden elements with an image, read when a fragment is compared with one (task Р23).
    const layers: ScenarioLayer[] = [];
    for (const e of (scene.elements ?? []).slice(1)) {
      if (!e.hidden || !e.media || e.scroll !== undefined) continue;
      const url = target.media.get(e.media);
      const size = target.sizes?.get(e.media);
      const w = e.w ?? size?.w;
      const h = e.h ?? size?.h;
      if (!url || w === undefined || h === undefined) continue;
      let once: Promise<Pixels | null> | null = null;
      const pixels = () => (once ??= (async () => {
        try {
          const b = await read(url);
          return b ? await decode(b) : null;
        } catch {
          return null;
        }
      })());
      layers.push({ id: e.id, rect: scale({ x: e.x, y: e.y, w, h }), pixels });
    }
    // Its scrolling elements: a series over one of them is that element (task Р27).
    const scrolls: ScenarioScroll[] = (scene.elements ?? []).flatMap((e) => (e.scroll && e.w !== undefined
      && e.h !== undefined ? [{ id: e.id, axis: e.scroll, rect: scale({ x: e.x, y: e.y, w: e.w, h: e.h }) }] : []));
    out.push({ key: scene.id, print: fingerprint(got), pixels: async () => got, zones, fields, layers, scrolls });
  }
  return out;
}
