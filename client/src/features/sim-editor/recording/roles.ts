/**
 * @module features/sim-editor/recording/roles
 * @description The roles the analysis proposes for the frames of a recording, plan of the recording import, stage И1,
 * task Р6 (decisions 3 and 4, cards 19.19–19.21, 19.24, 19.29, 19.38). Only roles and rectangles: the layer and the
 * scrolled element themselves are made by stages И3 and И4.
 *
 * Every frame gets one role at its first visit, in the order of the pass (`./visits`); a return keeps the role of its
 * frame. The rules, first that applies:
 *
 * 1. **Пропустить** — the frame has no file in the archive or is not a PNG (decision 10).
 * 2. **Прокрутка** — a frame of a wheel series: frames shot by `scroll` right after a `wheel` of the previous visit.
 *    The series with the frame it started on goes through the stitching core of step 10 (`media/stitch.ts`); a series
 *    whose frames do not move is no series, and its frames are skipped (card 19.38). An area the author set (task Р25)
 *    replaces the found one: the seams are searched again inside it, and nothing moving there makes the series still.
 * 3. **Новая сцена** with a report line — a window of the target reached out of the frame (`overflow`, card 19.24).
 * 4. **Кандидат на замену** in the scene of the previous frame — a foreign window covers the frame (`obscured`): the
 *    foreign window does not go into the scenario (card 19.24).
 * 5. **Фрагмент на сцену** by the window — the recorder passed a `menu`, `popup` or `dialog` wholly inside the frame,
 *    and the rest of the frame is the screen it opened over (card 19.24). A `tooltip` gives no fragment.
 * 6. **Кандидат на замену** — the same size as an earlier scene and a difference of no more than a quarter of the frame
 *    (decision 4, `./compare`).
 * 7. **Фрагмент на сцену** by the dimming — outside one closed frame the frame is the previous screen darkened by one
 *    share, inside it is new content: a window drawn inside the page (decision 3, card 19.29).
 * 8. **Новая сцена** otherwise.
 *
 * A fragment keeps the frame the analysis found beside the one the author fitted (stage И3, task Р21): the found one is
 * searched against the screen the fragment opened over, whether the author chose the role or not.
 *
 * **A layer the scenario has** (stage И3, task Р23): a fragment over a scene of the scenario whose hidden element shows
 * the same picture at the same place is that element — the import makes no new one and uploads nothing.
 *
 * **A scrolling element the scenario has** (stage И4, task Р27): a series that starts on a candidate of a scene of the
 * scenario, whose scrolling element of the same axis covers most of the scrolled area, is that element — the import
 * makes no panorama and uploads no tiles; the zones of the clicks inside the area lie in it.
 *
 * Candidates and fragments belong only to scenes started earlier, of the same size; on an import into an existing
 * scenario also to the scenes of its device, passed in by the caller.
 *
 * **The author's choices** (task Р15, cards 19.19–19.23): a role the author chose in the import window comes before the
 * rules, except for a frame that does not decode; a scene is named by the frame that starts it ({@link SceneKey}),
 * since the indices of the scenes move when a role changes. The frame used in a scene («Использовать в сцене») is set
 * after the default image. The fingerprints of the frames may be kept between runs, so a change of a role does not
 * decode every frame again.
 */
import { analyseSeries, fitSeams, type Seam } from "../media/stitch";
import { boundaryAround } from "./actions";
import type { ScrollAxis } from "@shared/sim/contract";
import {
  CELL,
  cellRegions,
  closestScene,
  defaultImage,
  difference,
  fingerprint,
  type Difference,
  type Fingerprint,
  type Pixels,
  type Rect,
  type SceneSample,
} from "./compare";
import type { RecFrame, Recording } from "./schema";
import type { Passage, Visit } from "./visits";

/** A scene a frame can belong to: one the recording starts, or one of the existing scenario. */
export type SceneRef = { kind: "new"; index: number } | { kind: "existing"; key: string };

/**
 * Where the frame of a fragment comes from (card 19.29): the recorder's window, the dimming, a closed boundary inside a
 * difference almost the whole frame, that whole difference when no boundary is found (`wide`), the box of a smaller
 * difference, or the centre of the frame when nothing differs; `author` — the author fitted it (task Р21).
 */
export type FragmentSource = "window" | "dim" | "boundary" | "wide" | "difference" | "center" | "author";

/**
 * The frame of a fragment the analysis found, kept beside the one the author fitted: «Вернуть найденную рамку» puts it
 * back, the line under the numbers says where it came from (task Р21, cards 19.24, 19.29, 19.43).
 */
export interface FoundFrame {
  rect: Rect;
  source: Exclude<FragmentSource, "author">;
  /** The kind of the recorder's window (`menu`, `popup`, `dialog`), by `window`. */
  window?: string;
  /** The number of regions of the difference, by `difference`; 0 — many. */
  regions?: number;
}

