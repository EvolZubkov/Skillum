/**
 * @module features/tests/editor/sections/question-scoring-modal
 * @description «Оценка вопроса в тесте» (PRD-15 block D, FR-30/FR-34/FR-35):
 * the per-(test, question) override modal. Edits the three independent links
 * of the effective chain — балл, цена ответа (the relocated PRD-10 constructor)
 * and сложность — for THIS test only; the question's content stays in the bank.
 *
 * Semantics: an empty «Балл»/«Сложность» field inherits (placeholder shows the
 * inherited value); the constructor initialises from the override config.
 * «Применить» writes the override into the editor DRAFT (`onApply`); «Сбросить
 * настройку» drops it (`onReset`). An all-empty apply equals a reset. Nothing
 * touches the server here — the editor persists the draft on the single
 * «Сохранить», where the question's current contentHash is pinned (also the
 * «Подтвердить актуальность» action for a stale override).
 *
 * Source of truth for the layout:
 * docs/wireframes/approved/prd15-test-scoring.html (s-override / s-stale).
 */

import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Banner, Box, Button, Input, ModalDialog, Tag, Text } from "@skillum/ui-kit";

import { distributesBudget, isSimulation } from "@shared/questions/question-type";
import { questionLabel } from "@shared/questions/question-label";
import { resolveSimScoring, type ResolvedSimScoring, type SimScoringModel } from "@shared/sim/scoring";
import type { Scenario } from "@shared/sim/contract";
import { summarizeScenario } from "@shared/sim/validate";
import { scenarioOf } from "@shared/sim/upgrade";
import { scenarioHasGoal, type SimCheckOverrides } from "@shared/sim/goal";
import type { SimScoringSettings } from "@shared/schema";
import { plural } from "@/features/questions/scenario/scenario-summary";
import { SimPartialChoice, SimPenaltiesTable, shareToPercent } from "./sim-penalties";
import { SimChecksSection } from "./sim-checks";
import {
  SIM_ACCURACY_KEYS,
  SIM_ACCURACY_NOTE,
  SimAccuracyHead,
  SimInheritChoice,
  SimModelChoice,
  SimRouteLimits,
  SimThresholdField,
  axisInheritedText,
  thresholdToShare,
  timeAxisText,
  type InheritedThreshold,
} from "./sim-axes";
import type { CorrectData } from "@shared/scoring/engine";
import type { Question, QuestionScoring } from "@shared/schema";
import type { QuestionScoringOverride, QuestionScoringPatch } from "../scoring-api";
import { ScorePreviewModal } from "./score-preview-modal";
import {
  ScoringBuilder,
  buildScoringJson,
  parseScoringJson,
  type ScoringMode,
  type TierDraft,
} from "./scoring-builder";

export type QuestionScoringModalProps = {
  question: Question;
  /** Topic name shown in the modal subtitle. */
  sectionName: string;
  /**
   * «Сценарий в ИС»: вопрос открыт из карточки пункта-сценария — подзаголовок называет пункт, а не
   * тему. Нет — тема.
   */
  sectionKind?: "topic" | "scenario";
  /**
   * «Сценарий в ИС» (Э5а): штрафы и частичное выполнение уровнем выше (тест → система) — подсказки
   * пустых полей окна сценария.
   */
  simInherited?: ResolvedSimScoring;
  override: QuestionScoringOverride | null;
  sectionDefaultPoints: number | null;
  testDefaultPoints: number | null;
  readOnly?: boolean;
  /** «Применить»: write the override into the draft (persisted on «Сохранить»). */
  onApply: (patch: QuestionScoringPatch) => void;
  /** «Сбросить настройку»: drop the override from the draft. */
  onReset: () => void;
  onClose: () => void;
};

import type { QuestionType as BuilderQuestionType } from "@shared/questions/question-type";

/** Answer options of the question (weight labels for the constructor). */
function questionOptions(question: Question): string[] {
  const data = question.dataJson as { options?: string[] } | null;
  return Array.isArray(data?.options) ? data.options : [];
}

/** Parse an override numeric field: "" = inherit (null); invalid = undefined. */
function parseOverrideNumber(raw: string, max?: number): number | null | undefined {
  const text = raw.trim();
  if (text === "") return null;
  const n = Number(text);
  if (!Number.isInteger(n) || n < 0 || (max !== undefined && n > max)) return undefined;
  return n;
}

