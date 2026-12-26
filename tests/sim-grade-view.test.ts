/**
 * @module tests/sim-grade-view
 * @description Step П4 (П4-12; sim-scenario-task.html, states 3.1–3.4): the words and numbers of the result
 * dialog of a run graded by axes, on the reference example (`C*` = 8,5; «Кнопка «Создать»» 1 · 9, «Ctrl+N»
 * 0,9 · 8,5, «Меню «Файл»» 0,8 · 9; threshold 0,7; norm 2:30). The threshold verdict is always told; the rows
 * and the step limit only under the test's rule of showing results; the penalties model keeps its dialog.
 */
import { describe, it, expect } from "vitest";
import { bakeOptimum, gradeSimRun } from "@shared/sim/grade";
import { gradeView, stepLimit, steps, stepsWithUnit } from "@shared/sim/grade-view";
import { resolveSimScoring } from "@shared/sim/scoring";
import { playable } from "@shared/sim/variant";
import { playRun, REFERENCE_SCENARIO, type SimRunKind } from "./helpers/sim-runs";

const S = REFERENCE_SCENARIO;
const PLAY = playable(S);
const BAKED = bakeOptimum(S);
const VIEW = BAKED[PLAY.deviceId];
const AXES = resolveSimScoring({ model: "axes" }, null, S.settings);

const view = (kind: SimRunKind, scoring = AXES, details = true) =>
  gradeView(PLAY, gradeSimRun(S, playRun(kind), scoring, BAKED), scoring, VIEW, details);

describe("предел в шагах", () => {
  it("оценка × C(r) / порог, вниз до 0,1 — числа эскиза 4.5", () => {
    expect(stepLimit(1, 9, 0.7)).toBe(12.8);
    expect(stepLimit(0.9, 8.5, 0.7)).toBe(10.9);
    expect(stepLimit(0.8, 9, 0.7)).toBe(10.2);
    expect(stepLimit(1, 8.5, 0.7)).toBe(12.1);
    expect(steps(12.8)).toBe("12,8");
    expect(steps(13)).toBe("13");
  });

  it("число шагов всегда с единицей, она согласована с показанным числом (D3, сверка П4в 2026-12-26)", () => {
    expect(stepsWithUnit(1)).toBe("1 шаг");
    expect(stepsWithUnit(9)).toBe("9 шагов");
    expect(stepsWithUnit(13)).toBe("13 шагов");
    expect(stepsWithUnit(8.5)).toBe("8,5 шага");
    expect(stepsWithUnit(12.8)).toBe("12,8 шага");
    // 9.04 is shown as «9», so the unit is the whole-number one
    expect(stepsWithUnit(9.04)).toBe("9 шагов");
  });
});

