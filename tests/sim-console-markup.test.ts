/**
 * @module tests/sim-console-markup
 * @description Console output text (`shared/sim/console/markup.ts`; exchange-format.md, section 6.1): templates
 * with fields and line arguments, the markup styles, the escaped bracket and dropped ANSI escapes.
 */
import { describe, expect, it } from "vitest";
import { fillTemplate, parseMarkup, plainText } from "@shared/sim/console/markup";

describe("вывод консоли", () => {
  it("подставляет поля и аргументы, неизвестное — пусто", () => {
    const field = (id: string) => ({ hostname: "core-1" })[id] ?? "";
    const arg = (id: string) => ({ name: "eth0" })[id];
    expect(fillTemplate("{{hostname}}(config-if)# {{arg.name}} {{nope}}{{arg.x}}", field, arg)).toBe("core-1(config-if)# eth0 ");
  });

  it("разбирает стили, вложение и закрытие, экранированную скобку", () => {
    expect(parseMarkup("[ok]OK[/] [b][err]x[/]y[/] \\[ok] [foo]")).toEqual([
      { text: "OK", styles: ["ok"] },
      { text: " ", styles: [] },
      { text: "x", styles: ["b", "err"] },
      { text: "y", styles: ["b"] },
      { text: " [ok] [foo]", styles: [] },
    ]);
  });

  it("выбрасывает ANSI-escape и отдаёт простой текст", () => {
    expect(plainText("\u001b[31m[warn]Внимание[/]")).toBe("Внимание");
  });
});
