/**
 * @module features/tests/editor/sections/__tests__/sim-axes.test
 * @description «Сценарий в ИС», шаг П4: поля модели оценки по осям в ящике теста — предел в шагах по маршрутам
 * (П4-16, числа эскизов 4.5 и 4.6), разбор порога, пояснение оси времени и окно «Оценка вопроса в тесте» в модели по
 * осям, без маршрутов и у сценария без цели (эскизы 4.5, 4.7, 4.8); шаг П4б — «Прогон сценария» и проверки цели
 * в окне вопроса и в блоке теста (эскизы 4.4, 4.9–4.11).
 */
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Question } from "@shared/schema";
import type { Scenario } from "@shared/sim/contract";
import { resolveSimScoring } from "@shared/sim/scoring";
import { exampleFull } from "../../../../../../../tests/helpers/sim-example";
import { QuestionScoringModal } from "../question-scoring-modal";
import { SimAxesTestSettings, SimGradedSwitch, routeLimitRows, thresholdToShare, timeAxisText } from "../sim-axes";

const ROUTES = [
  { id: "toolbar", title: "Кнопка «Создать»", rating: 1 },
  { id: "keys", title: "Ctrl+N", rating: 0.9 },
  { id: "menu", title: "Меню «Файл»", rating: 0.8 },
];
const NUMBERS = { best: 8.5, routes: { toolbar: 9, keys: 8.5, menu: 9 } };

describe("routeLimitRows (П4-16)", () => {
  it("порог 70 %: пределы маршрутов и прогона вне маршрутов, как в эскизе 4.5", () => {
    const rows = routeLimitRows(ROUTES, NUMBERS, 0.7);
    expect(rows.map((r) => [r.title, r.rating, r.limit, r.optimum])).toEqual([
      ["Кнопка «Создать»", "1", "12,8 шага", false],
      ["Ctrl+N", "0,9", "10,9 шага", true],
      ["Меню «Файл»", "0,8", "10,2 шага", false],
      ["Вне маршрутов", "—", "12,1 шага", false],
    ]);
  });

  it("порог 85 %: маршрут с оценкой ниже порога не засчитывается никогда (эскиз 4.6)", () => {
    const rows = routeLimitRows(ROUTES, NUMBERS, 0.85);
    expect(rows.map((r) => r.limit)).toEqual(["10,5 шага", "9 шагов", "не засчитывается", "10 шагов"]);
    expect(rows.filter((r) => r.never).map((r) => r.key)).toEqual(["menu"]);
  });

  it("непроходимый маршрут — стоимость и предел «—»; без оптимума строки «Вне маршрутов» нет", () => {
    const rows = routeLimitRows(ROUTES.slice(0, 1), { best: null, routes: { toolbar: null } }, 0.7);
    expect(rows).toEqual([expect.objectContaining({ cost: null, limit: "—", optimum: false })]);
  });

  it("оценка прогона вне маршрутов из сценария снижает его предел", () => {
    expect(routeLimitRows([], NUMBERS, 0.7, 0.8)[0].limit).toBe("9,7 шага");
    expect(routeLimitRows([], NUMBERS, 0.7, 0.5)[0].limit).toBe("не засчитывается");
  });
});

describe("thresholdToShare и timeAxisText", () => {
  it("порог: пусто — уровнем выше, проценты — доля, ноль и больше 100 — ошибка", () => {
    expect(thresholdToShare("")).toBeNull();
    expect(thresholdToShare("70")).toBe(0.7);
    expect(thresholdToShare("72,5")).toBe(0.725);
    expect(thresholdToShare("0")).toBeUndefined();
    expect(thresholdToShare("101")).toBeUndefined();
    expect(thresholdToShare("abc")).toBeUndefined();
  });

  it("ось времени: норма сценария и её действие, когда ось учитывается", () => {
    expect(timeAxisText(false, false, 150)).toBe("В тесте — не учитывается. Норма времени в сценарии — 2:30.");
    expect(timeAxisText(false, true, 150)).toBe(
      "В тесте — не учитывается. Норма времени в сценарии — 2:30: прогон вдвое дольше нормы получает по этой оси 50\u00a0%.",
    );
    expect(timeAxisText(true, true, undefined)).toBe("В тесте — учитывается. У сценария нет нормы времени: время не оценивается.");
  });
});

