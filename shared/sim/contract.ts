/**
 * @module shared/sim/contract
 *
 * The contract of the «Сценарий в ИС» question type, version 3: what a scenario IS
 * (`scenario.json` of the exchange archive) and what the player RETURNS (the result).
 *
 * A scenario is a COMMON part — kind, task, settings, the look of the system, fonts, the media
 * library, fields, operations, menus, consoles, the goal and stages — and DEVICES (`variants` in the
 * file), each with its screen, its graph of SCENES, its start and its ROUTES
 * (`docs/specs/sim-scenario/exchange-format.md`, section 2). A field placed on no scene is an
 * ATTRIBUTE of the system (section 3.5): reactions of any event write it, conditions read it. A
 * scene is a screenshot with image ELEMENTS in layers (the last one on top), field places, menu
 * places, console places, action ZONES and key bindings. Every EVENT — a zone action, a key binding,
 * a field commit, a menu item, entering a scene — answers with REACTIONS laid out in BRANCHES with
 * conditions (section 6); a console command answers in the MODE of its console, the graph of the
 * console session (section 3.9, decision 140). A run ends with the reaction «Завершить прогон»
 * (`finish`) or «Провал» (`fail`).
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
/** Result document version the engine writes for a run without a console. */
export const RESULT_VERSION = 3;
/** Result document version of a run that has console events (result-format.md, section 9). */
export const RESULT_VERSION_CONSOLE = 4;
/** Result document version of a run of a scenario with scrolling elements (step 10): the event `scroll`. */
export const RESULT_VERSION_SCROLL = 5;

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

/**
 * What a stored scenario file says it is for. Step П4б: the field is no longer read nor written —
 * whether a run is graded is the TEST's decision, and what the run is judged by is the goal
 * (`goal.checks`). Stored files keep it (П4б-16); the type stays to describe them.
 */
export type ScenarioKind = "control" | "research";

/**
 * The type of a device. Only `desktop` is described by this version of the file; `tablet` and
 * `phone` arrive with step 9 and are already valid in a result.
 */
export type Device = "desktop" | "tablet" | "phone";

/** Mouse actions of a zone. */
export type ZoneAction = "click" | "dblclick" | "rightclick" | "hover" | "drag";

/** Kinds of action a cost is set for (exchange-format.md, section 7). */
export type ActionKind = "click" | "rightclick" | "dblclick" | "hover" | "drag" | "key" | "focus" | "field" | "fieldKey" | "command" | "scroll";

/** Cost of an action by its kind, in steps; absent kinds take the system default. */
export type ActionCosts = Partial<Record<ActionKind, number>>;

/** A colour `#RRGGBB`. */
export type Color = string;

/** A colour of a field's border or background: `#RRGGBB` or `transparent` (decision 144). */
export type FrameColor = Color | "transparent";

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
  /**
   * The participant may finish by «Я закончил»; default `true`. Applies to a run that is not graded
   * (the test uses the scenario as a simulation, or the scenario has no goal) — a graded run has one
   * end point, the final (step П4б, П4б-6).
   */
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
  /** The text of an empty field (`FieldDef.placeholder`); absent — muted grey (decision 144). */
  placeholderColor?: Color;
}

/** Border and background of a field in one state. */
export interface FrameState {
  borderColor?: FrameColor;
  borderWidth?: number;
  background?: FrameColor;
}

/** Border and background of a field, normal and focused. */
export interface FrameStyle {
  normal?: FrameState;
  focus?: FrameState;
}

/** Border and background of a field place: the frame style and what only a place has (decision 144). */
export interface PlaceFrame extends FrameStyle {
  /** Choice of view `list` only: draw the frame and background of the closed field; default `false`. */
  cover?: boolean;
  /**
   * Stage pixels: a band at the right edge the background leaves open, so the field's own button stays from the
   * screenshot; absent — 0 for a text field, the height of the place for a list.
   */
  trailing?: number;
}

