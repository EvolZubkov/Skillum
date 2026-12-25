/**
 * @module features/sim-editor/recording/__tests__/actions.test
 * @description Task Р7 of the recording import: zone drafts by the image or a typical button and their merging, the
 * outcome of clicks and keys by the visit they led to, keys that changed nothing, the field place of a text series
 * with its focus click, a missed click and the autocompletion (decisions 5, 8, 13, 15; cards 19.9–19.18).
 */
import { describe, expect, it } from "vitest";
import { boundaryAround, buttonAround, draftActions, type Actions } from "../actions";
import type { Pixels, Rect } from "../compare";
import { assignRoles, type Roles } from "../roles";
import type { RecEvent, RecFrame, Recording } from "../schema";
import { passageOf } from "../visits";
import { sampleRecording } from "./sample";
import { SCREEN, paint, plain } from "./screens";

type Spec = { id: number; t: number; px: Pixels | null; patch?: Partial<RecFrame> };

/** Build, pass, roles and drafts of a recording. */
async function draft(
  specs: Spec[],
  events: RecEvent[],
  o: { dpr?: number; text?: boolean } = {},
): Promise<{ actions: Actions; roles: Roles; rec: Recording }> {
  const base = sampleRecording();
  const frames: RecFrame[] = specs.map((s, i) => ({
    ...base.frames[0],
    id: s.id,
    t: s.t,
    file: `frames/${s.id}.png`,
    trigger: i === 0 ? "start" : "click",
    size: { w: SCREEN.w, h: SCREEN.h },
    windows: [],
    obscured: [],
    ...s.patch,
  }));
  const rec: Recording = { ...base, capture: { ...base.capture, text: o.text ?? false }, frames, events };
  const map = new Map(specs.map((s) => [s.id, s.px]));
  const pixels = async (id: number) => map.get(id) ?? null;
  const passage = passageOf(rec);
  const roles = await assignRoles({ rec, passage, pixels });
  const actions = await draftActions({ rec, passage, roles, pixels, dpr: o.dpr ?? 1 });
  return { actions, roles, rec };
}

const click = (t: number, frame: number, x: number, y: number, more: Partial<RecEvent> = {}): RecEvent =>
  ({ t, type: "click", button: "left", double: false, x, y, inside: true, frame, ...more }) as RecEvent;
const key = (t: number, frame: number, keys: string): RecEvent => ({ t, type: "key", keys, frame });

/** A button: a dark border and a lighter fill, with a line of text on it. */
function button(px: Pixels, r: Rect): Pixels {
  let p = paint(px, r, [90, 90, 90]);
  p = paint(p, { x: r.x + 1, y: r.y + 1, w: r.w - 2, h: r.h - 2 }, [200, 210, 230]);
  return paint(p, { x: r.x + 8, y: r.y + Math.floor(r.h / 2) - 2, w: r.w - 16, h: 4 }, [20, 20, 20]);
}

const BTN: Rect = { x: 40, y: 200, w: 100, h: 30 };
const FIELD: Rect = { x: 100, y: 100, w: 200, h: 24 };
/** A field: a dark border and a white inside. */
const field = (px: Pixels) => paint(paint(px, FIELD, [80, 80, 80]), { x: 101, y: 101, w: 198, h: 22 }, [255, 255, 255]);
/** Text typed into the field. */
const typed = (px: Pixels, w = 60) => paint(px, { x: 106, y: 108, w, h: 8 }, [10, 10, 10]);

const form = button(field(paint(plain(236), { x: 0, y: 0, w: SCREEN.w, h: 20 }, [60, 90, 150])), BTN);
const desk = plain(180);
const done = paint(plain(250), { x: 50, y: 50, w: 300, h: 40 }, [0, 120, 0]);

describe("рамка зоны", () => {
  it("по изображению — фон кнопки внутри её рамки; на пустом месте — типичная кнопка", () => {
    expect(boundaryAround(form, 60, 214, { w: 240, h: 84 })).toEqual({ x: 41, y: 201, w: 98, h: 28 });
    expect(boundaryAround(form, 300, 260, { w: 240, h: 84 })).toBeNull();
    expect(buttonAround(300, 260, 2, SCREEN)).toEqual({ x: 220, y: 232, w: 160, h: 56 });
  });

  it("точка на букве: кнопка вокруг неё, а не буква; буква на открытом фоне — не зона (приёмка Р33)", () => {
    // A bold «О» on a filled button without a border: the point lies so deep in the stroke that only white is near it.
    const letter = (px: Pixels, x: number, y: number, ink: [number, number, number], hole: [number, number, number]) =>
      paint(paint(px, { x, y, w: 24, h: 24 }, ink), { x: x + 9, y: y + 9, w: 6, h: 6 }, hole);
    const purple: [number, number, number] = [110, 40, 240];
    const onButton = letter(paint(plain(236), { x: 200, y: 200, w: 100, h: 40 }, purple), 240, 208, [255, 255, 255],
      purple);
    expect(boundaryAround(onButton, 244, 212, { w: 240, h: 84 }, 28)).toEqual({ x: 200, y: 200, w: 100, h: 40 });
    // The same letter on the page itself, as on a tab without a border: the page around it is open.
    const onPage = letter(plain(236), 240, 208, [20, 20, 20], [236, 236, 236]);
    expect(boundaryAround(onPage, 244, 212, { w: 240, h: 84 }, 28)).toBeNull();
    // Without the height of a letter (places of fields, windows) the fill is kept: there it is the box asked for.
    expect(boundaryAround(onPage, 244, 212, { w: 240, h: 84 })).toEqual({ x: 240, y: 208, w: 24, h: 24 });
    expect(buttonAround(395, 295, 1, SCREEN)).toEqual({ x: 320, y: 272, w: 80, h: 28 });
  });
});

