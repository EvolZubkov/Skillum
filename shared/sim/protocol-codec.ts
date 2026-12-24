/**
 * @module shared/sim/protocol-codec
 *
 * The run protocol in a form the LMS report can carry.
 *
 * Owner requirement 2026-10-08: everything the analytics takes from telemetry and from a web run
 * must also reach the LMS and come back with its report export. The run protocol is what scenes,
 * typical errors and the miss map are built from, so it travels as `sim_<questionId>_<n>`
 * pseudo-interactions next to `scale_*` and `var_*`.
 *
 * Only the INPUTS of the run are written: actions and refusals by id, misses by coordinates,
 * committed values, «Я закончил», exit and timeout, each with its time. Entering scenes, hints and goals are
 * derived by the engine, and the import restores them by replaying the inputs against the scenario
 * (`replayRun`) — the same way the server already re-derives a web run. This keeps the protocol
 * several times shorter than the full event list.
 *
 * Text form (`docs/specs/sim-scenario/result-format.md`, section 5): `<version>;<event>;<event>;…`,
 * where an event is a letter, its payload and `@<time>` — milliseconds since the previous written
 * event, base 36:
 *
 * - `a<id>` — action by the pointer, `b<id>` — refused action by the pointer;
 * - `A<id>`, `B<id>` — the same from the keyboard: a key binding, a zone from the keyboard
 *   (version 3);
 * - `i<menu>/<item>`, `I<menu>/<item>` — a menu item done by the pointer and from the keyboard;
 *   `j<menu>/<item>`, `J<menu>/<item>` — refused (version 3);
 * - `m<x>,<y>` — miss at stage coordinates;
 * - `v<field>=<value>` — committed value, typed or chosen; `p<field>=<value>` — pasted;
 *   `q<field>=<value>` — chosen with a key: Space on a check box, an arrow in a choice (version 3).
 *   A check box writes `true` / `false`, a choice — its option's value;
 * - `k<key>=<target>` — a focus step: the key and where focus went (`zone:<id>`, `field:<field>`,
 *   `menu:<menu>/<item>`; empty — nowhere) (version 3);
 * - `l<menu>/<item>`, `L<menu>/<item>` — a menu level opened by the pointer and from the keyboard;
 *   an empty item — the root of the menu: the bar highlighted by Alt or F10, a context menu, then
 *   with `=<object>` it was opened on (version 3);
 * - `c<menu>`, `C<menu>` — menu levels closed by the pointer and from the keyboard: the menu of the
 *   place — everything, the menu of the top level — that level (version 3);
 * - `h` — the participant closed the hint (version 3);
 * - `r<console>=<line>` — a line sent to a console; its mode, branch, error, new mode and step the replay
 *   restores (version 4);
 * - `n<console>=<line>` — the answer to a console prompt; `n<console>#<branch>` — the answer to a secret prompt,
 *   its branch only (decision 138); `N<console>` — the prompt cancelled by Ctrl+C (version 4);
 * - `u<console>=<key>` — a console key that sends no line: `U` ↑, `D` ↓, `T` Tab, `L` Ctrl+L, `C` Ctrl+C
 *   (version 4);
 * - `s<element>=<to>,<length>,<way>` — a series of scrolling: the element, the position it ended at and the path, in
 *   panorama pixels in base 36, and the way: `w` the wheel, `b` the bar, `k` the keys (version 5, step 10);
 * - `d` — «Я закончил» (research scenarios, version 2);
 * - `x` — exit, `o` — timeout;
 * - `z` — the end of the run, last: its time makes the duration, which a replay cannot know (the
 *   run ends after its last input — on the goal screen, or later on exit).
 *
 * Versions. A protocol without letters of versions 2 and 3 is written as version 1, with `d` and
 * without letters of version 3 — as version 2, with letters of version 3 — as version 3, with console
 * letters — as version 4, with scrolling — as version 5: a protocol is written in the oldest version that can carry it. The decoder
 * reads all five; a letter of a newer version in an older string marks damage, and the string is
 * rejected.
 *
 * Ids, fields and values are escaped: `%`, `;`, `@`, `=`, `,`, `~`, `/` and whitespace become
 * `%XX`. Whitespace matters because the report parser trims cells, and a chunk boundary may fall
 * on it; `/` separates a menu and its item in version 3.
 *
 * Chunks. The string is cut into chunks of {@link CHUNK_SIZE} characters, each prefixed with `~`:
 * a cell of digits alone could otherwise be read back as a number and lose its leading zeros.
 * A protocol longer than {@link MAX_CHUNKS} chunks is not written at all — a cut protocol cannot
 * be replayed, and the outcome and counts still travel in the question's own interaction.
 *
 * Pure and framework-free: the package gets it through the `TBTemplate` bundle.
 */
