/**
 * @module features/sim-editor/__tests__/stitch-series.test
 * @description The model of the stitching windows (cards 18.6–18.8): the order of a series, the odd sizes, the name of
 * the panorama and the words of the window; the order the content gives, a dragged frame keeping its place, and the
 * words about a series reordered and a frame taken mid-repaint (card 18.15).
 */
import { describe, expect, it } from "vitest";
import {
  applyFoundOrder, frameLabels, frameMeta, insertByName, moveInSeries, orderNote, problemSeam, resultLine, seamLabel, seriesName, seriesSize,
  stitchProblems, tornNote, unbuiltLine, type SeriesFrame,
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
  it("с разрывом панорама не собрана, выделен шов, который нужно решить (карточка 18.8)", () => {
    const n = [1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12];
    const gap = { after: 6, from: 2952, length: 288 };
    expect(unbuiltLine(n, [gap])).toBe("Панорама не собрана: разрыв между кадрами 7 и 9");
    expect(unbuiltLine(n, [])).toBeNull();
    expect(problemSeam([gap], [2])).toBe(2);
    expect(problemSeam([gap], [])).toBe(6);
    expect(problemSeam([], [])).toBe(0);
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

describe("порядок по содержимому (карточка 18.15)", () => {
  const keys = (list: readonly SeriesFrame[]) => list.map((x) => x.key);
  it("кадры встают в найденном порядке", () => {
    const list = ["1", "2", "3", "4"].map((n) => f(n));
    expect(keys(applyFoundOrder(list, ["1", "3", "2", "4"], new Set()))).toEqual(["1", "3", "2", "4"]);
  });
  it("перетащенный и снятый с отметки кадр остаются на своих местах", () => {
    const list = ["1", "2", "3", "4", "5"].map((n) => f(n));
    // «2» перетащен автором, «4» не в склейке: найденный порядок расставляет остальные по свободным местам.
    expect(keys(applyFoundOrder(list, ["5", "3", "1"], new Set(["2", "4"])))).toEqual(["5", "2", "3", "4", "1"]);
  });
  it("тот же порядок — тот же список", () => {
    const list = ["1", "2"].map((n) => f(n));
    expect(applyFoundOrder(list, ["1", "2"], new Set())).toBe(list);
  });
  it("сводка называет пары, снятые не в том порядке, и рваный кадр", () => {
    const names = ["0001.png", "0002.png", "0004.png", "0006.png", "0005.png", "0007.png", "0013.png", "0012.png"];
    expect(orderNote(names, ["0003.png"])).toBe(
      "Кадры расставлены по содержимому: 0005 и 0006, 0012 и 0013 названы не в том порядке, в каком снимался список. "
      + "Кадр 0003 снят посреди перерисовки — в склейку не взят",
    );
  });
  it("сводки нет, когда порядок совпал с именами и рваных кадров нет", () => {
    expect(orderNote(["a 1.png", "a 2.png", "a 10.png"], [])).toBeNull();
  });
  it("серию, прокрученную туда и обратно, сводка не перечисляет, а считает", () => {
    const names = ["01", "09", "02", "08", "03", "07", "04", "06", "05"].map((n) => `${n}.png`);
    expect(orderNote(names, [])).toBe("Кадры расставлены по содержимому: порядок имён файлов не совпал с прокруткой у 8 кадров из 9");
  });
  it("несколько рваных кадров", () => {
    expect(orderNote(["1.png", "2.png"], ["3.png", "5.png"])).toBe("Кадры 3 и 5 сняты посреди перерисовки — в склейку не взяты");
  });
  it("сведения о рваном кадре: части по сдвигам слева направо", () => {
    const bands = [{ at: 0, size: 100, shift: 9 }, { at: 100, size: 100, shift: 9 }, { at: 200, size: 100, shift: 30 }];
    expect(tornNote(bands, "0072.png", "y")).toBe(
      "Части кадра сдвинуты по-разному: слева — на 9 px от кадра 0072, справа — на 30 px. "
      + "Система перерисовывала список, пока снимался кадр, и в панораме строки разошлись бы",
    );
    expect(tornNote([...bands, { at: 300, size: 100, shift: 9 }], "0072.png", "x")).toContain("сверху — на 9 px от кадра 0072, посередине — на 30 px, снизу — на 9 px");
    expect(tornNote([], undefined, "y")).toBe("Части кадра сдвинуты по-разному: система перерисовывала список, пока снимался кадр, и в панораме строки разошлись бы");
  });
});

describe("номера кадров в подписях (карточки 18.7, 18.15)", () => {
  it("файлы рекордера называются номером — он и подписывает кадр", () => {
    expect(frameLabels(["0040.png", "0005.png", "0041.png"])).toEqual(["0040", "0005", "0041"]);
  });
  it("номер в конце имени — его значение", () => {
    expect(frameLabels(["Справочник 07.png", "Справочник 09.png"])).toEqual(["7", "9"]);
  });
  it("без номера у какого-нибудь файла или с повтором — место в списке", () => {
    expect(frameLabels(["a 1.png", "b.png", "c 3.png"])).toEqual(["1", "2", "3"]);
    expect(frameLabels(["x 1.png", "y 1.png"])).toEqual(["1", "2"]);
  });
  it("подписи идут в шов и в сводку проблем", () => {
    expect(seamLabel("0041", 9)).toBe("кадр 0041 · сдвиг 9");
    expect(stitchProblems(["0072", "0066"], [{ after: 0, from: 500, length: 0 }], [], [])!.title).toBe("Кадры 0072 и 0066 не перекрываются: часть списка не снята");
  });
});
