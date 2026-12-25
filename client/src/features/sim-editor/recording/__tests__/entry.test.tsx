/**
 * @module features/sim-editor/recording/__tests__/entry
 * @description Plan of the recording import, stage И2, task Р13: the entries of the import and their refusals — the
 * system of the browser and the file it is offered (cards 19.1, 19.2), the window of every recorder file (card 19.59),
 * which file of a drop is imported and what waits in the upload report (cards 19.1, 19.3), the refusal by name and by
 * content with the window that says why (cards 19.56, 19.57).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import JSZip from "jszip";
import {
  OTHER_SYSTEM_CAPTION,
  RECORDER_NOT_BUILT,
  browserSystem,
  downloadCaption,
  fileKindLabel,
  recorderFileUrl,
  systemFile,
  windowFiles,
  type RecorderInfo,
} from "../recorder-files";
import { NOT_LOADED, dropFile, imagesOnly, startDrop, useRecordingEntry } from "../use-recording-entry";
import { RecorderDialog, RecordingRefusalDialog, RecordingStartCard } from "../recording-entry-view";

const INFO: RecorderInfo = {
  recorder: "0.3.0",
  format: { id: "skillum.sim-recording", version: 1 },
  files: [
    { name: "skillum-recorder.desktop", kind: "desktop", size: 600, sha256: "c" },
    { name: "recorder.pyz", kind: "pyz", size: 122_880, sha256: "b" },
    { name: "skillum-recorder-win-0.3.0.zip", kind: "windows", size: 4_823_449, sha256: "a" },
  ],
  guide: true,
};

const file = (name: string, type = "") => new File(["x"], name, { type });

afterEach(() => vi.unstubAllGlobals());

describe("файлы рекордера", () => {
  it("система браузера: userAgentData, иначе строка агента; macOS, телефон и неизвестная — другая", () => {
    expect(browserSystem({ userAgentData: { platform: "Windows" } })).toBe("windows");
    expect(browserSystem({ userAgentData: { platform: "Linux" } })).toBe("linux");
    expect(browserSystem({ userAgentData: { platform: "macOS" } })).toBe("other");
    expect(browserSystem({ userAgentData: { platform: "Android" } })).toBe("other");
    expect(browserSystem({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" })).toBe("windows");
    expect(browserSystem({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)" })).toBe("linux");
    expect(browserSystem({ userAgent: "Mozilla/5.0 (Linux; Android 14)" })).toBe("other");
    expect(browserSystem({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)" })).toBe("other");
    expect(browserSystem({})).toBe("other");
  });

  it("файл системы, вид и размер, строка под кнопкой", () => {
    const win = systemFile(INFO, "windows")!;
    expect(win.name).toBe("skillum-recorder-win-0.3.0.zip");
    expect(systemFile(INFO, "linux")!.name).toBe("recorder.pyz");
    expect(systemFile(INFO, "other")).toBeNull();
    expect(systemFile(null, "windows")).toBeNull();
    expect(INFO.files.map(fileKindLabel)).toEqual(["DESKTOP, 1 КБ", "PYZ, 120 КБ", "ZIP, 4,6 МБ"]);
    expect(downloadCaption(INFO, "windows", win)).toBe("Рекордер 0.3.0 для Windows · "
      + "skillum-recorder-win-0.3.0.zip · ZIP, 4,6 МБ. Файлы и руководство отдаёт эта платформа");
    expect(recorderFileUrl("a b.zip")).toBe("/api/sim-recorder/files/a%20b.zip");
  });

  it("окно: файл системы первым и выделен, остальные по виду; на другой системе выделения нет", () => {
    expect(windowFiles(INFO, "linux").map((f) => [f.file.kind, f.offered])).toEqual([
      ["pyz", true], ["windows", false], ["desktop", false],
    ]);
    expect(windowFiles(INFO, "other").map((f) => [f.file.kind, f.offered])).toEqual([
      ["windows", false], ["pyz", false], ["desktop", false],
    ]);
  });
});

describe("какой файл импортируется", () => {
  it("стартовый экран: первая запись по имени, скриншоты и вторая запись — в отчёт с причиной", () => {
    const d = startDrop([file("b.png", "image/png"), file("проход 2.skrec"), file("проход 10.skrec"), file("a.png")])!;
    expect(d.recording.name).toBe("проход 2.skrec");
    expect(d.refused.map((r) => [r.name, r.reason])).toEqual([
      ["a.png", NOT_LOADED.screenshot], ["b.png", NOT_LOADED.screenshot], ["проход 10.skrec", NOT_LOADED.recording],
    ]);
    expect(startDrop([file("a.png", "image/png")])).toBeNull();
  });

  it("холст и дерево: первая запись, иначе первый файл — на отказ", () => {
    expect(dropFile([file("x.zip"), file("b.SKREC"), file("a.skrec")])!.name).toBe("a.skrec");
    expect(dropFile([file("z.zip"), file("a.scenario.zip")])!.name).toBe("a.scenario.zip");
    expect(dropFile([])).toBeNull();
  });

  it("при перетаскивании: только изображения идут прежним путём", () => {
    expect(imagesOnly([{ kind: "file", type: "image/png" }, { kind: "file", type: "image/jpeg" }])).toBe(true);
    expect(imagesOnly([{ kind: "file", type: "image/png" }, { kind: "file", type: "" }])).toBe(false);
    expect(imagesOnly([{ kind: "string", type: "text/plain" }])).toBe(false);
  });
});

/** A recording archive with a description. */
async function skrec(description: unknown): Promise<File> {
  const zip = new JSZip();
  zip.file("recording.json", JSON.stringify(description));
  const bytes = await zip.generateAsync({ type: "arraybuffer" });
  return new File([bytes], "запись.skrec");
}

