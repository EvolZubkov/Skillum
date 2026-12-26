/**
 * @module tests/sim-console-validate
 * @description The model checks of consoles (stage К1, PLAN_sim_console_k1.md, task 4; exchange-format.md,
 * section 11): the dictionary, the modes and their commands, templates and line conditions, prompts, console places
 * and the scene graph, the two-device `goto`, and the warnings — a mode nothing leads to, a command no mode offers, a
 * command in a mode and in every mode, attributes of the system nobody writes or reads.
 */
import { describe, expect, it } from "vitest";
import { summarizeScenario, validateScenario } from "@shared/sim/validate";
import type { Scenario } from "@shared/sim/contract";
import { archiveFilesOf, exampleTwoDevices } from "./helpers/sim-example";
import { router, rule, withConsole } from "./helpers/sim-console";

const check = (s: Scenario) => validateScenario(s, { mode: "archive", files: archiveFilesOf(s) });
const errorsOf = (mutate: (s: Scenario) => void) => check(withConsole(mutate)).errors;
const warningsOf = (mutate: (s: Scenario) => void) => check(withConsole(mutate)).warnings;
const has = (list: string[], part: string) => expect(list.some((e) => e.includes(part)), `${part}\n${list.join("\n")}`).toBe(true);
const startOf = (s: Scenario) => s.variants[0].scenes.find((x) => x.id === s.variants[0].start)!;
const c0 = (s: Scenario) => s.consoles![0];
const cmd = (s: Scenario, id: string) => c0(s).commands!.find((x) => x.id === id)!;

describe("проверки консоли: исходная консоль", () => {
  it("консоль маршрутизатора без ошибок; предупреждения — команды вне режимов и атрибуты", () => {
    const s = withConsole();
    const r = check(s);
    expect(r.errors).toEqual([]);
    has(r.warnings, "команды «ls» нет ни в одном режиме");
    has(r.warnings, "Атрибут системы «Имя устройства»: его не пишет");
    has(r.warnings, "Атрибут системы «eth0: IP-адрес»: его не читает");
    expect(r.issues.find((i) => i.message.includes("«ls»"))?.where).toEqual({ kind: "consoleCommand", console: "router", command: "ls" });
  });
});

describe("проверки консоли: словарь", () => {
  it("повтор имени, другого имени и идентификатора команды", () => {
    has(errorsOf((s) => { c0(s).commands!.push({ id: "en2", name: "enable" }); }), "имя enable у двух команд");
    has(errorsOf((s) => { c0(s).commands!.push({ id: "x", name: "x", aliases: ["INT"] }); }), "имя int у двух команд");
    has(errorsOf((s) => { c0(s).commands!.push({ id: "enable", name: "en" }); }), "идентификатор команды enable повторяется");
  });

  it("флаги: без буквы и слова, повтор буквы, значения и правило вместе, неизвестный флаг в несовместимых", () => {
    has(errorsOf((s) => { cmd(s, "ls").flags!.push({ id: "x" }); }), "у флага x нет ни буквы, ни слова");
    has(errorsOf((s) => { cmd(s, "ls").flags!.push({ id: "x", short: "a" }); }), "буква флага -a у двух флагов");
    has(errorsOf((s) => { cmd(s, "ls").flags![1].rule = rule("^1$"); }), "допустимые значения и правило вместе");
    has(errorsOf((s) => { cmd(s, "ls").conflicts = [["all", "zzz"]]; }), "флага zzz нет");
  });

  it("аргументы: обязательный после необязательного, остаток не последним, захват не в текстовое поле", () => {
    has(errorsOf((s) => { cmd(s, "ip").sub![0].args = [{ id: "address" }, { id: "mask", required: true }]; }), "обязательный аргумент mask стоит после необязательного");
    has(errorsOf((s) => { cmd(s, "ip").sub![0].args![0].rest = true; }), "забирает остаток строки, а он не последний");
    has(errorsOf((s) => { cmd(s, "interface").args![0].capture = "urgent"; }), "захват пишется только в текстовое поле");
    has(errorsOf((s) => { cmd(s, "interface").args![0].capture = "nope"; }), "поля nope для захвата нет");
  });

  it("выражение по всей строке: с флагами, неверное, захват несуществующей группы", () => {
    has(errorsOf((s) => { cmd(s, "ping").flags = [{ id: "c", short: "c" }]; }), "не бывает вместе с флагами и аргументами");
    has(errorsOf((s) => { cmd(s, "ping").pattern = "ping (?<host"; }), "неверное регулярное выражение");
    has(errorsOf((s) => { cmd(s, "ping").capture = { addr: "cur-if" }; }), "группы addr в выражении нет");
  });
});