/** The look inside the frame (decision 48); the look outside the frame belongs to the test template. */
export interface Look {
  text?: TextStyle;
  frame?: FrameStyle;
  caret?: Color;
  selection?: { background?: Color; color?: Color };
  focusRing?: { color?: Color; width?: number; offset?: number };
  shadow?: { color?: Color; opacity?: number; dx?: number; dy?: number; blur?: number };
  /** The look of consoles (decision 132). */
  console?: ConsoleLook;
}

/** The look of a console: font, text and background, colours of the output markup, the caret. */
export interface ConsoleLook {
  font?: string;
  /** Stage pixels. */
  size?: number;
  background?: Color;
  color?: Color;
  /** Colours of `[ok]`, `[warn]`, `[err]` (and the `err` stream), `[accent]`. */
  ok?: Color;
  warn?: Color;
  err?: Color;
  accent?: Color;
  caret?: Color;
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

/**
 * A field described once for every scene and device (exchange-format.md, section 3.5). A field placed on
 * no scene of any device is an attribute of the system (decision 141): the same description, written by
 * reactions and read by conditions.
 */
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
  /** Text and choice only: the text an empty field shows, visual only (decision 144). */
  placeholder?: string;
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
  /** `onCommit` and branches of an `ask` only. */
  | { blank: boolean }
  /** The console is in this mode now (decision 140). */
  | { console: string; mode: string }
  /** Console commands and milestones on them only: the flag was given. */
  | { flag: string }
  /** Console commands and milestones on them only: the value of an argument or a flag passes the rules. */
  | { arg: string; check: AnswerRuleSet }
  /** Console commands and milestones on them only: the whole line matches the regular expression. */
  | { line: string };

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
 * `<id>`, a zone `zone:<id>`, a field place `field:<field>` or a console place `console:<console>` of
 * the current scene.
 */
export type Effect =
  | ({ goto: string } & Delayed)
  | ({ show: string } & Delayed)
  | ({ hide: string } & Delayed)
  | ({ toggle: string } & Delayed)
  /** A text value is a template with `{{<field>}}` and, in console commands, `{{arg.<argument>}}`. */
  | ({ set: string; value: FieldValue } & Delayed)
  /** A field or an attribute; `console:<console>` — the console screen, the history stays. */
  | ({ clear: string } & Delayed)
  | ({ operation: string } & Delayed)
  | ({ finish: { message?: string; finale?: string; target?: boolean } } & Delayed)
  | ({ fail: { error?: string; message?: string } } & Delayed)
  /** Output into a console; `console` is needed outside a console command. */
  | ({ print: string; stream?: "out" | "err"; console?: string } & Delayed)
  /** A prompt in a console; `console` is needed outside a console command. */
  | ({ ask: AskDef; console?: string } & Delayed)
  /** Move a console into a mode of its graph (decision 140); `console` is needed outside a console command. */
  | ({ mode: string; console?: string } & Delayed);

/**
 * A prompt in a console (decisions 131, 138): `text` instead of the prompt line; the answer goes through
 * `branches` (conditions `matches` and `blank`), none holds — `otherwise`; Ctrl+C — `cancel`.
 */
export interface AskDef {
  text: string;
  /** Typed invisibly; such a prompt has neither `default` nor `field`. */
  secret?: boolean;
  /** Taken when the answer is empty. */
  default?: string;
  /** A text field or attribute the answer is written into. */
  field?: string;
  branches?: Branch[];
  otherwise?: Effect[];
  cancel?: Effect[];
}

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
  /**
   * Context menus on a scrolling element only (decision 111): reactions of items at one row — a zone inside the
   * element (`in`) — instead of the place's: `{ "<zone>": { "<item>": reactions } }`. The other rows, and the other
   * items of this row, behave by the place.
   */
  rows?: Record<string, Record<string, Reactions>>;
  close?: Reactions;
}

// ── Consoles ────────────────────────────────────────────────────────────────

/** Whether a flag or an argument is required: always, or with one of the listed subcommands. */
export type ConsoleRequired = boolean | string[];

