/**
 * @module features/sim-editor/recording/__tests__/import-stitch
 * @description Plan of the recording import, stage И4, task Р26 «Склейка из окна импорта» (card 19.39): the edit of
 * the stitching window is one edit of the session with the area, Ctrl+Z takes it back; the analysis stitches the
 * frames the author kept, in his order, with the shifts set by hand; the seed of the window comes from the series and
 * its edit, «Готово» hands back only what differs from the recording; the window opened with a seed starts at the
 * stitch, hides the name and the axis, keeps the last two frames in the stitch and hands the edits back.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Pixels } from "../../fragment/cut";
import { StitchDialog } from "../../media/stitch-dialog";
import { stitchProblems } from "../../media/stitch-series";
import { analyseRecording, reanalyse, type Analysis } from "../analyse";
import { openRecording } from "../archive";
import { seriesEditOf, seriesSeed, seriesView } from "../import-scroll";
import {
  closeText, firstRow, initialSession, planOf, sessionEdits, sessionReducer, type ImportModel,
} from "../import-session";
import { NameBook } from "../names";
import { decodePng } from "./png";

// The window reads the pixels of its frames by their addresses: here the addresses name the frames of `main`.
const shots = vi.hoisted(() => new Map<string, Pixels>());
vi.mock("../../fragment/encode", async (orig) => ({
  ...(await orig<typeof import("../../fragment/encode")>()),
  loadPixels: async (src: string) => shots.get(src) ?? null,
  pixelsCanvas: () => {},
}));

const decode = async (b: Uint8Array) => decodePng(b);

async function main(): Promise<Analysis> {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", "main.skrec"))));
  if (!o.ok) throw new Error("main");
  return analyseRecording({ archive: o.archive, decode });
}

const modelOf = (a: Analysis): ImportModel => ({ analysis: a, names: new NameBook() });
const url = (id: number) => `frame:${id}`;

describe("склейка из окна импорта (Р26, карточка 19.39)", () => {
  it("правка склейки — одна правка сессии вместе с областью, Ctrl+Z, текст закрытия", () => {
    const s0 = initialSession("scene@1");
    const edit = { order: [2, 4, 3], off: [3], manual: {}, pinned: [4] };
    const r = { x: 1, y: 2, w: 30, h: 40 };
    const s1 = sessionReducer(s0, { type: "stitch", start: 2, edit, rect: r });
    expect(s1.stitches.get(2)).toEqual(edit);
    expect(s1.areas.get(2)).toEqual(r);
    expect(s1.undo).toHaveLength(1);
    expect(sessionReducer(s1, { type: "stitch", start: 2, edit: { ...edit }, rect: { ...r } })).toBe(s1);
    expect(sessionReducer(s0, { type: "stitch", start: 2, edit: null, rect: null })).toBe(s0);
    expect(closeText(sessionEdits(s1))).toBe("Правки в окне пропадут: прокручиваемые области 1, склейки серий 1.");
    const only = sessionReducer(s0, { type: "stitch", start: 2, edit, rect: null });
    expect(closeText(sessionEdits(only))).toBe("Правки в окне пропадут: склейка серии.");
    const back = sessionReducer(s1, { type: "undo" });
    expect(back.stitches.size).toBe(0);
    expect(back.areas.size).toBe(0);
  });

  it("анализ склеивает оставленные кадры в порядке автора, сдвиг вручную — поверх найденного", async () => {
    const a = await main();
    const base = a.roles.series[0];
    expect(base.stitch).toEqual([2, 3, 4]);
    const off = await reanalyse(a, {
      choices: a.choices, images: a.images,
      stitches: new Map([[2, { order: [2, 3, 4], off: [3], manual: {}, pinned: [] }]]),
    });
    expect(off.roles.series[0].stitch).toEqual([2, 4]);
    expect(off.roles.series[0].seams).toHaveLength(1);
    const m = modelOf(off);
    const s = { ...initialSession(firstRow(m)), stitches: off.stitches };
    const v = seriesView(m, s, planOf(m, s), "series:0")!;
    expect(v.lines[2].value).toMatch(/^2, 3, 4 · (в склейке 2, 4|панорама не собрана)$/);
    const hand = await reanalyse(a, {
      choices: a.choices, images: a.images,
      stitches: new Map([[2, { order: [2, 3, 4], off: [], manual: { "2>3": 7 }, pinned: [] }]]),
    });
    expect(hand.roles.series[0].seams[0].shift).toBe(7);
    expect(hand.roles.series[0].seams[1].shift).toBe(base.seams[1].shift);
  });

  it("затравка окна по серии и её правке; «Готово» без изменений — без правки", async () => {
    const a = await main();
    const series = a.roles.series[0];
    expect(seriesSeed(series, undefined, a.rec.frames, () => undefined)).toBeNull();
    const seed = seriesSeed(series, undefined, a.rec.frames, url)!;
    expect(seed.frames.map((f) => [f.key, f.name, f.src])).toEqual([
      ["2", "Кадр 2", "frame:2"], ["3", "Кадр 3", "frame:3"], ["4", "Кадр 4", "frame:4"],
    ]);
    expect(seed.frames[0].at).toMatch(/^\d+:\d\d$/);
    expect(seed.area).toEqual(series.area);
    expect(seriesEditOf(seed, series)).toEqual({ edit: null, rect: null });
    const own = seriesSeed(series, { order: [2, 4, 3], off: [3], manual: { "2>4": 9 }, pinned: [4] },
      a.rec.frames, url)!;
    expect(own.order).toEqual(["2", "4", "3"]);
    expect(own).toMatchObject({ off: ["3"], manual: { "2>4": 9 }, pinned: ["4"] });
    const area = { ...series.area, h: 100 };
    expect(seriesEditOf({ ...own, area }, series)).toEqual({
      edit: { order: [2, 4, 3], off: [3], manual: { "2>4": 9 }, pinned: [4] }, rect: area,
    });
  });

  it("разрыв в серии записи только предупреждает: файл в неё не добавить", () => {
    const gap = { after: 0, from: 10, length: 20 };
    expect(stitchProblems(["2", "4"], [gap], [], [], true)).toMatchObject({
      tone: "warning", title: "Кадры 2 и 4 не перекрываются: 20 px списка не сняты",
      description: "Панорама не собрана, элемент прокрутки из серии не создаётся",
    });
    expect(stitchProblems(["2", "4"], [gap], [], [])?.description).toBe("Добавьте скриншот между ними");
  });

  it("окно с затравкой: сразу склейка, без имени и оси, два последних кадра остаются, «Готово» отдаёт правки",
    async () => {
      const a = await main();
      const series = a.roles.series[0];
      for (const id of [2, 3, 4]) shots.set(url(id), (await a.pixels(id))!);
      const seed = seriesSeed(series, undefined, a.rec.frames, url)!;
      const onDone = vi.fn();
      render(
        <StitchDialog sceneTitle="" wantShot={false} onClose={() => {}}
          seed={{ ...seed, subtitle: "3 кадра серии колеса · main.skrec · элемент «Элемент 001»", onDone }} />,
      );
      expect(screen.getByText("3 кадра серии колеса · main.skrec · элемент «Элемент 001»")).toBeTruthy();
      expect(screen.getByText("Кадры серии · 3")).toBeTruthy();
      expect(screen.queryByLabelText("Имя панорамы")).toBeNull();
      expect(screen.queryByLabelText("Ось склейки")).toBeNull();
      expect(screen.queryByText("Добавить файлы")).toBeNull();
      fireEvent.click(screen.getByLabelText("Кадр 3 в склейке"));
      expect((screen.getByLabelText("Кадр 2 в склейке") as HTMLInputElement).disabled).toBe(true);
      const ready = screen.getByRole("button", { name: "Готово" }) as HTMLButtonElement;
      await waitFor(() => expect(ready.disabled).toBe(false));
      fireEvent.click(ready);
      expect(onDone).toHaveBeenCalledWith(expect.objectContaining({
        order: ["2", "3", "4"], off: ["3"], area: series.area,
      }));
    });
});
