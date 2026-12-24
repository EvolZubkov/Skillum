/**
 * @module tests/scorm-session-recovery
 * @description Восстановление прерванного прогона в SCORM-пакете: что рантайм делает, встретив
 * сохранённый прогон, завершённые попытки или ничего.
 *
 * Проверяется ИСХОДНЫЙ `determineRecovery` рантайма. Прежняя версия файла пересказывала его
 * логику на TypeScript и потому не поймала бы ни одной регрессии в самом пакете (PRD-36, риск
 * «модули состояния не покрыты»): реплика оставалась зелёной независимо от того, что происходит
 * в `sessionRecovery.js`. Вместе с ней ушли ещё три блока таких же реплик (сохранение попытки,
 * beforeunload, склейка APP_URL) — ни один из них не исполнял продуктовый код и ни одной строки
 * покрытия не давал.
 *
 * Правила, которые файл охраняет (см. шапку `sessionRecovery.js`):
 *   - без таймера прерванный прогон восстанавливается с того же вопроса;
 *   - с таймером — только если якорь активного времени PRD-20 позволяет восстановить остаток;
 *   - адаптивный режим прогон не восстанавливает никогда, показывает последнюю попытку;
 *   - возраст прогона судит только срок возврата теста (PRD-74): без срока прогон живёт, пока
 *     действует назначение; просроченный прогон и прогон, который нельзя возобновить, ЗАКРЫВАЮТСЯ
 *     (close_attempt), а не стираются; счётная попытка без следа закрывается нулём;
 *   - режим маршрутизатора восстанавливает секционный чекпоинт, а не позицию в вопросах.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { isReturnTermExpired } from "../shared/attempt/return-term";
import { aggregateStandardResult } from "../shared/scoring/aggregate";

const src = readFileSync(
  resolve(process.cwd(), "server/scorm/template/app/utils/scorm/sessionRecovery.js"),
  "utf8",
);

type Recovery = {
  action: string;
  reason: string;
  noProgress?: boolean;
  session?: any;
  attempt?: any;
};

interface RuntimeEnv {
  /** `suspend_data` as the runtime would have parsed it. */
  suspend: unknown;
  /** The baked TEST_DATA of the package under test. */
  TEST_DATA: unknown;
  /** PRD-20 active-time anchor, or null when absent/tampered. */
  anchor?: unknown;
  /** `cmi.total_time` in seconds, or null when unreadable. */
  totalSec?: number | null;
  /** Portal clock of the runtime (`nowIso`); absent = the runtime has none and uses the machine's. */
  now?: string;
  /** Receives the console lines the runtime writes. */
  log?: (line: string) => void;
}

function determineRecoveryIn(env: RuntimeEnv): Recovery {
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const factory = new Function(
    "TEST_DATA",
    "state",
    "readSuspendObj",
    "readTimerAnchor",
    "readTotalTimeSec",
    "writeSuspendObj",
    "nowIso",
    "console",
    `${src}\nreturn determineRecovery;`,
  );
  return factory(
    env.TEST_DATA,
    {},
    () => env.suspend,
    () => env.anchor ?? null,
    () => (env.totalSec === undefined ? null : env.totalSec),
    () => undefined,
    env.now ? () => env.now : undefined,
    { log: (...a: unknown[]) => env.log?.(a.join(" ")) },
  )() as Recovery;
}

const codecSrc = readFileSync(
  resolve(process.cwd(), "server/scorm/template/app/utils/scorm/runState.js"),
  "utf8",
);
// eslint-disable-next-line @typescript-eslint/no-implied-eval
const RS = new Function(`${codecSrc}\nreturn TBRunState;`)() as any;

const LINEAR = { mode: "standard", timeLimitMinutes: null, flowPolicy: { mode: "linear_flat" } };
const TIMED = { mode: "standard", timeLimitMinutes: 30, flowPolicy: { mode: "linear_flat" } };
const ADAPTIVE = { mode: "adaptive", timeLimitMinutes: null, flowPolicy: { mode: "linear_flat" } };
const ROUTER = { mode: "standard", timeLimitMinutes: null, flowPolicy: { mode: "router_by_topics" } };

