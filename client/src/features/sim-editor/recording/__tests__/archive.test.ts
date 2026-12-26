/**
 * @module features/sim-editor/recording/__tests__/archive.test
 * @description Task Р2 of the recording import: the name check before reading (decision 17), the content refusals of
 * cards 19.56 and 19.57 and the frames read on demand — a frame without a file or not a PNG is reported, not refused.
 * The archives are built with jszip right in the test.
 */
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { fileRefusal, isPng, openRecording, refusalText, type RecordingRefusal } from "../archive";
import { sampleRecording } from "./sample";

/** A minimal PNG: the signature and an IHDR chunk header are enough for {@link isPng}. */
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);

/**
 * A valid description whose frames are the given files (ids 1, 2, …), without events; or with `frames` replaced as is
 * when it is not a list of file names.
 */
function description(frames: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> {
  const base = sampleRecording();
  const list = Array.isArray(frames)
    ? frames.map((f, i) => ({ ...base.frames[0], id: i + 1, file: (f as { file: string }).file }))
    : frames;
  return { ...base, events: [], frames: list, ...extra };
}

/** Build a ZIP from a map of paths to contents and return its bytes. */
async function zipOf(files: Record<string, string | Uint8Array>): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  return zip.generateAsync({ type: "uint8array" });
}

/** Open and expect a refusal. */
async function refusalOf(bytes: Uint8Array): Promise<RecordingRefusal> {
  const r = await openRecording(bytes);
  if (r.ok) throw new Error("expected a refusal");
  return r.refusal;
}

describe("fileRefusal", () => {
  it("пропускает .skrec в любом регистре", () => {
    expect(fileRefusal("регистрация-входящего.skrec")).toBeNull();
    expect(fileRefusal("ПРОХОД.SKREC")).toBeNull();
  });

  it("называет запись рекордера 0.2.0, архив сценария и прочие файлы", () => {
    expect(fileRefusal("проход.recording.zip")).toEqual({ kind: "old-recorder" });
    expect(fileRefusal("Регистрация.scenario.zip")).toEqual({ kind: "scenario-archive" });
    expect(fileRefusal("Регистрация, скриншоты.zip")).toEqual({ kind: "unknown-file" });
    expect(fileRefusal("кадр.png")).toEqual({ kind: "unknown-file" });
  });
});

describe("openRecording", () => {
  it("открывает запись и читает кадры по запросу", async () => {
    const bytes = await zipOf({
      "recording.json": JSON.stringify(description([{ id: 1, file: "frames/0001.png" }])),
      "frames/0001.png": PNG,
    });
    const r = await openRecording(bytes);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.archive.description.recorder).toBe("0.3.0");
    expect(r.archive.missing).toEqual([]);
    const f = await r.archive.frame("frames/0001.png");
    expect(f.ok && Array.from(f.bytes)).toEqual(Array.from(PNG));
  });

  it("принимает Blob и ArrayBuffer", async () => {
    const bytes = await zipOf({
      "recording.json": JSON.stringify(description([{ id: 1, file: "frames/0001.png" }])),
      "frames/0001.png": PNG,
    });
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    expect((await openRecording(buf)).ok).toBe(true);
    expect((await openRecording(new Blob([bytes]))).ok).toBe(true);
  });

  it("от расширения не зависит: читает содержимое", async () => {
    const bytes = await zipOf({ "recording.json": JSON.stringify(description([{ id: 1, file: "frames/0001.png" }])) });
    expect((await openRecording(new File([bytes], "проход.recording.zip"))).ok).toBe(true);
  });

  it("кадр без файла и кадр не PNG — не отказ, а сведения о кадре", async () => {
    const bytes = await zipOf({
      "recording.json": JSON.stringify(
        description([
          { id: 1, file: "frames/0001.png" },
          { id: 2, file: "frames/0002.png" },
          { id: 3, file: "frames/0003.png" },
        ]),
      ),
      "frames/0001.png": PNG,
      "frames/0003.png": "не картинка",
    });
    const r = await openRecording(bytes);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.archive.missing).toEqual(["frames/0002.png"]);
    expect(await r.archive.frame("frames/0002.png")).toEqual({ ok: false, problem: "missing" });
    expect(await r.archive.frame("frames/0003.png")).toEqual({ ok: false, problem: "not-png" });
    expect(await r.archive.frame("frames")).toEqual({ ok: false, problem: "missing" });
  });

  it("не ZIP — «не читается как архив»", async () => {
    expect(await refusalOf(new TextEncoder().encode("просто текст"))).toEqual({ kind: "not-zip" });
  });

  it("нет описания, не JSON, не объект, чужой формат — «нет описания записи»", async () => {
    expect(await refusalOf(await zipOf({ "frames/0001.png": PNG }))).toEqual({ kind: "no-description" });
    expect(await refusalOf(await zipOf({ "recording.json": "{не json" }))).toEqual({ kind: "no-description" });
    expect(await refusalOf(await zipOf({ "recording.json": "[1, 2]" }))).toEqual({ kind: "no-description" });
    expect(await refusalOf(await zipOf({ "recording.json": "null" }))).toEqual({ kind: "no-description" });
    const foreign = JSON.stringify({ ...description([{ id: 1, file: "a.png" }]), format: "skillum.sim-scenario" });
    expect(await refusalOf(await zipOf({ "recording.json": foreign }))).toEqual({ kind: "no-description" });
  });

  it("другая версия формата — номер версии и рекордер из файла", async () => {
    const v2 = JSON.stringify(description([{ id: 1, file: "a.png" }], { version: 2, recorder: "1.4.0" }));
    expect(await refusalOf(await zipOf({ "recording.json": v2 }))).toEqual({
      kind: "other-version",
      version: 2,
      recorder: "1.4.0",
    });
    const odd = JSON.stringify(description([], { version: "1", recorder: 5 }));
    expect(await refusalOf(await zipOf({ "recording.json": odd }))).toEqual({
      kind: "other-version",
      version: "1",
      recorder: null,
    });
  });

  it("пустой список кадров — «В записи нет кадров»; не список — ошибка схемы", async () => {
    expect(await refusalOf(await zipOf({ "recording.json": JSON.stringify(description([])) }))).toEqual({
      kind: "no-frames",
    });
    expect(await refusalOf(await zipOf({ "recording.json": JSON.stringify(description("кадры")) }))).toEqual({
      kind: "invalid",
      problem: "frames: ожидается список",
    });
  });

  it("описание не по схеме — отказ с первым местом и причиной", async () => {
    const d = sampleRecording() as unknown as { frames: { size: { w: unknown } }[] };
    d.frames[1].size.w = 0;
    expect(await refusalOf(await zipOf({ "recording.json": JSON.stringify(d) }))).toEqual({
      kind: "invalid",
      problem: "frames › [2] › size › w: 0 меньше 1",
    });
  });
});

