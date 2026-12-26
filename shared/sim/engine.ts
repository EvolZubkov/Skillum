/**
 * @module shared/sim/engine
 *
 * The state machine of one scenario run — framework-free and DOM-free, so the web host, the SCORM
 * package, the server's replay and the tests drive the very same logic (the PRD-12 rule: one
 * engine, no per-host copies). Contract version 3, `docs/specs/sim-scenario/exchange-format.md`,
 * section 8.
 *
 * The host translates what the participant does into calls — `click`, `key`, `commitField`,
 * `trigger`, `exit`, `declare`, `timeout` — and redraws from the run's state after each one.
 * Coordinates are STAGE pixels: the host divides pointer coordinates by its scale first.
 *
 * Time. Reactions may be delayed (`delayMs`). The run keeps them in a queue and fires what is due
 * at the start of every call, by its clock (`now`); the host also calls `tick()` when `nextDue()`
 * comes, so a delayed reaction happens while the participant waits. The server's replay injects
 * the protocol's timestamps as the clock, and the same reactions fire at the same moments. Leaving
 * a scene cancels its pending reactions; a delayed reaction is not an action.
 *
 * Rules:
 * - a click is resolved against the visible, active zones of the current scene with their shapes;
 *   on overlap the zone earlier in the array wins; past every zone — a miss: an idle step that
 *   costs a click and is not an error (decision 57);
 * - an event runs the reactions of its first branch whose condition holds; none — `otherwise`,
 *   which for a zone action or a key binding is the fault «отказ системы» (`blocked`);
 * - a field commits on Enter, Tab or leaving it, a choice and a check on choosing; with
 *   «Неверный ввод — сбой» a wrong value is a fault; then its `onCommit` reactions run; a text
 *   field with a `mask` stores the value passed through the mask (`shared/sim/mask`);
 * - `finish` ends the run: a judged run is judged by the goal checks, its finale's name (if any)
 *   written beside the verdict; a run that is not judged ends with its finale (step П4б,
 *   `RunOptions.judged`); `fail` fails it at once; a route foul fails it with the route's error;
 *   operations are facts of the run and are written whether it is judged or not;
 * - every action is one step of behaviour — progress, idle, fault, deviation, foul
 *   (v2-design.md, subsection 2.3) — decided by the route tracker (`./routes`); after
 *   `hints.afterStalls` steps without progress in a row the run raises a hint (`./hints`);
 * - element visibility is kept per element id for the whole run (the same id on neighbouring
 *   scenes is one thing); zones and field places — per scene.
 *
 * Keyboard and menus (stage Э6, PLAN_sim_e6_model.md, tasks 2 and 3; v2-design.md, subsection 1.1):
 * - a binding of `scene.keys` is stronger than focus and menus — scenarios built before focus behave
 *   as they did;
 * - focus walks the `./focus` order with Tab and Shift+Tab: a focus step costs `focus`, is written as
 *   the event `focus`, is not an action (`counts.actions`) and not a step without progress; a click on
 *   a zone of the order or a commit of a field moves focus there for free;
 * - Enter or Space on a focused zone does it from the keyboard; Enter in a field (the host commits a
 *   text first) does the default zone `focus.default`; Space on a check box flips it and an arrow in
 *   a choice chooses the neighbour option — commits by key (`fieldKey`, value `via: "key"`);
 * - menus are opened and closed by the run (`./menus`): Alt or F10 highlight the bar, Alt+access key
 *   opens its item, arrows walk the open row, Enter or the access key does the highlighted item, Esc
 *   closes one level, Alt and a click outside the open levels close all (the click goes no further);
 *   a right click, Shift+F10 or the menu key open a context menu. Opening a level costs a click or a
 *   key, is written as the event `menu` and may count a milestone on an item with a submenu; closing
 *   costs a click or `focus` and is an idle step, never a miss. Doing an item with no submenu closes
 *   everything and runs its reactions (`override` of the place, else the description's) as an action
 *   of that item;
 * - the participant may close a hint (`closeHint`): not an action, it resets the stall counter.
 *
 * Consoles (stage К1, PLAN_sim_console_k1.md, task 3; exchange-format.md, sections 3.9, 5.6, 6.1):
 * - a console keeps one session for the whole run (`./console/session`): mode, screen, history, open prompt;
 *   its banner prints when it first appears on a scene;
 * - a line sent at the prompt is parsed (`./console/parse`) against the console's dictionary and the current mode;
 *   a parsed line writes its captures, then runs the branches of the mode's command with the line's flags and
 *   values (`flag`, `arg`, `line` conditions, `{{arg.<id>}}`); its `otherwise` is plain reactions, not a refusal;
 * - an unavailable command runs the mode's own trap, else prints the console's `unavailable` text; an unparsed line
 *   prints the player's error; both are the fault «отказ системы» by `parseFault`, else an idle step;
 * - a line and an answer to a prompt are accepted actions costing `command`; ↑, ↓ and Tab cost `fieldKey` and are
 *   no actions; Ctrl+L and Ctrl+C are free; an empty line at the prompt is no event;
 * - delayed reactions of a console command survive leaving the scene; while its delayed `print` waits, the
 *   console's input is locked and Ctrl+C drops the rest of that output.
 *
 * Scrolling (step 10, PLAN_sim_scroll.md, task 2; v2-design.md, subsection 1.4; exchange-format.md, section 8):
 * - the scroll position of a scrolling element is kept per element id for the whole run, as its visibility; its
 *   `start` sets it on the element's first appearance;
 * - a zone `in` a scrolling element is active only while it is seen in the frame (it intersects the frame); a click
 *   reaches it on its seen part — the stage point is moved into the panorama;
 * - the host reports scrolling by `scroll(element, to, via)`: moves until a pause of 0.5 s (`nextDue`, `tick`) or
 *   another input are ONE series — one action costing `scroll` and half of it per screen of the path, written as the
 *   event `scroll` when it closes; not a step without progress, not a miss;
 * - scrolling while a menu is open only closes the menu, as Esc does;
 * - Tab onto a zone hidden by scrolling scrolls its frame until the zone is whole in view: a part of the focus step,
 *   with no series and no cost of its own;
 * - a hint to a zone hidden by scrolling outlines the frame and says where to scroll; it scrolls nothing itself.
 */
import {
  RESULT_FORMAT,
  RESULT_VERSION,
  RESULT_VERSION_CONSOLE,
  RESULT_VERSION_SCROLL,
  type Box,
  type ConsoleDef,
  type ConsoleKey,
  type ConsolePlacement,
  type CheckResult,
  type Effect,
  type EventRef,
  type FieldDef,
  type FieldPlacement,
  type FieldValue,
  type KeyBinding,
  type MenuItemPlace,
  type MenuPlace,
  type Outcome,
  type Reactions,
  type Scene,
  type ScrollVia,
  type SimEvent,
  type SimResult,
  type Size,
  type Step,
  type Via,
  type ValueVia,
  type Zone,
} from "./contract";
import { checkField, checkTitle, holds, isBlank, isCorrect, type Commit, type CommandLine, type ConditionState } from "./conditions";
import { actionCost, fieldCost, kindCost, missCost } from "./costs";
import { arrowBack, focusOrder, isArrow, keyboardZone, nextFocus, nextOption } from "./focus";
import { boundsOf, contains, type ZoneShape } from "./geometry";
import { createRouteTracker, type RouteProgress, type RouteTracker } from "./routes";
import { findHint, placeBox, refreshHint, type Hint, type ZoneView } from "./hints";
import {
  frameBox, frameLength, isScrolling, maxScroll, panoramaOf, revealPos, scrollCost, sideOf, SCROLL_PAUSE_MS, tabScrollCost, tabScrolled, toPanorama, toStage,
  clampScroll, type Panorama, type ScrollingElement,
} from "./scroll";
import {
  barPlace, contextPlace, doublePlace, isDouble, itemOf, itemReactions, levelOf, menuDefs, placeAt, shifted,
} from "./menus";
import { applyMask } from "./mask";
import type { ScenarioInput } from "./upgrade";
import { complete } from "./console/complete";
import { fillTemplate } from "./console/markup";
import { consoleLanguage } from "./console/messages";
import { parseLine } from "./console/parse";
import {
  createSession, echoInput, modeCommand, modeOf, printLines, recall, remember,
  type ConsoleContext, type ConsoleSession, type OpenAsk, type ScreenLine,
} from "./console/session";
import { playable, type PlayableScenario } from "./variant";
import { goalCheckId, type SimCheckOverrides } from "./goal";

export type { SimCheckOverrides } from "./goal";

export type { Hint } from "./hints";

/** Default number of steps without progress before a hint shows (`settings.hints.afterStalls`). */
export const DEFAULT_HINT_AFTER = 3;

/** What a call did — the host uses it for feedback (the miss ring, the copy flash). */
export type Reaction =
  | { kind: "none" }
  | { kind: "action"; id: string; step: Step; sceneChanged: boolean }
  | { kind: "blocked"; id: string }
  | { kind: "miss"; x: number; y: number }
  | { kind: "value"; field: string; correct: boolean | null }
  | { kind: "select"; id: string; text: string }
  | { kind: "copy"; text: string }
  /** A focus step: where focus went (`null` — nowhere), or a menu item highlighted. */
  | { kind: "focus"; target: string | null }
  /** A menu level opened or closed. */
  | { kind: "menu"; open: boolean }
  /** The participant closed the hint. */
  | { kind: "hintclose" }
  /** Something happened in a console: a line ran, an answer, a key; the host redraws it. */
  | { kind: "console"; console: string }
  /** ↑ or ↓ in a console: the line of the history to put in the input. */
  | { kind: "recall"; console: string; text: string }
  /** Tab in a console: the completed input and every match. */
  | { kind: "complete"; console: string; text: string; matches: string[] }
  /** A scrolling element moved to `pos` (step 10). */
  | { kind: "scroll"; element: string; pos: number }
  | { kind: "done"; outcome: Outcome };

/** A level of an open menu as the host draws it. */
export interface MenuLevelView {
  /** The menu shown at this level. */
  menu: string;
  /** The item that opened it; the menu itself for the root of a context menu. */
  item: string;
  /** The picture of the open level and where it stands, stage pixels. */
  media: string;
  x: number;
  y: number;
  /** Frames of its items, stage pixels. */
  items: MenuItemPlace[];
  /** The highlighted item, if any. */
  highlight: string | null;
}

/** The open menu of the scene: what the host draws over it. */
export interface MenuView {
  /** The menu of the place: a bar, a scene-double drop menu or a context menu. */
  menu: string;
  kind: "bar" | "drop" | "context";
  /** The highlighted item of the bar or of the scene-double. */
  root: string | null;
  /** Frames of the bar or scene-double items; none for a context menu. */
  rootItems: MenuItemPlace[];
  levels: MenuLevelView[];
  /** The object a context menu was opened on: `zone:<id>`, `field:<field>`, `element:<id>`, `scene`. */
  on?: string;
}

