/**
 * @module features/sim-editor/console/graph-model
 * @description What the graph of a console session shows (stage К2, task 5; card 17.6; decision 140), read from the
 * scenario every time. A card is a MODE: its title, its prompt with the attributes put in, the commands «на месте»
 * — the mode commands that never move the session — each with a pencil when it writes attributes, a line when it
 * prints, an eraser when it clears the screen. The card «Во всех режимах» holds `everywhere`. An arrow is a command
 * that moves the session into another mode by a reaction `mode` anywhere in its reactions, prompts included; the
 * commands of one pair of modes share one arrow, their names joined by «·».
 *
 * A card stands where its `at` puts it. Cards without `at` are laid out in columns by the distance from the start
 * mode along the arrows; when some cards already stand, the rest go under them in the same arrangement. «Упорядочить»
 * writes the full layout into every card. The card «Во всех режимах» has no `at` in the format: it stands right of
 * the cards. Lines run at right angles between the edges of the cards, two arrows of one pair side by side.
 *
 * Pure and framework-free.
 */
import type { ConsoleDef, ConsoleModeCommand, Reactions, Scenario } from "@shared/sim/contract";
import { allEffects, commandAt, commandText, modeTargets } from "../document/consoles";
import { promptPreview } from "../tree/tree-model";

/** The node id of the card «Во всех режимах». */
export const EVERYWHERE = "*";

/** The width of a card, graph pixels. */
export const NODE_W = 260;
/** The height a card is taken for before it is measured. */
export const NODE_H = 130;
/** The gaps of the layout between columns and rows, and its margin. */
const COL_GAP = 140;
const ROW_STEP = 230;
export const MARGIN = 40;
/** The distance between the two arrows of one pair of modes. */
const LANE = 18;

/** A point of the graph. */
export interface Pt {
  x: number;
  y: number;
}

/** A card on the graph. */
export interface Rect extends Pt {
  w: number;
  h: number;
}

/** What a command does besides moving the session. */
export interface CommandFacts {
  /** The titles of the fields and attributes it writes ({@link CommandFacts.writeIds}), in order, once each. */
  writes: string[];
  /**
   * The ids of the fields and attributes it writes: by `set`, by `clear`, by the answer of a prompt and by the captures
   * of its dictionary command (card 17.11 lights the writers of an attribute).
   */
  writeIds: string[];
  prints: boolean;
  clears: boolean;
  asks: boolean;
}

/** A command on the spot inside a card. */
export interface HereChip {
  command: string;
  text: string;
  facts: CommandFacts;
}

/** A card of the graph: a mode, or «Во всех режимах». */
export interface GraphCard {
  id: string;
  title: string;
  /** The prompt as the participant sees it at the start. */
  prompt?: string;
  start: boolean;
  here: HereChip[];
}

/** A command of an arrow. */
export interface EdgeCommand {
  command: string;
  text: string;
  facts: CommandFacts;
}

/** An arrow: the commands that move the session from one card into a mode. */
export interface GraphEdge {
  key: string;
  from: string;
  to: string;
  commands: EdgeCommand[];
}

/**
 * What a command does besides moving the session.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param mc - The mode command.
 * @returns The facts.
 */
export function commandFacts(s: Scenario, c: ConsoleDef, mc: Reactions & { command?: string }): CommandFacts {
  const writes: string[] = [];
  const writeIds: string[] = [];
  const wrote = (id: string) => { if (!writeIds.includes(id)) writeIds.push(id); };
  let prints = false;
  let clears = false;
  let asks = false;
  for (const e of allEffects(mc)) {
    if ("set" in e) wrote(e.set);
    if ("clear" in e && !e.clear.startsWith("console:")) wrote(e.clear);
    if ("ask" in e && e.ask.field) wrote(e.ask.field);
    if ("print" in e && (e.console === undefined || e.console === c.id)) prints = true;
    if ("clear" in e && e.clear === `console:${c.id}`) clears = true;
    if ("ask" in e) asks = true;
  }
  // The captures of the dictionary command write before its reactions (exchange-format.md, 3.9).
  const cmd = mc.command !== undefined ? commandAt(c, mc.command) : undefined;
  for (const a of cmd?.args ?? []) if (a.capture) wrote(a.capture);
  for (const f of Object.values(cmd?.capture ?? {})) wrote(f);
  for (const id of writeIds) {
    const t = s.fields?.find((f) => f.id === id)?.title ?? id;
    if (!writes.includes(t)) writes.push(t);
  }
  return { writes, writeIds, prints, clears, asks };
}

