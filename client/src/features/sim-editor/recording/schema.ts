/**
 * @module features/sim-editor/recording/schema
 * @description The check of a recording description (`recording.json`, recorder.md section 7) for the import into the
 * editor, plan of the recording import, stage И1, task Р3.
 *
 * The description is checked against `docs/specs/sim-scenario/recording.schema.json` ITSELF, by the checker the
 * scenario import already uses (`@shared/sim/schema-check`), not against a hand copy of the schema: a field the
 * recorder adds to the schema is accepted the same day, and a copy cannot drift off the format. The types below give
 * the parsed description its shape for the code; a test checks a description of every event kind against both.
 *
 * A description that does not fit is refused with the first problem, its place and reason (card 19.56: «Запись
 * повреждена: recording.json не прошёл проверку — {путь и причина}»).
 */
import { checkSchema, type SchemaDoc } from "@shared/sim/schema-check";
import schema from "../../../../../docs/specs/sim-scenario/recording.schema.json";

/** A rectangle in physical pixels of the frame, from its top left corner. */
export interface RecRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the recorder shot: a window, an area or the whole screen. */
export type RecTarget = "window" | "region" | "screen";

/** One frame of the recording. */
export interface RecFrame {
  /** The number of the frame, from 1. */
  id: number;
  /** The path of its PNG inside the archive. */
  file: string;
  /** Milliseconds from the start of the recording. */
  t: number;
  /** What made the recorder take it. */
  trigger: "start" | "settle" | "timer" | "click" | "key" | "scroll" | "hotkey";
  /** The size of the image. */
  size: { w: number; h: number };
  /** The windows of the target visible in the frame. */
  windows: { kind: "main" | "dialog" | "menu" | "popup" | "tooltip"; rect: RecRect }[];
  /** Whether a window of the target reached out of the frame. */
  overflow: boolean;
  /** The parts of the frame covered by a foreign window. */
  obscured: RecRect[];
  /** The title of the window when the target is a window (recorder 0.3.0). */
  title?: string;
}

/** A mouse click. */
export interface RecClick {
  t: number;
  type: "click";
  button: "left" | "right" | "middle";
  double: boolean;
  x: number;
  y: number;
  /** Whether the click landed inside the target. */
  inside: boolean;
  /** The frame the click was made on. */
  frame?: number;
}

/** A turn of the mouse wheel. */
export interface RecWheel {
  t: number;
  type: "wheel";
  dx: number;
  dy: number;
  x: number;
  y: number;
  inside: boolean;
  frame?: number;
}

/** A key or a combination of keys. */
export interface RecKey {
  t: number;
  type: "key";
  keys: string;
  frame?: number;
}

/** A series of typed text. */
export interface RecText {
  t: number;
  type: "text";
  /** Milliseconds from the start when the series ended. */
  end: number;
  /** The number of characters typed. */
  length: number;
  /** The text itself, only when the recorder ran with `--text`. */
  value?: string;
  frame?: number;
}

/** A pause or its end. */
export interface RecPause {
  t: number;
  type: "pause" | "resume";
}

/** A frame the participant marked with «Снять». */
export interface RecMark {
  t: number;
  type: "mark";
  frame: number;
}

/** A change of the target during the recording. */
export interface RecTargetChange {
  t: number;
  type: "target";
  target: RecTarget;
  title?: string;
}

/** One event of the recording. */
export type RecEvent = RecClick | RecWheel | RecKey | RecText | RecPause | RecMark | RecTargetChange;

/** A recording description of format version 1. */
export interface Recording {
  format: "skillum.sim-recording";
  version: 1;
  /** The version of the recorder that wrote it. */
  recorder: string;
  createdAt: string;
  name: string;
  platform: { os: string; session: string; python: string };
  capture: {
    target: RecTarget;
    title?: string;
    /** The device pixel ratio, or null when the recorder could not tell. */
    dpr: number | null;
    /** `reduced` — a Wayland session: no clicks are known. */
    mode: "full" | "reduced";
    /** Whether the typed text was recorded (`--text`). */
    text: boolean;
  };
  signals: ("settle" | "timer" | "click" | "key" | "hotkey")[];
  frames: RecFrame[];
  events: RecEvent[];
}

/** The result of {@link checkDescription}. */
export type DescriptionCheck = { ok: true; recording: Recording } | { ok: false; problems: string[] };

/**
 * Check a parsed description against the recording schema.
 *
 * @param description - The parsed `recording.json`.
 * @returns The description as a {@link Recording}, or every problem found, each with its place.
 */
export function checkDescription(description: unknown): DescriptionCheck {
  const problems = checkSchema(description, schemaFor(description));
  return problems.length ? { ok: false, problems } : { ok: true, recording: description as Recording };
}

type SchemaObj = Record<string, unknown>;

const DOC = schema as unknown as SchemaDoc & {
  properties: Record<string, SchemaObj>;
  $defs: Record<string, SchemaObj>;
};

/** The branches of `$defs.event.oneOf`. */
const EVENT_BRANCHES = DOC.$defs.event.oneOf as SchemaObj[];

/**
 * The schema with each event bound to the branch its `type` names.
 *
 * The shared checker, when no branch of a `oneOf` fits, reports the branch matched deepest; for an event of a known
 * kind with a field missing that is a foreign branch («type: «mark» недопустимо, допустимы: «pause», «resume»» instead
 * of «нет обязательного поля «frame»»). The kind of an event is told by its `type`, so its branch is picked by it and
 * put in `prefixItems`; an event of an unknown kind stays with the whole `oneOf`. Only the choice of the branch moves:
 * every rule is the schema's own.
 *
 * @param description - The parsed description.
 * @returns The schema document to check it against.
 */
function schemaFor(description: unknown): SchemaDoc {
  const events = (description as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return DOC;
  const prefixItems = events.map((e) => {
    const type = (e as { type?: unknown } | null)?.type;
    const branch = EVENT_BRANCHES.find((b) => {
      const t = (b.properties as Record<string, { const?: unknown; enum?: unknown[] }>).type;
      return t.const === type || (t.enum ?? []).includes(type);
    });
    return branch ?? { $ref: "#/$defs/event" };
  });
  return { ...DOC, properties: { ...DOC.properties, events: { ...DOC.properties.events, prefixItems } } };
}
