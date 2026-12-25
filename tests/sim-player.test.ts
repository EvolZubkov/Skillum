/**
 * @module tests/sim-player
 * @description The DOM player of contract version 3 (`shared/sim/player`; PLAN_sim_e1_model.md,
 * task 9) in jsdom, on the Э1 cut of the reference example: fields of three kinds (typed and
 * pasted text, a check box, a choice as a list and as options), the look inside the frame (text,
 * frame, caret, list selection), the shadow of elements, embedded fonts, delayed reactions that
 * fire while the participant waits, the hint's outlines, the participant counters of decision 121,
 * and a scenario of an old format that must not break the page.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import { NO_SCENARIO_REASON, OLD_FORMAT_REASON } from "@shared/sim/upgrade";
import type { Scenario, SimResult } from "@shared/sim/contract";
import { exampleE1 } from "./helpers/sim-example";
import { bakeOptimum } from "@shared/sim/grade";
import { resolveSimScoring } from "@shared/sim/scoring";

let mounted: MountedPlayer | null = null;
let root: HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  root.remove();
  vi.useRealTimers();
});

function mount(s: Scenario, extra: { onClose?: (r: SimResult | null) => void } = {}): MountedPlayer {
  mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => `/m/${f}`, ...extra });
  return mounted;
}

const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
const $$ = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];

/** Click a stage point: the canvas maps client coordinates through its scale. */
function clickStage(x: number, y: number): void {
  const canvas = $(".tbsim__canvas")!;
  const scale = Number(/scale\(([^)]+)\)/.exec(canvas.style.transform)?.[1] ?? "1");
  canvas.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: x * scale, clientY: y * scale }));
}

/** Click the middle of a zone of the current scene. */
function clickZone(player: MountedPlayer, id: string): void {
  const z = (player.run!.scene().zones ?? []).find((x) => x.id === id) as { x: number; y: number; w: number; h: number };
  clickStage(z.x + z.w / 2, z.y + z.h / 2);
}

function toCard(player: MountedPlayer): void {
  clickZone(player, "home-inbox");
  clickZone(player, "list-create");
}

const inputOf = (label: string) => $<HTMLInputElement>(`.tbsim__input[aria-label="${label}"]`)!;

/** A paste event carrying the text (jsdom has no `ClipboardEvent` data of its own). */
function pasteOf(text: string): Event {
  const e = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "clipboardData", { value: { getData: () => text } });
  return e;
}

describe("текстовое поле", () => {
  it("вид из look: шрифт, размер, цвет, рамка, курсор; фокус меняет рамку", () => {
    const p = mount(exampleE1());
    toCard(p);
    const num = inputOf("Рег. номер");
    expect(num).not.toBeNull();
    expect(num.style.fontFamily).toContain("Segoe UI");
    expect(num.style.fontSize).toBe("28px");
    expect(num.style.color).toBe("rgb(31, 41, 55)");
    expect(num.style.borderColor).toBe("rgb(156, 163, 175)");
    expect(num.style.borderWidth).toBe("2px");
    expect(num.style.caretColor).toBe("rgb(17, 24, 39)");
    num.dispatchEvent(new FocusEvent("focus"));
    expect(num.style.borderColor).toBe("rgb(37, 99, 235)");
  });

  it("ввод фиксируется по Enter; вставка в поле, где она разрешена, пишется вставкой", () => {
    const p = mount(exampleE1());
    toCard(p);
    const num = inputOf("Рег. номер");
    num.focus();
    num.dispatchEvent(pasteOf("ВХ-1183"));
    num.value = "ВХ-1183";
    num.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(p.run!.value("num")).toBe("ВХ-1183");
    const topic = inputOf("Тема");
    topic.focus();
    topic.value = "Запрос коммерческого предложения";
    topic.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const values = p.run!.result().events.filter((e) => e.type === "value");
    expect(values.map((e) => [e.type === "value" && e.field, e.type === "value" && (e.via ?? "type")])).toEqual([
      ["num", "paste"],
      ["topic", "type"],
    ]);
  });

  it("вставленное изменено до фиксации — значение набрано (Э6-4); дописано — вставлено", () => {
    const p = mount(exampleE1());
    toCard(p);
    const num = inputOf("Рег. номер");
    num.focus();
    num.dispatchEvent(pasteOf("ВХ-1183"));
    num.value = "ВХ-1184";
    num.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    num.focus();
    num.dispatchEvent(pasteOf("ВХ-118"));
    num.value = "ВХ-1183";
    num.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const values = p.run!.result().events.filter((e) => e.type === "value");
    expect(values.map((e) => e.type === "value" && (e.via ?? "type"))).toEqual(["type", "paste"]);
  });

  it("вставка в поле без разрешения отменяется", () => {
    const p = mount(exampleE1());
    toCard(p);
    const topic = inputOf("Тема");
    const paste = new Event("paste", { bubbles: true, cancelable: true });
    topic.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
  });

  it("поле реакции — надпись, не ввод", () => {
    const p = mount(exampleE1());
    toCard(p);
    expect(inputOf("Корреспондент")).toBeNull();
    expect($$(".tbsim__val").length).toBeGreaterThan(0);
  });
});