describe("клики", () => {
  it("клик по кнопке — зона по изображению с переходом; повтор после возврата — та же зона, второй шаг", async () => {
    const { actions } = await draft(
      [{ id: 1, t: 0, px: form }, { id: 2, t: 1000, px: desk }, { id: 3, t: 4000, px: done }],
      [click(500, 1, 60, 214), click(1500, 2, 10, 10), click(3000, 1, 62, 212)],
    );
    expect(actions.zones.map((z) => [z.rect, z.found, z.clicks.map((c) => [c.event, c.outcome])])).toEqual([
      [{ x: 41, y: 201, w: 98, h: 28 }, "image", [
        [0, { kind: "goto", scene: { kind: "new", index: 1 } }],
        [2, { kind: "goto", scene: { kind: "new", index: 2 } }],
      ]],
      [{ x: 0, y: 0, w: 80, h: 28 }, "button", [[1, { kind: "goto", scene: { kind: "new", index: 0 } }]]],
    ]);
    expect(actions.steps.map((s) => [s.kind, s.event])).toEqual([["zone", 0], ["zone", 1], ["zone", 2]]);
  });

  it("двойной и правый клик; клик вне цели и средней кнопкой — в отчёт", async () => {
    const { actions } = await draft(
      [{ id: 1, t: 0, px: form }, { id: 2, t: 5000, px: desk }],
      [
        click(500, 1, 60, 214, { double: true }),
        click(1000, 1, 300, 50, { button: "right" }),
        { t: 1500, type: "click", button: "left", double: false, x: -10, y: -10, inside: false },
        click(2000, 1, 300, 150, { button: "middle" }),
      ],
    );
    expect(actions.zones.map((z) => z.clicks.map((c) => [c.action, c.outcome.kind]))).toEqual([
      [["dblclick", "none"]],
      [["rightclick", "none"]],
    ]);
    expect(actions.notes).toEqual([{ kind: "outside", event: 2 }, { kind: "middle", event: 3 }]);
  });

  it("клик открыл меню — «Показать», клик по меню — зона фрагмента, его закрытие — «Скрыть»", async () => {
    const menu = { x: 200, y: 30, w: 120, h: 90 };
    const withMenu = button(paint(form, menu, [250, 250, 250]), { x: 210, y: 40, w: 100, h: 24 });
    const { actions } = await draft(
      [
        { id: 1, t: 0, px: form },
        { id: 2, t: 1000, px: withMenu, patch: { windows: [{ kind: "menu", rect: menu }] } },
        { id: 3, t: 5000, px: done },
      ],
      [click(500, 1, 250, 10), key(1500, 2, "Escape"), click(2500, 1, 250, 10), click(3500, 2, 220, 50)],
    );
    const outcomes = actions.zones.flatMap((z) => z.clicks.map((c) => [c.event, z.owner.fragment, c.outcome]));
    expect(outcomes).toEqual([
      [0, null, { kind: "show", fragment: 2 }],
      [2, null, { kind: "show", fragment: 2 }],
      [3, 2, { kind: "goto", scene: { kind: "new", index: 1 } }],
    ]);
    expect(actions.zones[1].rect).toEqual({ x: 211, y: 41, w: 98, h: 22 });
    expect(actions.keys).toEqual([
      expect.objectContaining({ keys: "Escape", visible: 2, outcome: { kind: "hide", fragment: 2 } }),
    ]);
  });

  it("клик, после которого кадр пропущен, ведёт на следующий кадр прохода", async () => {
    const { actions } = await draft(
      [{ id: 1, t: 0, px: form }, { id: 2, t: 1000, px: null }, { id: 3, t: 2000, px: done }],
      [click(500, 1, 60, 214), click(1500, 2, 10, 10)],
    );
    expect(actions.zones[0].clicks[0].outcome).toEqual({ kind: "goto", scene: { kind: "new", index: 1 } });
    expect(actions.notes).toEqual([{ kind: "on-skipped", event: 1, frame: 2 }]);
  });
});

