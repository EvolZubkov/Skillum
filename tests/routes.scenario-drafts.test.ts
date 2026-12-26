/**
 * @module tests/routes.scenario-drafts
 * @description «Сценарий в ИС», этап Э1, задача 14: адреса черновика сценария вопроса (`server/routes/scenario-drafts`).
 * Каждый ответ: чтение черновика и опубликованной версии, сохранение с ревизией и 409, публикация с 422 и 409, возврат
 * опубликованной версии, автокопия, выгрузка и загрузка архива, протокол тестового прогона в Excel (этап Э5); 403 без
 * права на тему вопроса, 404 для не сценария.
 *
 * Обвязка — как у соседних тестов маршрутов вопросов: подменённое хранилище, supertest и сессия с `x-test-user`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";
import { exampleE1 } from "./helpers/sim-example";
import { withConsole } from "./helpers/sim-console";

vi.hoisted(() => {
  process.env.DATABASE_URL = "postgresql://fake/test";
});

const { storageMock, archiveMock } = vi.hoisted(() => ({
  storageMock: {
    getQuestion: vi.fn(),
    updateQuestion: vi.fn(),
    getTopic: vi.fn(),
    getUser: vi.fn(),
    getUserRoles: vi.fn(),
    getActiveTopicGrantsForGrantees: vi.fn(),
    getScenarioDraft: vi.fn(),
    saveScenarioDraft: vi.fn(),
    writeScenarioAutosave: vi.fn(),
    clearScenarioAutosave: vi.fn(),
    deleteScenarioDraft: vi.fn(),
  },
  archiveMock: { importScenarioArchive: vi.fn(), buildScenarioArchive: vi.fn() },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/services/media/usage-index", () => ({
  canonicalizeEntityMedia: async (x: unknown) => x,
  syncEntityUsages: async () => undefined,
}));
vi.mock("../server/services/sim/scenario-archive", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/services/sim/scenario-archive")>()),
  importScenarioArchive: archiveMock.importScenarioArchive,
  buildScenarioArchive: archiveMock.buildScenarioArchive,
}));

import router from "../server/routes/scenario-drafts";
import { ScenarioDraftConflictError } from "../server/storage/scenario-drafts-repository";

const user = (id: string) => ({
  id, email: `${id}@test.com`, name: id === "author1" ? "Автор" : "Другой", role: "author", status: "active",
  mustChangePassword: false, gdprConsent: true, passwordHash: "x", emailHash: "x", createdAt: new Date(), lastLoginAt: null, createdBy: null,
});

/** The example as a question stores it: images at media-library addresses. */
const scenario = exampleE1();
scenario.media.forEach((m, i) => { m.file = `/api/media/asset-${i + 1}`; });
const published = { ...scenario, meta: { ...scenario.meta, title: "Опубликован" } };
const question = { id: "q1", topicId: "t1", type: "simulation", prompt: "Задание", dataJson: { scenario: published }, correctJson: {} };
const T1 = new Date("2026-12-12T10:00:00Z");
const draftRow = (over: Record<string, unknown> = {}) => ({
  questionId: "q1", scenario, revision: 3, savedBy: "author2", savedAt: T1, autosave: null, autosaveBy: null, autosaveAt: null, ...over,
});

function makeApp() {
  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  app.use((req: any, _res: any, next: any) => {
    const uid = req.headers["x-test-user"];
    if (uid) req.session.userId = uid;
    next();
  });
  app.use("/api/questions", router);
  return app;
}

let app: express.Express;
const as = (method: "get" | "put" | "post" | "delete", url: string) => request(app)[method](url).set("x-test-user", "author1");

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getUser.mockImplementation(async (id: string) => user(id));
  storageMock.getUserRoles.mockResolvedValue(["author"]);
  storageMock.getActiveTopicGrantsForGrantees.mockResolvedValue([]);
  storageMock.getTopic.mockResolvedValue({ id: "t1", name: "Т", ownerId: "author1", visibility: "shared" });
  storageMock.getQuestion.mockResolvedValue(question);
  storageMock.getScenarioDraft.mockResolvedValue(undefined);
  storageMock.updateQuestion.mockImplementation(async (id: string, patch: object) => ({ ...question, id, ...patch }));
  app = makeApp();
});

