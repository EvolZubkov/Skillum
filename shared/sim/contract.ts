/**
 * @module shared/sim/contract
 *
 * The contract of the «Сценарий в ИС» question type, version 3: what a scenario IS
 * (`scenario.json` of the exchange archive) and what the player RETURNS (the result).
 *
 * A scenario is a COMMON part — kind, task, settings, the look of the system, fonts, the media
 * library, fields, operations, menus, the goal and stages — and DEVICES (`variants` in the file),
 * each with its screen, its graph of SCENES, its start and its ROUTES
 * (`docs/specs/sim-scenario/exchange-format.md`, section 2). A scene is a screenshot with image
 * ELEMENTS in layers (the last one on top), field places, menu places, action ZONES and key
 * bindings. Every EVENT — a zone action, a key binding, a field commit, a menu item, entering a
 * scene — answers with REACTIONS laid out in BRANCHES with conditions (section 6). A run ends with
 * the reaction «Завершить прогон» (`finish`) or «Провал» (`fail`).
 *
 * There is no compatibility with versions 1 and 2: `./upgrade` rejects them with a reason.
 *
 * These types mirror `docs/specs/sim-scenario/scenario.schema.json` and
 * `docs/specs/sim-scenario/result.schema.json` one to one: a field added here without the schema
 * (or the other way round) is the «silent erasure» class of bug — an editor writing what the
 * exchange format drops.
 *
 * Pure types, framework-free — safe to bundle into the SCORM runtime.
 */
import type { AnswerRuleSet } from "@shared/answer-check";
import type { ZoneShape } from "./geometry";

export type { Point, ZoneShape } from "./geometry";

/** `format` value of a scenario file. */
export const SCENARIO_FORMAT = "skillum.sim-scenario";
/** `format` value of a result document. */
export const RESULT_FORMAT = "skillum.sim-result";
/** Scenario contract version this module implements. */
export const CONTRACT_VERSION = 3;
/** Result document version the engine writes. */
export const RESULT_VERSION = 3;

/** A rectangle in stage pixels; `x`, `y` is the top-left corner. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Pixel size of a screen or an image. */
export interface Size {
  w: number;
  h: number;
}

/** A frame `[x, y, w, h]` in stage pixels. */
export type Rect4 = [number, number, number, number];

/** What a scenario is for: judging a skill, or studying behaviour without a verdict. */
export type ScenarioKind = "control" | "research";

/**
 * The type of a device. Only `desktop` is described by this version of the file; `tablet` and
 * `phone` arrive with step 9 and are already valid in a result.
 */
export type Device = "desktop" | "tablet" | "phone";

/** Mouse actions of a zone. */
export type ZoneAction = "click" | "dblclick" | "rightclick" | "hover" | "drag";

/** Kinds of action a cost is set for (exchange-format.md, section 7). */
export type ActionKind = "click" | "rightclick" | "dblclick" | "hover" | "drag" | "key" | "focus" | "field" | "fieldKey";

/** Cost of an action by its kind, in steps; absent kinds take the system default. */
export type ActionCosts = Partial<Record<ActionKind, number>>;

/** A colour `#RRGGBB`. */
export type Color = string;

// ── Common part ─────────────────────────────────────────────────────────────

/** The task text and the facts about a scenario. */
export interface ScenarioMeta {
  title: string;
  task: string;
  /** `ru`, `en-US`. */
  language?: string;
  /** The information system the scenario is played in; shown in the scenario summary. */
  system?: string;
  createdAt?: string;
  tool?: { name?: string; version?: string };
}

/** Scenario-wide settings, common to every device (exchange-format.md, section 3.1). */
export interface Settings {
  normSeconds?: number;
  limitSeconds?: number | null;
  /** A hint after `afterStalls` steps without progress in a row; defaults `true` and 3. */
  hints?: { enabled?: boolean; afterStalls?: number };
  /** Which counters the participant sees; every one defaults to `false`. */
  counters?: { actions?: boolean; errors?: boolean; idle?: boolean };
  /** Research only: the participant may finish by «Я закончил»; default `true`. */
  finishButton?: boolean;
  /** Default costs by action kind. */
  costs?: ActionCosts;
  /** Rating of a run outside every declared route, in (0; 1]; absent — judged against the optimum. */
  otherRouteRating?: number;
  /** Pass threshold of the «Эффективность» axis, in (0; 1]; absent — no threshold. */
  minEfficiency?: number;
}