describe("флажок и выбор", () => {
  it("флажок: клик по области нажатия ставит и снимает отметку", () => {
    const p = mount(exampleE1());
    toCard(p);
    const hit = $(`.tbsim__hit[aria-label="Срочно"]`)!;
    hit.click();
    expect(p.run!.fieldValue("urgent")).toBe(true);
    expect($$(".tbsim__mark svg path").length).toBe(1);
    $(`.tbsim__hit[aria-label="Срочно"]`)!.click();
    expect(p.run!.fieldValue("urgent")).toBe(false);
    expect($$(".tbsim__mark").length).toBe(0);
  });

  it("выбор списком: раскрытие, строки, выбор пишет значение и подпись; цвета выделения из look", () => {
    const p = mount(exampleE1());
    toCard(p);
    const pick = $(`.tbsim__pick[aria-label="Исполнитель"]`)!;
    pick.click();
    const rows = $$(".tbsim__list .tbsim__row");
    expect(rows.map((r) => r.textContent)).toEqual(["Иванов И. И.", "Петрова А. В.", "Сидоров П. П.", "Смирнова Е. Н."]);
    expect($(".tbsim__list img")!.getAttribute("src")).toBe("/m/media/exec-list.png");
    rows[1].click();
    expect($(".tbsim__list")).toBeNull();
    expect(p.run!.fieldValue("exec")).toBe("petrova");
    expect($(`.tbsim__pick[aria-label="Исполнитель"]`)!.textContent).toBe("Петрова А. В.");
    const shell = $(".tbsim")!;
    expect(shell.style.getPropertyValue("--tbsim-sel-bg")).toBe("#2563EB");
    expect(shell.style.getPropertyValue("--tbsim-sel-fg")).toBe("#FFFFFF");
  });

  it("выбор вариантами на скриншоте: отметка у выбранного, клик по варианту выбирает", () => {
    const s = exampleE1();
    const form = s.variants[0].scenes.find((x) => x.id === "form")!;
    const place = form.fields!.find((f) => f.field === "exec")!;
    delete place.list;
    place.view = "options";
    place.options = [
      { value: "ivanov", mark: [430, 690, 24, 24], hit: [422, 680, 200, 44] },
      { value: "petrova", mark: [650, 690, 24, 24], hit: [642, 680, 200, 44] },
    ];
    const p = mount(s);
    toCard(p);
    $(`.tbsim__hit[aria-label="Петрова А. В."]`)!.click();
    expect(p.run!.fieldValue("exec")).toBe("petrova");
    const dot = $$(".tbsim__mark").find((m) => m.querySelector("circle"))!;
    expect(dot.style.left).toBe("650px");
  });

  it("выбор без вида на сцене — варианты, как у проверки и редактора: клик по варианту выбирает", () => {
    const s = exampleE1();
    const form = s.variants[0].scenes.find((x) => x.id === "form")!;
    const place = form.fields!.find((f) => f.field === "exec")!;
    delete place.list;
    delete place.view;
    place.options = [
      { value: "ivanov", mark: [430, 690, 24, 24], hit: [422, 680, 200, 44] },
      { value: "petrova", mark: [650, 690, 24, 24], hit: [642, 680, 200, 44] },
    ];
    const p = mount(s);
    toCard(p);
    expect($(`.tbsim__pick[aria-label="Исполнитель"]`)).toBeNull();
    $(`.tbsim__hit[aria-label="Петрова А. В."]`)!.click();
    expect(p.run!.fieldValue("exec")).toBe("petrova");
  });
});