/**
 * The line «пишет: …» of a command.
 *
 * @param f - Its facts.
 * @returns The text, or an empty string when it writes nothing.
 */
export const writesText = (f: CommandFacts): string => (f.writes.length ? `пишет: ${f.writes.join(", ")}` : "");

/**
 * The commands on the spot of a list: those that never move the session.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param list - The mode commands.
 * @returns The chips.
 */
function hereOf(s: Scenario, c: ConsoleDef, list: ConsoleModeCommand[] | undefined): HereChip[] {
  return (list ?? [])
    .filter((mc) => !modeTargets(c, mc).length)
    .map((mc) => ({ command: mc.command, text: commandText(c, mc.command), facts: commandFacts(s, c, mc) }));
}

/**
 * The cards of the graph: the modes in their order, then «Во всех режимах».
 *
 * @param s - The scenario.
 * @param c - The console.
 * @returns The cards.
 */
export function graphCards(s: Scenario, c: ConsoleDef): GraphCard[] {
  const modes = c.modes.map((m): GraphCard => {
    const prompt = m.prompt ?? c.prompt;
    return {
      id: m.id, title: m.title, start: m.start === true, here: hereOf(s, c, m.commands),
      ...(prompt ? { prompt: promptPreview(s, prompt) } : {}),
    };
  });
  return [...modes, { id: EVERYWHERE, title: "Во всех режимах", start: false, here: hereOf(s, c, c.everywhere) }];
}

/**
 * The arrows of the graph: one per pair of a card and a mode, its commands in the order of the card.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @returns The arrows.
 */
export function graphEdges(s: Scenario, c: ConsoleDef): GraphEdge[] {
  const out = new Map<string, GraphEdge>();
  const from = (id: string, list: ConsoleModeCommand[] | undefined) => {
    for (const mc of list ?? []) {
      for (const to of modeTargets(c, mc)) {
        const key = `${id}>${to}`;
        const e = out.get(key) ?? { key, from: id, to, commands: [] };
        e.commands.push({ command: mc.command, text: commandText(c, mc.command), facts: commandFacts(s, c, mc) });
        out.set(key, e);
      }
    }
  };
  for (const m of c.modes) from(m.id, m.commands);
  from(EVERYWHERE, c.everywhere);
  return [...out.values()];
}

/** A row of the panel of a mode: a command and what it does there. */
export interface ModeLine {
  command: string;
  text: string;
  /** The other end: the mode an arrow leads into or comes from. */
  mode?: string;
  meta: string;
}

/**
 * The rows of the panel of a mode (card 17.6): its commands on the spot, the arrows out of it, the arrows into it.
 *
 * @param s - The scenario.
 * @param c - The console.
 * @param mode - The mode id.
 * @returns The three lists.
 */
export function modeLines(s: Scenario, c: ConsoleDef, mode: string): { here: ModeLine[]; out: ModeLine[]; into: ModeLine[] } {
  const title = (id: string) => (id === EVERYWHERE ? "Во всех режимах" : c.modes.find((m) => m.id === id)?.title ?? id);
  const card = graphCards(s, c).find((x) => x.id === mode);
  const edges = graphEdges(s, c);
  const here = (card?.here ?? []).map((h) => ({ command: h.command, text: h.text, meta: writesText(h.facts) || (h.facts.prints ? "выводит" : "") }));
  const out = edges.filter((e) => e.from === mode)
    .flatMap((e) => e.commands.map((x) => ({ command: x.command, text: x.text, mode: e.to, meta: `в «${title(e.to)}»` })));
  const into = edges.filter((e) => e.to === mode && e.from !== mode)
    .flatMap((e) => e.commands.map((x) => ({
      command: x.command, text: x.text, mode: e.from, meta: e.from === EVERYWHERE ? "из любого режима" : `из «${title(e.from)}»`,
    })));
  return { here, out, into };
}

