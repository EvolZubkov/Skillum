/**
 * @module features/sim-editor/tree/row-menus
 * @description The menus of a tree row: «…» and the right click on a scene (card 3.4) and «+» of a
 * scene, «Добавить в сцену» (card 3.3). Items whose action belongs to a later stage stand in place,
 * disabled (plan Э2, decision Э2-9); «Переместить вверх» of the first row and «вниз» of the last, and
 * «Сделать стартовой» of the start scene are disabled too.
 */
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
 * «+» of a scene row: the types a scene holds (card 3.3), each of the canvas stage.
 *
 * @returns The entries.
 */
export function sceneAddMenu(): (MenuEntry | MenuDividerEntry)[] {
  const later = true;
  return [
    item("insertElement", "Элемент", "image", { submenu: true, disabled: later }),
    item("insertZone", "Зона", "square-dashed", { submenu: true, disabled: later }),
    item("insertFieldPlace", "Поле на сцене…", "rectangle-ellipsis", { disabled: later }),
    item("insertKey", "Сочетание клавиш", "keyboard", { disabled: later }),
    item("insertMenu", "Меню", "square-menu", { submenu: true, disabled: later }),
  ];
}
