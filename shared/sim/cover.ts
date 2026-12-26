/**
 * @module shared/sim/cover
 *
 * «Сценарий в ИС» inside an ordinary section: the cover a question-scenario shows in the answer
 * area of the question screen, and the rules dialog «Пройти» opens (sim-scenario tech debt №5,
 * wireframe `docs/wireframes/sim-scenario-learner.html`, states section-*, approved 2026-10-08).
 *
 * One source for both hosts: the web renders the cover through the template screen, the package
 * gets these functions through the `TBTemplate` bundle. The markup is the approved wireframe's,
 * which was rendered from the ui-kit components themselves (IconBadge, Button).
 *
 * Step П4в (П4в-3): the TEMPLATE lays the cover out, like the answer area of every other question type —
 * the cover writes only the classes `tb-sim-cover*` and ui-kit components, and the template's CSS
 * (`styles/theme.css`) styles them. A template that never heard of scenarios (one living in its own
 * repository) must not draw a broken cover, so the cover carries the core's defaults once, with zero
 * specificity (`:where(...)`, {@link SIM_COVER_DEFAULTS}): any rule of the template overrides them.
 */
import { unplayableReason, type ScenarioInput } from "./upgrade";
import { playable, type PlayableScenario } from "./variant";
import type { SimPenalties } from "./scoring";
import { judgesRun, type SimScoringInput } from "./grade";
import { simLabel } from "../template/sim-chrome";

/** What the cover says about the run of this question. */
export type SimCoverState = "fresh" | "done" | "exited" | "timeout";

/**
 * The cover state from the answer — the full web result or the compact package cell alike: both
 * carry `outcome`. No answer, or no outcome, is a scenario not played yet.
 */
export function simCoverState(answer: unknown): SimCoverState {
  const outcome = answer && typeof answer === "object" ? (answer as { outcome?: unknown }).outcome : undefined;
  if (outcome === "exited") return "exited";
  if (outcome === "timeout") return "timeout";
  if (outcome === "success" || outcome === "partial" || outcome === "fail" || outcome === "finale" || outcome === "declared") return "done";
  return "fresh";
}

/** The image of the first scene — what the cover shows blurred; `null` when there is none. */
export function simCoverShot(scenario: ScenarioInput | PlayableScenario | null | undefined): string | null {
  if (!scenario) return null;
  let play: PlayableScenario;
  try {
    play = playable(scenario);
  } catch {
    return null;
  }
  const scene = play.scenes.find((s) => s.id === play.start) ?? play.scenes[0];
  // A scrolling element has no single image: the cover takes the first plain one (step 10).
  const plain = (scene?.elements ?? []).filter((el) => el.media !== undefined);
  const first = plain.find((el) => !el.hidden) ?? plain[0];
  const media = first ? play.media.find((m) => m.id === first.media) : undefined;
  return media?.file ?? null;
}

const esc = (text: string) =>
  String(text).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch] as string);

// lucide icons as the wireframe rendered them (lucide-react output).
const ICON_PLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
const ICON_CHECK = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-check" aria-hidden="true"><path d="M20 6 9 17l-5-5"></path></svg>';
const ICON_LOG_OUT = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-log-out" aria-hidden="true"><path d="m16 17 5-5-5-5"></path><path d="M21 12H9"></path><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path></svg>';
const ICON_TIMER_OFF = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-timer-off" aria-hidden="true"><path d="M10 2h4"></path><path d="M4.6 11a8 8 0 0 0 1.7 8.7 8 8 0 0 0 8.7 1.7"></path><path d="M7.4 7.4a8 8 0 0 1 10.3 1 8 8 0 0 1 .9 10.2"></path><path d="m2 2 20 20"></path><path d="M12 12v-2"></path></svg>';
export const ICON_MAXIMIZE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 3 21 3 21 9"></polyline><polyline points="9 21 3 21 3 15"></polyline><line x1="21" x2="14" y1="3" y2="10"></line><line x1="3" x2="10" y1="21" y2="14"></line></svg>';

/** The action the cover's buttons fire: the host opens the rules dialog on it. */
export const SIM_OPEN_ACTION = "sim-open";

/**
 * The core's defaults of the cover: zero specificity, so any rule of the template wins (П4в-3). The look of the
 * cover the wireframe approved, the one `default` repeats in its `styles/theme.css`.
 */
