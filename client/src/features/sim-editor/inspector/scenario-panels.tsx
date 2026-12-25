/**
 * @module features/sim-editor/inspector/scenario-panels
 * @description The properties of the scenario, its operations and its goal (plan Э4, task 6).
 *
 * - The scenario (cards 8.1, 8.2): «Название», «Задание участнику», «Система» and «Язык системы»; «Время» — the norm
 *   and the limit as «м:сс»; «Участнику» — the hints after steps without progress, the three counters and, in a
 *   «Кнопка „Я закончил“» of any scenario (card 8.3, step П4б); «Стоимость действий» and «Эффективность» — the threshold
 *   with what it means in steps against the optimum of the routes (plan Э7, task 3).
 * - An operation (card 8.13): «Название», «Идентификатор» (every reference follows it), «Где отмечается» — the events
 *   with «Отметить операцию», «В условиях цели», «Удалить операцию» (with references — the dialog of card 8.16).
 * - The goal (card 8.15): the outcome rule, the weights of the checks, «Проверка достижения» by device — the events
 *   with «Завершить прогон».
 * - A goal check (cards 8.4, 8.14): «Название проверки» named after its first condition when empty, «Засчитана, если
 *   выполнены» from two conditions up, the conditions of Р1 (Э4-26), «Критичная», «Вес» and the weights of the goal.
 */
import { Accordion, AccordionItem, Button, FormField, IconButton, SegmentedControl, Select, Switch, Text, Textarea } from "@skillum/ui-kit";
import { useEffect, useState } from "react";
import type { ConditionAtom, OperationDef, Scenario } from "@shared/sim/contract";
import { atomsOf, type GoalJoin } from "../document/conditions";
import { goalCheckName, operationTitleError, OPERATION_TITLE_ERRORS, renameOperation, setGoalCheck, setGoalCheckWhen } from "../document/goal";
import { setMeta, setSettings } from "../document/scenario-props";
import { RowParams } from "../reactions/condition-rows";
import { Icon } from "../window/icons";
import { CostsTable, decimalText, parseDecimal, SHARE_ERROR } from "./cost-fields";
import { CommitInput } from "./fields";
import {
  TIME_ERROR, finishPlaces, formatWeight, goalAtomKind, goalAtomKinds, goalTotals, newGoalAtom, operationMarks, parseTime,
  timeText, totalText, type EventPlace, type GoalAtomKind,
} from "./goal-facts";
import type { ApplyEdit } from "./object-panels";

/** Applies one named change; changes with the same `merge` key in a row are one edit. */
export type ApplyMerged = (label: string, run: (s: Scenario) => Scenario | null, merge?: string) => void;

/** The languages of the system (card 8.1). */
const LANGUAGES = [{ value: "ru", label: "Русский" }, { value: "en", label: "English" }];

/** The hint of the hint threshold (card 8.2). */
const STALLS_DESC =
  "Шаг без продвижения — действие, которое не засчитало веху маршрута: промах, лишний шаг, отказ системы, уход с маршрута. Tab и прокрутка не считаются. Счётчик сбрасывают пройденная веха и закрытая подсказка";

/** The hint of «Кнопка „Я закончил“» (card 8.3). */
const DONE_DESC =
  "Кнопка на панели плеера, когда тест использует сценарий как симуляцию: участник сам заявляет, что задание выполнено, — прогон завершается с исходом «Закончил сам». В оцениваемом прогоне кнопки нет: конец прогона решают проверки цели. Выключена — прогон кончается финалом, лимитом времени или «Выйти досрочно»";

/**
 * The hint of «Порог эффективности» (card 8.2): with the optimum of the routes the threshold reads as a cost.
 *
 * @param threshold - The threshold, if set.
 * @param optimum - The optimum of the routes in steps, if counted.
 * @returns The hint.
 */
