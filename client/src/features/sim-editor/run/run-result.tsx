/**
 * @module features/sim-editor/run/run-result
 * @description The result card of the author's test run, «Прогон завершён» (card 11.3 `run-done`;
 * PLAN_sim_e5_run.md, task 4): the outcome as a tag, the goal checks with the value each one read and whether it
 * passed, and the share by weights. Step Р2 (cards 11.4, 11.5; decision Э7-12) adds the axes of the result, efficiency,
 * accuracy and time, the route recognised, the cost of the run, of the route and the optimum; an unjudged run reads its
 * finale, efficiency, lostness and the scenes walked. «Показать оптимум на карте» leads to the map with the optimum
 * highlighted (stage Э8, card 10.10). An axis that is off reads «выключена», not a number. The facts
 * come from the Web Worker of the run: while it computes, «Считается…». Step П6 (card 11.8): «Воспроизвести» in the
 * header opens the replay of the run just played.
 *
 * After the import of a recording the card names the drafts left in the scenario, which the run does not check, and
 * leads to them, «К заготовкам» (task Р19, card 19.50). With one route on the device it says how many of its
 * milestones the run passed, «Вехи: 8 из 8, по порядку» (task Р32).
 */
import { Play } from "lucide-react";
import { Button, Card, DataGrid, Tag, Text, type DataGridColumn } from "@skillum/ui-kit";
import type { CheckResult, SimResult } from "@shared/sim/contract";
import { axesOf } from "@shared/sim/analysis";
import { costText, fieldValueWords } from "@shared/sim/protocol-rows";
import { DEFAULT_SIM_PENALTIES } from "@shared/sim/scoring";
import { isJudgedResult } from "@shared/sim/goal";
import type { PlayableScenario } from "@shared/sim/variant";
import { Icon } from "../window/icons";
import type { RouteMarks } from "./record";
import type { RunFactsState } from "./use-run-facts";

/** What is said while the facts are computed. */
const BUSY = "Считается…";

/** The drafts of an import left in the scenario (card 19.50): how many and «К заготовкам». */
export interface RunDrafts {
  count: number;
  onGo: () => void;
}

/** «Показать оптимум на карте» (card 11.4): what it does, or why it stands disabled. */
export type ShowOptimum = { onShow: () => void } | { hint: string };

/**
 * A share in [0; 1] with two decimals and a comma: «0,71».
 *
 * @param n - The share.
 * @returns The text.
 */
const shareText = (n: number) => n.toFixed(2).replace(".", ",");

/**
 * One tile of the axes: a number, or a muted word when there is none (card 11.4, problem 4).
 *
 * @param p - The head and the value; `unit` — a small addition after the number (card 11.5);
 *   `muted` — a word instead of a number.
 * @returns The tile.
 */
function Tile(p: { head: string; value: string; unit?: string; muted?: boolean; title?: string }) {
  return (
    <div className="ou-kpi" title={p.title}>
      <div className="ou-kpi__head">{p.head}</div>
      {p.muted ? <Text variant="body-s" tone="muted">{p.value}</Text> : (
        <div className="ou-kpi__value">
          {p.value}
          {p.unit && <span className="ou-kpi__value-unit">{p.unit}</span>}
        </div>
      )}
    </div>
  );
}

/**
 * Pairs of a name and a value under the tiles.
 *
 * @param p - The pairs.
 * @returns The list.
 */
function Pairs(p: { rows: [string, string][] }) {
  return (
    <dl className="tb-simed-kv">
      {p.rows.map(([a, b]) => <div key={a} style={{ display: "contents" }}><dt>{a}</dt><dd>{b}</dd></div>)}
    </dl>
  );
}

/**
 * The axes and costs of a finished run (cards 11.4, 11.5).
 *
 * @param p - The result, the played scenario and the facts.
 * @returns The block.
 */
