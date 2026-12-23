/**
 * @module tests/it/user-deletion.it.test
 * @description Удаление пользователя на настоящей базе (pglite): владение уходит преемнику, доступ
 * снимается, персональные данные стираются, история остаётся и по-прежнему различает людей
 * (дизайн docs/specs/2026-12-23-user-deletion-design.md, раздел 5).
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import {
  users, tests, topics, testFolders, mediaAssets, userRoles, testAccessGrants, testFolderAccessGrants,
  topicAccessGrants, assignmentAccessTokens, passwordResetTokens, savedListFilters, analyticsSlices,
  groups, userGroups, testAssignments, attempts, scormAttempts, scenarioDrafts, questions,
} from "@shared/schema";
import { DELETED_USER_LABEL } from "@shared/users/deleted-user";
import { createHarness, type Harness } from "./db-harness";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { DatabaseStorage } from "../../server/storage";

let storage: DatabaseStorage;
const db = () => h.current!.db;
const now = new Date("2026-12-23T10:00:00Z");

/** Creates an account through the storage, so the email is encrypted and hashed as in production. */
async function account(email: string, extra: Record<string, unknown> = {}): Promise<string> {
  const user = await storage.createUser({ email, passwordHash: "Secret!2026", name: email, ...extra } as never);
  return user.id;
}

async function aTest(ownerId: string | null): Promise<string> {
  const id = randomUUID();
  await db().insert(tests).values({ id, title: "Тест", ownerId, overallPassRuleJson: {} } as never);
  return id;
}

async function anAttempt(userId: string, testId: string): Promise<void> {
  await db().insert(attempts).values({
    id: randomUUID(), userId, testId, variantJson: {}, startedAt: now,
  } as never);
}

beforeAll(async () => {
  h.current = await createHarness();
  storage = new DatabaseStorage();
});
afterAll(async () => {
  await h.current!.close();
});
beforeEach(async () => {
  await h.current!.reset();
});

