/**
 * @module features/tests/editor/sections/sim-labels-pane
 * @description «Сценарий в ИС», шаг П4в (П4в-11; эскиз 7.4 sim-scenario-test-editor.html): в «Обратная связь и
 * итоги» → «Во время теста» — группа надписей шаблона «Практическое задание»: кнопки панели плеера, подпись
 * таймера, заголовки, тексты и кнопки его окон. Перечень объявляет шаблон (`manifest.labels[]` с ключами
 * `sim.*`), значения хранит тест (`design_settings_json.labels`) — тот же слой, что у надписей итогов, и та же
 * строка надписи. Группа видна, только если в тесте есть сценарий: иначе автор правил бы слова, которых
 * участник не увидит.
 */
import { useMemo } from "react";
import type { LabelDeclaration, LabelValues } from "@shared/template/labels";
import { SIM_LABEL_PREFIX } from "@shared/template/sim-chrome";
import type { TestEditorModel } from "../test-editor.types";
import { useTestHasScenario } from "./basic-settings-section";
import { ResultsLabelsPane } from "./results-labels-pane";

export interface SimLabelsPaneProps {
  model: TestEditorModel;
  /** Объявления активного шаблона (`manifest.labels[]`): панель берёт из них только `sim.*`. */
  declarations: readonly LabelDeclaration[];
  /** Надписи теста. */
  labels: LabelValues;
  onChange: (next: LabelValues) => void;
}

/**
 * Надписи практического задания теста.
 *
 * @param props модель теста, объявления шаблона и надписи теста
 * @returns группа полей или ничего — в тесте без сценария и у шаблона без надписей плеера
 */
export function SimLabelsPane({ model, declarations, labels, onChange }: SimLabelsPaneProps) {
  const hasScenario = useTestHasScenario(model);
  const sim = useMemo(() => declarations.filter((d) => d.key.startsWith(SIM_LABEL_PREFIX)), [declarations]);
  if (!hasScenario || sim.length === 0) return null;
  return (
    <div data-testid="sim-labels-pane">
      <ResultsLabelsPane declarations={sim} labels={labels} onChange={onChange} screen="question" />
    </div>
  );
}
