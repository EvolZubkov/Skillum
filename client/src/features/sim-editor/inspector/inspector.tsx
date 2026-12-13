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
import { LookPanel } from "./look-panel";
import { DevicePanel, LATER_HINT } from "./device-panel";
import type { Pipette } from "./look-fields";
import { GoalCheckPanel, GoalPanel, OperationPanel, ScenarioPanel } from "./scenario-panels";
import { finishPlaces, type EventPlace } from "./goal-facts";
import { goalCheckName } from "../document/goal";
import { eventOf, eventSelection, eventTitle, sourceSelection } from "../reactions/reactions-model";

/** The hint of «Реакции» of a scene (card 4.1). */
export const SCENE_REACTIONS_HINT = "Здесь — реакции на вход в сцену. Реакции зон, клавиш и полей — в их свойствах или во вкладке «Реакции»";

/** The icon of an object kind by the last step of the parent path, as the tree gives it. */
const KIND_ICON: Record<string, string> = {
  Сцена: "app-window", Поля: "text-cursor-input", Операции: "list-checks", Маршруты: "route", Этапы: "layers", Цель: "target",
  Устройства: "monitor-smartphone", Зона: "mouse-pointer-click", Элемент: "image", "Поле на сцене": "text-cursor-input",
  "Сочетание клавиш": "keyboard",
};

/** Titles of the tree sections. */
const SECTION_TITLE: Record<TreeSection, string> = {
  fields: "Поля", operations: "Операции", menus: "Меню", devices: "Устройства", routes: "Маршруты", scenes: "Сцены",
};

/** The heading of the inspector: parent path and title. */
export interface InspectorHead {
  parent: string;
  title: string;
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
    case "section": return { parent: "Сценарий", title: SECTION_TITLE[sel.section] };
    case "field": return { parent: "Сценарий › Поля", title: s.fields?.find((f) => f.id === sel.field)?.title ?? sel.field };
    case "operation": return { parent: "Сценарий › Операции", title: s.operations?.find((o) => o.id === sel.operation)?.title ?? sel.operation };
    case "goal": return { parent: "Сценарий", title: "Цель" };
    case "goalCheck": {
      const c = s.goal?.checks[sel.index];
      return { parent: "Сценарий › Цель", title: c ? goalCheckName(s, c, sel.index) : `Проверка ${sel.index + 1}` };
    }
    case "look": return { parent: "Сценарий", title: "Вид информационной системы" };
    case "device": return { parent: "Сценарий › Устройства", title: device?.title ?? sel.device };
    case "sceneFolder": return { parent: "Сценарий › Сцены", title: device?.title ?? sel.device };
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
    case "route": return { parent: "Сценарий › Маршруты", title: device?.routes?.find((r) => r.id === sel.route)?.title ?? sel.route };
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
  /** What the panel of an image does. */
  image?: ImageActions;
  /** The current option of the selected choice place (card 5.5). */
  fieldOption?: string | null;
  onFieldOption?: (option: string) => void;
  /** «Выбрать» the image of the open list of the selected place (card 5.7). */
  onPickListImage?: () => void;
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
  /** Not 0: a font problem was gone to — the look opens with «Шрифты»; each new value opens it again (decision Э4-12). */
  lookFonts?: number;
  /** A preset was picked for a device: the window applies it, or asks first (decision Э4-19, card 9.10). */
  onPreset?: (device: string, key: string) => void;
  /** The pipette of the window (card 8.8). */
  pipette?: Pipette;
}

/** The inspector. */
export function Inspector(p: InspectorProps) {
  if (!p.selection) return null;
  const pending = p.pendingPlace;
  const newKey = pending ? null : p.newKey;
  const sel: Selection = pending ? { kind: "scene", device: pending.device, scene: pending.scene } : p.selection;
  if (sel.kind === "media" && p.image) {
    const m = p.scenario.media.find((x) => x.id === sel.media);
    if (m) return <ImagePanel scenario={p.scenario} media={m} actions={p.image} />;
  }
  const head = pending
    ? { parent: `${sceneOf(p.scenario, pending.device, pending.scene)?.title ?? pending.scene} › Поле на сцене`, title: "Новое место поля" }
    : newKey
      ? { parent: `${sceneOf(p.scenario, newKey.device, newKey.scene)?.title ?? newKey.scene} › Сочетание клавиш`, title: "Новое сочетание клавиш" }
      : inspectorHead(p.scenario, sel);
  const kind = KIND_ICON[head.parent.split(" › ").pop() ?? ""];
  const heading = (
    <div className="ou-stack ou-stack--gap-1">
      <Text variant="caption" tone="muted">{head.parent}</Text>
      <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1 ou-stack--full">
        {kind && <span className="tb-simed-phead__ico" role="img" aria-hidden="true"><Icon name={kind} size={20} /></span>}
        <h2 className="ou-text ou-text--heading-s">{head.title}</h2>
        <span className="ou-grow" />
        <IconButton
          icon={<Icon name="ellipsis" size={14} />}
          aria-label="Действия"
          title={sel.kind === "device" && !pending && !newKey ? LATER_HINT : "Действия"}
          size="s"
          disabled={!!pending || !!newKey || (sel.kind !== "scene" && sel.kind !== "zone" && sel.kind !== "element" && sel.kind !== "fieldPlace" && sel.kind !== "event" && sel.kind !== "key" && sel.kind !== "operation" && sel.kind !== "goalCheck" && sel.kind !== "field")}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.onMenu({ x: r.right - 220, y: r.bottom + 4 }); }}
        />
      </div>
    </div>
  );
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
  if (sel.kind === "scenario") {
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        <ScenarioPanel scenario={p.scenario} apply={p.apply} />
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
            onOpenEvent={p.onOpenEvent}
            pipette={p.pipette}
          />
        )}
      </div>
    );
  }
  if (sel.kind === "device") {
    const device = p.scenario.variants.find((v) => v.id === sel.device);
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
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
  if (sel.kind === "zone" || sel.kind === "element") {
    const variant = p.scenario.variants.find((v) => v.id === sel.device);
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    const zone = sel.kind === "zone" ? scene?.zones?.find((z) => z.id === sel.zone) : undefined;
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {variant && scene && zone && (
          <ZonePanel scenario={p.scenario} variant={variant} scene={scene} zone={zone} vertex={p.vertex} apply={p.apply} onOpenEvent={p.onOpenEvent} />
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
        {f && (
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
      <FormField label="Размер сцены" hint={`Размер задаёт устройство «${device.title}»; здесь он только показан`}>
        <Text variant="body-s">{size}</Text>
      </FormField>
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
    </div>
  );
}