/** A checkpoint in the PRD-36 format: rows, not question objects. */
const session = (over: Record<string, unknown> = {}) => ({
  at: new Date().toISOString(),
  i: 1,
  dl: "0.0,0.1",
  an: "0,",
  st: "au",
  sh: ",",
  f: {},
  fm: "linear_flat",
  ...over,
});

/** A stored summary of a finished attempt (format 2). */
const summary = (percent: number) => ({
  n: 1,
  at: new Date().toISOString(),
  pc: percent,
  ok: percent >= 60,
  t: [],
});

/** State holding ONE finished attempt: best and last are the same object (`last: 0`). */
const withAttempt = (percent: number, over: Record<string, unknown> = {}) => ({
  v: 2, attemptsUsed: 1, best: summary(percent), last: 0, ...over,
});

describe("determineRecovery: линейный режим без таймера", () => {
  it("прерванный прогон восстанавливается", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session() },
      TEST_DATA: LINEAR,
    });
    expect(r.action).toBe("restore");
    expect(r.session.i).toBe(1);
  });

  it("прогон возрастом в месяц без срока возврата восстанавливается (PRD-74 FR-02)", () => {
    const old = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at: old }) },
      TEST_DATA: LINEAR,
    });
    expect(r.action).toBe("restore");
    expect(r.reason).toBe("restored");
  });

  it("прогон без выданных вопросов равносилен его отсутствию", () => {
    const r = determineRecoveryIn({
      suspend: { attemptsUsed: 0, currentSession: session({ dl: "" }) },
      TEST_DATA: LINEAR,
    });
    expect(r.action).toBe("start_fresh");
    expect(r.reason).toBe("no-session");
  });

  it("без прогона и без попыток тест начинается заново", () => {
    const r = determineRecoveryIn({ suspend: { v: 2, attemptsUsed: 0, best: null }, TEST_DATA: LINEAR });
    expect(r.action).toBe("start_fresh");
    expect(r.reason).toBe("no-session");
    expect(r.noProgress).toBeUndefined();
  });
});

describe("determineRecovery: тест с ограничением времени (PRD-20)", () => {
  it("якорь активного времени позволяет продолжить прогон", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session() },
      TEST_DATA: TIMED,
      anchor: { limitMinutes: 30, baselineTotalSec: 120 },
      totalSec: 300,
    });
    expect(r.action).toBe("restore");
  });

  it("без якоря прогон закрывается, а не стирается (PRD-74 FR-05)", () => {
    const r = determineRecoveryIn({
      suspend: withAttempt(70, { currentSession: session() }),
      TEST_DATA: TIMED,
      anchor: null,
    });
    expect(r.action).toBe("close_attempt");
    expect(r.reason).toBe("anchor-lost");
    expect(r.session.i).toBe(1);
  });

  it("якорь от ДРУГОГО лимита времени не годится: ученик не получает лимит заново", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session() },
      TEST_DATA: TIMED,
      anchor: { limitMinutes: 45, baselineTotalSec: 120 },
      totalSec: 300,
    });
    expect(r.action).toBe("close_attempt");
    expect(r.reason).toBe("anchor-lost");
  });
});

describe("determineRecovery: адаптивный режим", () => {
  it("показывает последнюю попытку, а не лучшую", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 2, best: summary(90), last: summary(50), currentSession: session() },
      TEST_DATA: ADAPTIVE,
    });
    expect(r.action).toBe("show_last_attempt");
    expect(r.reason).toBe("adaptive");
    expect(r.attempt.pc).toBe(50);
  });

  it("без завершённых попыток начинает заново, прогон в работе игнорируется", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 0, best: null, currentSession: session() },
      TEST_DATA: ADAPTIVE,
    });
    expect(r.action).toBe("start_fresh");
  });
});

