/**
 * @module features/sim-editor/__tests__/field-overlay
 * @description «Поле поверх скриншота» in the editor (decision 144, cards 5.13 – 5.15, 8.22): the frame of a place keeps
 * «Закрывать скриншот под полем» and «Кнопка справа» beside its states; «Взять вид со скриншота» reads the colour that
 * fills the frame and leaves a picture alone; «Текст в пустом поле» is a property of the field, shared by every scene,
 * and a check box has none; its colour is in the look of the system and may be the place's own.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addFieldWithPlace, setFieldProps } from "../document/fields";
import { setPlaceLook } from "../document/look";
import { PlaceFrameFields, PlaceTextFields } from "../inspector/look-panel";
import { PlaceholderField } from "../inspector/field-place-panel";
import { dominantColor, sampleBox, takesScreenshotLook } from "../canvas/screenshot-look";

const D = "monitor-wuxga";
const S1 = "scene-1";
const PIPETTE = { key: null, toggle: () => {} };

/** One scene with a text field «тема» and a check box «срочно». */
function example(): Scenario {
  let s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [{ title: "Карточка", file: "/api/media/a1", w: 1920, h: 1200 }], {}).scenario;
  s = addFieldWithPlace(s, { title: "тема", kind: "text" }, D, S1, { x: 10, y: 10, w: 300, h: 40 })!.scenario;
  return addFieldWithPlace(s, { title: "срочно", kind: "check" }, D, S1, { x: 10, y: 80, w: 200, h: 30 })!.scenario;
}

const places = (s: Scenario) => s.variants[0].scenes[0].fields!;

/**
 * A canvas stand-in whose pixels are given: `getImageData` answers the box asked for.
 *
 * @param w - Width.
 * @param h - Height.
 * @param pixel - The colour of a pixel, `[r, g, b]`.
 * @returns The canvas.
 */
function fakeCanvas(w: number, h: number, pixel: (x: number, y: number) => [number, number, number]): HTMLCanvasElement {
  const getImageData = (x0: number, y0: number, bw: number, bh: number) => {
    const data = new Uint8ClampedArray(bw * bh * 4);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const [r, g, b] = pixel(x0 + x, y0 + y);
        data.set([r, g, b, 255], (y * bw + x) * 4);
      }
    }
    return { data };
  };
  return { width: w, height: h, getContext: () => ({ getImageData }) } as unknown as HTMLCanvasElement;
}

describe("рамка и фон места (5.13, 5.14)", () => {
  it("cover и trailing пишутся рядом с состояниями и убираются вместе с ними", () => {
    const s0 = example();
    const field = places(s0)[0].field;
    let s = setPlaceLook(s0, D, S1, field, { frame: { cover: true, trailing: 36, normal: { borderColor: "transparent" } } })!;
    expect(places(s)[0].frame).toEqual({ normal: { borderColor: "transparent" }, cover: true, trailing: 36 });
    s = setPlaceLook(s, D, S1, field, { frame: { normal: { borderColor: undefined } } })!;
    expect(places(s)[0].frame).toEqual({ cover: true, trailing: 36 });
    s = setPlaceLook(s, D, S1, field, { frame: { cover: undefined, trailing: undefined } })!;
    expect(places(s)[0].frame).toBeUndefined();
  });

  it("у списка — «Закрывать скриншот под полем» и кнопка по высоте поля; у текста — 0", () => {
    const s = example();
    const place = { ...places(s)[0], view: "list" as const };
    const apply = vi.fn();
    const { unmount } = render(<PlaceFrameFields scenario={s} device={D} scene={S1} place={place} apply={apply} pipette={PIPETTE} list onSample={() => {}} />);
    expect(screen.getByLabelText("Кнопка справа").getAttribute("placeholder")).toBe("40 · по высоте поля");
    fireEvent.click(screen.getByLabelText(/Закрывать скриншот под полем/));
    const run = apply.mock.calls[0][1] as (x: Scenario) => Scenario;
    expect(places(run(s))[0].frame).toEqual({ cover: true });
    unmount();
    render(<PlaceFrameFields scenario={s} device={D} scene={S1} place={places(s)[0]} apply={apply} pipette={PIPETTE} />);
    expect(screen.queryByLabelText(/Закрывать скриншот/)).toBeNull();
    expect(screen.getByLabelText("Кнопка справа").getAttribute("placeholder")).toBe("0");
    expect(screen.queryByRole("button", { name: "Взять вид со скриншота" })).toBeNull();
  });

  it("«Взять вид со скриншота» зовёт окно", () => {
    const s = example();
    const onSample = vi.fn();
    render(<PlaceFrameFields scenario={s} device={D} scene={S1} place={places(s)[0]} apply={() => {}} pipette={PIPETTE} onSample={onSample} />);
    fireEvent.click(screen.getByRole("button", { name: "Взять вид со скриншота" }));
    expect(onSample).toHaveBeenCalledOnce();
  });
});

