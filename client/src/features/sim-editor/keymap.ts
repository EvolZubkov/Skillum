/**
 * @module features/sim-editor/keymap
 * @description The one key map of the scenario editor window (plan Э2, decision Э2-5; subsection 5.3
 * «Клавиатура окна» of v2-design; decisions 67, 68, 103, 104, 120; card 3.18). The menus take their
 * shortcut labels from it, the toolbar its tips, the window its key handler and the «Сочетания
 * клавиш» window its rows, so a label never drifts from what the key does.
 *
 * Interception follows the focus: on the canvas, in the tree, on the map and anywhere else outside a
 * text field the window takes its combinations and cancels the browser's default; in a text field
 * the field works, and only Ctrl+S, Ctrl+B and Ctrl+Alt+B reach the window. Combinations the browser
 * or the system keep («не отменяются») are never bound.
 */

/** A command of the window a combination runs. */
export type KeyCommand =
  | "save" | "publish"
  | "undo" | "redo" | "cut" | "copy" | "paste" | "duplicate" | "rename" | "delete" | "selectAll"
  | "viewScene" | "viewMap" | "viewGallery" | "fitWindow" | "toggleLeft" | "toggleRight"
  | "runFromStart" | "runFromScene" | "nextProblem" | "prevProblem" | "scenarioProps"
  | "layerForward" | "layerBackward" | "layerFront" | "layerBack" | "contextMenu" | "moveUp" | "moveDown" | "escape"
  | "keysHelp" | "zoomIn" | "zoomOut";

/** One combination and the command it runs. */
export interface KeyBinding {
  /** Normalised as {@link chordOf} gives it. */
  chord: string;
  command: KeyCommand;
}

/** A row of the «Сочетания клавиш» window: an action, its keys as shown, and what they run. */
export interface KeyRow {
  title: string;
  /** The keys as the window and the menus show them. */
  keys: string;
  /** What the keys run; empty for a row the canvas handles itself (arrows, the wheel). */
  bind: KeyBinding[];
}

/** A group of rows: one menu, or the canvas and the tree. */
export interface KeyGroup {
  title: string;
  rows: KeyRow[];
}

/**
 * A row whose keys are one combination running one command.
 *
 * @param title - The action.
 * @param chord - The combination.
 * @param command - The command.
 * @returns The row.
 */
const one = (title: string, chord: string, command: KeyCommand): KeyRow => ({ title, keys: chord, bind: [{ chord, command }] });

/** The groups and rows of card 3.18, in its order. */
export const KEY_GROUPS: readonly KeyGroup[] = [
  { title: "Файл", rows: [one("Сохранить", "Ctrl+S", "save"), one("Опубликовать", "Ctrl+Shift+S", "publish")] },
  {
    title: "Правка",
    rows: [
      one("Отменить", "Ctrl+Z", "undo"), one("Повторить", "Ctrl+Shift+Z", "redo"), one("Вырезать", "Ctrl+X", "cut"),
      one("Копировать", "Ctrl+C", "copy"), one("Вставить", "Ctrl+V", "paste"), one("Дублировать", "Ctrl+D", "duplicate"),
      one("Переименовать", "F2", "rename"), one("Удалить", "Delete", "delete"),
      one("Выделить всё на сцене", "Ctrl+A", "selectAll"),
    ],
  },
  {
    title: "Вид",
    rows: [
      one("Сцена", "Alt+1", "viewScene"), one("Карта", "Alt+2", "viewMap"), one("Галерея изображений", "Alt+3", "viewGallery"),
      one("Вписать в окно", "Ctrl+0", "fitWindow"), one("Левая панель", "Ctrl+B", "toggleLeft"),
      one("Панель свойств", "Ctrl+Alt+B", "toggleRight"),
    ],
  },
  {
    title: "Сценарий",
    rows: [
      one("Тестовый прогон с начала", "Ctrl+Enter", "runFromStart"),
      one("Тестовый прогон с текущей сцены", "Ctrl+Shift+Enter", "runFromScene"),
      one("Следующая проблема", "F8", "nextProblem"), one("Предыдущая проблема", "Shift+F8", "prevProblem"),
      one("Свойства сценария", "Alt+Enter", "scenarioProps"),
    ],
  },
  {
    title: "Холст и дерево",
    rows: [
      { title: "Сдвинуть выделенное", keys: "←→↑↓", bind: [] },
      { title: "Сдвинуть крупнее", keys: "Shift+←→↑↓", bind: [] },
      // Ctrl+«+» and Ctrl+«−» step the scale too (decision Э3-6); the row shows the wheel, as card 3.18 does.
      {
        title: "Масштаб холста", keys: "Ctrl+колесо мыши",
        bind: [
          { chord: "Ctrl+=", command: "zoomIn" }, { chord: "Ctrl+Shift+=", command: "zoomIn" }, { chord: "Ctrl++", command: "zoomIn" },
          { chord: "Ctrl+-", command: "zoomOut" },
        ],
      },
      one("Элемент вперёд на слой", "Ctrl+]", "layerForward"), one("Элемент назад на слой", "Ctrl+[", "layerBackward"),
      one("Элемент на передний план", "Ctrl+Shift+]", "layerFront"),
      one("Элемент на задний план", "Ctrl+Shift+[", "layerBack"),
      {
        title: "Меню выделенного", keys: "Shift+F10",
        bind: [{ chord: "Shift+F10", command: "contextMenu" }, { chord: "ContextMenu", command: "contextMenu" }],
      },
      {
        title: "Переместить строку дерева", keys: "Alt+Shift+↑↓",
        bind: [{ chord: "Alt+Shift+↑", command: "moveUp" }, { chord: "Alt+Shift+↓", command: "moveDown" }],
      },
      one("Снять выделение, закрыть меню", "Esc", "escape"),
    ],
  },
  { title: "Справка", rows: [one("Сочетания клавиш", "Ctrl+/", "keysHelp")] },
];

