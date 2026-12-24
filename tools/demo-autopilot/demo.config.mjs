/**
 * @module demo/demo-config
 * @description What the autopilot builds: the question, the screenshots and, per scene, the zone and its reactions.
 * Zone frames are in pixels of the screenshot as it lies on disk ([x, y, width, height]); open the PNG in any viewer
 * that shows the pointer position. `screens-src/` holds the HTML the screenshots were taken from.
 * The screenshots must have the size of the scenario's device (the editor's default is «Монитор WUXGA», 1920 × 1200).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export default {
  /** The topic the question goes to: the bank of the test's scenarios. */
  topic: "Demo day: симуляторы",
  /** The task text of the question. */
  prompt: "Зарегистрируйте входящее письмо",
  /** The screenshots, in the order of the scenes. Their file names (without .png) become scene titles. */
  screenshots: ["01-главная.png", "02-входящие.png", "03-карточка.png", "04-готово.png"].map((f) => path.join(here, "screens", f)),
  /** The size of a scene, the device's screen. */
  sceneSize: [1920, 1200],
  /** One zone per scene, in the order of the scenes; the last scene has none. */
  scenes: [
    {
      scene: "01-главная",
      zone: { name: "Входящие", frame: [12, 177, 336, 60] },
      reactions: [{ kind: "goto", scene: "02-входящие" }],
    },
    {
      scene: "02-входящие",
      zone: { name: "Создать", frame: [404, 194, 167, 68] },
      reactions: [{ kind: "goto", scene: "03-карточка" }],
    },
    {
      scene: "03-карточка",
      zone: { name: "Зарегистрировать", frame: [404, 785, 247, 68] },
      // The operation goes first: reactions run in order, and entering the final scene ends the run at once — an
      // operation after «Перейти на сцену» would never be marked.
      reactions: [
        { kind: "operation", title: "Письмо зарегистрировано" },
        { kind: "goto", scene: "04-готово" },
      ],
    },
  ],
  /** The scene the run ends on: «Сделать финальной» puts «Завершить прогон» on entering it. A scene the participant
   * reaches but cannot leave is an error of the scenario («тупик»), so the finish stands on the last scene, not on the
   * zone that leads to it. */
  finalScene: "04-готово",
  /** Where the test run clicks past the zones, on the scene of this index (0 — the first), screenshot pixels. */
  miss: { sceneIndex: 1, point: [900, 600] },
};
