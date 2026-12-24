/**
 * @module features/sim-editor/recording/__tests__/schema.test
 * @description Task Р3 of the recording import: the description is checked against `recording.schema.json` itself, and
 * the types of `../schema` say the same as the schema — the same fields, the same required ones — for the root, the
 * capture, the frame and every event kind.
 */
import { describe, expect, it } from "vitest";
import schema from "../../../../../../docs/specs/sim-scenario/recording.schema.json";
import { checkDescription, type RecClick, type Recording } from "../schema";
import { SHAPE_KEYS, sampleRecording } from "./sample";

type Node = { properties?: Record<string, unknown>; required?: string[]; oneOf?: Node[]; [k: string]: unknown };
const root = schema as unknown as Node & { $defs: Record<string, Node> };
const events = root.$defs.event.oneOf as Node[];

/** The event branch of the schema whose `type` admits this value. */
function eventNode(type: string): Node {
  const found = events.find((b) => {
    const t = (b.properties as Record<string, { const?: string; enum?: string[] }>).type;
    return t.const === type || t.enum?.includes(type);
  });
  if (!found) throw new Error(`no event branch for ${type}`);
  return found;
}

/** The shapes whose fields the types and the schema must agree on. */
const shapes: { name: string; node: Node; keys: Record<string, boolean> }[] = [
  { name: "recording", node: root, keys: SHAPE_KEYS.recording },
  { name: "capture", node: root.properties!.capture as Node, keys: SHAPE_KEYS.capture },
  { name: "frame", node: root.$defs.frame, keys: SHAPE_KEYS.frame },
  ...(["click", "wheel", "key", "text", "pause", "mark", "target"] as const).map((k) => ({
    name: k,
    node: eventNode(k),
    keys: SHAPE_KEYS[k] as Record<string, boolean>,
  })),
];

describe("типы описания и схема", () => {
  it.each(shapes)("$name: те же поля и те же обязательные", ({ node, keys }) => {
    expect(Object.keys(keys).sort()).toEqual(Object.keys(node.properties ?? {}).sort());
    const required = Object.entries(keys).filter(([, r]) => r).map(([k]) => k);
    expect(required.sort()).toEqual([...(node.required ?? [])].sort());
  });

  it("у каждой ветви событий есть тип", () => {
    expect(events.length).toBe(7);
    for (const t of ["click", "wheel", "key", "text", "pause", "resume", "mark", "target"]) expect(eventNode(t)).toBeTruthy();
  });
});

describe("checkDescription", () => {
  it("принимает полное описание с событиями всех видов", () => {
    const r = checkDescription(sampleRecording());
    expect(r).toEqual({ ok: true, recording: sampleRecording() });
  });

  it("принимает описание без необязательных полей и с dpr null", () => {
    const d = sampleRecording();
    delete d.capture.title;
    d.capture.dpr = null;
    for (const f of d.frames) delete f.title;
    d.events = d.events.map((e) => {
      const { frame: _f, ...rest } = e as RecClick;
      return (e.type === "mark" ? e : rest) as Recording["events"][number];
    });
    expect(checkDescription(d).ok).toBe(true);
  });

  it("называет место и причину", () => {
    const problems = (mutate: (d: Record<string, any>) => void): string[] => {
      const d = sampleRecording() as unknown as Record<string, any>;
      mutate(d);
      const r = checkDescription(d);
      return r.ok ? [] : r.problems;
    };
    expect(problems((d) => delete d.platform)).toEqual(["нет обязательного поля «platform»"]);
    expect(problems((d) => (d.extra = 1))).toEqual(["поле «extra» не описано форматом"]);
    expect(problems((d) => (d.capture.mode = "wayland"))).toEqual([
      "capture › mode: значение «wayland» недопустимо, допустимы: «full», «reduced»",
    ]);
    expect(problems((d) => (d.frames[0].t = 1.5))).toEqual(["frames › [1] › t: ожидается целое число"]);
    expect(problems((d) => (d.frames[2].windows = [{ kind: "main", rect: { x: 0, y: 0, w: -1, h: 1 } }]))).toEqual([
      "frames › [3] › windows › [1] › rect › w: -1 меньше 0",
    ]);
    expect(problems((d) => delete d.events[6].frame)).toEqual(["events › [7]: нет обязательного поля «frame»"]);
    expect(problems((d) => (d.events[0].button = "back"))).toEqual([
      "events › [1] › button: значение «back» недопустимо, допустимы: «left», «right», «middle»",
    ]);
  });

  it("не принимает чужой вид события", () => {
    const d = sampleRecording() as unknown as { events: unknown[] };
    d.events.push({ t: 5000, type: "drag" });
    const r = checkDescription(d);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.problems[0]).toMatch(/^events › \[9\]/);
  });
});