/** A console as the host draws it. */
export interface ConsoleView {
  console: string;
  /** The current mode. */
  mode: string;
  /** The prompt of the input line: the mode's or the console's, filled in; an open prompt's text. */
  prompt: string;
  /** A prompt is open. */
  asking: boolean;
  /** The open prompt hides what is typed. */
  secret: boolean;
  /** Delayed output of a command is still coming: the input is locked. */
  locked: boolean;
  /** The screen, oldest line first. */
  screen: readonly ScreenLine[];
}

/** The mouse actions the host reports by clicks. */
export type ClickKind = "click" | "dblclick" | "rightclick";

/** Options of a run. */
export interface RunOptions {
  /** Clock, injectable for tests and the replay. */
  now?: () => number;
  /** The device to play (`variants[].id`); the first one by default. */
  device?: string;
  /**
   * The scene the run enters first instead of the scenario's start — the author's test run «from
   * the selected scene». Fields start with their initial values; an unknown id falls back to the start.
   */
  startScene?: string;
  /**
   * Every write of a reaction into a field or attribute (`set`, a capture), with the value written and the value it
   * replaced (`undefined` — the field had none). The protocol records the inputs, not their effects; the protocol rows
   * of a console read the attributes a line wrote through this observer on a replay (stage К2, task 13.2) and show
   * only the writes that changed the value (owner, 2026-12-23). Not called for the participant's own input.
   */
  onWrite?: (field: string, value: FieldValue, before: FieldValue | undefined) => void;
  /**
   * Step П4б (П4б-5): does the run judge the goal. Default — whether the scenario has a goal; a
   * scenario without one is never judged, whatever is passed. `false` — the test uses the scenario
   * as a simulation: «Завершить прогон» ends the run with its finale and «Я закончил» is open.
   */
  judged?: boolean;
  /**
   * Step П4б (П4б-8): the test's overrides of the goal checks by key (`goalCheckId`) — the weight
   * and the criticality the run is judged with. A key the scenario does not have is ignored.
   */
  checks?: SimCheckOverrides | null;
}


/** The counters the participant may see (decision 121). */
export interface ParticipantCounters {
  /** Accepted actions. */
  actions: number;
  /** Faults: system refusals and wrong values. */
  errors: number;
  /** Steps without progress: misses, actions without a milestone, a passed milestone again. */
  idle: number;
}

/** One live run of a scenario. */
export interface SimRun {
  readonly scenario: PlayableScenario;
  /** The current scene. */
  scene(): Scene;
  /** Stage size of the current scene. */
  stage(): Size;
  /** Is an object of the current scene shown: an element `<id>`, `zone:<id>`, `field:<field>`? */
  isVisible(target: string): boolean;
  /**
   * Is a zone of the current scene active now: shown, its element (if any) shown, and a zone `in` a scrolling
   * element seen in its frame?
   */
  isActive(zone: Zone): boolean;
  /** Is a zone shown with its element, wherever the scrolling stands — the zones Tab may reach? */
  isLive(zone: Zone): boolean;
  /** The scroll position of a scrolling element, panorama pixels; `0` for any other id. */
  scrollPos(element: string): number;
  /** A zone's shape on the stage now: a zone `in` a scrolling element moved by its scrolling. */
  stageShape(zone: Zone): ZoneShape;
  /** The frame that clips a zone: of the scrolling element it lies in; `null` — none. */
  clipOf(zone: Zone): Box | null;
  /** The current value of a field as a string: text; `true` / `false`; an option's value; '' when empty. */
  value(fieldId: string): string;
  /** The current value of a field as stored. */
  fieldValue(fieldId: string): FieldValue | undefined;
  /** Did the last committed value of the field fail its correct value? */
  isWrong(fieldId: string): boolean;
  /** Was the operation marked? */
  isDone(operationId: string): boolean;
  /** The selected copyable zone, if any. */
  selection(): string | null;
  /** The active hint, if any. */
  hint(): Hint | null;
  /** The focused object: `zone:<id>`, `field:<field>`, `console:<console>`, or `null`. */
  focused(): string | null;
  /** The open menu, or `null` when no menu is open on the scene. */
  menuView(): MenuView | null;
  /** The counters the participant may see. */
  counters(): ParticipantCounters;
  /** The declared routes with their progress: candidates, passed milestones, the dropped ones. */
  routes(): RouteProgress[];
  /** Has the run ended? */
  done(): boolean;
  /** Run time (ms) at which the next delayed reaction is due; `null` — none pending. */
  nextDue(): number | null;
  /** Fire the delayed reactions that are due; `true` when something changed. */
  tick(): boolean;
  click(x: number, y: number, kind?: ClickKind): Reaction;
  /**
   * A key combination as `Ctrl+S`, `Shift+Tab`, `Alt`, `F10`; `char` — the character the key types on
   * the participant's layout, which access keys of menus are matched against.
   */
  key(combo: string, char?: string): Reaction;
  /** A field took focus by a click: free, not a step (the host's input got focus). */
  focusField(fieldId: string): void;
  /** The participant closed the hint with its ×. */
  closeHint(): Reaction;
  /** A console's state as the host draws it; `null` — no such console. */
  consoleView(consoleId: string): ConsoleView | null;
  /** A console of the current scene took focus by a click: free, not a step. */
  focusConsole(consoleId: string): void;
  /**
   * Enter in a console of the current scene: a line at the prompt, or the answer to the open prompt.
   * `null` — the console is not on the scene, not editable, hidden or locked by its output.
   */
  sendLine(consoleId: string, line: string): Reaction | null;
  /** Replay: the answer to an open secret prompt, known by its branch only (`-1` — `otherwise`). */
  answerBranch(consoleId: string, branch: number): Reaction | null;
  /**
   * A console key that sends no line: ↑ and ↓ walk the history, Tab completes `input`, Ctrl+L clears the screen,
   * Ctrl+C drops the input, the output or the prompt. `null` — the console cannot take the key now.
   */
  consoleKey(consoleId: string, key: ConsoleKey, input?: string): Reaction | null;
  /**
   * Replay: a focus step by `key` that put focus on `target` (`zone:<id>`, `field:<field>`,
   * `menu:<menu>/<item>`, `null` — nowhere). `null` — the step does not fit the run.
   */
  focusStep(key: string, target: string | null): Reaction | null;
  /**
   * Open the level of a menu item (`item`), or without an item the root of a menu: the bar highlighted
   * by Alt or F10, a context menu on the object `on`. Replay, and a hover over an item with a submenu.
   * `null` — the opening does not fit the run.
   */
  openMenu(menu: string, item: string | undefined, via: Via, on?: string): Reaction | null;
  /** Replay: do a menu item, as a click, Enter or its access key did. `null` — no such item open. */
  chooseItem(menu: string, item: string, via: Via): Reaction | null;
  /**
   * Replay: close menu levels — the menu of the place closes everything, the menu of the top level
   * closes that level. `null` — no menu is open.
   */
  closeMenu(menu: string, via: Via): Reaction | null;
  /**
   * Commit a field of the current scene: text — typed or pasted; a check — `true` / `false`; a
   * choice — an option's value.
   */
  commitField(fieldId: string, value: FieldValue, via?: ValueVia): Reaction;
  /**
   * Perform the zone or key binding `id` of the CURRENT scene as the participant did — hover and
   * drag from the host, every action from the replay. `null` when the current scene has no such
   * active action: a protocol that names one is not a protocol of this scenario.
   */
  trigger(id: string, via?: Via): Reaction | null;
  /** Replay: a click past every zone at stage point `(x, y)`. */
  missAt(x: number, y: number): Reaction;
  /**
   * The participant scrolled a scrolling element of the current scene to `to` (panorama pixels, kept within the
   * panorama) by the wheel, the bar or the keys. Moves until a pause or another input are one series. With a menu open
   * the scrolling only closes the menu. `none` — no such shown element or nothing moved.
   */
  scroll(element: string, to: number, via: ScrollVia): Reaction;
  /** Replay: a whole series of scrolling, as the protocol wrote it. `null` — it does not fit the run. */
  scrollSeries(element: string, to: number, length: number, via: ScrollVia): Reaction | null;
  exit(): Reaction;
  /** «Я закончил» of a run that is not judged; does nothing in a judged one or when switched off (П4б-6). */
  declare(): Reaction;
  timeout(): Reaction;
  result(): SimResult;
}

/** Does the zone take this kind of click? A copyable zone is selected by a double or right click. */
function accepts(z: Zone, kind: ClickKind): boolean {
  if (z.copyText !== undefined) return kind === "dblclick" || kind === "rightclick";
  return (z.action ?? "click") === kind;
}

/** The geometry part of a zone. */
export function shapeOf(z: Zone): ZoneShape {
  if (z.shape === "polygon") return { shape: "polygon", points: z.points.map((p) => [p[0], p[1]]) };
  if (z.shape === "ellipse") return { shape: "ellipse", x: z.x, y: z.y, w: z.w, h: z.h };
  return z.radius ? { x: z.x, y: z.y, w: z.w, h: z.h, radius: z.radius } : { x: z.x, y: z.y, w: z.w, h: z.h };
}

/** A field value as the result stores it. */
export function valueText(value: FieldValue | undefined): string {
  return value === undefined ? "" : String(value);
}

/** A delayed reaction waiting for its time. */
interface Pending {
  due: number;
  seq: number;
  effect: Effect;
  /** The scene whose event scheduled it: leaving the scene cancels it. */
  scene: string;
  /** The event it belongs to, for the protocol of a delayed `fail`. */
  source: string;
  /** A reaction of a console command or prompt: leaving the scene keeps it. */
  ctx?: ConsoleContext;
}

/** An open level of a menu: the menu, the item that opened it, its shift and highlight. */
interface OpenLevel {
  menu: string;
  item: string;
  /** Shift of the authored level: a context menu opens where it was asked for. */
  dx: number;
  dy: number;
  highlight: string | null;
}

/** The open menu of a scene. */
interface OpenMenu {
  place: MenuPlace;
  /** The highlighted item of the bar or the scene-double row. */
  root: string | null;
  levels: OpenLevel[];
  /** The object a context menu was opened on. */
  on?: string;
  /** The row a context menu of a scrolling element was opened at: a zone inside it (decision 111). */
  row?: string;
}

/** Who acts: a zone, a key binding or a menu item. */
interface Doer {
  id: string;
  on: EventRef;
  reactions: Reactions;
  cost: number;
  /** The menu of an item. */
  menu?: string;
}

/** A row of an open menu the keys walk: the top level, or the bar or scene-double row. */
interface Row {
  menu: string;
  items: string[];
  vertical: boolean;
  highlight: string | null;
  level: OpenLevel | null;
}

/** Is a point inside a box? */
const inBox = (b: Box, x: number, y: number) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;

