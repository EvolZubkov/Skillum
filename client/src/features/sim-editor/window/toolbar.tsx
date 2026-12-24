/**
 * @module features/sim-editor/window/toolbar
 * @description The toolbar of the editor window (subsection 5.3 «Панель инструментов», decisions 70,
 * 102): «Сохранить» and «Опубликовать» first, undo and redo, the clipboard and delete, the three views,
 * the canvas tools while a scene is open, «Проверки» coloured by the problems, «Тестовый прогон» with
 * the run device, the panel toggles. Tips carry the shortcut from the key map. Tools of later stages
 * stand in place and are disabled (plan Э2, decision Э2-9). Stage Э3 brings the canvas tools to life: «Выбор» and
 * the three zone shapes, «Показывать зоны действий», the scale (decisions Э3-6, Э3-7); the gallery view has neither
 * the canvas tools nor the scale (decision Э3-17). Stage Э4 brings «Место поля» and «Показывать поля» (decision Э4-7).
 * Stage Э8: on the map the same place holds the tools of the map (finding 6 of the Э8 acceptance, owner decision
 * 2026-10-17; card 10.5): «Миникарта» and «Упорядочить автоматически», the views «Маршруты» and «Переходы», the route
 * shown, «Подсветить оптимум» and the scale; the routes shown are the check boxes of the layers menu (card 10.13).
 * «Миникарта» is a toggle, pressed by default, in both views (card 10.11, PLAN_sim_minimap.md); «Упорядочить
 * автоматически» stands disabled (rule Э2-9). On the second
 * level of the map (finding 7): «Редактировать сцену», the view toggles of the canvas (disabled), the route shown and the
 * scale of the level — it opens fitted, and «−», «+», the list and Ctrl+0 work as on the canvas (decision К9).
 * A narrow window (owner, 2026-12-22; cards 3.25–3.28): the bar never wraps nor scrolls. It first gets compact — the
 * scale without its list, the device of the run and the route layers as icons — then moves whole groups into «Ещё» at
 * its end, right to left: the panel toggles, the tools of the map, the view toggles of the canvas.
 * Saving, undo, the views, the drawing tools, «Проверки» and «Тестовый прогон» never leave. The width is tracked
 * continuously, so the groups come back when the window grows.
 * The theme switch (card 3.8, owner 2026-12-23) stands apart at the right edge of the bar and never leaves it either:
 * the moon while light, the sun while dark, as the switch in the headers of the other windows.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button, IconButton, SegmentedControl, Select, Separator, Tag } from "@skillum/ui-kit";
import { shortcutOf, type KeyCommand } from "../keymap";
import { Icon } from "./icons";
import { NO_SCENES, type MenuCommand, type MenuEntry, type PopupEntry } from "./menus";
import { PopupMenu } from "./popup-menu";
import { shownRoutes, toggleLayer } from "../map/layers";
import { HIDE_COND, HIDE_PLAIN, hideStage, toggleHidden, type MapKind } from "../map/transition-view";
import type { SaveStatus } from "./save-status";
import type { CanvasTool } from "../canvas/gesture";
import { scaleLabel } from "../canvas/scene-canvas";

/** The scales of the zoom list besides «Вписать в окно». */
const ZOOM_PRESETS = [0.5, 1, 1.5, 2];

/** Why a tool of the next step of the editor stands disabled (rule Э2-9). */
const LATER = "Появится на следующих этапах редактора";

/** The tools of the map on the toolbar (finding 6 of the Э8 acceptance). */
export interface MapTools {
  /** The routes of the device, with their layer colours. */
  routes: { id: string; title: string; color: string }[];
  /** The route selected in the tree, drawn alone; `null` — the routes of the layers. */
  route: string | null;
  /** The routes hidden by the layers menu (card 10.13). */
  off: string[];
  /** A check box of the layers menu changed: the routes hidden now. */
  onLayers: (off: string[]) => void;
  /** «Подсветить оптимум» (card 10.10): pressed, why it stands disabled (`null` — it is available), the toggle. */
  optimum?: { pressed: boolean; hint: string | null; onToggle: () => void };
  /** The minimap is shown (card 10.11); absent — it is, the default. */
  minimap?: boolean;
  /** The scale of the map. */
  scale: number;
  /** A scale picked in the list. */
  onZoom: (scale: number) => void;
  /** The second level of a scene is open: «Редактировать сцену» leads to its canvas. */
  level?: { onEdit: () => void };
  /** The view of the map (card 10.31); absent — «Маршруты». */
  kind?: MapKind;
  /** «Маршруты / Переходы» switched. */
  onKind?: (kind: MapKind) => void;
  /** The filter of the «Переходы» view (cards 10.35, 10.36): the stages of the scenario and the hidden conditions. */
  filter?: { stages: { id: string; title: string }[]; hidden: string[]; onHidden: (hidden: string[]) => void };
}