/**
 * The full layout of the modes: columns by the distance from the start mode along the arrows, in the order the modes
 * are reached; modes nothing reaches stand in the column after the last. The columns wrap into bands, a snake: the
 * first band runs left to right, the next right to left, so the step from band to band is a short arrow down and the
 * graph keeps the shape of the window instead of a long row (card 17.6).
 *
 * @param c - The console.
 * @returns The top left corner of every mode.
 */
export function autoLayout(c: ConsoleDef): Map<string, Pt> {
  const next = new Map(c.modes.map((m) => [m.id, (m.commands ?? []).flatMap((mc) => modeTargets(c, mc))]));
  const start = c.modes.find((m) => m.start)?.id ?? c.modes[0]?.id;
  const depth = new Map<string, number>();
  const order: string[] = [];
  if (start !== undefined) { depth.set(start, 0); order.push(start); }
  for (let i = 0; i < order.length; i += 1) {
    for (const t of next.get(order[i]) ?? []) {
      if (depth.has(t)) continue;
      depth.set(t, depth.get(order[i])! + 1);
      order.push(t);
    }
  }
  const last = Math.max(-1, ...depth.values()) + 1;
  for (const m of c.modes) if (!depth.has(m.id)) { depth.set(m.id, last); order.push(m.id); }
  const columns: string[][] = [];
  for (const id of order) (columns[depth.get(id)!] ??= []).push(id);
  // A card is wider than it is tall: about √(0.75·n) columns a band keeps the graph near the shape of the window.
  const perBand = Math.max(1, Math.ceil(Math.sqrt(columns.length * 0.75)));
  const out = new Map<string, Pt>();
  let top = MARGIN;
  for (let band = 0; band * perBand < columns.length; band += 1) {
    const cols = columns.slice(band * perBand, (band + 1) * perBand);
    cols.forEach((ids, i) => {
      const col = band % 2 === 0 ? i : perBand - 1 - i;
      ids.forEach((id, row) => out.set(id, { x: MARGIN + col * (NODE_W + COL_GAP), y: top + row * ROW_STEP }));
    });
    top += Math.max(...cols.map((ids) => ids.length)) * ROW_STEP;
  }
  return out;
}

/**
 * Where every card stands: a mode at its `at`; modes without it by the layout, under the cards that stand; the card
 * «Во всех режимах» right of the modes, level with the highest.
 *
 * @param c - The console.
 * @returns The top left corners, by card id.
 */
export function cardPlaces(c: ConsoleDef): Map<string, Pt> {
  const auto = autoLayout(c);
  const placed = c.modes.filter((m) => m.at);
  const below = placed.length ? Math.max(...placed.map((m) => m.at!.y)) + ROW_STEP - MARGIN : 0;
  const out = new Map<string, Pt>();
  for (const m of c.modes) {
    const a = auto.get(m.id)!;
    out.set(m.id, m.at ? { x: m.at.x, y: m.at.y } : { x: a.x, y: a.y + below });
  }
  const xs = [...out.values()];
  const right = xs.length ? Math.max(...xs.map((p) => p.x)) + NODE_W + COL_GAP : MARGIN;
  const top = xs.length ? Math.min(...xs.map((p) => p.y)) : MARGIN;
  out.set(EVERYWHERE, { x: right, y: top });
  return out;
}

/** The line of an arrow: its path and where its label stands. */
export interface EdgeGeom {
  d: string;
  label: Pt;
}

/** A polyline of right-angled segments. */
type Poly = Pt[];

