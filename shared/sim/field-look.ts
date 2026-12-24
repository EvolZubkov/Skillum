/**
 * @module shared/sim/field-look
 *
 * How a field place looks inside the frame (decision 48, decision Э4-8): the defaults of `look`, the style of a place
 * — the scenario's `look` under the place's own values — and the CSS of a text style and of a frame state. The player
 * and the editor's canvas both draw a field through these functions, so the author sees the field the participant
 * will see.
 *
 * Framework-free: the CSS comes as a plain record of style properties.
 */
import type { Color, FieldPlacement, FrameState, Look, TextStyle } from "./contract";

/** Defaults of the text of a field place (exchange-format.md, section 3.2). */
export const DEFAULT_TEXT = { color: "#16181D", align: "left", indent: 12 } satisfies TextStyle;

/** Defaults of the frame of a field, normal and focused. */
export const DEFAULT_FRAME: { normal: FrameState; focus: FrameState } = {
  normal: { borderColor: "#9CA3AF", borderWidth: 2, background: "#FFFFFF" },
  focus: { borderColor: "#2563EB", borderWidth: 2, background: "#FFFFFF" },
};

/** The colour of the text of an empty field when neither the look nor the place sets one (decision 144). */
export const DEFAULT_PLACEHOLDER_COLOR = "#9CA3AF";

/** Defaults of the selection of a list row and a menu item: the player's `--tbsim-sel-*`. */
export const DEFAULT_SELECTION = { background: "#2563EB", color: "#FFFFFF" } as const;

/** The focus ring of the player when the look sets none (`look.focusRing`). */
export const DEFAULT_RING = { color: "#2563EB", width: 2, offset: 2 } as const;

/** The player's canvas under the images of a scene (`.tbsim__canvas`): what shows where no image covers it. */
export const CANVAS_BACKGROUND = "#FFFFFF";

/**
 * The pairs «Перекраска» of a menu starts with: the first turns the light background of an item into the
 * selection colour, the next one the dark text into light.
 */
export const RECOLOR_PAIRS = {
  first: { from: "#FFFFFF", to: "#2F6FED" },
  next: { from: "#16181D", to: "#FFFFFF" },
} as const;

/** Defaults of the shadow of elements with `shadow` (decision 109). */
export const DEFAULT_SHADOW = { color: "#000000", opacity: 0.25, dx: 0, dy: 8, blur: 24 } as const;

/** Fonts every player falls back to after the scenario's own. */
const PLAYER_FONTS = ["\"Segoe UI\"", "Arial", "sans-serif"];

/**
 * The text style of a field place: the defaults, the scenario's `look.text`, the place's own `style`.
 *
 * @param look - The look of the scenario.
 * @param place - The place.
 * @returns The style.
 */
export function placeTextStyle(look: Look | undefined, place: Pick<FieldPlacement, "style">): TextStyle {
  return { ...DEFAULT_TEXT, ...look?.text, ...place.style };
}

/**
 * One state of the frame of a field place: the defaults, the scenario's `look.frame`, the place's own `frame`.
 *
 * @param look - The look of the scenario.
 * @param place - The place.
 * @param state - Normal or focused.
 * @returns The state.
 */
export function placeFrame(look: Look | undefined, place: Pick<FieldPlacement, "frame">, state: "normal" | "focus"): FrameState {
  return { ...DEFAULT_FRAME[state], ...look?.frame?.[state], ...place.frame?.[state] };
}

/**
 * The colour of the text an empty field shows.
 *
 * @param style - The text style of the place.
 * @returns The colour.
 */
export function placeholderColor(style: TextStyle): Color {
  return style.placeholderColor ?? DEFAULT_PLACEHOLDER_COLOR;
}

/**
 * Whether a place draws its frame and background: a text field always, the closed field of a list once `frame.cover`
 * turns it on (decision 144), so a list placed before it keeps its look.
 *
 * @param place - The place.
 * @param list - The place is the closed field of a list.
 * @returns `true` — draw them.
 */
export function placeCovers(place: Pick<FieldPlacement, "frame">, list: boolean): boolean {
  return !list || place.frame?.cover === true;
}

/**
 * The band at the right edge of a place the background leaves open (`frame.trailing`, decision 144): absent — 0 for a
 * text field, the height of the place for a list; never wider than the place.
 *
 * @param place - The place.
 * @param list - The place is the closed field of a list.
 * @returns Stage pixels.
 */
export function placeTrailing(place: Pick<FieldPlacement, "frame" | "w" | "h">, list: boolean): number {
  const t = place.frame?.trailing ?? (list ? place.h ?? 0 : 0);
  return Math.max(0, Math.min(t, place.w ?? t));
}