describe("клавиши", () => {
  it("клавиша, сменившая экран, — сочетание с переходом; ничего не сменившие — строки отчёта", async () => {
    const { actions } = await draft(
      [{ id: 1, t: 0, px: form }, { id: 2, t: 9000, px: done }],
      [
        key(500, 1, "ArrowDown"),
        key(600, 1, "ArrowDown"),
        key(700, 1, "ArrowDown"),
        key(800, 1, "Tab"),
        key(900, 1, "Shift+Tab"),
        key(8000, 1, "Enter"),
      ],
    );
    expect(actions.keys).toEqual([
      expect.objectContaining({
        keys: "Enter",
        visible: null,
        outcome: { kind: "goto", scene: { kind: "new", index: 1 } },
      }),
    ]);
    expect(actions.notes).toEqual([
      { kind: "keys-no-place", keys: "ArrowDown", count: 3, scene: { kind: "new", index: 0 }, tab: false },
      { kind: "keys-no-place", keys: "Tab", count: 2, scene: { kind: "new", index: 0 }, tab: true },
    ]);
    expect(actions.steps).toEqual([{ kind: "key", key: 0, event: 5 }]);
  });
});

describe("поля", () => {
  const text = (t: number, frame: number, length: number, value?: string): RecEvent =>
    value === undefined
      ? { t, type: "text", end: t + 500, length, frame }
      : { t, type: "text", end: t + 500, length, value, frame };

  it("клик в поле и ввод — место поля по рамке поля, клик — фокус без зоны", async () => {
    const { actions } = await draft(
      [{ id: 1, t: 0, px: form }, { id: 2, t: 1200, px: typed(form) }, { id: 3, t: 3000, px: done }],
      [click(500, 1, 150, 112), text(1000, 1, 8), click(2500, 2, 60, 214)],
      { text: true },
    );
    expect(actions.fields).toEqual([
      expect.objectContaining({
        rect: { x: 101, y: 101, w: 198, h: 22 },
        source: "click",
        focus: 0,
        missed: null,
        value: null,
      }),
    ]);
    expect(actions.zones.map((z) => z.clicks.map((c) => c.event))).toEqual([[2]]);
    expect(actions.steps.map((s) => s.kind)).toEqual(["field", "zone"]);
    expect(actions.absorbed).toEqual(new Map([[2, "typing"]]));
  });

  it("без клика — место по всему кадру; с --text — верное значение", async () => {
    const { actions } = await draft(
      [{ id: 1, t: 0, px: form }, { id: 2, t: 1200, px: typed(form) }, { id: 3, t: 3000, px: done }],
      [text(1000, 1, 8, "Вх-1245"), click(2500, 2, 60, 214)],
      { text: true },
    );
    expect(actions.fields[0]).toMatchObject({ source: "frame", focus: null, value: "Вх-1245" });
  });

  it("клик в подпись поля — подсказкой не стал, остаётся зоной", async () => {
    const { actions } = await draft(
      [{ id: 1, t: 0, px: form }, { id: 2, t: 1200, px: typed(form) }, { id: 3, t: 3000, px: done }],
      [click(500, 1, 40, 112), text(1000, 1, 8), click(2500, 2, 60, 214)],
    );
    expect(actions.fields[0]).toMatchObject({ source: "frame", focus: null, missed: 0 });
    expect(actions.zones.map((z) => z.clicks.map((c) => [c.event, c.outcome.kind]))).toEqual([
      [[0, "none"]],
      [[2, "goto"]],
    ]);
  });

  it("экран не изменился — «Здесь вводили текст»", async () => {
    const { actions } = await draft(
      [{ id: 1, t: 0, px: form }, { id: 2, t: 3000, px: done }],
      [text(1000, 1, 5), click(2500, 1, 60, 214)],
    );
    expect(actions.fields).toEqual([]);
    expect(actions.notes).toEqual([{ kind: "text-no-place", event: 0, length: 5 }]);
  });

  it("автодополнение под полем: клик по нему — выбор значения, не зона", async () => {
    const list = { x: 100, y: 126, w: 200, h: 60 };
    const suggesting = paint(typed(form, 24), list, [245, 245, 200]);
    const chosen = typed(form, 120);
    const { actions } = await draft(
      [
        { id: 1, t: 0, px: form },
        { id: 2, t: 1200, px: suggesting },
        { id: 3, t: 2200, px: chosen },
        { id: 4, t: 4000, px: done },
      ],
      [click(500, 1, 150, 112), text(1000, 1, 3), click(2000, 2, 150, 140), click(3500, 3, 60, 214)],
    );
    expect(actions.fields[0]).toMatchObject({ focus: 0, suggest: { x: 96, y: 128, w: 208, h: 64 } });
    expect(actions.notes).toEqual([{ kind: "suggest-choice", event: 2, field: 0 }]);
    expect(actions.zones.map((z) => z.clicks.map((c) => c.event))).toEqual([[3]]);
    expect(actions.absorbed.get(2)).toBe("suggest");
  });
});
