/**
 * @module shared/template/sim-chrome
 *
 * «Сценарий в ИС», step П4в (П4в-9 — П4в-11; plan `docs/plans/PLAN_sim_run_result.md`, wireframe
 * `docs/wireframes/sim-scenario-task.html`, section 4 «Вид из шаблона»): what the player shows OUTSIDE the
 * frame — the panel above it, the rules window before the start, the windows «Выйти досрочно?» and
 * «Завершить задание?» — is drawn by the TEST'S TEMPLATE, and the words in it are template labels the test's
 * author rewords. The frame itself stays the scenario author's (decision 48).
 *
 * Two layouts with fixed names, like `system.*`:
 *
 * - `sim.panel` (`layouts/sim/panel.html`) — context {@link SimPanelView} under `sim.panel`. The core binds
 *   the buttons by `data-action` (`sim-declare`, `sim-exit`) and writes the time into `data-slot="sim-timer"`
 *   once a second without re-rendering the layout.
 * - `sim.dialog` (`layouts/sim/dialog.html`) — ONE window for three cases, context {@link SimDialogView} under
 *   `sim.dialog`: `kind` `rules` / `exit` / `declare`, a title, a description, items and buttons
 *   `{ action, label, tone }`. By `kind` a template may style the windows differently.
 *
 * Both hosts render them with the same `renderScreenInto`. A template without these layouts gets the core's
 * built-in markup — today's — so templates living in their own repositories do not break.
 *
 * Texts that depend on how the run is graded — the items of the rules and the consequence of an early exit —
 * are built by the core, never by labels: otherwise an author could tell the participant something untrue
 * about how the task is graded.
 *
 * Pure — no DOM, no Node.
 */
import type { LabelDeclaration } from "./labels";

/** Key of the panel layout in `manifest.layouts` (and in the package's loaded layouts). */
export const SIM_PANEL_LAYOUT = "sim.panel";
/** Key of the window layout in `manifest.layouts`. */
export const SIM_DIALOG_LAYOUT = "sim.dialog";

/** The labels of the player's chrome (П4в-11). No key is a prefix of another (`labelsTree`). */
export type SimLabelKey =
  | "sim.panel.declare"
  | "sim.panel.exit"
  | "sim.panel.timer"
  | "sim.declare.title"
  | "sim.declare.text"
  | "sim.declare.ok"
  | "sim.dialog.continue"
  | "sim.exit.title"
  | "sim.rules.start";

/** The group the labels of the chrome are shown under in «Во время теста». */
export const SIM_LABEL_GROUP = "Практическое задание";

/** Prefix of every label of the chrome: the editor tells them from the labels of the results by it. */
export const SIM_LABEL_PREFIX = "sim.";

/**
 * The declarations of the chrome's labels, in the order of the wireframe 7.4 of the test editor. Templates copy
 * them into `manifest.labels[]`; the core falls back to the same texts when a template declares none. A button
 * label is `required`: a button without words is no button, so it has no «Показывать» switch.
 */