/** Cyrillic letters by the Latin key they sit on (ЙЦУКЕН over QWERTY): the access key «Ф» is the key A. */
const RU_KEYS: Record<string, string> = {
  й: "Q", ц: "W", у: "E", к: "R", е: "T", н: "Y", г: "U", ш: "I", щ: "O", з: "P", ф: "A", ы: "S", в: "D", а: "F",
  п: "G", р: "H", о: "J", л: "K", д: "L", я: "Z", ч: "X", с: "C", м: "V", и: "B", т: "N", ь: "M",
};

/**
 * Does a pressed key match an access key: by the character typed, or by the physical key of the letter?
 *
 * @param access The access key of an item, one character.
 * @param key The key of the combination without modifiers: `A`, `F`.
 * @param char The character the key typed, if the host knows it.
 */
export function accessKeyMatches(access: string, key: string, char: string | undefined): boolean {
  const a = access.toLocaleLowerCase("ru");
  if (char !== undefined && char.toLocaleLowerCase("ru") === a) return true;
  return key === a.toUpperCase() || key === RU_KEYS[a];
}

/** How the run ended. */
interface Finished {
  outcome: Outcome;
  at: number;
  goal: SimResult["goal"];
  finale: NonNullable<SimResult["finale"]> | null;
}

/**
 * Start a run of a scenario.
 *
 * @param input A scenario that passed the checks, or its flattened view.
 * @param options Clock and device.
 * @returns The live run.
 */