/** A flag of a console command: `-l`, `--all`, `-n 5`, `--count=5`. */
export interface ConsoleFlag {
  id: string;
  /** One letter: `l` for `-l`. */
  short?: string;
  /** A word: `all` for `--all`. */
  long?: string;
  /** The flag takes a value. */
  value?: boolean;
  /** The values the flag accepts. */
  choices?: string[];
  /** The PRD-57 rule of the value. */
  rule?: AnswerRuleSet;
  required?: ConsoleRequired;
}

/** A positional argument of a console command. */
export interface ConsoleArg {
  id: string;
  /** The name in usage: `<путь>`. */
  title?: string;
  required?: ConsoleRequired;
  rule?: AnswerRuleSet;
  /** A text field or attribute the value is written into in any mode where the command is available. */
  capture?: string;
  /** The last argument only: takes the rest of the line. */
  rest?: boolean;
}

/** A command of a console's dictionary: how it is written; what it does is up to the modes (section 3.9). */
export interface ConsoleCommand {
  /** Unique in the console with the subcommands; a subcommand's address is `<command>/<subcommand>`. */
  id: string;
  name: string;
  aliases?: string[];
  /** The first line of usage and the caption in the Tab list. */
  summary?: string;
  sub?: ConsoleCommand[];
  flags?: ConsoleFlag[];
  args?: ConsoleArg[];
  /** Pairs of flags that cannot be given together. */
  conflicts?: [string, string][];
  /** The fallback: a regular expression over the whole line instead of `flags` and `args` (decision 129). */
  pattern?: string;
  /** With `pattern` only: a named group — the field or attribute it is written into. */
  capture?: Record<string, string>;
}

/** A command available in a mode: its branches and `otherwise`, as of any event; `mode` changes the mode. */
export interface ConsoleModeCommand extends Reactions {
  /** A dictionary command: `id`, a subcommand — `<command>/<subcommand>`. */
  command: string;
}

/** A mode of a console — a node of the session graph (decision 140). */
export interface ConsoleMode {
  id: string;
  title: string;
  /** The mode's prompt, a template with `{{<field>}}`; absent — the console's. */
  prompt?: string;
  /** The start mode: the console appears in it. Exactly one per console. */
  start?: boolean;
  commands?: ConsoleModeCommand[];
  /** The mode's own trap for a dictionary command unavailable here (decision 142); absent — the console's. */
  unavailable?: { effects: Effect[] };
  /** Where the card stands on the editor's graph; the player does not read it. */
  at?: { x: number; y: number };
}

/** A console described once for every scene and device (exchange-format.md, section 3.9). */
export interface ConsoleDef {
  id: string;
  title?: string;
  /** The default prompt, a template with `{{<field>}}`. */
  prompt?: string;
  /** Shown when the console first appears in a run; markup as in `print`. */
  banner?: string;
  /** Names of commands, subcommands and flags are case-sensitive; default `true`. */
  caseSensitive?: boolean;
  /** «Неразобранная строка — сбой»: default `true` (decision 137). */
  parseFault?: boolean;
  /** Tab completion; default `off` (decision 130). */
  completion?: "off" | "commands" | "all";
  look?: ConsoleLook;
  /** The dictionary (decision 134). */
  commands?: ConsoleCommand[];
  /** The modes — the session graph; at least one, exactly one start mode. */
  modes: ConsoleMode[];
  /** Commands available in every mode. */
  everywhere?: ConsoleModeCommand[];
  /** Printed on a dictionary command unavailable in the current mode; absent — the player's message. */
  unavailable?: string;
}

/** Where a console sits on a scene: a window without reactions of its own (exchange-format.md, section 5.6). */
export interface ConsolePlacement extends Box {
  console: string;
  /** Default `true`; `false` — output only. */
  editable?: boolean;
  hidden?: boolean;
  /** The element the place belongs to. */
  element?: string;
}

// ── Scene ───────────────────────────────────────────────────────────────────

/** The axis a scrolling element scrolls along (v2-design.md, subsection 1.4). */
export type ScrollAxis = "y" | "x";

/** How a series of scrolling began: the wheel, the scroll bar (its thumb or track), the keys. */
export type ScrollVia = "wheel" | "bar" | "key";