describe("проверки консоли: режимы", () => {
  it("начальный режим не один, повтор режима, команда не из словаря и дважды", () => {
    has(errorsOf((s) => { c0(s).modes[1].start = true; }), "начальный режим должен быть ровно один, а их 2");
    has(errorsOf((s) => { c0(s).modes[2].id = "priv"; }), "режим priv повторяется");
    has(errorsOf((s) => { c0(s).modes[0].commands!.push({ command: "reboot" }); }), "команды reboot нет в словаре консоли");
    has(errorsOf((s) => { c0(s).everywhere!.push({ command: "clear" }); }), "во всех режимах: команда clear дважды");
  });

  it("смена на режим, которого нет; условие режима на неизвестный режим; веха с режимом, где команда недоступна", () => {
    has(errorsOf((s) => { c0(s).modes[1].commands![0].branches![0].effects = [{ mode: "root" }]; }), "нет режима root");
    has(errorsOf((s) => { s.goal!.checks.push({ title: "Режим", when: { console: "router", mode: "root" } }); }), "нет режима root");
    has(errorsOf((s) => {
      s.variants[0].routes = [{ id: "cli", title: "Консоль", rating: 1, milestones: [{ id: "c1", on: { console: "router", command: "interface", mode: "user" } }] }];
    }), "команда interface недоступна в режиме «Пользователь»");
  });

  it("условие режима в проверке цели и веха на команде консоли без сцены — допустимы", () => {
    const errors = errorsOf((s) => {
      s.goal!.checks.push({ title: "Режим", when: { console: "router", mode: "priv" } });
      s.variants[0].routes = [{ id: "cli", title: "Консоль", rating: 1, milestones: [{ id: "c1", on: { console: "router", command: "interface" }, when: { arg: "name", check: rule("^eth0$") } }] }];
    });
    expect(errors.filter((e) => /Режим|веха c1/.test(e))).toEqual([]);
  });

  // A milestone on a console command takes the condition of a reaction branch, with «не» (owner, 2026-12-23).
  const at = (s: Scenario, when: unknown, on: unknown = { console: "router", command: "interface" }, scene?: string) => {
    s.variants[0].routes = [{ id: "cli", title: "Консоль", rating: 1, milestones: [{ id: "c1", ...(scene ? { scene } : {}), on, when } as never] }];
  };

  it("условие вехи на команде консоли — как у ветки реакции: «не», группы «и» внутри «или»", () => {
    const ok = errorsOf((s) => at(s, { any: [{ all: [{ arg: "name", check: rule("^eth0$") }, { not: { line: "eth1" } }] }, { not: { console: "router", mode: "priv" } }] }));
    expect(ok.filter((e) => /c1|Консоль/.test(e))).toEqual([]);
  });

  it("условие вехи на команде консоли допустимо и со сценой", () => {
    const onScene = errorsOf((s) => at(s, { not: { line: "eth1" } }, { console: "router", command: "interface" }, s.variants[0].start));
    expect(onScene.filter((e) => /c1|Консоль/.test(e))).toEqual([]);
  });

  it("условие вехи на команде консоли: пустое и с флагом, которого нет у команды, — ошибки", () => {
    has(errorsOf((s) => at(s, { all: [] })), "не осталось условий — задайте условие или уберите условие вехи");
    has(errorsOf((s) => at(s, { not: { flag: "nope" } })), "у команды нет флага nope");
  });

  it("у прочих вех «не» — ошибка своими словами; неизвестное условие названо как есть", () => {
    has(errorsOf((s) => at(s, { not: { console: "router", mode: "priv" } }, "enter", s.variants[0].start)), "бывают только в условии вехи команды консоли");
    const unknown = errorsOf((s) => at(s, { nope: 1 }, "enter", s.variants[0].start));
    expect(unknown.some((e) => e.includes("вехи команды консоли")), unknown.join("\n")).toBe(false);
  });
});