/** Без цепочки уровнем выше окно сценария подсказывает системные умолчания. */
const FALLBACK_SIM: ResolvedSimScoring = resolveSimScoring(null, null);

/** Что вопрос-сценарий задаёт в этом тесте сам; `null` у поля — уровнем выше. */
interface OwnSimScoring {
  penalties: NonNullable<SimScoringSettings["penalties"]>;
  countPartial: boolean | null;
  model: SimScoringModel | null;
  efficiency: boolean | null;
  time: boolean | null;
  minEfficiency: number | null;
  /** Шаг П4б: «Прогон сценария» вопроса — оценивать или как симуляция; `null` — как в тесте. */
  graded: boolean | null;
  /** Шаг П4б: переопределения проверок цели в этом тесте. */
  checks: SimCheckOverrides;
}

/** Оценка вопроса-сценария для сохранения: ничего не задано — переопределения нет. */
function simulationScoring(own: OwnSimScoring): QuestionScoring | null {
  const hasPenalties = Object.keys(own.penalties).length > 0;
  const axes = {
    ...(own.efficiency !== null ? { efficiency: own.efficiency } : {}),
    ...(own.time !== null ? { time: own.time } : {}),
  };
  const hasAxes = Object.keys(axes).length > 0;
  const hasChecks = Object.keys(own.checks).length > 0;
  if (!hasPenalties && own.countPartial === null && own.model === null && !hasAxes && own.minEfficiency === null
    && own.graded === null && !hasChecks) return null;
  return {
    kind: "simulation",
    // П4б: при симуляции модель, оси, порог, штрафы и проверки сохраняются — вернутся при «Оценивать».
    ...(own.graded !== null ? { graded: own.graded } : {}),
    ...(hasChecks ? { checks: own.checks } : {}),
    ...(own.model !== null ? { model: own.model } : {}),
    ...(hasPenalties ? { penalties: own.penalties } : {}),
    ...(own.countPartial !== null ? { countPartial: own.countPartial } : {}),
    ...(hasAxes ? { axes } : {}),
    ...(own.minEfficiency !== null ? { minEfficiency: own.minEfficiency } : {}),
  };
}

/** Названия финалов сценария на первом устройстве, без повторов. */
function finaleCount(scenario: Scenario): number {
  const names = new Set<string>();
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== "object") return;
    const finish = (node as { finish?: { finale?: unknown } }).finish;
    if (finish && typeof finish.finale === "string" && finish.finale.trim()) names.add(finish.finale.trim());
    Object.values(node).forEach(walk);
  };
  walk(scenario.variants[0]?.scenes ?? []);
  return names.size;
}

/**
 * Сводка сценария в шапке окна: «Сценарий: 11 сцен, 1 ловушка, 4 проверки цели. »; в модели по осям — и маршруты
 * (эскизы 4.5, 4.7); у сценария без цели — сцены и финалы (эскиз 4.8, шаг П4б).
 */
function scenarioFacts(scenario: Scenario | null, byAxes: boolean): string {
  if (!scenario) return "";
  try {
    const s = summarizeScenario(scenario);
    const scenes = plural(s.scenes, ["сцена", "сцены", "сцен"]);
    if (!scenarioHasGoal(scenario)) {
      return `Сценарий без цели: ${scenes}, ${plural(finaleCount(scenario), ["финал", "финала", "финалов"])}. `;
    }
    const routes = scenario.variants[0]?.routes?.length ?? 0;
    const routeText = byAxes ? `, ${routes > 0 ? plural(routes, ["маршрут", "маршрута", "маршрутов"]) : "маршрутов нет"}` : "";
    return `Сценарий: ${scenes}, ${plural(s.traps, ["ловушка", "ловушки", "ловушек"])}, ${plural(s.checks, ["проверка", "проверки", "проверок"])} цели${routeText}. `;
  } catch {
    return "";
  }
}

