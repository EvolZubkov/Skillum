/**
 * @module shared/sim/validate
 *
 * The checks of a scenario of contract version 3 (`docs/specs/sim-scenario/exchange-format.md`,
 * section 11, and subsection 2.6 of `v2-design.md`): what makes a `scenario.json` unplayable or
 * wrong, said in words an author can act on. Since stage Э6 menus, focus and several devices are
 * checked like everything else rather than refused (PLAN_sim_e6_model.md, task 1).
 *
 * Errors and warnings are the two levels of decision 102: a draft is saved whatever its errors,
 * publication and archive import are refused while there are any; warnings never block.
 *
 * The run goes in three layers, each only on what the previous one let through:
 * 1. the version — anything but version 3 is «Сценарий старого формата, загрузите его заново»;
 * 2. the SHAPE, against `scenario.schema.json` itself (`./schema-check`) — unknown fields,
 *    types, ranges, patterns;
 * 3. the MODEL — references, geometry, reaction rules, the end of a run, reachability, routes;
 *    on a sound model, every route is walked to the finale (`./optimum`).
 *
 * Consoles (stage К1, PLAN_sim_console_k1.md, task 4): the dictionary, the modes and the reactions of a console are
 * checked once, as a part of the scenario; what depends on a scene — `goto`, objects of `show` / `hide`, the end
 * of a run — is checked on every scene where the console stands, and a console's `goto` adds arrows from those
 * scenes to the scene graph of the device.
 *
 * Scrolling (step 10, card 18.11): the tiles, the frame and the start of a scrolling element, the zones inside its
 * panorama and nothing but zones there; a warning for a panorama no longer than its frame and for a still zone over
 * the list — its centre in the frame, the zone neither inside the scroll nor of an element drawn over the list.
 *
 * Two modes, one rule set:
 * - `archive` — read from an exchange archive: media and font paths are `media/…` and `fonts/…`
 *   and must be among `files` / `fonts`, which carry what the server read from the bytes;
 * - `stored` — saved in a question: paths are media-library addresses `/api/media/<id>`, the
 *   files themselves are not at hand.
 *
 * Pure and framework-free: the server runs it on upload, save and publication, tests directly.
 */
import schema from "../../docs/specs/sim-scenario/scenario.schema.json";
import { unreachableBranches } from "./branch-reach";
import { SceneGraph, sceneFlow } from "./scene-graph";
import {
  CONTRACT_VERSION,
  SCENARIO_FORMAT,
  type AskDef,
  type ConditionAtom,
  type ConsoleCommand,
  type ConsoleDef,
  type ConsolePlacement,
  type Effect,
  type EventRef,
  type FieldDef,
  type FieldPlacement,
  type MenuDef,
  type MenuItem,
  type MenuPlace,
  type Reactions,
  type Route,
  type Scenario,
  type Scene,
  type SceneElement,
  type Size,
  type Variant,
  type Zone,
} from "./contract";
import { focusOrder, keyboardZone } from "./focus";
import { boundsOf, polygonProblem } from "./geometry";
import { frameLength, isScrolling, maxScroll, panoramaLength, panoramaOf, type Panorama, type ScrollingElement } from "./scroll";
import {
  MAX_FONT_BYTES,
  MAX_FONTS_BYTES,
  MAX_IMAGE_BYTES,
  MAX_IMAGE_SIDE,
  megabytes,
  type FontFormat,
  type ImageFormat,
} from "./limits";
import { isDouble, itemReactions, itemReactionSets, levelOf, menuOnScene, placeMenus } from "./menus";
import { atomsOf, fieldsOf } from "./conditions";
import { modeCommand } from "./console/session";
import { MAX_STATES, routeCost } from "./optimum";
import { sameOn } from "./routes";
import { SCREENSHOT_ELEMENT_ID } from "./presets";
import { checkSchema, type SchemaDoc } from "./schema-check";
import { OLD_FORMAT_REASON, type ScenarioInput } from "./upgrade";
import { playable } from "./variant";
import { goalCheckId, scenarioHasGoal } from "./goal";

/** What the server read from one image of the archive. */
export interface ArchiveImage {
  /** Path inside the archive, `media/<folders>/<name>`. */
  path: string;
  byteSize: number;
  /** Detected from the bytes, not from the extension; `null` — not an image we accept. */
  format: ImageFormat | null;
  width?: number;
  height?: number;
}

/** What the server read from one font of the archive. */
export interface ArchiveFont {
  /** Path inside the archive, `fonts/<name>`. */
  path: string;
  byteSize: number;
  /** Detected from the bytes; `null` — not a font we accept. */
  format: FontFormat | null;
}

/** Options of {@link validateScenario}. */
export interface ValidateOptions {
  mode: "archive" | "stored";
  /** `archive` mode: the images found in the archive, by path. */
  files?: Map<string, ArchiveImage>;
  /** `archive` mode: the fonts found in the archive, by path. */
  fonts?: Map<string, ArchiveFont>;
}

/**
 * Where a problem is (plan Э2, Э2-6): the object the problems panel of the editor leads to. Ids are
 * the scenario's own; a scene, its objects and a route are named together with their device.
 */
export type IssueWhere =
  | { kind: "scenario" }
  | { kind: "goal" }
  | { kind: "goalCheck"; index: number }
  | { kind: "field"; field: string }
  | { kind: "operation"; operation: string }
  | { kind: "media"; media: string }
  | { kind: "mediaFolder"; folder: string }
  | { kind: "font"; font: string }
  | { kind: "look" }
  | { kind: "stage"; stage: string }
  | { kind: "device"; device: string }
  | { kind: "scene"; device: string; scene: string }
  | { kind: "element"; device: string; scene: string; element: string }
  | { kind: "zone"; device: string; scene: string; zone: string }
  | { kind: "key"; device: string; scene: string; key: string }
  | { kind: "fieldPlace"; device: string; scene: string; field: string }
  /**
   * An event of a scene, where its reactions and branches are (decision Э4-12): `enter`, `zone:<id>`, `key:<id>`,
   * `field:<field>` — the «Реакции» tab of the editor.
   */
  /** `branch` — the branch the problem is about, from 0 (a branch that never fires). */
  | { kind: "event"; device: string; scene: string; event: string; branch?: number }
  | { kind: "route"; device: string; route: string }
  /** A menu description (stage Э6). */
  | { kind: "menu"; menu: string }
  /** A menu placed on a scene (stage Э6). */
  | { kind: "menuPlace"; device: string; scene: string; menu: string }
  /** A console description, its mode if the problem is about one (stage К1). */
  | { kind: "console"; console: string; mode?: string }
  /** A console placed on a scene (stage К1). */
  | { kind: "consolePlace"; device: string; scene: string; console: string }
  /** A command of a console dictionary: `<команда>` or `<команда>/<подкоманда>` (stage К2). */
  | { kind: "consoleCommand"; console: string; command: string }
  /**
   * A command of a mode — of every mode without `mode` (stage К2): `to` — the first mode its reactions lead to, for a
   * command that moves the session (an arrow of the graph); absent — a command on the spot.
   */
  | { kind: "consoleScope"; console: string; mode?: string; command: string; to?: string };

/** One problem with its level and place. */
export interface ValidationIssue {
  level: "error" | "warning";
  message: string;
  where: IssueWhere;
}

/**
 * The verdict: errors block publication and import, warnings do not. `errors` and `warnings` are
 * the texts the integration layer has always read; `issues` holds the same problems, in the order
 * they were found, each with its place.
 */
export interface ValidationResult {
  errors: string[];
  warnings: string[];
  issues: ValidationIssue[];
}

/** The place of a problem about the scenario as a whole: the file, its shape, its version. */
const SCENARIO: IssueWhere = { kind: "scenario" };

/**
 * The event whose reactions are checked at a place: a zone, a key binding, a field place, the entering of a scene.
 *
 * @param at - The place being checked.
 * @returns The event, or the place itself when it is none of these.
 */
function eventPlace(at: IssueWhere): IssueWhere {
  switch (at.kind) {
    case "zone": return { kind: "event", device: at.device, scene: at.scene, event: `zone:${at.zone}` };
    case "key": return { kind: "event", device: at.device, scene: at.scene, event: `key:${at.key}` };
    case "fieldPlace": return { kind: "event", device: at.device, scene: at.scene, event: `field:${at.field}` };
    case "scene": return { kind: "event", device: at.device, scene: at.scene, event: "enter" };
    default: return at;
  }
}

/** Lists a new scenario has empty; the model check names them (card 2.1, decision 97). */
// `when.all` and `termsAll.all`: a condition the author emptied (an option or an operation it named was
// deleted, cards 5.9 and 8.16) is kept as `{ all: [] }` and reported by the model check in plain words.
const OPTIONAL_ITEMS = ["scenario.media", "variant.scenes", "goal.checks", "when.all", "termsAll.all"] as const;

const STORED_FILE = /^\/api\/media\/[A-Za-z0-9-]+$/;

/**
 * Fonts every Windows participant has (decision 54), as the editor lists them. A system font outside the set is a
 * warning: a participant without it sees the fallback.
 */
export const WINDOWS_FONT_NAMES: readonly string[] = [
  "Arial", "Arial Black", "Calibri", "Cambria", "Candara", "Comic Sans MS", "Consolas", "Constantia", "Corbel",
  "Courier New", "Georgia", "Impact", "Lucida Console", "Lucida Sans Unicode", "Microsoft Sans Serif",
  "Palatino Linotype", "Segoe UI", "Segoe UI Semibold", "Segoe UI Light", "Tahoma", "Times New Roman",
  "Trebuchet MS", "Verdana",
];

/** {@link WINDOWS_FONT_NAMES} in lower case, for the check. */
const WINDOWS_FONTS = new Set(WINDOWS_FONT_NAMES.map((f) => f.toLowerCase()));

/** A zone narrower than this is hard to hit at the lower scale limit of 60 %. */
const MIN_ZONE_SIDE = 12;