describe("проверки консоли: реакции и подстановки", () => {
  it("подстановки: поле, которого нет; аргумент, которого нет у команды; аргумент вне команды", () => {
    has(errorsOf((s) => { c0(s).prompt = "{{host}}>"; }), "подстановка {{host}} — поля host нет");
    has(errorsOf((s) => { c0(s).modes[2].commands![0].otherwise = [{ print: "{{arg.nope}}" }]; }), "у команды нет аргумента или флага nope");
    has(errorsOf((s) => { startOf(s).onEnter = { branches: [{ effects: [{ set: "cur-if", value: "{{arg.name}}" }] }] }; }), "бывает только в реакциях команды консоли");
  });

  it("вывод вне команды консоли без консоли; скрытый запрос с умолчанием; ответ в нетекстовое поле", () => {
    has(errorsOf((s) => { startOf(s).onEnter = { branches: [{ effects: [{ print: "hi" }] }] }; }), "указывается консоль");
    const ask = (s: Scenario) => {
      const e = c0(s).modes[0].commands![0].branches![0].effects[0];
      return "ask" in e ? e.ask : (undefined as never);
    };
    has(errorsOf((s) => { ask(s).default = "x"; }), "у скрытого запроса не бывает значения по умолчанию");
    has(errorsOf((s) => { ask(s).secret = false; ask(s).field = "urgent"; }), "ответ пишется только в текстовое поле");
  });

  it("условие флага, аргумента или строки вне команды консоли; флаг, которого у команды нет", () => {
    has(errorsOf((s) => {
      startOf(s).onEnter = { branches: [{ when: { flag: "all" }, effects: [] }, { effects: [] }] };
    }), "условие флага, аргумента или строки бывает только в командах консоли");
    has(errorsOf((s) => { c0(s).modes[2].commands![0].branches![0].when = { flag: "all" }; }), "у команды нет флага all");
  });

  it("очистка экрана консоли — допустима, неизвестной консоли — ошибка", () => {
    expect(errorsOf(() => {})).toEqual([]);
    has(errorsOf((s) => { c0(s).everywhere![0].branches![0].effects = [{ clear: "console:other" }]; }), "консоли «other» нет");
  });
});

describe("проверки консоли: места и граф сцен", () => {
  it("место консоли: консоли нет, выходит за сцену, дважды на сцене; объект реакции не на этой сцене", () => {
    has(errorsOf((s) => { startOf(s).consoles!.push({ console: "nope", x: 0, y: 0, w: 10, h: 10 }); }), "стоит консоль «nope», а её нет в описаниях консолей");
    has(errorsOf((s) => { startOf(s).consoles![0].x = 5000; }), "выходит за пределы сцены");
    has(errorsOf((s) => { startOf(s).consoles!.push({ console: "router", x: 0, y: 0, w: 10, h: 10 }); }), "консоль «Консоль маршрутизатора» стоит дважды");
    has(errorsOf((s) => { c0(s).everywhere![0].branches![0].effects.push({ show: "zone:nope" }); }), "объект «zone:nope», а на этой сцене его нет");
  });

  it("переход в реакциях команды консоли ведёт по графу сцен; сцены нет — ошибка", () => {
    const extra = (s: Scenario) => {
      const v = s.variants[0];
      v.scenes.push({ id: "cli-extra", title: "Экстра", elements: [], onEnter: { branches: [{ effects: [{ goto: v.start }] }] } });
    };
    has(check(withConsole(extra)).warnings, "«Экстра» недостижима от старта");
    const linked = check(withConsole((s) => {
      extra(s);
      c0(s).everywhere![0].branches![0].effects.push({ goto: "cli-extra" });
    }));
    expect(linked.warnings.some((w) => w.includes("«Экстра» недостижима"))).toBe(false);
    has(errorsOf((s) => { c0(s).everywhere![0].branches![0].effects.push({ goto: "nowhere" }); }), "переход на сцену «nowhere», а её нет на устройстве");
  });

  it("консоль с переходом на сценах двух устройств — ошибка", () => {
    const s = exampleTwoDevices();
    s.fields = [...(s.fields ?? []), { id: "hostname", title: "Имя", kind: "text", fill: "effect", initial: "r" },
      { id: "cur-if", title: "Интерфейс", kind: "text", fill: "effect" }, { id: "ip0", title: "IP", kind: "text", fill: "effect" }];
    s.consoles = [router()];
    for (const v of s.variants) v.scenes.find((x) => x.id === v.start)!.consoles = [{ console: "router", x: 0, y: 0, w: 300, h: 200 }];
    const v0 = s.variants[0];
    s.consoles[0].everywhere![0].branches![0].effects.push({ goto: v0.start });
    has(check(s).errors, "стоит на сценах устройств");
  });

  it("консоль в порядке обхода: есть на сцене и принимает ввод", () => {
    has(errorsOf((s) => { startOf(s).focus = { order: ["console:other"] }; }), "Порядок обхода на сцене «Рабочий стол»: консоль «other», а её на этой сцене нет");
    has(errorsOf((s) => {
      startOf(s).consoles![0].editable = false;
      startOf(s).focus = { order: ["console:router"] };
    }), "только показывает вывод");
  });
});

