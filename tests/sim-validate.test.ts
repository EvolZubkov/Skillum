/**
 * @module tests/sim-validate
 * @description The checks of scenario contract version 3 (`shared/sim/validate`, PLAN_sim_e1_model.md,
 * task 2): every check has a «violated» case built from the reference example; the clean example
 * of stage Э1 is the «held» case of all of them at once. Fields of stage Э6 are refused (Э1-4),
 * the limits come from `shared/sim/limits` (Э1-14).
 */
import { describe, it, expect } from "vitest";
import { NEXT_RELEASE_REASON, summarizeScenario, validateScenario, type ValidateOptions } from "@shared/sim/validate";
import { OLD_FORMAT_REASON } from "@shared/sim/upgrade";
import { MAX_IMAGE_BYTES } from "@shared/sim/limits";
import type { Scenario, Scene, Zone } from "@shared/sim/contract";
import { archiveFilesOf, exampleE1, exampleFull } from "./helpers/sim-example";

type Mutate = (s: Scenario) => void;

function verdict(mutate: Mutate = () => {}, options?: Partial<ValidateOptions>) {
  const s = exampleE1();
  mutate(s);
  return validateScenario(s, { mode: "archive", files: archiveFilesOf(s), ...options });
}

const scene = (s: Scenario, id: string): Scene => s.variants[0].scenes.find((x) => x.id === id)!;
const zone = (s: Scenario, sceneId: string, id: string): Zone => scene(s, sceneId).zones!.find((z) => z.id === id)!;

describe("соблюдено: чистый пример этапа Э1", () => {
  it("без ошибок и предупреждений", () => {
    expect(verdict()).toMatchObject({ errors: [], warnings: [] });
  });

  it("сводка: система, сцена устройства, ловушки, проверки", () => {
    const summary = summarizeScenario(exampleE1());
    expect(summary).toMatchObject({
      title: "Регистрация входящего письма",
      system: "СЭД",
      stage: { w: 1920, h: 1200 },
      scenes: 9,
      checks: 5,
      limitSeconds: 300,
    });
    expect(summary.traps).toBeGreaterThan(0);
  });
});

describe("версия и форма файла", () => {
  it("версия 2 — старый формат, одной причиной", () => {
    expect(validateScenario({ ...exampleE1(), version: 2 }, { mode: "stored" })).toMatchObject({ errors: [OLD_FORMAT_REASON], warnings: [] });
  });

  it("не объект JSON", () => {
    expect(validateScenario([], { mode: "stored" }).errors).toEqual(["scenario.json — не объект JSON"]);
  });

  it.each<[string, Mutate, string]>([
    ["неизвестное поле в корне", (s) => { (s as unknown as Record<string, unknown>).foo = 1; }, "поле «foo» не описано форматом"],
    ["неизвестное поле зоны — с путём", (s) => { (zone(s, "list", "list-create") as unknown as Record<string, unknown>).role = "path"; }, "variants › monitor-wuxga › scenes › list › zones › list-create: поле «role» не описано форматом"],
    ["неверный тип", (s) => { (zone(s, "list", "list-create") as unknown as Record<string, unknown>).x = "10"; }, "ожидается целое число"],
    ["недопустимый идентификатор", (s) => { scene(s, "home").id = "рабочий стол"; }, "недопустимый идентификатор"],
    ["нет обязательного поля", (s) => { delete (s.meta as Partial<Scenario["meta"]>).task; }, "нет обязательного поля «task»"],
    ["контрольный без цели", (s) => { delete s.goal; }, "У контрольного сценария нет проверок цели"],
    ["исследовательский с операциями", (s) => { s.kind = "research"; delete s.goal; }, "У исследовательского сценария не бывает цели и операций"],
    ["многоугольник с x", (s) => { Object.assign(zone(s, "list", "list-create"), { shape: "polygon", points: [[0, 0], [10, 0], [0, 10]] }); }, "у многоугольника задаются только вершины"],
    ["неизвестная реакция", (s) => { zone(s, "home", "home-inbox").branches = [{ effects: [{ jump: "list" } as never] }]; }, "home-inbox"],
    ["порог эффективности вне (0; 1]", (s) => { s.settings!.minEfficiency = 0; }, "должно быть больше 0"],
    ["задержка больше минуты", (s) => { zone(s, "home", "home-inbox").branches = [{ effects: [{ goto: "list", delayMs: 70000 }] }]; }, "больше 60000"],
  ])("%s", (_name, mutate, text) => {
    expect(verdict(mutate).errors.join("\n")).toContain(text);
  });
});