/** Conditions over the committed value: `onCommit` and field milestones only. */
const INPUT_ATOMS = new Set(["valid", "matches", "blank"]);
/** Conditions a goal check may use: field values, operations and, since stage К1, the mode of a console. */
const GOAL_ATOMS = new Set(["filled", "empty", "check", "is", "operation", "mode"]);
/** Conditions over the parsed console line: console commands and milestones on them only. */
const LINE_ATOMS = new Set(["flag", "arg", "line"]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Check a scenario.
 *
 * @param input The parsed `scenario.json` — any value; the shape is checked here too.
 * @param options The mode and, for an archive, its images and fonts.
 * @returns Errors and warnings in Russian, in the order they were found.
 */
export function validateScenario(input: unknown, options: ValidateOptions): ValidationResult {
  if (!isObj(input)) return fileErrors(["scenario.json — не объект JSON"]);
  if (input.format !== SCENARIO_FORMAT || input.version !== CONTRACT_VERSION) return fileErrors([OLD_FORMAT_REASON]);

  // ── Layer 2: the shape ──
  const errors = checkShape(input, options.mode);
  if (errors.length) return fileErrors(errors);

  // ── Layer 3: the model ──
  const check = new ModelCheck(input as unknown as Scenario, options);
  check.run();
  return { errors: check.errors, warnings: check.warnings, issues: check.issues };
}

/** Errors of the file as a whole: its form, version and shape. */
function fileErrors(errors: string[]): ValidationResult {
  return { errors, warnings: [], issues: errors.map((message) => ({ level: "error", message, where: SCENARIO })) };
}

// ── Layer 2 ──────────────────────────────────────────────────────────────────

function checkShape(input: Obj, mode: ValidateOptions["mode"]): string[] {
  // A stored scenario keeps library addresses where the file has paths: the schema sees a path.
  const doc: Obj = { ...input };
  const errors: string[] = [];
  if (mode === "stored") {
    for (const key of ["media", "fonts"] as const) {
      if (!Array.isArray(input[key])) continue;
      doc[key] = (input[key] as unknown[]).map((item, i) => {
        if (!isObj(item)) return item;
        if (typeof item.file !== "string" || !STORED_FILE.test(item.file)) {
          errors.push(`${key} › ${typeof item.id === "string" ? item.id : `[${i + 1}]`}: адрес ${String(item.file)} не из медиатеки`);
          return item;
        }
        return { ...item, file: key === "media" ? "media/x.png" : "fonts/x.woff2" };
      });
    }
  }
  errors.push(...checkSchema(doc, schema as unknown as SchemaDoc, {
    optionalItems: OPTIONAL_ITEMS,
    rules: {
      "field/allOf/0": "варианты (options) бывают только и обязательно у поля вида «Выбор»",
      "field/allOf/1": "fill и mask бывают только у текстового поля",
      "field/allOf/2": "«Неверный ввод — сбой» без верного значения недоступен",
      "field/allOf/3": "текст в пустом поле (placeholder) не бывает у флажка",
      "zone/allOf/0": "у многоугольника задаются только вершины points, у прямоугольника и эллипса — x, y, w, h",
      "zone/allOf/1": "скругление бывает только у прямоугольника",
      "zone/allOf/2": "у зоны с копируемым текстом не бывает реакций",
      "zone/allOf/3": "у зоны либо in (зона в прокрутке), либо element — не оба",
      "element/allOf/0": "у прокручиваемого элемента (scroll) — плитки tiles и рамка w, h вместо media; у обычного — media, без tiles и start",
      "milestone/allOf/0": "«не» и группы «и» внутри «или» бывают только в условии вехи команды консоли; у прочих вех — одно условие или «и» / «или» одного уровня",
    },
    patterns: {
      id: "недопустимый идентификатор: латиница, цифры, дефис и подчёркивание, до 64 знаков",
      target: "ожидается <элемент>, zone:<зона> или field:<поле>",
      media: "путь изображения — media/<папки>/<имя>.png, .jpg, .jpeg или .webp",
      font: "путь шрифта — fonts/<имя>.woff2, .woff, .ttf или .otf",
      meta: "язык — код вида ru или en-US",
      textStyle: "цвет задаётся как #RRGGBB",
      frameState: "цвет рамки и фона задаётся как #RRGGBB или transparent",
      look: "цвет задаётся как #RRGGBB",
    },
  }));
  return errors;
}

// ── Layer 3 ──────────────────────────────────────────────────────────────────

/**
 * Where a condition stands: it decides which conditions are allowed. `ask` — a branch of a console prompt: its
 * `matches` and `blank` read the answer.
 */
type CondPlace = "reaction" | "commit" | "goal" | "milestone" | "milestone-field" | "trap" | "ask";

/** A console reaction: the console and the ids of the arguments and flags of its command (`null` — no line). */
interface ConsoleScope {
  def: ConsoleDef;
  ids: Set<string> | null;
  flags: Set<string> | null;
}

/** What a scene's reactions may refer to. */
interface SceneScope {
  scene: Scene;
  elements: Set<string>;
  /** The scrolling elements of the scene (step 10): only zones lie inside them. */
  scrolling: Set<string>;
  zones: Set<string>;
  fields: Set<string>;
  consoles: Set<string>;
}

class ModelCheck {
  readonly errors: string[] = [];
  readonly warnings: string[] = [];
  readonly issues: ValidationIssue[] = [];
  /** The place problems found now are about; `within` sets it for a check. */
  private at: IssueWhere = SCENARIO;
  private readonly fields = new Map<string, FieldDef>();
  private readonly operations = new Set<string>();
  private readonly media = new Set<string>();
  private readonly menus = new Map<string, MenuDef>();
  private readonly consoles = new Map<string, ConsoleDef>();
  /** The console reaction being checked: `flag`, `arg`, `line` and `{{arg.…}}` read its command. */
  private cmd: ConsoleScope | null = null;
  /**
   * Step П4б (П4б-4): the rules of the end follow whether the scenario has a goal, not its stored
   * kind. With a goal a run is judged at its one final; without one it can only be observed, and
   * its finales are what tells one run from another.
   */
  private readonly hasGoal: boolean;

  constructor(private readonly s: Scenario, private readonly options: ValidateOptions) {
    this.hasGoal = scenarioHasGoal(s);
  }

  run(): void {
    this.checkUniqueIds();
    this.checkLibrary();
    this.checkFonts();
    this.checkFields();
    this.checkMenus();
    this.checkConsoles();
    this.checkPresets();
    this.checkGoal();
    for (const v of this.s.variants) this.checkVariant(v);
    this.checkConsoleDevices();
    this.checkAttributes();
    // Walking the routes needs a sound model: on a broken one it would only repeat the errors.
    if (!this.errors.length) for (const v of this.s.variants) this.checkRouteWalks(v);
  }

  /**
   * Every route reaches the finale through its milestones with every goal check passed (decision
   * 86; v2-design.md, subsection 2.6): a route at best `partial` is not a route. Past the state
   * limit `C(r)` is unknown — a warning, and the route takes no part in the optimum (subsection 2.2).
   */
  private checkRouteWalks(v: Variant): void {
    if (!(v.routes ?? []).length) return;
    const play = playable(this.s, v.id);
    for (const r of play.routes) {
      const where: IssueWhere = { kind: "route", device: v.id, route: r.id };
      const walk = routeCost(play, r);
      if (walk.status === "none") {
        this.err(this.hasGoal
          ? `Маршрут «${r.title}» не доходит до финала так, чтобы прошли все проверки цели — проверьте вехи, стрелки, ловушки и условия`
          : `Маршрут «${r.title}» не доходит до целевого финала — проверьте вехи, стрелки, ловушки и условия`, where);
      } else if (walk.status === "limit") {
        this.warn(`Маршрут «${r.title}»: слишком много состояний (больше ${MAX_STATES.toLocaleString("ru-RU")}) — стоимость маршрута не посчитана, в выборе оптимума он не участвует`, where);
      }
    }
  }

  private err(text: string, where: IssueWhere = this.at): void {
    this.errors.push(text);
    this.issues.push({ level: "error", message: text, where });
  }

  private warn(text: string, where: IssueWhere = this.at): void {
    this.warnings.push(text);
    this.issues.push({ level: "warning", message: text, where });
  }

  /** Run a check with problems placed at `where` unless they name another place. */
  private within(where: IssueWhere, check: () => void): void {
    const before = this.at;
    this.at = where;
    try {
      check();
    } finally {
      this.at = before;
    }
  }

  /** Ids unique within the scenario (exchange-format.md, section 2). */
  private checkUniqueIds(): void {
    const s = this.s;
    type Placed = [id: string, where: IssueWhere];
    const inScenes = (pick: (v: Variant, sc: Scene) => Placed[]): Placed[] =>
      s.variants.flatMap((v) => v.scenes.flatMap((sc) => pick(v, sc)));
    const groups: [string, Placed[]][] = [
      ["Изображение", s.media.map((m) => [m.id, { kind: "media", media: m.id }])],
      ["Папка галереи", (s.mediaFolders ?? []).map((f) => [f.id, { kind: "mediaFolder", folder: f.id }])],
      ["Шрифт", (s.fonts ?? []).map((f) => [f.id, { kind: "font", font: f.id }])],
      ["Поле", (s.fields ?? []).map((f) => [f.id, { kind: "field", field: f.id }])],
      ["Операция", (s.operations ?? []).map((o) => [o.id, { kind: "operation", operation: o.id }])],
      ["Этап", (s.stages ?? []).map((st) => [st.id, { kind: "stage", stage: st.id }])],
      ["Устройство", s.variants.map((v) => [v.id, { kind: "device", device: v.id }])],
      ["Сцена", inScenes((v, sc) => [[sc.id, { kind: "scene", device: v.id, scene: sc.id }]])],
      ["Зона", inScenes((v, sc) => (sc.zones ?? []).map((z) => [z.id, { kind: "zone", device: v.id, scene: sc.id, zone: z.id }]))],
      ["Сочетание клавиш", inScenes((v, sc) => (sc.keys ?? []).map((k) => [k.id, { kind: "key", device: v.id, scene: sc.id, key: k.id }]))],
      ["Меню", (s.menus ?? []).map((m) => [m.id, { kind: "menu", menu: m.id }])],
      ["Консоль", (s.consoles ?? []).map((c) => [c.id, { kind: "console", console: c.id }])],
      ["Маршрут", s.variants.flatMap((v) => (v.routes ?? []).map((r): Placed => [r.id, { kind: "route", device: v.id, route: r.id }]))],
    ];
    for (const [what, placed] of groups) {
      for (const id of repeated(placed.map(([x]) => x))) {
        this.err(`${what} ${id}: идентификатор повторяется`, placed.filter(([x]) => x === id)[1][1]);
      }
    }
    for (const title of repeated((s.operations ?? []).map((o) => o.title.trim()))) {
      const second = (s.operations ?? []).filter((o) => o.title.trim() === title)[1];
      this.err(`Операция «${title}»: название повторяется`, { kind: "operation", operation: second.id });
    }
    for (const op of s.operations ?? []) this.operations.add(op.id);
    for (const m of s.media) this.media.add(m.id);
  }

  /** The image library and the gallery folders. */
  private checkLibrary(): void {
    const folders = new Map((this.s.mediaFolders ?? []).map((f) => [f.id, f]));
    for (const f of folders.values()) {
      if (f.parent === undefined) continue;
      const where: IssueWhere = { kind: "mediaFolder", folder: f.id };
      if (!folders.has(f.parent)) { this.err(`Папка галереи «${f.title}»: родительской папки ${f.parent} нет`, where); continue; }
      const seen = new Set<string>([f.id]);
      let up = folders.get(f.parent);
      while (up) {
        if (seen.has(up.id)) { this.err(`Папка галереи «${f.title}»: папки вложены по кругу`, where); break; }
        seen.add(up.id);
        up = up.parent ? folders.get(up.parent) : undefined;
      }
    }
    for (const path of repeated(this.s.media.map((m) => m.file))) {
      const second = this.s.media.filter((m) => m.file === path)[1];
      if (this.options.mode === "archive") this.err(`Файл ${path}: на него ссылаются два изображения библиотеки`, { kind: "media", media: second.id });
    }
    for (const m of this.s.media) this.within({ kind: "media", media: m.id }, () => {
      const what = `Изображение «${m.title}»`;
      if (m.folder !== undefined && !folders.has(m.folder)) this.err(`${what}: папки ${m.folder} нет`);
      if (this.options.mode === "stored") return;
      const found = this.options.files?.get(m.file);
      if (!found) { this.err(`${what}: файла ${m.file} нет в архиве`); return; }
      if (!found.format) { this.err(`${what}: ${m.file} — не PNG, JPEG или WebP`); return; }
      if (found.byteSize > MAX_IMAGE_BYTES) {
        this.err(`${what}: ${m.file} — ${megabytes(found.byteSize)}, тяжелее ${megabytes(MAX_IMAGE_BYTES)}`);
      }
      if ((found.width ?? 0) > MAX_IMAGE_SIDE || (found.height ?? 0) > MAX_IMAGE_SIDE) {
        this.err(`${what}: ${m.file} — ${found.width} × ${found.height}, сторона больше ${MAX_IMAGE_SIDE} px`);
      }
      if (found.width && found.height && (found.width !== m.w || found.height !== m.h)) {
        this.warn(`${what}: в файле ${found.width} × ${found.height}, в сценарии ${m.w} × ${m.h}`);
      }
    });
    if (this.options.mode === "archive") {
      const used = new Set(this.s.media.map((m) => m.file));
      for (const path of this.options.files?.keys() ?? []) {
        if (!used.has(path)) this.warn(`Файл ${path} в архиве, но в сценарии не используется`);
      }
    }
  }

  /** Embedded fonts: files, limits, use; system fonts outside the Windows set. */
  private checkFonts(): void {
    const fonts = this.s.fonts ?? [];
    const families = new Set(fonts.map((f) => f.family.toLowerCase()));
    if (this.options.mode === "archive") {
      let total = 0;
      for (const f of fonts) {
        const what = `Шрифт ${f.id}`;
        const where: IssueWhere = { kind: "font", font: f.id };
        const found = this.options.fonts?.get(f.file);
        if (!found) { this.err(`${what}: файла ${f.file} нет в архиве`, where); continue; }
        if (!found.format) { this.err(`${what}: ${f.file} — не WOFF2, WOFF, TTF или OTF`, where); continue; }
        if (found.byteSize > MAX_FONT_BYTES) this.err(`${what}: ${f.file} — ${megabytes(found.byteSize)}, тяжелее ${megabytes(MAX_FONT_BYTES)}`, where);
        total += found.byteSize;
      }
      if (total > MAX_FONTS_BYTES) this.err(`Шрифты сценария вместе — ${megabytes(total)}, больше ${megabytes(MAX_FONTS_BYTES)}`);
    }
    // One face of a family is one file (decision Э4-23): a second «Golos Text, 700, normal» is a repeat.
    const faces = new Map<string, string>();
    for (const f of fonts) {
      const face = `${f.family.toLowerCase()}|${f.weight ?? 400}|${f.style ?? "normal"}`;
      const first = faces.get(face);
      if (first) this.err(`Шрифт ${f.id}: начертание «${f.family}» ${f.weight === 700 ? "полужирное" : "обычное"}${f.style === "italic" ? " курсивное" : ""} уже есть у шрифта ${first}`, { kind: "font", font: f.id });
      else faces.set(face, f.id);
    }
    const used = new Set<string>();
    const named: { font: string; label: string; where: IssueWhere }[] = [];
    const take = (style: { font?: string; fallbackFont?: string } | undefined, label: string, where: IssueWhere) => {
      for (const font of [style?.font, style?.fallbackFont]) {
        if (!font) continue;
        used.add(font.toLowerCase());
        named.push({ font, label, where });
      }
    };
    take(this.s.look?.text, "Вид системы", { kind: "look" });
    for (const v of this.s.variants) {
      for (const sc of v.scenes) {
        for (const p of sc.fields ?? []) {
          take(p.style, `${sceneLabel(sc)}: место поля ${p.field}`, { kind: "fieldPlace", device: v.id, scene: sc.id, field: p.field });
        }
      }
    }
    for (const { font, label, where } of named) {
      const key = font.toLowerCase();
      if (!families.has(key) && !WINDOWS_FONTS.has(key)) {
        this.warn(`${label}: шрифта «${font}» нет в базовом наборе Windows — у кого его нет, текст будет запасным шрифтом`, where);
      }
    }
    for (const f of fonts) {
      if (!used.has(f.family.toLowerCase())) {
        this.warn(`Шрифт ${f.id} («${f.family}») нигде не используется — файл увеличивает пакет зря`, { kind: "font", font: f.id });
      }
    }
  }

  /** Field descriptions: values by kind. */
  private checkFields(): void {
    for (const f of this.s.fields ?? []) this.within({ kind: "field", field: f.id }, () => {
      this.fields.set(f.id, f);
      const what = `Поле «${f.title || f.id}»`;
      if (f.kind === "choice") {
        for (const value of repeated((f.options ?? []).map((o) => o.value))) this.err(`${what}: значение варианта ${value} повторяется`);
      }
      if (f.initial !== undefined) {
        const problem = valueProblem(f, f.initial);
        if (problem) this.err(`${what}: начальное значение — ${problem}`);
      }
      if (f.correct !== undefined) {
        const ok = f.kind === "text" ? isObj(f.correct) : f.kind === "check" ? typeof f.correct === "boolean"
          : typeof f.correct === "string" && (f.options ?? []).some((o) => o.value === f.correct);
        if (!ok) {
          this.err(`${what}: верное значение — ${f.kind === "text" ? "правила ответа" : f.kind === "check" ? "true или false" : "значение одного из вариантов"}`);
        }
      }
    });
  }

  /** Goal checks: only field values and operations. */
  private checkGoal(): void {
    if (!this.s.goal) return;
    // A goal without checks is no goal (П4б-4): the scenario can only be observed, not an error.
    const keys = new Set<string>();
    this.s.goal.checks.forEach((c, i) => this.within({ kind: "goalCheck", index: i }, () => {
      const what = `Проверка цели «${c.title || `№${i + 1}`}»`;
      // The key a test overrides the check by (П4б-9): two checks under one key would share it.
      const key = goalCheckId(c, i);
      if (keys.has(key)) this.err(`${what}: ключ ${key} уже есть у другой проверки`);
      keys.add(key);
      this.checkWhen(c.when, "goal", what, null);
    }));
  }

  /** A goal or milestone condition: one atom or one level of `all` / `any`. */
  private checkWhen(when: unknown, place: CondPlace, what: string, scope: SceneScope | null, ownField?: string): void {
    if (isEmptyAll(when)) {
      this.err(`${what}: не осталось условий — задайте условие или ${place === "goal" ? "удалите проверку" : "уберите условие вехи"}`);
      return;
    }
    const w = when as Obj;
    const atoms = (Array.isArray(w.all) ? w.all : Array.isArray(w.any) ? w.any : [w]) as ConditionAtom[];
    for (const atom of atoms) this.checkAtom(atom, place, what, scope, ownField);
  }

  /** A reaction, trap or console milestone condition: rows with «не», «и» groups inside «или». */
  private checkReactionWhen(when: unknown, place: CondPlace, what: string, scope: SceneScope | null, ownField?: string): void {
    if (isEmptyAll(when)) {
      this.err(`${what}: ${place === "trap" ? "у ловушки не осталось условий — задайте условие или уберите условие ловушки"
        : place === "milestone" ? "не осталось условий — задайте условие или уберите условие вехи"
          : "у ветки не осталось условий — задайте условие или уберите ветку"}`);
      return;
    }
    const w = when as Obj;
    const rows: unknown[] = Array.isArray(w.any)
      ? w.any.flatMap((r) => (isObj(r) && Array.isArray(r.all) ? r.all : [r]))
      : Array.isArray(w.all) ? w.all : [w];
    for (const row of rows) {
      const atom = isObj(row) && isObj(row.not) ? row.not : row;
      this.checkAtom(atom as ConditionAtom, place, what, scope, ownField);
    }
  }

  private checkAtom(atom: ConditionAtom, place: CondPlace, what: string, scope: SceneScope | null, ownField?: string): void {
    const a = atom as Obj;
    // `done` qualifies `operation`, `field` qualifies `check` / `is`: neither names the kind. Key order is not
    // reliable — the draft comes back from a jsonb column with its keys sorted, `done` ahead of `operation`;
    // `check` qualifies `arg` too, `console` qualifies `mode`.
    const kind = "arg" in a ? "arg" : "flag" in a ? "flag" : "line" in a ? "line" : "mode" in a && "console" in a ? "mode"
      : Object.keys(a).find((k) => k !== "field" && k !== "done") ?? "field";
    if (LINE_ATOMS.has(kind)) {
      const cmd = this.cmd;
      if (!cmd?.ids) {
        this.err(`${what}: условие флага, аргумента или строки бывает только в командах консоли и у вехи на команде консоли`);
        return;
      }
      if (kind === "flag" && !cmd.flags?.has(String(a.flag))) this.err(`${what}: у команды нет флага ${String(a.flag)}`);
      if (kind === "arg" && !cmd.ids.has(String(a.arg))) this.err(`${what}: у команды нет аргумента или флага ${String(a.arg)}`);
      if (kind === "line" && regexProblem(String(a.line))) this.err(`${what}: выражение строки — ${regexProblem(String(a.line))}`);
      return;
    }
    if (kind === "mode") {
      const def = this.consoles.get(String(a.console));
      if (!def) this.err(`${what}: консоли ${String(a.console)} нет`);
      else if (!def.modes.some((m) => m.id === a.mode)) this.err(`${what}: у консоли «${consoleName(def)}» нет режима ${String(a.mode)}`);
      return;
    }
    if (place === "goal" && !GOAL_ATOMS.has(kind)) {
      this.err(`${what}: в проверке цели — только условия по значению поля и операции`);
      return;
    }
    if (INPUT_ATOMS.has(kind)) {
      const allowed = place === "commit" || (place === "ask" && kind !== "valid") || (place === "milestone-field" && kind !== "blank");
      if (!allowed) {
        this.err(`${what}: условие ${kind === "valid" ? "«Значение верное»" : kind === "matches" ? "«Совпадает с правилом»" : "«Поле пустое»"} бывает только ${kind === "blank" ? "в реакциях на ввод" : "в реакциях на ввод и у вехи поля"}`);
        return;
      }
      if (kind === "valid" && ownField) {
        const f = this.fields.get(ownField);
        if (f && f.correct === undefined) this.err(`${what}: у поля «${f.title || f.id}» не задано верное значение`);
      }
      return;
    }
    for (const id of [...arrOf(a.filled), ...arrOf(a.empty)]) {
      if (!this.fields.has(id)) this.err(`${what}: поля ${id} нет`);
    }
    if (typeof a.field === "string") {
      const f = this.fields.get(a.field);
      if (!f) this.err(`${what}: поля ${a.field} нет`);
      else if ("check" in a && f.kind !== "text") this.err(`${what}: правила ответа бывают только у текстового поля «${f.title || f.id}»`);
      else if ("is" in a) {
        if (f.kind === "text") this.err(`${what}: у текстового поля «${f.title || f.id}» значение проверяется правилами ответа`);
        else {
          const problem = valueProblem(f, a.is as string | boolean);
          if (problem) this.err(`${what}: поле «${f.title || f.id}» — ${problem}`);
        }
      }
    }
    if (typeof a.operation === "string" && !this.operations.has(a.operation)) this.err(`${what}: операции ${a.operation} нет`);
    for (const k of ["visible", "hidden"] as const) {
      if (typeof a[k] !== "string") continue;
      // A console reaction runs on any scene where the console stands: its objects are checked there.
      if (!scope && this.cmd) continue;
      if (!scope) this.err(`${what}: условие видимости здесь не бывает`);
      else if (!targetExists(a[k] as string, scope)) this.err(`${what}: на сцене нет объекта ${String(a[k])}`);
    }
  }

  // ── A device ──

  private checkVariant(v: Variant): void {
    this.within({ kind: "device", device: v.id }, () => this.checkDevice(v));
  }

  private checkDevice(v: Variant): void {
    const size: Size = { w: Math.round(v.screen.w * (v.dpr ?? 1)), h: Math.round(v.screen.h * (v.dpr ?? 1)) };
    const scenes = new Map(v.scenes.map((sc) => [sc.id, sc]));
    const placeOf = (sc: Scene): IssueWhere => ({ kind: "scene", device: v.id, scene: sc.id });
    // A new scenario has no scenes yet (card 2.1): its start names the first scene to come.
    if (!v.scenes.length) this.err(`Устройство «${v.title}»: нет сцен`);
    else if (!scenes.has(v.start)) this.err(`Устройство «${v.title}»: стартовой сцены ${v.start} нет`);
    if (v.scale && v.scale.min != null && v.scale.max != null && v.scale.min > v.scale.max) {
      this.err(`Устройство «${v.title}»: нижний предел масштаба больше верхнего`);
    }
    const stages = this.s.stages ?? [];
    if (stages.length) {
      for (const sc of v.scenes) {
        if (sc.stage === undefined) this.err(`${sceneLabel(sc)}: не задан этап`, placeOf(sc));
        else if (!stages.some((st) => st.id === sc.stage)) this.err(`${sceneLabel(sc)}: этапа ${sc.stage} нет`, placeOf(sc));
      }
      for (const st of stages) {
        if (!v.scenes.some((sc) => sc.stage === st.id)) {
          this.err(`Этап «${st.title}»: на устройстве «${v.title}» в нём нет ни одной сцены`, { kind: "stage", stage: st.id });
        }
      }
    } else {
      for (const sc of v.scenes) if (sc.stage !== undefined) this.err(`${sceneLabel(sc)}: этапа ${sc.stage} нет`, placeOf(sc));
    }

    const graph = new SceneGraph();
    for (const sc of v.scenes) this.within(placeOf(sc), () => this.checkScene(v, sc, size, scenes, graph));
    this.checkEnds(v, scenes, graph);
    this.checkOperationsMarked(v);
    this.checkRoutes(v, scenes, graph);
  }

  private checkScene(v: Variant, sc: Scene, size: Size, scenes: Map<string, Scene>, graph: SceneGraph): void {
    const on = `на сцене ${sceneName(sc)}`;
    const at = { device: v.id, scene: sc.id };
    const elements = new Map((sc.elements ?? []).map((e) => [e.id, e]));
    for (const id of repeated((sc.elements ?? []).map((e) => e.id))) this.err(`На сцене ${sceneName(sc)} элемент «${id}» повторяется`);
    const panoramas = new Map<string, { el: ScrollingElement; pano: Panorama }>();
    for (const e of sc.elements ?? []) {
      const place: IssueWhere = { kind: "element", ...at, element: e.id };
      if (isScrolling(e)) {
        const pano = this.checkScrollElement(e, size, sc, place);
        if (pano) panoramas.set(e.id, { el: e, pano });
        continue;
      }
      if (e.media === undefined) continue;
      if (!this.media.has(e.media)) { this.err(`${objectName("Элемент", e.id, sc)}: изображения «${e.media}» нет в библиотеке`, place); continue; }
      const m = this.s.media.find((x) => x.id === e.media)!;
      // A screenshot of another screen size — left by a new preset (decision Э4-19) or by scenes copied from another
      // device (decision 114, card 9.6) — is a warning to replace it, smaller or larger. One fitted on purpose has its
      // own size and is the author's choice; a screenshot moved off the corner is an element like any other.
      const shot = e.id === SCREENSHOT_ELEMENT_ID && e.w === undefined && e.h === undefined && e.x === 0 && e.y === 0;
      if (shot && (m.w !== size.w || m.h !== size.h)) {
        this.warn(`Скриншот ${on}: ${m.w} × ${m.h} не совпадает с экраном ${size.w} × ${size.h} — замените скриншот`, place);
      } else if (outside({ x: e.x, y: e.y, w: e.w ?? m.w, h: e.h ?? m.h }, size)) this.err(`${objectName("Элемент", e.id, sc)} выходит за пределы сцены`, place);
    }

    const scope: SceneScope = {
      scene: sc,
      elements: new Set(elements.keys()),
      scrolling: new Set([...elements.values()].filter(isScrolling).map((e) => e.id)),
      zones: new Set((sc.zones ?? []).map((z) => z.id)),
      fields: new Set((sc.fields ?? []).map((p) => p.field)),
      consoles: new Set((sc.consoles ?? []).map((p) => p.console)),
    };

    for (const z of sc.zones ?? []) this.within({ kind: "zone", ...at, zone: z.id }, () => {
      const what = zoneName(z, sc);
      if (z.in !== undefined) this.checkZoneIn(z, z.in, what, elements, panoramas);
      else {
        this.checkZoneShape(z, size, what);
        this.checkZoneOverScroll(z, what, sc.elements ?? [], panoramas);
      }
      if (z.element !== undefined && !elements.has(z.element)) this.err(`${what}: элемента «${z.element}» на этой сцене нет`);
      if (z.action === "drag") {
        if (z.drop === undefined) this.err(`${what}: перетаскивание без места, куда отпустить (drop)`);
        else if (!scope.zones.has(z.drop) || z.drop === z.id) this.err(`${what}: зоны «${z.drop}», куда отпустить, на этой сцене нет`);
      } else if (z.drop !== undefined) this.err(`${what}: drop бывает только у перетаскивания`);
      if (z.hoverMs !== undefined && z.action !== "hover") this.err(`${what}: задержка наведения бывает только у наведения`);
      this.checkReactions(z, "action", what, scope, scenes, graph);
    });
    for (const id of repeated((sc.keys ?? []).map((k) => normKeys(k.keys)))) this.err(`На сцене ${sceneName(sc)} сочетание «${id}» объявлено дважды`);
    for (const k of sc.keys ?? []) this.within({ kind: "key", ...at, key: k.id }, () => {
      const what = `Сочетание «${k.keys}» ${on}`;
      if (!KEYS.test(k.keys)) this.err(`${what}: запись не по шаблону (Ctrl+S, Shift+F10, Escape)`);
      this.checkReactions(k, "action", what, scope, scenes, graph);
    });

    for (const field of repeated((sc.fields ?? []).map((p) => p.field))) this.err(`На сцене ${sceneName(sc)} поле «${this.fieldTitle(field)}» стоит дважды`);
    for (const p of sc.fields ?? []) {
      this.within({ kind: "fieldPlace", ...at, field: p.field }, () => this.checkFieldPlace(p, size, scope, elements, scenes, graph));
    }

    if (sc.onEnter) this.checkReactions(sc.onEnter, "enter", `Вход на сцену ${sceneName(sc)}`, scope, scenes, graph);
    for (const z of sc.zones ?? []) {
      if (z.focusMedia !== undefined && !this.media.has(z.focusMedia)) {
        this.err(`${zoneName(z, sc)}: изображения в фокусе «${z.focusMedia}» нет в библиотеке`, { kind: "zone", ...at, zone: z.id });
      }
    }
    this.checkFocus(sc);
    this.checkMenuPlaces(v, sc, size, scope, scenes, graph);
    this.checkConsolePlaces(v, sc, size, scope, scenes, graph);
  }

  /**
   * A scrolling element (step 10): its tiles in the library, of one cross size equal to the frame's,
   * the frame on the scene, the start within the panorama, and a panorama longer than the frame.
   *
   * @param e - The element.
   * @param size - The size of the scene.
   * @param sc - The scene, named in the messages (card 18.11).
   * @param place - The place of the problems: the element.
   * @returns The panorama, or `null` when a tile is missing (the zones inside are then not checked).
   */
  private checkScrollElement(e: ScrollingElement, size: Size, sc: Scene, place: IssueWhere): Panorama | null {
    const what = objectName("Элемент", e.id, sc);
    const missing = e.tiles.filter((t) => !this.media.has(t));
    for (const t of new Set(missing)) this.err(`${what}: плитки «${t}» нет в библиотеке`, place);
    if (outside({ x: e.x, y: e.y, w: e.w, h: e.h }, size)) this.err(`${what} выходит за пределы сцены`, place);
    if (missing.length) return null;
    const pano = panoramaOf(e, new Map(this.s.media.map((m) => [m.id, m])))!;
    const across = e.scroll === "y" ? "ширин" : "высот";
    const cross = (t: { media: { w: number; h: number } }) => (e.scroll === "y" ? t.media.w : t.media.h);
    const first = cross(pano.tiles[0]);
    pano.tiles.forEach((t, i) => {
      if (i > 0 && cross(t) !== first) {
        this.err(`${what}: плитка ${i + 1} ${across}ой ${cross(t)} px — у всех плиток панорамы одна ${across}а, ${first} px`, place);
      }
    });
    const frameCross = e.scroll === "y" ? e.w : e.h;
    if (frameCross !== first) this.err(`${what}: рамка ${across}ой ${frameCross} px, панорама — ${first} px: поперёк прокрутки они совпадают`, place);
    const max = maxScroll(e, pano);
    if (e.start !== undefined && e.start > max) {
      this.err(`${what}: положение при первом показе ${e.start} px за концом панорамы — не дальше ${max} px`, place);
    }
    if (panoramaLength(pano) <= frameLength(e)) this.warn(`${what}: изображение не длиннее рамки — прокручивать нечего`, place);
    return pano;
  }

  /**
   * A zone inside a scrolling element: the element exists and scrolls, the shape lies within its panorama.
   *
   * @param z - The zone.
   * @param owner - The element it lies in.
   * @param what - The zone in the messages (card 18.11): «Зона «title» на сцене «…»».
   * @param elements - The elements of the scene.
   * @param panoramas - The panoramas of its scrolling elements.
   */
  private checkZoneIn(
    z: Zone, owner: string, what: string, elements: Map<string, SceneElement>,
    panoramas: Map<string, { el: ScrollingElement; pano: Panorama }>,
  ): void {
    const el = elements.get(owner);
    if (!el) { this.err(`${what}: элемента «${owner}» на этой сцене нет`); return; }
    if (!isScrolling(el)) { this.err(`${what}: элемент «${owner}» не прокручивается — in бывает только у зоны в прокручиваемом элементе`); return; }
    const pano = panoramas.get(owner)?.pano;
    // A missing tile is reported on the element: the panorama's size is then unknown.
    this.checkZoneShape(z, pano ?? null, what, (b) => {
      const end = pano!.axis === "y" ? b.y + b.h : b.x + b.w;
      return `${what} выходит за край панорамы «${owner}»: панорама ${pano!.w} × ${pano!.h}, зона до ${pano!.axis} ${end}`;
    });
  }

  /**
   * A still zone over a scrolling list (card 18.11): a zone without `in` whose centre lies in the frame of a scrolling
   * element stays where it is while the rows under it move, and fires on whatever row comes under it. A zone of an
   * element drawn after the list — a dialog, a popup over it — belongs to that element and says nothing; so does a zone
   * that only touches the frame with its edge, and so does an element with nothing to scroll — its panorama is not
   * longer than the frame, which is reported on the element. A warning, not an error: a still button over a list
   * happens on purpose.
   */
  private checkZoneOverScroll(
    z: Zone, what: string, elements: readonly SceneElement[], panoramas: Map<string, { el: ScrollingElement; pano: Panorama }>,
  ): void {
    const b = boundsOf(z);
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const owner = z.element !== undefined ? elements.findIndex((e) => e.id === z.element) : -1;
    elements.forEach((e, i) => {
      if (!isScrolling(e) || owner > i) return;
      // A missing tile leaves the length unknown: the zone is still reported.
      const pano = panoramas.get(e.id)?.pano;
      if (pano && panoramaLength(pano) <= frameLength(e)) return;
      if (cx < e.x || cx >= e.x + e.w || cy < e.y || cy >= e.y + e.h) return;
      this.warn(
        `${what} лежит на прокручиваемом элементе «${e.id}», но не внутри него: список под ней прокрутится, а зона останется на месте. `
        + "Положите её в прокрутку: «Принадлежит элементу» в свойствах зоны",
      );
    });
  }

  /**
   * The shape of a zone: a sound polygon or corner radius, within its area — the scene, or the
   * panorama of the scrolling element it lies in — and not too thin to hit.
   */
  private checkZoneShape(z: Zone, area: Size | null, what: string, outsideText?: (b: { x: number; y: number; w: number; h: number }) => string): void {
    if (z.shape === "polygon") {
      const problem = polygonProblem(z.points);
      if (problem) { this.err(`${what}: многоугольник — ${problem}`); return; }
    } else if (z.shape !== "ellipse" && z.radius !== undefined && z.radius > Math.min(z.w, z.h) / 2) {
      this.err(`${what}: радиус скругления больше половины меньшей стороны`);
    }
    const b = boundsOf(z);
    if (area && outside(b, area)) this.err(outsideText ? outsideText(b) : `${what} выходит за пределы сцены`);
    if (Math.min(b.w, b.h) < MIN_ZONE_SIDE) {
      this.warn(`${what}: уже ${MIN_ZONE_SIDE} px — при масштабе 60 % в неё трудно попасть`);
    }
  }

  private checkFieldPlace(
    p: FieldPlacement, size: Size, scope: SceneScope, elements: Map<string, SceneElement>,
    scenes: Map<string, Scene>, graph: SceneGraph,
  ): void {
    const f = this.fields.get(p.field);
    const what = objectName("Поле", f?.title || p.field, scope.scene);
    if (!f) { this.err(`${what}: такого поля нет в описаниях полей`); return; }
    if (p.element !== undefined && !elements.has(p.element)) this.err(`${what}: элемента «${p.element}» на этой сцене нет`);
    const owner = p.element !== undefined ? elements.get(p.element) : undefined;
    if (owner && isScrolling(owner)) {
      this.err(`${what} лежит в прокручиваемом элементе «${p.element}»: внутри прокрутки бывают только зоны`);
    }
    const box = p.x !== undefined && p.y !== undefined && p.w !== undefined && p.h !== undefined ? { x: p.x, y: p.y, w: p.w, h: p.h } : null;
    const frames: number[][] = [];
    if (f.kind === "text") {
      if (!box) this.err(`${what}: не задана рамка x, y, w, h`);
      if (p.editable !== false && f.fill === "effect") this.err(`${what}: поле заполняется реакцией и не может редактироваться участником`);
      if (p.view || p.options || p.list || p.mark || p.hit || p.marks) this.err(`${what}: у текстового поля бывают только рамка, вид и реакции на ввод`);
    } else if (f.kind === "check") {
      if (!p.mark || !p.hit) this.err(`${what}: у флажка задаются рамки отметки и нажатия (mark, hit)`);
      else frames.push(p.mark, p.hit);
      if (p.view || p.options || p.list) this.err(`${what}: у флажка не бывает вариантов и списка`);
    } else {
      const view = p.view ?? "options";
      const values = new Set((f.options ?? []).map((o) => o.value));
      if (view === "options") {
        if (!p.options?.length) this.err(`${what}: у выбора вида «Варианты» не заданы места вариантов`);
        for (const o of p.options ?? []) {
          if (!values.has(o.value)) this.err(`${what}: варианта «${o.value}» нет в описании поля`);
          frames.push(o.mark, o.hit);
        }
        if (p.list) this.err(`${what}: список бывает только у выбора вида «Список»`);
      } else {
        if (!box) this.err(`${what}: не задана рамка x, y, w, h`);
        // A list the participant cannot open only shows its value: it needs no image of the open list.
        if (!p.list) {
          if (p.editable !== false) this.err(`${what}: у выбора вида «Список» не задано изображение раскрытого списка`);
        } else {
          if (!this.media.has(p.list.media)) this.err(`${what}: изображения списка «${p.list.media}» нет в библиотеке`);
          for (const r of p.list.rows) {
            if (!values.has(r.value)) this.err(`${what}: строки списка «${r.value}» нет среди вариантов поля`);
            if (outside(r, size)) this.err(`${what}: строка списка «${r.value}» выходит за пределы сцены`);
          }
        }
        if (p.options) this.err(`${what}: места вариантов бывают только у выбора вида «Варианты»`);
      }
      if (p.mark || p.hit) this.err(`${what}: рамки mark и hit бывают только у флажка`);
    }
    if (p.view && f.kind !== "choice") this.err(`${what}: вид бывает только у поля «Выбор»`);
    // «Рамка и фон» of a place (decision 144): the band at the right edge the background leaves open must fit in the
    // place. `cover` means something to a list only and is ignored elsewhere: a place keeps it through a change of
    // view or kind, as it keeps its other look.
    if (p.frame?.trailing !== undefined && box && p.frame.trailing > box.w) this.err(`${what}: полоса «Кнопка справа» шире места поля`);
    for (const m of [p.marks?.checked, p.marks?.unchecked]) {
      if (m !== undefined && !this.media.has(m)) this.err(`${what}: изображения отметки «${m}» нет в библиотеке`);
    }
    if (box && outside(box, size)) this.err(`${what} выходит за пределы сцены`);
    for (const fr of frames) if (outside({ x: fr[0], y: fr[1], w: fr[2], h: fr[3] }, size)) this.err(`${what} выходит за пределы сцены`);
    if (p.onCommit) this.checkReactions(p.onCommit, "commit", `${what}: реакции на ввод`, scope, scenes, graph, p.field);
  }

  /**
   * Reactions of one event. `action` — a zone or key binding: `otherwise` is the system refusal;
   * `commit` and `enter` — plain reactions.
   */
  private checkReactions(
    r: Reactions, event: "action" | "commit" | "enter", what: string, scope: SceneScope,
    scenes: Map<string, Scene>, graph: SceneGraph, ownField?: string,
  ): void {
    this.within(eventPlace(this.at), () => this.checkEventReactions(r, event, what, scope, scenes, graph, ownField));
  }

  private checkEventReactions(
    r: Reactions, event: "action" | "commit" | "enter", what: string, scope: SceneScope,
    scenes: Map<string, Scene>, graph: SceneGraph, ownField?: string,
  ): void {
    const branches = r.branches ?? [];
    const open = branches.findIndex((b) => b.when === undefined);
    if (open >= 0 && open !== branches.length - 1) this.err(`${what}: ветка без условия должна быть последней`);
    if (open >= 0 && r.otherwise !== undefined) this.err(`${what}: при ветке без условия «иначе» не бывает`);
    const sceneId = scope.scene.id;
    branches.forEach((b, i) => {
      const at = branches.length > 1 ? `${what}, ветка ${i + 1}` : what;
      if (b.when !== undefined) this.checkReactionWhen(b.when, event === "commit" ? "commit" : "reaction", at, scope, ownField);
      this.checkEffects(b.effects, at, scope, scenes, graph, b.when !== undefined);
    });
    if (r.otherwise) this.checkEffects(r.otherwise, `${what}, иначе`, scope, scenes, graph, true);
    // Branches that never fire (owner, 2026-12-13): the link of the warning leads to the branch itself.
    for (const u of unreachableBranches(r)) {
      const place: IssueWhere = this.at.kind === "event" ? { ...this.at, branch: u.branch } : this.at;
      this.warn(u.reason === "never"
        ? `${what}: условие ветки ${u.branch + 1} не выполняется никогда`
        : `${what}: ветка ${u.branch + 1} не сработает никогда — ветка ${u.by + 1} выше шире`, place);
    }
  }

  private checkEffects(
    effects: Effect[], what: string, scope: SceneScope, scenes: Map<string, Scene>, graph: SceneGraph, conditional: boolean,
  ): void {
    const sceneId = scope.scene.id;
    let ended = false;
    for (const e of effects) {
      if (ended) { this.warn(`${what}: реакции после «Завершить прогон» или «Провал» не выполнятся`); break; }
      if ("goto" in e) {
        if (!scenes.has(e.goto)) this.err(`${what}: перехода на сцену «${e.goto}» нет — такой сцены нет на устройстве`);
        else graph.edge(sceneId, e.goto, conditional);
      } else if ("show" in e || "hide" in e || "toggle" in e) {
        const target = "show" in e ? e.show : "hide" in e ? e.hide : e.toggle;
        if (!targetExists(target, scope)) this.err(`${what}: на сцене нет объекта «${target}»`);
      } else if ("set" in e) {
        this.checkSet(e, what);
      } else if ("clear" in e) {
        this.checkClear(e.clear, what);
      } else if ("print" in e || "ask" in e || "mode" in e) {
        const def = this.effectConsole(e, what);
        if (def) this.checkConsoleEffect(e, def, what);
        // A prompt answered on this scene may lead elsewhere.
        if ("ask" in e) {
          for (const id of gotoTargets(e.ask)) {
            if (scenes.has(id)) graph.edge(sceneId, id, true);
            else this.err(`${what}: перехода на сцену «${id}» нет — такой сцены нет на устройстве`);
          }
        }
      } else if ("operation" in e) {
        if (!this.operations.has(e.operation)) this.err(`${what}: операции «${e.operation}» нет`);
      } else if ("finish" in e) {
        ended = true;
        // П4б-4: a named finale is allowed in any scenario; without a goal it is required — it is what tells runs apart.
        if (!this.hasGoal && !e.finish.finale?.trim()) this.err(`${what}: у финала сценария без цели нет названия`);
        graph.finish(sceneId);
      } else if ("fail" in e) {
        ended = true;
        // An error without a name cannot be told from another in the analytics (decision Э4-16): a warning only.
        if (!e.fail.error?.trim()) this.warn(`${what}: «Провал» без названия ошибки неразличим в аналитике`);
        graph.fail(sceneId);
      }
    }
  }

  /** The end of a run: one finale scene in a scenario with a goal, and no dead ends (decisions 86, 97). */
  private checkEnds(v: Variant, scenes: Map<string, Scene>, graph: SceneGraph): void {
    const device = `Устройство «${v.title}»`;
    const finishes = [...graph.finishScenes];
    if (finishes.length === 0) {
      if (this.hasGoal || this.s.settings?.finishButton === false) this.err(`${device}: нет реакции «Завершить прогон»`);
    } else if (this.hasGoal) {
      if (finishes.length > 1) {
        this.err(`${device}: реакции «Завершить прогон» стоят на разных сценах ${finishes.map((id) => sceneName(scenes.get(id)!)).join(", ")} — другая точка завершения — это другой сценарий`);
      }
      const onEnter = finishes.filter((id) => graph.finishOnEnter(scenes.get(id)!));
      if (onEnter.length && graph.finishCount > 1) {
        this.err(`${device}: «Завершить прогон» при входе на сцену, а других реакций завершения быть не должно`);
      }
    }
    if (!scenes.has(v.start)) return;
    // The map reads the same flow (card 10.37), so it marks exactly these scenes.
    const flow = sceneFlow(graph, v.scenes.map((sc) => sc.id), v.start);
    const placeOf = (sc: Scene): IssueWhere => ({ kind: "scene", device: v.id, scene: sc.id });
    for (const id of flow.unreachable) {
      const sc = scenes.get(id)!;
      this.warn(`${sceneLabel(sc)} недостижима от старта — в прогоне её не будет`, placeOf(sc));
    }
    for (const id of flow.deadEnds) {
      const sc = scenes.get(id)!;
      const text = `${sceneLabel(sc)}: тупик — отсюда не попасть ни на финал, ни в «Провал»`;
      if (graph.onlyConditional(id)) this.warn(`${text}, если не выполнятся условия`, placeOf(sc));
      else this.err(text, placeOf(sc));
    }
  }

  /** An operation the goal reads must be marked by some reaction on every device (decision 86). */
  private checkOperationsMarked(v: Variant): void {
    if (!this.s.goal) return;
    const marked = new Set<string>();
    const collect = (r: Reactions | undefined) => {
      for (const list of [...(r?.branches ?? []).map((b) => b.effects), r?.otherwise ?? []]) {
        for (const e of list) if ("operation" in e) marked.add(e.operation);
      }
    };
    for (const sc of v.scenes) {
      collect(sc.onEnter);
      for (const z of sc.zones ?? []) collect(z);
      for (const k of sc.keys ?? []) collect(k);
      for (const p of sc.fields ?? []) collect(p.onCommit);
      for (const place of sc.menus ?? []) {
        for (const id of placeMenus(this.menus, place)) for (const i of this.menus.get(id)!.items) for (const x of itemReactionSets(place, i)) collect(x.reactions);
        collect(place.close);
      }
    }
    const read = new Set<string>();
    for (const c of this.s.goal.checks) {
      const w = c.when as Obj;
      for (const a of (Array.isArray(w.all) ? w.all : Array.isArray(w.any) ? w.any : [w]) as Obj[]) {
        if (typeof a.operation === "string") read.add(a.operation);
      }
    }
    for (const id of read) {
      if (this.operations.has(id) && !marked.has(id)) {
        const op = this.s.operations!.find((o) => o.id === id)!;
        this.err(`Операция «${op.title}» из проверок цели не отмечается ни одной реакцией на устройстве «${v.title}» — цель не выполнить`, { kind: "operation", operation: id });
      }
    }
  }

  /** Routes: references, ways, arrows, duplicates, ratings (subsection 2.6). */
  private checkRoutes(v: Variant, scenes: Map<string, Scene>, graph: SceneGraph): void {
    const routes = v.routes ?? [];
    if (!routes.length) return;
    if (!routes.some((r) => r.rating === 1)) this.warn(`Устройство «${v.title}»: ни у одного маршрута нет оценки 1 — максимум балла меньше 100 %`);
    const signatures = new Map<string, string>();
    for (const r of routes) {
      const sig = routeSignature(r);
      const twin = signatures.get(sig);
      const where: IssueWhere = { kind: "route", device: v.id, route: r.id };
      if (twin) this.err(`Маршруты «${twin}» и «${r.title}» совпадают вехами и стрелками`, where);
      else signatures.set(sig, r.title);
      this.within(where, () => this.checkRoute(r, scenes, graph));
    }
  }

  private checkRoute(r: Route, scenes: Map<string, Scene>, graph: SceneGraph): void {
    const what = `Маршрут «${r.title}»`;
    // Without milestones a route accepts any run that reaches the goal (card 10.2): a warning, not an error — a new
    // route is empty until its milestones are laid (owner's decision 2026-12-14).
    if (!r.milestones.length) this.warn(`${what}: нет вех — его засчитывает любой прогон, дошедший до цели`);
    for (const id of repeated(r.milestones.map((m) => m.id))) this.err(`${what}: веха ${id} повторяется`);
    const ids = new Set(r.milestones.map((m) => m.id));
    for (const m of r.milestones) {
      const at = `${what}: веха ${m.id}`;
      const sc = m.scene !== undefined ? scenes.get(m.scene) : undefined;
      if (m.scene === undefined) {
        // A menu milestone without a scene counts on any scene with the menu (decision 58).
        if (isObj(m.on) && "menu" in m.on) {
          const on = m.on;
          if (this.checkMenuRef(on, at) && !scenes.size) continue;
          if (this.menus.get(on.menu)?.items.some((i) => i.id === on.item) && ![...scenes.values()].some((x) => menuOnScene(x, this.menus, on.menu))) {
            this.err(`${at}: меню ${on.menu} нет ни на одной сцене устройства`);
          }
          this.checkVia(m, null, at);
          continue;
        }
        // A console milestone without a scene counts on any scene with the console (section 9).
        if (isObj(m.on) && "console" in m.on) {
          const on = m.on;
          if (this.checkConsoleRef(on, at) && ![...scenes.values()].some((x) => (x.consoles ?? []).some((p) => p.console === on.console))) {
            this.err(`${at}: консоль ${on.console} не стоит ни на одной сцене устройства`);
          }
          this.checkVia(m, null, at);
          if (m.when !== undefined) this.withLine(on, () => this.checkReactionWhen(m.when, "milestone", at, null));
          continue;
        }
        this.err(`${at}: не задана сцена`);
        continue;
      }
      if (!sc) { this.err(`${at}: сцены ${m.scene} нет`); continue; }
      const field = this.checkEventRef(m.on, sc, at);
      this.checkVia(m, sc, at);
      if (m.via === "paste" && field && !this.fields.get(field)?.allowPaste) this.err(`${at}: в поле ${field} вставка запрещена`);
      // Without `when` a field milestone means «the value is correct», or «any value» when the
      // field has no correct value (decision 99): nothing to check.
      // A milestone on a console command takes the condition of a reaction branch, with «не» (owner, 2026-12-23).
      const consoleOn = isObj(m.on) && "console" in m.on;
      if (m.when !== undefined) {
        this.withLine(m.on, () => consoleOn
          ? this.checkReactionWhen(m.when, "milestone", at, sceneScope(sc))
          : this.checkWhen(m.when, field ? "milestone-field" : "milestone", at, sceneScope(sc), field ?? undefined));
      }
    }
    for (const [i, t] of (r.traps ?? []).entries()) {
      const at = `${what}: ловушка ${i + 1}`;
      const sc = scenes.get(t.scene);
      if (!sc) { this.err(`${at}: сцены ${t.scene} нет`); continue; }
      this.checkEventRef(t.on, sc, at);
      if (t.when !== undefined) this.withLine(t.on, () => this.checkReactionWhen(t.when, "trap", at, sceneScope(sc)));
    }

    // Arrows: ends exist, no cycles, not against the scene graph.
    const sceneOf = (end: string): string | undefined => {
      const m = /^(in|out):(.+)$/.exec(end);
      if (m) return scenes.has(m[2]) ? m[2] : undefined;
      return r.milestones.find((x) => x.id === end)?.scene;
    };
    const next = new Map<string, string[]>();
    for (const l of r.links ?? []) {
      let ok = true;
      for (const end of [l.from, l.to]) {
        const m = /^(in|out):(.+)$/.exec(end);
        if (m ? !scenes.has(m[2]) : !ids.has(end)) { this.err(`${what}: стрелка ${l.from} → ${l.to} — ${end} нет`); ok = false; }
      }
      if (!ok) continue;
      if (l.from.startsWith("out:") || l.to.startsWith("in:")) this.err(`${what}: стрелка ${l.from} → ${l.to} — из выхода сцены и во вход сцены стрелок не бывает`);
      next.set(l.from, [...(next.get(l.from) ?? []), l.to]);
      const a = sceneOf(l.from);
      const b = sceneOf(l.to);
      if (a && b && a !== b && !graph.reach(a).has(b)) {
        this.err(`${what}: стрелка ${l.from} → ${l.to} противоречит переходам — со сцены ${a} на сцену ${b} не попасть`);
      }
    }
    if (hasCycle(next)) this.err(`${what}: стрелки идут по кругу`);

    // Two milestones on one event without an arrow between them are indistinguishable (decision 98).
    for (let i = 0; i < r.milestones.length; i += 1) {
      for (let j = i + 1; j < r.milestones.length; j += 1) {
        const a = r.milestones[i];
        const b = r.milestones[j];
        if (a.scene !== b.scene || !sameOn(a.on, b.on)) continue;
        if (pathExists(next, a.id, b.id) || pathExists(next, b.id, a.id)) continue;
        this.warn(`${what}: вехи ${a.id} и ${b.id} на одном событии без стрелки между ними — задайте порядок стрелкой, иначе они неразличимы`);
      }
    }
  }

  /** Run a check of a milestone or trap condition; on a console command it reads the command's line. */
  private withLine(on: EventRef, check: () => void): void {
    const def = typeof on === "object" && "console" in on ? this.consoles.get(on.console) : undefined;
    const before = this.cmd;
    this.cmd = def && typeof on === "object" && "console" in on ? lineScope(def, on.command) : null;
    try {
      check();
    } finally {
      this.cmd = before;
    }
  }

  /** An event of a scene exists; answers the field of a field event. */
  private checkEventRef(on: EventRef, sc: Scene, what: string): string | null {
    if (on === "enter") return null;
    if ("zone" in on) {
      const z = (sc.zones ?? []).find((x) => x.id === on.zone);
      if (!z) this.err(`${what}: на сцене ${sceneName(sc)} нет зоны ${on.zone}`);
      else if (z.copyText !== undefined) this.err(`${what}: зона ${on.zone} только копирует текст — действием она не бывает`);
      return null;
    }
    if ("key" in on) {
      if (!(sc.keys ?? []).some((k) => k.id === on.key)) this.err(`${what}: на сцене ${sceneName(sc)} нет сочетания ${on.key}`);
      return null;
    }
    if ("field" in on) {
      if (!(sc.fields ?? []).some((p) => p.field === on.field)) this.err(`${what}: на сцене ${sceneName(sc)} нет поля ${on.field}`);
      return on.field;
    }
    if ("console" in on) {
      if (this.checkConsoleRef(on, what) && !(sc.consoles ?? []).some((p) => p.console === on.console)) {
        this.err(`${what}: на сцене ${sceneName(sc)} нет консоли ${on.console}`);
      }
      return null;
    }
    if (this.checkMenuRef(on, what) && !menuOnScene(sc, this.menus, on.menu)) {
      this.err(`${what}: на сцене ${sceneName(sc)} нет меню «${menuName(this.menus.get(on.menu)!)}»`);
    }
    return null;
  }

  /**
   * A console command event names an existing console and command; with `mode`, a mode where the command is
   * available (decision 140). Answers whether the console and the command exist.
   */
  private checkConsoleRef(on: { console: string; command: string; mode?: string }, what: string): boolean {
    const def = this.consoles.get(on.console);
    if (!def) { this.err(`${what}: консоли ${on.console} нет`); return false; }
    if (!commandList(def.commands ?? []).some((x) => x.address === on.command)) {
      this.err(`${what}: у консоли «${consoleName(def)}» нет команды ${on.command}`);
      return false;
    }
    if (on.mode !== undefined) {
      const mode = def.modes.find((m) => m.id === on.mode);
      if (!mode) this.err(`${what}: у консоли «${consoleName(def)}» нет режима ${on.mode}`);
      else if (!modeCommand(def, on.mode, on.command)) this.err(`${what}: команда ${on.command} недоступна в режиме «${mode.title || mode.id}»`);
    }
    return true;
  }

  /** A menu item event names an existing menu and item; answers whether it does. */
  private checkMenuRef(on: { menu: string; item: string }, what: string): boolean {
    const def = this.menus.get(on.menu);
    if (!def) { this.err(`${what}: меню ${on.menu} нет`); return false; }
    if (!def.items.some((i) => i.id === on.item)) { this.err(`${what}: в меню «${menuName(def)}» нет пункта ${on.item}`); return false; }
    return true;
  }

  /**
   * The way of a milestone fits its kind (subsection 2.6): none at a scene entry; `type` / `paste` only
   * at a field; `pointer` / `keyboard` at a zone, a key binding or a menu item; a key binding is never
   * done with the mouse; a zone the keyboard cannot reach is never done from it.
   */
  private checkVia(m: { on: EventRef; via?: string }, sc: Scene | null, at: string): void {
    const on = m.on;
    if (m.via === undefined) return;
    if (on === "enter") { this.err(`${at}: у входа на сцену способа нет`); return; }
    if ((m.via === "type" || m.via === "paste") && !("field" in on)) this.err(`${at}: способ «ввод» или «вставка» бывает только у вехи поля`);
    if ((m.via === "pointer" || m.via === "keyboard") && "field" in on) this.err(`${at}: способ «мышью» или «с клавиатуры» бывает у зоны, сочетания клавиш и пункта меню`);
    if (m.via === "pointer" && "key" in on) this.err(`${at}: сочетание клавиш мышью не задействовать`);
    if (m.via === "keyboard" && "zone" in on && sc) {
      const z = (sc.zones ?? []).find((x) => x.id === on.zone);
      if (z && (!keyboardZone(z) || !focusOrder(sc).includes(`zone:${z.id}`))) {
        this.err(`${at}: зону ${z.id} не задействовать с клавиатуры — её нет в порядке обхода или её действие не клик`);
      }
    }
  }

  /** Menu descriptions: items, access keys, submenus (decision 58, subsection 2.6). */
  private checkMenus(): void {
    for (const m of this.s.menus ?? []) this.menus.set(m.id, m);
    for (const m of this.s.menus ?? []) this.within({ kind: "menu", menu: m.id }, () => {
      const what = `Меню «${menuName(m)}»`;
      for (const id of repeated(m.items.map((i) => i.id))) this.err(`${what}: пункт ${id} повторяется`);
      for (const k of repeated(m.items.filter((i) => i.key !== undefined).map((i) => i.key!.toLocaleLowerCase("ru")))) {
        this.err(`${what}: клавиша доступа ${k.toLocaleUpperCase("ru")} у двух пунктов`);
      }
      for (const i of m.items) {
        if (i.submenu === undefined) continue;
        const sub = this.menus.get(i.submenu);
        if (!sub) this.err(`${what}: у пункта «${i.title}» подменю ${i.submenu} нет`);
        else if (sub.kind !== "drop") this.err(`${what}: у пункта «${i.title}» подменю — не выпадающее меню`);
      }
      if (this.submenuLoop(m.id)) this.err(`${what}: подменю вложены по кругу`);
    });
  }

  /**
   * The title of a scene of another device a menu item's description goes to, if any (decision Э7-5).
   *
   * @param v - The device of the place.
   * @param item - The item, read from the description.
   * @returns The scene title, or `undefined` when every target is on this device or nowhere.
   */
  private foreignGoto(v: Variant, item: MenuItem): string | undefined {
    for (const id of gotoTargets([item.branches, item.otherwise])) {
      if (v.scenes.some((x) => x.id === id)) continue;
      for (const other of this.s.variants) {
        const sc = other.id === v.id ? undefined : other.scenes.find((x) => x.id === id);
        if (sc) return sceneName(sc);
      }
    }
    return undefined;
  }

  /** Does a chain of submenus lead from a menu back to it? */
  private submenuLoop(start: string): boolean {
    const seen = new Set<string>();
    const walk = (id: string): boolean => {
      for (const i of this.menus.get(id)?.items ?? []) {
        if (i.submenu === undefined) continue;
        if (i.submenu === start) return true;
        if (seen.has(i.submenu)) continue;
        seen.add(i.submenu);
        if (walk(i.submenu)) return true;
      }
      return false;
    };
    return walk(start);
  }

  /** Devices are unique by preset; `custom` may repeat (v2-design, subsection 1.3). */
  private checkPresets(): void {
    for (const key of repeated(this.s.variants.map((v) => v.preset).filter((p) => p !== "custom"))) {
      const twins = this.s.variants.filter((v) => v.preset === key);
      this.err(`Устройства «${twins[0].title}» и «${twins[1].title}»: одна предустановка ${key}`, { kind: "device", device: twins[1].id });
    }
  }

  /** The Tab order of a scene: existing objects of the scene a keyboard reaches; `initial` and `default` from it. */
  private checkFocus(sc: Scene): void {
    const f = sc.focus;
    if (!f) return;
    const where = `Порядок обхода на сцене ${sceneName(sc)}`;
    for (const t of repeated(f.order ?? [])) this.err(`${where}: ${this.focusTarget(sc, t)} в нём дважды`);
    for (const t of f.order ?? []) {
      const id = t.slice(t.indexOf(":") + 1);
      if (t.startsWith("console:")) {
        const p = (sc.consoles ?? []).find((x) => x.console === id);
        if (!p) this.err(`${where}: консоль «${id}», а её на этой сцене нет`);
        else if (p.editable === false) this.err(`${where}: ${this.focusTarget(sc, t)}, а она только показывает вывод`);
      } else if (t.startsWith("zone:")) {
        const z = (sc.zones ?? []).find((x) => x.id === id);
        if (!z) this.err(`${where}: зона «${id}», а её на этой сцене нет`);
        else if (!keyboardZone(z)) this.err(`${where}: ${this.focusTarget(sc, t)}, а её не задействовать с клавиатуры — действие не клик`);
      } else {
        const p = (sc.fields ?? []).find((x) => x.field === id);
        if (!p) this.err(`${where}: поле «${this.fieldTitle(id)}», а его на этой сцене нет`);
        else if (p.editable === false) this.err(`${where}: ${this.focusTarget(sc, t)}, а оно не редактируется`);
      }
    }
    const order = focusOrder(sc);
    if (f.initial !== undefined && !order.includes(f.initial)) {
      this.err(`На сцене ${sceneName(sc)} фокус при входе — ${this.focusTarget(sc, f.initial)} — не из порядка обхода`);
    }
    if (f.default !== undefined && !order.includes(`zone:${f.default}`)) {
      this.err(`На сцене ${sceneName(sc)} кнопка по умолчанию — ${this.focusTarget(sc, `zone:${f.default}`)} — не из порядка обхода`);
    }
  }

  /**
   * An object of the Tab order in the text of a message: «зона «Сохранить»», «поле «Тема»», «консоль «…»» — by title
   * when the object has one, else by id.
   *
   * @param sc - The scene.
   * @param t - The object: `zone:<id>`, `field:<id>`, `console:<id>`.
   * @returns The words.
   */
  private focusTarget(sc: Scene, t: string): string {
    const id = t.slice(t.indexOf(":") + 1);
    if (t.startsWith("zone:")) {
      const z = (sc.zones ?? []).find((x) => x.id === id);
      return `зона «${z ? zoneTitle(z) : id}»`;
    }
    if (t.startsWith("console:")) {
      const c = this.consoles.get(id);
      return `консоль «${c ? consoleName(c) : id}»`;
    }
    return `поле «${this.fieldTitle(id)}»`;
  }

  /**
   * The title of a field in the text of a message: its title, else its id.
   *
   * @param id - The field.
   * @returns The title.
   */
  private fieldTitle(id: string): string {
    return this.fields.get(id)?.title?.trim() || id;
  }

  /** Menu places of a scene (decisions 58, 60; subsection 2.6). */
  private checkMenuPlaces(v: Variant, sc: Scene, size: Size, scope: SceneScope, scenes: Map<string, Scene>, graph: SceneGraph): void {
    const places = sc.menus ?? [];
    if (!places.length) return;
    if (places.filter((p) => this.menus.get(p.menu)?.kind === "bar").length > 1) this.err(`На сцене ${sceneName(sc)} больше одной строки меню`);
    const contextOn = new Set<string>();
    for (const p of places) {
      this.within({ kind: "menuPlace", device: v.id, scene: sc.id, menu: p.menu }, () => this.checkMenuPlace(v, sc, p, size, scope, scenes, graph, contextOn));
    }
  }

  private checkMenuPlace(
    v: Variant, sc: Scene, p: MenuPlace, size: Size, scope: SceneScope, scenes: Map<string, Scene>, graph: SceneGraph, contextOn: Set<string>,
  ): void {
    const def = this.menus.get(p.menu);
    if (!def) { this.err(`На сцене ${sceneName(sc)} стоит меню «${p.menu}», а его нет в описаниях меню`); return; }
    const what = objectName("Меню", menuName(def), sc);
    const zoneOf = (id: string) => (sc.zones ?? []).find((x) => x.id === id);
    const objectText = (o: string) => {
      if (o === "scene") return "вся сцена";
      const id = o.slice(o.indexOf(":") + 1);
      if (o.startsWith("zone:")) { const z = zoneOf(id); return `зона «${z ? zoneTitle(z) : id}»`; }
      if (o.startsWith("field:")) return `поле «${this.fieldTitle(id)}»`;
      return `элемент «${id}»`;
    };
    if (def.kind === "context") {
      if (p.items !== undefined) this.err(`${what}: рамки пунктов контекстного меню задаются на его картинке`);
      if (!p.on?.length) this.err(`${what}: не заданы объекты, на которых меню открывается`);
      for (const o of p.on ?? []) {
        if (o !== "scene") {
          const id = o.slice(o.indexOf(":") + 1);
          const kind = o.slice(0, o.indexOf(":"));
          const exists = kind === "zone" ? scope.zones.has(id) : kind === "field" ? scope.fields.has(id) : scope.elements.has(id);
          if (!exists) this.err(`${what}: объекта «${o}» на этой сцене нет`);
          const z = kind === "zone" ? (sc.zones ?? []).find((x) => x.id === id) : undefined;
          if (z && z.action === "rightclick") this.err(`${what}: у зоны «${zoneTitle(z)}» своё действие «правый клик» — контекстное меню на ней не открыть`);
        }
        if (contextOn.has(o)) this.err(`${what}: ${objectText(o)} уже открывает другое контекстное меню`);
        contextOn.add(o);
      }
      if (!levelOf(p, def.id)) this.err(`${what}: нет картинки меню`);
    } else {
      if (p.on !== undefined) this.err(`${what}: объекты, на которых меню открывается, бывают только у контекстного меню`);
      if (def.kind === "drop" && !p.items?.length) this.err(`${what}: выпадающее меню на сцене — это сцена-дубль раскрытого меню, задайте рамки его пунктов`);
      for (const i of def.items) if (!(p.items ?? []).some((f) => f.item === i.id)) this.err(`${what}: нет рамки пункта «${i.title}»`);
      for (const f of p.items ?? []) {
        if (!def.items.some((i) => i.id === f.item)) this.err(`${what}: пункта «${f.item}» нет в описании меню`);
        else if (outside(f, size)) this.err(`${what}: рамка пункта «${itemTitle(def, f.item)}» выходит за пределы сцены`);
      }
    }
    const tree = placeMenus(this.menus, p);
    const items = tree.flatMap((id) => this.menus.get(id)!.items.map((item) => ({ menu: id, item })));
    for (const id of repeated(items.map((x) => x.item.id))) {
      this.err(`${what}: пункт «${items.find((x) => x.item.id === id)!.item.title}» есть в двух меню, которые раскрываются с этого места, — уровни и переопределения его не различат`);
    }
    for (const { item } of items) {
      if (item.submenu !== undefined && this.menus.has(item.submenu) && !levelOf(p, item.id)) {
        this.err(`${what}: у пункта «${item.title}» с подменю нет уровня — картинки раскрытого подменю`);
      }
    }
    for (const l of p.levels ?? []) {
      const opener = items.find((x) => x.item.id === l.item)?.item;
      const levelMenu = def.kind === "context" && l.item === def.id ? def : opener?.submenu !== undefined ? this.menus.get(opener.submenu) : undefined;
      if (!levelMenu) { this.err(`${what}: уровень «${l.item}» — такого пункта с подменю нет`); continue; }
      const level = levelMenu === def ? "картинка меню" : `уровень «${opener?.title ?? l.item}»`;
      const m = this.s.media.find((x) => x.id === l.media);
      if (!m) { this.err(`${what}: ${level} — изображения «${l.media}» нет в библиотеке`); continue; }
      if (outside({ x: l.x, y: l.y, w: m.w, h: m.h }, size)) this.err(`${what}: ${level} выходит за пределы сцены`);
      for (const i of levelMenu.items) if (!l.items.some((f) => f.item === i.id)) this.err(`${what}: ${level} — нет рамки пункта «${i.title}»`);
      for (const f of l.items) {
        if (!levelMenu.items.some((i) => i.id === f.item)) this.err(`${what}: ${level} — пункта «${f.item}» нет в описании меню`);
        else if (f.x < l.x || f.y < l.y || f.x + f.w > l.x + m.w || f.y + f.h > l.y + m.h) this.err(`${what}: ${level} — рамка пункта «${itemTitle(levelMenu, f.item)}» выходит за картинку`);
      }
    }
    for (const id of Object.keys(p.override ?? {})) {
      if (!items.some((x) => x.item.id === id)) this.err(`${what}: переопределён пункт «${id}», которого нет в описании меню`);
    }
    // Reactions at one row of a scrolling list (decision 111): the row is a zone inside an element the menu opens on.
    for (const [row, own] of Object.entries(p.rows ?? {})) {
      const z = zoneOf(row);
      const name = `«${z ? zoneTitle(z) : row}»`;
      if (def.kind !== "context") { this.err(`${what}: реакции у строки ${name} бывают только у контекстного меню`); continue; }
      if (!z) { this.err(`${what}: строки ${name} — зоны на этой сцене — нет`); continue; }
      if (z.in === undefined || !(p.on ?? []).includes(`element:${z.in}`)) {
        this.err(`${what}: зона ${name} не строка элемента, на котором открывается меню — реакции у строки задают зоне внутри прокрутки`);
        continue;
      }
      if (z.action === "rightclick") this.err(`${what}: у зоны ${name} своё действие «правый клик» — контекстное меню на ней не открыть`);
      if ((sc.menus ?? []).some((o) => o !== p && this.menus.get(o.menu)?.kind === "context" && (o.on ?? []).includes(`zone:${row}`))) {
        this.err(`${what}: зона ${name} открывает два контекстных меню — своё место и меню элемента «${z.in}»`);
      }
      for (const id of Object.keys(own)) {
        const it = items.find((x) => x.item.id === id)?.item;
        if (!it) { this.err(`${what}: у строки ${name} переопределён пункт «${id}», которого нет в описании меню`); continue; }
        if (it.submenu === undefined) this.checkEventReactions(own[id], "action", `${what}: пункт «${it.title}» у строки ${name}`, scope, scenes, graph);
      }
    }
    if (p.close !== undefined && !isDouble(def, p)) this.err(`${what}: реакции закрытия бывают только у сцены-дубля раскрытого меню`);
    // The reactions of an item are placed at the menu place: the «Реакции» tab learns menu items with stage Э7.
    for (const { item } of items) {
      if (item.submenu !== undefined) continue;
      // The description is common to every device, the scenes are not (decision Э7-5): an item the place does not
      // override, going to a scene of another device, has no pair here — said once, not as a missing scene.
      const foreign = p.override?.[item.id] === undefined ? this.foreignGoto(v, item) : undefined;
      if (foreign) {
        this.err(`${what}: пункт «${item.title}» ведёт на сцену ${foreign} другого устройства — у неё нет пары на устройстве «${v.title}», задайте переход пункта на этой сцене`);
        continue;
      }
      this.checkEventReactions(itemReactions(p, item), "action", `${what}: пункт «${item.title}»`, scope, scenes, graph);
    }
    if (p.close) this.checkEventReactions(p.close, "enter", `${what}: закрытие`, scope, scenes, graph);
  }

  // ── Consoles (stage К1) ──

  /** `set`: the field exists, the value fits its kind, the templates of a text value name what exists. */
  private checkSet(e: { set: string; value: string | boolean }, what: string): void {
    const f = this.fields.get(e.set);
    if (!f) { this.err(`${what}: поля «${e.set}» нет`); return; }
    const problem = valueProblem(f, e.value);
    if (problem) this.err(`${what}: значение поля «${f.title || f.id}» — ${problem}`);
    if (typeof e.value === "string") this.checkTemplate(e.value, `${what}: значение поля «${f.title || f.id}»`);
  }

  /** `clear`: a field or attribute, or `console:<console>` — its screen. */
  private checkClear(target: string, what: string): void {
    if (target.startsWith("console:")) {
      if (!this.consoles.has(target.slice(8))) this.err(`${what}: консоли «${target.slice(8)}» нет`);
      return;
    }
    if (!this.fields.has(target)) this.err(`${what}: поля «${target}» нет`);
  }

  /** `{{<field>}}` names a field or attribute; `{{arg.<id>}}` an argument or flag of the console command. */
  private checkTemplate(text: string, what: string): void {
    for (const m of text.matchAll(TEMPLATE)) {
      const name = m[1];
      if (name.startsWith("arg.")) {
        const id = name.slice(4);
        if (!this.cmd?.ids) this.err(`${what}: подстановка {{${name}}} бывает только в реакциях команды консоли`);
        else if (!this.cmd.ids.has(id)) this.err(`${what}: у команды нет аргумента или флага ${id} — подстановка {{${name}}}`);
      } else if (!this.fields.has(name)) this.err(`${what}: подстановка {{${name}}} — поля ${name} нет`);
    }
  }

  /** The console a `print`, `ask` or `mode` outside a console command names. */
  private effectConsole(e: { console?: string }, what: string): ConsoleDef | null {
    if (e.console === undefined) {
      this.err(`${what}: вне команды консоли у вывода, запроса и смены режима указывается консоль`);
      return null;
    }
    const def = this.consoles.get(e.console);
    if (!def) this.err(`${what}: консоли ${e.console} нет`);
    return def ?? null;
  }

  /** `print`, `ask`, `mode` in a console. */
  private checkConsoleEffect(e: Effect, def: ConsoleDef, what: string): void {
    if ("print" in e) this.checkTemplate(e.print, `${what}: вывод`);
    else if ("mode" in e) {
      if (!def.modes.some((m) => m.id === e.mode)) this.err(`${what}: у консоли «${consoleName(def)}» нет режима ${e.mode}`);
    } else if ("ask" in e) this.checkAsk(e.ask, def, what);
  }

  /** A prompt: a secret one keeps nothing; the answer goes into a text field; its branches read the answer. */
  private checkAsk(ask: AskDef, def: ConsoleDef, what: string): void {
    const at = `${what}: запрос «${ask.text}»`;
    this.checkTemplate(ask.text, at);
    if (ask.secret && (ask.default !== undefined || ask.field !== undefined)) {
      this.err(`${at}: у скрытого запроса не бывает значения по умолчанию и поля для ответа`);
    }
    if (ask.field !== undefined) {
      const f = this.fields.get(ask.field);
      if (!f) this.err(`${at}: поля ${ask.field} нет`);
      else if (f.kind !== "text") this.err(`${at}: ответ пишется только в текстовое поле, а «${f.title || f.id}» — не текстовое`);
    }
    this.checkConsoleReactions(ask, def, at, "ask");
    if (ask.cancel) this.checkConsoleEffects(ask.cancel, def, `${at}, отмена`);
  }

  /** The branches of a console command or prompt: order, conditions, effects. Scene-free: see {@link checkConsolePlaces}. */
  private checkConsoleReactions(r: Reactions, def: ConsoleDef, what: string, place: "reaction" | "ask"): void {
    const branches = r.branches ?? [];
    const open = branches.findIndex((b) => b.when === undefined);
    if (open >= 0 && open !== branches.length - 1) this.err(`${what}: ветка без условия должна быть последней`);
    if (open >= 0 && r.otherwise !== undefined) this.err(`${what}: при ветке без условия «иначе» не бывает`);
    branches.forEach((b, i) => {
      const at = branches.length > 1 ? `${what}, ветка ${i + 1}` : what;
      if (b.when !== undefined) this.checkReactionWhen(b.when, place, at, null);
      this.checkConsoleEffects(b.effects, def, at);
    });
    if (r.otherwise) this.checkConsoleEffects(r.otherwise, def, `${what}, иначе`);
  }

  /** The effects of a console reaction that do not depend on the scene. */
  private checkConsoleEffects(effects: Effect[], def: ConsoleDef, what: string): void {
    let ended = false;
    for (const e of effects) {
      if (ended) { this.warn(`${what}: реакции после «Завершить прогон» или «Провал» не выполнятся`); break; }
      if ("set" in e) this.checkSet(e, what);
      else if ("clear" in e) this.checkClear(e.clear, what);
      else if ("operation" in e) {
        if (!this.operations.has(e.operation)) this.err(`${what}: операции «${e.operation}» нет`);
      } else if ("print" in e || "ask" in e || "mode" in e) {
        const target = e.console === undefined ? def : this.consoles.get(e.console);
        if (!target) this.err(`${what}: консоли ${String(e.console)} нет`);
        else this.checkConsoleEffect(e, target, what);
      } else if ("finish" in e) {
        ended = true;
        // П4б-4: a named finale is allowed in any scenario; without a goal it is required — it is what tells runs apart.
        if (!this.hasGoal && !e.finish.finale?.trim()) this.err(`${what}: у финала сценария без цели нет названия`);
      } else if ("fail" in e) {
        ended = true;
        if (!e.fail.error?.trim()) this.warn(`${what}: «Провал» без названия ошибки неразличим в аналитике`);
      }
    }
  }

  /** Console descriptions: the dictionary, the modes, their commands and reactions (section 11). */
  private checkConsoles(): void {
    for (const c of this.s.consoles ?? []) this.consoles.set(c.id, c);
    for (const c of this.s.consoles ?? []) this.within({ kind: "console", console: c.id }, () => this.checkConsole(c));
  }

  private checkConsole(c: ConsoleDef): void {
    const what = `Консоль «${consoleName(c)}»`;
    const cs = c.caseSensitive !== false;
    const norm = (n: string) => (cs ? n : n.toLowerCase());
    const all = commandList(c.commands ?? []);
    for (const id of repeated(all.map((x) => x.cmd.id))) this.err(`${what}: идентификатор команды ${id} повторяется`);
    const names = (list: ConsoleCommand[], where: string) => {
      for (const n of repeated(list.flatMap((x) => [x.name, ...(x.aliases ?? [])]).map(norm))) this.err(`${where}: имя ${n} у двух команд`);
    };
    names(c.commands ?? [], what);
    for (const x of all) {
      const label = `${what}: команда «${x.path.map((p) => p.name).join(" ")}»`;
      this.within({ kind: "consoleCommand", console: c.id, command: x.address }, () => {
        if (x.cmd.sub?.length) names(x.cmd.sub, label);
        this.checkCommand(x.cmd, x.path, label);
      });
    }
    this.cmd = null;
    if (c.prompt !== undefined) this.checkTemplate(c.prompt, `${what}: приглашение`);
    if (c.banner !== undefined) this.checkTemplate(c.banner, `${what}: баннер`);

    const starts = c.modes.filter((m) => m.start).length;
    if (starts !== 1) this.err(`${what}: начальный режим должен быть ровно один, а их ${starts}`);
    for (const id of repeated(c.modes.map((m) => m.id))) this.err(`${what}: режим ${id} повторяется`);
    const addresses = new Set(all.map((x) => x.address));
    const entries = (list: { command: string }[] | undefined, label: string, mode: string | undefined, check: (cmd: { command: string } & Reactions) => void) => {
      for (const a of repeated((list ?? []).map((x) => x.command))) this.err(`${label}: команда ${a} дважды`, scopeWhere(c, mode, a, list));
      for (const mc of (list ?? []) as ({ command: string } & Reactions)[]) {
        this.within(scopeWhere(c, mode, mc.command, list), () => {
          if (!addresses.has(mc.command)) this.err(`${label}: команды ${mc.command} нет в словаре консоли`);
          else check(mc);
        });
      }
    };
    for (const m of c.modes) this.within({ kind: "console", console: c.id, mode: m.id }, () => {
      const label = `${what}: режим «${m.title || m.id}»`;
      if (m.prompt !== undefined) this.checkTemplate(m.prompt, `${label}: приглашение`);
      entries(m.commands, label, m.id, (mc) => this.checkModeCommand(c, mc, `${label}, команда ${mc.command}`));
      if (m.unavailable) {
        this.cmd = { def: c, ids: null, flags: null };
        this.checkConsoleEffects(m.unavailable.effects, c, `${label}: ловушка недоступной команды`);
        this.cmd = null;
      }
    });
    entries(c.everywhere, `${what}: во всех режимах`, undefined, (mc) => this.checkModeCommand(c, mc, `${what}: во всех режимах, команда ${mc.command}`));

    // Warnings (section 11): a mode nothing leads to, a command no mode offers, a command twice over.
    const targets = this.modeTargets(c);
    for (const m of c.modes) {
      if (!m.start && !targets.has(m.id)) {
        this.warn(`${what}: в режим «${m.title || m.id}» не ведёт ни одна реакция «Режим» — в прогоне его не будет`, { kind: "console", console: c.id, mode: m.id });
      }
    }
    const offered = [...c.modes.flatMap((m) => (m.commands ?? []).map((x) => x.command)), ...(c.everywhere ?? []).map((x) => x.command)];
    for (const x of all) {
      const covered = offered.some((e) => e === x.address || x.address.startsWith(`${e}/`) || e.startsWith(`${x.address}/`));
      if (!covered) this.warn(`${what}: команды «${x.path.map((p) => p.name).join(" ")}» нет ни в одном режиме — участник всегда попадёт в ловушку`, { kind: "consoleCommand", console: c.id, command: x.address });
    }
    const every = new Set((c.everywhere ?? []).map((x) => x.command));
    for (const m of c.modes) {
      for (const mc of m.commands ?? []) {
        if (every.has(mc.command)) {
          this.warn(`${what}: команда ${mc.command} есть и в режиме «${m.title || m.id}», и во всех режимах — в этом режиме действует команда режима`, scopeWhere(c, m.id, mc.command, m.commands));
        }
      }
    }
  }

  /** A command of the dictionary: flags, arguments, conflicts, the `pattern` fallback, captures. */
  private checkCommand(cmd: ConsoleCommand, path: ConsoleCommand[], what: string): void {
    const own = cmd.flags ?? [];
    const chain = path.flatMap((p) => p.flags ?? []);
    for (const f of own) {
      if (f.short === undefined && f.long === undefined) this.err(`${what}: у флага ${f.id} нет ни буквы, ни слова`);
      if (f.choices !== undefined && f.rule !== undefined) this.err(`${what}: у флага ${f.id} допустимые значения и правило вместе — оставьте одно`);
    }
    const mine = (pick: (f: (typeof own)[number]) => string | undefined) =>
      repeated(chain.map(pick).filter((x): x is string => x !== undefined)).filter((x) => own.some((f) => pick(f) === x));
    for (const id of mine((f) => f.id)) this.err(`${what}: флаг ${id} повторяется`);
    for (const s of mine((f) => f.short)) this.err(`${what}: буква флага -${s} у двух флагов`);
    for (const l of mine((f) => f.long)) this.err(`${what}: слово флага --${l} у двух флагов`);
    for (const [a, b] of cmd.conflicts ?? []) {
      for (const id of [a, b]) if (!chain.some((f) => f.id === id)) this.err(`${what}: в несовместимых флагах флага ${id} нет`);
    }
    const args = cmd.args ?? [];
    args.forEach((a, i) => {
      if (a.rest && i !== args.length - 1) this.err(`${what}: аргумент ${a.id} забирает остаток строки, а он не последний`);
      if (a.required === true && args.slice(0, i).some((b) => b.required !== true)) {
        this.err(`${what}: обязательный аргумент ${a.id} стоит после необязательного`);
      }
      if (a.capture !== undefined) this.checkCapture(a.capture, `${what}: аргумент ${a.id}`);
    });
    if (cmd.pattern !== undefined) {
      if (own.length || args.length) this.err(`${what}: выражение по всей строке не бывает вместе с флагами и аргументами`);
      const problem = regexProblem(cmd.pattern);
      if (problem) this.err(`${what}: выражение — ${problem}`);
      const groups = new Set([...cmd.pattern.matchAll(/\(\?<([A-Za-z_][A-Za-z0-9_]*)>/g)].map((m) => m[1]));
      for (const [group, field] of Object.entries(cmd.capture ?? {})) {
        if (!groups.has(group)) this.err(`${what}: группы ${group} в выражении нет`);
        this.checkCapture(field, `${what}: группа ${group}`);
      }
    } else if (cmd.capture !== undefined) this.err(`${what}: захват групп бывает только у выражения по всей строке`);
  }

  /** A capture goes into a text field or attribute. */
  private checkCapture(field: string, what: string): void {
    const f = this.fields.get(field);
    if (!f) this.err(`${what}: поля ${field} для захвата нет`);
    else if (f.kind !== "text") this.err(`${what}: захват пишется только в текстовое поле, а «${f.title || f.id}» — не текстовое`);
  }

  /** A command of a mode or of every mode: its reactions read the arguments and flags of the command and under it. */
  private checkModeCommand(c: ConsoleDef, mc: { command: string } & Reactions, what: string): void {
    this.cmd = lineScope(c, mc.command);
    this.checkConsoleReactions(mc, c, what, "reaction");
    this.cmd = null;
  }

  /** The modes the `mode` reactions of the scenario lead a console into. */
  private modeTargets(c: ConsoleDef): Set<string> {
    const out = new Set<string>();
    // Conditions (`when`) and console events (`on`, with `command`) name modes too, but lead nowhere.
    const walk = (node: unknown, inside: boolean) => {
      if (Array.isArray(node)) { for (const x of node) walk(x, inside); return; }
      if (!isObj(node)) return;
      if (typeof node.mode === "string" && !("command" in node) && (node.console === c.id || (inside && node.console === undefined))) out.add(node.mode);
      for (const [k, x] of Object.entries(node)) if (k !== "when" && k !== "on") walk(x, inside);
    };
    walk([c.modes, c.everywhere], true);
    walk([this.s.variants, this.s.menus, (this.s.consoles ?? []).filter((x) => x.id !== c.id)], false);
    return out;
  }

  /** Console places of a scene; the scene-bound effects of the console's reactions (section 5.6). */
  private checkConsolePlaces(v: Variant, sc: Scene, size: Size, scope: SceneScope, scenes: Map<string, Scene>, graph: SceneGraph): void {
    for (const id of repeated((sc.consoles ?? []).map((p) => p.console))) {
      const c = this.consoles.get(id);
      this.err(`На сцене ${sceneName(sc)} консоль «${c ? consoleName(c) : id}» стоит дважды`);
    }
    for (const p of sc.consoles ?? []) {
      this.within({ kind: "consolePlace", device: v.id, scene: sc.id, console: p.console }, () => this.checkConsolePlace(sc, p, size, scope, scenes, graph));
    }
  }

  private checkConsolePlace(sc: Scene, p: ConsolePlacement, size: Size, scope: SceneScope, scenes: Map<string, Scene>, graph: SceneGraph): void {
    const def = this.consoles.get(p.console);
    if (!def) { this.err(`На сцене ${sceneName(sc)} стоит консоль «${p.console}», а её нет в описаниях консолей`); return; }
    const what = objectName("Консоль", consoleName(def), sc);
    if (p.element !== undefined && !scope.elements.has(p.element)) this.err(`${what}: элемента «${p.element}» на этой сцене нет`);
    if (p.element !== undefined && scope.scrolling.has(p.element)) {
      this.err(`${what} лежит в прокручиваемом элементе «${p.element}»: внутри прокрутки бывают только зоны`);
    }
    if (outside(p, size)) this.err(`${what} выходит за пределы сцены`);
    for (const e of consoleEffects(def)) {
      if ("goto" in e) {
        if (scenes.has(e.goto)) graph.edge(sc.id, e.goto, true);
        else this.err(`${what}: в реакциях команд переход на сцену «${e.goto}», а её нет на устройстве`);
      } else if ("show" in e || "hide" in e || "toggle" in e) {
        const target = "show" in e ? e.show : "hide" in e ? e.hide : e.toggle;
        if (!targetExists(target, scope)) this.err(`${what}: в реакциях команд объект «${target}», а на этой сцене его нет`);
      } else if ("finish" in e) graph.finish(sc.id);
      else if ("fail" in e) graph.fail(sc.id);
    }
  }

  /**
   * A console with `goto` in the reactions of its commands stands on scenes of one device (section 5.6): its
   * reactions are one for every scene, and a scene id belongs to one device.
   */
  private checkConsoleDevices(): void {
    for (const c of this.s.consoles ?? []) {
      if (!consoleEffects(c).some((e) => "goto" in e)) continue;
      const devices = this.s.variants.filter((v) => v.scenes.some((sc) => (sc.consoles ?? []).some((p) => p.console === c.id)));
      if (devices.length > 1) {
        this.err(`Консоль «${consoleName(c)}» стоит на сценах устройств ${devices.map((v) => `«${v.title}»`).join(" и ")}, а в реакциях её команд есть переход на сцену — сцена есть только у одного устройства`, { kind: "console", console: c.id });
      }
    }
  }

  /**
   * Attributes of the system (section 3.5, decision 141) — fields without a place on any scene: one nobody writes, or
   * nobody reads, is a warning.
   */
  private checkAttributes(): void {
    const placed = new Set(this.s.variants.flatMap((v) => v.scenes.flatMap((sc) => (sc.fields ?? []).map((p) => p.field))));
    const attributes = (this.s.fields ?? []).filter((f) => !placed.has(f.id));
    if (!attributes.length) return;
    const written = new Set<string>();
    const read = new Set<string>();
    const walk = (node: unknown): void => {
      if (typeof node === "string") {
        for (const m of node.matchAll(TEMPLATE)) if (!m[1].startsWith("arg.")) read.add(m[1]);
        return;
      }
      if (Array.isArray(node)) { for (const x of node) walk(x); return; }
      if (!isObj(node)) return;
      if (typeof node.set === "string") written.add(node.set);
      if (typeof node.clear === "string") written.add(node.clear);
      if (typeof node.capture === "string") written.add(node.capture);
      if (isObj(node.capture)) for (const x of Object.values(node.capture)) if (typeof x === "string") written.add(x);
      if (isObj(node.ask) && typeof node.ask.field === "string") written.add(node.ask.field);
      if (isObj(node.on) && typeof node.on.field === "string") read.add(node.on.field);
      if (node.when !== undefined && isObj(node.when)) {
        for (const id of fieldsOf(node.when as unknown as ConditionAtom)) read.add(id);
        for (const a of atomsOf(node.when as unknown as ConditionAtom)) if ("field" in a && typeof a.field === "string") read.add(a.field);
      }
      for (const [k, x] of Object.entries(node)) if (k !== "when") walk(x);
    };
    walk([this.s.variants, this.s.menus, this.s.consoles, this.s.goal]);
    for (const f of attributes) {
      const where: IssueWhere = { kind: "field", field: f.id };
      const name = `Атрибут системы «${f.title || f.id}»`;
      if (!written.has(f.id)) this.warn(`${name}: его не пишет ни одна реакция, захват или запрос — значение не меняется`, where);
      if (!read.has(f.id)) this.warn(`${name}: его не читает ни одно условие, веха, проверка цели или подстановка`, where);
    }
  }
}

// ── The scene graph of a device ───────────────────────────────────────────────

/** Every `goto` target inside reactions, at any depth. */
function gotoTargets(node: unknown, out: string[] = []): string[] {
  if (Array.isArray(node)) for (const x of node) gotoTargets(x, out);
  else if (node && typeof node === "object") {
    for (const [k, x] of Object.entries(node)) {
      if (k === "goto" && typeof x === "string") out.push(x);
      else gotoTargets(x, out);
    }
  }
  return out;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const KEYS = /^((Ctrl|Alt|Shift|Meta)\+)*([A-Z0-9]|F([1-9]|1[0-2])|Enter|Escape|Tab|Delete|Backspace|Space|Insert|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown|ContextMenu)$/;

function normKeys(keys: string): string {
  return keys.split("+").map((k) => k.trim()).join("+");
}

function repeated(list: string[]): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const x of list) (seen.has(x) ? twice : seen).add(x);
  return [...twice];
}

/** A condition the author emptied: `{ all: [] }` (cards 5.9 and 8.16). */
function isEmptyAll(when: unknown): boolean {
  return isObj(when) && Array.isArray(when.all) && when.all.length === 0;
}

function arrOf(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function outside(b: { x: number; y: number; w: number; h: number }, size: Size): boolean {
  return b.x < 0 || b.y < 0 || b.x + b.w > size.w || b.y + b.h > size.h;
}

function menuName(m: MenuDef): string {
  return m.title?.trim() || m.id;
}

/**
 * The title of an item of a menu in the text of a message: its title, else its id.
 *
 * @param m - The menu.
 * @param id - The item.
 * @returns The title.
 */
function itemTitle(m: MenuDef, id: string): string {
  return m.items.find((i) => i.id === id)?.title?.trim() || id;
}

function sceneName(sc: Scene): string {
  return `«${sc.title?.trim() || sc.id}»`;
}

/**
 * An object of a scene in the messages of the checks (card 18.11, then every scene check): its kind, its name in quotes
 * and its scene — «Зона «Выбрать строку» на сцене «Карточка · справочник»». The object leads, as in the problems
 * panel's sketch; the scene stays in the text, because the same messages reach an archive import, where no «Где»
 * column names it. An object without a title — an element — is named by its id, in quotes too.
 *
 * @param kind - The kind, capitalised: «Зона», «Элемент», «Поле», «Консоль», «Меню».
 * @param name - The title, or the id when there is none.
 * @param sc - The scene.
 * @returns The name.
 */
function objectName(kind: string, name: string, sc: Scene): string {
  return `${kind} «${name}» на сцене ${sceneName(sc)}`;
}

/**
 * A zone in the messages of the checks: «Зона «title» на сцене «…»», the id when it has no title.
 *
 * @param z - The zone.
 * @param sc - Its scene.
 * @returns The name.
 */
function zoneName(z: Zone, sc: Scene): string {
  return objectName("Зона", zoneTitle(z), sc);
}

/**
 * The title of a zone inside the text of a message, in quotes: its title, or its id when it has none.
 *
 * @param z - The zone.
 * @returns The title in quotes.
 */
function zoneTitle(z: Zone): string {
  return z.title?.trim() || z.id;
}

function sceneLabel(sc: Scene): string {
  return `Сцена ${sceneName(sc)}`;
}

function sceneScope(sc: Scene): SceneScope {
  return {
    scene: sc,
    elements: new Set((sc.elements ?? []).map((e) => e.id)),
    scrolling: new Set((sc.elements ?? []).filter(isScrolling).map((e) => e.id)),
    zones: new Set((sc.zones ?? []).map((z) => z.id)),
    fields: new Set((sc.fields ?? []).map((p) => p.field)),
    consoles: new Set((sc.consoles ?? []).map((p) => p.console)),
  };
}

/** `{{<name>}}` in a template. */
const TEMPLATE = /\{\{\s*([^{}]+?)\s*\}\}/g;

function consoleName(c: ConsoleDef): string {
  return c.title?.trim() || c.id;
}

/** Why a regular expression does not compile, or `null`. */
function regexProblem(source: string): string | null {
  try {
    new RegExp(source, "u");
    return null;
  } catch {
    return "неверное регулярное выражение";
  }
}

/** Every command of a dictionary with its address and the chain from the top command. */
function commandList(list: ConsoleCommand[], parent: ConsoleCommand[] = []): { cmd: ConsoleCommand; address: string; path: ConsoleCommand[] }[] {
  return list.flatMap((cmd) => {
    const path = [...parent, cmd];
    return [{ cmd, address: path.map((p) => p.id).join("/"), path }, ...commandList(cmd.sub ?? [], path)];
  });
}

/**
 * The arguments and flags a command of a mode reads: of the dictionary command, the commands above it (their flags
 * apply) and every subcommand under it (it runs them too, section 3.9, step 3).
 */
function lineScope(c: ConsoleDef, address: string): ConsoleScope {
  const found = commandList(c.commands ?? []).find((x) => x.address === address);
  const ids = new Set<string>();
  const flags = new Set<string>();
  if (found) {
    const below = commandList([found.cmd]).map((x) => x.cmd);
    for (const cmd of [...found.path.slice(0, -1), ...below]) {
      for (const f of cmd.flags ?? []) { ids.add(f.id); flags.add(f.id); }
      if (below.includes(cmd)) for (const a of cmd.args ?? []) ids.add(a.id);
      for (const g of cmd.pattern !== undefined ? [...cmd.pattern.matchAll(/\(\?<([A-Za-z_][A-Za-z0-9_]*)>/g)].map((m) => m[1]) : []) ids.add(g);
    }
  }
  return { def: c, ids, flags };
}

/** Every effect of a console's reactions, prompts inside included. */
/**
 * The place of a command of a mode in the checks: with the first mode its reactions lead to when it moves the session.
 *
 * @param c - The console.
 * @param mode - The mode, `undefined` for every mode.
 * @param command - The command address.
 * @param list - The commands of the mode.
 * @returns The place.
 */
function scopeWhere(c: ConsoleDef, mode: string | undefined, command: string, list: { command: string }[] | undefined): IssueWhere {
  const mc = (list ?? []).find((x) => x.command === command) as ({ command: string } & Reactions) | undefined;
  const out: Effect[] = [];
  const take = (effects: Effect[] | undefined) => {
    for (const e of effects ?? []) {
      out.push(e);
      if ("ask" in e) {
        for (const b of e.ask.branches ?? []) take(b.effects);
        take(e.ask.otherwise);
      }
    }
  };
  for (const b of mc?.branches ?? []) take(b.effects);
  take(mc?.otherwise);
  const to = out.map((e) => ("mode" in e && typeof e.mode === "string" && (e.console === undefined || e.console === c.id) ? e.mode : undefined))
    .find((x): x is string => x !== undefined && x !== mode);
  return { kind: "consoleScope", console: c.id, ...(mode === undefined ? {} : { mode }), command, ...(to === undefined ? {} : { to }) };
}

function consoleEffects(c: ConsoleDef): Effect[] {
  const out: Effect[] = [];
  const take = (list: Effect[] | undefined) => {
    for (const e of list ?? []) {
      out.push(e);
      if ("ask" in e) {
        for (const b of e.ask.branches ?? []) take(b.effects);
        take(e.ask.otherwise);
        take(e.ask.cancel);
      }
    }
  };
  for (const r of [...c.modes.flatMap((m) => m.commands ?? []), ...(c.everywhere ?? [])]) {
    for (const b of r.branches ?? []) take(b.effects);
    take(r.otherwise);
  }
  for (const m of c.modes) take(m.unavailable?.effects);
  return out;
}

/** Does an object address `<element>`, `zone:<id>`, `field:<field>`, `console:<console>` exist on the scene? */
function targetExists(target: string, scope: SceneScope): boolean {
  if (target.startsWith("console:")) return scope.consoles.has(target.slice(8));
  if (target.startsWith("zone:")) return scope.zones.has(target.slice(5));
  if (target.startsWith("field:")) return scope.fields.has(target.slice(6));
  return scope.elements.has(target);
}

/** Why a value does not fit a field of its kind, or `null`. */
function valueProblem(f: FieldDef, value: string | boolean): string | null {
  if (f.kind === "text") return typeof value === "string" ? null : "ожидается текст";
  if (f.kind === "check") return typeof value === "boolean" ? null : "ожидается true или false";
  return typeof value === "string" && (f.options ?? []).some((o) => o.value === value)
    ? null
    : `значения ${JSON.stringify(value)} нет среди вариантов`;
}

/**
 * The signature of a route: its milestones and arrows, by what they are, not by their ids. Two routes of a device with
 * one signature are twins, an error of the checks; the import of a recording makes no twin either.
 *
 * @param r - The route.
 * @returns The signature.
 */
export function routeSignature(r: Route): string {
  const ms = r.milestones.map(({ scene, on, when, via }) => JSON.stringify({ scene, on, when, via })).sort();
  const links = (r.links ?? []).map((l) => {
    const name = (end: string) => {
      const m = r.milestones.find((x) => x.id === end);
      return m ? JSON.stringify({ scene: m.scene, on: m.on, when: m.when, via: m.via }) : end;
    };
    return `${name(l.from)}→${name(l.to)}`;
  }).sort();
  return JSON.stringify([ms, links]);
}

function hasCycle(next: Map<string, string[]>): boolean {
  const state = new Map<string, 1 | 2>();
  const visit = (n: string): boolean => {
    if (state.get(n) === 1) return true;
    if (state.get(n) === 2) return false;
    state.set(n, 1);
    for (const m of next.get(n) ?? []) if (visit(m)) return true;
    state.set(n, 2);
    return false;
  };
  return [...next.keys()].some(visit);
}

function pathExists(next: Map<string, string[]>, from: string, to: string): boolean {
  const seen = new Set<string>();
  const queue = [from];
  while (queue.length) {
    const n = queue.shift()!;
    for (const m of next.get(n) ?? []) {
      if (m === to) return true;
      if (!seen.has(m)) { seen.add(m); queue.push(m); }
    }
  }
  return false;
}

// ── Summary ───────────────────────────────────────────────────────────────────

/** The numbers the author sees on an accepted scenario. */
export interface ScenarioSummary {
  title: string;
  system: string | null;
  task: string;
  /** The scene size of the first device: its screen × DPR. */
  stage: Size | null;
  scenes: number;
  images: number;
  fields: number;
  /** Ways to fail: route traps, «Провал» reactions and console traps of the first device. */
  traps: number;
  /** Goal checks. */
  checks: number;
  /** The scenario's own time limit, seconds; `null` — none. */
  limitSeconds: number | null;
}

/**
 * Summarize a scenario that passed {@link validateScenario}. Counts are of the first device:
 * the only one until several devices arrive with stage Э6.
 */
export function summarizeScenario(input: ScenarioInput): ScenarioSummary {
  const v = input.variants[0];
  const dpr = v?.dpr ?? 1;
  let fails = 0;
  const count = (r: Reactions | undefined) => {
    for (const list of [...(r?.branches ?? []).map((b) => b.effects), r?.otherwise ?? []]) {
      fails += list.filter((e) => "fail" in e).length;
    }
  };
  for (const sc of v?.scenes ?? []) {
    count(sc.onEnter);
    for (const z of sc.zones ?? []) count(z);
    for (const k of sc.keys ?? []) count(k);
    for (const p of sc.fields ?? []) count(p.onCommit);
  }
  // Console traps (decision 8 of PLAN_sim_console_k2.md): a mode with its own trap for unavailable commands, and a
  // «Провал» in the reactions of a command — of the consoles that stand on a scene of the device.
  const placed = new Set((v?.scenes ?? []).flatMap((sc) => (sc.consoles ?? []).map((p) => p.console)));
  for (const c of input.consoles ?? []) {
    if (!placed.has(c.id)) continue;
    fails += c.modes.filter((m) => m.unavailable).length;
    const own = new Set(c.modes.flatMap((m) => m.unavailable?.effects ?? []));
    fails += consoleEffects(c).filter((e) => "fail" in e && !own.has(e)).length;
  }
  const routeTraps = (v?.routes ?? []).reduce((n, r) => n + (r.traps?.length ?? 0), 0);
  return {
    title: input.meta.title,
    system: input.meta.system ?? null,
    task: input.meta.task,
    stage: v ? { w: Math.round(v.screen.w * dpr), h: Math.round(v.screen.h * dpr) } : null,
    scenes: v?.scenes.length ?? 0,
    images: input.media.length,
    fields: input.fields?.length ?? 0,
    traps: fails + routeTraps,
    checks: input.goal?.checks.length ?? 0,
    limitSeconds: input.settings?.limitSeconds ?? null,
  };
}
