/**
 * @module tests/sim-replay
 * @description The circle «run → LMS codec → replay» of contract version 3 (`shared/sim/protocol-codec`,
 * `shared/sim/replay`; PLAN_sim_e1_model.md, task 8): for every outcome the replayed result is the
 * live one, event for event — delayed reactions included, which fire at the same moments by the
 * protocol's clock. The codec writes the oldest version that carries the protocol: letters of
 * version 3 — an action from the keyboard, a pasted value — only when they occur.
 */
import { describe, it, expect } from "vitest";
import { replayRun } from "@shared/sim/replay";
import { decodeProtocol, encodeProtocol } from "@shared/sim/protocol-codec";
import type { Scenario, Scene, SimResult, Zone } from "@shared/sim/contract";
import type { SimRun } from "@shared/sim/engine";
import { exampleE1 } from "./helpers/sim-example";
import { clickZone, fillCard, saveAndConfirm, startRun, toCardByButton, type Clock } from "./helpers/sim-drive";

const scene = (s: Scenario, id: string): Scene => s.variants[0].scenes.find((x) => x.id === id)!;
const zone = (s: Scenario, sceneId: string, id: string): Zone => scene(s, sceneId).zones!.find((z) => z.id === id)!;

/** A research cut of the example: the confirmation ends at a target finale. */
function research(): Scenario {
  const s = exampleE1();
  s.kind = "research";
  delete s.goal;
  delete s.operations;
  zone(s, "form-confirm", "confirm-ok").branches = [{ effects: [{ goto: "done" }] }];
  scene(s, "done").onEnter = { branches: [{ effects: [{ finish: { finale: "Зарегистрировал", target: true } }] }] };
  return s;
}

/** Play a run with a pause of 700 ms before every step of `play`. */
function live(s: Scenario, play: (run: SimRun, clock: Clock, step: () => void) => void): SimResult {
  const { run, clock } = startRun(s);
  play(run, clock, () => clock.advance(700));
  return run.result();
}

/** Through the codec and back, then replay; answers the live and the replayed result. */
function circle(s: Scenario, result: SimResult) {
  const encoded = encodeProtocol(result.events, result.durationMs);
  const decoded = decodeProtocol(encoded);
  expect(decoded).not.toBeNull();
  const replayed = replayRun(s, { events: decoded!.events, durationMs: decoded!.durationMs });
  const fromPosted = replayRun(s, result);
  return { encoded, replayed: replayed.result, consistent: fromPosted.consistent };
}

const strip = (r: SimResult) => ({ ...r, startedAt: "" });

describe("круг «прогон → кодек → переигрывание» по исходам", () => {
  const cases: [string, () => Scenario, (run: SimRun, clock: Clock, step: () => void) => void, string][] = [
    ["успех по кнопке «Создать», с промахом и отказом", exampleE1, (run, _c, step) => {
      step(); clickZone(run, "home-inbox");
      step(); run.click(5, 1195);
      step(); clickZone(run, "list-create");
      step(); clickZone(run, "form-save-close");
      step(); fillCard(run);
      step(); saveAndConfirm(run);
    }, "success"],
    ["частично: неверная тема — некритичная проверка", exampleE1, (run, _c, step) => {
      step(); toCardByButton(run);
      step(); fillCard(run);
      step(); run.commitField("topic", "Прочее");
      step(); saveAndConfirm(run);
    }, "partial"],
    ["провал по цели: не тот корреспондент", exampleE1, (run, _c, step) => {
      step(); toCardByButton(run);
      run.commitField("num", "ВХ-1183");
      run.commitField("topic", "Запрос коммерческого предложения");
      step(); clickZone(run, "form-corr");
      step(); clickZone(run, "dir-row-0");
      step(); clickZone(run, "dir-choose");
      run.commitField("exec", "petrova");
      step(); saveAndConfirm(run);
    }, "fail"],
    ["фол: ловушка маршрута «Отмена»", exampleE1, (run, _c, step) => {
      step(); toCardByButton(run);
      step(); clickZone(run, "form-cancel");
    }, "fail"],
    ["«Провал» при входе с задержкой: участник дождался", exampleE1, (run, clock, step) => {
      step(); clickZone(run, "home-inbox");
      step(); clickZone(run, "list-delete");
      step(); clickZone(run, "delete-yes");
      clock.advance(800);
      run.tick();
    }, "fail"],
    ["досрочный выход до срабатывания задержки", exampleE1, (run, clock, step) => {
      step(); clickZone(run, "home-inbox");
      step(); clickZone(run, "list-delete");
      step(); clickZone(run, "delete-yes");
      clock.advance(500);
      run.exit();
    }, "exited"],
    ["время вышло", exampleE1, (run, _c, step) => {
      step(); toCardByButton(run);
      step(); run.timeout();
    }, "timeout"],
    ["исследовательский: целевой финал", research, (run, _c, step) => {
      step(); toCardByButton(run);
      step(); fillCard(run);
      step(); saveAndConfirm(run);
    }, "finale"],
    ["исследовательский: «Я закончил»", research, (run, _c, step) => {
      step(); clickZone(run, "home-inbox");
      step(); run.declare();
    }, "declared"],
  ];

  it.each(cases)("%s", (_name, make, play, outcome) => {
    const s = make();
    const result = live(s, play);
    expect(result.outcome).toBe(outcome);
    const { replayed, consistent } = circle(s, result);
    expect(strip(replayed)).toEqual(strip(result));
    expect(consistent).toBe(true);
  });
});