/** A difference covering at least this share of the frame is «almost the whole frame» (card 19.29). */
const WIDE_DIFFERENCE = 0.5;

/** The role of one frame. */
export type FrameRole =
  /** The frame starts the scene `index` of {@link Roles.scenes}. */
  | { kind: "scene"; index: number }
  /** The frame is another shot of an earlier scene; `difference` is from the scene's frame it is closest to. */
  | { kind: "candidate"; scene: SceneRef; difference: Difference; obscured: boolean }
  /** A part of the frame is a layer over an earlier scene. */
  | {
    kind: "fragment"; scene: SceneRef; rect: Rect; source: FragmentSource; found: FoundFrame;
    /** The hidden element of a scene of the scenario that shows the same: no new element (task Р23). */
    layer?: string;
  }
  /** The frame is part of the wheel series `series` of {@link Roles.series}. */
  | { kind: "scroll"; series: number }
  /** The frame does not go into the scenario. */
  | { kind: "skip"; reason: "broken" | "no-scroll" | "author" };

/** A scene of the recording. */
export interface RecScene {
  index: number;
  /** The frame that starts it. */
  first: number;
  /** Its frames: the first, then the candidates, in the order of the pass. */
  frames: number[];
  /** The frame its image is taken from by default (card 19.21). */
  image: number;
}

/** A wheel series that stitches (card 19.38). */
export interface RecSeries {
  index: number;
  /** The frame the series started on: it keeps its own role. */
  start: number;
  /** The frames of the series after the start, in the order of the pass. */
  frames: number[];
  /**
   * The frames the panorama is stitched from, in its order: the start and the frames, unless the author reordered them
   * or took some out in the stitching window (task Р26, card 19.39). `seams` join its neighbours.
   */
  stitch: number[];
  axis: ScrollAxis;
  /** The scrolled area on the start frame: the one the author set (task Р25, card 19.38), else the found one. */
  area: Rect;
  /** The area the analysis found; «Вернуть найденную область» brings it back. */
  found: Rect;
  seams: Seam[];
  /** A seam no shift fits: the panorama has a gap. */
  gap: boolean;
  /** Nothing moved inside the area the author set: the series makes no panorama until the area is fitted. */
  still: boolean;
  /** The scrolling element of the scene of the scenario the series is (task Р27): no new element, no tiles. */
  element?: string;
}

/** What the author did to a wheel series in the stitching window (task Р26, card 19.39), by frame. */
export interface SeriesEdit {
  /** The frames in the order of the list, those out of the stitch too. */
  order: number[];
  /** The frames out of the stitch. */
  off: number[];
  /** The shifts the author set, by the pair of frames «a>b». */
  manual: Record<string, number>;
  /** The frames the author dragged. */
  pinned: number[];
}

/** Facts for the report. */
export type RoleNote =
  /** A window reached out of the frame: the frame is a new scene. */
  | { kind: "overflow"; frame: number }
  /** The frame has no file or is not a PNG. */
  | { kind: "broken"; frame: number }
  /** The wheel did not move anything: the series frames are skipped. */
  | { kind: "no-scroll"; frames: number[] }
  /** The author skipped the frame (card 19.20). */
  | { kind: "skipped"; frame: number };

/** The result of {@link assignRoles}. */
export interface Roles {
  /** The role of every frame by id. */
  roles: Map<number, FrameRole>;
  scenes: RecScene[];
  series: RecSeries[];
  notes: RoleNote[];
  /** The scene each visit shows, by visit index; null before the first scene (a skipped first frame). */
  visitScene: (SceneRef | null)[];
}

/** An existing scene of the scenario a frame may be a candidate or a fragment of. */
export interface ExistingScene {
  key: string;
  print: Fingerprint;
  /** Its image, for the edges of a dimmed window. */
  pixels: () => Promise<Pixels | null>;
  /** Its zones, in pixels of its image (decision 6): a click on one of them gives no new zone. */
  zones?: readonly ScenarioZone[];
  /** Its places of text fields, in pixels of its image: typing into one of them gives no new field (Р20). */
  fields?: readonly ScenarioField[];
  /** Its hidden elements with an image: a fragment that shows the same is one of them (task Р23). */
  layers?: readonly ScenarioLayer[];
  /** Its scrolling elements: a series on the scene whose area one of them covers is that element (task Р27). */
  scrolls?: readonly ScenarioScroll[];
}

/** A scrolling element of a scene of the scenario (task Р27). */
export interface ScenarioScroll {
  id: string;
  axis: ScrollAxis;
  /** Its frame, in pixels of the frames. */
  rect: Rect;
}

