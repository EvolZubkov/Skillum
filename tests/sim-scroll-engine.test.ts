/**
 * @module tests/sim-scroll-engine
 * @description Scrolling in the engine (step 10, PLAN_sim_scroll.md, task 2; v2-design.md, subsection 1.4): a series
 * of scrolling closed by a pause or another input, its cost and event, a zone inside a scroll active only while it is
 * seen and hit on its seen part, scrolling over an open menu, Tab onto a zone hidden by scrolling, the hint to such a
 * zone, the protocol row, the LMS codec and the replay of a run with scrolling.
 */
import { describe, expect, it } from "vitest";
import { createRun, type SimRun } from "@shared/sim/engine";
import { decodeProtocol, encodeProtocol } from "@shared/sim/protocol-codec";
import { protocolRows, screensWords, scrollSeriesNote } from "@shared/sim/protocol-rows";
import { replayRun } from "@shared/sim/replay";
import { hintBubblePlace } from "@shared/sim/hints";
import { seenTiles, panoramaOf, isScrolling } from "@shared/sim/scroll";
import { RESULT_VERSION_SCROLL, type Scenario, type SimEvent } from "@shared/sim/contract";
import { playable } from "@shared/sim/variant";
import { manualClock, type Clock } from "./helpers/sim-drive";
import { dirScene, DIR_SCENE, FRAME, ROW_H, ROWS, withScrollList } from "./helpers/sim-scroll";

/** The row «ООО «Ромашка»»: row 32 of the list, at panorama y 2232. */
const ROMASHKA_Y = 31 * ROW_H;
/** The replay of a run started on the directory scene. */
const FROM_DIR = { startScene: DIR_SCENE };

function start(s: Scenario = withScrollList()): { run: SimRun; clock: Clock } {
  const clock = manualClock();
  return { run: createRun(s, { now: clock.now, startScene: DIR_SCENE }), clock };
}

const zoneOf = (run: SimRun, id: string) => run.scene().zones!.find((z) => z.id === id)!;
const scrolls = (run: SimRun) => run.result().events.filter((e): e is Extract<SimEvent, { type: "scroll" }> => e.type === "scroll");
/** The stage point of the middle of a row of the list at the frame's left edge. */
const rowPoint = (run: SimRun, row: number) => ({ x: FRAME.x + 100, y: FRAME.y + row * ROW_H + ROW_H / 2 - run.scrollPos(ROWS) });

describe("прокрутка в движке: серия", () => {
  it("движения до паузы — одна серия: событие с началом, концом, путём и способом, стоимость 0,5 + 0,25 за экран", () => {
    const { run, clock } = start();
    expect(run.scrollPos(ROWS)).toBe(0);
    expect(run.scroll(ROWS, 432, "wheel")).toEqual({ kind: "scroll", element: ROWS, pos: 432 });
    clock.advance(100);
    run.scroll(ROWS, 864, "wheel");
    clock.advance(100);
    run.scroll(ROWS, 648, "wheel");
    // Before the pause the series is still open.
    expect(scrolls(run)).toHaveLength(0);
    expect(run.nextDue()).toBe(200 + 500);
    clock.advance(500);
    run.tick();
    expect(scrolls(run)).toEqual([{ t: 0, type: "scroll", scene: DIR_SCENE, element: ROWS, from: 0, to: 648, length: 1080, via: "wheel" }]);
    const r = run.result();
    expect(r.counts.actions).toBe(1);
    expect(r.cost).toBeCloseTo(0.5 + 0.25 * (1080 / 432));
    expect(r.counts.misses).toBe(0);
  });

  it("другое действие закрывает серию раньше паузы; положение держится в пределах панорамы", () => {
    const { run, clock } = start();
    run.scroll(ROWS, 99999, "bar");
    expect(run.scrollPos(ROWS)).toBe(4320 - FRAME.h);
    clock.advance(100);
    run.click(10, 10);
    const ev = run.result().events;
    const i = ev.findIndex((e) => e.type === "scroll");
    expect(i).toBeGreaterThanOrEqual(0);
    expect(ev[i + 1].type).toBe("miss");
    expect(scrolls(run)[0]).toMatchObject({ to: 3888, length: 3888, via: "bar" });
  });

  it("прокрутка другого элемента и движение в никуда серию не открывают", () => {
    const { run } = start();
    expect(run.scroll("dialog", 100, "wheel").kind).toBe("none");
    expect(run.scroll(ROWS, -50, "wheel").kind).toBe("none");
    run.exit();
    expect(scrolls(run)).toHaveLength(0);
  });

  it("версия итога — 5, когда в сценарии есть прокручиваемый элемент", () => {
    const { run } = start();
    run.exit();
    expect(run.result().version).toBe(RESULT_VERSION_SCROLL);
  });
});