/** The view of a console: its session graph or its dictionary (cards 17.6, 17.7). */
export type ConsoleView = "graph" | "dict";

/**
 * The tools of a console (cards 17.6, 17.7), in place of the canvas tools. The graph: «Добавить режим», «Упорядочить
 * автоматически», the view «Граф / Словарь», «Маршрут» and the scale. The dictionary: «Добавить команду», the view and
 * «Маршрут» — a table has no scale.
 */
export interface ConsoleTools {
  view: ConsoleView;
  onView: (view: ConsoleView) => void;
  onAddMode: () => void;
  onArrange: () => void;
  onAddCommand: () => void;
  scale: number;
  onZoom: (scale: number) => void;
  /** The route shown over the graph (card 17.14), `null` — none. */
  route?: string | null;
  /** «Маршрут»: the list of the routes under the button. */
  onRoute?: (at: { x: number; y: number }) => void;
}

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
  /** Zones or elements are selected: cut and copy. */
  canCut?: boolean;
  canPaste?: boolean;
  view: EditorView;
  /** A scene is open in the «Сцена» view, so the canvas tools stand on the bar. */
  sceneOpen: boolean;
  errors: number;
  warnings: number;
  checksOpen: boolean;
  /** The window is in the dark theme: the last button of the bar switches to the light one, and back. */
  darkTheme?: boolean;
  /**
   * The devices; one without scenes stands disabled in the list of the run (decision Э7-11). `size` is the screen,
   * shown at the right of its option with the device icon at the left (card `run-device`).
   */
  devices: { id: string; title: string; scenes?: number; size?: string }[];
  /** The device of the run, remembered by the window. */
  runDevice?: string;
  onRunDevice?: (device: string) => void;
  leftPanel: boolean;
  rightPanel: boolean;
  onCommand: (command: MenuCommand) => void;
  tool?: CanvasTool;
  showZones?: boolean;
  /** «Показывать поля» (decision Э4-7). */
  showFields?: boolean;
  /** «Показывать порядок обхода» and «Показывать вид в фокусе» (plan Э7, task 4). */
  showOrder?: boolean;
  showFocus?: boolean;
  /** «Показывать выходы со сцены» (card 6.16). */
  showExits?: boolean;
  /** The scale of the canvas. */
  scale?: number;
  /** A scale picked in the list. */
  onZoom?: (scale: number) => void;
  /** Why the test run cannot start; `null` or absent — it can (decision Э5-2). */
  runHint?: string | null;
  /** The map of a device is shown: its tools stand in place of the canvas tools. */
  map?: MapTools;
  /** The graph of a console is shown in the «Сцена» view: its tools stand in place of the canvas tools. */
  console?: ConsoleTools;
  /** A console place is selected on the canvas: «Открыть граф» follows the canvas tools (card 17.15). */
  consolePlace?: boolean;
  /** A fixed fold instead of the one measured from the window width (tests): see {@link FOLD}. */
  fold?: number;
}

/**
 * The steps of folding the bar into a narrow window (cards 3.25–3.28); each step keeps the ones before it.
 */
export const FOLD = {
  /** The scale without its list, the device of the run and the route layers as icons. */
  compact: 1,
  /** The panel toggles go into «Ещё». */
  panels: 2,
  /** The tools of the map, «Миникарта» and «Упорядочить автоматически», go into «Ещё». */
  next: 3,
  /** The view toggles of the canvas go into «Ещё». */
  view: 4,
} as const;

/**
 * The width the bar needs for its content: the children, the gaps between them and its padding. The children do not
 * shrink, so their boxes are their own widths whether the bar fits or not.
 *
 * @param el - The bar.
 * @returns The width in pixels.
 */
export function toolbarNeed(el: HTMLElement): number {
  const style = getComputedStyle(el);
  const kids = Array.from(el.children);
  const gap = parseFloat(style.columnGap) || 0;
  const pad = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  return kids.reduce((sum, k) => sum + k.getBoundingClientRect().width, 0) + gap * Math.max(0, kids.length - 1) + pad;
}

/**
 * The next fold of the bar after a measure. The bar remembers what each fold needed; a fold whose need changed means
 * the content changed, so the memory is dropped and the fold before is tried again.
 *
 * @param fold - The present fold.
 * @param need - What the bar needs at it.
 * @param avail - The width of the bar.
 * @param needs - What each fold needed, kept between measures; updated in place.
 * @returns The fold to show next; the same — the bar is settled.
 */
