/**
 * @module features/sim-editor/recording/__tests__/import-window
 * @description Plan of the recording import, stage И2, task Р14: the analysis with its stages, cancel and lack of
 * memory (card 19.5); the window «Разбор записи» only after 1 s; the rows, the head and the name field of the import
 * window (card 19.6); the rail under 1440 px (card 19.7); the question before closing with edits (card 19.12).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import {
  AnalysisCancelled,
  AnalysisOutOfMemory,
  OutOfMemory,
  analyseRecording,
  leftText,
  progressLine,
  stageLine,
  type Analysis,
  type AnalysisProgress,
} from "../analyse";
import { openRecording, type RecordingArchive } from "../archive";
import {
  closeText,
  importModel,
  nameField,
  planOf,
  roleCounts,
  rowHead,
  rowViews,
  sessionEdits,
  sessionReducer,
  initialSession,
  windowDesc,
} from "../import-session";
import { ImportWindow, ParsingDialog } from "../import-window";
import { MEMORY_ADVICE, useRecordingImport } from "../use-recording-import";
import { decodePng } from "./png";

const decode = async (b: Uint8Array) => decodePng(b);

async function archiveOf(name: string): Promise<RecordingArchive> {
  const o = await openRecording(new Uint8Array(readFileSync(join(__dirname, "fixtures", `${name}.skrec`))));
  if (!o.ok) throw new Error(name);
  return o.archive;
}

let main: RecordingArchive;
let analysis: Analysis;

beforeAll(async () => {
  main = await archiveOf("main");
  analysis = await analyseRecording({ archive: main, decode });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("разбор записи", () => {
  it("этапы: распаковка готова, кадры по одному, затем кнопки по кадрам с кликами", async () => {
    const seen: AnalysisProgress[] = [];
    await analyseRecording({ archive: main, decode, onProgress: (p) => seen.push(p) });
    expect(seen[0].stages.map(stageLine)).toEqual([
      "Распаковка — готово", "Сравнение кадров — 0 из 11", "Поиск кнопок по изображению — ждёт",
    ]);
    const mid = seen.find((p) => p.stages[1].done === 5)!;
    expect(progressLine(mid)).toBe("Кадры 5 из 11 · ищем сцены и окна");
    const buttons = seen.find((p) => p.stages[2].state === "running" && p.stages[2].done === 3)!;
    expect(buttons.stages.map(stageLine)).toEqual([
      "Распаковка — готово", "Сравнение кадров — готово", "Поиск кнопок по изображению — 3 из 7",
    ]);
    expect(progressLine(buttons)).toBe("Кнопки 3 из 7 · ищем рамки по изображению");
    expect(seen.map((p) => p.share)).toEqual([...seen.map((p) => p.share)].sort((a, b) => a - b));
    expect(seen[seen.length - 1].share).toBe(1);
  });

  it("оценка оставшегося времени", () => {
    expect(leftText(null)).toBe("");
    expect(leftText(9_600)).toBe("осталось около 10 с");
    expect(leftText(130_000)).toBe("осталось около 2 мин");
  });

  it("отмена прерывает разбор без результата", async () => {
    const ctl = new AbortController();
    let calls = 0;
    const slow = async (b: Uint8Array) => { if (++calls === 3) ctl.abort(); return decodePng(b); };
    await expect(analyseRecording({ archive: main, decode: slow, signal: ctl.signal })).rejects.toBeInstanceOf(
      AnalysisCancelled,
    );
    expect(calls).toBe(3);
  });

  it("нехватка памяти называет кадр", async () => {
    const four = await main.frame("frames/0004.png");
    if (!four.ok) throw new Error("frame 4");
    const same = (b: Uint8Array) => b.length === four.bytes.length && b.every((x, i) => x === four.bytes[i]);
    const tight = async (b: Uint8Array) => { if (same(b)) throw new OutOfMemory(); return decodePng(b); };
    const run = analyseRecording({ archive: main, decode: tight });
    await expect(run).rejects.toBeInstanceOf(AnalysisOutOfMemory);
    await expect(run).rejects.toMatchObject({ frame: 4 });
  });
});

describe("окно «Разбор записи»", () => {
  const opened = () => ({ name: "main.skrec", archive: main });

  it("короткий разбор — сразу окно импорта, без окна разбора", async () => {
    vi.useFakeTimers();
    const closed = vi.fn();
    const o = opened();
    const { result } = renderHook(() => useRecordingImport(o, closed, { analyse: async () => analysis }));
    await act(async () => { await Promise.resolve(); });
    expect(result.current.phase.kind).toBe("ready");
  });

  it("дольше 1 с — окно с ходом разбора; «Отменить» закрывает без следа", async () => {
    vi.useFakeTimers();
    const closed = vi.fn();
    const o = opened();
    let signal: AbortSignal | undefined;
    const never = (input: { signal?: AbortSignal; onProgress?: (p: AnalysisProgress) => void }) => {
      signal = input.signal;
      input.onProgress?.({
        stages: [
          { key: "unpack", done: 1, total: 1, state: "done" },
          { key: "compare", done: 34, total: 120, state: "running" },
          { key: "buttons", done: 0, total: 40, state: "waiting" },
        ],
        share: 0.2,
        leftMs: 10_000,
      });
      return new Promise<Analysis>(() => {});
    };
    const { result } = renderHook(() => useRecordingImport(o, closed, { analyse: never }));
    expect(result.current.phase).toMatchObject({ kind: "parsing", shown: false });
    act(() => { vi.advanceTimersByTime(999); });
    expect(result.current.phase).toMatchObject({ shown: false });
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current.phase).toMatchObject({ shown: true });

    render(<ParsingDialog phase={result.current.phase} onClose={result.current.close} />);
    expect(screen.getByText("Разбор записи")).toBeTruthy();
    expect(screen.getByText("main.skrec · Windows 11, окно «СЭД» · кадров 11 · 0:14 · рекордер 0.2.0")).toBeTruthy();
    expect(screen.getByText("Кадры 34 из 120 · ищем сцены и окна")).toBeTruthy();
    expect(screen.getByText("осталось около 10 с")).toBeTruthy();
    expect(screen.getByText("Сравнение кадров — 34 из 120")).toBeTruthy();
    expect(screen.getByText("Поиск кнопок по изображению — ждёт")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Отменить" }));
    expect(signal?.aborted).toBe(true);
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("сбой — баннер с причиной в том же окне", async () => {
    const closed = vi.fn();
    const o = opened();
    const fail = async () => { throw new AnalysisOutOfMemory(87); };
    const { result } = renderHook(() => useRecordingImport(o, closed, { analyse: fail }));
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.phase).toMatchObject({
      kind: "failed",
      message: "Не удалось разобрать запись: не хватило памяти браузера на кадр 87",
      advice: MEMORY_ADVICE,
    });
    render(<ParsingDialog phase={result.current.phase} onClose={result.current.close} />);
    expect(screen.getByRole("alert").textContent).toContain("на кадр 87");
    const button = screen.getAllByRole("button", { name: "Закрыть" }).find((b) => b.textContent === "Закрыть")!;
    fireEvent.click(button);
    expect(closed).toHaveBeenCalledTimes(1);
  });
});

describe("модель окна импорта", () => {
  it("строки по порядку прохода: сцены, элементы, кандидаты; старт и финал", () => {
    const m = importModel(analysis);
    const s = { own: new Map<string, string>() };
    const rows = rowViews(m, s, planOf(m, s));
    expect(rows.map((r) => [r.name, r.files, r.role])).toEqual([
      ["Сцена 001", "0001.png · 0:00", "scene"],
      ["Сцена 002", "0002.png · 0:01", "scene"],
      ["Элемент 001", "0002.png–0004.png · 0:01–0:03", "scroll"],
      ["Элемент 002", "0005.png · 0:04", "fragment"],
      ["Сцена 003", "0006.png · 0:05", "scene"],
      ["Кадр 7", "0007.png · 0:07", "candidate"],
      ["Элемент 003", "0008.png · 0:08", "fragment"],
      ["Сцена 004", "0009.png · 0:11", "scene"],
      ["Кадр 10", "0010.png · 0:13", "candidate"],
      ["Кадр 11", "0011.png · 0:14", "candidate"],
    ]);
    expect(rows.filter((r) => r.start).map((r) => r.name)).toEqual(["Сцена 001"]);
    expect(rows.filter((r) => r.final).map((r) => r.name)).toEqual(["Сцена 004"]);
    expect(roleCounts(analysis.roles.roles)).toEqual([
      { role: "scene", count: 4 }, { role: "candidate", count: 3 }, { role: "fragment", count: 2 },
      { role: "scroll", count: 2 },
    ]);
    expect(windowDesc("main.skrec", analysis.rec)).toBe(
      "main.skrec · Windows 11, окно «СЭД» · кадров 11 · 0:14 · рекордер 0.2.0",
    );
  });

  it("шапка свойств и поле названия: шаблон, заголовок окна, своё название, повтор", () => {
    const m = importModel(analysis);
    let s = { own: new Map<string, string>() };
    const first = rowViews(m, s, planOf(m, s))[0];
    expect(rowHead(m, first)).toEqual({
      title: "Кадр 1", meta: "0:00 · старт · 480 × 300", windowTitle: "Заголовок окна: «СЭД · Рабочий стол»",
    });
    expect(nameField(m, s, planOf(m, s), first)).toMatchObject({
      label: "Название сцены", value: "Сцена 001", hint: "Рабочий стол", own: false,
      desc: "По шаблону «Сцена 00#» · заголовок окна — «Рабочий стол»", taken: null,
    });
    s = { own: new Map([["scene:0", "Сцена 003"]]) };
    expect(nameField(m, s, planOf(m, s), first)).toMatchObject({
      value: "Сцена 003", own: true, desc: "Своё название · по шаблону — «Сцена 001»",
      taken: "Такое название уже у сцены кадра 6",
    });
    const candidate = rowViews(m, s, planOf(m, s)).find((r) => r.key === "frame:7")!;
    expect(nameField(m, s, planOf(m, s), candidate)).toBeNull();
  });

  it("правки и текст вопроса перед закрытием", () => {
    let s = initialSession(["scene:0"]);
    expect(s.selected).toBe("scene:0");
    s = sessionReducer(s, { type: "name", row: "scene:2", name: " Карточка входящего документа " });
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: название сцены «Карточка входящего документа».");
    s = sessionReducer(s, { type: "name", row: "scene:3", name: "Готово" });
    s = sessionReducer(s, { type: "name", row: "element:5", name: "Меню «Файл»" });
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: названия сцен 2, названия элементов 1.");
    s = sessionReducer(s, { type: "name", row: "scene:3", name: "  " });
    expect(sessionEdits(s).sceneNames.map((x) => x.row)).toEqual(["scene:2"]);
  });
});

describe("окно «Импорт записи прохода»", () => {
  const dialog = () => screen.getByRole("dialog", { name: /Импорт записи прохода/ });

  it("шапка, строка устройства, счётчики, список, свойства и сводка", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    const d = dialog();
    expect(within(d).getByText("main.skrec · Windows 11, окно «СЭД» · кадров 11 · 0:14 · рекордер 0.2.0")).toBeTruthy();
    expect(within(d).getByText("Устройство: Экран 480 × 300 · сцена 480 × 300")).toBeTruthy();
    expect(["Новая сцена · 4", "Кандидат · 3", "Фрагмент · 2", "Прокрутка · 2"].every((t) => within(d).queryByText(t)))
      .toBe(true);
    expect(within(d).getAllByRole("treeitem")).toHaveLength(10);
    expect(within(d).getByRole("heading", { name: "Кадр 1" })).toBeTruthy();
    expect(within(d).getByText("Старт — первая сцена записи")).toBeTruthy();
    expect(within(d).getByText(/^Будет создано: сцен 4, зон 5/)).toBeTruthy();
    expect((within(d).getByRole("button", { name: "Импортировать" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("↑↓ — соседняя строка; название из заголовка окна; закрыть с правкой — вопрос", () => {
    const close = vi.fn();
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={close} />);
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(within(dialog()).getByRole("heading", { name: "Кадр 2" })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "ArrowUp" });
    fireEvent.click(screen.getByRole("button", { name: "Взять название из заголовка окна: «Рабочий стол»" }));
    expect(screen.getAllByText("Рабочий стол").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Вернуть название по шаблону" })).toBeTruthy();

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByText("Закрыть импорт без создания сцен?")).toBeTruthy();
    expect(screen.getByText("Правки в окне пропадут: название сцены «Рабочий стол».")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByText("Закрыть импорт без создания сцен?")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Отмена" }));
    fireEvent.click(screen.getByRole("button", { name: "Закрыть без импорта" }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("без правок Esc закрывает сразу", () => {
    const close = vi.fn();
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={close} />);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it("уже 1440 px — список свёрнут в полосу; «Развернуть список поверх кадра» и Esc", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({
      matches: q.includes("max-width"), media: q, addEventListener: () => {}, removeEventListener: () => {},
    }));
    const close = vi.fn();
    const { container } = render(<ImportWindow file="main.skrec" analysis={analysis} onClose={close} />);
    const grid = () => document.querySelector(".tb-simed-recimport__grid")!;
    expect(container).toBeTruthy();
    expect(grid().className).toContain("is-narrow");
    expect(screen.getByText("Строк 10")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Развернуть список поверх кадра" }));
    expect(grid().className).toContain("is-overlay");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(grid().className).not.toContain("is-overlay");
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Развернуть список поверх кадра" }));
    fireEvent.click(screen.getAllByRole("treeitem")[4].querySelector(".ou-tree__row")!);
    expect(grid().className).not.toContain("is-overlay");
    expect(within(dialog()).getByRole("heading", { name: "Кадр 6" })).toBeTruthy();
  });
});
