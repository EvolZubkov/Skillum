/**
 * @module features/analytics/format
 * @description Единый формат процентов на экранах аналитики (этап Э1 UX-аудита аналитики).
 *
 * До этого у каждого экрана был свой локальный `percent()`: одни печатали «62 %», другие
 * «62%», третьи `toFixed(1)` — «61.6%» с точкой. Читатель сравнивает числа соседних экранов, и
 * три написания одной величины мешают это делать, а «62» и «%» к тому же разрывались переносом
 * строки. Теперь процент пишется везде одинаково: целое число, неразрывный пробел, знак.
 * Десятая — только там, где она несёт смысл (порог и интервал ошибки), и с запятой.
 */
import { formatPercentValue } from "@shared/text/points";

/** Неразрывный пробел: «62» и «%» не должны расходиться по строкам. */
export const NBSP = " ";

/** Как печатать процент. */
export interface PercentOptions {
  /**
   * Десятая доля, когда она есть: «70 %», «65,8 %». Для величин, где разница в десятых что-то
   * значит, — порог прохождения и его интервал. До целого десятая не поднимается: 69,96 — «69,9 %»,
   * иначе недобравший стоял бы рядом с порогом 70 как набравший. Умолчание — целые.
   */
  precise?: boolean;
}

/**
 * Число процента без знака: «62», «65,8».
 *
 * Отдельно от {@link percent} для диапазонов, где знак ставится один раз в конце:
 * «65,8 — 74,2 %».
 *
 * @param value процент, 0-100
 * @param options формат
 */
export function percentNumber(value: number, options: PercentOptions = {}): string {
  if (!options.precise) return String(Math.round(value));
  return formatPercentValue(value);
}

/**
 * Процент словами экрана: «62%»; нет значения — прочерк.
 *
 * @param value процент, 0-100; `null` / `undefined` — величина не посчитана
 * @param options формат
 */
export function percent(value: number | null | undefined, options: PercentOptions = {}): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return `${percentNumber(value, options)}%`;
}

/**
 * Процент из ДОЛИ 0-1: «0,62» печатается как «62%».
 *
 * Отдельная функция, а не множитель у вызывающего: доли и проценты приходят с сервера
 * вперемешку, и умножение, забытое в одном месте, давало «0 %» вместо «62 %».
 *
 * @param share доля, 0-1; `null` / `undefined` — величина не посчитана
 * @param options формат
 */
export function percentOfShare(share: number | null | undefined, options: PercentOptions = {}): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return "—";
  return percent(share * 100, options);
}

/**
 * Share of a distribution, 0-100: a real but tiny one is «< 1 %», because «0 %» next to a positive
 * count reads as a mistake.
 *
 * @param value percent, 0-100
 */
export function sharePercent(value: number): string {
  return value > 0 && value < 1 ? `<${NBSP}1%` : percent(value);
}

/**
 * A count with its share — «110 (42 %)», for points «711 б. (34 %)» (customer document, 6.2).
 *
 * @param count how many
 * @param value percent, 0-100
 * @param unit unit of the count when it is not answers
 */
export function countShare(count: number, value: number, unit?: string): string {
  return `${count}${unit ? `${NBSP}${unit}` : ""} (${sharePercent(value)})`;
}