export function thresholdHint(threshold: number | undefined, optimum: number | null | undefined): string {
  const head = "Прогон с эффективностью ниже порога не засчитывается в тесте.";
  const tail = "Пусто — порога нет";
  if (optimum == null || optimum <= 0) return `${head} ${tail}`;
  const opt = `Оптимум сейчас ${decimalText(optimum)} шага`;
  if (threshold === undefined) return `${head} ${opt}. ${tail}`;
  return `${head} ${opt}: при пороге ${decimalText(threshold)} — не дороже ${decimalText(Math.floor((optimum / threshold) * 10) / 10)} шагов. ${tail}`;
}

/** A row «icon · text · chevron» that leads somewhere (cards 8.13, 8.15). */
function PlaceRow(p: { text: string; label: string; onGo: () => void }) {
  return (
    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
      <Icon name="monitor" size={14} />
      <Text variant="body-s">{p.text}</Text>
      <span className="ou-grow" />
      <IconButton icon={<Icon name="chevron-right" size={14} />} aria-label={p.label} title={p.label} size="xs" onClick={p.onGo} />
    </div>
  );
}

/** A text area applied on leaving it; an empty text is refused with the message under the field. */
function TaskArea(p: { value: string; onCommit: (v: string) => void }) {
  const [draft, setDraft] = useState(p.value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setDraft(p.value); setError(null); }, [p.value]);
  return (
    <Textarea
      size="s"
      rows={4}
      fullWidth
      aria-label="Задание"
      value={draft}
      error={error ?? undefined}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft === p.value) return;
        if (!draft.trim()) { setError("Введите задание"); return; }
        setError(null);
        p.onCommit(draft);
      }}
    />
  );
}

/** Props of {@link ScenarioPanel}. */
export interface ScenarioPanelProps {
  scenario: Scenario;
  apply: ApplyEdit;
  /** Not 0: «Цены действий в настройках сценария» was followed — «Стоимость действий» opens; each new value again. */
  openCosts?: number;
  /** The optimum of the routes in steps, when it is counted (plan Э7, decision Э7-8). */
  optimum?: number | null;
}

/**
 * The properties of the scenario.
 *
 * @param p - The scenario and what applies a change.
 * @returns The fields.
 */
