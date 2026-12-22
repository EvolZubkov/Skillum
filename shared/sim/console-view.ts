/**
 * @module shared/sim/console-view
 *
 * The console window of the player (stage К1, PLAN_sim_console_k1.md, task 6; exchange-format.md, sections 3.9,
 * 5.6, 6.1): the player draws it over the screenshot at its place, in stage pixels, as plain DOM — lines of text and
 * an `input` on the prompt line, so selection, copying, the on-screen keyboard and the mouse wheel work without code
 * of their own (decision 2 of the plan).
 *
 * - The screen accumulates and scrolls; new output and typing bring it back to the prompt, which stays at the bottom.
 * - Enter sends the line (or the answer to an open prompt), ↑ and ↓ walk the history, Tab completes by the console's
 *   `completion` (off — Tab is a focus step), Ctrl+C and Ctrl+L go to the run; a secret prompt shows nothing typed.
 * - While delayed output of a command is coming the input line is not drawn: the console takes no input, but the
 *   window keeps the keyboard, so Ctrl+C still interrupts the output.
 * - A place that is not `editable` only shows the output.
 * - The look — `look` of the console over `look.console` of the scenario over the player's defaults, property by
 *   property; the default font is the system monospace set `Consolas, "Courier New", monospace`.
 *
 * The run decides everything: this module only turns the participant's keys into run calls and draws
 * `SimRun.consoleView`. Framework-free; the package gets it with the player through the `TBTemplate` bundle.
 */
import type { ConsoleDef, ConsoleKey, ConsoleLook, ConsolePlacement, Look } from "./contract";
import type { Reaction, SimRun } from "./engine";
import { parseMarkup } from "./console/markup";
import type { ScreenLine } from "./console/session";

/** The player's console look when neither the console nor the scenario sets a property. */
export const DEFAULT_CONSOLE_LOOK: Required<ConsoleLook> = {
  font: "Consolas",
  size: 20,
  background: "#0F172A",
  color: "#E2E8F0",
  ok: "#4ADE80",
  warn: "#FACC15",
  err: "#F87171",
  accent: "#38BDF8",
  caret: "#E2E8F0",
};

/** The fallback fonts after the console's own: the system monospace set (decision 3 of the plan). */
const FALLBACK_FONTS = '"Consolas", "Courier New", monospace';

/** The stylesheet of console windows, added to the player's own. */
export const CONSOLE_CSS = `
.tbsim__con{position:absolute;box-sizing:border-box;outline:none;display:flex;flex-direction:column;overflow:hidden;border-radius:6px;background:var(--con-bg);color:var(--con-color);font-family:var(--con-font);font-size:var(--con-size);line-height:1.3;text-align:left;cursor:text;user-select:text}
.tbsim__con-screen{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;padding:12px 16px;white-space:pre-wrap;word-break:break-all;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--con-color) 35%,transparent) transparent}
.tbsim__con-line{min-height:1.3em}
.tbsim__con-err,.tbsim__con-s-err{color:var(--con-err)}
.tbsim__con-s-ok{color:var(--con-ok)}
.tbsim__con-s-warn{color:var(--con-warn)}
.tbsim__con-prompt,.tbsim__con-s-accent{color:var(--con-accent)}
.tbsim__con-s-b{font-weight:700}
.tbsim__con-input{display:flex;align-items:baseline;min-height:1.3em}
.tbsim__con-field{flex:1;min-width:0;margin:0;padding:0;border:0;outline:0;background:transparent;color:inherit;font:inherit;line-height:inherit;caret-color:var(--con-caret)}
.tbsim__con-field.is-secret{color:transparent}
`;

/** What the player gives a console window. */
export interface ConsoleWindowOptions {
  run: SimRun;
  def: ConsoleDef;
  place: ConsolePlacement;
  /** The look of the information system: its `console` is the scenario's console look. */
  look: Look;
  /** Hand a reaction of the run back to the player: it redraws and ends the run when due. */
  react: (r: Reaction) => void;
}

/** A console window on the stage. */
export interface ConsoleWindow {
  readonly el: HTMLElement;
  /** Redraw from the run: screen, prompt, lock, visibility; the place may have changed with the scene. */
  update(place: ConsolePlacement): void;
  /** Put the participant's caret into the input line, if it takes input now. */
  focus(): void;
  /** Is the input line, or the window while output locks it, the focused element of the scope? */
  hasFocus(): boolean;
  destroy(): void;
}

/** The look of a console: its own, the scenario's, the player's, property by property. */
export function consoleLook(def: ConsoleDef, look: Look): Required<ConsoleLook> {
  return { ...DEFAULT_CONSOLE_LOOK, ...strip(look.console), ...strip(def.look) };
}

