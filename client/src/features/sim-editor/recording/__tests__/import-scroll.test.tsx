/**
 * @module features/sim-editor/recording/__tests__/import-scroll
 * @description Plan of the recording import, stage И4, task Р25 «Серия в окне импорта» (card 19.38): the wheel series
 * of `main` (frames 2–4) — the area found by the series, the state of its stitch, the lines of «Серия прокрутки»; an area
 * the author sets goes to the analysis again and the seams are searched inside it; an area where nothing moves makes
 * no panorama — the line of the summary, no scrolling element in the plan, the tag warns; «Вернуть найденную область»
 * and Ctrl+Z bring the found one back; the properties of the series render and hand the area back.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { analyseRecording, reanalyse, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { roleSelect, treeRows } from "../import-rows";
import { seriesProblems, seriesStatus, seriesView } from "../import-scroll";
import { SeriesPanel } from "../import-scroll-view";
import {
  closeText, firstRow, initialSession, planOf, sessionEdits, sessionReducer, type ImportModel,
} from "../import-session";
import { NameBook } from "../names";
import { summaryLines } from "../plan";
import type { RecSeries } from "../roles";
import { decodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);

async function main(): Promise<Analysis> {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "main.skrec"))));
  if (!o.ok) throw new Error("main");
  return analyseRecording({ archive: o.archive, decode });
}

const modelOf = (a: Analysis): ImportModel => ({ analysis: a, names: new NameBook() });

describe("серия колеса в окне импорта (Р25, карточка 19.38)", () => {
  it("область найдена по серии, швы без разрывов, сведения «Серии прокрутки»", async () => {
    const a = await main();
    const m = modelOf(a);
    const s = initialSession(firstRow(m));
    const plan = planOf(m, s);
    const v = seriesView(m, s, plan, "series:0")!;
    expect(v.frames).toEqual([2, 3, 4]);
    expect(v.rect).toEqual(v.found);
    expect(v.fitted).toBe(false);
    expect(v.foundText).toBe("Найдена по серии: часть кадра, которая сдвигалась между кадрами 2–4");
    expect(v.meta).toBe("Серия колеса · кадры 2, 3, 4 · 0:01–0:03");
    expect(v.roleDesc).toBe("У кадров 3 и 4; кадр 2 — сцена, с него серия начинается");
    expect(v.status).toEqual({ tone: "success", icon: "circle-check", text: "Швов 2, разрывов нет" });
    expect(v.lines).toEqual([
      { label: "Колесо", value: "2 деления, 0:02" },
      { label: "Сцена", value: "Кадр 2 «Сцена 002»" },
      { label: "Кадры", value: "2, 3, 4 · все в склейке" },
    ]);
    expect(seriesView(m, s, plan, "element:5")).toBeNull();
    expect(seriesProblems(m)).toEqual([]);
    // Every frame of a series is visited once: no «посещений N» on its row.
    const row = treeRows(m, s, plan).flatMap((t) => [t, ...t.kids]).find((r) => r.key === "series:0")!;
    expect(row.visits).toBe(0);
    expect(row.warn).toBeUndefined();
  });

  it("область автора: швы ищутся внутри неё; область без сдвига — панорамы нет, в сводке строка", async () => {
    const a = await main();
    const found = a.roles.series[0].area;
    // A narrower area inside the list: it still scrolls.
    const inner = { ...found, h: Math.round(found.h / 2) };
    const b = await reanalyse(a, { choices: a.choices, images: a.images, areas: new Map([[2, inner]]) });
    expect(b.roles.series[0]).toMatchObject({ area: inner, found, still: false, gap: false });
    expect(b.roles.series[0].seams.map((x) => x.shift)).toEqual(a.roles.series[0].seams.map((x) => x.shift));
    // The header of the window: nothing moves there.
    const still = { x: 0, y: 0, w: found.w, h: 30 };
    const c = await reanalyse(a, { choices: a.choices, images: a.images, areas: new Map([[2, still]]) });
    expect(c.roles.series[0]).toMatchObject({ area: still, still: true, gap: false });
    const m = modelOf(c);
    const s = { ...initialSession(firstRow(m)), areas: new Map([[2, still]]) };
    const plan = planOf(m, s);
    expect(plan.elements.filter((e) => e.kind === "scroll")).toEqual([]);
    expect(summaryLines(plan, "main").join("\n")).not.toContain("прокручиваемых");
    expect(seriesProblems(m)).toEqual(["Серия кадров 2–4: в этой области сдвига нет, панорама не собрана"]);
    const v = seriesView(m, s, plan, "series:0")!;
    expect(v.fitted).toBe(true);
    expect(v.status).toEqual({ tone: "warning", icon: "triangle-alert",
      text: "Серия кадров 2–4: в этой области сдвига нет" });
    expect(v.lines[2].value).toBe("2, 3, 4 · панорама не собрана");
    const row = treeRows(m, s, plan).flatMap((t) => [t, ...t.kids]).find((r) => r.key === "series:0")!;
    expect(row.warn).toBe(true);
  });

  it("разрыв: первая пара без перекрытия, строка сводки", () => {
    const seam = { shift: 10, found: 10, match: 1, candidates: [], ambiguous: false, gap: false, missing: 0 };
    const s: RecSeries = { index: 0, start: 2, frames: [3, 4], stitch: [2, 3, 4], axis: "y",
      area: { x: 0, y: 0, w: 10, h: 10 },
      found: { x: 0, y: 0, w: 10, h: 10 }, seams: [seam, { ...seam, gap: true }], gap: true, still: false };
    expect(seriesStatus(s)).toEqual({ tone: "warning", icon: "triangle-alert",
      text: "Разрыв: кадры 3 и 4 не перекрываются" });
    const m = { analysis: { roles: { series: [s] } } } as unknown as ImportModel;
    expect(seriesProblems(m)).toEqual(["Серия кадров 2–4: разрыв, панорама не собрана"]);
  });

  it("правка области в сессии: та же область — без правки, null — найденная, Ctrl+Z, текст закрытия", () => {
    const s0 = initialSession("scene@1");
    const r = { x: 1, y: 2, w: 30, h: 40 };
    const s1 = sessionReducer(s0, { type: "area", start: 2, rect: r });
    expect(s1.areas.get(2)).toEqual(r);
    expect(sessionReducer(s1, { type: "area", start: 2, rect: { ...r } })).toBe(s1);
    expect(sessionReducer(s0, { type: "area", start: 2, rect: null })).toBe(s0);
    expect(closeText(sessionEdits(s1))).toBe("Правки в окне пропадут: прокручиваемая область.");
    expect(sessionReducer(s1, { type: "area", start: 2, rect: null }).areas.size).toBe(0);
    expect(sessionReducer(s1, { type: "undo" }).areas.size).toBe(0);
  });

  it("свойства серии: заголовок, роль, область с возвратом, «Серия прокрутки»", async () => {
    const a = await main();
    const m = modelOf(a);
    const s = { ...initialSession(firstRow(m)), areas: new Map([[2, { x: 20, y: 70, w: 440, h: 220 }]]) };
    const plan = planOf(m, s);
    const v = { ...seriesView(m, s, plan, "series:0")!, fitted: true };
    const onArea = vi.fn();
    const onStitch = vi.fn();
    render(
      <SeriesPanel view={v} name="Элемент 001" roles={roleSelect(m, m, "series:0")} nameField={null}
        onRole={() => {}} onArea={onArea} onName={() => {}} onStitch={onStitch} />,
    );
    expect(screen.getByText("Запись › Элемент")).toBeTruthy();
    expect(screen.getByText("Серия колеса · кадры 2, 3, 4 · 0:01–0:03")).toBeTruthy();
    expect(screen.getByText("Одна для всех кадров серии; склейка пересчитывается по новой области")).toBeTruthy();
    expect(screen.getByText("Кадр 2 «Сцена 002»")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Вернуть найденную область"));
    expect(onArea).toHaveBeenCalledWith(null);
    expect(screen.getByText("Порядок кадров, флажки «в склейке» и швы правятся в окне склейки, как в шаге 10"))
      .toBeTruthy();
    fireEvent.click(screen.getByText("Открыть склейку…"));
    expect(onStitch).toHaveBeenCalled();
  });
});