describe("deleteUserAnonymized", () => {
  it("передаёт владение преемнику, снимает доступ и оставляет историю", async () => {
    const admin = await account("admin@x.y");
    const author = await account("author@x.y", { organization: "Северсталь" });
    const testId = await aTest(author);
    const othersTest = await aTest(admin);
    const topicId = randomUUID();
    await db().insert(topics).values({ id: topicId, name: "Тема", ownerId: author } as never);
    const folderId = randomUUID();
    await db().insert(testFolders).values({ id: folderId, name: "Папка", ownerId: author } as never);
    await db().insert(mediaAssets).values({
      id: randomUUID(), checksum: "c", storageKey: "k", mimeType: "image/png", byteSize: 1, kind: "image",
      originalName: "a.png", ownerId: author,
    } as never);
    await db().insert(userRoles).values({ id: randomUUID(), userId: author, role: "author" } as never);
    await db().insert(testAccessGrants).values({ id: randomUUID(), testId: othersTest, userId: author, accessLevel: "edit" } as never);
    await db().insert(testFolderAccessGrants).values({ id: randomUUID(), folderId, userId: author, accessLevel: "assign" } as never);
    await db().insert(topicAccessGrants).values({ id: randomUUID(), topicId, granteeId: author, accessLevel: "use" } as never);
    await db().insert(assignmentAccessTokens).values({
      id: randomUUID(), userId: author, testId: othersTest, tokenHash: "t1", expiresAt: now,
    } as never);
    await db().insert(passwordResetTokens).values({ id: randomUUID(), userId: author, tokenHash: "t2", expiresAt: now } as never);
    await db().insert(savedListFilters).values({ scope: "tests", name: "Мои", createdBy: author } as never);
    await db().insert(analyticsSlices).values({ name: "Фильтр", kind: "filter", createdBy: author } as never);
    const groupId = randomUUID();
    await db().insert(groups).values({ id: groupId, name: "Группа" } as never);
    await db().insert(userGroups).values({ id: randomUUID(), userId: author, groupId } as never);
    await db().insert(testAssignments).values({ id: randomUUID(), testId: othersTest, userId: author, assignedBy: admin } as never);
    await anAttempt(author, othersTest);
    const questionId = randomUUID();
    await db().insert(questions).values({ id: questionId, topicId, type: "single", prompt: "?", dataJson: {}, correctJson: {} } as never);
    await db().insert(scenarioDrafts).values({
      questionId, autosave: { a: 1 }, autosaveBy: author, autosaveAt: now, savedBy: author,
    } as never);
    await db().insert(scormAttempts).values({
      id: randomUUID(), userId: author, startedAt: now, lastActivityAt: now, lmsUserId: "LMS-7",
      lmsUserName: "Иванов Иван", lmsUserEmail: "author@x.y", lmsUserOrg: "Северсталь", lmsUserUnit: "Отдел",
      lmsUserPosition: "Инженер",
    } as never);

    const before = await storage.getUserDeletionCounts(author);
    expect(before.ownership).toEqual({ tests: 1, topics: 1, testFolders: 1, media: 1 });
    expect(before.access).toEqual({ roles: 1, contentGrants: 2, topicGrants: 1, links: 1, resetTokens: 1, savedFilters: 2 });
    expect([before.history.groups, before.history.assignments]).toEqual([1, 1]);
    expect(before.history.attempts).toBe(1);
    expect(before.history.scormAttempts).toBe(1);

    const result = await storage.deleteUserAnonymized(author, { successorId: admin, now });
    expect(result.removedRow).toBe(false);
    expect(result.counts).toEqual(before);

    // Ownership went to the successor.
    expect((await db().select().from(tests).where(eq(tests.id, testId)))[0].ownerId).toBe(admin);
    expect((await db().select().from(topics).where(eq(topics.id, topicId)))[0].ownerId).toBe(admin);
    expect((await db().select().from(testFolders).where(eq(testFolders.id, folderId)))[0].ownerId).toBe(admin);
    expect((await db().select().from(mediaAssets))[0].ownerId).toBe(admin);

    // Access is gone.
    expect(await db().select().from(userRoles).where(eq(userRoles.userId, author))).toEqual([]);
    expect(await db().select().from(testAccessGrants)).toEqual([]);
    expect(await db().select().from(testFolderAccessGrants)).toEqual([]);
    expect(await db().select().from(topicAccessGrants)).toEqual([]);
    expect(await db().select().from(assignmentAccessTokens)).toEqual([]);
    expect(await db().select().from(passwordResetTokens)).toEqual([]);
    expect(await db().select().from(savedListFilters)).toEqual([]);
    expect(await db().select().from(analyticsSlices)).toEqual([]);
    const [draft] = await db().select().from(scenarioDrafts);
    expect([draft.autosave, draft.autosaveBy, draft.autosaveAt, draft.savedBy]).toEqual([null, null, null, author]);

    // History stays.
    expect(await db().select().from(userGroups)).toHaveLength(1);
    expect(await db().select().from(testAssignments)).toHaveLength(1);
    expect(await db().select().from(attempts)).toHaveLength(1);

    // The row is anonymized, the organisation kept.
    const [row] = await db().select().from(users).where(eq(users.id, author));
    expect({
      email: row.email, emailHash: row.emailHash, passwordHash: row.passwordHash, externalKey: row.externalKey,
      lmsLearnerId: row.lmsLearnerId, expiresAt: row.expiresAt,
    }).toEqual({ email: null, emailHash: null, passwordHash: null, externalKey: null, lmsLearnerId: null, expiresAt: null });
    expect(row.name).toBe(DELETED_USER_LABEL);
    expect(row.organization).toBe("Северсталь");
    expect(row.status).toBe("deleted");
    expect(row.deletedAt?.toISOString()).toBe(now.toISOString());

    // The LMS personal data of the passage is erased; the LMS id becomes an impersonal mark.
    const [lms] = await db().select().from(scormAttempts);
    expect({
      id: lms.lmsUserId, name: lms.lmsUserName, email: lms.lmsUserEmail, org: lms.lmsUserOrg, unit: lms.lmsUserUnit,
      position: lms.lmsUserPosition, userId: lms.userId,
    }).toEqual({
      id: `deleted:${author}`, name: DELETED_USER_LABEL, email: null, org: null, unit: null, position: null, userId: author,
    });
  });

  it("два удалённых участника одного теста остаются двумя людьми", async () => {
    const admin = await account("admin@x.y");
    const a = await account("a@x.y");
    const b = await account("b@x.y");
    const testId = await aTest(admin);
    await anAttempt(a, testId);
    await anAttempt(b, testId);

    await storage.deleteUserAnonymized(a, { successorId: null, now });
    await storage.deleteUserAnonymized(b, { successorId: null, now });

    const ids = (await db().select().from(attempts)).map((r) => r.userId);
    expect(new Set(ids)).toEqual(new Set([a, b]));
  });

  it("после удаления учётку с той же почтой можно завести заново", async () => {
    const admin = await account("admin@x.y");
    const gone = await account("same@x.y");
    await anAttempt(gone, await aTest(admin));
    await storage.deleteUserAnonymized(gone, { successorId: null, now });

    const again = await account("same@x.y");
    expect(again).not.toBe(gone);
    expect((await storage.getUserByEmail("same@x.y"))?.id).toBe(again);
  });

  it("учётка без единой ссылки удаляется целиком", async () => {
    const lonely = await account("lonely@x.y");
    await db().insert(userRoles).values({ id: randomUUID(), userId: lonely, role: "learner" } as never);

    const result = await storage.deleteUserAnonymized(lonely, { successorId: null, now });
    expect(result.removedRow).toBe(true);
    expect(await db().select().from(users).where(eq(users.id, lonely))).toEqual([]);
  });

  it("без преемника при владении — отказ, ничего не изменено", async () => {
    const author = await account("author@x.y");
    const testId = await aTest(author);
    await expect(storage.deleteUserAnonymized(author, { successorId: null, now })).rejects.toThrow();
    expect((await db().select().from(tests).where(eq(tests.id, testId)))[0].ownerId).toBe(author);
    expect((await db().select().from(users).where(eq(users.id, author)))[0].status).not.toBe("deleted");
  });

  it("удалённого нет в списке пользователей и в составе группы, но getUser его отдаёт", async () => {
    const admin = await account("admin@x.y");
    const gone = await account("gone@x.y");
    const groupId = randomUUID();
    await db().insert(groups).values({ id: groupId, name: "Группа" } as never);
    await db().insert(userGroups).values({ id: randomUUID(), userId: gone, groupId } as never);
    await db().insert(userGroups).values({ id: randomUUID(), userId: admin, groupId } as never);

    await storage.deleteUserAnonymized(gone, { successorId: null, now });

    expect((await storage.getUsers()).map((u) => u.id)).toEqual([admin]);
    expect((await storage.getGroupUsers(groupId)).map((u) => u.id)).toEqual([admin]);
    expect((await storage.getUser(gone))?.name).toBe(DELETED_USER_LABEL);
  });
});
