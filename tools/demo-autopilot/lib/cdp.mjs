/**
 * @module demo/lib/cdp
 * @description A minimal Chrome DevTools Protocol driver without dependencies (Node 22+: global WebSocket and fetch).
 * Launches a visible Chrome or Edge with its own profile, attaches to the page and imitates a person: real mouse and
 * keyboard events, a visible cursor, smooth pointer moves, file drops from disk, a caption plate for recordings.
 */
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FIND } from "./find.mjs";

/** Browsers looked for, in order. */
const BROWSERS = [
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
];

/**
 * Sleeps.
 *
 * @param {number} ms - Milliseconds.
 * @returns {Promise<void>}
 */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The cursor drawn over the page: the audience sees where the "hand" is and when it clicks. */
const CURSOR_SCRIPT = `(() => {
  if (window.__demoCursor) return;
  const mk = () => {
    if (!document.body || document.getElementById('__demo_cursor')) return;
    const c = document.createElement('div');
    c.id = '__demo_cursor';
    c.style.cssText = 'position:fixed;left:-50px;top:-50px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;'
      + 'background:rgba(119,0,255,.35);border:2px solid #7700ff;pointer-events:none;z-index:2147483647;transition:transform .12s';
    document.documentElement.appendChild(c);
  };
  window.__demoCursor = {
    at: { x: -50, y: -50 },
    move(x, y) {
      mk(); this.at = { x, y };
      const c = document.getElementById('__demo_cursor'); if (c) { c.style.left = x + 'px'; c.style.top = y + 'px'; }
    },
    press(on) {
      const c = document.getElementById('__demo_cursor'); if (c) c.style.transform = on ? 'scale(.6)' : 'scale(1)';
      if (on && window.__demoCaption) window.__demoCaption.avoid(this.at.x, this.at.y);
    },
  };
  document.addEventListener('DOMContentLoaded', mk);
})();`;

/**
 * The caption plate drawn over the page for a viewing without the presenter: the step and the presenter's words.
 * It lets clicks through and starts at the bottom edge with every new caption; when a press lands under it, it moves
 * to the other edge, so the place an action happens in is not hidden (a pointer only passing under it moves nothing).
 *
 * @param {{ head: string, lines: string[], edge: "bottom"|"top" }} c - The caption.
 * @returns {string} A script for the page.
 */
const captionScript = (c) => `(() => {
  const c = ${JSON.stringify(c)};
  const esc = (s) => s.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  let edge = c.edge;
  const place = (el) => {
    el.style.top = edge === 'top' ? '24px' : 'auto';
    el.style.bottom = edge === 'bottom' ? '24px' : 'auto';
  };
  const mk = () => {
    if (!document.body) return;
    let el = document.getElementById('__demo_caption');
    if (!el) {
      el = document.createElement('div');
      el.id = '__demo_caption';
      el.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);max-width:min(960px,calc(100vw - 96px));'
        + 'padding:14px 20px;border-radius:12px;background:rgba(18,16,28,.86);color:#fff;pointer-events:none;'
        + 'z-index:2147483646;font:16px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.35)';
      document.documentElement.appendChild(el);
    }
    el.innerHTML = '<div style="font-weight:600;font-size:13px;letter-spacing:.02em;color:#c9a8ff;margin-bottom:4px">'
      + esc(c.head) + '</div>' + c.lines.map((l, i) => '<div style="font-size:18px' + (i ? ';margin-top:6px' : '')
      + '">' + esc(l) + '</div>').join('');
    place(el);
  };
  window.__demoCaption = {
    edge,
    avoid(x, y) {
      const el = document.getElementById('__demo_caption');
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (x > r.left - 40 && x < r.right + 40 && y > r.top - 40 && y < r.bottom + 40) {
        edge = this.edge = edge === 'top' ? 'bottom' : 'top';
        place(el);
      }
    },
  };
  if (document.body) mk(); else document.addEventListener('DOMContentLoaded', mk);
})();`;

/**
 * A connection to one page target.
 */
