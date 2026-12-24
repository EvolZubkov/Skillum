/**
 * @module features/sim-editor/__tests__/mark-fit
 * @description Decision 145, card 5.16: «Подогнать отметки по скриншоту». The outline of a circle or a box is found in
 * a piece of the scene (found, none, a letter beside it, a line running off the piece, a checked circle with its dot);
 * the words of the result; the marks set in one edit; the arrows move the mark of the current option, not the place;
 * the button of the place panel.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Rect4, Scenario } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { nudgeMark, setMarks } from "../document/fields";
import { sceneOf } from "../document/objects";
import { fitMessage, markSlots, outlineAt, searchBox, type ScenePixels } from "../canvas/mark-fit";
import { FieldPlacePanel } from "../inspector/field-place-panel";

const D = "monitor-wuxga";
const S1 = "scene-1";

/** «Способ доставки» with three options and «Срочный» on the first scene; «рег. номер» is a text field. */
function example(): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [
    { title: "Карточка документа", file: "/f/1", w: 1920, h: 1200 },
  ], {}).scenario;
  const [a] = s.variants[0].scenes;
  return {
    ...s,
    fields: [
      { id: "num", title: "рег. номер", kind: "text" },
      {
        id: "delivery", title: "Способ доставки", kind: "choice",
        options: [{ label: "Почта", value: "post" }, { label: "Электронно", value: "digital" }, { label: "Курьер", value: "courier" }],
      },
      { id: "urgent", title: "Срочный", kind: "check" },
    ],
    variants: [{
      ...s.variants[0],
      scenes: [{
        ...a,
        fields: [
          { field: "num", x: 422, y: 348, w: 480, h: 72 },
          {
            field: "delivery",
            options: [
              { value: "post", mark: [422, 800, 28, 28], hit: [422, 800, 344, 28] },
              { value: "digital", mark: [422, 848, 28, 28], hit: [422, 848, 344, 28] },
              { value: "courier", mark: [422, 896, 28, 28], hit: [422, 896, 344, 28] },
            ],
          },
          { field: "urgent", mark: [422, 960, 28, 28], hit: [422, 960, 200, 28] },
        ],
      }],
    }],
  };
}
const place = (s: Scenario, field: string) => sceneOf(s, D, S1)!.fields!.find((p) => p.field === field)!;

/** A white piece of `w × h` standing at `(x, y)` with a painter of dark pixels in piece coordinates. */
function piece(x: number, y: number, w: number, h: number, paint: (set: (px: number, py: number) => void) => void): ScenePixels {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  paint((px, py) => {
    if (px < 0 || py < 0 || px >= w || py >= h) return;
    const o = (py * w + px) * 4;
    data[o] = 40; data[o + 1] = 40; data[o + 2] = 40;
  });
  return { data, width: w, height: h, x, y };
}

/** A ring of radius `r` round `(cx, cy)`, two pixels thick. */
function ring(set: (x: number, y: number) => void, cx: number, cy: number, r: number) {
  for (let y = cy - r - 1; y <= cy + r + 1; y += 1) {
    for (let x = cx - r - 1; x <= cx + r + 1; x += 1) {
      const d = Math.hypot(x - cx, y - cy);
      if (d <= r && d > r - 2) set(x, y);
    }
  }
}

describe("контур отметки на скриншоте (карточка 5.16)", () => {
  // The guess 361,405 32×32 of the travel demo, the circle 360,406 30×30 on the screenshot.
  const guess: Rect4 = [361, 405, 32, 32];
  const box = searchBox(guess);

  it("область поиска — угаданная отметка с запасом в половину стороны", () => {
    expect(box).toEqual({ x: 345, y: 389, w: 64, h: 64 });
  });

  it("кружок рядом с угаданной отметкой найден, отметка берёт его внешние границы", () => {
    const px = piece(box.x, box.y, box.w, box.h, (set) => ring(set, 375 - box.x, 421 - box.y, 15));
    expect(outlineAt(px, [377, 421])).toEqual([360, 406, 31, 31]);
  });

  it("выбранный кружок с точкой внутри — берётся внешний контур, не точка", () => {
    const px = piece(box.x, box.y, box.w, box.h, (set) => {
      ring(set, 30, 32, 15);
      for (let y = 27; y <= 37; y += 1) for (let x = 25; x <= 35; x += 1) if (Math.hypot(x - 30, y - 32) <= 5) set(x, y);
    });
    const r = outlineAt(px, [377, 421])!;
    expect(r[2]).toBeGreaterThanOrEqual(29);
    expect(r[3]).toBeGreaterThanOrEqual(29);
  });

  it("пустой фон — контура нет", () => {
    expect(outlineAt(piece(box.x, box.y, box.w, box.h, () => {}), [377, 421])).toBeNull();
  });

  it("буква подписи рядом — не кружок: слишком вытянута или мала, отметка остаётся", () => {
    const px = piece(box.x, box.y, box.w, box.h, (set) => {
      for (let y = 20; y < 40; y += 1) { set(40, y); set(41, y); }
      for (let y = 30; y < 33; y += 1) for (let x = 20; x < 24; x += 1) set(x, y);
    });
    expect(outlineAt(px, [377, 421])).toBeNull();
  });

  it("квадратик рядом с буквой — квадратик и найден", () => {
    const px = piece(box.x, box.y, box.w, box.h, (set) => {
      for (let i = 18; i <= 41; i += 1) { set(i, 18); set(i, 41); set(18, i); set(41, i); }
      for (let y = 22; y < 40; y += 1) set(52, y);
    });
    expect(outlineAt(px, [377, 421])).toEqual([363, 407, 24, 24]);
  });

  it("линия, уходящая за край куска, — часть панели, а не отметка", () => {
    const px = piece(box.x, box.y, box.w, box.h, (set) => { for (let x = 0; x < box.w; x += 1) set(x, 30); });
    expect(outlineAt(px, [377, 421])).toBeNull();
  });
});