export function nextFold(fold: number, need: number, avail: number, needs: number[]): number {
  if (needs[fold] !== undefined && Math.abs(needs[fold] - need) > 1) needs.length = 0;
  needs[fold] = need;
  if (need > avail + 0.5) return Math.min(fold + 1, FOLD.view);
  if (fold > 0 && (needs[fold - 1] === undefined || needs[fold - 1] <= avail + 0.5)) return fold - 1;
  return fold;
}

/**
 * The fold of the bar for the width of its window, measured after every render and on every resize.
 *
 * @param fixed - A fixed fold (tests); the bar is not measured then.
 * @returns The ref of the bar and its fold.
 */
function useFold(fixed: number | undefined): [React.RefObject<HTMLDivElement | null>, number] {
  const bar = useRef<HTMLDivElement>(null);
  const [fold, setFold] = useState(0);
  const now = useRef(0);
  const needs = useRef<number[]>([]);
  now.current = fold;
  const fit = () => {
    const el = bar.current;
    if (fixed !== undefined || !el || !el.clientWidth) return;
    const next = nextFold(now.current, toolbarNeed(el), el.clientWidth, needs.current);
    if (next !== now.current) setFold(next);
  };
  useLayoutEffect(fit);
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(() => fit());
    ro.observe(el);
    return () => ro.disconnect();
    // The observer reads the fold through the ref; it is set up once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [bar, fixed ?? fold];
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
  const shownDevice = p.devices.some((d) => d.id === p.runDevice) ? p.runDevice : p.devices[0]?.id;
  const run = p.onCommand;
  const checksColor = p.errors ? "var(--ou-error-default)" : p.warnings ? "var(--ou-warning-default)" : "var(--ou-fg-subtle)";
  const [bar, fold] = useFold(p.fold);
  const compact = fold >= FOLD.compact;
  const viewOut = fold >= FOLD.view;
  return (
    <div ref={bar} className="tb-simed-toolbar" role="toolbar" aria-label="Панель инструментов">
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
        <Tool icon="scissors" label="Вырезать" title={tip("Вырезать", "cut")} disabled={!p.canCut} onClick={() => run("cut")} />
        <Tool icon="copy" label="Копировать" title={tip("Копировать", "copy")} disabled={!p.canCut} onClick={() => run("copy")} />
        <Tool icon="clipboard-paste" label="Вставить" title={tip("Вставить", "paste")} disabled={!p.canPaste} onClick={() => run("paste")} />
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
            <Tool icon="mouse-pointer-2" label="Выбор (V)" active={p.tool === "select"} onClick={() => run("toolSelect")} />
            <Tool icon="square" label="Прямоугольная зона (R)" active={p.tool === "rect"} onClick={() => run("toolRect")} />
            <Tool icon="circle" label="Эллипс (E)" active={p.tool === "ellipse"} onClick={() => run("toolEllipse")} />
            <Tool icon="pentagon" label="Многоугольник (P)" active={p.tool === "polygon"} onClick={() => run("toolPolygon")} />
            <Tool icon="text-cursor-input" label="Место поля (F)" active={p.tool === "field"} onClick={() => run("toolField")} />
          </Group>
          <Sep />
          {!viewOut && (
            <>
              <Group>
                <Tool icon="rectangle-ellipsis" label="Показывать поля" active={p.showFields !== false} onClick={() => run("showFields")} />
                <Tool icon="square-dashed" label="Показывать зоны действий" active={p.showZones !== false} onClick={() => run("showZones")} />
                <Tool icon="log-out" label="Показывать выходы со сцены" active={p.showExits === true} onClick={() => run("showExits")} />
              </Group>
              <Sep />
              <Group>
                <Tool icon="list-ordered" label="Показывать порядок обхода" active={p.showOrder === true} onClick={() => run("showOrder")} />
                <Tool icon="focus" label="Показывать вид в фокусе" active={p.showFocus === true} onClick={() => run("showFocus")} />
              </Group>
              <Sep />
            </>
          )}
          <ZoomControl scale={p.scale ?? 1} onCommand={run} onZoom={p.onZoom} compact={compact} />
          <Sep />
          {p.consolePlace && (
            <>
              <Button variant="ghost" size="m" leadingIcon={<Icon name="workflow" />} onClick={() => run("openConsoleGraph")}>Открыть граф</Button>
              <Sep />
            </>
          )}
        </>
      )}
      {p.map && <MapToolbar map={p.map} onCommand={run} fold={fold} />}
      {p.console && <ConsoleToolbar tools={p.console} onCommand={run} compact={compact} />}
      <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Tool icon="bug" label="Проверки" active={p.checksOpen} style={{ color: checksColor }} onClick={() => run("toggleChecks")} />
        {p.errors > 0 && <Tag tone="error" size="s">{String(p.errors)}</Tag>}
        {p.warnings > 0 && <Tag tone="warning" size="s">{String(p.warnings)}</Tag>}
      </span>
      <Sep />
      <Tool icon="monitor-play" label="Тестовый прогон" title={p.runHint ?? tip("Тестовый прогон", "runFromStart")} disabled={!!p.runHint} onClick={() => run("runFromStart")} />
      {compact ? (
        <DeviceButton devices={p.devices} device={shownDevice} onPick={(d) => p.onRunDevice?.(d)} />
      ) : (
        <span style={{ position: "relative", display: "inline-flex", ["--ou-select-min-width" as string]: "150px" }}>
          <Select
            aria-label="Устройство прогона"
            options={p.devices.map((d) => (d.scenes === 0
              ? { value: d.id, label: <span title={NO_SCENES}>{d.title}</span>, searchText: d.title, disabled: true, icon: <Icon name="monitor" size={16} />, meta: d.size }
              : { value: d.id, label: d.title, icon: <Icon name="monitor" size={16} />, meta: d.size }))}
            value={shownDevice}
            onChange={(v) => p.onRunDevice?.(v)}
          />
        </span>
      )}
      {fold < FOLD.panels && (
        <>
          <Sep />
          <Group>
            <Tool icon="panel-left" label={tip("Панель «Структура»", "toggleLeft")} active={p.leftPanel} onClick={() => run("toggleLeft")} />
            <Tool icon="panel-right" label={tip("Панель свойств", "toggleRight")} active={p.rightPanel} onClick={() => run("toggleRight")} />
          </Group>
        </>
      )}
      {fold >= FOLD.panels && (
        <>
          <Sep />
          <MoreButton entries={moreEntries(p, fold)} onCommand={run} />
        </>
      )}
      {/* Pushed to the right edge by its margin: a margin is not part of the width the fold measures. */}
      <Tool
        icon={p.darkTheme ? "sun" : "moon"}
        label={p.darkTheme ? "Включить светлую тему" : "Включить тёмную тему"}
        style={{ marginLeft: "auto" }}
        onClick={() => run("toggleTheme")}
      />
    </div>
  );
}