export class Page {
  /**
   * @param {WebSocket} ws - The target's socket.
   * @param {{ pace: number }} opts - Pace multiplier: 1 — a person's speed, 0 — as fast as possible.
   */
  constructor(ws, opts) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.listeners = [];
    this.pace = opts.pace;
    this.mouse = { x: 400, y: 300 };
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} ${msg.error.data ?? ""}`));
        else resolve(msg.result);
      } else if (msg.method) {
        for (const l of this.listeners) l(msg);
      }
    });
  }

  /**
   * Sends a protocol command.
   *
   * @param {string} method - The method.
   * @param {object} [params] - Its parameters.
   * @returns {Promise<any>} The result.
   */
  send(method, params = {}) {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  /**
   * A pause scaled by the pace.
   *
   * @param {number} ms - Milliseconds at a person's pace.
   */
  async beat(ms) {
    if (this.pace > 0) await sleep(ms * this.pace);
  }

  /**
   * Evaluates an expression in the page.
   *
   * @param {string|Function} fn - An expression, or a function called with `args`.
   * @param {...any} args - Arguments, JSON-serialisable.
   * @returns {Promise<any>} The value.
   */
  async eval(fn, ...args) {
    const expression = typeof fn === "function" ? `(${fn})(...${JSON.stringify(args)})` : fn;
    const r = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`page error: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`);
    return r.result.value;
  }

  /**
   * Waits until a page function returns a truthy value.
   *
   * @param {Function} fn - The function.
   * @param {any[]} args - Its arguments.
   * @param {{ timeout?: number, what?: string }} [o] - Timeout and what is waited for, for the error.
   * @returns {Promise<any>} The value.
   */
  async waitFor(fn, args = [], o = {}) {
    const until = Date.now() + (o.timeout ?? 15000);
    let last;
    while (Date.now() < until) {
      try {
        last = await this.eval(fn, ...args);
        if (last) return last;
      } catch (e) {
        last = e.message;
      }
      await sleep(150);
    }
    throw new Error(`не дождался: ${o.what ?? "условия"}${typeof last === "string" ? ` (${last})` : ""}`);
  }

  /** Navigates and waits for the load. */
  async goto(url) {
    await this.send("Page.navigate", { url });
    await sleep(500);
    await this.waitFor(() => document.readyState === "complete", [], { what: "загрузки страницы" });
  }

  /**
   * Moves the pointer smoothly, as a hand does.
   *
   * @param {number} x - Client x.
   * @param {number} y - Client y.
   * @param {{ buttons?: number }} [o] - Held buttons, for a drag.
   */
  async moveTo(x, y, o = {}) {
    const from = { ...this.mouse };
    const dist = Math.hypot(x - from.x, y - from.y);
    const steps = this.pace > 0 ? Math.max(4, Math.min(40, Math.round(dist / 25))) : 1;
    for (let i = 1; i <= steps; i += 1) {
      const t = i / steps;
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const px = from.x + (x - from.x) * e;
      const py = from.y + (y - from.y) * e;
      await this.send("Input.dispatchMouseEvent", {
        type: "mouseMoved", x: px, y: py, buttons: o.buttons ?? 0, button: o.buttons ? "left" : "none",
      });
      await this.eval(`window.__demoCursor && window.__demoCursor.move(${px}, ${py})`);
      if (this.pace > 0) await sleep(12 * this.pace);
    }
    this.mouse = { x, y };
  }

  /**
   * Clicks at a point.
   *
   * @param {number} x - Client x.
   * @param {number} y - Client y.
   * @param {{ button?: "left"|"right", count?: number }} [o] - The button, the click count.
   */
  async clickAt(x, y, o = {}) {
    const button = o.button ?? "left";
    const buttons = button === "right" ? 2 : 1;
    await this.moveTo(x, y);
    await this.beat(180);
    const count = o.count ?? 1;
    for (let c = 1; c <= count; c += 1) {
      await this.eval("window.__demoCursor && window.__demoCursor.press(true)");
      await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons, clickCount: c });
      await sleep(60);
      await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: c });
      await this.eval("window.__demoCursor && window.__demoCursor.press(false)");
    }
    await this.beat(250);
  }

  /**
   * Drags with the left button held, from one point to another.
   */
  async drag(x1, y1, x2, y2) {
    await this.moveTo(x1, y1);
    await this.beat(150);
    await this.eval("window.__demoCursor && window.__demoCursor.press(true)");
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", buttons: 1, clickCount: 1 });
    const pace = this.pace;
    if (pace === 0) this.pace = 0.01;
    await this.moveTo(x2, y2, { buttons: 1 });
    this.pace = pace;
    // The canvas takes the drawn frame from its state on the next frame: release only after it has been drawn.
    await sleep(80);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", buttons: 0, clickCount: 1 });
    await this.eval("window.__demoCursor && window.__demoCursor.press(false)");
    await this.beat(250);
  }

  /**
   * Types text into the focused field, one character at a time at a person's pace.
   *
   * @param {string} text - The text.
   */
  async type(text) {
    if (this.pace === 0) {
      await this.send("Input.insertText", { text });
      return;
    }
    for (const ch of text) {
      await this.send("Input.insertText", { text: ch });
      await sleep(45 * this.pace);
    }
  }

  /**
   * Presses a key, optionally with modifiers.
   *
   * @param {string} key - The key, as `KeyboardEvent.key`: "Enter", "Escape", "Tab", "Delete", the arrows,
   * "PageUp", "PageDown", "Home", "End", "r".
   * @param {{ ctrl?: boolean, shift?: boolean, alt?: boolean }} [m] - Modifiers.
   */
  async press(key, m = {}) {
    const modifiers = (m.alt ? 1 : 0) | (m.ctrl ? 2 : 0) | (m.shift ? 8 : 0);
    const named = {
      Enter: { code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
      Escape: { code: "Escape", windowsVirtualKeyCode: 27 },
      Delete: { code: "Delete", windowsVirtualKeyCode: 46 },
      Tab: { code: "Tab", windowsVirtualKeyCode: 9 },
      ArrowLeft: { code: "ArrowLeft", windowsVirtualKeyCode: 37 },
      ArrowUp: { code: "ArrowUp", windowsVirtualKeyCode: 38 },
      ArrowRight: { code: "ArrowRight", windowsVirtualKeyCode: 39 },
      ArrowDown: { code: "ArrowDown", windowsVirtualKeyCode: 40 },
      PageUp: { code: "PageUp", windowsVirtualKeyCode: 33 },
      PageDown: { code: "PageDown", windowsVirtualKeyCode: 34 },
      End: { code: "End", windowsVirtualKeyCode: 35 },
      Home: { code: "Home", windowsVirtualKeyCode: 36 },
    }[key];
    const upper = key.length === 1 ? key.toUpperCase() : key;
    const info = named ?? { code: `Key${upper}`, windowsVirtualKeyCode: upper.charCodeAt(0), text: modifiers & 2 ? undefined : key };
    await this.send("Input.dispatchKeyEvent", { type: info.text ? "keyDown" : "rawKeyDown", key, modifiers, ...info });
    await this.send("Input.dispatchKeyEvent", { type: "keyUp", key, modifiers, code: info.code, windowsVirtualKeyCode: info.windowsVirtualKeyCode });
    await this.beat(200);
  }

  /**
   * Drops files from disk at a point, as a drag from the file manager does.
   *
   * @param {number} x - Client x.
   * @param {number} y - Client y.
   * @param {string[]} files - Absolute paths.
   */
  async dropFiles(x, y, files) {
    await this.moveTo(x, y);
    const data = { items: [], files, dragOperationsMask: 1 };
    await this.send("Input.dispatchDragEvent", { type: "dragEnter", x, y, data });
    await this.beat(300);
    await this.send("Input.dispatchDragEvent", { type: "dragOver", x, y, data });
    await this.beat(400);
    await this.send("Input.dispatchDragEvent", { type: "drop", x, y, data });
    await this.beat(300);
  }

  /**
   * Shows a caption plate over the page, kept across the page's navigations until the next caption replaces it.
   *
   * @param {{ head: string, lines: string[] }} c - The heading line and the lines under it.
   */
  async caption(c) {
    const source = captionScript({ head: c.head, lines: c.lines, edge: "bottom" });
    if (this.captionScriptId) {
      await this.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.captionScriptId }).catch(() => {});
    }
    this.captionScriptId = (await this.send("Page.addScriptToEvaluateOnNewDocument", { source })).identifier;
    await this.eval(source).catch(() => {});
  }

  /** Takes the drawn cursor and the caption off the page: once the script is done, the page is the person's again. */
  async hideCursor() {
    if (this.captionScriptId) {
      await this.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.captionScriptId }).catch(() => {});
      this.captionScriptId = null;
    }
    await this.eval(`(() => {
      document.getElementById('__demo_cursor')?.remove();
      window.__demoCursor = { move() {}, press() {} };
      document.getElementById('__demo_caption')?.remove();
      window.__demoCaption = undefined;
    })()`).catch(() => {});
  }

  /**
   * Moves the browser window onto a monitor and maximises it there.
   *
   * @param {{ x: number, y: number, w: number, h: number }} sc - The monitor's bounds.
   */
  async placeOn(sc) {
    const { windowId } = await this.send("Browser.getWindowForTarget");
    await this.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "normal" } });
    await this.send("Browser.setWindowBounds", { windowId, bounds: { left: sc.x + 40, top: sc.y + 40, width: Math.min(1600, sc.w - 80), height: Math.min(900, sc.h - 80) } });
    await sleep(300);
    await this.send("Browser.setWindowBounds", { windowId, bounds: { windowState: "maximized" } });
    await sleep(500);
  }

  /**
   * Waits for an element and returns its frame (see {@link FIND} for the spec).
   *
   * @param {object} spec - What to find.
   * @param {number} [timeout] - How long to wait, ms.
   * @returns {Promise<{x:number,y:number,w:number,h:number,cx:number,cy:number}>}
   */
  find(spec, timeout = 15000) {
    return this.waitFor(FIND, [spec], { timeout, what: describe(spec) });
  }

  /** Whether an element is on the page now. */
  async has(spec) {
    return !!(await this.eval(FIND, spec));
  }

  /**
   * Finds an element and clicks its centre.
   *
   * @param {object} spec - What to find.
   * @param {{ button?: "left"|"right", count?: number, timeout?: number }} [o] - The click.
   */
  async click(spec, o = {}) {
    let r = await this.find(spec, o.timeout);
    // A notification may lie over the target (toasts stack in the corner, over the bottom of a side panel): a click
    // there would hit the toast, so wait for it to go.
    const covered = (q) => this.eval(([x, y]) => !!document.elementFromPoint(x, y)?.closest(".ou-toast"), [q.cx, q.cy]);
    for (let i = 0; i < 40 && (await covered(r)); i += 1) {
      await sleep(250);
      r = await this.find(spec, o.timeout);
    }
    await this.clickAt(r.cx, r.cy, o);
    return r;
  }

  /**
   * Clicks a field and types into it, replacing what it holds.
   *
   * @param {object} spec - The field.
   * @param {string} text - The text.
   */
  async fill(spec, text) {
    await this.click(spec);
    await this.press("a", { ctrl: true });
    await this.press("Delete");
    await this.type(text);
  }

  /**
   * Saves a screenshot.
   *
   * @param {string} file - Where to.
   */
  async screenshot(file) {
    const r = await this.send("Page.captureScreenshot", { format: "png" });
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(r.data, "base64"));
  }
}

/**
 * Draws numbered frames over the page, for an illustration; called with an empty list, takes them away.
 * Runs inside the page through `Page.eval`.
 *
 * @param {{x:number,y:number,w:number,h:number,n?:string}[]} frames - Client frames with their numbers.
 */
export function drawMarks(frames) {
  document.getElementById("__guide_marks")?.remove();
  if (!frames.length) return;
  const host = document.createElement("div");
  host.id = "__guide_marks";
  host.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647";
  for (const f of frames) {
    const box = document.createElement("div");
    const pad = 3;
    const x = Math.max(2, f.x - pad);
    const y = Math.max(2, f.y - pad);
    const w = Math.min(innerWidth - 2, f.x + f.w + pad) - x;
    const h = Math.min(innerHeight - 2, f.y + f.h + pad) - y;
    box.style.cssText = `position:absolute;box-sizing:border-box;left:${x}px;top:${y}px;width:${w}px;height:${h}px;border:3px solid #e5322d;border-radius:6px`;
    host.append(box);
    if (!f.n) continue;
    const tag = document.createElement("div");
    tag.textContent = f.n;
    // The number sits on the left border, or on the right one when the frame touches the window's left edge.
    const left = x > 16 ? x - 13 : x + 4;
    const top = y > 16 ? y - 13 : y + 4;
    tag.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:26px;height:26px;border-radius:50%;background:#e5322d;color:#fff;font:700 15px/26px Arial,sans-serif;text-align:center`;
    host.append(tag);
  }
  document.documentElement.append(host);
}

