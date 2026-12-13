/**
 * @module features/sim-editor/window/toolbar
 * @description The toolbar of the editor window (subsection 5.3 «Панель инструментов», decisions 70,
 * 102): «Сохранить» and «Опубликовать» first, undo and redo, the clipboard and delete, the three views,
 * the canvas tools while a scene is open, «Проверки» coloured by the problems, «Тестовый прогон» with
 * the run device, the panel toggles. Tips carry the shortcut from the key map. Tools of later stages
 * stand in place and are disabled (plan Э2, decision Э2-9).
 */
import { useState, type ReactNode } from "react";
import { IconButton, Select, Separator, Tag } from "@skillum/ui-kit";
import { shortcutOf, type KeyCommand } from "../keymap";
import { Icon } from "./icons";
import type { MenuCommand } from "./menus";
import type { SaveStatus } from "./save-status";

/** The view of the centre. */
export type EditorView = "scene" | "map" | "gallery";

/** Props of {@link Toolbar}. */
export interface ToolbarProps {
  save: SaveStatus;
  canUndo: boolean;
  canRedo: boolean;
  /** Undo and redo tips name the edit: «Отменить: Переименовать сцену». */
  undoLabel: string | null;
  redoLabel: string | null;
  canDelete: boolean;
  view: EditorView;
  /** A scene is open in the «Сцена» view, so the canvas tools stand on the bar. */
  sceneOpen: boolean;
  errors: number;
  warnings: number;
  checksOpen: boolean;
  devices: { id: string; title: string }[];
  leftPanel: boolean;
  rightPanel: boolean;
  onCommand: (command: MenuCommand) => void;
}

/**
 * A tip with the shortcut of a command: «Сохранить (Ctrl+S)».
 *
 * @param label - The action.
 * @param command - Its key command.
 * @returns The tip.
 */
const tip = (label: string, command: KeyCommand) => (shortcutOf(command) ? `${label} (${shortcutOf(command)})` : label);

/**
 * A button of the toolbar.
 *
 * @param p - Icon, label, tip, state and action.
 * @returns The button.
 */
function Tool(p: { icon: string; label: string; title?: string; size?: "m" | "l"; active?: boolean; disabled?: boolean; onClick?: () => void; style?: React.CSSProperties }) {
  return (
    <IconButton
      icon={<Icon name={p.icon} />}
      aria-label={p.label}
      title={p.title ?? p.label}
      size={p.size ?? "l"}
      active={p.active}
      disabled={p.disabled}
      onClick={p.onClick}
      style={p.style}
    />
  );
}

/**
 * A group of toolbar buttons.
 *
 * @param p - The buttons.
 * @returns The group.
 */
const Group = ({ children }: { children: ReactNode }) => <div className="ou-iconbtn-group">{children}</div>;

/** A vertical rule between groups. */
const Sep = () => <Separator orientation="vertical" decorative={false} />;

/** The toolbar. */
export function Toolbar(p: ToolbarProps) {
  const [runDevice, setRunDevice] = useState<string | undefined>(undefined);
  const shownDevice = p.devices.some((d) => d.id === runDevice) ? runDevice : p.devices[0]?.id;
  const run = p.onCommand;
  const checksColor = p.errors ? "var(--ou-error-default)" : p.warnings ? "var(--ou-warning-default)" : "var(--ou-fg-subtle)";
  return (
    <div className="tb-simed-toolbar" role="toolbar" aria-label="Панель инструментов">
      <Group>
        <Tool icon="save" label="Сохранить" title={p.save.saveHint} disabled={!p.save.canSave} onClick={() => run("save")} />
        <Tool icon="upload" label="Опубликовать" title={p.save.publishHint} disabled={!p.save.canPublish} onClick={() => run("publish")} />
      </Group>
      <Sep />
      <Group>
        <Tool icon="undo-2" label="Отменить" title={tip(p.undoLabel ? `Отменить: ${p.undoLabel}` : "Отменить", "undo")} disabled={!p.canUndo} onClick={() => run("undo")} />
        <Tool icon="redo-2" label="Повторить" title={tip(p.redoLabel ? `Повторить: ${p.redoLabel}` : "Повторить", "redo")} disabled={!p.canRedo} onClick={() => run("redo")} />
      </Group>
      <Sep />
      <Group>
        <Tool icon="scissors" label="Вырезать" title={tip("Вырезать", "cut")} disabled />
        <Tool icon="copy" label="Копировать" title={tip("Копировать", "copy")} disabled />
        <Tool icon="clipboard-paste" label="Вставить" title={tip("Вставить", "paste")} disabled />
        <Tool icon="trash-2" label="Удалить" title={tip("Удалить", "delete")} disabled={!p.canDelete} onClick={() => run("delete")} />
      </Group>
      <Sep />
      <Group>
        <Tool icon="square-mouse-pointer" label={tip("Сцена", "viewScene")} size="m" active={p.view === "scene"} onClick={() => run("viewScene")} />
        <Tool icon="waypoints" label={tip("Карта", "viewMap")} size="m" active={p.view === "map"} onClick={() => run("viewMap")} />
        <Tool icon="layout-grid" label={tip("Галерея изображений", "viewGallery")} size="m" active={p.view === "gallery"} onClick={() => run("viewGallery")} />
      </Group>
      <Sep />
      {p.sceneOpen && (
        <>
          <Group>
            <Tool icon="mouse-pointer-2" label="Выбор (V)" active disabled />
            <Tool icon="square" label="Прямоугольная зона (R)" disabled />
            <Tool icon="circle" label="Эллипс (E)" disabled />
            <Tool icon="pentagon" label="Многоугольник (P)" disabled />
            <Tool icon="text-cursor-input" label="Место поля (F)" disabled />
          </Group>
          <Sep />
          <Group>
            <Tool icon="rectangle-ellipsis" label="Показывать поля" disabled />
            <Tool icon="square-dashed" label="Показывать зоны действий" active disabled />
          </Group>
          <Sep />
          <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
            <Tool icon="minus" label="Уменьшить" disabled />
            <span style={{ display: "inline-flex", ["--ou-select-min-width" as string]: "100px" }}>
              <Select aria-label="Масштаб" options={[{ value: "fit", label: "Вписать в окно" }]} value="fit" disabled />
            </span>
            <Tool icon="plus" label="Увеличить" disabled />
            <Tool icon="maximize" label="Вписать в окно" disabled />
          </div>
          <Sep />
        </>
      )}
      <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Tool icon="bug" label="Проверки" active={p.checksOpen} style={{ color: checksColor }} onClick={() => run("toggleChecks")} />
        {p.errors > 0 && <Tag tone="error" size="s">{String(p.errors)}</Tag>}
        {p.warnings > 0 && <Tag tone="warning" size="s">{String(p.warnings)}</Tag>}
      </span>
      <Sep />
      <Tool icon="monitor-play" label="Тестовый прогон" disabled />
      <span style={{ position: "relative", display: "inline-flex", ["--ou-select-min-width" as string]: "150px" }}>
        <Select
          aria-label="Устройство прогона"
          options={p.devices.map((d) => ({ value: d.id, label: d.title }))}
          value={shownDevice}
          onChange={setRunDevice}
        />
      </span>
      <Sep />
      <Group>
        <Tool icon="panel-left" label={tip("Панель «Структура»", "toggleLeft")} active={p.leftPanel} onClick={() => run("toggleLeft")} />
        <Tool icon="panel-right" label={tip("Панель свойств", "toggleRight")} active={p.rightPanel} onClick={() => run("toggleRight")} />
      </Group>
    </div>
  );
}
