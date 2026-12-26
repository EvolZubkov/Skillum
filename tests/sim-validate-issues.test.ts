/**
 * @module tests/sim-validate-issues
 * @description Plan Э2, task 1: every problem of `validateScenario` carries the place it is about
 * (Э2-6), so the problems panel of the editor leads to it; the text lists `errors` and `warnings`
 * stay what they were. A new empty scenario (card 2.1) gets exactly the three errors of decision 97
 * — no scenes, no «Завершить прогон», no goal checks — in the model's words, not the schema's; and
 * the desktop presets the editor starts a scenario with (Э2-12).
 */
import { describe, it, expect } from "vitest";
import { validateScenario, type IssueWhere, type ValidationResult } from "@shared/sim/validate";
import { DESKTOP_PRESETS, emptyScenario, presetByKey } from "@shared/sim/presets";
import type { Scenario, Scene, Zone } from "@shared/sim/contract";
import { archiveFilesOf, exampleE1 } from "./helpers/sim-example";

type Mutate = (s: Scenario) => void;

function verdict(mutate: Mutate = () => {}): ValidationResult {
  const s = exampleE1();
  mutate(s);
  return validateScenario(s, { mode: "archive", files: archiveFilesOf(s) });
}

const scene = (s: Scenario, id: string): Scene => s.variants[0].scenes.find((x) => x.id === id)!;
const zone = (s: Scenario, sceneId: string, id: string): Zone => scene(s, sceneId).zones!.find((z) => z.id === id)!;

/** The issue whose message contains the text. */
function issue(result: ValidationResult, text: string) {
  const found = result.issues.find((i) => i.message.includes(text));
  if (!found) throw new Error(`no issue «${text}» in:\n${result.issues.map((i) => i.message).join("\n")}`);
  return found;
}

/** The scenario as stored by the editor: library addresses instead of archive paths. */
function stored(s: Scenario): Scenario {
  for (const m of s.media) m.file = `/api/media/${m.id}`;
  return s;
}

describe("issues повторяют errors и warnings", () => {
  it.each<[string, Mutate]>([
    ["чистый пример", () => {}],
    ["ошибки модели и предупреждения", (s) => {
      zone(s, "list", "list-delete").branches = [{ effects: [{ goto: "list" }] }];
      s.variants[0].start = "nowhere";
    }],
    ["ошибка формы", (s) => { (s.meta as { title: string }).title = ""; }],
  ])("%s", (_name, mutate) => {
    const r = verdict(mutate);
    expect(r.issues.filter((i) => i.level === "error").map((i) => i.message)).toEqual(r.errors);
    expect(r.issues.filter((i) => i.level === "warning").map((i) => i.message)).toEqual(r.warnings);
  });

  it("старый формат и не объект — одна ошибка о сценарии", () => {
    expect(validateScenario({ format: "skillum.sim-scenario", version: 2 }, { mode: "stored" }).issues)
      .toEqual([{ level: "error", message: "Сценарий старого формата, загрузите его заново", where: { kind: "scenario" } }]);
    expect(validateScenario(7, { mode: "stored" }).issues[0].where).toEqual({ kind: "scenario" });
  });
});

