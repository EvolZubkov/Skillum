/**
 * @module server/routes/scenario-drafts
 *
 * «Сценарий в ИС», этап Э1, задача 14 (решение 102, план Э1-9 … Э1-13): адреса черновика сценария вопроса. Монтируется
 * на `/api/questions`; логика — `server/services/sim/scenario-draft.ts`.
 *
 * | Адрес | Что делает | Ответы |
 * | --- | --- | --- |
 * | `GET /:id/scenario-draft` | Черновик или опубликованная версия, автокопия | 200, 403, 404 |
 * | `PUT /:id/scenario-draft` | Сохранить `{ scenario, revision }`; проверки — в ответе | 200, 403, 404, 409, 422 |
 * | `POST /:id/scenario-draft/publish` | Опубликовать `{ revision }` | 200, 403, 404, 409, 422 |
 * | `DELETE /:id/scenario-draft` | Вернуть опубликованную версию | 204, 403, 404 |
 * | `PUT /:id/scenario-draft/autosave` | Записать автокопию `{ scenario }` | 200, 403, 404, 422 |
 * | `DELETE /:id/scenario-draft/autosave` | Стереть автокопию | 204, 403, 404 |
 * | `GET /:id/scenario-draft/archive` | Архив из черновика (или опубликованной версии) | 200, 403, 404, 422 |
 * | `POST /:id/scenario-draft/archive` | Прочитать архив для окна: медиа — в медиатеку, сценарий — в ответе, черновик не меняется (план Э2, Э2-10) | 200, 403, 404, 413, 422 |
 * | `POST /:id/scenario-draft/archive/build` | Архив из документа окна `{ scenario }` (план Э2, Э2-11) | 200, 403, 404, 422 |
 * | `POST /:id/scenario-draft/run-protocol` | Протокол тестового прогона в Excel `{ scenario, device, events, result, startScene? }` (план Э5, Э5-8); ничего не сохраняется | 200, 403, 404, 422 |
 *
 * Право — правка вопроса: `questions.manage` и управление темой вопроса. Ошибки сценария в архиве — не сбой запроса:
 * `200` с `ok: false` и перечнем, как у загрузки архива в ящике вопроса.
 */
import { Router, type Request, type Response } from "express";
import multer from "multer";
import { logger } from "../logger";
import { requirePermission } from "../middleware/auth";
import { asScenario, ScenarioReadError } from "@shared/sim/upgrade";
import {
  MAX_ARCHIVE_BYTES,
  ScenarioArchiveError,
  archiveFileName,
  buildScenarioArchive,
  importScenarioArchive,
} from "../services/sim/scenario-archive";
import {
  ScenarioDraftError,
  editableScenarioQuestion,
  publishScenarioDraft,
  readScenarioDraft,
  saveScenarioDraft,
  writeScenarioAutosave,
} from "../services/sim/scenario-draft";
import { RunProtocolError, buildRunProtocolBook } from "../services/sim/run-protocol";
import { storage } from "../storage";

const router = Router();

/** Answer a failure: a known one with its status, anything else as 500 with `fallback`. */
function fail(res: Response, error: unknown, fallback: string) {
  if (error instanceof ScenarioDraftError) {
    return res.status(error.status).json({ error: error.message, ...error.body });
  }
  logger.error(`${fallback}: ${(error as Error).message}`);
  return res.status(500).json({ error: fallback });
}

const userOf = (req: Request) => req.currentUser?.id ?? "";

router.get("/:id/scenario-draft", requirePermission("questions.manage"), async (req, res) => {
  try {
    const question = await editableScenarioQuestion(req, req.params.id);
    res.json(await readScenarioDraft(question));
  } catch (error) {
    fail(res, error, "Не удалось прочитать черновик сценария");
  }
});

router.put("/:id/scenario-draft", requirePermission("questions.manage"), async (req, res) => {
  try {
    const question = await editableScenarioQuestion(req, req.params.id);
    res.json(await saveScenarioDraft(question, req.body ?? {}, userOf(req)));
  } catch (error) {
    fail(res, error, "Не удалось сохранить черновик сценария");
  }
});