describe("окно результата по осям", () => {
  it("3.1: цель достигнута — оси, маршрут и итог", () => {
    const v = view("success")!;
    expect(v).toMatchObject({ belowThreshold: false, title: null, text: null });
    expect(v.rows).toEqual([
      { label: "Результат", value: "100\u00a0%", why: "цель достигнута" },
      { label: "Эффективность пути", value: "90\u00a0%", why: "10 шагов; по маршруту «Кнопка «Создать»» хватает 9 шагов" },
      { label: "Точность", value: "100\u00a0%", why: "ошибок и подсказок нет" },
      { label: "Итог", value: "90\u00a0%", why: "произведение осей, доля цены задания", total: true },
    ]);
  });

  it("3.2: путь длиннее допустимого — не засчитано, причина с пределом, порог в строке эффективности", () => {
    const v = view("keyboard")!;
    expect(v.title).toBe("Задание не засчитано");
    expect(v.text).toBe("Цель достигнута, но путь длиннее допустимого: 13 шагов, засчитывается не дороже 12,8 шага.");
    expect(v.rows[0]).toEqual({ label: "Результат", value: "0\u00a0%", why: "путь длиннее допустимого" });
    expect(v.rows[1]).toEqual({
      label: "Эффективность пути", value: "69\u00a0%", why: "13 шагов; по маршруту «Кнопка «Создать»» хватает 9 шагов; порог — 70",
    });
    expect(v.rows.at(-1)).toMatchObject({ label: "Итог", value: "0\u00a0%" });
  });

  it("3.3: без подробностей — причина без чисел, строк нет", () => {
    expect(view("keyboard", AXES, false)).toEqual({
      belowThreshold: true, title: "Задание не засчитано", text: "Цель достигнута, но путь длиннее допустимого.", rows: [],
    });
    expect(view("success", AXES, false)).toEqual({ belowThreshold: false, title: null, text: null, rows: [] });
  });

  it("3.4: путь вне маршрутов — от оптимума; ось времени — строкой с нормой", () => {
    const timed = resolveSimScoring({ model: "axes", axes: { time: true } }, null, S.settings);
    const v = view("partial", timed)!;
    expect(v.rows.map((r) => r.label)).toEqual(["Результат", "Эффективность пути", "Точность", "Время", "Итог"]);
    expect(v.rows[0]).toMatchObject({ value: "83\u00a0%", why: "цель достигнута частично" });
    expect(v.rows[1].why).toBe("10 шагов; путь не совпал с маршрутами задания, лучший путь — 8,5 шага");
    expect(v.rows[2]).toMatchObject({ value: "95\u00a0%", why: "1 неверное значение" });
    expect(v.rows[3]).toEqual({ label: "Время", value: "100\u00a0%", why: "0:10 при норме 2:30" });
  });

  it("маршрут с оценкой ниже 1 называет её; через меню — ниже порога, предел 10,2", () => {
    const v = view("menu")!;
    expect(v.text).toBe("Цель достигнута, но путь длиннее допустимого: 13 шагов, засчитывается не дороже 10,2 шага.");
    expect(v.rows[1].why).toBe("13 шагов; по маршруту «Меню «Файл»» хватает 9 шагов, оценка маршрута — 80\u00a0%; порог — 70");
  });

  it("выключенная ось эффективности — строки нет, порог не действует", () => {
    const off = resolveSimScoring({ model: "axes", axes: { efficiency: false } }, null, S.settings);
    const v = view("keyboard", off)!;
    expect(v.belowThreshold).toBe(false);
    expect(v.rows.map((r) => r.label)).toEqual(["Результат", "Точность", "Итог"]);
  });

  it("цель не достигнута — без вердикта порога, строки осей остаются", () => {
    const v = view("fail")!;
    expect(v.title).toBeNull();
    expect(v.rows[0]).toMatchObject({ value: "0\u00a0%", why: "цель не достигнута" });
  });

  it("D4 (решение 148): прерванный прогон — путь не оценивается, строка остаётся с «—»", () => {
    for (const kind of ["exited", "timeout"] as const) {
      const v = view(kind)!;
      const efficiency = v.rows.find((r) => r.label === "Эффективность пути")!;
      expect(efficiency).toEqual({
        label: "Эффективность пути", value: "\u2014", why: "не оценивается: задание не доведено до конца",
      });
      expect(v.rows[0]).toMatchObject({ label: "Результат", value: "0\u00a0%", why: "цель не достигнута" });
      expect(v.rows.at(-1)).toMatchObject({ label: "Итог", value: "0\u00a0%" });
      expect(v.belowThreshold).toBe(false);
    }
  });

  it("D4: прогон из ячейки пакета (без `goal`) читается по исходу", () => {
    const run = gradeSimRun(S, playRun("exited"), AXES, BAKED);
    const { goal: _goal, ...cell } = run;
    const v = gradeView(PLAY, cell as typeof run, AXES, VIEW, true)!;
    expect(v.rows.find((r) => r.label === "Эффективность пути")).toMatchObject({ value: "\u2014" });
  });

  it("D4: дошёл до финала, но цель не достигнута — путь оценивается, как раньше", () => {
    const v = view("fail")!;
    expect(v.rows.find((r) => r.label === "Эффективность пути")?.value).not.toBe("\u2014");
  });

  it("D4: ось эффективности выключена — строки нет и у прерванного прогона", () => {
    const off = resolveSimScoring({ model: "axes", axes: { efficiency: false } }, null, S.settings);
    expect(view("exited", off)!.rows.map((r) => r.label)).toEqual(["Результат", "Точность", "Итог"]);
  });

  it("модель штрафами — окно прежнее", () => {
    expect(view("success", resolveSimScoring(null, null, S.settings))).toBeNull();
  });
});