export function ScenarioPanel(p: ScenarioPanelProps) {
  const { scenario: s, apply } = p;
  const st = s.settings ?? {};
  const hintsOn = st.hints?.enabled !== false;
  const stalls = st.hints?.afterStalls ?? 3;
  const counters = st.counters ?? {};
  const routes = s.variants.some((v) => (v.routes?.length ?? 0) > 0);
  const lang = s.meta.language ?? "ru";
  const langs = LANGUAGES.some((l) => l.value === lang) ? LANGUAGES : [...LANGUAGES, { value: lang, label: lang }];
  const time = (key: "normSeconds" | "limitSeconds", label: string) => (v: string) => {
    const t = parseTime(v);
    if (t === "error") return TIME_ERROR;
    apply(label, (d) => setSettings(d, { [key]: t ?? undefined }));
    return null;
  };
  const counter = (key: "actions" | "errors" | "idle", on: boolean) =>
    apply("Счётчик участника", (d) => setSettings(d, { counters: { ...counters, [key]: on || undefined } }));
  const opened = p.openCosts ? ["costs"] : [];
  return (
    <>
      <FormField label="Название">
        <CommitInput
          value={s.meta.title}
          label="Название"
          onCommit={(t) => { if (!t.trim()) return "Введите название"; apply("Переименовать сценарий", (d) => setMeta(d, { title: t.trim() })); return null; }}
        />
      </FormField>
      <FormField label="Задание участнику">
        <TaskArea value={s.meta.task} onCommit={(t) => apply("Изменить задание", (d) => setMeta(d, { task: t }))} />
      </FormField>
      <div className="tb-simed-pair">
        <FormField label="Система" hint="Видна в сводке сценария в вопросе">
          <CommitInput value={s.meta.system ?? ""} label="Система" placeholder="название системы" onCommit={(t) => { apply("Изменить систему", (d) => setMeta(d, { system: t })); }} />
        </FormField>
        <FormField label="Язык системы">
          <Select size="s" fullWidth aria-label="Язык системы" value={lang} options={langs} onChange={(v) => apply("Изменить язык системы", (d) => setMeta(d, { language: v }))} />
        </FormField>
      </div>
      <Accordion key={p.openCosts ?? 0} variant="plain" type="multiple" defaultValue={opened}>
        <AccordionItem value="time" title="Время">
          <div className="tb-simed-pair">
            <FormField label="Норма">
              <CommitInput value={timeText(st.normSeconds)} label="Норма времени" onCommit={time("normSeconds", "Изменить норму времени")} />
            </FormField>
            <FormField label="Лимит">
              <CommitInput value={timeText(st.limitSeconds)} label="Лимит" placeholder="без лимита" onCommit={time("limitSeconds", "Изменить лимит времени")} />
            </FormField>
          </div>
        </AccordionItem>
        <AccordionItem value="participant" title="Участнику">
          <div className="ou-stack ou-stack--gap-3">
            <Switch
              size="s"
              label="Подсказки, если застрял"
              checked={hintsOn}
              onChange={(e) => apply("Подсказки участнику", (d) => setSettings(d, { hints: { ...(st.hints ?? {}), enabled: e.target.checked ? undefined : false } }))}
            />
            {hintsOn && (
              <FormField label="Подсказка после шагов без продвижения подряд" hint={STALLS_DESC}>
                <CommitInput
                  value={String(stalls)}
                  label="Подсказка после шагов без продвижения подряд"
                  width={120}
                  onCommit={(v) => {
                    const n = Number(v.trim());
                    if (!Number.isInteger(n) || n < 1) return "Целое число от 1";
                    apply("Порог подсказки", (d) => setSettings(d, { hints: { ...(st.hints ?? {}), afterStalls: n === 3 ? undefined : n } }));
                    return null;
                  }}
                />
              </FormField>
            )}
            <Switch size="s" label="Счётчик действий" description="Участник видит число принятых действий" checked={counters.actions === true} onChange={(e) => counter("actions", e.target.checked)} />
            <Switch
              size="s"
              label="Счётчик ошибок"
              description="Отказы системы и неверные значения. Клик мимо зон — не ошибка, он в лишних шагах"
              checked={counters.errors === true}
              onChange={(e) => counter("errors", e.target.checked)}
            />
            <Switch
              size="s"
              label="Счётчик лишних шагов"
              description="Шаги без продвижения: промахи, действия без вехи, возврат на пройденную веху, закрытие меню. Без маршрутов недоступен"
              checked={counters.idle === true}
              disabled={!routes && counters.idle !== true}
              onChange={(e) => counter("idle", e.target.checked)}
            />
            {/* Step П4б (decisions П4б-6, П4б-13): any scenario — the test decides whether its run is graded. */}
            <Switch
              size="s"
              label="Кнопка «Я закончил»"
              description={DONE_DESC}
              checked={st.finishButton !== false}
              onChange={(e) => apply("Кнопка «Я закончил»", (d) => setSettings(d, { finishButton: e.target.checked ? undefined : false }))}
            />
          </div>
        </AccordionItem>
        <AccordionItem value="costs" title="Стоимость действий">
          <CostsTable costs={st.costs} onCommit={(costs) => apply("Стоимость действий", (d) => setSettings(d, { costs }))} />
        </AccordionItem>
        <AccordionItem value="efficiency" title="Эффективность">
          <FormField label="Порог эффективности" hint={thresholdHint(st.minEfficiency, p.optimum)}>
            <CommitInput
              value={st.minEfficiency === undefined ? "" : decimalText(st.minEfficiency)}
              label="Порог эффективности"
              placeholder="нет"
              width={100}
              onCommit={(v) => {
                const n = parseDecimal(v);
                if (Number.isNaN(n) || (n !== null && !(n > 0 && n <= 1))) return SHARE_ERROR;
                apply("Порог эффективности", (d) => setSettings(d, { minEfficiency: n ?? undefined }));
                return null;
              }}
            />
          </FormField>
        </AccordionItem>
      </Accordion>
    </>
  );
}

