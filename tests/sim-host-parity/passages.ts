/**
 * @module tests/sim-host-parity/passages
 * @description «Сценарий в ИС», техдолг №4: набор прохождений паритета (записка
 * `docs/handoff/HANDOFF-2026-10-08-sim-host-parity.md`, раздел 4) и язык их шагов (9.6).
 *
 * Шаг — ровно одно действие участника; заставки и страницы адаптер сам не пролистывает. Опорные
 * проверки (`check`) смотрят на снимок ПАКЕТА: паритет утверждает «одинаково», а они — «верно»,
 * иначе хосты, сломанные одинаково, дали бы зелёный тест.
 */
import type { FixtureOptions } from "./fixture";
import { T_A, T_B, T_S } from "./fixture";
import type { SimRunKind } from "../helpers/sim-runs";
import type { StepSnapshot, FinalSnapshot } from "./snapshot";
import type { KnownId } from "./known-divergences";

export type Step =
  | { do: "start" }
  | { do: "pick"; item: Item }
  | { do: "next" }
  | { do: "answer"; qid: string; correct: boolean }
  | { do: "finishReview" }
  | { do: "sectionContinue" }
  /** `expect` — the outcome the run must end with when the test's overrides change it (step П4б). */
  | { do: "sim"; run: SimRunKind; expect?: string }
  /** Step П4в: the scenario of an ordinary section — «Пройти» on the cover, then «Старт» in the rules window. */
  | { do: "simOpen" }
  /** «Принять» on the question screen, without «Далее»: the verdict banner is read after it (L8). */
  | { do: "submit" }
  | { do: "finish" }
  | { do: "reload" }
  | { do: "resume" }
  | { do: "check"; what: string; test: (pkg: StepSnapshot) => boolean }
  /** Meaning check on the PACKAGE's reported result; placed after the `finish` step. */
  | { do: "checkFinal"; what: string; test: (pkg: FinalSnapshot) => boolean }
  /** Step П4в: meaning check on the run cards of the PACKAGE's results screen; placed after `finish`. */
  | { do: "checkCards"; what: string; test: (cards: SimCardLike[] | null) => boolean };

/** The fields of a run card (`shared/sim/run-card`) the anchors read. */
export interface SimCardLike {
  title: string;
  statusLabel: string;
  passClass: string;
  graded: boolean;
  percent?: number;
  rows: Array<{ label: string; value: string; note?: string; total?: boolean }>;
}

/** A hub item: topics A, B, S (step П4в) and the two scenario items. */
export type Item = "A" | "B" | "S" | "SC1" | "SC2";

export interface Passage {
  name: string;
  options: FixtureOptions;
  steps: Step[];
  /**
   * Divergences awaiting the owner's decision that this passage is expected to show
   * (`known-divergences.ts`). Every passage with a reload shows Г6.
   */
  known?: KnownId[];
}

/** A topic answered through: pick, both questions, the section-results screen when shown. */
function topic(item: "A" | "B", correct: boolean, sectionResults = true, review = false): Step[] {
  const [q1, q2] = item === "A" ? ["qa1", "qa2"] : ["qb1", "qb2"];
  return [
    { do: "pick", item },
    { do: "answer", qid: q1, correct },
    { do: "answer", qid: q2, correct },
    // «Менять ответ» opens the review screen before the section ends (PRD-19 block D).
    ...(review ? [{ do: "finishReview" } as Step] : []),
    ...(sectionResults ? [{ do: "sectionContinue" } as Step] : []),
  ];
}

const scenario = (run: SimRunKind, item: "SC1" | "SC2" = "SC1", expect?: string): Step[] => [
  { do: "pick", item },
  { do: "sim", run, ...(expect ? { expect } : {}) },
];

/** Anchor on the package's report: the first scenario item (`scenario:scenario-1-N`). */
const scenarioResult = (what: string, test: (item: FinalSnapshot["items"][number]) => boolean): Step => ({
  do: "checkFinal",
  what,
  test: (f) => {
    const item = f.items.find((i) => i.key.startsWith("scenario:scenario-1"));
    return !!item && test(item);
  },
});

