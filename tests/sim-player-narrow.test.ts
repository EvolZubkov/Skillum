/**
 * @module tests/sim-player-narrow
 * @description The narrow-window stub of the player (`shared/sim/player`, option `narrowScreen`;
 * PLAN_sim_narrow_screen.md, task 2; player-screens.md, card 2.1 `learn-narrow`): drawn instead of the run when
 * no device of the scenario fits the window width, with «Пропустить задание» or «Вернуться к вопросу» as the host
 * allows, taken down when the window grows wide enough, and never shown without the option. A container of width 0
 * makes the player wait for the first real measure, neither stub nor run (PLAN_sim_narrow_screen.md, section 7, Н-16 —
 * Н-18).
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { mountPlayer, type MountedPlayer, type PlayerOptions } from "@shared/sim/player";
import { narrowScreen } from "@shared/sim/devices";
import { asScenario } from "@shared/sim/upgrade";
import { exampleFull } from "./helpers/sim-example";

let mounted: MountedPlayer | null = null;
let root: HTMLElement;
let size = { w: 390, h: 844 };

/** A controllable `ResizeObserver`: remembers its callback and targets, {@link fire} calls it. */
class FakeResizeObserver {
  static all: FakeResizeObserver[] = [];
  targets: Element[] = [];
  disconnected = false;
  constructor(private readonly cb: ResizeObserverCallback) {
    FakeResizeObserver.all.push(this);
  }
  observe(target: Element): void {
    this.targets.push(target);
  }
  unobserve(): void {}
  disconnect(): void {
    this.disconnected = true;
  }
}

/** Tell every live observer of the player container that its size changed. */
function fire(): void {
  for (const ro of FakeResizeObserver.all) {
    if (!ro.disconnected && ro.targets.includes(root)) (ro as unknown as { cb: ResizeObserverCallback }).cb([], ro as never);
  }
}

beforeEach(() => {
  FakeResizeObserver.all = [];
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.useFakeTimers();
  root = document.createElement("div");
  root.getBoundingClientRect = () =>
    ({ x: 0, y: 0, left: 0, top: 0, right: size.w, bottom: size.h, width: size.w, height: size.h, toJSON: () => ({}) }) as DOMRect;
  document.body.appendChild(root);
  size = { w: 390, h: 844 };
});

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  root.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const $ = (sel: string) => root.querySelector<HTMLElement>(sel);
const buttons = () => [...root.querySelectorAll<HTMLButtonElement>("button")].map((b) => b.textContent);

/** The window width the stub asks for: the narrowest device at its lower limit plus the player padding (48). */
const needed = () => narrowScreen(asScenario(exampleFull()), 1)!.need + 48;

function mount(extra: Partial<PlayerOptions> = {}): MountedPlayer {
  mounted = mountPlayer(root, { scenario: exampleFull(), mediaUrl: (f) => f, caption: "Работа в СЭД: базовый уровень", ...extra });
  return mounted;
}

function resize(w: number, h: number): void {
  size = { w, h };
  window.dispatchEvent(new Event("resize"));
}

