/**
 * @module features/sim-editor/__tests__/start-problems-help
 * @description Plan Э2, tasks 7, 9 and 10: the batch of screenshots of a new scenario (natural order,
 * a refused file makes neither a scene nor an image, the batch is one edit), the places and the walk
 * over problems, the search of the «Сочетания клавиш» window.
 */
import { describe, expect, it } from "vitest";
import { emptyScenario } from "@shared/sim/presets";
import type { PreparedImage } from "@/features/questions/scenario/compress-image";
import { loadScreenshots } from "../document/commands";
import { editorReducer, initEditorState } from "../document/editor-state";
import { filterKeyGroups } from "../help/keys-help";
import { KEY_GROUPS } from "../keymap";
import { orderProblems, stepProblem, whereLabel } from "../problems/where";
import { placeOf, runBatch, sizeLabel, titleOf } from "../start/batch";
import { openDocument, initialSelection } from "../window/editor-window";
import { scenarioSummary } from "../window/statusbar";
import { exampleFull } from "../../../../../tests/helpers/sim-example";

const file = (name: string, size = 1000) => ({ name, size } as File);
const ok = (f: File): PreparedImage => ({ ok: true, file: f, width: 1920, height: 1200, compressed: null });

describe("пачка скриншотов", () => {
  it("идёт в естественном порядке имён: 2 раньше 10", async () => {
    const stored: string[] = [];
    const r = await runBatch([file("10 Итог.png"), file("2 Список.png"), file("1 Стол.png")], {
      prepare: async (f) => ok(f),
      store: async (f) => { stored.push(f.name); return `/api/media/${stored.length}`; },
    });
    expect(stored).toEqual(["1 Стол.png", "2 Список.png", "10 Итог.png"]);
    expect(r.shots.map((s) => s.title)).toEqual(["1 Стол", "2 Список", "10 Итог"]);
    expect(r.refused).toEqual([]);
  });

  it("отклонённый файл — только в отчёте: без сцены и без записи в media[]", async () => {
    const r = await runBatch([file("01 А.png"), file("02 Б.png", 3 * 1024 * 1024), file("03 В.png")], {
      prepare: async (f) => (f.name.startsWith("02") ? { ok: false, reason: "Тяжелее 2 МБ и после сжатия без потери качества" } : ok(f)),
      store: async (f) => `/m/${f.name}`,
    });
    expect(r.refused).toEqual([{ name: "02 Б.png", size: "3,0 МБ", reason: "Тяжелее 2 МБ и после сжатия без потери качества", after: "01 А" }]);
    const s = loadScreenshots(emptyScenario({ title: "Т", task: "" }), "monitor-wuxga", r.shots, {}).scenario;
    expect(s.media.map((m) => m.title)).toEqual(["01 А", "03 В"]);
    expect(s.variants[0].scenes.map((x) => x.title)).toEqual(["01 А", "03 В"]);
  });

  it("сбой записи на сервер — отказ с причиной; отмена останавливает пачку", async () => {
    let n = 0;
    const r = await runBatch([file("a.png"), file("b.png"), file("c.png")], {
      prepare: async (f) => ok(f),
      store: async (f) => { if (f.name === "a.png") throw new Error("500"); return "/m"; },
      cancelled: () => ++n > 2,
    });
    expect(r.refused[0]).toMatchObject({ name: "a.png", reason: "Не удалось загрузить на сервер", after: null });
    expect(r.shots.map((s) => s.title)).toEqual(["b"]);
  });

  it("Ctrl+Z отменяет загрузку одним шагом", () => {
    const empty = emptyScenario({ title: "Т", task: "" });
    const shots = ["1", "2", "3"].map((t) => ({ title: t, file: `/m/${t}`, w: 1920, h: 1200 }));
    const loaded = loadScreenshots(empty, "monitor-wuxga", shots, {}).scenario;
    let st = editorReducer(initEditorState(empty), { type: "apply", label: "Загрузить скриншоты", run: () => loaded });
    expect(st.history.present.variants[0].scenes).toHaveLength(3);
    st = editorReducer(st, { type: "undo" });
    expect(st.history.present).toBe(empty);
  });

  it("файл вместо отклонённого встаёт на его место", () => {
    expect(placeOf(["01 А", "03 В"], "01 А", "01 А")).toBe(1);
    expect(placeOf(["01 А", "03 В"], null, "01 А")).toBe(0);
    expect(placeOf(["Старт", "01 А"], null, "01 А")).toBe(1);
  });

  it("название — имя без расширения; размер — в МБ или КБ", () => {
    expect(titleOf("01 Рабочий стол.png")).toBe("01 Рабочий стол");
    expect(titleOf(".hidden")).toBe(".hidden");
    expect(sizeLabel(2.6 * 1024 * 1024)).toBe("2,6 МБ");
    expect(sizeLabel(840 * 1024)).toBe("840 КБ");
  });
});

