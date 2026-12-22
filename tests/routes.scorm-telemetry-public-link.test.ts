/**
 * @module tests/routes.scorm-telemetry-public-link
 * @description Public link, stage 2: `start` of a package served under a public link records an
 * anonymous passage — the link's group, a pseudonym from the browser's learner id, no account and
 * no name. A package that is not a link's keeps the ordinary telemetry behaviour.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import crypto from "crypto";

const { storageMock } = vi.hoisted(() => ({
  storageMock: {
    getScormPackage: vi.fn(),
    getScormAttemptBySession: vi.fn(),
    getNextAttemptNumber: vi.fn(),
    createScormAttempt: vi.fn(),
    updateScormAttempt: vi.fn(),
    recordDeliveries: vi.fn().mockResolvedValue(undefined),
    getSnapshotByVersion: vi.fn(),
    getTestPublicLinkByPackage: vi.fn(),
    getUserByLmsLearnerId: vi.fn(),
  },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/db", () => ({ db: {} }));

// eslint-disable-next-line import/first -- must import AFTER vi.mock
import scormTelemetryRouter from "../server/routes/scorm-telemetry";
// eslint-disable-next-line import/first
import { participantKey } from "../server/utils/crypto";

const secretKey = "public-secret";

function app() {
  const a = express();
  a.use(express.json());
  a.use("/api", scormTelemetryRouter);
  return a;
}

function start(data: Record<string, unknown>) {
  const ts = String(Date.now());
  const signature = crypto.createHmac("sha256", secretKey)
    .update(`pkg-pub:sess1:${ts}:${JSON.stringify(data)}`).digest("hex");
  return request(app()).post("/api/scorm-telemetry/start")
    .send({ packageId: "pkg-pub", sessionId: "sess1", signature, timestamp: ts, data });
}

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getScormPackage.mockResolvedValue({ id: "pkg-pub", testId: "test1", secretKey, isActive: true });
  storageMock.getScormAttemptBySession.mockResolvedValue(undefined);
  storageMock.createScormAttempt.mockImplementation(async (row) => row);
  storageMock.getSnapshotByVersion.mockResolvedValue(undefined);
  storageMock.getUserByLmsLearnerId.mockResolvedValue({ id: "user-linked" });
});

describe("telemetry start for a public link package", () => {
  it("records the link's group and a pseudonym, without an account or a name", async () => {
    storageMock.getTestPublicLinkByPackage.mockResolvedValue({ testId: "test1", groupId: "grp-demo", packageId: "pkg-pub" });
    const res = await start({ lmsUserId: "browser-1", lmsUserName: "Анонимный участник" });
    expect(res.status).toBe(200);
    const row = storageMock.createScormAttempt.mock.calls[0][0];
    expect(row).toMatchObject({
      userId: null,
      lmsUserId: "browser-1",
      lmsUserName: null,
      groupId: "grp-demo",
      participantKey: participantKey("browser-1", "public-link", "", ""),
    });
    expect(storageMock.getUserByLmsLearnerId).not.toHaveBeenCalled();
  });

  it("gives two browsers two pseudonyms", async () => {
    storageMock.getTestPublicLinkByPackage.mockResolvedValue({ testId: "test1", groupId: "grp-demo", packageId: "pkg-pub" });
    await start({ lmsUserId: "browser-1" });
    await start({ lmsUserId: "browser-2" });
    const [a, b] = storageMock.createScormAttempt.mock.calls.map((c) => c[0].participantKey);
    expect(a).not.toBe(b);
  });

  it("keeps the ordinary behaviour for a package that is not a link's", async () => {
    storageMock.getTestPublicLinkByPackage.mockResolvedValue(undefined);
    await start({ lmsUserId: "lms-42", lmsUserName: "Иванов" });
    const row = storageMock.createScormAttempt.mock.calls[0][0];
    expect(row).toMatchObject({ userId: "user-linked", lmsUserName: "Иванов" });
    expect(row).not.toHaveProperty("groupId");
    expect(row).not.toHaveProperty("participantKey");
  });

  it("degrades to an ordinary passage when the link cannot be read", async () => {
    storageMock.getTestPublicLinkByPackage.mockRejectedValue(new Error("db down"));
    const res = await start({ lmsUserId: "browser-1" });
    expect(res.status).toBe(200);
    expect(storageMock.createScormAttempt).toHaveBeenCalled();
  });
});