/** How text looks in a field place. */
export interface TextStyle {
  font?: string;
  fallbackFont?: string;
  /** Stage pixels. */
  size?: number;
  bold?: boolean;
  italic?: boolean;
  color?: Color;
  align?: "left" | "center" | "right";
  indent?: number;
}

/** Border and background of a field in one state. */
export interface FrameState {
  borderColor?: Color;
  borderWidth?: number;
  background?: Color;
}

/** Border and background of a field, normal and focused. */
export interface FrameStyle {
  normal?: FrameState;
  focus?: FrameState;
}

/** The look inside the frame (decision 48); the look outside the frame belongs to the test template. */
export interface Look {
  text?: TextStyle;
  frame?: FrameStyle;
  caret?: Color;
  selection?: { background?: Color; color?: Color };
  focusRing?: { color?: Color; width?: number; offset?: number };
  shadow?: { color?: Color; opacity?: number; dx?: number; dy?: number; blur?: number };
}

/** A font face embedded in the scenario. */
export interface FontDef {
  id: string;
  family: string;
  weight?: 400 | 700;
  style?: "normal" | "italic";
  /** `fonts/<name>.woff2|woff|ttf|otf` inside the archive; a media-library address once stored. */
  file: string;
}

/** A folder of the image gallery. */
export interface MediaFolder {
  id: string;
  title: string;
  parent?: string;
}

/** An image of the scenario's library. */
export interface MediaItem {
  id: string;
  /** The name without extension; also the file name in the archive. */
  title: string;
  folder?: string;
  /** Path inside the exchange archive, `media/<folders>/<name>`; a media-library address once stored. */
  file: string;
  w: number;
  h: number;
}

/** The value of a field: text, a check box's `true` / `false`, a choice's option `value`. */
export type FieldValue = string | boolean;

/** An option of a choice field. */
export interface ChoiceOption {
  label: string;
  value: string;
}

/** A field described once for every scene and device (exchange-format.md, section 3.5). */
export interface FieldDef {
  id: string;
  title?: string;
  kind: "text" | "check" | "choice";
  /** Choice only. */
  options?: ChoiceOption[];
  /** Text only: `keyboard` — typed by the participant; `effect` — written by a reaction. */
  fill?: "keyboard" | "effect";
  initial?: FieldValue;
  /** Text — answer rules (PRD-57); check — `true` / `false`; choice — an option's `value`. */
  correct?: AnswerRuleSet | boolean | string;
  /** «Неверный ввод — сбой»: a wrong value at commit is a fault. Requires `correct`. */
  inputFault?: boolean;
  /** Text only: input mask. */
  mask?: string;
  allowPaste?: boolean;
  hint?: string;
}

/** A significant step of the task, marked by the `operation` reaction (control only). */
export interface OperationDef {
  id: string;
  title: string;
}

/** A stage of the task: a named group of scenes, the same across devices. */
export interface StageDef {
  id: string;
  title: string;
}

// ── Conditions ──────────────────────────────────────────────────────────────

/** One condition (exchange-format.md, section 6.2). */
export type ConditionAtom =
  | { filled: string[] }
  | { empty: string[] }
  | { field: string; check: AnswerRuleSet }
  | { field: string; is: boolean | string }
  | { visible: string }
  | { hidden: string }
  | { operation: string; done: boolean }
  /** `onCommit` and field milestones only. */
  | { valid: boolean }
  /** `onCommit` and field milestones only. */
  | { matches: AnswerRuleSet }
  /** `onCommit` only. */
  | { blank: boolean };

/** A goal check or milestone condition: one condition, or `all` / `any` of one level. */
export type When = ConditionAtom | { all: ConditionAtom[] } | { any: ConditionAtom[] };

/** A row of a reaction condition: a condition or its negation («не»). */
export type Term = ConditionAtom | { not: ConditionAtom };

/** Rows joined by «и»: at least two. */
export interface TermsAll {
  all: Term[];
}

/**
 * The condition of a reaction branch and a route trap: rows with «не», «и» binds tighter than
 * «или» — one row, `all` of rows, or `any` of rows and `all` groups.
 */
export type ReactionWhen = Term | TermsAll | { any: (Term | TermsAll)[] };

/** Any condition expression the engine evaluates. */
export type Condition = When | ReactionWhen;

// ── Reactions ───────────────────────────────────────────────────────────────