/**
 * A CSS font-family list: the scenario's font, its fallback, then the player's.
 *
 * @param style - The text style.
 * @returns The list.
 */
export function fontFamily(style: TextStyle): string {
  const quote = (f: string) => `"${f.replace(/"/g, "")}"`;
  const families = [style.font, style.fallbackFont].filter((f): f is string => !!f).map(quote);
  return [...families, ...PLAYER_FONTS].join(",");
}

/** CSS properties as a record of camel-case names. */
export type CssRecord = Record<string, string>;

/**
 * The CSS of a text style in a box of a height: font, size, weight, slant, colour, alignment and indent. The colour is
 * absent when the style has none, so the node keeps its own.
 *
 * @param style - The text style.
 * @param height - The height of the box, stage pixels: the size of a style without one is a third of it.
 * @param trailing - The band at the right edge the text keeps out of, stage pixels (decision 144).
 * @returns The properties.
 */
export function textCss(style: TextStyle, height: number, trailing = 0): CssRecord {
  const indent = `${style.indent ?? 0}px`;
  const css: CssRecord = {
    fontFamily: fontFamily(style),
    fontSize: `${style.size ?? Math.round(height * 0.34)}px`,
    fontWeight: style.bold ? "700" : "400",
    fontStyle: style.italic ? "italic" : "normal",
    textAlign: style.align ?? "left",
    justifyContent: style.align === "center" ? "center" : style.align === "right" ? "flex-end" : "flex-start",
    paddingLeft: indent,
    paddingRight: `${(style.indent ?? 0) + trailing}px`,
  };
  if (style.color) css.color = style.color;
  return css;
}

/**
 * The CSS of one frame state: border colour and width, background. With a band at the right edge the background stops
 * short of it, so the screenshot shows through there; the border still goes round the whole place.
 *
 * The background is painted inside the border only and never repeats: a transparent border then shows the border drawn
 * on the screenshot, and the gradient of the band cannot tile into the border area (it used to cover the screenshot's
 * border and leave a stroke over the band). Longhands, not the `background` shorthand, which would reset the clip.
 *
 * @param frame - The state.
 * @param band - The band the background leaves open and the width of the place, stage pixels (decision 144).
 * @returns The properties.
 */
export function frameCss(frame: FrameState, band?: { trailing: number; width: number }): CssRecord {
  const bg = frame.background ?? "transparent";
  const border = frame.borderWidth ?? 0;
  // The background fills the padding box, inside the border: the band is measured from its right edge. Pixel stops,
  // not `calc()`, so the value is the same in every engine that reads it.
  const stop = band && band.trailing > 0 ? Math.max(0, band.width - 2 * border - band.trailing) : null;
  const banded = stop !== null && bg !== "transparent";
  return {
    borderColor: frame.borderColor ?? "transparent",
    borderWidth: `${border}px`,
    backgroundColor: banded ? "transparent" : bg,
    backgroundImage: banded ? `linear-gradient(to right, ${bg} ${stop}px, transparent ${stop}px)` : "none",
    backgroundClip: "padding-box",
    backgroundOrigin: "padding-box",
    backgroundRepeat: "no-repeat",
  };
}

/**
 * A `#RRGGBB` colour with an opacity as `rgba()`; black for a missing or malformed colour.
 *
 * @param color - The colour.
 * @param opacity - 0–1.
 * @returns The CSS colour.
 */
export function rgba(color: Color | undefined, opacity: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color ?? "");
  const [r, g, b] = m ? [m[1], m[2], m[3]].map((x) => parseInt(x, 16)) : [0, 0, 0];
  return `rgba(${r},${g},${b},${opacity})`;
}

/**
 * The CSS filter of the shadow of an element with `shadow`, or an empty string. A scenario without `look.shadow` casts
 * `DEFAULT_SHADOW`: the player and the editor canvas draw one and the same default (owner, 2026-12-13).
 *
 * @param look - The look of the scenario.
 * @param casts - Whether the element casts the shadow.
 * @param scale - The scale of the view: offsets and blur grow with it; 1 in the player.
 * @returns The filter.
 */
export function shadowFilter(look: Look | undefined, casts: boolean | undefined, scale = 1): string {
  if (!casts) return "";
  const s = { ...DEFAULT_SHADOW, ...look?.shadow };
  return `drop-shadow(${s.dx * scale}px ${s.dy * scale}px ${s.blur * scale}px ${rgba(s.color, s.opacity)})`;
}
