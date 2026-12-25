/**
 * @module tests/sim-new-test-model
 * @description «Сценарий в ИС», шаг П4 (решение П4-3): новый тест оценивает сценарии по осям, если
 * модель не прислана; присланная модель и остальные поля сохраняются как есть.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("../server/db", () => ({ db: {} }));
vi.mock("../server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));

import { newTestSimScoring } from "../server/services/test-settings";

describe("newTestSimScoring (П4-3)", () => {
  it("без оценки сценариев — модель по осям", () => {
    expect(newTestSimScoring(undefined)).toEqual({ model: "axes" });
    expect(newTestSimScoring(null)).toEqual({ model: "axes" });
  });

  it("без модели — по осям, прочие поля сохраняются", () => {
    expect(newTestSimScoring({ countPartial: false, penalties: { hint: 0.1 } })).toEqual({
      model: "axes",
      countPartial: false,
      penalties: { hint: 0.1 },
    });
  });

  it("присланная модель не меняется", () => {
    const value = { model: "penalties" as const, countPartial: true };
    expect(newTestSimScoring(value)).toBe(value);
  });
});