export function createRun(input: ScenarioInput | PlayableScenario, options: RunOptions = {}): SimRun {
  const scenario = playable(input, options.device);
  /** П4б-2, П4б-5: a run is judged when the test grades it AND the scenario has a goal. */
  const judged = scenario.hasGoal && options.judged !== false;
  const overrides = options.checks ?? null;
  const now = options.now ?? (() => Date.now());
  const t0 = now();
  const startedAt = new Date().toISOString();
  const scenes = new Map(scenario.scenes.map((s) => [s.id, s]));
  const fieldDefs = new Map<string, FieldDef>(scenario.fields.map((f) => [f.id, f]));
  const costs = scenario.settings.costs;
  const hintsOn = scenario.settings.hints?.enabled !== false;
  const hintAfter = scenario.settings.hints?.afterStalls ?? DEFAULT_HINT_AFTER;

  let current = (options.startScene !== undefined ? scenes.get(options.startScene) : undefined) ?? (scenes.get(scenario.start) as Scene);
  const values = new Map<string, FieldValue>();
  const wrong = new Set<string>();
  for (const f of fieldDefs.values()) {
    if (f.initial !== undefined) values.set(f.id, f.initial);
    else if (f.kind === "check") values.set(f.id, false);
  }
  /** Element visibility by id for the whole run; zones and field places by `<scene>/<target>`. */
  const visibility = new Map<string, boolean>();
  const operations: { id: string; t: number }[] = [];
  const events: SimEvent[] = [];
  const counts = { actions: 0, misses: 0, blocked: 0, wrongValues: 0, detours: 0, traps: 0, hints: 0 };
  const traps: SimResult["traps"] = [];
  let idleSteps = 0;
  let cost = 0;
  let stalls = 0;
  let hintOn: Hint | null = null;
  let selected: string | null = null;
  let finished: Finished | null = null;
  let pending: Pending[] = [];
  let seq = 0;
  const defs = menuDefs(scenario.menus);
  const mediaById = new Map(scenario.media.map((m) => [m.id, m]));
  /** The focused object of the scene. */
  let focus: string | null = null;
  /** The open menu; a scene-double drop menu is open while its scene is shown. */
  let menu: OpenMenu | null = null;
  /** Console sessions by console id, one per run (decision 143). */
  const sessions = new Map<string, ConsoleSession>(scenario.consoles.map((c) => [c.id, createSession(c)]));
  const language = consoleLanguage(scenario.meta.language);
  /** Lines sent to consoles so far: the number of the last one marks its output for Ctrl+C. */
  let lineSeq = 0;
  /** Scroll positions of scrolling elements by element id for the whole run, as their visibility (step 10). */
  const scrollAt = new Map<string, number>();
  /** Panoramas of scrolling elements, per element object of a scene. */
  const panoramas = new Map<ScrollingElement, Panorama | null>();
  /** The open series of scrolling, if any. */
  let series: { element: string; scene: string; t0: number; last: number; from: number; length: number; via: ScrollVia; frame: number } | null = null;

  const t = () => Math.max(0, Math.round(now() - t0));
  const key = (scene: string, target: string) => `${scene}/${target}`;
  /** Zones, field places and console places are kept per scene; elements for the whole run. */
  const perScene = (target: string) => target.startsWith("zone:") || target.startsWith("field:") || target.startsWith("console:");

  function initiallyHidden(scene: Scene, target: string): boolean {
    if (target.startsWith("zone:")) return (scene.zones ?? []).find((z) => z.id === target.slice(5))?.hidden === true;
    if (target.startsWith("field:")) return (scene.fields ?? []).find((p) => p.field === target.slice(6))?.hidden === true;
    if (target.startsWith("console:")) return (scene.consoles ?? []).find((p) => p.console === target.slice(8))?.hidden === true;
    return (scene.elements ?? []).find((e) => e.id === target)?.hidden === true;
  }

  function visibleOn(scene: Scene, target: string): boolean {
    const own = perScene(target)
      ? visibility.get(key(scene.id, target))
      : visibility.get(target);
    return own ?? !initiallyHidden(scene, target);
  }

  function setVisible(target: string, on: boolean): void {
    if (perScene(target)) visibility.set(key(current.id, target), on);
    else visibility.set(target, on);
  }

  const isVisible = (target: string) => visibleOn(current, target);

  // ── Scrolling ──

  /** A scrolling element of the current scene with its panorama and last position; `null` — no such element. */
  function scrollingOf(id: string): { el: ScrollingElement; pano: Panorama; max: number } | null {
    const el = (current.elements ?? []).find((e) => e.id === id);
    if (!el || !isScrolling(el)) return null;
    if (!panoramas.has(el)) panoramas.set(el, panoramaOf(el, mediaById));
    const pano = panoramas.get(el);
    return pano ? { el, pano, max: maxScroll(el, pano) } : null;
  }

  /** The scroll position of an element of the current scene, kept within its panorama. */
  function posOf(id: string): number {
    const s = scrollingOf(id);
    return s ? clampScroll(scrollAt.get(id) ?? 0, s.max) : 0;
  }

  /** Scrolling elements appearing for the first time take their `start`. */
  function placeScrolls(sc: Scene): void {
    for (const e of sc.elements ?? []) if (isScrolling(e) && !scrollAt.has(e.id)) scrollAt.set(e.id, Math.max(0, e.start ?? 0));
  }

  /** Is a zone shown with its element — wherever the scrolling stands? */
  const isLive = (z: Zone) =>
    isVisible(`zone:${z.id}`) && (z.element === undefined || isVisible(z.element)) && (z.in === undefined || isVisible(z.in));
  /** Where a zone `in` a scrolling element stands against its frame; `seen` for any other zone. */
  function sideOfZone(z: Zone): "seen" | "before" | "after" {
    if (z.in === undefined) return "seen";
    const s = scrollingOf(z.in);
    return s ? sideOf(shapeOf(z), s.el, posOf(z.in)) : "after";
  }
  const isActive = (z: Zone) => isLive(z) && sideOfZone(z) === "seen";
  /** A zone's shape on the stage now. */
  function stageShape(z: Zone): ZoneShape {
    const s = z.in !== undefined ? scrollingOf(z.in) : null;
    return s ? toStage(shapeOf(z), s.el, posOf(s.el.id)) : shapeOf(z);
  }
  /** The frame that clips a zone, if it lies in a scrolling element. */
  function clipOf(z: Zone): Box | null {
    const s = z.in !== undefined ? scrollingOf(z.in) : null;
    return s ? frameBox(s.el) : null;
  }
  /** Does a stage point hit a zone — for a zone `in` a scrolling element, on its part seen in the frame? */
  function hits(z: Zone, x: number, y: number): boolean {
    if (z.in === undefined) return contains(z, x, y);
    const s = scrollingOf(z.in);
    const p = s ? toPanorama(s.el, posOf(z.in), x, y) : null;
    return p !== null && contains(z, p.x, p.y);
  }
  /** What a hint draws of a zone now. */
  function zoneView(z: Zone): ZoneView {
    const side = sideOfZone(z);
    const s = z.in !== undefined ? scrollingOf(z.in) : null;
    return { shape: stageShape(z), side, ...(s ? { frame: frameBox(s.el), axis: s.el.scroll } : {}) };
  }
  /**
   * Tab onto a zone hidden by scrolling: its frame scrolls until the zone is whole in view (decision 6 of
   * the plan), for the price of a series of scrolling (`tabScrollCost`).
   *
   * @returns What moved and how far; `undefined` — the zone was in view already.
   */
  function reveal(target: string | null): { element: string; length: number } | undefined {
    if (target === null || !target.startsWith("zone:")) return undefined;
    const z = (current.zones ?? []).find((x) => x.id === target.slice(5));
    const s = z?.in !== undefined ? scrollingOf(z.in) : null;
    if (!z || !s) return undefined;
    const from = posOf(s.el.id);
    const to = revealPos(shapeOf(z), s.el, from, s.max);
    scrollAt.set(s.el.id, to);
    if (to === from) return undefined;
    const length = Math.abs(to - from);
    cost += tabScrollCost(costs, length / frameLength(s.el), tabScrolled(events, events.length, s.el.id));
    return { element: s.el.id, length: Math.round(length) };
  }
  /** Close the open series of scrolling: one action, its cost, the event `scroll`. */
  function closeSeries(): void {
    const sr = series;
    if (!sr) return;
    series = null;
    if (sr.length <= 0) return;
    counts.actions += 1;
    cost += scrollCost(costs, sr.length / sr.frame);
    events.push({ t: sr.t0, type: "scroll", scene: sr.scene, element: sr.element, from: sr.from, to: scrollAt.get(sr.element) ?? 0, length: Math.round(sr.length), via: sr.via });
  }
  /** Is a menu open that scrolling closes: an open level or a highlighted bar, not the scene's own drop menu? */
  function menuOpen(): boolean {
    const m = menu;
    if (!m || isDouble(defs.get(m.place.menu), m.place)) return false;
    return m.levels.length > 0 || m.root !== null;
  }
  const placeActive = (p: FieldPlacement) =>
    isVisible(`field:${p.field}`) && (p.element === undefined || isVisible(p.element));
  const consoleActive = (p: ConsolePlacement) =>
    isVisible(`console:${p.console}`) && (p.element === undefined || isVisible(p.element));
  /** The console place of the current scene that takes input now, or `null`. */
  const inputPlace = (id: string) => {
    const p = (current.consoles ?? []).find((x) => x.console === id);
    return p && p.editable !== false && consoleActive(p) ? p : null;
  };

  function state(commit?: Commit, command?: CommandLine): ConditionState {
    return {
      value: (f) => values.get(f),
      visible: isVisible,
      done: (op) => operations.some((o) => o.id === op),
      commit,
      mode: (c) => sessions.get(c)?.mode,
      command,
    };
  }

  /** Fill a template with fields and attributes and, in a console reaction, the line's arguments and flags. */
  const fill = (template: string, ctx?: ConsoleContext) =>
    fillTemplate(template, (f) => valueText(values.get(f)), (id) => ctx?.values?.get(id));

  /** The prompt of a console now: an open prompt's text, else the mode's, else the console's. */
  function promptOf(s: ConsoleSession): string {
    if (s.ask) return fill(s.ask.def.text, s.ask.ctx);
    return fill(modeOf(s.def, s.mode)?.prompt ?? s.def.prompt ?? "$");
  }

  /** Is delayed output of a console command still coming? */
  const outputPending = (id: string) =>
    pending.some((p) => p.ctx !== undefined && "print" in p.effect && (p.effect.console ?? p.ctx.console) === id);

  /** Consoles of a scene that appear for the first time print their banners. */
  function appear(sc: Scene): void {
    for (const p of sc.consoles ?? []) {
      const s = sessions.get(p.console);
      if (!s || s.shown) continue;
      s.shown = true;
      if (s.def.banner) printLines(s, "out", fill(s.def.banner));
    }
  }

  const tracker: RouteTracker = createRouteTracker(scenario);
  /** The scenario has scrolling elements: its results are of version 5. */
  const scrolls = scenario.scenes.some((sc) => (sc.elements ?? []).some(isScrolling));

  // ── Ending ──

  function finish(f: Omit<Finished, "at">): void {
    if (finished) return;
    finished = { ...f, at: t() };
    hintOn = null;
    pending = [];
  }

  function judgeGoal(message: string | undefined, finale: NonNullable<SimResult["finale"]> | null): void {
    const checks: CheckResult[] = (scenario.goal?.checks ?? []).map((c, index) => {
      // П4б-8: the test's override of the check, by its key; the result carries what applied.
      const own = overrides?.[goalCheckId(c, index)];
      const weight = typeof own?.weight === "number" && own.weight > 0 ? own.weight : c.weight ?? 1;
      const critical = typeof own?.critical === "boolean" ? own.critical : c.critical !== false;
      return {
        index,
        title: checkTitle(c, scenario.fields, scenario.operations),
        field: checkField(c),
        passed: holds(c.when, state()),
        critical,
        weight,
      };
    });
    const total = checks.reduce((s, c) => s + c.weight, 0);
    const got = checks.reduce((s, c) => s + (c.passed ? c.weight : 0), 0);
    const outcome: Outcome = checks.every((c) => c.passed)
      ? "success"
      : checks.some((c) => c.critical && !c.passed) ? "fail" : "partial";
    events.push({ t: t(), type: "goal", scene: current.id, outcome, ...(finale ? { finale: finale.title } : {}), end: "final" });
    finish({
      outcome,
      goal: { scene: current.id, ...(message ? { message } : {}), checks, share: total ? got / total : 1, end: "final" },
      finale,
    });
  }

  /** Fail the run at once: a «Провал» reaction or a route foul. */
  function abort(source: string, error: string | undefined, message: string | undefined): void {
    counts.traps += 1;
    const name = error ?? "";
    traps.push({ id: source, error: name, t: t() });
    events.push({ t: t(), type: "goal", scene: current.id, outcome: "fail", end: "abort", ...(name ? { error: name } : {}) });
    finish({
      outcome: "fail",
      goal: {
        scene: current.id, ...(message ? { message } : {}), checks: [], share: 0, end: "abort", ...(name ? { error: name } : {}),
      },
      finale: null,
    });
  }

  // ── Reactions ──

  /**
   * The effects of the first branch that holds, or `otherwise`; `refused` — no branch held; `index` — the branch
   * from 0, `-1` — `otherwise`.
   */
  function choose(r: Reactions, commit?: Commit, command?: CommandLine): { effects: Effect[]; refused: boolean; index: number } {
    const branches = r.branches ?? [];
    const s = state(commit, command);
    for (let i = 0; i < branches.length; i += 1) {
      const b = branches[i];
      if (b.when === undefined || holds(b.when, s)) return { effects: b.effects, refused: false, index: i };
    }
    if (branches.length === 0 && r.otherwise === undefined) return { effects: [], refused: false, index: -1 };
    return { effects: r.otherwise ?? [], refused: true, index: -1 };
  }

  /** Run effects in order: immediate ones now, delayed ones queued; stop after an end. */
  function apply(effects: Effect[], source: string, ctx?: ConsoleContext): boolean {
    let moved = false;
    for (const e of effects) {
      if (finished) break;
      if (e.delayMs && e.delayMs > 0) {
        pending.push({ due: t() + e.delayMs, seq: seq++, effect: e, scene: current.id, source, ...(ctx ? { ctx } : {}) });
        continue;
      }
      if (perform(e, source, ctx)) moved = true;
    }
    return moved;
  }

  /** Write a value into a field or attribute, as `set` does. */
  function write(field: string, value: FieldValue): void {
    const before = values.get(field);
    values.set(field, value);
    options.onWrite?.(field, value, before);
    if (isCorrect(fieldDefs.get(field), value) === false) wrong.add(field);
    else wrong.delete(field);
  }

  /** One effect; answers whether the scene changed. */
  function perform(e: Effect, source: string, ctx?: ConsoleContext): boolean {
    if ("goto" in e) { enter(e.goto); return true; }
    if ("show" in e) setVisible(e.show, true);
    else if ("hide" in e) setVisible(e.hide, false);
    else if ("toggle" in e) setVisible(e.toggle, !isVisible(e.toggle));
    else if ("set" in e) {
      write(e.set, typeof e.value === "string" && e.value.includes("{{") ? fill(e.value, ctx) : e.value);
    } else if ("print" in e) {
      const s = sessions.get(e.console ?? ctx?.console ?? "");
      if (s) printLines(s, e.stream === "err" ? "err" : "out", fill(e.print, ctx));
    } else if ("ask" in e) {
      const id = e.console ?? ctx?.console ?? "";
      const s = sessions.get(id);
      if (s) s.ask = { def: e.ask, ctx: ctx ?? { console: id, seq: lineSeq }, source };
    } else if ("mode" in e) {
      const s = sessions.get(e.console ?? ctx?.console ?? "");
      if (s && modeOf(s.def, e.mode)) s.mode = e.mode;
    } else if ("clear" in e && e.clear.startsWith("console:")) {
      const s = sessions.get(e.clear.slice(8));
      if (s) s.screen = [];
    } else if ("clear" in e) {
      const def = fieldDefs.get(e.clear);
      if (def?.kind === "check") values.set(e.clear, false);
      else values.delete(e.clear);
      wrong.delete(e.clear);
    } else if ("operation" in e) {
      if (!operations.some((o) => o.id === e.operation)) {
        operations.push({ id: e.operation, t: t() });
        events.push({ t: t(), type: "op", scene: current.id, id: e.operation });
      }
    } else if ("finish" in e) {
      const title = e.finish.finale ?? "";
      if (!judged) {
        events.push({ t: t(), type: "goal", scene: current.id, outcome: "finale", finale: title, end: "final" });
        finish({ outcome: "finale", goal: null, finale: { scene: current.id, title, target: e.finish.target === true } });
      } else {
        // П4б-5: the name of the final, if the author gave one, is written beside the verdict.
        judgeGoal(e.finish.message, title.trim() ? { scene: current.id, title, target: e.finish.target === true } : null);
      }
    } else if ("fail" in e) {
      abort(source, e.fail.error, e.fail.message);
    }
    return false;
  }

  function enter(id: string): void {
    const next = scenes.get(id);
    if (!next || finished) return;
    const left = current.id;
    // Delayed reactions of a console command survive: the console is one for the run (section 6.1).
    pending = pending.filter((p) => p.scene !== left || p.ctx !== undefined);
    current = next;
    selected = null;
    focus = next.focus?.initial ?? null;
    menu = sceneMenu(next);
    appear(next);
    placeScrolls(next);
    events.push({ t: t(), type: "enter", scene: id });
    if (observe({ scene: id, on: "enter" }) === "progress") { stalls = 0; hintOn = null; }
    if (finished) return;
    if (next.onEnter) apply(choose(next.onEnter).effects, `enter:${id}`);
  }

  /**
   * Fire what is due by the clock, in order of time and scheduling. A series of scrolling closes after its pause, and
   * before a delayed reaction fires: the reaction happens after it.
   */
  function settle(): boolean {
    let changed = false;
    for (;;) {
      if (finished) return changed;
      const at = t();
      if (series && at - series.last >= SCROLL_PAUSE_MS) { closeSeries(); changed = true; }
      const due = pending.filter((p) => p.due <= at).sort((a, b) => a.due - b.due || a.seq - b.seq)[0];
      if (!due) return changed;
      closeSeries();
      pending = pending.filter((p) => p !== due);
      perform(due.effect, due.source, due.ctx);
      changed = true;
    }
  }

  /** The start of an input: what is due fires, and an open series of scrolling closes — another action came. */
  function startInput(): void {
    settle();
    closeSeries();
  }

  // ── Steps and hints ──

  /** Ask the route tracker what an event means; a foul fails the run. */
  function observe(e: { scene: string; on: EventRef; via?: string; commit?: Commit; command?: CommandLine }): Step {
    const verdict = tracker.observe({ scene: e.scene, on: e.on, via: e.via, state: state(e.commit, e.command) });
    if (verdict.step === "deviation") counts.detours += 1;
    return verdict.step === "foul" ? (abort(verdict.source ?? sourceOf(e.on, e.scene), verdict.error, verdict.message), "foul") : verdict.step;
  }

  function sourceOf(on: EventRef, scene: string): string {
    if (on === "enter") return `enter:${scene}`;
    if ("zone" in on) return on.zone;
    if ("key" in on) return on.key;
    if ("field" in on) return on.field;
    if ("console" in on) return `console:${on.console}/${on.command}`;
    return `${on.menu}/${on.item}`;
  }

  /** Count a step: progress resets the stall counter, every other step adds to it. */
  /**
   * The choice whose value the participant is going through with the keyboard (decision 35, amended 2026-12-23): the
   * field and the index of its last value event. Arrows and Space select at once, as in a real group of radio
   * buttons, but the value is judged only when the participant leaves the group: until then the event has no verdict,
   * is no step of the route and no fault, so going through the options neither stalls the run into a hint nor counts
   * the passing options as wrong. Each press is still an action and is paid for.
   */
  let browsing: { field: string; index: number } | null = null;

  /**
   * Judges the value the participant has left a choice with (see `browsing`): stamps the verdict on its last value
   * event and does what a commit does after the reactions — the wrong mark, the fault, the step of the route.
   */
  function judge(): void {
    const b = browsing;
    if (!b || finished) return;
    browsing = null;
    const def = fieldDefs.get(b.field);
    const value = values.get(b.field);
    const correct = isCorrect(def, value);
    const e = events[b.index];
    if (e?.type === "value" && e.field === b.field) e.correct = correct;
    if (correct === false) wrong.add(b.field);
    else wrong.delete(b.field);
    const fault = def?.inputFault === true && correct === false;
    if (fault) counts.wrongValues += 1;
    const step = observe({ scene: current.id, on: { field: b.field }, via: "key", commit: { field: b.field, value: value as FieldValue, correct } });
    if (finished) return;
    stepped(fault ? "fault" : step);
    if (hintOn?.target === `field:${b.field}` && correct !== false) hintOn = null;
  }

  function stepped(step: Step | "fault" | "miss"): void {
    if (step === "progress") {
      stalls = 0;
      hintOn = null;
      return;
    }
    if (step === "idle" || step === "miss") idleSteps += 1;
    if (step === "foul") return;
    stalls += 1;
    if (hintsOn && !hintOn && !finished && stalls >= hintAfter) {
      hintOn = findHint(hintContext());
      if (hintOn) {
        counts.hints += 1;
        events.push({ t: t(), type: "hint", scene: current.id, target: hintOn.target });
      }
    }
  }

  /** What a hint reads of the run now. */
  function hintContext() {
    return { scenario, scene: current, tracker, values, wrong, isVisible, isActive, isLive, zoneView, placeActive, menuMark };
  }

  // ── Actions ──

  /** A zone or key binding as the one who acts. */
  function doer(a: Zone | KeyBinding, via: Via): Doer {
    return { id: a.id, on: "keys" in a ? { key: a.id } : { zone: a.id }, reactions: a, cost: actionCost(a, costs, via) };
  }

  function act(d: Doer, via: Via): Reaction {
    const scene = current.id;
    const extra = { ...(d.menu !== undefined ? { menu: d.menu } : {}), ...(via === "keyboard" ? { via } : {}) };
    const { effects, refused } = choose(d.reactions);
    if (refused) {
      counts.blocked += 1;
      events.push({ t: t(), type: "blocked", scene, id: d.id, ...extra });
      apply(effects, d.id);
      stepped("fault");
      return finished ? ended() : { kind: "blocked", id: d.id };
    }
    counts.actions += 1;
    cost += d.cost;
    const index = events.length;
    events.push({ t: t(), type: "action", scene, id: d.id, ...extra });
    const step = observe({ scene, on: d.on, via });
    const ends = effects.find((e) => !e.delayMs && "fail" in e);
    const finalStep: Step = finished || ends ? "foul" : step;
    const error = finished ? traps[traps.length - 1]?.error : ends && "fail" in ends ? ends.fail.error : undefined;
    events[index] = withStep(events[index], finalStep, error);
    if (!finished) {
      const moved = apply(effects, d.id);
      stepped(finalStep);
      if (finished) return ended();
      return { kind: "action", id: d.id, step: finalStep, sceneChanged: moved };
    }
    return ended();
  }

  function ended(): Reaction {
    return { kind: "done", outcome: (finished as Finished).outcome };
  }

  // ── Focus ──

  /** Can a target of the order take focus now: shown, active, editable, used from the keyboard? */
  function usable(target: string): boolean {
    if (target.startsWith("console:")) return inputPlace(target.slice(8)) !== null;
    if (target.startsWith("zone:")) {
      const z = (current.zones ?? []).find((x) => x.id === target.slice(5));
      return !!z && keyboardZone(z) && isLive(z);
    }
    const p = (current.fields ?? []).find((x) => x.field === target.slice(6));
    return !!p && p.editable !== false && placeActive(p);
  }

  /** A focus step: costs `focus`, written as the event `focus`; not an action, not a stall. */
  function focusEvent(key: string, target: string | null, scrolled?: { element: string; length: number }): Reaction {
    cost += kindCost("focus", costs);
    events.push({ t: t(), type: "focus", scene: current.id, key, ...(target !== null ? { target } : {}), ...(scrolled ? { scrolled } : {}) });
    return { kind: "focus", target };
  }

  /** The keys of the scene outside menus: Tab, Enter and Space on focus, the keys of a field, opening menus. */
  function sceneKey(combo: string, char: string | undefined): Reaction {
    if (combo === "Tab" || combo === "Shift+Tab") {
      const to = nextFocus(focusOrder(current), focus, combo === "Shift+Tab", usable);
      if (to === null) return { kind: "none" };
      focus = to;
      return focusEvent(combo, to, reveal(to));
    }
    const bar = barPlace(current, defs);
    if ((combo === "Alt" || combo === "F10") && bar) return highlightBar(bar);
    const alt = /^Alt\+(.+)$/.exec(combo);
    if (alt && bar) {
      const item = defs.get(bar.menu)?.items.find((i) => i.key !== undefined && accessKeyMatches(i.key, alt[1], char));
      if (!item) return { kind: "none" };
      menu = { place: bar, root: null, levels: [] };
      const r = activate(bar.menu, item.id, "keyboard");
      if (r.kind === "none") menu = sceneMenu(current);
      return r;
    }
    if (combo === "Shift+F10" || combo === "ContextMenu") {
      for (const on of [focus, "scene"]) {
        if (on === null) continue;
        const ctx = contextFor(on);
        if (ctx) return openContext(ctx.place, on, cornerOf(on, ctx.place), "keyboard", ctx.row);
      }
      return { kind: "none" };
    }
    // Keys typed in a console come through `sendLine` and `consoleKey`.
    if (focus === null || focus.startsWith("console:")) return { kind: "none" };
    if (focus.startsWith("zone:")) {
      const id = focus.slice(5);
      const z = (current.zones ?? []).find((x) => x.id === id);
      if ((combo === "Enter" || combo === "Space") && z && keyboardZone(z) && isActive(z)) return act(doer(z, "keyboard"), "keyboard");
      return { kind: "none" };
    }
    const fieldId = focus.slice(6);
    const def = fieldDefs.get(fieldId);
    if (!def) return { kind: "none" };
    if (combo === "Enter") {
      const id = current.focus?.default;
      const z = id === undefined ? undefined : (current.zones ?? []).find((x) => x.id === id);
      return z && isActive(z) ? act(doer(z, "keyboard"), "keyboard") : { kind: "none" };
    }
    if (def.kind === "check" && combo === "Space") return run.commitField(fieldId, values.get(fieldId) !== true, "key");
    if (def.kind === "choice") {
      if (combo === "Space" && values.get(fieldId) === undefined && def.options?.length) return run.commitField(fieldId, def.options[0].value, "key");
      if (isArrow(combo)) {
        const v = nextOption(def, values.get(fieldId), arrowBack(combo));
        if (v !== null && v !== values.get(fieldId)) return run.commitField(fieldId, v, "key");
      }
    }
    return { kind: "none" };
  }

  /** The bottom left corner of an object a context menu opens on from the keyboard. */
  function cornerOf(on: string, place: MenuPlace): { x: number; y: number } {
    if (on.startsWith("zone:")) {
      const z = (current.zones ?? []).find((x) => x.id === on.slice(5));
      if (z) { const b = boundsOf(stageShape(z)); return { x: b.x, y: b.y + b.h }; }
    }
    if (on.startsWith("field:")) {
      const p = (current.fields ?? []).find((x) => x.field === on.slice(6));
      const b = p ? placeBox(p) : null;
      if (b) return { x: b.x, y: b.y + b.h };
    }
    const level = levelOf(place, place.menu);
    return { x: level?.x ?? 0, y: level?.y ?? 0 };
  }

  // ── Menus ──

  /** The menu a scene shows open by itself: its scene-double drop menu. */
  function sceneMenu(sc: Scene): OpenMenu | null {
    const place = doublePlace(sc, defs);
    return place ? { place, root: null, levels: [] } : null;
  }

  /** The picture box of an open level, stage pixels. */
  function levelBox(m: OpenMenu, l: OpenLevel): Box | null {
    const level = levelOf(m.place, l.item);
    if (!level) return null;
    const img = mediaById.get(level.media);
    return { x: level.x + l.dx, y: level.y + l.dy, w: img?.w ?? 0, h: img?.h ?? 0 };
  }

  /** The item frames of an open level, stage pixels. */
  function levelItems(m: OpenMenu, l: OpenLevel): MenuItemPlace[] {
    return (levelOf(m.place, l.item)?.items ?? []).map((f) => shifted(f, l.dx, l.dy));
  }

  /** The row the keys walk: the top open level, else the bar or the scene-double row. */
  function row(): Row | null {
    if (!menu) return null;
    const top = menu.levels[menu.levels.length - 1];
    if (top) return { menu: top.menu, items: (defs.get(top.menu)?.items ?? []).map((i) => i.id), vertical: true, highlight: top.highlight, level: top };
    const def = defs.get(menu.place.menu);
    if (!def || def.kind === "context") return null;
    return { menu: def.id, items: def.items.map((i) => i.id), vertical: def.kind !== "bar", highlight: menu.root, level: null };
  }

  /** Alt or F10: the first item of the bar is highlighted, nothing opens. */
  function highlightBar(bar: MenuPlace): Reaction {
    menu = { place: bar, root: defs.get(bar.menu)?.items[0]?.id ?? null, levels: [] };
    cost += kindCost("focus", costs);
    events.push({ t: t(), type: "menu", scene: current.id, menu: bar.menu, open: true, via: "keyboard" });
    return { kind: "menu", open: true };
  }

  /**
   * The context place that opens on an object: its own, or — for a row, a zone inside a scrolling element — the place
   * of the element, at that row (decision 111).
   */
  function contextFor(on: string): { place: MenuPlace; row?: string } | null {
    const own = contextPlace(current, defs, on);
    if (own) return { place: own };
    if (!on.startsWith("zone:")) return null;
    const z = (current.zones ?? []).find((x) => x.id === on.slice(5));
    const place = z?.in !== undefined ? contextPlace(current, defs, `element:${z.in}`) : undefined;
    return place ? { place, row: z!.id } : null;
  }

  /** Open a context menu on an object, its root level at the point (decision 60); `row` — at a row of a list. */
  function openContext(place: MenuPlace, on: string, point: { x: number; y: number }, via: Via, row?: string): Reaction {
    const def = defs.get(place.menu);
    const level = levelOf(place, place.menu);
    if (!def || !level) return { kind: "none" };
    const img = mediaById.get(level.media);
    const at = placeAt(point, { w: img?.w ?? 0, h: img?.h ?? 0 }, scenario.stage);
    menu = {
      place, root: null, on, ...(row !== undefined ? { row } : {}),
      levels: [{ menu: def.id, item: def.id, dx: at.x - level.x, dy: at.y - level.y, highlight: via === "keyboard" ? def.items[0]?.id ?? null : null }],
    };
    cost += kindCost(via === "keyboard" ? "key" : "rightclick", costs);
    events.push({ t: t(), type: "menu", scene: current.id, menu: def.id, open: true, via, on });
    return { kind: "menu", open: true };
  }

  /** Open the level of an item of `menuId` — the place's row or an open level. */
  function openLevel(menuId: string, itemId: string, via: Via): Reaction {
    const m = menu;
    if (!m) return { kind: "none" };
    const item = itemOf(defs, menuId, itemId);
    if (item?.submenu === undefined || !levelOf(m.place, itemId)) return { kind: "none" };
    const depth = m.levels.findIndex((l) => l.menu === menuId);
    const parent = depth >= 0 ? m.levels[depth] : null;
    m.levels = m.levels.slice(0, depth + 1);
    if (parent) parent.highlight = itemId;
    else m.root = itemId;
    const sub = defs.get(item.submenu);
    m.levels.push({
      menu: item.submenu, item: itemId, dx: parent?.dx ?? 0, dy: parent?.dy ?? 0,
      highlight: via === "keyboard" ? sub?.items[0]?.id ?? null : null,
    });
    cost += kindCost(via === "keyboard" ? "key" : "click", costs);
    events.push({ t: t(), type: "menu", scene: current.id, menu: menuId, item: itemId, open: true, via });
    // An item with a submenu may be a milestone: it is done by opening (subsection 2.3).
    const step = observe({ scene: current.id, on: { menu: menuId, item: itemId }, via });
    if (finished) return ended();
    if (step !== "idle") stepped(step);
    return { kind: "menu", open: true };
  }

  /** Do an item: open its level, or close every menu and run its reactions as its action. */
  function activate(menuId: string, itemId: string, via: Via): Reaction {
    const m = menu;
    const item = itemOf(defs, menuId, itemId);
    if (!m || !item) return { kind: "none" };
    if (item.submenu !== undefined) return openLevel(menuId, itemId, via);
    menu = sceneMenu(current);
    return act({
      id: itemId, on: { menu: menuId, item: itemId }, reactions: itemReactions(m.place, item, m.row),
      cost: kindCost(via === "keyboard" ? "key" : "click", costs), menu: menuId,
    }, via);
  }

  /**
   * Close menus: `all` — every level (Alt, a click outside), else the top level (Esc, Left). Closing the
   * last level of a context menu closes it all; the bar keeps its item highlighted when its level closes
   * by Esc; closing a scene-double runs the place's `close` reactions. An idle step, never a miss.
   */
  function closeMenus(all: boolean, via: Via): Reaction {
    const m = menu;
    if (!m) return { kind: "none" };
    const def = defs.get(m.place.menu);
    let closed = m.place.menu;
    let closesDouble = false;
    if (!all && m.levels.length && !(def?.kind === "context" && m.levels.length === 1)) {
      const top = m.levels.pop()!;
      closed = top.menu;
      if (m.levels.length) m.levels[m.levels.length - 1].highlight = top.item;
      else if (def?.kind === "bar") m.root = top.item;
    } else {
      closesDouble = isDouble(def, m.place);
      menu = closesDouble ? null : sceneMenu(current);
    }
    cost += kindCost(via === "keyboard" ? "focus" : "click", costs);
    events.push({ t: t(), type: "menu", scene: current.id, menu: closed, open: false, via });
    if (closesDouble && m.place.close) apply(choose(m.place.close).effects, `close:${closed}`);
    stepped("idle");
    if (finished) return ended();
    return { kind: "menu", open: false };
  }

  /** Move to the neighbouring item of the bar and open its level: Left and Right in an open level. */
  function switchBar(back: boolean): Reaction {
    const m = menu;
    const def = m ? defs.get(m.place.menu) : undefined;
    if (!m || def?.kind !== "bar" || !m.levels.length) return { kind: "none" };
    const items = def.items;
    const at = items.findIndex((i) => i.id === m.levels[0].item);
    const next = items[(at + (back ? -1 : 1) + items.length) % items.length];
    if (next.submenu !== undefined && levelOf(m.place, next.id)) return openLevel(def.id, next.id, "keyboard");
    m.levels = [];
    m.root = next.id;
    return focusEvent(back ? "ArrowLeft" : "ArrowRight", `menu:${def.id}/${next.id}`);
  }

  /** The keys of an open menu. */
  function menuKey(combo: string, char: string | undefined): Reaction {
    if (combo === "Alt" || combo === "F10") return closeMenus(true, "keyboard");
    if (combo === "Escape") return closeMenus(false, "keyboard");
    const r = row();
    if (!r) return { kind: "none" };
    const def = defs.get(r.menu);
    const forward = r.vertical ? "ArrowDown" : "ArrowRight";
    const backward = r.vertical ? "ArrowUp" : "ArrowLeft";
    if (combo === forward || combo === backward || (r.vertical && (combo === "Home" || combo === "End"))) {
      const n = r.items.length;
      if (!n) return { kind: "none" };
      const at = r.highlight === null ? -1 : r.items.indexOf(r.highlight);
      const wrap = def?.wrap === true || def?.kind === "bar";
      let to: number;
      if (combo === "Home") to = 0;
      else if (combo === "End") to = n - 1;
      else if (at < 0) to = combo === forward ? 0 : n - 1;
      else {
        to = at + (combo === forward ? 1 : -1);
        if (to < 0 || to >= n) to = wrap ? (to + n) % n : at;
      }
      const id = r.items[to];
      if (id === r.highlight) return { kind: "none" };
      if (r.level) r.level.highlight = id;
      else menu!.root = id;
      return focusEvent(combo, `menu:${r.menu}/${id}`);
    }
    if (combo === "Enter" || (!r.vertical && combo === "ArrowDown")) {
      return r.highlight === null ? { kind: "none" } : activate(r.menu, r.highlight, "keyboard");
    }
    if (r.vertical && combo === "ArrowRight") {
      const item = r.highlight === null ? undefined : itemOf(defs, r.menu, r.highlight);
      if (item?.submenu !== undefined) return activate(r.menu, item.id, "keyboard");
      return switchBar(false);
    }
    if (r.vertical && combo === "ArrowLeft") {
      if (menu!.levels.length > 1) return closeMenus(false, "keyboard");
      return switchBar(true);
    }
    const key = /^(?:Alt\+)?(.+)$/.exec(combo)![1];
    const access = def?.items.find((i) => i.key !== undefined && accessKeyMatches(i.key, key, char));
    return access ? activate(r.menu, access.id, "keyboard") : { kind: "none" };
  }

  /** A click while a menu is open, or on the bar; `null` — the menus let the click through. */
  function menuClick(x: number, y: number, kind: ClickKind): Reaction | null {
    if (!menu) {
      const bar = barPlace(current, defs);
      const f = kind === "click" ? bar?.items?.find((fr) => inBox(fr, x, y)) : undefined;
      if (!bar || !f) return null;
      menu = { place: bar, root: null, levels: [] };
      const r = activate(bar.menu, f.item, "pointer");
      if (r.kind === "none") menu = sceneMenu(current);
      return r;
    }
    const m = menu;
    for (let i = m.levels.length - 1; i >= 0; i -= 1) {
      const l = m.levels[i];
      const box = levelBox(m, l);
      if (!box || !inBox(box, x, y)) continue;
      const f = kind === "click" ? levelItems(m, l).find((fr) => inBox(fr, x, y)) : undefined;
      // A gap between items, an item whose level is already open: nothing happens.
      if (!f || m.levels[i + 1]?.item === f.item) return { kind: "none" };
      return activate(l.menu, f.item, "pointer");
    }
    const def = defs.get(m.place.menu);
    if (def && def.kind !== "context" && kind === "click") {
      const f = m.place.items?.find((fr) => inBox(fr, x, y));
      if (f) {
        if (def.kind === "bar" && m.levels[0]?.item === f.item) return closeMenus(true, "pointer");
        return activate(def.id, f.item, "pointer");
      }
    }
    // Outside every open level: the menu closes and the click goes no further, as in Windows.
    return closeMenus(true, "pointer");
  }

  /** The object of a right click that has a context menu: a zone, a field place, an element, the scene. */
  function contextAt(x: number, y: number): { place: MenuPlace; on: string; row?: string } | null {
    const objects: string[] = [];
    for (const z of current.zones ?? []) if (isActive(z) && hits(z, x, y)) objects.push(`zone:${z.id}`);
    for (const p of current.fields ?? []) {
      const b = placeBox(p);
      if (b && placeActive(p) && inBox(b, x, y)) objects.push(`field:${p.field}`);
    }
    for (const e of (current.elements ?? []).slice().reverse()) {
      const img = e.media !== undefined ? mediaById.get(e.media) : undefined;
      if (isVisible(e.id) && inBox({ x: e.x, y: e.y, w: e.w ?? img?.w ?? 0, h: e.h ?? img?.h ?? 0 }, x, y)) objects.push(`element:${e.id}`);
    }
    objects.push("scene");
    for (const on of objects) {
      const ctx = contextFor(on);
      if (ctx) return { ...ctx, on };
    }
    return null;
  }

  /** The frame a hint outlines for a menu item: in an open level, on the open row, else the bar item it opens from. */
  function menuMark(menuId: string, itemId: string): Box | null {
    const m = menu;
    if (m) {
      for (const l of m.levels) if (l.menu === menuId) return levelItems(m, l).find((f) => f.item === itemId) ?? null;
      if (m.place.menu === menuId) return m.place.items?.find((f) => f.item === itemId) ?? null;
    }
    const bar = barPlace(current, defs);
    const def = bar ? defs.get(bar.menu) : undefined;
    if (!bar || !def) return null;
    const opener = bar.menu === menuId
      ? def.items.find((i) => i.id === itemId)
      : def.items.find((i) => i.submenu !== undefined && opens(i.submenu, menuId, new Set()));
    return opener ? bar.items?.find((f) => f.item === opener.id) ?? null : null;
  }

  /** Does a menu open `target`: it is the target, or one of its submenus does? */
  function opens(from: string, target: string, seen: Set<string>): boolean {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (defs.get(from)?.items ?? []).some((i) => i.submenu !== undefined && opens(i.submenu, target, seen));
  }
  function miss(x: number, y: number): Reaction {
    counts.misses += 1;
    cost += missCost(costs);
    events.push({ t: t(), type: "miss", scene: current.id, x: Math.round(x), y: Math.round(y) });
    selected = null;
    stepped("miss");
    return { kind: "miss", x, y };
  }

  // ── Consoles ──

  /** The mode's command that runs a dictionary address, as the parse resolves it: its address, or `null`. */
  const resolveIn = (def: ConsoleDef, mode: string) => (address: string) => modeCommand(def, mode, address)?.command ?? null;

  /** An unparsed line or an unavailable command: a fault by `parseFault`, else an idle step costing `command`. */
  function lineFault(def: ConsoleDef, index: number): void {
    const ev = events[index];
    if (def.parseFault !== false) {
      counts.blocked += 1;
      stepped("fault");
      return;
    }
    counts.actions += 1;
    cost += kindCost("command", costs);
    events[index] = { ...ev, step: "idle" } as SimEvent;
    stepped("idle");
  }

  /** A line at the prompt of a console (section 8, rule 8). */
  function runLine(s: ConsoleSession, line: string): Reaction {
    const id = s.def.id;
    const scene = current.id;
    const mode = s.mode;
    const seqNo = (lineSeq += 1);
    const r = parseLine(s.def, line, { resolve: resolveIn(s.def, mode), language });
    const base = { t: t(), type: "command" as const, scene, console: id, mode, line };
    if (!r.ok) {
      const index = events.length;
      events.push({ ...base, ...(r.command !== undefined ? { command: r.command } : {}), error: r.error });
      const trap = r.error === "unavailable" ? modeOf(s.def, mode)?.unavailable : undefined;
      if (trap) apply(trap.effects, `console:${id}/${r.command ?? ""}`, { console: id, line, seq: seqNo });
      else printLines(s, "err", r.output.join("\n"));
      if (finished) return ended();
      const next = s.mode !== mode ? s.mode : undefined;
      if (next !== undefined) events[index] = { ...events[index], next } as SimEvent;
      lineFault(s.def, index);
      return finished ? ended() : { kind: "console", console: id };
    }
    for (const [field, value] of r.captures) write(field, value);
    const entry = modeCommand(s.def, mode, r.entry);
    const command: CommandLine = { line, flags: r.flags, values: r.values };
    const ctx: ConsoleContext = { console: id, values: r.values, flags: r.flags, line, seq: seqNo };
    const { effects, index: branch } = entry ? choose(entry, undefined, command) : { effects: [], index: -1 };
    counts.actions += 1;
    cost += kindCost("command", costs);
    const index = events.length;
    events.push({ ...base, command: r.command, branch });
    const step = observe({ scene, on: { console: id, command: r.command, mode }, command });
    const ends = effects.find((e) => !e.delayMs && "fail" in e);
    const finalStep: Step = finished || ends ? "foul" : step;
    if (!finished) apply(effects, `console:${id}/${r.command}`, ctx);
    const next = s.mode !== mode ? s.mode : undefined;
    events[index] = { ...events[index], step: finalStep, ...(next !== undefined ? { next } : {}) } as SimEvent;
    if (finished) return ended();
    stepped(finalStep);
    return finished ? ended() : { kind: "console", console: id };
  }

  /**
   * The answer to the open prompt: `line` as typed, or for a secret prompt in the replay only the `branch`.
   */
  function answer(s: ConsoleSession, ask: OpenAsk, line: string | null, branch?: number): Reaction {
    const id = s.def.id;
    const mode = s.mode;
    const def = ask.def;
    s.ask = null;
    echoInput(s, fill(def.text, ask.ctx), def.secret || line === null ? "" : line);
    const typed = line ?? "";
    const value = typed === "" && def.default !== undefined ? def.default : typed;
    if (def.field !== undefined && !def.secret) write(def.field, value);
    const commit: Commit = { field: def.field ?? "", value, correct: null };
    const command: CommandLine | undefined = ask.ctx.line !== undefined
      ? { line: ask.ctx.line, flags: ask.ctx.flags ?? new Set(), values: ask.ctx.values ?? new Map() }
      : undefined;
    const chosen = branch === undefined
      ? choose(def, commit, command)
      : { effects: branch >= 0 ? def.branches?.[branch]?.effects ?? [] : def.otherwise ?? [], index: branch };
    counts.actions += 1;
    cost += kindCost("command", costs);
    const index = events.length;
    events.push({ t: t(), type: "answer", scene: current.id, console: id, ...(def.secret ? {} : { line: typed }), branch: chosen.index });
    apply(chosen.effects, ask.source, ask.ctx);
    const next = s.mode !== mode ? s.mode : undefined;
    if (next !== undefined) events[index] = { ...events[index], next } as SimEvent;
    if (finished) return ended();
    stepped("idle");
    return finished ? ended() : { kind: "console", console: id };
  }

  const run: SimRun = {
    scenario,
    scene: () => current,
    stage: () => scenario.stage,
    isVisible,
    isActive,
    isLive,
    scrollPos: posOf,
    stageShape,
    clipOf,
    value: (id) => valueText(values.get(id)),
    fieldValue: (id) => values.get(id),
    isWrong: (id) => wrong.has(id),
    isDone: (id) => operations.some((o) => o.id === id),
    selection: () => selected,
    hint: () => (hintOn ? refreshHint(hintOn, hintContext()) : null),
    focused: () => focus,
    menuView(): MenuView | null {
      const m = menu;
      const def = m ? defs.get(m.place.menu) : undefined;
      if (!m || !def) return null;
      return {
        menu: def.id,
        kind: def.kind,
        root: m.root,
        rootItems: def.kind === "context" ? [] : (m.place.items ?? []).slice(),
        ...(m.on !== undefined ? { on: m.on } : {}),
        levels: m.levels.map((l) => {
          const box = levelBox(m, l);
          return {
            menu: l.menu, item: l.item, media: levelOf(m.place, l.item)?.media ?? "",
            x: box?.x ?? 0, y: box?.y ?? 0, items: levelItems(m, l), highlight: l.highlight,
          };
        }),
      };
    },
    counters: () => ({ actions: counts.actions, errors: counts.blocked + counts.wrongValues, idle: idleSteps }),
    routes: () => tracker.progress(),
    done: () => !!finished,
    nextDue: () => {
      if (finished) return null;
      const dues = pending.map((p) => p.due);
      if (series) dues.push(series.last + SCROLL_PAUSE_MS);
      return dues.length ? Math.min(...dues) : null;
    },
    tick: () => settle(),

    click(x, y, kind = "click") {
      startInput();
      judge();
      if (finished) return { kind: "none" };
      // An open menu takes the click first: inside it a level or an item, outside it a closing.
      const byMenu = menuClick(x, y, kind);
      if (byMenu) return byMenu;
      // Overlap is resolved among the zones that take this kind of click: a single click over a
      // double-click zone still reaches the click zone beneath it.
      const under = (current.zones ?? []).filter((z) => isActive(z) && hits(z, x, y));
      const zone = under.find((z) => accepts(z, kind));
      if (zone) {
        if (zone.copyText !== undefined) {
          selected = zone.id;
          return { kind: "select", id: zone.id, text: zone.copyText };
        }
        if (keyboardZone(zone) && focusOrder(current).includes(`zone:${zone.id}`)) focus = `zone:${zone.id}`;
        return act(doer(zone, "pointer"), "pointer");
      }
      if (kind === "rightclick") {
        const ctx = contextAt(x, y);
        if (ctx) return openContext(ctx.place, ctx.on, { x, y }, "pointer", ctx.row);
      }
      // The two clicks of a double click were already judged one by one; a click on a zone that
      // waits for another action (double click, hover, drag) is not a miss either.
      if (kind === "dblclick" || under.length) return { kind: "none" };
      return miss(x, y);
    },

    key(combo, char) {
      startInput();
      if (finished) return { kind: "none" };
      // An arrow or Space on the choice being gone through keeps going through it; any other key leaves it.
      if (!(browsing && focus === `field:${browsing.field}` && (isArrow(combo) || combo === "Space"))) judge();
      if (finished) return { kind: "none" };
      const binding = (current.keys ?? []).find((k) => k.keys === combo);
      if (binding) return act(doer(binding, "keyboard"), "keyboard");
      if ((combo === "Ctrl+C" || combo === "Meta+C") && selected) {
        const zone = (current.zones ?? []).find((z) => z.id === selected);
        if (zone?.copyText !== undefined) {
          events.push({ t: t(), type: "copy", scene: current.id, id: zone.id });
          return { kind: "copy", text: zone.copyText };
        }
      }
      if (menu) return menuKey(combo, char);
      // An undescribed combination does nothing: it may have been pressed out of habit.
      return sceneKey(combo, char);
    },

    focusField(fieldId) {
      if (browsing?.field !== fieldId) judge();
      const p = (current.fields ?? []).find((x) => x.field === fieldId);
      if (!finished && p && p.editable !== false && placeActive(p)) focus = `field:${fieldId}`;
    },

    consoleView(consoleId) {
      const s = sessions.get(consoleId);
      if (!s) return null;
      return {
        console: consoleId,
        mode: s.mode,
        prompt: promptOf(s),
        asking: s.ask !== null,
        secret: s.ask?.def.secret === true,
        locked: outputPending(consoleId),
        screen: s.screen.slice(),
      };
    },

    focusConsole(consoleId) {
      judge();
      if (!finished && inputPlace(consoleId)) focus = `console:${consoleId}`;
    },

    sendLine(consoleId, line) {
      startInput();
      judge();
      const s = sessions.get(consoleId);
      if (finished || !s || !inputPlace(consoleId) || outputPending(consoleId)) return null;
      focus = `console:${consoleId}`;
      if (s.ask) return answer(s, s.ask, line);
      echoInput(s, promptOf(s), line);
      s.lastTab = null;
      // An empty line only moves the prompt down, as in a shell: no event, no cost.
      if (line.trim() === "") return { kind: "console", console: consoleId };
      remember(s, line);
      return runLine(s, line);
    },

    answerBranch(consoleId, branch) {
      startInput();
      judge();
      const s = sessions.get(consoleId);
      if (finished || !s?.ask || s.ask.def.secret !== true || !inputPlace(consoleId)) return null;
      return answer(s, s.ask, null, branch);
    },

    consoleKey(consoleId, k, input) {
      startInput();
      judge();
      const s = sessions.get(consoleId);
      if (finished || !s || !inputPlace(consoleId)) return null;
      const scene = current.id;
      const keyEvent = () => events.push({ t: t(), type: "consolekey", scene, console: consoleId, key: k });
      if (k === "Ctrl+L") {
        s.screen = [];
        keyEvent();
        return { kind: "console", console: consoleId };
      }
      if (k === "Ctrl+C") {
        const ask = s.ask;
        if (ask) {
          // Cancelling a prompt: its `cancel` reactions, `^C` on the screen.
          const mode = s.mode;
          s.ask = null;
          echoInput(s, fill(ask.def.text, ask.ctx), "^C");
          const index = events.length;
          events.push({ t: t(), type: "answer", scene, console: consoleId, cancelled: true });
          apply(ask.def.cancel ?? [], ask.source, ask.ctx);
          if (s.mode !== mode) events[index] = { ...events[index], next: s.mode } as SimEvent;
          return finished ? ended() : { kind: "console", console: consoleId };
        }
        if (outputPending(consoleId)) {
          // Drops the rest of the command's output; its other delayed reactions still happen.
          pending = pending.filter((p) => !(p.ctx !== undefined && "print" in p.effect && (p.effect.console ?? p.ctx.console) === consoleId));
          printLines(s, "out", "^C");
        } else {
          echoInput(s, promptOf(s), `${input ?? ""}^C`);
        }
        s.lastTab = null;
        keyEvent();
        return { kind: "console", console: consoleId };
      }
      if (s.ask || outputPending(consoleId)) return null;
      if (k === "ArrowUp" || k === "ArrowDown") {
        cost += kindCost("fieldKey", costs);
        keyEvent();
        return { kind: "recall", console: consoleId, text: recall(s, k === "ArrowUp") };
      }
      if ((s.def.completion ?? "off") === "off") return null;
      cost += kindCost("fieldKey", costs);
      keyEvent();
      const text = input ?? "";
      const c = complete(s.def, text, (a) => modeCommand(s.def, s.mode, a) !== null);
      if (c.matches.length > 1 && c.text === text) {
        // The second Tab on the same input prints the list.
        if (s.lastTab === text) {
          echoInput(s, promptOf(s), text);
          printLines(s, "out", c.matches.join("   "));
          s.lastTab = null;
        } else s.lastTab = text;
      } else s.lastTab = null;
      return { kind: "complete", console: consoleId, text: c.text, matches: c.matches };
    },

    closeHint() {
      startInput();
      if (finished || !hintOn) return { kind: "none" };
      hintOn = null;
      stalls = 0;
      events.push({ t: t(), type: "hintclose", scene: current.id });
      return { kind: "hintclose" };
    },

    focusStep(key, target) {
      startInput();
      judge();
      if (finished) return null;
      if (target !== null && target.startsWith("menu:")) {
        const m = menu;
        if (!m) return null;
        const [menuId, item] = target.slice(5).split("/");
        const at = m.levels.findIndex((l) => l.menu === menuId);
        if (at >= 0) {
          m.levels = m.levels.slice(0, at + 1);
          m.levels[at].highlight = item;
        } else if (m.place.menu === menuId) {
          m.levels = [];
          m.root = item;
        } else return null;
      } else {
        focus = target;
        return focusEvent(key, target, reveal(target));
      }
      return focusEvent(key, target);
    },

    openMenu(menuId, item, via, on) {
      startInput();
      judge();
      if (finished) return null;
      const def = defs.get(menuId);
      if (item === undefined) {
        if (def?.kind === "bar") {
          const bar = barPlace(current, defs);
          return bar?.menu === menuId ? highlightBar(bar) : null;
        }
        if (def?.kind !== "context") return null;
        const ctx = on !== undefined ? contextFor(on) : null;
        const place = on !== undefined ? ctx?.place : (current.menus ?? []).find((p) => p.menu === menuId);
        if (!place || place.menu !== menuId) return null;
        return openContext(place, on ?? place.on?.[0] ?? "scene", cornerOf("scene", place), via, ctx?.row);
      }
      if (!menu) {
        const bar = barPlace(current, defs);
        if (bar?.menu !== menuId) return null;
        menu = { place: bar, root: null, levels: [] };
      }
      if (menu.place.menu !== menuId && !menu.levels.some((l) => l.menu === menuId)) return null;
      const r = openLevel(menuId, item, via);
      return r.kind === "none" ? null : r;
    },

    chooseItem(menuId, item, via) {
      startInput();
      judge();
      if (finished) return null;
      if (!menu) {
        const bar = barPlace(current, defs);
        if (bar?.menu !== menuId) return null;
        menu = { place: bar, root: null, levels: [] };
      }
      if (menu.place.menu !== menuId && !menu.levels.some((l) => l.menu === menuId)) return null;
      if (!itemOf(defs, menuId, item)) return null;
      return activate(menuId, item, via);
    },

    closeMenu(menuId, via) {
      startInput();
      judge();
      if (finished || !menu) return null;
      return closeMenus(menuId === menu.place.menu, via);
    },

    commitField(fieldId, value, via) {
      startInput();
      if (finished) return { kind: "none" };
      const place = (current.fields ?? []).find((p) => p.field === fieldId);
      const def = fieldDefs.get(fieldId);
      if (!place || !def || place.editable === false || !placeActive(place)) return { kind: "none" };
      if (def.kind === "text" && (typeof value !== "string" || def.fill === "effect")) return { kind: "none" };
      if (def.kind === "check" && typeof value !== "boolean") return { kind: "none" };
      if (def.kind === "choice" && !(typeof value === "string" && (def.options ?? []).some((o) => o.value === value))) return { kind: "none" };
      if (via === "paste" && !def.allowPaste) return { kind: "none" };
      // A masked text field stores its value with the constants; the checks judge that form.
      if (def.kind === "text" && def.mask && typeof value === "string") value = applyMask(def.mask, value);
      const browse = def.kind === "choice" && via === "key";
      if (!browse || browsing?.field !== fieldId) judge();
      if (finished) return { kind: "done", outcome: (finished as Finished).outcome };
      counts.actions += 1;
      cost += fieldCost(costs, via === "key");
      values.set(fieldId, value);
      focus = `field:${fieldId}`;
      if (browse) {
        // Going through the options: the reactions of the system run, the verdict waits for leaving the group.
        wrong.delete(fieldId);
        browsing = { field: fieldId, index: events.length };
        events.push({ t: t(), type: "value", scene: current.id, field: fieldId, value: valueText(value), correct: null, via });
        if (place.onCommit) apply(choose(place.onCommit, { field: fieldId, value, correct: isCorrect(def, value) }).effects, fieldId);
        if (finished) return { kind: "done", outcome: (finished as Finished).outcome };
        return { kind: "value", field: fieldId, correct: null };
      }
      const blankText = def.kind === "text" && isBlank(value);
      const correct = blankText ? null : isCorrect(def, value);
      if (correct === false) wrong.add(fieldId);
      else wrong.delete(fieldId);
      events.push({
        t: t(), type: "value", scene: current.id, field: fieldId, value: valueText(value), correct,
        ...(via === "paste" || via === "key" ? { via } : {}),
      });
      const commit: Commit = { field: fieldId, value, correct };
      const fault = def.inputFault === true && correct === false;
      if (fault) counts.wrongValues += 1;
      const step = observe({ scene: current.id, on: { field: fieldId }, via: via ?? "type", commit });
      if (finished) return { kind: "done", outcome: (finished as Finished).outcome };
      if (place.onCommit) apply(choose(place.onCommit, commit).effects, fieldId);
      stepped(fault ? "fault" : step);
      if (hintOn?.target === `field:${fieldId}` && correct !== false) hintOn = null;
      if (finished) return { kind: "done", outcome: (finished as Finished).outcome };
      return { kind: "value", field: fieldId, correct };
    },

    trigger(id, via = "pointer") {
      startInput();
      judge();
      if (finished) return null;
      const zone = (current.zones ?? []).find((z) => z.id === id);
      if (zone) return zone.copyText === undefined && isActive(zone) ? act(doer(zone, via), via) : null;
      const binding = (current.keys ?? []).find((k) => k.id === id);
      return binding ? act(doer(binding, "keyboard"), "keyboard") : null;
    },

    missAt(x, y) {
      startInput();
      judge();
      if (finished) return { kind: "none" };
      return miss(x, y);
    },

    scroll(element, to, via) {
      // Scrolling leaves no choice being gone through: the focus stays where it is.
      settle();
      if (finished) return { kind: "none" };
      if (menuOpen()) {
        closeSeries();
        return closeMenus(true, "keyboard");
      }
      const sc = scrollingOf(element);
      if (!sc || !isVisible(element)) return { kind: "none" };
      const from = posOf(element);
      const next = clampScroll(to, sc.max);
      if (next === from) return { kind: "none" };
      if (series && series.element !== element) closeSeries();
      series ??= { element, scene: current.id, t0: t(), last: t(), from, length: 0, via, frame: frameLength(sc.el) };
      series.length += Math.abs(next - from);
      series.last = t();
      scrollAt.set(element, next);
      return { kind: "scroll", element, pos: next };
    },

    scrollSeries(element, to, length, via) {
      startInput();
      if (finished) return null;
      const sc = scrollingOf(element);
      if (!sc || !isVisible(element) || to !== clampScroll(to, sc.max) || !(length > 0)) return null;
      const from = posOf(element);
      // The path is at least the distance between the ends.
      if (length < Math.abs(to - from) - 1) return null;
      scrollAt.set(element, to);
      counts.actions += 1;
      cost += scrollCost(costs, length / frameLength(sc.el));
      events.push({ t: t(), type: "scroll", scene: current.id, element, from, to, length: Math.round(length), via });
      return { kind: "scroll", element, pos: to };
    },

    exit() {
      startInput();
      judge();
      if (finished) return { kind: "none" };
      events.push({ t: t(), type: "exit" });
      finish({ outcome: "exited", goal: null, finale: null });
      return { kind: "done", outcome: "exited" };
    },

    declare() {
      startInput();
      judge();
      if (finished || judged || scenario.settings.finishButton === false) return { kind: "none" };
      events.push({ t: t(), type: "declare" });
      finish({ outcome: "declared", goal: null, finale: null });
      return { kind: "done", outcome: "declared" };
    },

    timeout() {
      if (finished) return { kind: "none" };
      judge();
      events.push({ t: t(), type: "timeout" });
      finish({ outcome: "timeout", goal: null, finale: null });
      return { kind: "done", outcome: "timeout" };
    },

    result() {
      const fields: Record<string, string> = {};
      for (const [id, v] of values) if (!(typeof v === "string" && v === "")) fields[id] = valueText(v);
      return {
        format: RESULT_FORMAT,
        version: scrolls ? RESULT_VERSION_SCROLL : scenario.consoles.length ? RESULT_VERSION_CONSOLE : RESULT_VERSION,
        scenario: { title: scenario.meta.title },
        variant: scenario.device,
        device: scenario.deviceId,
        startedAt,
        durationMs: finished ? finished.at : t(),
        outcome: finished?.outcome ?? "exited",
        judged,
        goal: finished?.goal ?? null,
        finale: finished?.finale ?? null,
        counts: { ...counts },
        cost,
        traps: traps.slice(),
        operations: operations.slice(),
        fields,
        events: events.slice(),
      };
    },
  };

  focus = current.focus?.initial ?? null;
  menu = sceneMenu(current);
  appear(current);
  placeScrolls(current);
  events.push({ t: 0, type: "enter", scene: current.id });
  if (observe({ scene: current.id, on: "enter" }) === "progress") stalls = 0;
  if (!finished && current.onEnter) apply(choose(current.onEnter).effects, `enter:${current.id}`);
  return run;
}

/** An action event with its step and the legacy role (result-format.md, section 4.1). */
function withStep(event: SimEvent, step: Step, error: string | undefined): SimEvent {
  if (event.type !== "action") return event;
  const role = step === "progress" ? "path" : step === "deviation" ? "detour" : step === "foul" ? "trap" : undefined;
  return { ...event, step, ...(role ? { role } : {}), ...(step === "foul" && error ? { error } : {}) };
}

export { boundsOf };
export { placeBox } from "./hints";