/** Props of {@link OperationPanel}. */
export interface OperationPanelProps {
  scenario: Scenario;
  operation: OperationDef;
  apply: ApplyEdit;
  /** A new id: returns the message under the field when it is refused. */
  onOperationId: (id: string) => string | null;
  /** «Удалить операцию»: at once, or the dialog of the references. */
  onDelete: () => void;
  /** The chevron of «Где отмечается»: the event in the «Реакции» tab. */
  onGoEvent: (place: EventPlace) => void;
  /** Just added by «+» of «Операции»: «Название» takes the focus with its text selected (card 8.13). */
  fresh?: boolean;
}

/**
 * The properties of an operation.
 *
 * @param p - The operation and what its fields do.
 * @returns The fields.
 */
export function OperationPanel(p: OperationPanelProps) {
  const { scenario: s, operation: op, apply } = p;
  const marks = operationMarks(s, op.id);
  const inGoal = (s.goal?.checks ?? [])
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => atomsOf(c.when).atoms.some((a) => "operation" in a && a.operation === op.id));
  return (
    <>
      <FormField label="Название">
        <CommitInput
          value={op.title}
          label="Название"
          focusOnMount={p.fresh}
          onCommit={(t) => {
            const err = operationTitleError(s, t, op.id);
            if (err) return OPERATION_TITLE_ERRORS[err];
            apply("Переименовать операцию", (d) => renameOperation(d, op.id, t));
            return null;
          }}
        />
      </FormField>
      <FormField label="Идентификатор">
        <CommitInput value={op.id} label="Идентификатор" onCommit={(id) => p.onOperationId(id.trim())} />
      </FormField>
      <FormField label="Где отмечается" hint="Отмечает реакция «Отметить операцию» в ветке события сцены">
        {marks.length ? (
          <div className="ou-stack ou-stack--gap-1">
            {marks.map((m, i) => <PlaceRow key={i} text={m.text} label="Открыть во вкладке «Реакции»" onGo={() => p.onGoEvent(m)} />)}
          </div>
        ) : <Text variant="body-s" tone="muted">Ни одна реакция не отмечает операцию</Text>}
      </FormField>
      <FormField label="В условиях цели">
        {inGoal.length ? (
          <div className="ou-stack ou-stack--gap-1">
            {inGoal.map(({ c, i }) => (
              <Text key={i} variant="body-s">{`«${goalCheckName(s, c, i)}» — ${c.critical !== false ? "критичная, " : ""}вес ${formatWeight(c.weight ?? 1)}`}</Text>
            ))}
          </div>
        ) : <Text variant="body-s" tone="muted">Не участвует</Text>}
      </FormField>
      <Text variant="caption" tone="muted">
        {marks.length || inGoal.length
          ? "Операция в условиях цели должна отмечаться на каждом устройстве, иначе цель там не выполнить"
          : "Операцию можно объявить и нигде не задействовать — это не ошибка"}
      </Text>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button variant="ghost" size="s" leadingIcon={<Icon name="trash-2" />} onClick={p.onDelete}>Удалить операцию</Button>
      </div>
    </>
  );
}

/**
 * «Монитор WUXGA: вход на сцену «…»» for every device: where its runs finish.
 *
 * @param s - The scenario.
 * @returns The places, and the devices with none.
 */
function finishByDevice(s: Scenario): { places: EventPlace[]; none: string[] } {
  const places = finishPlaces(s);
  const none = s.variants.filter((v) => !places.some((x) => x.device === v.id)).map((v) => v.title);
  return { places, none };
}

/** Props of {@link GoalPanel}. */
export interface GoalPanelProps {
  scenario: Scenario;
  /** The chevron of «Проверка достижения»: the scene of the finish, or its event. */
  onGoFinish: (place: EventPlace) => void;
}