export const SIM_LABEL_DECLARATIONS: readonly (LabelDeclaration & { key: SimLabelKey })[] = [
  {
    key: "sim.panel.declare",
    group: SIM_LABEL_GROUP,
    label: "Кнопка «Я закончил»",
    default: "Я закончил",
    required: true,
    description: "Только в прогоне без оценки.",
  },
  { key: "sim.panel.exit", group: SIM_LABEL_GROUP, label: "Кнопка «Выйти досрочно»", default: "Выйти досрочно", required: true },
  { key: "sim.panel.timer", group: SIM_LABEL_GROUP, label: "Подпись таймера", default: "осталось" },
  { key: "sim.declare.title", group: SIM_LABEL_GROUP, label: "Заголовок окна «Завершить задание?»", default: "Завершить задание?" },
  {
    key: "sim.declare.text",
    group: SIM_LABEL_GROUP,
    label: "Текст окна «Завершить задание?»",
    default: "Вернуться к заданию после этого будет нельзя.",
  },
  { key: "sim.declare.ok", group: SIM_LABEL_GROUP, label: "Кнопка «Завершить»", default: "Завершить", required: true },
  {
    key: "sim.dialog.continue",
    group: SIM_LABEL_GROUP,
    label: "Кнопка «Продолжить выполнение»",
    default: "Продолжить выполнение",
    required: true,
  },
  {
    key: "sim.exit.title",
    group: SIM_LABEL_GROUP,
    label: "Заголовок окна «Выйти досрочно?»",
    default: "Выйти досрочно?",
    description:
      "Последствие выхода («засчитано как невыполненное» или «завершится без финала») пишет ядро по настройкам оценки — его не переписать. Так же пункты окна правил.",
  },
  { key: "sim.rules.start", group: SIM_LABEL_GROUP, label: "Кнопка «Старт» в окне правил", default: "Старт", required: true },
];

const DEFAULTS = new Map<string, LabelDeclaration>(SIM_LABEL_DECLARATIONS.map((d) => [d.key, d]));

/**
 * The text of a label of the chrome: the resolved label of the test when the template declares it, else the
 * core's default. A required label never comes out empty.
 *
 * @param labels the resolved labels of the test (`resolveLabels`), or nothing
 * @param key the label
 */
export function simLabel(labels: Readonly<Record<string, string>> | null | undefined, key: SimLabelKey): string {
  const decl = DEFAULTS.get(key)!;
  const own = labels && Object.prototype.hasOwnProperty.call(labels, key) ? labels[key] : undefined;
  if (own === undefined) return decl.default;
  return decl.required && !own.trim() ? decl.default : own;
}

/** What the host hands the player to draw its chrome from the template (`PlayerOptions.chrome`). */
export interface SimChrome {
  /** The template's `sim.panel` layout; absent — the built-in panel. */
  panel?: string | null;
  /** The template's `sim.dialog` layout; absent — the built-in windows. */
  dialog?: string | null;
  /** The resolved labels of the test; absent — the defaults of {@link SIM_LABEL_DECLARATIONS}. */
  labels?: Readonly<Record<string, string>> | null;
  /** The shared renderer (`renderScreenInto`), injected so the player core does not bundle the template engine. */
  render?: (root: HTMLElement, input: { layout: string; context: unknown; slots?: Record<string, string> }) => void;
}

/** A counter of the panel, e.g. «Действий 4». */
export interface SimPanelCounter {
  label: string;
  value: number;
}

/** Context of the `sim.panel` layout (`{{ sim.panel.* }}`). */
export interface SimPanelView {
  /** Caption above the task, e.g. the test's title. */
  caption: string;
  /** The task's wording. */
  task: string;
  /** The task timer: shown while the run has a limit and is not over; `label` — empty when switched off. */
  timer: { shown: boolean; label: string };
  counters: SimPanelCounter[];
  hasCounters: boolean;
  /** «Я закончил»: only in a run that is not judged and while it goes on (П4б-7). */
  declare: { shown: boolean; label: string };
  /** «Выйти досрочно»: while the run goes on. */
  exit: { shown: boolean; label: string };
  /** The run is over: the panel shows no controls. */
  done: boolean;
}

/** Input of {@link simPanelView}. */
export interface SimPanelInput {
  caption: string;
  task: string;
  hasLimit: boolean;
  counters: SimPanelCounter[];
  declareOn: boolean;
  done: boolean;
  labels?: Readonly<Record<string, string>> | null;
}

/** The view of the panel for the `sim.panel` layout. */
export function simPanelView(input: SimPanelInput): SimPanelView {
  const { labels, done } = input;
  return {
    caption: input.caption,
    task: input.task,
    timer: { shown: input.hasLimit && !done, label: simLabel(labels, "sim.panel.timer") },
    counters: input.counters,
    hasCounters: input.counters.length > 0,
    declare: { shown: input.declareOn && !done, label: simLabel(labels, "sim.panel.declare") },
    exit: { shown: !done, label: simLabel(labels, "sim.panel.exit") },
    done,
  };
}

