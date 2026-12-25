/**
 * @module tests/sim-convert-v1.test
 * @description The one-off translation of a version 1 scenario into version 3 (`scripts/sim/convert-v1/convert.ts`,
 * `docs/plans/PLAN_sim_v1_convert.md`): every row of the plan's table on a small synthetic scenario, the result
 * passing the archive checks, and runs of the engine reaching the same ends as in version 1.
 */
import { describe, expect, it } from "vitest";
import { ConvertError, convertV1 } from "../scripts/sim/convert-v1/convert";
import { createRun } from "@shared/sim/engine";
import { validateScenario, type ArchiveImage } from "@shared/sim/validate";
import type { Route, Scenario } from "@shared/sim/contract";

const rule = (value: string) => ({ join: "any", rules: [{ kind: "text", match: "wildcard", value }], answerKind: "text" });

/** A version 1 scenario with one of each construct the table translates. */
function v1(): Record<string, unknown> {
  return {
    $schema: "../scenario.schema.json",
    format: "skillum.sim-scenario",
    version: 1,
    meta: { title: "Проба", task: "Заполните карточку", language: "ru" },
    media: [
      { id: "main", file: "/api/media/1", w: 1920, h: 1080 },
      { id: "note", file: "/api/media/2", w: 400, h: 60 },
      { id: "menu", file: "/api/media/3", w: 300, h: 200 },
    ],
    start: "home",
    fields: [
      { id: "name", fill: "keyboard", check: rule("Пётр"), title: "имя", hint: "Имя — в задании", tabIndex: 2, checkWhen: "input" },
      { id: "plot", fill: "keyboard", check: rule("7"), title: "участок", tabIndex: 1, checkWhen: "goal" },
      { id: "kind", fill: "effect", check: rule("Робот"), title: "вид" },
    ],
    scenes: [
      {
        id: "home",
        title: "Главная",
        elements: [{ id: "bg", media: "main", x: 0, y: 0 }, { id: "note", media: "note", x: 10, y: 900, hidden: true, autoHideMs: 2500 }],
        zones: [
          { id: "open", x: 0, y: 0, w: 200, h: 100, hint: "Откройте карточку", role: "path", effects: [{ goto: "form" }] },
          { id: "menu", x: 0, y: 200, w: 200, h: 100, role: "alt", effects: [{ goto: "menu" }] },
          { id: "other", x: 0, y: 400, w: 200, h: 100, role: "detour", effects: [{ show: "note" }] },
          { id: "wipe", x: 0, y: 600, w: 200, h: 100, role: "trap", error: "Стёр всё", effects: [{ goto: "wiped" }] },
          { id: "num", x: 400, y: 0, w: 200, h: 100, role: "neutral", copyText: "ВХ-1" },
          { id: "table", x: 400, y: 200, w: 200, h: 100, role: "neutral" },
        ],
      },
      {
        id: "menu",
        title: "Меню",
        elements: [{ id: "bg", media: "main", x: 0, y: 0 }, { id: "menu", media: "menu", x: 0, y: 300, appear: { mode: "after-previous", effect: "fade", durationMs: 150 } }],
        zones: [{ id: "menu-create", x: 0, y: 300, w: 300, h: 60, role: "alt", effects: [{ goto: "form" }] }],
        keys: [{ id: "menu-esc", keys: "Escape", role: "detour", effects: [{ goto: "home" }] }],
        onMissGoto: "home",
      },
      {
        id: "form",
        title: "Карточка",
        elements: [{ id: "bg", media: "main", x: 0, y: 0 }, { id: "note", media: "note", x: 10, y: 900, hidden: true, autoHideMs: 2500 }],
        fields: [
          { field: "name", x: 100, y: 100, w: 500, h: 60, editable: true },
          { field: "plot", x: 100, y: 200, w: 200, h: 60, editable: true },
          { field: "kind", x: 100, y: 300, w: 500, h: 60 },
        ],
        zones: [
          { id: "pick", x: 700, y: 300, w: 60, h: 60, role: "path", title: "Робот", effects: [{ set: "kind", value: "Робот" }] },
          { id: "save", x: 100, y: 500, w: 200, h: 60, role: "path", when: { filled: ["name", "kind"] }, effects: [{ goto: "done" }], otherwise: [{ show: "note" }] },
          { id: "cancel", x: 400, y: 500, w: 200, h: 60, role: "trap", error: "Отменил карточку", effects: [{ clear: "name" }, { goto: "home" }] },
        ],
        keys: [{ id: "form-ctrl-s", keys: "Ctrl+S", title: "Ctrl+S", role: "alt", when: { filled: ["name", "kind"] }, effects: [{ goto: "done" }] }],
      },
      {
        id: "done",
        title: "Готово",
        elements: [{ id: "bg", media: "main", x: 0, y: 0 }],
        goal: { outcome: "success", checks: [{ field: "name", weight: 2, critical: true }, { field: "kind", weight: 1, critical: true }, { field: "plot", weight: 1, critical: false }] },
      },
      { id: "wiped", title: "Стёрто", elements: [{ id: "bg", media: "main", x: 0, y: 0 }], goal: { outcome: "fail", message: "Реестр стёрт" } },
    ],
    settings: {
      hints: { enabled: true, afterMisses: 3 },
      stage: { w: 1920, h: 1080 },
      counters: { misses: false, actions: false, detours: false },
      normSeconds: 120,
      minViewportWidth: 1280,
    },
  };
}