import type { ConsoleKey, ScrollVia, SimEvent } from "./contract";

/** Newest format version, the first field of the encoded string. */
export const PROTOCOL_CODEC_VERSION = 5;
/** The version of scrolling (step 10). */
const SCROLL_VERSION = 5;
/** Ways of scrolling by their letter in `s<element>=<to>,<length>,<way>`. */
const SCROLL_WAYS: Record<string, ScrollVia> = { w: "wheel", b: "bar", k: "key" };
const WAY_LETTERS = new Map(Object.entries(SCROLL_WAYS).map(([letter, via]) => [via, letter]));
/** The version of the console letters (stage К1). */
const CONSOLE_VERSION = 4;
/** Console keys by their letter in `u<console>=<key>`. */
const CONSOLE_KEYS: Record<string, ConsoleKey> = { U: "ArrowUp", D: "ArrowDown", T: "Tab", L: "Ctrl+L", C: "Ctrl+C" };
const KEY_LETTERS = new Map(Object.entries(CONSOLE_KEYS).map(([letter, key]) => [key, letter]));
/** The version written when nothing newer is in the protocol. */
const PLAIN_VERSION = 1;
/** The version of «Я закончил». */
const DECLARE_VERSION = 2;
/**
 * Characters of protocol per pseudo-interaction, without the `~` marker.
 *
 * SCORM 2004 4th Edition, RTE 4.2.9: `cmi.interactions.n.learner_response` of type `other` is a
 * `characterstring` with a smallest permitted maximum (SPM) of 4000 characters — the length every
 * conformant LMS must keep. The `~` marker is part of the response, so the payload is one less.
 */
export const CHUNK_SIZE = 3999;
/**
 * The most chunks one run may take; a longer protocol is not written.
 *
 * `cmi.interactions` has an SPM of 250 entries for the WHOLE attempt — questions, scales,
 * indicators and service blocks share it. Ten chunks (about 40 000 characters, thousands of input
 * events) leave that budget to the rest of the test.
 */
export const MAX_CHUNKS = 10;
/** Prefix of the pseudo-interaction ids: `sim_<questionId>_<n>`, `n` from 1. */
export const SIM_PROTOCOL_PREFIX = "sim_";

const CHUNK_MARK = "~";

/** An input event of the protocol — what a replay needs; a series of scrolling without `from`, which the replay knows. */
export type ProtocolInput = Extract<SimEvent, {
  type: "action" | "blocked" | "miss" | "value" | "declare" | "exit" | "timeout" | "focus" | "menu" | "hintclose"
    | "command" | "answer" | "consolekey";
}> | Omit<Extract<SimEvent, { type: "scroll" }>, "from">;

/** A decoded protocol. */
export interface DecodedProtocol {
  events: ProtocolInput[];
  /** Duration of the run, ms; `null` — the end marker was not written. */
  durationMs: number | null;
}

/** `%XX` for a Latin-1 character, `%uXXXX` beyond it (Unicode whitespace). */
function escape(text: string): string {
  return String(text).replace(/[%;@=,~/\s]/g, (ch) => {
    const code = ch.charCodeAt(0);
    return code > 0xff ? `%u${code.toString(16).padStart(4, "0")}` : `%${code.toString(16).padStart(2, "0")}`;
  });
}

function unescape(text: string): string {
  return text.replace(/%u([0-9a-f]{4})|%([0-9a-f]{2})/gi, (_, wide: string | undefined, hex: string | undefined) =>
    String.fromCharCode(parseInt((wide ?? hex) as string, 16)));
}