/** Which window. */
export type SimDialogKind = "rules" | "exit" | "declare";

/** Tone of a window button: the variant of `ou-btn`. */
export type SimDialogTone = "primary" | "secondary" | "destructive";

/** A button of a window. `action` is what the core listens to (`data-action`). */
export interface SimDialogButton {
  action: string;
  label: string;
  tone: SimDialogTone;
  /** The button that starts the run full screen («Старт»): a template may give it its icon. */
  isStart: boolean;
}

/** Context of the `sim.dialog` layout (`{{ sim.dialog.* }}`). */
export interface SimDialogView {
  kind: SimDialogKind;
  isRules: boolean;
  isExit: boolean;
  isDeclare: boolean;
  /** Empty when the author switched the title off. */
  title: string;
  description: string;
  items: string[];
  hasItems: boolean;
  buttons: SimDialogButton[];
}

/** The actions of the windows' buttons. */
export const SIM_DIALOG_ACTIONS = {
  rulesCancel: "sim-cancel",
  rulesStart: "sim-start",
  stay: "sim-stay",
  leave: "sim-leave",
  declare: "sim-declare-ok",
} as const;

function view(kind: SimDialogKind, title: string, description: string, items: string[], buttons: SimDialogButton[]): SimDialogView {
  return {
    kind,
    isRules: kind === "rules",
    isExit: kind === "exit",
    isDeclare: kind === "declare",
    title,
    description,
    items,
    hasItems: items.length > 0,
    buttons,
  };
}

const button = (action: string, label: string, tone: SimDialogTone, isStart = false): SimDialogButton => ({ action, label, tone, isStart });

/**
 * The rules window: the title and the items are the core's (`simRules`), the start button is a label.
 *
 * @param rules the rules of the scenario in this test (`shared/sim/cover.simRules`)
 * @param labels the resolved labels of the test
 */
export function simRulesDialogView(
  rules: { title: string; description: string; items: string[] },
  labels?: Readonly<Record<string, string>> | null,
): SimDialogView {
  return view("rules", rules.title, rules.description, rules.items, [
    button(SIM_DIALOG_ACTIONS.rulesCancel, "Отмена", "secondary"),
    button(SIM_DIALOG_ACTIONS.rulesStart, simLabel(labels, "sim.rules.start"), "primary", true),
  ]);
}

/**
 * «Выйти досрочно?»: the consequence is the core's — it depends on whether the run is judged (П4б).
 *
 * @param judged the run judges the goal
 * @param labels the resolved labels of the test
 */
export function simExitDialogView(judged: boolean, labels?: Readonly<Record<string, string>> | null): SimDialogView {
  const consequence = judged ? "Задание будет засчитано как невыполненное." : "Задание завершится без финала.";
  return view("exit", simLabel(labels, "sim.exit.title"), `${consequence} Прогресс не сохранится.`, [], [
    button(SIM_DIALOG_ACTIONS.stay, simLabel(labels, "sim.dialog.continue"), "secondary"),
    button(SIM_DIALOG_ACTIONS.leave, "Выйти", "destructive"),
  ]);
}

/**
 * «Завершить задание?» after «Я закончил» (П4б-7): every word is a label — none depends on the grading.
 *
 * @param labels the resolved labels of the test
 */
export function simDeclareDialogView(labels?: Readonly<Record<string, string>> | null): SimDialogView {
  return view("declare", simLabel(labels, "sim.declare.title"), simLabel(labels, "sim.declare.text"), [], [
    button(SIM_DIALOG_ACTIONS.stay, simLabel(labels, "sim.dialog.continue"), "secondary"),
    button(SIM_DIALOG_ACTIONS.declare, simLabel(labels, "sim.declare.ok"), "primary"),
  ]);
}
