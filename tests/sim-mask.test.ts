/**
 * @module tests/sim-mask
 * @description Input mask of a text field (`fields[].mask`, v2-design section 1, «Поля: маска и вид
 * текста»): slots, constant characters, escapes, the empty template and the engine committing the
 * masked value.
 */
import { describe, expect, it } from "vitest";
import { applyMask, maskTemplate } from "@shared/sim/mask";
import { createRun } from "@shared/sim/engine";
import { SCENARIO_FORMAT, type Scenario } from "@shared/sim/contract";

describe("applyMask", () => {
  it("puts constant characters in by itself", () => {
    expect(applyMask("ВХ-0000", "1183")).toBe("ВХ-1183");
    expect(applyMask("00.00.0000", "01022026")).toBe("01.02.2026");
  });

  it("takes a constant character the participant typed", () => {
    expect(applyMask("ВХ-0000", "ВХ-1183")).toBe("ВХ-1183");
    expect(applyMask("+7 (000) 000-00-00", "79161234567")).toBe("+7 (916) 123-45-67");
    expect(applyMask("+7 (000) 000-00-00", "+7 (916) 123-45-67")).toBe("+7 (916) 123-45-67");
  });

  it("drops a character that does not fit, without an error", () => {
    expect(applyMask("0000", "1a2б3")).toBe("123");
    expect(applyMask("AA", "1Яz")).toBe("Яz");
    expect(applyMask("**", "-ф7")).toBe("ф7");
  });

  it("keeps an unfinished value as it is, without trailing constants", () => {
    expect(applyMask("00.00.0000", "12")).toBe("12");
    expect(applyMask("00.00.0000", "123")).toBe("12.3");
    expect(applyMask("ВХ-0000", "")).toBe("");
  });

  it("cuts what does not fit the mask", () => {
    expect(applyMask("00", "12345")).toBe("12");
  });

  it("treats an escaped character as a constant", () => {
    expect(applyMask("\\0-00", "12")).toBe("0-12");
    expect(applyMask("\\A0", "5")).toBe("A5");
  });

  it("is stable on its own output", () => {
    for (const [mask, raw] of [["ВХ-0000", "11"], ["+7 (000) 000-00-00", "7916"], ["\\0-00", "1"]] as const) {
      const once = applyMask(mask, raw);
      expect(applyMask(mask, once)).toBe(once);
    }
  });
});

describe("maskTemplate", () => {
  it("shows slots as underscores and constants as they are", () => {
    expect(maskTemplate("ВХ-0000")).toBe("ВХ-____");
    expect(maskTemplate("\\0-A*")).toBe("0-__");
  });
});

describe("engine commits the masked value", () => {
  const scenario = {
    format: SCENARIO_FORMAT,
    version: 3,
    kind: "control",
    meta: { title: "Маска", task: "Введите номер" },
    media: [],
    fields: [{
      id: "num", title: "Рег. номер", kind: "text", fill: "keyboard", mask: "ВХ-0000",
      correct: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "wildcard", value: "ВХ-1183" }] },
    }],
    operations: [],
    goal: { checks: [] },
    variants: [{
      id: "d", title: "Монитор", preset: "custom", type: "desktop", screen: { w: 400, h: 300 },
      start: "s",
      scenes: [{ id: "s", fields: [{ field: "num", x: 10, y: 10, w: 200, h: 30 }] }],
    }],
  } as unknown as Scenario;

  it("stores the value with constants, and the checks judge it", () => {
    const run = createRun(scenario, { now: () => 0 });
    const result = run.commitField("num", "1183");
    expect(run.value("num")).toBe("ВХ-1183");
    expect(result).toMatchObject({ kind: "value", correct: true });
  });
});
