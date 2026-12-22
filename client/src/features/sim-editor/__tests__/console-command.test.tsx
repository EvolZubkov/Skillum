/**
 * @module features/sim-editor/__tests__/console-command
 * @description Stage К2, task 4 (PLAN_sim_console_k2.md): a dictionary command of a console — the names, the flags
 * with a value from a list or by a rule, the arguments with a rule, a capture and the rest of the line, the pairs of
 * incompatible flags, the subcommands, and the fallback parse by a regular expression with its groups and the probe on
 * an example (cards 17.3–17.5).
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { Scenario } from "@shared/sim/contract";
import { withConsole } from "../../../../../tests/helpers/sim-console";
import { commandAt, consoleOf, setCommandParse } from "../document/consoles";
import type { Selection } from "../document/selection";
import {
  argInner, argName, argSubtitle, argTitleOf, captureOptions, flagName, flagSubtitle, flagValueMode, pairsSubtitle, patternError,
  patternGroups, patternProbe,
} from "../console/console-model";
import { CommandPanel } from "../console/command-panel";
import { inspectorHead } from "../inspector/inspector";

const router = (s: Scenario) => consoleOf(s, "router")!;
const cmd = (s: Scenario, path: string) => commandAt(router(s), path)!;

/** Renders the panel of a command; `apply` runs the change on the scenario and keeps the result. */
function mount(s: Scenario, path: string) {
  const out = { scenario: s, labels: [] as string[], merges: [] as (string | undefined)[], selected: [] as Selection[], subs: 0 };
  const apply = (label: string, run: (d: Scenario) => Scenario | null, merge?: string) => {
    const r = run(out.scenario);
    out.labels.push(label);
    out.merges.push(merge);
    if (r) out.scenario = r;
  };
  const view = render(
    <CommandPanel scenario={s} console={router(s)} path={path} apply={apply} onSelect={(x) => out.selected.push(x)} onAddSub={() => { out.subs += 1; }} />,
  );
  /** Renders again over the changed scenario, as the window does after an edit. */
  const again = () => view.rerender(
    <CommandPanel scenario={out.scenario} console={router(out.scenario)} path={path} apply={apply} onSelect={(x) => out.selected.push(x)} onAddSub={() => { out.subs += 1; }} />,
  );
  return { out, again };
}

/** Commits a text field as leaving it does. */
const commit = (label: string, value: string, scope: HTMLElement = document.body) => {
  const input = within(scope).getAllByRole("textbox", { name: label })[0] as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
};

describe("К2, task 4: switching the parse of a command", () => {
  it("to an expression: the flags, arguments and pairs go with their conditions; the expression starts as the name", () => {
    const s = withConsole();
    const next = setCommandParse(s, "router", "ls", "pattern")!;
    expect(cmd(next, "ls")).toEqual({ id: "ls", name: "ls", pattern: "^ls$" });
    expect(setCommandParse(s, "router", "configure", "pattern")).toBeNull();
    expect(setCommandParse(s, "router", "configure/terminal", "pattern")).toBeNull();
    expect(setCommandParse(next, "router", "ls", "pattern")).toBeNull();
  });

  it("back to words: the expression and its captures go, and the conditions on its groups", () => {
    const s = withConsole((x) => {
      router(x).modes[0].commands!.push({ command: "ping", branches: [{ when: { arg: "host", check: { answerKind: "text", join: "any", rules: [] } }, effects: [] }] });
    });
    const next = setCommandParse(s, "router", "ping", "words")!;
    expect(cmd(next, "ping")).toEqual({ id: "ping", name: "ping" });
    const mc = router(next).modes[0].commands!.find((m) => m.command === "ping")!;
    // The emptied condition stays as «no condition chosen» for the checks, as every deletion of the editor leaves it.
    expect(mc.branches![0].when).toEqual({ all: [] });
  });
});

