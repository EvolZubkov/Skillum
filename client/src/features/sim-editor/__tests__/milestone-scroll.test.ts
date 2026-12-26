/**
 * @module features/sim-editor/__tests__/milestone-scroll
 * @description Card 18.14: a milestone on a row of a scrolling list on the second level of the map — where it lies, what
 * the optimum pays to scroll straight to it, and how many milestones a frame hides at its position.
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { hiddenMilestones, milestoneScroll, optimumScrollText } from "../map/milestone-scroll";
import { scrollersOf, scrollView, stageScene } from "../canvas/scroll-stage";
import { dirScene, DIR_SCENE, ROWS, withScrollList } from "../../../../../tests/helpers/sim-scroll";

const romashka = { zone: "dir-romashka" } as const;

describe("веха внутри прокрутки (карточка 18.14)", () => {
  it("прямая прокрутка с начала списка до строки: 4,3 экрана, 1,58", () => {
    const s = withScrollList();
    const m = milestoneScroll(s, dirScene(s), romashka)!;
    expect(m.el.id).toBe(ROWS);
    expect(m.scroll).toMatchObject({ from: 0, to: 1872 });
    expect(optimumScrollText(s, m)).toBe("Прямая прокрутка до строки: 0,5 за серию и 0,25 за экран — с начала списка 4,3 экрана, 1,58");
  });

  it("цены сценария и положение при первом показе", () => {
    const s = withScrollList((x: Scenario) => {
      x.settings = { ...x.settings, costs: { scroll: 1 } };
      dirScene(x).elements!.find((e) => e.id === ROWS)!.start = 864;
    });
    const m = milestoneScroll(s, dirScene(s), romashka)!;
    expect(optimumScrollText(s, m)).toBe("Прямая прокрутка до строки: 1 за серию и 0,5 за экран — от положения при первом показе 2,3 экрана, 2,17");
  });

  it("строка видна при первом показе — прокрутка не нужна; веха не в прокрутке — ничего", () => {
    const s = withScrollList((x: Scenario) => { dirScene(x).elements!.find((e) => e.id === ROWS)!.start = 2000; });
    const m = milestoneScroll(s, dirScene(s), romashka)!;
    expect(m.scroll.cost).toBe(0);
    expect(optimumScrollText(s, m)).toBe("Прокрутка не нужна: строка видна при первом показе списка");
    expect(milestoneScroll(s, dirScene(s), "enter")).toBeNull();
    expect(milestoneScroll(s, dirScene(s), { zone: "nope" })).toBeNull();
  });

  it("вехи за краем рамки: считаются, пока рамка их не показывает", () => {
    const s = withScrollList();
    const sc = dirScene(s);
    const count = (pos: number) => {
      const scrollers = scrollersOf(s, sc, scrollView({}, DIR_SCENE, scrollersOf(s, sc, {}).get(ROWS)!, pos));
      return hiddenMilestones(stageScene(sc, scrollers).zones ?? [], scrollers, [{ on: romashka }, { on: "enter" }]).get(ROWS);
    };
    expect(count(0)).toBe(1);
    expect(count(1872)).toBeUndefined();
  });
});