/** The delay of a reaction, 0–60 000 ms. */
interface Delayed {
  delayMs?: number;
}

/**
 * One reaction, applied in order (exchange-format.md, section 6.1). An object is an element
 * `<id>`, a zone `zone:<id>` or a field place `field:<field>` of the current scene.
 */
export type Effect =
  | ({ goto: string } & Delayed)
  | ({ show: string } & Delayed)
  | ({ hide: string } & Delayed)
  | ({ toggle: string } & Delayed)
  | ({ set: string; value: FieldValue } & Delayed)
  | ({ clear: string } & Delayed)
  | ({ operation: string } & Delayed)
  | ({ finish: { message?: string; finale?: string; target?: boolean } } & Delayed)
  | ({ fail: { error?: string; message?: string } } & Delayed);

/** A branch: an optional condition and its reactions. A branch without a condition is the last one. */
export interface Branch {
  when?: ReactionWhen;
  effects: Effect[];
}

/** The reactions of an event: branches top down; none holds — `otherwise`. */
export interface Reactions {
  branches?: Branch[];
  otherwise?: Effect[];
}

// ── Menus ───────────────────────────────────────────────────────────────────

/** An item of a menu description. */
export interface MenuItem extends Reactions {
  id: string;
  title: string;
  /** Access key, one character. */
  key?: string;
  /** A `drop` menu opened by this item. */
  submenu?: string;
}

/** A menu described once for every scene (decision 58). */
export interface MenuDef {
  id: string;
  title?: string;
  kind: "bar" | "drop" | "context";
  items: MenuItem[];
  wrap?: boolean;
  look?: { recolor?: { from: Color; to: Color }[]; tolerance?: number };
}

/** The frame of a menu item on a screenshot. */
export interface MenuItemPlace extends Box {
  item: string;
}

/** A menu placed on a scene (exchange-format.md, section 5.5). */
export interface MenuPlace {
  menu: string;
  items?: MenuItemPlace[];
  levels?: { item: string; media: string; x: number; y: number; items: MenuItemPlace[] }[];
  /** Context menus only: `zone:<id>`, `field:<field>`, `element:<id>`, `scene`. */
  on?: string[];
  /** Reactions of an item on this scene instead of the description's. */
  override?: Record<string, Reactions>;
  close?: Reactions;
}

// ── Scene ───────────────────────────────────────────────────────────────────

/** An image placed on a scene. Array order is the layer order: later is on top. */
export interface SceneElement {
  id: string;
  media: string;
  x: number;
  y: number;
  /** Defaults to the image's own size. */
  w?: number;
  h?: number;
  /** Hidden at first (decision 75). */
  hidden?: boolean;
  /** Casts the shadow of `look.shadow` (decision 109). */
  shadow?: boolean;
}

/** What a zone has besides its shape. */
export interface ZoneExtras extends Reactions {
  id: string;
  title?: string;
  /** Default `click`. */
  action?: ZoneAction;
  hoverMs?: number;
  /** Where a `drag` is dropped: a zone of the scene. */
  drop?: string;
  /** The element the zone belongs to: active only while the element is visible. */
  element?: string;
  hidden?: boolean;
  /** Copyable text; such a zone has no reactions. */
  copyText?: string;
  /** Cost of the action; absent — `settings.costs` or the system default. */
  cost?: number;
  /** The zone's own image in focus. */
  focusMedia?: string;
  /** Hint text when the zone is an unpassed milestone. */
  hint?: string;
}

/**
 * A place on a scene where an action does something.
 *
 * Shape (see `shared/sim/geometry`): a rectangle `x, y, w, h` by default, with optional rounded
 * corners `radius`; `shape: "ellipse"` — the ellipse inscribed in that rectangle;
 * `shape: "polygon"` — `points` in stage pixels, no rectangle stored.
 */
export type Zone = ZoneExtras & ZoneShape;

/** A keyboard shortcut working on a scene. */
export interface KeyBinding extends Reactions {
  id: string;
  title?: string;
  /** Normalised combination: `Ctrl+S`, `Shift+F10`, `Escape`. Letters are physical keys. */
  keys: string;
  cost?: number;
  hint?: string;
}

/** A row of an open choice list. */
export interface ListRow extends Box {
  value: string;
}

/** A choice option on a screenshot: where the mark is drawn and where to press. */
export interface OptionPlace {
  value: string;
  mark: Rect4;
  hit: Rect4;
}