describe("кодек версии 3", () => {
  it("без букв новых версий — версия 1, с «Я закончил» — версия 2", () => {
    const plain = live(exampleE1(), (run, _c, step) => { step(); toCardByButton(run); step(); run.exit(); });
    expect(encodeProtocol(plain.events, plain.durationMs)).toMatch(/^1;/);
    const declared = live(research(), (run, _c, step) => { step(); run.declare(); });
    expect(encodeProtocol(declared.events, declared.durationMs)).toMatch(/^2;d@/);
  });

  it("сочетание клавиш — буква A, вставка — буква p; круг сохраняет способ", () => {
    const s = exampleE1();
    const result = live(s, (run, _c, step) => {
      step(); clickZone(run, "home-inbox");
      step(); run.key("Ctrl+N");
      step(); run.commitField("num", "ВХ-1183", "paste");
      step(); run.commitField("topic", "Запрос коммерческого предложения");
      step(); clickZone(run, "form-corr");
      step(); clickZone(run, "dir-row-2");
      step(); clickZone(run, "dir-choose");
      step(); run.commitField("exec", "petrova");
      step(); saveAndConfirm(run);
    });
    expect(result.outcome).toBe("success");
    const { encoded, replayed } = circle(s, result);
    expect(encoded).toMatch(/^3;/);
    expect(encoded).toContain(";Alist-ctrl-n@");
    expect(encoded).toContain(";pnum=");
    expect(strip(replayed)).toEqual(strip(result));
    expect(replayed.events.find((e) => e.type === "action" && e.id === "list-ctrl-n")).toMatchObject({ via: "keyboard", step: "progress" });
    expect(replayed.events.find((e) => e.type === "value" && e.field === "num")).toMatchObject({ via: "paste" });
  });

  it("флажок и выбор: значения строками туда и обратно", () => {
    const s = exampleE1();
    const result = live(s, (run, _c, step) => {
      step(); toCardByButton(run);
      step(); run.commitField("urgent", true);
      step(); run.commitField("exec", "ivanov");
      step(); run.commitField("urgent", false);
      step(); run.exit();
    });
    const { encoded, replayed } = circle(s, result);
    expect(encoded).toContain(";vurgent=true@");
    expect(encoded).toContain(";vexec=ivanov@");
    expect(strip(replayed)).toEqual(strip(result));
  });

  it("буква старшей версии в строке младшей — повреждение", () => {
    expect(decodeProtocol("1;Ago@0")).toBeNull();
    expect(decodeProtocol("2;pnum=1@0")).toBeNull();
    expect(decodeProtocol("1;d@0")).toBeNull();
    expect(decodeProtocol("6;ago@0")).toBeNull();
    expect(decodeProtocol("4;sl=a,a,w@0")).toBeNull();
    expect(decodeProtocol("3;Ago@a;pnum=1@0;d@0")).toEqual({
      events: [
        { t: 10, type: "action", scene: "", id: "go", via: "keyboard" },
        { t: 10, type: "value", scene: "", field: "num", value: "1", correct: null, via: "paste" },
        { t: 10, type: "declare" },
      ],
      durationMs: null,
    });
  });

  it("косая черта экранируется", () => {
    const encoded = encodeProtocol([{ t: 0, type: "value", scene: "a", field: "num", value: "ВХ/1183", correct: null }], 5);
    expect(encoded).toBe("1;vnum=ВХ%2f1183@0;z@5");
    expect(decodeProtocol(encoded)!.events[0]).toMatchObject({ value: "ВХ/1183" });
  });
});