/**
 * The items of «Ещё» (card 3.28): the groups that left the bar, in its order left to right, each item with the icon,
 * label and shortcut of its button; a toggle is a check box and keeps the menu open.
 *
 * @param p - The props of the bar.
 * @param fold - Its fold.
 * @returns The entries.
 */
export function moreEntries(p: ToolbarProps, fold: number): PopupEntry[] {
  const groups: MenuEntry[][] = [];
  const later = (label: string) => `${label} — ${LATER.toLowerCase()}`;
  const toggle = (command: MenuCommand, icon: string, label: string, checked: boolean): MenuEntry => ({
    kind: "item", command, icon, label, checked, keepOpen: true, iconWithCheck: true, shortcut: shortcutOf(command as KeyCommand) ?? undefined,
  });
  const off = (command: MenuCommand, icon: string, label: string): MenuEntry => ({ kind: "item", command, icon, label, disabled: later(label) });
  if (fold >= FOLD.next && p.map && !p.map.level) {
    groups.push([toggle("showMinimap", "map", "Миникарта", p.map.minimap !== false), off("viewMap", "layout-grid", "Упорядочить автоматически")]);
  }
  if (fold >= FOLD.view && p.sceneOpen) {
    groups.push([
      toggle("showFields", "rectangle-ellipsis", "Показывать поля", p.showFields !== false),
      toggle("showZones", "square-dashed", "Показывать зоны действий", p.showZones !== false),
      toggle("showExits", "log-out", "Показывать выходы со сцены", p.showExits === true),
    ]);
    groups.push([toggle("showOrder", "list-ordered", "Показывать порядок обхода", p.showOrder === true), toggle("showFocus", "focus", "Показывать вид в фокусе", p.showFocus === true)]);
  }
  if (fold >= FOLD.view && p.map?.level) {
    groups.push([off("showFields", "rectangle-ellipsis", "Показывать поля"), off("showZones", "square-dashed", "Показывать зоны действий")]);
    groups.push([off("showOrder", "list-ordered", "Показывать порядок обхода"), off("showFocus", "focus", "Показывать вид в фокусе")]);
  }
  if (fold >= FOLD.panels) {
    groups.push([toggle("toggleLeft", "panel-left", "Панель «Структура»", p.leftPanel), toggle("toggleRight", "panel-right", "Панель свойств", p.rightPanel)]);
  }
  return groups.flatMap((g, i): PopupEntry[] => (i ? [{ kind: "divider" }, ...g] : g));
}

