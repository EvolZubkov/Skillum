/**
 * @module features/sim-editor/recording/plan
 * @description The plan of an import, plan of the recording import, stage И1, task Р9 (decisions 6, 11, 12, 14, 16,
 * 18; cards 19.6, 19.33, 19.34, 19.36, 19.40–19.42, 19.44, 19.49). Puts together what the pass (`./visits`), the
 * roles (`./roles`) and the drafts (`./actions`) found into what the import would create, and words the summary and
 * the report of the import window.
 *
 * - **Device** (decision 6, task Р17, cards 19.44–19.46): the screen of a part is its frame size divided by the DPR. A
 *   screen that fits a device of the scenario goes into it; parts with one screen share one new device «Экран W × H».
 *   A later part that fits nothing is fitted into the device of the first part with margins, so the transition between
 *   the parts stays; the first part that fits nothing gets a new device. The author may choose for each part: a new
 *   device with its name, fit into a device (with margins or cropped), or skip the part. A transition between two
 *   devices is impossible: it goes to the report. A new scenario has its devices too (task Р18): the empty device it
 *   starts with takes the frames of its screen.
 * - **Zones of the scenario** (decision 6, card 19.42): a click on a zone of a scene of the scenario gives no new zone,
 *   only a milestone; a recorded transition the reaction of the zone does not make goes to the report.
 * - **Rows** (cards 19.40, 19.41): the start, the final and the order of the milestones follow the order of the rows
 *   given as a parameter; the transitions stay as recorded. The rows are keys: `scene:<index>`, `visit:<index>` (a
 *   return made a scene by the author), `existing:<key>`, `element:<frame>`, `series:<index>`, `frame:<id>`
 *   (candidates and skipped frames); {@link defaultRows} gives the order of the pass.
 * - **Start and final** (decision 11): the start is the scene of the first row; the final — the last new scene of the
 *   rows, or what the author marked: a scene (its first visit) or a return (it becomes a scene of its own with the
 *   same image). A recording of one scene has no final. On an import into a scenario the start and the final are the
 *   scenario's: the cut is the first visit of one of its final scenes. The actions on the final visit and after it
 *   give no zones and no milestones: «После финала: N действий» in the report.
 * - **Operation and goal** (decision 12): an operation named after the final scene with the goal check «операция
 *   выполнена»; a field with the right value from `--text` — a check too, not critical, weight 1.
 * - **Route** (decision 14): «Записанный проход», or «Записанный проход 2» and on when the name is taken; a milestone
 *   per accepted action before the final. With rows moved, the milestones go by the row of each action and by time
 *   within a row; a milestone after one whose transition does not lead to its scene gives the summary line «Маршрут:
 *   после вехи N переход ведёт не на сцену строки M».
 * - **Transitions by time** (decision 18): a visit that came by itself (`time`, `pause`) between two scenes gives the
 *   scene before it a reaction on entry «Перейти» with the delay, not longer than 60 s (a report line); across a pause
 *   the reaction is a draft. None from the final scene, none after the cut, none from a scene of the scenario (a
 *   report line: the import does not change its reactions). One per scene: the first.
 * - **Tab order** (task Р30, cards 19.9 and 19.61): the walk of the drafts (`./focus-walk`) regrouped by the scenes of
 *   the plan, before the cut, with the places it keeps; the summary names the found presses of every scene, the
 *   report a scene where some were not found.
 */
import { sameScene } from "./actions";
import type { Actions, Outcome, Step } from "./actions";
import type { Rect } from "./compare";
import { ordersOf, type FocusStep, type FocusTarget } from "./focus-walk";
import { nameOrTemplate, type NameBook } from "./names";
import type { Roles, SceneRef } from "./roles";
import type { Recording } from "./schema";
import type { Passage } from "./visits";

/** The longest delay of a transition by time, ms (decision 18). */
export const MAX_TIME_DELAY_MS = 60_000;

/** The name of the route an import makes (decision 14). */
export const ROUTE_NAME = "Записанный проход";

/** A device of the scenario a part may go into. */
export interface ExistingDevice {
  id: string;
  name: string;
  /** The size of its scene, CSS px. */
  scene: { w: number; h: number };
}

/** The scenario a recording is imported into. */
export interface ExistingScenario {
  devices: readonly ExistingDevice[];
  /** The keys of its scenes with «Завершить прогон» on entry. */
  finals: readonly string[];
  /** The names of its routes. */
  routes: readonly string[];
  /** The names of its scenes, by key. */
  sceneNames: ReadonlyMap<string, string>;
  /** How many fields it has: the new ones are numbered after them. */
  fieldCount: number;
  /** The combinations of the key bindings of its scenes, by key: pressed there again, they make no new binding. */
  sceneKeys?: ReadonlyMap<string, readonly string[]>;
}

/** What the author marked as the final (cards 19.33, 19.34). */
export type FinalMark = { kind: "scene"; index: number } | { kind: "visit"; visit: number };

/** The input of {@link buildPlan}. */
export interface PlanInput {
  rec: Recording;
  passage: Passage;
  roles: Roles;
  actions: Actions;
  /** The book of names of the import window: it keeps the numbers through recomputations. */
  names: NameBook;
  /** The scale of the frames. */
  dpr: number;
  /** The rows in the order of the list; the order of the pass when omitted. */
  rows?: readonly string[];
  /** The author's names by row key. */
  own?: ReadonlyMap<string, string>;
  /** The author's final; the rule when omitted. */
  finalMark?: FinalMark | null;
  /** The scenario the recording goes into; a new scenario when omitted. */
  existing?: ExistingScenario;
  /** The devices of a new scenario (task Р18): a part with the same screen goes into one of them. */
  devices?: readonly ExistingDevice[];
  /** Draft zones the author deleted, by index (card 19.18). */
  removedZones?: ReadonlySet<number>;
  /** Fitted frames of draft zones, by index: a click left outside its frame gets a zone of its own (card 19.13). */
  zoneRects?: ReadonlyMap<number, Rect>;
  /** Zones and places of fields the author drew, by the row they lie on (cards 19.15, 19.17). */
  added?: readonly { kind: "zone" | "field"; row: string }[];
  /** Where the frames of a part go, by part index (cards 19.44, 19.46); the default when omitted. */
  parts?: ReadonlyMap<number, PartChoice>;
}

