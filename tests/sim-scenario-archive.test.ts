/**
 * @module tests/sim-scenario-archive
 * @description The exchange archive of a «Сценарий в ИС» question
 * (`server/services/sim/scenario-archive`): an archive is read, checked and imported with its
 * images and fonts registered once and their paths rewritten to library addresses; a broken one
 * or one of an older format is refused without registering anything; a stored scenario is packed
 * back into an archive — gallery folders as archive folders, images under their titles, fonts in
 * `fonts/` — that imports again without losses. Also the image and font header readers and the
 * delivery guard that keeps scenarios away from learners until the hosts can play them.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Readable } from "node:stream";
import JSZip from "jszip";
import { isDeliverable } from "@shared/questions/question-type";
import type { Scenario } from "@shared/sim/contract";
import { OLD_FORMAT_REASON } from "@shared/sim/upgrade";
import { exampleE1 } from "./helpers/sim-example";

const stored = new Map<string, { bytes: Buffer; mimeType: string }>();

vi.mock("../server/storage", () => ({
  storage: {
    getMediaAsset: async (id: string) =>
      stored.has(id) ? { id, storageKey: `key-${id}`, mimeType: stored.get(id)!.mimeType } : undefined,
  },
}));
vi.mock("../server/services/media/media-store", () => ({
  mediaStore: {
    openRead: async (key: string) => Readable.from([stored.get(key.replace(/^key-/, ""))!.bytes]),
  },
}));
vi.mock("../server/services/test-transfer/import", () => ({ registryMediaRegistrar: async () => ({ address: "", reused: false }) }));

const { importScenarioArchive, inspectScenarioArchive, buildScenarioArchive, storedScenarioErrors, ScenarioArchiveError } =
  await import("../server/services/sim/scenario-archive");
const { readImageInfo } = await import("../server/services/sim/image-info");
const { readFontInfo } = await import("../server/services/sim/font-info");
const { snapshotDataSource } = await import("../server/services/test-snapshot");

const ROOT = resolve(process.cwd(), "docs/specs/sim-scenario/example");

/** A WOFF2 file as far as the signature goes. */
const WOFF2 = Buffer.concat([Buffer.from("wOF2", "latin1"), Buffer.alloc(60, 1)]);

/**
 * The reference archive: the Э1 cut of the example with its images; `withFolderAndFont` moves
 * the confirmation dialog into the gallery folder «Диалоги» and embeds a font the look uses.
 */
async function referenceZip(prefix = "", mutate?: (s: Scenario) => void, withFolderAndFont = false): Promise<Buffer> {
  const zip = new JSZip();
  const scenario = exampleE1();
  if (withFolderAndFont) {
    scenario.mediaFolders = [{ id: "dlg", title: "Диалоги" }];
    const confirm = scenario.media.find((m) => m.id === "confirm-dialog")!;
    confirm.folder = "dlg";
    confirm.file = "media/Диалоги/confirm-dialog.png";
    scenario.fonts = [{ id: "pt", family: "PT Sans", weight: 400, style: "normal", file: "fonts/PTSans-Regular.woff2" }];
    scenario.look = { ...scenario.look, text: { ...scenario.look!.text, font: "PT Sans" } };
    zip.file(`${prefix}fonts/PTSans-Regular.woff2`, WOFF2);
  }
  mutate?.(scenario);
  zip.file(`${prefix}scenario.json`, JSON.stringify(scenario));
  for (const m of scenario.media) {
    zip.file(`${prefix}${m.file}`, readFileSync(resolve(ROOT, "media", `${m.id}.png`)));
  }
  return zip.generateAsync({ type: "nodebuffer" });
}

/** A registrar that stores bytes under a counter id and recognises repeated bytes. */
function fakeRegistrar() {
  const byChecksum = new Map<string, string>();
  const calls: string[] = [];
  const register = async (entry: { checksum: string; mimeType: string | null }, bytes: Buffer) => {
    calls.push(entry.checksum);
    const known = byChecksum.get(entry.checksum);
    if (known) return { address: `/api/media/${known}`, reused: true };
    const id = `asset-${byChecksum.size + 1}`;
    byChecksum.set(entry.checksum, id);
    stored.set(id, { bytes, mimeType: entry.mimeType ?? "application/octet-stream" });
    return { address: `/api/media/${id}`, reused: false };
  };
  return { register, calls };
}

