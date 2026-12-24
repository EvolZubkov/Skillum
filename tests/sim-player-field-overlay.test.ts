/**
 * @module tests/sim-player-field-overlay
 * @description «Поле поверх скриншота» in the player (decision 144): the closed field of a list draws the frame and
 * background of its place once `frame.cover` turns them on, the background stops short of the band «Кнопка справа»,
 * and an empty field shows its «Текст в пустом поле» — a masked one shows the mask template while focused.
 */
import { afterEach, describe, expect, it } from "vitest";
import { SCENARIO_FORMAT, type FieldPlacement, type Scenario } from "@shared/sim/contract";
import { mountPlayer, type MountedPlayer } from "@shared/sim/player";

/**
 * A scene with a masked text field, a plain text field and a list.
 *
 * @param list - Extra properties of the list's place.
 * @param over - Extra properties of the field descriptions, by id.
 * @returns The scenario.
 */
function scenario(list: Partial<FieldPlacement> = {}, over: Record<string, object> = {}): Scenario {
  return {
    format: SCENARIO_FORMAT,
    version: 3,
    kind: "control",
    meta: { title: "Поверх скриншота", task: "Заполните форму" },
    look: { text: { placeholderColor: "#AABBCC" } },
    media: [
      { id: "form", title: "form", file: "form.png", w: 600, h: 300 },
      { id: "cities", title: "cities", file: "cities.png", w: 300, h: 80 },
    ],
    fields: [
      { id: "num", title: "Рег. номер", kind: "text", fill: "keyboard", mask: "ВХ-0000", placeholder: "Номер из штампа", ...over.num },
      { id: "topic", title: "Тема", kind: "text", fill: "keyboard", placeholder: "Кратко: о чём документ", ...over.topic },
      {
        id: "city", title: "Город", kind: "choice", placeholder: "Выберите город",
        options: [{ label: "Москва", value: "msk" }, { label: "Казань", value: "kzn" }], ...over.city,
      },
    ],
    goal: { checks: [] },
    variants: [{
      id: "d", title: "Монитор", preset: "custom", type: "desktop", screen: { w: 600, h: 300 }, start: "form",
      scenes: [{
        id: "form",
        elements: [{ id: "bg", media: "form", x: 0, y: 0 }],
        fields: [
          { field: "num", x: 10, y: 10, w: 200, h: 40 },
          { field: "topic", x: 10, y: 60, w: 300, h: 40, frame: { trailing: 40 } },
          {
            field: "city", x: 10, y: 110, w: 300, h: 40, view: "list",
            list: { media: "cities", x: 10, y: 150, rows: [{ value: "msk", x: 10, y: 150, w: 300, h: 40 }, { value: "kzn", x: 10, y: 190, w: 300, h: 40 }] },
            ...list,
          },
        ],
        zones: [],
      }],
    }],
  } as unknown as Scenario;
}

let mounted: MountedPlayer | null = null;
let host: HTMLElement | null = null;

afterEach(() => {
  mounted?.destroy();
  mounted = null;
  host?.remove();
  host = null;
  document.getElementById("tbsim-css")?.remove();
});

/**
 * Mount the player on a scenario.
 *
 * @param s - The scenario.
 * @returns A query over the player's nodes.
 */
function mount(s: Scenario): <T extends HTMLElement>(sel: string) => T {
  host = document.createElement("div");
  document.body.appendChild(host);
  mounted = mountPlayer(host, { scenario: s, mediaUrl: (f) => f, onClose: () => undefined });
  return <T extends HTMLElement>(sel: string) => {
    const n = host!.querySelector<T>(sel);
    if (!n) throw new Error(`${sel} not drawn`);
    return n;
  };
}

describe("закрытый список: рамка и фон места", () => {
  it("без cover список пишет одну подпись, как раньше", () => {
    const pick = mount(scenario())<HTMLElement>('.tbsim__pick[aria-label="Город"]');
    expect(pick.classList.contains("is-framed")).toBe(false);
    expect(pick.style.backgroundImage).toBe("");
  });

  it("с cover рисует рамку и фон, фон не заходит в полосу кнопки — по умолчанию высота места", () => {
    const pick = mount(scenario({ frame: { cover: true, normal: { background: "#F0F0F0", borderColor: "transparent" } } }))<HTMLElement>('.tbsim__pick[aria-label="Город"]');
    expect(pick.classList.contains("is-framed")).toBe(true);
    expect(pick.style.borderColor).toBe("transparent");
    // 300 wide, border 2 on each side (the default), band 40: the background stops at 256 px.
    expect(pick.style.backgroundImage).toContain("256px");
    expect(pick.style.paddingRight).toBe("52px");
    // The background stays inside the border and does not tile: the screenshot's border shows through a transparent one.
    expect(pick.style.backgroundClip).toBe("padding-box");
    expect(pick.style.backgroundRepeat).toBe("no-repeat");
  });

  it("пустой список показывает текст в пустом поле цветом из вида системы; выбор его заменяет", () => {
    const $ = mount(scenario({ frame: { cover: true } }));
    const pick = $<HTMLElement>('.tbsim__pick[aria-label="Город"]');
    expect(pick.textContent).toBe("Выберите город");
    expect(pick.style.color).toBe("rgb(170, 187, 204)");
    pick.click();
    $<HTMLElement>(".tbsim__row").click();
    const chosen = $<HTMLElement>('.tbsim__pick[aria-label="Город"]');
    expect(chosen.textContent).toBe("Москва");
    expect(chosen.style.color).not.toBe("rgb(170, 187, 204)");
  });

  it("начальное значение прячет текст в пустом поле", () => {
    const pick = mount(scenario({}, { city: { initial: "kzn" } }))<HTMLElement>('.tbsim__pick[aria-label="Город"]');
    expect(pick.textContent).toBe("Казань");
  });
});

describe("текст в пустом поле у текстового поля", () => {
  it("без маски — свой текст; цвет — из вида системы", () => {
    const topic = mount(scenario())<HTMLInputElement>('.tbsim__input[aria-label="Тема"]');
    expect(topic.placeholder).toBe("Кратко: о чём документ");
    expect(topic.style.getPropertyValue("--tbsim-ph")).toBe("#AABBCC");
  });

  it("с маской: вне фокуса свой текст, в фокусе шаблон маски", () => {
    const num = mount(scenario())<HTMLInputElement>('.tbsim__input[aria-label="Рег. номер"]');
    expect(num.placeholder).toBe("Номер из штампа");
    num.focus();
    expect(num.placeholder).toBe("ВХ-____");
    num.blur();
    expect(num.placeholder).toBe("Номер из штампа");
  });

  it("с маской без своего текста — шаблон всегда, как раньше", () => {
    const num = mount(scenario({}, { num: { placeholder: undefined } }))<HTMLInputElement>('.tbsim__input[aria-label="Рег. номер"]');
    expect(num.placeholder).toBe("ВХ-____");
  });

  it("полоса справа у текстового поля: фон короче, текст в неё не заходит", () => {
    const topic = mount(scenario())<HTMLInputElement>('.tbsim__input[aria-label="Тема"]');
    expect(topic.style.backgroundImage).toContain("256px");
    expect(topic.style.paddingRight).toBe("52px");
  });
});
