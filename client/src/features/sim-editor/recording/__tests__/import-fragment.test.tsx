/**
 * @module features/sim-editor/recording/__tests__/import-fragment
 * @description Plan of the recording import, stage И3, task Р21: the fragment in the import window (cards 19.24,
 * 19.25, 19.28, 19.29, 19.43) — the frame of the fragment and where it was found, the frame the author fitted and the
 * way back, «Вырезка | Полный кадр» with the import waiting while a cut is cancelled, the comparison with the scene.
 * On the sample `main`: frame 5 is the menu the recorder passed over «Сцена 002», frame 8 the dimmed dialog over
 * «Сцена 003».
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { analyseRecording, reanalyse, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { fragmentChoice, fragmentCompare, fragmentView, foundText, uncutLine } from "../import-fragment";
import { clampInto } from "../import-frame";
import {
  closeText, importModel, initialSession, planOf, sessionEdits, sessionReducer, type ImportSession,
} from "../import-session";
import { ImportWindow } from "../import-window";
import type { RoleChoice } from "../roles";
import { decodePng } from "./png";

let analysis: Analysis;

beforeAll(async () => {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "main.skrec"))));
  if (!o.ok) throw new Error("main");
  analysis = await analyseRecording({ archive: o.archive, decode: async (b) => decodePng(b) });
});

const MENU = { x: 10, y: 32, w: 260, h: 100 };
const DIALOG = { x: 140, y: 90, w: 200, h: 120 };

describe("фрагмент: модель", () => {
  it("рамка по окну рекордера и по затемнению; откуда она", () => {
    const m = importModel(analysis);
    const s = initialSession("");
    const plan = planOf(m, s);
    const menu = fragmentView(m, plan, s, 5)!;
    expect(menu).toMatchObject({ rect: MENU, fitted: false, cut: true, scene: "Сцена 002",
      foundText: "По окну вида «меню», которое передал рекордер", base: { kind: "frame", frame: 2 } });
    expect(fragmentView(m, plan, s, 8)!.foundText).toBe("Окно по затемнению: вокруг одной замкнутой рамки кадр — "
      + "та же сцена «Сцена 003», только темнее; затемнение в рамку не вошло");
    expect(fragmentView(m, plan, s, 1)).toBeNull();
  });

  it("строки остальных источников", () => {
    const r = { x: 0, y: 0, w: 10, h: 10 };
    expect(foundText({ rect: r, source: "wide" }, "С")).toBe("Рамка — вся область отличия: подгоните её по окну");
    expect(foundText({ rect: r, source: "difference", regions: 1 }, "С"))
      .toBe("По отличию от изображения сцены: изменилась одна область");
    expect(foundText({ rect: r, source: "difference", regions: 3 }, "С"))
      .toBe("По отличию от изображения сцены: изменились области: 3");
    expect(foundText({ rect: r, source: "center" }, "С")).toBe("Отличие не найдено: поставьте рамку сами");
  });

  it("подогнанная рамка стоит сразу и после разбора; найденная остаётся рядом; «Вернуть» — без выбора", async () => {
    const m = importModel(analysis);
    const fitted = { ...MENU, w: 240 };
    const choice = fragmentChoice(m, m, 5, fitted)!;
    expect(choice).toEqual({ kind: "fragment", scene: { kind: "new", first: 2 }, rect: fitted });
    let s: ImportSession = sessionReducer(initialSession(""), { type: "role", choices: [[5, choice]] });
    // Before the new analysis the session already shows it.
    expect(fragmentView(m, planOf(m, s), s, 5)).toMatchObject({ rect: fitted, fitted: true });
    const next = await reanalyse(analysis, { choices: s.choices, images: s.images });
    const m2 = importModel(next);
    expect(next.roles.roles.get(5)).toMatchObject({ kind: "fragment", rect: fitted, source: "author",
      found: { rect: MENU, source: "window" } });
    expect(fragmentView(m2, planOf(m2, s), s, 5)).toMatchObject({ rect: fitted, fitted: true,
      foundText: "По окну вида «меню», которое передал рекордер" });
    // Back to the found one: no choice is needed where the rules give the fragment of that scene.
    expect(fragmentChoice(m, m2, 5, null)).toBeNull();
    s = sessionReducer(s, { type: "role", choices: [[5, null]] });
    expect(fragmentView(m2, planOf(m2, s), s, 5)).toMatchObject({ rect: fitted, fitted: false });
  });

  it("рамка не меньше 8 × 8 и не выходит за кадр или вырезку", () => {
    expect(clampInto({ x: -5, y: 290, w: 4, h: 30 }, { x: 0, y: 0, w: 480, h: 300 }))
      .toEqual({ x: 0, y: 270, w: 8, h: 30 });
    expect(clampInto({ x: 0, y: 0, w: 400, h: 20 }, MENU)).toEqual({ x: 10, y: 32, w: 260, h: 20 });
  });

  it("«Полный кадр» отменяет вырезку: строка над сводкой, правка в вопросе перед закрытием, Ctrl+Z", () => {
    const m = importModel(analysis);
    let s = sessionReducer(initialSession(""), { type: "cut", frame: 5, cut: false });
    expect(fragmentView(m, planOf(m, s), s, 5)!.cut).toBe(false);
    expect(uncutLine(m, s)).toBe("Кадр 5: вырезка отменена — включите «Вырезка» или смените роль строки");
    s = sessionReducer(s, { type: "cut", frame: 8, cut: false });
    expect(uncutLine(m, s)).toBe("Кадр 5 и ещё 1: вырезка отменена — включите «Вырезка» или смените роль строки");
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: отменённые вырезки фрагментов 2.");
    s = sessionReducer(s, { type: "undo" });
    s = sessionReducer(s, { type: "cut", frame: 5, cut: true });
    expect(uncutLine(m, s)).toBeNull();
  });

  it("сравнение с изображением сцены: что отличается вне рамки; затемнение — та же сцена темнее", () => {
    const m = importModel(analysis);
    const s = initialSession("");
    const plan = planOf(m, s);
    // The menu opened over the list scrolled in frames 3 and 4: outside the menu the frame is not the scene's image.
    expect(fragmentCompare(m, fragmentView(m, plan, s, 5)!)).toEqual({
      note: "Сравнение со сценой «Сцена 002» · рамка фрагмента — на обоих кадрах · вне рамки кадр отличается от сцены: "
        + "1 область",
      outside: [{ x: 8, y: 32, w: 456, h: 248 }],
    });
    expect(fragmentCompare(m, fragmentView(m, plan, s, 8)!)!.note)
      .toMatch(/вне рамки кадр — та же сцена, только темнее$/);
    // A frame too small for the menu: the rest of the menu is a difference outside it.
    const small: RoleChoice = { kind: "fragment", scene: { kind: "new", first: 2 }, rect: { ...MENU, w: 80 } };
    const s2 = sessionReducer(s, { type: "role", choices: [[5, small]] });
    const cmp = fragmentCompare(m, fragmentView(m, planOf(m, s2), s2, 5)!)!;
    expect(cmp.note).toMatch(/вне рамки кадр отличается от сцены: \d+ област/);
    expect(cmp.outside.length).toBeGreaterThan(0);
  });
});

describe("фрагмент в окне", () => {
  const row = (key: string) => document.querySelector(`.tb-simed-recimport__list [data-key="${key}"]`)!;
  const importButton = () => screen.getByRole("button", { name: "Импортировать" }) as HTMLButtonElement;

  it("вырезка: только часть кадра, рамка в числах, откуда она, «Сравнить со сценой»", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("element:5"));
    expect(screen.getByText("Вырезано из кадра 5 · 260 × 100 · зоны и поля — от угла вырезанной части")).toBeTruthy();
    expect(screen.getByText("Рамка фрагмента")).toBeTruthy();
    expect(screen.getByText("По окну вида «меню», которое передал рекордер")).toBeTruthy();
    const canvas = document.querySelector(".tb-simed-recedit .tb-simed-canvas") as HTMLElement;
    expect(canvas.style.getPropertyValue("--tb-rec-ar")).toBe(String(260 / 100));
    expect(canvas.style.maxWidth).toBe("260px");
    expect(document.querySelector('[data-place="fragment"]')).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Сравнить со сценой" }));
    expect(screen.getByText(/^Сравнение со сценой «Сцена 002» · рамка фрагмента — на обоих кадрах/)).toBeTruthy();
    expect(document.querySelectorAll(".tb-simed-reccompare .tb-simed-recwin--diff")).toHaveLength(2);
    expect(screen.getByText("«Сравнить со сценой» ещё раз — снова один кадр с рамкой")).toBeTruthy();
    expect(document.querySelectorAll('[data-place="fragment"]')).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Сравнить со сценой" }));
    expect(screen.getByText(/^Вырезано из кадра 5/)).toBeTruthy();
  });

  it("«Полный кадр»: рамка с маркерами, стрелки двигают её; импорт ждёт «Вырезка»", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("element:5"));
    fireEvent.click(screen.getByRole("button", { name: /Полный кадр/ }));
    expect(screen.getByText(/^Вырезка отменена · Рамка фрагмента · тяните — сдвинуть/)).toBeTruthy();
    expect(screen.getByText("Кадр 5: вырезка отменена — включите «Вырезка» или смените роль строки")).toBeTruthy();
    expect(importButton().disabled).toBe(true);
    const frag = document.querySelector('[data-place="fragment"]') as HTMLElement;
    expect(frag.querySelectorAll(".tb-simed-handle")).toHaveLength(8);
    expect(within(frag).getByText("фрагмент · 260 × 100")).toBeTruthy();

    fireEvent.keyDown(document.body, { key: "ArrowRight", shiftKey: true });
    const xs = [...document.querySelectorAll(".tb-simed-recimport__props input")]
      .map((e) => (e as HTMLInputElement).value);
    expect(xs.slice(0, 4)).toEqual(["20", "32", "260", "100"]);
    expect(screen.getByRole("button", { name: "Вернуть найденную рамку" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^Вырезка$/ }));
    expect(screen.queryByText(/вырезка отменена — включите/)).toBeNull();
    expect(screen.getByText("Вырезано из кадра 5 · 260 × 100 · зоны и поля — от угла вырезанной части")).toBeTruthy();
  });

  it("«Вырезать элемент» у кандидата: роль сменила кнопка", async () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("frame:10"));
    fireEvent.click(screen.getByRole("button", { name: "Вырезать элемент" }));
    expect(await screen.findByText("Роль сменила кнопка «Вырезать элемент»; вернуть кадр в кандидаты — роль "
      + "«Кандидат на замену» или Ctrl+Z")).toBeTruthy();
  });
});