describe("элементы, шрифты, время", () => {
  it("тень элемента — по look.shadow", () => {
    const p = mount(exampleE1());
    clickZone(p, "home-inbox");
    clickZone(p, "list-delete");
    const dialog = $$(".tbsim__el").find((img) => img.getAttribute("src") === "/m/media/delete-dialog.png")!;
    expect(dialog.style.filter).toBe("drop-shadow(0px 8px 24px rgba(0,0,0,0.25))");
    const bg = $$(".tbsim__el").find((img) => img.getAttribute("src") === "/m/media/list.png")!;
    expect(bg.style.filter).toBe("");
  });

  it("тень элемента без look.shadow — умолчание плеера, как на холсте редактора", () => {
    const s = exampleE1();
    s.look = { ...s.look, shadow: undefined };
    const p = mount(s);
    clickZone(p, "home-inbox");
    clickZone(p, "list-delete");
    const dialog = $$(".tbsim__el").find((img) => img.getAttribute("src") === "/m/media/delete-dialog.png")!;
    expect(dialog.style.filter).toBe("drop-shadow(0px 8px 24px rgba(0,0,0,0.25))");
  });

  it("встроенные шрифты — @font-face с адресом файла; снимаются вместе с плеером", () => {
    const s = exampleE1();
    s.fonts = [{ id: "pt", family: "PT Sans", weight: 700, file: "fonts/pt-bold.woff2" }];
    const p = mount(s);
    const css = [...document.head.querySelectorAll("style")].map((x) => x.textContent ?? "").join("\n");
    expect(css).toContain('@font-face{font-family:"PT Sans";src:url("/m/fonts/pt-bold.woff2");font-weight:700');
    p.destroy();
    mounted = null;
    const after = [...document.head.querySelectorAll("style")].map((x) => x.textContent ?? "").join("\n");
    expect(after).not.toContain("PT Sans");
  });

  it("отложенная реакция срабатывает, пока участник ждёт", () => {
    const p = mount(exampleE1());
    toCard(p);
    clickZone(p, "form-save-close");
    const error = () => $$(".tbsim__el").find((img) => img.getAttribute("src")?.includes("save-error"))!;
    expect(error().style.visibility).toBe("visible");
    vi.advanceTimersByTime(2600);
    expect(error().style.visibility).toBe("hidden");
  });

  it("«Провал» при входе с задержкой: окно проверки автора с ошибкой", () => {
    const onFinish = vi.fn();
    mounted = mountPlayer(root, { scenario: exampleE1(), mediaUrl: (f) => f, onFinish, resultDialog: true });
    clickZone(mounted, "home-inbox");
    clickZone(mounted, "list-delete");
    clickZone(mounted, "delete-yes");
    expect(onFinish).not.toHaveBeenCalled();
    vi.advanceTimersByTime(900);
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect($(".tbsim__dialog h2")!.textContent).toBe("Цель не достигнута");
    expect($(".tbsim__dialog p")!.textContent).toBe("Документ ВХ-1182 удалён. Ошибка: Удалил чужой документ вместо создания нового.");
  });
});

describe("подсказка и счётчики", () => {
  it("подсказка после трёх шагов без продвижения обводит вехи", () => {
    const p = mount(exampleE1());
    for (let i = 0; i < 3; i += 1) clickStage(1800, 1150);
    expect(p.run!.hint()).not.toBeNull();
    expect($$(".tbsim__hintbox").length).toBe(p.run!.hint()!.marks.length);
    expect($(".tbsim__hint")!.textContent).toContain("Подсказка");
  });

  it("счётчики решения 121: действий, ошибок (отказы), лишних шагов (промахи)", () => {
    const s = exampleE1();
    s.settings = { ...s.settings, hints: { enabled: false }, counters: { actions: true, errors: true, idle: true } };
    const p = mount(s);
    clickStage(1800, 1150);
    toCard(p);
    clickZone(p, "form-save-close");
    // Промах и «Входящие» (не веха) — лишние шаги; «Создать» — веха; отказ — ошибка, не лишний шаг.
    const text = $(".tbsim__counters")!.textContent;
    expect(text).toBe("Действий 2Ошибок 1Лишних шагов 2");
  });

  it("без маршрутов счётчика лишних шагов нет", () => {
    const s = exampleE1();
    s.variants[0].routes = [];
    s.settings = { ...s.settings, counters: { actions: true, idle: true } };
    mount(s);
    expect($(".tbsim__counters")!.textContent).toBe("Действий 0");
  });
});