/**
 * Opens a menu under its button and closes it on a second press (the press outside the menu closes it otherwise).
 *
 * @returns The ref of the button, the point of the open menu and its toggle.
 */
function useDropdown(): [React.RefObject<HTMLButtonElement | null>, { x: number; y: number } | null, () => void, () => void] {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const toggle = () => {
    const r = button.current?.getBoundingClientRect();
    setAt(at || !r ? null : { x: r.left, y: r.bottom + 4 });
  };
  return [button, at, toggle, () => setAt(null)];
}

/**
 * «Ещё» at the end of the bar (card 3.28).
 *
 * @param p - The items and the commands of the window.
 * @returns The button and its menu.
 */
function MoreButton(p: { entries: PopupEntry[]; onCommand: (c: MenuCommand, arg?: string) => void }) {
  const [button, at, toggle, close] = useDropdown();
  return (
    <>
      <IconButton
        ref={button}
        icon={<Icon name="ellipsis" />}
        aria-label="Ещё"
        title="Ещё"
        aria-haspopup="menu"
        aria-expanded={at ? true : undefined}
        size="l"
        active={!!at}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={toggle}
      />
      {at && <PopupMenu label="Ещё" entries={p.entries} at={at} onCommand={p.onCommand} onClose={close} />}
    </>
  );
}

/**
 * The device of the run in a narrow window (card 3.25): an icon with the same list of devices; the name is in the tip.
 *
 * @param p - The devices, the device of the run and what to do on a pick.
 * @returns The button and its menu.
 */
function DeviceButton(p: { devices: ToolbarProps["devices"]; device?: string; onPick: (device: string) => void }) {
  const [button, at, toggle, close] = useDropdown();
  const title = p.devices.find((d) => d.id === p.device)?.title;
  const label = title ? `Устройство прогона: ${title}` : "Устройство прогона";
  const entries: PopupEntry[] = p.devices.map((d) => ({
    kind: "item", command: "runDevice", label: d.title, arg: d.id, radio: true, checked: d.id === p.device, meta: d.size,
    disabled: d.scenes === 0 ? NO_SCENES : false,
  }));
  return (
    <>
      <Button
        ref={button}
        variant="ghost"
        size="m"
        aria-haspopup="menu"
        aria-expanded={at ? true : undefined}
        aria-label={label}
        title={label}
        onMouseDown={(e) => e.stopPropagation()}
        leadingIcon={<Icon name="monitor" size={16} />}
        trailingIcon={<Icon name="chevron-down" size={14} />}
        onClick={toggle}
      />
      {at && <PopupMenu label="Устройство прогона" entries={entries} at={at} onCommand={(_c, arg) => { if (arg) p.onPick(arg); }} onClose={close} />}
    </>
  );
}

/**
 * The tools of a console (cards 17.6, 17.7): on the graph «Добавить режим» and «Упорядочить автоматически», in the
 * dictionary «Добавить команду»; then «Граф / Словарь», «Маршрут» with the list of the routes, and on the graph the scale.
 *
 * @param p - The tools, the commands of the scale and the narrow form.
 * @returns The tools.
 */
function ConsoleToolbar(p: { tools: ConsoleTools; onCommand: (c: MenuCommand) => void; compact: boolean }) {
  const dict = p.tools.view === "dict";
  return (
    <>
      <Group>
        {dict
          ? <Tool icon="square-plus" label="Добавить команду" onClick={p.tools.onAddCommand} />
          : (
            <>
              <Tool icon="square-plus" label="Добавить режим" onClick={p.tools.onAddMode} />
              <Tool icon="layout-grid" label="Упорядочить автоматически" onClick={p.tools.onArrange} />
            </>
          )}
      </Group>
      <Sep />
      <SegmentedControl<ConsoleView>
        size="s"
        aria-label="Вид консоли"
        value={p.tools.view}
        onChange={p.tools.onView}
        items={[
          { value: "graph", label: "Граф", icon: <Icon name="workflow" size={16} /> },
          { value: "dict", label: "Словарь", icon: <Icon name="book-open" size={16} /> },
        ]}
      />
      <Sep />
      {dict
        ? <Button variant="ghost" size="m" leadingIcon={<Icon name="route" />} disabled title="Маршрут размечается на графе">Маршрут</Button>
        : (
          <Button
            variant={p.tools.route ? "secondary" : "ghost"}
            size="m"
            leadingIcon={<Icon name="route" />}
            trailingIcon={<Icon name="chevron-down" size={14} />}
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.tools.onRoute?.({ x: r.left, y: r.bottom + 4 }); }}
          >
            {p.tools.route ? `Маршрут: ${p.tools.route}` : "Маршрут"}
          </Button>
        )}
      <Sep />
      {!dict && (
        <>
          <ZoomControl scale={p.tools.scale} onCommand={p.onCommand} onZoom={p.tools.onZoom} compact={p.compact} />
          <Sep />
        </>
      )}
    </>
  );
}

