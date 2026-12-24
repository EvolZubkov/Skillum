/**
 * @module features/sim-editor/__tests__/fragment-ui
 * @description Plan Э9, tasks 4, 6 and 7: the window «Вырезать фрагмент» (cards 12.13, 12.27, 12.28) — its words, the
 * name checks, the polygon hint and the keys; «Отметка» of a field place (card 5.5, decision Э9-9, question 3) — the
 * view of the mark, the two image slots with «Выбрать» and «Вырезать фрагмент», the player's icon with its settings
 * disabled; the entries of the gallery no longer disabled.
 */
import { afterEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Scenario, Scene } from "@shared/sim/contract";
import { emptyScenario } from "@shared/sim/presets";
import { loadScreenshots } from "../document/commands";
import { sceneOf } from "../document/objects";
import { FragmentDialog, drawHint } from "../fragment/fragment-dialog";
import { fragmentSource, type FragmentTarget } from "../fragment/target";
import { imageMenu } from "../gallery/menus";
import { FieldPlacePanel } from "../inspector/field-place-panel";

const D = "monitor-wuxga";
const S1 = "scene-1";

/** A scene with «Способ доставки» of three options and «Срочный», one more image in the gallery. */
function example(marks?: { checked?: string; unchecked?: string }): Scenario {
  const s = loadScreenshots(emptyScenario({ title: "С", task: "З" }), D, [{ title: "Карточка документа", file: "/f/1", w: 1920, h: 1200 }], {}).scenario;
  const [a] = s.variants[0].scenes;
  return {
    ...s,
    media: [...s.media, { id: "radio-on", title: "radio-on", file: "/f/r", w: 28, h: 28 }],
    fields: [
      { id: "delivery", title: "Способ доставки", kind: "choice", options: [{ label: "Почта", value: "post" }, { label: "Электронно", value: "digital" }] },
      { id: "urgent", title: "Срочный", kind: "check" },
    ],
    variants: [{
      ...s.variants[0],
      scenes: [{
        ...a,
        fields: [
          {
            field: "delivery",
            options: [
              { value: "post", mark: [422, 800, 28, 28], hit: [422, 800, 344, 28] },
              { value: "digital", mark: [422, 848, 28, 28], hit: [422, 848, 344, 28] },
            ],
            ...(marks ? { marks } : {}),
          },
          { field: "urgent", mark: [422, 960, 28, 28], hit: [422, 960, 200, 28] },
        ],
      }],
    }],
  };
}
const scene = (s: Scenario): Scene => sceneOf(s, D, S1)!;
const place = (s: Scenario, field: string) => scene(s).fields!.find((p) => p.field === field)!;

afterEach(cleanup);

