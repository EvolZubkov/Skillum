/**
 * @module shared/sim/player
 *
 * The DOM player of a scenario of contract version 3: draws the run of `shared/sim/engine` and
 * feeds it what the participant does. Framework-free, so the same file serves the dev player page,
 * the web host and the SCORM package.
 *
 * Layout: a bar on top (task, optional counters, the task timer, «Выйти досрочно») and the
 * stage under it, scaled to fit the remaining area. The bar never overlaps the stage — nothing
 * on the screenshot can be hidden by the player's own controls.
 *
 * What it draws (exchange-format.md, sections 3.2, 3.3, 5.1–5.3):
 * - elements in layer order; moving between scenes keeps the DOM nodes of elements that stay
 *   (`shared/sim/diff`), the rest change at once; an element with `shadow` casts `look.shadow`;
 * - field places by the field's kind: a text field is an input (typed or pasted; a `mask` filters
 *   what is typed or pasted and shows its template with underscores while empty) or a label; a
 *   check box draws its mark and takes a press on its `hit`; a choice of view `options` draws the
 *   mark of the chosen option and takes a press on an option's `hit`; a choice of view `list`
 *   shows the chosen label and opens the list image with its rows;
 * - the look inside the frame — text, frame, caret, list selection — from `look`, overridden by
 *   the place's `style` and `frame`; embedded fonts as `@font-face` from `fonts`;
 * - the hint: every object it outlines, in the object's own shape, and its text;
 * - the counters the scenario lets the participant see (decision 121): «Действий», «Ошибок»
 *   (refusals and wrong values), «Лишних шагов» (steps without progress; only with routes).
 *
 * Keyboard and menus (stage Э6, PLAN_sim_e6_model.md, task 10): keys go to the run with the character
 * they type, so access keys match on any layout; Tab and Shift+Tab never leave the stage — the run
 * moves focus, the player follows it into a text input or out of it; Enter and Tab in an input commit
 * it first. Alt pressed and released alone highlights the menu bar; Alt with a key opens an item. The
 * focused zone shows its own image in focus (`focusMedia`) or the player's ring (`look.focusRing`); a
 * check box or a choice in focus gets the ring too, a text input its focus frame. Open menu levels are
 * their pictures over the scene; the highlighted item is recoloured (`menu.look.recolor`,
 * `shared/sim/recolor` on a `canvas`) or, without recolouring, filled with the selection colours and
 * its title. A pointer resting on an item with a submenu opens it. The hint has a × that closes it.
 *
 * Device and scale (decisions Э6-9 — Э6-11): without a device id the player chooses the device for the
 * container once (`shared/sim/devices`) and keeps it for the run. The scene is scaled within the
 * device's limits: above the upper one it stops growing, below the lower one it stays there and the
 * player area scrolls.
 *
 * Time: delayed reactions fire while the participant waits — the player arms a timer for the
 * run's `nextDue()` and calls `tick()`. Hover zones fire after `hoverMs`; a drag zone fires when
 * released over its `drop` zone.
 *
 * A scenario the player cannot read (an old format kept in a question) does not throw: the player
 * says why and offers to go back, so a test page or a SCORM package keeps working.
 *
 * Fullscreen is the host's business: the host requests it on the element it mounts the player
 * into (it needs the participant's click), the player only fills its container.
 *
 * The container may sit inside a shadow root: the web host mounts the player there together with
 * the design template's stylesheet, so a template skin (`.tbsim …` rules) reaches the player the
 * same way it does in the package document. The player's own stylesheet, focus checks and key
 * targets therefore go through the container's root node, never straight through `document`.
 */
import { createRun, type MenuView, type Reaction, type SimRun } from "./engine";
import { chooseDevice, deviceFit } from "./devices";
import { recolorPixels } from "./recolor";
import { diffScenes, elementBox, fieldStacking } from "./diff";
import { boundsOf, contains, radiusOf, svgPoints, type ZoneShape } from "./geometry";
import { placeBox } from "./hints";
import { applyMask, maskTemplate } from "./mask";
import { DEFAULT_RING, DEFAULT_TEXT, frameCss, placeCovers, placeFrame, placeholderColor, placeTextStyle, placeTrailing, shadowFilter, textCss } from "./field-look";
import type {
  Box,
  Device,
  SceneElement,
  MenuDef,
  MenuItemPlace,
  FieldDef,
  FieldPlacement,
  FrameState,
  Look,
  MediaItem,
  Outcome,
  Rect4,
  Scene,
  SimEvent,
  SimResult,
  TextStyle,
  Zone,
} from "./contract";
import { asScenario, unplayableReason, type ScenarioInput } from "./upgrade";
import { isPlayable, playable, type PlayableScenario } from "./variant";
import { CONSOLE_CSS, mountConsole, type ConsoleWindow } from "./console-view";

/** Options of a mounted player. */
export interface PlayerOptions {
  /** The scenario, or a device view. */
  scenario: ScenarioInput | PlayableScenario;
  /**
   * The device to play: a device id of the scenario (`variants[].id`); a device TYPE or nothing —
   * chosen for the container (`shared/sim/devices`).
   */
  device?: Device | string;
  /** URL of a media or font file given its path (`media/x.png`, a media-library address). */
  mediaUrl: (file: string) => string;
  /** Called once when the run ends, before the result dialog shows. */
  onFinish?: (result: SimResult) => void;
  /**
   * The author's test run: the scene to start on instead of the scenario's start
   * (`RunOptions.startScene`).
   */
  startScene?: string;
  /**
   * Called with the whole protocol so far after every change of the run, and once at the start —
   * the author's test run shows it beside the player. The same events, in the same order, as the
   * result's `events`.
   */
  onProtocol?: (events: readonly SimEvent[]) => void;
  /** Outline the active zones and field places of the scene over it (the author's «Показать зоны»). */
  showZones?: boolean;
  /**
   * Show the result dialog when the run ends. Default `true`; the author's test run shows the
   * result beside the player and turns it off.
   */
  resultDialog?: boolean;
  /** Called when the participant closes the result dialog; `null` — the scenario could not be played. */
  onClose?: (result: SimResult | null) => void;
  /** Show time, errors and hints in the result dialog (the test's result policy decides). */
  showDetails?: boolean;
  /** Caption above the task text, e.g. «Задание · вопрос 4 из 12». */
  caption?: string;
  /**
   * Label of the button that closes the result dialog. Defaults to «Вернуться к вопросу» — the
   * scenario as a question; a «Сценарий» test, where the test's results come next, says so.
   */
  closeLabel?: string;
}

/** A mounted player. */
export interface MountedPlayer {
  /** The run; `null` when the scenario could not be read. */
  run: SimRun | null;
  /** Turn the outlines of zones and field places on or off without restarting the run. */
  setShowZones(on: boolean): void;
  destroy(): void;
}

/** Default delay of a hover zone, ms. */
const DEFAULT_HOVER_MS = 500;

/** Padding of the player area around the stage, CSS pixels (as `.tbsim__wrap`), on both sides. */
const WRAP_PADDING = 48;

/** Height the bar takes before it is laid out: the device is chosen before the player is built. */
const BAR_ESTIMATE = 72;

/** The player's focus ring when the scenario sets none. */

