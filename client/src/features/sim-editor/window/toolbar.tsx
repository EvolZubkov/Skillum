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
 * shown, «Подсветить оптимум» and the scale; the routes shown are the check boxes of the layers menu (card 10.13). The tools of the next step of Э8 stand disabled (rule Э2-9). On the second
 * level of the map (finding 7): «Редактировать сцену», the view toggles of the canvas (disabled), the route shown and the
 * scale (disabled: the scene is always fitted).
 */
import { useRef, useState, type ReactNode } from "react";
import { Button, IconButton, SegmentedControl, Select, Separator, Tag } from "@skillum/ui-kit";
import { shortcutOf, type KeyCommand } from "../keymap";
import { Icon } from "./icons";
import { NO_SCENES, type MenuCommand, type MenuEntry, type PopupEntry } from "./menus";
import { PopupMenu } from "./popup-menu";
import { shownRoutes, toggleLayer } from "../map/layers";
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
  /** The scale of the map. */
  scale: number;
  /** A scale picked in the list. */
  onZoom: (scale: number) => void;
  /** The second level of a scene is open: «Редактировать сцену» leads to its canvas. */
  level?: { onEdit: () => void };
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
  /** The scale of the canvas. */
  scale?: number;
  /** A scale picked in the list. */
  onZoom?: (scale: number) => void;
  /** Why the test run cannot start; `null` or absent — it can (decision Э5-2). */
  runHint?: string | null;
  /** The map of a device is shown: its tools stand in place of the canvas tools. */
  map?: MapTools;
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
          <Group>
            <Tool icon="rectangle-ellipsis" label="Показывать поля" active={p.showFields !== false} onClick={() => run("showFields")} />
            <Tool icon="square-dashed" label="Показывать зоны действий" active={p.showZones !== false} onClick={() => run("showZones")} />
          </Group>
          <Sep />
          <Group>
            <Tool icon="list-ordered" label="Показывать порядок обхода" active={p.showOrder === true} onClick={() => run("showOrder")} />
            <Tool icon="focus" label="Показывать вид в фокусе" active={p.showFocus === true} onClick={() => run("showFocus")} />
          </Group>
          <Sep />
          <ZoomControl scale={p.scale ?? 1} onCommand={run} onZoom={p.onZoom} />
          <Sep />
        </>
      )}
      {p.map && <MapToolbar map={p.map} onCommand={run} />}
      <span className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
        <Tool icon="bug" label="Проверки" active={p.checksOpen} style={{ color: checksColor }} onClick={() => run("toggleChecks")} />
        {p.errors > 0 && <Tag tone="error" size="s">{String(p.errors)}</Tag>}
        {p.warnings > 0 && <Tag tone="warning" size="s">{String(p.warnings)}</Tag>}
      </span>
      <Sep />
      <Tool icon="monitor-play" label="Тестовый прогон" title={p.runHint ?? tip("Тестовый прогон", "runFromStart")} disabled={!!p.runHint} onClick={() => run("runFromStart")} />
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
      <Sep />
      <Group>
        <Tool icon="panel-left" label={tip("Панель «Структура»", "toggleLeft")} active={p.leftPanel} onClick={() => run("toggleLeft")} />
        <Tool icon="panel-right" label={tip("Панель свойств", "toggleRight")} active={p.rightPanel} onClick={() => run("toggleRight")} />
      </Group>
    </div>
  );
}

/**
 * The tools of the map (card 10.5): the toggles of the next step, the views, the route shown, the optimum, the scale.
 *
 * @param p - The map tools and the commands of the window.
 * @returns The tools, each group followed by a rule.
 */
