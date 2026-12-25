/**
 * @module features/sim-editor/recording/import-apply
 * @description The import of a recording as one edit, plan of the recording import, stage И2, task Р18 (decisions 5–7,
 * 11–16, 18; cards 19.47–19.49): what the plan of the window says becomes the scenario at once — one entry of the
 * history, so Ctrl+Z takes the whole import back, its gallery folder included. Pure: the frames are already stored,
 * their addresses come in.
 *
 * - **Gallery** (decision 7): a new folder named after the recording, «имя 2» when the name is taken, the frames in it
 *   as «Кадр N»; one image per frame, also when two scenes show it (a return made a scene).
 * - **Devices** (decision 6, cards 19.44–19.46): a device of the scenario, or a new one by the screen of its part. A
 *   frame of another screen fitted into a device stands as its background with margins or cropped, as an image of
 *   another size does (card 12.12); the zones and places follow it. The scenes of a part with another density are
 *   brought to the scale of the device. A new scenario loses the empty devices that got nothing.
 * - **Scenes** (decisions 11, 16): a scene per new scene of the plan, named as there, its frame as the background; on
 *   an import into a scenario at the end of the chosen stage.
 * - **Layers** (stage И3, task Р23; cards 19.24, 19.29, 19.43): a fragment is a hidden element on the scene it opened
 *   over, its image the cut of its frame («Кадр 5 · меню»), its id after its name — «Элемент 002» is `element-002`,
 *   since an id is Latin; a fragment that is a hidden element of the scenario already is that element. The click that
 *   opened it gets «Показать», a zone on it that closed it «Скрыть», a zone on it that led to another scene «Скрыть»
 *   and the transition — the visibility of an element lasts the whole run. A key pressed on it (Esc) is a key of the
 *   scene with the branch «если элемент виден» and «Скрыть». Zones and places of fields on it carry `element`.
 * - **Scrolling elements** (stage И4, task Р27; card 19.38): a wheel series that stitches is a scrolling element on the
 *   scene its start frame shows, its frame the scrolled area, its tiles the panorama cut within the image limits and
 *   stored with the frames («Элемент 001 · 1» in the folder of the recording), its `start` where the start frame stands
 *   in the panorama; the frames of the series make no scenes. A series that is a scrolling element of the scenario is
 *   that element. A zone of a click inside the area on a frame of the stitch lies in the element, `in`, in panorama
 *   coordinates: where its frame stands plus its place in the area. A field place there stays on the scene, since a
 *   field cannot lie inside a scroll, and its draft mark says it lies over the list. On a device of another scale the
 *   panorama is not made.
 * - **Zones** (decisions 5, 15): a zone per draft kept, «Клик N» after its first click, the reaction «Перейти» to the
 *   scene of the next visit, «Показать» or «Скрыть» of a layer; clicks of one zone that led to different scenes take
 *   the transition of the last one, the pass went on from it. A click left outside the fitted frame of its zone is a
 *   zone of its own around the click. A zone the author drew comes without a reaction, «Зона N». A transition to
 *   another device is not made.
 * - **Keys, fields** (decision 13): a key binding per combination and scene; a field «Поле N» of kind «Текст» per text
 *   series kept, the typed string with `--text` as its right value; the places the author drew are new fields too. Text
 *   typed into a field of a scene of the scenario is that field: no new field, a milestone on it (Р20).
 * - **Transitions by time** (decision 18): «Перейти» with the delay on entry to the scene before.
 * - **Tab order** (task Р30, cards 19.9, 19.61): a scene with a press of Tab found gets `focus.order` — the places the
 *   presses reached in their order, then the other places of the scene in the order it had, written or derived.
 * - **Start, final, goal** (decisions 11, 12): on a new scenario the start of the device, the operation named after the
 *   final scene with «Завершить прогон» on entry to it, the goal check «операция выполнена» and a check per field with
 *   a right value, not critical, weight 1.
 * - **Route** (decision 14): «Записанный проход» with rating 1, a milestone per step of the plan and an arrow between
 *   each two in their order; a field milestone with a right value counts «Значение верное». A step whose transition the
 *   scenario does not make (a zone of the scenario leads elsewhere, the clicks of one zone led to different scenes) and
 *   the steps after it up to the next one on the same scene are no milestones: the arrows would contradict the
 *   transitions. A route of the device with the same milestones and arrows — the same recording imported again — is
 *   not made twice: the checks would call the two twins; the report names the one already there.
 * - **Draft marks** (task Р12): a zone or a field place the author neither fitted nor confirmed in the window, a field
 *   without a right value, a transition across a pause, a scene of the scenario that changed by itself; each with what
 *   the recording said of it for the properties (task Р19). Also a zone of the scenario the pass went elsewhere from
 *   (card 19.53) and the origin of the route and of a device made: the file and the pass (cards 19.52, 19.54). The
 *   counts of what was made go to the report over the canvas.
 * - **A frame not stored** (decision 7): its scenes are not made; what led to them leads to the scene of the next visit
 *   that is there.
 */
import type {
  Branch, Effect, FieldDef, KeyBinding, Milestone, Reactions, Route, RouteLink, Scenario, Scene, SceneElement, Variant,
  Zone,
} from "@shared/sim/contract";
import { focusOrder } from "@shared/sim/focus";
import { DEFAULT_SCALE } from "@shared/sim/presets";
import { routeSignature } from "@shared/sim/validate";
import { BACKGROUND_ELEMENT_ID } from "../document/commands";
import { allSceneIds, maxSerial, nextMediaId, suffixedId } from "../document/ids";
import { numberedTitle } from "../document/stages";
import { fitFrame } from "../media/replace";
import { tileName } from "../media/slice";
import { buttonAround, type Outcome } from "./actions";
import type { Rect } from "./compare";
import type { FocusTarget } from "./focus-walk";
import { placeSurface } from "./import-fragment";
import { templateNumber } from "./names";
import { stageField } from "./import-parts";
import { clickNumbers } from "./import-places";
import { placeHow } from "./import-rows";
import { fieldKey, rowOf, zoneKey, type ImportModel, type SessionEditsState } from "./import-session";
import { enterPin, placePin, reactionPin, zonePin, type ImportMark } from "./marks";
import { clock, type ImportPlan, type PlannedDevice } from "./plan";
import { offsetOf, seriesTiles, tileKey, tileRect } from "./import-scroll";
import type { RecSeries, SceneRef } from "./roles";

