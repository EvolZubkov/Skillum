/**
 * @module features/sim-editor/tree/row-menus
 * @description The menus of a tree row: «…» and the right click on a scene (card 3.4) and «+» of a
 * scene, «Добавить в сцену» (card 3.3), «+» of the «Поля» branch (plan Э4), «…» of an event of the «Реакции» tab
 * (plan Э4, task 4), «…» of a key binding (plan Э4, task 5), of a field, an operation and a goal check (cards 3.20, 3.22,
 * 3.23). Items whose action belongs to a later stage stand in place,
 * disabled (plan Э2, decision Э2-9); «Переместить вверх» of the first row and «вниз» of the last, and
 * «Сделать стартовой» of the start scene are disabled too.
 */
import { insertObjectItems } from "../canvas/menus";
import { DIV, item, type MenuDividerEntry, type MenuEntry } from "../window/menus";

/** What the scene menu depends on. */
export interface SceneMenuState {
  isStart: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
}

/**
 * «…» of a scene row (card 3.4).
 *
 * @param s - The state of the scene.
 * @returns The entries.
 */
export function sceneRowMenu(s: SceneMenuState): (MenuEntry | MenuDividerEntry)[] {
  const later = true;
  return [
    item("addScene", "Добавить сцену", "plus"),
    item("duplicate", "Дублировать", "copy-plus"),
    item("cut", "Вырезать", "scissors", { disabled: later }),
    item("copy", "Копировать", "copy", { disabled: later }),
    item("paste", "Вставить", "clipboard-paste", { disabled: later }),
    item("rename", "Переименовать", "pencil"),
    DIV,
    item("moveUp", "Переместить вверх", "arrow-up", { disabled: !s.canMoveUp }),
    item("moveDown", "Переместить вниз", "arrow-down", { disabled: !s.canMoveDown }),
    item("moveToStage", "Переместить в этап", "layers", { submenu: true, disabled: later }),
    DIV,
    item("makeStart", "Сделать стартовой", "circle-play", { disabled: s.isStart }),
    DIV,
    item("delete", "Удалить", "trash-2", { danger: true }),
  ];
}

/**
 * «+» of the «Поля» branch: the kinds of a new field of the scenario (plan Э4, task 2), as «Новое поле ▸» of the choice
 * of a field names them (card 5.8).
 *
 * @returns The entries.
 */
export function fieldAddMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("newFieldText", "Текст", "text-cursor-input"),
    item("newFieldCheck", "Флажок", "square-check"),
    item("newFieldChoice", "Выбор", "circle-dot"),
  ];
}

/**
 * «…» of an event of the «Реакции» tab: what its panel does, and the source of the event.
 *
 * @param written - The event has reactions.
 * @param source - The event has a source other than the scene (a zone, a key binding, a field place).
 * @returns The entries.
 */
export function eventRowMenu(written: boolean, source: boolean): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("rxAddEffect", "Добавить реакцию", "plus", { disabled: written ? "У события уже есть реакции: добавляйте их в ветку" : false }),
    item("rxAddCase", "Добавить условие", "split"),
    DIV,
    item("rxSource", "Перейти к источнику", "arrow-right", { disabled: !source }),
    DIV,
    item("rxClear", "Убрать все реакции", "trash-2", { danger: true, disabled: !written }),
  ];
}

/**
 * «…» of a key binding row and of its inspector (card 7.1): record the combination, its reactions, remove it.
 *
 * @returns The entries.
 */
export function keyRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [
    item("recordKey", "Записать сочетание", "keyboard"),
    item("reactions", "Реакции…", "zap"),
    DIV,
    item("delete", "Удалить", "trash-2", { danger: true }),
  ];
}

/**
 * The menu of an operation row and of the «…» of its properties (plan Э4, task 6).
 *
 * @returns The entries.
 */
export function operationRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [item("delete", "Удалить операцию", "trash-2", { danger: true })];
}

/**
 * The menu of a goal check row and of the «…» of its properties (plan Э4, task 6).
 *
 * @returns The entries.
 */
export function goalCheckRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [item("delete", "Удалить проверку", "trash-2", { danger: true })];
}

/**
 * The menu of a field row of the «Поля» branch and of the «…» of its properties (card 3.20).
 *
 * @returns The entries.
 */
export function fieldRowMenu(): (MenuEntry | MenuDividerEntry)[] {
  return [item("delete", "Удалить поле", "trash-2", { danger: true })];
}

/**
 * «+» of a scene row: the types a scene holds (card 3.3); an element and a zone go into that scene (plan Э3, task 9).
 *
 * @returns The entries.
 */
export function sceneAddMenu(): (MenuEntry | MenuDividerEntry)[] {
  const later = true;
  return [
    ...insertObjectItems(),
    item("insertFieldPlace", "Поле на сцене…", "rectangle-ellipsis"),
    item("insertKey", "Сочетание клавиш", "keyboard"),
    item("insertMenu", "Меню", "square-menu", { submenu: true, disabled: later }),
  ];
}