/** Where a field sits on a scene (exchange-format.md, section 5.3). */
export interface FieldPlacement {
  field: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** Default `true`. */
  editable?: boolean;
  hidden?: boolean;
  /** The element the place belongs to. */
  element?: string;
  /** Choice only: radio buttons on the screenshot or a drop-down list. */
  view?: "options" | "list";
  /** Choice of view `options` only. */
  options?: OptionPlace[];
  /** Check only. */
  mark?: Rect4;
  /** Check only. */
  hit?: Rect4;
  /** Choice of view `list` only: the image of the open list and its rows. */
  list?: { media: string; x: number; y: number; w?: number; h?: number; rows: ListRow[] };
  marks?: { checked?: string; unchecked?: string };
  style?: TextStyle;
  frame?: FrameStyle;
  onCommit?: Reactions;
}

/** Focus and the Tab order of a scene. */
export interface SceneFocus {
  /** `zone:<id>`, `field:<field>` in Tab order. */
  order?: string[];
  initial?: string;
  /** The default zone: Enter in a one-line field commits and activates it. */
  default?: string;
}

/** A node of a device's graph. */
export interface Scene {
  id: string;
  title?: string;
  /** The stage of the task this scene belongs to. */
  stage?: string;
  elements?: SceneElement[];
  zones?: Zone[];
  keys?: KeyBinding[];
  fields?: FieldPlacement[];
  menus?: MenuPlace[];
  focus?: SceneFocus;
  onEnter?: Reactions;
}

// ── Routes ──────────────────────────────────────────────────────────────────

/** An event of a scene: entering it, a zone, a key binding, a field or a menu item. */
export type EventRef = "enter" | { zone: string } | { key: string } | { field: string } | { menu: string; item: string };

/** A milestone of a route. */
export interface Milestone {
  id: string;
  /** Optional for a menu item: absent — any scene with that menu. */
  scene?: string;
  on: EventRef;
  when?: When;
  via?: "pointer" | "keyboard" | "type" | "paste";
}

/** An order arrow between milestones, or `in:<scene>` / `out:<scene>`. */
export interface RouteLink {
  from: string;
  to: string;
  error?: string;
  message?: string;
}

/** An event that fails the run on this route. */
export interface RouteTrap {
  scene: string;
  on: EventRef;
  when?: ReactionWhen;
  error: string;
  message?: string;
}

/** A declared way to the goal with the author's rating of how good it is. */
export interface Route {
  id: string;
  title: string;
  /** In (0; 1]: 1 — the best way. */
  rating: number;
  milestones: Milestone[];
  links?: RouteLink[];
  traps?: RouteTrap[];
}

/** One device of the scenario. */
export interface Variant {
  id: string;
  title: string;
  /** A preset key (`monitor-wuxga`) or `custom`. */
  preset: string;
  type: "desktop";
  /** The screen in CSS pixels; the scene is `screen × dpr`. */
  screen: Size;
  /** Default 1. */
  dpr?: number;
  /** Scale limits; `null` — no limit. Defaults 0.6 and 1.5. */
  scale?: { min?: number | null; max?: number | null };
  start: string;
  scenes: Scene[];
  routes?: Route[];
}

// ── Goal and the whole file ─────────────────────────────────────────────────

/** A goal check. */
export interface GoalCheck {
  title?: string;
  /** Conditions over field values and operations. */
  when: When;
  /** Default `true`: a failed critical check fails the goal whatever else passed. */
  critical?: boolean;
  /** Default 1. */
  weight?: number;
}

/** The goal of a control scenario — common to every device. */
export interface Goal {
  checks: GoalCheck[];
}

/** The whole `scenario.json`. */
export interface Scenario {
  $schema?: string;
  format: typeof SCENARIO_FORMAT;
  version: typeof CONTRACT_VERSION;
  kind: ScenarioKind;
  meta: ScenarioMeta;
  settings?: Settings;
  look?: Look;
  fonts?: FontDef[];
  media: MediaItem[];
  mediaFolders?: MediaFolder[];
  fields?: FieldDef[];
  /** Control only. */
  operations?: OperationDef[];
  menus?: MenuDef[];
  /** Control only, required there. */
  goal?: Goal;
  stages?: StageDef[];
  variants: Variant[];
}

// ── Result ──────────────────────────────────────────────────────────────────