describe("determineRecovery: режим маршрутизатора", () => {
  it("секционный чекпоинт восстанавливается своим действием", () => {
    const r = determineRecoveryIn({
      suspend: {
        v: 2,
        attemptsUsed: 0,
        best: null,
        currentSession: session({ fm: "router_by_topics" }),
      },
      TEST_DATA: ROUTER,
    });
    expect(r.action).toBe("restore_router");
    expect(r.reason).toBe("router");
  });

  it("чекпоинт линейного прогона в маршрутизаторе не годится", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 0, best: null, currentSession: session({ fm: "linear_flat" }) },
      TEST_DATA: ROUTER,
    });
    expect(r.action).toBe("start_fresh");
    expect(r.reason).toBe("router");
  });
});

const HOUR = 60 * 60 * 1000;
const ago = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

describe("determineRecovery: срок возврата к начатой попытке (PRD-74)", () => {
  const WITH_TERM = (extra: Record<string, unknown> = {}) => ({ ...LINEAR, attemptReturnTermHours: 24, ...extra });

  it("возраст в пределах срока: прогон восстанавливается", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at: ago(23) }) },
      TEST_DATA: WITH_TERM(),
    });
    expect(r.action).toBe("restore");
  });

  it("возраст больше срока: попытка закрывается по сроку, прогон передаётся ветке закрытия", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at: ago(25) }) },
      TEST_DATA: WITH_TERM(),
    });
    expect(r.action).toBe("close_attempt");
    expect(r.reason).toBe("term-expired");
    expect(r.session.dl).toBe("0.0,0.1");
  });

  it("срок побеждает возобновимый таймер: закрытие, а не восстановление", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at: ago(30) }) },
      TEST_DATA: { ...TIMED, attemptReturnTermHours: 24 },
      anchor: { limitMinutes: 30, baselineTotalSec: 120 },
      totalSec: 300,
    });
    expect(r.reason).toBe("term-expired");
  });

  it("возраст считается по часам портала, когда они есть", () => {
    const at = "2026-12-01T10:00:00.000Z";
    const near = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at }) },
      TEST_DATA: WITH_TERM(),
      now: "2026-12-02T09:00:00.000Z",
    });
    const far = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at }) },
      TEST_DATA: WITH_TERM(),
      now: "2026-12-02T11:00:00.000Z",
    });
    expect(near.action).toBe("restore");
    expect(far.action).toBe("close_attempt");
  });

  it("нечитаемое время прогона срок не применяет: нет факта, нет закрытия", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at: "не дата" }) },
      TEST_DATA: WITH_TERM(),
    });
    expect(r.action).toBe("restore");
  });

  it("маршрутизатор: просроченный чекпоинт тоже закрывается", () => {
    const r = determineRecoveryIn({
      suspend: {
        v: 2, attemptsUsed: 1, best: null,
        currentSession: session({ fm: "router_by_topics", at: ago(50) }),
      },
      TEST_DATA: { ...ROUTER, attemptReturnTermHours: 24 },
    });
    expect(r.action).toBe("close_attempt");
    expect(r.reason).toBe("term-expired");
  });

  it("решение с причиной пишется в консоль", () => {
    const lines: string[] = [];
    determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at: ago(25) }) },
      TEST_DATA: WITH_TERM(),
      log: (l) => lines.push(l),
    });
    expect(lines).toContain("Recovery decision: close_attempt (term-expired)");
  });
});

