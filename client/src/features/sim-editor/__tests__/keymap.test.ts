/**
 * @module features/sim-editor/__tests__/keymap
 * @description Plan Э2, task 3: the one key map of the editor window (decision Э2-5). The menus, the
 * button tips, the key handler and the «Сочетания клавиш» window read the same table; where the focus
 * is decides whether the window takes a combination (subsection 5.3 «Клавиатура окна», decision 68).
 */
import { describe, it, expect } from "vitest";
import {
  KEY_GROUPS, RESERVED_COMBOS, ALWAYS_COMMANDS, chordOf, resolveKey, shortcutOf, allBindings,
} from "../keymap";

/** A keyboard event as the browser gives it, by physical key. */
function ev(code: string, mods: { ctrl?: boolean; alt?: boolean; shift?: boolean; meta?: boolean } = {}, key = "") {
  return new KeyboardEvent("keydown", {
    code, key, ctrlKey: !!mods.ctrl, altKey: !!mods.alt, shiftKey: !!mods.shift, metaKey: !!mods.meta,
  });
}

describe("сочетание из события", () => {
  it("буквы и цифры — по физической клавише, модификаторы по порядку Ctrl, Alt, Shift", () => {
    expect(chordOf(ev("KeyS", { ctrl: true }, "ы"))).toBe("Ctrl+S");
    expect(chordOf(ev("KeyZ", { ctrl: true, shift: true }))).toBe("Ctrl+Shift+Z");
    expect(chordOf(ev("KeyB", { ctrl: true, alt: true }))).toBe("Ctrl+Alt+B");
    expect(chordOf(ev("Digit2", { alt: true }))).toBe("Alt+2");
  });

  it("скобки, косая черта, стрелки, функциональные клавиши", () => {
    expect(chordOf(ev("BracketRight", { ctrl: true, shift: true }, "}"))).toBe("Ctrl+Shift+]");
    expect(chordOf(ev("BracketLeft", { ctrl: true }))).toBe("Ctrl+[");
    expect(chordOf(ev("Slash", { ctrl: true }, "."))).toBe("Ctrl+/");
    expect(chordOf(ev("ArrowUp", { alt: true, shift: true }))).toBe("Alt+Shift+↑");
    expect(chordOf(ev("F8", { shift: true }))).toBe("Shift+F8");
    expect(chordOf(ev("Enter", { ctrl: true }))).toBe("Ctrl+Enter");
    expect(chordOf(ev("Escape"))).toBe("Esc");
    expect(chordOf(ev("ContextMenu"))).toBe("ContextMenu");
  });

  it("одиночный модификатор — не сочетание", () => {
    expect(chordOf(ev("ControlLeft", { ctrl: true }))).toBeNull();
    expect(chordOf(ev("ShiftLeft", { shift: true }))).toBeNull();
  });
});

describe("перехват по месту фокуса (решение 68)", () => {
  it("на холсте, в дереве и на карте окно берёт свои сочетания", () => {
    expect(resolveKey("Ctrl+Z", false)).toBe("undo");
    expect(resolveKey("Ctrl+Shift+Z", false)).toBe("redo");
    expect(resolveKey("F2", false)).toBe("rename");
    expect(resolveKey("Delete", false)).toBe("delete");
    expect(resolveKey("Alt+Shift+↑", false)).toBe("moveUp");
    expect(resolveKey("Alt+Shift+↓", false)).toBe("moveDown");
    expect(resolveKey("Shift+F10", false)).toBe("contextMenu");
    expect(resolveKey("ContextMenu", false)).toBe("contextMenu");
    expect(resolveKey("Ctrl+/", false)).toBe("keysHelp");
    expect(resolveKey("Alt+3", false)).toBe("viewGallery");
  });

  it("в поле ввода — только Ctrl+S, Ctrl+B, Ctrl+Alt+B", () => {
    expect(resolveKey("Ctrl+S", true)).toBe("save");
    expect(resolveKey("Ctrl+B", true)).toBe("toggleLeft");
    expect(resolveKey("Ctrl+Alt+B", true)).toBe("toggleRight");
    for (const chord of ["Ctrl+Z", "Ctrl+A", "Ctrl+D", "Delete", "F2", "Ctrl+C", "Ctrl+V", "Esc", "Ctrl+Shift+S"]) {
      expect(resolveKey(chord, true)).toBeNull();
    }
    expect([...ALWAYS_COMMANDS].sort()).toEqual(["save", "toggleLeft", "toggleRight"]);
  });

  it("сочетание не из карты окно не берёт", () => {
    expect(resolveKey("Ctrl+Q", false)).toBeNull();
  });
});

describe("одна карта для меню, подсказок и справки", () => {
  it("подписи сочетаний меню берутся из карты", () => {
    expect(shortcutOf("save")).toBe("Ctrl+S");
    expect(shortcutOf("publish")).toBe("Ctrl+Shift+S");
    expect(shortcutOf("moveUp")).toBe("Alt+Shift+↑");
    expect(shortcutOf("layerFront")).toBe("Ctrl+Shift+]");
    expect(shortcutOf("keysHelp")).toBe("Ctrl+/");
  });

  it("группы окна «Сочетания клавиш» — как в эскизе 3.18", () => {
    expect(KEY_GROUPS.map((g) => g.title)).toEqual(["Файл", "Правка", "Вид", "Сценарий", "Холст и дерево", "Справка"]);
    const edit = KEY_GROUPS[1].rows.map((r) => [r.title, r.keys]);
    expect(edit).toEqual([
      ["Отменить", "Ctrl+Z"], ["Повторить", "Ctrl+Shift+Z"], ["Вырезать", "Ctrl+X"], ["Копировать", "Ctrl+C"],
      ["Вставить", "Ctrl+V"], ["Дублировать", "Ctrl+D"], ["Переименовать", "F2"], ["Удалить", "Delete"],
      ["Выделить всё на сцене", "Ctrl+A"],
    ]);
    expect(KEY_GROUPS[4].rows.map((r) => r.keys)).toEqual([
      "←→↑↓", "Shift+←→↑↓", "Ctrl+колесо мыши", "Ctrl+]", "Ctrl+[", "Ctrl+Shift+]", "Ctrl+Shift+[",
      "Shift+F10", "Alt+Shift+↑↓", "Esc",
    ]);
  });

  it("одно сочетание — одно действие", () => {
    const chords = allBindings().map((b) => b.chord);
    expect(new Set(chords).size).toBe(chords.length);
  });

  it("ни одно сочетание окна не входит в перечень «не отменяются»", () => {
    expect(RESERVED_COMBOS).toEqual(expect.arrayContaining([
      "Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+Shift+T", "Ctrl+Tab", "Ctrl+L", "Ctrl+R", "F5", "F11", "F12", "Alt+F4", "Alt+Tab",
    ]));
    for (const b of allBindings()) expect(RESERVED_COMBOS).not.toContain(b.chord);
    for (const chord of RESERVED_COMBOS) expect(resolveKey(chord, false)).toBeNull();
  });
});
