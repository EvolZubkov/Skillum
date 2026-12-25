/**
 * @module tests/deploy-image-sim-recorder
 * @description Packaging contract of the pass recorder the scenario editor hands out (plan of the recording import,
 * decision 9; card 19.59). `GET /api/sim-recorder` reads `server/assets/sim-recorder/` from disk at runtime, so the
 * folder must reach the image: the Dockerfile copies it, and the build context, which excludes `server/*` and every
 * `*.zip`, re-includes it together with the Windows archive. A manifest, when there is one, must describe the files
 * next to it exactly — a missing file or a wrong digest is a defect of the build, caught here and not by an author.
 * The checks are static: no Docker daemon is needed.
 */
import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkRecorderManifest } from "../server/services/sim-recorder";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = path.join(ROOT, "server", "assets", "sim-recorder");

/** The meaningful lines of `.dockerignore`, in order. */
function ignoreLines(): string[] {
  return readFileSync(path.join(ROOT, "docker", ".dockerignore"), "utf8")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
}

describe("рекордер прохода в прод-сборке", () => {
  it("Dockerfile копирует server/assets/sim-recorder в образ", () => {
    const dockerfile = readFileSync(path.join(ROOT, "docker", "Dockerfile"), "utf8");
    expect(dockerfile).toMatch(/^COPY[^\n]*\sserver\/assets\/sim-recorder\s+\.\/server\/assets\/sim-recorder\s*$/m);
  });

  it("контекст сборки возвращает папку рекордера и его архив для Windows", () => {
    const lines = ignoreLines();
    for (const rule of ["!server/assets", "server/assets/*", "!server/assets/sim-recorder"]) {
      expect(lines).toContain(rule);
    }
    // A later rule wins: the re-inclusion of the archive must come after the blanket `*.zip`.
    expect(lines.lastIndexOf("!server/assets/sim-recorder/*.zip")).toBeGreaterThan(lines.indexOf("*.zip"));
  });

  it("папка есть в репозитории, а манифест, если он есть, точно описывает файлы рядом", () => {
    expect(existsSync(ASSETS)).toBe(true);
    const file = path.join(ASSETS, "manifest.json");
    if (!existsSync(file)) return; // the recorder is not part of this build yet: the routes answer 404
    const checked = checkRecorderManifest(JSON.parse(readFileSync(file, "utf8")));
    expect(checked.ok, checked.ok ? "" : checked.problem).toBe(true);
    if (!checked.ok) return;
    for (const f of checked.manifest.files) {
      const abs = path.join(ASSETS, f.name);
      expect(existsSync(abs), f.name).toBe(true);
      expect(statSync(abs).size, f.name).toBe(f.size);
      expect(createHash("sha256").update(readFileSync(abs)).digest("hex"), f.name).toBe(f.sha256);
    }
    expect(checked.manifest.files.map((f) => f.kind)).toEqual(["windows", "pyz", "desktop"]);
  });
});