/** A look without its undefined properties, so they do not hide the ones under them. */
function strip(l: ConsoleLook | undefined): Partial<ConsoleLook> {
  return Object.fromEntries(Object.entries(l ?? {}).filter(([, v]) => v !== undefined)) as Partial<ConsoleLook>;
}

/** The gap after a prompt: one space unless the prompt is empty or ends with whitespace. */
const gapAfter = (prompt: string | undefined) => (!prompt || /\s$/.test(prompt) ? "" : " ");

/** The key of a line for incremental drawing. */
const lineKey = (l: ScreenLine) => `${l.kind}\u0000${l.prompt ?? ""}\u0000${l.text}`;

/** The most old lines a redraw drops from the top before it draws the whole screen again. */
const MAX_SHIFT = 64;

/**
 * How many lines the drawn screen lost from its top to become the start of the new one.
 *
 * @param drawn - The keys of the lines on the screen.
 * @param next - The keys of the run's screen now.
 * @returns The number of lines to drop, `0` if the screen only grew, `-1` if it has to be drawn again.
 */
export function shiftOf(drawn: string[], next: string[]): number {
  for (let k = 0; k <= Math.min(MAX_SHIFT, drawn.length); k += 1) {
    const rest = drawn.length - k;
    if (rest > next.length) continue;
    let same = true;
    for (let i = 0; i < rest && same; i += 1) same = drawn[k + i] === next[i];
    if (same && (rest > 0 || k === 0 || next.length === 0)) return k;
  }
  return -1;
}

/**
 * Mount a console window.
 *
 * @param doc - The document of the player.
 * @param o - The run, the console, its place and the look.
 * @returns The window; the player puts `el` on its canvas.
 */