export const SIM_COVER_DEFAULTS =
  ":where(.tb-sim-cover){position:relative;width:100%;max-width:960px;border:1px solid var(--ou-border-soft);border-radius:var(--ou-radius-m);overflow:hidden;background:var(--ou-bg-surface-2)}"
  + ":where(.tb-sim-cover__shot){display:block;width:100%;height:auto;filter:blur(2px);transform:scale(1.02)}"
  + ":where(.tb-sim-cover__blank){display:block;width:100%;aspect-ratio:16/10}"
  + ":where(.tb-sim-cover__veil){position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:var(--ou-space-4);padding:var(--ou-space-4);background:color-mix(in srgb, var(--ou-bg-page) 60%, transparent)}"
  + ":where(.tb-sim-cover__done){display:flex;flex-direction:column;align-items:center;gap:var(--ou-space-4)}"
  + ":where(.tb-sim-cover__title){margin:0;font:var(--ou-text-heading-l);color:var(--ou-fg-default);text-align:center}"
  + ":where(.tb-sim-cover__note){font:var(--ou-text-body-s);color:var(--ou-fg-muted)}";

/** Options of {@link renderSimCover}. */
export interface SimCoverOptions {
  /** Where the run stands. */
  state: SimCoverState;
  /** URL of the first scene's image; `null` — a plain surface instead. */
  shotUrl: string | null;
  /** The test lets the learner change the answer: a finished run offers «Пройти заново». */
  retake: boolean;
  /** Read-only screen (review, a locked section): no buttons at all. */
  readonly?: boolean;
}

/**
 * The cover markup for the `question-interaction` slot.
 *
 * Not started — «Пройти» and «Задание выполняется на весь экран»; finished — an IconBadge in the
 * outcome's tone and a heading. The cover tells WHETHER the run is over, not how it went: the
 * verdict is the common banner after «Принять» and the sub-block «Практические задания» of the test's
 * results, by the test's rules of showing results (step П4в).
 */
export function renderSimCover(options: SimCoverOptions): string {
  const { state, shotUrl, retake, readonly = false } = options;
  const shot = shotUrl
    ? `<img class="tb-sim-cover__shot" src="${esc(shotUrl)}" alt="">`
    : `<div class="tb-sim-cover__blank"></div>`;
  const button = (variant: "primary" | "secondary", size: "l" | "m", label: string, icon = "") =>
    `<button type="button" class="ou-btn ou-btn--${variant} ou-btn--${size}" data-action="${SIM_OPEN_ACTION}">${icon ? `<span class="ou-btn__ico">${icon}</span>` : ""}<span>${label}</span></button>`;
  const finished = (tone: "success" | "warning", icon: string, title: string, withRetake: boolean) =>
    `<div class="tb-sim-cover__done"><span class="ou-iconbadge ou-iconbadge--${tone} ou-iconbadge--l">${icon}</span><h2 class="tb-sim-cover__title">${title}</h2>${withRetake && !readonly ? button("secondary", "m", "Пройти заново") : ""}</div>`;

  let veil: string;
  if (state === "fresh") {
    veil = (readonly ? "" : button("primary", "l", "Пройти", ICON_PLAY))
      + `<span class="tb-sim-cover__note">Задание выполняется на весь экран</span>`;
  } else if (state === "done") {
    veil = finished("success", ICON_CHECK, "Задание выполнено", retake);
  } else if (state === "exited") {
    veil = finished("warning", ICON_LOG_OUT, "Выход досрочно: задание не выполнено", retake);
  } else {
    veil = finished("warning", ICON_TIMER_OFF, "Время вышло: задание не выполнено", retake);
  }
  return `<style data-tb-sim-defaults="cover">${SIM_COVER_DEFAULTS}</style>`
    + `<div class="tb-sim-cover" data-testid="sim-cover" data-sim-state="${state}">${shot}<div class="tb-sim-cover__veil">${veil}</div></div>`;
}

/** The rules dialog, as text: the hosts put it into their own dialog markup. */
export interface SimRules {
  title: string;
  description: string;
  items: string[];
}

const PENALTY_WORDS: Array<[keyof SimPenalties, string]> = [
  ["miss", "клики мимо действий экрана"],
  ["blocked", "действия, которые система не даёт выполнить"],
  ["wrongValue", "неверные значения в полях"],
  ["detour", "лишние действия в стороне от задания"],
  ["trap", "ошибочные действия с последствиями"],
];

/**
 * A wrong console command is priced as `blocked`, so with a console in the scenario the rules name
 * commands in that line too: a learner typing into a terminal does not read «действия» as lines.
 */
const BLOCKED_WITH_CONSOLE = "действия и команды, которые система не даёт выполнить";

function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

function duration(seconds: number): string {
  if (seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} ${plural(minutes, "минута", "минуты", "минут")}`;
  }
  if (seconds < 60) return `${seconds} ${plural(seconds, "секунда", "секунды", "секунд")}`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes} мин ${rest} с`;
}

/**
 * The line of the rules of a run that is not graded, with «Я закончил» on (П4б-7; sim-scenario-learner.html, 3.8).
 * It names the button by the word the participant sees on the panel — the test's label `sim.panel.declare`, else the
 * template's or the core's («Я закончил») — so the rules never point at a button that is not there (card 3.10,
 * plan PLAN_sim_p4v_stand_fixes.md, И-2).
 *
 * @param labels the resolved labels of the test; absent — the defaults
 */
