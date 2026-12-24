/**
 * @module tests/sim-player-mask
 * @description The player applies a text field's input mask while the participant types: the
 * empty field shows the template with underscores, a character that does not fit is not typed,
 * constants appear by themselves, and the committed value carries them.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SCENARIO_FORMAT, type Scenario } from "@shared/sim/contract";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";

const scenario = {
  format: SCENARIO_FORMAT,
  version: 3,
  kind: "control",
  meta: { title: "Маска", task: "Введите номер" },
  media: [{ id: "form", title: "form", file: "form.png", w: 400, h: 200 }],
  fields: [{
    id: "num", title: "Рег. номер", kind: "text", fill: "keyboard", mask: "ВХ-0000",
    correct: { answerKind: "text", join: "any", rules: [{ kind: "text", match: "wildcard", value: "ВХ-1183" }] },
  }],
  goal: { checks: [] },
  variants: [{
    id: "d", title: "Монитор", preset: "custom", type: "desktop", screen: { w: 400, h: 200 }, start: "form",
    scenes: [{
      id: "form",
      elements: [{ id: "bg", media: "form", x: 0, y: 0 }],
      fields: [{ field: "num", x: 10, y: 10, w: 200, h: 40 }],
      zones: [],
    }],
  }],
} as unknown as Scenario;

let mounted: MountedPlayer | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  host?.remove();
  host = null;
  document.getElementById("tbsim-css")?.remove();
});

/** Mount the player and return its field input. */
function mount(): HTMLInputElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  mounted = mountPlayer(host, { scenario, mediaUrl: (f) => f, onClose: () => undefined });
  const input = host.querySelector<HTMLInputElement>(".tbsim__input");
  if (!input) throw new Error("field input not drawn");
  return input;
}

/** Type text as the browser would: the value changes, then `input` fires. */
function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.setSelectionRange(value.length, value.length);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("маска текстового поля в плеере", () => {
  it("пустое поле показывает шаблон с подчёркиваниями", () => {
    expect(mount().placeholder).toBe("ВХ-____");
  });

  it("неподходящий символ не вводится, постоянные символы ставятся сами", () => {
    const input = mount();
    input.focus();
    type(input, "1");
    expect(input.value).toBe("ВХ-1");
    type(input, "ВХ-1x");
    expect(input.value).toBe("ВХ-1");
    type(input, "ВХ-1183");
    expect(input.value).toBe("ВХ-1183");
  });

  it("фиксирует значение с постоянными символами, проверка судит его", () => {
    const input = mount();
    input.focus();
    type(input, "1183");
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(mounted?.run?.value("num")).toBe("ВХ-1183");
    expect(mounted?.run?.isWrong("num")).toBe(false);
  });
});