beforeEach(() => stored.clear());

describe("приём архива", () => {
  it("эталонный архив принимается: изображения в медиатеке, пути заменены адресами, имя файла забыто", async () => {
    const { register, calls } = fakeRegistrar();
    const result = await importScenarioArchive(await referenceZip(), "owner", register as never);
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.summary).toMatchObject({ title: "Регистрация входящего письма", stage: { w: 1920, h: 1200 }, images: 13 });
    expect(result.mediaCreated).toBe(13);
    expect(calls).toHaveLength(13);
    const media = result.dataJson!.scenario.media;
    expect(media.every((m) => /^\/api\/media\/asset-\d+$/.test(m.file))).toBe(true);
    expect(storedScenarioErrors(result.dataJson)).toEqual([]);
    // The archive is checked twice (on import and stored), each time walking every route with focus in
    // the search (stage Э6): several seconds under a loaded machine.
  }, 20_000);

  it("папки галереи и шрифты: файлы читаются из вложенной папки и из fonts/, шрифт уходит в медиатеку", async () => {
    const { register } = fakeRegistrar();
    const result = await importScenarioArchive(await referenceZip("", undefined, true), "owner", register as never);
    expect(result.errors).toEqual([]);
    const scenario = result.dataJson!.scenario;
    expect(scenario.media.find((m) => m.id === "confirm-dialog")!.file).toMatch(/^\/api\/media\/asset-/);
    expect(scenario.fonts![0].file).toMatch(/^\/api\/media\/asset-/);
    expect(result.mediaCreated).toBe(14);
    const fontAsset = stored.get(scenario.fonts![0].file.replace("/api/media/", ""))!;
    expect(fontAsset.mimeType).toBe("font/woff2");
  });

  it("шрифт не того типа и файла шрифта нет — ошибки, в медиатеку не уходит ничего", async () => {
    const { register, calls } = fakeRegistrar();
    const zip = await JSZip.loadAsync(await referenceZip("", undefined, true));
    zip.file("fonts/PTSans-Regular.woff2", "not a font");
    const wrong = await importScenarioArchive(await zip.generateAsync({ type: "nodebuffer" }), "owner", register as never);
    expect(wrong.errors.some((e) => /не WOFF2, WOFF, TTF или OTF/.test(e))).toBe(true);
    zip.remove("fonts/PTSans-Regular.woff2");
    const missing = await importScenarioArchive(await zip.generateAsync({ type: "nodebuffer" }), "owner", register as never);
    expect(missing.errors.some((e) => /fonts\/PTSans-Regular\.woff2 нет в архиве/.test(e))).toBe(true);
    expect(calls).toEqual([]);
  });

  it("архив старого формата отклоняется с причиной и ничего не регистрирует", async () => {
    const { register, calls } = fakeRegistrar();
    const zip = new JSZip().file("scenario.json", JSON.stringify({ format: "skillum.sim-scenario", version: 2, variants: [] }));
    const result = await importScenarioArchive(await zip.generateAsync({ type: "nodebuffer" }), "owner", register as never);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([OLD_FORMAT_REASON]);
    expect(calls).toEqual([]);
  });

  it("архив папкой — scenario.json на уровень глубже — тоже принимается", async () => {
    const { register } = fakeRegistrar();
    const result = await importScenarioArchive(await referenceZip("registration/", undefined, true), "owner", register as never);
    expect(result.errors).toEqual([]);
  });

  it("сценарий с ошибками отклоняется, и в медиатеку не уходит ничего", async () => {
    const { register, calls } = fakeRegistrar();
    const broken = await referenceZip("", (s) => { s.variants[0].scenes[0].elements = [{ id: "x", media: "ghost", x: 0, y: 0 }]; });
    const result = await importScenarioArchive(broken, "owner", register as never);
    expect(result.ok).toBe(false);
    expect(result.dataJson).toBeUndefined();
    expect(result.errors.some((e) => /ghost/.test(e))).toBe(true);
    expect(calls).toEqual([]);
  });

  it("не ZIP и ZIP без scenario.json — ошибка самого файла", async () => {
    await expect(inspectScenarioArchive(Buffer.from("not a zip"))).rejects.toBeInstanceOf(ScenarioArchiveError);
    const empty = await new JSZip().file("readme.txt", "x").generateAsync({ type: "nodebuffer" });
    await expect(inspectScenarioArchive(empty)).rejects.toThrow("В архиве нет scenario.json");
  });
});

