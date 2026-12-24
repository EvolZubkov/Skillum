/**
 * @module server/services/analytics/__tests__/pass-trend
 * @description PRD-56 FR-13: динамика сдаваемости по месяцам.
 *
 * По дням тренд теста не читается: в большинстве инсталляций прохождения идут волнами по
 * назначениям, и дневная линия — это частокол из единиц и нулей, по которому нельзя сказать
 * ничего. Месяц — та единица, в которой об обучении и говорят («после мартовской правки стали
 * сдавать хуже»).
 *
 * Месяц без прохождений между двумя непустыми назван: прохождений ноль, а доли нет. Пропусти его —
 * и ось выглядит сплошной там, где был перерыв; нарисуй ноль сдавших — и выйдет провал, которого
 * не было.
 */

import { describe, expect, it } from "vitest";

import { passTrendByMonth, type TrendObservation } from "../pass-trend";

function observation(over: Partial<TrendObservation> = {}): TrendObservation {
  return {
    startedAt: new Date("2026-09-11T14:00:00Z"),
    passed: true,
    outcome: "passed",
    ...over,
  };
}

describe("passTrendByMonth", () => {
  it("собирает месяцы в порядке времени и называет их по-человечески", () => {
    const trend = passTrendByMonth([
      observation({ startedAt: new Date("2026-08-03T10:00:00Z") }),
      observation({ startedAt: new Date("2026-09-11T10:00:00Z") }),
    ]);

    expect(trend.map(point => point.key)).toEqual(["2026-08", "2026-09"]);
    expect(trend[0].label).toBe("август 2026");
  });

  it("считает долю сдавших внутри месяца", () => {
    const trend = passTrendByMonth([
      observation({ passed: true, outcome: "passed" }),
      observation({ passed: true, outcome: "passed" }),
      observation({ passed: false, outcome: "failed" }),
      observation({ passed: false, outcome: "failed" }),
    ]);

    expect(trend[0]).toMatchObject({ attempts: 4, passRate: 50 });
  });

  it("не берёт в знаменатель прохождения без вердикта", () => {
    // Опросник ничего не оценивает, брошенная попытка не дошла до оценки: считать их
    // «не сдавшими» значит занижать сдаваемость теста ровно на их число.
    const trend = passTrendByMonth([
      observation({ passed: true, outcome: "passed" }),
      observation({ passed: null, outcome: "completed" }),
      observation({ passed: null, outcome: "incomplete" }),
    ]);

    expect(trend[0]).toMatchObject({ attempts: 3, judged: 1, passed: 1, passRate: 100 });
  });

  it("говорит «неприменимо», когда в месяце судить было нечего", () => {
    // Ноль процентов здесь означал бы «все провалились», а вердикта не выносили никому.
    const trend = passTrendByMonth([observation({ passed: null, outcome: "completed" })]);

    expect(trend[0].passRate).toBeNull();
  });

  it("называет пустые месяцы между непустыми, доли у них нет", () => {
    const trend = passTrendByMonth([
      observation({ startedAt: new Date("2025-11-03T10:00:00Z") }),
      observation({ startedAt: new Date("2026-02-03T10:00:00Z") }),
    ]);

    expect(trend.map(point => point.key)).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
    expect(trend[1]).toEqual({
      key: "2025-12", label: "декабрь 2025", attempts: 0, judged: 0, passed: 0, passRate: null,
    });
  });

  it("ничего не выдумывает на пустой выборке", () => {
    expect(passTrendByMonth([])).toEqual([]);
  });
});
