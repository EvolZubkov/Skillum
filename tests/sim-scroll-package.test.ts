/**
 * @module tests/sim-scroll-package
 * @description Scrolling in the SCORM package (step 10, PLAN_sim_scroll.md, task 5): the package plays a scenario
 * with the player of the `TBTemplate` bundle, built by the same esbuild step the package build runs. The bundle's
 * player draws the scrolling list and takes the wheel, and the bundle's codec writes the series with the letter of
 * version 5 that the LMS report brings back.
 */
import { afterEach, describe, expect, it } from "vitest";
import { sharedRuntimeBundle } from "./sim-host-parity/package-host";
import { DIR_SCENE, FRAME, ROWS, withScrollList } from "./helpers/sim-scroll";

interface BundlePlayer {
  run: { scrollPos(id: string): number; result(): { events: { type: string }[]; durationMs: number }; exit(): void };
  destroy(): void;
}
interface Bundle {
  mountPlayer(root: HTMLElement, options: Record<string, unknown>): BundlePlayer;
  encodeSimProtocol(events: unknown, durationMs: number): string;
}

let mounted: BundlePlayer | null = null;
let root: HTMLElement | null = null;

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  root?.remove();
});

/** The bundle as the package carries it: an IIFE that sets the `TBTemplate` global. */
function loadBundle(): Bundle {
  const w = window as unknown as { TBTemplate?: Bundle };
  if (!w.TBTemplate) new Function(`${sharedRuntimeBundle()}\n;window.TBTemplate = TBTemplate;`)();
  return w.TBTemplate!;
}

describe("прокрутка в SCORM-пакете", () => {
  it("плеер бандла рисует список и листает колесом; кодек бандла пишет серию буквой версии 5", () => {
    const tb = loadBundle();
    root = document.createElement("div");
    document.body.appendChild(root);
    mounted = tb.mountPlayer(root, { scenario: withScrollList(), mediaUrl: (f: string) => f, startScene: DIR_SCENE, resultDialog: false });
    expect(root.querySelectorAll(".tbsim__scroll .tbsim__tile")).toHaveLength(2);
    const canvas = root.querySelector<HTMLElement>(".tbsim__canvas")!;
    const scale = Number(/scale\(([^)]+)\)/.exec(canvas.style.transform)?.[1] ?? "1");
    canvas.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 300, clientX: (FRAME.x + 50) * scale, clientY: (FRAME.y + 50) * scale }));
    expect(mounted.run.scrollPos(ROWS)).toBe(300);
    mounted.run.exit();
    const r = mounted.run.result();
    expect(r.events.some((e) => e.type === "scroll")).toBe(true);
    const encoded = tb.encodeSimProtocol(r.events, r.durationMs);
    expect(encoded.startsWith("5;")).toBe(true);
    expect(encoded).toContain(`s${ROWS}=${(300).toString(36)},${(300).toString(36)},w`);
  }, 120_000);
});
