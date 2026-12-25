/**
 * @module features/sim-editor/recording/__tests__/import-frame
 * @description Plan of the recording import, stage И2, task Р16 «Правка на кадре»: the drafts of a row on its frame
 * and what the properties say of each (cards 19.9, 19.13, 19.16); fitting a draft and taking it back; a zone and a
 * place the author draws, their count in the summary, Delete (cards 19.14, 19.15, 19.17); the final the author marks on
 * a return and the way back to the rule (cards 19.33, 19.34); a screen that changed by itself (card 19.36); the math
 * of the handles.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { analyseRecording, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { dragRect, spanRect } from "../import-frame";
import { clampRect, objectView, overlaysOf, surfaceOf } from "../import-places";
import {
  closeText,
  firstRow,
  importModel,
  initialSession,
  planOf,
  sessionEdits,
  sessionReducer,
  type ImportModel,
  type ImportSession,
} from "../import-session";
import { arrivalField, finalView, flatRows, treeRows, visitScene, visitsOf } from "../import-rows";
import { summaryLines } from "../plan";
import { ImportWindow } from "../import-window";
import { decodePng } from "./png";

let analysis: Analysis;
let m: ImportModel;

beforeAll(async () => {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "main.skrec"))));
  if (!o.ok) throw new Error("main");
  analysis = await analyseRecording({ archive: o.archive, decode: async (b) => decodePng(b) });
  m = importModel(analysis);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const start = () => initialSession(firstRow(m));
const firstVisit = (key: string) => visitsOf(m, key)[0];

describe("модель правки на кадре", () => {
  it("заготовки строки: зона с номером клика, место поля, точки кликов посещения", () => {
    const s = start();
    const plan = planOf(m, s);
    const { places, points } = overlaysOf(m, s, plan, "scene@6", firstVisit("scene@6"));
    expect(places.map((p) => [p.key, p.kind, p.draft, p.num, p.tag])).toEqual([
      ["zone@9", "zone", true, 6, "зона 4 · 138 × 26"],
      ["field@7", "field", true, null, "Поле 1 · 198 × 22"],
    ]);
    // The visit of frame 7 (the same screen with typed text) merged into the scene visit: its click is here too.
    expect(points).toHaveLength(2);
    expect(surfaceOf(m, "element:5")).toBe("element:5");
    expect(surfaceOf(m, "series:0")).toBeNull();
    const zone = objectView(m, s, plan, "zone@9", firstVisit("scene@6"));
    expect(zone).toMatchObject({
      kind: "zone", title: "Зона 4", line: "Клики 6 и 8 · 0:08 и 0:10", path: "Запись › Кадр 6 › Зона",
      found: "Найдена по изображению вокруг точки клика", reaction: "Показать «Элемент 003»",
    });
    const field = objectView(m, s, plan, "field@7", firstVisit("scene@6"));
    expect(field).toMatchObject({
      kind: "field", title: "Поле 1", line: "Клик в поле · 0:06 · ввод 12 символов · 0:06",
      found: "По разнице кадров вокруг клика в поле, 0:06: изменилось при вводе",
    });
    const button = objectView(m, s, plan, "zone@5", firstVisit("element:5"));
    expect(button).toMatchObject({ found: "Кнопку не нашли: рамка 80 × 28 вокруг точки клика" });
  });

  it("подогнанная и подтверждённая заготовка рисуется без признака; «Вернуть» снимает правку", () => {
    const rect = { x: 300, y: 250, w: 140, h: 28 };
    let s: ImportSession = sessionReducer(start(), { type: "rect", key: "zone@9", rect });
    s = sessionReducer(s, { type: "confirm", key: "field@7" });
    const plan = planOf(m, s);
    const { places } = overlaysOf(m, s, plan, "scene@6", firstVisit("scene@6"));
    expect(places.map((p) => [p.key, p.draft, p.rect.w])).toEqual([["zone@9", false, 140], ["field@7", false, 198]]);
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: рамки зон 1, места полей 1.");
    s = sessionReducer(s, { type: "rect", key: "zone@9", rect: null });
    expect(overlaysOf(m, s, planOf(m, s), "scene@6", firstVisit("scene@6")).places[0].draft).toBe(true);
  });

  it("добавленные зона и поле лежат на своей строке и входят в сводку; удалённая заготовка — нет", () => {
    let s = sessionReducer(start(), {
      type: "add", place: { kind: "zone", owner: "scene@6", visit: 5, rect: { x: 10, y: 10, w: 40, h: 20 } },
    });
    s = sessionReducer(s, {
      type: "add", place: { kind: "field", owner: "scene@6", visit: 5, rect: { x: 10, y: 200, w: 120, h: 20 } },
    });
    let plan = planOf(m, s);
    expect(summaryLines(plan, "main")[0]).toMatch(/зон 6, из них добавлена 1, полей 2, из них добавлено 1/);
    const keys = overlaysOf(m, s, plan, "scene@6", firstVisit("scene@6")).places.map((p) => [p.key, p.addedTag]);
    expect(keys.slice(2)).toEqual([["added:1", "Зона · добавлена"], ["added:2", "Поле 2 · добавлено"]]);
    expect(overlaysOf(m, s, plan, "scene@2", firstVisit("scene@2")).places.some((p) => p.added)).toBe(false);
    expect(objectView(m, s, plan, "added:2", firstVisit("scene@6")))
      .toMatchObject({ kind: "addedField", title: "Поле 2", line: "Добавлено автором · в записи ввода здесь нет" });
    s = sessionReducer(s, { type: "remove", key: "zone@9" });
    plan = planOf(m, s);
    expect(summaryLines(plan, "main")[0]).toMatch(/зон 5, из них добавлена 1/);
    expect(closeText(sessionEdits(s)))
      .toBe("Правки в окне пропадут: удалённые заготовки зон 1, добавленные зоны 1, добавленные поля 1.");
  });

  it("финал на возврате: своя строка, поле «Финал» с возвратом к правилу", () => {
    const s = sessionReducer(start(), { type: "final", final: { kind: "visit", visit: 8 } });
    const model = { ...m, finalVisit: 8 };
    const plan = planOf(model, s);
    expect(plan.final?.source).toBe("author");
    const rows = flatRows(treeRows(model, s, plan));
    const own = rows.find((r) => r.key === "visit:8")!;
    expect(own.final).toBe(true);
    const fin = finalView(model, plan, "Сцена 004", own, visitsOf(model, "visit:8")[0]);
    expect(fin.field).toMatchObject({ own: true, text: "Эта сцена · «Завершить прогон» на входе" });
    expect(fin.field?.desc).toBe("Отмечен автором. Вернуть — финалом снова станет «Сцена 004», посещение снова станет "
      + "возвратом");
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: финал.");
  });

  it("поле «Финал» — только на возврате, которым проход кончается (карточка 19.33)", () => {
    const s = start();
    const plan = planOf(m, s);
    const scene = flatRows(treeRows(m, s, plan)).find((r) => r.key === "scene@6")!;
    const back = visitsOf(m, "scene@6").find((v) => !v.first)!;
    // The return at 0:10 is in the middle of the pass: the final has nothing to do with it.
    expect(finalView(m, plan, "Сцена 004", scene, back).field).toBeNull();
    const last = { ...plan, visitScene: plan.visitScene.map((ref, i) => (i > back.index ? null : ref)) };
    expect(finalView(m, last, "Сцена 004", scene, back).field).toMatchObject({ own: false,
      text: "«Сцена 004» — последняя новая сцена записи" });
  });

  it("своя сцена из посещения называет сцену, на которую вернулись, или ту, чьим кандидатом был кадр", () => {
    const view = (visit: number) => {
      const s = sessionReducer(start(), { type: "final", final: { kind: "visit", visit } });
      const model = { ...m, finalVisit: visit };
      const plan = planOf(model, s);
      return visitScene(model, plan, flatRows(treeRows(model, s, plan)).find((r) => r.key === `visit:${visit}`)!);
    };
    const back = visitsOf(m, "scene@6").find((v) => !v.first)!;
    expect(view(back.index)).toMatchObject({ text: "Новая сцена из возврата на «Сцена 003»" });
    const own = analysis.passage.visits.find((v) => v.first && v.frame === 10)!;
    expect(view(own.index)).toEqual({ title: "Кадр 10 · своя сцена", text: "Новая сцена из кандидата сцены «Сцена 004»",
      desc: "Изображение — свой кадр 0010.png: кандидатом сцены «Сцена 004» он больше не служит" });
  });

  it("экран сменился сам: «Как пришёл» и метка строки", () => {
    const s = start();
    const plan = planOf(m, s);
    const v = analysis.passage.visits[11];
    expect(arrivalField(m, plan, v)?.text).toMatch(/^Сам, через 1 с после входа в «/);
    const row = flatRows(treeRows(m, s, plan)).find((r) => r.key === "frame:10")!;
    expect(row.status).toEqual([{ text: "сам · 1 с", tone: "neutral" }]);
  });

  it("маркеры: тело сдвигает, угол меняет размер, рамка не выходит за кадр и не меньше 8 px", () => {
    const r = { x: 10, y: 10, w: 40, h: 20 };
    expect(dragRect(r, null, 5, -3)).toEqual({ x: 15, y: 7, w: 40, h: 20 });
    expect(dragRect(r, 0, 5, 5)).toEqual({ x: 15, y: 15, w: 35, h: 15 });
    expect(dragRect(r, 7, 100, 100)).toEqual({ x: 10, y: 10, w: 140, h: 120 });
    expect(dragRect(r, 7, -100, -100)).toEqual({ x: 10, y: 10, w: 8, h: 8 });
    expect(clampRect({ x: 470, y: -4, w: 40, h: 2 }, { w: 480, h: 300 })).toEqual({ x: 440, y: 0, w: 40, h: 8 });
    expect(spanRect({ x: 50, y: 40 }, { x: 10, y: 60 })).toEqual({ x: 10, y: 40, w: 40, h: 20 });
  });
});

describe("правка на кадре в окне", () => {
  const row = (key: string) => document.querySelector(`.tb-simed-recimport__list [data-key="${key}"]`)!;
  const canvas = () => document.querySelector(".tb-simed-recedit .tb-simed-canvas") as HTMLElement;
  const place = (key: string) => document.querySelector(`[data-place="${key}"]`) as HTMLElement;
  const fitCanvas = () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      left: 0, top: 0, width: 480, height: 300, right: 480, bottom: 300, x: 0, y: 0, toJSON: () => ({}),
    } as DOMRect);
  };

  it("клик по заготовке — её свойства; стрелки сдвигают, «Вернуть найденную рамку», Esc — к строке", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("scene@6"));
    expect(place("zone@9").className).toContain("tb-simed-zone--draft");
    fireEvent.pointerDown(place("zone@9"), { button: 0 });
    fireEvent.pointerUp(canvas());
    expect(screen.getByRole("heading", { name: "Зона 4" })).toBeTruthy();
    expect(screen.getByText(/^Рамка зоны · тяните — сдвинуть/)).toBeTruthy();
    expect(screen.getByText("Клик 8")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "ArrowRight", shiftKey: true });
    expect(place("zone@9").className).not.toContain("--draft");
    expect(screen.getByText("зона 4 · 138 × 26")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Вернуть найденную рамку" }));
    expect(place("zone@9").className).toContain("--draft");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByRole("heading", { name: "Кадр 6" })).toBeTruthy();
  });

  it("R — «Зона», рамка тянется от угла до угла и выделяется; Delete удаляет; сводка следует", () => {
    fitCanvas();
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("scene@6"));
    fireEvent.keyDown(document.body, { key: "r", code: "KeyR" });
    expect(screen.getByText("Новая зона · тяните от угла до угла · отпустите — зона выделится")).toBeTruthy();
    fireEvent.pointerDown(canvas(), { button: 0, clientX: 20, clientY: 20 });
    fireEvent.pointerMove(canvas(), { clientX: 80, clientY: 50 });
    fireEvent.pointerUp(canvas());
    expect(screen.getByRole("heading", { name: "Зона · добавлена" })).toBeTruthy();
    expect(screen.getByText(/^Будет создано: сцен 4, зон 6, из них добавлена 1/)).toBeTruthy();
    expect(screen.getByText(/Delete — удалить/)).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Delete" });
    expect(screen.queryByRole("heading", { name: "Зона · добавлена" })).toBeNull();
    expect(screen.getByText(/^Будет создано: сцен 4, зон 5,/)).toBeTruthy();
  });

  it("«Сделать финалом» на возврате и «Вернуть финал по правилу»", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("element:8"));
    const visits = document.querySelectorAll(".tb-simed-recvisit");
    fireEvent.click(visits[visits.length - 1]);
    fireEvent.click(screen.getByRole("button", { name: "Сделать финалом" }));
    expect(row("visit:9")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /своя сцена$/ })).toBeTruthy();
    expect(screen.getByText("Новая сцена из возврата на «Сцена 003»")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Вернуть финал по правилу" }));
    expect(document.querySelector('[data-key="visit:9"]')).toBeNull();
    expect(within(document.body).getByText(/финал «Сцена 004»/)).toBeTruthy();
  });
});
