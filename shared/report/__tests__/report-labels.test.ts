/**
 * @module shared/report/__tests__/report-labels
 *
 * PRD-49, задача 11 — НАДПИСИ В ОТЧЁТЕ и его собственный слой переопределений.
 *
 * Проверяется весь путь документа целиком, а не одна функция: объявления манифеста
 * поставляемого шаблона -> разрешение для экрана `report` (`resolveReportBake`) -> контекст
 * отчёта (`buildReportContext`) -> макет варианта. Именно этим путём приходит и выбор
 * варианта отчёта, поэтому проверять надписи в отрыве от него значило бы проверять не то,
 * что печатается.
 *
 * Манифест и макеты читаются С ДИСКА: предмет проверки — поставляемые файлы, а фикстура
 * рядом с ними неизбежно разошлась бы с продуктом.
 */

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { compileTemplate } from "../../template/dsl";
import { resolveReportBake, type ReportLabelLayers } from "../report-variants";
import { buildReportContext, buildAdaptiveReportContext } from "../report-context";
import type { ReportInput, AdaptiveReportInput } from "../report-html";

const TEMPLATE_DIR = path.join(process.cwd(), "server", "scorm", "templates", "default");
const MANIFEST: unknown = JSON.parse(fs.readFileSync(path.join(TEMPLATE_DIR, "manifest.json"), "utf-8"));
const REPORT = fs.readFileSync(path.join(TEMPLATE_DIR, "layouts", "report.html"), "utf-8");
const REPORT_ADAPTIVE = fs.readFileSync(path.join(TEMPLATE_DIR, "layouts", "report.adaptive.html"), "utf-8");

/** Попытка с темами, курсами и мероприятиями — то есть со всеми разделами документа. */
const STANDARD: ReportInput = {
  testName: "Тест",
  learnerName: "Ольга Швецова",
  timestamp: "2026-08-12T10:00:00.000Z",
  attemptsCount: 1,
  result: {
    passed: false,
    percent: 40,
    totalQuestions: 10,
    correct: 4,
    earnedPoints: 4,
    possiblePoints: 10,
    topicResults: [
      {
        topicId: "t1",
        topicName: "Технологии",
        correct: 4,
        total: 10,
        percent: 40,
        earnedPoints: 4,
        possiblePoints: 10,
        passed: false,
        recommendedCourses: [{ title: "Основы сетей", url: "https://e/net" }],
        recommendedEvents: [{ title: "Семинар по инфраструктуре" }],
      },
    ],
  },
};

const ADAPTIVE: AdaptiveReportInput = {
  testName: "Тест",
  adaptive: true,
  timestamp: "2026-08-12T10:00:00.000Z",
  result: {
    passed: true,
    topicResults: [
      { topicName: "Технологии", achievedLevelIndex: 1, achievedLevelName: "Средний", feedback: "" },
    ],
  },
};

/** Печатный вид документа: разметка со схлопнутыми пробелами. */
function renderReport(layers?: ReportLabelLayers): string {
  const bake = resolveReportBake(MANIFEST, "report", null, "", layers);
  return compileTemplate(REPORT)(buildReportContext(STANDARD, { labels: bake.labels })).replace(/\s+/g, " ");
}

describe("отчёт печатает надписи блоков (PRD-49)", () => {
  it("берёт формулировки из словаря, а не из макета", () => {
    const html = renderReport();
    // У ключа тем манифест объявил СВОЁ умолчание отчёта: документ сохраняет прежние слова,
    // хотя экран итогов после PRD-49 говорит короче («По темам»).
    expect(html).toContain("Результаты по темам");
    // …а у групп рекомендаций манифест объявил СВОИ умолчания отчёта (`defaults.report`).
    expect(html).toContain("Рекомендации по курсам");
    expect(html).toContain("Рекомендуемые мероприятия");
    // Жёстких строк в макете не осталось: они пришли из словаря, а не из вёрстки.
    expect(REPORT).not.toContain(">Результаты по темам<");
    expect(REPORT).not.toContain(">Рекомендации по курсам<");
  });

  it("умолчание экрана `report` применяется там, где своих значений нет", () => {
    // Автор переформулировал только темы — умолчание отчёта у групп рекомендаций осталось.
    const html = renderReport({ values: { "results.topics": { on: true, text: "Разделы теста" } } });
    expect(html).toContain("Разделы теста");
    expect(html).toContain("Рекомендации по курсам");
    expect(html).not.toContain("Пройти обучение");
  });

  it("без переопределений печатает ОБЩУЮ формулировку теста", () => {
    // Консолидированный блок рекомендаций поднимает текст ТЕМЫ: обратная связь уровня теста
    // снята (PRD-61 §10), и поднимать блок ею больше нельзя.
    const withFeedback: ReportInput = {
      ...STANDARD,
      result: {
        ...STANDARD.result,
        topicResults: STANDARD.result.topicResults.map((topic) => ({
          ...topic,
          feedbackTexts: ["Повторите материал"],
        })),
      },
    };
    const bake = resolveReportBake(MANIFEST, "report", null, "", {
      values: { "results.recommendations": { on: true, text: "Что делать дальше" } },
    });
    const html = compileTemplate(REPORT)(
      buildReportContext(withFeedback, { labels: bake.labels }),
    ).replace(/\s+/g, " ");
    expect(html).toContain("Что делать дальше");
    expect(html).not.toContain(">Рекомендации<");
  });

  it("переопределение отчёта побеждает общую формулировку", () => {
    const layers: ReportLabelLayers = {
      values: { "results.topics": { on: true, text: "Разделы теста" } },
      overrides: { "results.topics": { on: true, text: "Разделы теста (документ)" } },
    };
    const html = renderReport(layers);
    expect(html).toContain("Разделы теста (документ)");
    // На экране итогов при этом остаётся общая формулировка: слой принадлежит документу.
    const screen = resolveReportBake(MANIFEST, "report", null, "", { values: layers.values });
    expect(screen.labels?.["results.topics"]).toBe("Разделы теста");
  });

  it("выключенная в отчёте надпись уносит заголовок, но не сам раздел", () => {
    const html = renderReport({ overrides: { "results.topics": { on: false } } });
    expect(html).not.toContain("Результаты по темам");
    // Карточки тем на месте — гасится подпись, а не содержимое (спека, решение 4).
    expect(html).toContain("Технологии");
  });

  it("адаптивный отчёт читает тот же словарь", () => {
    const bake = resolveReportBake(MANIFEST, "report.adaptive", null, "", {
      values: { "results.topics": { on: true, text: "Разделы теста" } },
    });
    const html = compileTemplate(REPORT_ADAPTIVE)(
      buildAdaptiveReportContext(ADAPTIVE, { labels: bake.labels }),
    ).replace(/\s+/g, " ");
    expect(html).toContain("Разделы теста");
    expect(html).toContain("Технологии");
  });

  it("без надписей вовсе документ собирается и печатает разделы без заголовков", () => {
    // Шаблон, не объявивший `labels[]`: карты в запекании нет, и контекст её не несёт.
    const bake = resolveReportBake({ contentTemplates: [] }, "report", null);
    expect(bake.labels).toBeUndefined();
    const ctx = buildReportContext(STANDARD, { labels: bake.labels });
    expect((ctx as { labels?: unknown }).labels).toBeUndefined();
    const html = compileTemplate(REPORT)(ctx).replace(/\s+/g, " ");
    expect(html).toContain("Технологии");
    expect(html).toContain("Основы сетей");
    expect(html).not.toContain("Результаты по темам");
  });
});