export function simDeclareLine(labels?: Readonly<Record<string, string>> | null): string {
  return `Когда закончите, нажмите «${simLabel(labels, "sim.panel.declare")}» на панели.`;
}

/** The last line of the rules in the full profile (sim-scenario-learner.html, 3.9). */
export const SIM_RECORDED_LINE = "Ваши действия в задании записываются для анализа.";

/**
 * The rules «Пройти» shows, built from the scenario's settings and the scoring of the question in
 * this test (path of the learner 5.2). Only what is true is said: no limit — no line about time,
 * no penalty for a kind of mistake — it is not named, hints off — no line about hints.
 *
 * Step П4 (П4-13; sim-scenario-learner.html, 3.7): under the axes model the rules say what the score
 * is made of, name only the penalties of accuracy (clicks past the screen and extra steps lengthen the
 * path instead — decision 57), warn that a much longer path is not counted when a threshold applies,
 * and give the time norm when time counts. No step numbers: the limit depends on the route and would
 * give the key away.
 *
 * Step П4б (П4б-7, П4б-14; sim-scenario-learner.html, 3.8): a run the test does not grade — the test uses
 * the scenario as a simulation (`scoring.graded === false`) or the scenario has no goal — has no line
 * about the score, the hint costs nothing, an early exit is not «counted as not done», and, when
 * «Я закончил» is on, a line says how to finish.
 *
 * Steps П2 and П5 (PLAN_sim_trace.md, П2-10; sim-scenario-learner.html, 3.9): in the full profile — the web, or a
 * package with telemetry — the player writes the trace, and the last line says so. No separate consent.
 *
 * @param scenario the scenario of the question
 * @param penalties the resolved penalties of the question in this test; `null` — unknown, the
 *   line about the score is left out rather than guessed
 * @param scoring the resolved scoring of the question in this test; absent or penalties — the rules
 *   of the penalties model
 * @param profile `recorded` — the run's actions are written (the full profile); `labels` — the resolved labels of the
 *   test, so the line about the end of the task names the button as the panel does (card 3.10)
 * @returns The rules; for a scenario that cannot be read — its reason as the only line, so the
 *   host shows it instead of failing (the player then says the same).
 */
export function simRules(
  scenario: ScenarioInput | PlayableScenario,
  penalties: SimPenalties | null,
  scoring?: SimScoringInput | null,
  profile?: { recorded?: boolean; labels?: Readonly<Record<string, string>> | null } | null,
): SimRules {
  let play: PlayableScenario;
  try {
    play = playable(scenario);
  } catch {
    return { title: "Практическое задание", description: "", items: [unplayableReason(scenario)] };
  }
  const settings = play.settings;
  const items = ["Задание откроется на весь экран. Выполните действия в окне системы так, как делаете это в работе."];
  const limit = typeof settings.limitSeconds === "number" && settings.limitSeconds > 0 ? settings.limitSeconds : null;
  if (limit !== null) {
    items.push(`На задание отводится ${duration(limit)}. Таймер — на панели над окном системы; когда время выйдет, задание завершится.`);
  }
  const byAxes = scoring?.model === "axes";
  // П4б-2: the run is judged when the test grades it and the scenario has a goal.
  const graded = judgesRun(play, scoring);
  if (penalties && graded) {
    const hasConsole = (play.consoles?.length ?? 0) > 0;
    const words = (key: keyof SimPenalties, text: string) => (key === "blocked" && hasConsole ? BLOCKED_WITH_CONSOLE : text);
    if (byAxes) items.push(...axesRules(play, penalties, scoring, words));
    else {
      const named = PENALTY_WORDS.filter(([key]) => penalties[key] > 0).map(([key, text]) => words(key, text));
      if (named.length > 0) {
        // Через точку с запятой: у части названий своя запятая внутри («действия, которые …»).
        items.push(`Балл снижают: ${named.join("; ")}.`);
      }
    }
  }
  // A run that is not graded: the rules say nothing about the score or about a run being counted.
  if (settings.hints?.enabled !== false) {
    const after = settings.hints?.afterStalls ?? 3;
    const hintCosts = graded && penalties ? penalties.hint > 0 : false;
    items.push(`После ${after} ${plural(after, "лишнего шага", "лишних шагов", "лишних шагов")} подряд появится подсказка.${hintCosts ? " Подсказка тоже снижает балл." : ""}`);
  }
  // П4б-6, П4б-7: «Я закончил» is open only in a run that is not graded.
  if (!graded && settings.finishButton !== false) items.push(simDeclareLine(profile?.labels));
  items.push(graded
    ? "Выйти досрочно можно кнопкой на панели. Задание тогда будет засчитано как невыполненное."
    : "Выйти досрочно можно кнопкой на панели.");
  if (profile?.recorded === true) items.push(SIM_RECORDED_LINE);
  return { title: "Практическое задание", description: play.meta?.title ?? "", items };
}