describe("место проблемы", () => {
  const device = "monitor-wuxga";
  it.each<[string, Mutate, string, IssueWhere]>([
    ["форма файла — сценарий", (s) => { (s.meta as { title: string }).title = ""; }, "пустое значение", { kind: "scenario" }],
    ["повтор зоны — вторая зона", (s) => { zone(s, "outgoing", "out-home").id = "home-inbox"; }, "Зона home-inbox: идентификатор повторяется",
      { kind: "zone", device, scene: "outgoing", zone: "home-inbox" }],
    ["повтор названия операции — операция", (s) => { s.operations!.push({ id: "op-2", title: "Документ зарегистрирован" }); },
      "название повторяется", { kind: "operation", operation: "op-2" }],
    ["начальное значение поля — поле", (s) => { s.fields!.find((f) => f.id === "exec")!.initial = "kozlov"; }, "начальное значение",
      { kind: "field", field: "exec" }],
    ["условие проверки цели — проверка", (s) => { s.goal!.checks[1].when = { operation: "op-9", done: true }; }, "операции op-9 нет",
      { kind: "goalCheck", index: 1 }],
    ["нет стартовой сцены — устройство", (s) => { s.variants[0].start = "nowhere"; }, "стартовой сцены nowhere нет", { kind: "device", device }],
    ["элемент за пределами — элемент", (s) => { scene(s, "home").elements![0].x = 100; }, "Элемент «bg» на сцене «Рабочий стол» выходит за пределы сцены",
      { kind: "element", device, scene: "home", element: "bg" }],
    // Reactions belong to their event, the «Реакции» tab of the editor (decision Э4-12).
    ["переход в никуда — событие зоны", (s) => { zone(s, "home", "home-inbox").branches = [{ effects: [{ goto: "nowhere" }] }]; },
      "перехода на сцену «nowhere» нет", { kind: "event", device, scene: "home", event: "zone:home-inbox" }],
    ["недостижимая сцена — сцена", (s) => { zone(s, "list", "list-delete").branches = [{ effects: [{ goto: "list" }] }]; },
      "недостижима от старта", { kind: "scene", device, scene: "list-delete" }],
    ["операция из цели не отмечается — операция", (s) => { zone(s, "form-confirm", "confirm-ok").branches = [{ effects: [{ goto: "done" }] }]; },
      "из проверок цели не отмечается", { kind: "operation", operation: "register" }],
    ["нет «Завершить прогон» — устройство", (s) => {
      for (const sc of s.variants[0].scenes) {
        for (const z of sc.zones ?? []) for (const b of z.branches ?? []) b.effects = b.effects.filter((e) => !("finish" in e));
        for (const b of sc.onEnter?.branches ?? []) b.effects = b.effects.filter((e) => !("finish" in e));
      }
    }, "нет реакции «Завершить прогон»", { kind: "device", device }],
    ["маршрут — маршрут", (s) => { s.variants[0].routes![0].milestones[0].scene = "nowhere"; }, "сцены nowhere нет",
      { kind: "route", device, route: "toolbar" }],
    ["место поля — место поля", (s) => { scene(s, "form").fields![0].x = 5000; }, "выходит за пределы сцены",
      { kind: "fieldPlace", device, scene: "form", field: "corr" }],
  ])("%s", (_name, mutate, text, where) => {
    expect(issue(verdict(mutate), text).where).toEqual(where);
  });

  it("шрифт: не из набора Windows у вида системы — вид системы; неиспользуемый — шрифт", () => {
    const s = exampleE1();
    s.fonts = [{ id: "pt", family: "PT Sans", file: "fonts/PTSans.woff2" }];
    s.look!.text!.font = "Helvetica Neue";
    const fonts = new Map([["fonts/PTSans.woff2", { path: "fonts/PTSans.woff2", byteSize: 1000, format: "woff2" as const }]]);
    const r = validateScenario(s, { mode: "archive", files: archiveFilesOf(s), fonts });
    expect(issue(r, "«Helvetica Neue»").where).toEqual({ kind: "look" });
    expect(issue(r, "нигде не используется").where).toEqual({ kind: "font", font: "pt" });
  });

  it("шрифт места поля — место поля", () => {
    const r = verdict((s) => {
      const place = scene(s, "form").fields![0];
      place.style = { ...place.style, font: "Helvetica Neue" };
    });
    expect(issue(r, "«Helvetica Neue»").where).toEqual({ kind: "fieldPlace", device: "monitor-wuxga", scene: "form", field: "corr" });
  });
});

