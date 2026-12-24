/**
 * @module features/analytics/test/item-rest
 * @description Discrimination of a question inside its topic as the reader sees it (customer
 * document, 6.3 and 6.4; sketch approved/analytics-questions.html).
 *
 * One component for every screen that prints the coefficient: the questions table, its
 * «Психометрика» set and the bank. The number never stands without N — the passages it was computed
 * by — and a missing number names its reason: waiting for more passages helps against «мало данных»
 * and is useless where the topic delivers two questions.
 */
import { Stack, Tag, Text } from "@skillum/ui-kit";

import { ITEM_REST_GAP_TEXT, type ItemRestGap } from "@shared/psychometrics/item-rest-gap";
import { pluralize } from "@/lib/i18n";

import { NBSP } from "../format";
import { FloatingHint } from "./floating-hint";
import { NoValue } from "./no-value";
import { COEFFICIENT_MIN, COEFFICIENT_RELIABLE, num } from "./psychometrics-format";

/** What the server says about the coefficient of one question. */
export interface ItemRestView {
  /** The coefficient; `null` — there is none, and `itemRestGap` says why. */
  itemRest: number | null;
  /** N: passages that entered the computation. */
  itemRestPassages: number;
  itemRestGap: ItemRestGap | null;
  /** Passages the question was scored in, whether or not they entered the computation. */
  observations: number;
}

/** «N = 268» that never breaks across lines. */
export function sampleSize(n: number): string {
  return `N${NBSP}=${NBSP}${n}`;
}

/** «в 22 прохождениях». */
const inPassages = (n: number) => `${n} ${pluralize(n, "прохождении", "прохождениях", "прохождениях")}`;

/** «Вошли 190 из 268 прохождений с этим вопросом.» */
function enteredText({ itemRestPassages: n, observations }: ItemRestView): string {
  return `${pluralize(n, "Вошло", "Вошли", "Вошли")} ${n} из ${observations} ${pluralize(observations, "прохождения", "прохождений", "прохождений")} с этим вопросом.`;
}

/** The hint of a cell without a number. */
function gapHint(view: ItemRestView, gap: ItemRestGap): string {
  if (gap === "shortTopic") {
    return "Связь с темой измеряют, когда участнику выдали не меньше трёх её вопросов. Здесь выдают меньше. По всему тесту вместо темы коэффициент не считается.";
  }
  if (gap === "flatScore") {
    return `Балл за вопрос или за остальные вопросы темы во всех прохождениях один и тот же, и связь посчитать не на чем. ${enteredText(view)}`;
  }
  const { itemRestPassages: n, observations } = view;
  const entered = observations === 0
    ? "Вопрос ещё не выдавался."
    : n >= observations
      ? `Вопрос выдан в ${inPassages(observations)}, все они вошли в расчёт.`
      : `Вопрос выдан в ${inPassages(observations)}, в расчёт ${pluralize(n, "вошло", "вошли", "вошли")} ${n}: в остальных выдано меньше трёх вопросов темы.`;
  return `Число появится с ${COEFFICIENT_MIN} прохождений: на меньшей выборке оно случайно. ${entered}`;
}

/** The hint of a cell with a number. */
function valueHint(view: ItemRestView): string {
  const { itemRestPassages: n, observations } = view;
  if (n < COEFFICIENT_RELIABLE) {
    const filtered = n < observations ? ` ${enteredText(view)}` : "";
    return `Посчитано по ${n} ${pluralize(n, "прохождению", "прохождениям", "прохождениям")}.${filtered} Пока их меньше ${COEFFICIENT_RELIABLE}, коэффициент может заметно измениться.`;
  }
  return `Корреляция балла за вопрос с баллом за остальные вопросы этой же темы. ${enteredText(view)} По ${COEFFICIENT_RELIABLE} прохождениям и больше коэффициент устойчив.`;
}

/**
 * Cell of the «Дискриминативность» column.
 *
 * @param props - the coefficient with its sample or the reason there is none
 * @returns «0,34 (N = 268)», with «Ориентировочно» below 100 passages, or the reason; the details
 *   are in the hint
 */
export function ItemRestValue({ view }: { view: ItemRestView }) {
  const gap = view.itemRestGap ?? (view.itemRest === null ? "fewPassages" : null);
  if (gap !== null) {
    const few = gap === "fewPassages";
    return (
      <NoValue
        kind="reason"
        value={few ? ITEM_REST_GAP_TEXT[gap] : "—"}
        caption={few ? `${sampleSize(view.itemRestPassages)}, нужно ${COEFFICIENT_MIN}` : ITEM_REST_GAP_TEXT[gap]}
        hint={gapHint(view, gap)}
      />
    );
  }
  return (
    <FloatingHint content={valueHint(view)} className="tb-no-value">
      <Stack gap={1} align="center">
        <Text variant="body-s">{`${num(view.itemRest)} (${sampleSize(view.itemRestPassages)})`}</Text>
        {view.itemRestPassages < COEFFICIENT_RELIABLE ? <Tag tone="info" size="s">Ориентировочно</Tag> : null}
      </Stack>
    </FloatingHint>
  );
}

/**
 * Caption under the coefficient on a tile: where it was measured, by how many passages and what is
 * good — or why there is no number.
 *
 * @param view the coefficient
 * @param topicName topic of the question
 */
export function itemRestCaption(view: ItemRestView, topicName: string | undefined): string {
  const gap = view.itemRestGap ?? (view.itemRest === null ? "fewPassages" : null);
  if (gap === "fewPassages") return `${sampleSize(view.itemRestPassages)}, нужно ${COEFFICIENT_MIN} прохождений`;
  if (gap !== null) return `не считается: ${ITEM_REST_GAP_TEXT[gap]}`;
  return [
    topicName ? `в теме «${topicName}»` : null,
    `${sampleSize(view.itemRestPassages)}${view.itemRestPassages < COEFFICIENT_RELIABLE ? ", ориентировочно" : ""}`,
    "хорошо от 0,30",
  ].filter(Boolean).join(" · ");
}