describe("прокрутка в движке: зоны внутри", () => {
  it("строка за рамкой не задействуется; видна — клик по её видимой части попадает", () => {
    const { run, clock } = start();
    const z = zoneOf(run, "dir-romashka");
    expect(run.isLive(z)).toBe(true);
    expect(run.isActive(z)).toBe(false);
    // The panorama y of the row, as if it were on the stage, hits nothing.
    expect(run.click(FRAME.x + 100, FRAME.y + ROMASHKA_Y + 10).kind).toBe("miss");
    run.scroll(ROWS, ROMASHKA_Y - 2 * ROW_H, "wheel");
    clock.advance(600);
    expect(run.isActive(z)).toBe(true);
    expect(run.stageShape(z)).toMatchObject({ x: FRAME.x, y: FRAME.y + 2 * ROW_H });
    expect(run.clipOf(z)).toEqual(FRAME);
    const p = rowPoint(run, 31);
    const before = run.result().counts.misses;
    expect(run.click(p.x, p.y).kind).not.toBe("miss");
    expect(run.result().counts.misses).toBe(before);
  });

  it("часть строки, срезанная рамкой, — промах", () => {
    const { run } = start();
    // The row stands half under the bottom edge of the frame.
    run.scroll(ROWS, ROMASHKA_Y + ROW_H / 2 - FRAME.h, "wheel");
    const z = zoneOf(run, "dir-romashka");
    expect(run.isActive(z)).toBe(true);
    expect(run.click(FRAME.x + 100, FRAME.y + FRAME.h + 10).kind).toBe("miss");
  });

  it("прокрутка при открытом меню только закрывает меню", () => {
    const s = withScrollList();
    const { run } = start(s);
    const ctx = s.menus.find((m) => m.kind === "context");
    if (!ctx) return;
    run.openMenu(ctx.id, undefined, "pointer", "scene");
    if (!run.menu()) return;
    const r = run.scroll(ROWS, 432, "wheel");
    expect(r.kind).not.toBe("scroll");
    expect(run.scrollPos(ROWS)).toBe(0);
    expect(run.menu()?.levels.length ?? 0).toBe(0);
  });
});