describe("право и вопрос", () => {
  it("403 — тема чужая и гранта нет", async () => {
    storageMock.getTopic.mockResolvedValue({ id: "t1", name: "Т", ownerId: "someone", visibility: "shared" });
    const res = await as("get", "/api/questions/q1/scenario-draft");
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "content_forbidden", message: "Изменять или удалять этот элемент может его создатель или администратор" });
  });

  it("403 — нет роли правки вопросов", async () => {
    storageMock.getUserRoles.mockResolvedValue(["learner"]);
    expect((await as("put", "/api/questions/q1/scenario-draft").send({ scenario, revision: 0 })).status).toBe(403);
  });

  it("404 — нет вопроса или он не сценарий", async () => {
    storageMock.getQuestion.mockResolvedValueOnce(undefined);
    expect((await as("get", "/api/questions/q1/scenario-draft")).status).toBe(404);
    storageMock.getQuestion.mockResolvedValueOnce({ ...question, type: "single" });
    expect((await as("get", "/api/questions/q1/scenario-draft")).status).toBe(404);
  });
});

describe("GET черновика", () => {
  it("черновика нет — опубликованная версия, ревизия 0", async () => {
    const res = await as("get", "/api/questions/q1/scenario-draft");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      scenario: published, revision: 0, published: true, savedBy: null, savedAt: null, everPublished: true,
      publishedAt: null, task: question.prompt, publishedScenario: published, importMarks: [], autosave: null,
    });
  });

  it("время публикации — из вопроса", async () => {
    storageMock.getQuestion.mockResolvedValueOnce({ ...question, scenarioPublishedAt: T1 });
    expect((await as("get", "/api/questions/q1/scenario-draft")).body.publishedAt).toBe(T1.toISOString());
  });

  it("черновик и автокопия — с тем, кто и когда", async () => {
    storageMock.getScenarioDraft.mockResolvedValue(draftRow({ autosave: { x: 1 }, autosaveBy: "author1", autosaveAt: T1 }));
    const res = await as("get", "/api/questions/q1/scenario-draft");
    expect(res.body).toMatchObject({
      revision: 3, published: false, savedBy: { id: "author2", name: "Другой" }, savedAt: T1.toISOString(),
      autosave: { scenario: { x: 1 }, by: { id: "author1", name: "Автор" }, at: T1.toISOString(), importMarks: [] },
    });
    expect(res.body.scenario.meta.title).toBe(scenario.meta.title);
  });

  it("пометки заготовок импорта — при черновике и при автокопии", async () => {
    const mark = { kind: "zone", device: "d1", scene: "s1", zone: "z1", pin: "{}" };
    storageMock.getScenarioDraft.mockResolvedValue(draftRow({
      importMarks: [mark], autosave: { x: 1 }, autosaveAt: T1, autosaveMarks: [{ ...mark, zone: "z2" }],
    }));
    const res = await as("get", "/api/questions/q1/scenario-draft");
    expect(res.body.importMarks).toEqual([mark]);
    expect(res.body.autosave.importMarks).toEqual([{ ...mark, zone: "z2" }]);
  });

  it("пометки без сохранённого черновика не отдаются", async () => {
    storageMock.getScenarioDraft.mockResolvedValue(draftRow({ scenario: null, revision: 0, importMarks: [{ a: 1 }] }));
    expect((await as("get", "/api/questions/q1/scenario-draft")).body.importMarks).toEqual([]);
  });
});

describe("PUT черновика", () => {
  it("200 — новая ревизия и проверки; ошибки сохранению не мешают", async () => {
    storageMock.saveScenarioDraft.mockResolvedValue({ ok: true, draft: draftRow({ revision: 1, savedBy: "author1" }) });
    const broken = { ...scenario, goal: { checks: [] } };
    const res = await as("put", "/api/questions/q1/scenario-draft").send({ scenario: broken, revision: 0 });
    expect(res.status).toBe(200);
    expect(res.body.revision).toBe(1);
    expect(res.body.errors.length).toBeGreaterThan(0);
    expect(storageMock.saveScenarioDraft)
      .toHaveBeenCalledWith("q1", broken, 0, "author1", expect.any(Date), undefined);
  });

  it("пометки едут с сохранением; пустой список — пометок нет", async () => {
    storageMock.saveScenarioDraft.mockResolvedValue({ ok: true, draft: draftRow({ revision: 1 }) });
    const marks = [{ kind: "zone", zone: "z1" }];
    const put = (body: unknown) => as("put", "/api/questions/q1/scenario-draft").send(body as object);
    const last = () => storageMock.saveScenarioDraft.mock.calls.at(-1);
    await put({ scenario, revision: 0, marks });
    expect(last()).toEqual(["q1", scenario, 0, "author1", expect.any(Date), marks]);
    await put({ scenario, revision: 0, marks: [] });
    expect(last()).toEqual(["q1", scenario, 0, "author1", expect.any(Date), null]);
  });

  it("422 — пометки не список объектов или слишком велики", async () => {
    const put = (marks: unknown) =>
      as("put", "/api/questions/q1/scenario-draft").send({ scenario, revision: 0, marks });
    expect((await put({ a: 1 })).status).toBe(422);
    expect((await put([1])).status).toBe(422);
    expect((await put([[]])).status).toBe(422);
    expect((await put(Array.from({ length: 5001 }, () => ({})))).status).toBe(422);
    expect((await put([{ pin: "x".repeat(1_000_001) }])).status).toBe(422);
    expect(storageMock.saveScenarioDraft).not.toHaveBeenCalled();
  });

  it("409 — чужое сохранение: кто и когда", async () => {
    storageMock.saveScenarioDraft.mockResolvedValue({ ok: false, conflict: { revision: 4, savedBy: "author2", savedAt: T1 } });
    const res = await as("put", "/api/questions/q1/scenario-draft").send({ scenario, revision: 3 });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ revision: 4, savedBy: { id: "author2", name: "Другой" }, savedAt: T1.toISOString() });
  });

  it("422 — нет сценария или ревизии", async () => {
    expect((await as("put", "/api/questions/q1/scenario-draft").send({ revision: 0 })).status).toBe(422);
    expect((await as("put", "/api/questions/q1/scenario-draft").send({ scenario })).status).toBe(422);
    expect((await as("put", "/api/questions/q1/scenario-draft").send({ scenario, revision: -1 })).status).toBe(422);
    expect(storageMock.saveScenarioDraft).not.toHaveBeenCalled();
  });
});

