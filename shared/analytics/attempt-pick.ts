/**
 * @module shared/analytics/attempt-pick
 * @description Какую попытку участника берёт аналитика: все, первую, лучшую или последнюю
 * (PRD-66 FR-51, дельта 2026-10-07).
 *
 * Это ОДНО правило с четырьмя значениями, а не независимые флажки: каждое значение, кроме «все»,
 * оставляет участнику ровно одну попытку и отличается только тем, какую. По «И» они противоречили
 * бы друг другу («первая И лучшая» молча выбросила бы всех, кто улучшил результат на пересдаче).
 *
 * Один источник на сервер и клиент: сервер отбирает по нему наблюдения, клиент называет условие
 * в окне фильтра, в чипе и в окне выгрузки. Разойдись подписи или разбор адреса — экран и файл
 * назвали бы одну выборку по-разному.
 */
import { fallsBelow, sameNumber } from "../numeric/tolerance";

/** Правило выбора попытки участника. */
export type AttemptPick = "all" | "first" | "best" | "last";

/** Все правила в порядке окна фильтра. */
export const ATTEMPT_PICKS: readonly AttemptPick[] = ["all", "first", "best", "last"];

/**
 * Default: every attempt — the absence of a condition (owner's decision Р2, 2026-12-11).
 *
 * One filter acts on every tab of the analytics, and an unset filter must not narrow anything.
 * Repeated attempts of one person still distort psychometrics, so the screens warn about them
 * ({@link repeatedAttempts}) instead of dropping them silently. Computations that have no filter
 * and no place for a warning (question bank, background flags) ask for `first` explicitly.
 */
export const DEFAULT_ATTEMPT_PICK: AttemptPick = "all";

/** Подпись правила в окне фильтра — заголовок группы уже говорит «Попытки». */
export const ATTEMPT_PICK_OPTION_LABEL: Record<AttemptPick, string> = {
  all: "Все",
  first: "Только первая",
  best: "Только лучшая",
  last: "Только последняя",
};

/**
 * Подпись правила в строке фильтра и в окне выгрузки; у «все» её нет — чип показывает только
 * условие, которое сужает выборку.
 */
export const ATTEMPT_PICK_CHIP_LABEL: Record<Exclude<AttemptPick, "all">, string> = {
  first: "Только первая попытка",
  best: "Только лучшая попытка",
  last: "Только последняя попытка",
};

/** Проверка значения из адреса или из сохранённого состояния. */
export function isAttemptPick(value: unknown): value is AttemptPick {
  return typeof value === "string" && (ATTEMPT_PICKS as readonly string[]).includes(value);
}

/**
 * Attempt rule of saved conditions of a slice.
 *
 * @param conditions conditions in the language of the registry
 * @returns the rule; the default one when the conditions name none
 */
export function attemptPickOf(conditions: Record<string, unknown> | null | undefined): AttemptPick {
  return isAttemptPick(conditions?.attempts) ? conditions.attempts : DEFAULT_ATTEMPT_PICK;
}

/**
 * Правило из параметров адреса.
 *
 * Основной параметр — `attempts`. Прежний `firstAttemptOnly` понимается как синоним, чтобы
 * старые ссылки и закладки давали то же, что давали: `false` — все попытки, иначе — первая.
 * Нераспознанное значение `attempts` не роняет запрос, а даёт умолчание вызывающего.
 *
 * @param query параметры адреса
 * @param fallback что означает отсутствие обоих параметров
 * @returns правило выбора попытки
 */
export function attemptPickFromQuery(
  query: { attempts?: unknown; firstAttemptOnly?: unknown },
  fallback: AttemptPick,
): AttemptPick {
  if (isAttemptPick(query.attempts)) return query.attempts;
  if (query.firstAttemptOnly !== undefined) {
    return String(query.firstAttemptOnly).toLowerCase() === "false" ? "all" : "first";
  }
  return fallback;
}