const routes: Route[] = [{
  id: "main",
  title: "Основной",
  rating: 1,
  milestones: [
    { id: "card", scene: "form", on: "enter" },
    { id: "name", scene: "form", on: { field: "name" } },
    { id: "plot", scene: "form", on: { field: "plot" } },
    { id: "pick", scene: "form", on: { zone: "pick" } },
    { id: "save", scene: "form", on: { zone: "save" } },
  ],
}];

const images = (s: Scenario) => new Map<string, ArchiveImage>(
  s.media.map((m) => [m.file, { path: m.file, byteSize: 1000, format: "png", width: m.w, height: m.h }]),
);

const convert = (doc: unknown = v1()) => convertV1(doc, { routes });
const sceneOf = (s: Scenario, id: string) => s.variants[0].scenes.find((x) => x.id === id)!;

/** Drive a run by zone and key ids and field commits; delayed reactions are let through. */
function play(s: Scenario, steps: (string | [string, string])[]) {
  let t = 0;
  const run = createRun(s, { now: () => t });
  for (const step of steps) {
    t += 1000;
    const r = typeof step === "string" ? run.trigger(step) : run.commitField(step[0], step[1]);
    expect(r, `шаг ${JSON.stringify(step)}`).not.toBeNull();
    while (run.nextDue() !== null) {
      t = Math.max(t, run.nextDue()!);
      run.tick();
    }
  }
  return run;
}