describe("проверки консоли: предупреждения", () => {
  it("режим, в который ничто не ведёт; команда и в режиме, и во всех режимах", () => {
    has(warningsOf((s) => { c0(s).modes[2].commands![0].branches![0].effects = [{ set: "cur-if", value: "{{arg.name}}" }]; }),
      "в режим «Интерфейс» не ведёт ни одна реакция «Режим»");
    has(warningsOf((s) => { c0(s).modes[0].commands!.push({ command: "clear" }); }), "команда clear есть и в режиме «Пользователь», и во всех режимах");
  });

  it("атрибут, который пишет захват и читает подстановка, — без предупреждений", () => {
    const w = warningsOf((s) => {
      cmd(s, "configure").sub![0].args = [{ id: "host", capture: "hostname" }];
      c0(s).modes[1].prompt = "{{hostname}}#{{ip0}}";
    });
    expect(w.filter((x) => x.includes("Атрибут системы"))).toEqual([]);
  });
});

describe("проверки консоли: место ошибки (этап К2, задача 11)", () => {
  const whereOf = (mutate: (s: Scenario) => void, part: string) => check(withConsole(mutate)).issues.find((i) => i.message.includes(part))?.where;

  it("ошибка команды словаря и подкоманды ведёт к команде", () => {
    expect(whereOf((s) => { cmd(s, "ls").flags![1].rule = rule("^1$"); }, "допустимые значения и правило вместе"))
      .toEqual({ kind: "consoleCommand", console: "router", command: "ls" });
    expect(whereOf((s) => { cmd(s, "ip").sub!.push({ id: "address2", name: "address" }); }, "имя address у двух команд"))
      .toEqual({ kind: "consoleCommand", console: "router", command: "ip" });
  });

  it("ошибка команды режима ведёт к стрелке или к команде на месте", () => {
    expect(whereOf((s) => { c0(s).modes[2].commands![0].branches![0].effects.push({ print: "{{nope}}" }); }, "nope"))
      .toEqual({ kind: "consoleScope", console: "router", mode: "config", command: "interface", to: "iface" });
    expect(whereOf((s) => { c0(s).modes[3].commands![0].branches![0].effects.push({ print: "{{nope}}" }); }, "nope"))
      .toEqual({ kind: "consoleScope", console: "router", mode: "iface", command: "ip/address" });
    expect(whereOf((s) => { c0(s).everywhere!.push({ command: "zzz" }); }, "команды zzz нет в словаре"))
      .toEqual({ kind: "consoleScope", console: "router", command: "zzz" });
  });
});

describe("сводка сценария: ловушки консоли (этап К2, задача 11)", () => {
  it("режим со своей ловушкой и «Провал» в реакциях команды считаются, консоль не на сцене — нет", () => {
    const base = summarizeScenario(withConsole((s) => { delete s.consoles![0].modes[3].unavailable; })).traps;
    expect(summarizeScenario(withConsole()).traps).toBe(base + 1);
    expect(summarizeScenario(withConsole((s) => { c0(s).modes[1].commands![0].branches!.push({ when: { line: "x" }, effects: [{ fail: { error: "Не тот режим" } }] }); })).traps).toBe(base + 2);
    expect(summarizeScenario(withConsole((s) => { startOf(s).consoles = []; })).traps).toBe(base);
  });
});
