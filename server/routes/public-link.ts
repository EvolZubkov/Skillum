/**
 * @module server/routes/public-link
 * @description Author API of the public test link: read, issue/rotate, disable. Gated like the
 * debug player — whoever may edit the test may hand it out publicly.
 *
 * Stage 2 (spec `docs/specs/public-link/spec-stage2.md`): a link is issued with a GROUP its
 * passages are attributed to, and with its own `scorm_packages` row — the telemetry identity
 * the package served under the link reports with. Rotating or disabling the link deactivates
 * that package, so passages begun under the old link stop being recorded.
 */
import { Router, type Request } from "express";
import { randomBytes, randomUUID } from "crypto";
import { storage } from "../storage";
import { requirePermission } from "../middleware/auth";
import { requireTestScope } from "../middleware/test-scope";
import { logger } from "../logger";

const router = Router();
const gate = [requirePermission("tests.edit"), requireTestScope("edit")];

/** A link can be issued and served while the test is published; a snapshot is not required. */
async function isPublished(testId: string): Promise<boolean> {
  return (await storage.getTest(testId))?.status === "published";
}

/** Absolute URL of a public link as the author should copy it. */
function linkUrl(req: Request, token: string): string {
  return `${req.protocol}://${req.get("host")}/p/${token}`;
}

/**
 * Groups the author picks from. Read here rather than through `/api/groups`: that one needs
 * `groups.manage`, which an author does not hold. Names only.
 */
async function groupOptions(): Promise<Array<{ id: string; name: string }>> {
  const groups = await storage.getGroups();
  return groups
    .map((group) => ({ id: group.id, name: group.name }))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

/** Deactivate the telemetry package of a link, if it has one; a failure is logged, not thrown. */
async function deactivatePackage(packageId: string | null | undefined): Promise<void> {
  if (!packageId) return;
  try {
    await storage.updateScormPackage(packageId, { isActive: false });
  } catch (error) {
    logger.warn(`Public link package ${packageId} not deactivated: ${(error as Error).message}`, "public-link");
  }
}

router.get("/:id/public-link", ...gate, async (req, res) => {
  try {
    const [link, published, groups] = await Promise.all([
      storage.getTestPublicLink(req.params.id),
      isPublished(req.params.id),
      groupOptions(),
    ]);
    const group = link?.groupId ? groups.find((g) => g.id === link.groupId) ?? null : null;
    res.json({ url: link ? linkUrl(req, link.token) : null, published, group, groups });
  } catch (error) {
    logger.error("Public link read error: " + (error as Error).message, "public-link");
    res.status(500).json({ error: "Failed to read the public link" });
  }
});

router.post("/:id/public-link", ...gate, async (req, res) => {
  try {
    const test = await storage.getTest(req.params.id);
    if (test?.status !== "published") {
      return res.status(409).json({ error: "Test is not published" });
    }
    const groupId = typeof req.body?.groupId === "string" ? req.body.groupId : "";
    const group = groupId ? await storage.getGroup(groupId) : undefined;
    if (!group) {
      return res.status(400).json({ error: "Выберите группу прохождений", field: "groupId" });
    }

    const previous = await storage.getTestPublicLink(test.id);
    await deactivatePackage(previous?.packageId);

    const packageId = randomUUID();
    await storage.createScormPackage({
      id: packageId,
      testId: test.id,
      testTitle: test.title,
      testMode: test.mode || "standard",
      secretKey: randomBytes(32).toString("hex"),
      // Same-origin: the package is served by this server under /p/:token.
      apiBaseUrl: "",
      exportedAt: new Date(),
      createdBy: req.session.userId!,
      isActive: true,
    });

    const token = randomBytes(32).toString("hex");
    await storage.upsertTestPublicLink(test.id, token, req.session.userId!, { groupId: group.id, packageId });
    logger.info(
      `Public link issued: test=${test.id} group=${group.id} package=${packageId} by user=${req.session.userId}`,
      "public-link",
    );
    res.json({
      url: linkUrl(req, token),
      published: true,
      group: { id: group.id, name: group.name },
      groups: await groupOptions(),
    });
  } catch (error) {
    logger.error("Public link issue error: " + (error as Error).message, "public-link");
    res.status(500).json({ error: "Failed to issue the public link" });
  }
});

router.delete("/:id/public-link", ...gate, async (req, res) => {
  try {
    const link = await storage.getTestPublicLink(req.params.id);
    await deactivatePackage(link?.packageId);
    await storage.deleteTestPublicLink(req.params.id);
    logger.info(`Public link disabled: test=${req.params.id} by user=${req.session.userId}`, "public-link");
    const [published, groups] = await Promise.all([isPublished(req.params.id), groupOptions()]);
    res.json({ url: null, published, group: null, groups });
  } catch (error) {
    logger.error("Public link disable error: " + (error as Error).message, "public-link");
    res.status(500).json({ error: "Failed to disable the public link" });
  }
});

export default router;
