/**
 * @module features/sim-editor/__tests__/problem-places
 * @description Stage Э4, task 9: the links of the problems panel to the places of stage Э4 (decision Э4-12) — a
 * problem of reactions names their event, which opens in the «Реакции» tab; a font opens «Шрифты» of the look; a
 * field, a field place, a goal check, an operation and the look open in the «Структура» tab — and the warning about
 * «Провал» without the name of an error (decision Э4-16).
 */
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { validateScenario, type IssueWhere } from "@shared/sim/validate";
import { loadScreenshots } from "../document/commands";
import { problemTarget, whereLabel } from "../problems/where";

const D = "monitor-wuxga";
const S = "scene-1";

/** One scene «Карточка» with a zone «Сохранить» whose click fails without the name of an error. */
function example(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "Т", task: "З" }), D, [{ title: "Карточка", file: "/api/media/a1", w: 1920, h: 1200 }], {}).scenario;
  const scene = { ...s.variants[0].scenes[0], zones: [{ id: "save", title: "Сохранить", x: 10, y: 10, w: 100, h: 40, branches: [{ effects: [{ fail: {} }] }] }] };
  return { ...s, variants: [{ ...s.variants[0], scenes: [scene] }] } as Scenario;
}

describe("переходы проверок к местам Э4 (Э4-12)", () => {
  it("проблема реакций называет событие; ссылка ведёт во вкладку «Реакции»", () => {
    const s = example();
    const issue = validateScenario(s, { mode: "stored" }).issues.find((i) => i.message.includes("«Провал» без названия ошибки"))!;
    expect(issue.level).toBe("warning");
    expect(issue.where).toEqual({ kind: "event", device: D, scene: S, event: "zone:save" });
    expect(whereLabel(s, issue.where)).toBe("Карточка › Клик «Сохранить»");
    expect(problemTarget(issue.where)).toEqual({ tab: "reactions", select: issue.where });
  });

  it("с названием ошибки предупреждения нет (Э4-16)", () => {
    const s = example();
    const zone = s.variants[0].scenes[0].zones![0] as { branches: { effects: unknown[] }[] };
    zone.branches[0].effects = [{ fail: { error: "Не тот адресат" } }];
    expect(validateScenario(s, { mode: "stored" }).warnings.join("\n")).not.toContain("без названия ошибки");
  });

  it("вход на сцену — событие «Вход на сцену»", () => {
    const w: IssueWhere = { kind: "event", device: D, scene: S, event: "enter" };
    expect(whereLabel(example(), w)).toBe("Карточка › Вход на сцену");
  });

  it("шрифт — «Шрифты» вида ИС; остальные места — вкладка «Структура»", () => {
    expect(problemTarget({ kind: "font", font: "font-1" })).toEqual({ tab: "structure", select: { kind: "look" }, fonts: true });
    const places: IssueWhere[] = [
      { kind: "field", field: "num" },
      { kind: "fieldPlace", device: D, scene: S, field: "num" },
      { kind: "goalCheck", index: 0 },
      { kind: "operation", operation: "op-1" },
      { kind: "look" },
    ];
    for (const w of places) expect(problemTarget(w)).toEqual({ tab: "structure", select: w });
  });
});
