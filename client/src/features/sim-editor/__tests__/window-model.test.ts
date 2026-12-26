/**
 * @module features/sim-editor/__tests__/window-model
 * @description Plan Э2, task 4: the pure parts of the editor window — the status line and the
 * availability of «Сохранить» and «Опубликовать» (subsection 5.1, decision 102), the composition of the
 * menu bar (cards 3.6–3.9, 3.12, 3.17), the memory of the panels (decisions 93, Э2-14).
 */
import { describe, it, expect } from "vitest";
import { saveStatus, timeLabel, type SaveFacts } from "../window/save-status";
import { editorMenus, entryByAccessKey, letterOf, menuByLetter, type MenuEntry, type MenuState } from "../window/menus";
import { DEFAULT_PANELS, PANELS_KEY, readPanels, togglePart, writePanels } from "../window/panels";
import { hasIcon } from "../window/icons";

const NOW = new Date(2026, 11, 13, 16, 0);
const at = (h: number, m: number) => new Date(2026, 11, 13, h, m).toISOString();
const facts = (f: Partial<SaveFacts>): SaveFacts => ({
  dirty: false, offline: false, hasDraft: false, savedAt: null, everPublished: true, publishedAt: at(14, 5), errors: 0, ...f,
});

describe("строка состояния и кнопки сохранения (5.1, решение 102)", () => {
  it("сохранено и опубликовано", () => {
    const s = saveStatus(facts({}), NOW);
    expect([s.icon, s.text]).toEqual(["cloud-check", "Сохранено · 14:05 · опубликовано · 14:05"]);
    expect([s.canSave, s.saveHint, s.canPublish, s.publishHint]).toEqual([false, "Изменений нет", false, "Неопубликованных изменений нет"]);
  });

  it("есть несохранённые изменения — сохранить можно и с ошибками", () => {
    const s = saveStatus(facts({ dirty: true, errors: 2 }), NOW);
    expect([s.icon, s.text]).toEqual(["circle-dot", "Есть несохранённые изменения"]);
    expect([s.canSave, s.saveHint]).toEqual([true, "Сохранить (Ctrl+S)"]);
    expect([s.canPublish, s.publishHint]).toEqual([false, "Сначала сохраните изменения"]);
  });

  it("новый сценарий: не опубликовано, с ошибками — «Исправьте ошибки»", () => {
    const s = saveStatus(facts({ dirty: true, everPublished: false, publishedAt: null, errors: 3 }), NOW);
    expect(s.text).toBe("Есть несохранённые изменения · не опубликовано");
    expect(s.publishHint).toBe("Исправьте ошибки, чтобы опубликовать");
  });

  it("сохранено, не опубликовано: участники видят прежнюю версию; публикация открыта без ошибок", () => {
    const s = saveStatus(facts({ hasDraft: true, savedAt: at(14, 30) }), NOW);
    expect([s.icon, s.text]).toEqual(["cloud-upload", "Сохранено · 14:30 · не опубликовано — участники видят версию от 14:05"]);
    expect([s.canPublish, s.publishHint]).toEqual([true, "Опубликовать (Ctrl+Shift+S)"]);
    expect(saveStatus(facts({ hasDraft: true, savedAt: at(14, 30), errors: 1 }), NOW).publishHint).toBe("Исправьте ошибки, чтобы опубликовать");
    expect(saveStatus(facts({ hasDraft: true, savedAt: at(14, 30), everPublished: false, publishedAt: null }), NOW).text)
      .toBe("Сохранено · 14:30 · не опубликовано");
  });

  it("нет связи: сохранить и опубликовать нельзя", () => {
    const s = saveStatus(facts({ dirty: true, offline: true }), NOW);
    expect([s.icon, s.text]).toEqual(["cloud-off", "Нет связи: сохранить нельзя, изменения в автокопии этого браузера"]);
    expect([s.canSave, s.saveHint, s.canPublish, s.publishHint]).toEqual([false, "Нет связи с сервером", false, "Нет связи с сервером"]);
  });

  it("время: сегодня — часы и минуты, иначе с датой", () => {
    expect(timeLabel(new Date(2026, 11, 12, 9, 7).toISOString(), NOW)).toBe("12.12 09:07");
    expect(timeLabel(new Date(2025, 0, 2, 9, 7).toISOString(), NOW)).toBe("02.01.2025 09:07");
    expect(timeLabel(null, NOW)).toBe("");
  });
});

