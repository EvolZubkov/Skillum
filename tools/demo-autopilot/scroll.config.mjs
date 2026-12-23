/**
 * @module demo/scroll-config
 * @description What the scroll autopilot builds: a directory of counterparties in an accounting portal, with the row
 * the task asks for in the middle of a long list. The base archive (`screens/scroll/base.scenario.zip`, made by
 * `scroll-base.mjs`) brings the list and the card as scenes, «Выйти» and the goal. The autopilot stitches the list from
 * the series of frames (`screens/scroll/frames/`), puts a zone on the row inside the scrolling element, sends it to the
 * card, and plays the run: two clicks past the row, the hint, the wheel, the keys and the click on the row.
 * Frames are pixels of the scene, [x, y, width, height], read from `screens/scroll/layout.json`; a row stands where it
 * is with the list at its top, the far rows below the frame of the list.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "screens", "scroll");
/** The frames measured by `scroll-base.mjs` on the pages the screenshots were taken from. */
const L = JSON.parse(readFileSync(path.join(dir, "layout.json"), "utf8"));
const rowOf = (title) => L.list.rows.find((r) => r.title === title);

/** The row the task asks for. */
const target = rowOf("ООО «Северный ветер»");

export default {
  /** The topic the question goes to. */
  topic: "Demo day: симуляторы",
  /** The task text of the question. */
  prompt: "Откройте карточку контрагента ООО «Северный ветер» в справочнике контрагентов",
  /** The base archive: scenes, screenshots, «Выйти» and the goal. */
  archive: path.join(dir, "base.scenario.zip"),
  /** The series the panorama is stitched from, in the order of their names. */
  frames: readdirSync(path.join(dir, "frames")).filter((f) => f.endsWith(".png")).sort().map((f) => path.join(dir, "frames", f)),
  /** The scenes of the base, by title. */
  scenes: { list: "Справочник контрагентов", card: "Карточка контрагента" },
  /** The scrolled area of the list on the screen: where the stitched element stands. */
  area: L.list.ids.rows,
  /** The row of the task: its title and its frame with the list at its top. */
  target: { title: target.title, frame: target.frame },
  /** Rows seen at once, which the run clicks past the target: no zones, two misses, and the hint comes. */
  misses: [rowOf("ООО «Аквилон»").frame, rowOf("ООО «Арктика»").frame],
  /** The words of the hint about a row hidden below (`shared/sim/hints.ts`, `scrollWords`). */
  hintWords: "Строка ниже — прокрутите список",
};
