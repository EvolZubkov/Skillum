/**
 * @module server/routes/sim-recorder
 * @description The pass recorder for scenario authors (plan of the recording import, decision 9; cards 19.1, 19.2,
 * 19.59), open to whoever may open the scenario editor (`questions.manage`):
 *
 * - `GET /api/sim-recorder` — the manifest (`server/services/sim-recorder`) and whether the user guide PDF is in the
 *   build (`GET /api/docs/sim-recorder`); 404 when the recorder is not part of the build;
 * - `GET /api/sim-recorder/files/:name` — one file the manifest names, as an attachment; 404 for any other name.
 */
import { Router } from "express";
import { logger } from "../logger";
import { requirePermission } from "../middleware/auth";
import { findDoc, resolveDocPath } from "../services/doc-downloads";
import { readRecorderManifest, recorderAssetsDir, recorderFilePath } from "../services/sim-recorder";

const router = Router();

/** The id of the user guide in the documentation registry. */
export const RECORDER_GUIDE_DOC = "sim-recorder";

/** The answer when the recorder is not part of the build. */
export const RECORDER_NOT_IN_BUILD = "Рекордер в эту сборку платформы не входит";

router.get("/", requirePermission("questions.manage"), async (_req, res) => {
  try {
    const manifest = await readRecorderManifest(recorderAssetsDir());
    if (!manifest) return res.status(404).json({ error: RECORDER_NOT_IN_BUILD });
    const doc = findDoc(RECORDER_GUIDE_DOC);
    res.setHeader("Cache-Control", "no-cache");
    res.json({ ...manifest, guide: !!doc && resolveDocPath(doc.file) !== null });
  } catch (error) {
    logger.error("Recorder manifest error: " + (error as Error).message, "sim-recorder");
    res.status(500).json({ error: "Failed to read the recorder manifest" });
  }
});

router.get("/files/:name", requirePermission("questions.manage"), async (req, res) => {
  try {
    const dir = recorderAssetsDir();
    const manifest = await readRecorderManifest(dir);
    const found = manifest && dir ? recorderFilePath(manifest, dir, req.params.name) : null;
    if (!found) return res.status(404).json({ error: "Unknown file" });
    res.setHeader("Cache-Control", "no-cache");
    res.download(found.path, found.file.name, (error) => {
      if (error && !res.headersSent) res.status(500).json({ error: "Failed to send the file" });
    });
  } catch (error) {
    logger.error("Recorder file error: " + (error as Error).message, "sim-recorder");
    res.status(500).json({ error: "Failed to send the file" });
  }
});

export default router;