describe("заглушка узкого экрана", () => {
  it("узкое окно с пропуском: заглушка вместо прогона, «Пропустить задание» зовёт onSkip", () => {
    const onSkip = vi.fn();
    const onFinish = vi.fn();
    const onClose = vi.fn();
    const p = mount({ narrowScreen: { subtitle: "Вопрос 4 из 12", onSkip }, onFinish, onClose });
    expect($(".ou-empty__title")!.textContent).toBe("Это задание выполняется на большом экране");
    expect($(".ou-empty__desc")!.textContent).toBe(
      `Окну нужно не меньше ${needed()} px в ширину, сейчас 390 px. Откройте тест на компьютере или пропустите задание и вернитесь к нему позже.`,
    );
    expect($(".tbsim__narrowhead")!.textContent).toContain("Работа в СЭД: базовый уровень");
    expect($(".tbsim__narrowhead")!.textContent).toContain("Вопрос 4 из 12");
    expect($(".tbsim__bar")).toBeNull();
    expect(p.run).toBeNull();
    expect(buttons()).toEqual(["Пропустить задание"]);
    root.querySelector<HTMLButtonElement>("button")!.click();
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(onFinish).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("пропуска нет, возврат есть — «Вернуться к вопросу»", () => {
    const onBack = vi.fn();
    mount({ narrowScreen: { onBack } });
    expect(buttons()).toEqual(["Вернуться к вопросу"]);
    expect($(".ou-empty__desc")!.textContent).toMatch(/сейчас 390 px\. Откройте тест на компьютере\.$/);
    root.querySelector<HTMLButtonElement>("button")!.click();
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("пропуск и возврат вместе — только «Пропустить задание»", () => {
    mount({ narrowScreen: { onSkip: vi.fn(), onBack: vi.fn() } });
    expect(buttons()).toEqual(["Пропустить задание"]);
  });

  it("без кнопок: только объяснение; без подписи — в шапке одно название теста", () => {
    mount({ narrowScreen: {} });
    expect(buttons()).toEqual([]);
    expect($(".ou-empty__desc")!.textContent).toMatch(/Откройте тест на компьютере\.$/);
    expect($(".tbsim__narrowhead")!.children).toHaveLength(1);
  });

  it("без опции narrowScreen узкое окно играется, как раньше", () => {
    const p = mount();
    expect(p.run).not.toBeNull();
    expect($(".tbsim__bar")).not.toBeNull();
    expect($(".ou-empty")).toBeNull();
  });

  it("широкое окно — прогон без заглушки", () => {
    size = { w: 1600, h: 900 };
    const p = mount({ narrowScreen: {} });
    expect(p.run).not.toBeNull();
    expect($(".ou-empty")).toBeNull();
  });


  it("окно развернули под заглушкой — заглушка снята, прогон начат один раз", () => {
    const p = mount({ narrowScreen: {} });
    resize(1000, 844);
    expect(p.run).toBeNull();
    resize(1600, 900);
    expect($(".ou-empty")).toBeNull();
    expect(p.run).not.toBeNull();
    const run = p.run;
    expect(root.querySelectorAll(".tbsim__bar")).toHaveLength(1);
    resize(1700, 900);
    expect(p.run).toBe(run);
    expect(root.querySelectorAll(".tbsim__bar")).toHaveLength(1);
  });

  it("destroy под заглушкой снимает разметку и слушатель", () => {
    const p = mount({ narrowScreen: {} });
    p.destroy();
    mounted = null;
    expect(root.children).toHaveLength(0);
    resize(1600, 900);
    expect(root.children).toHaveLength(0);
    expect(p.run).toBeNull();
  });

  it("нечитаемый сценарий — окно «Задание недоступно», не заглушка", () => {
    mounted = mountPlayer(root, { scenario: { version: 99 } as never, mediaUrl: (f) => f, narrowScreen: {} });
    expect(root.textContent).toContain("Задание недоступно");
    expect($(".ou-empty")).toBeNull();
  });
});

describe("ширина 0: ждать замера (Н-16 — Н-18)", () => {
  it("ширина 0 — ни заглушки, ни прогона, хост ничего не получает", () => {
    size = { w: 0, h: 0 };
    const onFinish = vi.fn();
    const onClose = vi.fn();
    const p = mount({ narrowScreen: {}, onFinish, onClose });
    expect($(".tbsim--narrow")).toBeNull();
    expect($(".tbsim__bar")).toBeNull();
    expect(p.run).toBeNull();
    vi.advanceTimersByTime(10_000);
    expect(onFinish).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("контейнер получил 390 px — заглушка с настоящей шириной", () => {
    size = { w: 0, h: 0 };
    const p = mount({ narrowScreen: {} });
    size = { w: 390, h: 844 };
    fire();
    expect($(".ou-empty__desc")!.textContent).toContain("сейчас 390 px");
    expect(p.run).toBeNull();
  });

  it("контейнер получил 1600 px — прогон начат один раз", () => {
    size = { w: 0, h: 0 };
    const p = mount({ narrowScreen: {} });
    size = { w: 1600, h: 900 };
    fire();
    expect(p.run).not.toBeNull();
    const run = p.run;
    fire();
    resize(1700, 900);
    expect(p.run).toBe(run);
    expect(root.querySelectorAll(".tbsim__bar")).toHaveLength(1);
    expect($(".ou-empty")).toBeNull();
  });

  it("рамку расширили — хватает resize окна, без наблюдателя", () => {
    size = { w: 0, h: 0 };
    const p = mount({ narrowScreen: {} });
    resize(1600, 900);
    expect(p.run).not.toBeNull();
    expect(root.querySelectorAll(".tbsim__bar")).toHaveLength(1);
  });

  it("сигнал при ширине 0 — ожидание продолжается", () => {
    size = { w: 0, h: 0 };
    const p = mount({ narrowScreen: {} });
    fire();
    resize(0, 0);
    expect(p.run).toBeNull();
    expect(root.children).toHaveLength(0);
  });

  it("под заглушкой ширина стала 0 — заглушка остаётся", () => {
    const p = mount({ narrowScreen: {} });
    size = { w: 0, h: 0 };
    fire();
    expect($(".ou-empty__desc")!.textContent).toContain("сейчас 390 px");
    expect(p.run).toBeNull();
  });

  it("под заглушкой контейнер расширился без resize окна — прогон", () => {
    const p = mount({ narrowScreen: {} });
    size = { w: 1600, h: 900 };
    fire();
    expect($(".ou-empty")).toBeNull();
    expect(p.run).not.toBeNull();
  });

  it("destroy в ожидании отключает наблюдатель и слушатель", () => {
    size = { w: 0, h: 0 };
    const p = mount({ narrowScreen: {} });
    p.destroy();
    mounted = null;
    expect(FakeResizeObserver.all.every((ro) => ro.disconnected)).toBe(true);
    size = { w: 1600, h: 900 };
    fire();
    resize(1600, 900);
    expect(root.children).toHaveLength(0);
    expect(p.run).toBeNull();
  });

  it("без опции narrowScreen ширина 0 играется сразу, как раньше", () => {
    size = { w: 0, h: 0 };
    const p = mount();
    expect(p.run).not.toBeNull();
    expect($(".tbsim__bar")).not.toBeNull();
  });

  it("без ResizeObserver в среде ожидание будит resize окна", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    size = { w: 0, h: 0 };
    const p = mount({ narrowScreen: {} });
    expect(p.run).toBeNull();
    resize(1600, 900);
    expect(p.run).not.toBeNull();
  });
});