function MapToolbar(p: { map: MapTools; onCommand: (c: MenuCommand) => void }) {
  const { map } = p;
  const routeList = <RouteLayers routes={map.routes} single={map.route} off={map.off} onLayers={map.onLayers} />;
  const later = (label: string) => `${label} — ${LATER.toLowerCase()}`;
  if (map.level) {
    return (
      <>
        <Group>
          <Tool icon="pencil" label="Редактировать сцену (Alt+1)" onClick={map.level.onEdit} />
        </Group>
        <Sep />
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
        {routeList}
        <Sep />
        <ZoomControl scale={1} disabled={later("Масштаб второго уровня")} onCommand={p.onCommand} />
        <Sep />
      </>
    );
  }
  return (
    <>
      <Group>
        <Tool icon="map" label="Миникарта" title={`Миникарта — ${LATER.toLowerCase()}`} disabled />
        <Tool icon="layout-grid" label="Упорядочить автоматически" title={`Упорядочить автоматически — ${LATER.toLowerCase()}`} disabled />
      </Group>
      <Sep />
      {/* Icons only, the names in the tips: with labels the toolbar does not fit a 1536 px window (owner, 2026-12-22). */}
      <SegmentedControl
        size="s"
        iconOnly
        aria-label="Вид карты"
        value="routes"
        items={[
          { value: "routes", label: "Маршруты", ariaLabel: "Маршруты", icon: <span title="Маршруты" style={{ display: "inline-flex" }}><Icon name="route" size={16} /></span> },
          { value: "transitions", label: "Переходы", ariaLabel: "Переходы", disabled: true, icon: <span title={`Переходы — ${LATER.toLowerCase()}`} style={{ display: "inline-flex" }}><Icon name="arrow-right-left" size={16} /></span> },
        ]}
      />
      <Sep />
      {routeList}
      <OptimumTool optimum={map.optimum} />
      <Sep />
      <ZoomControl scale={map.scale} onCommand={p.onCommand} onZoom={map.onZoom} />
      <Sep />
    </>
  );
}

/** A route of the layers menu. */
type LayerRoute = MapTools["routes"][number];

/**
 * The layers of the map (card 10.13): a button that names what is shown — «Все маршруты», the colours of the routes
 * shown and «N из M», «Маршруты скрыты», the route selected in the tree — and opens the check boxes «Все» and one per
 * route. The menu stays open while the check boxes change.
 *
 * @param p - The routes, the route selected in the tree, the hidden routes and what to do on a change.
 * @returns The button and its menu.
 */
function RouteLayers(p: { routes: LayerRoute[]; single: string | null; off: string[]; onLayers: (off: string[]) => void }) {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const swatch = (r: LayerRoute) => <span key={r.id} className="tb-simed-layer__swatch" style={{ background: r.color }} />;
  const one = p.single ? p.routes.find((r) => r.id === p.single) : undefined;
  const shown = shownRoutes(p.routes, p.single, p.off);
  const ids = new Set(shown.map((r) => r.id));
  const label = one ? <>{swatch(one)}<span>{one.title}</span></>
    : !p.routes.length ? <span>Маршрутов нет</span>
    : shown.length === p.routes.length ? <span>Все маршруты</span>
    : shown.length ? <>{shown.map(swatch)}<span>{`${shown.length} из ${p.routes.length}`}</span></>
    : <span>Маршруты скрыты</span>;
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
        title="Маршруты на карте"
        // The menu closes on a press outside it: the press on the button itself toggles it instead.
        onMouseDown={(e) => e.stopPropagation()}
        disabled={!p.routes.length}
        leadingIcon={<Icon name="layers" size={16} />}
        trailingIcon={<Icon name="chevron-down" size={14} />}
        onClick={() => {
          const r = button.current?.getBoundingClientRect();
          setAt(at || !r ? null : { x: r.left, y: r.bottom + 4 });
        }}
      >
        <span className="tb-simed-routeopt">{label}</span>
      </Button>
      {at && (
        <PopupMenu
          label="Показывать маршруты"
          entries={entries}
          at={at}
          onCommand={(c, arg) => p.onLayers(toggleLayer(p.routes, p.single, p.off, c === "layerAll" ? null : arg ?? null))}
          onClose={() => setAt(null)}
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
 * The scale of the canvas: out, the present scale with the presets, in, fit to the window (decision Э3-6).
 *
 * @param p - The scale and what to do; `disabled` — why the scale stands disabled (the second level of the map).
 * @returns The control.
 */
function ZoomControl(p: { scale: number; onCommand: (c: MenuCommand) => void; onZoom?: (scale: number) => void; disabled?: string }) {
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
