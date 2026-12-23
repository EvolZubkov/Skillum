/**
 * @module features/sim-editor/__tests__/stitch-series.test
 * @description The model of the stitching windows (cards 18.6–18.8): the order of a series, the odd sizes, the name of
 * the panorama and the words of the window.
 */
import { describe, expect, it } from "vitest";
import {
  frameMeta, insertByName, moveInSeries, resultLine, seamLabel, seriesName, seriesSize, stitchProblems, type SeriesFrame,
} from "../media/stitch-series";

const f = (name: string, w = 1920, h = 1200): SeriesFrame => ({ key: name, name, src: `/f/${name}`, w, h });

describe("порядок серии (карточка 18.6)", () => {
  it("по именам файлов, номера — по значению", () => {
    const list = insertByName([], [f("Справочник 10.png"), f("Справочник 2.png"), f("Справочник 1.png")]);
    expect(list.map((x) => x.name)).toEqual(["Справочник 1.png", "Справочник 2.png", "Справочник 10.png"]);
  });
  it("добавленный кадр встаёт по имени, перетащенный порядок сохраняется", () => {
    let list = insertByName([], [f("a 1.png"), f("a 2.png"), f("a 4.png")]);
    list = moveInSeries(list, 0, 2);
    expect(list.map((x) => x.name)).toEqual(["a 2.png", "a 4.png", "a 1.png"]);
    list = insertByName(list, [f("a 3.png")]);
    expect(list.map((x) => x.name)).toEqual(["a 2.png", "a 3.png", "a 4.png", "a 1.png"]);
  });
  it("кадры другого размера помечаются относительно большинства", () => {
    const s = seriesSize([f("1"), f("2"), f("3", 1366, 768)]);
    expect([s.w, s.h]).toEqual([1920, 1200]);
    expect([...s.odd]).toEqual(["3"]);
  });
  it("имя панорамы — общее начало имён без номеров", () => {
    expect(seriesName(["Справочник 01.png", "Справочник 12.png"])).toBe("Справочник");
    expect(seriesName(["scr_001.jpg", "scr_002.jpg"])).toBe("scr");
    expect(seriesName(["один.png", "два.png"])).toBe("Панорама");
  });
});

describe("слова окна склейки (карточки 18.7, 18.8)", () => {
  it("подписи кадров и швов", () => {
    expect(frameMeta(f("x"), undefined, true)).toBe("1920 × 1200 · первый");
    expect(frameMeta(f("x"), { shift: 360, gap: false, ambiguous: false }, false)).toBe("1920 × 1200 · сдвиг 360");
    expect(frameMeta(f("x"), { shift: 720, gap: true, ambiguous: false }, false)).toBe("1920 × 1200 · не перекрывается с предыдущим");
    expect(frameMeta(f("x"), { shift: 360, gap: false, ambiguous: true }, false)).toBe("1920 × 1200 · сдвиг неоднозначен");
    expect(frameMeta(f("x"), undefined, false)).toBe("1920 × 1200 · не в склейке");
    // The series is not stitched yet, or the analysis found nothing: no seam, no words about a shift.
    expect(frameMeta(f("x"), { shift: undefined, gap: false, ambiguous: false }, false)).toBe("1920 × 1200");
    expect(seamLabel(7, 360)).toBe("кадр 7 · сдвиг 360");
    expect(seamLabel(9, 720, { after: 6, from: 2952, length: 288 })).toBe("кадр 9 · разрыв 288 px");
  });
  it("строка результата: размер и плитки по 3840", () => {
    expect(resultLine(884, 4320, "y", "около 412 КБ")).toBe("Панорама 884 × 4320 · плиток 2 · около 412 КБ");
    expect(resultLine(884, 3000, "y")).toBe("Панорама 884 × 3000 · плиток 1");
  });
  it("разрыв останавливает создание, неоднозначный шов и пятно — предупреждения", () => {
    const n = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12];
    const p = stitchProblems(n, [{ after: 6, from: 2952, length: 288 }], [2], [{ frame: 4, rect: { x: 600, y: 1600, w: 24, h: 24 } }])!;
    expect(p.tone).toBe("error");
    expect(p.title).toBe("Кадры 7 и 9 не перекрываются: 288 px списка не сняты");
    expect(p.description).toBe("Добавьте скриншот между ними. Шов 3 и 4 неоднозначен: выберите сдвиг. На кадре 5 пятно 24 × 24 px вне перекрытия — курсор? Переснимите кадр");
    expect(p.blocked).toBe("Сначала устраните разрыв между кадрами 7 и 9");
    const w = stitchProblems(n, [], [2], [])!;
    expect(w.tone).toBe("warning");
    expect(w.blocked).toBeNull();
    expect(stitchProblems(n, [], [], [])).toBeNull();
  });
});