/**
 * An image placed on a scene. Array order is the layer order: later is on top.
 *
 * A SCROLLING element (step 10, v2-design.md, subsection 1.4; exchange-format.md, section 5.2) has
 * `scroll` and `tiles` instead of `media`: its `x, y, w, h` (required then) are the FRAME — the
 * window on the scene — and the PANORAMA behind it is the tiles laid end to end along the axis, each
 * within the image limits. The tiles share one cross size, equal to the frame's. Zones with `in`
 * lie inside the panorama, in its coordinates.
 */
export interface SceneElement {
  id: string;
  /** The image of a plain element; absent on a scrolling one, which has `tiles`. */
  media?: string;
  x: number;
  y: number;
  /** Defaults to the image's own size; required on a scrolling element — the frame. */
  w?: number;
  h?: number;
  /** Hidden at first (decision 75). */
  hidden?: boolean;
  /** Casts the shadow of `look.shadow` (decision 109). */
  shadow?: boolean;
  /** The element scrolls inside its frame along this axis; then `tiles` replace `media`. */
  scroll?: ScrollAxis;
  /** The panorama of a scrolling element: images laid end to end along the axis, first to last. */
  tiles?: string[];
  /** The scroll position on the element's first appearance, panorama pixels along the axis; default 0. */
  start?: number;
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
  /**
   * The scrolling element the zone lies in (step 10): the shape is in the element's panorama, and the
   * zone is active only while the element is visible AND the zone is seen in the frame. Replaces
   * `element`: a zone has one or the other.
   */
  in?: string;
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
  frame?: PlaceFrame;
  onCommit?: Reactions;
}

/** Focus and the Tab order of a scene. */
export interface SceneFocus {
  /** `zone:<id>`, `field:<field>`, `console:<console>` in Tab order. */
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
  consoles?: ConsolePlacement[];
  focus?: SceneFocus;
  onEnter?: Reactions;
}

// ── Routes ──────────────────────────────────────────────────────────────────

/**
 * An event of a scene: entering it, a zone, a key binding, a field, a menu item or a console command —
 * given in `mode`, or in any mode where it is available.
 */
export type EventRef =
  | "enter"
  | { zone: string }
  | { key: string }
  | { field: string }
  | { menu: string; item: string }
  | { console: string; command: string; mode?: string };

/** A milestone of a route. */
export interface Milestone {
  id: string;
  /** Optional for a menu item: absent — any scene with that menu. */
  scene?: string;
  on: EventRef;
  /**
   * The condition the milestone counts under. A milestone on a console command takes the shape of a reaction
   * branch — rows with «не», `all` groups inside `any` (owner, 2026-12-23); any other milestone the shape of a goal
   * check (exchange-format.md, section 6.2).
   */
  when?: When | ReactionWhen;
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
  /**
   * Step П4б: the key a test overrides the check's weight and criticality by. Absent in stored
   * files — read as `check-1`, `check-2`… by position (`goalCheckId`).
   */
  id?: string;
  title?: string;
  /** Conditions over field values and operations. */
  when: When;
  /** Default `true`: a failed critical check fails the goal whatever else passed. */
  critical?: boolean;
  /** Default 1. */
  weight?: number;
}

/** The goal of a scenario — common to every device; a scenario without it can only be observed. */
export interface Goal {
  checks: GoalCheck[];
}