/**
 * Encode the inputs of a protocol.
 *
 * @param events The full protocol of a run, as the engine wrote it.
 * @param durationMs Duration of the run (`SimResult.durationMs`); written as the end marker.
 * @returns The encoded string; an empty string when there is nothing to write.
 */
export function encodeProtocol(events: readonly SimEvent[] | null | undefined, durationMs?: number | null): string {
  if (!Array.isArray(events)) return "";
  const parts: string[] = [];
  let last = 0;
  let version = PLAIN_VERSION;
  const needs = (v: number) => { version = Math.max(version, v); };
  for (const event of events) {
    if (!event || typeof event.t !== "number") continue;
    let body: string;
    switch (event.type) {
      case "action":
      case "blocked": {
        const keyboard = event.via === "keyboard";
        if (keyboard || event.menu !== undefined) needs(3);
        const letter = event.menu !== undefined ? (event.type === "action" ? "i" : "j") : event.type === "action" ? "a" : "b";
        const what = event.menu !== undefined ? `${escape(event.menu)}/${escape(event.id)}` : escape(event.id);
        body = `${keyboard ? letter.toUpperCase() : letter}${what}`;
        break;
      }
      case "miss": body = `m${escape(String(event.x))},${escape(String(event.y))}`; break;
      case "value": {
        const letter = event.via === "paste" ? "p" : event.via === "key" ? "q" : "v";
        if (letter !== "v") needs(3);
        body = `${letter}${escape(event.field)}=${escape(event.value)}`;
        break;
      }
      case "focus": body = `k${escape(event.key)}=${escape(event.target ?? "")}`; needs(3); break;
      case "menu": {
        const keyboard = event.via === "keyboard";
        needs(3);
        if (event.open) {
          const on = event.on !== undefined ? `=${escape(event.on)}` : "";
          body = `${keyboard ? "L" : "l"}${escape(event.menu)}/${escape(event.item ?? "")}${on}`;
        } else body = `${keyboard ? "C" : "c"}${escape(event.menu)}`;
        break;
      }
      case "hintclose": body = "h"; needs(3); break;
      case "command": body = `r${escape(event.console)}=${escape(event.line)}`; needs(CONSOLE_VERSION); break;
      case "answer":
        needs(CONSOLE_VERSION);
        if (event.cancelled) body = `N${escape(event.console)}`;
        else if (event.line === undefined) body = `n${escape(event.console)}#${event.branch ?? -1}`;
        else body = `n${escape(event.console)}=${escape(event.line)}`;
        break;
      case "consolekey": {
        const letter = KEY_LETTERS.get(event.key);
        if (letter === undefined) continue;
        body = `u${escape(event.console)}=${letter}`;
        needs(CONSOLE_VERSION);
        break;
      }
      case "scroll": {
        const way = WAY_LETTERS.get(event.via);
        if (way === undefined) continue;
        body = `s${escape(event.element)}=${Math.round(event.to).toString(36)},${Math.round(event.length).toString(36)},${way}`;
        needs(SCROLL_VERSION);
        break;
      }
      case "declare": body = "d"; needs(DECLARE_VERSION); break;
      case "exit": body = "x"; break;
      case "timeout": body = "o"; break;
      default: continue;
    }
    const t = Math.max(0, Math.round(event.t));
    parts.push(`${body}@${Math.max(0, t - last).toString(36)}`);
    last = Math.max(last, t);
  }
  if (parts.length === 0) return "";
  if (typeof durationMs === "number" && Number.isFinite(durationMs) && durationMs >= 0) {
    parts.push(`z@${Math.max(0, Math.round(durationMs) - last).toString(36)}`);
  }
  return `${version};${parts.join(";")}`;
}

/**
 * Decode an encoded protocol back into input events.
 *
 * Scene names are not carried — the replay knows the scene itself — so the decoded events have an
 * empty `scene`.
 *
 * @param encoded The string {@link encodeProtocol} produced.
 * @returns The input events in order and the duration, or `null` when the string is not a
 *   protocol of a known version or is damaged: a partly read protocol would replay into a
 *   different run.
 */