/** The share of the smaller of the frame and the area they must share for a series to be the element (task Р27). */
const SCROLL_COVER = 0.5;

/**
 * The scrolling element of the scenario a series is (task Р27): one of the same axis whose frame shares at least half
 * of the smaller of the two with the area of the series.
 *
 * @param scrolls - The scrolling elements of the scene.
 * @param s - The series.
 * @returns Its id, or undefined.
 */
export function scrollOfScenario(scrolls: readonly ScenarioScroll[], s: Pick<RecSeries, "axis" | "area">):
  string | undefined {
  const a = s.area;
  return scrolls.find((e) => {
    const r = e.rect;
    const w = Math.min(a.x + a.w, r.x + r.w) - Math.max(a.x, r.x);
    const h = Math.min(a.y + a.h, r.y + r.h) - Math.max(a.y, r.y);
    return e.axis === s.axis && w > 0 && h > 0 && w * h >= SCROLL_COVER * Math.min(a.w * a.h, r.w * r.h);
  })?.id;
}

/** A hidden element of a scene of the scenario. */
export interface ScenarioLayer {
  id: string;
  /** Its place, in pixels of the frames. */
  rect: Rect;
  /** Its image, of any size: it is compared stretched over `rect`; null when it does not read. */
  pixels: () => Promise<Pixels | null>;
}

/** How far the place of a hidden element may stand from the frame of a fragment, px a side (task Р23). */
const LAYER_SLACK = 4;
/** The mean difference of a channel under which the picture of a hidden element is the same. */
const LAYER_MEAN = 8;

/**
 * Whether the frame shows a hidden element at its place: the place within {@link LAYER_SLACK} of the fragment's frame
 * and, sampled every second pixel, the mean difference of the colour under {@link LAYER_MEAN} (task Р23).
 *
 * @param own - The pixels of the frame.
 * @param rect - The frame of the fragment.
 * @param layer - The hidden element.
 * @returns `true` — the fragment is that element.
 */
export async function sameLayer(own: Pixels, rect: Rect, layer: ScenarioLayer): Promise<boolean> {
  const r = layer.rect;
  if (Math.abs(r.x - rect.x) > LAYER_SLACK || Math.abs(r.y - rect.y) > LAYER_SLACK
    || Math.abs(r.w - rect.w) > LAYER_SLACK || Math.abs(r.h - rect.h) > LAYER_SLACK) return false;
  const px = await layer.pixels();
  if (!px || !px.width || !px.height) return false;
  let sum = 0;
  let n = 0;
  for (let y = 0; y < r.h; y += 2) {
    for (let x = 0; x < r.w; x += 2) {
      const fx = r.x + x;
      const fy = r.y + y;
      if (fx < 0 || fy < 0 || fx >= own.width || fy >= own.height) continue;
      const lx = Math.min(px.width - 1, Math.floor((x * px.width) / r.w));
      const ly = Math.min(px.height - 1, Math.floor((y * px.height) / r.h));
      const a = (fy * own.width + fx) * 4;
      const b = (ly * px.width + lx) * 4;
      sum += Math.abs(own.data[a] - px.data[b]) + Math.abs(own.data[a + 1] - px.data[b + 1])
        + Math.abs(own.data[a + 2] - px.data[b + 2]);
      n += 3;
    }
  }
  return n > 0 && sum / n < LAYER_MEAN;
}

/** A place of a text field on a scene of the scenario. */
export interface ScenarioField {
  /** The id of the field. */
  id: string;
  /** Its title, else its id. */
  name: string;
  rect: Rect;
}

/** A zone of a scene of the scenario. */
export interface ScenarioZone {
  id: string;
  /** Its title, else its id. */
  name: string;
  /** The hidden element it belongs to, if any (task Р23). */
  element?: string;
  /** Its bounds. */
  rect: Rect;
  /** The scene its reaction leads to without conditions, or null. */
  goto: string | null;
}

/** The input of {@link assignRoles}. */
export interface RolesInput {
  rec: Recording;
  passage: Passage;
  /** The pixels of a frame, null when it has no file or does not decode. Called at most a few times a frame. */
  pixels: (frame: number) => Promise<Pixels | null>;
  /** The scenes of the device the frames go into, on an import into an existing scenario. */
  existing?: readonly ExistingScene[];
  /** The roles the author chose, by frame. */
  choices?: ReadonlyMap<number, RoleChoice>;
  /** The frame used in a scene, by the frame that starts the scene. */
  images?: ReadonlyMap<number, number>;
  /** The scrolled areas the author set, by the frame a wheel series starts on (task Р25, card 19.38). */
  areas?: ReadonlyMap<number, Rect>;
  /** The edits of the stitching window, by the frame a wheel series starts on (task Р26, card 19.39). */
  stitches?: ReadonlyMap<number, SeriesEdit>;
  /** The fingerprints of the frames, kept between runs; filled here. */
  prints?: Map<number, Fingerprint | null>;
}