/**
 * «Маршруты / Переходы» (card 10.31): icons only, the names in the tips — with labels the toolbar does not fit a 1536 px
 * window (owner, 2026-12-22).
 *
 * @param p - The view and what to do on a switch.
 * @returns The control.
 */
function MapKindSwitch(p: { kind: MapKind; onKind?: (kind: MapKind) => void }) {
  return (
    <SegmentedControl<MapKind>
      size="s"
      iconOnly
      aria-label="Вид карты"
      value={p.kind}
      onChange={(k) => p.onKind?.(k)}
      items={[
        { value: "routes", label: "Маршруты", ariaLabel: "Маршруты", icon: <span title="Маршруты" style={{ display: "inline-flex" }}><Icon name="route" size={16} /></span> },
        { value: "transitions", label: "Переходы", ariaLabel: "Переходы", icon: <span title="Переходы" style={{ display: "inline-flex" }}><Icon name="arrow-right-left" size={16} /></span> },
      ]}
    />
  );
}

/**
 * The entries of the menu «Фильтр» (card 10.35): the kinds of transitions with a sample of their line, then the stages
 * of the scenario; a check box is shown, cleared — hidden.
 *
 * @param stages - The stages of the scenario.
 * @param hidden - The hidden conditions.
 * @returns The entries.
 */
export function filterEntries(stages: { id: string; title: string }[], hidden: readonly string[]): PopupEntry[] {
  const on = (key: string) => !hidden.includes(key);
  return [
    { kind: "label", label: "Переходы" },
    { kind: "item", command: "transFilter", arg: HIDE_PLAIN, label: "Без условия", sample: "solid", checked: on(HIDE_PLAIN), keepOpen: true },
    { kind: "item", command: "transFilter", arg: HIDE_COND, label: "С условием, «иначе» или задержкой", sample: "dashed", checked: on(HIDE_COND), keepOpen: true },
    ...(stages.length
      ? [
        { kind: "divider" } as PopupEntry,
        { kind: "label", label: "Сцены этапов" } as PopupEntry,
        ...stages.map((st): PopupEntry => ({ kind: "item", command: "transFilter", arg: hideStage(st.id), label: st.title, checked: on(hideStage(st.id)), keepOpen: true })),
      ]
      : []),
  ];
}

/**
 * «Фильтр» of the «Переходы» view (cards 10.35, 10.36): a funnel, the word and the count of hidden conditions; pressed
 * while something is hidden. The menu keeps the check boxes and stays open while they change.
 *
 * @param p - The filter.
 * @returns The button and its menu.
 */
function TransFilterButton(p: { filter: NonNullable<MapTools["filter"]> }) {
  const [button, at, toggle, close] = useDropdown();
  const n = p.filter.hidden.length;
  return (
    <>
      <Button
        ref={button}
        variant={n ? "secondary" : "ghost"}
        size="m"
        aria-haspopup="menu"
        aria-expanded={at ? true : undefined}
        title="Какие переходы показывать на карте"
        onMouseDown={(e) => e.stopPropagation()}
        leadingIcon={<Icon name="funnel" size={16} />}
        trailingIcon={<Icon name="chevron-down" size={14} />}
        onClick={toggle}
      >
        <span className="tb-simed-routeopt">Фильтр{n > 0 && <span className="ou-chip__count">{String(n)}</span>}</span>
      </Button>
      {at && (
        <PopupMenu
          label="Фильтр переходов"
          entries={filterEntries(p.filter.stages, p.filter.hidden)}
          at={at}
          onCommand={(_c, arg) => { if (arg) p.filter.onHidden(toggleHidden(p.filter.hidden, arg)); }}
          onClose={close}
        />
      )}
    </>
  );
}