describe("determineRecovery: попытка без прогресса (PRD-74 §3.4)", () => {
  const LIMITED = { ...LINEAR, maxAttempts: 1 };

  it("учтённая попытка без следа при лимите попыток закрывается нулём", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: null },
      TEST_DATA: LIMITED,
    });
    expect(r.action).toBe("start_fresh");
    expect(r.reason).toBe("no-progress");
    expect(r.noProgress).toBe(true);
  });

  it("то же в тесте с таймером: состояние из консоли учащегося (якорь pending, сессии нет)", () => {
    const r = determineRecoveryIn({
      suspend: {
        v: 2, attemptsUsed: 1, best: null, currentSession: null,
        timer: { limitMinutes: 40, baselineTotalSec: null, pending: true },
      },
      TEST_DATA: { ...TIMED, timeLimitMinutes: 40, maxAttempts: 1 },
      anchor: { limitMinutes: 40, baselineTotalSec: null, pending: true },
    });
    expect(r.noProgress).toBe(true);
  });

  it("без лимита попыток терять нечего: обычный новый старт", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: null },
      TEST_DATA: LINEAR,
    });
    expect(r.reason).toBe("no-session");
    expect(r.noProgress).toBeUndefined();
  });

  it("есть завершённая попытка: это не потеря, а обычный повтор", () => {
    const r = determineRecoveryIn({
      suspend: withAttempt(70, { currentSession: null }),
      TEST_DATA: LIMITED,
    });
    expect(r.reason).toBe("no-session");
  });

  it("адаптивный режим прогон не сохраняет: потерей это не считается", () => {
    const r = determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: null },
      TEST_DATA: { ...ADAPTIVE, maxAttempts: 1 },
    });
    expect(r.reason).toBe("adaptive");
    expect(r.noProgress).toBeUndefined();
  });
});

/**
 * PRD-36 §8: круг «сохранил — восстановил» на настоящих saveCurrentSession/restoreSession.
 * Здесь закрываются два дефекта, ради которых прогон и переписан: порядок вариантов ответа
 * и выданный вариант PRD-17 не переживали перерыва.
 */
describe("прогон в работе: сохранение и восстановление рядами", () => {
  const PACKAGE = {
    mode: "standard",
    timeLimitMinutes: null,
    flowPolicy: { mode: "linear_flat" },
    sections: [
      {
        topicId: "t1", topicName: "Первая",
        questions: [
          { id: "a1", type: "single" },
          { id: "a2", type: "multiple" },
          { id: "a3", type: "single" },
        ],
      },
      { topicId: "t2", topicName: "Вторая", questions: [{ id: "b1", type: "ranking" }] },
    ],
  };

  /** Runtime state as it looks mid-run, on the third delivered question. */
  const liveState = () => ({
    currentIndex: 2,
    currentPageIndex: 0,
    flatQuestions: [
      { question: PACKAGE.sections[0].questions[0], topicId: "t1", topicName: "Первая" },
      { question: PACKAGE.sections[1].questions[0], topicId: "t2", topicName: "Вторая" },
      { question: PACKAGE.sections[0].questions[1], topicId: "t1", topicName: "Первая" },
    ],
    deliveryPositions: [{ s: 0, q: 0 }, { s: 1, q: 0 }, { s: 0, q: 1 }],
    answers: { a1: 2, b1: [1, 0, 2] },
    questionStatuses: { a1: "answered", b1: "skipped", a2: "unanswered" },
    shuffleMappings: { a1: [2, 0, 1], a2: [1, 0] },
    deliveredForms: { t1: "form-a" },
    sectionCommitted: {}, routerTopicStates: {}, sectionResults: {}, routerFinished: false,
    currentRouterTopic: null,
  });

  /** Save a live state, then restore it into a FRESH state — as a reopened SCO would. */
  function roundTrip(): { saved: any; restored: any } {
    const stored: any = { v: 2, attemptsUsed: 0, best: null };
    const restored: any = {};
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const factory = new Function(
      "TEST_DATA", "state", "readSuspendObj", "writeSuspendObj", "TBRunState", "console",
      `${src}\nreturn { save: saveCurrentSession, restore: restoreSession };`,
    );
    const saveApi = factory(
      PACKAGE, liveState(), () => stored, (o: any) => Object.assign(stored, o), RS,
      { log: () => undefined },
    );
    saveApi.save();
    const restoreApi = factory(
      PACKAGE, restored, () => stored, () => undefined, RS, { log: () => undefined },
    );
    restoreApi.restore(stored.currentSession);
    return { saved: stored.currentSession, restored };
  }

  it("в снимке прогона нет содержимого вопросов", () => {
    const raw = JSON.stringify(roundTrip().saved);
    expect(raw).not.toContain("multiple");
    expect(raw).not.toContain("Первая");
  });

  it("выданные вопросы возвращаются из TEST_DATA по позициям, в том же порядке", () => {
    const { restored } = roundTrip();
    expect(restored.flatQuestions.map((f: any) => f.question.id)).toEqual(["a1", "b1", "a2"]);
    expect(restored.flatQuestions[1].topicName).toBe("Вторая");
  });

  it("ответы возвращаются к своим вопросам", () => {
    expect(roundTrip().restored.answers).toEqual({ a1: 2, b1: [1, 0, 2] });
  });

  it("статусы вопросов переживают перерыв", () => {
    expect(roundTrip().restored.questionStatuses).toEqual({
      a1: "answered", b1: "skipped", a2: "unanswered",
    });
  });

  it("порядок вариантов ответа тот же, что до перерыва (§8, дефект 2)", () => {
    expect(roundTrip().restored.shuffleMappings).toEqual({ a1: [2, 0, 1], a2: [1, 0] });
  });

  it("выданный вариант PRD-17 восстанавливается, и порог by_variant остаётся его (§8, дефект 3)", () => {
    const { restored } = roundTrip();
    expect(restored.deliveredForms).toEqual({ t1: "form-a" });
    // `deliveredFormId` (PRD-24) читает именно state.variant.sections — без этого
    // восстановленный прогон молча съезжал на общий порог темы.
    expect(restored.variant.sections).toEqual([{ topicId: "t1", formId: "form-a" }]);
  });

  it("положение в прогоне сохраняется", () => {
    expect(roundTrip().restored.currentIndex).toBe(2);
  });
});