describe("прокрутка в движке: Tab и подсказка", () => {
  it("Tab на скрытую строку докручивает рамку до неё — шагом фокуса, по цене серии прокрутки", () => {
    const s = withScrollList((x) => { dirScene(x).focus = { order: ["zone:dir-romashka"] }; });
    const { run } = start(s);
    const cost0 = run.result().cost ?? 0;
    run.key("Tab");
    expect(run.focused()).toBe("zone:dir-romashka");
    expect(run.scrollPos(ROWS)).toBe(ROMASHKA_Y + ROW_H - FRAME.h);
    expect(run.isActive(zoneOf(run, "dir-romashka"))).toBe(true);
    expect(scrolls(run)).toHaveLength(0);
    const screens = (ROMASHKA_Y + ROW_H - FRAME.h) / FRAME.h;
    expect((run.result().cost ?? 0) - cost0).toBeCloseTo(0.5 + 0.5 + 0.25 * screens, 5);
    expect(run.result().events.at(-1)).toMatchObject({
      type: "focus", key: "Tab", scrolled: { element: ROWS, length: ROMASHKA_Y + ROW_H - FRAME.h },
    });
  });

  /** Two rows of the list in the order, and a zone outside it between the runs of Tab. */
  const tabList = () => withScrollList((x) => { dirScene(x).focus = { order: ["zone:dir-romashka", "zone:dir-trade"] }; });

  it("Tab подряд — одна серия; другое действие начинает новую", () => {
    const { run } = start(tabList());
    run.key("Tab");
    const first = run.result().cost ?? 0;
    run.key("Tab");
    // The next row is one row below: the path only, without the price of a new series.
    expect((run.result().cost ?? 0) - first).toBeCloseTo(0.5 + 0.25 * (ROW_H / FRAME.h), 5);

    run.scroll(ROWS, 0, "wheel");
    run.missAt(5, 5);
    const before = run.result().cost ?? 0;
    run.key("Shift+Tab");
    const screens = (ROMASHKA_Y + ROW_H - FRAME.h) / FRAME.h;
    expect((run.result().cost ?? 0) - before).toBeCloseTo(0.5 + 0.5 + 0.25 * screens, 5);
  });

  it("Tab на строку, видную целиком, стоит как прежде", () => {
    const { run } = start(tabList());
    run.key("Tab");
    run.key("Tab");
    const before = run.result().cost ?? 0;
    run.key("Shift+Tab");
    expect((run.result().cost ?? 0) - before).toBeCloseTo(0.5, 5);
    expect(run.result().events.at(-1)).not.toHaveProperty("scrolled");
  });

  it("цена строк протокола сходится с ценой прогона, и воспроизведение считает её так же", () => {
    const s = tabList();
    const { run } = start(s);
    run.key("Tab");
    run.key("Tab");
    run.key("Shift+Tab");
    const result = run.result();
    const rows = protocolRows(result.events, playable(s)).filter((r) => r.action.includes("Tab"));
    expect(rows[0].action).toContain("прокрутка");
    const sum = rows.reduce((acc, r) => acc + Number(r.cost.replace(",", ".")), 0);
    expect(sum).toBeCloseTo(result.cost ?? 0, 1);
    const codec = decodeProtocol(encodeProtocol(result.events, result.durationMs))!;
    expect(replayRun(s, { ...result, events: codec.events }, FROM_DIR).result.cost).toBeCloseTo(result.cost ?? 0, 5);
  });

  it("подсказка к скрытой строке обводит рамку и говорит, куда прокрутить; видна — обводит строку с обрезкой рамкой", () => {
    const s = withScrollList((x) => {
      x.settings.hints = { enabled: true, afterStalls: 1 };
      x.variants[0].routes = [{ id: "r", title: "Р", rating: 1, milestones: [{ id: "m", scene: DIR_SCENE, on: { zone: "dir-romashka" } }] }];
      dirScene(x).zones!.find((z) => z.id === "dir-romashka")!.hint = "Выберите «Ромашку»";
    });
    const { run } = start(s);
    run.click(5, 5);
    const h = run.hint()!;
    expect(h.marks[0]).toMatchObject({ target: "zone:dir-romashka", box: FRAME, text: "Выберите «Ромашку». Строка ниже — прокрутите список" });
    run.scroll(ROWS, ROMASHKA_Y, "wheel");
    const seen = run.hint()!;
    expect(seen.marks[0]).toMatchObject({ box: { x: FRAME.x, y: FRAME.y, w: 883, h: ROW_H }, clip: FRAME, text: "Выберите «Ромашку»" });
    expect(h.marks[0].scrolled).toBe(true);
    expect(seen.marks[0].scrolled).toBeUndefined();
  });

  it("пузырь подсказки к скрытой строке — сбоку от рамки, а не под ней (карточка 18.13)", () => {
    const stage = { w: 1920, h: 1200 };
    const frame = { target: "zone:z", box: FRAME, shape: FRAME, text: "", scrolled: true as const };
    // Room on the right: the bubble stands there at the frame's top and narrows to the room.
    expect(hintBubblePlace(frame, stage)).toEqual({ left: FRAME.x + FRAME.w + 16, top: FRAME.y, maxWidth: 1920 - 16 - (FRAME.x + FRAME.w + 16) - 40 });
    // No room on the right, room on the left.
    const right = { ...FRAME, x: 1920 - FRAME.w - 10 };
    const l = hintBubblePlace({ ...frame, box: right }, stage);
    expect(l.top).toBe(FRAME.y);
    expect(l.left + l.maxWidth + 40).toBe(right.x - 16);
    // No room on either side: under the frame, as any outline.
    const wide = { x: 100, y: 200, w: 1700, h: 400 };
    expect(hintBubblePlace({ ...frame, box: wide }, stage)).toEqual({ left: 100, top: 616, maxWidth: 520 });
    // A zone in view keeps the old place: under it.
    expect(hintBubblePlace({ ...frame, scrolled: undefined }, stage)).toMatchObject({ left: FRAME.x, top: FRAME.y + FRAME.h + 16 });
    // A hint in words only: at the top centre.
    expect(hintBubblePlace(undefined, stage)).toEqual({ left: 700, top: 24, maxWidth: 520 });
  });
});