describe("К2, task 4: the model of a command", () => {
  it("the names and subtitles of flags and arguments", () => {
    const ls = cmd(withConsole(), "ls");
    expect(ls.flags!.map(flagName)).toEqual(["-a, --all", "-n"]);
    expect(flagName({ id: "f" })).toBe("флаг без имени");
    expect(ls.flags!.map(flagSubtitle)).toEqual(["без значения", "из списка"]);
    expect(flagSubtitle({ id: "f", value: true, required: true })).toBe("любое значение · обязательный");
    expect(flagSubtitle({ id: "f", value: true, rule: { answerKind: "text", join: "any", rules: [] } })).toBe("по правилу");
    expect(flagValueMode(ls.flags![1])).toBe("list");
    const s = withConsole();
    const arg = { id: "a", title: "<служба>", required: true, capture: "hostname", rest: true };
    expect([argName(arg), argInner(arg), argTitleOf(" служба "), argTitleOf("")]).toEqual(["<служба>", "служба", "<служба>", undefined]);
    expect(argName({ id: "x" })).toBe("<x>");
    expect(argSubtitle(s, arg)).toBe("обязательный · пишет в «Имя устройства» · остаток строки");
    expect(argSubtitle(s, { id: "x" })).toBe("необязательный");
    expect(captureOptions(s)[0]).toEqual({ value: "", label: "Не записывать" });
    expect(captureOptions(s).some((o) => o.value === "hostname")).toBe(true);
    expect([pairsSubtitle(1), pairsSubtitle(3), pairsSubtitle(0)]).toEqual(["1 пара", "3 пары", ""]);
  });

  it("the groups of an expression, its errors and the probe on an example", () => {
    const re = "^ping (?<host>[a-z0-9.-]+)(?: -c (?<count>\\d{1,2}))?(?<=\\d|[a-z])$";
    expect(patternGroups(re)).toEqual(["host", "count"]);
    expect(patternError("(")).toBe("Выражение не разбирается");
    expect(patternError(re)).toBeNull();
    const c = router(withConsole());
    expect(patternProbe(c, re, "ping mail.sed.local -c 3")).toEqual({ state: "match", groups: [["host", "mail.sed.local"], ["count", "3"]] });
    expect(patternProbe(c, re, "PING mail")).toEqual({ state: "match", groups: [["host", "mail"], ["count", ""]] });
    expect(patternProbe({ ...c, caseSensitive: true }, re, "PING mail").state).toBe("miss");
    expect(patternProbe(c, re, "  ").state).toBe("empty");
    expect(patternProbe(c, "(", "x").state).toBe("bad");
  });

  it("the head: a command and a subcommand by name, monospace, with the kind icon", () => {
    const s = withConsole();
    expect(inspectorHead(s, { kind: "consoleCommand", console: "router", command: "ls" }))
      .toEqual({ parent: "Консоль маршрутизатора › Команда", title: "ls", mono: true, icon: "terminal" });
    expect(inspectorHead(s, { kind: "consoleCommand", console: "router", command: "configure/terminal" }))
      .toEqual({ parent: "Консоль маршрутизатора › configure › Подкоманда", title: "terminal", mono: true, icon: "terminal" });
    expect(inspectorHead(s, { kind: "consoleCommand", console: "router", command: "ping" }).icon).toBe("regex");
  });
});