/** Where the frames of a part go (decision 6). */
export type PartChoice =
  /** A device of the scenario, or the new device of an earlier part (`new:<part>`), of the same screen. */
  | { kind: "device"; device: string }
  /** A new device of its own; the name of the author, else «Экран W × H». */
  | { kind: "new"; name?: string }
  /** Fitted into a device of another screen: with margins or cropped. */
  | { kind: "fit"; device: string; how: "pad" | "crop" }
  | { kind: "skip" };

/** A part of the recording and where it goes. */
export interface PlannedPart {
  index: number;
  /** Its screen, CSS px. */
  screen: { w: number; h: number };
  choice: PartChoice;
  /** The author chose it. */
  own: boolean;
}

/** A device the frames go into. */
export interface PlannedDevice {
  /** The id of the scenario's device, or `new:<part>` — the part that made the new one. */
  key: string;
  /** The screen, CSS px. */
  screen: { w: number; h: number };
  /** The parts of the recording that go into it. */
  parts: number[];
  /** The id of the scenario's device, or null for a new one. */
  existing: string | null;
  name: string;
  /** The parts fitted into it from another screen. */
  fit: { part: number; how: "pad" | "crop" }[];
}

/** A scene the import creates. */
export interface PlannedScene {
  ref: SceneRef;
  row: string;
  name: string;
  /** The visit it starts at. */
  visit: number;
  /** The frame of its image. */
  image: number;
  /** For a return made a scene: the scene it returned to. */
  of: SceneRef | null;
}

/** An element the import creates: a layer of a fragment or a scrolled list of a series. */
export interface PlannedElement {
  kind: "layer" | "scroll";
  row: string;
  name: string;
  /** The frame of the fragment, or the index of the series. */
  source: number;
  /** A layer: the frame its image is cut from — the fragment's, or a candidate the author used (card 19.60). */
  image?: number;
  /**
   * A layer that is a hidden element, or a series that is a scrolling element, of a scene of the scenario: its id — no
   * new element, no upload (tasks Р23, Р27).
   */
  existing?: string;
}

/** The final of the import. */
export interface PlannedFinal {
  scene: SceneRef;
  /** The visit the run ends at: everything from it on goes to the report. */
  visit: number;
  /** `rule` — the last new scene of the rows; `author` — marked; `scenario` — a final scene of the scenario. */
  source: "rule" | "author" | "scenario";
  /** For a return made a scene: the scene it returned to. */
  of: SceneRef | null;
}

/** A transition by time (decision 18). */
export interface TimeTransition {
  from: SceneRef;
  to: SceneRef;
  /** The visit that came by itself. */
  visit: number;
  delayMs: number;
  /** Across a pause: a draft. */
  draft: boolean;
}

/** A check of the goal (decision 12). */
export type GoalCheck =
  | { kind: "operation"; operation: string }
  | { kind: "field"; field: number; name: string; value: string; critical: false; weight: 1 };

/** The counts of the summary. */
export interface PlanCounts {
  /** New devices. */
  devices: number;
  scenes: number;
  zones: number;
  /** Of them drawn by the author. */
  addedZones: number;
  fields: number;
  addedFields: number;
  layers: number;
  /** The frames of the new layers other than their images, before the cut: candidates of elements (card 19.60). */
  elementCandidates: number[];
  keys: number;
  scrolls: number;
  milestones: number;
  times: number;
}

/** Facts of the plan for the report and the summary. */
export type PlanNote =
  /** Actions on the final visit and after it (decision 11). */
  | { kind: "after-final"; actions: number; clicks: number; onFinal: boolean }
  /** A screen stood longer than 60 s before it changed by itself. */
  | { kind: "time-capped"; visit: number; delayMs: number }
  /** A scene of the scenario changed by itself: the import does not give it a transition. */
  | { kind: "time-existing"; visit: number; scene: string; delayMs: number }
  /** After milestone `after` the transition does not lead to the scene of row `row` (both from 1). */
  | { kind: "route-mismatch"; after: number; row: number }
  /** A click on a zone of the scenario led elsewhere than its reaction does: the reaction stays (card 19.42). */
  | { kind: "zone-differs"; event: number; zone: string; recorded: SceneRef; reaction: string | null }
  /** A transition between two devices: not imported (card 19.46). */
  | { kind: "cross-device"; event: number; to: SceneRef };

/** The Tab order of a scene the import writes (task Р30). */
export interface PlannedFocus {
  scene: SceneRef;
  /** The places in the order the presses found, kept ones only. */
  order: FocusTarget[];
  /** The presses of Tab with no outcome on the scene before the cut. */
  presses: number;
  /** Of them matched to a place. */
  found: number;
}