/** Step П4в: anchor on the first run card of the package's results screen (scenario item 1 of the hub). */
const firstCard = (what: string, test: (card: SimCardLike, all: SimCardLike[]) => boolean): Step => ({
  do: "checkCards",
  what,
  test: (cards) => !!cards && cards.length > 0 && test(cards[0], cards),
});

const labelsOf = (card: SimCardLike) => card.rows.map((r) => r.label);

export function passages(): Passage[] {
  return [
    {
      name: "1. тема пройдена — зависимый сценарий открылся; перезагрузки в хабе и внутри темы",
      options: {},
      known: ["Г6"],
      steps: [
        { do: "start" },
        { do: "check", what: "сценарий 1 заперт до темы А", test: (p) => p.screen === "hub" && /scenario-1[^"]*"[^>]*data-router-locked="true"/.test(p.hub ?? "") },
        ...topic("A", true),
        { do: "check", what: "сценарий 1 открыт после успешной темы А", test: (p) => p.screen === "hub" && !/scenario-1[^"]*"[^>]*data-router-locked/.test(p.hub ?? "") },
        { do: "reload" },
        { do: "resume" },
        ...scenario("success"),
        { do: "pick", item: "B" },
        { do: "answer", qid: "qb1", correct: true },
        { do: "reload" },
        { do: "resume" },
        { do: "answer", qid: "qb2", correct: true },
        { do: "sectionContinue" },
        { do: "check", what: "«Завершить» доступна", test: (p) => p.footer?.finishEnabled === true },
        { do: "finish" },
      ],
    },
    {
      name: "2. тема провалена — сценарий «Недоступен», «Завершить» доступна",
      options: {},
      steps: [
        { do: "start" },
        ...topic("A", false),
        { do: "check", what: "сценарий 1 заперт после провала темы А", test: (p) => /scenario-1[^"]*"[^>]*data-router-locked="true"/.test(p.hub ?? "") },
        ...topic("B", true),
        { do: "check", what: "недостижимое не ждут: «Завершить» доступна", test: (p) => p.footer?.finishEnabled === true },
        { do: "finish" },
        { do: "checkFinal", what: "тема А провалена, тема Б пройдена", test: (f) => f.items[0]?.passed === false && f.items[2]?.passed === true },
      ],
    },
    ...(["success", "partial", "fail", "exited", "timeout", "scroll"] as SimRunKind[]).map((run) => ({
      name: `3. сценарий: ${run}`,
      options: {},
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario(run),
        ...topic("B", true),
        { do: "finish" },
        run === "success"
          ? scenarioResult("полное выполнение засчитано целиком", (s) => s.earned === 1 && s.passed === true)
          : run === "scroll"
            ? scenarioResult("выполнение с прокруткой списка засчитано целиком", (s) => s.earned === 1 && s.passed === true)
          : run === "partial"
            ? scenarioResult("частичное засчитано долей и ниже порога 80%", (s) => s.earned > 0 && s.earned < 1 && s.passed === false)
            : scenarioResult(`исход «${run}» не даёт баллов и не проходит порог`, (s) => s.earned === 0 && s.passed === false),
      ] as Step[],
    })),
    {
      name: "3. сценарий: partial при выключенном «Засчитывать частичное»",
      options: { countPartial: false },
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario("partial"),
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("частичное не засчитано: ноль баллов", (s) => s.earned === 0 && s.passed === false),
      ],
    },
    {
      name: "4. повторный прогон: досрочный выход не затирает завершённый прогон",
      options: { allowAnswerChange: true },
      known: ["Г6"],
      steps: [
        { do: "start" },
        ...topic("A", true, true, true),
        ...scenario("success"),
        { do: "check", what: "завершённый сценарий отмечен в хабе", test: (p) => /scenario-1[^"]*"[^>]*data-router-status="completed"/.test(p.hub ?? "") },
        ...scenario("exited"),
        { do: "reload" },
        { do: "resume" },
        ...topic("B", true, true, true),
        { do: "finish" },
        scenarioResult("после досрочного выхода остался прежний успех", (s) => s.earned === 1 && s.passed === true),
      ],
    },
    {
      name: "4. повторный прогон: истечение времени затирает завершённый прогон",
      options: { allowAnswerChange: true },
      steps: [
        { do: "start" },
        ...topic("A", true, true, true),
        ...scenario("success"),
        ...scenario("timeout"),
        ...topic("B", true, true, true),
        { do: "finish" },
        scenarioResult("истечение времени затёрло прежний успех", (s) => s.earned === 0 && s.passed === false),
      ],
    },
    {
      name: "5. «все обязательные пройдены»: провал сценария окончательный",
      options: { completionPolicy: "all_required_passed" },
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario("fail"),
        ...topic("B", true),
        { do: "check", what: "окончательный провал не держит «Завершить»", test: (p) => p.footer?.finishEnabled === true },
        { do: "finish" },
      ],
    },
    {
      name: "5. «все обязательные пройдены»: провал сценария повторяемый",
      options: { completionPolicy: "all_required_passed", allowAnswerChange: true },
      known: ["Г6"],
      steps: [
        { do: "start" },
        ...topic("A", true, true, true),
        ...scenario("fail"),
        ...topic("B", true, true, true),
        { do: "check", what: "повторяемый провал держит «Завершить»", test: (p) => p.footer?.finishEnabled === false },
        { do: "reload" },
        { do: "resume" },
        ...scenario("success"),
        { do: "check", what: "после успешного повтора «Завершить» доступна", test: (p) => p.footer?.finishEnabled === true },
        { do: "finish" },
        scenarioResult("повтор исправил провал", (s) => s.earned === 1 && s.passed === true),
      ],
    },
    {
      // Owner's decision 2026-10-08 (N1): a run cut by a reload is not continued — back to the hub,
      // the item «Не начат», the participant starts it from its card.
      name: "6. перезагрузка внутри сценария: прогон не засчитан, пункт запускается заново",
      options: {},
      known: ["Г6"],
      steps: [
        { do: "start" },
        ...topic("A", true),
        { do: "pick", item: "SC1" },
        { do: "reload" },
        { do: "resume" },
        { do: "check", what: "после перезагрузки внутри сценария — хаб, пункт «Не начат»", test: (p) => p.screen === "hub" && /scenario-1[^"]*"[^>]*data-router-status="notStarted"/.test(p.hub ?? "") },
        ...scenario("success"),
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("после повторного запуска сценарий засчитан", (s) => s.earned === 1 && s.passed === true),
      ],
    },
    {
      name: "7. без экрана итогов раздела: исход пункта всё равно фиксируется",
      options: { showSectionResults: false },
      known: ["Г6"],
      steps: [
        { do: "start" },
        ...topic("A", false, false),
        { do: "check", what: "сценарий 1 заперт после провала темы А без экрана итогов", test: (p) => /scenario-1[^"]*"[^>]*data-router-locked="true"/.test(p.hub ?? "") },
        { do: "reload" },
        { do: "resume" },
        ...topic("B", true, false),
        { do: "finish" },
        { do: "checkFinal", what: "тема А провалена, тема Б пройдена", test: (f) => f.items[0]?.passed === false && f.items[2]?.passed === true },
      ],
    },
    {
      // The 2026-10-08 acceptance found «the last section» counted by DELIVERY order: the web promised
      // «Завершить тест» on the section-results screen of the topic last in delivery, though in a
      // router the hub always comes next. Only a TOPIC last in delivery, closed through its review
      // screen («Завершить раздел» — «менять ответ» puts it there), takes that path.
      name: "8. тема последняя в выдаче: после её итогов — хаб, а не завершение теста",
      options: { topicLast: true, allowAnswerChange: true },
      steps: [
        { do: "start" },
        ...topic("A", true, true, true),
        ...scenario("success"),
        { do: "pick", item: "B" },
        { do: "answer", qid: "qb1", correct: true },
        { do: "answer", qid: "qb2", correct: true },
        { do: "finishReview" },
        {
          do: "check",
          what: "итоги последней в выдаче темы ведут в хаб («Продолжить»), не завершают тест",
          test: (p) => p.screen === "section-results" && (p.sectionResult as { continueLabel?: string } | null)?.continueLabel === "Продолжить",
        },
        { do: "sectionContinue" },
        { do: "check", what: "после итогов темы — хаб", test: (p) => p.screen === "hub" },
        { do: "finish" },
      ],
    },
    {
      // Г5: the item has its own limit (2 min) under the test's 5-minute scenario limit. The run is
      // bounded by the item's section clock (user-journey.md 5.9 «Лимит времени теста и раздела»).
      name: "9. у пункта-сценария свой лимит времени: плеер ограничен остатком раздела",
      options: { scenarioTimeLimitMinutes: 2 },
      steps: [
        { do: "start" },
        ...topic("A", true),
        { do: "pick", item: "SC1" },
        {
          do: "check",
          what: "плеер ограничен остатком лимита пункта (2 мин), а не лимитом сценария (5 мин)",
          test: (p) => p.screen === "scenario" && p.mount !== null && p.mount.limitSeconds !== null && p.mount.limitSeconds <= 120 && p.mount.limitSeconds > 100,
        },
        { do: "sim", run: "success" },
        ...topic("B", true),
        { do: "finish" },
      ],
    },
    {
      // Г1: topic A asks for 3 questions, its bank holds 2. Both hosts deliver the 2 there are, and the
      // hub card states the DELIVERED number (owner's decision 2026-10-08).
      name: "10. банк темы меньше заданного числа вопросов: карточка хаба",
      options: { shortBankTopicA: true },
      steps: [
        { do: "start" },
        {
          do: "check",
          what: "на карточке темы А — выданные 2 вопроса, а не заданные 3",
          // Within topic A's card only: topic B's card also reads «2 вопроса».
          test: (p) => (/data-topic-id="topic-a"[\s\S]*?<\/button>/.exec(p.hub ?? "")?.[0] ?? "").includes('router-topic-card__chip">2 вопроса<'),
        },
        ...topic("A", true),
        ...scenario("success"),
        ...topic("B", true),
        { do: "finish" },
      ],
    },
    // Step П4 (plan, section 6): the same passages graded by axes — the share of the price is
    // Р × Э × Т × В on both hosts. Reference scenario: optimum 9.08 (the wheel to the row costs the same as
    // Tab to it), threshold 70 %. The run is measured against its own route,
    // «Создать» by the button — 9.58: the mouse run costs 10.71, the keyboard one 12.08.
    {
      name: "12. по осям: успех кнопкой — балл произведением осей",
      options: { simModel: "axes" },
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario("success"),
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("балл — доля по осям, ниже 1 и выше 0", (s) => s.earned > 0.89 && s.earned < 0.9),
        firstCard("карточка: цель достигнута, оценка по осям, строка «Итог»", (c, all) =>
          c.statusLabel === "Цель достигнута" && c.graded && c.passClass === "is-pass" &&
          labelsOf(c).includes("Итог") && all.some((x) => x.statusLabel === "Не выполнено")),
      ],
    },
    {
      name: "12. по осям: успех через меню ниже порога — ноль, исход прогона «успех»",
      options: { simModel: "axes" },
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario("menu"),
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("путь ниже порога эффективности: балл 0", (s) => s.earned === 0 && s.passed === false),
        firstCard("карточка ниже порога: «Задание не засчитано», 0 %", (c) =>
          c.statusLabel === "Задание не засчитано" && c.percent === 0 && c.passClass === "is-fail"),
      ],
    },
    {
      name: "12. по осям: успех и перезагрузка в хабе — оси из suspend_data",
      options: { simModel: "axes" },
      known: ["Г6"],
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario("keyboard"),
        { do: "reload" },
        { do: "resume" },
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("после перезагрузки балл тот же, что в сессии", (s) => s.earned > 0.79 && s.earned < 0.8),
        firstCard("после перезагрузки карточка собрана из ячейки: цель достигнута, маршрут узнан", (c) =>
          c.statusLabel === "Цель достигнута" && labelsOf(c).includes("Маршрут") && labelsOf(c).includes("Итог")),
      ],
    },
    {
      name: "12. по осям: частичное при выключенном «Засчитывать частичное» — ноль",
      options: { simModel: "axes", countPartial: false },
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario("partial"),
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("частичное не засчитано: ноль баллов", (s) => s.earned === 0 && s.passed === false),
      ],
    },
    ...(["keyboard", "menu"] as SimRunKind[]).map((run) => ({
      // Stage Э6: focus steps, menu levels and keyed values travel through both hosts — the web
      // replays the posted protocol, the package encodes it for the LMS — and grade the same.
      name: `11. сценарий ${run === "keyboard" ? "только с клавиатуры" : "через меню «Файл»"}: засчитан целиком`,
      options: {},
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario(run),
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("прогон засчитан целиком", (s) => s.earned === 1 && s.passed === true),
      ] as Step[],
    })),
    // Step П4б (plan, section 6): the test decides. The same scenario with a goal, used by the test as a
    // simulation: the goal is not judged, the run ends with its finale, «Я закончил» or «Провал», and the item
    // brings no points on either host.
    ...([
      ["success", "финал"],
      ["declared", "«Я закончил»"],
      ["trap", "«Провал»"],
    ] as Array<[SimRunKind, string]>).map(([run, label]) => ({
      name: `13. как симуляция: ${label} — прогон не оценивается`,
      options: { simGraded: false },
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario(run),
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("пункт-симуляция баллов не приносит", (s) => s.earned === 0 && s.possible === 0),
        firstCard("прогон без оценки: «Без оценки», без полосы, строка «Финал»", (c) =>
          c.statusLabel === "Без оценки" && !c.graded && labelsOf(c).includes("Финал")),
      ] as Step[],
    })),
    {
      name: "14. переопределённая критичность: частичное становится провалом",
      options: { simChecks: { "check-4": { critical: true } } },
      steps: [
        { do: "start" },
        ...topic("A", true),
        ...scenario("partial", "SC1", "fail"),
        ...topic("B", true),
        { do: "finish" },
        scenarioResult("критичная в тесте проверка провалена: ноль баллов", (s) => s.earned === 0 && s.passed === false),
      ],
    },
    // Step П4в, task 1 (baseline before the player loses its result window): a scenario inside an ordinary
    // section is fixed by «Принять» like any question, and with «Показывать правильные ответы» both hosts already
    // print the common verdict banner by the run's share of the price; a run the test does not grade gets none.
    ...([
      ["success", {}, { tone: "success", title: "Правильно!" }],
      ["partial", {}, { tone: "warning", title: "Частично правильно" }],
      ["fail", {}, { tone: "error", title: "Неверно" }],
      ["success", { simGraded: false }, null],
    ] as Array<[SimRunKind, FixtureOptions, { tone: string; title: string } | null]>).map(([run, extra, banner]) => ({
      name: `15. сценарий в разделе, ${extra.simGraded === false ? "как симуляция" : run}: ${banner ? `баннер «${banner.title}»` : "баннера нет"} после «Принять»`,
      options: { simSection: true, showCorrectAnswers: true, ...extra },
      steps: [
        { do: "start" },
        { do: "pick", item: "S" },
        { do: "simOpen" },
        { do: "sim", run },
        { do: "check", what: "после прогона — снова экран вопроса, баннера ещё нет", test: (p) => p.screen === "question" && p.banner === null },
        { do: "submit" },
        {
          do: "check",
          what: banner ? `баннер «${banner.title}»` : "баннера нет",
          test: (p) => p.screen === "question" && JSON.stringify(p.banner) === JSON.stringify(banner),
        },
      ] as Step[],
    })),
  ];
}

/** Key of an item in one fixture instance. */
export function keyOf(item: Item, sc1: string, sc2: string): string {
  return item === "A" ? T_A : item === "B" ? T_B : item === "S" ? T_S : item === "SC1" ? sc1 : sc2;
}
