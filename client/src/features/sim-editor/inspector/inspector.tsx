/**
 * @module features/sim-editor/inspector/inspector
 * @description The right panel of the editor window: the inspector of the selected object (subsection
 * 5.3 «Справа»). Its frame is the same for every object — the path of the parent, the kind icon, the
 * title and «…» — with sections the full width of the panel. The scene (card 4.1): «Название»
 * (applied on leaving the field or Enter, Esc returns the old value), «Идентификатор» (stage Э3,
 * decision Э3-11: a taken or malformed id is a message under the field), «Размер сцены» shown,
 * a field of the scenario (stage Э4, cards 5.1–5.3) — `field-def-panel`, a field place and a frame waiting for its
 * field (cards 5.4–5.8) — `field-place-panel`,
 * «Положение в сценарии» with «Сделать стартовой» (decision 101). A zone and an element (stage Э3) —
 * `object-panels`. A key binding (stage Э4, cards 7.1, 7.10) — `key-panel`. The scenario, an operation, the goal and a goal
 * check (stage Э4, cards 8.1, 8.2, 8.4, 8.13 – 8.15) — `scenario-panels`. The look of the information system and its fonts
 * (stage Э4, cards 8.7 – 8.9) — `look-panel`. A device (stage Э4, card 9.1) — `device-panel`. An event of the «Реакции» tab (stage Э4, cards 6.1–6.14) — `reactions/event-panel`. An image (card
 * 12.3) — `gallery/image-panel`. Sections of other objects come with the stages of
 * their cards; until then their inspector is the frame alone.
 */
import { Button, FormField, IconButton, Text } from "@skillum/ui-kit";
import type { Box, Scenario } from "@shared/sim/contract";
import { sceneOf } from "../document/objects";
import { commandAt, consoleOf, isAttribute } from "../document/consoles";
import type { Selection, TreeSection } from "../document/selection";
import { Icon } from "../window/icons";
import { ImagePanel, imageParent, type ImageActions } from "../gallery/image-panel";
import { folderOf, folderPath } from "../gallery/media-model";
import { CommitInput } from "./fields";
import { ElementPanel, ZonePanel, type ApplyEdit } from "./object-panels";
import { FieldDefPanel } from "./field-def-panel";
import { FieldPlacePanel, NewPlacePanel } from "./field-place-panel";
import type { FieldKind } from "../document/fields";
import { EventPanel } from "../reactions/event-panel";
import { KeyPanel, NewKeyPanel } from "./key-panel";
import { FocusOrderPanel } from "./focus-panel";
import { MenuDescPanel, MenuLevelPanel, MenuPickPanel, MenuPlacePanel } from "./menu-panels";
import type { MenuPick } from "../canvas/menu-layer";
import type { FocusItem } from "../document/focus-order";
import { LookPanel } from "./look-panel";
import { ConsolePanel } from "../console/console-panel";
import { CommandPanel } from "../console/command-panel";
import { AttributePanel } from "./attribute-panel";
import { ConsolePlacePanel } from "./console-place-panel";
import { ModePanel } from "../console/mode-panel";
import { ScopePanel } from "../console/scope-panel";
import { commandText } from "../document/consoles";
import { DevicePanel } from "./device-panel";
import { shotText } from "./device-dialogs";
import { shotMismatch } from "../document/devices";
import { renameStage } from "../document/stages";

/** Why «Удалить этап» waits (decision Э7-2). */
const STAGE_DELETE_LATER = "Появится на следующих этапах редактора";
import type { Pipette } from "./look-fields";
import { GoalCheckPanel, GoalPanel, OperationPanel, ScenarioPanel } from "./scenario-panels";
import { ExitPanel, exitTitle, PairPanel, pairTitle, SceneTransitions } from "./transition-panels";
import { findTransition } from "@shared/sim/transitions";
import { MilestonePanel, RouteSummary, RoutesPanel, SceneMilestones, SceneRoutes } from "./route-panels";
import type { OptimumState } from "../routes/use-optimum";
import { finishPlaces, type EventPlace } from "./goal-facts";
import { goalCheckName } from "../document/goal";
import { eventOf, eventSelection, eventTitle, sourceSelection } from "../reactions/reactions-model";
import type { FragmentTarget, MarkState } from "../fragment/target";
import type { DraftNote } from "../recording/draft-note";
import { DraftBanner } from "../recording/draft-view";
import type { ImportMark } from "../recording/marks";

/** The hint of «Реакции» of a scene (card 4.1). */
export const SCENE_REACTIONS_HINT = "Здесь — реакции на вход в сцену. Реакции зон, клавиш и полей — в их свойствах или во вкладке «Реакции»";

/** The icon of an object kind by the last step of the parent path, as the tree gives it. */
const KIND_ICON: Record<string, string> = {
  Сцена: "app-window", Поля: "text-cursor-input", Операции: "list-checks", Маршруты: "route", Этапы: "layers", Цель: "target",
  Устройства: "monitor-smartphone", Зона: "mouse-pointer-click", Элемент: "image", "Поле на сцене": "text-cursor-input",
  "Сочетание клавиш": "keyboard", Консоли: "square-terminal",
};

/** Titles of the tree sections. */
const SECTION_TITLE: Record<TreeSection, string> = {
  fields: "Поля", attributes: "Атрибуты системы", consoles: "Консоли", operations: "Операции", menus: "Меню", devices: "Устройства",
  routes: "Маршруты", scenes: "Сцены", consoleModes: "Режимы", consoleCommands: "Команды",
};

/** The heading of the inspector: parent path and title. */
export interface InspectorHead {
  parent: string;
  title: string;
  /** The title is a name typed in the console: monospace (cards 17.3–17.5). */
  mono?: boolean;
  /** The kind icon when the parent path does not tell it. */
  icon?: string;
}