describe("поля этапа Э6 отклоняются (Э1-4)", () => {
  it("полный пример: меню, фокус, рамка фокуса, веха на пункте меню", () => {
    const s = exampleFull();
    const { errors } = validateScenario(s, { mode: "archive", files: archiveFilesOf(s) });
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((e) => e.endsWith(NEXT_RELEASE_REASON))).toBe(true);
    expect(errors).toContain(`menus: ${NEXT_RELEASE_REASON}`);
    expect(errors).toContain(`variants › monitor-wuxga › scenes › form › focus: ${NEXT_RELEASE_REASON}`);
    expect(errors).toContain(`variants › monitor-wuxga › routes › menu › milestones › create: ${NEXT_RELEASE_REASON}`);
  });

  it.each<[string, Mutate]>([
    ["второе устройство", (s) => { s.variants.push({ ...structuredClone(s.variants[0]), id: "laptop" }); }],
    ["стоимость шага фокуса", (s) => { s.settings!.costs = { focus: 1 }; }],
    ["своё изображение зоны в фокусе", (s) => { zone(s, "home", "home-inbox").focusMedia = "home"; }],
    ["способ «мышью» у вехи зоны", (s) => { s.variants[0].routes![0].milestones[0].via = "pointer"; }],
  ])("%s", (_name, mutate) => {
    expect(verdict(mutate).errors.join("\n")).toContain(NEXT_RELEASE_REASON);
  });

  it("способ «с клавиатуры» у вехи сочетания — не поле Э6", () => {
    expect(verdict().errors).toEqual([]);
    expect(exampleE1().variants[0].routes!.some((r) => r.milestones.some((m) => m.via === "keyboard"))).toBe(true);
  });
});

describe("модель: ссылки и значения", () => {
  it.each<[string, Mutate, string]>([
    ["повтор зоны на разных сценах", (s) => { zone(s, "outgoing", "out-home").id = "home-inbox"; }, "Зона home-inbox: идентификатор повторяется"],
    ["повтор названия операции", (s) => { s.operations!.push({ id: "op-2", title: "Документ зарегистрирован" }); }, "Операция «Документ зарегистрирован»: название повторяется"],
    ["переход на несуществующую сцену", (s) => { zone(s, "home", "home-inbox").branches = [{ effects: [{ goto: "nowhere" }] }]; }, "перехода на сцену nowhere нет"],
    ["показать объект другой сцены", (s) => { zone(s, "home", "home-inbox").branches = [{ effects: [{ show: "save-error" }] }]; }, "на сцене нет объекта save-error"],
    ["вписать во флажок текст", (s) => { zone(s, "home", "home-inbox").branches = [{ effects: [{ set: "urgent", value: "да" }, { goto: "list" }] }]; }, "ожидается true или false"],
    ["вписать в выбор чужое значение", (s) => { zone(s, "home", "home-inbox").branches = [{ effects: [{ set: "exec", value: "kozlov" }, { goto: "list" }] }]; }, "нет среди вариантов"],
    ["отметить несуществующую операцию", (s) => { zone(s, "home", "home-inbox").branches = [{ effects: [{ operation: "op-9" }, { goto: "list" }] }]; }, "операции op-9 нет"],
    ["условие по несуществующему полю", (s) => { zone(s, "home", "home-inbox").branches = [{ when: { filled: ["nope"] }, effects: [{ goto: "list" }] }]; }, "поля nope нет"],
    ["правила ответа у флажка", (s) => { s.goal!.checks[1].when = { field: "urgent", check: (s.goal!.checks[2].when as { check: never }).check }; }, "правила ответа бывают только у текстового поля"],
    ["начальное значение выбора не из вариантов", (s) => { s.fields!.find((f) => f.id === "exec")!.initial = "kozlov"; }, "начальное значение"],
    ["повтор значения варианта", (s) => { const f = s.fields!.find((x) => x.id === "exec")!; f.options![1].value = f.options![0].value; }, "значение варианта"],
  ])("%s", (_name, mutate, text) => {
    expect(verdict(mutate).errors.join("\n")).toContain(text);
  });
});