/** A scene as the author names it: by the frame that starts it, or by the key of a scene of the scenario. */
export type SceneKey = { kind: "new"; first: number } | { kind: "existing"; key: string };

/** A role the author chose for a frame (card 19.19). */
export type RoleChoice =
  | { kind: "scene" }
  | { kind: "candidate"; scene: SceneKey }
  | { kind: "fragment"; scene: SceneKey; rect?: Rect }
  | { kind: "scroll" }
  | { kind: "skip" };

/** Windows of the target that make a fragment (card 19.24). */
const FRAGMENT_WINDOWS: ReadonlySet<string> = new Set(["menu", "popup", "dialog"]);

/** The share of the frame small changes outside a window may cover and still leave «the rest of the frame the same». */
const OUTSIDE_SLACK = 0.01;

/** The darkening a dimmed page may have: the share of brightness left. */
const DIM_RANGE = { min: 0.25, max: 0.92 };

/** How far a channel may stray from the darkened scene and still fit, in levels. */
const DIM_TOLERANCE = 3;

/**
 * Propose a role for every frame of a recording.
 *
 * @param input - The description, its pass, access to the pixels and the existing scenes.
 * @returns Roles, scenes, wheel series, the scene of every visit and the report facts.
 */
export async function assignRoles(input: RolesInput): Promise<Roles> {
  const { rec, passage } = input;
  const frames = new Map(rec.frames.map((f) => [f.id, f]));
  const roles = new Map<number, FrameRole>();
  const scenes: RecScene[] = [];
  const series: RecSeries[] = [];
  const notes: RoleNote[] = [];
  const visitScene: (SceneRef | null)[] = [];
  const prints = input.prints ?? new Map<number, Fingerprint | null>();

  const printOf = async (id: number): Promise<Fingerprint | null> => {
    if (!prints.has(id)) {
      const px = await input.pixels(id);
      prints.set(id, px ? fingerprint(px) : null);
    }
    return prints.get(id)!;
  };
  const sceneOfRole = (role: FrameRole | undefined): SceneRef | null => {
    if (!role) return null;
    if (role.kind === "scene") return { kind: "new", index: role.index };
    if (role.kind === "candidate" || role.kind === "fragment") return role.scene;
    if (role.kind === "scroll") return sceneOfRole(roles.get(series[role.series].start));
    return null;
  };
  const scrollOf = await scrollSeries(input, frames, notes, series);

  for (const v of passage.visits) {
    if (v.first) roles.set(v.frame, await withLayer(v.frame, await roleOf(v)));
    const scene = sceneOfRole(roles.get(v.frame));
    visitScene.push(scene ?? (v.index > 0 ? visitScene[v.index - 1] : null));
  }
  // A series that starts on a scene of the scenario may be its scrolling element (task Р27).
  for (const s of series) {
    const r = roles.get(s.start);
    if (r?.kind !== "candidate" || r.scene.kind !== "existing") continue;
    const key = r.scene.key;
    const id = scrollOfScenario((input.existing ?? []).find((e) => e.key === key)?.scrolls ?? [], s);
    if (id) s.element = id;
  }
  chooseImages(rec, scenes);
  for (const s of scenes) {
    const want = input.images?.get(s.first);
    if (want !== undefined && s.frames.includes(want)) s.image = want;
  }
  return { roles, scenes, series, notes, visitScene };

  /** A fragment over a scene of the scenario that shows one of its hidden elements: that element (task Р23). */
  async function withLayer(frame: number, role: FrameRole): Promise<FrameRole> {
    if (role.kind !== "fragment" || role.scene.kind !== "existing") return role;
    const key = role.scene.key;
    const layers = (input.existing ?? []).find((e) => e.key === key)?.layers ?? [];
    if (!layers.length) return role;
    const own = await input.pixels(frame);
    if (!own) return role;
    for (const l of layers) if (await sameLayer(own, role.rect, l)) return { ...role, layer: l.id };
    return role;
  }

  /** The scene a key names, when it is there; a scene of the recording only when started before the frame. */
  function sceneOfKey(key: SceneKey): SceneRef | null {
    if (key.kind === "existing") return (input.existing ?? []).some((e) => e.key === key.key) ? key : null;
    const s = scenes.find((x) => x.first === key.first);
    return s ? { kind: "new", index: s.index } : null;
  }

  /** The role the author chose, or null when it cannot apply (its scene is gone). */
  async function chosenRole(v: Visit, frame: RecFrame, print: Fingerprint, c: RoleChoice): Promise<FrameRole | null> {
    if (c.kind === "skip") {
      notes.push({ kind: "skipped", frame: v.frame });
      return { kind: "skip", reason: "author" };
    }
    if (c.kind === "scene") return newScene(frame);
    if (c.kind === "scroll") {
      const s = scrollOf.get(v.frame);
      return s === undefined || s === null ? null : { kind: "scroll", series: s };
    }
    const ref = sceneOfKey(c.scene);
    if (!ref) return null;
    const behind = ref.kind === "new"
      ? { print: await printOf(scenes[ref.index].first), pixels: () => input.pixels(scenes[ref.index].first) }
      : (() => {
        const e = (input.existing ?? []).find((x) => x.key === ref.key)!;
        return { print: e.print, pixels: e.pixels };
      })();
    if (!behind.print) return null;
    if (c.kind === "candidate") {
      if (ref.kind === "new") scenes[ref.index].frames.push(v.frame);
      const d = difference(behind.print, print);
      return { kind: "candidate", scene: ref, difference: d, obscured: frame.obscured.length > 0 };
    }
    // The screen the fragment opened over, when it is of that scene: the rules find the frame against it too, so the
    // found frame is the same whether the author chose the role or not.
    const prev = previousScreen(v);
    const over = prev && prev.print && JSON.stringify(prev.scene) === JSON.stringify(ref)
      ? { print: prev.print, pixels: prev.pixels } : behind;
    const [scenePx, own] = await Promise.all([over.pixels(), input.pixels(v.frame)]);
    if (!scenePx || !own) {
      return c.rect ? { kind: "fragment", scene: ref, rect: { ...c.rect }, source: "author",
        found: { rect: { ...c.rect }, source: "center" } } : null;
    }
    const found = fragmentRect(frame, { print: over.print!, pixels: scenePx }, own);
    // The frame the author fitted stands; the found one stays beside it for «Вернуть найденную рамку».
    if (c.rect) return { kind: "fragment", scene: ref, rect: { ...c.rect }, source: "author", found };
    return { kind: "fragment", scene: ref, rect: { ...found.rect }, source: found.source, found };
  }

  /** The role of a frame at its first visit. */
  async function roleOf(v: Visit): Promise<FrameRole> {
    const frame = frames.get(v.frame)!;
    const print = await printOf(v.frame);
    if (!print) {
      notes.push({ kind: "broken", frame: v.frame });
      return { kind: "skip", reason: "broken" };
    }
    const chosen = input.choices?.get(v.frame);
    if (chosen) {
      const role = await chosenRole(v, frame, print, chosen);
      if (role) return role;
    }
    const inSeries = scrollOf.get(v.frame);
    if (inSeries !== undefined) {
      if (inSeries === null) return { kind: "skip", reason: "no-scroll" };
      return { kind: "scroll", series: inSeries };
    }
    if (frame.overflow) {
      notes.push({ kind: "overflow", frame: v.frame });
      return newScene(frame);
    }

    const before = previousScreen(v);
    if (frame.obscured.length && before && before.print && sameSize(before.print, print)) {
      const ref = before.scene;
      if (ref.kind === "new") scenes[ref.index].frames.push(v.frame);
      return { kind: "candidate", scene: ref, difference: difference(before.print, print), obscured: true };
    }
    if (before && before.print) {
      const win = windowFragment(frame, before.print, print);
      if (win) {
        const found: FoundFrame = { rect: { ...win.rect }, source: "window", window: win.kind };
        return { kind: "fragment", scene: before.scene, rect: { ...win.rect }, source: "window", found };
      }
    }

    const samples: SceneSample<SceneRef>[] = [];
    for (const s of scenes) {
      const ps = (await Promise.all(s.frames.map(printOf))).filter((p): p is Fingerprint => p !== null);
      samples.push({ key: { kind: "new", index: s.index }, prints: ps });
    }
    for (const e of input.existing ?? []) samples.push({ key: { kind: "existing", key: e.key }, prints: [e.print] });
    const close = closestScene(print, samples);
    if (close) {
      if (close.key.kind === "new") scenes[close.key.index].frames.push(v.frame);
      return { kind: "candidate", scene: close.key, difference: close.difference, obscured: false };
    }

    if (before && before.print && sameSize(before.print, print)) {
      const dim = dimmedWindow(before.print, print);
      if (dim) {
        const behind = await before.pixels();
        const own = await input.pixels(v.frame);
        const rect = behind && own ? refineDimmed(behind, own, dim.box, dim.k) : dim.box;
        const found: FoundFrame = { rect: { ...rect }, source: "dim" };
        return { kind: "fragment", scene: before.scene, rect, source: "dim", found };
      }
    }
    return newScene(frame);
  }

  /** Start a scene with this frame. */
  function newScene(frame: RecFrame): FrameRole {
    const index = scenes.length;
    scenes.push({ index, first: frame.id, frames: [frame.id], image: frame.id });
    return { kind: "scene", index };
  }

  /**
   * The screen before a visit: the scene the nearest earlier visit showed, and the frame to compare with — the frame of
   * that visit when it is the scene's own shot or a frame of its wheel series (the list stays scrolled), else the
   * scene's first frame.
   */
  function previousScreen(
    v: Visit,
  ): { scene: SceneRef; print: Fingerprint | null; pixels: () => Promise<Pixels | null> } | null {
    for (let i = v.index - 1; i >= 0; i--) {
      const scene = visitScene[i];
      if (!scene) continue;
      const prevFrame = passage.visits[i].frame;
      const role = roles.get(prevFrame);
      if (scene.kind === "existing") {
        const e = (input.existing ?? []).find((x) => x.key === scene.key)!;
        // Another shot of it or a scrolled one: that frame is the screen, not the image of the scene (task Р23).
        if (role?.kind === "candidate" || role?.kind === "scroll") {
          return { scene, print: prints.get(prevFrame) ?? null, pixels: () => input.pixels(prevFrame) };
        }
        return { scene, print: e.print, pixels: e.pixels };
      }
      const own = role?.kind === "scene" || role?.kind === "candidate" || role?.kind === "scroll";
      const id = own ? prevFrame : scenes[scene.index].first;
      return { scene, print: prints.get(id) ?? null, pixels: () => input.pixels(id) };
    }
    return null;
  }
}