/**
 * The heading of a selected object.
 *
 * @param s - The scenario.
 * @param sel - The selection.
 * @returns Parent path and title.
 */
export function inspectorHead(s: Scenario, sel: Selection): InspectorHead {
  const device = "device" in sel ? s.variants.find((v) => v.id === sel.device) : undefined;
  switch (sel.kind) {
    case "scenario": return { parent: "Сценарий", title: s.meta.title };
    case "section": return sel.console !== undefined
      ? { parent: consoleOf(s, sel.console)?.title ?? sel.console, title: SECTION_TITLE[sel.section] }
      : device
      ? { parent: `Сценарий › ${SECTION_TITLE[sel.section]}`, title: device.title }
      : { parent: "Сценарий", title: SECTION_TITLE[sel.section] };
    case "field": return { parent: isAttribute(s, sel.field) ? "Сценарий › Атрибуты системы" : "Сценарий › Поля", title: s.fields?.find((f) => f.id === sel.field)?.title ?? sel.field };
    case "console": {
      const c = consoleOf(s, sel.console);
      const title = c?.title ?? sel.console;
      if (sel.mode === undefined) return { parent: "Сценарий › Консоли", title };
      return { parent: `${title} › Режим`, title: c?.modes.find((m) => m.id === sel.mode)?.title ?? sel.mode };
    }
    case "consoleCommand": {
      const c = consoleOf(s, sel.console);
      const title = c?.title ?? sel.console;
      const [top, sub] = sel.command.split("/");
      const cmd = c && commandAt(c, sel.command);
      const icon = cmd?.pattern !== undefined ? "regex" : "terminal";
      if (sub === undefined) return { parent: `${title} › Команда`, title: cmd?.name ?? top, mono: true, icon };
      return { parent: `${title} › ${(c && commandAt(c, top)?.name) ?? top} › Подкоманда`, title: cmd?.name ?? sub, mono: true, icon };
    }
    case "consoleScope": {
      const c = consoleOf(s, sel.console);
      const title = c?.title ?? sel.console;
      const text = c ? commandText(c, sel.command) : sel.command;
      if (sel.to !== undefined) return { parent: `${title} › Переход`, title: text, mono: true, icon: "arrow-right" };
      const where = sel.mode === undefined ? "Во всех режимах" : c?.modes.find((m) => m.id === sel.mode)?.title ?? sel.mode;
      return { parent: `${title} › ${where} › Команда на месте`, title: text, mono: true, icon: "corner-down-left" };
    }
    case "consolePlace": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      return { parent: `${sc?.title ?? sel.scene} › Место консоли`, title: consoleOf(s, sel.console)?.title ?? sel.console };
    }
    case "operation": return { parent: "Сценарий › Операции", title: s.operations?.find((o) => o.id === sel.operation)?.title ?? sel.operation };
    case "goal": return { parent: "Сценарий", title: "Цель" };
    case "goalCheck": {
      const c = s.goal?.checks[sel.index];
      return { parent: "Сценарий › Цель", title: c ? goalCheckName(s, c, sel.index) : `Проверка ${sel.index + 1}` };
    }
    case "look": return { parent: "Сценарий", title: "Вид информационной системы" };
    case "device": return { parent: "Сценарий › Устройства", title: device?.title ?? sel.device };
    case "sceneFolder": return { parent: s.stages?.find((x) => x.id === sel.stage)?.title ?? "Сценарий › Сцены", title: device?.title ?? sel.device };
    case "stage": return { parent: "Сценарий › Этапы", title: s.stages?.find((x) => x.id === sel.stage)?.title ?? sel.stage };
    case "scene": return { parent: `${device?.title ?? sel.device} › Сцена`, title: device?.scenes.find((x) => x.id === sel.scene)?.title ?? sel.scene };
    case "zone": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      const z = sc?.zones?.find((x) => x.id === sel.zone);
      return { parent: `${sc?.title ?? sel.scene} › Зона`, title: z?.title ?? sel.zone };
    }
    case "element": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      return { parent: `${sc?.title ?? sel.scene} › Элемент`, title: sel.element };
    }
    case "fieldPlace": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      return { parent: `${sc?.title ?? sel.scene} › Поле на сцене`, title: s.fields?.find((f) => f.id === sel.field)?.title ?? sel.field };
    }
    case "key": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      return { parent: `${sc?.title ?? sel.scene} › Сочетание клавиш`, title: sc?.keys?.find((k) => k.id === sel.key)?.keys ?? sel.key };
    }
    case "focusOrder": return { parent: device?.scenes.find((x) => x.id === sel.scene)?.title ?? sel.scene, title: "Порядок обхода" };
    case "menu": return { parent: "Сценарий › Меню", title: s.menus?.find((m) => m.id === sel.menu)?.title ?? sel.menu };
    case "menuPlace": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      return { parent: `${sc?.title ?? sel.scene} › Место меню`, title: s.menus?.find((m) => m.id === sel.menu)?.title ?? sel.menu };
    }
    case "menuLevel": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      const sub = s.menus?.flatMap((m) => m.items).find((it) => it.id === sel.level)?.submenu;
      return { parent: `${sc?.title ?? sel.scene} › Место меню`, title: `${s.menus?.find((m) => m.id === sub)?.title ?? sel.level} · уровень 1` };
    }
    case "scenePair": return { parent: "Карта › Переход", title: device ? pairTitle(device, sel.a, sel.b) : `${sel.a} ⇄ ${sel.b}` };
    case "exit": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      const t = device && findTransition(s, device, sel.scene, sel.source, sel.branch, sel.effect);
      return { parent: `${sc?.title ?? sel.scene} › Выход`, title: device && t ? exitTitle(s, device, t) : "Выход" };
    }
    case "route": return { parent: `Маршруты › ${device?.title ?? sel.device}`, title: device?.routes?.find((r) => r.id === sel.route)?.title ?? sel.route };
    case "event": {
      const sc = device?.scenes.find((x) => x.id === sel.scene);
      return { parent: `${sc?.title ?? sel.scene} › Реакции`, title: sc ? eventTitle(s, sc, eventOf(sel.event)) : sel.event };
    }
    case "media": {
      const m = s.media.find((x) => x.id === sel.media);
      return m ? { parent: imageParent(s, m), title: m.title } : { parent: "Изображения", title: sel.media };
    }
    case "mediaFolder": {
      const up = folderPath(s, sel.folder).slice(0, -1).map((f) => f.title);
      return { parent: ["Изображения", ...up].join(" › "), title: folderOf(s, sel.folder)?.title ?? sel.folder };
    }
    default: return { parent: "Сценарий", title: "" };
  }
}

