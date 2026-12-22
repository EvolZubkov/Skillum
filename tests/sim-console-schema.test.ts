/**
 * @module tests/sim-console-schema
 * @description The shape of a console in scenario contract version 3 (stage К1, PLAN_sim_console_k1.md, task 1):
 * `scenario.schema.json` takes a console with its dictionary, modes, commands of every mode, a console place on a
 * scene and the console reactions and conditions (exchange-format.md, sections 3.9, 5.6, 6.1, 6.2, 9), and rejects
 * what the format does not describe. The model checks of consoles are task 4.
 */
import { describe, it, expect } from "vitest";
import { validateScenario } from "@shared/sim/validate";
import type { Scenario } from "@shared/sim/contract";
import { archiveFilesOf } from "./helpers/sim-example";
import { rule, withConsole } from "./helpers/sim-console";

const schemaErrors = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) }).errors;

describe("консоль в схеме сценария", () => {
  it("описание консоли, режимы, место на сцене, реакции и условия консоли принимаются", () => {
    const errors = schemaErrors(withConsole());
    expect(errors.filter((e) => /не описано форматом|недопусти|ожидается|не по шаблону|нет обязательного/.test(e))).toEqual([]);
  });

  it("цель читает режим консоли, веха стоит на команде консоли", () => {
    const errors = schemaErrors(withConsole((s) => {
      s.goal!.checks.push({ title: "Вышел из настройки", when: { console: "router", mode: "priv" } });
      const v = s.variants[0];
      v.routes = [...(v.routes ?? []), { id: "cli", title: "Через консоль", rating: 1, milestones: [{ id: "c1", on: { console: "router", command: "interface", mode: "config" }, when: { arg: "name", check: rule("^eth0$") } }] }];
    }));
    expect(errors.filter((e) => /не описано форматом|недопусти|ожидается|не по шаблону|нет обязательного/.test(e))).toEqual([]);
    // The checks walk every route: the goal on the console mode makes the optimum search cross the console with the
    // whole Э1 flow of the scene (PLAN_sim_console_k1.md, section 5.7, note 1).
  }, 30_000);

  it("неизвестное поле консоли, неверный вид дополнения и консоль без режимов — ошибки схемы", () => {
    const unknown = schemaErrors(withConsole((s) => { (s.consoles![0] as unknown as Record<string, unknown>).shell = "bash"; }));
    expect(unknown.some((e) => e.includes("поле «shell» не описано форматом"))).toBe(true);
    const completion = schemaErrors(withConsole((s) => { (s.consoles![0] as unknown as Record<string, unknown>).completion = "everything"; }));
    expect(completion.some((e) => e.includes("«everything» недопустимо"))).toBe(true);
    const noModes = schemaErrors(withConsole((s) => { s.consoles![0].modes = []; }));
    expect(noModes.some((e) => e.includes("нужно не меньше 1"))).toBe(true);
  });

  it("место консоли без рамки и очистка чужого объекта — ошибки схемы", () => {
    const noFrame = schemaErrors(withConsole((s) => {
      const start = s.variants[0].scenes.find((x) => x.id === s.variants[0].start)!;
      start.consoles = [{ console: "router" } as never];
    }));
    expect(noFrame.some((e) => e.includes("нет обязательного поля «w»"))).toBe(true);
    const clear = schemaErrors(withConsole((s) => { s.consoles![0].everywhere = [{ command: "clear", branches: [{ effects: [{ clear: "menu:file" }] }] }]; }));
    expect(clear.some((e) => e.includes("«menu:file»"))).toBe(true);
  });
});