function simQuestion(scenario: Scenario): Question {
  return {
    id: "q-sim", topicId: "t", type: "simulation", prompt: "Регистрация входящего письма",
    dataJson: { format: "skillum.sim-scenario", scenario }, correctJson: null,
    difficulty: 50, contentHash: "h", tags: [],
  } as unknown as Question;
}

function renderModal(scenario: Scenario, onApply = vi.fn()) {
  render(
    <QuestionScoringModal
      question={simQuestion(scenario)}
      sectionName="Работа с документами в СЭД"
      sectionKind="scenario"
      simInherited={resolveSimScoring({ model: "axes" }, null)}
      override={null}
      sectionDefaultPoints={null}
      testDefaultPoints={null}
      onApply={onApply}
      onReset={() => {}}
      onClose={() => {}}
    />,
  );
  return onApply;
}

describe("оси теста (эскиз 4.4)", () => {
  it("каждый переключатель — в своём .ou-formfield, чтобы действовал отступ дизайн-системы между полями", () => {
    render(<SimAxesTestSettings value={null} onChange={vi.fn()} />);
    for (const id of ["sim-axis-efficiency", "sim-axis-time"]) {
      const field = screen.getByTestId(id).closest(".ou-formfield");
      expect(field).not.toBeNull();
      expect(field!.querySelectorAll('[data-testid^="sim-axis-"]')).toHaveLength(1);
    }
  });
});

describe("окно «Оценка вопроса в тесте» по осям", () => {
  it("эскиз 4.5: порог сценария подсказкой, таблица пределов, штрафы точности без промаха и схода", async () => {
    renderModal(exampleFull());
    expect(screen.getByTestId("qscoring-sim-recap")).toHaveTextContent("3 маршрута");
    expect(screen.getByTestId("sim-threshold-question")).toHaveAttribute("placeholder", "70");
    expect(screen.getByText(/Пусто — порог сценария: 70/)).toBeInTheDocument();
    expect(screen.queryByTestId("qscoring-sim-miss")).toBeNull();
    expect(screen.queryByTestId("qscoring-sim-detour")).toBeNull();
    expect(screen.getByTestId("qscoring-sim-hint")).toBeInTheDocument();
    const table = await screen.findByTestId("sim-limits-monitor-wuxga", {}, { timeout: 5000 });
    expect(table).toHaveTextContent("12,8 шага");
    expect(table).toHaveTextContent("оптимум");
  });

  it("свой порог ниже оценки маршрута предупреждает; «Применить» пишет модель, ось и порог", async () => {
    const onApply = renderModal(exampleFull());
    fireEvent.change(screen.getByTestId("sim-threshold-question"), { target: { value: "85" } });
    fireEvent.click(screen.getAllByText("Учитывать")[1]);
    expect(await screen.findByTestId("sim-limits-never-menu", {}, { timeout: 5000 })).toHaveTextContent("Меню «Файл»");
    fireEvent.click(screen.getByTestId("qscoring-apply"));
    expect(onApply).toHaveBeenCalledWith({
      points: null,
      difficulty: null,
      scoringJson: { kind: "simulation", axes: { time: true }, minEfficiency: 0.85 },
    });
  });

  it("эскиз 4.7: без маршрутов эффективность и порог недоступны", () => {
    const s = exampleFull();
    for (const v of s.variants) v.routes = [];
    renderModal(s);
    expect(screen.getByTestId("qscoring-sim-recap")).toHaveTextContent("маршрутов нет");
    expect(screen.getByTestId("sim-threshold-question")).toBeDisabled();
    expect(screen.getByText("Порог не применяется: у сценария нет маршрутов.")).toBeInTheDocument();
    expect(screen.queryByTestId("sim-limits-monitor-wuxga")).toBeNull();
  });

  it("эскиз 4.8: сценарий без цели — балл недоступен, модели, осей и выбора «Прогон сценария» нет", () => {
    const s = exampleFull();
    delete s.goal;
    const onApply = renderModal(s);
    expect(screen.getByTestId("qscoring-points")).toBeDisabled();
    expect(screen.getByText("Сценарий без цели баллов не приносит.")).toBeInTheDocument();
    expect(screen.getByTestId("qscoring-research-note")).toBeInTheDocument();
    expect(screen.queryByTestId("sim-model-choice")).toBeNull();
    expect(screen.queryByTestId("sim-graded-choice")).toBeNull();
    fireEvent.change(screen.getByTestId("qscoring-difficulty"), { target: { value: "30" } });
    fireEvent.click(screen.getByTestId("qscoring-apply"));
    expect(onApply).toHaveBeenCalledWith({ points: null, difficulty: 30, scoringJson: null });
  });
});