const STATE: MenuState = {
  canSave: true, saveHint: "Сохранить (Ctrl+S)", canPublish: false, publishHint: "Неопубликованных изменений нет", canRevert: true,
  canUndo: false, canRedo: false, sceneSelected: true, hasProblems: true, leftPanel: true, rightPanel: true, checksPanel: false, manyDevices: false,
};
const items = (title: string, s: MenuState = STATE) =>
  editorMenus(s).find((m) => m.title === title)!.entries.filter((e): e is MenuEntry => e.kind === "item");

describe("строка меню", () => {
  it("меню по порядку эскиза", () => {
    expect(editorMenus(STATE).map((m) => m.title)).toEqual(["Файл", "Правка", "Вид", "Вставка", "Сценарий", "Справка"]);
  });

  it("каждый значок пунктов меню есть в наборе значков окна", () => {
    const entries = editorMenus(STATE).flatMap((m) => m.entries);
    const icons = entries.flatMap((e) => (e.kind === "item" && e.icon ? [e.icon] : []));
    expect(icons.filter((i) => !hasIcon(i))).toEqual([]);
  });

  it("«Файл»: пункты, клавиши доступа С, О, В, г, З, И, к, сочетания", () => {
    const file = items("Файл");
    expect(file.map((e) => e.label)).toEqual([
      "Сохранить", "Опубликовать", "Вернуть опубликованную версию…", "Выгрузить", "Загрузить…",
      "Импортировать запись прохода…", "Закрыть",
    ]);
    expect(file.map((e) => e.label[e.accessIndex!])).toEqual(["С", "О", "В", "г", "З", "И", "к"]);
    expect(file.map((e) => e.shortcut ?? "")).toEqual(["Ctrl+S", "Ctrl+Shift+S", "", "", "", "", ""]);
    expect(file[1].disabled).toBe("Неопубликованных изменений нет");
    expect(items("Файл", { ...STATE, canSave: false, saveHint: "Изменений нет" })[0].disabled).toBe("Изменений нет");
  });

  it("«Правка»: отмена и повтор по истории; буфер обмена — на этапе холста", () => {
    const edit = items("Правка");
    expect(edit.map((e) => [e.label, e.shortcut])).toEqual([
      ["Отменить", "Ctrl+Z"], ["Повторить", "Ctrl+Shift+Z"], ["Вырезать", "Ctrl+X"], ["Копировать", "Ctrl+C"],
      ["Вставить", "Ctrl+V"], ["Дублировать", "Ctrl+D"], ["Удалить", "Delete"], ["Выделить всё на сцене", "Ctrl+A"],
    ]);
    expect(edit.filter((e) => !e.disabled).map((e) => e.label)).toEqual(["Дублировать", "Удалить"]);
    expect(items("Правка", { ...STATE, canUndo: true, sceneSelected: false }).filter((e) => !e.disabled).map((e) => e.label)).toEqual(["Отменить"]);
  });

  it("«Вид»: виды, показ слоёв (до этапа холста недоступен), флажки панелей", () => {
    const view = items("Вид", { ...STATE, rightPanel: false, checksPanel: true });
    expect(view.map((e) => e.label)).toEqual([
      "Сцена", "Карта", "Галерея изображений", "Показывать поля", "Показывать зоны действий", "Показывать выходы со сцены",
      "Показывать порядок обхода", "Показывать вид в фокусе", "Вписать в окно",
      "Левая панель", "Панель свойств", "Проверки", "Тема",
    ]);
    expect(view.slice(-4, -1).map((e) => e.checked)).toEqual([true, false, true]);
    expect(view.slice(0, 3).map((e) => e.shortcut)).toEqual(["Alt+1", "Alt+2", "Alt+3"]);
  });

  it("«Вид › Тема ▸»: «Тёмная» и «Светлая», маркер у текущей темы окна (карточка 3.8)", () => {
    const theme = (s: Partial<MenuState>) => items("Вид", { ...STATE, ...s }).find((e) => e.label === "Тема");
    expect(theme({})?.submenu).toBe(true);
    const pick = (s: Partial<MenuState>) => (theme(s)?.children ?? []).filter((e): e is MenuEntry => e.kind === "item")
      .map((e) => [e.label, e.command, e.arg, e.radio, e.checked]);
    expect(pick({ darkTheme: true })).toEqual([["Тёмная", "setTheme", "dark", true, true], ["Светлая", "setTheme", "light", true, false]]);
    expect(pick({ darkTheme: false }).map((e) => e[4])).toEqual([false, true]);
    expect(pick({}).map((e) => e[4])).toEqual([false, true]);
  });

  it("«Вставка»: без открытой сцены доступны сцена, этап, маршрут и устройство (Э7)", () => {
    const ins = items("Вставка");
    expect(ins.map((e) => e.label)).toEqual([
      "Элемент", "Зона", "Панорама из скриншотов…", "Поле на сцене…", "Сочетание клавиш", "Меню", "Консоль", "Сцена", "Этап", "Маршрут", "Проверка цели", "Устройство",
    ]);
    // «Консоль ▸» opens without a scene too: «Новая консоль» describes one for every scene (card 17.1).
    expect(ins.filter((e) => !e.disabled).map((e) => e.label)).toEqual(["Консоль", "Сцена", "Этап", "Маршрут", "Устройство"]);
  });

  it("«Сценарий»: клавиши доступа п, т, З, о, д, е, С; «Устройство прогона» — только при нескольких устройствах", () => {
    const sc = items("Сценарий");
    expect(sc.map((e) => e.label[e.accessIndex!])).toEqual(["п", "т", "З", "о", "д", "е", "С"]);
    expect(items("Сценарий", { ...STATE, manyDevices: true }).map((e) => e.label)).toContain("Устройство прогона");
    expect(items("Сценарий", { ...STATE, hasProblems: false }).filter((e) => e.command === "nextProblem")[0].disabled).toBe(true);
  });

  it("«Справка» и клавиши доступа на любой раскладке", () => {
    const menus = editorMenus(STATE);
    expect(items("Справка").map((e) => [e.label, e.shortcut ?? ""])).toEqual([
      ["Сочетания клавиш", "Ctrl+/"], ["Руководство автора", ""], ["Рекордер прохода…", ""],
    ]);
    expect(letterOf("KeyA")).toBe("ф");
    expect(menuByLetter(menus, "ф")).toBe(0);
    expect(menuByLetter(menus, "с")).toBe(4);
    expect(entryByAccessKey(menus[0], letterOf("KeyU")!)!.label).toBe("Выгрузить");
    expect(entryByAccessKey(menus[1], "о")).toBeNull();
  });
});

describe("память панелей (решения 93, Э2-14)", () => {
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
  };

  it("по умолчанию — обе панели видны, изображения свёрнуты, проверки закрыты", () => {
    expect(readPanels(store())).toEqual(DEFAULT_PANELS);
    expect(DEFAULT_PANELS).toEqual({ left: true, right: true, scenarioFolded: false, imagesOpen: false, checks: false });
  });

  it("запомненное читается; испорченное — по умолчанию", () => {
    const s = store();
    writePanels({ ...DEFAULT_PANELS, right: false, checks: true }, s);
    expect(readPanels(s)).toEqual({ ...DEFAULT_PANELS, right: false, checks: true });
    s.m.set(PANELS_KEY, "{oops");
    expect(readPanels(s)).toEqual(DEFAULT_PANELS);
  });

  it("обе части левой панели сразу не сворачиваются", () => {
    const folded = togglePart(DEFAULT_PANELS, "scenario");
    expect([folded.scenarioFolded, folded.imagesOpen]).toEqual([true, true]);
    const back = togglePart(folded, "images");
    expect([back.scenarioFolded, back.imagesOpen]).toEqual([false, false]);
    expect(togglePart(DEFAULT_PANELS, "images").imagesOpen).toBe(true);
  });
});