/**
 * Set the default image of each scene (card 19.21). {@link assignRoles} calls it; a caller that changes the frames of
 * a scene recomputes the image the same way.
 *
 * @param rec - The description.
 * @param scenes - The scenes; their `image` is set.
 */
export function chooseImages(rec: Recording, scenes: RecScene[]): void {
  const frames = new Map(rec.frames.map((f) => [f.id, f]));
  for (const s of scenes) s.image = defaultImage(s.frames.map((id) => frames.get(id)!));
}

/** Whether two fingerprints are of frames of one size. */
function sameSize(a: Fingerprint, b: Fingerprint): boolean {
  return a.width === b.width && a.height === b.height;
}

/**
 * Find the wheel series of a recording and stitch-check them.
 *
 * @param input - The input of the analysis.
 * @param frames - The frames by id.
 * @param notes - Report facts; a series that does not move adds one.
 * @param out - The series that stitch, filled here.
 * @returns For every frame of a series after its start: the index of its series, or null when the series does not
 *   move.
 */
async function scrollSeries(
  input: RolesInput,
  frames: Map<number, RecFrame>,
  notes: RoleNote[],
  out: RecSeries[],
): Promise<Map<number, number | null>> {
  const { rec, passage } = input;
  const result = new Map<number, number | null>();
  const isScroll = (v: Visit) =>
    v.first &&
    frames.get(v.frame)!.trigger === "scroll" &&
    v.cause.kind === "action" &&
    rec.events[v.cause.event].type === "wheel";
  for (let i = 1; i < passage.visits.length; i++) {
    if (!isScroll(passage.visits[i]) || isScroll(passage.visits[i - 1])) continue;
    const start = passage.visits[i - 1].frame;
    const run: number[] = [];
    for (let j = i; j < passage.visits.length && isScroll(passage.visits[j]); j++) run.push(passage.visits[j].frame);
    const px = await Promise.all([start, ...run].map(input.pixels));
    // A frame that does not decode leaves the series; the rest is checked without it.
    const usable = run.filter((_, k) => px[k + 1] !== null);
    const pixels = px.filter((p): p is Pixels => p !== null);
    const a = px[0] && usable.length ? analyseSeries(pixels) : { kind: "few" as const };
    if (a.kind === "ok") {
      const index = out.length;
      const all = [start, ...usable];
      const pxOf = new Map([start, ...run].map((f, k) => [f, px[k]]));
      // The stitching window: its order and the frames it took out.
      const edit = input.stitches?.get(start);
      const order = edit ? [...edit.order.filter((f) => all.includes(f)), ...all.filter((f) => !edit.order.includes(f))]
        : all;
      const stitch = edit ? order.filter((f) => !edit.off.includes(f)) : all;
      const sp = stitch.map((f) => pxOf.get(f)!);
      // The area the author set: the seams are searched again inside it, the axis stays the found one.
      const own = input.areas?.get(start);
      const area = own ?? a.area;
      const len = a.axis === "y" ? area.h : area.w;
      const fresh = own || edit ? (sp.length > 1 ? fitSeams(sp, area, a.axis) : []) : a.seams;
      // A shift the author set wins; it is a gap when the frames do not overlap at it, as in the stitching window.
      const seams = fresh.map((s, i) => {
        const m = edit?.manual[`${stitch[i]}>${stitch[i + 1]}`];
        return m === undefined ? s : { ...s, shift: m, gap: m >= len };
      });
      const still = sp.length < 2 || (!!own && !movesIn(sp, area));
      out.push({
        index,
        start,
        frames: usable,
        stitch,
        axis: a.axis,
        area,
        found: a.area,
        seams,
        gap: !still && seams.some((s) => s.gap),
        still,
      });
      for (const f of usable) result.set(f, index);
    } else {
      notes.push({ kind: "no-scroll", frames: usable });
      for (const f of usable) result.set(f, null);
    }
  }
  return result;
}