describe("вход и отказ", () => {
  it("отказ по имени — без чтения; по содержимому — с причиной; запись открывается", async () => {
    const archive = { description: {} as never, missing: [], frame: vi.fn() };
    const read = vi.fn(async () => ({ ok: true as const, archive }));
    const { result } = renderHook(() => useRecordingEntry(read));
    await act(() => result.current.open(file("Регистрация, скриншоты.zip")));
    expect(result.current.refused).toEqual({ name: "Регистрация, скриншоты.zip", refusal: { kind: "unknown-file" } });
    expect(read).not.toHaveBeenCalled();
    await act(() => result.current.open(file("запись.skrec")));
    expect(result.current.refused).toBeNull();
    expect(result.current.opened?.name).toBe("запись.skrec");
  });

  it("незнакомая версия: окно называет версии и предлагает рекордер системы", async () => {
    const { result } = renderHook(() => useRecordingEntry());
    const f = await skrec({ format: "skillum.sim-recording", version: 2, recorder: "1.4.0" });
    await act(() => result.current.open(f));
    expect(result.current.refused?.refusal.kind).toBe("other-version");
    render(<RecordingRefusalDialog entry={result.current} info={INFO} system="windows" />);
    expect(screen.getByText("Не удалось импортировать запись")).toBeTruthy();
    expect(screen.getByText("«запись.skrec»")).toBeTruthy();
    expect(screen.getByText("Запись формата версии 2, редактор читает версию 1")).toBeTruthy();
    expect(screen.getByText("Файл записан рекордером 1.4.0. Запишите проход рекордером этой платформы — "
      + "версии 0.3.0, он пишет формат версии 1")).toBeTruthy();
    expect(screen.getByText("Сценарий не изменился.")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Скачать рекордер для Windows/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Выбрать другой файл/ })).toBeTruthy();
  });

  it("не запись: без кнопки рекордера; «Закрыть» закрывает", async () => {
    const { result } = renderHook(() => useRecordingEntry());
    await act(() => result.current.open(file("a.scenario.zip")));
    render(<RecordingRefusalDialog entry={result.current} info={INFO} system="windows" />);
    expect(screen.getByText("Это архив сценария: загрузите его через „Файл › Загрузить…“")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Скачать рекордер/ })).toBeNull();
    const close = screen.getAllByRole("button", { name: "Закрыть" }).find((b) => b.textContent === "Закрыть")!;
    act(() => fireEvent.click(close));
    expect(result.current.refused).toBeNull();
  });
});

describe("стартовый экран и справка", () => {
  /** An entry that does nothing. */
  function entry() {
    return renderHook(() => useRecordingEntry()).result.current;
  }

  it("Windows: импорт, «Скачать рекордер для Windows», «Другие системы…», руководство, строка о файле", () => {
    const onRecorder = vi.fn();
    render(<RecordingStartCard entry={entry()} info={INFO} system="windows" onRecorder={onRecorder} />);
    expect(screen.getByText("Запись прохода")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Импортировать запись прохода…/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Скачать рекордер для Windows/ }).getAttribute("title"))
      .toBe("skillum-recorder-win-0.3.0.zip · ZIP, 4,6 МБ");
    fireEvent.click(screen.getByRole("button", { name: "Другие системы…" }));
    expect(onRecorder).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /Руководство пользователя/ })).toBeTruthy();
    expect(screen.getByText(/^Рекордер 0\.3\.0 для Windows · /)).toBeTruthy();
  });

  it("другая система: без кнопки скачивания, «Рекордер прохода…» и строка о другом компьютере", () => {
    render(<RecordingStartCard entry={entry()} info={INFO} system="other" onRecorder={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /Скачать рекордер/ })).toBeNull();
    expect(screen.getByRole("button", { name: /Рекордер прохода…/ })).toBeTruthy();
    expect(screen.getByText(OTHER_SYSTEM_CAPTION)).toBeTruthy();
  });

  it("окно рекордера: версии, файлы по порядку с «Скачать», руководство; сборка без рекордера и без PDF", () => {
    const { rerender } = render(<RecorderDialog open onClose={vi.fn()} info={INFO} system="windows" />);
    expect(screen.getByText(/Версия 0\.3\.0, формат записи — версия 1/)).toBeTruthy();
    const names = screen.getAllByText(/^(skillum-recorder|recorder)/).map((n) => n.textContent);
    expect(names).toEqual(["skillum-recorder-win-0.3.0.zip", "recorder.pyz", "skillum-recorder.desktop"]);
    expect(screen.getAllByRole("button", { name: /^Скачать$/ })).toHaveLength(3);
    expect(screen.getByText(/^Распакуйте в любую папку и запустите record\.cmd/)).toBeTruthy();
    rerender(<RecorderDialog open onClose={vi.fn()} info={null} system="windows" />);
    expect(screen.getByText(RECORDER_NOT_BUILT)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Скачать PDF/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
