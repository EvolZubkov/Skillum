/**
 * @module features/sim-editor/__tests__/replace
 * @description Plan Э3, task 9: replacing the image of an element — the same size at once, another size by
 * «Вписать с полями» or «Растянуть с обрезкой» with the proportions kept (Э3-10), zones staying in place (Э3-15), a new
 * file and the replacement as one edit undone by one Ctrl+Z, «Изображение N» for a pasted image (decision 52).
 */
import { describe, it, expect } from "vitest";
import type { Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { addZone, sceneOf } from "../document/objects";
import { editorReducer, initEditorState } from "../document/editor-state";
import { elementAt, statusLine } from "../canvas/gesture";
import { sceneAddMenu } from "../tree/row-menus";
import { imageFileOf, pasteRefusal } from "../media/clipboard";
import { firstPick } from "../media/pick-dialog";
import {
  elementWithNew, fitFrame, fitText, pastedTitle, replaceMediaFile, replacedText, replaceWith, replaceWithNew,
} from "../media/replace";

const D = "monitor-wuxga";

/** A scene from a 1920 × 1200 screenshot in «Экраны», a zone on it, two more images. */
function base(): Scenario {
  let s = loadScreenshots(emptyScenario({ title: "Сценарий", task: "Задание" }), D, [{ title: "Карточка", file: "/f/1", w: 1920, h: 1200 }], {}).scenario;
  s = {
    ...s,
    mediaFolders: [{ id: "screens", title: "Экраны" }],
    media: [
      { ...s.media[0], folder: "screens" },
      { id: "img-same", title: "Карточка, декабрь", folder: "screens", file: "/f/2", w: 1920, h: 1200 },
      { id: "img-wide", title: "Карточка, широкая", folder: "screens", file: "/f/3", w: 1920, h: 1080 },
    ],
  };
  return addZone(s, D, "scene-1", { shape: "rect", x: 100, y: 100, w: 50, h: 20 })!.scenario;
}

const bg = (s: Scenario) => sceneOf(s, D, "scene-1")!.elements!.find((e) => e.id === "bg")!;

describe("вписывание", () => {
  it("с полями — всё изображение, поля поровну; с обрезкой — место заполнено, пропорции те же", () => {
    const place = { x: 0, y: 0, w: 1920, h: 1200 };
    const fit = fitFrame(place, { w: 1920, h: 1080 }, "fit");
    expect(fit).toEqual({ x: 0, y: 60, w: 1920, h: 1080 });
    expect(fitText(place, fit, "fit")).toBe("Поля: сверху 60 px, снизу 60 px");
    const fill = fitFrame(place, { w: 1920, h: 1080 }, "fill");
    expect(fill.h).toBe(1200);
    expect(fill.w / fill.h).toBeCloseTo(1920 / 1080, 2);
    expect(fitText(place, fill, "fill")).toBe(`Обрезка: слева ${-fill.x} px, справа ${fill.w - 1920 + fill.x} px`);
    expect(fitText(place, place, "fit")).toBe("Без полей и обрезки");
  });

  it("обрезка и поля поровну с обеих сторон даже при нечётном остатке", () => {
    const place = { x: 0, y: 0, w: 1920, h: 1200 };
    const fill = fitFrame(place, { w: 1920, h: 1080 }, "fill");
    expect(fill).toEqual({ x: -107, y: 0, w: 2134, h: 1200 });
    expect(fitText(place, fill, "fill")).toBe("Обрезка: слева 107 px, справа 107 px");
    const fit = fitFrame({ x: 10, y: 20, w: 301, h: 100 }, { w: 100, h: 100 }, "fit");
    expect(fit.x - 10).toBe(10 + 301 - (fit.x + fit.w));
  });
});

describe("замена", () => {
  it("размер совпал — замена сразу, место прежнее", () => {
    const s = replaceWith(base(), D, "scene-1", "bg", "img-same")!;
    expect(bg(s)).toEqual({ id: "bg", media: "img-same", x: 0, y: 0 });
    expect(replacedText(s, D, "scene-1", "bg", "img-same")).toBe("Скриншот сцены «Карточка» — «Карточка, декабрь»");
  });

  it("размер не совпал — рамка по способу, зоны на месте", () => {
    const s0 = base();
    const fit = replaceWith(s0, D, "scene-1", "bg", "img-wide", "fit")!;
    expect(bg(fit)).toMatchObject({ media: "img-wide", x: 0, y: 60, w: 1920, h: 1080 });
    const fill = replaceWith(s0, D, "scene-1", "bg", "img-wide", "fill")!;
    expect(bg(fill)).toMatchObject({ media: "img-wide", h: 1200, y: 0 });
    expect(sceneOf(fit, D, "scene-1")!.zones).toEqual(sceneOf(s0, D, "scene-1")!.zones);
  });

  it("новый файл ложится в папку заменяемого, замена с ним — одна правка", () => {
    const s0 = base();
    const r = replaceWithNew(s0, D, "scene-1", "bg", { title: "Карточка", file: "/u/9", w: 1920, h: 1200 })!;
    const m = r.scenario.media.find((x) => x.id === r.media)!;
    expect(m).toMatchObject({ title: "Карточка_001", folder: "screens" });
    expect(bg(r.scenario).media).toBe(r.media);
    let st = initEditorState(s0);
    st = editorReducer(st, { type: "apply", label: "Заменить изображение", run: () => r.scenario });
    st = editorReducer(st, { type: "undo" });
    expect(st.history.present).toBe(s0);
  });

  it("вставка из буфера: «Изображение N» и новый элемент", () => {
    const s0 = base();
    expect(pastedTitle(s0, undefined)).toBe("Изображение 1");
    const r = elementWithNew(s0, D, "scene-1", { title: pastedTitle(s0, undefined), file: "/u/p", w: 300, h: 200 }, [10, 20])!;
    expect(r.scenario.media.at(-1)).toMatchObject({ title: "Изображение 1" });
    expect(pastedTitle(r.scenario, undefined)).toBe("Изображение 2");
    expect(sceneOf(r.scenario, D, "scene-1")!.elements!.at(-1)).toMatchObject({ x: 10, y: 20 });
  });

  it("«Заменить файл» в галерее — тот же id, новый файл", () => {
    const s = replaceMediaFile(base(), "img-same", { title: "x", file: "/u/n", w: 10, h: 20 })!;
    expect(s.media.find((m) => m.id === "img-same")).toMatchObject({ title: "Карточка, декабрь", file: "/u/n", w: 10, h: 20 });
  });
});

describe("перетаскивание файла и вставка", () => {
  it("файл на элементе заменяет его, на скриншоте сцены — новый элемент", () => {
    const s0 = elementWithNew(base(), D, "scene-1", { title: "Кнопка", file: "/u/b", w: 100, h: 40 }, [200, 300])!.scenario;
    const sc = sceneOf(s0, D, "scene-1")!;
    expect(elementAt(s0, sc, [250, 320])).toBe("el-1");
    expect(elementAt(s0, sc, [10, 10])).toBeNull();
    expect(statusLine({ kind: "dropFile", scene: "Карточка", element: "el-1" })).toBe("Отпустите — изображение заменит элемент «el-1»");
    expect(statusLine({ kind: "dropFile", scene: "Карточка", element: null })).toContain("станет элементом сцены «Карточка»");
  });

  it("«+» сцены вставляет элемент и зону", () => {
    const items = sceneAddMenu().filter((e) => e.kind === "item");
    expect(items.slice(0, 2).map((e) => [e.kind === "item" && e.label, e.kind === "item" && !e.disabled])).toEqual([["Элемент", true], ["Зона", true]]);
  });

  it("«Вставить» всегда доступна; нечего вставить — сообщение, без доступа — подсказка Ctrl+V (4.13)", () => {
    const png = new File(["b"], "b.png", { type: "image/png" });
    expect(pasteRefusal({ file: png }, false)).toBeNull();
    expect(pasteRefusal({ none: true }, true)).toBeNull();
    expect(pasteRefusal({ none: true }, false)).toBe("В буфере обмена нет изображения");
    expect(pasteRefusal({ denied: true }, false)).toBe("Браузер не дал доступ к буферу: нажмите Ctrl+V");
  });

  it("из вставленных данных берётся файл изображения", () => {
    const txt = new File(["a"], "a.txt", { type: "text/plain" });
    const png = new File(["b"], "b.png", { type: "image/png" });
    expect(imageFileOf({ files: [txt, png] } as unknown as DataTransfer)).toBe(png);
    expect(imageFileOf({ files: [txt] } as unknown as DataTransfer)).toBeNull();
    expect(imageFileOf(null)).toBeNull();
  });

  it("окно галереи открывается на изображении после текущего", () => {
    expect(firstPick(["a", "b", "c"], "b")).toBe("c");
    expect(firstPick(["a", "b", "c"], "c")).toBe("a");
    expect(firstPick(["a"], "a")).toBeNull();
    expect(firstPick(["a", "b"], undefined)).toBe("a");
  });
});