describe("новый пустой сценарий (карточка 2.1, решение 97)", () => {
  const task = "Зарегистрируйте входящее письмо";

  // Step П4б (П4б-4): a scenario without goal checks is no error — it can only be observed, and with
  // «Я закончил» on it needs no «Завершить прогон»; the status bar says «Без цели».
  it("одна ошибка: нет сцен; цели нет — не ошибка; предупреждений нет", () => {
    const r = validateScenario(emptyScenario({ title: "Новый сценарий", task }), { mode: "stored" });
    expect(r.errors).toEqual(["Устройство «Монитор WUXGA»: нет сцен"]);
    expect(r.warnings).toEqual([]);
    expect(issue(r, "нет сцен").where).toEqual({ kind: "device", device: "monitor-wuxga" });
  });

  it("с выключенной «Я закончил» сценарию без цели нужен «Завершить прогон»", () => {
    const s = emptyScenario({ title: "Новый сценарий", task });
    s.settings = { finishButton: false };
    expect(validateScenario(s, { mode: "stored" }).errors).toContain("Устройство «Монитор WUXGA»: нет реакции «Завершить прогон»");
  });

  it("после загрузки четырёх скриншотов (карточка 2.2): без ошибок, три предупреждения о недостижимых сценах", () => {
    const s = emptyScenario({ title: "Новый сценарий", task });
    const v = s.variants[0];
    for (let i = 1; i <= 4; i += 1) {
      s.media.push({ id: `img-${i}`, title: `0${i}`, file: `/api/media/a${i}`, w: 1920, h: 1200 });
      v.scenes.push({ id: `scene-${i}`, title: `0${i}`, elements: [{ id: "bg", media: `img-${i}`, x: 0, y: 0 }] });
    }
    const r = validateScenario(s, { mode: "stored" });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toHaveLength(3);
    expect(r.warnings.every((w) => w.includes("недостижима от старта"))).toBe(true);
  });

  it("пустой сценарий — версия 3, одно устройство «Монитор WUXGA», старт — будущая первая сцена", () => {
    const s = emptyScenario({ title: "Новый сценарий", task });
    expect(s.version).toBe(3);
    expect(s).not.toHaveProperty("kind");
    expect(s.meta).toMatchObject({ title: "Новый сценарий", task });
    expect(s.variants).toHaveLength(1);
    expect(s.variants[0]).toMatchObject({
      id: "monitor-wuxga", title: "Монитор WUXGA", preset: "monitor-wuxga", type: "desktop",
      screen: { w: 1920, h: 1200 }, dpr: 1, start: "scene-1", scenes: [],
    });
    expect(s.media).toEqual([]);
    expect(s.goal).toEqual({ checks: [] });
  });

  it("сохранённый пример по-прежнему без ошибок в режиме stored", () => {
    expect(validateScenario(stored(exampleE1()), { mode: "stored" }).errors).toEqual([]);
  });
});

describe("предустановки компьютеров (подраздел 1.3, только тип «Компьютер» по Р-8)", () => {
  it("семь предустановок по площади экрана, все — компьютеры (Э6-8)", () => {
    expect(DESKTOP_PRESETS.map((p) => [p.key, p.title, p.screen.w, p.screen.h, p.dpr])).toEqual([
      ["laptop-wxga", "Ноутбук WXGA", 1280, 800, 1],
      ["laptop", "Ноутбук", 1366, 768, 1],
      ["laptop-wxga-plus", "Ноутбук WXGA+", 1440, 900, 2],
      ["laptop-hd-plus", "Ноутбук HD+", 1536, 864, 1.25],
      ["monitor-full-hd", "Монитор Full HD", 1920, 1080, 1],
      ["monitor-wuxga", "Монитор WUXGA", 1920, 1200, 1],
      ["monitor-qhd", "Монитор QHD", 2560, 1440, 1],
    ]);
    expect(DESKTOP_PRESETS.every((p) => p.type === "desktop")).toBe(true);
    const areas = DESKTOP_PRESETS.map((p) => p.screen.w * p.screen.h);
    expect(areas).toEqual([...areas].sort((x, y) => x - y));
  });

  it("поиск по ключу", () => {
    expect(presetByKey("monitor-wuxga")?.title).toBe("Монитор WUXGA");
    expect(presetByKey("ipad-mini")).toBeUndefined();
  });
});