/** Пояснение под «Прогон сценария»: что решил тест и что — вопрос (эскизы 4.5, 4.10). */
function gradedText(inherited: boolean, own: boolean | null): string {
  const test = `В тесте — ${inherited ? "оценивать" : "использовать как симуляцию"}.`;
  if (own === null) return test;
  return `${test} ${own ? "Здесь сценарий оценивается." : "Здесь сценарий используется как симуляция."}`;
}

export function QuestionScoringModal(props: QuestionScoringModalProps) {
  const {
    question, sectionName, sectionKind = "topic", simInherited, override,
    sectionDefaultPoints, testDefaultPoints, readOnly, onApply, onReset, onClose,
  } = props;

  // «Сценарий в ИС» (Э5а): у сценария вместо способа оценки — штрафы прогона по цепочке.
  const simulation = isSimulation(question.type);
  const ownSim = override?.scoringJson?.kind === "simulation" ? override.scoringJson : null;
  const [simPenalties, setSimPenalties] = useState<NonNullable<SimScoringSettings["penalties"]>>(ownSim?.penalties ?? {});
  const [simPartial, setSimPartial] = useState<boolean | null>(
    typeof ownSim?.countPartial === "boolean" ? ownSim.countPartial : null,
  );
  // Шаг П4: модель, оси и порог вопроса (эскизы 4.5–4.8).
  const [simModel, setSimModel] = useState<SimScoringModel | null>(ownSim?.model ?? null);
  const [simEfficiency, setSimEfficiency] = useState<boolean | null>(
    typeof ownSim?.axes?.efficiency === "boolean" ? ownSim.axes.efficiency : null,
  );
  const [simTime, setSimTime] = useState<boolean | null>(typeof ownSim?.axes?.time === "boolean" ? ownSim.axes.time : null);
  const [simThreshold, setSimThreshold] = useState(
    typeof ownSim?.minEfficiency === "number" ? shareToPercent(ownSim.minEfficiency) : "",
  );
  const scenario = simulation ? scenarioOf(question.dataJson) : null;
  // Шаг П4б (П4б-12): «Прогон сценария» вопроса и проверки цели в этом тесте (эскизы 4.5, 4.9, 4.10).
  const [simGraded, setSimGraded] = useState<boolean | null>(typeof ownSim?.graded === "boolean" ? ownSim.graded : null);
  const [simChecks, setSimChecks] = useState<SimCheckOverrides>(ownSim?.checks ?? {});
  const upper = simInherited ?? FALLBACK_SIM;
  // Сценарий без цели тест может только наблюдать (эскиз 4.8): выбора нет.
  const noGoal = simulation && !!scenario && !scenarioHasGoal(scenario);
  // Тест не оценивает прогон: у сценария нет цели или выбрано «Использовать как симуляцию».
  const ungraded = simulation && (noGoal || (simGraded ?? upper.graded) === false);
  const byAxes = (simModel ?? upper.model) === "axes";
  const hasRoutes = !!scenario?.variants.some((v) => (v.routes ?? []).length > 0);
  const efficiencyOn = hasRoutes && (simEfficiency ?? upper.axes.efficiency);
  const timeOn = simTime ?? upper.axes.time;
  // Порог уровнем выше: сценария, иначе теста (П4-2). `upper` разрешён без сценария — в нём порог теста.
  const scenarioThreshold = scenario?.settings?.minEfficiency;
  const inheritedThreshold: InheritedThreshold = typeof scenarioThreshold === "number"
    ? { share: scenarioThreshold, from: "scenario" }
    : { share: upper.minEfficiency, from: upper.minEfficiency !== null ? "test" : null };
  const ownThreshold = thresholdToShare(simThreshold);
  const thresholdInactive = !hasRoutes
    ? "Порог не применяется: у сценария нет маршрутов."
    : !efficiencyOn
      ? "Порог не применяется: эффективность пути не учитывается."
      : null;
  const activeThreshold = thresholdInactive ? null : (typeof ownThreshold === "number" ? ownThreshold : inheritedThreshold.share);

  const type = question.type as BuilderQuestionType;
  const options = questionOptions(question);

  // The constructor initialises from the per-test override config (T-40: the
  // question no longer carries its own scoring — the chain starts at the override).
  const initial = parseScoringJson(override?.scoringJson ?? null);
  const [points, setPoints] = useState(override?.points?.toString() ?? "");
  const [difficulty, setDifficulty] = useState(override?.difficulty?.toString() ?? "");
  const [mode, setMode] = useState<ScoringMode>(initial.mode);
  const [weights, setWeights] = useState<string[]>(initial.weights);
  const [tiers, setTiers] = useState<TierDraft[]>(initial.tiers);
  const [error, setError] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  // The preview scores the config as it stands in the constructor, not the saved
  // one — the point is to see what an edit does BEFORE «Применить» (PRD-10 §7).
  const draftScoring = buildScoringJson(type, options, mode, weights, tiers) as QuestionScoring | null;
  const gradable = !distributesBudget(type);

  const stale =
    !!override?.pinnedContentHash &&
    !!question.contentHash &&
    override.pinnedContentHash !== question.contentHash;

  const inheritedPoints = sectionDefaultPoints ?? testDefaultPoints ?? 1;

  const apply = () => {
    const parsedPoints = ungraded ? (noGoal ? null : parseOverrideNumber(points) ?? null) : parseOverrideNumber(points);
    const parsedDifficulty = parseOverrideNumber(difficulty, 100);
    if (parsedPoints === undefined) {
      setError("Балл должен быть целым числом не меньше 0.");
      return;
    }
    if (parsedDifficulty === undefined) {
      setError("Сложность должна быть целым числом от 0 до 100.");
      return;
    }
    if (simulation && !ungraded && byAxes && !thresholdInactive && ownThreshold === undefined) {
      setError("Порог эффективности — число больше 0 и не больше 100.");
      return;
    }
    // The constructor result is the override config. T-40: the question has no
    // own graded config to shadow, so exact mode with no built config = null
    // (no scoring override; the chain falls through to the system exact default).
    // Сценарий без цели не оценивается (П4-18, П4б-12): оценки у него нет. Поля другой модели не пишутся —
    // штрафы промаха и схода в модели по осям не действуют, а оси не действуют при штрафах. Симуляция
    // сохраняет настройки оценки рядом с `graded: false` — они вернутся при «Оценивать».
    const built = noGoal
      ? null
      : simulation
      ? simulationScoring({
          penalties: byAxes
            ? Object.fromEntries(Object.entries(simPenalties).filter(([k]) => (SIM_ACCURACY_KEYS as readonly string[]).includes(k)))
            : simPenalties,
          countPartial: simPartial,
          model: simModel,
          efficiency: byAxes && hasRoutes ? simEfficiency : null,
          time: byAxes ? simTime : null,
          minEfficiency: byAxes && !thresholdInactive && typeof ownThreshold === "number" ? ownThreshold : null,
          graded: simGraded,
          checks: simChecks,
        })
      : (buildScoringJson(type, options, mode, weights, tiers) as QuestionScoring | null);
    // Deferred: hand the patch to the editor draft. The section pins the
    // question's current contentHash and persists on «Сохранить».
    onApply({ points: parsedPoints, scoringJson: built ?? null, difficulty: parsedDifficulty });
  };

  return (
    <ModalDialog
      open
      onClose={onClose}
      size="l"
      title="Оценка вопроса в тесте"
      // Тема, а не «секция»: так этот же объект назван в «Составе» и в «Оценке ответа», а
      // два имени у одного места заставляют автора гадать, одно ли это.
      description={sectionKind === "scenario" ? `Пункт «${sectionName}»` : `Тема «${sectionName}»`}
      footer={
        <>
          {/* Левая зона футера (эскиз: ou-modal__foot--between). */}
          <Button
            className="tb-qscoring__foot-left"
            variant="ghost"
            leadingIcon={<RotateCcw size={14} aria-hidden="true" />}
            onClick={onReset}
            disabled={readOnly || !override}
            data-testid="qscoring-reset"
          >
            Сбросить настройку
          </Button>
          <Button variant="ghost" onClick={onClose} data-testid="qscoring-cancel">
            Отмена
          </Button>
          {gradable && !simulation && (
            <Button
              variant="secondary"
              onClick={() => setPreviewOpen(true)}
              data-testid="qscoring-preview"
            >
              Предпросмотр балла
            </Button>
          )}
          <Button
            variant="primary"
            onClick={apply}
            disabled={readOnly}
            data-testid="qscoring-apply"
          >
            Применить
          </Button>
        </>
      }
      data-testid="qscoring-modal"
    >
      {stale && (
        <Banner
          tone="warning"
          size="sm"
          title="Настройка устарела"
          description="Состав вариантов вопроса изменился после настройки оценки. Проверьте конфигурацию и примените — настройка перепривяжется к текущей версии вопроса."
          data-testid="qscoring-stale-banner"
        />
      )}

      {error && <Banner tone="error" size="sm" description={error} />}

      {simulation ? (
        <div className="tb-qscoring__recap" data-testid="qscoring-sim-recap">
          <b>{questionLabel(question)}</b>
          <br />
          {scenarioFacts(scenario, byAxes)}Базовая сложность вопроса: {question.difficulty ?? "не задана"}.{" "}
          {noGoal
            ? "Сцены, финалы и маршруты правятся в редакторе сценария; здесь — только оценка для этого теста."
            : "Сцены, действия и проверки правятся в редакторе сценария; здесь — только оценка для этого теста."}
        </div>
      ) : (
      <div className="tb-qscoring__recap">
        <b>{questionLabel(question)}</b>
        <br />
        Базовая сложность вопроса: {question.difficulty}. Текст и варианты правятся в банке
        вопросов; здесь — только оценка для этого теста.
      </div>
      )}

      <div className="tb-qscoring__modal-grid">
        <Input
          size="m"
          fullWidth
          label="Балл за вопрос в этом тесте"
          inputMode="numeric"
          value={ungraded ? "" : points}
          placeholder={ungraded ? undefined : inheritedPoints.toString()}
          disabled={readOnly || ungraded}
          hint={noGoal
            ? "Сценарий без цели баллов не приносит."
            : ungraded
              ? "Сценарий как симуляция баллов не приносит."
              : "Пусто — балл по цепочке умолчаний. 0 — вопрос без баллов в этом тесте."}
          onChange={(e) => setPoints(e.target.value)}
          data-testid="qscoring-points"
        />
        <Input
          size="m"
          fullWidth
          label="Сложность в этом тесте"
          inputMode="numeric"
          value={difficulty}
          placeholder={question.difficulty != null ? question.difficulty.toString() : "не задано"}
          disabled={readOnly}
          hint="Используется адаптивной выдачей. Пусто — базовая сложность вопроса."
          onChange={(e) => setDifficulty(e.target.value)}
          data-testid="qscoring-difficulty"
        />
      </div>

      {/* PRD-44 FR-10: распределение баллов не проверяется вовсе, поэтому
          градуированной цены у него нет — конструктор заменяется объяснением.
          Показать его отключённым значило бы намекнуть, что настройка существует,
          но чем-то заблокирована. */}
      {previewOpen && (
        <ScorePreviewModal
          type={type}
          options={options}
          correct={(question.correctJson ?? {}) as CorrectData}
          scoring={draftScoring}
          onClose={() => setPreviewOpen(false)}
        />
      )}

      {simulation && !noGoal && (
        <SimInheritChoice
          id="sim-qgraded"
          label="Прогон сценария"
          value={simGraded}
          onChange={setSimGraded}
          onLabel="Оценивать"
          offLabel="Использовать как симуляцию"
          desc={gradedText(upper.graded, simGraded)}
          disabled={readOnly}
          testId="sim-graded-choice"
        />
      )}

      {noGoal ? (
        <Box border="dashed" radius="m" pad={4} style={{ color: "var(--ou-fg-muted)" }} data-testid="qscoring-research-note">
          У сценария нет цели: тест может только наблюдать прогон. В балл и вердикт теста он не входит, модель, оси и
          порог к нему не применяются. Его результат — маршрут и финал участника, они видны в аналитике вопроса. Цель
          задаётся в редакторе сценария.
        </Box>
      ) : ungraded ? (
        <Box border="dashed" radius="m" pad={4} style={{ color: "var(--ou-fg-muted)" }} data-testid="qscoring-simulation-note">
          Прогон не входит в балл и вердикт теста: проверки цели не запускаются, прогон кончается финалом, кнопкой
          «Я закончил», если она включена в сценарии, выходом или по времени. Модель, оси, порог, штрафы и проверки цели
          к нему не применяются и сохраняются — вернутся, если выбрать «Оценивать». Результат прогона — финал и маршрут,
          они видны в аналитике вопроса.
        </Box>
      ) : simulation && byAxes ? (
        <div className="tb-qscoring__sim" data-testid="qscoring-sim-axes">
          <SimModelChoice value={simModel} inherited={upper.model} onChange={setSimModel} disabled={readOnly} />
          <div className="tb-qscoring__price">
            <span className="tb-qscoring__price-lbl">Оси</span>
          </div>
          <SimInheritChoice
            id="sim-qeff"
            label="Эффективность пути"
            value={hasRoutes ? simEfficiency : null}
            onChange={setSimEfficiency}
            onLabel="Учитывать"
            offLabel="Не учитывать"
            desc={hasRoutes
              ? axisInheritedText(upper.axes.efficiency)
              : "У сценария нет маршрутов: эффективность не оценивается и равна 100\u00a0%. Маршруты задаются в редакторе сценария."}
            disabled={readOnly || !hasRoutes}
            testId="sim-eff-choice"
          />
          <SimInheritChoice
            id="sim-qtime"
            label="Время выполнения"
            value={simTime}
            onChange={setSimTime}
            onLabel="Учитывать"
            offLabel="Не учитывать"
            desc={timeAxisText(upper.axes.time, timeOn, scenario?.settings?.normSeconds)}
            disabled={readOnly}
            testId="sim-time-choice"
          />
          <SimThresholdField
            value={simThreshold}
            inherited={inheritedThreshold}
            inactive={thresholdInactive}
            onChange={setSimThreshold}
            disabled={readOnly}
          />
          {scenario && activeThreshold !== null && <SimRouteLimits scenario={scenario} threshold={activeThreshold} />}
          <SimAccuracyHead />
          <SimPenaltiesTable
            value={simPenalties}
            inherited={upper.penalties}
            onChange={setSimPenalties}
            disabled={readOnly}
            label="Штрафы точности сценария в этом тесте"
            testIdPrefix="qscoring-sim"
            keys={SIM_ACCURACY_KEYS}
          />
          <Text as="p" variant="body-s" tone="muted">{SIM_ACCURACY_NOTE}</Text>
          <SimChecksSection scenario={scenario} value={simChecks} onChange={setSimChecks} disabled={readOnly} />
          <SimPartialChoice
            value={simPartial}
            inherited={upper.countPartial}
            onChange={setSimPartial}
            disabled={readOnly}
          />
        </div>
      ) : simulation ? (
        <div className="tb-qscoring__sim">
          <SimModelChoice value={simModel} inherited={upper.model} onChange={setSimModel} disabled={readOnly} />
          <div className="tb-qscoring__price">
            <span className="tb-qscoring__price-lbl">Цена ответа · штрафы</span>
            <Tag tone="neutral" variant="outline">% цены вопроса за каждый случай</Tag>
          </div>
          <SimPenaltiesTable
            value={simPenalties}
            inherited={(simInherited ?? FALLBACK_SIM).penalties}
            onChange={setSimPenalties}
            disabled={readOnly}
            label="Штрафы сценария в этом тесте"
            testIdPrefix="qscoring-sim"
          />
          <SimChecksSection scenario={scenario} value={simChecks} onChange={setSimChecks} disabled={readOnly} />
          <SimPartialChoice
            value={simPartial}
            inherited={(simInherited ?? FALLBACK_SIM).countPartial}
            onChange={setSimPartial}
            disabled={readOnly}
          />
        </div>
      ) : distributesBudget(type) ? (
        <Box border="dashed" radius="m" pad={4} style={{ color: "var(--ou-fg-muted)" }} data-testid="qscoring-allocation-note">
          Распределение баллов не проверяется и баллов не приносит: его результат — вклад в шкалы,
          который задаётся на вкладке «Вклады вопросов». Цена ответа к типу неприменима.
        </Box>
      ) : (
      <ScoringBuilder
        type={type}
        options={options}
        mode={mode}
        setMode={setMode}
        weights={weights}
        setWeights={setWeights}
        tiers={tiers}
        setTiers={setTiers}
      />
      )}
    </ModalDialog>
  );
}