describe("переигрывание: чему не верить", () => {
  it("присланный успех без протокола — выход без цели, несогласованно", () => {
    const verdict = replayRun(exampleE1(), { outcome: "success", counts: {}, events: [] });
    expect(verdict.result.outcome).toBe("exited");
    expect(verdict.consistent).toBe(false);
  });

  it("устройство, которого нет в сценарии, — несогласованно", () => {
    const s = exampleE1();
    const result = live(s, (run, _c, step) => { step(); run.exit(); });
    expect(replayRun(s, { ...result, device: "tablet-x" }).consistent).toBe(false);
  });

  it("ввод после конца прогона — несогласованно", () => {
    const s = exampleE1();
    const result = live(s, (run, _c, step) => { step(); run.timeout(); });
    const forged = { ...result, events: [...result.events, { t: 9000, type: "action", scene: "home", id: "home-inbox" }] };
    expect(replayRun(s, forged).consistent).toBe(false);
  });

  it("маршруты прогона видны в вердикте", () => {
    const s = exampleE1();
    const result = live(s, (run, _c, step) => { step(); toCardByButton(run); step(); fillCard(run); step(); saveAndConfirm(run); });
    const { routes } = replayRun(s, result);
    expect(routes.map((r) => [r.route.id, r.out === null, r.passed.length])).toEqual([
      ["toolbar", true, 7],
      // «Ctrl+N» не выбыл: клик по «Создать» не его веха, а остальные вехи у маршрутов общие.
      ["keys", true, 6],
    ]);
  });
});

describe("суд цели в переигрывании (шаг П4б, П4б-5)", () => {
  /** The example whose final also names a finale: a judged run and a simulation end at the same scene. */
  function named(): Scenario {
    const s = exampleE1();
    scene(s, "done").onEnter = { branches: [{ effects: [{ finish: { finale: "Зарегистрировал", target: true } }] }] };
    return s;
  }
  const play = (run: SimRun) => { toCardByButton(run); fillCard(run); saveAndConfirm(run); };

  it("симуляция сценария с целью: переигрывание читает `judged` результата и даёт тот же финал", () => {
    const s = named();
    const { run } = startRun(s, { judged: false });
    play(run);
    const posted = run.result();
    expect(posted).toMatchObject({ outcome: "finale", judged: false });
    const { result, consistent } = replayRun(s, posted);
    expect(consistent).toBe(true);
    expect(result).toMatchObject({ outcome: "finale", judged: false, finale: { title: "Зарегистрировал" } });
  });

  it("старый результат без `judged` читается по исходу: финал — без суда, прочее — с судом", () => {
    const s = research();
    const { run } = startRun(s);
    play(run);
    const { judged: _absent, ...old } = run.result();
    expect(replayRun(s, old).result.judged).toBe(false);
    const { run: graded } = startRun(exampleE1());
    play(graded);
    const { judged: _too, ...oldGraded } = graded.result();
    expect(replayRun(exampleE1(), oldGraded).result).toMatchObject({ outcome: "success", judged: true });
  });

  it("решение и переопределения теста приходят от вызывающего: подделка `judged` не меняет суд", () => {
    const s = named();
    const { run } = startRun(s);
    play(run);
    const forged = { ...run.result(), judged: false, outcome: "finale" };
    const verdict = replayRun(s, forged, { judged: true });
    expect(verdict.result.outcome).toBe("success");
    expect(verdict.consistent).toBe(false);
    s.goal!.checks[3].id = "topic";
    const { run: wrong } = startRun(s, { checks: { topic: { critical: true } } });
    toCardByButton(wrong);
    fillCard(wrong);
    wrong.commitField("topic", "Другая тема");
    saveAndConfirm(wrong);
    expect(replayRun(s, wrong.result(), { checks: { topic: { critical: true } } })).toMatchObject({ consistent: true, result: { outcome: "fail" } });
    expect(replayRun(s, wrong.result()).result.outcome).toBe("partial");
  });
});