describe("прокрутка: протокол, кодек, переигрывание", () => {
  function scrolledRun() {
    const { run, clock } = start();
    run.scroll(ROWS, 1440, "wheel");
    clock.advance(700);
    run.tick();
    run.scroll(ROWS, 1200, "key");
    clock.advance(50);
    run.click(5, 5);
    clock.advance(300);
    run.exit();
    return run;
  }

  it("строка протокола: элемент, направление, экраны, способ, цена", () => {
    const run = scrolledRun();
    const rows = protocolRows(run.result().events, playable(withScrollList()));
    const sc = rows.filter((r) => r.action.startsWith("Прокрутка"));
    expect(sc.map((r) => [r.action, r.via, r.cost])).toEqual([
      ["Прокрутка «dir-rows» вниз · 3,3 экрана", "колесо", "1,33"],
      ["Прокрутка «dir-rows» вверх · 0,6 экрана", "клавиатура", "0,64"],
    ]);
    expect(sc.every((r) => r.tag?.text === "прокрутка" && r.tag.tone === "neutral")).toBe(true);
    expect(screensWords(1)).toBe("1 экран");
    expect(screensWords(3)).toBe("3 экрана");
    expect(screensWords(5)).toBe("5 экранов");
    expect(screensWords(12)).toBe("12 экранов");
    expect(screensWords(1.04)).toBe("1 экран");
    expect(scrollSeriesNote(undefined)).toBe("Колесо, полоса и клавиши до паузы 0,5 с или до другого действия. Цена — 0,5 за серию и 0,25 за экран пройденного пути");
    expect(scrollSeriesNote({ scroll: 1 })).toContain("Цена — 1 за серию и 0,5 за экран");
  });

  it("кодек: s<элемент>=<конец>,<путь>,<способ> в версии 5; старой версии буква не по чину", () => {
    const run = scrolledRun();
    const encoded = encodeProtocol(run.result().events, run.result().durationMs);
    expect(encoded.startsWith("5;")).toBe(true);
    expect(encoded).toContain(`s${ROWS}=${(1440).toString(36)},${(1440).toString(36)},w`);
    const decoded = decodeProtocol(encoded)!;
    expect(decoded.events.filter((e) => e.type === "scroll")).toEqual([
      { t: 0, type: "scroll", scene: "", element: ROWS, to: 1440, length: 1440, via: "wheel" },
      { t: 700, type: "scroll", scene: "", element: ROWS, to: 1200, length: 240, via: "key" },
    ]);
    expect(decodeProtocol(encoded.replace(/^5;/, "4;"))).toBeNull();
    expect(decodeProtocol(`5;s${ROWS}=10,0,w@0`)).toBeNull();
    expect(decodeProtocol(`5;s${ROWS}=10,a,q@0`)).toBeNull();
  });

  it("переигрывание прогона с прокруткой согласовано, из LMS — тоже", () => {
    const run = scrolledRun();
    const result = run.result();
    const verdict = replayRun(withScrollList(), result, FROM_DIR);
    expect(verdict.consistent).toBe(true);
    expect(verdict.result.cost).toBeCloseTo(result.cost!);
    const lms = decodeProtocol(encodeProtocol(result.events, result.durationMs))!;
    const fromLms = replayRun(withScrollList(), { ...result, events: lms.events }, FROM_DIR);
    expect(fromLms.consistent).toBe(true);
    expect(fromLms.result.events.filter((e) => e.type === "scroll")).toEqual(scrolls(run).map((e) => ({ ...e, scene: DIR_SCENE })));
  });

  it("переигрывание отвергает серию, которой не могло быть", () => {
    const { run } = start();
    run.exit();
    const r = run.result();
    const forged = { ...r, events: [{ t: 0, type: "scroll", scene: DIR_SCENE, element: ROWS, from: 0, to: 99999, length: 99999, via: "wheel" }, ...r.events] };
    expect(replayRun(withScrollList(), forged, FROM_DIR).consistent).toBe(false);
  });

  it("промах переигрывания знает положение списка; карта промахов берёт видимые плитки с обрезкой", () => {
    const run = scrolledRun();
    const seen: Array<Record<string, number> | undefined> = [];
    replayRun(withScrollList(), run.result(), { ...FROM_DIR, onMiss: (m) => seen.push(m.scroll) });
    expect(seen).toEqual([{ [ROWS]: 1200 }]);
    const s = withScrollList();
    const el = dirScene(s).elements!.find((e) => e.id === ROWS)!;
    if (!isScrolling(el)) throw new Error("not scrolling");
    const tiles = seenTiles(el, panoramaOf(el, new Map(s.media.map((m) => [m.id, m])))!, 3600);
    expect(tiles.map((t) => [t.media.id, t.y, t.crop.top, t.crop.bottom])).toEqual([
      ["dir-rows_01", FRAME.y - 3600, 3600, 0],
      ["dir-rows_02", FRAME.y + 240, 0, 480 - 192],
    ]);
  });
});
