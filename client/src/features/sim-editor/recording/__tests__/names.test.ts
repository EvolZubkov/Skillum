/**
 * @module features/sim-editor/recording/__tests__/names.test
 * @description Task Р8 of the recording import: template names, numbering that goes on from the scenario and never
 * moves, hints from window titles without their common part, and a name that is never empty (decision 16, card 19.8).
 */
import { describe, expect, it } from "vitest";
import { NameBook, nameOrTemplate, templateName, templateNumber, titleHints } from "../names";

describe("названия по шаблону", () => {
  it("три цифры, больше — когда нужно", () => {
    expect(templateName("scene", 1)).toBe("Сцена 001");
    expect(templateName("element", 12)).toBe("Элемент 012");
    expect(templateName("scene", 1000)).toBe("Сцена 1000");
    expect(templateNumber("scene", "Сцена 007")).toBe(7);
    expect(templateNumber("scene", "Сцена 7")).toBeNull();
    expect(templateNumber("element", "Сцена 007")).toBeNull();
    expect(templateNumber("scene", "Карточка")).toBeNull();
  });

  it("нумерация продолжает сценарий", () => {
    const book = new NameBook({ scenes: ["Сцена 002", "Рабочий стол", "Сцена 010"], elements: ["Элемент 001"] });
    expect(book.name("scene", "1")).toBe("Сцена 011");
    expect(book.name("element", "5")).toBe("Элемент 002");
  });

  it("номер не меняется, освобождённый не выдаётся снова, остальные не перенумеровываются", () => {
    const book = new NameBook();
    expect(["1", "2", "3", "4"].map((k) => book.name("scene", k))).toEqual([
      "Сцена 001",
      "Сцена 002",
      "Сцена 003",
      "Сцена 004",
    ]);
    book.release("scene", "3");
    expect(book.name("element", "3")).toBe("Элемент 001");
    expect(book.name("scene", "4")).toBe("Сцена 004");
    book.release("element", "3");
    expect(book.name("scene", "3")).toBe("Сцена 005");
  });

  it("пустое название возвращается к шаблону", () => {
    expect(nameOrTemplate("  ", "Сцена 003")).toBe("Сцена 003");
    expect(nameOrTemplate(null, "Сцена 003")).toBe("Сцена 003");
    expect(nameOrTemplate(" Карточка ", "Сцена 003")).toBe("Карточка");
  });
});

describe("подсказка по заголовку окна", () => {
  it("общая часть в начале и в конце отбрасывается, повтор получает номер", () => {
    expect(
      titleHints([
        "СЭД · Рабочий стол — Mozilla Firefox",
        "СЭД · Входящие документы — Mozilla Firefox",
        "СЭД · Входящий документ (новый) — Mozilla Firefox",
        null,
        "СЭД · Входящие документы — Mozilla Firefox",
      ]),
    ).toEqual(["Рабочий стол", "Входящие документы", "Входящий документ (новый)", null, "Входящие документы 2"]);
  });

  it("слово не режется: общая часть — только до разделителя", () => {
    expect(titleHints(["Входящие", "Входящий"])).toEqual(["Входящие", "Входящий"]);
  });

  it("один заголовок на все экраны — подсказка он сам, с номерами повторов", () => {
    expect(titleHints(["СЭД", "СЭД", undefined])).toEqual(["СЭД", "СЭД 2", null]);
  });
});
