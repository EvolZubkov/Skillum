/**
 * @module tests/helpers/sim-example
 * @description The reference scenario «Регистрация входящего письма» of contract version 3 for the
 * tests: the full example as the format describes it, and its stage Э1 cut (PLAN_sim_e1_model.md,
 * Э1-17) — without menus, focus and the route «Меню «Файл»», which the checks of stage Э1 refuse.
 * Every call returns a fresh copy, so a test may change it freely.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Scenario } from "@shared/sim/contract";

/** Path of the reference example, relative to the repository root. */
export const EXAMPLE_PATH = "docs/specs/sim-scenario/example/scenario.json";

const raw = readFileSync(resolve(process.cwd(), EXAMPLE_PATH), "utf8");

/** The full example, as the format describes it. */
export function exampleFull(): Scenario {
  return JSON.parse(raw) as Scenario;
}

/** The example without the fields of stage Э6 (Э1-17). */
export function exampleE1(): Scenario {
  const s = exampleFull();
  delete s.menus;
  if (s.look) delete s.look.focusRing;
  for (const v of s.variants) {
    for (const sc of v.scenes) {
      delete sc.menus;
      delete sc.focus;
      for (const z of sc.zones ?? []) delete z.focusMedia;
    }
    v.routes = (v.routes ?? []).filter((r) => !r.milestones.some((m) => typeof m.on === "object" && "menu" in m.on));
  }
  return s;
}

/** What the archive reader would report for the scenario's images: every file present and sound. */
export function archiveFilesOf(s: Scenario): Map<string, { path: string; byteSize: number; format: "png"; width: number; height: number }> {
  return new Map(s.media.map((m) => [m.file, { path: m.file, byteSize: 50_000, format: "png" as const, width: m.w, height: m.h }]));
}