describe("слова итога (карточка 5.16)", () => {
  it("варианты: «N из M» и у кого контур не найден", () => {
    expect(fitMessage({ moved: [], total: 3, found: 2, missed: ["Курьер"] }, false).text)
      .toBe("Отметки подогнаны по скриншоту: 2 из 3 · у «Курьер» контур не найден · Ctrl+Z — вернуть прежние рамки");
    expect(fitMessage({ moved: [], total: 3, found: 3, missed: [] }, false).text)
      .toBe("Отметки подогнаны по скриншоту: 3 из 3 · Ctrl+Z — вернуть прежние рамки");
  });

  it("ничего не найдено — отметки не подогнаны", () => {
    expect(fitMessage({ moved: [], total: 3, found: 0, missed: ["Почта", "Электронно", "Курьер"] }, false))
      .toEqual({ text: "Отметки не подогнаны: на скриншоте у вариантов не найден кружок или квадратик", found: false });
    expect(fitMessage({ moved: [], total: 1, found: 0, missed: ["Срочный"] }, true).text)
      .toBe("Отметка не подогнана: на скриншоте не найден квадратик");
    expect(fitMessage({ moved: [], total: 1, found: 1, missed: [] }, true).text)
      .toBe("Отметка подогнана по скриншоту · Ctrl+Z — вернуть прежние рамки");
  });
});

describe("отметки места: подгонка и стрелки", () => {
  it("отметки есть у вариантов и у флажка, у текстового поля — нет", () => {
    const s = example();
    expect(markSlots(s, place(s, "delivery")).map((m) => m.title)).toEqual(["Почта", "Электронно", "Курьер"]);
    expect(markSlots(s, place(s, "urgent"))).toEqual([{ title: "Срочный", mark: [422, 960, 28, 28] }]);
    expect(markSlots(s, place(s, "num"))).toEqual([]);
  });

  it("найденные рамки ставятся одной правкой, зоны нажатия не меняются", () => {
    const s = setMarks(example(), D, S1, "delivery", [{ option: "post", mark: [424, 801, 26, 26] }, { option: "courier", mark: [423, 897, 26, 26] }])!;
    const o = place(s, "delivery").options!;
    expect(o.map((x) => x.mark)).toEqual([[424, 801, 26, 26], [422, 848, 28, 28], [423, 897, 26, 26]]);
    expect(o.map((x) => x.hit)).toEqual(place(example(), "delivery").options!.map((x) => x.hit));
    expect(place(setMarks(example(), D, S1, "urgent", [{ mark: [425, 962, 24, 24] }])!, "urgent").mark).toEqual([425, 962, 24, 24]);
  });

  it("стрелки двигают отметку текущего варианта (по умолчанию — первого), зона нажатия на месте", () => {
    const s = example();
    const a = nudgeMark(s, D, S1, "delivery", "digital", 1, 0)!;
    expect(place(a, "delivery").options!.map((x) => x.mark)).toEqual([[422, 800, 28, 28], [423, 848, 28, 28], [422, 896, 28, 28]]);
    expect(place(a, "delivery").options![1].hit).toEqual([422, 848, 344, 28]);
    expect(place(nudgeMark(s, D, S1, "delivery", null, 0, -10)!, "delivery").options![0].mark).toEqual([422, 790, 28, 28]);
    expect(place(nudgeMark(s, D, S1, "urgent", null, 0, 1)!, "urgent").mark).toEqual([422, 961, 28, 28]);
  });

  it("у текстового поля стрелки не трогают отметку — двигается место целиком", () => {
    expect(nudgeMark(example(), D, S1, "num", null, 1, 0)).toBeNull();
  });
});

describe("кнопка в панели места (карточка 5.16)", () => {
  const props = (s: Scenario) => ({
    scenario: s, variant: s.variants[0], scene: sceneOf(s, D, S1)!, option: null, onOption: () => {}, apply: () => {},
    onSelect: () => {}, onPickListImage: () => {},
  });

  it("у вариантов — «Подогнать отметки по скриншоту», у флажка — «Подогнать отметку по скриншоту»", () => {
    const s = example();
    const onFit = vi.fn();
    const { unmount } = render(<FieldPlacePanel {...props(s)} place={place(s, "delivery")} onFitMarks={onFit} />);
    fireEvent.click(screen.getByText("Подогнать отметки по скриншоту"));
    expect(onFit).toHaveBeenCalledTimes(1);
    unmount();
    render(<FieldPlacePanel {...props(s)} place={place(s, "urgent")} onFitMarks={onFit} />);
    fireEvent.click(screen.getByText("Подогнать отметку по скриншоту"));
    expect(onFit).toHaveBeenCalledTimes(2);
  });

  it("у текстового поля кнопки нет", () => {
    const s = example();
    render(<FieldPlacePanel {...props(s)} place={place(s, "num")} onFitMarks={() => {}} />);
    expect(screen.queryByText(/Подогнать отметк/)).toBeNull();
  });
});