/**
 * The tools of the map (card 10.5): the toggles of the next step, the views, the route shown, the optimum, the scale.
 *
 * @param p - The map tools and the commands of the window.
 * @returns The tools, each group followed by a rule.
 */
function MapToolbar(p: { map: MapTools; onCommand: (c: MenuCommand) => void; fold: number }) {
  const { map } = p;
  const compact = p.fold >= FOLD.compact;
  const routeList = <RouteLayers routes={map.routes} single={map.route} off={map.off} onLayers={map.onLayers} compact={compact} />;
  const later = (label: string) => `${label} — ${LATER.toLowerCase()}`;
  const kind = map.kind ?? "routes";
  // The views are never mixed (card 10.31): «Переходы» has the filter in place of the route layers and the optimum.
  const shownPart = kind === "transitions"
    ? (map.filter ? <><TransFilterButton filter={map.filter} /><Sep /></> : null)
    : null;
  if (map.level) {
    return (
      <>
        <Group>
          <Tool icon="pencil" label="Редактировать сцену (Alt+1)" onClick={map.level.onEdit} />
        </Group>
        <Sep />
        {p.fold < FOLD.view && (
          <>
            <Group>
              <Tool icon="rectangle-ellipsis" label="Показывать поля" title={later("Показывать поля")} disabled />
              <Tool icon="square-dashed" label="Показывать зоны действий" title={later("Показывать зоны действий")} disabled />
            </Group>
            <Sep />
            <Group>
              <Tool icon="list-ordered" label="Показывать порядок обхода" title={later("Показывать порядок обхода")} disabled />
              <Tool icon="focus" label="Показывать вид в фокусе" title={later("Показывать вид в фокусе")} disabled />
            </Group>
            <Sep />
          </>
        )}
        <MapKindSwitch kind={kind} onKind={map.onKind} />
        <Sep />
        {kind === "routes" ? <>{routeList}<Sep /></> : null}
        <ZoomControl scale={map.scale} onCommand={p.onCommand} onZoom={map.onZoom} compact={compact} />
        <Sep />
      </>
    );
  }
  return (
    <>
      {p.fold < FOLD.next && (
        <>
          <Group>
            <Tool icon="map" label="Миникарта" active={map.minimap !== false} onClick={() => p.onCommand("showMinimap")} />
            <Tool icon="layout-grid" label="Упорядочить автоматически" title={`Упорядочить автоматически — ${LATER.toLowerCase()}`} disabled />
          </Group>
          <Sep />
        </>
      )}
      <MapKindSwitch kind={kind} onKind={map.onKind} />
      <Sep />
      {kind === "transitions" ? shownPart : <>{routeList}<OptimumTool optimum={map.optimum} /><Sep /></>}
      <ZoomControl scale={map.scale} onCommand={p.onCommand} onZoom={map.onZoom} compact={compact} />
      <Sep />
    </>
  );
}

/** A route of the layers menu. */
type LayerRoute = MapTools["routes"][number];

/**
 * The layers of the map (card 10.13): a button that names what is shown — «Все маршруты», the colours of the routes
 * shown and «N из M», «Маршруты скрыты», the route selected in the tree — and opens the check boxes «Все» and one per
 * route. The menu stays open while the check boxes change. In a narrow window (card 3.26) the button keeps the colours
 * of the routes shown, the words go to its tip.
 *
 * @param p - The routes, the route selected in the tree, the hidden routes, what to do on a change, the narrow form.
 * @returns The button and its menu.
 */