export function mountConsole(doc: Document, o: ConsoleWindowOptions): ConsoleWindow {
  const { run, def } = o;
  const id = def.id;
  const look = consoleLook(def, o.look);
  const el = doc.createElement("div");
  el.className = "tbsim__con";
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", def.title ?? id);
  // Focusable from code only: it holds the keyboard while output locks the input line.
  el.tabIndex = -1;
  el.style.setProperty("--con-bg", look.background);
  el.style.setProperty("--con-color", look.color);
  el.style.setProperty("--con-ok", look.ok);
  el.style.setProperty("--con-warn", look.warn);
  el.style.setProperty("--con-err", look.err);
  el.style.setProperty("--con-accent", look.accent);
  el.style.setProperty("--con-caret", look.caret);
  el.style.setProperty("--con-font", `"${look.font.replace(/"/g, "")}", ${FALLBACK_FONTS}`);
  el.style.setProperty("--con-size", `${look.size}px`);

  const screen = doc.createElement("div");
  screen.className = "tbsim__con-screen";
  screen.setAttribute("aria-live", "polite");
  const lines = doc.createElement("div");
  const inputRow = doc.createElement("div");
  inputRow.className = "tbsim__con-input";
  const prompt = doc.createElement("span");
  prompt.className = "tbsim__con-prompt";
  const field = doc.createElement("input");
  field.className = "tbsim__con-field";
  field.type = "text";
  field.autocomplete = "off";
  field.spellcheck = false;
  field.setAttribute("aria-label", `Командная строка: ${def.title ?? id}`);
  inputRow.append(prompt, field);
  screen.append(lines, inputRow);
  el.append(screen);

  let place = o.place;
  let drawnKeys: string[] = [];

  /** One line of the screen as DOM. */
  function lineNode(l: ScreenLine): HTMLElement {
    const div = doc.createElement("div");
    div.className = "tbsim__con-line";
    if (l.kind === "input") {
      const p = doc.createElement("span");
      p.className = "tbsim__con-prompt";
      p.textContent = l.prompt ?? "";
      div.append(p, doc.createTextNode(gapAfter(l.prompt) + l.text));
      return div;
    }
    if (l.kind === "err") div.classList.add("tbsim__con-err");
    for (const seg of parseMarkup(l.text)) {
      if (!seg.styles.length) { div.append(doc.createTextNode(seg.text)); continue; }
      const span = doc.createElement("span");
      span.className = seg.styles.map((s) => `tbsim__con-s-${s}`).join(" ");
      span.textContent = seg.text;
      div.append(span);
    }
    return div;
  }

  const root = () => el.getRootNode() as Document | ShadowRoot;
  const inWindow = () => { const a = root().activeElement; return a === field || a === el; };

  const atBottom = () => screen.scrollHeight - screen.scrollTop - screen.clientHeight < 4;
  const toBottom = () => { screen.scrollTop = screen.scrollHeight; };

  function update(next: ConsolePlacement): void {
    place = next;
    el.style.left = `${place.x}px`;
    el.style.top = `${place.y}px`;
    el.style.width = `${place.w}px`;
    el.style.height = `${place.h}px`;
    const shown = run.isVisible(`console:${id}`) && (place.element === undefined || run.isVisible(place.element));
    el.style.visibility = shown ? "" : "hidden";
    const view = run.consoleView(id);
    if (!view) return;
    const stick = atBottom();
    const hadFocus = inWindow();
    // The screen only grows between clears, and past the line limit loses its oldest lines: drop those, draw the new
    // ones, redraw it all after a clear.
    const keys = view.screen.map(lineKey);
    const shift = shiftOf(drawnKeys, keys);
    if (shift < 0) {
      lines.replaceChildren();
      drawnKeys = [];
    } else {
      for (let i = 0; i < shift; i += 1) lines.firstChild?.remove();
      drawnKeys = drawnKeys.slice(shift);
    }
    for (let i = drawnKeys.length; i < view.screen.length; i += 1) lines.append(lineNode(view.screen[i]));
    const changed = shift !== 0 || keys.length !== drawnKeys.length;
    drawnKeys = keys;
    const editable = place.editable !== false && shown && !run.done();
    // While output is coming the console takes no input: no prompt line (card «идёт вывод»).
    const takes = editable && !view.locked;
    inputRow.style.display = takes ? "" : "none";
    prompt.textContent = view.prompt + gapAfter(view.prompt);
    field.classList.toggle("is-secret", view.secret);
    field.disabled = !takes;
    // The keyboard stays with the console while its input line comes and goes.
    if (hadFocus && takes && root().activeElement !== field) field.focus({ preventScroll: true });
    else if (hadFocus && !takes && editable && root().activeElement !== el) el.focus({ preventScroll: true });
    // New output follows the prompt down unless the participant scrolled up to read; a cleared screen starts over.
    if (changed && (stick || shift < 0)) toBottom();
  }

  const send = (key: ConsoleKey, input?: string): Reaction | null => run.consoleKey(id, key, input);

  field.addEventListener("keydown", (e) => {
    // The console takes the keyboard: nothing typed here reaches the scene's bindings or menus.
    e.stopPropagation();
    if (e.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (e.key === "Enter") {
      e.preventDefault();
      const line = field.value;
      field.value = "";
      const r = run.sendLine(id, line);
      if (r) o.react(r);
      toBottom();
      return;
    }
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const r = send(e.key);
      if (r?.kind === "recall") field.value = r.text;
      if (r) o.react(r);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      if (!e.shiftKey && (def.completion ?? "off") !== "off") {
        const r = send("Tab", field.value);
        if (r?.kind === "complete") field.value = r.text;
        if (r) o.react(r);
        toBottom();
        return;
      }
      // Without completion Tab is a step of the scene's order; Shift+Tab always is.
      const r = run.key(e.shiftKey ? "Shift+Tab" : "Tab");
      if (r.kind !== "none") o.react(r);
      return;
    }
    if (ctrl && (e.code === "KeyC" || e.key === "c")) {
      // A selection on the screen is copied as usual; otherwise Ctrl+C interrupts.
      const sel = doc.getSelection?.();
      if ((sel && !sel.isCollapsed) || field.selectionStart !== field.selectionEnd) return;
      e.preventDefault();
      const r = send("Ctrl+C", field.value);
      field.value = "";
      if (r) o.react(r);
      toBottom();
      return;
    }
    if (ctrl && (e.code === "KeyL" || e.key === "l")) {
      e.preventDefault();
      const r = send("Ctrl+L");
      if (r) o.react(r);
    }
  });
  // While output locks the input line the window takes the keys: only Ctrl+C means anything then.
  el.addEventListener("keydown", (e) => {
    if (e.target !== el) return;
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && (e.code === "KeyC" || e.key === "c")) {
      const sel = doc.getSelection?.();
      if (sel && !sel.isCollapsed) return;
      e.preventDefault();
      const r = send("Ctrl+C");
      if (r) o.react(r);
    } else if (e.key === "Tab") {
      e.preventDefault();
    }
  });
  // Typing brings the screen back to the prompt.
  field.addEventListener("input", toBottom);
  field.addEventListener("focus", () => run.focusConsole(id));
  // A click on the window puts the caret into it; it never reaches the zones under it (not a miss).
  for (const type of ["click", "dblclick", "contextmenu", "mousedown", "mouseup"] as const) {
    el.addEventListener(type, (e) => {
      e.stopPropagation();
      if (type === "contextmenu") e.preventDefault();
    });
  }
  el.addEventListener("click", () => {
    const sel = doc.getSelection?.();
    if (sel && !sel.isCollapsed) return;
    if (!field.disabled) field.focus();
    else if (place.editable !== false) el.focus();
    run.focusConsole(id);
  });

  update(place);
  toBottom();

  return {
    el,
    update,
    focus() {
      if (!el.isConnected || el.style.visibility === "hidden" || place.editable === false) return;
      (field.disabled ? el : field).focus({ preventScroll: true });
    },
    hasFocus: inWindow,
    destroy() {
      el.remove();
    },
  };
}