describe("вид со скриншота", () => {
  it("фон — цвет, который занимает больше половины рамки, буквы на нём не мешают", () => {
    const canvas = fakeCanvas(100, 40, (x) => (x >= 10 && x < 20 ? [0, 0, 0] : [244, 245, 247]));
    expect(dominantColor(canvas, { x: 0, y: 0, w: 100, h: 40 })).toBe("#F4F5F7");
  });

  it("картинка или градиент — сплошного фона нет", () => {
    const canvas = fakeCanvas(100, 40, (x) => [x * 2, x, 0]);
    expect(dominantColor(canvas, { x: 0, y: 0, w: 100, h: 40 })).toBeNull();
  });

  it("цвет читается внутри рамки скриншота и без полосы кнопки", () => {
    expect(sampleBox({ field: "f", x: 10, y: 10, w: 300, h: 40, view: "list" }, true)).toEqual({ x: 12, y: 12, w: 256, h: 36 });
    expect(sampleBox({ field: "f", x: 10, y: 10, w: 300, h: 40 }, false)).toEqual({ x: 12, y: 12, w: 296, h: 36 });
  });

  it("вид берут текстовое поле и закрытый список; флажок и варианты — нет", () => {
    const s = example();
    const [text, check] = places(s);
    const def = (id: string) => s.fields!.find((f) => f.id === id);
    expect(takesScreenshotLook(def(text.field), text)).toBe(true);
    expect(takesScreenshotLook(def(check.field), check)).toBe(false);
  });
});

describe("текст в пустом поле (5.15, 8.22)", () => {
  it("свойство поля; пустое — убирается; у флажка не бывает", () => {
    const s = example();
    const [text, check] = places(s);
    const withText = setFieldProps(s, text.field, { placeholder: "Кратко: о чём документ" })!;
    expect(withText.fields!.find((f) => f.id === text.field)!.placeholder).toBe("Кратко: о чём документ");
    expect(setFieldProps(withText, text.field, { placeholder: undefined })!.fields!.find((f) => f.id === text.field)!.placeholder).toBeUndefined();
    expect(setFieldProps(s, check.field, { placeholder: "да" })).toBeNull();
  });

  it("поле ввода правит описание поля", () => {
    const s = example();
    const def = s.fields![0];
    const apply = vi.fn();
    render(<PlaceholderField field={def} apply={apply} />);
    const input = screen.getByLabelText("Текст в пустом поле");
    fireEvent.change(input, { target: { value: "  Номер из штампа  " } });
    fireEvent.blur(input);
    const run = apply.mock.calls[0][1] as (x: Scenario) => Scenario;
    expect(run(s).fields![0].placeholder).toBe("Номер из штампа");
  });

  it("цвет у места: как в сценарии, свой — со сбросом", () => {
    const s = example();
    const field = places(s)[0].field;
    const own = setPlaceLook(s, D, S1, field, { style: { placeholderColor: "#AAAAAA" } })!;
    render(<PlaceTextFields scenario={own} device={D} scene={S1} place={places(own)[0]} apply={() => {}} pipette={PIPETTE} empty />);
    expect(screen.getByText("Цвет текста в пустом поле")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Вернуть как в сценарии" })).toHaveLength(1);
  });
});