describe("«Отметка» места поля (карточка 5.5, решение Э9-9)", () => {
  it("без изображений — значок плеера, его настройки погашены до правки формата", () => {
    const s = example();
    render(<FieldPlacePanel scenario={s} variant={s.variants[0]} scene={scene(s)} place={place(s, "delivery")} option="digital" onOption={() => {}} apply={() => {}} onSelect={() => {}} onPickListImage={() => {}} />);
    expect(screen.getByText("Отметка")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Значок плеера" }).getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByLabelText("Размер, % рамки") as HTMLInputElement).disabled).toBe(true);
  });

  it("«Изображение» — два слота; «Вырезать фрагмент» открывает вырезку у текущего варианта, «Выбрать» — галерею", () => {
    const s = example();
    const onFragment = vi.fn();
    const onPickMark = vi.fn();
    render(<FieldPlacePanel scenario={s} variant={s.variants[0]} scene={scene(s)} place={place(s, "delivery")} option="digital" onOption={() => {}} apply={() => {}} onSelect={() => {}} onPickListImage={() => {}} onFragment={onFragment} onPickMark={onPickMark} />);
    fireEvent.click(screen.getByRole("button", { name: "Изображение" }));
    expect(screen.getByText("Изображение отмеченного")).toBeTruthy();
    expect(screen.getByText("Изображение неотмеченного")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Вырезать фрагмент" })[0]);
    expect(onFragment).toHaveBeenCalledWith({ kind: "mark", device: D, scene: S1, field: "delivery", state: "checked", option: "digital" });
    fireEvent.click(screen.getAllByRole("button", { name: "Выбрать" })[1]);
    expect(onPickMark).toHaveBeenCalledWith("unchecked");
  });

  it("с изображениями — «Изображение»; переход на значок плеера снимает оба одной правкой", () => {
    const s = example({ checked: "radio-on", unchecked: "radio-on" });
    const apply = vi.fn();
    render(<FieldPlacePanel scenario={s} variant={s.variants[0]} scene={scene(s)} place={place(s, "delivery")} option={null} onOption={() => {}} apply={apply} onSelect={() => {}} onPickListImage={() => {}} />);
    expect(screen.getAllByText("radio-on")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Значок плеера" }));
    expect(apply).toHaveBeenCalledWith("Вид отметки: значок плеера", expect.any(Function));
    const run = apply.mock.calls[0][1] as (x: Scenario) => Scenario | null;
    expect(place(run(s)!, "delivery").marks).toBeUndefined();
  });

  it("у флажка тот же раздел", () => {
    const s = example();
    render(<FieldPlacePanel scenario={s} variant={s.variants[0]} scene={scene(s)} place={place(s, "urgent")} option={null} onOption={() => {}} apply={() => {}} onSelect={() => {}} onPickListImage={() => {}} />);
    expect(screen.getByText("Вид отметки")).toBeTruthy();
  });
});

describe("входы в вырезку", () => {
  it("меню изображения галереи: «Вырезать фрагмент…» доступен", () => {
    const e = imageMenu(0).find((x) => x.kind === "item" && x.command === "mediaFragment");
    expect(e && e.kind === "item" ? e.disabled : "нет").toBeFalsy();
  });
});

describe("окно «Вырезать фрагмент»", () => {
  const open = (t: FragmentTarget, s = example()) => {
    const onClose = vi.fn();
    const onCreate = vi.fn(async () => true);
    render(<FragmentDialog scenario={s} source={fragmentSource(s, t)!} folderTitle="Все изображения" mediaUrl={(f) => f} onCreate={onCreate} onClose={onClose} />);
    return { onClose, onCreate };
  };

  it("описание называет источник и куда пойдёт изображение (карточки 12.13, 12.15)", () => {
    open({ kind: "media", media: "radio-on" });
    expect(screen.getByText("Источник: «radio-on» · 28 × 28 · новое изображение в папке «Все изображения»")).toBeTruthy();
    expect((screen.getByLabelText("Имя") as HTMLInputElement).value).toBe("radio-on — фрагмент");
    cleanup();
    open({ kind: "mark", device: D, scene: S1, field: "delivery", state: "checked", option: "post" });
    expect(screen.getByText(/для поля «Способ доставки»$/)).toBeTruthy();
    expect(screen.getByText("600 %")).toBeTruthy();
  });

  it("имя, занятое в папке, — ошибка, «Создать изображение» погашена", () => {
    open({ kind: "media", media: "radio-on" });
    fireEvent.change(screen.getByLabelText("Имя"), { target: { value: "radio-on" } });
    expect(screen.getByText("В папке уже есть изображение с таким именем")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Создать изображение" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("многоугольник: подсказка рисования; Esc отменяет фигуру, второй Esc закрывает окно (карточка 12.27)", () => {
    const { onClose } = open({ kind: "media", media: "radio-on" });
    fireEvent.click(screen.getByRole("button", { name: "Многоугольник" }));
    expect(screen.getByText(drawHint(0))).toBeTruthy();
    expect(screen.getByText("Появится, когда фигура замкнута")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText(drawHint(0))).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