/**
 * The properties of the goal.
 *
 * @param p - The scenario and where its finish leads.
 * @returns The fields.
 */
export function GoalPanel(p: GoalPanelProps) {
  const t = goalTotals(p.scenario);
  const fin = finishByDevice(p.scenario);
  return (
    <>
      <FormField label="Исход прогона" hint="Проверки выполняются в момент финала. «Провал» по реакции заканчивает прогон сразу, без проверок">
        <div className="ou-stack ou-stack--gap-0">
          <Text variant="body-s">Все проверки прошли — успех</Text>
          <Text variant="body-s">Не прошли только некритичные — частичный успех</Text>
          <Text variant="body-s">Не прошла критичная — провал</Text>
        </div>
      </FormField>
      <FormField label="Проверки" hint="При частичном успехе балл — доля веса прошедших проверок. Засчитывать ли частичное выполнение, решают настройки оценки теста">
        <div className="ou-lgrid ou-lgrid--gap-1" style={{ gridTemplateColumns: "auto 1fr", columnGap: "var(--ou-space-6)" }}>
          <Text variant="body-s" tone="muted">Всего</Text>
          <Text variant="body-s">{totalText(t.all)}</Text>
          <Text variant="body-s" tone="muted">Критичные</Text>
          <Text variant="body-s">{totalText(t.critical)}</Text>
          <Text variant="body-s" tone="muted">Некритичные</Text>
          <Text variant="body-s">{totalText(t.other)}</Text>
        </div>
      </FormField>
      <FormField
        label="Проверка достижения"
        hint="Достижение цели проверяется, когда прогон доходит до финала устройства — сцены, на которой стоят его реакции «Завершить прогон». Финал у каждого устройства свой, проверки одни для всех"
      >
        <div className="ou-stack ou-stack--gap-1">
          {fin.places.map((f, i) => <PlaceRow key={i} text={f.text} label="Перейти к финалу" onGo={() => p.onGoFinish(f)} />)}
          {fin.none.map((d) => <Text key={d} variant="body-s">{`${d}: реакции «Завершить прогон» нет`}</Text>)}
        </div>
      </FormField>
    </>
  );
}

/** Props of {@link GoalCheckPanel}. */
export interface GoalCheckPanelProps {
  scenario: Scenario;
  index: number;
  apply: ApplyMerged;
}

/**
 * The properties of a goal check.
 *
 * @param p - The check and what applies a change.
 * @returns The fields.
 */