/** A frame stored in the media library. */
export interface StoredFrame {
  /** Its address. */
  file: string;
  w: number;
  h: number;
}

/** The input of {@link applyImport}. */
export interface ApplyInput {
  model: ImportModel;
  session: Pick<SessionEditsState, "rects" | "confirmed" | "added" | "stage">;
  plan: ImportPlan;
  /** The stored frames, by frame id. */
  stored: ReadonlyMap<number, StoredFrame>;
  /** The largest scene number issued in the editor's session. */
  serial?: number;
  /** The name of the recording file, for «Из записи» of the route and the device (cards 19.52, 19.54). */
  file?: string;
}

/** What an import made, for the report over the canvas (card 19.49). */
export interface ApplyCounts {
  /** Scenes made, the fragments not counted. */
  scenes: number;
  zones: number;
  fields: number;
  /** Layers made: hidden elements of the fragments, those of the scenario not counted. */
  layers: number;
  /** Scrolling elements made, those of the scenario not counted (task Р27). */
  scrolls: number;
  keys: number;
  milestones: number;
  /** Devices made. */
  devices: number;
}

/** What {@link applyImport} gives. */
export interface ApplyResult {
  scenario: Scenario;
  /** The draft marks of the import. */
  marks: ImportMark[];
  /** The device and the scene to select: the start of the recording, or the first scene made. */
  device: string;
  scene: string | null;
  /** The gallery folder the frames went into; null — no frame went to the gallery. */
  folder: string | null;
  /** The scenes not made because their frame was not stored, by frame. */
  dropped: number[];
  /** Zones whose clicks led to different scenes: the reaction leads where the last one did. */
  mixed: { device: string; scene: string; zone: string; to: string }[];
  /** The steps of the pass that are no milestones: the pass left the way of the scenario there. */
  routeCut: number;
  counts: ApplyCounts;
  /** The route made, if any. */
  route: { device: string; id: string; title: string } | null;
  /** The route of the device the pass is already, milestones and arrows: no twin of it is made. */
  routeTwin: { device: string; id: string; title: string } | null;
}

/**
 * The route of the scenario the import would twin, found before «Импортировать» (card 19.42): the import is run on the
 * scenario as it is, every frame taken as stored, and only its route is looked at. The summary of the window says so
 * instead of promising a route the import would not make.
 *
 * @param s - The scenario the recording goes into.
 * @param input - The model, the edits and the plan of the window.
 * @returns The title of the route already there, or null when the import makes its own.
 */
export function routeTwinOf(s: Scenario, input: Omit<ApplyInput, "stored" | "serial" | "file">): string | null {
  if (!input.plan.route) return null;
  const { rec, roles } = input.model.analysis;
  const stored = new Map<number, StoredFrame>(rec.frames.map((f) => [f.id, { file: "", w: f.size.w, h: f.size.h }]));
  // The tiles of the panoramas too: a scene with a panorama is made as the import would make it.
  for (const s of roles.series) seriesTiles(s).forEach((span, i) => stored.set(tileKey(s.index, i), { file: "",
    ...tileRect(s, span) }));
  return applyImport(s, { ...input, stored }).routeTwin?.title ?? null;
}

/** The right value of a text field: the typed string, compared as the author's ordinary rule does. */
function rightValue(value: string): FieldDef["correct"] {
  return { answerKind: "text", join: "any", rules: [{ kind: "text", match: "wildcard", value }] };
}

/**
 * Where reactions leave the pass: the scene of a transition in any branch; the scene itself when they show or hide an
 * element; null — nowhere.
 */
function leadsIn(r: Reactions, scene: string): string | null {
  const all = [...(r.branches ?? []).flatMap((b) => b.effects), ...(r.otherwise ?? [])];
  for (const e of all) if ("goto" in e) return e.goto;
  return all.some((e) => "show" in e || "hide" in e) ? scene : null;
}

/** Where the frames of a part stand on the scenes of their device: the scale and the offset. */
interface Placement {
  device: string;
  k: number;
  x: number;
  y: number;
  /** The scene, in its pixels. */
  scene: { w: number; h: number };
  /** The frame of the background element when it differs from the image. */
  frame: { x: number; y: number; w: number; h: number } | null;
}

/** The scene something lies on and, on a layer, its element. */
type Owner = { device: string; id: string; element?: string };

/**
 * Reactions with a branch under a condition put in place of the one under the same condition: the branches under a
 * condition first, the one without last.
 */
function withBranch(r: Reactions, when: Branch["when"], effects: Effect[]): Reactions {
  if (!effects.length) return r;
  const key = JSON.stringify(when ?? null);
  const rest = (r.branches ?? []).filter((b) => JSON.stringify(b.when ?? null) !== key);
  const branch: Branch = when ? { when, effects } : { effects };
  const branches = when ? [branch, ...rest] : [...rest.filter((b) => b.when), branch];
  return { ...(r.otherwise ? { otherwise: r.otherwise } : {}), branches };
}

/** A scene key: `new:<i>`, `existing:<key>`, `frag:<frame>`. */
const refKey = (r: SceneRef) => (r.kind === "new" ? `new:${r.index}` : `existing:${r.key}`);

/**
 * Makes the scenario of an import, as one edit.
 *
 * @param s - The scenario of the editor.
 * @param input - The model, the session, the plan and the stored frames.
 * @returns The new scenario, its draft marks and what to select.
 */