describe("модель: ветки и условия", () => {
  it("ветка без условия не последняя", () => {
    const { errors } = verdict((s) => {
      zone(s, "home", "home-inbox").branches = [{ effects: [{ goto: "list" }] }, { when: { filled: ["num"] }, effects: [{ goto: "list" }] }];
    });
    expect(errors.join("\n")).toContain("ветка без условия должна быть последней");
  });

  it("ветка, у которой не осталось условий, — ошибка даже последней (карточка 5.9)", () => {
    const { errors } = verdict((s) => {
      zone(s, "home", "home-inbox").branches = [{ when: { all: [] }, effects: [{ goto: "list" }] }];
    });
    expect(errors).toEqual([expect.stringContaining("у ветки не осталось условий — задайте условие или уберите ветку")]);
  });

  it("проверка цели, у которой не осталось условий, — ошибка (карточка 8.16)", () => {
    const { errors } = verdict((s) => { s.goal!.checks[0].when = { all: [] }; });
    expect(errors).toEqual([expect.stringContaining("не осталось условий — задайте условие или удалите проверку")]);
  });

  it("«иначе» при ветке без условия", () => {
    const { errors } = verdict((s) => { zone(s, "home", "home-inbox").otherwise = [{ goto: "list" }]; });
    expect(errors.join("\n")).toContain("при ветке без условия «иначе» не бывает");
  });

  it("«не» и «или» групп «и» в условии реакции — соблюдено", () => {
    const { errors } = verdict((s) => {
      zone(s, "home", "home-inbox").branches = [
        { when: { any: [{ all: [{ filled: ["num"] }, { not: { empty: ["topic"] } }] }, { not: { visible: "bg" } }] }, effects: [{ goto: "list" }] },
        { effects: [{ goto: "list" }] },
      ];
    });
    expect(errors).toEqual([]);
  });

  it("«не» над группой — форма отклоняется", () => {
    const { errors } = verdict((s) => {
      zone(s, "home", "home-inbox").branches = [{ when: { not: { all: [{ filled: ["num"] }, { filled: ["topic"] }] } } as never, effects: [{ goto: "list" }] }];
    });
    expect(errors.length).toBeGreaterThan(0);
  });

  it("«Значение верное» вне реакций на ввод", () => {
    const { errors } = verdict((s) => {
      zone(s, "home", "home-inbox").branches = [{ when: { valid: true }, effects: [{ goto: "list" }] }, { effects: [{ goto: "list" }] }];
    });
    expect(errors.join("\n")).toContain("бывает только в реакциях на ввод и у вехи поля");
  });

  it("«Значение верное» в реакциях на ввод — соблюдено; у поля без верного значения — ошибка", () => {
    const ok = verdict((s) => {
      scene(s, "form").fields!.find((p) => p.field === "num")!.onCommit = { branches: [{ when: { valid: false }, effects: [{ show: "save-error" }] }] };
    });
    expect(ok.errors).toEqual([]);
    const bad = verdict((s) => {
      scene(s, "form").fields!.find((p) => p.field === "urgent")!.onCommit = { branches: [{ when: { valid: true }, effects: [{ show: "save-error" }] }] };
    });
    expect(bad.errors.join("\n")).toContain("у поля «Срочно» не задано верное значение");
  });

  it("в проверке цели — только значения полей и операции", () => {
    const { errors } = verdict((s) => { s.goal!.checks[0].when = { visible: "bg" }; });
    expect(errors.join("\n")).toContain("в проверке цели — только условия по значению поля и операции");
  });

  it("условие по операции — не ошибка при любом порядке ключей (jsonb ставит `done` раньше `operation`)", () => {
    const { errors } = verdict((s) => {
      s.operations = [{ id: "op-reg", title: "Документ зарегистрирован" }];
      s.goal!.checks.push({ when: JSON.parse('{"done":true,"operation":"op-reg"}') });
    });
    expect(errors.join("\n")).not.toContain("в проверке цели — только условия");
  });

  it("реакции после «Завершить прогон» — предупреждение", () => {
    const { errors, warnings } = verdict((s) => {
      scene(s, "done").onEnter = { branches: [{ effects: [{ finish: {} }, { goto: "home" }] }] };
    });
    expect(errors).toEqual([]);
    expect(warnings.join("\n")).toContain("не выполнятся");
  });
});

