/**
 * @module features/sim-editor/run/run-result
 * @description The result card of the author's test run, «Прогон завершён» (card 11.3 `run-done`;
 * PLAN_sim_e5_run.md, task 4): the outcome as a tag, the goal checks with the value each one read and whether it
 * passed, and the share by weights. Stage Р1 shows no axes and no cost here (Р-8, Э5-10).
 */
import { Card, DataGrid, Tag, Text, type DataGridColumn } from "@skillum/ui-kit";
import type { CheckResult, SimResult } from "@shared/sim/contract";
import { costText, fieldValueWords } from "@shared/sim/protocol-rows";
import type { PlayableScenario } from "@shared/sim/variant";
import { Icon } from "../window/icons";

/** The outcome tag: words and tone. */
type OutcomeTag = { text: string; tone: "success" | "warning" | "error" | "neutral" };

/**
 * The tag of a run's outcome.
 *
 * @param r - The result.
 * @returns The words and the tone.
 */
export function outcomeTag(r: SimResult): OutcomeTag {
  if (r.outcome === "success") return { text: "цель достигнута", tone: "success" };
  if (r.outcome === "partial") return { text: "цель достигнута частично", tone: "warning" };
  if (r.outcome === "fail") return r.goal?.end === "abort" ? { text: "провал", tone: "error" } : { text: "цель не достигнута", tone: "error" };
  if (r.outcome === "timeout") return { text: "время вышло", tone: "error" };
  if (r.outcome === "finale") return { text: r.finale?.title ? `финал: ${r.finale.title}` : "финал", tone: "neutral" };
  if (r.outcome === "declared") return { text: "участник завершил", tone: "neutral" };
  return { text: "выход досрочно", tone: "neutral" };
}

/**
 * The value a goal check read, in words: the value of its first field, or whether its operation was marked.
 *
 * @param c - The check.
 * @param r - The result.
 * @param s - The played scenario.
 * @returns The words; «—» for an empty field.
 */
export function checkValue(c: CheckResult, r: SimResult, s: PlayableScenario): string {
  if (c.field.startsWith("op:")) {
    const id = c.field.slice(3);
    return (r.operations ?? []).some((o) => o.id === id) ? "отмечена" : "не отмечена";
  }
  const v = r.fields[c.field];
  return v === undefined || v === "" ? "—" : fieldValueWords(s.fields.find((f) => f.id === c.field), v);
}

/**
 * The result card.
 *
 * @param p - The result and the played scenario.
 * @returns The card.
 */
export function RunResult(p: { result: SimResult; scenario: PlayableScenario }) {
  const tag = outcomeTag(p.result);
  const checks = p.result.goal?.checks ?? [];
  const columns: DataGridColumn<CheckResult & { i: number }>[] = [
    { key: "title", header: "Проверка", render: (c) => c.title ?? p.scenario.fields.find((f) => f.id === c.field)?.title ?? c.field },
    { key: "value", header: "Значение", render: (c) => checkValue(c, p.result, p.scenario) },
    {
      key: "passed",
      header: "",
      width: "40px",
      align: "center",
      render: (c) => (
        <span
          role="img"
          aria-label={c.passed ? "выполнена" : "не выполнена"}
          style={{ display: "inline-flex", color: c.passed ? "var(--ou-success-default)" : "var(--ou-error-default)" }}
        >
          <Icon name={c.passed ? "circle-check" : "circle-x"} />
        </span>
      ),
    },
  ];
  return (
    <Card variant="outlined" size="sm" className="tb-simed-run__result">
      <div className="ou-card__header">
        <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
          <h2 className="ou-text ou-text--heading-s">Прогон завершён</h2>
          <span className="tb-simed-run__grow" />
          <Tag tone={tag.tone}>{tag.text}</Tag>
        </div>
      </div>
      <div className="ou-card__body">
        <div className="ou-stack ou-stack--gap-4">
          {checks.length > 0 && (
            <DataGrid<CheckResult & { i: number }>
              columns={columns}
              rows={checks.map((c, i) => ({ ...c, i }))}
              rowKey={(c) => String(c.i)}
            />
          )}
          {p.result.goal && <Text variant="body-s">{`Доля по весам ${costText(p.result.goal.share)}`}</Text>}
          {p.result.goal?.end === "abort" && p.result.goal.error && <Text variant="body-s">{`Ошибка: ${p.result.goal.error}`}</Text>}
        </div>
      </div>
    </Card>
  );
}