/**
 * Whether anything changes inside an area from one frame of a series to the next.
 *
 * @param frames - The frames, in order.
 * @param area - The area, frame px.
 * @returns True when some pair of neighbours differs inside it.
 */
function movesIn(frames: readonly Pixels[], area: Rect): boolean {
  const prints = frames.map(fingerprint);
  const meets = (r: Rect) => r.x < area.x + area.w && area.x < r.x + r.w && r.y < area.y + area.h && area.y < r.y + r.h;
  return prints.slice(1).some((p, i) => {
    const d = difference(prints[i], p);
    return (d.many && d.bounds ? [d.bounds] : d.regions).some(meets);
  });
}

/**
 * The rectangle of a window the recorder passed, when the frame is a fragment by it: a `menu`, `popup` or `dialog`
 * wholly inside the frame, and outside it the frame is the screen it opened over, but for small spots (a clock).
 *
 * @param frame - The frame.
 * @param behind - The fingerprint of the screen before it.
 * @param print - The fingerprint of the frame.
 * @returns The window rectangle and its kind, or null.
 */
function windowFragment(frame: RecFrame, behind: Fingerprint, print: Fingerprint): { rect: Rect; kind: string } | null {
  if (!sameSize(behind, print)) return null;
  const inside = frame.windows.filter(
    (w) =>
      FRAGMENT_WINDOWS.has(w.kind) &&
      w.rect.x >= 0 &&
      w.rect.y >= 0 &&
      w.rect.x + w.rect.w <= frame.size.w &&
      w.rect.y + w.rect.h <= frame.size.h &&
      w.rect.w > 0 &&
      w.rect.h > 0,
  );
  if (!inside.length) return null;
  const d = difference(behind, print);
  if (!d.sameSize || d.share === 0) return null;
  // The largest window that holds the difference; small spots elsewhere are tolerated.
  for (const w of [...inside].sort((a, b) => b.rect.w * b.rect.h - a.rect.w * a.rect.h)) {
    const grown = { x: w.rect.x - CELL, y: w.rect.y - CELL, w: w.rect.w + 2 * CELL, h: w.rect.h + 2 * CELL };
    const out = d.many ? Infinity : d.regions.filter((r) => !within(r, grown)).reduce((s, r) => s + r.w * r.h, 0);
    if (out <= OUTSIDE_SLACK * frame.size.w * frame.size.h) return { rect: { ...w.rect }, kind: w.kind };
  }
  return null;
}