describe("сценарий старого формата", () => {
  it("плеер не падает: причина и путь назад", () => {
    const onClose = vi.fn();
    const p = mount({ format: "skillum.sim-scenario", version: 2 } as unknown as Scenario, { onClose });
    expect(p.run).toBeNull();
    expect($(".tbsim__dialog p")!.textContent).toBe(OLD_FORMAT_REASON);
    $<HTMLButtonElement>(".tbsim__dialog button")!.click();
    expect(onClose).toHaveBeenCalledWith(null);
  });

  it("сценария нет — так и сказано (пакет передаёт пустой объект)", () => {
    const p = mount({} as unknown as Scenario);
    expect(p.run).toBeNull();
    expect($(".tbsim__dialog p")!.textContent).toBe(NO_SCENARIO_REASON);
  });
});

describe("тестовый прогон автора (PLAN_sim_e5_run.md, задача 1)", () => {
  it("startScene: прогон входит на указанную сцену, поля — с начальными значениями", () => {
    mounted = mountPlayer(root, { scenario: exampleE1(), mediaUrl: (f) => `/m/${f}`, startScene: "form" });
    expect(mounted.run!.scene().id).toBe("form");
    expect(mounted.run!.value("urgent")).toBe("false");
    expect(mounted.run!.value("num")).toBe("");
    expect(inputOf("Рег. номер")).not.toBeNull();
    expect(mounted.run!.result().events[0]).toEqual({ t: 0, type: "enter", scene: "form" });
  });

  it("неизвестная startScene — старт сценария", () => {
    mounted = mountPlayer(root, { scenario: exampleE1(), mediaUrl: (f) => `/m/${f}`, startScene: "nope" });
    expect(mounted.run!.scene().id).toBe("home");
  });

  it("onProtocol: весь протокол после каждого изменения, те же события, что в результате", () => {
    const seen: number[] = [];
    let last: readonly unknown[] = [];
    mounted = mountPlayer(root, {
      scenario: exampleE1(), mediaUrl: (f) => `/m/${f}`,
      onProtocol: (events) => { seen.push(events.length); last = events; },
    });
    expect(seen[0]).toBe(1);
    toCard(mounted);
    clickStage(1, 1);
    expect(seen.length).toBeGreaterThan(2);
    expect(last).toEqual(mounted.run!.result().events);
  });

  it("showZones: контуры активных зон и мест полей; переключение без перезапуска", () => {
    mounted = mountPlayer(root, { scenario: exampleE1(), mediaUrl: (f) => `/m/${f}`, startScene: "form", showZones: true });
    const player = mounted;
    const scene = player.run!.scene();
    const zones = (scene.zones ?? []).filter((z) => player.run!.isActive(z)).length;
    const places = (scene.fields ?? []).filter((p) => player.run!.isVisible(`field:${p.field}`)).length;
    expect(zones + places).toBeGreaterThan(0);
    expect($$(".tbsim__zonebox")).toHaveLength(zones + places);
    const run = player.run;
    player.setShowZones(false);
    expect($$(".tbsim__zonebox")).toHaveLength(0);
    expect(player.run).toBe(run);
    player.setShowZones(true);
    expect($$(".tbsim__zonebox")).toHaveLength(zones + places);
  });

  it("showZones: открытый список закрывает контуры зон, как закрывает экран", () => {
    const p = mount(exampleE1());
    toCard(p);
    p.setShowZones(true);
    $(`.tbsim__pick[aria-label="Исполнитель"]`)!.click();
    const list = $(".tbsim__list")!;
    const box = $(".tbsim__zonebox")!;
    const layer = box.parentElement!;
    // Both lie in the canvas: their order is decided by z-index alone.
    expect(layer.parentElement).toBe(list.parentElement);
    expect(Number(layer.style.zIndex)).toBeLessThan(Number(getComputedStyle(list).zIndex));
    expect($$(".tbsim__zonebox").every((n) => n.parentElement === layer)).toBe(true);
  });

  it("без showZones контуров нет", () => {
    mount(exampleE1());
    expect($$(".tbsim__zonebox")).toHaveLength(0);
  });

  it("resultDialog: false — окна итога нет, onFinish вызывается; таймер и «Выйти досрочно» уходят", () => {
    const s = exampleE1();
    s.settings = { ...s.settings, limitSeconds: 600 };
    const onFinish = vi.fn();
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => `/m/${f}`, resultDialog: false, onFinish });
    expect($(".tbsim__timer")!.hidden).toBe(false);
    $(".tbsim__bar .tbsim__btn")!.click();
    [...root.querySelectorAll<HTMLButtonElement>(".tbsim__veil button")].find((b) => b.textContent === "Выйти")!.click();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect($(".tbsim__veil")).toBeNull();
    expect($(".tbsim__timer")!.hidden).toBe(true);
    expect($(".tbsim__bar .tbsim__btn")!.hidden).toBe(true);
  });

  it("П4в-1: по умолчанию окна итога нет — onClose идёт сразу за onFinish с тем же результатом", () => {
    const calls: string[] = [];
    const onFinish = vi.fn(() => calls.push("finish"));
    const onClose = vi.fn(() => calls.push("close"));
    mounted = mountPlayer(root, { scenario: exampleE1(), mediaUrl: (f) => f, onFinish, onClose });
    $(".tbsim__bar .tbsim__btn")!.click();
    [...root.querySelectorAll<HTMLButtonElement>(".tbsim__veil button")].find((b) => b.textContent === "Выйти")!.click();
    expect(calls).toEqual(["finish", "close"]);
    expect(onClose.mock.calls[0][0]).toBe(onFinish.mock.calls[0][0]);
    expect($(".tbsim__veil")).toBeNull();
  });

  it("проверка автора (resultDialog) — окно итога с «Закрыть»; onClose — по кнопке", () => {
    const onClose = vi.fn();
    mounted = mountPlayer(root, { scenario: exampleE1(), mediaUrl: (f) => f, resultDialog: true, onClose });
    $(".tbsim__bar .tbsim__btn")!.click();
    [...root.querySelectorAll<HTMLButtonElement>(".tbsim__veil button")].find((b) => b.textContent === "Выйти")!.click();
    expect($(".tbsim__veil h2")!.textContent).toBe("Задание прервано");
    expect([...root.querySelectorAll(".tbsim__kpi")].map((k) => k.firstChild?.textContent)).toEqual(["время", "ошибок", "подсказок"]);
    expect(onClose).not.toHaveBeenCalled();
    [...root.querySelectorAll<HTMLButtonElement>(".tbsim__veil button")].find((b) => b.textContent === "Закрыть")!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("окна прогона без оценки (шаги П4 и П4б, эскизы 3.5–3.8)", () => {
  /** A stored research file: no goal, so the run is never judged (П4б-2). */
  const research = (limitSeconds?: number): Scenario => {
    const { goal: _goal, ...rest } = exampleE1();
    const s = { ...rest, kind: "research" } as Scenario;
    if (limitSeconds) s.settings = { ...s.settings, limitSeconds };
    return s;
  };
  const button = (text: string) => $$(".tbsim__bar .tbsim__btn").find((b) => b.textContent === text) as HTMLButtonElement | undefined;
  const veilButton = (text: string) => [...root.querySelectorAll<HTMLButtonElement>(".tbsim__veil button")].find((b) => b.textContent === text)!;
  const exitDialogText = () => {
    button("Выйти досрочно")!.click();
    return $(".tbsim__veil p")!.textContent;
  };
  const leave = () => veilButton("Выйти").click();
  /** The author's check: the only place the result window is left (step П4в, П4в-1). */
  const check = (s: Scenario) => {
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => f, resultDialog: true });
    return mounted;
  };

  it("«Выйти досрочно?» не говорит о засчитывании; итог досрочного выхода — тоже", () => {
    check(research());
    expect(exitDialogText()).toBe("Задание завершится без финала. Прогресс не сохранится.");
    leave();
    expect($(".tbsim__dialog p")!.textContent).toBe("Задание завершено без финала.");
  });

  it("«Время вышло» — «Задание завершено по времени.»", () => {
    check(research(1));
    vi.advanceTimersByTime(2000);
    expect($(".tbsim__dialog h2")!.textContent).toBe("Время вышло");
    expect($(".tbsim__dialog p")!.textContent).toBe("Задание завершено по времени.");
  });

  it("контрольный сценарий говорит о засчитывании, как раньше, и кнопки «Я закончил» у него нет", () => {
    const s = exampleE1();
    s.settings = { ...s.settings, limitSeconds: 1 };
    check(s);
    expect(button("Я закончил")).toBeUndefined();
    expect(exitDialogText()).toBe("Задание будет засчитано как невыполненное. Прогресс не сохранится.");
    leave();
    expect($(".tbsim__dialog p")!.textContent).toBe("Задание засчитано как невыполненное.");
    mounted!.destroy();
    check(s);
    vi.advanceTimersByTime(2000);
    expect($(".tbsim__dialog p")!.textContent).toBe("Задание завершено по времени и засчитано как невыполненное.");
  });

  it("П4б-7: «Я закончил» спрашивает «Завершить задание?»; «Продолжить выполнение» и Esc возвращают к заданию", () => {
    const onFinish = vi.fn();
    const onClose = vi.fn();
    mounted = mountPlayer(root, { scenario: research(), mediaUrl: (f) => f, onFinish, onClose });
    const declare = button("Я закончил")!;
    expect(declare.hidden).toBe(false);
    declare.click();
    expect($(".tbsim__veil h2")!.textContent).toBe("Завершить задание?");
    expect($(".tbsim__veil p")!.textContent).toBe("Вернуться к заданию после этого будет нельзя.");
    veilButton("Продолжить выполнение").click();
    expect($(".tbsim__veil")).toBeNull();
    declare.click();
    $(".tbsim__veil")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect($(".tbsim__veil")).toBeNull();
    expect(onFinish).not.toHaveBeenCalled();
    declare.click();
    veilButton("Завершить").click();
    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0][0]).toMatchObject({ outcome: "declared", judged: false });
    // П4в-1: no «Задание завершено» window in a test — the host goes on at once.
    expect(onClose).toHaveBeenCalledTimes(1);
    expect($(".tbsim__veil")).toBeNull();
    expect(declare.hidden).toBe(true);
  });

  it("П4б: сценарий с целью, который тест использует как симуляцию, — прогон без суда и с «Я закончил»", () => {
    const s = exampleE1();
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => f, scoring: resolveSimScoring({ graded: false }, null, s.settings) });
    expect(button("Я закончил")).toBeDefined();
    expect(mounted.run!.result().judged).toBe(false);
    mounted.destroy();
    // The test grades it: judged, no «Я закончил».
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => f, scoring: resolveSimScoring({ graded: true }, null, s.settings) });
    expect(button("Я закончил")).toBeUndefined();
    expect(mounted.run!.result().judged).toBe(true);
  });

  it("автор выключил «Я закончил» — кнопки нет и у сценария без цели", () => {
    mount({ ...research(), settings: { finishButton: false } } as Scenario);
    expect(button("Я закончил")).toBeUndefined();
  });
});

