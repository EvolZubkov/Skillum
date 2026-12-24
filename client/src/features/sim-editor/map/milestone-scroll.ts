/**
 * @module features/sim-editor/map/milestone-scroll
 * @description A milestone inside a scrolling element on the second level of the map (step 10, card 18.14): where it
 * lies — the zone inside the scroll of a list — and what the optimum pays to scroll straight to it, in the words of the
 * milestone's panel; and how many milestones the frames of a scene hide, for the caption under the level. Pure.
 */
import type { EventRef, MediaItem, Milestone, Scenario, Scene, Zone } from "@shared/sim/contract";
import { kindCost } from "@shared/sim/costs";
import { costText, screensWords } from "@shared/sim/protocol-rows";
import { directScroll, isScrolling, panoramaOf, type DirectScroll, type ScrollingElement } from "@shared/sim/scroll";
import { seenInFrame, type Scroller } from "../canvas/scroll-stage";

/** A milestone on a zone inside a scrolling element: the element and the direct scroll to the zone. */
export interface MilestoneScroll {
  el: ScrollingElement;
  scroll: DirectScroll;
}

/**
 * The scroll of a milestone: its zone lies inside a scrolling element whose panorama is whole.
 *
 * @param s - The scenario.
 * @param scene - The scene of the milestone.
 * @param on - What the milestone counts.
 * @returns The element and the direct scroll, or `null` for any other milestone.
 */
export function milestoneScroll(s: Scenario, scene: Scene | undefined, on: Milestone["on"]): MilestoneScroll | null {
  if (!scene || on === "enter" || !("zone" in on)) return null;
  const z = scene.zones?.find((x) => x.id === on.zone);
  const el = z?.in !== undefined ? scene.elements?.find((x) => x.id === z.in) : undefined;
  if (!z || !el || !isScrolling(el)) return null;
  const pano = panoramaOf(el, new Map<string, MediaItem>(s.media.map((m) => [m.id, m])));
  return pano ? { el, scroll: directScroll(el, pano, z, s.settings?.costs) } : null;
}

/**
 * «Цена в оптимуме» of a milestone inside a scroll: the direct scroll from the position of the first show, with the
 * costs of the scenario — «Прямая прокрутка до строки: 0,5 за серию и 0,25 за экран — с начала списка 4,3 экрана, 1,58».
 *
 * @param s - The scenario.
 * @param m - The scroll of the milestone.
 * @returns The text.
 */
export function optimumScrollText(s: Scenario, m: MilestoneScroll): string {
  const { scroll } = m;
  if (scroll.cost === 0) return "Прокрутка не нужна: строка видна при первом показе списка";
  const k = kindCost("scroll", s.settings?.costs);
  const from = scroll.from === 0 ? "с начала списка" : "от положения при первом показе";
  return `Прямая прокрутка до строки: ${costText(k)} за серию и ${costText(k / 2)} за экран — ${from} ${screensWords(scroll.screens)}, ${costText(scroll.cost)}`;
}

/**
 * How many milestones of the routes drawn each frame of a scene hides now: a milestone on a zone inside the frame that
 * the frame does not show at its position. A milestone is counted once per zone, whatever routes it belongs to.
 *
 * @param staged - The zones of the scene staged to scene pixels at the positions of the view.
 * @param scrollers - The frames at those positions.
 * @param milestones - The milestones of the routes drawn on this scene.
 * @returns The number by element id; a frame that hides none is absent.
 */
export function hiddenMilestones(
  staged: readonly Zone[], scrollers: ReadonlyMap<string, Scroller>, milestones: readonly { on: Milestone["on"] | EventRef }[],
): Map<string, number> {
  const zones = new Set(milestones.flatMap((m) => (m.on !== "enter" && "zone" in m.on ? [m.on.zone] : [])));
  const out = new Map<string, number>();
  for (const z of staged) {
    const host = z.in !== undefined ? scrollers.get(z.in) : undefined;
    if (!host || !zones.has(z.id) || seenInFrame(z, host)) continue;
    out.set(host.el.id, (out.get(host.el.id) ?? 0) + 1);
  }
  return out;
}
