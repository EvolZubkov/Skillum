/**
 * @module tests/routes.sim-recorder
 * @description The pass recorder routes (`GET /api/sim-recorder`, `GET /api/sim-recorder/files/:name`; plan of the
 * recording import, decision 9; card 19.59): the manifest and the guide flag, 404 when the recorder is not part of the
 * build, only the files the manifest names, the right of the scenario editor. The folder of the files is a temporary
 * one: only {@link recorderAssetsDir} is replaced, the reading and the checks stay real.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import session from "express-session";
import request from "supertest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

vi.hoisted(() => {
  process.env.DATABASE_URL = "postgresql://fake/test";
});

const { storageMock, assets, docs } = vi.hoisted(() => ({
  storageMock: { getUser: vi.fn(), getUserRoles: vi.fn() },
  assets: { dir: null as string | null },
  docs: { built: true },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));
vi.mock("../server/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("../server/services/sim-recorder", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../server/services/sim-recorder")>();
  return { ...actual, recorderAssetsDir: () => assets.dir };
});
vi.mock("../server/services/doc-downloads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../server/services/doc-downloads")>();
  return { ...actual, resolveDocPath: (file: string) => (docs.built ? `/built/${file}` : null) };
});

import simRecorderRouter, { RECORDER_NOT_IN_BUILD } from "../server/routes/sim-recorder";
import { checkRecorderManifest } from "../server/services/sim-recorder";

const ROOT = mkdtempSync(path.join(os.tmpdir(), "sim-recorder-"));
const SHA = "a".repeat(64);
const MANIFEST = {
  recorder: "0.3.0",
  format: { id: "skillum.sim-recording", version: 1 },
  files: [
    { name: "skillum-recorder-win-0.3.0.zip", kind: "windows", size: 3, sha256: SHA },
    { name: "recorder.pyz", kind: "pyz", size: 3, sha256: SHA },
    { name: "skillum-recorder.desktop", kind: "desktop", size: 3, sha256: SHA },
  ],
};

/** A folder of recorder files: with the manifest, the files it names and a file it does not. */
function folder(name: string, manifest: unknown | null): string {
  const dir = path.join(ROOT, name);
  mkdirSync(dir, { recursive: true });
  if (manifest !== null) writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
  for (const f of MANIFEST.files) writeFileSync(path.join(dir, f.name), "bin");
  writeFileSync(path.join(dir, "secret.txt"), "not served");
  return dir;
}

function makeApp(signedIn = true) {
  const app = express();
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  if (signedIn) {
    app.use((req: any, _res: any, next: any) => {
      req.session.userId = "user-1";
      next();
    });
  }
  app.use("/api/sim-recorder", simRecorderRouter);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  storageMock.getUser.mockResolvedValue({ id: "user-1", status: "active" });
  storageMock.getUserRoles.mockResolvedValue(["author"]);
  assets.dir = folder("ok", MANIFEST);
  docs.built = true;
});

afterAll(() => rmSync(ROOT, { recursive: true, force: true }));

describe("GET /api/sim-recorder", () => {
  it("отдаёт манифест и признак руководства", async () => {
    const res = await request(makeApp()).get("/api/sim-recorder");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ...MANIFEST, guide: true });
    docs.built = false;
    expect((await request(makeApp()).get("/api/sim-recorder")).body.guide).toBe(false);
  });

  it("без манифеста и без папки — 404 «не входит в сборку»", async () => {
    assets.dir = folder("empty", null);
    const res = await request(makeApp()).get("/api/sim-recorder");
    expect([res.status, res.body.error]).toEqual([404, RECORDER_NOT_IN_BUILD]);
    assets.dir = null;
    expect((await request(makeApp()).get("/api/sim-recorder")).status).toBe(404);
  });

  it("испорченный манифест не отдаётся", async () => {
    assets.dir = folder("bad", { ...MANIFEST, files: [{ name: "../x", kind: "pyz", size: 1, sha256: SHA }] });
    expect((await request(makeApp()).get("/api/sim-recorder")).status).toBe(500);
  });

  it("нужно право редактора сценария и вход", async () => {
    storageMock.getUserRoles.mockResolvedValue(["learner"]);
    expect((await request(makeApp()).get("/api/sim-recorder")).status).toBe(403);
    expect((await request(makeApp(false)).get("/api/sim-recorder")).status).toBe(401);
  });
});

describe("GET /api/sim-recorder/files/:name", () => {
  it("отдаёт файл манифеста вложением", async () => {
    const res = await request(makeApp()).get("/api/sim-recorder/files/recorder.pyz");
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toContain("attachment");
    expect(res.headers["content-disposition"]).toContain("recorder.pyz");
  });

  it("файл не из манифеста, чужой путь и файл, которого нет, — 404", async () => {
    expect((await request(makeApp()).get("/api/sim-recorder/files/secret.txt")).status).toBe(404);
    expect((await request(makeApp()).get("/api/sim-recorder/files/..%2Fmanifest.json")).status).toBe(404);
    rmSync(path.join(assets.dir!, "recorder.pyz"));
    expect((await request(makeApp()).get("/api/sim-recorder/files/recorder.pyz")).status).toBe(404);
  });

  it("без манифеста файлов нет", async () => {
    assets.dir = folder("none", null);
    expect((await request(makeApp()).get("/api/sim-recorder/files/recorder.pyz")).status).toBe(404);
  });
});

describe("проверка манифеста", () => {
  it("называет первое, что не так", () => {
    expect(checkRecorderManifest(MANIFEST).ok).toBe(true);
    const problem = (v: unknown) => {
      const r = checkRecorderManifest(v);
      return r.ok ? null : r.problem;
    };
    expect(problem(null)).toBe("not an object");
    expect(problem({ ...MANIFEST, recorder: "0.3" })).toBe("recorder");
    expect(problem({ ...MANIFEST, format: { id: "x" } })).toBe("format");
    expect(problem({ ...MANIFEST, files: {} })).toBe("files");
    expect(problem({ ...MANIFEST, files: [{ ...MANIFEST.files[0], kind: "mac" }] })).toBe("files[0]");
    const badDigest = [MANIFEST.files[0], { ...MANIFEST.files[1], sha256: "x" }];
    expect(problem({ ...MANIFEST, files: badDigest })).toBe("files[1]");
  });
});