export function GoalCheckPanel(p: GoalCheckPanelProps) {
  const { scenario: s, index, apply } = p;
  const check = s.goal?.checks[index];
  if (!check) return null;
  const { atoms, join } = atomsOf(check.when);
  const auto = goalCheckName(s, { ...check, title: undefined }, index);
  const t = goalTotals(s);
  const fin = finishPlaces(s);
  const write = (next: ConditionAtom[], j: GoalJoin, label: string, merge?: string) =>
    apply(label, (d) => setGoalCheckWhen(d, index, next, j), merge);
  const setAtom = (i: number, a: ConditionAtom, label: string, merge?: string) => write(atoms.map((x, k) => (k === i ? a : x)), join, label, merge);
  const addable = goalAtomKinds(null).map((k) => newGoalAtom(s, k.kind)).find((a) => a !== null) ?? null;
  const finText = fin.length ? ` · финал ${fin.map((f) => {
    const [dev, rest] = [f.text.slice(0, f.text.indexOf(": ")), f.text.slice(f.text.indexOf(": ") + 2)];
    return `«${dev}» — ${rest}`;
  }).join(", ")}` : "";
  return (
    <>
      <FormField label="Название проверки" hint="Необязательно. Пустое — проверка называется по первому условию: так в дереве, в итоге прогона и в аналитике">
        <CommitInput value={check.title ?? ""} label="Название проверки" placeholder={auto} onCommit={(v) => { apply("Переименовать проверку", (d) => setGoalCheck(d, index, { title: v })); }} />
      </FormField>
      {atoms.length > 1 && (
        <FormField label="Засчитана, если выполнены">
          <SegmentedControl
            size="s"
            stretch
            aria-label="Как объединять условия"
            value={join}
            items={[{ value: "all", label: "Все условия" }, { value: "any", label: "Любое условие" }]}
            onChange={(v: string) => write(atoms, v as GoalJoin, "Изменить условие проверки")}
          />
        </FormField>
      )}
      {atoms.length > 0 && (
        <div className="tb-simed-sw__terms">
          {atoms.map((a, i) => {
            const kind = goalAtomKind(a);
            return (
              <div key={i} className="tb-simed-sw__row">
                <div className="tb-simed-sw__rowhead">
                  <div className="tb-simed-sw__kind">
                    <Select
                      size="s"
                      fullWidth
                      aria-label="Что проверяем"
                      value={kind ?? undefined}
                      placeholder="Что проверяем"
                      options={goalAtomKinds(kind).map((k) => ({ value: k.kind, label: k.title, disabled: k.kind !== kind && !newGoalAtom(s, k.kind) }))}
                      onChange={(v) => {
                        const field = "field" in a ? a.field : "empty" in a ? a.empty[0] : "filled" in a ? a.filled[0] : undefined;
                        const next = newGoalAtom(s, v as GoalAtomKind, field);
                        if (next) setAtom(i, next, "Изменить условие проверки");
                      }}
                    />
                  </div>
                  <IconButton
                    icon={<Icon name="x" size={14} />}
                    aria-label="Убрать из условия"
                    title="Убрать из условия"
                    size="xs"
                    onClick={() => write(atoms.filter((_, k) => k !== i), join, "Убрать условие проверки")}
                  />
                </div>
                <div className="tb-simed-sw__params">
                  {"operation" in a ? (
                    <>
                      <Select
                        size="s"
                        fullWidth
                        aria-label="Операция"
                        value={a.operation}
                        options={(s.operations ?? []).map((o) => ({ value: o.id, label: o.title }))}
                        onChange={(v) => setAtom(i, { operation: v, done: a.done }, "Изменить условие проверки")}
                      />
                      <SegmentedControl
                        size="s"
                        aria-label="Состояние операции"
                        value={a.done ? "done" : "not"}
                        items={[{ value: "done", label: "выполнена" }, { value: "not", label: "не выполнена" }]}
                        onChange={(v: string) => setAtom(i, { operation: a.operation, done: v === "done" }, "Изменить условие проверки")}
                      />
                    </>
                  ) : (
                    <RowParams
                      scenario={s}
                      atom={a}
                      mergeKey={`goal:${index}:${i}`}
                      onAtom={(x, label, merge) => setAtom(i, x, label === "Изменить условие" ? "Изменить условие проверки" : label, merge)}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Button
          variant="ghost"
          size="s"
          leadingIcon={<Icon name="plus" />}
          disabled={!addable}
          onClick={() => { if (addable) write([...atoms, addable], join, "Добавить условие проверки"); }}
        >
          Добавить условие
        </Button>
      </div>
      <Switch size="s" label="Критичная" checked={check.critical !== false} onChange={(e) => apply("Критичность проверки", (d) => setGoalCheck(d, index, { critical: e.target.checked }))} />
      <FormField label="Вес">
        <CommitInput
          value={formatWeight(check.weight ?? 1)}
          label="Вес"
          width={120}
          onCommit={(v) => {
            const n = Number(v.trim().replace(",", "."));
            if (!(n > 0)) return "Число больше нуля";
            apply("Вес проверки", (d) => setGoalCheck(d, index, { weight: n === 1 ? undefined : n }));
            return null;
          }}
        />
      </FormField>
      <Text variant="body-s" tone="muted">{`Вес всех проверок ${formatWeight(t.all.weight)} · проверки одни для всех устройств и выполняются в момент финала${finText}`}</Text>
    </>
  );
}