/** The plan of an import. */
export interface ImportPlan {
  /** A new scenario, or an import into an existing one. */
  into: "new" | "scenario";
  devices: PlannedDevice[];
  /** The parts of the recording and where each goes. */
  parts: PlannedPart[];
  /** The rows the plan was made by. */
  rows: string[];
  /** Whether the rows differ from the order of the pass. */
  reordered: boolean;
  /** The new scenes, kept ones only, in the order of the rows. */
  scenes: PlannedScene[];
  elements: PlannedElement[];
  /** The start; null on an import into a scenario. */
  start: SceneRef | null;
  /** Where the route starts. */
  routeStart: SceneRef | null;
  final: PlannedFinal | null;
  /** The scene of every visit, with a return made a scene. */
  visitScene: (SceneRef | null)[];
  /** The kept drafts, by index. */
  zones: number[];
  keys: number[];
  fields: { index: number; name: string }[];
  /** The fields the scenario has: the new ones are numbered after them. */
  fieldBase: number;
  operation: { name: string } | null;
  goal: GoalCheck[];
  route: { name: string; steps: Step[] } | null;
  times: TimeTransition[];
  /** The Tab order of every scene with a press (task Р30). */
  focus: PlannedFocus[];
  counts: PlanCounts;
  notes: PlanNote[];
  /** The name of a scene by reference. */
  sceneName: (ref: SceneRef) => string;
}

/**
 * The rows in the order of the pass: a row per thing at its first visit.
 *
 * @param passage - The pass.
 * @param roles - The roles.
 * @returns The row keys.
 */
export function defaultRows(passage: Passage, roles: Roles): string[] {
  const rows: string[] = [];
  const seen = new Set<string>();
  const add = (k: string) => {
    if (!seen.has(k)) {
      seen.add(k);
      rows.push(k);
    }
  };
  for (const v of passage.visits) {
    if (!v.first) continue;
    const r = roles.roles.get(v.frame);
    if (!r) continue;
    if (r.kind === "scene") add(`scene:${r.index}`);
    // A candidate of an element stands under its element, as a candidate of a scene under its scene (card 19.60).
    else if (r.kind === "fragment") add(r.element === undefined ? `element:${v.frame}` : `frame:${v.frame}`);
    else if (r.kind === "scroll") add(`series:${r.series}`);
    else {
      if (r.kind === "candidate" && r.scene.kind === "existing") add(`existing:${r.scene.key}`);
      add(`frame:${v.frame}`);
    }
  }
  return rows;
}

/**
 * Put together the plan of an import.
 *
 * @param input - The analysis, the names, the scale, the rows and the author's marks.
 * @returns The plan.
 */
