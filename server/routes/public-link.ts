/**
 * @module server/routes/public-link
 * @description Author API of the public test link: read, issue/rotate, disable. Gated like the
 * debug player — whoever may edit the test may hand it out publicly.
 *
 * Stage 2 (spec `docs/specs/public-link/spec-stage2.md`): a link is issued with an optional GROUP
 * its passages are attributed to, and with its own `scorm_packages` row — the telemetry identity
 * the package served under the link reports with. Rotating or disabling the link deactivates
 * that package, so passages begun under the old link stop being recorded.
 *
 * The group is picked from the existing ones, created on the spot by name (`groupName`), or left
 * out. Creating a group here needs only the gate of this router, not `groups.manage`: the author
 * names the group their own link's passages go to, and an existing group of the same name is
 * reused instead of duplicated.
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

/** Longest group name accepted from the window. */
const GROUP_NAME_MAX = 200;

/**
 * The group a link is issued with, from the request body: an existing one by `groupId`, one by
 * `groupName` (reused when a group of that name exists, case-insensitively; created otherwise),
 * or none. `{ error }` for an unknown id or an unusable name.
 */
async function groupFromBody(
  body: unknown,
  userId: string,
): Promise<{ group: { id: string; name: string } | null } | { error: string }> {
  const raw = (body ?? {}) as { groupId?: unknown; groupName?: unknown };
  const groupId = typeof raw.groupId === "string" ? raw.groupId : "";
  if (groupId) {
    const group = await storage.getGroup(groupId);
    return group ? { group: { id: group.id, name: group.name } } : { error: "Группа не найдена" };
  }
  const name = typeof raw.groupName === "string" ? raw.groupName.trim().replace(/\s+/g, " ") : "";
  if (!name) return { group: null };
  if (name.length > GROUP_NAME_MAX) return { error: `Название группы длиннее ${GROUP_NAME_MAX} знаков` };
  const existing = (await storage.getGroups()).find((g) => g.name.trim().toLowerCase() === name.toLowerCase());
  if (existing) return { group: { id: existing.id, name: existing.name } };
  const created = await storage.createGroup({ name, description: null, createdBy: userId });
  logger.info(`Group created from the public link window: ${created.id} by user=${userId}`, "public-link");
  return { group: { id: created.id, name: created.name } };
}

/**
 * Whether passages under a link are recorded: the link has its own package and it is active.
 * A stage 1 link (no package) serves the test without recording anything.
 */
async function isRecording(packageId: string | null | undefined): Promise<boolean> {
  if (!packageId) return false;
  return (await storage.getScormPackage(packageId))?.isActive === true;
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
    res.json({
      url: link ? linkUrl(req, link.token) : null,
      published,
      recording: link ? await isRecording(link.packageId) : false,
      group,
      groups,
    });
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
    // The group is optional: without one the passages are recorded without a group.
    const picked = await groupFromBody(req.body, req.session.userId!);
    if ("error" in picked) return res.status(400).json({ error: picked.error, field: "groupId" });
    const group = picked.group;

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
    await storage.upsertTestPublicLink(test.id, token, req.session.userId!, { groupId: group?.id ?? null, packageId });
    logger.info(
      `Public link issued: test=${test.id} group=${group?.id ?? "none"} package=${packageId} by user=${req.session.userId}`,
      "public-link",
    );
    res.json({
      url: linkUrl(req, token),
      published: true,
      recording: true,
      group: group ? { id: group.id, name: group.name } : null,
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
    res.json({ url: null, published, recording: false, group: null, groups });
  } catch (error) {
    logger.error("Public link disable error: " + (error as Error).message, "public-link");
    res.status(500).json({ error: "Failed to disable the public link" });
  }
});

export default router;
