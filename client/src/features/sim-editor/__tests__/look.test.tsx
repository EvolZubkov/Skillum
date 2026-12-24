/**
 * @module features/sim-editor/__tests__/look
 * @description Plan Э4, task 7: the look of the information system and the fonts (cards 8.7 – 8.12; decisions Э4-8 –
 * Э4-10, Э4-22, Э4-23). A place inherits the scenario's values «как в сценарии» and returns to them with «Вернуть как
 * в сценарии»; the canvas and the player style a field by one function; the pipette reads the colour of a pixel; a font
 * is named by its file, checked by its bytes and limits; a repeated face is an error of the checks.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { placeFrame, placeTextStyle, textCss } from "@shared/sim/field-look";
import { validateScenario } from "@shared/sim/validate";
import { MAX_FONT_BYTES } from "@shared/sim/limits";
import { loadScreenshots } from "../document/commands";
import { addFieldWithPlace } from "../document/fields";
import { addFonts, familyUsed, fontFromFileName, removeFont, setFont, setLook, setPlaceLook } from "../document/look";
import { checkFont, formatRefusal, uploadFonts, FONT_TOO_BIG, FONTS_TOO_BIG } from "../inspector/font-upload";
import { faceText, lookFace, PlaceFrameFields, PlaceTextFields } from "../inspector/look-panel";
import { FontSelect, RESET_LABEL } from "../inspector/look-fields";
import { hexOf } from "../canvas/pipette";

const D = "monitor-wuxga";
const S1 = "scene-1";

/** One scene with a text field «рег. номер» on it. */
function example(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [{ title: "Карточка", file: "/api/media/a1", w: 1920, h: 1200 }], {}).scenario;
  return addFieldWithPlace(s, { title: "рег. номер", kind: "text" }, D, S1, { x: 10, y: 10, w: 300, h: 40 })!.scenario;
}

/** A file of given bytes. */
const file = (name: string, head: string, size = head.length) => {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < head.length; i++) bytes[i] = head.charCodeAt(i);
  return new File([bytes], name);
};

describe("вид информационной системы", () => {
  it("значение записывается, пустое — убирается вместе с разделом", () => {
    const s = setLook(example(), { text: { font: "Golos Text", size: 24 } })!;
    expect(s.look).toEqual({ text: { font: "Golos Text", size: 24 } });
    const back = setLook(s, { text: { font: undefined, size: undefined } })!;
    expect(back.look).toBeUndefined();
    expect(setLook(back, { text: { font: undefined } })).toBeNull();
  });

  it("начертание сценария: обычное, прямое и влево не пишутся", () => {
    expect(lookFace({ bold: false })).toEqual({ bold: undefined });
    expect(lookFace({ align: "left" })).toEqual({ align: undefined });
    expect(lookFace({ align: "center" })).toEqual({ align: "center" });
  });

  it("место поля: как в сценарии, своё значение поверх, «Вернуть как в сценарии»", () => {
    let s = setLook(example(), { text: { font: "Golos Text", indent: 20 }, frame: { focus: { background: "#FFFFFF" } } })!;
    const place = () => s.variants[0].scenes[0].fields![0];
    expect(placeTextStyle(s.look, place())).toMatchObject({ font: "Golos Text", indent: 20 });
    s = setPlaceLook(s, D, S1, place().field, { style: { indent: 12 }, frame: { focus: { background: "#FEF3C7" } } })!;
    expect(placeTextStyle(s.look, place()).indent).toBe(12);
    expect(placeFrame(s.look, place(), "focus").background).toBe("#FEF3C7");
    s = setPlaceLook(s, D, S1, place().field, { style: { indent: undefined }, frame: { focus: { background: undefined } } })!;
    expect(place().style).toBeUndefined();
    expect(place().frame).toBeUndefined();
  });

  it("одна функция стилей у холста и плеера: размер по высоте поля, цвет по умолчанию", () => {
    const css = textCss(placeTextStyle(undefined, {}), 60);
    expect(css.fontSize).toBe("20px");
    expect(css.color).toBe("#16181D");
    expect(css.paddingLeft).toBe("12px");
  });

  it("свойства места: подсказки «как в сценарии» и сброс только у своих значений", () => {
    let s = setLook(example(), { text: { size: 24 } })!;
    const field = s.variants[0].scenes[0].fields![0].field;
    s = setPlaceLook(s, D, S1, field, { style: { indent: 12 } })!;
    const place = s.variants[0].scenes[0].fields![0];
    const apply = vi.fn();
    render(<PlaceTextFields scenario={s} device={D} scene={S1} place={place} apply={apply} pipette={{ key: null, toggle: () => {} }} />);
    expect(screen.getByLabelText("Размер").getAttribute("placeholder")).toBe("24 · как в сценарии");
    expect(screen.getAllByRole("button", { name: RESET_LABEL })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: RESET_LABEL }));
    const run = apply.mock.calls[0][1] as (x: Scenario) => Scenario;
    expect(run(s).variants[0].scenes[0].fields![0].style).toBeUndefined();
  });

  it("рамка места: толщина «как в сценарии», пипетка у каждого цвета", () => {
    const s = example();
    const place = s.variants[0].scenes[0].fields![0];
    const toggle = vi.fn();
    render(<PlaceFrameFields scenario={s} device={D} scene={S1} place={place} apply={() => {}} pipette={{ key: null, toggle }} />);
    expect(screen.getByLabelText("Толщина рамки").getAttribute("placeholder")).toBe("2 · как в сценарии");
    const pipettes = screen.getAllByRole("button", { name: "Взять цвет со сцены" });
    expect(pipettes).toHaveLength(4);
    fireEvent.click(pipettes[3]);
    expect(toggle).toHaveBeenCalledWith(`place:${place.field}:focus:background`, expect.any(Function));
  });
});