router.post("/:id/scenario-draft/publish", requirePermission("questions.manage"), async (req, res) => {
  try {
    const question = await editableScenarioQuestion(req, req.params.id);
    res.json(await publishScenarioDraft(question, req.body ?? {}));
  } catch (error) {
    fail(res, error, "Не удалось опубликовать сценарий");
  }
});

router.delete("/:id/scenario-draft", requirePermission("questions.manage"), async (req, res) => {
  try {
    const question = await editableScenarioQuestion(req, req.params.id);
    await storage.deleteScenarioDraft(question.id);
    res.status(204).end();
  } catch (error) {
    fail(res, error, "Не удалось вернуть опубликованную версию");
  }
});

router.put("/:id/scenario-draft/autosave", requirePermission("questions.manage"), async (req, res) => {
  try {
    const question = await editableScenarioQuestion(req, req.params.id);
    res.json(await writeScenarioAutosave(question, req.body ?? {}, userOf(req)));
  } catch (error) {
    fail(res, error, "Не удалось записать автокопию");
  }
});

router.delete("/:id/scenario-draft/autosave", requirePermission("questions.manage"), async (req, res) => {
  try {
    const question = await editableScenarioQuestion(req, req.params.id);
    await storage.clearScenarioAutosave(question.id);
    res.status(204).end();
  } catch (error) {
    fail(res, error, "Не удалось стереть автокопию");
  }
});

router.get("/:id/scenario-draft/archive", requirePermission("questions.manage"), async (req, res) => {
  try {
    const question = await editableScenarioQuestion(req, req.params.id);
    const { scenario: raw } = await readScenarioDraft(question);
    await sendArchive(res, raw);
  } catch (error) {
    fail(res, error, "Не удалось собрать архив сценария");
  }
});

/** Send a scenario as a ZIP archive named after its title. */
async function sendArchive(res: Response, raw: unknown) {
  let scenario;
  try {
    scenario = asScenario(raw as never);
  } catch (error) {
    if (error instanceof ScenarioReadError) return res.status(422).json({ error: error.message });
    throw error;
  }
  const archive = await buildScenarioArchive(scenario);
  res.setHeader("Content-Type", "application/zip");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="scenario.zip"; filename*=UTF-8''${encodeURIComponent(archiveFileName(scenario.meta.title))}`,
  );
  return res.send(archive);
}

router.post("/:id/scenario-draft/archive/build", requirePermission("questions.manage"), async (req, res) => {
  try {
    await editableScenarioQuestion(req, req.params.id);
    const raw = req.body?.scenario;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return res.status(422).json({ error: "Сценарий не передан" });
    await sendArchive(res, raw);
  } catch (error) {
    fail(res, error, "Не удалось собрать архив сценария");
  }
});

router.post("/:id/scenario-draft/run-protocol", requirePermission("questions.manage"), async (req, res) => {
  try {
    await editableScenarioQuestion(req, req.params.id);
    const { buffer, fileName } = await buildRunProtocolBook(req.body ?? {});
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="run-protocol.xlsx"; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    res.send(buffer);
  } catch (error) {
    if (error instanceof RunProtocolError) return res.status(error.status).json({ error: error.message });
    fail(res, error, "Не удалось выгрузить протокол");
  }
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_ARCHIVE_BYTES } });

router.post(
  "/:id/scenario-draft/archive",
  requirePermission("questions.manage"),
  (req: Request, res: Response, next) =>
    upload.single("file")(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
        return res.status(413).json({ error: `Архив больше ${MAX_ARCHIVE_BYTES / 1024 / 1024} МБ`, maxBytes: MAX_ARCHIVE_BYTES });
      }
      next(err);
    }),
  async (req: Request, res: Response) => {
    try {
      await editableScenarioQuestion(req, req.params.id);
      if (!req.file) return res.status(400).json({ error: "Файл не передан" });
      // The window takes the scenario as unsaved edits: the draft on the server does not change (Э2-10).
      const inspection = await importScenarioArchive(req.file.buffer, userOf(req));
      const { dataJson, ...report } = inspection;
      res.json(dataJson ? { ...report, scenario: dataJson.scenario } : report);
    } catch (error) {
      if (error instanceof ScenarioArchiveError) {
        return res.status(422).json({ error: error.message, ok: false, errors: [error.message], warnings: [] });
      }
      fail(res, error, "Не удалось прочитать архив сценария");
    }
  },
);

export default router;