describe("шаг П4б: «Прогон сценария» и проверки цели в окне вопроса", () => {
  it("эскиз 4.10: «Использовать как симуляцию» гасит балл и модель, «Применить» пишет graded: false", () => {
    const onApply = renderModal(exampleFull());
    expect(screen.getByTestId("sim-graded-choice")).toBeInTheDocument();
    expect(screen.getByText("В тесте — оценивать.")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Использовать как симуляцию"));
    expect(screen.getByTestId("qscoring-points")).toBeDisabled();
    expect(screen.getByText("Сценарий как симуляция баллов не приносит.")).toBeInTheDocument();
    expect(screen.getByTestId("qscoring-simulation-note")).toBeInTheDocument();
    expect(screen.queryByTestId("qscoring-sim-axes")).toBeNull();
    fireEvent.click(screen.getByTestId("qscoring-apply"));
    expect(onApply).toHaveBeenCalledWith({
      points: null,
      difficulty: null,
      scoringJson: { kind: "simulation", graded: false },
    });
  });

  it("эскиз 4.9: проверки свёрнуты, по ключу проверки задаются вес и критичность в этом тесте", () => {
    const onApply = renderModal(exampleFull());
    const fold = screen.getByTestId("qscoring-checks");
    expect(fold).toHaveTextContent("как в сценарии");
    expect(screen.queryByTestId("qscoring-check-check-2")).toBeNull();
    fireEvent.click(screen.getByTestId("qscoring-checks-toggle"));
    expect(screen.getByTestId("qscoring-check-check-2")).toHaveTextContent("Корреспондент верный");
    const weight = screen.getByTestId("qscoring-check-check-2-weight");
    expect(weight).toHaveAttribute("placeholder", "2");
    fireEvent.change(weight, { target: { value: "3" } });
    expect(fold).toHaveTextContent("задано в тесте: 1");
    fireEvent.click(screen.getByTestId("qscoring-apply"));
    expect(onApply).toHaveBeenCalledWith({
      points: null,
      difficulty: null,
      scoringJson: { kind: "simulation", checks: { "check-2": { weight: 3 } } },
    });
  });

  it("переопределение проверки, которой нет в сценарии, видно и удаляется", () => {
    render(
      <QuestionScoringModal
        question={simQuestion(exampleFull())}
        sectionName="Работа с документами в СЭД"
        sectionKind="scenario"
        simInherited={resolveSimScoring({ model: "axes" }, null)}
        override={{ points: null, difficulty: null, scoringJson: { kind: "simulation", checks: { gone: { critical: false } } } } as never}
        sectionDefaultPoints={null}
        testDefaultPoints={null}
        onApply={vi.fn()}
        onReset={() => {}}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByTestId("qscoring-checks-toggle"));
    expect(screen.getByTestId("qscoring-check-orphan-gone")).toHaveTextContent("Проверки нет в сценарии");
    fireEvent.click(screen.getByTestId("qscoring-check-orphan-gone-remove"));
    expect(screen.queryByTestId("qscoring-check-orphan-gone")).toBeNull();
  });
});

describe("SimGradedSwitch (эскизы 4.4 и 4.11)", () => {
  it("два положения, пояснение по выбранному; «Использовать как симуляцию» отдаёт false", () => {
    const onChange = vi.fn();
    const { rerender } = render(<SimGradedSwitch value onChange={onChange} />);
    expect(screen.getByText(/Сценарий без цели тест только наблюдает/)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Использовать как симуляцию"));
    expect(onChange).toHaveBeenCalledWith(false);
    rerender(<SimGradedSwitch value={false} onChange={onChange} />);
    expect(screen.getByText(/проверки цели не запускаются/)).toBeInTheDocument();
  });
});
