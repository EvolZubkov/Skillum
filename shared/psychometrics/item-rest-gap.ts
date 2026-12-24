/**
 * @module shared/psychometrics/item-rest-gap
 * @description Why a question has no discrimination coefficient, and how it is said (customer
 * document, 6.3 and 6.4). One wording for the table, the question page, the bank and the export.
 */

/**
 *   - `shortTopic` — no passage was given three questions of the topic; more data will not help;
 *   - `fewPassages` — fewer than 30 passages entered the computation;
 *   - `flatScore` — everybody has the same score for the question or for the rest of the topic.
 */
export type ItemRestGap = "shortTopic" | "fewPassages" | "flatScore";

/** The reason in the words of the screen. */
export const ITEM_REST_GAP_TEXT: Record<ItemRestGap, string> = {
  shortTopic: "в теме выдают меньше 3 вопросов",
  fewPassages: "мало данных",
  flatScore: "балл у всех одинаковый",
};