export function buildPlan(input: PlanInput): ImportPlan {
  const { rec, passage, roles, actions, names, existing } = input;
  const passRows = defaultRows(passage, roles);
  const rows = input.rows ? [...input.rows] : passRows;
  const reordered = rows.length !== passRows.length || rows.some((r, i) => r !== passRows[i]);
  const pos = new Map(rows.map((r, i) => [r, i]));
  const at = (row: string) => pos.get(row) ?? rows.length;
  const firstVisit = new Map<number, number>();
  for (const v of passage.visits) if (v.first) firstVisit.set(v.frame, v.index);
  const notes: PlanNote[] = [];

  // Names: scenes in the order of the pass, then the elements; the book keeps the numbers.
  const own = (row: string) => input.own?.get(row);
  const newSceneNames = roles.scenes.map((s) =>
    nameOrTemplate(own(`scene:${s.index}`), names.name("scene", String(s.first))),
  );

  // The final.
  const mark = existing ? null : validMark(input.finalMark ?? null);
  const visitScene = [...roles.visitScene];
  let marked: PlannedScene | null = null;
  if (mark?.kind === "visit") {
    const v = passage.visits[mark.visit];
    const ref: SceneRef = { kind: "new", index: roles.scenes.length };
    const row = `visit:${v.index}`;
    marked = {
      ref,
      row,
      name: nameOrTemplate(own(row), names.name("scene", row)),
      visit: v.index,
      image: v.frame,
      of: roles.visitScene[v.index],
    };
    visitScene[v.index] = ref;
  }
  const sceneName = (ref: SceneRef): string => {
    if (ref.kind === "existing") return existing?.sceneNames.get(ref.key) ?? ref.key;
    if (marked && sameScene(ref, marked.ref)) return marked.name;
    return newSceneNames[ref.index];
  };
  const startIndex = (() => {
    for (const r of rows) if (r.startsWith("scene:")) return Number(r.slice(6));
    return roles.scenes.length ? 0 : null;
  })();
  const final = finalOf();
  const cut = final ? final.visit : passage.visits.length;

  // Scenes and elements kept: those reached before the cut, the final one included.
  const scenes: PlannedScene[] = [];
  for (const s of roles.scenes) {
    const visit = firstVisit.get(s.first)!;
    if (visit > cut) continue;
    scenes.push({ ref: { kind: "new", index: s.index }, row: `scene:${s.index}`, name: newSceneNames[s.index], visit,
      image: s.image, of: null });
  }
  if (marked) scenes.push(marked);
  scenes.sort((a, b) => at(a.row) - at(b.row) || a.visit - b.visit);

  const elements: PlannedElement[] = [];
  const elementRows: {
    row: string; kind: PlannedElement["kind"]; source: number; visit: number; existing?: string; image?: number;
  }[] = [];
  for (const [frame, r] of roles.roles) {
    if (r.kind !== "fragment" || r.element !== undefined) continue;
    const image = roles.elements.find((e) => e.first === frame)?.image ?? frame;
    elementRows.push({ row: `element:${frame}`, kind: "layer", source: frame, image,
      visit: firstVisit.get(frame)!, ...(r.layer ? { existing: r.layer } : {}) });
  }
  // A series with a gap or nothing moving in its area makes no panorama, so no element (task Р25, card 19.38).
  for (const s of roles.series.filter((x) => !x.gap && !x.still)) {
    elementRows.push({ row: `series:${s.index}`, kind: "scroll", source: s.index,
      visit: firstVisit.get(s.frames[0] ?? s.start)!, ...(s.element ? { existing: s.element } : {}) });
  }
  elementRows.sort((a, b) => a.visit - b.visit);
  for (const e of elementRows) {
    // A layer that is an element of the scenario is shown by its id: that element is what the import uses.
    const name = e.existing ?? nameOrTemplate(own(e.row), names.name("element", e.row));
    if (e.visit < cut) {
      const existing = e.existing ? { existing: e.existing } : {};
      const image = e.image !== undefined ? { image: e.image } : {};
      elements.push({ kind: e.kind, row: e.row, name, source: e.source, ...image, ...existing });
    }
  }
  elements.sort((a, b) => at(a.row) - at(b.row));

  // Drafts kept, steps of the route.
  const stepVisit = (s: Step): number =>
    s.kind === "zone"
      ? actions.zones[s.zone].clicks.find((c) => c.event === s.event)!.visit
      : s.kind === "key"
        ? actions.keys[s.key].visit
        : actions.fields[s.field].visit;
  // A deleted draft zone gives neither a zone nor a milestone.
  const removed = input.removedZones ?? new Set<number>();
  const steps = actions.steps.filter((s) => !(s.kind === "zone" && removed.has(s.zone)));
  const before = steps.filter((s) => stepVisit(s) < cut);
  const after = steps.filter((s) => stepVisit(s) >= cut);
  if (after.length) {
    notes.push({
      kind: "after-final",
      actions: after.length,
      clicks: after.filter((s) => s.kind === "zone").length,
      // On the final scene: no other scene between the cut and the action (a candidate of the final counts as it).
      onFinal: after.every((s) => {
        for (let k = cut; k <= stepVisit(s); k++) {
          const here = visitScene[k];
          if (!here || !final || !sameScene(here, final.scene)) return false;
        }
        return true;
      }),
    });
  }
  // A zone of the scenario is no new zone: only its milestone stays.
  const zones = [...new Set(before.flatMap((s) => (s.kind === "zone" ? [s.zone] : [])))]
    .filter((z) => !actions.zones[z].scenario)
    .sort((a, b) => a - b);
  for (const s of before) {
    if (s.kind !== "zone") continue;
    const z = actions.zones[s.zone];
    const o = z.clicks.find((c) => c.event === s.event)!.outcome;
    if (!z.scenario || o.kind !== "goto") continue;
    if (o.scene.kind === "existing" && o.scene.key === z.scenario.goto) continue;
    notes.push({ kind: "zone-differs", event: s.event, zone: z.scenario.name, recorded: o.scene,
      reaction: z.scenario.goto });
  }
  const keys = before.flatMap((s) => (s.kind === "key" ? [s.key] : []));
  // The bindings made: one per combination and scene, none where a scene of the scenario has the combination (Р20).
  const keyBindings = new Set<string>();
  for (const ki of keys) {
    const k = actions.keys[ki];
    const at = k.visible !== null ? `frag:${k.visible}` : k.scene.kind === "new" ? `new:${k.scene.index}`
      : `existing:${k.scene.key}`;
    // Also a key on a layer that is a hidden element of that scene (task Р23).
    const vr = k.visible !== null ? roles.roles.get(k.visible) : undefined;
    const theirs = k.visible === null || (vr?.kind === "fragment" && !!vr.layer);
    if (theirs && k.scene.kind === "existing" && existing?.sceneKeys?.get(k.scene.key)?.includes(k.keys)) {
      continue;
    }
    keyBindings.add(`${at}|${k.keys}`);
  }
  const fieldBase = existing?.fieldCount ?? 0;
  // A text typed into a field of the scenario makes no new field: its milestone is on that field (Р20).
  const fields = before
    .flatMap((s) => (s.kind === "field" && !actions.fields[s.field].scenario ? [s.field] : []))
    .map((index, k) => ({ index, name: `Поле ${fieldBase + k + 1}` }));

  const rowOf = (s: Step): string => {
    const v = stepVisit(s);
    const fragment =
      s.kind === "zone"
        ? actions.zones[s.zone].owner.fragment
        : s.kind === "key"
          ? actions.keys[s.key].visible
          : actions.fields[s.field].owner.fragment;
    if (fragment !== null) return `element:${fragment}`;
    const r = roles.roles.get(passage.visits[v].frame);
    if (r?.kind === "scroll") return `series:${r.series}`;
    return sceneRow(visitScene[v]);
  };
  const sceneRow = (ref: SceneRef | null): string => {
    if (!ref) return "";
    if (ref.kind === "existing") return `existing:${ref.key}`;
    if (marked && sameScene(ref, marked.ref)) return marked.row;
    return `scene:${ref.index}`;
  };
  const time = (s: Step) => rec.events[s.event].t;
  const ordered = reordered
    ? [...before].sort((a, b) => at(rowOf(a)) - at(rowOf(b)) || time(a) - time(b) || a.event - b.event)
    : before;
  if (reordered) {
    for (let i = 0; i + 1 < ordered.length; i++) {
      const lead = leadsTo(ordered[i]);
      const next = visitScene[stepVisit(ordered[i + 1])];
      if (lead && next && !sameScene(lead, next)) {
        notes.push({ kind: "route-mismatch", after: i + 1, row: at(rowOf(ordered[i + 1])) + 1 });
      }
    }
  }

  const start: SceneRef | null = existing || startIndex === null ? null : { kind: "new", index: startIndex };
  const routeStart = existing ? (visitScene.find((s) => s !== null) ?? null) : start;
  const hasRoute = ordered.length > 0 && (existing !== undefined || final !== null);
  const route = hasRoute ? { name: freeName(ROUTE_NAME, existing?.routes ?? []), steps: ordered } : null;

  const operation = final && !existing ? { name: sceneName(final.scene) } : null;
  const goal: GoalCheck[] = [];
  if (operation) {
    goal.push({ kind: "operation", operation: operation.name });
    for (const f of fields) {
      const value = actions.fields[f.index].value;
      if (value !== null) goal.push({ kind: "field", field: f.index, name: f.name, value, critical: false, weight: 1 });
    }
  }

  const times = timeTransitions();
  const focus = focusOf();
  const { devices, parts } = devicesOf();
  crossDevice();
  // A click left outside the fitted frame of its zone is a zone of its own.
  const split = zones.reduce((n, z) => {
    const r = input.zoneRects?.get(z);
    if (!r) return n;
    return n + actions.zones[z].clicks.filter((c) => {
      const e = rec.events[c.event];
      if (c.visit >= cut || e.type !== "click") return false;
      return e.x < r.x || e.y < r.y || e.x > r.x + r.w || e.y > r.y + r.h;
    }).length;
  }, 0);
  const keptRows = new Set([...scenes.map((s) => s.row), ...elements.map((e) => e.row)]);
  const addedZones = (input.added ?? []).filter((p) => p.kind === "zone" && keptRows.has(p.row)).length;
  const addedFields = (input.added ?? []).filter((p) => p.kind === "field" && keptRows.has(p.row)).length;
  return {
    into: existing ? "scenario" : "new",
    devices,
    parts,
    rows,
    reordered,
    scenes,
    elements,
    start,
    routeStart,
    final,
    visitScene,
    zones,
    keys,
    fields,
    fieldBase,
    operation,
    goal,
    route,
    times,
    focus,
    counts: {
      devices: devices.filter((d) => d.existing === null).length,
      scenes: scenes.length,
      zones: zones.length + split + addedZones,
      addedZones,
      fields: fields.length + addedFields,
      addedFields,
      layers: elements.filter((e) => e.kind === "layer" && !e.existing).length,
      elementCandidates: elements.filter((e) => e.kind === "layer" && !e.existing)
        .flatMap((e) => roles.elements.find((x) => x.first === e.source)?.frames.filter((f) => f !== e.image) ?? [])
        .filter((f) => (firstVisit.get(f) ?? Infinity) < cut).sort((a, b) => a - b),
      keys: keyBindings.size,
      scrolls: elements.filter((e) => e.kind === "scroll" && !e.existing).length,
      milestones: route ? route.steps.length : 0,
      times: times.length,
    },
    notes,
    sceneName,
  };

  /**
   * The Tab order of the scenes of the plan (task Р30): the presses before the cut on the scene of their visit, a press
   * that reached a place the plan does not keep counted as not found.
   */
  function focusOf(): PlannedFocus[] {
    const keptTarget = (t: FocusTarget | null): FocusTarget | null => {
      if (!t) return null;
      if (t.kind === "zone") return zones.includes(t.index) || actions.zones[t.index].scenario ? t : null;
      if (t.kind === "field") {
        return fields.some((f) => f.index === t.index) || actions.fields[t.index].scenario ? t : null;
      }
      return t;
    };
    const steps: FocusStep[] = actions.focus.steps.flatMap((s) => {
      const scene = s.visit < cut ? visitScene[s.visit] : null;
      if (!scene) return [];
      const to = keptTarget(s.to);
      return [{ ...s, scene, from: keptTarget(s.from), to, reason: to ? s.reason : s.to ? "unknown" : s.reason }];
    });
    return ordersOf(steps).map((o) => ({
      scene: o.scene, order: o.order, presses: o.steps.length, found: o.steps.length - o.missed,
    }));
  }

  /** The author's mark when it names something that is there. */
  function validMark(m: FinalMark | null): FinalMark | null {
    if (!m) return null;
    if (m.kind === "scene") return roles.scenes[m.index] ? m : null;
    const v = passage.visits[m.visit];
    if (!v) return null;
    const r = roles.roles.get(v.frame);
    if (v.first && r?.kind === "scene") return { kind: "scene", index: r.index };
    return roles.visitScene[v.index] && r?.kind !== "skip" ? m : null;
  }

  /** The final by the mark, the scenario or the rule. */
  function finalOf(): PlannedFinal | null {
    if (existing) {
      const finals = new Set(existing.finals);
      for (const v of passage.visits) {
        const s = visitScene[v.index];
        if (s?.kind === "existing" && finals.has(s.key)) {
          return { scene: s, visit: v.index, source: "scenario", of: null };
        }
      }
      return null;
    }
    if (marked) return { scene: marked.ref, visit: marked.visit, source: "author", of: marked.of };
    if (mark?.kind === "scene") {
      const s = roles.scenes[mark.index];
      return { scene: { kind: "new", index: s.index }, visit: firstVisit.get(s.first)!, source: "author", of: null };
    }
    const sceneRows = rows.filter((r) => r.startsWith("scene:")).map((r) => Number(r.slice(6)));
    if (sceneRows.length < 2) return null;
    const s = roles.scenes[sceneRows[sceneRows.length - 1]];
    return { scene: { kind: "new", index: s.index }, visit: firstVisit.get(s.first)!, source: "rule", of: null };
  }

  /** Where a step leads: the scene of the visit it caused, or its own scene. */
  function leadsTo(s: Step): SceneRef | null {
    const v = stepVisit(s);
    const outcome: Outcome =
      s.kind === "zone"
        ? actions.zones[s.zone].clicks.find((c) => c.event === s.event)!.outcome
        : s.kind === "key"
          ? actions.keys[s.key].outcome
          : { kind: "none" };
    if (outcome.kind !== "goto") return visitScene[v];
    let k = v + 1;
    while (k < passage.visits.length && roles.roles.get(passage.visits[k].frame)?.kind === "skip") k++;
    return visitScene[k] ?? outcome.scene;
  }

  /** The transitions by time before the cut. */
  function timeTransitions(): TimeTransition[] {
    const out: TimeTransition[] = [];
    const from = new Set<string>();
    for (const v of passage.visits) {
      if (v.index === 0 || v.index > cut) continue;
      if (v.cause.kind !== "time" && v.cause.kind !== "pause") continue;
      const a = visitScene[v.index - 1];
      const b = visitScene[v.index];
      if (!a || !b || sameScene(a, b)) continue;
      if (final && sameScene(a, final.scene)) continue;
      if (a.kind === "existing") {
        notes.push({ kind: "time-existing", visit: v.index, scene: a.key, delayMs: v.cause.delayMs });
        continue;
      }
      const key = sceneRow(a);
      if (from.has(key)) continue;
      from.add(key);
      if (v.cause.delayMs > MAX_TIME_DELAY_MS) {
        notes.push({ kind: "time-capped", visit: v.index, delayMs: v.cause.delayMs });
      }
      out.push({
        from: a,
        to: b,
        visit: v.index,
        delayMs: Math.min(v.cause.delayMs, MAX_TIME_DELAY_MS),
        draft: v.cause.kind === "pause",
      });
    }
    return out;
  }

  /** The devices of the parts and where each part goes. */
  function devicesOf(): { devices: PlannedDevice[]; parts: PlannedPart[] } {
    const out: PlannedDevice[] = [];
    const planned: PlannedPart[] = [];
    const fits = (a: { w: number; h: number }, b: { w: number; h: number }) =>
      Math.abs(a.w - b.w) <= 1 && Math.abs(a.h - b.h) <= 1;
    const scenarioDevices = existing?.devices ?? input.devices ?? [];
    const deviceOf = (key: string): PlannedDevice | null => {
      const known = out.find((d) => d.key === key);
      if (known) return known;
      const d = scenarioDevices.find((x) => x.id === key);
      if (!d) return null;
      const made: PlannedDevice = { key, screen: d.scene, parts: [], existing: d.id, name: d.name, fit: [] };
      out.push(made);
      return made;
    };
    const fresh = (part: number, screen: { w: number; h: number }, name?: string) => {
      const d: PlannedDevice = { key: `new:${part}`, screen, parts: [part], existing: null,
        name: name?.trim() || `Экран ${screen.w} × ${screen.h}`, fit: [] };
      out.push(d);
      return d;
    };
    for (const p of passage.parts) {
      const screen = screenOf(p.size, input.dpr);
      const own = input.parts?.get(p.index);
      let choice: PartChoice | null = own ?? null;
      if (choice?.kind === "skip") { planned.push({ index: p.index, screen, choice, own: true }); continue; }
      if (choice?.kind === "fit" || choice?.kind === "device") {
        const d = deviceOf(choice.device);
        if (d) {
          d.parts.push(p.index);
          if (choice.kind === "fit") d.fit.push({ part: p.index, how: choice.how });
          planned.push({ index: p.index, screen, choice, own: true });
          continue;
        }
        choice = null;
      }
      if (choice?.kind === "new") {
        fresh(p.index, screen, choice.name);
        planned.push({ index: p.index, screen, choice, own: true });
        continue;
      }
      // The default.
      const match = scenarioDevices.find((d) => fits(d.scene, screen));
      const same = match ? deviceOf(match.id) : out.find((d) => fits(d.screen, screen)) ?? null;
      if (same) {
        same.parts.push(p.index);
        planned.push({ index: p.index, screen, choice: { kind: "device", device: same.key }, own: false });
      } else if (out.length) {
        out[0].parts.push(p.index);
        out[0].fit.push({ part: p.index, how: "pad" });
        planned.push({ index: p.index, screen, choice: { kind: "fit", device: out[0].key, how: "pad" }, own: false });
      } else {
        fresh(p.index, screen);
        planned.push({ index: p.index, screen, choice: { kind: "new" }, own: false });
      }
    }
    return { devices: out.filter((d) => d.parts.length), parts: planned };
  }

  /** The transitions of the kept steps between two devices: impossible, a report line each. */
  function crossDevice(): void {
    const partDevice = new Map<number, string>();
    for (const d of devices) for (const p of d.parts) partDevice.set(p, d.key);
    const deviceOfScene = (ref: SceneRef): string | null => {
      if (ref.kind === "existing") return null;
      const s = scenes.find((x) => sameScene(x.ref, ref));
      const v = s ? passage.visits[s.visit] : undefined;
      return v ? partDevice.get(v.part) ?? null : null;
    };
    for (const s of before) {
      const o: Outcome = s.kind === "zone"
        ? actions.zones[s.zone].clicks.find((c) => c.event === s.event)!.outcome
        : s.kind === "key" ? actions.keys[s.key].outcome : { kind: "none" };
      if (o.kind !== "goto") continue;
      const v = passage.visits[stepVisit(s)];
      const here = partDevice.get(v.part) ?? null;
      const there = deviceOfScene(o.scene);
      if (here !== null && there !== null && here !== there) {
        notes.push({ kind: "cross-device", event: s.event, to: o.scene });
      }
    }
  }
}