/** Прохождение-кандидат: всё, что нужно правилу, чтобы выбрать одно у участника. */
export interface AttemptCandidate {
  /** Идентификатор прохождения. */
  id: string;
  /**
   * Test of the passage: the choice is made inside a test, so in the registry one person keeps
   * one passage per test. Absent or `null` — the passages are taken as one test.
   */
  testId?: string | null;
  /** Кем опознан участник; `null` — опознать нечем, участник в отбор не входит. */
  participantId: string | null;
  /** Когда прохождение началось, мс от эпохи. */
  at: number;
  /** Процент результата; `null` — результата нет (не завершено, нечего оценивать). */
  percent: number | null;
  /**
   * Номер попытки, который сообщил пакет в выгрузке LMS (PRD-54, решение 13); только у импорта.
   * Из регистрации SCO в LMS уходит одна попытка, и самая ранняя строка участника может оказаться
   * его третьей. `null`/нет — не сообщён.
   */
  reportedAttempt?: number | null;
}

/**
 * Key the choice is made by: the pair «test and participant».
 *
 * @param candidate passage
 * @returns the key, or `null` for an unidentified participant
 */
function pickKey(candidate: AttemptCandidate): string | null {
  return candidate.participantId ? JSON.stringify([candidate.testId ?? null, candidate.participantId]) : null;
}

/** How many participants of a selection have several passages. */
export interface RepeatedAttempts {
  /** Participants with more than one passage of the same test. */
  participants: number;
  /** All the passages of those participants. */
  passages: number;
}

/**
 * Repeated attempts of a selection — the ground for the warning beside discrimination.
 *
 * @param candidates passages of the selection
 * @returns the counts, or `null` when nobody has more than one passage
 */
export function repeatedAttempts(candidates: Iterable<AttemptCandidate>): RepeatedAttempts | null {
  const counts = new Map<string, number>();
  for (const candidate of candidates) {
    const key = pickKey(candidate);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const repeated = [...counts.values()].filter(count => count > 1);
  return repeated.length === 0
    ? null
    : { participants: repeated.length, passages: repeated.reduce((sum, count) => sum + count, 0) };
}

/**
 * Выбрать прохождения по правилу — одно у участника ВНУТРИ теста.
 *
 * - `first` — самое раннее по началу; при равном времени — встреченное первым.
 * - `last` — самое позднее по началу; при равном времени — встреченное последним.
 * - `best` — наибольший процент; при равенстве — более раннее. Прохождения без результата в
 *   выбор не входят, и участник без единого оценённого прохождения из выборки выпадает:
 *   «лучшей» у него нет.
 *
 * Участник без опознания при любом правиле, кроме `all`, не входит: одной его попытки не выбрать.
 *
 * У `first` — ещё одно условие (PRD-54, решение 13): если о самом раннем прохождении участника
 * пакет сообщил номер попытки больше 1, первой попытки участника в данных НЕТ, и он не входит —
 * повторная не подменяет первую. `best` и `last` номер не трогает: строка выгрузки и есть та
 * попытка, которую пакет отдал в LMS по своему правилу.
 *
 * @param candidates прохождения выборки
 * @param pick правило
 * @returns идентификаторы оставленных прохождений; `null` — правило `all`, отбора нет
 */
export function pickAttemptIds(
  candidates: Iterable<AttemptCandidate>,
  pick: AttemptPick,
): Set<string> | null {
  if (pick === "all") return null;
  const chosen = new Map<string, AttemptCandidate>();
  for (const candidate of candidates) {
    const key = pickKey(candidate);
    if (!key) continue;
    if (pick === "best" && candidate.percent === null) continue;
    const seen = chosen.get(key);
    if (!seen || beats(candidate, seen, pick)) chosen.set(key, candidate);
  }
  const kept = [...chosen.values()].filter(candidate =>
    pick !== "first" || candidate.reportedAttempt == null || candidate.reportedAttempt <= 1);
  return new Set(kept.map(candidate => candidate.id));
}

/** Вытесняет ли новый кандидат уже выбранного. */
function beats(candidate: AttemptCandidate, seen: AttemptCandidate, pick: Exclude<AttemptPick, "all">): boolean {
  switch (pick) {
    case "first":
      return candidate.at < seen.at;
    case "last":
      return candidate.at >= seen.at;
    case "best": {
      const percent = candidate.percent ?? -Infinity;
      const seenPercent = seen.percent ?? -Infinity;
      return fallsBelow(seenPercent, percent) || (sameNumber(percent, seenPercent) && candidate.at < seen.at);
    }
  }
}