describe("публикация", () => {
  it("200 — черновик своей ревизии становится содержимым вопроса, публикация несёт ревизию", async () => {
    storageMock.getScenarioDraft.mockResolvedValue(draftRow());
    const res = await as("post", "/api/questions/q1/scenario-draft/publish").send({ revision: 3 });
    expect(res.status).toBe(200);
    expect(storageMock.updateQuestion).toHaveBeenCalledWith("q1", { dataJson: { scenario } }, { draftRevision: 3 });
  });

  it("422 — в черновике ошибки проверки; вопрос не меняется", async () => {
    storageMock.getScenarioDraft.mockResolvedValue(draftRow({ scenario: { ...scenario, goal: { checks: [] } } }));
    const res = await as("post", "/api/questions/q1/scenario-draft/publish").send({ revision: 3 });
    expect(res.status).toBe(422);
    expect(res.body.errors.length).toBeGreaterThan(0);
    expect(storageMock.updateQuestion).not.toHaveBeenCalled();
  });

  it("422 — сохранённого черновика нет, только автокопия", async () => {
    storageMock.getScenarioDraft.mockResolvedValue(draftRow({ scenario: null, revision: 0 }));
    expect((await as("post", "/api/questions/q1/scenario-draft/publish").send({ revision: 0 })).status).toBe(422);
  });

  it("409 — ревизия не та, или кто-то сохранил в момент публикации", async () => {
    storageMock.getScenarioDraft.mockResolvedValue(draftRow({ revision: 4 }));
    const stale = await as("post", "/api/questions/q1/scenario-draft/publish").send({ revision: 3 });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ revision: 4, savedBy: { id: "author2" } });

    storageMock.getScenarioDraft.mockResolvedValue(draftRow());
    storageMock.updateQuestion.mockRejectedValueOnce(new ScenarioDraftConflictError({ revision: 5, savedBy: "author2", savedAt: T1 }));
    const raced = await as("post", "/api/questions/q1/scenario-draft/publish").send({ revision: 3 });
    expect(raced.status).toBe(409);
    expect(raced.body.revision).toBe(5);
  });
});

describe("возврат и автокопия", () => {
  it("DELETE — черновик удалён, 204", async () => {
    const res = await as("delete", "/api/questions/q1/scenario-draft");
    expect(res.status).toBe(204);
    expect(storageMock.deleteScenarioDraft).toHaveBeenCalledWith("q1");
  });

  it("PUT автокопии — 200 со временем; без сценария — 422", async () => {
    storageMock.writeScenarioAutosave.mockResolvedValue(draftRow({ autosave: scenario, autosaveAt: T1 }));
    const res = await as("put", "/api/questions/q1/scenario-draft/autosave").send({ scenario });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ at: T1.toISOString() });
    expect(storageMock.writeScenarioAutosave.mock.calls.at(-1))
      .toEqual(["q1", scenario, "author1", expect.any(Date), undefined]);
    expect((await as("put", "/api/questions/q1/scenario-draft/autosave").send({})).status).toBe(422);
  });

  it("PUT автокопии несёт пометки", async () => {
    storageMock.writeScenarioAutosave.mockResolvedValue(draftRow({ autosave: scenario, autosaveAt: T1 }));
    const marks = [{ kind: "pause", scene: "s1" }];
    const put = (body: object) => as("put", "/api/questions/q1/scenario-draft/autosave").send(body);
    await put({ scenario, marks });
    expect(storageMock.writeScenarioAutosave.mock.calls.at(-1))
      .toEqual(["q1", scenario, "author1", expect.any(Date), marks]);
    expect((await put({ scenario, marks: 5 })).status).toBe(422);
  });

  it("DELETE автокопии — 204", async () => {
    expect((await as("delete", "/api/questions/q1/scenario-draft/autosave")).status).toBe(204);
    expect(storageMock.clearScenarioAutosave).toHaveBeenCalledWith("q1");
  });
});

