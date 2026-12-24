/**
 * @module features/tests/editor/sections/scenario-bank-list
 * @description «Сценарии банка» — what lies in the bank of a scenario item, with «Запустить» and
 * «Открыть в редакторе» on every scenario: states `sim-bank-list`, `sim-bank-readonly` and
 * `sim-bank-router` of `docs/wireframes/sim-scenario-test-editor.html` (cards 5.1, 5.3, 5.4 of
 * `docs/specs/sim-scenario/test-editor-screens.md`).
 *
 * A bank the reader may not edit (`editable: false`) offers only «Запустить»: the server would
 * refuse the save. A click on a row does nothing — the actions are the buttons.
 */
import { useId } from "react";
import { ExternalLink, MonitorPlay, Play } from "lucide-react";
import { IconButton } from "@skillum/ui-kit";
import { openScenarioEditor } from "@/features/questions/scenario/scenario-editor-link";
import { megabytes, summaryTags } from "@/features/questions/scenario/scenario-summary";
import type { BankScenario, ScenarioBank } from "./scenario-bank-fields";

export interface ScenarioBankListProps {
  bank: ScenarioBank;
  /** «Запустить»: play the scenario full-screen. */
  onPlay: (scenario: BankScenario) => void;
}

/** The meta line of a scenario row: its summary and the weight of its images. */
export function bankScenarioMeta(scenario: BankScenario): string {
  return [...summaryTags(scenario.summary), `изображения: ${megabytes(scenario.mediaBytes)}`].join(" · ");
}

/** The table «Сценарии банка». */
export function ScenarioBankList({ bank, onPlay }: ScenarioBankListProps): React.JSX.Element {
  const labelId = useId();
  return (
    <div className="ou-formfield" data-testid="scenario-bank-list">
      <span className="ou-formfield__lbl" id={labelId}>Сценарии банка</span>
      <table className="tb-table" aria-labelledby={labelId}>
        <thead>
          <tr>
            <th>Сценарий</th>
            <th aria-label="Действия" />
          </tr>
        </thead>
        <tbody>
          {bank.scenarios.map((s) => (
            <tr key={s.questionId} data-testid={`scenario-bank-row-${s.questionId}`}>
              <td>
                <div className="tb-qlist__cell">
                  <span className="tb-qlist__text">
                    <span className="tb-qscoring__qtype" title="Сценарий">
                      <MonitorPlay width={16} height={16} aria-hidden="true" />
                    </span>
                    {s.summary.title}
                  </span>
                  <span className="tb-qlist__meta">{bankScenarioMeta(s)}</span>
                </div>
              </td>
              <td>
                <div className="tb-qlist__actions">
                  <IconButton
                    icon={<Play width={14} height={14} aria-hidden="true" />}
                    variant="ghost"
                    size="s"
                    aria-label={`Запустить «${s.summary.title}»`}
                    title="Запустить"
                    onClick={() => onPlay(s)}
                    data-testid={`scenario-bank-play-${s.questionId}`}
                  />
                  {bank.editable && (
                    <IconButton
                      icon={<ExternalLink width={14} height={14} aria-hidden="true" />}
                      variant="ghost"
                      size="s"
                      aria-label={`Открыть в редакторе «${s.summary.title}»`}
                      title="Откроется в новой вкладке"
                      onClick={() => openScenarioEditor(s.questionId)}
                      data-testid={`scenario-bank-edit-${s.questionId}`}
                    />
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