describe("список шрифтов места (8.10, 8.11)", () => {
  it("«Как в сценарии» первым, шрифты сценария и системные; имя не из списка — «Использовать «…»»", () => {
    const s = addFonts(example(), [{ family: "Golos Text", weight: 400, style: "normal", file: "/api/media/f1" }])!;
    const onChange = vi.fn();
    render(<FontSelect scenario={s} label="Шрифт" value={undefined} inherited="Golos Text" onChange={onChange} />);
    const trigger = screen.getByRole("button", { name: /Golos Text · как в сценарии/ });
    fireEvent.click(trigger);
    expect(screen.getByRole("option", { name: "Как в сценарии · Golos Text" })).toBeTruthy();
    expect(screen.getByText("Шрифты сценария")).toBeTruthy();
    expect(screen.getByText("Системные")).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "PT Sans" } });
    expect(screen.getByText("Такого шрифта нет в списке")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    expect(onChange).toHaveBeenCalledWith("PT Sans");
  });

  it("меню в портале: поиск получает фокус, Esc тратится на меню, а не на окно", () => {
    render(<FontSelect scenario={example()} label="Шрифт" value={undefined} inherited="Segoe UI" onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Segoe UI · как в сценарии/ }));
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
    const esc = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    document.dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
  });
});

describe("пипетка", () => {
  it("цвет пикселя — #RRGGBB", () => {
    expect(hexOf(17, 24, 39)).toBe("#111827");
    expect(hexOf(300, -1, 255.4)).toBe("#FF00FF");
  });
});

describe("шрифты", () => {
  it("семейство и начертание по имени файла (Э4-23)", () => {
    expect(fontFromFileName("Golos-Text-Bold.woff2")).toEqual({ family: "Golos Text", weight: 700, style: "normal" });
    expect(fontFromFileName("golos_text_regular.woff2")).toEqual({ family: "golos text", weight: 400, style: "normal" });
    expect(fontFromFileName("PT-Sans-BoldItalic.ttf")).toEqual({ family: "PT Sans", weight: 700, style: "italic" });
    expect(fontFromFileName("Roboto-SemiBold.otf").weight).toBe(700);
    expect(fontFromFileName("Bold.woff").family).toBe("Bold");
    expect(faceText({ weight: 700, style: "italic" })).toBe("полужирный курсив");
  });

  it("проверка до отправки: формат по байтам, лимит файла и суммы", async () => {
    expect(await checkFont(file("a.woff2", "wOF2"), 0)).toEqual({ format: "woff2" });
    expect(await checkFont(file("golos-ui.eot", "XXXX"), 0)).toEqual({ reason: "Формат EOT не поддерживается" });
    expect(await checkFont(file("big.ttf", "\u0000\u0001\u0000\u0000", MAX_FONT_BYTES + 1), 0)).toEqual({ reason: FONT_TOO_BIG });
    expect(await checkFont(file("a.otf", "OTTO", 1000), 4 * 1024 * 1024 - 10)).toEqual({ reason: FONTS_TOO_BIG });
    expect(formatRefusal("noext")).toBe("Формат не поддерживается");
  });

  it("загрузка: принятые становятся шрифтами, отклонённые — с причиной", async () => {
    const store = vi.fn(async (f: File) => `/api/media/${f.name.length}`);
    const r = await uploadFonts([file("Golos-Text-Regular.woff2", "wOF2"), file("golos-ui.eot", "XXXX")], 0, { store });
    expect(r.fonts).toEqual([{ family: "Golos Text", weight: 400, style: "normal", file: "/api/media/24" }]);
    expect(r.refused).toMatchObject([{ name: "golos-ui.eot", reason: "Формат EOT не поддерживается" }]);
    expect(store).toHaveBeenCalledTimes(1);
  });

  it("добавить, исправить, удалить; используется ли семейство", () => {
    let s = addFonts(example(), [
      { family: "Golos Text", weight: 400, style: "normal", file: "/api/media/f1" },
      { family: "Golos Text", weight: 700, style: "normal", file: "/api/media/f2" },
    ])!;
    expect(s.fonts).toEqual([
      { id: "font-1", family: "Golos Text", file: "/api/media/f1" },
      { id: "font-2", family: "Golos Text", weight: 700, file: "/api/media/f2" },
    ]);
    expect(familyUsed(s, "Golos Text")).toBe(false);
    s = setLook(s, { text: { font: "Golos Text" } })!;
    expect(familyUsed(s, "Golos Text")).toBe(true);
    s = setFont(s, "font-2", { weight: 400 })!;
    expect(s.fonts![1].weight).toBeUndefined();
    expect(validateScenario(s, { mode: "stored" }).errors.some((e) => e.includes("уже есть у шрифта font-1"))).toBe(true);
    s = removeFont(removeFont(s, "font-2")!, "font-1")!;
    expect(s.fonts).toBeUndefined();
  });
});