/**
 * Combinations the browser or the system keep («не отменяются», decision 68): the window never binds
 * them and the recording of a participant's combination does not take them.
 */
export const RESERVED_COMBOS: readonly string[] = [
  "Ctrl+W", "Ctrl+T", "Ctrl+N", "Ctrl+Shift+T", "Ctrl+Tab", "Ctrl+L", "Ctrl+R", "F5", "F11", "F12", "Alt+F4", "Alt+Tab", "Meta",
];

/** Commands that reach the window from a text field too. */
export const ALWAYS_COMMANDS: ReadonlySet<KeyCommand> = new Set<KeyCommand>(["save", "toggleLeft", "toggleRight"]);

/**
 * Every combination of the map.
 *
 * @returns The bindings in table order.
 */
export function allBindings(): KeyBinding[] {
  return KEY_GROUPS.flatMap((g) => g.rows.flatMap((r) => r.bind));
}

const BY_CHORD = new Map(allBindings().map((b) => [b.chord, b.command]));

/** Display label of a command for menus and tips: the first combination bound to it. */
const LABELS = new Map<KeyCommand, string>();
for (const b of allBindings()) if (!LABELS.has(b.command)) LABELS.set(b.command, b.chord === "ContextMenu" ? "Shift+F10" : b.chord);

/**
 * The shortcut label of a command, as menus and button tips show it.
 *
 * @param command - The command.
 * @returns The label, or an empty string for a command without keys.
 */
export function shortcutOf(command: KeyCommand): string {
  return LABELS.get(command) ?? "";
}

const CODE_KEYS: Record<string, string> = {
  BracketLeft: "[", BracketRight: "]", Slash: "/", Backslash: "\\", Comma: ",", Period: ".", Minus: "-", Equal: "=",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc", Enter: "Enter", NumpadEnter: "Enter",
  Delete: "Delete", Backspace: "Backspace", Tab: "Tab", Space: "Space", Home: "Home", End: "End",
  PageUp: "PageUp", PageDown: "PageDown", Insert: "Insert", ContextMenu: "ContextMenu",
  NumpadAdd: "+", NumpadSubtract: "-",
};

/**
 * The normalised combination of a keyboard event: modifiers in the order Ctrl, Alt, Shift, then the
 * physical key — so Ctrl+S is the same on a Russian layout, and Ctrl+Shift+] is not «}».
 *
 * @param e - The event.
 * @returns The combination, or `null` for a lone modifier or an unknown key.
 */
export function chordOf(e: Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">): string | null {
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^(Digit|Numpad)[0-9]$/.test(e.code)) key = e.code.slice(-1);
  else if (/^F([1-9]|1[0-2])$/.test(e.code)) key = e.code;
  else if (e.code in CODE_KEYS) key = CODE_KEYS[e.code];
  else if (e.key === "Escape") key = "Esc";
  else if (e.key === "Enter" || e.key === "Tab" || e.key === "ContextMenu") key = e.key;
  else if (e.code === "MetaLeft" || e.code === "MetaRight") return "Meta";
  if (!key) return null;
  const mods = [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey ? "Shift" : ""].filter(Boolean);
  return [...mods, key].join("+");
}

/**
 * What the window does with a combination where the focus is.
 *
 * @param chord - The combination from {@link chordOf}.
 * @param inTextField - Whether the focus is in a text field (input, text area, editable content).
 * @returns The command to run (the caller cancels the browser default), or `null` to leave the key alone.
 */
export function resolveKey(chord: string | null, inTextField: boolean): KeyCommand | null {
  if (!chord || RESERVED_COMBOS.includes(chord)) return null;
  const command = BY_CHORD.get(chord) ?? null;
  if (!command) return null;
  return inTextField && !ALWAYS_COMMANDS.has(command) ? null : command;
}

/**
 * Whether the author's test run is open over the window (card 11.2; stage К2, task 12). While it is, the keyboard
 * belongs to the player: the console window takes Enter, the arrows, Tab, Ctrl+C and Ctrl+L, the player takes Esc.
 * The views under the run layer stay mounted, so every key listener of the editor that does not belong to a passing
 * gesture asks this first and leaves the key alone.
 *
 * @param doc - The document; the current one by default.
 * @returns `true` while the run layer is in the document.
 */
export function inTestRun(doc: Document = document): boolean {
  return doc.querySelector(".tb-simed-run") !== null;
}

/**
 * Whether an element is a text field, where the field keeps its keys.
 *
 * @param el - The focused element.
 * @returns `true` for a text input, a text area or editable content.
 */
export function isTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"].includes(el.type);
  }
  return el instanceof HTMLElement && el.isContentEditable;
}