describe("архив из сохранённого сценария", () => {
  it("туда и обратно без потерь: папки галереи — папки архива, изображение под своим именем, шрифт в fonts/", async () => {
    const source = await referenceZip("", undefined, true);
    const first = await importScenarioArchive(source, "owner", fakeRegistrar().register as never);
    const packed = await buildScenarioArchive(first.dataJson!.scenario);
    const zip = await JSZip.loadAsync(packed);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir).sort();
    expect(names).toContain("media/Диалоги/confirm-dialog.png");
    expect(names).toContain("media/home.png");
    expect(names).toContain("fonts/PT Sans-400.woff2");
    // The rebuilt scenario.json is the source one, file for file.
    const original = JSON.parse(await (await JSZip.loadAsync(source)).file("scenario.json")!.async("string"));
    const rebuilt = JSON.parse(await zip.file("scenario.json")!.async("string"));
    const files = (s: Scenario) => ({ ...s, media: s.media.map(({ file: _f, ...rest }) => rest), fonts: s.fonts!.map(({ file: _f, ...rest }) => rest) });
    expect(files(rebuilt)).toEqual(files(original));
    expect(rebuilt.media.map((m: { file: string }) => m.file)).toEqual(original.media.map((m: { file: string }) => m.file));
    // And it imports again into the same content.
    const again = await importScenarioArchive(packed, "owner", fakeRegistrar().register as never);
    expect(again.errors).toEqual([]);
    expect(files(again.dataJson!.scenario)).toEqual(files(first.dataJson!.scenario));
  });

  it("повтор имени в одной папке получает номер _001", async () => {
    const first = await importScenarioArchive(await referenceZip(), "owner", fakeRegistrar().register as never);
    const scenario = structuredClone(first.dataJson!.scenario);
    scenario.media.find((m) => m.id === "outgoing")!.title = "home";
    const zip = await JSZip.loadAsync(await buildScenarioArchive(scenario));
    const rebuilt = JSON.parse(await zip.file("scenario.json")!.async("string")) as Scenario;
    expect(rebuilt.media.find((m) => m.id === "home")!.file).toBe("media/home.png");
    expect(rebuilt.media.find((m) => m.id === "outgoing")!.file).toBe("media/home_001.png");
  });
});

describe("заголовок изображения", () => {
  it("PNG эталона читается с размером", () => {
    expect(readImageInfo(readFileSync(resolve(ROOT, "media/home.png")))).toEqual({ format: "png", mimeType: "image/png", width: 1920, height: 1200 });
  });

  it("не изображение — не принимается, даже с расширением .png", () => {
    expect(readImageInfo(Buffer.from("<svg/>")).format).toBeNull();
  });
});

describe("заголовок шрифта", () => {
  it("формат по подписи, а не по расширению", () => {
    expect(readFontInfo(WOFF2)).toEqual({ format: "woff2", mimeType: "font/woff2", extension: ".woff2" });
    expect(readFontInfo(Buffer.from("wOFF0000", "latin1")).format).toBe("woff");
    expect(readFontInfo(Buffer.from("OTTO0000", "latin1")).format).toBe("otf");
    expect(readFontInfo(Buffer.from([0, 1, 0, 0, 0, 0])).format).toBe("ttf");
    expect(readFontInfo(Buffer.from("<svg/>")).format).toBeNull();
  });
});

describe("выдача сценариев (техдолг №5)", () => {
  it("источник отдаёт ВСЕ вопросы темы: обычный раздел выдаёт сценарии наравне с прочими", async () => {
    const q = (id: string, type: string) => ({ id, type, topicId: "t" });
    const src = snapshotDataSource({ questionsByTopic: { t: [q("a", "single"), q("b", "simulation"), q("c", "long")] } } as never);
    expect((await src.getQuestionsByTopic("t")).map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("адаптивный обход сценарий не выдаёт — его хост не играет", () => {
    expect(isDeliverable("simulation")).toBe(true);
    expect(isDeliverable("simulation", "standard")).toBe(true);
    expect(isDeliverable("simulation", "adaptive")).toBe(false);
    expect(isDeliverable("single", "adaptive")).toBe(true);
  });
});