describe("открытие документа", () => {
  const view = { revision: 0, published: true, savedBy: null, savedAt: null, everPublished: false, publishedAt: null, task: "<p>Зарегистрируйте письмо</p>", autosave: null };

  it("нового вопроса — пустой сценарий с заданием из вопроса, несохранённый", () => {
    const o = openDocument({ ...view, scenario: null });
    expect(o.fresh).toBe(true);
    expect(o.scenario.meta).toEqual({ title: "Новый сценарий", task: "Зарегистрируйте письмо" });
    expect(initialSelection(o.scenario)).toEqual({ kind: "device", device: "monitor-wuxga" });
    const st = initEditorState(o.scenario, { saved: false });
    expect(st.history.present).not.toBe(st.baseline);
  });

  it("старого формата — пустой сценарий и причина", () => {
    const o = openDocument({ ...view, scenario: { format: "skillum.sim-scenario", version: 2 } });
    expect(o.fresh).toBe(true);
    expect(o.readError).toBe("Сценарий старого формата, загрузите его заново");
  });

  it("со сценами — выделена стартовая сцена", () => {
    const s = loadScreenshots(emptyScenario({ title: "Т", task: "" }), "monitor-wuxga", [{ title: "a", file: "/m", w: 1, h: 1 }], {}).scenario;
    const o = openDocument({ ...view, scenario: s });
    expect(o.fresh).toBe(false);
    expect(initialSelection(o.scenario)).toEqual({ kind: "scene", device: "monitor-wuxga", scene: "scene-1" });
    expect(o.staged).toBeNull();
  });

  it("со сценой без этапа при заведённых этапах — сцена в первом этапе, документ не сохранён (К6)", () => {
    const base = loadScreenshots(emptyScenario({ title: "Т", task: "" }), "monitor-wuxga", [{ title: "a", file: "/m", w: 1, h: 1 }], {}).scenario;
    const s = { ...base, stages: [{ id: "st-1", title: "Первый" }] };
    const o = openDocument({ ...view, scenario: s });
    expect(o.staged?.moved).toBe(1);
    expect(o.scenario.variants[0].scenes[0].stage).toBe("st-1");
  });

  it("шаг П4б: хранимый файл открывается без вида и с ключами проверок цели, документ не правлен", () => {
    const s = { ...exampleFull(), kind: "control" as const };
    const o = openDocument({ ...view, scenario: s });
    expect(o.scenario).not.toHaveProperty("kind");
    expect(o.scenario.goal!.checks.map((c) => c.id)).toEqual(s.goal!.checks.map((_, i) => `check-${i + 1}`));
    const st = initEditorState(o.scenario, { saved: true });
    expect(st.history.present).toBe(st.baseline);
  });
});

describe("строка состояния (шаг П4б)", () => {
  it("вида сценария нет; у сценария без цели — «Без цели» первым", () => {
    expect(scenarioSummary(true, "Монитор WUXGA", 4)).toBe("Монитор WUXGA · 4 сцены");
    expect(scenarioSummary(false, "Монитор WUXGA", 4)).toBe("Без цели · Монитор WUXGA · 4 сцены");
    expect(scenarioSummary(true, "Монитор WUXGA", 0)).toBe("Монитор WUXGA · сцен нет");
  });
});

describe("проблемы", () => {
  const s = loadScreenshots(emptyScenario({ title: "Т", task: "" }), "monitor-wuxga", [{ title: "Карточка", file: "/m", w: 1, h: 1 }], {}).scenario;

  it("место называет объект", () => {
    expect(whereLabel(s, { kind: "scene", device: "monitor-wuxga", scene: "scene-1" })).toBe("Монитор WUXGA › Карточка");
    expect(whereLabel(s, { kind: "device", device: "monitor-wuxga" })).toBe("Устройства › Монитор WUXGA");
    expect(whereLabel(s, { kind: "font", font: "f" })).toBe("Вид информационной системы › Шрифты");
    expect(whereLabel(s, { kind: "goal" })).toBe("Цель");
  });

  it("ошибки идут раньше предупреждений", () => {
    const w = { kind: "goal" } as const;
    const list = orderProblems([
      { level: "warning", message: "п1", where: w }, { level: "error", message: "о1", where: w }, { level: "error", message: "о2", where: w },
    ]);
    expect(list.map((i) => i.message)).toEqual(["о1", "о2", "п1"]);
  });

  it("F8 и Shift+F8 ходят по кругу", () => {
    const three = [1, 2, 3].map(() => ({ level: "error" as const, message: "", where: { kind: "goal" as const } }));
    expect(stepProblem(three, null, 1)).toBe(0);
    expect(stepProblem(three, null, -1)).toBe(2);
    expect(stepProblem(three, 2, 1)).toBe(0);
    expect(stepProblem(three, 0, -1)).toBe(2);
    expect(stepProblem([], null, 1)).toBeNull();
  });
});

describe("окно «Сочетания клавиш»", () => {
  it("без поиска — все группы карты клавиш", () => {
    expect(filterKeyGroups(KEY_GROUPS, "").map((g) => g.title)).toEqual(["Файл", "Правка", "Вид", "Сценарий", "Холст и дерево", "Справка"]);
  });

  it("поиск по действию и по клавише, регистр не важен", () => {
    expect(filterKeyGroups(KEY_GROUPS, "сохран").flatMap((g) => g.rows.map((r) => r.title))).toEqual(["Сохранить"]);
    expect(filterKeyGroups(KEY_GROUPS, "ctrl+shift+s").flatMap((g) => g.rows.map((r) => r.title))).toEqual(["Опубликовать"]);
    expect(filterKeyGroups(KEY_GROUPS, "F8").flatMap((g) => g.rows.map((r) => r.title))).toEqual(["Следующая проблема", "Предыдущая проблема"]);
  });

  it("без совпадений — пусто", () => {
    expect(filterKeyGroups(KEY_GROUPS, "нет такого")).toEqual([]);
  });
});