/** Props of {@link Inspector}. */
export interface InspectorProps {
  scenario: Scenario;
  selection: Selection | null;
  onRenameScene: (device: string, scene: string, title: string) => void;
  onMakeStart: (device: string, scene: string) => void;
  /** «Сделать финальной»: «Завершить прогон» on entering the scene of a device without a finale (decision 101). */
  onMakeFinale?: (device: string, scene: string) => void;
  /** «Открыть …» of a pair of scenes on the map (card 10.33): the canvas of the scene with its entries and exits. */
  onOpenSceneExits?: (device: string, scene: string) => void;
  /** «…» of the heading: the menu of the object. */
  onMenu: (at: { x: number; y: number }) => void;
  /** Changes the id of a scene; returns the message under the field when the id is not accepted. */
  onSceneId: (device: string, scene: string, id: string) => string | null;
  /** The selected vertex of a polygon zone. */
  vertex: number | null;
  /** One named change of the document. */
  apply: ApplyEdit;
  /** One named change; changes with the same `merge` key in a row are one edit (typing the rules of a field). */
  applyMerged: (label: string, run: (s: Scenario) => Scenario | null, merge?: string) => void;
  /** Changes the kind of a field (decision 95). */
  onFieldKind: (field: string, kind: FieldKind) => void;
  /** Changes the id of a field; returns the message under the field when it is refused. */
  onFieldId: (field: string, id: string) => string | null;
  /** «Убрать вариант» of a choice field. */
  onRemoveOption: (field: string, value: string) => void;
  /** Selects another object: the source of a reaction. */
  onSelect: (sel: Selection) => void;
  /** The arrow of «Источник» of an event: its source in the «Структура» tab. */
  onGoSource?: (sel: Selection) => void;
  /** «Добавить реакцию» or the arrow of an event in the properties of its source: the event in the «Реакции» tab. */
  onOpenEvent?: (sel: Selection) => void;
  /** «Заменить» of an element. */
  onReplace: (at: { x: number; y: number }) => void;
  /** «Собрать панораму…» of an element (card 18.6). */
  onStitch?: (device: string, scene: string, element: string) => void;
  /** What the panel of an image does. */
  image?: ImageActions;
  /** The current option of the selected choice place (card 5.5). */
  fieldOption?: string | null;
  onFieldOption?: (option: string) => void;
  /** «Выбрать» the image of the open list of the selected place (card 5.7). */
  onPickListImage?: () => void;
  /** «Взять вид со скриншота» of the selected place (decision 144). */
  onSampleLook?: () => void;
  /** «Подогнать отметки по скриншоту» of the field place panel (decision 145). */
  onFitMarks?: () => void;
  /** «Вырезать фрагмент» of a slot: an element, a menu level, a list image, a mark (cards 12.14, 12.15). */
  onFragment?: (t: FragmentTarget) => void;
  /** «Выбрать» an image of a mark state of the selected place (card 5.5). */
  onPickMark?: (state: MarkState) => void;
  /** A frame drawn for a new field place, waiting for its field (card 5.8). */
  pendingPlace?: { device: string; scene: string; frame: Box } | null;
  /** A field picked for the waiting frame. */
  onPickPending?: (field: string) => void;
  /** «Место и размер» of the waiting frame. */
  onPendingFrame?: (frame: Box) => void;
  /** A key binding being recorded before it is in the scenario (card 7.10). */
  newKey?: { device: string; scene: string } | null;
  /** The first press of the new binding brings it in. */
  onNewKey?: (keys: string) => void;
  /** «Отмена» or a click elsewhere: no new binding. */
  onCancelNewKey?: () => void;
  /** «Записать» is on for the selected key binding. */
  recordingKey?: boolean;
  onRecordingKey?: (on: boolean) => void;
  /** A new id of an operation; returns the message under the field when it is refused. */
  onOperationId?: (operation: string, id: string) => string | null;
  /** «Удалить операцию». */
  onDeleteOperation?: (operation: string) => void;
  /** The operation just added by «+» of «Операции»: its «Название» takes the focus (card 8.13). */
  freshOperation?: string | null;
  /** An event where an operation is marked or a device finishes: in the «Реакции» tab, the scene for its entering. */
  onGoPlace?: (place: EventPlace) => void;
  /** A scene of «Сцены маршрута»: its second level on the map, the route kept (card 10.29). */
  onOpenRouteScene?: (device: string, scene: string) => void;
  /** «Записать прогоном» / «Записать маршрут» of a route (card 11.6). */
  onRecordRoute?: (device: string, route: string) => void;
  /** Why a route of the device cannot be recorded now, or `null` (finding 2 of the Э8 acceptance). */
  recordHint?: (device: string) => string | null;
  /** An arrow of the selected route is being laid on the map: what it waits for (card 10.28). */
  routeHint?: string | null;
  /**
   * The scene open on the second level of the map: the selected route shows «Вехи в сцене» of it (card 10.14); without a
   * route, «Вехи маршрутов в сцене» of the routes `shown` by the layers (card 10.23).
   */
  level?: { device: string; scene: string; shown?: string[] } | null;
  /** Not 0: a font problem was gone to — the look opens with «Шрифты»; each new value opens it again (decision Э4-12). */
  lookFonts?: number;
  /** A preset was picked for a device: the window applies it, or asks first (decision Э4-19, card 9.10). */
  onPreset?: (device: string, key: string) => void;
  /** «Загрузить скриншоты» of an empty device folder (card 9.4, decision Э7-6). */
  onUploadShots?: () => void;
  /** «Скопировать из устройства…» of a device folder (cards 9.4, 9.5). */
  onCopyFromDevice?: (device: string, stage?: string) => void;
  /** «Заменить скриншот» of a scene whose screenshot is of another size (card 9.6). */
  onReplaceShot?: (device: string, scene: string) => void;
  /** The pipette of the window (card 8.8). */
  pipette?: Pipette;
  /** «Цены действий в настройках сценария» of a zone or a key binding (cards 7.1, 7.6). */
  onGoCosts?: () => void;
  /** Not 0: the scenario opens with «Стоимость действий»; each new value opens it again. */
  costsOpen?: number;
  /** «Своё изображение» of «Вид в фокусе» of the selected zone (card 7.6). */
  onPickFocus?: () => void;
  /** The scroll positions the canvas shows, by `${scene}:${element}` (step 10): a zone moved into or out of a panorama keeps its place. */
  scrollView?: Readonly<Record<string, number>>;
  /** The optimum of the routes in steps, when counted (decision Э7-8). */
  optimum?: number | null;
  /** The numbers of the routes of the shown device, from the Web Worker of the window (decision Э7-8). */
  routesOptimum?: OptimumState;
  /** «Новый маршрут» of a device without routes (card 10.27). */
  onNewRoute?: (device: string) => void;
  /** The errors of a route from the checks of the window (card 10.2). */
  routeErrors?: (device: string, route: string) => string[];
  /** «Добавить в обход» of the Tab order: the menu of what can enter it (card 7.2). */
  onFocusAddMenu?: (at: { x: number; y: number }, items: FocusItem[]) => void;
  /** «Задать кликами» of the Tab order (card 7.11). */
  onFocusClicks?: () => void;
  /** «Расставить рамки» of the selected menu place or level (card 7.5). */
  onMenuPick?: (level?: string) => void;
  /** «Выбрать картинку» or «Заменить» of a level of the selected menu place (card 7.4). */
  onMenuImage?: (level: string) => void;
  /** «Добавить объект» of a context menu place (card 7.12): the list of the scene's objects at the point. */
  onMenuAddObject?: (at: { x: number; y: number }) => void;
  /** «Переопределить у строки» of a context menu on a scrolling element (card 18.10): the rows and their items. */
  onMenuAddRow?: (at: { x: number; y: number }) => void;
  /** «Расставить рамки» is on: the inspector shows the items and their frames (cards 7.5, 7.9). */
  menuPick?: (MenuPick & { device: string; scene: string }) | null;
  onMenuPickRow?: (item: string, edit: boolean) => void;
  onMenuPickRemove?: (item: string) => void;
  onMenuPickDone?: () => void;
  /** «Добавить команду» of the dictionary of a console: a new command, opened (card 17.2). */
  onAddConsoleCommand?: (console: string) => void;
  /** «Добавить подкоманду» of a dictionary command: a new subcommand, opened (card 17.3). */
  onAddConsoleSub?: (console: string, command: string) => void;
  /** «Открыть граф» of a console (cards 17.1, 17.6). */
  onOpenConsoleGraph?: (console: string) => void;
  /** «Добавить команду на месте» and «Добавить переход» of a mode: the window offers the choices at a point (card 17.6). */
  onModeAddHere?: (console: string, mode: string, at: { x: number; y: number }) => void;
  /** «Добавить область действия» of a dictionary command (card 17.8): the window offers the modes at that point. */
  onConsoleAddScope?: (console: string, command: string, at: { x: number; y: number }) => void;
  onModeAddOut?: (console: string, mode: string, at: { x: number; y: number }) => void;
  /** What the import of a recording says of the selection (task Р19): the line of a draft and «Из записи». */
  draft?: DraftNote | null;
  /** «Границы верны», «Место верно», «Переход верен» of the line of a draft. */
  onConfirmDraft?: (m: ImportMark) => void;
}