/** The whole `scenario.json`. */
export interface Scenario {
  $schema?: string;
  format: typeof SCENARIO_FORMAT;
  version: typeof CONTRACT_VERSION;
  /** Stored files only: not read and not written since step П4б (see {@link ScenarioKind}). */
  kind?: ScenarioKind;
  meta: ScenarioMeta;
  settings?: Settings;
  look?: Look;
  fonts?: FontDef[];
  media: MediaItem[];
  mediaFolders?: MediaFolder[];
  fields?: FieldDef[];
  operations?: OperationDef[];
  menus?: MenuDef[];
  consoles?: ConsoleDef[];
  /** What a graded run is judged by; absent — the scenario can only be observed (step П4б). */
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
 * `finale` — «Завершить прогон» of a run that is not judged; `declared` — the participant said
 * «Я закончил»; `exited` — left early; `timeout` — the scenario's own limit ran out.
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
  /** `scrolled` — the target was hidden by scrolling and its element moved to it: how far, panorama pixels. */
  | { t: number; type: "focus"; scene: string; key: string; target?: string; scrolled?: { element: string; length: number } }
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
  | { t: number; type: "timeout" }
  /**
   * Version 4: a line sent to a console. `command` — the parsed command, absent when not parsed; `branch` —
   * the branch of the mode's command from 0, `-1` — `otherwise`, absent when the command did not run;
   * `next` — the mode the console moved to, absent when it stayed.
   */
  | { t: number; type: "command"; scene: string; console: string; mode: string; line: string; command?: string; branch?: number; error?: ConsoleError; next?: string; step?: Step }
  /** Version 4: the answer to an `ask`; a secret prompt has no `line`; `cancelled` — Ctrl+C. */
  | { t: number; type: "answer"; scene: string; console: string; line?: string; branch?: number; cancelled?: true; next?: string }
  /** Version 4: a console key that sends no line. */
  | { t: number; type: "consolekey"; scene: string; console: string; key: ConsoleKey }
  /**
   * Version 5: a series of scrolling of a scrolling element (step 10) — the wheel, the bar or the keys until a pause
   * of 0.5 s or another action. `from` and `to` — the positions it began and ended at, `length` — the path, the sum of
   * every move, all in panorama pixels; `via` — how the series began. `t` — when it began. The LMS protocol does not
   * carry `from`: the replay knows it.
   */
  | { t: number; type: "scroll"; scene: string; element: string; from: number; to: number; length: number; via: ScrollVia };

/** Why a console line was not run (exchange-format.md, section 3.9). */
export type ConsoleError = "unknown" | "unavailable" | "unknownFlag" | "missingArg" | "badChoice" | "ruleFailed" | "conflict";

/** Console keys that send no line. */
export type ConsoleKey = "ArrowUp" | "ArrowDown" | "Tab" | "Ctrl+L" | "Ctrl+C";

/** One goal check of the reached end. */
export interface CheckResult {
  /** Version 3: the index of the check in the scenario's `goal.checks`. */
  index?: number;
  /** Version 3: the check's title, or one composed from its first condition. */
  title?: string;
  /** The first field in the check's conditions; `op:<id>` for a check over operations only. */
  field: string;
  passed: boolean;
  /** The criticality the check was judged with: the scenario's, or the test's override (П4б-8). */
  critical: boolean;
  /** The weight the check was judged with: the scenario's, or the test's override (П4б-8). */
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
  /**
   * Step П4б: did the run judge the goal. Absent in older results — derived from the outcome
   * (`isJudgedResult`): `finale` and `declared` were not judged, every other outcome was.
   */
  judged?: boolean;
  /** The end of a judged run, if reached. */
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
  /** The finale reached, if any: the end of a run that is not judged, or the named final of a judged one. */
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
  /**
   * Step П4: the route the run took (v2-design.md, 4.3) — only of a run that reached the finale with
   * every milestone of the route passed; `null` — none. Absent in results graded before П4.
   */
  route?: { id: string; title: string } | null;
  /** Step П4: the cost of the cheapest way `C*` of the device played; `null` — not known. */
  optimum?: number | null;
  /**
   * Step П4: the four axes of the `axes` scoring model, each in [0; 1] rounded to 0.0001. Present only
   * when the test grades the scenario by axes: the axes are the TEST's grade, not a fact of the run.
   */
  axes?: { result: number; efficiency: number; accuracy: number; time: number };
  /** Fouls, in order. */
  traps: { id: string; error: string; t: number }[];
  /** Version 3: operations done, in order of the first mark; written in every run since step П4б. */
  operations?: { id: string; t: number }[];
  /** Final field values as strings: text; a check box `true` / `false`; a choice's option value. */
  fields: Record<string, string>;
  events: SimEvent[];
}
