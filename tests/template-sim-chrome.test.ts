/**
 * @module tests/template-sim-chrome
 * @description «Сценарий в ИС», step П4в (П4в-9, П4в-11): what the web host's player draws its chrome from —
 * `readSimChrome` reads the template's own `sim.panel` / `sim.dialog` layouts and resolves the test's `sim.*`
 * labels; a template without them gives nothing, and the player keeps its built-in markup.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readSimChrome } from "../server/services/template-render";

const DEFAULT_DIR = path.resolve(__dirname, "../server/scorm/templates/default");

describe("readSimChrome", () => {
  it("default: оба макета и надписи теста поверх умолчаний; надписи итогов в ответ не попадают", () => {
    const sim = readSimChrome(DEFAULT_DIR, { labels: { "sim.panel.declare": { text: "Готово" }, "results.heading": { text: "Итог" } } });
    expect(sim.panel).toContain('data-action="sim-exit"');
    expect(sim.dialog).toContain("sim.dialog.buttons");
    expect(sim.labels?.["sim.panel.declare"]).toBe("Готово");
    expect(sim.labels?.["sim.rules.start"]).toBe("Старт");
    expect(Object.keys(sim.labels ?? {}).every((k) => k.startsWith("sim."))).toBe(true);
  });

  it("шаблон без макетов и надписей плеера — пусто, без запасного default", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sim-chrome-"));
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify({ id: "x", layouts: { question: "layouts/question.html" }, labels: [] }));
    expect(readSimChrome(dir, null)).toEqual({});
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