describe("оценка прогона в тесте (шаг П4)", () => {
  const exit = () => {
    $(".tbsim__bar .tbsim__btn")!.click();
    [...root.querySelectorAll<HTMLButtonElement>(".tbsim__veil button")].find((b) => b.textContent === "Выйти")!.click();
  };
  const axes = (s: Scenario) => resolveSimScoring({ model: "axes" }, null, s.settings);

  it("с оценкой теста результат оценивается до onFinish: маршрут, оптимум, оси", () => {
    const s = exampleE1();
    const onFinish = vi.fn();
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => f, onFinish, scoring: axes(s), optimum: bakeOptimum(s) });
    exit();
    const result = onFinish.mock.calls[0][0] as SimResult;
    expect(result).toMatchObject({ outcome: "exited", route: null, optimum: 9.5, axes: { result: 0 } });
  });

  it("П4в-1: по осям окна «Оценка задания» нет — оценка уходит хосту в onFinish", () => {
    const s = exampleE1();
    const onFinish = vi.fn();
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => f, onFinish, scoring: axes(s), optimum: bakeOptimum(s) });
    exit();
    expect($(".tbsim__veil")).toBeNull();
    expect(root.querySelector("table")).toBeNull();
    expect((onFinish.mock.calls[0][0] as SimResult).axes).toBeDefined();
  });

  it("штрафами и без оценки — автору результат движка как есть", () => {
    const s = exampleE1();
    const onFinish = vi.fn();
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => f, onFinish, scoring: resolveSimScoring(null, null) });
    exit();
    expect((onFinish.mock.calls[0][0] as SimResult).axes).toBeUndefined();
    mounted.destroy();
    const raw = vi.fn();
    mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => f, onFinish: raw });
    exit();
    expect("optimum" in (raw.mock.calls[0][0] as object)).toBe(false);
  });
});