/**
 * Whether a right-angled polyline runs through a card.
 *
 * @param pts - The corners of the line.
 * @param r - The card.
 * @returns The line crosses the card.
 */
function crosses(pts: Poly, r: Rect): boolean {
  const pad = 4;
  for (let i = 1; i < pts.length; i += 1) {
    const p = pts[i - 1];
    const q = pts[i];
    const x1 = Math.min(p.x, q.x);
    const x2 = Math.max(p.x, q.x);
    const y1 = Math.min(p.y, q.y);
    const y2 = Math.max(p.y, q.y);
    if (x2 > r.x - pad && x1 < r.x + r.w + pad && y2 > r.y - pad && y1 < r.y + r.h + pad) return true;
  }
  return false;
}

/**
 * The midpoint of the longest segment of a polyline: where its label stands.
 *
 * @param pts - The corners of the line.
 * @returns The place of the label.
 */
function labelOf(pts: Poly): Pt {
  let best = { x: pts[0].x, y: pts[0].y };
  let len = -1;
  for (let i = 1; i < pts.length; i += 1) {
    const l = Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
    if (l > len) {
      len = l;
      best = { x: (pts[i].x + pts[i - 1].x) / 2, y: (pts[i].y + pts[i - 1].y) / 2 };
    }
  }
  return best;
}

const pathOf = (pts: Poly): string => pts.map((p, i) => `${i ? "L" : "M"}${p.x},${p.y}`).join(" ");

/**
 * The line of an arrow between two cards, at right angles: straight down or up when the cards share columns, straight
 * across when they share rows, otherwise round a corner, or two, so that the line passes by the other cards instead of
 * hiding under one; a mode that leads into itself gets a loop at its right edge. `lane` moves the line aside, for the
 * second arrow of a pair, and moves its label along the line, so the labels of the pair do not cover each other.
 *
 * @param a - The source card.
 * @param b - The target card.
 * @param lane - The offset.
 * @param self - The arrow leads back into its source.
 * @param others - The other cards of the graph, which a bent line goes round.
 * @returns The path and the place of the label.
 */
