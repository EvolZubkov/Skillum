/**
 * @module features/sim-editor/inspector/inspector
 * @description The right panel of the editor window: the inspector of the selected object (subsection
 * 5.3 «Справа»). Its frame is the same for every object — the path of the parent, the kind icon, the
 * title and «…» — with sections the full width of the panel. The scene (card 4.1): «Название»
 * (applied on leaving the field or Enter, Esc returns the old value), «Идентификатор» (stage Э3,
 * decision Э3-11: a taken or malformed id is a message under the field), «Размер сцены» shown,
 * «Положение в сценарии» with «Сделать стартовой» (decision 101). A zone and an element (stage Э3) —
 * `object-panels`. An image (card 12.3) — `gallery/image-panel`. Sections of other objects come with the stages of
 * their cards; until then their inspector is the frame alone.
 */
import { Button, FormField, IconButton, Text } from "@skillum/ui-kit";
import type { Scenario } from "@shared/sim/contract";
import { sceneOf } from "../document/objects";
import type { Selection, TreeSection } from "../document/selection";
import { Icon } from "../window/icons";
import { ImagePanel, imageParent, type ImageActions } from "../gallery/image-panel";
import { folderOf, folderPath } from "../gallery/media-model";
import { CommitInput } from "./fields";
import { ElementPanel, ZonePanel, type ApplyEdit } from "./object-panels";

/** The icon of an object kind by the last step of the parent path, as the tree gives it. */
const KIND_ICON: Record<string, string> = {
  Сцена: "app-window", Поля: "text-cursor-input", Операции: "list-checks", Маршруты: "route", Этапы: "layers", Цель: "target",
  Устройства: "monitor-smartphone", Зона: "mouse-pointer-click", Элемент: "image",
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
    case "goalCheck": return { parent: "Сценарий › Цель", title: s.goal?.checks[sel.index]?.title ?? `Проверка ${sel.index + 1}` };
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
    case "route": return { parent: "Сценарий › Маршруты", title: device?.routes?.find((r) => r.id === sel.route)?.title ?? sel.route };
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
  /** «…» of the heading: the menu of the object. */
  onMenu: (at: { x: number; y: number }) => void;
  /** Changes the id of a scene; returns the message under the field when the id is not accepted. */
  onSceneId: (device: string, scene: string, id: string) => string | null;
  /** The selected vertex of a polygon zone. */
  vertex: number | null;
  /** One named change of the document. */
  apply: ApplyEdit;
  /** Selects another object: the source of a reaction. */
  onSelect: (sel: Selection) => void;
  /** «Заменить» of an element. */
  onReplace: (at: { x: number; y: number }) => void;
  /** What the panel of an image does. */
  image?: ImageActions;
}

/** The inspector. */
export function Inspector(p: InspectorProps) {
  if (!p.selection) return null;
  const sel = p.selection;
  if (sel.kind === "media" && p.image) {
    const m = p.scenario.media.find((x) => x.id === sel.media);
    if (m) return <ImagePanel scenario={p.scenario} media={m} actions={p.image} />;
  }
  const head = inspectorHead(p.scenario, sel);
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
          title="Действия"
          size="s"
          disabled={sel.kind !== "scene" && sel.kind !== "zone" && sel.kind !== "element"}
          onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); p.onMenu({ x: r.right - 220, y: r.bottom + 4 }); }}
        />
      </div>
    </div>
  );
  if (sel.kind === "zone" || sel.kind === "element") {
    const variant = p.scenario.variants.find((v) => v.id === sel.device);
    const scene = sceneOf(p.scenario, sel.device, sel.scene);
    const zone = sel.kind === "zone" ? scene?.zones?.find((z) => z.id === sel.zone) : undefined;
    return (
      <div className="ou-formgroup ou-formgroup--one">
        {heading}
        {variant && scene && zone && (
          <ZonePanel scenario={p.scenario} variant={variant} scene={scene} zone={zone} vertex={p.vertex} apply={p.apply} />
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
  if (sel.kind !== "scene") return <div className="ou-formgroup ou-formgroup--one">{heading}</div>;

  const device = p.scenario.variants.find((v) => v.id === sel.device);
  const scene = device?.scenes.find((x) => x.id === sel.scene);
  if (!device || !scene) return <div className="ou-formgroup ou-formgroup--one">{heading}</div>;
  const isStart = device.start === scene.id;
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
          <div className="ou-stack ou-stack--gap-1">
            <div className="ou-stack ou-stack--row ou-stack--ai-center ou-stack--gap-1">
              <Button variant="secondary" size="s" leadingIcon={<Icon name="circle-stop" />} disabled>Сделать финальной</Button>
            </div>
            <Text variant="caption" tone="muted">Ставит реакцию «Завершить прогон» на вход в сцену</Text>
          </div>
        </div>
      </FormField>
    </div>
  );
}