/**
 * The screen of frames: their size divided by the scale (decision 6).
 *
 * @param size - The size of the frames, px.
 * @param dpr - The scale.
 * @returns The size of the scene, CSS px.
 */
export function screenOf(size: { w: number; h: number }, dpr: number): { w: number; h: number } {
  const k = dpr > 0 ? dpr : 1;
  return { w: Math.round(size.w / k), h: Math.round(size.h / k) };
}

/**
 * A name that is not taken: the name itself, else with « 2», « 3» and on.
 *
 * @param name - The wanted name.
 * @param taken - The names there are.
 * @returns The free name.
 */
export function freeName(name: string, taken: readonly string[]): string {
  const set = new Set(taken.map((t) => t.trim()));
  if (!set.has(name)) return name;
  let n = 2;
  while (set.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}

/**
 * The Russian word for a count: one, few, many.
 *
 * @param n - The count.
 * @param forms - «клик», «клика», «кликов».
 * @returns The form for the count.
 */
export function plural(n: number, forms: readonly [string, string, string]): string {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}

/**
 * A duration as the report says it: seconds under a minute, else minutes and seconds.
 *
 * @param ms - The duration.
 * @returns «2 с», «1:20».
 */
export function durationText(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} с`;
  return clock(s * 1000);
}

/**
 * A moment of the recording as the list shows it.
 *
 * @param ms - Milliseconds from the start.
 * @returns «0:04», «12:30».
 */
export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** «на «Сцене 003»» for a template name, «на сцене «Вход»» for the author's. */
function onScene(name: string): string {
  const m = /^Сцена (\d+)$/.exec(name);
  return m ? `на «Сцене ${m[1]}»` : `на сцене «${name}»`;
}

/** The count of an action of the summary: «1 клик» when all are clicks, else «8 действий». */
function actionCount(n: { actions: number; clicks: number }): string {
  if (n.clicks === n.actions) return `${n.actions} ${plural(n.actions, ["клик", "клика", "кликов"])}`;
  return `${n.actions} ${plural(n.actions, ["действие", "действия", "действий"])}`;
}

/** «Сцены 003», «сцены «Карточка»»: the scene a Tab order belongs to. */
function ofScene(name: string): string {
  const m = /^Сцена (\d+)$/.exec(name);
  return m ? `«Сцены ${m[1]}»` : `сцены «${name}»`;
}

/** «порядок обхода «Сцены 003» по Tab: найдены 2 нажатия из 3 — проверьте его после импорта» (cards 19.9, 19.61). */
function focusText(f: PlannedFocus, scene: string): string {
  const found = `${plural(f.found, ["найдено", "найдены", "найдено"])} ${f.found} `
    + `${plural(f.found, ["нажатие", "нажатия", "нажатий"])} из ${f.presses}`;
  const check = f.found > 0 && f.found < f.presses ? " — проверьте его после импорта" : "";
  return `порядок обхода ${ofScene(scene)} по Tab: ${found}${check}`;
}

/** «кадры 3, 4, 5 — кандидаты элементов, в сценарий не попадут» (card 19.60). */
function elementCandidatesText(frames: readonly number[]): string {
  const many = frames.length > 1;
  return `${many ? "кадры" : "кадр"} ${frames.join(", ")} — ${many ? "кандидаты" : "кандидат"} элементов, `
    + `в сценарий не ${many ? "попадут" : "попадёт"}`;
}

/**
 * The summary of the import window (cards 19.6, 19.33, 19.34, 19.40, 19.42, 19.44, 19.60).
 *
 * @param plan - The plan.
 * @param folder - The gallery folder the frames go into: the name of the recording.
 * @param twin - The route of the scenario the import would twin (card 19.53): no route is made, the summary names it.
 * @returns The lines: what will be created, the start, final, goal and route, then the route warnings.
 */
export function summaryLines(plan: ImportPlan, folder: string, twin: string | null = null): string[] {
  const c = plan.counts;
  const created = [
    ...(plan.into === "scenario" && c.devices
      ? [c.devices === 1 ? "устройство 1" : `устройств ${c.devices}`]
      : []),
    `сцен ${c.scenes}`,
    `зон ${c.zones}${c.addedZones ? `, из них ${plural(c.addedZones, ["добавлена", "добавлены", "добавлено"])} `
      + `${c.addedZones}` : ""}`,
    `полей ${c.fields}${c.addedFields ? `, из них ${plural(c.addedFields, ["добавлено", "добавлены", "добавлено"])} `
      + `${c.addedFields}` : ""}`,
    `слоёв ${c.layers}`,
    `сочетаний ${c.keys}`,
    ...(c.scrolls ? [`прокручиваемых элементов ${c.scrolls}`] : []),
  ];
  // Only the images of new scenes, layers and panoramas go to the gallery (card 19.42): none — no folder either.
  const gallery = c.scenes + c.layers + c.scrolls > 0 ? `кадры лягут в папку галереи „${folder}“`
    : "в галерею кадры не ложатся: ни один не использован в сцене";
  const unused = c.elementCandidates.length ? ` · ${elementCandidatesText(c.elementCandidates)}` : "";
  const tabs = plan.focus.map((f) => ` · ${focusText(f, plan.sceneName(f.scene))}`).join("");
  const lines = [`Будет создано: ${created.join(", ")}${unused}${tabs} · ${gallery}`];

  const parts: string[] = [];
  // The rule is named when it cut more than the final scene itself (card 19.33); else the final speaks for itself.
  const cutOff = plan.notes.find((n): n is Extract<PlanNote, { kind: "after-final" }> => n.kind === "after-final");
  if (plan.start) parts.push(`Старт «${plan.sceneName(plan.start)}»`);
  if (plan.final && plan.final.source !== "scenario") {
    const f = plan.final;
    const name = plan.sceneName(f.scene);
    let text = `финал «${name}»`;
    if (f.source === "author" && f.of) text += ` — возврат на «${plan.sceneName(f.of)}», отмечен автором`;
    else if (f.source === "author") text += " — отмечен автором";
    else if (cutOff && !cutOff.onFinal) text += " по правилу — последняя новая сцена";
    parts.push(text);
    if (plan.operation) parts.push(`цель: операция «${plan.operation.name}» выполнена`);
  }
  if (plan.route && twin) parts.push(`маршрут не создаётся: такой же уже есть — «${twin}»`);
  else if (plan.route) parts.push(`маршрут «${plan.route.name}», вех ${plan.route.steps.length}`);
  if (cutOff) {
    const where = cutOff.onFinal ? "на финальной сцене" : "на финальной сцене и после неё";
    parts.push(`${where} ${actionCount(cutOff)} — в отчёт`);
  }
  if (!plan.final && !plan.route && !plan.times.length && plan.start) parts.push("Переходов в записи нет");
  if (parts.length) {
    const line = parts.join(" · ");
    lines.push(line[0].toUpperCase() + line.slice(1));
  }
  for (const n of plan.notes) {
    if (n.kind === "route-mismatch") {
      lines.push(`Маршрут: после вехи ${n.after} переход ведёт не на сцену строки ${n.row}`);
    }
  }
  return lines;
}

/** What {@link reportLines} words. */
export interface ReportInput {
  rec: Recording;
  passage: Passage;
  roles: Roles;
  actions: Actions;
  plan: ImportPlan;
}

/**
 * The lines of the report of the import (decision 19): facts to read once, in the order the analysis found them.
 *
 * @param input - The analysis and the plan.
 * @returns The lines.
 */
export function reportLines(input: ReportInput): string[] {
  const { rec, passage, roles, actions, plan } = input;
  // A click is named by its time: its number in the list counts only the clicks that became zones (И2).
  const at = (event: number) => clock(rec.events[event].t);
  const actionName = (event: number) => {
    const e = rec.events[event];
    return e.type === "key" ? `Клавиши ${e.keys}` : e.type === "click" ? `Клик в ${at(event)}` : "Ввод текста";
  };
  const fieldName = (index: number) => plan.fields.find((f) => f.index === index)?.name
    ?? actions.fields[index]?.scenario?.name ?? `Поле ${index + 1}`;
  const lines: string[] = [];
  for (const n of passage.notes) {
    if (n.kind === "target-same-size") lines.push(`Цель сменилась в ${clock(n.t)}`);
    else lines.push(`${actionName(n.event)}: кадра ${n.frame} в записи нет, событие отнесено к текущему кадру`);
  }
  for (const n of roles.notes) {
    if (n.kind === "broken") lines.push(`Кадр ${n.frame} пропущен: файла нет или он не PNG`);
    else if (n.kind === "overflow") lines.push(`Кадр ${n.frame}: окно системы вышло за кадр, кадр — новая сцена`);
    else if (n.kind === "skipped") lines.push(`Кадр ${n.frame} пропущен`);
    else {
      const last = n.frames[n.frames.length - 1];
      const range = n.frames.length > 1 ? `Кадры ${n.frames[0]}–${last}` : `Кадр ${n.frames[0]}`;
      lines.push(`${range}: колесо ничего не прокрутило, пропущено`);
    }
  }
  for (const n of actions.notes) {
    if (n.kind === "outside") lines.push(`Клик в ${at(n.event)} вне окна системы`);
    else if (n.kind === "middle") lines.push(`Клик в ${at(n.event)} средней кнопкой: не импортируется`);
    else if (n.kind === "on-skipped") {
      lines.push(`${actionName(n.event)} на пропущенном кадре ${n.frame}: не импортируется`);
    }
    else if (n.kind === "keys-no-place") {
      // Tab is reported by the order of its scene below (task Р30).
      if (n.tab) continue;
      lines.push(`${n.keys} × ${n.count} ${onScene(plan.sceneName(n.scene))}: экран не изменился, сочетание `
        + "не импортируется");
    } else if (n.kind === "text-no-place") {
      const frame = passage.visits.find((v) => v.events.includes(n.event))?.frame;
      const where = frame !== undefined ? `Кадр ${frame} — з` : "З";
      lines.push(`${where}десь вводили текст: ${n.length} ${plural(n.length, ["символ", "символа", "символов"])}`);
    } else {
      lines.push(`После ввода в «${fieldName(n.field)}» — автодополнение, выбор из него не импортируется`);
    }
  }
  // A Tab order with presses not found (card 19.61): what is written and what the author checks.
  for (const f of plan.focus) {
    if (f.found === f.presses) continue;
    const head = `Tab × ${f.presses} ${onScene(plan.sceneName(f.scene))}: `;
    lines.push(f.found === 0 ? `${head}порядок обхода не найден, сцена обходится в порядке по умолчанию`
      : `${head}порядок обхода найден по ${f.found} ${plural(f.found, ["нажатию", "нажатиям", "нажатиям"])} из `
        + `${f.presses}, остальные места сцены стоят за найденными — проверьте «Порядок обхода»`);
  }
  for (const n of plan.notes) {
    if (n.kind === "after-final") lines.push(`После финала: ${actionCount(n)}`);
    else if (n.kind === "time-capped") {
      lines.push(`Экран сменился сам через ${durationText(n.delayMs)}: задержка сокращена до 60 с`);
    } else if (n.kind === "time-existing") {
      const name = plan.sceneName({ kind: "existing", key: n.scene });
      lines.push(`Сцена «${name}» сменилась сама через ${durationText(n.delayMs)}: в сценарии перехода нет`);
    } else if (n.kind === "zone-differs") {
      const zone = n.reaction ? `на «${plan.sceneName({ kind: "existing", key: n.reaction })}»` : "без перехода";
      lines.push(`${actionName(n.event)}: в записи — переход на «${plan.sceneName(n.recorded)}», у зоны сценария `
        + `«${n.zone}» — ${zone}: реакция не меняется`);
    } else if (n.kind === "cross-device") {
      lines.push(`${actionName(n.event)}: переход на «${plan.sceneName(n.to)}» ведёт на другое устройство — `
        + "не импортируется");
    }
  }
  return lines;
}