export function applyImport(s: Scenario, input: ApplyInput): ApplyResult {
  const { model, session, plan, stored } = input;
  const { rec, passage, roles, actions, dpr } = model.analysis;
  const intoScenario = plan.into === "scenario";
  const frameOf = new Map(rec.frames.map((f) => [f.id, f]));
  const cut = plan.final ? plan.final.visit : passage.visits.length;
  const marks: ImportMark[] = [];

  // The gallery folder: the name of the recording, numbered when taken among the folders of the root.
  const folders = s.mediaFolders ?? [];
  const folderId = `folder-${maxSerial(folders.map((f) => f.id), "folder-") + 1}`;
  const rootFolders = new Set(folders.filter((f) => f.parent === undefined).map((f) => f.title));
  const folderTitle = numberedTitle(rec.name, rootFolders);
  // `frame` orders the folder: a tile stands after the frame its series starts on (task Р27).
  const added: { frame: number; item: Scenario["media"][number] }[] = [];
  const mediaOf = new Map<number, string>();
  const issued: string[] = [];
  const imageOf = (frame: number, title = `Кадр ${frame}`): string | null => {
    const got = mediaOf.get(frame);
    if (got) return got;
    const file = stored.get(frame);
    if (!file) return null;
    const id = nextMediaId(s, issued);
    issued.push(id);
    const item = { id, title, folder: folderId, file: file.file, w: file.w, h: file.h };
    added.push({ frame, item });
    mediaOf.set(frame, id);
    return id;
  };

  // Devices.
  const variants = s.variants.map((v) => ({ ...v, scenes: v.scenes.slice() }));
  const deviceId = new Map<string, string>();
  const madeDevices = new Set<string>();
  const taken = new Set(variants.map((v) => v.id));
  for (const d of plan.devices) {
    if (d.existing !== null && variants.some((v) => v.id === d.existing)) {
      deviceId.set(d.key, d.existing);
      continue;
    }
    deviceId.set(d.key, newDevice(d));
  }
  const variantOf = (id: string) => variants.find((v) => v.id === id)!;
  const partDevice = new Map<number, PlannedDevice>();
  for (const d of plan.devices) for (const p of d.parts) partDevice.set(p, d);
  const placements = new Map<number, Placement>();
  const placementOf = (part: number): Placement | null => {
    const known = placements.get(part);
    if (known) return known;
    const d = partDevice.get(part);
    if (!d) return null;
    const v = variantOf(deviceId.get(d.key)!);
    const k0 = v.dpr ?? 1;
    const scene = { w: Math.round(v.screen.w * k0), h: Math.round(v.screen.h * k0) };
    const size = passage.parts[part].size;
    const fit = d.fit.find((f) => f.part === part);
    let p: Placement;
    if (fit) {
      const f = fitFrame({ x: 0, y: 0, ...scene }, size, fit.how === "pad" ? "fit" : "fill");
      p = { device: v.id, k: f.w / size.w, x: f.x, y: f.y, scene, frame: f };
    } else {
      const k = scene.w / size.w;
      const same = Math.abs(k - 1) < 0.01;
      p = { device: v.id, k: same ? 1 : k, x: 0, y: 0, scene, frame: same ? null : { x: 0, y: 0, ...scene } };
    }
    placements.set(part, p);
    return p;
  };
  /** A rectangle of a frame on the scene, kept inside it; null when nothing of it is left. */
  const onScene = (r: Rect, p: Placement): Rect | null => {
    const x1 = Math.max(0, Math.round(p.x + r.x * p.k));
    const y1 = Math.max(0, Math.round(p.y + r.y * p.k));
    const x2 = Math.min(p.scene.w, Math.round(p.x + (r.x + r.w) * p.k));
    const y2 = Math.min(p.scene.h, Math.round(p.y + (r.y + r.h) * p.k));
    return x2 - x1 >= 1 && y2 - y1 >= 1 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
  };

  const counts: ApplyCounts = { scenes: 0, zones: 0, fields: 0, layers: 0, scrolls: 0, keys: 0, milestones: 0,
    devices: 0 };
  // Scenes: those of the plan; then the layers on them.
  let serial = Math.max(input.serial ?? 0, maxSerial(allSceneIds(s), "scene-"));
  const made = new Map<string, { device: string; id: string; scene: Scene }>();
  const dropped: number[] = [];
  // The stage of the new scenes: the author's, else the default of the window (card 19.42).
  const stage = intoScenario ? stageField(model, plan, session.stage)?.value ?? null : null;
  const makeScene = (key: string, title: string, image: number, visit: number) => {
    const part = passage.visits[visit]?.part ?? 0;
    const p = placementOf(part);
    const mediaId = imageOf(image);
    if (!p || !mediaId) {
      if (!mediaId) dropped.push(image);
      return;
    }
    serial += 1;
    const bg: SceneElement = { id: BACKGROUND_ELEMENT_ID, media: mediaId, x: 0, y: 0 };
    if (p.frame) Object.assign(bg, { x: Math.round(p.frame.x), y: Math.round(p.frame.y), w: Math.round(p.frame.w),
      h: Math.round(p.frame.h) });
    const scene: Scene = { id: `scene-${serial}`, title, elements: [bg] };
    if (stage) scene.stage = stage;
    made.set(key, { device: p.device, id: scene.id, scene });
  };
  for (const sc of plan.scenes) makeScene(refKey(sc.ref), sc.name, sc.image, sc.visit);
  const firstVisit = new Map<number, number>();
  for (const v of passage.visits) if (v.first) firstVisit.set(v.frame, v.index);

  /** The scene a reference names: a scene made, or a scene of the scenario. */
  const sceneAt = (key: string): { device: string; id: string } | null => {
    const m = made.get(key);
    if (m) return m;
    if (!key.startsWith("existing:")) return null;
    const id = key.slice("existing:".length);
    const v = variants.find((x) => x.scenes.some((sc) => sc.id === id));
    return v ? { device: v.id, id } : null;
  };
  const sceneOfRef = (r: SceneRef | null) => (r ? sceneAt(refKey(r)) : null);
  /** The scene shown on a visit or after it: a scene not made gives way to the next one that is. */
  const sceneFrom = (visit: number): { device: string; id: string } | null => {
    for (let k = visit; k < passage.visits.length; k++) {
      const got = sceneOfRef(plan.visitScene[k]);
      if (got) return got;
    }
    return null;
  };
  /** A scene to write into: a scene made, or a copy of a scene of the scenario. */
  const editable = (at: { device: string; id: string }): Scene => {
    const m = [...made.values()].find((x) => x.id === at.id);
    if (m) return m.scene;
    const v = variantOf(at.device);
    const i = v.scenes.findIndex((x) => x.id === at.id);
    const copy = { ...v.scenes[i] };
    v.scenes[i] = copy;
    return copy;
  };

  // Layers: a hidden element per fragment on the scene it opened over (task Р23).
  const layerOf = new Map<number, Owner & { element: string }>();
  const elementIds = new Set([...s.variants.flatMap((v) => v.scenes), ...[...made.values()].map((m) => m.scene)]
    .flatMap((x) => (x.elements ?? []).map((e) => e.id)));
  /** The id of a new element of a row: after its name, «Элемент 002» is `element-002`, since an id is Latin. */
  const elementId = (row: string): string => {
    const n = templateNumber("element", model.names.name("element", row));
    const base = `element-${String(n ?? elementIds.size + 1).padStart(3, "0")}`;
    const id = elementIds.has(base) ? suffixedId(base, elementIds) : base;
    elementIds.add(id);
    return id;
  };
  for (const e of plan.elements) {
    const r = e.kind === "layer" ? roles.roles.get(e.source) : undefined;
    if (r?.kind !== "fragment") continue;
    const at = sceneOfRef(r.scene);
    if (!at) continue;
    if (e.existing) {
      layerOf.set(e.source, { ...at, element: e.existing });
      continue;
    }
    const p = placementOf(passage.visits[firstVisit.get(e.source) ?? 0]?.part ?? 0);
    const rect = p ? onScene(r.rect, p) : null;
    const word = r.found.window === "menu" ? "меню" : "окно";
    const from = e.image ?? e.source;
    const mediaId = rect ? imageOf(from, `Кадр ${from} · ${word}`) : null;
    if (!rect || !mediaId) continue;
    const id = elementId(e.row);
    const sc = editable(at);
    sc.elements = [...(sc.elements ?? []), { id, media: mediaId, ...rect, hidden: true }];
    layerOf.set(e.source, { ...at, element: id });
    counts.layers += 1;
  }

  // Scrolling elements: one per wheel series, on the scene its start frame shows (task Р27).
  const scrollOf: { scene: string; element: string; frame: Rect; series: RecSeries }[] = [];
  for (const e of plan.elements) {
    const sr = e.kind === "scroll" ? roles.series[e.source] : undefined;
    const startVisit = sr ? firstVisit.get(sr.start) : undefined;
    if (!sr || startVisit === undefined) continue;
    const at = sceneOfRef(plan.visitScene[startVisit]);
    if (!at) continue;
    if (e.existing) {
      const el = editable(at).elements?.find((x) => x.id === e.existing);
      if (el?.w !== undefined && el.h !== undefined) {
        scrollOf.push({ scene: at.id, element: el.id, frame: { x: el.x, y: el.y, w: el.w, h: el.h }, series: sr });
      }
      continue;
    }
    const p = placementOf(passage.visits[startVisit].part);
    // The tiles are the pixels of the recording: on a device of another scale they would not fit the frame.
    const rect = p && p.k === 1 ? onScene(sr.area, p) : null;
    const spans = seriesTiles(sr);
    const files = spans.map((_, i) => stored.get(tileKey(sr.index, i)));
    if (!rect || rect.w !== sr.area.w || rect.h !== sr.area.h || files.some((f) => !f)) continue;
    const tiles = files.map((f, i) => {
      const id = nextMediaId(s, issued);
      issued.push(id);
      added.push({ frame: sr.start + (i + 1) / (spans.length + 1),
        item: { id, title: tileName(e.name, i), folder: folderId, file: f!.file, w: f!.w, h: f!.h } });
      return id;
    });
    const id = elementId(e.row);
    const start = offsetOf(sr, sr.start) ?? 0;
    const sc = editable(at);
    sc.elements = [...(sc.elements ?? []), { id, scroll: sr.axis, tiles, ...rect, ...(start ? { start } : {}) }];
    scrollOf.push({ scene: at.id, element: id, frame: rect, series: sr });
    counts.scrolls += 1;
  }
  /** The scrolling element of a scene whose frame holds the centre of a rectangle of the scene. */
  const scrollAt = (scene: string, r: Rect) => {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    return scrollOf.find((x) => x.scene === scene && cx >= x.frame.x && cy >= x.frame.y
      && cx < x.frame.x + x.frame.w && cy < x.frame.y + x.frame.h) ?? null;
  };
  /**
   * A rectangle of a scene inside the area of a series on a frame of its stitch: the zone lies in the scrolling
   * element, in panorama coordinates (task Р27); null — it stays on the scene.
   */
  const inScroll = (scene: string, visit: number, r: Rect): { in: string; rect: Rect } | null => {
    const frame = passage.visits[visit]?.frame;
    const x = scrollAt(scene, r);
    const off = x && frame !== undefined ? offsetOf(x.series, frame) : null;
    if (x && off !== null) {
      const f = x.frame;
      const left = Math.max(r.x, f.x);
      const top = Math.max(r.y, f.y);
      const w = Math.min(r.x + r.w, f.x + f.w) - left;
      const h = Math.min(r.y + r.h, f.y + f.h) - top;
      const along = x.series.axis === "y";
      return { in: x.element, rect: { x: left - f.x + (along ? 0 : off), y: top - f.y + (along ? off : 0), w, h } };
    }
    return null;
  };
  /** The shape of a zone of a scene: in a scrolling element when it lies in its area (task Р27). */
  const shapeOf = (at: Owner, visit: number, r: Rect): Rect & { in?: string } => {
    const got = at.element ? null : inScroll(at.id, visit, r);
    return got ? { ...got.rect, in: got.in } : r;
  };
  /** The scene a zone, a key or a place lies on: its scene, or the scene of its fragment with the element. */
  const ownerScene = (scene: SceneRef, fragment: number | null): Owner | null =>
    fragment !== null ? layerOf.get(fragment) ?? null : sceneOfRef(scene);
  /**
   * Where an action leaves the pass: the scene of the visit after it; the scene it stays on when it shows or hides a
   * layer of that scene; null across devices or without the layer.
   */
  const leadOf = (o: Outcome, visit: number, from: { device: string; id?: string }): string | null => {
    if (o.kind === "show" || o.kind === "hide") {
      const l = layerOf.get(o.fragment);
      if (l && (from.id === undefined || l.id === from.id)) return l.id;
      if (o.kind === "show") return null;
    }
    if (o.kind === "none") return null;
    const to = sceneFrom(visit + 1);
    return to && to.device === from.device ? to.id : null;
  };
  /** The effects of an action: «Показать» or «Скрыть» of a layer, a transition — leaving a layer hides it. */
  const effectsOf = (o: Outcome, visit: number, at: Owner): Effect[] => {
    if (o.kind === "show" || o.kind === "hide") {
      const l = layerOf.get(o.fragment);
      if (l && l.id === at.id) return [o.kind === "show" ? { show: l.element } : { hide: l.element }];
      if (o.kind === "show") return [];
    }
    const to = leadOf(o, visit, at);
    if (!to) return [];
    return [...(at.element && to !== at.id ? [{ hide: at.element }] : []), { goto: to }];
  };
  const react = (o: Outcome, visit: number, at: Owner): Reactions => {
    const effects = effectsOf(o, visit, at);
    return effects.length ? { branches: [{ effects }] } : {};
  };

  // Zones.
  const allScenes = s.variants.flatMap((v) => v.scenes);
  const zoneSerial = { n: maxSerial(allScenes.flatMap((x) => (x.zones ?? []).map((z) => z.id)), "zone-") };
  const nextZone = () => `zone-${++zoneSerial.n}`;
  const clickNo = clickNumbers(model);
  const eventZone = new Map<number, { scene: string; zone: string }>();
  const zoneOfDraft = new Map<number, { scene: string; zone: string }>();
  const mixed: ApplyResult["mixed"] = [];
  const addZone = (at: { device: string; id: string }, zone: Zone) => {
    const sc = editable(at);
    sc.zones = [...(sc.zones ?? []), zone];
    counts.zones += 1;
  };
  /**
   * «клики 4 и 6 в точках 192, 128 и 194, 126» of the clicks of a zone, in the pixels of the scene: a point clicked
   * again is named once, past two the rest are counted.
   */
  const clicksNote = (events: number[], p: Placement) => {
    const nums: string[] = [];
    const points: string[] = [];
    for (const i of events) {
      const e = rec.events[i];
      if (e.type !== "click") continue;
      nums.push(String(clickNo.get(i) ?? 1));
      const pt = `${Math.round(p.x + e.x * p.k)}, ${Math.round(p.y + e.y * p.k)}`;
      if (!points.includes(pt)) points.push(pt);
    }
    const and = (xs: string[], sep: string) => (xs.length > 1 ? `${xs.slice(0, -1).join(sep)} и ${xs[xs.length - 1]}`
      : xs[0] ?? "");
    if (!points.length) return "клик записи";
    const at = points.length === 1 ? `в точке ${points[0]}`
      : points.length === 2 ? `в точках ${and(points, "; ")}`
        : `в точках ${points.slice(0, 2).join("; ")} и ещё ${points.length - 2}`;
    return nums.length > 1 ? `клики ${and(nums, ", ")} ${at}` : `клик ${nums[0] ?? 1} ${at}`;
  };
  for (const zi of plan.zones) {
    const z = actions.zones[zi];
    const at = ownerScene(z.owner.scene, z.owner.fragment);
    const kept = z.clicks.filter((c) => c.visit < cut);
    const first = kept[0];
    if (!at || !first) continue;
    const p = placementOf(passage.visits[first.visit].part);
    if (!p) continue;
    const key = zoneKey(model, zi);
    const fitted = session.rects.get(key);
    const rect = onScene(fitted ?? z.rect, p);
    if (!rect) continue;
    const inside = (c: (typeof kept)[number]) => {
      const e = rec.events[c.event];
      if (!fitted || e.type !== "click") return true;
      return !(e.x < fitted.x || e.y < fitted.y || e.x > fitted.x + fitted.w || e.y > fitted.y + fitted.h);
    };
    const own = kept.filter(inside);
    const lead = own[0] ?? first;
    // Clicks of one zone that led to different scenes: the reaction is that of the last one — the pass went on from
    // it; the report names the zone.
    const led = own.length ? own : [first];
    const targets = led.map((c) => leadOf(c.outcome, c.visit, at));
    const to = targets[targets.length - 1];
    const last = led[led.length - 1];
    const id = nextZone();
    const zone: Zone = { id, title: `Клик ${clickNo.get(lead.event) ?? 1}`, ...shapeOf(at, lead.visit, rect),
      ...(lead.action !== "click" ? { action: lead.action } : {}), ...(at.element ? { element: at.element } : {}),
      ...react(last.outcome, last.visit, at) };
    addZone(at, zone);
    zoneOfDraft.set(zi, { scene: at.id, zone: id });
    if (new Set(targets).size > 1 && to) mixed.push({ device: at.device, scene: at.id, zone: id, to });
    for (const c of own) eventZone.set(c.event, { scene: at.id, zone: id });
    if (!fitted && !session.confirmed.has(key)) {
      const frame = z.found === "image" ? `рамка ${rect.w} × ${rect.h} найдена по изображению`
        : `кнопку не нашли — рамка ${rect.w} × ${rect.h} вокруг точки клика`;
      const note = `${clicksNote(own.map((c) => c.event), p)}, ${frame}`;
      marks.push({ kind: "zone", device: at.device, scene: at.id, zone: id, pin: zonePin(zone), note });
    }
    // A click left outside the fitted frame: a zone of its own around it, a draft too.
    for (const c of kept.filter((x) => !inside(x))) {
      const e = rec.events[c.event];
      if (e.type !== "click") continue;
      const size = passage.parts[passage.visits[c.visit].part].size;
      const r = onScene(buttonAround(e.x, e.y, dpr, size), p);
      if (!r) continue;
      const own2: Zone = { id: nextZone(), title: `Клик ${clickNo.get(c.event) ?? 1}`, ...shapeOf(at, c.visit, r),
        ...(c.action !== "click" ? { action: c.action } : {}), ...(at.element ? { element: at.element } : {}),
        ...react(c.outcome, c.visit, at) };
      addZone(at, own2);
      eventZone.set(c.event, { scene: at.id, zone: own2.id });
      const note = `${clicksNote([c.event], p)} вне подогнанной рамки — рамка ${r.w} × ${r.h} вокруг точки клика`;
      marks.push({ kind: "zone", device: at.device, scene: at.id, zone: own2.id, pin: zonePin(own2), note });
    }
  }
  // A click on a zone of the scenario: that zone.
  for (const z of actions.zones) {
    if (!z.scenario) continue;
    const at = sceneOfRef(z.owner.scene);
    if (at) for (const c of z.clicks) eventZone.set(c.event, { scene: at.id, zone: z.scenario.id });
  }

  // Key bindings: one per combination and scene.
  let keySerial = maxSerial(allScenes.flatMap((x) => (x.keys ?? []).map((k) => k.id)), "key-");
  const keyOf = new Map<number, { scene: string; key: string }>();
  for (const ki of plan.keys) {
    const k = actions.keys[ki];
    const at = ownerScene(k.scene, k.visible);
    if (!at) continue;
    const sc = editable(at);
    const same = (sc.keys ?? []).find((b) => b.keys === k.keys);
    // A key pressed on a layer acts while the layer is seen: the branch «если элемент виден» (task Р23).
    const when: Branch["when"] = at.element ? { visible: at.element } : undefined;
    const effects = effectsOf(k.outcome, k.visit, at);
    if (same) {
      // Pressed again: the reaction is that of the last press, as with the clicks of a zone.
      if (effects.length) {
        sc.keys = (sc.keys ?? []).map((b) => (b.id === same.id
          ? { id: b.id, keys: b.keys, ...withBranch(b, when, effects) } : b));
      }
      keyOf.set(ki, { scene: at.id, key: same.id });
      continue;
    }
    const binding: KeyBinding = { id: `key-${++keySerial}`, keys: k.keys, ...withBranch({}, when, effects) };
    sc.keys = [...(sc.keys ?? []), binding];
    counts.keys += 1;
    keyOf.set(ki, { scene: at.id, key: binding.id });
  }

  // Fields: those of the text series, then the places the author drew.
  const fields: FieldDef[] = (s.fields ?? []).slice();
  let fieldSerial = maxSerial(fields.map((f) => f.id), "field-");
  const fieldTitles = new Set(fields.map((f) => f.title ?? ""));
  const newField = (name: string, value: string | null): FieldDef => {
    const title = numberedTitle(name, fieldTitles);
    fieldTitles.add(title);
    const def: FieldDef = { id: `field-${++fieldSerial}`, title, kind: "text", fill: "keyboard" };
    if (value !== null) def.correct = rightValue(value);
    fields.push(def);
    counts.fields += 1;
    return def;
  };
  const fieldOf = new Map<number, { scene: string; field: FieldDef }>();
  for (const f of plan.fields) {
    const d = actions.fields[f.index];
    const at = ownerScene(d.owner.scene, d.owner.fragment);
    const p = placementOf(passage.visits[d.visit].part);
    if (!at || !p) continue;
    const key = fieldKey(model, f.index);
    const rect = onScene(session.rects.get(key) ?? d.rect, p);
    if (!rect) continue;
    const def = newField(f.name, d.value);
    const sc = editable(at);
    const place = { field: def.id, ...rect, ...(at.element ? { element: at.element } : {}) };
    sc.fields = [...(sc.fields ?? []), place];
    fieldOf.set(f.index, { scene: at.id, field: def });
    const checked = session.rects.has(key) || session.confirmed.has(key);
    // A place over the list of a series stays on the scene: its mark says so until it moves (task Р27).
    const over = at.element ? undefined : scrollAt(at.id, rect)?.element;
    if (!checked || d.value === null || over) {
      const pin = checked && !over ? null : placePin(place);
      const note = `место найдено ${placeHow(model, f.index)}`
        + (over ? `, лежит на прокручиваемом элементе ${over} — список под ним прокрутится, а поле останется` : "");
      marks.push({ kind: "field", device: at.device, scene: at.id, field: def.id, pin, note,
        ...(over ? { over } : {}) });
    }
  }
  // A text typed into a field of the scenario: that field, its place and right value as they are (Р20).
  for (const d of actions.fields) {
    if (!d.scenario || d.visit >= cut) continue;
    const at = sceneOfRef(d.owner.scene);
    const def = fields.find((x) => x.id === d.scenario!.id);
    if (at && def) fieldOf.set(d.index, { scene: at.id, field: def });
  }
  let addedNo = plan.fieldBase + plan.fields.length;
  let addedZoneNo = 0;
  for (const a of session.added) {
    // A place the frame of its fragment left outside goes onto the scene under it (task Р22).
    const row = rowKeyOf(model, placeSurface(model, null, a));
    const at: Owner | null = row?.startsWith("frag:") ? layerOf.get(Number(row.slice(5))) ?? null
      : row ? sceneAt(row) : null;
    const p = placementOf(passage.visits[a.visit]?.part ?? 0);
    const rect = p ? onScene(a.rect, p) : null;
    if (!at || !rect) continue;
    const sc = editable(at);
    if (a.kind === "zone") {
      const titles = new Set((sc.zones ?? []).map((z) => z.title ?? ""));
      do addedZoneNo += 1; while (titles.has(`Зона ${addedZoneNo}`));
      addZone(at, { id: nextZone(), title: `Зона ${addedZoneNo}`, ...shapeOf(at, a.visit, rect),
        ...(at.element ? { element: at.element } : {}) });
    } else {
      addedNo += 1;
      const def = newField(`Поле ${addedNo}`, null);
      sc.fields = [...(sc.fields ?? []), { field: def.id, ...rect, ...(at.element ? { element: at.element } : {}) }];
    }
  }

  /** `zone:<id>` or `field:<field>` of a place of the Tab order when it was made on the scene, else null. */
  const focusTarget = (t: FocusTarget, scene: string): string | null => {
    if (t.kind === "scenario-zone") return `zone:${t.id}`;
    if (t.kind === "scenario-field") return `field:${t.id}`;
    if (t.kind === "zone") {
      const theirs = actions.zones[t.index].scenario;
      const made = zoneOfDraft.get(t.index);
      return theirs ? `zone:${theirs.id}` : made?.scene === scene ? `zone:${made.zone}` : null;
    }
    const made = fieldOf.get(t.index);
    return made?.scene === scene ? `field:${made.field.id}` : null;
  };
  // The Tab order of a scene (task Р30, cards 19.9 and 19.61): the places the presses found, then the other places of
  // the scene in the order it had — written or derived — so no place drops out of the walk.
  for (const f of plan.focus) {
    const at = sceneOfRef(f.scene);
    if (!at) continue;
    const chain: string[] = [];
    for (const t of f.order) {
      const target = focusTarget(t, at.id);
      if (target && !chain.includes(target)) chain.push(target);
    }
    if (!chain.length) continue;
    const sc = editable(at);
    const rest = focusOrder(sc).filter((x) => !chain.includes(x));
    sc.focus = { ...sc.focus, order: [...chain, ...rest] };
  }

  // Transitions by time.
  const pauses: { device: string; scene: string; note: string }[] = [];
  for (const t of plan.times) {
    const from = sceneOfRef(t.from);
    const to = sceneFrom(t.visit);
    if (!from || !to || to.device !== from.device || to.id === from.id) continue;
    const sc = editable(from);
    const effect: Effect = t.delayMs > 0 ? { goto: to.id, delayMs: t.delayMs } : { goto: to.id };
    sc.onEnter = { branches: [{ effects: [effect] }] };
    if (t.draft) {
      const cause = passage.visits[t.visit]?.cause;
      const row = cause?.kind === "pause" ? passage.pauses[cause.pause] : undefined;
      const span = row ? ` ${clock(row.t)}–${row.end !== null ? clock(row.end) : "конец записи"}` : "";
      pauses.push({ device: from.device, scene: from.id, note: `переход через паузу записи${span}` });
    }
  }

  // The final, the operation and the goal.
  let operations = s.operations;
  let goal = s.goal;
  const final = plan.final ? sceneOfRef(plan.final.scene) : null;
  if (final && plan.operation && !intoScenario) {
    const opId = `op-${maxSerial((s.operations ?? []).map((o) => o.id), "op-") + 1}`;
    operations = [...(s.operations ?? []), { id: opId, title: plan.operation.name }];
    const sc = editable(final);
    const effects: Effect[] = [{ operation: opId }, { finish: {} }];
    sc.onEnter = { branches: [{ effects: [...(sc.onEnter?.branches?.[0]?.effects ?? []), ...effects] }] };
    const checks = (s.goal?.checks ?? []).slice();
    checks.push({ when: { operation: opId, done: true } });
    for (const g of plan.goal) {
      if (g.kind !== "field") continue;
      const f = fieldOf.get(g.field);
      if (f?.field.correct && typeof f.field.correct === "object") {
        checks.push({ when: { field: f.field.id, check: f.field.correct }, critical: false, weight: 1 });
      }
    }
    goal = { checks };
  }

  // Put the scenes made into their devices: at the end, or at the end of the chosen stage.
  for (const m of made.values()) {
    counts.scenes += 1;
    const v = variantOf(m.device);
    if (stage) {
      const last = v.scenes.map((x) => x.stage).lastIndexOf(stage);
      if (last >= 0) {
        v.scenes.splice(last + 1, 0, m.scene);
        continue;
      }
    }
    v.scenes.push(m.scene);
  }

  // The route.
  let routeCut = 0;
  let madeRoute: { device: string; route: Route } | null = null;
  let routeTwin: ApplyResult["routeTwin"] = null;
  const startRef = plan.start ?? plan.routeStart;
  const start = startRef ? sceneOfRef(startRef) : null;
  if (plan.route) {
    const dev = start?.device ?? [...made.values()][0]?.device;
    const v = dev ? variantOf(dev) : null;
    if (v) {
      const milestones: Milestone[] = [];
      const sceneById = (id: string) => v.scenes.find((x) => x.id === id);
      // Where the scenario leads from the step, and where the pass went. A zone of the scenario that leads elsewhere
      // keeps its milestone (card 19.42), but no arrow goes from it. The clicks of one zone that led to different
      // scenes: the pass left the way of the scenario there, the step and the steps up to the next one on the same
      // scene are no milestones — their arrows would contradict the transitions.
      let away: string | null = null;
      let open = true;
      const links: RouteLink[] = [];
      for (const st of plan.route.steps) {
        let m: (Omit<Milestone, "id"> & { scene: string }) | null = null;
        let went: string | null = null;
        let leads: string | null = null;
        let theirs = false;
        if (st.kind === "zone") {
          const z = eventZone.get(st.event);
          const c = actions.zones[st.zone].clicks.find((x) => x.event === st.event);
          theirs = !!actions.zones[st.zone].scenario;
          if (z && c) {
            m = { scene: z.scene, on: { zone: z.zone } };
            went = leadOf(c.outcome, c.visit, { device: v.id });
            const zone = sceneById(z.scene)?.zones?.find((x) => x.id === z.zone);
            leads = zone ? leadsIn(zone, z.scene) : null;
          }
        } else if (st.kind === "key") {
          const k = keyOf.get(st.key);
          if (k) {
            m = { scene: k.scene, on: { key: k.key } };
            const d = actions.keys[st.key];
            went = leadOf(d.outcome, d.visit, { device: v.id });
            const b = sceneById(k.scene)?.keys?.find((x) => x.id === k.key);
            leads = b ? leadsIn(b, k.scene) : null;
          }
        } else {
          const f = fieldOf.get(st.field);
          const right = f?.field.correct ? { when: { valid: true } } : {};
          if (f) m = { scene: f.scene, on: { field: f.field.id }, ...right };
        }
        if (!m || !sceneById(m.scene)) continue;
        if (away !== null && m.scene !== away) {
          routeCut += 1;
          continue;
        }
        away = null;
        if (went !== leads && !theirs) {
          away = m.scene;
          routeCut += 1;
          continue;
        }
        const id = `m${milestones.length + 1}`;
        const prev = milestones[milestones.length - 1];
        if (prev && open) links.push({ from: prev.id, to: id });
        milestones.push({ id, ...m });
        open = went === leads;
      }
      const routeSerial = maxSerial(s.variants.flatMap((x) => (x.routes ?? []).map((r) => r.id)), "route-");
      const route: Route = { id: `route-${routeSerial + 1}`, title: plan.route.name, rating: 1, milestones, links,
        traps: [] };
      const twin = milestones.length
        ? (v.routes ?? []).find((x) => routeSignature(x) === routeSignature(route)) : undefined;
      if (twin) routeTwin = { device: v.id, id: twin.id, title: twin.title };
      else if (milestones.length) {
        v.routes = [...(v.routes ?? []), route];
        madeRoute = { device: v.id, route };
        counts.milestones = milestones.length;
      }
    }
  }

  // The start of a new scenario, and of each device made.
  for (const v of variants) {
    if (!intoScenario && start && v.id === start.device) v.start = start.id;
    else if (madeDevices.has(v.id) || !v.scenes.some((x) => x.id === v.start)) v.start = v.scenes[0]?.id ?? v.start;
  }
  // A new scenario keeps no empty device the recording did not use.
  const used = new Set(deviceId.values());
  const kept = intoScenario ? variants : variants.filter((v) => used.has(v.id) || v.scenes.length > 0);

  // The marks that pin the entry of a scene, once it is final.
  for (const p of pauses) {
    const sc = kept.find((v) => v.id === p.device)?.scenes.find((x) => x.id === p.scene);
    if (sc) marks.push({ kind: "pause", device: p.device, scene: p.scene, pin: enterPin(sc), note: p.note });
  }
  for (const n of plan.notes) {
    if (n.kind !== "time-existing") continue;
    const v = kept.find((x) => x.scenes.some((sc) => sc.id === n.scene));
    const sc = v?.scenes.find((x) => x.id === n.scene);
    if (v && sc) {
      const seconds = Math.round(n.delayMs / 1000);
      marks.push({ kind: "no-time", device: v.id, scene: sc.id, seconds, pin: enterPin(sc) });
    }
  }

  // A click on a zone of the scenario that went elsewhere: the reaction stays, the «Проверки» say it (card 19.53).
  for (const n of plan.notes) {
    if (n.kind !== "zone-differs") continue;
    const at = eventZone.get(n.event);
    const v = at ? kept.find((x) => x.scenes.some((sc) => sc.id === at.scene)) : undefined;
    const zone = v?.scenes.find((sc) => sc.id === at!.scene)?.zones?.find((z) => z.id === at!.zone);
    if (!at || !v || !zone) continue;
    const name = zone.title ?? zone.id;
    const went = plan.sceneName(n.recorded);
    const leads = n.reaction ? `на «${plan.sceneName({ kind: "existing", key: n.reaction })}»` : "без перехода";
    const ms = madeRoute?.device === v.id
      ? madeRoute.route.milestones.findIndex((m) => m.scene === at.scene && typeof m.on === "object" && "zone" in m.on
        && m.on.zone === at.zone)
      : -1;
    const text = ms >= 0
      ? `Маршрут «${madeRoute!.route.title}»: после вехи ${ms + 1} «${name}» запись ведёт на «${went}», зона — ${leads}`
      : `Зона «${name}»: в записи клик ведёт на «${went}», зона — ${leads}`;
    marks.push({ kind: "leads", device: v.id, scene: at.scene, zone: at.zone, text, pin: reactionPin(zone) });
  }

  // Where the route and the devices came from (cards 19.52, 19.54).
  const visits = passage.visits;
  const lastVisit = visits[Math.min(cut, visits.length) - 1];
  const endT = plan.final ? visits[plan.final.visit]?.t ?? lastVisit?.t ?? 0 : rec.events[rec.events.length - 1]?.t
    ?? lastVisit?.t ?? 0;
  const pass = `${clock(visits[0]?.t ?? 0)}–${clock(endT)}${plan.final ? ", до финала" : ""}`;
  const fileFacts: [string, string][] = input.file ? [["Файл", input.file]] : [];
  for (const v of kept) {
    const own = madeRoute?.device === v.id ? madeRoute.route : null;
    const isNew = madeDevices.has(v.id);
    if (!own && !isNew) continue;
    const routeFacts: [string, string][] = own ? [...fileFacts, ["Проход", pass]] : [];
    let deviceFacts: [string, string][] | null = null;
    if (isNew) {
      counts.devices += 1;
      const n = [...made.values()].filter((m) => m.device === v.id).length;
      const stageTitle = stage ? s.stages?.find((x) => x.id === stage)?.title : undefined;
      deviceFacts = [...fileFacts, ["Сцены", `${n}${stageTitle ? `, этап «${stageTitle}»` : ""}`]];
      if (own) deviceFacts.push(["Маршрут", `${own.title}, вех ${own.milestones.length}`]);
    }
    marks.push({ kind: "origin", device: v.id, route: own?.id ?? null, routeFacts, deviceFacts });
  }

  // The frames lie in the folder by their numbers.
  const media = [...s.media, ...added.sort((a, b) => a.frame - b.frame).map((x) => x.item)];
  const scenario: Scenario = {
    ...s,
    media,
    // No frame went to the gallery (an import into the scenes of the scenario): no empty folder either (card 19.53).
    mediaFolders: added.length ? [...folders, { id: folderId, title: folderTitle }] : folders,
    fields,
    variants: kept,
    ...(operations !== undefined ? { operations } : {}),
    ...(goal !== undefined ? { goal } : {}),
  };
  const firstMade = [...made.values()][0];
  return {
    scenario,
    marks,
    device: start?.device ?? firstMade?.device ?? kept[0]?.id ?? "",
    scene: (start && made.has(refKey(startRef!)) ? start.id : null) ?? firstMade?.id ?? null,
    folder: added.length ? folderId : null,
    dropped,
    mixed,
    routeCut,
    counts,
    route: madeRoute ? { device: madeRoute.device, id: madeRoute.route.id, title: madeRoute.route.title } : null,
    routeTwin,
  };

  /** Adds a new device for a device of the plan. */
  function newDevice(d: PlannedDevice): string {
    const id = suffixedId("custom", taken);
    taken.add(id);
    const v: Variant & { scenes: Scene[] } = {
      id, title: d.name, preset: "custom", type: "desktop", screen: { ...d.screen },
      ...(dpr !== 1 ? { dpr } : {}), scale: { ...DEFAULT_SCALE }, start: "", scenes: [],
    };
    variants.push(v);
    madeDevices.add(id);
    return id;
  }
}

/**
 * The scene key of the row a place was drawn on: a scene, a return made a scene, a fragment, a scene of the scenario.
 *
 * @param m - The model.
 * @param owner - The stable key of the row: `scene@<frame>`, `visit:<i>`, `element:<frame>`, `existing:<key>`.
 * @returns The key `new:<i>`, `frag:<frame>`, `existing:<key>`, or null.
 */
function rowKeyOf(m: ImportModel, owner: string): string | null {
  const { roles } = m.analysis;
  const row = rowOf(roles, owner);
  if (row.startsWith("scene:")) return `new:${row.slice(6)}`;
  if (row.startsWith("element:")) return `frag:${row.slice(8)}`;
  if (row.startsWith("existing:")) return row;
  if (row.startsWith("visit:") && m.finalVisit === Number(row.slice(6))) return `new:${roles.scenes.length}`;
  return null;
}