/** The lines about the score under the axes model (step П4), in the order of the wireframe 3.7. */
function axesRules(
  play: PlayableScenario,
  penalties: SimPenalties,
  scoring: SimScoringInput | null | undefined,
  words: (key: keyof SimPenalties, text: string) => string,
): string[] {
  const lines: string[] = [];
  // A path is judged only when there are routes to judge it by (table 2.4).
  const path = scoring?.axes?.efficiency !== false && play.routes.length > 0;
  const norm = typeof play.settings.normSeconds === "number" && play.settings.normSeconds > 0 ? play.settings.normSeconds : null;
  const time = scoring?.axes?.time === true && norm !== null;
  const parts = ["достигнута ли цель", ...(path ? ["насколько короток путь к ней"] : []), "сколько было ошибок", ...(time ? ["сколько ушло времени"] : [])];
  lines.push(`Балл учитывает, ${parts.slice(0, -1).join(", ")} и ${parts.at(-1)}.`);
  // Accuracy leaves the misses and the detours out (decision 57): they lengthen the path instead.
  const named = PENALTY_WORDS.filter(([key]) => key !== "miss" && key !== "detour" && penalties[key] > 0).map(([key, text]) => words(key, text));
  if (named.length > 0) {
    lines.push(`Балл снижают: ${named.join("; ")}.${path ? " Клики мимо действий экрана и лишние шаги удлиняют путь — это тоже снижает балл." : ""}`);
  } else if (path) {
    lines.push("Клики мимо действий экрана и лишние шаги удлиняют путь — это снижает балл.");
  }
  if (time) lines.push(`Балл снижается, если задание займёт больше ${duration(norm!)}.`);
  if (path && typeof scoring?.minEfficiency === "number") lines.push("Если путь окажется намного длиннее нужного, задание не будет засчитано.");
  return lines;
}

/**
 * The built-in rules window: the DS modal, as in the wireframe. `data-action` marks the two buttons the host
 * listens to. Step П4в (П4в-9): both hosts show it when the test's template has no `sim.dialog` layout — the
 * template's layout draws the window otherwise (`shared/template/sim-chrome.simRulesDialogView`); the start
 * button is a label of the test either way.
 *
 * @param rules the rules of the scenario in this test ({@link simRules})
 * @param labels the resolved labels of the test; absent — the defaults
 */
export function renderSimRulesDialog(rules: SimRules, labels?: Readonly<Record<string, string>> | null): string {
  const items = rules.items.map((item) => `<li>${esc(item)}</li>`).join("");
  return `<div class="ou-modal-root tb-sim-modal" role="dialog" aria-modal="true" aria-labelledby="tb-sim-rules-title" style="position:fixed;inset:0;z-index:2147482000;display:flex;align-items:center;justify-content:center">
  <div class="ou-modal__backdrop"></div>
  <div class="ou-modal ou-modal--m">
    <div class="ou-modal__head"><div class="ou-modal__head-text"><p class="ou-modal__title" id="tb-sim-rules-title">${esc(rules.title)}</p>${rules.description ? `<p class="ou-modal__desc">${esc(rules.description)}</p>` : ""}</div></div>
    <div class="ou-modal__body"><ul class="ou-list--bulleted tb-sim-rules" style="margin:0;display:flex;flex-direction:column;gap:var(--ou-space-2)">${items}</ul></div>
    <div class="ou-modal__foot"><button type="button" class="ou-btn ou-btn--secondary ou-btn--m" data-action="sim-cancel">Отмена</button><button type="button" class="ou-btn ou-btn--primary ou-btn--m" data-action="sim-start"><span class="ou-btn__ico">${ICON_MAXIMIZE}</span><span>${esc(simLabel(labels, "sim.rules.start"))}</span></button></div>
  </div>
</div>`;
}

/**
 * Does a new run replace the stored one? (techdebt №7, owner decision 2026-10-08)
 *
 * Running a scenario again is the test's «менять ответ» rule, and the LAST run counts — except an
 * early exit: leaving a re-run half way must not wipe out a run the learner had finished. A timeout
 * is a real finish and counts. With nothing finished before, any run is recorded.
 *
 * @param previous the stored answer (full web result or compact package cell)
 * @param next the run that just ended
 */
export function simRunReplaces(previous: unknown, next: unknown): boolean {
  if (simCoverState(next) !== "exited") return true;
  const before = simCoverState(previous);
  return before === "fresh" || before === "exited";
}