describe("модель: конец прогона и достижимость", () => {
  it("нет «Завершить прогон»", () => {
    expect(verdict((s) => { delete scene(s, "done").onEnter; }).errors.join("\n")).toContain("нет реакции «Завершить прогон»");
  });

  it("«Завершить прогон» на двух сценах контрольного сценария", () => {
    const { errors } = verdict((s) => {
      zone(s, "home", "home-outgoing").branches = [{ effects: [{ finish: {} }] }];
    });
    expect(errors.join("\n")).toContain("стоят на разных сценах");
  });

  it("финал на входе в сцену и ещё одна реакция завершения на той же сцене", () => {
    const { errors } = verdict((s) => {
      scene(s, "done").zones = [{ id: "done-again", x: 0, y: 0, w: 100, h: 100, branches: [{ effects: [{ finish: {} }] }] }];
    });
    expect(errors.join("\n")).toContain("при входе на сцену");
  });

  it("у исследовательского финала нет названия", () => {
    const { errors } = verdict((s) => {
      s.kind = "research";
      delete s.goal;
      delete s.operations;
      zone(s, "form-confirm", "confirm-ok").branches = [{ effects: [{ goto: "done" }] }];
    });
    expect(errors.join("\n")).toContain("у финала исследовательского сценария нет названия");
  });

  it("тупик без переходов — ошибка, под условием — предупреждение", () => {
    const hard = verdict((s) => { scene(s, "outgoing").zones = [{ id: "out-noop", x: 0, y: 0, w: 100, h: 100, branches: [{ effects: [{ show: "bg" }] }] }]; });
    expect(hard.errors.join("\n")).toContain("Сцена «Исходящие»: тупик");
    const soft = verdict((s) => {
      scene(s, "outgoing").zones = [
        { id: "out-cond", x: 0, y: 0, w: 100, h: 100, branches: [{ when: { filled: ["num"] }, effects: [{ goto: "outgoing" }] }] },
      ];
    });
    expect(soft.errors.join("\n")).not.toContain("тупик");
    expect(soft.warnings.join("\n")).toContain("Сцена «Исходящие»: тупик");
  });

  it("недостижимая сцена — предупреждение", () => {
    const { errors, warnings } = verdict((s) => { zone(s, "list", "list-delete").branches = [{ effects: [{ goto: "list" }] }]; });
    expect(errors).toEqual([]);
    expect(warnings.join("\n")).toContain("недостижима от старта");
  });

  it("операция из цели не отмечается ни одной реакцией", () => {
    const { errors } = verdict((s) => { zone(s, "form-confirm", "confirm-ok").branches = [{ effects: [{ goto: "done" }] }]; });
    expect(errors.join("\n")).toContain("Операция «Документ зарегистрирован» из проверок цели не отмечается");
  });

  it("сцена без этапа, когда этапы есть", () => {
    expect(verdict((s) => { delete scene(s, "home").stage; }).errors.join("\n")).toContain("не задан этап");
  });

  it("нет стартовой сцены", () => {
    expect(verdict((s) => { s.variants[0].start = "nowhere"; }).errors.join("\n")).toContain("стартовой сцены nowhere нет");
  });
});