function RouteLayers(p: { routes: LayerRoute[]; single: string | null; off: string[]; onLayers: (off: string[]) => void; compact?: boolean }) {
  const [button, at, toggle, close] = useDropdown();
  const swatch = (r: LayerRoute) => <span key={r.id} className="tb-simed-layer__swatch" style={{ background: r.color }} />;
  const one = p.single ? p.routes.find((r) => r.id === p.single) : undefined;
  const shown = shownRoutes(p.routes, p.single, p.off);
  const ids = new Set(shown.map((r) => r.id));
  const words = one ? one.title
    : !p.routes.length ? "Маршрутов нет"
    : shown.length === p.routes.length ? "Все маршруты"
    : shown.length ? `${shown.length} из ${p.routes.length}`
    : "Маршруты скрыты";
  const label = p.compact ? <>{shown.map(swatch)}</>
    : one ? <>{swatch(one)}<span>{words}</span></>
    : shown.length && shown.length < p.routes.length ? <>{shown.map(swatch)}<span>{words}</span></>
    : <span>{words}</span>;
  const entries: PopupEntry[] = [
    { kind: "item", command: "layerAll", label: "Все", checked: !one && shown.length === p.routes.length, keepOpen: true },
    { kind: "divider" },
    ...p.routes.map((r): MenuEntry => ({ kind: "item", command: "layerRoute", label: r.title, swatch: r.color, arg: r.id, checked: ids.has(r.id), keepOpen: true })),
  ];
  return (
    <>
      <Button
        ref={button}
        variant="ghost"
        size="m"
        aria-haspopup="menu"
        aria-expanded={at ? true : undefined}
        title={p.compact ? `Маршруты на карте: ${words}` : "Маршруты на карте"}
        aria-label={p.compact ? `Маршруты на карте: ${words}` : undefined}
        // The menu closes on a press outside it: the press on the button itself toggles it instead.
        onMouseDown={(e) => e.stopPropagation()}
        disabled={!p.routes.length}
        leadingIcon={<Icon name="layers" size={16} />}
        trailingIcon={<Icon name="chevron-down" size={14} />}
        onClick={toggle}
      >
        <span className="tb-simed-routeopt">{label}</span>
      </Button>
      {at && (
        <PopupMenu
          label="Показывать маршруты"
          entries={entries}
          at={at}
          onCommand={(c, arg) => p.onLayers(toggleLayer(p.routes, p.single, p.off, c === "layerAll" ? null : arg ?? null))}
          onClose={close}
        />
      )}
    </>
  );
}

/**
 * «Подсветить оптимум» (card 10.10): a toggle, disabled with the reason in its tip.
 *
 * @param p - The state of the optimum; absent — disabled.
 * @returns The button.
 */
function OptimumTool(p: { optimum?: MapTools["optimum"] }) {
  const o = p.optimum;
  return (
    <IconButton
      icon={<Icon name="sparkles" />}
      aria-label="Подсветить оптимум"
      aria-pressed={o?.pressed ?? false}
      title={o?.hint ?? "Подсветить оптимум"}
      size="l"
      active={o?.pressed}
      disabled={!o || o.hint !== null}
      onClick={o?.onToggle}
    />
  );
}

/**
 * The scale of the canvas: out, the present scale with the presets, in, fit to the window (decision Э3-6). In a narrow
 * window (card 3.25) the list goes away and the present scale moves into the tips of «−» and «+».
 *
 * @param p - The scale and what to do; `disabled` — why the scale stands disabled (the second level of the map);
 *   `compact` — the narrow form.
 * @returns The control.
 */
function ZoomControl(p: { scale: number; onCommand: (c: MenuCommand) => void; onZoom?: (scale: number) => void; disabled?: string; compact?: boolean }) {
  if (p.compact) {
    const now = scaleLabel(p.scale);
    return (
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Tool icon="minus" label="Уменьшить" title={p.disabled ?? `Уменьшить · ${now}`} disabled={!!p.disabled} onClick={() => p.onCommand("zoomOut")} />
        <Tool icon="plus" label="Увеличить" title={p.disabled ?? `Увеличить · ${now}`} disabled={!!p.disabled} onClick={() => p.onCommand("zoomIn")} />
        <Tool icon="maximize" label="Вписать в окно" title={p.disabled ?? "Вписать в окно"} disabled={!!p.disabled} onClick={() => p.onCommand("fitWindow")} />
      </div>
    );
  }
  const preset = ZOOM_PRESETS.find((z) => Math.abs(z - p.scale) < 1e-6);
  const options = [
    { value: "fit", label: "Вписать в окно" },
    ...(preset === undefined ? [{ value: "cur", label: scaleLabel(p.scale) }] : []),
    ...ZOOM_PRESETS.map((z) => ({ value: String(z), label: scaleLabel(z) })),
  ];
  return (
    <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
      <Tool icon="minus" label="Уменьшить" title={p.disabled} disabled={!!p.disabled} onClick={() => p.onCommand("zoomOut")} />
      <span style={{ display: "inline-flex", ["--ou-select-min-width" as string]: "100px" }} title={p.disabled}>
        <Select
          aria-label="Масштаб"
          disabled={!!p.disabled}
          options={options}
          value={preset === undefined ? "cur" : String(preset)}
          onChange={(v) => {
            if (v === "fit") p.onCommand("fitWindow");
            else if (v !== "cur") p.onZoom?.(Number(v));
          }}
        />
      </span>
      <Tool icon="plus" label="Увеличить" title={p.disabled} disabled={!!p.disabled} onClick={() => p.onCommand("zoomIn")} />
      <Tool icon="maximize" label="Вписать в окно" title={p.disabled} disabled={!!p.disabled} onClick={() => p.onCommand("fitWindow")} />
    </div>
  );
}