/** Whether a rectangle lies inside another. */
function within(r: Rect, box: Rect): boolean {
  return r.x >= box.x && r.y >= box.y && r.x + r.w <= box.x + box.w && r.y + r.h <= box.y + box.h;
}

/**
 * Find a window drawn inside the page by the dimming around it (card 19.29), at the resolution of the fingerprint.
 *
 * The share of brightness left, `k`, is the median of the cell ratios; a cell fits when every channel is the scene's
 * times `k` within the tolerance. The cells that do not fit must make one region — its box is the window — and small
 * spots elsewhere (a clock that also changed) are tolerated.
 *
 * @param scene - The fingerprint of the screen behind.
 * @param print - The fingerprint of the frame.
 * @returns The box in pixels and `k`, or null when the frame is not a dimmed copy around one window.
 */
export function dimmedWindow(scene: Fingerprint, print: Fingerprint): { box: Rect; k: number } | null {
  const n = scene.cols * scene.rows;
  const ratios: number[] = [];
  for (let c = 0; c < n; c++) {
    const s = scene.cells[c * 3] + scene.cells[c * 3 + 1] + scene.cells[c * 3 + 2];
    if (s > 48) ratios.push((print.cells[c * 3] + print.cells[c * 3 + 1] + print.cells[c * 3 + 2]) / s);
  }
  if (ratios.length < n / 4) return null;
  ratios.sort((a, b) => a - b);
  const k = ratios[Math.floor(ratios.length / 2)];
  if (k < DIM_RANGE.min || k > DIM_RANGE.max) return null;

  const off = new Uint8Array(n);
  let any = false;
  for (let c = 0; c < n; c++) {
    for (let ch = 0; ch < 3; ch++) {
      if (Math.abs(print.cells[c * 3 + ch] - scene.cells[c * 3 + ch] * k) > DIM_TOLERANCE) {
        off[c] = 1;
        any = true;
        break;
      }
    }
  }
  if (!any) return null;
  const regions = cellRegions(off, scene).sort((a, b) => b.w * b.h - a.w * a.h);
  const box = regions[0];
  const rest = regions.slice(1).reduce((s, r) => s + r.w * r.h, 0);
  const frameArea = scene.width * scene.height;
  if (rest > OUTSIDE_SLACK * frameArea || box.w * box.h > 0.9 * frameArea) return null;
  return { box, k };
}

