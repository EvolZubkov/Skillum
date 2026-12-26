/**
 * @module tests/it/media-usage-on-test-delete.it.test
 * @description Deleting a test takes its rows out of the media usage index — all six kinds, on both
 * paths (one test and a folder with its tests). A row left behind holds the file for ever:
 * `DELETE /api/media/:id` answers `409` while any row names the asset.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  contentPages, testFolders, testSections, testSnapshots, tests, topics, type MediaEntityType,
} from "@shared/schema";
import { createHarness, type Harness } from "./db-harness";

const h = vi.hoisted(() => ({ current: null as Harness | null }));
vi.mock("../../server/db", () => ({
  get db() {
    if (!h.current) throw new Error("harness not initialized");
    return h.current.db;
  },
}));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { storage } from "../../server/storage";
// eslint-disable-next-line import/first -- must import AFTER vi.mock
import { syncEntityUsages, syncTestFeedbackUsages, testFeedbackUsageEntity } from "../../server/services/media/usage-index";

const insert = (table: unknown, values: unknown) => h.current!.db.insert(table as never).values(values as never);

/** A registered picture; `mark` makes its checksum its own. */
const picture = (mark: string) => storage.createMediaAsset({
  checksum: mark.repeat(64), storageKey: `media/${mark}.png`, mimeType: "image/png", byteSize: 10,
  kind: "image", originalName: `${mark}.png`, ownerId: "u1", visibility: "shared",
});
/** What still uses the picture, as `kind:entity`. */
const usedBy = async (assetId: string) =>
  (await storage.getMediaUsagesByAsset(assetId)).map((u) => `${u.entityType}:${u.entityId}`).sort();

/** A test with one content page and one published version; every kind of its content shows the picture. */
async function testWithPicture(id: string, assetId: string, folderId: string | null = null) {
  const pageId = randomUUID();
  const snapshotId = randomUUID();
  await insert(tests, { id, title: id, folderId, overallPassRuleJson: { type: "percent", value: 70 } });
  await insert(contentPages, { id: pageId, testId: id, position: "before", type: "info", kind: "info" });
  await insert(testSnapshots, { id: snapshotId, testId: id, version: 1, contentJson: {} });
  const owners: Array<[MediaEntityType, string]> = [
    ["content_page", pageId], ["snapshot", snapshotId], ["test_design", id], ["test_feedback", id],
    ["scale_feedback", id], ["variable_feedback", id],
  ];
  for (const [kind, entityId] of owners) await syncEntityUsages(kind, entityId, { url: `/api/media/${assetId}` });
}

beforeAll(async () => { h.current = await createHarness(); });
afterAll(async () => { await h.current!.close(); });
beforeEach(async () => { await h.current!.reset(); });

describe("the media usage index after a deletion", () => {
  it("frees the pictures of a deleted test and keeps what others use", async () => {
    const own = await picture("a");
    const shared = await picture("b");
    await testWithPicture("gone", own.id);
    await syncEntityUsages("test_design", "gone", { a: `/api/media/${own.id}`, b: `/api/media/${shared.id}` });
    await syncEntityUsages("question", "q1", { mediaUrl: `/api/media/${shared.id}` });
    await testWithPicture("stays", shared.id);
    expect(await usedBy(own.id)).toHaveLength(6);
    const before = await usedBy(shared.id);

    expect(await storage.deleteTest("gone")).toBe(true);

    expect(await usedBy(own.id)).toEqual([]);
    expect(await usedBy(shared.id)).toEqual(before.filter((u) => u !== "test_design:gone"));
  });

  it("frees the pictures of every test of a deleted folder, sub-folders included", async () => {
    const own = await picture("a");
    await insert(testFolders, { id: "f1", name: "f1" });
    await insert(testFolders, { id: "f2", name: "f2", parentId: "f1" });
    await testWithPicture("t1", own.id, "f1");
    await testWithPicture("t2", own.id, "f2");

    expect(await storage.deleteTestFolderCascade("f1")).toBe(true);

    expect(await usedBy(own.id)).toEqual([]);
  });

  it("frees the picture of a section's feedback once its topic is deleted, not the test's own", async () => {
    const own = await picture("a");
    const section = await picture("b");
    const url = (id: string) => ({ assets: [{ url: `/api/media/${id}` }] });
    await insert(topics, [{ id: "tp1", name: "tp1" }, { id: "tp2", name: "tp2" }]);
    await insert(tests, { id: "t1", title: "t1", overallPassRuleJson: { type: "percent", value: 70 }, feedbackJson: url(own.id) });
    await insert(testSections, { id: "s1", testId: "t1", topicId: "tp1", drawCount: 1, feedbackJson: url(section.id) });
    await insert(testSections, { id: "s2", testId: "t1", topicId: "tp2", drawCount: 1 });
    await syncEntityUsages("test_feedback", "t1",
      testFeedbackUsageEntity(url(own.id), await storage.getTestSections("t1")));
    expect(await usedBy(section.id)).toEqual(["test_feedback:t1"]);

    const result = await storage.deleteTopic("tp1");
    expect(result.testIds).toEqual(["t1"]);
    await syncTestFeedbackUsages(result.testIds);

    expect(await usedBy(section.id)).toEqual([]);
    expect(await usedBy(own.id)).toEqual(["test_feedback:t1"]);
    expect((await storage.deleteTopicsBulk(["tp2"])).testIds).toEqual(["t1"]);
  });
});
