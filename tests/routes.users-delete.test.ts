/**
 * @module tests/routes.users-delete
 * @description Deleting a user through the API (design docs/specs/2026-12-23-user-deletion-design.md,
 * sections 6-8): the preview, the guards (who may, whom not), the successor rule, the typed
 * confirmation, the audit record and the end of the deleted user's sessions.
 *
 * Harness mirrors tests/routes.users-external.test.ts: hoisted storage mock, supertest over an
 * express app with a session shim. Effective roles are mocked per user id, so the configuration
 * superadmin does not depend on the test machine's environment.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";

const { storageMock, rolesById, configSuperadmins, auditMock } = vi.hoisted(() => ({
  storageMock: {
    getUser: vi.fn(),
    getUsers: vi.fn(),
    getUserRoles: vi.fn(),
    getUserGroups: vi.fn(),
    getUserDeletionCounts: vi.fn(),
    deleteUserAnonymized: vi.fn(),
    updateUser: vi.fn(),
  },
  rolesById: {} as Record<string, string[]>,
  configSuperadmins: new Set<string>(),
  auditMock: { userDelete: vi.fn() },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/email", () => ({ sendInviteEmail: vi.fn(), sendPasswordResetEmail: vi.fn() }));
vi.mock("../server/services/access", async (importOriginal) => {
  const original = await importOriginal<typeof import("../server/services/access")>();
  return {
    ...original,
    isSuperadmin: (user: { id?: string }) => configSuperadmins.has(String(user.id)),
    getEffectiveRoles: async (user: { id: string }) => rolesById[user.id] ?? [],
  };
});
vi.mock("../server/logger", async (importOriginal) => {
  const original = await importOriginal<typeof import("../server/logger")>();
  return { ...original, audit: { ...original.audit, ...auditMock } };
});

import usersRouter from "../server/routes/users";

const base = {
  status: "active", mustChangePassword: false, gdprConsent: true, passwordHash: "x", emailHash: "x",
  isExternal: false, createdAt: new Date(), lastLoginAt: null, expiresAt: null, gdprConsentAt: null,
  createdBy: null, organization: null, unit: null, position: null,
};
const su = { ...base, id: "su", email: "su@x.ru", name: "Смирнов Алексей" };
const admin = { ...base, id: "admin", email: "admin@x.ru", name: "Админ" };
const target = { ...base, id: "t1", email: "user@example.com", name: "Петров Иван" };
const noEmail = { ...base, id: "t2", email: null, name: "Участник 7F3A" };
const author2 = { ...base, id: "a2", email: "a2@x.ru", name: "Автор Два" };
const blocked = { ...base, id: "off", email: "off@x.ru", name: "Отключён", status: "inactive" };
const external = { ...base, id: "ext", email: "ext@x.ru", name: "Внешний", isExternal: true };
const learner = { ...base, id: "lrn", email: "l@x.ru", name: "Слушатель" };
const gone = { ...base, id: "gone", email: null, name: "Удалённый пользователь", status: "deleted" };
const ALL = [su, admin, target, noEmail, author2, blocked, external, learner, gone];

const zero = {
  ownership: { tests: 0, topics: 0, testFolders: 0, media: 0 },
  access: { roles: 1, contentGrants: 0, topicGrants: 0, links: 0, resetTokens: 0, savedFilters: 0 },
  history: { attempts: 3, scormAttempts: 0, groups: 1, assignments: 0, records: 0 },
};
const owning = { ...zero, ownership: { tests: 2, topics: 1, testFolders: 0, media: 0 } };

let sessionStore: session.MemoryStore;

function makeApp() {
  const app = express();
  app.use(express.json());
  sessionStore = new session.MemoryStore();
  app.use(session({ store: sessionStore, secret: "test", resave: false, saveUninitialized: false }));
  app.use((req: any, _res: any, next: any) => {
    req.session.userId = req.headers["x-test-user"] ?? "su";
    next();
  });
  app.get("/whoami", (req: any, res) => res.json({ userId: req.session.userId }));
  app.use("/api/users", usersRouter);
  return app;
}

let app: express.Express;

beforeEach(() => {
  vi.clearAllMocks();
  app = makeApp();
  configSuperadmins.clear();
  configSuperadmins.add("su");
  for (const key of Object.keys(rolesById)) delete rolesById[key];
  Object.assign(rolesById, {
    su: ["superadmin"], admin: ["administrator"], t1: ["author"], t2: ["learner"], a2: ["author"],
    off: ["author"], ext: ["learner"], lrn: ["learner"],
  });
  storageMock.getUser.mockImplementation(async (id: string) => ALL.find((u) => u.id === id));
  storageMock.getUsers.mockResolvedValue(ALL.filter((u) => u.status !== "deleted"));
  storageMock.getUserRoles.mockResolvedValue([]);
  storageMock.getUserGroups.mockResolvedValue([]);
  storageMock.getUserDeletionCounts.mockResolvedValue(zero);
  storageMock.deleteUserAnonymized.mockResolvedValue({ counts: zero, removedRow: false });
});

const del = (id: string, body: object, as = "su") =>
  request(app).delete(`/api/users/${id}`).set("x-test-user", as).send(body);

describe("права", () => {
  it("администратору — 403 на оба адреса, суперадмину — 200", async () => {
    expect((await request(app).get("/api/users/t1/deletion-preview").set("x-test-user", "admin")).status).toBe(403);
    expect((await del("t1", { confirm: "user@example.com" }, "admin")).status).toBe(403);
    expect((await request(app).get("/api/users/t1/deletion-preview")).status).toBe(200);
    expect((await del("t1", { confirm: "user@example.com" })).status).toBe(200);
  });
});

describe("предпросмотр", () => {
  it("с владением: счётчики, преемники без неподходящих, по умолчанию — удаляющий", async () => {
    storageMock.getUserDeletionCounts.mockResolvedValue(owning);
    const res = await request(app).get("/api/users/t1/deletion-preview");
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: "t1", name: "Петров Иван", email: "user@example.com" });
    expect(res.body.counts).toEqual(owning);
    expect(res.body.blocker).toBeNull();
    expect(res.body.successors.map((p: { id: string }) => p.id).sort()).toEqual(["a2", "admin", "su"]);
    expect(res.body.defaultSuccessorId).toBe("su");
  });

  it("без владения преемники не нужны", async () => {
    const res = await request(app).get("/api/users/t1/deletion-preview");
    expect(res.body.successors).toEqual([]);
    expect(res.body.defaultSuccessorId).toBeNull();
  });

  it("себя и суперадмина из настройки — blocker", async () => {
    configSuperadmins.add("a2");
    expect((await request(app).get("/api/users/su/deletion-preview")).body.blocker).toBe("self");
    expect((await request(app).get("/api/users/a2/deletion-preview")).body.blocker).toBe("configSuperadmin");
  });

  it("удалённого и несуществующего — 404", async () => {
    expect((await request(app).get("/api/users/gone/deletion-preview")).status).toBe(404);
    expect((await request(app).get("/api/users/nobody/deletion-preview")).status).toBe(404);
  });
});

describe("удаление", () => {
  it("себя и суперадмина из настройки — 409 с причиной, хранилище не вызвано", async () => {
    configSuperadmins.add("a2");
    const self = await del("su", { confirm: "su@x.ru" });
    expect([self.status, self.body.blocker]).toEqual([409, "self"]);
    const cfg = await del("a2", { confirm: "a2@x.ru" });
    expect([cfg.status, cfg.body.blocker]).toEqual([409, "configSuperadmin"]);
    expect(storageMock.deleteUserAnonymized).not.toHaveBeenCalled();
  });

  for (const [label, successorId] of [
    ["отключённый", "off"], ["внешний", "ext"], ["только участник", "lrn"], ["сам удаляемый", "t1"], ["несуществующий", "x"],
  ] as const) {
    it(`преемник ${label} — 400 bad_successor, ничего не изменено`, async () => {
      storageMock.getUserDeletionCounts.mockResolvedValue(owning);
      const res = await del("t1", { confirm: "user@example.com", successorId });
      expect([res.status, res.body.code]).toEqual([400, "bad_successor"]);
      expect(storageMock.deleteUserAnonymized).not.toHaveBeenCalled();
    });
  }

  it("подтверждение с пробелами и в другом регистре принимается", async () => {
    const res = await del("t1", { confirm: "  USER@Example.com " });
    expect(res.status).toBe(200);
  });

  it("чужая почта — 400 confirm_mismatch", async () => {
    const res = await del("t1", { confirm: "other@example.com" });
    expect([res.status, res.body.code]).toEqual([400, "confirm_mismatch"]);
    expect(storageMock.deleteUserAnonymized).not.toHaveBeenCalled();
  });

  it("у учётки без почты подтверждают именем, с точным регистром", async () => {
    expect((await del("t2", { confirm: "участник 7f3a" })).status).toBe(400);
    expect((await del("t2", { confirm: " Участник 7F3A " })).status).toBe(200);
  });

  it("без владения и без successorId — 200, преемник не передаётся", async () => {
    const res = await del("t1", { confirm: "user@example.com" });
    expect(res.status).toBe(200);
    expect(storageMock.deleteUserAnonymized).toHaveBeenCalledWith("t1", expect.objectContaining({ successorId: null }));
  });

  it("с владением без successorId — преемник удаляющий", async () => {
    storageMock.getUserDeletionCounts.mockResolvedValue(owning);
    await del("t1", { confirm: "user@example.com" });
    expect(storageMock.deleteUserAnonymized).toHaveBeenCalledWith("t1", expect.objectContaining({ successorId: "su" }));
  });

  it("журнал: идентификаторы и числа, без имени и почты", async () => {
    storageMock.getUserDeletionCounts.mockResolvedValue(owning);
    storageMock.deleteUserAnonymized.mockResolvedValue({ counts: owning, removedRow: false });
    await del("t1", { confirm: "user@example.com", successorId: "a2" });
    expect(auditMock.userDelete).toHaveBeenCalledWith("t1", "a2", owning);
    expect(JSON.stringify(auditMock.userDelete.mock.calls)).not.toMatch(/Петров|user@example/);
  });

  it("сессии удалённого уничтожаются, чужие остаются", async () => {
    const victim = request.agent(app);
    await victim.get("/whoami").set("x-test-user", "t1");
    const bystander = request.agent(app);
    await bystander.get("/whoami").set("x-test-user", "a2");
    const before = Object.values(await new Promise<Record<string, any>>((ok) => sessionStore.all((_e, s) => ok(s as never))));
    expect(before.map((s) => s.userId).sort()).toEqual(["a2", "t1"]);

    await del("t1", { confirm: "user@example.com" });

    const after = Object.values(await new Promise<Record<string, any>>((ok) => sessionStore.all((_e, s) => ok(s as never))));
    expect(after.map((s) => s.userId)).not.toContain("t1");
    expect(after.map((s) => s.userId)).toContain("a2");
  });
});

describe("удалённый по прямому адресу", () => {
  it("карточка и правки отвечают 404", async () => {
    expect((await request(app).get("/api/users/gone")).status).toBe(404);
    expect((await request(app).post("/api/users/gone/activate")).status).toBe(404);
    expect((await request(app).put("/api/users/gone").send({ name: "Воскрешён" })).status).toBe(404);
    expect(storageMock.updateUser).not.toHaveBeenCalled();
  });
});