export function edgeGeom(a: Rect, b: Rect, lane = 0, self = false, others: Rect[] = []): EdgeGeom {
  if (self) {
    const x = a.x + a.w;
    const y1 = a.y + 24;
    const y2 = a.y + 64;
    return { d: `M${x},${y1} L${x + 40},${y1} L${x + 40},${y2} L${x},${y2}`, label: { x: x + 40, y: (y1 + y2) / 2 } };
  }
  const pick = (ways: Poly[], first?: Pt): EdgeGeom => {
    const i = ways.findIndex((w) => !others.some((r) => crosses(w, r)));
    const way = ways[i < 0 ? 0 : i];
    return { d: pathOf(way), label: i <= 0 && first ? first : labelOf(way) };
  };
  const lo = Math.max(a.x, b.x);
  const hi = Math.min(a.x + a.w, b.x + b.w);
  const down = b.y >= a.y + a.h;
  const up = b.y + b.h <= a.y;
  const ay = a.y + a.h / 2 + lane;
  const by = b.y + b.h / 2 + lane;
  const ax = a.x + a.w / 2 + lane;
  const bx = b.x + b.w / 2 + lane;
  if (hi - lo >= 40 && (down || up)) {
    const x = Math.min(hi - 12, Math.max(lo + 12, (lo + hi) / 2 + lane));
    const y1 = down ? a.y + a.h : a.y;
    const y2 = down ? b.y : b.y + b.h;
    // A card in between: round it on the right, or on the left.
    const xr = Math.max(a.x + a.w, b.x + b.w) + 30 + lane;
    const xl = Math.min(a.x, b.x) - 30 + lane;
    return pick([
      [{ x, y: y1 }, { x, y: y2 }],
      [{ x: a.x + a.w, y: ay }, { x: xr, y: ay }, { x: xr, y: by }, { x: b.x + b.w, y: by }],
      [{ x: a.x, y: ay }, { x: xl, y: ay }, { x: xl, y: by }, { x: b.x, y: by }],
    ], { x, y: (y1 + y2) / 2 + Math.sign(lane) * 12 });
  }
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  const right = b.x >= a.x + a.w;
  const left = b.x + b.w <= a.x;
  if (bottom - top >= 30 && (right || left)) {
    const y = Math.min(bottom - 12, Math.max(top + 12, (top + bottom) / 2 + lane));
    const x1 = right ? a.x + a.w : a.x;
    const x2 = right ? b.x : b.x + b.w;
    // A card in between: round it below, or above.
    const yb = Math.max(a.y + a.h, b.y + b.h) + 30 + lane;
    const yt = Math.min(a.y, b.y) - 30 + lane;
    return pick([
      [{ x: x1, y }, { x: x2, y }],
      [{ x: ax, y: a.y + a.h }, { x: ax, y: yb }, { x: bx, y: yb }, { x: bx, y: b.y + b.h }],
      [{ x: ax, y: a.y }, { x: ax, y: yt }, { x: bx, y: yt }, { x: bx, y: b.y }],
    ], { x: (x1 + x2) / 2, y });
  }
  if ((right || left) && (down || up)) {
    const aEdgeY = down ? a.y + a.h : a.y;
    const bEdgeY = down ? b.y : b.y + b.h;
    const aEdgeX = right ? a.x + a.w : a.x;
    const bEdgeX = right ? b.x : b.x + b.w;
    const midY = (aEdgeY + bEdgeY) / 2;
    const midX = (aEdgeX + bEdgeX) / 2;
    return pick([
      // Out of the top or the bottom, round the corner, into the side.
      [{ x: ax, y: aEdgeY }, { x: ax, y: by }, { x: bEdgeX, y: by }],
      // Out of the side, round the corner, into the top or the bottom.
      [{ x: aEdgeX, y: ay }, { x: bx, y: ay }, { x: bx, y: bEdgeY }],
      // Through the gap between the rows.
      [{ x: ax, y: aEdgeY }, { x: ax, y: midY }, { x: bx, y: midY }, { x: bx, y: bEdgeY }],
      // Through the gap between the columns.
      [{ x: aEdgeX, y: ay }, { x: midX, y: ay }, { x: midX, y: by }, { x: bEdgeX, y: by }],
    ]);
  }
  // The cards overlap: a straight line between their centres.
  const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  return { d: `M${ca.x},${ca.y} L${cb.x},${cb.y}`, label: { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 } };
}

/**
 * The offset of every arrow: the two arrows of a pair of cards that lead both ways run side by side.
 *
 * @param edges - The arrows.
 * @returns The offsets by arrow key.
 */
export function edgeLanes(edges: GraphEdge[]): Map<string, number> {
  const keys = new Set(edges.map((e) => e.key));
  return new Map(edges.map((e) => {
    const back = keys.has(`${e.to}>${e.from}`) && e.from !== e.to;
    return [e.key, back ? (e.from < e.to ? -LANE : LANE) : 0];
  }));
}

/**
 * The size of the graph: room for every card and a margin.
 *
 * @param rects - The cards.
 * @returns The width and height.
 */
export function graphSize(rects: Rect[]): { w: number; h: number } {
  const w = Math.max(...rects.map((r) => r.x + r.w), MARGIN) + MARGIN + 60;
  const h = Math.max(...rects.map((r) => r.y + r.h), MARGIN) + MARGIN;
  return { w, h };
}

/**
 * The console whose graph shows the writers of an attribute (card 17.11): the first console where a command of a mode
 * or of «Во всех режимах» writes it.
 *
 * @param s - The scenario.
 * @param field - The field id.
 * @returns The console id, or `undefined` when no console command writes it.
 */
export function writerConsole(s: Scenario, field: string): string | undefined {
  return (s.consoles ?? []).find((c) => [...c.modes.flatMap((m) => m.commands ?? []), ...(c.everywhere ?? [])]
    .some((mc) => commandFacts(s, c, mc).writeIds.includes(field)))?.id;
}
