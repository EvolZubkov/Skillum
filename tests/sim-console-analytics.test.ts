/**
 * @module tests/sim-console-analytics
 * @description Wrong console lines in «Типичные ошибки» of the scenario analytics (stage К1, PLAN_sim_console_k1.md,
 * task 8; decisions 133 and 136; `server/services/analytics/simulation-stats.ts`): rows by console and normalized line
 * — the normalized form comes from parsing the protocol's line again, a line that did not parse normalized as far as
 * it parsed — with the lines as typed and the number of participants under each row; commands unavailable in the
 * mode are rows too; answers to secret prompts appear nowhere.
 */
import { describe, expect, it } from "vitest";
import { createRun } from "@shared/sim/engine";
import { normalizeUnparsed } from "@shared/sim/console/parse";
import { buildSimulationStats, type SimFact } from "../server/services/analytics/simulation-stats";
import { router, withConsole } from "./helpers/sim-console";

const scenario = withConsole();

/** A run of the given console lines, ended by «Выйти досрочно». */
function lines(...typed: string[]): unknown {
  const run = createRun(scenario, { now: () => 0 });
  for (const l of typed) run.sendLine("router", l);
  run.exit();
  return run.result();
}

const fact = (answer: unknown, participant: string): SimFact => ({ answer, earnedPoints: null, possiblePoints: null, latencyMs: null, participant });

describe("нормализация неразобранной строки", () => {
  it("пробелы сжаты; узнанная команда — имена словаря, флаги по объявлению, чужие слова как набраны", () => {
    const def = router();
    expect(normalizeUnparsed(def, "foo   bar")).toBe("foo bar");
    // Case-insensitive console: an unknown command name joins its lowercase twin, its words do not change.
    expect(normalizeUnparsed(def, "FOO   Bar")).toBe("foo Bar");
    expect(normalizeUnparsed({ ...def, caseSensitive: true }, "FOO Bar")).toBe("FOO Bar");
    expect(normalizeUnparsed(def, "LS  -n   7")).toBe("ls -n 7");
    expect(normalizeUnparsed(def, "ls -n7 --all")).toBe("ls -a -n 7");
    expect(normalizeUnparsed(def, "ls -x -n 7 /tmp")).toBe("ls -n 7 -x /tmp");
  });
});

describe("«Неверная команда» в «Типичных ошибках»", () => {
  const stats = buildSimulationStats(scenario, [
    fact(lines("ls -n 7", "foo bar"), "anna"),
    fact(lines("ls  -n   7", "configure terminal"), "boris"),
    fact(lines("LS -n 7"), "anna"),
    fact(lines("enable", "секрет-123", "ls -n 7"), "vera"),
  ]);
  const commands = stats.errors.filter((e) => e.kind === "command");

  it("ряды — по консоли и нормализованной строке; доля — по прогонам", () => {
    const ls = commands.find((e) => e.text === "ls -n 7")!;
    expect(ls).toMatchObject({ runs: 4, where: "консоль «Консоль маршрутизатора» · Рабочий стол" });
    expect(commands.map((e) => e.text).sort()).toEqual(["configure terminal", "foo bar", "ls -n 7"]);
  });

  it("раскрытие — строки, как набрали, с числом участников; один участник в двух прогонах — один", () => {
    const ls = commands.find((e) => e.text === "ls -n 7")!;
    expect(ls.lines).toEqual([
      { line: "ls -n 7", participants: 2 },
      { line: "ls  -n   7", participants: 1 },
      { line: "LS -n 7", participants: 1 },
    ]);
  });

  it("недоступная в режиме команда — тоже ряд; ответ на скрытый запрос нигде не виден", () => {
    expect(commands.some((e) => e.text === "configure terminal")).toBe(true);
    expect(JSON.stringify(stats)).not.toContain("секрет-123");
  });
});