export function decodeProtocol(encoded: string | null | undefined): DecodedProtocol | null {
  if (typeof encoded !== "string" || encoded === "") return null;
  const [head, ...items] = encoded.split(";");
  const version = /^[1-9]$/.test(head) ? Number(head) : NaN;
  if (!(version >= PLAIN_VERSION && version <= PROTOCOL_CODEC_VERSION)) return null;
  const out: ProtocolInput[] = [];
  let durationMs: number | null = null;
  let t = 0;
  for (const item of items) {
    // The end marker closes the protocol: nothing may follow it.
    if (durationMs !== null) return null;
    const at = item.lastIndexOf("@");
    if (at < 1) return null;
    const delta = parseInt(item.slice(at + 1), 36);
    if (!Number.isFinite(delta) || delta < 0) return null;
    t += delta;
    const kind = item.charAt(0);
    const body = item.slice(1, at);
    switch (kind) {
      case "a":
      case "b":
      case "A":
      case "B": {
        if (!body) return null;
        const keyboard = kind === "A" || kind === "B";
        if (keyboard && version < 3) return null;
        const via = keyboard ? { via: "keyboard" as const } : {};
        // The step is not carried: the replay triggers by id, and the engine judges the step.
        out.push(kind === "a" || kind === "A"
          ? { t, type: "action", scene: "", id: unescape(body), ...via }
          : { t, type: "blocked", scene: "", id: unescape(body), ...via });
        break;
      }
      case "m": {
        const [xs, ys] = body.split(",");
        const x = Number(unescape(xs ?? ""));
        const y = Number(unescape(ys ?? ""));
        if (xs === undefined || ys === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return null;
        out.push({ t, type: "miss", scene: "", x, y });
        break;
      }
      case "v":
      case "p":
      case "q": {
        const eq = body.indexOf("=");
        if (eq < 1) return null;
        if (kind !== "v" && version < 3) return null;
        out.push({
          t, type: "value", scene: "", field: unescape(body.slice(0, eq)), value: unescape(body.slice(eq + 1)), correct: null,
          ...(kind === "p" ? { via: "paste" as const } : kind === "q" ? { via: "key" as const } : {}),
        });
        break;
      }
      case "i":
      case "I":
      case "j":
      case "J": {
        const slash = body.indexOf("/");
        if (version < 3 || slash < 1 || slash === body.length - 1) return null;
        const keyboard = kind === "I" || kind === "J";
        const menu = unescape(body.slice(0, slash));
        const id = unescape(body.slice(slash + 1));
        const via = keyboard ? { via: "keyboard" as const } : {};
        out.push(kind === "i" || kind === "I"
          ? { t, type: "action", scene: "", id, menu, ...via }
          : { t, type: "blocked", scene: "", id, menu, ...via });
        break;
      }
      case "k": {
        const eq = body.indexOf("=");
        if (version < 3 || eq < 1) return null;
        const target = unescape(body.slice(eq + 1));
        out.push({ t, type: "focus", scene: "", key: unescape(body.slice(0, eq)), ...(target ? { target } : {}) });
        break;
      }
      case "l":
      case "L": {
        const slash = body.indexOf("/");
        if (version < 3 || slash < 1) return null;
        const rest = body.slice(slash + 1);
        const eq = rest.indexOf("=");
        const item = unescape(eq < 0 ? rest : rest.slice(0, eq));
        const on = eq < 0 ? undefined : unescape(rest.slice(eq + 1));
        out.push({
          t, type: "menu", scene: "", menu: unescape(body.slice(0, slash)), open: true, via: kind === "L" ? "keyboard" : "pointer",
          ...(item ? { item } : {}), ...(on ? { on } : {}),
        });
        break;
      }
      case "c":
      case "C":
        if (version < 3 || !body) return null;
        out.push({ t, type: "menu", scene: "", menu: unescape(body), open: false, via: kind === "C" ? "keyboard" : "pointer" });
        break;
      case "h":
        if (version < 3 || body) return null;
        out.push({ t, type: "hintclose", scene: "" });
        break;
      case "r": {
        // The mode is not carried: the replay knows it, as it knows the scene.
        const eq = body.indexOf("=");
        if (version < CONSOLE_VERSION || eq < 1) return null;
        out.push({ t, type: "command", scene: "", console: unescape(body.slice(0, eq)), mode: "", line: unescape(body.slice(eq + 1)) });
        break;
      }
      case "n": {
        if (version < CONSOLE_VERSION) return null;
        const eq = body.indexOf("=");
        const hash = body.indexOf("#");
        if (eq >= 1) {
          out.push({ t, type: "answer", scene: "", console: unescape(body.slice(0, eq)), line: unescape(body.slice(eq + 1)) });
        } else if (hash >= 1 && /^-?\d+$/.test(body.slice(hash + 1))) {
          out.push({ t, type: "answer", scene: "", console: unescape(body.slice(0, hash)), branch: Number(body.slice(hash + 1)) });
        } else return null;
        break;
      }
      case "N":
        if (version < CONSOLE_VERSION || !body) return null;
        out.push({ t, type: "answer", scene: "", console: unescape(body), cancelled: true });
        break;
      case "u": {
        const eq = body.indexOf("=");
        const key = eq < 1 ? undefined : CONSOLE_KEYS[body.slice(eq + 1)];
        if (version < CONSOLE_VERSION || key === undefined) return null;
        out.push({ t, type: "consolekey", scene: "", console: unescape(body.slice(0, eq)), key });
        break;
      }
      case "s": {
        // The scene is not carried: the replay knows it.
        const eq = body.indexOf("=");
        const [tos, lengths, way] = eq < 1 ? [] : body.slice(eq + 1).split(",");
        const to = /^[0-9a-z]+$/.test(tos ?? "") ? parseInt(tos, 36) : NaN;
        const length = /^[0-9a-z]+$/.test(lengths ?? "") ? parseInt(lengths, 36) : NaN;
        const via = way === undefined ? undefined : SCROLL_WAYS[way];
        if (version < SCROLL_VERSION || !Number.isFinite(to) || !(length > 0) || via === undefined) return null;
        out.push({ t, type: "scroll", scene: "", element: unescape(body.slice(0, eq)), to, length, via });
        break;
      }
      case "d":
        if (body || version < DECLARE_VERSION) return null;
        out.push({ t, type: "declare" });
        break;
      case "x":
        out.push({ t, type: "exit" });
        break;
      case "o":
        out.push({ t, type: "timeout" });
        break;
      case "z":
        if (body) return null;
        durationMs = t;
        break;
      default:
        return null;
    }
  }
  return { events: out, durationMs };
}

/**
 * Cut an encoded protocol into the responses of its pseudo-interactions.
 *
 * @param encoded The string {@link encodeProtocol} produced.
 * @returns Chunks in order, each prefixed with `~`; empty when there is nothing to write or the
 *   protocol is longer than {@link MAX_CHUNKS} chunks.
 */
export function protocolChunks(encoded: string): string[] {
  if (!encoded) return [];
  const chunks: string[] = [];
  for (let i = 0; i < encoded.length; i += CHUNK_SIZE) chunks.push(CHUNK_MARK + encoded.slice(i, i + CHUNK_SIZE));
  return chunks.length > MAX_CHUNKS ? [] : chunks;
}

/**
 * Join chunks read back from the report.
 *
 * @param chunks Chunk number (from 1) -> cell value.
 * @returns The encoded protocol, or `null` when a chunk is missing or not marked: a protocol with
 *   a hole cannot be replayed.
 */
export function joinProtocolChunks(chunks: Record<number, string>): string | null {
  const numbers = Object.keys(chunks).map(Number).sort((a, b) => a - b);
  if (numbers.length === 0) return null;
  let out = "";
  for (let i = 0; i < numbers.length; i += 1) {
    if (numbers[i] !== i + 1) return null;
    const cell = chunks[numbers[i]];
    if (typeof cell !== "string" || !cell.startsWith(CHUNK_MARK)) return null;
    out += cell.slice(CHUNK_MARK.length);
  }
  return out;
}

/**
 * Parse a pseudo-interaction id of the protocol.
 *
 * @param id Interaction id from the report.
 * @returns The question and chunk number, or `null` for any other id.
 */
export function parseProtocolInteractionId(id: string): { questionId: string; n: number } | null {
  const match = /^sim_(.+)_(\d+)$/.exec(id);
  if (!match) return null;
  const n = Number(match[2]);
  return n >= 1 ? { questionId: match[1], n } : null;
}