describe("паритет срока возврата: рантайм пакета и общий модуль (PRD-74)", () => {
  const TERM = 24;
  const AT = "2026-12-01T10:00:00.000Z";
  const atMs = new Date(AT).getTime();

  /** Whether the shipped runtime reads the session as past its term at `nowMs`. */
  const runtimeExpired = (nowMs: number, at: string = AT) =>
    determineRecoveryIn({
      suspend: { v: 2, attemptsUsed: 1, best: null, currentSession: session({ at }) },
      TEST_DATA: { ...LINEAR, attemptReturnTermHours: TERM },
      now: new Date(nowMs).toISOString(),
    }).action === "close_attempt";

  it.each([
    ["ровно срок - ещё не просрочено", TERM * HOUR],
    ["срок плюс миллисекунда - просрочено", TERM * HOUR + 1],
    ["срок минус миллисекунда", TERM * HOUR - 1],
    ["через неделю", 7 * 24 * HOUR],
    ["часы назад (запись из будущего)", -5 * HOUR],
  ])("%s", (_name, delta) => {
    expect(runtimeExpired(atMs + delta)).toBe(isReturnTermExpired(AT, atMs + delta, TERM));
  });

  it("нечитаемое время: обе копии не закрывают попытку", () => {
    expect(runtimeExpired(atMs + 999 * HOUR, "не дата")).toBe(false);
    expect(isReturnTermExpired("не дата", atMs + 999 * HOUR, TERM)).toBe(false);
  });
});