const CSS = `
.tbsim{position:absolute;inset:0;display:flex;flex-direction:column;background:var(--tbsim-bg,#eef0f3);color:var(--tbsim-fg,#16181d);font:14px/1.4 var(--tbsim-font,-apple-system,"Segoe UI",Roboto,Arial,sans-serif);user-select:none}
.tbsim__bar{flex:none;display:flex;align-items:center;gap:16px;padding:12px 24px;background:var(--tbsim-bar,#fff);border-bottom:1px solid #dfe3e8}
.tbsim__task{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.tbsim__cap{font-size:12px;color:#5b6270}
.tbsim__counters{display:flex;gap:16px;color:#5b6270;white-space:nowrap}
.tbsim__counters b{color:#16181d;font-variant-numeric:tabular-nums}
.tbsim__timer{display:flex;flex-direction:column;align-items:flex-end;font-size:12px;color:#5b6270}
.tbsim__timer b{font-size:22px;line-height:1;color:var(--tbsim-accent,#6b2bd9);font-variant-numeric:tabular-nums}
.tbsim__timer.is-warning b{color:#b3261e}
.tbsim__btn{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid #c9ced6;background:#fff;color:#16181d;cursor:pointer;white-space:nowrap}
.tbsim__btn--primary{background:var(--tbsim-accent,#6b2bd9);border-color:var(--tbsim-accent,#6b2bd9);color:#fff}
.tbsim__btn--danger{background:#b3261e;border-color:#b3261e;color:#fff}
.tbsim__wrap{flex:1;min-height:0;display:flex;padding:24px;overflow:hidden}
.tbsim__wrap.is-scroll{overflow:auto}
.tbsim__frame{position:relative;flex:none;margin:auto;box-shadow:0 2px 12px rgba(0,0,0,.12)}
.tbsim__canvas{position:absolute;left:0;top:0;transform-origin:0 0;overflow:hidden;background:#fff}
.tbsim__el{position:absolute;display:block;pointer-events:none;-webkit-user-drag:none}
.tbsim__val{position:absolute;box-sizing:border-box;display:flex;align-items:center;padding:0;pointer-events:none;white-space:nowrap;overflow:hidden}
.tbsim__input{position:absolute;box-sizing:border-box;margin:0;padding:0;border-style:solid;border-radius:4px;outline:none;user-select:text}
.tbsim__input.is-wrong{border-color:#b3261e!important;box-shadow:0 0 0 6px rgba(179,38,30,.2)}
.tbsim__input::placeholder{color:var(--tbsim-ph,#9CA3AF);opacity:1}
.tbsim__pick{position:absolute;box-sizing:border-box;display:flex;align-items:center;cursor:pointer;white-space:nowrap;overflow:hidden}
.tbsim__pick.is-framed,.tbsim__val.is-framed{border-style:solid;border-radius:4px}
.tbsim__pick.is-wrong{box-shadow:0 0 0 6px rgba(179,38,30,.2)}
.tbsim__mark{position:absolute;display:block;pointer-events:none}
.tbsim__mark svg{display:block;width:100%;height:100%}
.tbsim__hit{position:absolute;cursor:pointer}
.tbsim__list{position:absolute;z-index:4}
.tbsim__list img{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}
.tbsim__row{position:absolute;box-sizing:border-box;display:flex;align-items:center;cursor:pointer;white-space:nowrap;overflow:hidden}
.tbsim__row:hover,.tbsim__row.is-chosen{background:var(--tbsim-sel-bg,#2563eb);color:var(--tbsim-sel-fg,#fff)}
.tbsim__row span{visibility:hidden}
.tbsim__row:hover span,.tbsim__row.is-chosen span{visibility:visible}
.tbsim__miss{position:absolute;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;border:4px solid #b3261e;background:rgba(179,38,30,.18);pointer-events:none;animation:tbsim-miss .6s ease-out forwards}
@keyframes tbsim-miss{from{opacity:1;transform:scale(.6)}to{opacity:0;transform:scale(1.4)}}
.tbsim__hintbox{position:absolute;box-sizing:border-box;border:4px solid #d99a00;border-radius:8px;background:rgba(217,154,0,.18);box-shadow:0 0 0 8px rgba(217,154,0,.25);pointer-events:none}
.tbsim__hint{position:absolute;max-width:520px;padding:16px 20px;border-radius:12px;background:#fff;box-shadow:0 8px 28px rgba(0,0,0,.2);pointer-events:none}
.tbsim__hint b{display:block;margin-bottom:6px;padding-right:40px}
.tbsim__hintx{position:absolute;top:8px;right:8px;width:40px;height:40px;padding:8px;border:0;border-radius:8px;background:none;color:#5b6270;cursor:pointer;pointer-events:auto}
.tbsim__hintx:hover{background:#eef0f3}
.tbsim__hintx svg{display:block;width:100%;height:100%}
.tbsim__focus{position:absolute;box-sizing:border-box;pointer-events:none;outline-style:solid}
.tbsim__focus.is-poly{outline:0}
.tbsim__focus polygon{fill:none}
.tbsim__focusimg{position:absolute;display:block;pointer-events:none}
.tbsim__menu{position:absolute;display:block;pointer-events:none}
.tbsim__menusel{position:absolute;box-sizing:border-box;display:flex;align-items:center;padding:0 12px;pointer-events:none;white-space:nowrap;overflow:hidden;background:var(--tbsim-sel-bg,#2563eb);color:var(--tbsim-sel-fg,#fff)}
.tbsim__sel{position:absolute;background:rgba(40,110,255,.28);pointer-events:none}
.tbsim__shape{position:absolute;inset:0;overflow:visible}
.tbsim__hintbox.is-poly,.tbsim__sel.is-poly{border:0;border-radius:0;background:none;box-shadow:none}
.tbsim__hintbox polygon{fill:rgba(217,154,0,.18);stroke:#d99a00;stroke-width:4;stroke-linejoin:round;filter:drop-shadow(0 0 6px rgba(217,154,0,.55))}
.tbsim__sel polygon{fill:rgba(40,110,255,.28)}
.tbsim__zonebox{position:absolute;box-sizing:border-box;border:2px dashed var(--tbsim-accent,#6b2bd9);background:rgba(107,43,217,.08);pointer-events:none}
.tbsim__zonebox.is-poly{border:0;background:none}
.tbsim__zonebox polygon{fill:rgba(107,43,217,.08);stroke:var(--tbsim-accent,#6b2bd9);stroke-width:2;stroke-dasharray:6 4}
.tbsim__veil{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(22,24,29,.45);z-index:10}
.tbsim__dialog{width:min(480px,calc(100% - 32px));padding:24px;border-radius:14px;background:#fff;box-shadow:0 12px 40px rgba(0,0,0,.3);display:flex;flex-direction:column;gap:16px}
.tbsim__dialog h2{margin:0;font-size:20px}
.tbsim__dialog p{margin:0;color:#5b6270}
.tbsim__kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.tbsim__kpi{padding:12px;border:1px solid #dfe3e8;border-radius:10px;display:flex;flex-direction:column;gap:4px;color:#5b6270;font-size:12px}
.tbsim__kpi b{font-size:22px;color:#16181d;font-variant-numeric:tabular-nums}
.tbsim__actions{display:flex;justify-content:flex-end;gap:8px}
`;

/** The root node a player lives in: the document itself or a shadow root inside it. */
type PlayerScope = Document | ShadowRoot;

/** The root node of the container; by node type, not `instanceof` (a frame has its own window). */
function scopeOf(root: HTMLElement): PlayerScope {
  const node = root.getRootNode();
  return node.nodeType === 11 ? (node as ShadowRoot) : root.ownerDocument;
}

/** Put a stylesheet where the player's markup can see it: the document head or the shadow root. */
function addStyle(scope: PlayerScope, doc: Document, id: string, css: string): HTMLStyleElement {
  const s = doc.createElement("style");
  s.id = id;
  s.textContent = css;
  if (scope.nodeType === 11) scope.insertBefore(s, scope.firstChild);
  else doc.head.appendChild(s);
  return s;
}

/** The player's own stylesheet, once per scope. */
function ensureStyle(scope: PlayerScope, doc: Document): void {
  if (!scope.getElementById("tbsim-css")) addStyle(scope, doc, "tbsim-css", CSS + CONSOLE_CSS);
}

function h<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function place(el: HTMLElement, b: Box): void {
  el.style.left = `${b.x}px`;
  el.style.top = `${b.y}px`;
  el.style.width = `${b.w}px`;
  el.style.height = `${b.h}px`;
}

