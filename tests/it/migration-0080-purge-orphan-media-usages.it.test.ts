/**
 * @module tests/it/migration-0080-purge-orphan-media-usages.it.test
 * @description The one-off data migration `0080_purge_orphan_media_usages` on the real schema: it removes
 * the rows of the media usage index whose owner is gone and touches no row of a living one. A mistake here
 * would hide a picture from a participant, and no type checker reads the SQL.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import {
  contentPages, mediaAssets, mediaUsages, questions, testSnapshots, tests, topics, type MediaEntityType,
} from "@shared/schema";
import { createHarness, type Harness } from "./db-harness";

const MIGRATION = readFileSync(
  path.resolve(import.meta.dirname, "../../drizzle/0080_purge_orphan_media_usages.sql"),
  "utf8",
);

let h: Harness;

/** Apply the migration statement by statement, as the drizzle migrator does. */
async function migrate() {
  for (const statement of MIGRATION.split("--> statement-breakpoint")) await h.db.execute(sql.raw(statement));
}
const insert = (table: unknown, values: unknown) => h.db.insert(table as never).values(values as never);

beforeAll(async () => { h = await createHarness(); });
afterAll(async () => { await h.close(); });
beforeEach(async () => { await h.reset(); });

describe("0080_purge_orphan_media_usages", () => {
  it("removes the rows of gone owners of all eight kinds, keeps the living ones and the files", async () => {
    const [testId, topicId, questionId, snapshotId, pageId, assetId] = Array.from({ length: 6 }, () => randomUUID());
    await insert(topics, { id: topicId, name: "Тема" });
    await insert(questions, { id: questionId, topicId, type: "single", prompt: "Q", dataJson: {}, correctJson: {} });
    await insert(tests, { id: testId, title: "T", overallPassRuleJson: { type: "percent", value: 80 } });
    await insert(contentPages, { id: pageId, testId, position: "before", type: "info", kind: "info" });
    await insert(testSnapshots, { id: snapshotId, testId, version: 1, contentJson: {} });
    await insert(mediaAssets, {
      id: assetId, checksum: "a".repeat(64), storageKey: "media/a.png", mimeType: "image/png", byteSize: 1,
      kind: "image", originalName: "a.png", ownerId: "u1", visibility: "shared",
    });
    const owners: Record<MediaEntityType, string> = {
      question: questionId, content_page: pageId, topic_feedback: topicId, snapshot: snapshotId,
      test_design: testId, test_feedback: testId, scale_feedback: testId, variable_feedback: testId,
    };
    const living = Object.entries(owners).map(([entityType, entityId]) => ({ assetId, entityType, entityId, field: "image" }));
    await insert(mediaUsages, [...living, ...living.map((row) => ({ ...row, entityId: randomUUID() }))]);
    // An id of ANOTHER kind is not an owner: the test exists, the question of that id does not.
    await insert(mediaUsages, { assetId, entityType: "question", entityId: testId, field: "image" });

    const left = async () => (await h.db.select().from(mediaUsages)).map((u) => `${u.entityType}:${u.entityId}`).sort();
    const expected = living.map((u) => `${u.entityType}:${u.entityId}`).sort();
    await migrate();
    expect(await left()).toEqual(expected);
    await migrate();
    expect(await left()).toEqual(expected);
    expect(await h.db.select().from(mediaAssets)).toHaveLength(1);
  });
});