/**
 * How the run ended (result-format.md, section 2).
 *
 * `success` — «Завершить прогон» with every goal check passed; `partial` — every critical check
 * passed, some others did not; `fail` — a critical check failed, «Провал», or a route foul;
 * `finale` — a research finale; `declared` — the participant said «Я закончил»; `exited` — left
 * early; `timeout` — the scenario's own limit ran out.
 */
export type Outcome = "success" | "partial" | "fail" | "finale" | "declared" | "exited" | "timeout";

/** The step of behaviour of an action (v2-design, subsection 2.3). */
export type Step = "progress" | "idle" | "deviation" | "foul";

/** The former role field of an action event, derived from its step. */
export type EventRole = "path" | "alt" | "detour" | "trap";

/** How an action was done. */
export type Via = "pointer" | "keyboard";

/**
 * How a value was entered: typed, pasted, or with a key on a choice or a check box — an arrow, a space
 * (stage Э6, `fieldKey` cost).
 */
export type ValueVia = "type" | "paste" | "key";

/** How a run ended in the result's `goal`: by the checks, or aborted. */
export type GoalEnd = "final" | "abort";

/** One entry of the protocol. `t` is milliseconds since the run started. */
export type SimEvent =
  | { t: number; type: "enter"; scene: string }
  | { t: number; type: "action"; scene: string; id: string; role?: EventRole; error?: string; menu?: string; via?: Via; step?: Step }
  | { t: number; type: "blocked"; scene: string; id: string; menu?: string; via?: Via }
  | { t: number; type: "miss"; scene: string; x: number; y: number }
  | { t: number; type: "value"; scene: string; field: string; value: string; correct: boolean | null; via?: ValueVia }
  | { t: number; type: "hint"; scene: string; target: string }
  | { t: number; type: "hintclose"; scene: string }
  | { t: number; type: "focus"; scene: string; key: string; target?: string }
  /**
   * A menu level opened or closed. `item` — the item whose level opened; without it an opening is the bar
   * highlighted by Alt or F10, or the root of a context menu, opened on the object `on`.
   */
  | { t: number; type: "menu"; scene: string; menu: string; item?: string; open: boolean; via: Via; on?: string }
  | { t: number; type: "op"; scene: string; id: string }
  | { t: number; type: "copy"; scene: string; id: string }
  | { t: number; type: "goal"; scene: string; outcome: Outcome; finale?: string; end?: GoalEnd; error?: string }
  | { t: number; type: "declare" }
  | { t: number; type: "exit" }
  | { t: number; type: "timeout" };

/** One goal check of the reached end. */
export interface CheckResult {
  /** Version 3: the index of the check in the scenario's `goal.checks`. */
  index?: number;
  /** Version 3: the check's title, or one composed from its first condition. */
  title?: string;
  /** The first field in the check's conditions; `op:<id>` for a check over operations only. */
  field: string;
  passed: boolean;
  critical: boolean;
  weight: number;
}

/** The result document the player returns. */
export interface SimResult {
  format: typeof RESULT_FORMAT;
  version: number;
  scenario: { title: string };
  /** The type of the device played; absent in results of version 1 — desktop. */
  variant?: Device;
  /** Version 3: the id of the device played (`variants[].id`). */
  device?: string;
  startedAt: string;
  durationMs: number;
  outcome: Outcome;
  /** The end of a control run, if reached. */
  goal: {
    scene: string;
    message?: string;
    checks: CheckResult[];
    /** Weight of passed checks over all checks; 1 when there are none, 0 on `abort`. */
    share: number;
    /** Version 3. */
    end?: GoalEnd;
    /** Version 3, `abort` only: the name of the error. */
    error?: string;
  } | null;
  /** The research finale reached, if any. */
  finale?: { scene: string; title: string; target: boolean } | null;
  counts: {
    actions: number;
    misses: number;
    blocked: number;
    wrongValues: number;
    detours: number;
    traps: number;
    hints: number;
  };
  /** Sum of the costs of accepted actions; absent in results of version 1. */
  cost?: number;
  /** Fouls, in order. */
  traps: { id: string; error: string; t: number }[];
  /** Version 3, control only: operations done, in order of the first mark. */
  operations?: { id: string; t: number }[];
  /** Final field values as strings: text; a check box `true` / `false`; a choice's option value. */
  fields: Record<string, string>;
  events: SimEvent[];
}