/**
 * Bring the box of a dimmed window to its exact edges: near each side of the box, the first line of pixels that is not
 * the scene darkened by `k` is the window's edge.
 *
 * @param scene - The screen behind.
 * @param frame - The frame.
 * @param box - The box at the resolution of the fingerprint.
 * @param k - The share of brightness left.
 * @returns The window in pixels.
 */
export function refineDimmed(scene: Pixels, frame: Pixels, box: Rect, k: number): Rect {
  const fits = (x: number, y: number): boolean => {
    const i = (y * frame.width + x) * 4;
    for (let ch = 0; ch < 3; ch++) {
      if (Math.abs(frame.data[i + ch] - scene.data[i + ch] * k) > DIM_TOLERANCE + 1) return false;
    }
    return true;
  };
  // A line belongs to the dimmed page when nearly all its pixels across the box fit.
  const colDim = (x: number) => lineShare(box.y, box.y + box.h, (y) => fits(x, y)) >= 0.95;
  const rowDim = (y: number) => lineShare(box.x, box.x + box.w, (x) => fits(x, y)) >= 0.95;
  let x0 = Math.max(0, box.x - CELL);
  while (x0 < box.x + CELL && colDim(x0)) x0++;
  let x1 = Math.min(frame.width, box.x + box.w + CELL);
  while (x1 > box.x + box.w - CELL && colDim(x1 - 1)) x1--;
  let y0 = Math.max(0, box.y - CELL);
  while (y0 < box.y + CELL && rowDim(y0)) y0++;
  let y1 = Math.min(frame.height, box.y + box.h + CELL);
  while (y1 > box.y + box.h - CELL && rowDim(y1 - 1)) y1--;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The share of positions from `a` to `b` (exclusive) for which `test` holds. */
function lineShare(a: number, b: number, test: (p: number) => boolean): number {
  if (b <= a) return 1;
  let n = 0;
  for (let p = a; p < b; p++) if (test(p)) n++;
  return n / (b - a);
}

/**
 * The frame of a fragment when the author gives a frame the role «Фрагмент на сцену» or presses «Вырезать элемент»
 * (cards 19.29 and 19.43): the window the recorder passed; else the dimmed window; else the box of the difference from
 * the scene's image — when it is almost the whole frame (a page that moved), a closed boundary around its middle is
 * searched first, as for buttons (decision 15); without a difference, the centre of the frame in a quarter of its size.
 *
 * @param frame - The frame.
 * @param scene - The image of the scene the fragment goes on, its fingerprint and pixels.
 * @param own - The pixels of the frame.
 * @returns The rectangle, where it came from and what tells more of it.
 */
export function fragmentRect(
  frame: RecFrame,
  scene: { print: Fingerprint; pixels: Pixels },
  own: Pixels,
): FoundFrame {
  const print = fingerprint(own);
  const win = windowFragment(frame, scene.print, print);
  if (win) return { rect: win.rect, source: "window", window: win.kind };
  if (sameSize(scene.print, print)) {
    const dim = dimmedWindow(scene.print, print);
    if (dim) return { rect: refineDimmed(scene.pixels, own, dim.box, dim.k), source: "dim" };
    const d = difference(scene.print, print);
    if (d.bounds && d.share >= WIDE_DIFFERENCE) {
      const b = d.bounds;
      const mid = { x: Math.round(b.x + b.w / 2), y: Math.round(b.y + b.h / 2) };
      const edge = boundaryAround(own, mid.x, mid.y, { w: b.w - 1, h: b.h - 1 });
      if (edge) return { rect: edge, source: "boundary" };
      return { rect: { ...b }, source: "wide" };
    }
    if (d.bounds) return { rect: { ...d.bounds }, source: "difference", regions: d.many ? 0 : d.regions.length };
  }
  const w = Math.round(own.width / 2);
  const h = Math.round(own.height / 2);
  return { rect: { x: Math.round((own.width - w) / 2), y: Math.round((own.height - h) / 2), w, h }, source: "center" };
}