describe("модель: геометрия и места", () => {
  it.each<[string, Mutate, string]>([
    ["элемент за пределами сцены", (s) => { scene(s, "home").elements![0].x = 100; }, "элемент bg выходит за пределы сцены"],
    ["вырожденный многоугольник", (s) => {
      scene(s, "home").zones!.push({ id: "poly", shape: "polygon", points: [[0, 0], [50, 50], [100, 100]], branches: [{ effects: [{ goto: "list" }] }] });
    }, "вершины лежат на одной прямой"],
    ["перетаскивание без drop", (s) => { zone(s, "home", "home-inbox").action = "drag"; }, "перетаскивание без места"],
    ["сочетание не по шаблону", (s) => { scene(s, "list").keys![0].keys = "ctrl+n"; }, "запись не по шаблону"],
    ["поле дважды на сцене", (s) => { const f = scene(s, "form").fields!; f.push({ ...f[1] }); }, "поле num стоит на сцене дважды"],
    ["поле реакции редактируется участником", (s) => { scene(s, "form").fields!.find((p) => p.field === "corr")!.editable = true; }, "не может редактироваться участником"],
    ["раскрываемый список без изображения", (s) => { delete scene(s, "form").fields!.find((p) => p.field === "exec")!.list; }, "не задано изображение раскрытого списка"],
    ["зона принадлежит элементу другой сцены", (s) => { zone(s, "home", "home-inbox").element = "dialog"; }, "элемента dialog на этой сцене нет"],
  ])("%s", (_name, mutate, text) => {
    expect(verdict(mutate).errors.join("\n")).toContain(text);
  });

  it("узкая зона — предупреждение", () => {
    const { errors, warnings } = verdict((s) => { zone(s, "home", "home-outgoing").h = 10; });
    expect(errors).toEqual([]);
    expect(warnings.join("\n")).toContain("уже 12 px");
  });
});

describe("модель: маршруты", () => {
  it.each<[string, Mutate, string]>([
    ["веха на несуществующей зоне", (s) => { s.variants[0].routes![0].milestones[0].on = { zone: "nope" }; }, "нет зоны nope"],
    ["стрелки по кругу", (s) => { s.variants[0].routes![0].links!.push({ from: "confirm", to: "save" }); }, "стрелки идут по кругу"],
    ["стрелка на несуществующую веху", (s) => { s.variants[0].routes![0].links!.push({ from: "save", to: "nope" }); }, "nope нет"],
    ["два одинаковых маршрута", (s) => { s.variants[0].routes!.push({ ...structuredClone(s.variants[0].routes![0]), id: "twin", title: "Двойник" }); }, "совпадают вехами и стрелками"],
    ["вставка в поле, где она запрещена", (s) => { s.variants[0].routes![0].milestones.find((m) => m.id === "topic")!.via = "paste"; }, "вставка запрещена"],
    ["способ у входа на сцену", (s) => { s.variants[0].routes![0].milestones.push({ id: "enter-done", scene: "done", on: "enter", via: "type" }); }, "у входа на сцену способа нет"],
    ["стрелка против переходов", (s) => {
      const r = s.variants[0].routes![0];
      r.milestones.push({ id: "fin", scene: "done", on: "enter" });
      r.links!.push({ from: "fin", to: "create" });
    }, "противоречит переходам"],
  ])("%s", (_name, mutate, text) => {
    expect(verdict(mutate).errors.join("\n")).toContain(text);
  });

  it("маршрут, который не дойти до финала через свои вехи, — ошибка", () => {
    // Ловушка на «Выбрать» отнимает у маршрута веху «Корреспондент».
    const { errors } = verdict((s) => {
      s.variants[0].routes![0].traps!.push({ scene: "form-dir", on: { zone: "dir-choose" }, error: "Выбрал не так" });
    });
    expect(errors).toEqual([
      "Маршрут «Кнопка «Создать»» не доходит до финала так, чтобы прошли все проверки цели — проверьте вехи, стрелки, ловушки и условия",
    ]);
  });

  it("маршрут в лучшем случае даёт partial — ошибка у каждого маршрута", () => {
    // Проверка цели требует корреспондента, которого веха «Корреспондент» не допускает.
    const { errors } = verdict((s) => {
      s.goal!.checks.push({
        when: { field: "corr", check: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "wildcard", value: "АО «Север»" }] } },
        critical: false,
      });
    });
    expect(errors.map((e: string) => e.slice(0, e.indexOf(" не доходит")))).toEqual(["Маршрут «Кнопка «Создать»»", "Маршрут «Ctrl+N»"]);
  });

  it("при ошибках модели маршруты не проходятся: ошибки не повторяются", () => {
    const { errors } = verdict((s) => { s.variants[0].routes![0].milestones[0].on = { zone: "nope" }; });
    expect(errors.join("\n")).not.toContain("не доходит до финала");
  });

  it("нет маршрута с оценкой 1 — предупреждение", () => {
    const { warnings } = verdict((s) => { for (const r of s.variants[0].routes!) r.rating = 0.5; });
    expect(warnings.join("\n")).toContain("ни у одного маршрута нет оценки 1");
  });

  it("две вехи на одном событии без стрелки — предупреждение", () => {
    const { warnings } = verdict((s) => {
      s.variants[0].routes![0].milestones.push({ id: "create-2", scene: "list", on: { zone: "list-create" } });
    });
    expect(warnings.join("\n")).toContain("вехи create и create-2 на одном событии без стрелки");
  });
});