/**
 * The monitors of this computer, Windows only: their bounds in the coordinates the browser window uses.
 *
 * @returns {{ name: string, primary: boolean, x: number, y: number, w: number, h: number }[]}
 */
export function screens() {
  try {
    const out = execFileSync("powershell", ["-NoProfile", "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::AllScreens | % { '{0};{1};{2};{3};{4};{5}' -f $_.DeviceName,$_.Primary,$_.Bounds.X,$_.Bounds.Y,$_.Bounds.Width,$_.Bounds.Height }"],
    { encoding: "utf8" });
    return out.trim().split(/\r?\n/).map((l) => {
      const [name, primary, x, y, w, h] = l.trim().split(";");
      return { name, primary: primary === "True", x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
    });
  } catch {
    return [];
  }
}

/**
 * Words for an element spec, for errors.
 *
 * @param {object} spec - The spec.
 * @returns {string}
 */
export function describe(spec) {
  const parts = [];
  if (spec.role) parts.push(spec.role);
  if (spec.text) parts.push(`«${spec.text}»`);
  if (spec.label) parts.push(`с подписью «${spec.label}»`);
  if (spec.sel) parts.push(spec.sel);
  if (spec.within) parts.push(`внутри ${spec.within}`);
  return parts.join(" ");
}

/**
 * Starts the browser, or attaches to one already started by an earlier run, and connects to its page.
 *
 * @param {{ port: number, profile: string, width: number, height: number, pace: number, url: string }} o - Options.
 * @returns {Promise<Page>} The page.
 */
export async function openBrowser(o) {
  let targets = await fetchTargets(o.port);
  if (targets && !(await ownsPort(o.profile, o.port))) {
    // Another program (another script, a test browser) listens on this port: driving its pages would be wrong.
    throw new Error(`порт ${o.port} занят чужим браузером; закройте его или запустите с --port <другой>`);
  }
  if (!targets) {
    const exe = BROWSERS.find((b) => existsSync(b));
    if (!exe) throw new Error("не найден Chrome или Edge");
    mkdirSync(o.profile, { recursive: true });
    const child = spawn(exe, [
      `--remote-debugging-port=${o.port}`, `--user-data-dir=${o.profile}`, `--window-size=${o.width},${o.height}`,
      ...(o.screen ? [`--window-position=${o.screen.x + 40},${o.screen.y + 40}`] : []),
      ...(o.headless ? ["--headless=new", "--hide-scrollbars"] : []),
      ...(o.zoom && o.zoom !== 1 ? [`--force-device-scale-factor=${o.zoom}`] : []),
      "--no-first-run", "--no-default-browser-check", "--disable-features=Translate",
      // A window covered by another one must keep drawing: the canvas drags of the editor wait for frames.
      "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", o.url,
    ], { detached: true, stdio: "ignore" });
    child.unref();
    for (let i = 0; i < 50 && !targets; i += 1) {
      await sleep(200);
      targets = await fetchTargets(o.port);
    }
    if (!targets) throw new Error("браузер не открыл порт отладки");
    // Chrome does not always write DevToolsActivePort for a fixed port: remember the browser socket ourselves.
    const v = await (await fetch(`http://127.0.0.1:${o.port}/json/version`)).json();
    writeFileSync(path.join(o.profile, MARKER), `${o.port}\n${new URL(v.webSocketDebuggerUrl).pathname}\n`);
  }
  const fits = (t) => t.type === "page" && /^(https?:|about:)/.test(t.url) && (!o.pick || o.pick(t));
  // A browser of an earlier run may hold only tabs the script does not want here (the editor): open a fresh one.
  if (!targets.some(fits)) await fetch(`http://127.0.0.1:${o.port}/json/new?${encodeURIComponent(o.url)}`, { method: "PUT" });
  const page = await attach(o.port, o.pace, fits);
  if (o.screen && !o.headless) await page.placeOn(o.screen);
  return page;
}

/**
 * Connects to a page of the browser that a predicate picks; waits for it to appear (a tab the app opens itself).
 *
 * @param {number} port - The debugging port.
 * @param {number} pace - The pace multiplier.
 * @param {(t: {url: string, id: string}) => boolean} pick - Which page.
 * @param {number} [timeout] - How long to wait for it, ms.
 * @returns {Promise<Page>} The page.
 */
export async function attach(port, pace, pick, timeout = 15000) {
  let page;
  const until = Date.now() + timeout;
  while (!page && Date.now() < until) {
    const targets = (await fetchTargets(port)) ?? [];
    page = targets.find((t) => t.type === "page" && pick(t));
    if (!page) await sleep(200);
  }
  if (!page) throw new Error("не нашёл нужную вкладку браузера");
  await fetch(`http://127.0.0.1:${port}/json/activate/${page.id}`);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const p = new Page(ws, { pace });
  p.targetId = page.id;
  await p.send("Page.enable");
  await p.send("Runtime.enable");
  // A window covered by another one counts as hidden for Chrome: it stops drawing frames, and a drag, which waits
  // for them, hangs. The tab keeps thinking it is in focus and visible while the autopilot drives it.
  await p.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  await p.send("Page.addScriptToEvaluateOnNewDocument", { source: CURSOR_SCRIPT });
  await p.eval(CURSOR_SCRIPT);
  return p;
}

/**
 * Whether the browser listening on a port is the one started with this profile: Chrome writes its port and the path
 * of its browser socket into `DevToolsActivePort` of the profile folder, and the browser on the port reports the
 * same socket; when Chrome writes no such file, the autopilot keeps the same two lines in its own file there. A file
 * left by a closed browser does not match a stranger that took the port since.
 *
 * @param {string} profile - The profile folder.
 * @param {number} port - The debugging port.
 * @returns {Promise<boolean>}
 */
async function ownsPort(profile, port) {
  for (const file of ["DevToolsActivePort", MARKER]) if (await socketMatches(path.join(profile, file), port)) return true;
  return false;
}

/** The file an autopilot writes into the profile folder with the port and the socket of the browser it started. */
const MARKER = "demo-autopilot-port";

/**
 * Whether a port file (two lines: the port, the browser socket path) names the browser listening on the port.
 *
 * @param {string} file - The file.
 * @param {number} port - The debugging port.
 * @returns {Promise<boolean>}
 */
async function socketMatches(file, port) {
  try {
    const [p, socket] = readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim());
    const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    return p === String(port) && !!socket && String(v.webSocketDebuggerUrl ?? "").endsWith(socket);
  } catch {
    return false;
  }
}

/**
 * The page targets of the browser on a port, or `null` when nothing listens there.
 *
 * @param {number} port - The debugging port.
 * @returns {Promise<any[]|null>}
 */
async function fetchTargets(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/json/list`);
    return await r.json();
  } catch {
    return null;
  }
}