describe("архив", () => {
  it("GET — архив из черновика под названием сценария", async () => {
    storageMock.getScenarioDraft.mockResolvedValue(draftRow());
    archiveMock.buildScenarioArchive.mockResolvedValue(Buffer.from("zip"));
    const res = await as("get", "/api/questions/q1/scenario-draft/archive");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/zip");
    expect(archiveMock.buildScenarioArchive.mock.calls[0][0].meta.title).toBe(scenario.meta.title);
  });

  it("GET — сценарий старого формата: 422 с причиной", async () => {
    storageMock.getQuestion.mockResolvedValue({ ...question, dataJson: { scenario: { format: "skillum.sim-scenario", version: 2 } } });
    const res = await as("get", "/api/questions/q1/scenario-draft/archive");
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Сценарий старого формата, загрузите его заново");
  });

  it("POST — принятый архив возвращается окну, черновик не пишется (Э2-10)", async () => {
    archiveMock.importScenarioArchive.mockResolvedValue({ ok: true, errors: [], warnings: [], summary: null, mediaBytes: 1, dataJson: { scenario }, mediaCreated: 1, mediaReused: 0 });
    const res = await as("post", "/api/questions/q1/scenario-draft/archive").attach("file", Buffer.from("zip"), "a.scenario.zip");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, scenario });
    expect(res.body.dataJson).toBeUndefined();
    expect(storageMock.saveScenarioDraft).not.toHaveBeenCalled();
  });

  it("POST — архив с ошибками: 200 с перечнем, без сценария", async () => {
    archiveMock.importScenarioArchive.mockResolvedValue({ ok: false, errors: ["Сценарий старого формата, загрузите его заново"], warnings: [], summary: null, mediaBytes: 0, mediaCreated: 0, mediaReused: 0 });
    const res = await as("post", "/api/questions/q1/scenario-draft/archive").attach("file", Buffer.from("zip"), "a.zip");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(false);
    expect(res.body.scenario).toBeUndefined();
    expect(storageMock.saveScenarioDraft).not.toHaveBeenCalled();
  });

  it("POST build — архив из присланного документа окна (Э2-11); без сценария — 422", async () => {
    archiveMock.buildScenarioArchive.mockResolvedValue(Buffer.from("zip"));
    const edited = { ...scenario, meta: { ...scenario.meta, title: "Правка окна" } };
    const res = await as("post", "/api/questions/q1/scenario-draft/archive/build").send({ scenario: edited });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("application/zip");
    expect(res.headers["content-disposition"]).toContain(encodeURIComponent("Правка окна"));
    expect(archiveMock.buildScenarioArchive.mock.calls[0][0].meta.title).toBe("Правка окна");
    expect(storageMock.getScenarioDraft).not.toHaveBeenCalled();
    expect((await as("post", "/api/questions/q1/scenario-draft/archive/build").send({})).status).toBe(422);
  });

  it("POST build — документ старого формата: 422 с причиной", async () => {
    const res = await as("post", "/api/questions/q1/scenario-draft/archive/build").send({ scenario: { format: "skillum.sim-scenario", version: 2 } });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Сценарий старого формата, загрузите его заново");
  });
});

