/**
 * @module tests/sim-protocol-rows
 * @description The protocol rows of the author's test run (`shared/sim/protocol-rows`;
 * PLAN_sim_e5_run.md, task 2): every kind of event in words, the way it was done, the system cost,
 * and the tags of stage Р1 — none on an accepted action, no «путь» and no «веха маршрута».
 */
import { describe, it, expect } from "vitest";
import type { SimEvent } from "@shared/sim/contract";
import { createRun } from "@shared/sim/engine";
import { costText, protocolRows, protocolTime } from "@shared/sim/protocol-rows";
import { playable } from "@shared/sim/variant";
import { exampleE1 } from "./helpers/sim-example";

const view = () => playable(exampleE1());
const rows = (events: SimEvent[]) => protocolRows(events, view());

describe("строки протокола", () => {
  it("время m:ss и цена с запятой", () => {
    expect(protocolTime(0)).toBe("0:00");
    expect(protocolTime(72_400)).toBe("1:12");
    expect(costText(0.5)).toBe("0,5");
    expect(costText(1)).toBe("1");
  });

  it("вход на сцену — её название, без способа и цены", () => {
    expect(rows([{ t: 0, type: "enter", scene: "home" }])[0]).toEqual({
      t: 0, time: "0:00", action: "Вход: Рабочий стол", via: "", cost: "",
    });
  });

  it("принятое действие без метки: название зоны, мышь, системная цена", () => {
    const [r] = rows([{ t: 3000, type: "action", scene: "home", id: "home-inbox", step: "progress", role: "path" }]);
    expect(r).toEqual({ t: 3000, time: "0:03", action: "«Входящие»", via: "мышь", cost: "1" });
  });

  it("сочетание клавиш — само сочетание, клавиатура, цена клавиши", () => {
    const [r] = rows([{ t: 10_000, type: "action", scene: "list", id: "list-ctrl-n", via: "keyboard", step: "idle" }]);
    expect(r.action).toBe("Ctrl+N");
    expect(r.via).toBe("клавиатура");
    expect(r.cost).toBe("0,5");
    expect(r.tag).toBeUndefined();
  });

  it("промах, отказ, значение (текст без via — набор), операция, подсказка, провал — со своими метками", () => {
    const r = rows([
      { t: 6000, type: "miss", scene: "home", x: 1, y: 1 },
      { t: 7000, type: "blocked", scene: "home", id: "home-inbox" },
      { t: 8000, type: "value", scene: "form", field: "num", value: "ВХ-1183", correct: true, via: "paste" },
      { t: 9000, type: "value", scene: "form", field: "topic", value: "Не то", correct: false },
      { t: 9500, type: "value", scene: "form", field: "urgent", value: "true", correct: null },
      { t: 10_000, type: "op", scene: "form", id: "register" },
      { t: 11_000, type: "hint", scene: "form", target: "field:num" },
      { t: 12_000, type: "hintclose", scene: "form" },
      { t: 13_000, type: "goal", scene: "form", outcome: "fail", end: "abort", error: "Удалён документ" },
    ]);
    expect(r.map((x) => [x.action, x.tag?.text, x.via, x.cost])).toEqual([
      ["Мимо зон", "промах", "мышь", "1"],
      ["«Входящие»", "отказ", "мышь", "—"],
      ["Рег. номер = ВХ-1183", "верно", "вставка", "1"],
      ["Тема = Не то", "неверно", "набор", "1"],
      ["Срочно = отмечен", undefined, "мышь", "1"],
      ["Документ зарегистрирован", "операция", "", "—"],
      ["Подсказка", "подсказка", "", "—"],
      ["Подсказка закрыта", undefined, "", "—"],
      ["Провал: Удалён документ", "провал", "", "—"],
    ]);
  });

  it("исход цели словами", () => {
    expect(rows([{ t: 0, type: "goal", scene: "done", outcome: "partial", end: "final" }])[0].action).toBe("Цель достигнута частично");
    expect(rows([{ t: 0, type: "exit" }])[0].action).toBe("Выход досрочно");
  });

  it("настоящий прогон движком: ни «путь», ни «веха маршрута», у принятых действий меток нет", () => {
    let now = 0;
    const run = createRun(exampleE1(), { now: () => now });
    now = 3000;
    run.trigger("home-inbox");
    now = 6000;
    run.trigger("list-create");
    const r = protocolRows(run.result().events, view());
    expect(r.map((x) => x.action)).toEqual(["Вход: Рабочий стол", "«Входящие»", "Вход: Входящие", "«+ Создать»", expect.stringMatching(/^Вход: /)]);
    expect(r.some((x) => x.tag && /путь|веха/.test(x.tag.text))).toBe(false);
    expect(r.filter((x) => x.via === "мышь").every((x) => x.tag === undefined)).toBe(true);
  });
});
