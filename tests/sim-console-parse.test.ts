/**
 * @module tests/sim-console-parse
 *
 * The console line parser and the normalized form (`shared/sim/console/parse.ts`, `normalize.ts`) against
 * section 3.9 of the exchange format: words and quotes, commands and subcommands, mode lookup before syntax,
 * flags and arguments, the checks in contract order, the `pattern` fallback, usage and the player's messages.
 */
import { describe, expect, it } from "vitest";
import type { ConsoleDef } from "@shared/sim/contract";
import { parseLine, splitWords, usageLines, type FailedLine, type ParsedLine } from "@shared/sim/console/parse";
import { consoleLanguage } from "@shared/sim/console/messages";
import { quoteWord } from "@shared/sim/console/normalize";

const regex = (value: string) => ({ answerKind: "text" as const, join: "any" as const, rules: [{ kind: "text" as const, match: "regex" as const, value }] });

const def: ConsoleDef = {
  id: "shell",
  modes: [{ id: "user", title: "Пользователь", start: true }],
  commands: [
    {
      id: "ls", name: "ls", aliases: ["dir"], summary: "Список файлов",
      flags: [{ id: "long", short: "l" }, { id: "all", short: "a", long: "all" }],
      args: [{ id: "path", title: "<путь>" }],
    },
    {
      id: "journalctl", name: "journalctl", summary: "Журнал службы",
      flags: [
        { id: "unit", short: "u", long: "unit", value: true, choices: ["sed-mail", "sed-web"], required: true },
        { id: "lines", short: "n", long: "lines", value: true, rule: regex("^[0-9]{1,3}$") },
        { id: "follow", short: "f", long: "follow" },
        { id: "quiet", short: "q" },
      ],
      conflicts: [["follow", "quiet"]],
    },
    {
      id: "git", name: "git",
      flags: [{ id: "version", long: "version" }],
      sub: [{
        id: "commit", name: "commit",
        flags: [{ id: "message", short: "m", value: true, required: ["commit"] }],
      }],
    },
    { id: "echo", name: "echo", args: [{ id: "text", rest: true, capture: "lastEcho" }] },
    { id: "hostname", name: "hostname", args: [{ id: "name", title: "<имя>", required: true, rule: regex("^[a-z][a-z0-9-]*$"), capture: "host" }] },
    { id: "ip", name: "ip", pattern: "ip address (?<address>\\S+)", capture: { address: "ipAddress" } },
  ],
};

const ok = (line: string, d: ConsoleDef = def, resolve?: (a: string) => string | null): ParsedLine => {
  const r = parseLine(d, line, { resolve });
  if (!r.ok) throw new Error(`${line}: ${r.error} ${r.output.join(" | ")}`);
  return r;
};
const bad = (line: string, d: ConsoleDef = def, resolve?: (a: string) => string | null): FailedLine => {
  const r = parseLine(d, line, { resolve });
  if (r.ok) throw new Error(`${line}: parsed`);
  return r;
};

describe("splitWords", () => {
  it("splits on whitespace and keeps quoted groups", () => {
    expect(splitWords(`  echo "a b"  'c "d"' e\\ f `).map((w) => w.text)).toEqual(["echo", "a b", 'c "d"', "e f"]);
  });
  it("escapes inside double quotes only before a quote or a backslash", () => {
    expect(splitWords(`"a\\"b" "c\\d"`).map((w) => w.text)).toEqual(['a"b', "c\\d"]);
  });
  it("keeps an empty quoted word and closes an unclosed quote at the end", () => {
    expect(splitWords(`a "" 'b c`).map((w) => w.text)).toEqual(["a", "", "b c"]);
  });
});

describe("parseLine: commands", () => {
  it("reports an unknown command with the word", () => {
    const r = bad("cat /etc/hosts");
    expect(r.error).toBe("unknown");
    expect(r.output).toEqual(["cat: команда не найдена"]);
  });
  it("finds a command by an alias and a subcommand by its name", () => {
    expect(ok("dir").command).toBe("ls");
    const g = ok('git commit -m "first"');
    expect(g.command).toBe("git/commit");
    expect(g.values.get("message")).toBe("first");
  });
  it("is case-sensitive by default and not when the console says so", () => {
    expect(bad("LS").error).toBe("unknown");
    const ci: ConsoleDef = { ...def, caseSensitive: false };
    const r = ok("LS -L", ci);
    expect(r.command).toBe("ls");
    expect(r.flags.has("long")).toBe(true);
    expect(r.normalized).toBe("ls -l");
  });
  it("checks the mode before the syntax: an unavailable command prints no usage", () => {
    const r = bad("journalctl --bogus", def, () => null);
    expect(r.error).toBe("unavailable");
    expect(r.output).toEqual(["journalctl: команда недоступна в этом режиме"]);
    expect(bad("ls", { ...def, unavailable: "Нет доступа" }, () => null).output).toEqual(["Нет доступа"]);
  });
  it("returns the mode entry the resolver names", () => {
    expect(ok("git commit -m x", def, (a) => (a === "git/commit" ? "git" : a)).entry).toBe("git");
  });
});