const rect = (r: Rect4): Box => ({ x: r[0], y: r[1], w: r[2], h: r[3] });

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * An overlay outlining a zone in its own shape: a rectangle (rounded when the zone is), an
 * ellipse via `border-radius: 50%`, a polygon via an SVG drawn in stage coordinates.
 */
function outline(doc: Document, cls: string, shape: ZoneShape): HTMLElement {
  const b = boundsOf(shape);
  const el = h(doc, "div", cls);
  place(el, b);
  if (shape.shape === "polygon") {
    el.classList.add("is-poly");
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "tbsim__shape");
    svg.setAttribute("viewBox", `${b.x} ${b.y} ${Math.max(b.w, 1)} ${Math.max(b.h, 1)}`);
    svg.setAttribute("width", String(b.w));
    svg.setAttribute("height", String(b.h));
    const poly = doc.createElementNS(SVG_NS, "polygon");
    poly.setAttribute("points", svgPoints(shape.points));
    svg.appendChild(poly);
    el.appendChild(svg);
  } else if (shape.shape === "ellipse") {
    el.style.borderRadius = "50%";
  } else if (radiusOf(shape) > 0) {
    el.style.borderRadius = `${radiusOf(shape)}px`;
  }
  return el;
}

/** The player's own mark of a check box or a chosen option, when the place has no images. */
function glyph(doc: Document, kind: "check" | "dot"): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  if (kind === "check") {
    const path = doc.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "M20 6 9 17l-5-5");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "3");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
  } else {
    const dot = doc.createElementNS(SVG_NS, "circle");
    dot.setAttribute("cx", "12");
    dot.setAttribute("cy", "12");
    dot.setAttribute("r", "6");
    dot.setAttribute("fill", "currentColor");
    svg.appendChild(dot);
  }
  return svg;
}

function mmss(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Apply a text style to a node: font, size, weight, slant, colour, alignment and indent (`shared/sim/field-look`); the
 * text keeps out of the band at the right edge, and an empty field's text takes its own colour.
 */
function applyText(el: HTMLElement, style: TextStyle, height: number, trailing = 0): void {
  Object.assign(el.style, textCss(style, height, trailing));
  el.style.setProperty("--tbsim-ph", placeholderColor(style));
}

/** Apply one state of a frame: border and background, the background short of the band at the right edge. */
function applyFrame(el: HTMLElement, frame: FrameState, place?: FieldPlacement, list = false): void {
  const band = place ? { trailing: placeTrailing(place, list), width: place.w ?? 0 } : undefined;
  Object.assign(el.style, frameCss(frame, band));
}

/** The `@font-face` rules of the scenario's embedded fonts. */
function fontFaces(play: PlayableScenario, url: (file: string) => string): string {
  return play.fonts.map((f) => `@font-face{font-family:"${f.family.replace(/"/g, "")}";src:url("${url(f.file).replace(/"/g, "%22")}");font-weight:${f.weight ?? 400};font-style:${f.style ?? "normal"};font-display:block}`).join("\n");
}

/** Normalised key combination of a keyboard event: `Ctrl+S`, `Escape`, `Shift+F10`. */
export function comboOf(e: KeyboardEvent): string | null {
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit[0-9]$/.test(e.code)) key = e.code.slice(5);
  else if (/^(F([1-9]|1[0-2])|Enter|Escape|Tab|Delete|Backspace|Space|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown)$/.test(e.code)) key = e.code;
  else if (e.code === "ContextMenu" || e.key === "ContextMenu") key = "ContextMenu";
  else if (e.key === "Escape" || e.key === "Enter" || e.key === "Tab") key = e.key;
  if (!key) return null;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Meta"].filter(Boolean);
  return [...mods, key].join("+");
}

const TITLES: Record<Outcome, string> = {
  success: "Цель достигнута",
  partial: "Цель достигнута частично",
  fail: "Цель не достигнута",
  exited: "Задание прервано",
  timeout: "Время вышло",
  finale: "Задание завершено",
  declared: "Задание завершено",
};

/**
 * Mount a player into a container and start the run.
 *
 * @param root    Container to fill (position: relative or fixed); usually the fullscreen element.
 * @param options Scenario, media resolver and callbacks.
 * @returns The run and a destroy function.
 */