describe("протокол тестового прогона в Excel (PLAN_sim_e5_run.md, задача 5)", () => {
  const ExcelJS = () => import("exceljs").then((m) => m.default);
  const events = [
    { t: 0, type: "enter", scene: "home" },
    { t: 3000, type: "action", scene: "home", id: "home-inbox", step: "idle" },
    { t: 4000, type: "miss", scene: "list", x: 1, y: 1 },
  ];
  const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
    const chunks: Buffer[] = [];
    res.on("data", (c: Buffer) => chunks.push(c));
    res.on("end", () => cb(null, Buffer.concat(chunks)));
  };

  it("файл с теми же строками, что в окне; ничего не сохраняется", async () => {
    const res = await as("post", "/api/questions/q1/scenario-draft/run-protocol")
      .send({ scenario, device: scenario.variants[0].id, events })
      .buffer(true)
      .parse(binary);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml");
    expect(res.headers["content-disposition"]).toContain(encodeURIComponent("Протокол прогона"));
    const book = new (await ExcelJS()).Workbook();
    await book.xlsx.load(res.body as Buffer);
    const sheet = book.getWorksheet("Протокол")!;
    const values = [2, 3, 4].map((n) => (sheet.getRow(n).values as unknown[]).slice(1));
    expect(values).toEqual([
      ["0:00", "Вход: Рабочий стол", "", "", ""],
      ["0:03", "«Входящие»", "", "мышь", "1"],
      ["0:04", "Мимо зон", "промах", "мышь", "1"],
    ]);
    expect(storageMock.saveScenarioDraft).not.toHaveBeenCalled();
    expect(storageMock.updateQuestion).not.toHaveBeenCalled();
  });

  it("консоль: строки команды и записанные атрибуты — те же, что в окне (К2, задача 13.2)", async () => {
    const con = withConsole();
    const cevents = [
      { t: 1000, type: "command", scene: "home", console: "router", mode: "user", line: "enable" },
      { t: 2000, type: "answer", scene: "home", console: "router", branch: 0, next: "priv" },
      { t: 3000, type: "command", scene: "home", console: "router", mode: "priv", line: "configure terminal", next: "config" },
      { t: 4000, type: "command", scene: "home", console: "router", mode: "config", line: "interface eth0", next: "iface" },
    ];
    const res = await as("post", "/api/questions/q1/scenario-draft/run-protocol")
      .send({ scenario: con, device: con.variants[0].id, events: cevents })
      .buffer(true)
      .parse(binary);
    expect(res.status).toBe(200);
    const book = new (await ExcelJS()).Workbook();
    await book.xlsx.load(res.body as Buffer);
    const sheet = book.getWorksheet("Протокол")!;
    const values = [2, 3, 4, 5, 6].map((n) => (sheet.getRow(n).values as unknown[]).slice(1));
    expect(values).toEqual([
      ["0:01", "Команда: enable", "Пользователь", "клавиатура", "1"],
      ["0:02", "Ответ на запрос: скрыт → Привилегированный", "верный", "клавиатура", "1"],
      ["0:03", "Команда: configure terminal", "Привилегированный → Настройка", "клавиатура", "1"],
      ["0:04", "Команда: interface eth0", "Настройка → Интерфейс", "клавиатура", "1"],
      ["0:04", "Атрибут «Текущий интерфейс»: eth0", "записано", "", ""],
    ]);
  });

  it("с итогом — лист «Итог» с проверками и долей по весам", async () => {
    const result = {
      outcome: "partial", fields: { num: "ВХ-1183" }, operations: [],
      goal: { scene: "done", share: 0.5, end: "final", checks: [
        { title: "Номер", field: "num", passed: true, critical: false, weight: 1 },
        { title: "Регистрация", field: "op:register", passed: false, critical: false, weight: 1 },
      ] },
    };
    const res = await as("post", "/api/questions/q1/scenario-draft/run-protocol")
      .send({ scenario, device: scenario.variants[0].id, events, result })
      .buffer(true)
      .parse(binary);
    expect(res.status).toBe(200);
    const book = new (await ExcelJS()).Workbook();
    await book.xlsx.load(res.body as Buffer);
    const rows = book.getWorksheet("Итог")!.getSheetValues().filter(Boolean).map((r) => (r as unknown[]).slice(1).filter((x) => x !== undefined));
    expect(rows).toContainEqual(["Исход", "Цель достигнута частично"]);
    expect(rows).toContainEqual(["Номер", "ВХ-1183", "да"]);
    expect(rows).toContainEqual(["Регистрация", "не отмечена", "нет"]);
    expect(rows).toContainEqual(["Доля по весам", "0,5"]);
  });

  it("422 — не сценарий или не протокол; 403 — чужая тема", async () => {
    expect((await as("post", "/api/questions/q1/scenario-draft/run-protocol").send({ scenario: { format: "x" }, events })).status).toBe(422);
    expect((await as("post", "/api/questions/q1/scenario-draft/run-protocol").send({ scenario, events: "нет" })).status).toBe(422);
    storageMock.getTopic.mockResolvedValue({ id: "t1", name: "Т", ownerId: "someone", visibility: "shared" });
    expect((await as("post", "/api/questions/q1/scenario-draft/run-protocol").send({ scenario, events })).status).toBe(403);
  });
});
