/**
 * @module tests/helpers/sim-example
 * @description The reference scenario «Регистрация входящего письма» of contract version 3 for the
 * tests: the full example as the format describes it, and its stage Э1 cut (PLAN_sim_e1_model.md,
 * Э1-17) — without menus, focus and the route «Меню «Файл»»: the smaller model the stage Э1 tests
 * and the search comparisons keep using.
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

/** The example without the fields of stage Э6: menus, focus and the menu route (Э1-17). */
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

/** Properties whose string values name a scene, a zone, a key binding or a route. */
const REFERENCES = new Set(["id", "start", "goto", "scene", "zone", "key", "default", "initial", "from", "to", "show", "hide", "order", "on"]);

/**
 * The full example with a second device «Ноутбук» (custom, 1600 × 1000 at DPR 1.2): its stage is
 * 1920 × 1200 too, so it reuses the same images. Ids of scenes, zones, key bindings and routes are
 * unique across the whole scenario, so the copy renames them with the suffix `-l`. The documented
 * example stays single-device; the second device lives here, for the device tests (PLAN_sim_e6_model.md,
 * task 8).
 */
export function exampleTwoDevices(): Scenario {
  const s = exampleFull();
  const first = s.variants[0];
  const ids = new Set<string>();
  for (const sc of first.scenes) {
    ids.add(sc.id);
    for (const z of sc.zones ?? []) ids.add(z.id);
    for (const k of sc.keys ?? []) ids.add(k.id);
  }
  for (const r of first.routes ?? []) ids.add(r.id);
  const rename = (v: string): string => {
    const at = v.indexOf(":");
    const base = at >= 0 ? v.slice(at + 1) : v;
    return ids.has(base) ? `${v}-l` : v;
  };
  const walk = (node: unknown, ref: boolean): unknown => {
    if (typeof node === "string") return ref ? rename(node) : node;
    if (Array.isArray(node)) return node.map((x) => walk(x, ref));
    if (node && typeof node === "object") {
      return Object.fromEntries(Object.entries(node).map(([k, x]) => [k, walk(x, REFERENCES.has(k))]));
    }
    return node;
  };
  const second = walk(structuredClone(first), false) as Scenario["variants"][number];
  Object.assign(second, { id: "laptop", title: "Ноутбук", preset: "custom", screen: { w: 1600, h: 1000 }, dpr: 1.2 });
  // A menu is described once, but a «goto» names a scene of one device: the copy overrides the items
  // that go somewhere with the same reactions renamed.
  for (const sc of second.scenes) {
    for (const place of sc.menus ?? []) {
      const override: Record<string, unknown> = {};
      const tree = [place.menu, ...(place.levels ?? []).map((l) => s.menus!.find((m) => m.items.some((i) => i.id === l.item && i.submenu))?.items.find((i) => i.id === l.item)?.submenu)];
      for (const def of (s.menus ?? []).filter((m) => tree.includes(m.id))) {
        for (const item of def.items) {
          if (item.branches || item.otherwise) override[item.id] = walk(Object.fromEntries(Object.entries({ branches: item.branches, otherwise: item.otherwise }).filter(([, x]) => x !== undefined)), false);
        }
      }
      if (Object.keys(override).length) place.override = override as never;
    }
  }
  s.variants.push(second);
  return s;
}
