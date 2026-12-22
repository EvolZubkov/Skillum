/**
 * @module client/features/sim-editor/canvas/console-place-view
 *
 * A console place on the canvas of a scene (stage К2, PLAN_sim_console_k2.md, task 9; card 17.15): the console window
 * as the player shows it when the run comes to the scene — its look, the banner and the prompt of the start mode with
 * the caret — and, while the place is selected, its frame with the tag «Консоль: <title>» and the markers.
 *
 * The window is drawn in scene pixels in a layer scaled with the view, so the font and the padding keep the
 * proportions of the player; the frame and the markers are drawn at the size of the view, as for any object.
 */
import type { ReactNode } from "react";
import { Tag } from "@skillum/ui-kit";
import type { Box, ConsolePlacement, Scenario } from "@shared/sim/contract";
import { consoleLook } from "@shared/sim/console-view";
import { fillTemplate, parseMarkup } from "@shared/sim/console/markup";
import { valueText } from "@shared/sim/engine";

/** The fallback fonts after the console's own, as the player has them. */
const FALLBACK_FONTS = '"Consolas", "Courier New", monospace';

/** What the canvas shows in a console window before the run: the banner and the prompt line. */
export interface ConsoleIdle {
  /** The banner lines, markup kept. */
  banner: string[];
  /** The prompt of the start mode with the initial values of the fields, `null` when the place takes no input. */
  prompt: string | null;
}

/**
 * The screen of a console before the run: the banner, then the prompt of the start mode filled with the initial values
 * of the fields (a place that takes no input shows only the output, as in the player).
 *
 * @param s - The document.
 * @param place - The place.
 * @returns The lines, or `null` when the console is not in the scenario.
 */
export function consoleIdle(s: Scenario, place: ConsolePlacement): ConsoleIdle | null {
  const def = s.consoles?.find((c) => c.id === place.console);
  if (!def) return null;
  const start = def.modes.find((m) => m.start) ?? def.modes[0];
  const value = (id: string) => valueText(s.fields?.find((f) => f.id === id)?.initial);
  const banner = def.banner ? def.banner.split("\n").map((l) => fillTemplate(l, value)) : [];
  const template = start?.prompt ?? def.prompt ?? "";
  return { banner, prompt: place.editable === false ? null : fillTemplate(template, value) };
}

/**
 * The console windows of a scene, in scene pixels (the layer is scaled with the view).
 *
 * @param p - The document, the places, which are shown.
 * @returns The windows.
 */
export function ConsoleWindows(p: { s: Scenario; places: readonly ConsolePlacement[]; isShown: (place: ConsolePlacement) => boolean; isHidden: (place: ConsolePlacement) => boolean }) {
  return (
    <>
      {p.places.filter(p.isShown).map((place) => {
        const def = p.s.consoles?.find((c) => c.id === place.console);
        const idle = consoleIdle(p.s, place);
        if (!def || !idle) return null;
        const look = consoleLook(def, p.s.look ?? {});
        const style = {
          left: place.x, top: place.y, width: place.w, height: place.h,
          "--con-bg": look.background, "--con-color": look.color, "--con-ok": look.ok, "--con-warn": look.warn, "--con-err": look.err,
          "--con-accent": look.accent, "--con-caret": look.caret, "--con-font": `"${look.font.replace(/"/g, "")}", ${FALLBACK_FONTS}`,
          "--con-size": `${look.size}px`,
        } as React.CSSProperties;
        return (
          <div key={place.console} className={`tb-simed-console${p.isHidden(place) ? " is-hidden-el" : ""}`} style={style} role="img" aria-label={def.title ?? def.id}>
            {idle.banner.map((l, i) => (
              <div key={i} className="tb-simed-console__line">
                {parseMarkup(l).map((seg, j) => (seg.styles.length
                  ? <span key={j} className={seg.styles.map((x) => `tb-simed-console__${x}`).join(" ")}>{seg.text}</span>
                  : <span key={j}>{seg.text}</span>))}
              </div>
            ))}
            {idle.prompt !== null && (
              <div className="tb-simed-console__line">
                <span className="tb-simed-console__prompt">{idle.prompt}</span>{idle.prompt && !/\s$/.test(idle.prompt) ? " " : ""}
                <span className="tb-simed-console__caret" />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * The frame of a selected console place: an outline; on the one selected object also the tag «Консоль: <title>» and the
 * markers.
 *
 * @param p - The title, the frame, whether it is the one selected object, how a box is placed and its markers.
 * @returns The frame.
 */
export function ConsoleFrame(p: { title: string; frame: Box; single: boolean; boxStyle: (b: Box) => React.CSSProperties; handles: (b: Box) => ReactNode }) {
  return (
    <span className="tb-simed-console__frame" style={p.boxStyle(p.frame)}>
      {p.single && (
        <>
          <span className="tb-simed-zone__tag"><Tag tone="accent" size="s">{`Консоль: ${p.title}`}</Tag></span>
          {p.handles(p.frame)}
        </>
      )}
    </span>
  );
}