describe("закрытие попытки при запуске (PRD-74 §6.2, §6.3)", () => {
  const PACKAGE = {
    mode: "standard",
    maxAttempts: 1,
    timeLimitMinutes: null,
    attemptReturnTermHours: 72,
    flowPolicy: { mode: "linear_flat" },
    sections: [
      { topicId: "t1", topicName: "Первая", questions: [{ id: "a1", type: "single" }, { id: "a2", type: "single" }] },
    ],
  };

  /** Load the shipped closing helpers over recording stubs. */
  function api(over: { attemptsUsed?: number; session?: any } = {}) {
    const calls: string[] = [];
    const toasts: Array<{ text: string; kind: string }> = [];
    const state: any = { flatQuestions: [], answers: { stale: 1 } };
    const stored: any = { v: 2, attemptsUsed: over.attemptsUsed ?? 1, best: null };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const factory = new Function(
      "TEST_DATA", "state", "readSuspendObj", "writeSuspendObj", "TBRunState", "console",
      "showToast", "submit", "generateVariant", "rebuildPageSequence", "goToPageSequenceIndex",
      "getAttemptsUsed",
      `${src}\nreturn { closeAttemptOnLoad, closeAttemptWithoutProgress, closeAttemptNotice };`,
    );
    const fns = factory(
      PACKAGE, state, () => stored, () => undefined, RS, { log: () => undefined },
      (text: string, kind: string) => toasts.push({ text, kind }),
      (force: boolean) => calls.push(`submit:${force}`),
      () => {
        calls.push("generateVariant");
        state.flatQuestions = [
          { question: PACKAGE.sections[0].questions[0], topicId: "t1", topicName: "Первая" },
          { question: PACKAGE.sections[0].questions[1], topicId: "t1", topicName: "Первая" },
        ];
      },
      () => calls.push("rebuild"),
      (i: number) => calls.push(`goto:${i}`),
      () => stored.attemptsUsed,
    );
    return { fns, calls, toasts, state };
  }

  it("просроченная попытка: прогон восстановлен, сообщение показано, сдача как при истечении времени", () => {
    const { fns, calls, toasts, state } = api();
    fns.closeAttemptOnLoad({
      action: "close_attempt",
      reason: "term-expired",
      session: session({ dl: "0.0,0.1", an: "0,", st: "au", sh: ",", i: 1 }),
    });
    expect(state.flatQuestions).toHaveLength(2);
    expect(calls[calls.length - 1]).toBe("submit:true");
    expect(toasts).toHaveLength(1);
    expect(toasts[0].text).toBe(
      "Срок возврата к попытке истёк. Попытка завершена. Засчитаны ответы, данные до выхода. " +
        "Срок возврата — 72 ч.",
    );
  });

  it("сессию нельзя возобновить: другой заголовок, без срока", () => {
    const { fns } = api();
    expect(fns.closeAttemptNotice({ reason: "anchor-lost" })).toBe(
      "Продолжить попытку не удалось. Попытка завершена. Засчитаны ответы, данные до выхода.",
    );
  });

  it("попытка без прогресса: свежий вариант, пустые ответы, сообщение, сдача", () => {
    const { fns, calls, toasts, state } = api({ attemptsUsed: 1 });
    fns.closeAttemptWithoutProgress();
    expect(calls[0]).toBe("generateVariant");
    expect(calls[calls.length - 1]).toBe("submit:true");
    expect(state.answers).toEqual({});
    expect(toasts[0].kind).toBe("warn");
    expect(toasts[0].text).toBe(
      "Прогресс начатой попытки не найден. Попытка засчитана как использованная. " +
        "Использовано попыток: 1 из 1.",
    );
  });

  it("свежий вариант без ответов даёт 0 из N, а не пустой отчёт", () => {
    const resultsSrc = readFileSync(
      resolve(process.cwd(), "server/scorm/template/app/render/resultsPage.js"),
      "utf8",
    );
    const fnSrc = (name: string) => {
      const m = resultsSrc.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`));
      if (!m) throw new Error(`${name} not found`);
      return m[0];
    };
    const state = {
      flatQuestions: [
        { question: { id: "a1", type: "single", correct: { correctIndex: 0 }, points: 1 }, topicId: "t1", topicName: "Первая" },
        { question: { id: "a2", type: "single", correct: { correctIndex: 1 }, points: 1 }, topicId: "t1", topicName: "Первая" },
      ],
      answers: {},
      questionStatuses: {},
    };
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const calculate = new Function(
      "TEST_DATA", "state", "window", "deliveredFormId",
      `${fnSrc("gradedAnswerFor")}\n${fnSrc("calculateResults")}\nreturn calculateResults;`,
    )(
      { sections: [{ topicId: "t1", topicPassRule: null }], overallPassRule: { type: "percent", value: 60 } },
      state,
      { TBTemplate: { aggregateStandardResult } },
      () => null,
    );
    const r = calculate();
    expect(r.totalQuestions).toBe(2);
    expect(r.correct).toBe(0);
    expect(r.earnedPoints).toBe(0);
    expect(r.percent).toBe(0);
    expect(r.passed).toBe(false);
  });
});
