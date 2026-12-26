/**
 * @module features/analytics/test/item-breakdown
 * @description PRD-66 FR-24 — FR-26: разбор одного задания.
 *
 * Таблица вкладки говорит, ЧТО с заданием не так; разбор — ГДЕ именно. Трудность и
 * дискриминативность стоят плитками в одном ряду со временем и замыслом автора: у каждой
 * величины два-три числа, и отдельная карточка под каждую осталась бы пустой на три четверти.
 *
 * Разрез по крайним группам — не украшение: именно он показывает, ЧЕМ дистрактор привлекателен.
 * Доли считаются ОТ СВОЕЙ ГРУППЫ (FR-26b) — колонка целиком даёт сто процентов, — и это главный
 * источник непонимания, поэтому знаменатель назван в подсказке заголовка.
 *
 * Группы различают КОЛОНКИ и подписи, а не цвет (FR-26c): проверка палитры показала, что пара
 * «акцент + синий» неразличима при дейтеранопии.
 */
import type { ReactNode } from "react";
import {
  Button, Card, CardBody, CardHeader, DataGrid, EmptyState, Grid, Stack, Tag, Text,
} from "@skillum/ui-kit";
import { ArrowLeft } from "lucide-react";

import { renderBlanksText } from "@shared/questions/blanks-render";

import type { GlossaryKey } from "../glossary";
import type { UnitsView } from "./answer-distribution";

import { TermHint } from "./term-hint";
// Общий формат чисел: типографский минус (U+2212). Своя копия без него печатала «-0,33» на
// плитке поправки — дефис в колонке чисел читается как прочерк (приёмка 5.5).
import { COEFFICIENT_MIN, num } from "./psychometrics-format";
import { countShare, percentOfShare } from "../format";
import { itemRestCaption, sampleSize, type ItemRestView } from "./item-rest";

import { QuestionTypeIcon } from "@/features/tests/editor/sections/question-type-icon";
import type { QuestionType } from "@shared/questions/question-type";
import { pluralize } from "@/lib/i18n";

/** Вариант ответа с частотами и признаками. */
export interface OptionRow {
  index: number;
  label: string;
  correct: boolean;
  /** How many answers chose the option. */
  count: number;
  /** Share of the received answers, 0-1. */
  share: number;
  bottomShare: number | null;
  topShare: number | null;
  /** Correlation of choosing the option with the score of the whole test. */
  restCorrelation: number | null;
  dead: boolean;
  inverted: boolean;
  /** Верный вариант, который выбирают слабые, — симптом испорченного ключа. */
  correctButWeak?: boolean;
}

/** Разбор задания — то, что отдаёт `GET .../psychometrics/:testId/items/:questionId`. */
export interface ItemBreakdownView {
  questionId: string;
  prompt: string;
  questionType: string;
  /**
   * The coefficient inside the topic comes with its own sample (`ItemRestView`): the tile names the
   * topic and N, or the reason there is no number.
   */
  item: ItemRestView & {
    difficulty: number | null;
    /** `insufficient` — наблюдений меньше порога трудности: число случайно, плитка его не печатает (Э4а). */
    difficultyConfidence?: "insufficient" | "tentative" | "reliable";
    /** `insufficient` — наблюдений меньше порога коэффициентов (30): r и D случайны (Э4а). */
    coefficientConfidence?: "insufficient" | "tentative" | "reliable";
    correctedDifficulty: number | null;
    discrimination: number | null;
    declaredDifficulty: number | null;
    timing: { medianMs: number; q1Ms: number; q3Ms: number; measured: number } | null;
  };
  /** Presentations and answers of the question — the rule of the table columns. */
  presentation?: { presentations: number; answers: number; skipShare: number | null; unknownPassages: number };
  /** Answers the option shares are taken of; `null` — the question has no options. */
  optionAnswers?: number | null;
  groups: { size: number; share: number; topDifficulty: number; bottomDifficulty: number } | null;
  options: OptionRow[] | null;
  /** Э4а: сопоставление, ранжирование, пропуски — разбор по единицам со слабыми и сильными. */
  units?: UnitsView | null;
  /** Редакции содержания, встреченные в выборке (FR-49). */
  versions?: VersionRow[];
  /** Тема вопроса — первая часть подзаголовка «Тема · подтема · N наблюдений». */
  topicName?: string;
  /** Подтемы вопроса — его теги (PRD-11). */
  tags?: string[];
  /** Отпечаток текущей редакции вопроса; `null` — неизвестен. */
  currentVersion?: string | null;
  /**
   * По какой редакции посчитана карточка: отпечаток, `null` — «версия неизвестна»; поля нет —
   * редакция одна, и карточка считается по всей выборке.
   */
  selectedVersion?: string | null;
}