export function RunAxes(p: {
  result: SimResult; scenario: PlayableScenario; facts: RunFactsState | null; optimum?: ShowOptimum;
  milestones?: Pick<RouteMarks, "passed" | "total"> | null;
}) {
  if (!p.facts) return null;
  if (p.facts.status === "busy") return <Text variant="body-s" tone="muted">{BUSY}</Text>;
  if (p.facts.status === "error") return <Text variant="body-s" tone="muted">{`Оси не посчитаны: ${p.facts.reason}`}</Text>;
  const { analysis: a, entered, bestScenes } = p.facts.facts;
  const route = a.route ? `${a.route.title} · оценка ${costText(a.route.rating)}` : "не распознан";
  // An unfinished run is cheaper than the optimum, so the model gives it 1 — the window does not show that
  // number (plan Э7, discrepancy 26); the model and the analytics keep their value.
  const unfinished = p.result.outcome === "exited" || p.result.outcome === "timeout";
  const noEfficiency = unfinished ? "Прогон не закончен — эффективность не оценивается" : "Нет маршрута и оптимума — эффективность не оценивается";
  const judged = !unfinished && a.efficiency !== null;
  // Step П4б: a run that did not judge its goal shows its finale (the scenario has no goal).
  if (!isJudgedResult(p.result)) {
    const fin = p.result.finale;
    return (
      <>
        <div className="ou-lgrid ou-lgrid--cols-3 ou-lgrid--gap-1">
          {judged ? <Tile head="Эффективность" value={shareText(a.efficiency ?? 0)} /> : <Tile head="Эффективность" value="не оценивается" muted title={noEfficiency} />}
          {a.lostness === null ? <Tile head="Потерянность" value="не оценивается" muted /> : <Tile head="Потерянность" value={shareText(a.lostness)} />}
          <Tile
            head="Входов в сцены"
            value={String(entered)}
            unit={bestScenes === null ? undefined : ` · лучший путь ${bestScenes}`}
            title="Сколько раз участник входил в сцены, с повторами; рядом — число сцен лучшего пути"
          />
        </div>
        <Pairs rows={[
          ["Финал", fin ? `${fin.title}${fin.target ? " · целевой" : ""}` : "—"],
          ["Маршрут", route],
          ["C(прогон)", costText(a.cost)],
          ["C* оптимум", a.optimum === null ? "не посчитан" : costText(a.optimum)],
        ]}
        />
      </>
    );
  }
  const norm = p.scenario.settings.normSeconds;
  const axes = axesOf(p.result, a, { countPartial: true, penalties: DEFAULT_SIM_PENALTIES, efficiency: true, time: !!norm }, norm);
  return (
    <>
      <div className="ou-lgrid ou-lgrid--cols-2 ou-lgrid--gap-1">
        <Tile head="Результат" value={shareText(axes.result)} title={a.belowThreshold ? "Эффективность ниже порога — результат 0" : undefined} />
        {judged ? <Tile head="Эффективность" value={shareText(axes.efficiency)} /> : <Tile head="Эффективность" value="не оценивается" muted title={noEfficiency} />}
        <Tile head="Точность" value={shareText(axes.accuracy)} />
        {norm ? <Tile head="Время" value={shareText(axes.time)} /> : <Tile head="Время" value="выключена" muted title="У сценария нет нормы времени" />}
      </div>
      <Pairs rows={[
        ["Маршрут", route],
        ...(p.milestones ? [["Вехи", milestonesText(p.milestones)] as [string, string]] : []),
        ["Стоимость прогона", costText(a.cost)],
        ["Стоимость маршрута", a.route?.cost == null ? "—" : costText(a.route.cost)],
        ["Оптимум", a.optimum === null ? "не посчитан" : costText(a.optimum)],
      ]}
      />
      <div>
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="waypoints" />}
          disabled={!p.optimum || "hint" in p.optimum}
          title={p.optimum && "hint" in p.optimum ? p.optimum.hint : undefined}
          onClick={p.optimum && "onShow" in p.optimum ? p.optimum.onShow : undefined}
        >
          Показать оптимум на карте
        </Button>
      </div>
    </>
  );
}

/**
 * «8 из 8, по порядку»: the milestones of the one route the run passed (card 19.50).
 *
 * @param m - How many passed of how many.
 * @returns The text.
 */
export const milestonesText = (m: Pick<RouteMarks, "passed" | "total">) =>
  `${m.passed} из ${m.total}${m.passed === m.total && m.total > 0 ? ", по порядку" : ""}`;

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
 * @param p - The result, the played scenario and the facts of the run.
 * @returns The card.
 */
export function RunResult(p: {
  result: SimResult; scenario: PlayableScenario; facts?: RunFactsState | null; optimum?: ShowOptimum;
  drafts?: RunDrafts | null;
  /** The milestones of the one route of the device the run passed (card 19.50). */
  milestones?: Pick<RouteMarks, "passed" | "total"> | null;
  /** Step П6 (П6-10, card 11.8): «Воспроизвести» — the replay of the run just played, from the window's memory. */
  onReplay?: () => void;
}) {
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
          {p.onReplay ? <Button variant="secondary" size="s" leadingIcon={<Play size={14} />} onClick={p.onReplay}>Воспроизвести</Button> : null}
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
          <RunAxes result={p.result} scenario={p.scenario} facts={p.facts ?? null} optimum={p.optimum}
            milestones={p.milestones} />
          {p.drafts && p.drafts.count > 0 && (
            <div className="ou-banner ou-banner--warning ou-banner--sm" role="status">
              <span className="ou-banner__ico"><Icon name="triangle-alert" size={16} /></span>
              <div className="ou-banner__body">
                <div className="ou-banner__desc">
                  {`Заготовок из записи в сценарии: ${p.drafts.count}. Прогон их не проверяет: рамки зон и места `
                    + "полей взяты из записи как есть"}
                </div>
                <div className="ou-stack ou-stack--row ou-stack--gap-2">
                  <Button variant="secondary" size="s" leadingIcon={<Icon name="arrow-right" />}
                    onClick={p.drafts.onGo}>К заготовкам</Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