describe("isPng", () => {
  it("узнаёт подпись PNG", () => {
    expect(isPng(PNG)).toBe(true);
    expect(isPng(PNG.subarray(0, 7))).toBe(false);
    expect(isPng(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))).toBe(false);
  });
});

describe("refusalText", () => {
  it("тексты карточек 19.56 и 19.57", () => {
    expect(refusalText({ kind: "unknown-file" }, "0.3.0")).toEqual({
      title: "Неизвестный формат файла",
      detail:
        "Импорт принимает только записи прохода — файлы .skrec, которые рекордер сохраняет по „Стоп“. " +
        "Скриншоты из архива загрузите в галерею",
    });
    expect(refusalText({ kind: "other-version", version: 2, recorder: "1.4.0" }, "0.3.0")).toEqual({
      title: "Запись формата версии 2, редактор читает версию 1",
      detail:
        "Файл записан рекордером 1.4.0. Запишите проход рекордером этой платформы — версии 0.3.0, " +
        "он пишет формат версии 1",
    });
    expect(refusalText({ kind: "other-version", version: "x", recorder: null }, "0.3.0").title).toBe(
      "Запись неизвестной версии формата, редактор читает версию 1",
    );
    expect(refusalText({ kind: "no-frames" }, "0.3.0").title).toBe("В записи нет кадров: запишите проход заново");
    expect(refusalText({ kind: "not-zip" }, "0.3.0").title).toBe("Файл записи повреждён: не читается как архив");
    expect(refusalText({ kind: "no-description" }, "0.3.0").title).toBe("Файл записи повреждён: нет описания записи");
    expect(refusalText({ kind: "scenario-archive" }, "0.3.0").title).toBe(
      "Это архив сценария: загрузите его через „Файл › Загрузить…“",
    );
    expect(refusalText({ kind: "invalid", problem: "frames › [2] › size › w: 0 меньше 1" }, "0.3.0").title).toBe(
      "Запись повреждена: recording.json не прошёл проверку — frames › [2] › size › w: 0 меньше 1",
    );
    expect(refusalText({ kind: "old-recorder" }, "1.0.0")).toEqual({
      title: "Запись рекордера 0.2.0: импорт принимает записи рекордера 1.0.0 и новее — файлы .skrec",
      detail: "Скачайте рекордер в справке и запишите проход заново",
    });
  });
});