/** Строка таблицы редакций. */
export interface VersionRow {
  psychoHash: string | null;
  observations: number;
  difficulty: number | null;
  /** Discrimination inside the topic over this edition; `null` — `itemRestGap` says why. */
  itemRest?: number | null;
  firstAt: string;
  lastAt: string;
}

export interface ItemBreakdownPanelProps {
  view: ItemBreakdownView;
  /**
   * Вернуться к таблице вопросов. Не задан — у панели нет своей шапки: на уровне вопроса (Э2)
   * заголовок и путь назад даёт шапка уровня с крошками.
   */
  onBack?: () => void;
  /** Э4а: порог наблюдений инстанса — с него считаются трудность и доли вариантов. */
  minObservations?: number;
  /**
   * Э4а: полный вид распределения ответов у вопроса без вариантов (сопоставление, ранжирование,
   * пропуски, короткий ответ) — его собирает страница, у которой есть строка таблицы вопросов.
   */
  distribution?: ReactNode;
}


/** Доля как процент для чтения: сервер отдаёт здесь доли 0-1, а не проценты. */
const percent = percentOfShare;

/** Время в минутах и секундах — так его и читают. */
function duration(ms: number | null): string {
  if (ms === null) return "—";
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Линейчатая шкала доли: значение, за ним дорожка (FR-26a).
 *
 * Шкалы обеих колонок одной длины, поэтому строки и колонки сравниваются взглядом: у верного
 * ответа длиннее правая шкала, у работающего дистрактора — левая, у мёртвого варианта обе
 * почти пусты.
 */
function ShareScale({ value }: { value: number | null }) {
  if (value === null) return <Text variant="body-s" tone="muted">—</Text>;
  return (
    <span className="tb-psy-scale">
      <span className="tb-psy-scale__value ou-text ou-text--body-s">{percent(value)}</span>
      <span className="tb-psy-scale__track">
        <span className="tb-psy-scale__fill" style={{ width: `${Math.round(value * 100)}%` }} />
      </span>
    </span>
  );
}

/** Признак варианта: симптом словами, без догадки о причине. */
function optionFlag(option: OptionRow): { tone: "success" | "warning" | "error"; label: string } {
  // Верный вариант, который выбирают СЛАБЫЕ, — самый яркий симптом испорченного ключа, и
  // нейтральный ярлык «Верный ответ» на нём читался бы как «здесь всё в порядке».
  if (option.correct && option.correctButWeak) return { tone: "error", label: "Верный ответ выбирают слабые" };
  // Что вариант верный, уже сказано подписью под ним; колонка отвечает на другой вопрос —
  // работает ли он (эскиз).
  if (option.correct) return { tone: "success", label: "Работает" };
  if (option.dead) return { tone: "warning", label: "Мёртвый вариант" };
  if (option.inverted) return { tone: "error", label: "Выбирают сильные" };
  return { tone: "success", label: "Работает" };
}

/**
 * На сколько пунктов замысел может разойтись с наблюдением, не считаясь расхождением (FR-18a).
 *
 * Десять пунктов шкалы 0–100: автор ставит сложность на глаз, и разница в пять-семь пунктов —
 * точность его оценки, а не находка.
 */
const INTENT_TOLERANCE = 10;

/** Вывод о расхождении заданной и полученной по ответам сложности словами (FR-18a, Э4а). */
function intentVerdict(declared: number, observed: number): string {
  const gap = observed - declared;
  if (Math.abs(gap) <= INTENT_TOLERANCE) return "расхождения нет";
  return gap > 0 ? `труднее заданной на ${gap}` : `легче заданной на ${-gap}`;
}

/** «Нужно ещё 4 наблюдения · собрано 6» — подпись плитки «мало данных» (Э4а). */
export function missingCaption(need: number, have: number): string {
  const missing = Math.max(0, need - have);
  return `нужно ещё ${missing} ${pluralize(missing, "наблюдение", "наблюдения", "наблюдений")} · собрано ${have}`;
}

/**
 * Плитка разбора: число, термин с подсказкой, подпись. Пустое значение («мало данных», «не
 * применимо», «не задана») — словом тоном потише и меньшим кеглем: крупное слово рядом с
 * крупными числами читалось бы как число (эскиз Э4а).
 */
export function Tile({ value, entry, term, caption, empty = false }: {
  value: ReactNode;
  entry: GlossaryKey;
  term?: string;
  caption: ReactNode;
  empty?: boolean;
}) {
  return (
    <Card variant="outlined">
      <CardBody>
        <Stack gap={1} align="center">
          {empty
            ? <Text variant="heading-m" tone="muted">{value}</Text>
            : <Text variant="display-s" weight="bold">{value}</Text>}
          <Text variant="body-s" tone="muted" align="center"><TermHint entry={entry} term={term} /></Text>
          <Text variant="body-xs" tone="subtle" align="center">{caption}</Text>
        </Stack>
      </CardBody>
    </Card>
  );
}

/**
 * Плитка «Сложность: задана → по ответам» (решение владельца 2026-10-04).
 *
 * Показывается всегда: незаданная — «не задана», а не подставленная 50, и расхождение с ней не
 * считается; нет наблюдаемой — заданная и подпись, почему по ответам числа нет.
 */
export function IntentTile({ declared, observed, missing }: {
  declared: number | null;
  /** Сложность по ответам 0-100; `null` — её нет, и подпись говорит почему. */
  observed: number | null;
  /** Почему по ответам числа нет. */
  missing: string;
}) {
  if (observed === null) {
    return (
      <Tile
        entry="intent"
        value={declared === null ? "не задана" : declared}
        empty={declared === null}
        caption={missing}
      />
    );
  }
  if (declared === null) {
    return (
      <Tile
        entry="intent"
        value={<><Text as="span" variant="display-s" tone="muted">не задана</Text> → {observed}</>}
        caption="расхождение не считается: сложность вопросу не задана"
      />
    );
  }
  return (
    <Tile entry="intent" value={`${declared} → ${observed}`} caption={intentVerdict(declared, observed)} />
  );
}

/**
 * Tile of the discrimination inside the topic: the number with the topic and N, or «мало данных» / a
 * dash with the reason. Shared with the page of a scenario question.
 *
 * @param props - dictionary entry, the coefficient and the topic
 */
export function ItemRestTile({ entry, view, topicName }: {
  entry: "itemRest" | "simItemRest";
  view: ItemRestView;
  topicName?: string;
}) {
  const few = view.itemRestGap === "fewPassages";
  return (
    <Tile
      entry={entry}
      term="Дискриминативность (r)"
      value={few ? "мало данных" : num(view.itemRest)}
      empty={few || view.itemRest === null}
      caption={itemRestCaption(view, topicName)}
    />
  );
}

/** Ориентир трудности из FR-13 — стоит под числом всегда, чтобы было с чем сравнить. */
const DIFFICULTY_RANGE = "приемлемо: 0,20 — 0,80";

/**
 * Подпись плитки трудности: ориентир и, если число за ним, вывод (FR-13).
 *
 * Границы — те же, что у признаков списка: ниже 0,20 «слишком трудный», выше 0,90 «слишком
 * лёгкий». Полоса 0,80 — 0,90 признаком не метится, но и в ориентир не входит: там вопрос
 * «лёгкий» — отсеивает мало, но ещё отсеивает.
 */
function difficultyCaption(p: number | null): string {
  if (p === null) return DIFFICULTY_RANGE;
  const rounded = Math.round(p * 100) / 100;
  if (rounded < 0.2) return `слишком трудный · ${DIFFICULTY_RANGE}`;
  if (rounded > 0.9) return `слишком лёгкий · ${DIFFICULTY_RANGE}`;
  if (rounded > 0.8) return `лёгкий · ${DIFFICULTY_RANGE}`;
  return DIFFICULTY_RANGE;
}

/**
 * Полоса индекса дискриминации, в которую попало число (FR-14): вывод и её границы.
 *
 * Сравнивается число, ОКРУГЛЁННОЕ так же, как на плитке: иначе под «0,40» стояло бы «хорошо
 * 0,30 — 0,39».
 */
function discriminationBand(d: number): string {
  const rounded = Math.round(d * 100) / 100;
  if (rounded < 0) return "дефект: ниже 0";
  if (rounded < 0.2) return "слабое: ниже 0,20";
  if (rounded < 0.3) return "приемлемо 0,20 — 0,29";
  if (rounded < 0.4) return "хорошо 0,30 — 0,39";
  return "отлично от 0,40";
}

/** Число вариантов словом, как в эскизе («четыре варианта»); больше десяти — цифрами. */
const COUNT_WORDS = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять", "десять"];

function optionsCount(count: number): string {
  const word = COUNT_WORDS[count] || String(count);
  return `${word} ${pluralize(count, "вариант", "варианта", "вариантов")}`;
}

/** «268 предъявлений». */
function presentationsOf({ presentations: n, unknownPassages }: { presentations: number; unknownPassages: number }): string {
  // «Не меньше 268 предъявлений» — родительный падеж и у 1, 2, 3, 4.
  return `${n} ${unknownPassages > 0
    ? pluralize(n, "предъявления", "предъявлений", "предъявлений")
    : pluralize(n, "предъявление", "предъявления", "предъявлений")}`;
}

/**
 * «268 предъявлений, 262 ответа»; «не меньше 268…» when some delivered sets are unknown.
 *
 * @param counts presentations and answers by the rule of the table columns
 */
export function presentationCaption(counts: { presentations: number; answers: number; unknownPassages: number }): string {
  return `${counts.unknownPassages > 0 ? "не меньше " : ""}${presentationsOf(counts)}, ${answersOf(counts.answers)}`;
}

/** «262 ответа». */
function answersOf(n: number): string {
  return `${n} ${pluralize(n, "ответ", "ответа", "ответов")}`;
}

/** Подпись карточки вариантов: база долей и, когда известен состав выдачи, сколько раз выдан. */
function optionsBase(answered: number, presentation: ItemBreakdownView["presentation"]): string {
  if (!presentation || presentation.unknownPassages > 0) return answersOf(answered);
  const n = presentation.presentations;
  return `${answersOf(answered)} из ${n} ${pluralize(n, "предъявления", "предъявлений", "предъявлений")}`;
}

/** Дата редакции — «04.09.2026». */
function day(iso: string): string {
  return new Date(iso).toLocaleDateString("ru-RU");
}

/**
 * Подписи строки таблицы версий (эскиз): текущая — «С дд.мм.гггг — текущая», прежние —
 * диапазоном дат, серия без отпечатка — «Версия неизвестна» с объяснением, откуда она.
 *
 * @param row строка редакции
 * @param current отпечаток текущей редакции вопроса
 * @param stampedSince когда в выборке появились редакции с отпечатком — граница серии без него
 */
export function versionLabel(
  row: VersionRow,
  current: string | null | undefined,
  stampedSince: string | null,
): { title: string; sub: string | null } {
  if (row.psychoHash === null) {
    return {
      title: "Версия неизвестна",
      sub: `импорт выгрузок и прохождения до ${day(stampedSince ?? row.lastAt)}`,
    };
  }
  if (current && row.psychoHash === current) return { title: `С ${day(row.firstAt)} — текущая`, sub: null };
  return { title: `${day(row.firstAt)} — ${day(row.lastAt)}`, sub: "предыдущая редакция" };
}

/**
 * Подсказки к терминам разбора — дословно из эскиза `prd66-item-quality.html` (FR-14b).
 *
 * Трудность и дискриминативность повторяются в плитках и в таблице версий: текст у них один,
 * иначе один и тот же термин объяснялся бы по-разному.
 */
/** Карточка разбора задания. */
/**
 * Подзаголовок разбора — «Тема · подтема · 268 предъявлений, 262 ответа» (эскиз); пустые части не
 * печатаются. Состав выдачи неизвестен у части прохождений — «не меньше 268», как в таблице.
 * Общий у панели и шапки уровня вопроса.
 */
export function breakdownSubtitle(view: ItemBreakdownView): string {
  const { presentation, item } = view;
  return [
    view.topicName,
    view.tags?.length ? view.tags.join(", ") : "",
    presentation
      ? presentationCaption(presentation)
      : `${item.observations} ${pluralize(item.observations, "наблюдение", "наблюдения", "наблюдений")}`,
  ].filter(Boolean).join(" · ");
}

/** Заголовок разбора: пиктограмма типа вопроса и его текст. */
export function BreakdownTitle({ view }: { view: ItemBreakdownView }) {
  return (
    <>
      {view.questionType
        ? <QuestionTypeIcon type={view.questionType as QuestionType} size={20} />
        : null}
      {/* Э4а: маркеры пропусков ({{kind}}) — прочерком, как их видит участник. */}
      {" "}{renderBlanksText(view.prompt, { mode: "dash" })}
    </>
  );
}

export function ItemBreakdownPanel({
  view, onBack, minObservations = 10, distribution,
}: ItemBreakdownPanelProps) {
  const { item, groups, options } = view;
  // Э4а: у множественного выбора человек отмечает несколько вариантов — доли в сумме больше 100 %.
  const multiple = view.questionType === "multiple";
  // Доли вариантов — от полученных ответов, и порог у них по ответам же.
  const optionAnswers = view.optionAnswers ?? item.observations;
  const fewForOptions = optionAnswers < minObservations;
  // FR-18a: наблюдение — в шкале автора (0 — легко, 100 — сложно). Трудность p растёт в
  // обратную сторону (1 — решили все), и сравнивать их напрямую значило бы читать лёгкое
  // задание как трудное.
  const fewForDifficulty = item.difficulty === null || item.difficultyConfidence === "insufficient";
  // Движок отдаёт коэффициенты и на шести наблюдениях; ниже порога плитка их не печатает.
  const fewForCoefficients = item.coefficientConfidence === "insufficient";
  const observedHardness = fewForDifficulty || item.difficulty === null ? null : Math.round((1 - item.difficulty) * 100);
  const subtitle = breakdownSubtitle(view);
  // Размер крайних групп — в заголовке колонки: 27 % не четверть, и число не подменяется словом.
  const groupPercent = percentOfShare(groups?.share ?? 0.27);

  const columns = [
    {
      key: "option",
      // Доли эскиза (30/9/19/19/10/13) сдвинуты к последней колонке: тег «Мёртвый вариант» не
      // помещался в 13 % и вылезал за край, включая горизонтальную прокрутку (приёмка 5.5).
      width: "28%",
      header: "Вариант",
      frozen: true,
      render: (row: OptionRow) => (
        <Stack gap={1}>
          <span className="tb-psy-prompt">{row.label}</span>
          {row.correct ? <Text variant="body-xs" tone="muted">верный ответ</Text> : null}
        </Stack>
      ),
    },
    {
      key: "share",
      width: "13%",
      header: <TermHint entry={multiple ? "optionMarked" : "optionShare"} />,
      align: "center" as const,
      numeric: true,
      render: (row: OptionRow) => <Text variant="body-s">{countShare(row.count, row.share * 100)}</Text>,
    },
    {
      key: "bottom",
      align: "center" as const,
      width: "16%",
      header: <TermHint entry="optionBottom" term={`Слабые ${groupPercent}`} />,
      render: (row: OptionRow) => <ShareScale value={row.bottomShare} />,
    },
    {
      key: "top",
      align: "center" as const,
      width: "16%",
      header: <TermHint entry="optionTop" term={`Сильные ${groupPercent}`} />,
      render: (row: OptionRow) => <ShareScale value={row.topShare} />,
    },
    {
      key: "rest",
      width: "12%",
      // Неразрывный пробел словаря держит предлог при слове: в узкой колонке «с» не остаётся один.
      header: <TermHint entry="optionRest" />,
      align: "center" as const,
      numeric: true,
      render: (row: OptionRow) => <Text variant="body-s">{num(row.restCorrelation)}</Text>,
    },
    {
      key: "flag",
      align: "center" as const,
      width: "15%",
      header: <TermHint entry="optionQuality" />,
      render: (row: OptionRow) => {
        const flag = optionFlag(row);
        return <Tag tone={flag.tone} size="s">{flag.label}</Tag>;
      },
    },
  ];

  return (
    <Stack gap={4}>
      {onBack && (
        <Stack gap={1} align="start">
          <Button variant="ghost" size="s" onClick={onBack} leadingIcon={<ArrowLeft size={14} />}>
            Ко всем вопросам
          </Button>
          <Text variant="heading-l"><BreakdownTitle view={view} /></Text>
          <Text variant="body-m" tone="muted">{subtitle}</Text>
        </Stack>
      )}

      {/* FR-48b: СТРОГО три в ряд. Автоподбор давал на широком мониторе пять плиток и одну
          на второй строке, а пары величин разъезжались по разным строкам. */}
      <Grid cols={3} gap={1}>
        {fewForDifficulty || item.difficulty === null
          ? <Tile entry="difficulty" value="мало данных" empty caption={missingCaption(minObservations, item.observations)} />
          : <Tile entry="difficulty" value={num(item.difficulty)} caption={`${difficultyCaption(item.difficulty)} · ${sampleSize(item.observations)}`} />}
        {item.correctedDifficulty !== null && fewForDifficulty ? (
          <Tile entry="corrected" value="мало данных" empty caption={missingCaption(minObservations, item.observations)} />
        ) : item.correctedDifficulty !== null ? (
          <Card variant="outlined">
            <CardBody>
              <Stack gap={1} align="center">
                <Text variant="display-s" weight="bold">{num(item.correctedDifficulty)}</Text>
                <Text variant="body-s" tone="muted" align="center"><TermHint entry="corrected" /></Text>
                {/* Сколько вариантов и какой доли ждать от случайного выбора — как в эскизе.
                    FR-17b (частичное знание модель не учитывает) эскиз перенёс в подсказку
                    термина: под числом у каждой плитки одна строка. */}
                {view.options?.length ? (
                  <Text variant="body-xs" tone="subtle" align="center">
                    {`${optionsCount(view.options.length)}, ожидание ${num(1 / view.options.length)}`}
                  </Text>
                ) : null}
              </Stack>
            </CardBody>
          </Card>
        ) : null}
        <ItemRestTile entry="itemRest" view={item} topicName={view.topicName} />
        {item.discrimination === null || fewForCoefficients
          ? <Tile entry="discrimination" value="мало данных" empty caption={missingCaption(COEFFICIENT_MIN, item.observations)} />
          : (
            <Tile
              entry="discrimination"
              value={num(item.discrimination)}
              // База названа (решение владельца 2026-12-11): соседняя дискриминативность — внутри
              // темы, а D — по баллу всего теста. За ней — полоса FR-14, в которую попало число.
              caption={groups && item.discrimination !== null
                ? `по баллу всего теста · ${discriminationBand(item.discrimination)}`
                : "крайние группы не сложились"}
            />
          )}
        {/* FR-18a, Э4а: два числа и вывод о расхождении; незаданная сложность — «не задана». */}
        <IntentTile
          declared={item.declaredDifficulty}
          observed={observedHardness}
          missing={`по ответам — мало данных, ${missingCaption(minObservations, item.observations)}`}
        />
        {item.timing ? (
          <Card variant="outlined">
            <CardBody>
              <Stack gap={1} align="center">
                <Text variant="display-s" weight="bold">{duration(item.timing.medianMs)}</Text>
                <Text variant="body-s" tone="muted" align="center"><TermHint entry="latency" /></Text>
                <Text variant="body-xs" tone="subtle" align="center">
                  половина ответов {duration(item.timing.q1Ms)} — {duration(item.timing.q3Ms)} · {item.timing.measured} {pluralize(item.timing.measured, "наблюдение", "наблюдения", "наблюдений")}
                </Text>
              </Stack>
            </CardBody>
          </Card>
        ) : null}
      </Grid>

      {options ? (
        <Card variant="outlined">
          <CardHeader
            title="Варианты ответа"
            subtitle={`Сколько раз ${multiple ? "отметили" : "выбрали"} каждый вариант и как выбор связан с баллом · ${optionsBase(optionAnswers, view.presentation)}`}
          />
          <CardBody>
            {fewForOptions ? (
              <EmptyState
                layout="inline"
                title="Мало данных"
                description={`Доли вариантов появятся с ${minObservations} ответов: на меньшей выборке они случайны. Собрано ${optionAnswers} — нужно ещё ${minObservations - optionAnswers}.`}
              />
            ) : (
            <DataGrid
              // Фиксированная раскладка по долям эскиза: иначе доли колонок — лишь пожелание, и
              // таблица на карточке ~1000 px уходила в горизонтальную прокрутку (приёмка 5.5).
              className="tb-psy-grid"
              columns={columns}
              rows={options}
              rowKey={row => String(row.index)}
              emptyMessage="Вариантов ответа у вопроса нет"
            />
            )}
          </CardBody>
        </Card>
      ) : distribution}

    </Stack>
  );
}