/** The inspector. */
export function Inspector(p: InspectorProps) {
  const lv = p.level;
  const lvSel = p.selection;
  // The second level without a route chosen: the routes of the scene (card 10.23).
  if (lv && !p.pendingPlace && (!lvSel || (lvSel.kind === "scene" && lvSel.scene === lv.scene) || (lvSel.kind === "section" && lvSel.section === "routes"))) {
    const v = p.scenario.variants.find((x) => x.id === lv.device);
    if (v) return <SceneRoutes scenario={p.scenario} device={v} scene={lv.scene} shown={lv.shown ?? []} onSelect={p.onSelect} />;
  }
  if (!p.selection) return null;
  const pending = p.pendingPlace;
  const newKey = pending ? null : p.newKey;
  const sel: Selection = pending ? { kind: "scene", device: pending.device, scene: pending.scene } : p.selection;
  if (sel.kind === "media" && p.image) {
    const m = p.scenario.media.find((x) => x.id === sel.media);
    if (m) return <ImagePanel scenario={p.scenario} media={m} actions={p.image} />;
  }
  // The «Команды» and «Режимы» rows of a console show the console itself, the section unfolded (card 17.2).
  const consoleSel = (sel.kind === "console" && sel.mode === undefined) || (sel.kind === "section" && sel.console !== undefined)
    ? (sel as { console: string }).console
    : undefined;
  const head = pending
    ? { parent: `${sceneOf(p.scenario, pending.device, pending.scene)?.title ?? pending.scene} › Поле на сцене`, title: "Новое место поля" }
    : newKey
      ? { parent: `${sceneOf(p.scenario, newKey.device, newKey.scene)?.title ?? newKey.scene} › Сочетание клавиш`, title: "Новое сочетание клавиш" }
      : consoleSel !== undefined
        ? inspectorHead(p.scenario, { kind: "console", console: consoleSel })
        : inspectorHead(p.scenario, sel);
  const kind = head.icon ?? KIND_ICON[head.parent.split(" › ").pop() ?? ""];
  const heading = (
    <div className="ou-stack ou-stack--gap-1">
      <Text variant="caption" tone="muted">{head.parent}</Text>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
        {kind && <span className="tb-simed-phead__ico" role="img" aria-hidden="true"><Icon name={kind} size={20} /></span>}
        <h2 className="ou-text ou-text--heading-s">{head.mono ? <span className="tb-simed-mono">{head.title}</span> : head.title}</h2>
        <span className="ou-grow" />
        <IconButton
          icon={<Icon name="ellipsis" size={14} />}
          aria-label="Действия"
          title="Действия"
          size="s"
          disabled={!!pending || !!newKey || (sel.kind !== "scene" && sel.kind !== "zone" && sel.kind !== "element" && sel.kind !== "fieldPlace" && sel.kind !== "event" && sel.kind !== "key" && sel.kind !== "operation" && sel.kind !== "goalCheck" && sel.kind !== "field" && sel.kind !== "device" && sel.kind !== "sceneFolder" && sel.kind !== "route" && sel.kind !== "console" && sel.kind !== "consoleCommand" && sel.kind !== "consolePlace")}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.onMenu({ x: r.right - 220, y: r.bottom + 4 }); }}
        />
      </div>
    </div>
  );
  const draft = p.draft && <DraftBanner note={p.draft} onConfirm={(m) => p.onConfirmDraft?.(m)} />;
  if (pending) {
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        <NewPlacePanel
          scenario={p.scenario}
          device={pending.device}
          scene={pending.scene}
          frame={pending.frame}
          onPick={(f) => p.onPickPending?.(f)}
          onFrame={(b) => p.onPendingFrame?.(b)}
        />
      </div>
    );
  }
  if (sel.kind === "menu") {
    const m = p.scenario.menus?.find((x) => x.id === sel.menu);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {m && <MenuDescPanel key={m.id} scenario={p.scenario} menu={m} apply={p.apply} applyMerged={p.applyMerged} onSelect={p.onSelect} onOpenEvent={p.onOpenEvent} pipette={p.pipette} />}
      </div>
    );
  }
  if ((sel.kind === "menuPlace" || sel.kind === "menuLevel") && p.menuPick && p.menuPick.scene === sel.scene && p.menuPick.menu === sel.menu) {
    const mp = p.menuPick;
    const scene = sceneOf(p.scenario, mp.device, mp.scene);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {scene && (
          <MenuPickPanel
            scenario={p.scenario}
            scene={scene}
            menu={mp.menu}
            level={mp.level}
            item={mp.item}
            edit={mp.edit}
            onPick={(item, edit) => p.onMenuPickRow?.(item, edit)}
            onRemove={(item) => p.onMenuPickRemove?.(item)}
            onDone={() => p.onMenuPickDone?.()}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "menuPlace" || sel.kind === "menuLevel") {
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    const place = scene?.menus?.find((x) => x.menu === sel.menu);
    const common = scene && place ? {
      scenario: p.scenario, device: sel.device, scene, place, apply: p.apply, onSelect: p.onSelect, onOpenEvent: p.onOpenEvent,
      onPick: p.onMenuPick, onPickImage: p.onMenuImage, onAddObject: p.onMenuAddObject, onAddRow: p.onMenuAddRow,
      onFragment: p.onFragment ? (level: string) => p.onFragment!({ kind: "level", device: sel.device, scene: sel.scene, menu: sel.menu, level }) : undefined,
    } : null;
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {common && (sel.kind === "menuLevel" ? <MenuLevelPanel {...common} level={sel.level} /> : <MenuPlacePanel {...common} />)}
      </div>
    );
  }
  if (sel.kind === "focusOrder") {
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {scene && (
          <FocusOrderPanel scenario={p.scenario} device={sel.device} scene={scene} apply={p.apply} onAddMenu={p.onFocusAddMenu} onClicks={p.onFocusClicks} />
        )}
      </div>
    );
  }
  if (sel.kind === "scenario") {
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        <ScenarioPanel scenario={p.scenario} apply={p.apply} openCosts={p.costsOpen} optimum={p.optimum} />
      </div>
    );
  }
  if (sel.kind === "operation") {
    const op = p.scenario.operations?.find((o) => o.id === sel.operation);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {op && (
          <OperationPanel
            key={op.id}
            scenario={p.scenario}
            operation={op}
            apply={p.apply}
            onOperationId={(id) => p.onOperationId?.(op.id, id) ?? null}
            onDelete={() => p.onDeleteOperation?.(op.id)}
            onGoEvent={(place) => p.onGoPlace?.(place)}
            fresh={p.freshOperation === op.id}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "goal") {
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        <GoalPanel scenario={p.scenario} onGoFinish={(place) => p.onGoPlace?.(place)} />
      </div>
    );
  }
  if (sel.kind === "goalCheck") {
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        <GoalCheckPanel key={sel.index} scenario={p.scenario} index={sel.index} apply={p.applyMerged} />
      </div>
    );
  }
  if (newKey) {
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        <NewKeyPanel onCancel={() => p.onCancelNewKey?.()} onRecorded={(keys) => p.onNewKey?.(keys)} />
      </div>
    );
  }
  if (sel.kind === "key") {
    const variant = p.scenario.variants.find((v) => v.id === sel.device);
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    const binding = scene?.keys?.find((k) => k.id === sel.key);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {variant && scene && binding && (
          <KeyPanel
            scenario={p.scenario}
            variant={variant}
            scene={scene}
            binding={binding}
            recording={p.recordingKey === true}
            onRecording={(on) => p.onRecordingKey?.(on)}
            apply={p.apply}
            onOpenEvent={p.onOpenEvent}
            onGoCosts={p.onGoCosts}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "event") {
    const variant = p.scenario.variants.find((v) => v.id === sel.device);
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {draft}
        {variant && scene && (
          <EventPanel
            key={`${sel.scene}|${sel.event}`}
            scenario={p.scenario}
            variant={variant}
            scene={scene}
            sel={sel}
            apply={p.applyMerged}
            onGoSource={() => p.onGoSource?.(sourceSelection(sel.device, sel.scene, eventOf(sel.event)))}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "fieldPlace") {
    const variant = p.scenario.variants.find((v) => v.id === sel.device);
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    const place = scene?.fields?.find((x) => x.field === sel.field);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {draft}
        {variant && scene && place && (
          <FieldPlacePanel
            scenario={p.scenario}
            variant={variant}
            scene={scene}
            place={place}
            option={p.fieldOption ?? null}
            onOption={(o) => p.onFieldOption?.(o)}
            apply={p.applyMerged}
            onSelect={p.onSelect}
            onPickListImage={() => p.onPickListImage?.()}
            onSampleLook={p.onSampleLook}
            onFitMarks={p.onFitMarks}
            onFragment={p.onFragment}
            onPickMark={p.onPickMark}
            onOpenEvent={p.onOpenEvent}
            pipette={p.pipette}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "consolePlace") {
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    const place = scene?.consoles?.find((x) => x.console === sel.console);
    const toDef = () => p.onSelect({ kind: "console", console: sel.console });
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {scene && place && (
          <ConsolePlacePanel
            scenario={p.scenario}
            device={sel.device}
            scene={scene}
            place={place}
            apply={p.applyMerged}
            onOpenDef={toDef}
            onOpenGraph={() => { toDef(); p.onOpenConsoleGraph?.(sel.console); }}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "stage") {
    const st = p.scenario.stages?.find((x) => x.id === sel.stage);
    // Card 8.6: the name and «Удалить этап». Its message with «Отменить» (card 8.19) waits for the owner's acceptance of
    // the wireframe (decision Э7-2), so the button stands disabled until then.
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {st && (
          <>
            <FormField label="Название">
              <CommitInput value={st.title} label="Название" onCommit={(t) => p.apply("Переименовать этап", (d) => renameStage(d, st.id, t))} />
            </FormField>
            <div>
              <Button variant="secondary" size="s" leadingIcon={<Icon name="trash-2" />} disabled title={STAGE_DELETE_LATER}>Удалить этап</Button>
            </div>
          </>
        )}
      </div>
    );
  }
  if (sel.kind === "device") {
    const device = p.scenario.variants.find((v) => v.id === sel.device);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {draft}
        {device && <DevicePanel key={device.id} scenario={p.scenario} device={device} apply={p.apply} onPreset={(k) => p.onPreset?.(device.id, k)} />}
      </div>
    );
  }
  if (sel.kind === "look") {
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        <LookPanel key={p.lookFonts ?? 0} scenario={p.scenario} apply={p.apply} pipette={p.pipette ?? { key: null, toggle: () => {} }} fonts={!!p.lookFonts} />
      </div>
    );
  }
  if (consoleSel !== undefined) {
    const c = p.scenario.consoles?.find((x) => x.id === consoleSel);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {c && (
          <ConsolePanel
            scenario={p.scenario}
            console={c}
            apply={p.apply}
            pipette={p.pipette ?? { key: null, toggle: () => {} }}
            onSelect={p.onSelect}
            onAddCommand={() => p.onAddConsoleCommand?.(c.id)}
            onOpenGraph={() => p.onOpenConsoleGraph?.(c.id)}
            commands={sel.kind === "section" && sel.section === "consoleCommands"}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "console" && sel.mode !== undefined) {
    const c = p.scenario.consoles?.find((x) => x.id === sel.console);
    const m = c?.modes.find((x) => x.id === sel.mode);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {c && m && (
          <ModePanel
            scenario={p.scenario}
            console={c}
            mode={m}
            apply={p.applyMerged}
            onSelect={p.onSelect}
            onAddHere={(at) => p.onModeAddHere?.(c.id, m.id, at)}
            onAddOut={(at) => p.onModeAddOut?.(c.id, m.id, at)}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "consoleScope") {
    const c = p.scenario.consoles?.find((x) => x.id === sel.console);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {c && <ScopePanel scenario={p.scenario} console={c} sel={sel} apply={p.applyMerged} onSelect={p.onSelect} />}
      </div>
    );
  }
  if (sel.kind === "consoleCommand") {
    const c = p.scenario.consoles?.find((x) => x.id === sel.console);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {c && (
          <CommandPanel
            key={sel.command}
            scenario={p.scenario}
            console={c}
            path={sel.command}
            apply={p.applyMerged}
            onSelect={p.onSelect}
            onAddSub={() => p.onAddConsoleSub?.(c.id, sel.command)}
            onAddScope={p.onConsoleAddScope ? (at) => p.onConsoleAddScope?.(c.id, sel.command, at) : undefined}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "zone" || sel.kind === "element") {
    const variant = p.scenario.variants.find((v) => v.id === sel.device);
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    const zone = sel.kind === "zone" ? scene?.zones?.find((z) => z.id === sel.zone) : undefined;
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {sel.kind === "zone" && draft}
        {variant && scene && zone && (
          <ZonePanel
            scenario={p.scenario}
            variant={variant}
            scene={scene}
            zone={zone}
            vertex={p.vertex}
            apply={p.apply}
            onOpenEvent={p.onOpenEvent}
            onGoCosts={p.onGoCosts}
            onPickFocus={p.onPickFocus}
            scrollPos={Object.fromEntries(Object.entries(p.scrollView ?? {}).filter(([k]) => k.startsWith(`${scene.id}:`)).map(([k, v]) => [k.slice(scene.id.length + 1), v]))}
          />
        )}
        {variant && scene && sel.kind === "element" && (
          <ElementPanel
            scenario={p.scenario}
            variant={variant}
            scene={scene}
            element={sel.element}
            apply={p.apply}
            onSelect={p.onSelect}
            onReplace={p.onReplace}
            onStitch={p.onStitch ? () => p.onStitch!(variant.id, scene.id, sel.element) : undefined}
            onFragment={p.onFragment ? () => p.onFragment!({ kind: "element", device: variant.id, scene: scene.id, element: sel.element }) : undefined}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "field") {
    const f = p.scenario.fields?.find((x) => x.id === sel.field);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {f && isAttribute(p.scenario, f.id) && (
          <AttributePanel
            key={f.id}
            scenario={p.scenario}
            field={f}
            apply={p.applyMerged}
            onKind={(k) => p.onFieldKind(f.id, k)}
            onFieldId={(id) => p.onFieldId(f.id, id)}
            onRemoveOption={(v) => p.onRemoveOption(f.id, v)}
            onGo={(where) => (where.kind === "event" ? p.onOpenEvent?.(where) : p.onGoSource?.(where))}
          />
        )}
        {f && !isAttribute(p.scenario, f.id) && (
          <FieldDefPanel
            key={f.id}
            scenario={p.scenario}
            field={f}
            apply={p.applyMerged}
            onKind={(k) => p.onFieldKind(f.id, k)}
            onFieldId={(id) => p.onFieldId(f.id, id)}
            onRemoveOption={(v) => p.onRemoveOption(f.id, v)}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "sceneFolder") {
    const v = p.scenario.variants.find((x) => x.id === sel.device);
    const empty = !!v && !v.scenes.some((x) => (x.stage ?? undefined) === sel.stage);
    const others = p.scenario.variants.some((x) => x.id !== sel.device && x.scenes.length > 0);
    // An empty device folder starts from its own screenshots or from copies of another device (card 9.4, decision 114).
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {v && empty && (
          <div className="ou-stack ou-stack--gap-1">
            <div><Button variant="secondary" size="s" leadingIcon={<Icon name="upload" />} onClick={() => p.onUploadShots?.()}>{`Загрузить скриншоты ${shotText(v)}`}</Button></div>
            {others && <div><Button variant="ghost" size="s" leadingIcon={<Icon name="copy" />} onClick={() => p.onCopyFromDevice?.(v.id, sel.stage)}>Скопировать из устройства…</Button></div>}
          </div>
        )}
      </div>
    );
  }
  if (sel.kind === "milestone") {
    const v = p.scenario.variants.find((x) => x.id === sel.device);
    const route = v?.routes?.find((r) => r.id === sel.route);
    const m = route?.milestones.find((x) => x.id === sel.milestone);
    if (v && route && m) {
      return <MilestonePanel key={`${route.id}-${m.id}`} scenario={p.scenario} device={v} route={route} milestone={m} apply={p.apply} onSelect={p.onSelect} />;
    }
  }
  if (sel.kind === "exit") {
    const v = p.scenario.variants.find((x) => x.id === sel.device);
    const t = v && findTransition(p.scenario, v, sel.scene, sel.source, sel.branch, sel.effect);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {v && t && <ExitPanel scenario={p.scenario} device={v} transition={t} onSelect={p.onSelect} onOpenScene={(sc) => p.onSelect({ kind: "scene", device: v.id, scene: sc })} />}
      </div>
    );
  }
  if (sel.kind === "scenePair") {
    const v = p.scenario.variants.find((x) => x.id === sel.device);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {v && <PairPanel scenario={p.scenario} device={v} a={sel.a} b={sel.b} onOpenScene={(sc) => p.onOpenSceneExits?.(v.id, sc)} />}
      </div>
    );
  }
  if ((sel.kind === "section" && sel.section === "routes") || sel.kind === "route") {
    // The routes of one device: the section of a device folder, or the root section of a one-device scenario.
    const id = sel.kind === "route" ? sel.device : sel.device ?? (p.scenario.variants.length === 1 ? p.scenario.variants[0].id : undefined);
    const v = p.scenario.variants.find((x) => x.id === id);
    const st: OptimumState = p.routesOptimum ?? { status: "idle" };
    const route = sel.kind === "route" ? v?.routes?.find((r) => r.id === sel.route) : undefined;
    if (v && route && p.level && p.level.device === v.id) {
      return <SceneMilestones key={`${route.id}-${p.level.scene}`} scenario={p.scenario} device={v} route={route} scene={p.level.scene} onSelect={p.onSelect} />;
    }
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {sel.kind === "route" && draft}
        {v && sel.kind === "section" && (
          <RoutesPanel
            scenario={p.scenario}
            device={v}
            optimum={st}
            apply={p.apply}
            onOpenRoute={(r) => p.onSelect({ kind: "route", device: v.id, route: r })}
            onNewRoute={() => p.onNewRoute?.(v.id)}
          />
        )}
        {v && route && (
          <RouteSummary
            key={route.id}
            scenario={p.scenario}
            device={v}
            route={route}
            optimum={st}
            errors={p.routeErrors?.(v.id, route.id) ?? []}
            apply={p.apply}
            onOpenScene={(sc) => (p.onOpenRouteScene ? p.onOpenRouteScene(v.id, sc) : p.onSelect({ kind: "scene", device: v.id, scene: sc }))}
            onRecord={p.onRecordRoute ? () => p.onRecordRoute!(v.id, route.id) : undefined}
            recordHint={p.recordHint?.(v.id) ?? null}
            hint={p.routeHint ?? null}
          />
        )}
        {!v && sel.kind === "section" && (
          <Text variant="body-s" tone="muted">У каждого устройства свои маршруты — выберите устройство в дереве.</Text>
        )}
      </div>
    );
  }
  if (sel.kind !== "scene") return <div className="ou-formgroup ou-formgroup--one">{heading}</div>;

  const device = p.scenario.variants.find((v) => v.id === sel.device);
  const scene = device?.scenes.find((x) => x.id === sel.scene);
  if (!device || !scene) return <div className="ou-formgroup ou-formgroup--one">{heading}</div>;
  const isStart = device.start === scene.id;
  const finale = finishPlaces(p.scenario).find((x) => x.device === device.id)?.scene;
  const finaleTitle = finale ? device.scenes.find((x) => x.id === finale)?.title ?? finale : "";
  const entered = scene.onEnter !== undefined;
  const enterSel = eventSelection(device.id, scene.id, "enter");
  const dpr = device.dpr ?? 1;
  const size = `${Math.round(device.screen.w * dpr)} × ${Math.round(device.screen.h * dpr)}`;
  const shot = shotMismatch(p.scenario, device, scene);
  return (
    <div className="ou-formgroup ou-formgroup--one">
      {heading}
      <FormField label="Название">
        <CommitInput value={scene.title ?? ""} label="Название" onCommit={(t) => p.onRenameScene(device.id, scene.id, t)} />
      </FormField>
      <FormField
        label="Идентификатор"
        hint="Назначается при добавлении сцены, его можно изменить. Должен быть уникальным в сценарии: повтор система не принимает. При смене ссылки на сцену переписываются сами"
      >
        <CommitInput value={scene.id} label="Идентификатор" onCommit={(id) => p.onSceneId(device.id, scene.id, id.trim())} />
      </FormField>
      {shot ? (
        <FormField label="Размер сцены" hint={`Разметка уже пересчитана под ${size} и встанет на место, когда скриншот заменят`}>
          <div className="ou-stack ou-stack--gap-1">
            <Text variant="body-s">{size}</Text>
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
              <span style={{ display: "inline-flex", color: "var(--ou-warning-default)" }}><Icon name="triangle-alert" /></span>
              <Text variant="body-s">{`Скриншот ${shot.w} × ${shot.h}${shot.from ? ` — скопирован с «${shot.from}»` : ""}`}</Text>
            </div>
            <div><Button variant="secondary" size="s" leadingIcon={<Icon name="upload" />} onClick={() => p.onReplaceShot?.(device.id, scene.id)}>Заменить скриншот</Button></div>
          </div>
        </FormField>
      ) : (
        <FormField label="Размер сцены" hint={`Размер задаёт устройство «${device.title}»; здесь он только показан`}>
          <Text variant="body-s">{size}</Text>
        </FormField>
      )}
      <FormField label="Положение в сценарии">
        <div className="ou-stack ou-stack--gap-2">
          {isStart ? (
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
              <Icon name="circle-play" />
              <Text variant="body-s">{`Стартовая сцена устройства «${device.title}»`}</Text>
            </div>
          ) : (
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
              <Button variant="secondary" size="s" leadingIcon={<Icon name="circle-play" />} onClick={() => p.onMakeStart(device.id, scene.id)}>
                Сделать стартовой
              </Button>
            </div>
          )}
          {finale === scene.id ? (
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-2">
              <Icon name="circle-stop" />
              <Text variant="body-s">Финал устройства: здесь стоит «Завершить прогон»</Text>
            </div>
          ) : (
            <div className="ou-stack ou-stack--gap-1">
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                <Button
                  variant="secondary"
                  size="s"
                  leadingIcon={<Icon name="circle-stop" />}
                  disabled={!!finale}
                  onClick={() => p.onMakeFinale?.(device.id, scene.id)}
                >
                  Сделать финальной
                </Button>
              </div>
              <Text variant="caption" tone="muted">
                {finale ? `Финал устройства — сцена «${finaleTitle}»: финал у устройства один` : "Ставит реакцию «Завершить прогон» на вход в сцену"}
              </Text>
            </div>
          )}
        </div>
      </FormField>
      <FormField label="Реакции" hint={SCENE_REACTIONS_HINT}>
        <div className="ou-stack ou-stack--gap-1">
          {entered ? (
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
              <Icon name="zap" size={14} />
              <Text variant="body-s">Вход на сцену</Text>
              <span className="ou-grow" />
              <IconButton
                icon={<Icon name="arrow-right" size={14} />}
                aria-label="Открыть во вкладке «Реакции»"
                title="Открыть во вкладке «Реакции»"
                size="xs"
                disabled={!p.onOpenEvent}
                onClick={() => p.onOpenEvent?.(enterSel)}
              />
            </div>
          ) : (
            <>
              <Text variant="body-s">Реакций нет</Text>
              <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
                <Button variant="ghost" size="s" leadingIcon={<Icon name="plus" />} disabled={!p.onOpenEvent} onClick={() => p.onOpenEvent?.(enterSel)}>
                  Добавить реакцию
                </Button>
              </div>
            </>
          )}
        </div>
      </FormField>
      <SceneTransitions scenario={p.scenario} device={device} scene={scene.id} onSelect={p.onSelect} selection={sel} />
    </div>
  );
}