describe("parseLine: flags and arguments", () => {
  it("clusters short flags and reads equivalent spellings alike", () => {
    const forms = ["ls -la /tmp", "ls -a -l /tmp", "ls --all -l /tmp", "ls -l /tmp --all"];
    for (const f of forms) {
      const r = ok(f);
      expect([...r.flags].sort()).toEqual(["all", "long"]);
      expect(r.values.get("path")).toBe("/tmp");
      expect(r.normalized).toBe("ls -l -a /tmp");
    }
  });
  it("takes a flag value from the cluster, the next word or after =", () => {
    for (const f of ["journalctl -u sed-web -n5", "journalctl -u sed-web -n 5", "journalctl --unit=sed-web --lines 5", "journalctl -fu sed-web -n 5"]) {
      const r = ok(f);
      expect(r.values.get("unit")).toBe("sed-web");
      if (f.startsWith("journalctl -fu")) expect(r.normalized).toBe("journalctl -u sed-web -n 5 -f");
      else expect(r.normalized).toBe("journalctl -u sed-web -n 5");
    }
  });
  it("ends the flags at a lone --", () => {
    const r = ok("ls -- -a");
    expect(r.flags.size).toBe(0);
    expect(r.values.get("path")).toBe("-a");
    expect(r.normalized).toBe("ls -a");
  });
  it("lets rest take the rest of the line and captures it", () => {
    const r = ok("echo hello   big world");
    expect(r.values.get("text")).toBe("hello big world");
    expect(r.captures).toEqual([["lastEcho", "hello big world"]]);
  });
  it("ignores words past the last argument", () => {
    expect(ok("ls /tmp /var").values.get("path")).toBe("/tmp");
  });
  it("captures an argument into a field", () => {
    expect(ok("hostname core-1").captures).toEqual([["host", "core-1"]]);
  });
  it("applies the command's flags to its subcommand", () => {
    expect(ok("git --version").flags.has("version")).toBe(true);
  });
});

describe("parseLine: errors in contract order", () => {
  it("unknown flag, with usage", () => {
    const r = bad("ls -z");
    expect(r.error).toBe("unknownFlag");
    expect(r.output[0]).toBe("ls: неизвестный флаг -z");
    expect(r.output[1]).toBe("Список файлов");
    expect(bad("ls --all=yes").error).toBe("unknownFlag");
  });
  it("missing flag value and missing required items", () => {
    expect(bad("journalctl -u").error).toBe("missingArg");
    expect(bad("journalctl -n 5").output[0]).toBe("journalctl: не указан обязательный флаг -u");
    expect(bad("hostname").output[0]).toBe("hostname: не указан обязательный аргумент <имя>");
    expect(bad("git commit").error).toBe("missingArg");
    expect(ok("git").command).toBe("git");
  });
  it("bad choice, then the rule, then conflicts", () => {
    expect(bad("journalctl -u sed-db").error).toBe("badChoice");
    expect(bad("journalctl -u sed-db -n 99999 -f -q").error).toBe("badChoice");
    expect(bad("journalctl -u sed-web -n 99999 -f -q").error).toBe("ruleFailed");
    const c = bad("journalctl -u sed-web -f -q");
    expect(c.error).toBe("conflict");
    expect(c.output[0]).toBe("journalctl: флаги -f и -q нельзя указывать вместе");
    expect(bad("hostname 1core").error).toBe("ruleFailed");
  });
});

describe("parseLine: pattern", () => {
  it("matches the whole line and captures named groups", () => {
    const r = ok("ip address 10.0.0.1/24");
    expect(r.values.get("address")).toBe("10.0.0.1/24");
    expect(r.captures).toEqual([["ipAddress", "10.0.0.1/24"]]);
    expect(r.normalized).toBe("ip address 10.0.0.1/24");
  });
  it("fails with ruleFailed when the line does not match", () => {
    const r = bad("ip route");
    expect(r.error).toBe("ruleFailed");
    expect(r.output[0]).toBe("ip: строка не подходит по правилу");
  });
});

describe("usage and language", () => {
  it("prints the summary, the usage line and a row per flag", () => {
    const jc = def.commands!.find((c) => c.id === "journalctl")!;
    expect(usageLines([jc])).toEqual([
      "Журнал службы",
      "Использование: journalctl -u <значение> [-n <значение>] [-f] [-q]",
      "  -u, --unit <значение>    sed-mail | sed-web",
      "  -n, --lines <значение>",
      "  -f, --follow",
      "  -q",
    ]);
  });
  it("speaks English when the scenario does", () => {
    expect(consoleLanguage("en-US")).toBe("en");
    expect(consoleLanguage("ru")).toBe("ru");
    expect(consoleLanguage(undefined)).toBe("ru");
    const r = parseLine(def, "cat", { language: "en" });
    expect(!r.ok && r.output).toEqual(["cat: command not found"]);
  });
  it("quotes a word with a space, a quote or nothing", () => {
    expect([quoteWord("a"), quoteWord("a b"), quoteWord(""), quoteWord('a"b')]).toEqual(["a", '"a b"', '""', '"a\\"b"']);
    expect(ok('git commit -m "first commit"').normalized).toBe('git commit -m "first commit"');
  });
});