describe("файлы и лимиты", () => {
  it("изображение тяжелее 2 МБ", () => {
    const s = exampleE1();
    const files = archiveFilesOf(s);
    files.set("media/home.png", { ...files.get("media/home.png")!, byteSize: MAX_IMAGE_BYTES + 1 });
    expect(validateScenario(s, { mode: "archive", files }).errors.join("\n")).toContain("тяжелее 2,0 МБ");
  });

  it("сторона больше 3840 px и нет файла", () => {
    const s = exampleE1();
    const files = archiveFilesOf(s);
    files.set("media/home.png", { ...files.get("media/home.png")!, width: 4000 });
    files.delete("media/done.png");
    const { errors } = validateScenario(s, { mode: "archive", files });
    expect(errors.join("\n")).toContain("сторона больше 3840 px");
    expect(errors.join("\n")).toContain("файла media/done.png нет в архиве");
  });

  it("лишний файл в архиве — предупреждение", () => {
    const s = exampleE1();
    const files = archiveFilesOf(s);
    files.set("media/extra.png", { path: "media/extra.png", byteSize: 10, format: "png", width: 1, height: 1 });
    expect(validateScenario(s, { mode: "archive", files }).warnings).toContain("Файл media/extra.png в архиве, но в сценарии не используется");
  });

  it("шрифт: тяжелее 1 МБ, не используется; системный не из набора Windows", () => {
    const s = exampleE1();
    s.fonts = [{ id: "pt", family: "PT Sans", file: "fonts/PTSans.woff2" }];
    s.look!.text!.font = "Helvetica Neue";
    const fonts = new Map([["fonts/PTSans.woff2", { path: "fonts/PTSans.woff2", byteSize: 2 * 1024 * 1024, format: "woff2" as const }]]);
    const { errors, warnings } = validateScenario(s, { mode: "archive", files: archiveFilesOf(s), fonts });
    expect(errors.join("\n")).toContain("тяжелее 1,0 МБ");
    expect(warnings.join("\n")).toContain("Шрифт pt («PT Sans») нигде не используется");
    expect(warnings.join("\n")).toContain("шрифта «Helvetica Neue» нет в базовом наборе Windows");
  });

  it("сохранённый сценарий: адрес не из медиатеки", () => {
    const s = exampleE1();
    for (const m of s.media) m.file = `/api/media/${m.id}`;
    expect(validateScenario(s, { mode: "stored" }).errors).toEqual([]);
    s.media[0].file = "media/bg.png";
    expect(validateScenario(s, { mode: "stored" }).errors.join("\n")).toContain("не из медиатеки");
  });
});
