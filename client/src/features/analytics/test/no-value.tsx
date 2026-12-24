/**
 * @module features/analytics/test/no-value
 * @description Э4а UX-аудита аналитики: пустое значение — одно на все таблицы и плитки аналитики.
 *
 * В одной колонке встречалось до четырёх разных пустых значений: «—», «мало данных», пустая
 * ячейка и подставленный ноль. Читатель не мог отличить «величины у вопроса нет» от «пока не
 * набралось» и от «ноль». Остались четыре вида и больше никаких:
 *   - «не применимо» — величина у вопроса не определена (у развёрнутого ответа нет оценки),
 *     причина — в подсказке;
 *   - «мало данных» и под ним «ещё N» — сколько не хватает до порога; подсказка называет порог и
 *     сколько собрано;
 *   - значение с причиной под ним — прочерк «в теме выдают меньше 3 вопросов» или «мало данных /
 *     N = 22, нужно 30» (документ заказчика, 6.4): чего именно не хватает, видно без наведения;
 *   - ноль — обычным числом, этим компонентом не рисуется.
 */
import { Stack, Text } from "@skillum/ui-kit";

import { GLOSSARY, insufficientHint } from "../glossary";
import { FloatingHint } from "./floating-hint";

/** Свойства пустого значения. */
export type NoValueProps =
  | { kind: "notApplicable"; reason?: string; align?: "center" | "start" }
  | {
    kind: "reason";
    /** What stands in place of the number: «—» or «мало данных». */
    value: string;
    /** The reason, printed under it. */
    caption: string;
    hint: string;
    align?: "center" | "start";
  }
  | {
    kind: "insufficient";
    /** Порог наблюдений, с которого величина появится. */
    need: number;
    /** Сколько собрано. */
    have: number;
    align?: "center" | "start";
  };

/**
 * Пустое значение с причиной в подсказке.
 *
 * @param props - вид, порог и собранное либо причина
 * @returns слово, при «мало данных» — с числом недостающих наблюдений
 */
export function NoValue(props: NoValueProps) {
  const align = props.align === "start" ? "start" : "center";
  if (props.kind === "notApplicable") {
    return (
      <FloatingHint content={props.reason ?? GLOSSARY.notApplicable.hint} className="tb-no-value">
        <Text variant="body-s" tone="muted">{GLOSSARY.notApplicable.term}</Text>
      </FloatingHint>
    );
  }
  const { value, caption, hint } = props.kind === "reason" ? props : {
    value: "мало данных",
    caption: `ещё ${Math.max(0, props.need - props.have)}`,
    hint: insufficientHint(props.need, props.have),
  };
  return (
    <FloatingHint content={hint} className="tb-no-value">
      <Stack gap={1} align={align}>
        <Text variant="body-s" tone="muted">{value}</Text>
        <Text variant="body-xs" tone="muted">{caption}</Text>
      </Stack>
    </FloatingHint>
  );
}
