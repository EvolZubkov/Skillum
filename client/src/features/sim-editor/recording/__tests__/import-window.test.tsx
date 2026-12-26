/**
 * @module features/sim-editor/recording/__tests__/import-window
 * @description Plan of the recording import, stage И2, tasks Р14 and Р15: the analysis with its stages, cancel and
 * lack of memory (card 19.5); the window «Разбор записи» only after 1 s; the rows, the head and the name field of the
 * import window (card 19.6); the rail under 1440 px (card 19.7); the question before closing with edits (card 19.12);
 * the tree of the list, «Посещения», the roles, the frame used in a scene, the order of the rows and the selection of
 * several (cards 19.8, 19.19–19.23, 19.26, 19.31, 19.35, 19.40, 19.41).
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
  reanalyse,
  progressLine,
  stageLine,
  type Analysis,
  type AnalysisProgress,
} from "../analyse";
import { openRecording, type RecordingArchive } from "../archive";
import {
  closeText,
  dropRows,
  firstRow,
  importModel,
  initialSession,
  moveRows,
  planOf,
  sessionEdits,
  sessionReducer,
  withImages,
  type ImportModel,
} from "../import-session";
import {
  choiceOf,
  eventLines,
  flatRows,
  nameField,
  roleCounts,
  roleSelect,
  rowHead,
  rowViews,
  sceneBlock,
  treeRows,
  visitLines,
  windowDesc,
} from "../import-rows";
import { reportLines } from "../plan";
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
    // The main recording has one wheel series: it is stitched before the frames are compared.
    expect(seen[0].stages.map(stageLine)).toEqual([
      "Распаковка — готово", "Склейка прокрутки — 0 из 1", "Сравнение кадров — ждёт",
      "Поиск кнопок по изображению — ждёт",
    ]);
    const mid = seen.find((p) => p.stages[2].done === 5)!;
    expect(progressLine(mid)).toBe("Кадры 5 из 11 · ищем сцены и окна");
    const buttons = seen.find((p) => p.stages[3].state === "running" && p.stages[3].done === 3)!;
    expect(buttons.stages.map(stageLine)).toEqual([
      "Распаковка — готово", "Склейка прокрутки — готово", "Сравнение кадров — готово",
      "Поиск кнопок по изображению — 3 из 7",
    ]);
    expect(progressLine(buttons)).toBe("Кнопки 3 из 7 · ищем рамки по изображению");
    expect(seen.map((p) => p.share)).toEqual([...seen.map((p) => p.share)].sort((a, b) => a - b));
    expect(seen[seen.length - 1].share).toBe(1);
  });

  it("склейка прокрутки — только у записи с сериями колеса; этапы идут по одному", async () => {
    const seen: AnalysisProgress[] = [];
    await analyseRecording({ archive: main, decode, onProgress: (p) => seen.push(p) });
    expect(seen.every((p) => p.stages.filter((s) => s.state === "running").length <= 1)).toBe(true);
    const after = seen.find((p) => p.stages[1].state === "done")!;
    expect(after.stages.map(stageLine)[1]).toBe("Склейка прокрутки — готово");
    expect(after.stages[2].state).toBe("running");
    const none: AnalysisProgress[] = [];
    await analyseRecording({ archive: await archiveOf("tab"), decode, onProgress: (p) => none.push(p) });
    expect(none.some((p) => p.stages.some((s) => s.key === "stitch"))).toBe(false);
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
    const { result } = renderHook(() => useRecordingImport(o, closed, null, { analyse: async () => analysis }));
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
    const { result } = renderHook(() => useRecordingImport(o, closed, null, { analyse: never }));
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
    const { result } = renderHook(() => useRecordingImport(o, closed, null, { analyse: fail }));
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
  const fresh = () => initialSession(firstRow(importModel(analysis)));

  it("строки по порядку прохода: сцены с элементами и кандидатами под ними; старт и финал", () => {
    const m = importModel(analysis);
    const s = fresh();
    const rows = rowViews(m, s, planOf(m, s));
    expect(rows.map((r) => [r.name, r.files, r.role])).toEqual([
      ["Сцена 001", "0001.png · 0:00", "scene"],
      ["Кадр 11", "0011.png · 0:14", "candidate"],
      ["Сцена 002", "0002.png · 0:01", "scene"],
      ["Элемент 001", "0002.png–0004.png · 0:01–0:03", "scroll"],
      ["Элемент 002", "0005.png · 0:04", "fragment"],
      ["Сцена 003", "0006.png · 0:05", "scene"],
      ["Элемент 003", "0008.png · 0:08", "fragment"],
      ["Сцена 004", "0009.png · 0:11", "scene"],
      ["Кадр 10", "0010.png · 0:13", "candidate"],
    ]);
    expect(rows.filter((r) => r.start).map((r) => r.name)).toEqual(["Сцена 001"]);
    expect(rows.filter((r) => r.final).map((r) => r.name)).toEqual(["Сцена 004"]);
    expect(roleCounts(m)).toEqual([
      { role: "scene", count: 4 }, { role: "candidate", count: 2 }, { role: "fragment", count: 2 },
      { role: "scroll", count: 2 },
    ]);
    expect(windowDesc("main.skrec", analysis.rec)).toBe(
      "main.skrec · Windows 11, окно «СЭД» · кадров 11 · 0:14 · рекордер 0.2.0",
    );
  });

  it("дерево: кадр сцены, «посещений N», кандидат стоит под своей сценой", () => {
    const m = importModel(analysis);
    const s = fresh();
    const tree = treeRows(m, s, planOf(m, s));
    expect(tree.map((t) => [t.name, t.kids.map((k) => k.name), t.visits, t.imageMark])).toEqual([
      ["Сцена 001", ["Кадр 11"], 2, true],
      ["Сцена 002", ["Элемент 001", "Элемент 002"], 0, false],
      ["Сцена 003", ["Элемент 003"], 2, false],
      ["Сцена 004", ["Кадр 10"], 2, true],
    ]);
    expect(tree[3].kids[0].fixed).toBe("Кадр 10 — кандидат сцены «Сцена 004»: он стоит после неё");
    expect(flatRows(tree, new Set(["scene@9"])).map((r) => r.key)).not.toContain("frame:10");
  });

  it("шапка свойств и поле названия: шаблон, заголовок окна, своё название, повтор", () => {
    const m = importModel(analysis);
    let s = fresh();
    const rows = rowViews(m, s, planOf(m, s));
    const first = rows[0];
    expect(rowHead(m, first, rows, null)).toEqual({
      path: "Запись › Строка 1 из 9", title: "Кадр 1", meta: "0:00 · старт · 480 × 300",
      windowTitle: "Заголовок окна: «СЭД · Рабочий стол»",
    });
    expect(nameField(m, s, planOf(m, s), first)).toMatchObject({
      label: "Название сцены", value: "Сцена 001", hint: "Рабочий стол", own: false,
      desc: "По шаблону «Сцена 00#» · заголовок окна — «Рабочий стол»", taken: null,
    });
    s = sessionReducer(s, { type: "name", row: "scene@1", name: "Сцена 003" });
    expect(nameField(m, s, planOf(m, s), first)).toMatchObject({
      value: "Сцена 003", own: true, desc: "Своё название · по шаблону — «Сцена 001»",
      taken: "Такое название уже у сцены кадра 6",
    });
    const candidate = rowViews(m, s, planOf(m, s)).find((r) => r.key === "frame:10")!;
    expect(nameField(m, s, planOf(m, s), candidate)).toBeNull();
  });

  it("«Посещения»: сцена, кандидат и возврат; события посещения и чем они станут", () => {
    const m = importModel(analysis);
    const plan = planOf(m, fresh());
    expect(visitLines(m, "scene@6").map((l) => [l.time, l.tag, l.done, l.row])).toEqual([
      // Frame 7 only shows the typed text: the same screen, its visit merges into the scene visit (card 19.9).
      ["0:05", "сцена", "клик, ввод текста, клик", "scene@6"],
      ["0:10", "возврат", "клик", "scene@6"],
    ]);
    expect(visitLines(m, "scene@9").map((l) => [l.time, l.tag, l.done, l.row])).toEqual([
      ["0:11", "сцена", "без действий", "scene@9"],
      ["0:13", "кандидат · кадр 10", "клик", "frame:10"],
    ]);
    expect(visitLines(m, "element:8").map((l) => l.tag)).toEqual(["первое", "возврат"]);
    const v = analysis.passage.visits;
    expect(eventLines(m, plan, v[0])).toEqual([{
      icon: "mouse-pointer-click", what: "Клик 1, 0:01",
      becomes: "зона 1 · переход на сцену «Сцена 002» · рамка 98 × 22 по изображению · веха маршрута",
    }]);
    expect(eventLines(m, plan, v[8])[0].becomes)
      .toBe("та же рамка, что у клика 6: одна зона · реакция «Показать» «Элемент 003» · вторая веха маршрута");
    expect(eventLines(m, plan, v[9])[0].becomes)
      .toBe("сочетание Enter · условие: виден «Элемент 003» · переход на сцену «Сцена 004» · веха маршрута");
    // The screen after the final changed by itself (card 19.36): the line of it goes first, no transition.
    expect(eventLines(m, plan, v[11]).map((l) => l.becomes)).toEqual([
      "та же сцена или после финала: перехода не даёт", "после финала: в сценарий не входит, строка отчёта",
    ]);
    expect(eventLines(m, plan, v[1])[0]).toMatchObject({
      what: "Колесо · 1 деление, 0:02", becomes: "серия прокрутки: кадры 2, 3, 4 · панорама на этой сцене",
    });
  });

  it("«Использовать в сцене»: кадр меняется местами с кадром сцены, Ctrl+Z возвращает", () => {
    let s = fresh();
    const m0 = importModel(analysis);
    expect(sceneBlock(m0, "frame:10", 10)).toMatchObject({
      kind: "candidate", title: "В сцене — кадр 9 · 0:11", canCrop: true,
      text: "Кадр 10 отличается от него одной областью 144 × 56 px",
      tip: "Кадр 10 станет кадром сцены, кадр 9 — кандидатом · или часть кадра станет элементом сцены",
    });
    expect(sceneBlock(m0, "scene@2", 2)?.text)
      .toBe("У сцены одно изображение: возвраты показывают тот же экран, выбирать нечего");
    s = sessionReducer(s, { type: "image", first: 9, frame: 10 });
    const m: ImportModel = { analysis: { ...analysis, roles: withImages(analysis.roles, s.images) }, names: m0.names };
    const tree = treeRows(m, s, planOf(m, s));
    expect([tree[3].name, tree[3].files, tree[3].kids.map((k) => k.name)])
      .toEqual(["Сцена 004", "0010.png · 0:13", ["Кадр 9"]]);
    expect(sceneBlock(m, "scene@9", 10)).toMatchObject({ kind: "image", text: "Кандидаты на замену: кадр 9" });
    expect(sceneBlock(m, "frame:9", 9)?.canCrop).toBe(false);
    expect(planOf(m, s).scenes.find((x) => x.ref.kind === "new" && x.ref.index === 3)?.image).toBe(10);
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: кадр сцены кадра 9.");
    s = sessionReducer(s, { type: "undo" });
    expect(s.images.size).toBe(0);
  });

  it("кадры, где только набран текст или сдвинулась рамка фокуса, — тот же экран, не кандидаты (19.9, 19.61)",
    async () => {
      const tab = await analyseRecording({ archive: await archiveOf("tab"), decode });
      const m = importModel(tab);
      const s = initialSession(firstRow(m));
      const plan = planOf(m, s);
      expect(rowViews(m, s, plan).map((r) => [r.key, r.role])).toEqual([["scene@1", "scene"], ["scene@9", "scene"]]);
      expect(treeRows(m, s, plan).map((t) => [t.name, t.kids.length, t.visits])).toEqual([
        ["Сцена 001", 0, 0], ["Сцена 002", 0, 0],
      ]);
      expect(visitLines(m, "scene@1").map((l) => [l.tag, l.done])).toEqual([["сцена", "клик, ввод текста, "
        + "клавиша Tab, ввод текста, клавиша Tab, ввод текста, клавиша Tab, клавиша Enter"]]);
      expect(roleCounts(m).find((c) => c.role === "candidate")).toBeUndefined();
    });

  it("роли: что недоступно и почему; выбор автора идёт в разбор заново", async () => {
    const m = importModel(analysis);
    const scene = roleSelect(m, m, "scene@6")!;
    expect(scene.value).toBe("scene");
    // The frame used in the scene keeps the role of the scene, not of the candidate it was (card 19.22).
    const swapped: ImportModel = { analysis: { ...analysis, roles: withImages(analysis.roles, new Map([[9, 10]])) },
      names: m.names };
    expect(roleSelect(swapped, swapped, "scene@9")?.value).toBe("scene");
    expect(scene.options.find((o) => o.value === "candidate")?.disabled)
      .toBe("У сцены есть кандидаты: роль её кадра не меняется, пока они под ней");
    expect(scene.options.find((o) => o.value === "scroll")?.disabled).toBe("Кадр не из серии колеса");
    expect(roleSelect(m, m, "scene@1")!.options.find((o) => o.value === "candidate")?.disabled).not.toBeNull();
    const series = roleSelect(m, m, "series:0")!;
    expect([series.value, series.frames, series.options.find((o) => o.value === "skip")?.disabled])
      .toEqual(["scroll", [3, 4], null]);
    expect(choiceOf(m, 7, "candidate", 6)).toBeNull();
    expect(choiceOf(m, 7, "skip", null)).toEqual({ kind: "skip" });

    let s = fresh();
    s = sessionReducer(s, { type: "role", choices: [[7, { kind: "skip" }]] });
    const next = await reanalyse(analysis, { choices: s.choices, images: s.images });
    expect(next.roles.roles.get(7)).toEqual({ kind: "skip", reason: "author" });
    const nm: ImportModel = { analysis: next, names: m.names };
    const plan = planOf(nm, s);
    expect(rowViews(nm, s, plan).find((r) => r.key === "frame:7")?.role).toBe("skip");
    expect(reportLines({ ...next, plan })).toContain("Кадр 7 пропущен");
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: роль кадра 7.");
  });

  it("порядок строк: блок сцены и элемент внутри сцены; план идёт по нему", () => {
    const m = importModel(analysis);
    let s = fresh();
    const up = moveRows(m, s, ["element:5"], -1)!;
    expect(up.order.slice(0, 5)).toEqual(["scene@1", "scene@2", "element:5", "series:0", "scene@6"]);
    s = sessionReducer(s, { type: "order", order: up.order, moved: up.moved });
    const tree = treeRows(m, s, planOf(m, s));
    expect(tree[1].kids.map((k) => [k.name, k.moved])).toEqual([["Элемент 002", true], ["Элемент 001", false]]);
    expect(tree[1].kids[0].passNo).toBe(5);
    expect(moveRows(m, s, ["frame:10"], -1)).toBeNull();
    const block = dropRows(m, s, ["scene@9"], "scene@1", false)!;
    s = sessionReducer(s, { type: "order", order: block.order, moved: block.moved });
    expect(treeRows(m, s, planOf(m, s)).map((t) => t.name))
      .toEqual(["Сцена 004", "Сцена 001", "Сцена 002", "Сцена 003"]);
    expect(planOf(m, s).reordered).toBe(true);
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: порядок строк.");
    s = sessionReducer(s, { type: "order", order: null, moved: [] });
    expect([s.order, s.moved.size]).toEqual([null, 0]);
  });

  it("правки и текст вопроса перед закрытием", () => {
    let s = fresh();
    expect(s.selected).toBe("scene@1");
    s = sessionReducer(s, { type: "name", row: "scene@6", name: " Карточка входящего документа " });
    expect(closeText(sessionEdits(s))).toBe("Правки в окне пропадут: название сцены «Карточка входящего документа».");
    s = sessionReducer(s, { type: "name", row: "scene@9", name: "Готово" });
    s = sessionReducer(s, { type: "name", row: "element:5", name: "Меню «Файл»" });
    s = sessionReducer(s, { type: "role", choices: [[7, { kind: "skip" }]] });
    expect(closeText(sessionEdits(s)))
      .toBe("Правки в окне пропадут: названия сцен 2, названия элементов 1, роли кадров 1.");
    s = sessionReducer(s, { type: "name", row: "scene@9", name: "  " });
    expect(sessionEdits(s).sceneNames.map((x) => x.row)).toEqual(["scene@6"]);
    s = sessionReducer(s, { type: "undo" });
    expect(sessionEdits(s).sceneNames.map((x) => x.row)).toEqual(["scene@6", "scene@9"]);
  });

  it("выделение нескольких строк: Ctrl, Shift, Ctrl+A и снова одна", () => {
    const keys = ["scene@1", "frame:11", "scene@2", "series:0", "element:5"];
    let s = fresh();
    s = sessionReducer(s, { type: "select", row: "scene@2", mode: "toggle" });
    expect([s.selected, s.extra]).toEqual(["scene@2", ["scene@1"]]);
    s = sessionReducer(s, { type: "select", row: "element:5", mode: "range", visible: keys });
    expect([s.selected, [...s.extra].sort()]).toEqual(["element:5", ["scene@2", "series:0"]]);
    s = sessionReducer(s, { type: "selectAll", visible: keys });
    expect(s.extra).toHaveLength(4);
    s = sessionReducer(s, { type: "selectOne" });
    expect([s.selected, s.extra]).toEqual(["element:5", []]);
  });
});

describe("окно «Импорт записи прохода»", () => {
  const dialog = () => screen.getByRole("dialog", { name: /Импорт записи прохода/ });

  it("шапка, строка устройства, счётчики, список, свойства и сводка", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    const d = dialog();
    expect(within(d).getByText("main.skrec · Windows 11, окно «СЭД» · кадров 11 · 0:14 · рекордер 0.2.0")).toBeTruthy();
    expect(within(d).getByText("Устройство: Экран 480 × 300 · сцена 480 × 300")).toBeTruthy();
    expect(["Новая сцена · 4", "Кандидат · 2", "Фрагмент · 2", "Прокрутка · 2"].every((t) => within(d).queryByText(t)))
      .toBe(true);
    expect(within(d).getAllByRole("treeitem")).toHaveLength(9);
    expect(within(d).getByRole("heading", { name: "Кадр 1" })).toBeTruthy();
    expect(within(d).getByText("Старт — первая сцена записи")).toBeTruthy();
    expect(within(d).getByText(/^Будет создано: сцен 4, зон 5/)).toBeTruthy();
    expect((within(d).getByRole("button", { name: "Импортировать" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("↑↓ — соседняя строка; название из заголовка окна; закрыть с правкой — вопрос", () => {
    const close = vi.fn();
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={close} />);
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    expect(within(dialog()).getByRole("heading", { name: "Кадр 11" })).toBeTruthy();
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

  it("Esc в поле «Название сцены» — как Esc окна: с правкой вопрос, без правок закрытие", () => {
    const close = vi.fn();
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={close} />);
    const name = () => screen.getByLabelText("Название сцены") as HTMLInputElement;
    name().focus();
    fireEvent.keyDown(name(), { key: "Escape" });
    expect(close).toHaveBeenCalledTimes(1);
    close.mockClear();
    fireEvent.change(name(), { target: { value: "Вход" } });
    name().focus();
    fireEvent.keyDown(name(), { key: "Escape" });
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByText("Закрыть импорт без создания сцен?")).toBeTruthy();
    expect(document.activeElement).not.toBe(name());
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
    expect(screen.getByText("Строк 9")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Развернуть список поверх кадра" }));
    expect(grid().className).toContain("is-overlay");
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(grid().className).not.toContain("is-overlay");
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Развернуть список поверх кадра" }));
    fireEvent.click(screen.getAllByRole("treeitem")[5].querySelector(".ou-tree__row")!);
    expect(grid().className).not.toContain("is-overlay");
    expect(within(dialog()).getByRole("heading", { name: "Кадр 6" })).toBeTruthy();
  });

  const row = (key: string) => document.querySelector(`.tb-simed-recimport__list [data-key="${key}"]`)!;

  it("кандидат рядом с кадром сцены, лупа по Z; «Использовать в сцене» выделяет сцену", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("frame:10"));
    expect(screen.getByText("Отличается одна область 144 × 56 px")).toBeTruthy();
    expect(screen.getByText("Пока не использован в сцене, в ней остаётся кадр 9; кадр 10 в сценарий не попадёт"))
      .toBeTruthy();
    expect(screen.getByText("Кадр 10 отличается от него одной областью 144 × 56 px")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "z" });
    expect(screen.getByText(/^Лупа × 3 · идёт за мышью/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Использовать в сцене" }));
    // The row is the scene now (card 19.22): its role is the scene's, no field «Сцена» and no «Разбор».
    expect(document.querySelector('[aria-label="Роль кадра"]')?.textContent).toContain("Новая сцена");
    expect(document.querySelector('[aria-label="Сцена"]')).toBeNull();
    expect(screen.queryByText(/^Разбор:/)).toBeNull();
    expect(row("scene@9").textContent).toContain("0010.png");
    expect(row("frame:9")).toBeTruthy();
    expect(screen.getByText("Кандидаты на замену: кадр 9")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "z", ctrlKey: true });
    expect(row("frame:10")).toBeTruthy();
  });

  it("«Посещения»: клик по возврату выделяет его строку и открывает его события", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("scene@6"));
    expect(screen.getByText("Посещения · 2")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button").find((b) => b.textContent?.startsWith("0:10"))!);
    // The return landed on frame 7, the scene with typed text: the same screen, shown by the image of the scene.
    expect(within(dialog()).getByRole("heading", { name: "Кадр 6 · возврат" })).toBeTruthy();
    expect(screen.getByText("Возврат на сцену «Сцена 003», кадр 6")).toBeTruthy();
    expect(screen.getByText(/^та же рамка, что у клика 6/)).toBeTruthy();
  });

  it("возврат на фрагмент — только посещение: ни рамки фрагмента, ни вырезки, ни сравнения со сценой", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("element:8"));
    expect(screen.getAllByText("Рамка фрагмента").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Сравнить со сценой" })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button").find((b) => /возврат/.test(b.textContent ?? ""))!);
    expect(within(dialog()).getByRole("heading", { name: /· возврат$/ })).toBeTruthy();
    expect(screen.getByText(/^Возврат на фрагмент «/)).toBeTruthy();
    expect(screen.queryByText("Рамка фрагмента")).toBeNull();
    expect(screen.queryByRole("button", { name: "Сравнить со сценой" })).toBeNull();
    expect(screen.queryByText("Полный кадр")).toBeNull();
  });

  it("Alt+↓ переносит строку: полоса порядка и «Вернуть порядок записи»; меню строки по Shift+F10", () => {
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={() => {}} />);
    fireEvent.click(row("series:0"));
    fireEvent.keyDown(document.body, { key: "ArrowDown", altKey: true });
    expect(screen.getByText("Порядок строк изменён")).toBeTruthy();
    expect(row("series:0").querySelector('[aria-label="Перенесена"]')).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Вернуть порядок записи" }));
    expect(screen.queryByText("Порядок строк изменён")).toBeNull();
    fireEvent.keyDown(document.body, { key: "F10", shiftKey: true });
    const menu = screen.getByRole("menu", { name: "Действия строки" });
    expect(within(menu).getByText("Выше")).toBeTruthy();
    expect(within(menu).getByText("Пропустить")).toBeTruthy();
  });

  it("Ctrl — несколько строк: панель выделения; Esc — снова одна строка", () => {
    const close = vi.fn();
    render(<ImportWindow file="main.skrec" analysis={analysis} onClose={close} />);
    fireEvent.click(row("element:5"), { ctrlKey: true });
    expect(screen.getByText("Выделено строк: 2")).toBeTruthy();
    expect(screen.getByText("Запись › Строки 1 и 5 из 9")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByText("Выделено строк: 2")).toBeNull();
    expect(close).not.toHaveBeenCalled();
  });
});
