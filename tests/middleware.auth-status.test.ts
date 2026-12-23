/**
 * @module tests/middleware.auth-status
 *
 * A session whose account was blocked or deleted after sign-in must not keep
 * working: the capability and user-context guards refuse it exactly as they
 * refuse a deactivated account.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import session from "express-session";

const { storageMock } = vi.hoisted(() => ({
  storageMock: { getUser: vi.fn(), getUserRoles: vi.fn().mockResolvedValue(["administrator"]) },
}));

vi.mock("../server/storage", () => ({ storage: storageMock }));

import { requirePermission, requireUserContext } from "../server/middleware/auth";

function makeApp() {
  const app = express();
  app.use(session({ secret: "test", resave: false, saveUninitialized: false }));
  app.use((req: any, _res: any, next: any) => {
    req.session.userId = "u1";
    next();
  });
  app.get("/cap", requirePermission("users.read"), (_req, res) => res.json({ ok: true }));
  app.get("/ctx", requireUserContext, (_req, res) => res.json({ ok: true }));
  return app;
}

const baseUser = { id: "u1", email: "a@test.com", name: "A", status: "active" };

describe("auth guards refuse blocked statuses", () => {
  beforeEach(() => storageMock.getUser.mockReset());

  for (const path of ["/cap", "/ctx"]) {
    it(`${path}: an active account passes`, async () => {
      storageMock.getUser.mockResolvedValue(baseUser);
      expect((await request(makeApp()).get(path)).status).toBe(200);
    });

    for (const status of ["inactive", "deleted"]) {
      it(`${path}: a ${status} account gets 403`, async () => {
        storageMock.getUser.mockResolvedValue({ ...baseUser, status });
        expect((await request(makeApp()).get(path)).status).toBe(403);
      });
    }
  }
});
