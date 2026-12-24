/**
 * @module tests/sim-scroll-player
 * @description Scrolling in the DOM player (step 10, PLAN_sim_scroll.md, task 4; editor-screens.md, cards 18.12 -
 * 18.14) in jsdom: a frame clipping its panorama with the tiles loaded as they come near, the player's own bar, the
 * wheel, the keys on the list under the pointer, a click on the track, a click on a row once it is seen, and the zone
 * outlines clipped by the frame.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";
import type { Scenario } from "@shared/sim/contract";
import { dirScene, DIR_SCENE, FRAME, ROW_H, ROWS, withScrollList } from "./helpers/sim-scroll";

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

function mount(s: Scenario = withScrollList()): MountedPlayer {
  mounted = mountPlayer(root, { scenario: s, mediaUrl: (f) => `/m/${f}`, startScene: DIR_SCENE });
  return mounted;
}

const $ = <T extends Element = HTMLElement>(sel: string) => root.querySelector<T>(sel);
const $$ = (sel: string) => [...root.querySelectorAll<HTMLElement>(sel)];
const scaleOf = () => Number(/scale\(([^)]+)\)/.exec($(".tbsim__canvas")!.style.transform)?.[1] ?? "1");
/** Client coordinates of a stage point. */
const client = (x: number, y: number) => ({ clientX: x * scaleOf(), clientY: y * scaleOf() });
const inFrame = () => client(FRAME.x + 100, FRAME.y + 100);
const scrolls = (p: MountedPlayer) => p.run!.result().events.filter((e) => e.type === "scroll");

function wheel(deltaY: number, at = inFrame(), extra: WheelEventInit = {}): void {
  $(".tbsim__canvas")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY, ...at, ...extra }));
}

describe("прокрутка в плеере", () => {
  it("рамка режет панораму; плитка грузится, когда подходит к рамке; полоса плеера", () => {
    mount();
    const frame = $(".tbsim__scroll")!;
    expect([frame.style.left, frame.style.top, frame.style.width, frame.style.height]).toEqual(["518px", "444px", "883px", "432px"]);
    const tiles = $$(".tbsim__tile");
    expect(tiles).toHaveLength(2);
    expect((tiles[0] as HTMLImageElement).getAttribute("src")).toBe("/m/media/dir-rows_01.png");
    expect((tiles[1] as HTMLImageElement).getAttribute("src")).toBeNull();
    expect($(".tbsim__thumb")!.style.height).toBe("10%");
    $(".tbsim__canvas")!.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, ...inFrame() }));
    document.dispatchEvent(new KeyboardEvent("keydown", { code: "End", key: "End", bubbles: true, cancelable: true }));
    expect((tiles[1] as HTMLImageElement).getAttribute("src")).toBe("/m/media/dir-rows_02.png");
  });

  it("колесо над рамкой листает список, серия закрывается паузой", () => {
    const p = mount();
    wheel(120);
    wheel(120);
    expect($(".tbsim__strip")!.style.transform).toBe("translateY(-240px)");
    expect(scrolls(p)).toHaveLength(0);
    vi.advanceTimersByTime(600);
    expect(scrolls(p)).toMatchObject([{ element: ROWS, from: 0, to: 240, length: 240, via: "wheel" }]);
  });

  it("колесо мимо рамки и Shift+колесо над вертикальным списком ничего не листают", () => {
    const p = mount();
    wheel(120, client(10, 10));
    wheel(120, inFrame(), { shiftKey: true });
    expect(p.run!.scrollPos(ROWS)).toBe(0);
  });

  it("клавиши — на списке под указателем: ↓ на 40 px, PgDn на экран, End к краю, Home в начало", () => {
    const p = mount();
    $(".tbsim__canvas")!.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, ...inFrame() }));
    const key = (code: string) => document.dispatchEvent(new KeyboardEvent("keydown", { code, key: code, bubbles: true, cancelable: true }));
    key("ArrowDown");
    expect(p.run!.scrollPos(ROWS)).toBe(40);
    key("PageDown");
    expect(p.run!.scrollPos(ROWS)).toBe(472);
    key("End");
    expect(p.run!.scrollPos(ROWS)).toBe(4320 - FRAME.h);
    key("Home");
    expect(p.run!.scrollPos(ROWS)).toBe(0);
    vi.advanceTimersByTime(600);
    expect(scrolls(p)).toMatchObject([{ via: "key", from: 0, to: 0 }]);
  });

  it("клик по дорожке листает на экран способом «полоса» и не идёт в сцену кликом", () => {
    const p = mount();
    const sbar = $(".tbsim__sbar")!;
    sbar.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    sbar.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(p.run!.scrollPos(ROWS)).toBe(FRAME.h);
    vi.advanceTimersByTime(600);
    expect(scrolls(p)).toMatchObject([{ via: "bar", to: FRAME.h }]);
    expect(p.run!.result().events.some((e) => e.type === "miss")).toBe(false);
  });

  it("строка, докрученная в рамку, кликается; контуры зон режет рамка", () => {
    // The rows of the static directory lie under the frame and come first: without them the click reaches the list.
    const p = mount(withScrollList((s) => { dirScene(s).zones = dirScene(s).zones!.filter((z) => !z.id.startsWith("dir-row-")); }));
    p.run!.scroll(ROWS, 29 * ROW_H, "wheel");
    p.setShowZones(true);
    const boxes = $$(".tbsim__clip .tbsim__zonebox");
    expect(boxes.length).toBeGreaterThan(0);
    // Row 32 stands third in the frame: the outline inside the clip box starts two rows down.
    expect(boxes.some((b) => b.style.top === `${2 * ROW_H}px`)).toBe(true);
    const y = FRAME.y + 2 * ROW_H + ROW_H / 2;
    $(".tbsim__canvas")!.dispatchEvent(new MouseEvent("click", { bubbles: true, ...client(FRAME.x + 100, y) }));
    expect(p.run!.result().events.some((e) => e.type === "action" && e.id === "dir-romashka")).toBe(true);
  });
});