describe("подпись под числом баллов приходит из данных", () => {
  const SUMMARY = fs.readFileSync(path.join(TEMPLATE_DIR, "layouts", "report", "summary.html"), "utf-8");
  /** Обе раскладки, печатающие число баллов: целый документ и блок сводки. */
  const LAYOUTS = [
    ["report.html", REPORT],
    ["report/summary.html", SUMMARY],
  ] as const;

  /** Подпись под числом баллов так, как она стоит в напечатанной разметке. */
  function captionOf(html: string): string | undefined {
    return /report\.earnedPointsLabel"[^>]*>[^<]*<\/div>\s*<div class="tb-report__metric-lbl">([^<]*)<\/div>/.exec(
      html,
    )?.[1];
  }

  function contextFor(earnedPoints: number, layers?: ReportLabelLayers) {
    const bake = resolveReportBake(MANIFEST, "report", null, "", layers);
    return buildReportContext(
      { ...STANDARD, result: { ...STANDARD.result, earnedPoints } },
      { labels: bake.labels },
    );
  }

  for (const [name, layout] of LAYOUTS) {
    it.each([
      [1, "балл"],
      [4, "балла"],
      [0.8, "балла"],
      [7, "баллов"],
      [11, "баллов"],
    ])(`${name}: слово согласуется с числом %s`, (earned, word) => {
      expect(captionOf(compileTemplate(layout)(contextFor(earned)))).toBe(word);
    });

    it(`${name}: авторскую подпись печатает как написано`, () => {
      const ctx = contextFor(1, { values: { "facts.points": { on: true, text: "очков" } } });
      expect(captionOf(compileTemplate(layout)(ctx))).toBe("очков");
    });

    it(`${name}: без поля в контексте оставляет запасное слово`, () => {
      // Новый шаблон на прежней версии продукта: поля ещё нет, подпись не вправе опустеть.
      const ctx = contextFor(1);
      const old = { ...ctx, report: { ...ctx.report, earnedPointsCaption: undefined } };
      expect(captionOf(compileTemplate(layout)(old))).toBe("баллов");
    });
  }

  it("выключенная на экране подпись не оставляет число без слова", () => {
    // Документ печатает три числа в ряд, и число без подписи читать нечем.
    expect(contextFor(1, { values: { "facts.points": { on: false } } }).report.earnedPointsCaption).toBe("балл");
  });

  it("шаблон без надписей получает согласованное слово", () => {
    expect(buildReportContext(STANDARD).report.earnedPointsCaption).toBe("балла");
  });
});

describe("неполный балл в отчёте", () => {
  it("не печатается как полный ни в сводке, ни в карточке темы", () => {
    const topic = { ...STANDARD.result.topicResults![0], correct: 0, total: 1, percent: 99.96, earnedPoints: 0.95, possiblePoints: 1 };
    const ctx = buildReportContext({
      ...STANDARD,
      result: { ...STANDARD.result, percent: 99.96, correct: 0, totalQuestions: 1, earnedPoints: 0.95, possiblePoints: 1, topicResults: [topic] },
    });
    expect(ctx.report).toMatchObject({ earnedPointsLabel: "0,95", earnedPointsCaption: "балла" });
    expect(ctx.result.scorePercent).toBe(99.9);
    expect(ctx.result.topicResults![0]).toMatchObject({ pointsFixedLabel: "0,95 / 1", countsLabel: "0 из 1 (99,9%)" });
  });
});
