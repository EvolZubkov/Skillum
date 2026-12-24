/**
 * @module tests/sim-transitions
 * @description The transitions of a device (decision 126; cards 6.16, 10.31–10.37) on the reference scenario and on
 * small edits of it: exits and entries of a scene, pairs of the «Переходы» view, conditions, «Иначе» and delays, the
 * path of a menu item, and the flow — unreachable scenes and dead ends — read from the same graph as the checks.
 */
import { describe, expect, it } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { deviceTransitions, isConditional, sceneEntries, sceneExits, scenePairs } from "@shared/sim/transitions";
import { validateScenario } from "@shared/sim/validate";
import { archiveFilesOf, exampleFull } from "./helpers/sim-example";

/** A fresh copy of the reference scenario. */
const fresh = (): Scenario => structuredClone(exampleFull());

/** The only device of the reference scenario. */
const device = (s: Scenario) => s.variants[0];

/** The scene ids of the device in their order. */
const order = (s: Scenario) => device(s).scenes.map((sc) => sc.id);

/** A scene of the device. */
const scene = (s: Scenario, id: string) => device(s).scenes.find((sc) => sc.id === id)!;

describe("переходы устройства", () => {
  it("выходы сцены: одна плашка на цель, события в порядке сцены, путь пункта меню", () => {
    const s = fresh();
    const { all } = deviceTransitions(s, device(s));
    const exits = sceneExits(all, "list");
    expect(exits.map((e) => e.to)).toEqual([{ scene: "form" }, { scene: "list-delete" }, { scene: "home" }, { scene: "outgoing" }]);
    expect(exits[0].via.map((t) => ("title" in t.source ? t.source.title : t.source.kind))).toEqual([
      "+ Создать", "Новый входящий", "Ctrl+N", "Файл › Создать входящий",
    ]);
  });

  it("провал при входе с задержкой и финал — выходы, а не переходы между сценами", () => {
    const s = fresh();
    const { all } = deviceTransitions(s, device(s));
    const [fail] = sceneExits(all, "deleted");
    expect(fail.to).toEqual({ fail: "Удалил чужой документ вместо создания нового" });
    expect(fail.via[0].source).toEqual({ kind: "enter" });
    expect(isConditional(fail.via[0])).toBe(true);
    expect(sceneExits(all, "done").map((e) => e.to)).toEqual([{ finish: true }]);
    expect(scenePairs(all, order(s)).some((p) => p.a === "deleted" || p.b === "deleted")).toBe(true);
  });

  it("входы — по сцене-источнику в порядке устройства, переход на себя входом не считается", () => {
    const s = fresh();
    const list = scene(s, "list");
    list.zones![0].branches = [{ effects: [{ goto: "list" }] }];
    const { all } = deviceTransitions(s, device(s));
    expect(sceneEntries(all, "list", order(s)).map((e) => e.from)).toEqual(["home", "outgoing", "list-delete", "form"]);
    expect(sceneExits(all, "list").some((e) => "scene" in e.to && e.to.scene === "list")).toBe(true);
    expect(scenePairs(all, order(s)).some((p) => p.a === p.b)).toBe(false);
  });

  it("пара сцен: переходы в обе стороны, условие и «Иначе» — пунктир", () => {
    const s = fresh();
    const z = scene(s, "form-confirm").zones!.find((x) => x.branches?.some((b) => b.effects.some((e) => "goto" in e && e.goto === "done")))!;
    z.branches = [{ when: { field: "num", filled: true } as never, effects: [{ goto: "done" }] }];
    z.otherwise = [{ goto: "form" }];
    const { all } = deviceTransitions(s, device(s));
    const pair = scenePairs(all, order(s)).find((p) => p.a === "form-confirm" && p.b === "done")!;
    expect(pair.ab).toHaveLength(1);
    expect(pair.ab.every(isConditional)).toBe(true);
    const back = scenePairs(all, order(s)).find((p) => p.a === "form" && p.b === "form-confirm")!;
    expect(back.ab.length).toBeGreaterThan(0);
    expect(back.ba.some((t) => t.branch === "otherwise")).toBe(true);
  });

  it("реакции после «Провал» не выполняются и переходов не дают", () => {
    const s = fresh();
    scene(s, "list").zones![0].branches = [{ effects: [{ fail: { error: "x" } }, { goto: "home" }] }];
    const { all } = deviceTransitions(s, device(s));
    const own = all.filter((t) => t.from === "list" && t.source.kind === "zone" && t.source.zone === scene(s, "list").zones![0].id);
    expect(own.map((t) => t.to)).toEqual([{ fail: "x" }]);
  });
});

describe("тупики и недостижимые сцены — как в проверках", () => {
  /** What the checks report about the flow, by scene. */
  const checked = (s: Scenario) => {
    const r = validateScenario(s, { mode: "archive", files: archiveFilesOf(s) });
    const issues = [...r.errors, ...r.warnings];
    return {
      unreachable: issues.filter((m) => m.includes("недостижима")).length,
      dead: issues.filter((m) => m.includes("тупик")).length,
    };
  };

  it("эталонный сценарий связен", () => {
    const s = fresh();
    const { flow } = deviceTransitions(s, device(s));
    expect(flow.unreachable).toEqual([]);
    expect(flow.deadEnds).toEqual([]);
  });

  it("петля из двух сцен без выхода — тупик; сцена, куда ведёт только недостижимая, — недостижима", () => {
    const s = fresh();
    // «Входящие · удалить?» goes back to the list only, «Да» leads nowhere now: «Документ удалён» is unreachable.
    const del = scene(s, "list-delete");
    for (const z of del.zones ?? []) {
      for (const b of z.branches ?? []) b.effects = b.effects.filter((e) => !("goto" in e && e.goto === "deleted"));
    }
    // «Исходящие» loops with «Рабочий стол» only: nothing leads anywhere else from either.
    const strip = (id: string, keep: string[]) => {
      for (const z of scene(s, id).zones ?? []) {
        for (const b of z.branches ?? []) b.effects = b.effects.filter((e) => !("goto" in e) || keep.includes(e.goto));
      }
    };
    strip("home", ["outgoing"]);
    strip("outgoing", ["home"]);
    const { flow } = deviceTransitions(s, device(s));
    expect(flow.unreachable).toContain("deleted");
    expect(flow.unreachable).toContain("list");
    expect(flow.deadEnds.sort()).toEqual(["home", "outgoing"]);
    const c = checked(s);
    expect(c.unreachable).toBe(flow.unreachable.length);
    expect(c.dead).toBe(flow.deadEnds.length);
  });
});