export function mountPlayer(root: HTMLElement, options: PlayerOptions): MountedPlayer {
  const doc = root.ownerDocument;
  // Focus and stylesheet are per root node: inside a shadow root `document.activeElement` is the
  // shadow HOST, never the field being typed into.
  const scope = scopeOf(root);
  ensureStyle(scope, doc);

  let scenario: PlayableScenario;
  try {
    // A device TYPE (the hosts of version 2 passed one) or nothing: chosen for the container, once.
    let device = options.device === "desktop" || options.device === "tablet" || options.device === "phone" ? undefined : options.device;
    if (device === undefined && !isPlayable(options.scenario)) {
      const r = root.getBoundingClientRect();
      const area = { w: r.width - WRAP_PADDING, h: r.height - BAR_ESTIMATE - WRAP_PADDING };
      device = chooseDevice(asScenario(options.scenario), area)?.deviceId;
    }
    scenario = playable(options.scenario, device);
  } catch {
    return mountUnreadable(root, doc, options);
  }

  const media = new Map<string, MediaItem>(scenario.media.map((m) => [m.id, m]));
  const fieldDefs = new Map<string, FieldDef>(scenario.fields.map((f) => [f.id, f]));
  const look: Look = scenario.look;
  const clock = () => Date.now();
  const startedAt = clock();
  const run = createRun(scenario, { now: clock, startScene: options.startScene });
  let zonesShown = options.showZones === true;
  const counters = scenario.settings.counters ?? {};
  const limitMs = scenario.settings.limitSeconds ? scenario.settings.limitSeconds * 1000 : null;
  const fonts = scenario.fonts.length ? addStyle(scope, doc, `tbsim-fonts-${startedAt}`, fontFaces(scenario, options.mediaUrl)) : null;

  // ── Skeleton ──
  const shell = h(doc, "div", "tbsim");
  if (look.selection?.background) shell.style.setProperty("--tbsim-sel-bg", look.selection.background);
  if (look.selection?.color) shell.style.setProperty("--tbsim-sel-fg", look.selection.color);
  const bar = h(doc, "div", "tbsim__bar");
  const task = h(doc, "div", "tbsim__task");
  task.append(h(doc, "span", "tbsim__cap", options.caption ?? "Задание"), h(doc, "span", "", scenario.meta.task));
  const counterBox = h(doc, "div", "tbsim__counters");
  const timerBox = h(doc, "div", "tbsim__timer");
  const timerNum = h(doc, "b");
  if (limitMs) timerBox.append(h(doc, "span", "", "осталось"), timerNum);
  const exitBtn = h(doc, "button", "tbsim__btn", "Выйти досрочно");
  exitBtn.type = "button";
  bar.append(task, counterBox, timerBox, exitBtn);
  const wrap = h(doc, "div", "tbsim__wrap");
  const frame = h(doc, "div", "tbsim__frame");
  const canvas = h(doc, "div", "tbsim__canvas");
  frame.append(canvas);
  wrap.append(frame);
  shell.append(bar, wrap);
  root.append(shell);

  // «Показать зоны»: the outlines lie over the screen but under what pops up over it — an open list (z-index 4) and
  // the menu, the hint, the selection and the focus of the overlay (5) cover them as they cover the screenshot.
  const zoneLayer = h(doc, "div");
  zoneLayer.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:3";
  const overlay = h(doc, "div");
  overlay.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:5";
  canvas.append(zoneLayer, overlay);

  // ── Scale ──
  let scale = 1;
  function fit(): void {
    const stage = run.stage();
    const r = wrap.getBoundingClientRect();
    const area = { w: Math.max(1, r.width - WRAP_PADDING), h: Math.max(1, r.height - WRAP_PADDING) };
    // The limits are of the device screen; the screenshot is that screen times its DPR.
    const shown = deviceFit({ id: scenario.deviceId, screen: scenario.screen, scale: scenario.scale }, area);
    scale = shown.scale / scenario.dpr;
    wrap.classList.toggle("is-scroll", shown.scroll);
    frame.style.width = `${stage.w * scale}px`;
    frame.style.height = `${stage.h * scale}px`;
    canvas.style.width = `${stage.w}px`;
    canvas.style.height = `${stage.h}px`;
    canvas.style.transform = `scale(${scale})`;
  }
  const onResize = () => fit();
  doc.defaultView?.addEventListener("resize", onResize);

  // ── Timers ──
  const timers = new Set<ReturnType<typeof setTimeout>>();
  function later(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
    timers.add(id);
    return id;
  }
  function cancel(id: ReturnType<typeof setTimeout> | null): void {
    if (id === null) return;
    clearTimeout(id);
    timers.delete(id);
  }

  /** Arm the timer of the next delayed reaction: it fires while the participant waits. */
  let dueTimer: ReturnType<typeof setTimeout> | null = null;
  function armDue(): void {
    cancel(dueTimer);
    dueTimer = null;
    const due = run.nextDue();
    if (due === null) return;
    dueTimer = later(() => {
      dueTimer = null;
      if (run.tick()) react({ kind: "none" });
      else armDue();
    }, Math.max(0, due - (clock() - startedAt)) + 1);
  }

  // ── Elements ──
  const nodes = new Map<string, HTMLImageElement>();
  let drawn: Scene | null = null;

  function drawScene(): void {
    const scene = run.scene();
    const d = diffScenes(drawn, scene, media);
    for (const id of d.remove) { nodes.get(id)?.remove(); nodes.delete(id); }
    for (const el of d.add) {
      const m = media.get(el.media);
      const img = h(doc, "img", "tbsim__el");
      img.alt = "";
      img.draggable = false;
      img.src = options.mediaUrl(m?.file ?? "");
      place(img, elementBox(el, media));
      nodes.set(el.id, img);
    }
    for (const el of scene.elements ?? []) {
      const n = nodes.get(el.id);
      if (!n) continue;
      n.style.filter = shadowFilter(look, el.shadow);
      // Re-append in the scene's layer order; moving a kept node does not reload its image.
      canvas.insertBefore(n, overlay);
    }
    drawn = scene;
    closeList();
    fit();
  }

  function drawVisibility(): void {
    for (const el of run.scene().elements ?? []) {
      const n = nodes.get(el.id);
      if (n) n.style.visibility = run.isVisible(el.id) ? "visible" : "hidden";
    }
  }

  // ── Fields ──
  /** The nodes of a field place: the input or label, and the check box or option parts. */
  const fieldNodes = new Map<string, HTMLElement[]>();
  const inputs = new Map<string, HTMLInputElement>();

  // ── Consoles (stage К1): a window per console on the scene, kept across scenes ──
  const consoleDefs = new Map(scenario.consoles.map((c) => [c.id, c]));
  const consoleWins = new Map<string, { win: ConsoleWindow; stackedOn: Scene | null }>();

  /** Create, move and redraw the console windows of the scene; remove those it does not place. */
  function drawConsoles(): void {
    const scene = run.scene();
    const placed = new Set<string>();
    for (const p of scene.consoles ?? []) {
      const def = consoleDefs.get(p.console);
      if (!def || placed.has(p.console)) continue;
      placed.add(p.console);
      let entry = consoleWins.get(p.console);
      if (!entry) {
        entry = { win: mountConsole(doc, { run, def, place: p, look, react: (r) => react(r) }), stackedOn: null };
        consoleWins.set(p.console, entry);
      }
      const { win } = entry;
      // Restack only when the scene changes: moving a focused node in the tree takes its focus away.
      if (entry.stackedOn !== scene) {
        const st = fieldStacking(scene, { field: p.console, x: p.x, y: p.y, w: p.w, h: p.h }, media, (id) => run.isVisible(id));
        const els = scene.elements ?? [];
        const above = st.host < 0 ? null : els.slice(st.host + 1).map((el) => nodes.get(el.id)).find((n) => n) ?? null;
        canvas.insertBefore(win.el, above ?? overlay);
        entry.stackedOn = scene;
      }
      win.update(p);
    }
    for (const [id, entry] of consoleWins) {
      if (placed.has(id)) continue;
      entry.win.destroy();
      consoleWins.delete(id);
    }
  }
  const committed = new Map<string, string>();
  /** The text last pasted into a field since its last commit. */
  const pasted = new Map<string, string>();
  let clipboard = "";
  let openList: { field: string; node: HTMLElement } | null = null;

  const textStyle = (p: FieldPlacement): TextStyle => placeTextStyle(look, p);
  const frameOf = (p: FieldPlacement, state: "normal" | "focus"): FrameState => placeFrame(look, p, state);
  /** The closed fields of lists that draw their frame (decision 144): the frame follows the run's focus. */
  const framedPicks = new Map<string, { node: HTMLElement; place: FieldPlacement }>();

  function commitText(id: string, input: HTMLInputElement): void {
    if (committed.get(id) === input.value) return;
    committed.set(id, input.value);
    // A value is pasted when it holds the pasted text whole; otherwise the participant typed it (Э6-4).
    const text = pasted.get(id);
    const via = text && input.value.includes(text) ? "paste" : "type";
    pasted.delete(id);
    react(run.commitField(id, input.value, via));
  }


  function makeInput(p: FieldPlacement): HTMLInputElement {
    const def = fieldDefs.get(p.field);
    const input = h(doc, "input", "tbsim__input");
    input.type = "text";
    input.setAttribute("aria-label", def?.title ?? p.field);
    const mask = def?.kind === "text" ? def.mask : undefined;
    // «Текст в пустом поле» (decision 144): in focus a masked field shows the template of its mask instead; without
    // its own text the field shows the template always, as before.
    const own = def?.placeholder;
    const emptyText = (focused: boolean): string => (mask && (focused || !own) ? maskTemplate(mask) : own ?? "");
    input.placeholder = emptyText(false);
    /** Pass the input through the mask, keeping the caret after the characters before it. */
    const masked = (): void => {
      if (!mask) return;
      const caret = input.selectionStart ?? input.value.length;
      const value = applyMask(mask, input.value);
      if (value === input.value) return;
      const before = applyMask(mask, input.value.slice(0, caret)).length;
      input.value = value;
      input.setSelectionRange(before, before);
    };
    input.addEventListener("input", masked);
    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("dblclick", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === "Tab") {
        // Commit first, then the key is the run's: Tab moves focus along its order, Enter does the
        // scene's default button.
        e.preventDefault();
        e.stopPropagation();
        commitText(p.field, input);
        if (run.done()) return;
        const r = run.key(e.key === "Tab" && e.shiftKey ? "Shift+Tab" : e.key);
        if (r.kind !== "none") react(r);
      }
    });
    input.addEventListener("focus", () => {
      run.focusField(p.field);
      const at = currentPlace(p.field) ?? p;
      applyFrame(input, frameOf(at, "focus"), at);
      input.placeholder = emptyText(true);
      drawFocus();
    });
    input.addEventListener("blur", () => {
      const at = currentPlace(p.field) ?? p;
      applyFrame(input, frameOf(at, "normal"), at);
      input.placeholder = emptyText(false);
      commitText(p.field, input);
    });
    input.addEventListener("paste", (e) => {
      if (def?.allowPaste !== true) { e.preventDefault(); return; }
      const text = e.clipboardData?.getData("text") ?? "";
      const raw = text || clipboard;
      pasted.set(p.field, mask ? applyMask(mask, raw) : raw);
      if (!text && clipboard) {
        e.preventDefault();
        input.setRangeText(clipboard, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, "end");
        masked();
      }
    });
    return input;
  }

  const currentPlace = (field: string) => (run.scene().fields ?? []).find((x) => x.field === field);

  /**
   * Put a field node in its place among the elements: right above its form, so a dialog drawn after
   * the form covers it, and out of reach of clicks while it is covered or its form is hidden.
   */
  function stack(node: HTMLElement, p: FieldPlacement): void {
    const scene = run.scene();
    const st = fieldStacking(scene, p, media, (id) => run.isVisible(id));
    const els = scene.elements ?? [];
    const above = st.host < 0 ? null : els.slice(st.host + 1).map((el) => nodes.get(el.id)).find((n) => n) ?? null;
    canvas.insertBefore(node, above ?? overlay);
    const shown = st.shown && run.isVisible(`field:${p.field}`) && (p.element === undefined || run.isVisible(p.element));
    node.style.visibility = shown ? "" : "hidden";
    const reachable = shown && !st.covered && p.editable !== false;
    node.style.pointerEvents = reachable ? "" : "none";
    // By tag, not `instanceof`: in the package the player runs inside a frame with its own window.
    if (node.tagName === "INPUT") {
      (node as HTMLInputElement).tabIndex = reachable ? 0 : -1;
      if (!reachable && scope.activeElement === node) (node as HTMLInputElement).blur();
    }
  }

  /** A mark: the place's image for the state, or the player's glyph when it shows. */
  function mark(p: FieldPlacement, box: Box, on: boolean, kind: "check" | "dot"): HTMLElement | null {
    const image = on ? p.marks?.checked : p.marks?.unchecked;
    if (image) {
      const img = h(doc, "img", "tbsim__mark");
      img.alt = "";
      img.draggable = false;
      img.src = options.mediaUrl(media.get(image)?.file ?? "");
      place(img, box);
      return img;
    }
    if (!on) return null;
    const span = h(doc, "span", "tbsim__mark");
    span.style.color = textStyle(p).color ?? DEFAULT_TEXT.color;
    span.append(glyph(doc, kind));
    place(span, box);
    return span;
  }

  /** A pressable area that commits a value. */
  function hit(box: Box, label: string, commit: () => void): HTMLElement {
    const el = h(doc, "div", "tbsim__hit");
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", label);
    place(el, box);
    el.addEventListener("click", (e) => { e.stopPropagation(); commit(); });
    el.addEventListener("dblclick", (e) => e.stopPropagation());
    return el;
  }

  function drawText(p: FieldPlacement, def: FieldDef, box: Box): HTMLElement[] {
    const style = textStyle(p);
    if (p.editable !== false && def.fill !== "effect") {
      let input = inputs.get(p.field);
      if (!input) {
        input = makeInput(p);
        inputs.set(p.field, input);
        input.value = run.value(p.field);
        committed.set(p.field, input.value);
      }
      if (scope.activeElement !== input) {
        input.value = run.value(p.field);
        committed.set(p.field, input.value);
      }
      input.classList.toggle("is-wrong", run.isWrong(p.field));
      place(input, box);
      const trailing = placeTrailing(p, false);
      applyText(input, style, box.h, trailing);
      applyFrame(input, frameOf(p, scope.activeElement === input ? "focus" : "normal"), p);
      if (look.caret) input.style.caretColor = look.caret;
      return [input];
    }
    inputs.get(p.field)?.remove();
    inputs.delete(p.field);
    const value = run.value(p.field);
    const label = h(doc, "div", "tbsim__val", value || def.placeholder || "");
    place(label, box);
    applyText(label, style, box.h);
    if (!value && def.placeholder) label.style.color = placeholderColor(style);
    return [label];
  }

  function drawCheck(p: FieldPlacement, def: FieldDef, box: Box): HTMLElement[] {
    const on = run.fieldValue(p.field) === true;
    const out: HTMLElement[] = [];
    const m = mark(p, p.mark ? rect(p.mark) : box, on, "check");
    if (m) out.push(m);
    if (p.editable !== false) {
      out.push(hit(p.hit ? rect(p.hit) : box, def.title ?? p.field, () => react(run.commitField(p.field, !on))));
    }
    return out;
  }

  function drawOptions(p: FieldPlacement, def: FieldDef): HTMLElement[] {
    const chosen = run.fieldValue(p.field);
    const out: HTMLElement[] = [];
    for (const o of p.options ?? []) {
      const m = mark(p, rect(o.mark), chosen === o.value, "dot");
      if (m) out.push(m);
      if (p.editable !== false) {
        const label = def.options?.find((x) => x.value === o.value)?.label ?? o.value;
        out.push(hit(rect(o.hit), label, () => react(run.commitField(p.field, o.value))));
      }
    }
    return out;
  }

  function drawList(p: FieldPlacement, def: FieldDef, box: Box): HTMLElement[] {
    const chosen = run.fieldValue(p.field);
    const label = def.options?.find((o) => o.value === chosen)?.label ?? "";
    const editable = p.editable !== false && p.list !== undefined;
    const pick = h(doc, "div", editable ? "tbsim__pick" : "tbsim__val", label || def.placeholder || "");
    place(pick, box);
    const style = textStyle(p);
    // The frame and background of the closed field (decision 144): they cover the screenshot's own text, the band at
    // the right edge keeps the list's arrow from the screenshot.
    const covers = placeCovers(p, true);
    const trailing = covers ? placeTrailing(p, true) : 0;
    applyText(pick, style, box.h, trailing);
    if (!label && def.placeholder) pick.style.color = placeholderColor(style);
    if (covers) {
      pick.classList.add("is-framed");
      applyFrame(pick, frameOf(p, run.focused() === `field:${p.field}` ? "focus" : "normal"), p, true);
      framedPicks.set(p.field, { node: pick, place: p });
    } else framedPicks.delete(p.field);
    pick.classList.toggle("is-wrong", run.isWrong(p.field));
    if (editable) {
      pick.setAttribute("role", "button");
      pick.setAttribute("aria-label", def.title ?? p.field);
      pick.addEventListener("click", (e) => {
        e.stopPropagation();
        if (openList?.field === p.field) closeList();
        else showList(p, def);
      });
      pick.addEventListener("dblclick", (e) => e.stopPropagation());
    }
    return [pick];
  }

  /** Open the list image of a choice with its rows; a row commits its value. */
  function showList(p: FieldPlacement, def: FieldDef): void {
    closeList();
    const list = p.list;
    if (!list) return;
    const m = media.get(list.media);
    const box = { x: list.x, y: list.y, w: list.w ?? m?.w ?? 0, h: list.h ?? m?.h ?? 0 };
    const node = h(doc, "div", "tbsim__list");
    place(node, box);
    if (m) {
      const img = h(doc, "img");
      img.alt = "";
      img.draggable = false;
      img.src = options.mediaUrl(m.file);
      node.append(img);
    }
    const chosen = run.fieldValue(p.field);
    const style = textStyle(p);
    for (const row of list.rows) {
      const r = h(doc, "div", "tbsim__row");
      place(r, { x: row.x - box.x, y: row.y - box.y, w: row.w, h: row.h });
      applyText(r, style, row.h);
      r.style.color = "";
      r.classList.toggle("is-chosen", row.value === chosen);
      r.append(h(doc, "span", "", def.options?.find((o) => o.value === row.value)?.label ?? row.value));
      r.addEventListener("click", (e) => {
        e.stopPropagation();
        closeList();
        react(run.commitField(p.field, row.value));
      });
      r.addEventListener("dblclick", (e) => e.stopPropagation());
      node.append(r);
    }
    canvas.insertBefore(node, overlay);
    openList = { field: p.field, node };
  }

  function closeList(): void {
    openList?.node.remove();
    openList = null;
  }

  function drawFields(): void {
    const placed = new Set<string>();
    for (const p of run.scene().fields ?? []) {
      const def = fieldDefs.get(p.field);
      const box = placeBox(p);
      if (!def || !box) continue;
      placed.add(p.field);
      for (const n of fieldNodes.get(p.field) ?? []) if (!(n.tagName === "INPUT" && inputs.get(p.field) === n)) n.remove();
      let made: HTMLElement[];
      if (def.kind === "text") made = drawText(p, def, box);
      else if (def.kind === "check") made = drawCheck(p, def, box);
      // No view means options, as in the validator and the editor (exchange format, 5.3).
      else if ((p.view ?? "options") === "options") made = drawOptions(p, def);
      else made = drawList(p, def, box);
      for (const n of made) stack(n, p);
      fieldNodes.set(p.field, made);
    }
    for (const [id, list] of fieldNodes) {
      if (placed.has(id)) continue;
      for (const n of list) n.remove();
      fieldNodes.delete(id);
      inputs.delete(id);
    }
    if (openList && !placed.has(openList.field)) closeList();
  }

  // ── Overlay: hint, selection ──
  function drawOverlay(): void {
    overlay.querySelectorAll(".tbsim__hintbox,.tbsim__hint,.tbsim__sel,.tbsim__menu,.tbsim__menusel").forEach((n) => n.remove());
    zoneLayer.replaceChildren();
    const view = run.menuView();
    if (view) drawMenu(view);
    if (zonesShown) {
      for (const z of run.scene().zones ?? []) if (run.isActive(z)) zoneLayer.append(outline(doc, "tbsim__zonebox", z));
      for (const p of run.scene().fields ?? []) {
        const box = placeBox(p);
        if (box && run.isVisible(`field:${p.field}`)) zoneLayer.append(outline(doc, "tbsim__zonebox", box));
      }
      for (const p of run.scene().consoles ?? []) {
        if (run.isVisible(`console:${p.console}`)) zoneLayer.append(outline(doc, "tbsim__zonebox", p));
      }
    }
    const hint = run.hint();
    if (hint) {
      for (const m of hint.marks) overlay.append(outline(doc, "tbsim__hintbox", m.shape));
      const bubble = h(doc, "div", "tbsim__hint");
      bubble.append(h(doc, "b", "", "Подсказка"), h(doc, "span", "", hint.text), closeButton());
      const stage = run.stage();
      bubble.style.fontSize = `${Math.round(stage.h / 45)}px`;
      const first = hint.marks[0]?.box;
      if (first) {
        const below = first.y + first.h + 16;
        bubble.style.left = `${Math.max(0, Math.min(first.x, stage.w - 540))}px`;
        if (below + 160 < stage.h) bubble.style.top = `${below}px`;
        else bubble.style.bottom = `${stage.h - first.y + 16}px`;
      } else {
        bubble.style.left = `${Math.max(0, stage.w / 2 - 260)}px`;
        bubble.style.top = "24px";
      }
      overlay.append(bubble);
    }
    const sel = run.selection();
    if (sel) {
      const z = (run.scene().zones ?? []).find((x) => x.id === sel);
      if (z) overlay.append(outline(doc, "tbsim__sel", z));
    }
    drawFocus();
  }

  /** The × of the hint: the participant closes it (Э6-13). */
  function closeButton(): HTMLButtonElement {
    const b = h(doc, "button", "tbsim__hintx");
    b.type = "button";
    b.setAttribute("aria-label", "Закрыть подсказку");
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    for (const d of ["M18 6 6 18", "m6 6 12 12"]) {
      const path = doc.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", "currentColor");
      path.setAttribute("stroke-width", "2");
      path.setAttribute("stroke-linecap", "round");
      svg.appendChild(path);
    }
    b.append(svg);
    b.addEventListener("click", (e) => { e.stopPropagation(); react(run.closeHint()); });
    return b;
  }

  // ── Focus ──
  /**
   * The focused object: a zone's own image in focus, or the player's ring in the zone's shape; a check
   * box or a choice gets the ring around its place; a text input shows its own focus frame.
   */
  function drawFocus(): void {
    overlay.querySelectorAll(".tbsim__focus,.tbsim__focusimg").forEach((n) => n.remove());
    const f = run.focused();
    for (const [id, { node, place: at }] of framedPicks) {
      if (!node.isConnected) { framedPicks.delete(id); continue; }
      applyFrame(node, frameOf(at, f === `field:${id}` && !run.done() ? "focus" : "normal"), at, true);
    }
    if (!f || run.done() || run.menuView()) return;
    const scene = run.scene();
    if (f.startsWith("zone:")) {
      const z = (scene.zones ?? []).find((x) => x.id === f.slice(5));
      if (!z || !run.isActive(z)) return;
      const m = z.focusMedia !== undefined ? media.get(z.focusMedia) : undefined;
      if (m) {
        const img = h(doc, "img", "tbsim__focusimg");
        img.alt = "";
        img.draggable = false;
        img.src = options.mediaUrl(m.file);
        place(img, boundsOf(z));
        overlay.append(img);
        return;
      }
      overlay.append(focusRing(z));
      return;
    }
    const p = (scene.fields ?? []).find((x) => x.field === f.slice(6));
    const def = p ? fieldDefs.get(p.field) : undefined;
    if (!p || !def || def.kind === "text") return;
    // A group of options is one stop of the order, and the ring is at the option in focus: the chosen one, the first
    // while none is (decision 35), so it follows the arrows.
    const opts = def.kind === "choice" && (p.view ?? "options") === "options" ? p.options ?? [] : [];
    const chosen = run.fieldValue(p.field);
    const hitAt = (opts.find((o) => o.value === chosen) ?? opts[0])?.hit;
    const box = hitAt ? rect(hitAt) : placeBox(p);
    if (!box) return;
    overlay.append(focusRing(box));
  }

  /** The player's focus ring in a shape (`look.focusRing`). */
  function focusRing(shape: ZoneShape): HTMLElement {
    const r = { ...DEFAULT_RING, ...look.focusRing };
    const el = outline(doc, "tbsim__focus", shape);
    el.style.outlineColor = r.color;
    el.style.outlineWidth = `${r.width}px`;
    el.style.outlineOffset = `${r.offset}px`;
    const poly = el.querySelector("polygon");
    if (poly) {
      poly.setAttribute("stroke", r.color);
      poly.setAttribute("stroke-width", String(r.width));
    }
    return el;
  }

  /** Re-focus the text input the run has focus on; take focus off an input it has left. */
  function syncFocus(): void {
    if (run.done()) return;
    const f = run.focused();
    const con = f?.startsWith("console:") && !run.menuView() ? consoleWins.get(f.slice(8))?.win : undefined;
    if (con) {
      if (!con.hasFocus()) con.focus();
      return;
    }
    const want = f?.startsWith("field:") && !run.menuView() ? inputs.get(f.slice(6)) : undefined;
    const active = scope.activeElement as HTMLElement | null;
    if (want) {
      if (active !== want && want.style.visibility !== "hidden" && want.tabIndex >= 0 && want.isConnected) want.focus();
    } else if (active?.classList?.contains("tbsim__input") || active?.classList?.contains("tbsim__con-field") || active?.classList?.contains("tbsim__con")) {
      active.blur();
    }
  }

  // ── Menus ──
  const menuById = new Map<string, MenuDef>(scenario.menus.map((m) => [m.id, m]));
  /** Recoloured item pictures, by source and frame: a level is redrawn on every change of the run. */
  const recolored = new Map<string, HTMLCanvasElement>();

  /** The open menu: the pictures of its levels and the highlighted items. */
  function drawMenu(view: MenuView): void {
    if (view.root !== null) {
      const frame = view.rootItems.find((f) => f.item === view.root);
      const under = frame ? elementUnder(frame) : null;
      if (frame) highlight(view.menu, frame, under ? { media: under.media, ...elementBox(under, media) } : null);
    }
    for (const level of view.levels) {
      const m = media.get(level.media);
      if (!m) continue;
      const img = h(doc, "img", "tbsim__menu");
      img.alt = "";
      img.draggable = false;
      img.src = options.mediaUrl(m.file);
      place(img, { x: level.x, y: level.y, w: m.w, h: m.h });
      overlay.append(img);
      const frame = level.highlight !== null ? level.items.find((f) => f.item === level.highlight) : undefined;
      if (frame) highlight(level.menu, frame, { media: level.media, x: level.x, y: level.y, w: m.w, h: m.h });
    }
  }

  /** The topmost visible element of the scene under a frame: the picture a bar item is cut from. */
  function elementUnder(frame: Box): SceneElement | null {
    const els = [...(run.scene().elements ?? [])].reverse();
    return els.find((el) => {
      if (!run.isVisible(el.id)) return false;
      const b = elementBox(el, media);
      return frame.x >= b.x && frame.y >= b.y && frame.x + frame.w <= b.x + b.w && frame.y + frame.h <= b.y + b.h;
    }) ?? null;
  }

  /**
   * The highlighted item: recoloured from its picture when the menu says how, otherwise filled with
   * the selection colours and its title.
   */
  function highlight(menuId: string, frame: MenuItemPlace, source: ({ media: string } & Box) | null): void {
    const def = menuById.get(menuId);
    const pairs = def?.look?.recolor ?? [];
    const src = source ? media.get(source.media) : undefined;
    if (pairs.length && source && src) {
      const key = `${source.media}|${source.x},${source.y}|${frame.x},${frame.y},${frame.w},${frame.h}`;
      let c = recolored.get(key);
      if (!c) {
        c = h(doc, "canvas", "tbsim__menu");
        c.width = frame.w;
        c.height = frame.h;
        const target = c;
        const img = h(doc, "img");
        img.crossOrigin = "anonymous";
        img.addEventListener("load", () => {
          const ctx = target.getContext("2d");
          if (!ctx) return;
          const kx = img.naturalWidth / source.w || 1;
          const ky = img.naturalHeight / source.h || 1;
          ctx.drawImage(img, (frame.x - source.x) * kx, (frame.y - source.y) * ky, frame.w * kx, frame.h * ky, 0, 0, frame.w, frame.h);
          try {
            const data = ctx.getImageData(0, 0, frame.w, frame.h);
            recolorPixels(data.data, pairs, def?.look?.tolerance);
            ctx.putImageData(data, 0, 0);
          } catch {
            // A picture from another origin cannot be read back: the item keeps the selection colours.
            recolored.delete(key);
            target.replaceWith(selectionBox(def, frame));
          }
        });
        img.src = options.mediaUrl(src.file);
        place(c, frame);
        recolored.set(key, c);
      }
      overlay.append(c);
      return;
    }
    overlay.append(selectionBox(def, frame));
  }

  /** A highlighted item without recolouring: the selection colours and the item's title. */
  function selectionBox(def: MenuDef | undefined, frame: MenuItemPlace): HTMLElement {
    const title = def?.items.find((i) => i.id === frame.item)?.title ?? "";
    const el = h(doc, "div", "tbsim__menusel", title);
    place(el, frame);
    el.style.fontSize = `${Math.round(frame.h * 0.45)}px`;
    return el;
  }

  /** The menu item under a stage point: the top level first, then the bar or scene-double. */
  function menuItemAt(view: MenuView, x: number, y: number): { menu: string; item: string; root: boolean } | null {
    const inside = (f: Box) => x >= f.x && y >= f.y && x < f.x + f.w && y < f.y + f.h;
    for (let i = view.levels.length - 1; i >= 0; i--) {
      const f = view.levels[i].items.find(inside);
      if (f) return { menu: view.levels[i].menu, item: f.item, root: false };
    }
    const f = view.rootItems.find(inside);
    return f ? { menu: view.menu, item: f.item, root: true } : null;
  }

  function drawBar(): void {
    const c = run.counters();
    counterBox.replaceChildren();
    const add = (label: string, n: number) => { const s = h(doc, "span", "", `${label} `); s.append(h(doc, "b", "", String(n))); counterBox.append(s); };
    if (counters.actions) add("Действий", c.actions);
    if (counters.errors) add("Ошибок", c.errors);
    // Without routes there is no progress, so no steps without it (decision 121).
    if (counters.idle && scenario.routes.length) add("Лишних шагов", c.idle);
    exitBtn.hidden = run.done();
    // A run that has ended has no time left to count (card 11.3, problem 1).
    timerBox.hidden = run.done();
  }

  function render(): void {
    if (drawn !== run.scene()) drawScene();
    drawVisibility();
    drawFields();
    drawConsoles();
    drawOverlay();
    drawBar();
    syncFocus();
    armDue();
    options.onProtocol?.(run.result().events);
  }

  // ── Feedback ──
  function ring(x: number, y: number): void {
    const r = h(doc, "span", "tbsim__miss");
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
    overlay.append(r);
    later(() => r.remove(), 700);
  }

  let finishedShown = false;
  function react(reaction: Reaction): void {
    if (reaction.kind === "miss") ring(reaction.x, reaction.y);
    if (reaction.kind === "copy") {
      clipboard = reaction.text;
      doc.defaultView?.navigator.clipboard?.writeText(reaction.text).catch(() => undefined);
    }
    render();
    if (run.done() && !finishedShown) {
      finishedShown = true;
      cancel(dueTimer);
      const result = run.result();
      options.onFinish?.(result);
      if (options.resultDialog !== false) showResult(result);
    }
  }

  // ── Dialogs ──
  function dialog(): { veil: HTMLDivElement; box: HTMLDivElement } {
    const veil = h(doc, "div", "tbsim__veil");
    const box = h(doc, "div", "tbsim__dialog");
    veil.append(box);
    shell.append(veil);
    return { veil, box };
  }

  const failedChecks = (result: SimResult) => (result.goal?.checks ?? []).filter((c) => !c.passed)
    .map((c) => c.title || fieldDefs.get(c.field)?.title || c.field).join(", ");

  function showResult(result: SimResult): void {
    const { box } = dialog();
    box.append(h(doc, "h2", "", TITLES[result.outcome]));
    let text = "";
    if (result.outcome === "success") text = result.goal?.message ? `${result.goal.message}.` : "Задание выполнено.";
    else if (result.outcome === "partial") text = `Выполнено не полностью: ${failedChecks(result)}.`;
    else if (result.outcome === "fail") {
      if (result.goal?.end === "abort") {
        const parts = [result.goal.message, result.goal.error ? `Ошибка: ${result.goal.error}` : ""].filter(Boolean);
        text = parts.length ? `${parts.join(". ")}.` : "Задание засчитано как невыполненное.";
      } else {
        text = `Не выполнено: ${failedChecks(result)}.`;
      }
    } else if (result.outcome === "finale") text = result.finale?.title ? `${result.finale.title}.` : "Задание завершено.";
    else if (result.outcome === "declared") text = "Вы завершили задание.";
    else if (result.outcome === "timeout") text = "Задание завершено по времени и засчитано как невыполненное.";
    else text = "Задание засчитано как невыполненное.";
    box.append(h(doc, "p", "", text));
    if (options.showDetails !== false) {
      const k = h(doc, "div", "tbsim__kpis");
      const kpi = (label: string, v: string) => { const d = h(doc, "div", "tbsim__kpi", label); d.append(h(doc, "b", "", v)); k.append(d); };
      kpi("время", mmss(result.durationMs));
      kpi("ошибок", String(result.counts.blocked + result.counts.wrongValues + result.counts.traps));
      kpi("подсказок", String(result.counts.hints));
      box.append(k);
    }
    const actions = h(doc, "div", "tbsim__actions");
    const back = h(doc, "button", "tbsim__btn tbsim__btn--primary", options.closeLabel ?? "Вернуться к вопросу");
    back.type = "button";
    back.addEventListener("click", () => options.onClose?.(result));
    actions.append(back);
    box.append(actions);
    back.focus();
  }

  exitBtn.addEventListener("click", () => {
    const { veil, box } = dialog();
    box.append(h(doc, "h2", "", "Выйти досрочно?"), h(doc, "p", "", "Задание будет засчитано как невыполненное. Прогресс не сохранится."));
    const actions = h(doc, "div", "tbsim__actions");
    const stay = h(doc, "button", "tbsim__btn", "Продолжить выполнение");
    const leave = h(doc, "button", "tbsim__btn tbsim__btn--danger", "Выйти");
    stay.type = leave.type = "button";
    stay.addEventListener("click", () => veil.remove());
    leave.addEventListener("click", () => { veil.remove(); react(run.exit()); });
    actions.append(stay, leave);
    box.append(actions);
    stay.focus();
  });

  // ── Input ──
  function stagePoint(e: MouseEvent): { x: number; y: number } {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  }
  /** The active zone of an action kind under a stage point, earlier in the array first. */
  const zoneAt = (x: number, y: number, action: "hover" | "drag"): Zone | undefined =>
    (run.scene().zones ?? []).find((z) => z.action === action && run.isActive(z) && contains(z, x, y));

  canvas.addEventListener("click", (e) => {
    if (openList) { closeList(); return; }
    const p = stagePoint(e);
    react(run.click(p.x, p.y, "click"));
  });
  canvas.addEventListener("dblclick", (e) => { const p = stagePoint(e); react(run.click(p.x, p.y, "dblclick")); });
  canvas.addEventListener("contextmenu", (e) => { e.preventDefault(); const p = stagePoint(e); react(run.click(p.x, p.y, "rightclick")); });

  // Hover: staying over a hover zone for its `hoverMs` performs it.
  let hovered: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;
  canvas.addEventListener("mousemove", (e) => {
    if (run.done()) return;
    const p = stagePoint(e);
    const view = run.menuView();
    if (view) {
      // Resting on an item with a submenu opens it; on the bar — only once a menu is pulled down.
      const at = menuItemAt(view, p.x, p.y);
      const item = at ? menuById.get(at.menu)?.items.find((i) => i.id === at.item) : undefined;
      if (at && item?.submenu !== undefined && !view.levels.some((l) => l.item === at.item) && (!at.root || view.levels.length > 0)) {
        const r = run.openMenu(at.menu, at.item, "pointer");
        if (r) react(r);
      }
      return;
    }
    const z = zoneAt(p.x, p.y, "hover");
    if (hovered && hovered.id === z?.id) return;
    if (hovered) cancel(hovered.timer);
    hovered = z
      ? { id: z.id, timer: later(() => { hovered = null; const r = run.trigger(z.id); if (r) react(r); }, z.hoverMs ?? DEFAULT_HOVER_MS) }
      : null;
  });
  canvas.addEventListener("mouseleave", () => { if (hovered) cancel(hovered.timer); hovered = null; });

  // Drag: pressed on a drag zone and released over its `drop` zone performs it.
  let dragged: Zone | null = null;
  canvas.addEventListener("mousedown", (e) => {
    const p = stagePoint(e);
    dragged = zoneAt(p.x, p.y, "drag") ?? null;
  });
  canvas.addEventListener("mouseup", (e) => {
    const from = dragged;
    dragged = null;
    if (!from || run.done()) return;
    const p = stagePoint(e);
    const target = (run.scene().zones ?? []).find((z) => z.id === from.drop);
    if (target && contains(target, p.x, p.y)) {
      const r = run.trigger(from.id);
      if (r) react(r);
    }
  });

  /** Alt pressed with no other key before it is released highlights the menu bar. */
  let altAlone = false;
  const onKey = (e: KeyboardEvent) => {
    if (run.done() || shell.querySelector(".tbsim__veil")) return;
    if (e.key === "Alt") { altAlone = true; e.preventDefault(); return; }
    altAlone = false;
    const combo = comboOf(e);
    if (!combo) return;
    if (combo === "Escape" && openList) { closeList(); e.preventDefault(); return; }
    // The listener sits on the document, where an event from a shadow tree is retargeted to the
    // shadow host: the real target is the first node of the composed path.
    const target = (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
    // The console window handles its own keys (`shared/sim/console-view`).
    if (target?.classList?.contains("tbsim__con-field") || target?.classList?.contains("tbsim__con")) return;
    // An open menu takes the keys even from a field.
    const inInput = target?.classList?.contains("tbsim__input") && !run.menuView();
    // Inside a field only shortcuts reach the scenario; plain typing stays in the field.
    if (inInput && !/^(Ctrl|Alt|Meta)\+/.test(combo) && combo !== "Escape") return;
    if (inInput && /^(Ctrl|Meta)\+[CVXAZ]$/.test(combo)) return;
    if (/^(Ctrl|Meta)\+S$/.test(combo)) e.preventDefault();
    // Focus never leaves the stage for the browser's controls: Tab is the run's.
    if (combo === "Tab" || combo === "Shift+Tab" || combo === "F10" || combo === "Shift+F10" || combo === "ContextMenu") e.preventDefault();
    const reaction = run.key(combo, e.key.length === 1 ? e.key : undefined);
    if (reaction.kind !== "none") { e.preventDefault(); react(reaction); }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key !== "Alt" || !altAlone) return;
    altAlone = false;
    if (run.done() || shell.querySelector(".tbsim__veil")) return;
    e.preventDefault();
    const reaction = run.key("Alt");
    if (reaction.kind !== "none") react(reaction);
  };
  doc.addEventListener("keydown", onKey);
  doc.addEventListener("keyup", onKeyUp);

  // ── Timer ──
  const tick = setInterval(() => {
    if (!limitMs || run.done()) return;
    const left = limitMs - (clock() - startedAt);
    timerNum.textContent = mmss(left);
    timerBox.classList.toggle("is-warning", left <= 60_000);
    if (left <= 0) react(run.timeout());
  }, 250);
  if (limitMs) timerNum.textContent = mmss(limitMs);

  render();
  // The first layout pass needs the container's final size.
  later(fit, 0);

  return {
    run,
    setShowZones(on) {
      zonesShown = on;
      drawOverlay();
    },
    destroy() {
      clearInterval(tick);
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
      doc.removeEventListener("keydown", onKey);
      doc.removeEventListener("keyup", onKeyUp);
      doc.defaultView?.removeEventListener("resize", onResize);
      fonts?.remove();
      consoleWins.forEach((e) => e.win.destroy());
      consoleWins.clear();
      shell.remove();
    },
  };
}

/**
 * The player of a scenario it cannot read: the reason and the way back, instead of an exception
 * that would break the test page or the SCORM package.
 */
function mountUnreadable(root: HTMLElement, doc: Document, options: PlayerOptions): MountedPlayer {
  const shell = h(doc, "div", "tbsim");
  const veil = h(doc, "div", "tbsim__veil");
  const box = h(doc, "div", "tbsim__dialog");
  box.setAttribute("role", "alertdialog");
  box.append(h(doc, "h2", "", "Задание недоступно"), h(doc, "p", "", unplayableReason(options.scenario)));
  const actions = h(doc, "div", "tbsim__actions");
  const back = h(doc, "button", "tbsim__btn tbsim__btn--primary", options.closeLabel ?? "Вернуться к вопросу");
  back.type = "button";
  back.addEventListener("click", () => options.onClose?.(null));
  actions.append(back);
  box.append(actions);
  veil.append(box);
  shell.append(veil);
  root.append(shell);
  back.focus();
  return { run: null, setShowZones: () => undefined, destroy: () => shell.remove() };
}