describe("convertV1: document and device", () => {
  it("passes the archive checks with no errors and no warnings", () => {
    const { scenario } = convert();
    const { errors, warnings } = validateScenario(scenario, { mode: "archive", files: images(scenario) });
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it("moves the stage into a device of the matching preset and renames the settings", () => {
    const { scenario, notes } = convert();
    expect(scenario).toMatchObject({ version: 3, meta: { title: "Проба" } });
    // Step П4б: the file carries no kind — whether a run is graded is the test's decision.
    expect(scenario).not.toHaveProperty("kind");
    expect(scenario).not.toHaveProperty("$schema");
    expect(scenario.variants[0]).toMatchObject({
      id: "monitor-full-hd", preset: "monitor-full-hd", type: "desktop", screen: { w: 1920, h: 1080 },
      dpr: 1, scale: { min: 0.6, max: 1.5 }, start: "home",
    });
    expect(scenario.settings).toEqual({
      normSeconds: 120,
      hints: { enabled: true, afterStalls: 3 },
      counters: { actions: false, errors: false, idle: false },
    });
    expect(notes.some((n) => n.includes("1280"))).toBe(true);
  });

  it("names every image after its id and lets the caller choose the archive path", () => {
    const { scenario } = convertV1(v1(), { routes, mediaFile: (m) => `media/${m.id}.jpg` });
    expect(scenario.media[0]).toEqual({ id: "main", title: "main", file: "media/main.jpg", w: 1920, h: 1080 });
  });
});

describe("convertV1: fields and places", () => {
  it("turns the check into the correct value and «input» into «Неверный ввод — сбой»", () => {
    const { scenario } = convert();
    const [name, plot, kind] = scenario.fields!;
    expect(name).toMatchObject({ id: "name", kind: "text", fill: "keyboard", correct: rule("Пётр"), inputFault: true, hint: "Имя — в задании" });
    expect(plot.inputFault).toBeUndefined();
    expect(kind).toMatchObject({ fill: "effect", correct: rule("Робот") });
    expect(kind.inputFault).toBeUndefined();
  });

  it("keeps editable places editable, makes the rest read-only and orders Tab by tabIndex", () => {
    const form = sceneOf(convert().scenario, "form");
    expect(form.fields!.map((p) => p.editable)).toEqual([undefined, undefined, false]);
    expect(form.focus).toEqual({ order: ["field:plot", "field:name"] });
  });
});

describe("convertV1: scenes, zones and keys", () => {
  it("drops roles and turns effects into branches, conditions into a branch with otherwise", () => {
    const form = sceneOf(convert().scenario, "form");
    const save = form.zones!.find((z) => z.id === "save")!;
    expect(save).not.toHaveProperty("role");
    expect(save.branches).toEqual([{ when: { filled: ["name", "kind"] }, effects: [{ goto: "done" }] }]);
    expect(save.otherwise).toEqual([{ show: "note" }, { hide: "note", delayMs: 2500 }]);
    expect(form.keys![0]).toMatchObject({ id: "form-ctrl-s", keys: "Ctrl+S", title: "Ctrl+S" });
  });

  it("follows every show of a self-hiding element with its delayed hide", () => {
    const home = sceneOf(convert().scenario, "home");
    expect(home.zones!.find((z) => z.id === "other")!.branches).toEqual([{ effects: [{ show: "note" }, { hide: "note", delayMs: 2500 }] }]);
    expect(home.elements![1]).toEqual({ id: "note", media: "note", x: 10, y: 900, hidden: true });
  });

  it("keeps a neutral zone without reactions and a copyable one with its text", () => {
    const home = sceneOf(convert().scenario, "home");
    expect(home.zones!.find((z) => z.id === "num")).toEqual({ id: "num", x: 400, y: 0, w: 200, h: 100, copyText: "ВХ-1" });
    expect(home.zones!.find((z) => z.id === "table")).toEqual({ id: "table", x: 400, y: 200, w: 200, h: 100 });
  });

  it("replaces onMissGoto with a last zone over the whole scene and drops «appear» with a note", () => {
    const { scenario, notes } = convert();
    const menu = sceneOf(scenario, "menu");
    expect(menu.zones!.at(-1)).toEqual({ id: "menu-miss", title: "Мимо меню", x: 0, y: 0, w: 1920, h: 1080, branches: [{ effects: [{ goto: "home" }] }] });
    expect(menu.elements![1]).not.toHaveProperty("appear");
    expect(notes.some((n) => n.includes("menu") && n.includes("появление"))).toBe(true);
  });

  it("finishes on the success scene, fails on the failure scene with the trap's error", () => {
    const { scenario } = convert();
    expect(sceneOf(scenario, "done").onEnter).toEqual({ branches: [{ effects: [{ finish: { message: "Готово" } }] }] });
    expect(sceneOf(scenario, "wiped").onEnter).toEqual({
      branches: [{ effects: [{ fail: { error: "Стёр всё", message: "Реестр стёрт" }, delayMs: 800 }] }],
    });
    expect(scenario.goal!.checks).toEqual([
      { when: { field: "name", check: rule("Пётр") }, critical: true, weight: 2 },
      { when: { field: "kind", check: rule("Робот") }, critical: true, weight: 1 },
      { when: { field: "plot", check: rule("7") }, critical: false, weight: 1 },
    ]);
  });

  it("adds a trap without a failure scene to every route", () => {
    const route = convert().scenario.variants[0].routes![0];
    expect(route.traps).toEqual([{ scene: "form", on: { zone: "cancel" }, error: "Отменил карточку" }]);
  });
});

describe("convertV1: refusals", () => {
  it("refuses a key the table does not translate, naming where", () => {
    const doc = v1();
    (doc.scenes as Record<string, unknown>[])[0].views = [];
    expect(() => convert(doc)).toThrow(/сцена home: в таблице перевода нет «views»/);
  });

  it("refuses a second success scene and a document of another version", () => {
    const doc = v1();
    (doc.scenes as Record<string, unknown>[])[4].goal = { outcome: "success", checks: [] };
    expect(() => convert(doc)).toThrow(ConvertError);
    expect(() => convert({ ...v1(), version: 3 })).toThrow(/переводится только 1/);
  });

  it("reads the scenario out of a row dump with data_json as a string", () => {
    const { scenario } = convert({ id: "q", data_json: JSON.stringify({ scenario: v1() }) });
    expect(scenario.meta.title).toBe("Проба");
  });
});

describe("convertV1: runs reach the same ends as in version 1", () => {
  it("the right path succeeds along the route", () => {
    const run = play(convert().scenario, ["open", ["name", "Пётр"], ["plot", "7"], "pick", "save"]);
    expect(run.result().outcome).toBe("success");
    expect(run.routes()[0].passed).toHaveLength(5);
  });

  it("the menu path and Ctrl+S succeed too; a click past the menu goes back", () => {
    const s = convert().scenario;
    expect(play(s, ["menu", "menu-create", ["name", "Пётр"], ["plot", "7"], "pick", "form-ctrl-s"]).result().outcome).toBe("success");
    const run = play(s, ["menu"]);
    run.click(1800, 1000);
    expect(run.scene().id).toBe("home");
  });

  it("the trap scene fails with the trap's error, the loose trap fails by the route", () => {
    const s = convert().scenario;
    const wiped = play(s, ["wipe"]).result();
    expect(wiped.outcome).toBe("fail");
    expect(wiped.events.at(-1)).toMatchObject({ type: "goal", error: "Стёр всё" });
    expect(play(s, ["open", "cancel"]).result().outcome).toBe("fail");
  });

  it("a wrong typed name is a fault; saving without the kind is refused", () => {
    const run = play(convert().scenario, ["open", ["name", "Иван"], "save"]);
    expect(run.isWrong("name")).toBe(true);
    expect(run.counters().errors).toBe(2);
    expect(run.scene().id).toBe("form");
  });
});
