/**
 * @module tests/helpers/sim-scroll
 * @description A scrolling list for the sim tests (step 10, PLAN_sim_scroll.md): the directory of the full example
 * (scene «Карточка · справочник») gets a scrolling element `dir-rows` — a frame 883 × 432 over the list and a
 * panorama of 60 rows 883 × 4320 in two tiles, 883 × 3840 and 883 × 480 — with two zones inside, «ООО «Ромашка»»
 * on row 32 (y 2232) and «ООО «Ромашка-Трейд»» under it. The example's still rows go — the zones «Выбрать двойным
 * кликом» and `dir-row-0…4` on the dialog's five rows: over a scrolling list they would stand still while the rows
 * move (card 18.11). Their hidden highlights `row-sel-0…4` stay, never shown, and the milestone of the correspondent moves from
 * «Выбрать» on the highlighted row to the zone «ООО «Ромашка»» in the scroll. The editor wireframes draw the same list
 * (section 18 of editor-screens.md).
 */
import type { Scenario, Scene } from "@shared/sim/contract";
import { exampleFull } from "./sim-example";

/** The id of the scrolling element. */
export const ROWS = "dir-rows";
/** The scene the list is on. */
export const DIR_SCENE = "form-dir";
/** The height of one row of the list. */
export const ROW_H = 72;
/** The frame of the list on the scene. */
export const FRAME = { x: 518, y: 444, w: 883, h: 432 } as const;

/**
 * The scene of the list in a scenario.
 *
 * @param s - A scenario made by `withScrollList`.
 * @returns The scene «Карточка · справочник».
 */
export function dirScene(s: Scenario): Scene {
  return s.variants[0].scenes.find((sc) => sc.id === DIR_SCENE)!;
}

/**
 * The full example with the scrolling directory list.
 *
 * @param mutate - Changes a test makes on top of it.
 * @returns A fresh scenario.
 */
export function withScrollList(mutate?: (s: Scenario) => void): Scenario {
  const s = exampleFull();
  s.media.push(
    { id: "dir-rows_01", title: "Строки справочника · 1", file: "media/dir-rows_01.png", w: 883, h: 3840 },
    { id: "dir-rows_02", title: "Строки справочника · 2", file: "media/dir-rows_02.png", w: 883, h: 480 },
  );
  const sc = dirScene(s);
  const at = (sc.elements ?? []).findIndex((e) => e.id === "dialog") + 1;
  sc.elements!.splice(at, 0, { id: ROWS, scroll: "y", tiles: ["dir-rows_01", "dir-rows_02"], ...FRAME });
  sc.zones = sc.zones!.filter((z) => z.id !== "dir-pick" && !z.id.startsWith("dir-row-"));
  sc.zones.push(
    { id: "dir-romashka", title: "ООО «Ромашка»", in: ROWS, x: 0, y: 31 * ROW_H, w: 883, h: ROW_H, branches: [{ effects: [{ set: "corr", value: "ООО «Ромашка»" }, { goto: "form" }] }] },
    { id: "dir-trade", title: "ООО «Ромашка-Трейд»", in: ROWS, x: 0, y: 32 * ROW_H, w: 883, h: ROW_H, branches: [{ effects: [{ fail: { message: "Выбран не тот корреспондент" } }] }] },
  );
  for (const route of s.variants[0].routes ?? []) {
    for (const m of route.milestones) {
      if (m.scene === DIR_SCENE && "zone" in m.on && m.on.zone === "dir-choose") {
        m.on = { zone: "dir-romashka" };
        delete m.when;
      }
    }
  }
  mutate?.(s);
  return s;
}