describe("К2, task 4: the panel", () => {
  it("«Основное»: a name with spaces is refused, other names and the description are written", () => {
    const { out } = mount(withConsole(), "interface");
    commit("Имя", "int face");
    expect(screen.getByText("Имя — одно слово, без пробелов")).toBeTruthy();
    commit("Описание", "Интерфейс");
    expect(cmd(out.scenario, "interface").summary).toBe("Интерфейс");
    const names = screen.getByRole("combobox", { name: "Другие имена" });
    fireEvent.change(names, { target: { value: "if" } });
    fireEvent.keyDown(names, { key: "Enter" });
    expect(cmd(out.scenario, "interface").aliases).toEqual(["int", "if"]);
    const chip = [...document.querySelectorAll(".ou-combo__chip")].find((x) => x.textContent === "int")!;
    fireEvent.click(chip.querySelector(".ou-combo__chip-x")!);
    expect(cmd(out.scenario, "interface").aliases).toBeUndefined();
  });

  it("«Флаги»: names, a value from a list, required; «Добавить флаг» and «Убрать флаг»", () => {
    const { out, again } = mount(withConsole(), "ls");
    const flag = () => cmd(out.scenario, "ls").flags![0];
    commit("Короткий", "-ab");
    expect(screen.getByText("Одна буква или цифра")).toBeTruthy();
    commit("Длинный", "--every");
    expect(flag().long).toBe("every");
    fireEvent.click(screen.getAllByRole("checkbox", { name: /^Со значением/ })[0]);
    again();
    expect(flag().value).toBe(true);
    fireEvent.click(screen.getAllByRole("button", { name: "Из списка" })[0]);
    expect(flag().choices).toEqual([]);
    again();
    fireEvent.click(screen.getAllByRole("button", { name: "По правилу" })[0]);
    expect(flag()).toMatchObject({ rule: { rules: [] } });
    expect(flag().choices).toBeUndefined();
    again();
    fireEvent.click(screen.getAllByRole("checkbox", { name: /^Обязательный/ })[0]);
    expect(flag().required).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Добавить флаг" }));
    expect(cmd(out.scenario, "ls").flags).toHaveLength(3);
    again();
    fireEvent.click(screen.getAllByRole("button", { name: "Убрать флаг" })[0]);
    expect(cmd(out.scenario, "ls").flags!.map((f) => f.id)).toEqual(["count", "flag-1"]);
    expect(cmd(out.scenario, "ls").conflicts).toBeUndefined();
  });

  it("«Аргументы»: the name in usage, the field it writes into, the rest of the line on the last only", () => {
    const { out, again } = mount(withConsole(), "ip/address");
    const args = () => cmd(out.scenario, "ip/address").args!;
    commit("Имя в справке", "адрес");
    expect(args()[0].title).toBe("<адрес>");
    again();
    const rest = screen.getAllByRole("checkbox", { name: /^Забирает остаток строки/ });
    expect((rest[0] as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(rest[1]);
    expect(args()[1].rest).toBe(true);
    expect(screen.getByText("Адрес подкоманды в условиях и вехах — ip/address")).toBeTruthy();
  });

  it("«Несовместимые флаги»: «Убрать пару»; «Добавить пару» waits for two flags", () => {
    const { out } = mount(withConsole(), "ls");
    expect(screen.getByText("1 пара")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Убрать пару" }));
    expect(cmd(out.scenario, "ls").conflicts).toBeUndefined();
    const { out: one } = mount(withConsole(), "enable");
    expect(one.labels).toEqual([]);
    expect(screen.getAllByRole("button", { name: "Добавить пару" }).some((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  });

  it("«Подкоманды»: a row opens its subcommand, «Добавить подкоманду» asks the window; no expression with subcommands", () => {
    const { out } = mount(withConsole(), "configure");
    fireEvent.click(screen.getByRole("button", { name: "terminal" }));
    expect(out.selected.at(-1)).toEqual({ kind: "consoleCommand", console: "router", command: "configure/terminal" });
    fireEvent.click(screen.getByRole("button", { name: "Добавить подкоманду" }));
    expect(out.subs).toBe(1);
    expect((screen.getByRole("button", { name: "Регулярное выражение" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("an expression: the groups write into fields, a wrong expression is refused, the example is checked at once", () => {
    const { out, again } = mount(withConsole(), "ping");
    commit("Выражение", "(");
    expect(screen.getByText("Выражение не разбирается")).toBeTruthy();
    commit("Выражение", "^ping (?<host>\\S+)(?: -c (?<count>\\d+))?$");
    again();
    expect(screen.getByText("2 из выражения")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Строка для проверки"), { target: { value: "ping mail -c 3" } });
    expect(screen.getByText("совпало")).toBeTruthy();
    expect(screen.getByText("mail")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Строка для проверки"), { target: { value: "pong" } });
    expect(screen.getByText("не совпало")).toBeTruthy();
    expect(out.labels).toContain("Изменить выражение");
  });

  it("switching to an expression goes through one undoable edit", () => {
    const { out } = mount(withConsole(), "ls");
    fireEvent.click(screen.getByRole("button", { name: "Регулярное выражение" }));
    expect(out.labels.at(-1)).toBe("Разбирать команду выражением");
    expect(cmd(out.scenario, "ls").pattern).toBe("^ls$");
  });

  it("a rule is typed as one merged edit", () => {
    const s = withConsole((x) => { cmd(x, "interface").args![0].rule = { answerKind: "text", join: "any", rules: [{ kind: "text", match: "regex", value: "^eth" }] }; });
    const { out } = mount(s, "interface");
    const input = screen.getAllByDisplayValue("^eth")[0] as HTMLInputElement;
    fireEvent.change(input, { target: { value: "^eth[01]$" } });
    expect(out.merges.at(-1)).toBe("arg-rule:interface:name");
    expect(cmd(out.scenario, "interface").args![0].rule).toMatchObject({ rules: [{ value: "^eth[01]$" }] });
    vi.restoreAllMocks();
  });
});
